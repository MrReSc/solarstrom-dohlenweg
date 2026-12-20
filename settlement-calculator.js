"use strict";

const settlementCalculator = (() => {
  const {
    TARIFFS, DAY_SHARES, PRODUCTION_SHARES, HEAT_PUMP_SHARES, MONTH_NAMES, MONTHLY_FEE, getDefaultTariffYear,
    calculatePrices, isCommunitySolarMonth, roundThreshold,
  } = typeof module === "undefined" ? solarCalculator : require("./calculator.js");

  const HOUSE_NUMBERS = [4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 19, 17, 15, 13, 11];
  // Startwerte für neue Besucher, damit sofort ein Ergebnis sichtbar ist. Anlagen und Wärmepumpen sind von aussen
  // erkennbar, die Verbräuche sind grobe Schätzungen und sollen durch die eigenen Werte ersetzt werden.
  // Reihenfolge: Teilnahme, Anlage in kWp (null ohne PV), Profil, Jahresverbrauch, Wärmepumpe in kWh (null ohne).
  const INITIAL_HOUSES = {
    4: [true, 16, "medium", 5000, 2600],
    6: [false, null, "low", 1200, null],
    8: [true, null, "medium", 3500, null],
    10: [true, 8, "medium", 4500, null],
    12: [true, null, "medium", 1500, null],
    14: [true, null, "medium", 1500, null],
    16: [true, 8, "medium", 5000, null],
    18: [true, null, "medium", 2500, null],
    20: [true, null, "medium", 3000, null],
    22: [true, null, "medium", 5000, null],
    24: [true, null, "medium", 2500, null],
    26: [true, 8, "medium", 3000, null],
    19: [true, 8, "medium", 4500, null],
    17: [true, 8, "medium", 4500, null],
    15: [true, null, "low", 5000, null],
    13: [true, 8, "medium", 5000, 3000],
    11: [true, null, "medium", 1200, null],
  };
  // Nur noch für ältere Dateien nötig, die den Verbrauch auch pro Quartal oder Monat enthalten.
  const LEGACY_PERIODS = { year: 1, quarter: 4, month: 12 };
  const VERSION = 6;
  const CUSTOM_TARIFF = "custom";
  const DEFAULT_HEAT_PUMP_KWH = 3000;
  const FEE_CHF = MONTHLY_FEE * MONTH_NAMES.length;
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

  function readLegacyConsumption({ period, consumption }) {
    const valid = typeof period === "string" && Object.hasOwn(LEGACY_PERIODS, period)
      && Object.entries(LEGACY_PERIODS).every(([key, size]) =>
        Array.isArray(consumption?.[key]) && consumption[key].length === size
        && Array.from(consumption[key]).every(isOptionalAmount),
      );
    if (!valid) {
      return undefined;
    }
    const entries = consumption[period];
    // Eine Teilsumme sähe wie ein vollständiger Jahresverbrauch aus. Deshalb bleibt das Feld in diesem Fall leer.
    return entries.includes(null) ? null : entries.reduce((total, value) => total + value, 0);
  }

  function readState(input) {
    const version = input?.version;
    if (![1, 2, 3, 4, 5, VERSION].includes(version)) {
      throw new Error("Die Dateiversion wird nicht unterstützt.");
    }
    const priceRp = version >= 4 ? input.priceRp : null;
    const gridPriceRp = version >= 6 ? input.gridPriceRp : null;
    const knownTariff = typeof input.tariffYear === "string"
      && (Object.hasOwn(TARIFFS, input.tariffYear) || (version >= 6 && input.tariffYear === CUSTOM_TARIFF));
    if (!knownTariff || !isOptionalAmount(gridPriceRp) || gridPriceRp === 0 || !isOptionalAmount(input.feedInRp)
      || !isOptionalAmount(input.yieldKwhPerKwp) || !isOptionalAmount(priceRp)) {
      throw new Error("Tarif oder Rechenannahmen sind ungültig.");
    }
    if (!Array.isArray(input.houses) || input.houses.length !== HOUSE_NUMBERS.length) {
      throw new Error("Die Datei muss alle 17 Adressen enthalten.");
    }

    const houses = new Map();
    for (const house of input.houses) {
      if (!HOUSE_NUMBERS.includes(house?.number) || houses.has(house.number)) {
        throw new Error("Die Datei enthält eine unbekannte oder doppelte Adresse.");
      }
      const { number, hasPv, capacityKwp, profile } = house;
      const active = version === 1 ? true : house.active;
      const consumptionKwh = version >= 4 ? house.consumptionKwh : readLegacyConsumption(house);
      const { hasHeatPump, heatPumpKwh } = version >= 5 ? house : { hasHeatPump: false, heatPumpKwh: DEFAULT_HEAT_PUMP_KWH };
      if (typeof active !== "boolean" || typeof hasPv !== "boolean" || !isOptionalAmount(capacityKwp) || capacityKwp === 0
        || typeof profile !== "string" || !Object.hasOwn(DAY_SHARES, profile)
        || !isOptionalAmount(consumptionKwh) || typeof hasHeatPump !== "boolean" || !isOptionalAmount(heatPumpKwh)) {
        throw new Error(`Die Angaben für Dohlenweg ${number} sind ungültig.`);
      }
      houses.set(number, { number, active, hasPv, capacityKwp, profile, consumptionKwh, hasHeatPump, heatPumpKwh });
    }

    return {
      version: VERSION, tariffYear: input.tariffYear, gridPriceRp, feedInRp: input.feedInRp, yieldKwhPerKwp: input.yieldKwhPerKwp,
      priceRp,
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

  function monthlyConsumption({ consumptionKwh, hasHeatPump, heatPumpKwh }, month) {
    const heatPump = hasHeatPump ? heatPumpKwh : 0;
    return (consumptionKwh - heatPump) / MONTH_NAMES.length + heatPump * HEAT_PUMP_SHARES[month] / 100;
  }

  function addFlows(total, flow) {
    for (const key of FLOW_KEYS) {
      total[key] += flow[key];
    }
    return total;
  }

  function allocatePurchases(houses, available, totalDemand) {
    if (available === totalDemand) {
      return { purchases: houses.map(({ demand }) => demand), allocation: null };
    }
    if (available === 0) {
      return { purchases: houses.map(() => 0), allocation: null };
    }

    const eligible = houses.filter(({ demand }) => demand > 0)
      .map(({ consumption, demand }) => ({ consumption, demand, limit: demand / consumption }))
      .sort((left, right) => left.limit - right.limit);
    let remaining = available;
    let weight = eligible.reduce((total, { consumption }) => total + consumption, 0);

    // Sobald ein Haus seinen Restbedarf deckt, teilen sich die übrigen Häuser den frei werdenden Anteil.
    for (const { consumption, demand, limit } of eligible) {
      if (remaining / weight <= limit) {
        break;
      }
      remaining -= demand;
      weight -= consumption;
    }
    const share = weight > 0 ? remaining / weight : 0;
    return {
      purchases: houses.map(({ consumption, demand }) => Math.min(demand, consumption * share)),
      allocation: { remaining, weight, share },
    };
  }

  function savingsAt(house, priceRp, gridRp, feedInRp) {
    return (house.sold * (priceRp - feedInRp) + house.bought * (gridRp - priceRp)) / 100 - FEE_CHF;
  }

  function smallestBenefitAt(houses, priceRp, gridRp, feedInRp) {
    return houses.map((house) => ({ number: house.number, benefit: savingsAt(house, priceRp, gridRp, feedInRp) }))
      .reduce((smallest, entry) => entry.benefit < smallest.benefit ? entry : smallest);
  }

  function boundsFor(houses, gridRp, feedInRp) {
    const minimum = { value: 0, numbers: [] };
    const maximum = { value: gridRp, numbers: [] };
    const uncovered = [];

    for (const house of houses) {
      const slope = house.sold - house.bought;
      const differenceAtZero = savingsAt(house, 0, gridRp, feedInRp);
      // Fast identische Kauf- und Verkaufsmengen können sich wegen der Gleitkommaarithmetik leicht unterscheiden.
      if (Math.abs(slope) <= Math.max(house.sold, house.bought) * Number.EPSILON * 8) {
        if (differenceAtZero < -1e-9) {
          uncovered.push(house.number);
        }
        continue;
      }

      const bound = -differenceAtZero * 100 / slope;
      const limit = slope > 0 ? minimum : maximum;
      const stricter = slope > 0 ? bound > limit.value : bound < limit.value;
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

  function annualCosts(house, priceRp, gridRp, feedInRp) {
    const without = ((house.consumption - house.own) * gridRp - (house.production - house.own) * feedInRp) / 100;
    const withCommunity = (house.grid * gridRp + (house.bought - house.sold) * priceRp - house.fedIn * feedInRp) / 100 + FEE_CHF;
    const benefit = savingsAt(house, priceRp, gridRp, feedInRp);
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

  function balancedPrice(houses, bounds, gridRp, feedInRp) {
    const first = Math.round(bounds.firstPrice * 100);
    const last = Math.round(bounds.lastPrice * 100);
    const lines = houses.map((house) => ({
      atZero: savingsAt(house, 0, gridRp, feedInRp),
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

  const gridPriceFor = ({ tariffYear, gridPriceRp }) =>
    tariffYear === CUSTOM_TARIFF ? gridPriceRp : calculatePrices(tariffYear).gridRp;

  function calculateSettlement({ houses, tariffYear, gridPriceRp = null, feedInRp, yieldKwhPerKwp, priceRp = null }) {
    const activeHouses = houses.filter((house) => house.active !== false);
    const missing = activeHouses.filter((house) => Object.values(missingFor(house)).some(Boolean)).map(({ number }) => number);
    const gridRp = gridPriceFor({ tariffYear, gridPriceRp });
    const missingSettings = !isAmount(gridRp) || !isAmount(feedInRp) || !isAmount(yieldKwhPerKwp);
    if (!activeHouses.length) {
      return { status: "no-participants", gridRp };
    }
    if (missing.length || missingSettings) {
      return { status: "incomplete", missing, missingSettings, gridRp, activeCount: activeHouses.length };
    }

    const parties = activeHouses.map((house) => ({
      number: house.number, hasPv: house.hasPv,
      production: house.hasPv ? house.capacityKwp * yieldKwhPerKwp : 0,
      consumption: MONTH_NAMES.map((_, month) => monthlyConsumption(house, month)), dayShare: DAY_SHARES[house.profile], annual: newTotals(), months: [],
    }));

    const months = MONTH_NAMES.map((name, month) => {
      const data = parties.map((party) => {
        const production = party.production * (PRODUCTION_SHARES[month] / 100);
        const consumption = party.consumption[month];
        const daytime = consumption * party.dayShare;
        const own = Math.min(production, daytime);
        return { consumption, daytime, production, own, supply: production - own, demand: daytime - own };
      });
      const supply = data.reduce((total, flow) => total + flow.supply, 0);
      const demand = data.reduce((total, flow) => total + flow.demand, 0);
      const shared = isCommunitySolarMonth(month) ? Math.min(supply, demand) : 0;
      const supplyShare = supply > 0 ? shared / supply : 0;
      const { purchases, allocation } = allocatePurchases(data, shared, demand);

      return data.reduce((total, { consumption, daytime, production, own, supply, demand }, index) => {
        const sold = supply * supplyShare;
        const bought = purchases[index];
        const flow = {
          consumption, daytime, production, own, supply, demand, bought, sold,
          grid: consumption - own - bought, fedIn: supply - sold,
        };
        parties[index].months.push(flow);
        addFlows(parties[index].annual, flow);
        return addFlows(total, flow);
      }, { name, allocation, ...newTotals() });
    });

    const annual = months.reduce(addFlows, newTotals());
    const totals = parties.map(({ number, hasPv, annual, months }) => ({ number, hasPv, months, ...annual }));
    const bounds = annual.sold > 0 ? boundsFor(totals, gridRp, feedInRp) : null;
    let status = "feasible";
    if (!bounds) {
      status = "no-trade";
    } else if (bounds.uncovered.length) {
      status = "uncovered";
    } else if (bounds.firstPrice > bounds.lastPrice) {
      status = bounds.minimum.value > bounds.maximum.value ? "conflict" : "precision";
    }
    const fairPriceRp = status === "feasible" ? balancedPrice(totals, bounds, gridRp, feedInRp) : null;
    const chosenPriceRp = choosePrice(priceRp, fairPriceRp, gridRp, feedInRp);
    const results = totals.map((house) => ({ ...house, ...annualCosts(house, chosenPriceRp, gridRp, feedInRp) }));

    return {
      status, gridRp, feedInRp, fairPriceRp, chosenPriceRp, bounds, months, annual,
      houses: results,
      positiveCount: results.filter(({ benefit }) => isWorthwhile(benefit)).length,
      totalBenefit: results.reduce((total, { benefit }) => total + benefit, 0),
    };
  }

  return { HOUSE_NUMBERS, FEE_CHF, CUSTOM_TARIFF, gridPriceFor, initialState, emptyState, readState, isAmount, isWorthwhile, isHeatPumpTooHigh, missingFor, smallestBenefitAt, calculateSettlement };
})();

if (typeof module !== "undefined") {
  module.exports = settlementCalculator;
}
