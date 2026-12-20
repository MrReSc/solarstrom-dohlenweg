"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { calculatePrices } = require("./calculator.js");
const {
  HOUSE_NUMBERS, initialState, emptyState, readState, missingFor, calculateSettlement,
} = require("./settlement-calculator.js");

// Die Tests sollen nicht von den geschätzten Startwerten abhängen, die sich jederzeit ändern dürfen.
function blankState() {
  const state = initialState();
  state.houses = state.houses.map((house) => ({
    ...house, active: true, capacityKwp: null, profile: "medium", consumptionKwh: null, hasHeatPump: false, heatPumpKwh: 3000,
  }));
  return state;
}

const approximately = (actual, expected) => assert.ok(
  Math.abs(actual - expected) < 1e-8, `Erwartet ${expected}, erhalten ${actual}`,
);

function house(number, { kwp = 0, kwh = 1200, ...overrides } = {}) {
  const original = blankState().houses.find((entry) => entry.number === number);
  return { ...original, hasPv: kwp > 0, capacityKwp: kwp || null, consumptionKwh: kwh, ...overrides };
}

function legacyState(version, entries = {}) {
  const { priceRp, ...state } = blankState();
  return {
    ...state, version, tariffYear: "2026",
    houses: state.houses.map(({ consumptionKwh, ...entry }) => ({
      ...entry, period: "year",
      consumption: { year: [null], quarter: Array(4).fill(null), month: Array(12).fill(null) },
      ...entries[entry.number],
    })),
  };
}

const calculate = (houses, overrides = {}) => calculateSettlement({
  ...blankState(), tariffYear: "2026", houses, ...overrides,
});

test("leert alle Häuser so, dass jedes als offen gilt und der Import den Zustand akzeptiert", () => {
  const state = emptyState();
  assert.deepEqual(readState(JSON.parse(JSON.stringify(state))), state);
  assert.ok(state.houses.every(({ active, hasPv, hasHeatPump }) => active && !hasPv && !hasHeatPump));
  const result = calculateSettlement(state);
  assert.equal(result.status, "incomplete");
  assert.deepEqual(result.missing, HOUSE_NUMBERS);
});

test("ordnet sieben PV-Anlagen und zehn reine Bezüger den richtigen Adressen zu", () => {
  const state = blankState();
  assert.deepEqual(state.houses.map(({ number }) => number), HOUSE_NUMBERS);
  assert.deepEqual(state.houses.filter(({ hasPv }) => hasPv).map(({ number }) => number), [4, 10, 16, 26, 19, 17, 13]);
  const initial = calculateSettlement(state);
  assert.equal(initial.status, "incomplete");
  assert.deepEqual(initial.missing, HOUSE_NUMBERS);
  assert.deepEqual(missingFor(state.houses[0]), { consumption: true, capacity: true, heatPump: false });
  assert.deepEqual(missingFor(state.houses[1]), { consumption: true, capacity: false, heatPump: false });
});

test("liefert mit den Startwerten sofort ein Ergebnis, das auch der Import akzeptiert", () => {
  const state = initialState();
  assert.deepEqual(readState(JSON.parse(JSON.stringify(state))), state);
  assert.deepEqual(state.houses.filter(({ active }) => !active).map(({ number }) => number), [6]);
  assert.deepEqual(state.houses.filter(({ hasHeatPump }) => hasHeatPump).map(({ number }) => number), [4, 13]);
  const result = calculateSettlement(state);
  assert.notEqual(result.status, "incomplete");
  assert.ok(result.houses);
});

test("bilanziert den Energiefluss je Monat und hält Nachbarstrom im Winter bei null", () => {
  const result = calculate([house(4, { kwp: 8 }), house(6), house(8, { kwh: 2400 })]);

  for (const month of result.months) {
    approximately(month.consumption, month.own + month.bought + month.grid);
    approximately(month.production, month.own + month.sold + month.fedIn);
    approximately(month.sold, month.bought);
  }
  for (const index of [0, 10, 11]) {
    const month = result.months[index];
    assert.equal(month.bought, 0);
    assert.ok(month.own > 0);
    assert.ok(month.fedIn > 0);
  }
  approximately(result.houses[2].bought, 2 * result.houses[1].bought);
  approximately(result.annual.bought, 1350);
});

test("teilt Nachbarstrom proportional zum Verbrauch trotz unterschiedlicher Profile", () => {
  const result = calculate([
    house(4, { kwp: 0.8, kwh: 0 }),
    { ...house(6, { kwh: 3600 }), profile: "low" },
    { ...house(8, { kwh: 7200 }), profile: "high" },
  ]);
  const [, first, second] = result.houses;
  approximately(second.bought, 2 * first.bought);
  approximately(first.bought + second.bought, result.annual.sold);
});

test("verteilt Bezugsanteile über dem Restbedarf und schreibt Verkäufe nach PV-Überschuss gut", () => {
  const result = calculate([
    house(4, { kwp: 4 }),
    house(10, { kwp: 2 }),
    house(6, { kwh: 4800, profile: "low" }),
    house(8, { kwh: 4800, profile: "high" }),
  ]);
  const june = result.months[5];
  // Im Juni stehen 740 kWh zur Verfügung. Der Bedarf liegt mit 400 kWh darunter.
  approximately(june.bought, 400);
  approximately(june.sold, 400);
  const [firstPv, secondPv, lowBuyer, highBuyer] = result.houses;
  assert.ok(firstPv.sold > 2 * secondPv.sold);
  // Nur im Februar reicht der Überschuss von 140 kWh nicht aus, um den Restbedarf von 100 kWh zu decken.
  approximately(lowBuyer.bought, 8 * 100 + 70);
  assert.ok(highBuyer.bought > lowBuyer.bought);
});

test("berechnet die zulässige Spanne und den ausgewogenen Preis für zwei Häuser", () => {
  const result = calculate([house(4, { kwp: 8 }), house(6)]);
  assert.equal(result.status, "feasible");
  assert.equal(result.fairPriceRp, 17.92);
  assert.equal(result.bounds.firstPrice, 16);
  assert.equal(result.bounds.lastPrice, 19.84);
  assert.deepEqual(result.bounds.minimum.numbers, [4]);
  assert.deepEqual(result.bounds.maximum.numbers, [6]);
  approximately(result.houses[0].benefit, 8.64);
  approximately(result.houses[1].benefit, 8.66952);
  for (const party of result.houses) {
    approximately(party.without - party.withCommunity, party.benefit);
  }
});

test("maximiert den kleinsten Jahresvorteil bei ungleichem Solarstrombezug", () => {
  const parties = [house(4, { kwp: 8 }), house(6), house(8, { kwh: 2400 })];
  const balanced = calculate(parties);
  assert.equal(balanced.fairPriceRp, 12.96);
  assert.equal(balanced.bounds.firstPrice, 10.67);
  assert.equal(balanced.bounds.lastPrice, 19.84);
  const minimum = Math.min(...balanced.houses.map(({ benefit }) => benefit));
  approximately(minimum, 30.96);
  for (let cents = 1067; cents <= 1984; cents++) {
    const change = (cents / 100 - balanced.fairPriceRp) / 100;
    const competingMinimum = Math.min(...balanced.houses.map(({ sold, bought, benefit }) =>
      benefit + (sold - bought) * change,
    ));
    assert.ok(competingMinimum <= minimum);
  }
});

test("verrechnet bei PV-Haushalten Kauf und Verkauf über das Jahr miteinander", () => {
  const result = calculate([house(4, { kwp: 8 }), house(10, { kwp: 1, kwh: 2400 }), house(6, { kwh: 2400 })]);
  assert.ok(result.houses[1].bought > 0 && result.houses[1].sold > 0);
  for (const party of result.houses) {
    approximately(party.without - party.withCommunity, party.benefit);
  }
});

test("nimmt inaktive Häuser aus Vollständigkeit, Energieflüssen und Preisrechnung", () => {
  const parties = [house(4, { kwp: 8 }), house(6)];
  const extraPv = house(10, { kwp: 1, kwh: null });
  const extraBuyer = house(8, { kwh: 25000 });
  const inactive = [extraPv, extraBuyer].map((entry) => ({ ...entry, active: false }));
  assert.deepEqual(calculate([...parties, ...inactive]), calculate(parties));
  assert.equal(calculate([...parties, extraPv, ...inactive.slice(1)]).status, "incomplete");
  assert.equal(calculate(inactive).status, "no-participants");
});

test("meldet fehlenden Handel, einzelne ungedeckte Gebühren und unvereinbare Grenzen", () => {
  const producer = house(4, { kwp: 8 });
  assert.equal(calculate([house(6)]).status, "no-trade");
  const conflict = calculate([producer, house(6, { kwh: 200 })]);
  assert.equal(conflict.status, "conflict");
  assert.equal(conflict.fairPriceRp, null);
  assert.equal(conflict.chosenPriceRp, 17.9);
  assert.equal(conflict.positiveCount, 0);
  const uncovered = calculate([producer, house(6), house(8, { kwh: 0 })]);
  assert.equal(uncovered.status, "uncovered");
  assert.deepEqual(uncovered.bounds.uncovered, [8]);
  assert.equal(uncovered.houses[2].benefit, -36);
});

test("rundet die Preisgrenzen nach innen und verhindert Empfehlungen ausserhalb der Spanne", () => {
  const producer = house(4, { kwp: 8 });
  const gridRp = calculatePrices("2026").gridRp;
  const nearBoundary = (lower, upper) => {
    const volume = 3600 / (gridRp - upper);
    return calculate(
      [producer, house(6, { kwh: volume * 12 / (9 * 0.5) })],
      { feedInRp: lower - 3600 / volume },
    );
  };
  assert.equal(nearBoundary(18.004, 18.005).status, "precision");
  const exact = nearBoundary(18, 18);
  assert.equal(exact.status, "feasible");
  assert.equal(exact.fairPriceRp, 18);
  assert.equal(exact.bounds.lastPrice, 18);
  assert.equal(nearBoundary(18.004, 18.025).fairPriceRp, 18.01);
});

test("rechnet mit dem selbst gewählten Preis und lässt den fairen Preis unverändert", () => {
  const houses = [house(4, { kwp: 8 }), house(6), house(8, { kwh: 2400 })];
  const fair = calculate(houses);
  assert.equal(fair.chosenPriceRp, fair.fairPriceRp);
  assert.equal(fair.positiveCount, 3);

  const manual = calculate(houses, { priceRp: 21 });
  assert.equal(manual.fairPriceRp, fair.fairPriceRp);
  assert.equal(manual.chosenPriceRp, 21);
  assert.equal(manual.positiveCount, 2);
  assert.ok(manual.houses[1].benefit < 0);
  approximately(manual.totalBenefit, fair.totalBenefit);
});

test("hält den gewählten Preis zwischen Einspeisevergütung und Netzstrompreis", () => {
  const houses = [house(4, { kwp: 8 }), house(6)];
  assert.equal(calculate(houses, { priceRp: 2 }).chosenPriceRp, 8);
  const high = calculate(houses, { priceRp: 90 });
  assert.equal(high.chosenPriceRp, high.gridRp);
});

test("prüft JSON-Version, jede Adresse und jede Eingabe vor der Übernahme", () => {
  const input = blankState();
  input.priceRp = 14.2;
  input.houses[0].consumptionKwh = 0;
  input.houses[0].capacityKwp = 6.75;
  input.houses[0].active = false;
  assert.deepEqual(readState(JSON.parse(JSON.stringify(input))), input);
  assert.throws(() => readState({ ...input, version: 7 }), /Dateiversion/);
  assert.throws(() => readState({ ...input, tariffYear: Number(input.tariffYear) }), /Tarif/);
  assert.throws(() => readState({ ...input, priceRp: -1 }), /Tarif/);
  assert.throws(() => readState({ ...input, houses: input.houses.slice(1) }), /17 Adressen/);
  input.houses[1].number = 4;
  assert.throws(() => readState(input), /doppelte Adresse/);
  input.houses[1].number = 6;
  input.houses[1].consumptionKwh = -1;
  assert.throws(() => readState(input), /Dohlenweg 6/);
});

test("rechnet Quartals- und Monatswerte älterer Dateien in den Jahresverbrauch um", () => {
  const consumption = { year: [999], quarter: [300, 600, 900, 1200], month: [...Array(11).fill(10), null] };
  const migrated = readState(legacyState(3, {
    4: { period: "quarter", consumption, capacityKwp: 7.5 },
    6: { period: "month", consumption },
    8: { period: "year", consumption, active: false },
  }));
  assert.equal(migrated.version, 6);
  assert.equal(migrated.priceRp, null);
  const [first, second, third] = migrated.houses;
  assert.deepEqual(first, { ...blankState().houses[0], capacityKwp: 7.5, consumptionKwh: 3000 });
  assert.equal(second.consumptionKwh, null);
  assert.equal(third.consumptionKwh, 999);
  assert.equal(third.active, false);
  const broken = legacyState(3, { 6: { consumption: { ...consumption, month: [1] } } });
  assert.throws(() => readState(broken), /Dohlenweg 6/);
});

test("übernimmt Version 1 mit allen Häusern aktiv und Version 2 ohne die frühere Preiswahl", () => {
  const first = legacyState(1);
  first.houses = first.houses.map(({ active, ...entry }) => entry);
  assert.ok(readState(first).houses.every(({ active }) => active));
  const second = readState({ ...legacyState(2), priceStrategy: "lowest" });
  assert.equal(Object.hasOwn(second, "priceStrategy"), false);
});

test("verteilt den Strom der Wärmepumpe mit Schwerpunkt im Winter ohne den Jahresverbrauch zu ändern", () => {
  const buyer = (hasHeatPump) => house(6, { kwh: 6000, hasHeatPump });
  const producer = house(4, { kwp: 30 });
  const without = calculate([producer, buyer(false)]).houses[1];
  const withPump = calculate([producer, buyer(true)]).houses[1];
  assert.equal(buyer(true).heatPumpKwh, 3000);
  approximately(withPump.consumption, 6000);
  approximately(withPump.months[0].consumption, 250 + 720);
  approximately(withPump.months[6].consumption, 250);
  // Von Februar bis Oktober fallen 42 % statt 75 % des Wärmepumpenstroms an, davon die Hälfte in die Solarstunden.
  approximately(without.bought - withPump.bought, 3000 * (0.75 - 0.42) / 2);
});

test("verlangt einen Wärmepumpenwert, der im Jahresverbrauch Platz hat", () => {
  const pump = (heatPumpKwh, kwh = 5000) => missingFor(house(6, { kwh, hasHeatPump: true, heatPumpKwh })).heatPump;
  assert.equal(pump(3000), false);
  assert.equal(pump(5000), false);
  assert.equal(pump(5001), true);
  assert.equal(pump(null), true);
  assert.equal(missingFor(house(6, { kwh: 1000 })).heatPump, false);
});

test("ergänzt Version 4 um die ausgeschaltete Wärmepumpe und behält den gewählten Preis", () => {
  const previous = { ...blankState(), version: 4, priceRp: 15 };
  previous.houses = previous.houses.map(({ hasHeatPump, heatPumpKwh, ...entry }) => ({ ...entry, consumptionKwh: 4000 }));
  const migrated = readState(previous);
  assert.equal(migrated.priceRp, 15);
  assert.ok(migrated.houses.every((entry) => entry.consumptionKwh === 4000 && !entry.hasHeatPump && entry.heatPumpKwh === 3000));
});

test("rechnet mit einem selber eingegebenen Netzstrompreis wie mit einem gleich hohen Tarif", () => {
  const houses = [house(4, { kwp: 30 }), house(6, { kwh: 6000 })];
  const published = calculate(houses);
  const custom = calculate(houses, { tariffYear: "custom", gridPriceRp: calculatePrices("2026").gridRp });
  assert.deepEqual(custom, published);
  const higher = calculate(houses, { tariffYear: "custom", gridPriceRp: 35 });
  assert.equal(higher.gridRp, 35);
  assert.ok(higher.totalBenefit > published.totalBenefit);
  const empty = calculate(houses, { tariffYear: "custom", gridPriceRp: null });
  assert.equal(empty.status, "incomplete");
  assert.equal(empty.missingSettings, true);
});

test("speichert den eigenen Netzstrompreis und übernimmt Version 5 ohne ihn", () => {
  const input = { ...blankState(), tariffYear: "custom", gridPriceRp: 31.5 };
  assert.deepEqual(readState(JSON.parse(JSON.stringify(input))), input);
  assert.throws(() => readState({ ...input, gridPriceRp: 0 }), /Tarif/);
  assert.throws(() => readState({ ...input, gridPriceRp: "31.5" }), /Tarif/);
  assert.throws(() => readState({ ...input, version: 5 }), /Tarif/);
  const { gridPriceRp, ...previous } = { ...blankState(), version: 5 };
  assert.deepEqual(readState(previous), blankState());
});
