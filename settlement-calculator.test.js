"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { addVat, calculateFee, getTariffPrice } = require("./calculator.js");
const {
  HOUSE_NUMBERS, initialState, emptyState, readState, missingFor, calculateSettlement,
} = require("./settlement-calculator.js");

// Die Tests sollen nicht von den geschätzten Startwerten abhängen, die sich jederzeit ändern dürfen.
function blankState() {
  const state = { ...initialState(), vatPercent: 8.1 };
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
  const numbers = result.houses.map(({ number }) => number);
  assert.deepEqual(numbers, [4, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 24, 26]);
});

test("bilanziert den Energiefluss je Monat und teilt auch im Winter nur den Überschuss", () => {
  const result = calculate([house(4, { kwp: 8 }), house(6), house(8, { kwh: 2400 })]);

  for (const month of result.months) {
    approximately(month.consumption, month.own + month.bought + month.grid);
    approximately(month.production, month.own + month.sold + month.fedIn);
    approximately(month.sold, month.bought);
  }
  // Im Januar und Dezember bleiben von 160 kWh Produktion nach dem Eigenverbrauch 110 kWh für einen Bedarf von 150 kWh.
  for (const index of [0, 11]) {
    const month = result.months[index];
    approximately(month.bought, 110);
    approximately(month.fedIn, 0);
  }
  approximately(result.houses[2].bought, 2 * result.houses[1].bought);
  approximately(result.annual.bought, 10 * 150 + 2 * 110);
});

test("teilt knappen Nachbarstrom proportional zum Bedarf in den Solarstunden", () => {
  const result = calculate([
    house(4, { kwp: 0.8, kwh: 0 }),
    { ...house(6, { kwh: 3600 }), profile: "low" },
    { ...house(8, { kwh: 7200 }), profile: "high" },
  ]);
  const [, first, second] = result.houses;
  // Der Bedarf entspricht Verbrauch mal Tagesanteil, also 3600 × 35 % und 7200 × 65 %.
  approximately(second.bought / first.bought, (7200 * 0.65) / (3600 * 0.35));
  approximately(first.bought + second.bought, result.annual.sold);
});

test("deckt höchstens den Restbedarf und schreibt Verkäufe nach PV-Überschuss gut", () => {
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
  const [firstPv, lowBuyer, highBuyer, secondPv] = result.houses;
  assert.ok(firstPv.sold > 2 * secondPv.sold);
  // Von April bis September ist der Bedarf von 400 kWh gedeckt. Im Februar sind nur 140, im März 380, im Oktober 320 und im
  // November 80 kWh vorhanden. Im Januar und Dezember sind es 30 kWh für 410 kWh, weil auch Haus 10 noch Strom braucht.
  // Haus 6 braucht 140 und Haus 8 260 kWh.
  approximately(lowBuyer.bought, 6 * 140 + 0.35 * (140 + 380 + 320 + 80) + 2 * 30 * 140 / 410);
  approximately(highBuyer.bought, lowBuyer.bought * 260 / 140);
});

test("berechnet die zulässige Spanne und den ausgewogenen Preis für zwei Häuser", () => {
  const result = calculate([house(4, { kwp: 8 }), house(6)]);
  assert.equal(result.status, "feasible");
  assert.equal(result.fairPriceRp, 17.92);
  assert.equal(result.bounds.firstPrice, 14.49);
  assert.equal(result.bounds.lastPrice, 21.36);
  assert.deepEqual(result.bounds.minimum.numbers, [4]);
  assert.deepEqual(result.bounds.maximum.numbers, [6]);
  approximately(result.houses[0].benefit, 20.604);
  approximately(result.houses[1].benefit, 20.64336);
  for (const party of result.houses) {
    approximately(party.without - party.withCommunity, party.benefit);
  }
});

test("maximiert den kleinsten Jahresvorteil bei ungleichem Solarstrombezug", () => {
  const parties = [house(4, { kwp: 8 }), house(6), house(8, { kwh: 2400 })];
  const balanced = calculate(parties);
  assert.equal(balanced.fairPriceRp, 12.96);
  assert.equal(balanced.bounds.firstPrice, 10.27);
  assert.equal(balanced.bounds.lastPrice, 21.05);
  const minimum = Math.min(...balanced.houses.map(({ benefit }) => benefit));
  approximately(minimum, 46.396);
  for (let cents = 1027; cents <= 2105; cents++) {
    const change = (cents / 100 - balanced.fairPriceRp) / 100;
    const competingMinimum = Math.min(...balanced.houses.map(({ sold, bought, benefit }) =>
      benefit + (sold - bought) * change,
    ));
    assert.ok(competingMinimum <= minimum);
  }
});

test("verrechnet bei PV-Haushalten Kauf und Verkauf über das Jahr miteinander", () => {
  const result = calculate([house(4, { kwp: 8 }), house(10, { kwp: 1, kwh: 2400 }), house(6, { kwh: 2400 })]);
  const mixed = result.houses.find(({ number }) => number === 10);
  assert.ok(mixed.bought > 0 && mixed.sold > 0);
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
  approximately(uncovered.houses[2].benefit, -38.916);
});

test("rundet die Preisgrenzen nach innen und verhindert Empfehlungen ausserhalb der Spanne", () => {
  const producer = house(4, { kwp: 8 });
  const gridRp = addVat(getTariffPrice("2026"), 8.1);
  const feeRp = calculateFee(8.1) * 100;
  const nearBoundary = (lower, upper) => {
    const volume = feeRp / (gridRp - upper);
    return calculate(
      [producer, house(6, { kwh: volume / 0.5 })],
      { feedInRp: lower - feeRp / volume },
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

  const manual = calculate(houses, { priceRp: 22 });
  assert.equal(manual.fairPriceRp, fair.fairPriceRp);
  assert.equal(manual.chosenPriceRp, 22);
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
  assert.throws(() => readState({ ...input, version: input.version - 1 }), /Dateiversion/);
  assert.throws(() => readState({ ...input, tariffYear: Number(input.tariffYear) }), /Annahmen/);
  assert.throws(() => readState({ ...input, priceRp: -1 }), /Annahmen/);
  assert.throws(() => readState({ ...input, houses: input.houses.slice(1) }), /17 Häuser/);
  input.houses[1].number = 4;
  assert.throws(() => readState(input), /doppeltes Haus/);
  input.houses[1].number = 6;
  input.houses[1].consumptionKwh = -1;
  assert.throws(() => readState(input), /Dohlenweg 6/);
});

test("verteilt den Strom der Wärmepumpe mit Schwerpunkt im Winter ohne den Jahresverbrauch zu ändern", () => {
  const buyer = (hasHeatPump) => house(6, { kwh: 6000, hasHeatPump });
  const producer = house(4, { kwp: 8 });
  const without = calculate([producer, buyer(false)]).houses[1];
  const withPump = calculate([producer, buyer(true)]).houses[1];
  assert.equal(buyer(true).heatPumpKwh, 3000);
  approximately(withPump.consumption, 6000);
  approximately(withPump.months[0].consumption, 250 + 720);
  approximately(withPump.months[6].consumption, 250);
  // Der Pumpenstrom fällt in Monate mit wenig Überschuss. Dadurch kann das Haus weniger Solarstrom kaufen.
  approximately(without.bought, 110 + 250 * 9 + 190 + 110);
  approximately(withPump.bought, 110 + 270 + 305 + 215 + 155 + 3 * 125 + 170 + 215 + 190 + 110);
});

test("wendet die Anwesenheit nur auf den Haushaltstrom an", () => {
  const daytime = (profile, hasHeatPump, month) =>
    calculate([house(6, { kwh: 6000, hasHeatPump, profile })]).houses[0].months[month].daytime;
  // Im Januar braucht der Haushalt 250 kWh und die Wärmepumpe 720 kWh. Im Juli steht die Wärmepumpe still.
  approximately(daytime("low", true, 0), 250 * 0.35 + 720 * 0.5);
  approximately(daytime("high", true, 0), 250 * 0.65 + 720 * 0.5);
  approximately(daytime("high", true, 6), 250 * 0.65);
  approximately(daytime("high", false, 0), 500 * 0.65);
});

test("verlangt einen Wärmepumpenwert, der im Jahresverbrauch Platz hat", () => {
  const pump = (heatPumpKwh, kwh = 5000) => missingFor(house(6, { kwh, hasHeatPump: true, heatPumpKwh })).heatPump;
  assert.equal(pump(3000), false);
  assert.equal(pump(5000), false);
  assert.equal(pump(5001), true);
  assert.equal(pump(null), true);
  assert.equal(missingFor(house(6, { kwh: 1000 })).heatPump, false);
});

test("rechnet mit einem selber eingegebenen Netzstrompreis wie mit einem gleich hohen Tarif", () => {
  const houses = [house(4, { kwp: 30 }), house(6, { kwh: 6000 })];
  const published = calculate(houses);
  const custom = calculate(houses, { tariffYear: "custom", gridPriceRp: getTariffPrice("2026") });
  assert.deepEqual(custom, published);
  const higher = calculate(houses, { tariffYear: "custom", gridPriceRp: 35 });
  approximately(higher.gridRp, 35 * 1.081);
  assert.ok(higher.totalBenefit > published.totalBenefit);
  const empty = calculate(houses, { tariffYear: "custom", gridPriceRp: null });
  assert.equal(empty.status, "incomplete");
  assert.equal(empty.missingSettings, true);
});

test("speichert den eigenen Netzstrompreis und weist ungültige Werte zurück", () => {
  const input = { ...blankState(), tariffYear: "custom", gridPriceRp: 31.5 };
  assert.deepEqual(readState(JSON.parse(JSON.stringify(input))), input);
  assert.throws(() => readState({ ...input, gridPriceRp: 0 }), /Annahmen/);
  assert.throws(() => readState({ ...input, gridPriceRp: "31.5" }), /Annahmen/);
});

test("wendet den MWST-Satz auf Tarif, eigenen Netzstrompreis und Gebühr an", () => {
  const houses = [house(4, { kwp: 30 }), house(6, { kwh: 6000 })];
  const higher = calculate(houses, { vatPercent: 10 });
  approximately(higher.gridRp, 25.76 * 1.1);
  approximately(higher.feeChf, 36 * 1.1);
  const custom = calculate(houses, { tariffYear: "custom", gridPriceRp: 30, vatPercent: 10 });
  approximately(custom.gridRp, 33);
  approximately(custom.feeChf, 36 * 1.1);
  for (const tariffYear of ["2026", "custom"]) {
    const empty = calculate(houses, { tariffYear, gridPriceRp: 30, vatPercent: null });
    assert.equal(empty.status, "incomplete");
    assert.equal(empty.missingSettings, true);
    assert.equal(empty.gridRp, null);
    assert.equal(empty.feeChf, null);
  }
});

test("speichert den MWST-Satz und weist ungültige Werte zurück", () => {
  const input = { ...blankState(), vatPercent: 8.5 };
  assert.deepEqual(readState(JSON.parse(JSON.stringify(input))), input);
  assert.throws(() => readState({ ...input, vatPercent: -1 }), /Annahmen/);
  assert.throws(() => readState({ ...input, vatPercent: undefined }), /Annahmen/);
});
