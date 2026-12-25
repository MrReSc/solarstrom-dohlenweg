"use strict";

const settlementCalculator = (() => {
  const {
    TARIFFS, DEFAULT_VAT_PERCENT, DAY_SHARES, HEAT_PUMP_DAY_SHARE, PRODUCTION_SHARES, HEAT_PUMP_SHARES, MONTH_NAMES,
    getDefaultTariffYear, getTariffPrice, addVat, calculateFee, roundThreshold,
  } = typeof module === "undefined" ? solarCalculator : require("./calculator.js");

  const HOUSE_NUMBERS = [4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 19, 17, 15, 13, 11];
  // Startwerte für neue Besucher, damit sofort ein Ergebnis sichtbar ist. Die Leistungen stammen aus dem
  // öffentlichen Register der Elektrizitätsproduktionsanlagen des Bundes (map.geo.admin.ch, Stand Dezember 2026).
  // Wärmepumpen sind von aussen erkennbar, die Verbräuche sind grobe Schätzungen und sollen durch die eigenen Werte ersetzt werden.
  // Reihenfolge: Teilnahme, Anlage in kWp (null ohne PV), Profil, Jahresverbrauch, Wärmepumpe in kWh (null ohne).
  const INITIAL_HOUSES = {
    4: [true, 14.69, "high", 5000, 2600],
    6: [false, null, "low", 1200, null],
    8: [true, null, "medium", 3500, null],
    10: [true, 8.6, "medium", 4500, null],
    12: [true, null, "medium", 1500, null],
    14: [true, null, "medium", 1500, null],
    16: [true, 8.63, "medium", 5000, null],
    18: [true, null, "medium", 2500, null],
    20: [true, null, "medium", 3000, null],
    22: [true, null, "medium", 5000, null],
    24: [true, null, "medium", 2500, null],
    26: [true, 9.24, "medium", 3000, null],
    19: [true, 7.98, "medium", 4500, null],
    17: [true, 7.98, "medium", 4500, null],
    15: [true, null, "low", 5000, null],
    13: [true, 9.48, "medium", 5000, 3000],
    11: [true, null, "medium", 1200, null],
  };
  const VERSION = 7;
  const CUSTOM_TARIFF = "custom";
  const DEFAULT_HEAT_PUMP_KWH = 3000;
  const FLOW_KEYS = ["consumption", "daytime", "production", "own", "supply", "demand", "bought", "sold", "grid", "fedIn"];
  const newTotals = () => Object.fromEntries(FLOW_KEYS.map((key) => [key, 0]));
  const isAmount = (value) => Number.isFinite(value) && value >= 0 && Number.isSafeInteger(Math.ceil(value));
  const isOptionalAmount = (value) => value === null || isAmount(value);

  function initialState() {
    return {
      version: VERSION,
      tariffYear: getDefaultTariffYear(),
      // Der eigene Netzstrompreis bleibt auch beim Wechsel auf einen Thurplus Tarif erhalten.
      gridPriceRp: null,
      vatPercent: DEFAULT_VAT_PERCENT,
      feedInRp: 8,
      yieldKwhPerKwp: 1000,
      // Ohne eigene Wahl folgt der Preis dem fairen Preis, auch wenn sich die Angaben der Häuser ändern.
      priceRp: null,
      houses: HOUSE_NUMBERS.map((number) => {
        const [active, capacityKwp, profile, consumptionKwh, heatPumpKwh] = INITIAL_HOUSES[number];
        return {
          number, active, hasPv: capacityKwp !== null, capacityKwp, profile, consumptionKwh,
          hasHeatPump: heatPumpKwh !== null, heatPumpKwh: heatPumpKwh ?? DEFAULT_HEAT_PUMP_KWH,
        };
      }),
    };
  }

  function emptyState() {
    const state = initialState();
    // Alle Häuser bleiben dabei, damit die Rechnung jedes Haus als offen meldet und so durch die Eingabe führt.
    state.houses = state.houses.map((house) => ({
      ...house, active: true, hasPv: false, capacityKwp: null, profile: "medium", consumptionKwh: null,
      hasHeatPump: false, heatPumpKwh: DEFAULT_HEAT_PUMP_KWH,
    }));
    return state;
  }

  function readState(input) {
    if (input?.version !== VERSION) {
      throw new Error("Die Dateiversion passt nicht zu diesem Rechner.");
    }
    const { tariffYear, gridPriceRp, vatPercent, feedInRp, yieldKwhPerKwp, priceRp } = input;
    const knownTariff = typeof tariffYear === "string" && (Object.hasOwn(TARIFFS, tariffYear) || tariffYear === CUSTOM_TARIFF);
    if (!knownTariff || !isOptionalAmount(gridPriceRp) || gridPriceRp === 0 || !isOptionalAmount(vatPercent) || !isOptionalAmount(feedInRp)
      || !isOptionalAmount(yieldKwhPerKwp) || !isOptionalAmount(priceRp)) {
      throw new Error("Die Annahmen oder der Solarstrompreis sind ungültig.");
    }
    if (!Array.isArray(input.houses) || input.houses.length !== HOUSE_NUMBERS.length) {
      throw new Error("Die Datei muss alle 17 Häuser enthalten.");
    }

    const houses = new Map();
    for (const house of input.houses) {
      if (!HOUSE_NUMBERS.includes(house?.number) || houses.has(house.number)) {
        throw new Error("Die Datei enthält ein unbekanntes oder doppeltes Haus.");
      }
      const { number, active, hasPv, capacityKwp, profile, consumptionKwh, hasHeatPump, heatPumpKwh } = house;
      if (typeof active !== "boolean" || typeof hasPv !== "boolean" || !isOptionalAmount(capacityKwp) || capacityKwp === 0
        || typeof profile !== "string" || !Object.hasOwn(DAY_SHARES, profile)
        || !isOptionalAmount(consumptionKwh) || typeof hasHeatPump !== "boolean" || !isOptionalAmount(heatPumpKwh)) {
        throw new Error(`Die Angaben für Dohlenweg ${number} sind ungültig.`);
      }
      houses.set(number, { number, active, hasPv, capacityKwp, profile, consumptionKwh, hasHeatPump, heatPumpKwh });
    }

    return {
      version: VERSION, tariffYear, gridPriceRp, vatPercent, feedInRp, yieldKwhPerKwp, priceRp,
      houses: HOUSE_NUMBERS.map((number) => houses.get(number)),
    };
  }

  // Die Wärmepumpe ist im Jahresverbrauch enthalten. Ein grösserer Wert ergäbe einen negativen Haushaltsverbrauch.
  const isHeatPumpTooHigh = ({ hasHeatPump, heatPumpKwh, consumptionKwh }) =>
    hasHeatPump && isAmount(heatPumpKwh) && isAmount(consumptionKwh) && heatPumpKwh > consumptionKwh;

  function missingFor(house) {
    return {
      consumption: !isAmount(house.consumptionKwh),
      capacity: house.hasPv && !(isAmount(house.capacityKwp) && house.capacityKwp > 0),
      heatPump: house.hasHeatPump && (!isAmount(house.heatPumpKwh) || isHeatPumpTooHigh(house)),
    };
  }

  function monthlyConsumption({ consumptionKwh, hasHeatPump, heatPumpKwh, profile }, month) {
    const annualHeatPump = hasHeatPump ? heatPumpKwh : 0;
    const household = (consumptionKwh - annualHeatPump) / MONTH_NAMES.length;
    const heatPump = annualHeatPump * HEAT_PUMP_SHARES[month] / 100;
    return {
      consumption: household + heatPump,
      daytime: household * DAY_SHARES[profile] + heatPump * HEAT_PUMP_DAY_SHARE,
    };
  }

  function addFlows(total, flow) {
    for (const key of FLOW_KEYS) {
      total[key] += flow[key];
    }
    return total;
  }

  function savingsAt(house, priceRp, { gridRp, feedInRp, feeChf }) {
    return (house.sold * (priceRp - feedInRp) + house.bought * (gridRp - priceRp)) / 100 - feeChf;
  }

  function smallestBenefitAt(houses, priceRp, terms) {
    return houses.map((house) => ({ number: house.number, benefit: savingsAt(house, priceRp, terms) }))
      .reduce((smallest, entry) => entry.benefit < smallest.benefit ? entry : smallest);
  }

  // Verkauft ein Haus mehr als es kauft, braucht es einen Mindestpreis. Sonst darf der Preis nicht zu hoch sein.
  function priceLimitFor(house, terms) {
    const slope = house.sold - house.bought;
    // Fast identische Kauf- und Verkaufsmengen können sich wegen der Gleitkommaarithmetik leicht unterscheiden.
    if (Math.abs(slope) <= Math.max(house.sold, house.bought) * Number.EPSILON * 8) {
      return null;
    }
    return { isMinimum: slope > 0, value: -savingsAt(house, 0, terms) * 100 / slope };
  }

  function boundsFor(houses, terms) {
    const minimum = { value: 0, numbers: [] };
    const maximum = { value: terms.gridRp, numbers: [] };
    const uncovered = [];

    for (const house of houses) {
      const priceLimit = priceLimitFor(house, terms);
      if (!priceLimit) {
        if (savingsAt(house, 0, terms) < -1e-9) {
          uncovered.push(house.number);
        }
        continue;
      }

      const { isMinimum, value: bound } = priceLimit;
      const limit = isMinimum ? minimum : maximum;
      const stricter = isMinimum ? bound > limit.value : bound < limit.value;
      if (Math.abs(bound - limit.value) < 1e-9) {
        limit.numbers.push(house.number);
      } else if (stricter) {
        limit.numbers = [house.number];
      }
      if (stricter) {
        limit.value = bound;
      }
    }

    return {
      minimum, maximum, uncovered,
      firstPrice: roundThreshold(minimum.value, Math.ceil),
      lastPrice: roundThreshold(maximum.value, Math.floor),
    };
  }

  function annualCosts(house, priceRp, terms) {
    const { gridRp, feedInRp, feeChf } = terms;
    const without = ((house.consumption - house.own) * gridRp - (house.production - house.own) * feedInRp) / 100;
    const withCommunity = (house.grid * gridRp + (house.bought - house.sold) * priceRp - house.fedIn * feedInRp) / 100 + feeChf;
    const benefit = savingsAt(house, priceRp, terms);
    return { without, withCommunity, benefit: Math.abs(benefit) < 1e-9 ? 0 : benefit };
  }

  // Unter einem halben Rappen wäre der angezeigte Vorteil null. Ein solches Haus gilt deshalb nicht als Gewinner.
  const isWorthwhile = (benefit) => benefit >= 0.005;

  function choosePrice(priceRp, fairPriceRp, gridRp, feedInRp) {
    const lowest = Math.min(feedInRp, gridRp);
    if (priceRp !== null) {
      // Ein gespeicherter Preis kann nach einem Tarifwechsel ausserhalb des sinnvollen Bereichs liegen.
      return Math.min(Math.max(priceRp, lowest), gridRp);
    }
    return fairPriceRp ?? Math.round((lowest + gridRp) * 5) / 10;
  }

  function balancedPrice(houses, bounds, terms) {
    const first = Math.round(bounds.firstPrice * 100);
    const last = Math.round(bounds.lastPrice * 100);
    const lines = houses.map((house) => ({
      atZero: savingsAt(house, 0, terms),
      perStep: (house.sold - house.bought) / 10000,
    }));
    const minimumAt = (step) => Math.min(...lines.map(({ atZero, perStep }) => atZero + perStep * step));

    // Der kleinste Vorteil aus linearen Rechnungen ist konkav. Nach dem Maximum kann er nur noch sinken.
    let low = first;
    let high = last;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (minimumAt(middle) < minimumAt(middle + 1)) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }

    // Bei mehreren gleich guten Preisen bevorzugen wir den zur Mitte der Spanne nächstliegenden.
    const best = minimumAt(low);
    high = Math.max(low, Math.round((first + last) / 2));
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (minimumAt(middle) >= best) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return low / 100;
  }

  // Auch der eigene Preis wird ohne MWST eingegeben, damit der Satz für alle Tarife gleich wirkt.
  function gridPriceFor({ tariffYear, gridPriceRp, vatPercent }) {
    const beforeVatRp = tariffYear === CUSTOM_TARIFF ? gridPriceRp : getTariffPrice(tariffYear);
    return isAmount(beforeVatRp) && isAmount(vatPercent) ? addVat(beforeVatRp, vatPercent) : null;
  }

  function calculateSettlement({ houses, tariffYear, gridPriceRp = null, vatPercent, feedInRp, yieldKwhPerKwp, priceRp = null }) {
    const activeHouses = houses.filter((house) => house.active !== false);
    const missing = activeHouses.filter((house) => Object.values(missingFor(house)).some(Boolean)).map(({ number }) => number);
    const gridRp = gridPriceFor({ tariffYear, gridPriceRp, vatPercent });
    const feeChf = isAmount(vatPercent) ? calculateFee(vatPercent) : null;
    const terms = { gridRp, feedInRp, feeChf };
    const missingSettings = !isAmount(gridRp) || !isAmount(feeChf) || !isAmount(feedInRp) || !isAmount(yieldKwhPerKwp);
    if (!activeHouses.length) {
      return { status: "no-participants", gridRp, feeChf };
    }
    if (missing.length || missingSettings) {
      return { status: "incomplete", missing, missingSettings, gridRp, feeChf, activeCount: activeHouses.length };
    }

    // Die Daten folgen der Reihenfolge entlang der Strasse. In Tabellen und Rechnungen findet man ein Haus schneller nach Nummer.
    const parties = [...activeHouses].sort((left, right) => left.number - right.number).map((house) => ({
      number: house.number, hasPv: house.hasPv,
      production: house.hasPv ? house.capacityKwp * yieldKwhPerKwp : 0,
      demands: MONTH_NAMES.map((_, month) => monthlyConsumption(house, month)), annual: newTotals(), months: [],
    }));

    const months = MONTH_NAMES.map((name, month) => {
      const data = parties.map((party) => {
        const production = party.production * (PRODUCTION_SHARES[month] / 100);
        const { consumption, daytime } = party.demands[month];
        const own = Math.min(production, daytime);
        return { consumption, daytime, production, own, supply: production - own, demand: daytime - own };
      });
      const supply = data.reduce((total, flow) => total + flow.supply, 0);
      const demand = data.reduce((total, flow) => total + flow.demand, 0);
      const shared = Math.min(supply, demand);
      const supplyShare = supply > 0 ? shared / supply : 0;
      // Der Vertrag verteilt nach dem gleichzeitigen Verbrauch. Der Bedarf in den Solarstunden kommt dem am nächsten.
      const demandShare = demand > 0 ? shared / demand : 0;

      return data.reduce((total, { consumption, daytime, production, own, supply, demand }, index) => {
        const sold = supply * supplyShare;
        const bought = demand * demandShare;
        const flow = {
          consumption, daytime, production, own, supply, demand, bought, sold,
          grid: consumption - own - bought, fedIn: supply - sold,
        };
        parties[index].months.push(flow);
        addFlows(parties[index].annual, flow);
        return addFlows(total, flow);
      }, { name, ...newTotals() });
    });

    const annual = months.reduce(addFlows, newTotals());
    const totals = parties.map(({ number, hasPv, annual, months }) => ({ number, hasPv, months, ...annual }));
    const bounds = annual.sold > 0 ? boundsFor(totals, terms) : null;
    let status = "feasible";
    if (!bounds) {
      status = "no-trade";
    } else if (bounds.uncovered.length) {
      status = "uncovered";
    } else if (bounds.firstPrice > bounds.lastPrice) {
      status = bounds.minimum.value > bounds.maximum.value ? "conflict" : "precision";
    }
    const fairPriceRp = status === "feasible" ? balancedPrice(totals, bounds, terms) : null;
    const chosenPriceRp = choosePrice(priceRp, fairPriceRp, gridRp, feedInRp);
    const results = totals.map((house) => ({ ...house, ...annualCosts(house, chosenPriceRp, terms) }));

    return {
      status, ...terms, fairPriceRp, chosenPriceRp, bounds, months, annual,
      houses: results,
      positiveCount: results.filter(({ benefit }) => isWorthwhile(benefit)).length,
      totalBenefit: results.reduce((total, { benefit }) => total + benefit, 0),
    };
  }

  return { HOUSE_NUMBERS, CUSTOM_TARIFF, initialState, emptyState, readState, isAmount, isWorthwhile, isHeatPumpTooHigh, missingFor, savingsAt, priceLimitFor, smallestBenefitAt, calculateSettlement };
})();

if (typeof module !== "undefined") {
  module.exports = settlementCalculator;
}
