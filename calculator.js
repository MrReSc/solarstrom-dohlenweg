"use strict";

const solarCalculator = (() => {
  const MONTHLY_FEE = 3;
  const VAT_RATE = 0.081;
  const DAY_SHARES = { low: 0.25, medium: 0.5, high: 0.75 };
  const PRODUCTION_SHARES = [2, 4, 8, 11, 13, 14, 14, 12, 10, 7, 3, 2];
  // Die Anteile stammen aus den Messwerten einer Wärmepumpe am Dohlenweg von September 2025 bis August 2026. Sie sind aus
  // dem Diagramm abgelesen und auf ganze Prozent gerundet. Die Häuser sind ähnlich gebaut, deshalb gelten sie für alle.
  const HEAT_PUMP_SHARES = [24, 13, 12, 6, 2, 0, 0, 0, 3, 6, 15, 19];
  const MONTH_NAMES = [
    "Januar", "Februar", "März", "April", "Mai", "Juni",
    "Juli", "August", "September", "Oktober", "November", "Dezember",
  ];
  const TARIFFS = {
    "2026": {
      validFrom: "2026-01-01",
      source: "https://www.thurplus.ch/public/upload/assets/1020/Stromtarif%20per%2001.01.2026.pdf?fp=1770298817330",
      components: { energy: 12.90, grid: 8.60, local: 1.23, swissgrid: 0.73, federal: 2.30 },
    },
    "2027": {
      validFrom: "2027-01-01",
      source: "https://www.thurplus.ch/public/upload/assets/1133/Stromtarife%20per%2001.01.2027.pdf?fp=1787905495427",
      components: { energy: 10.70, grid: 6.70, local: 1.23, swissgrid: 0.55, federal: 2.30 },
    },
  };

  function getDefaultTariffYear(now = new Date()) {
    const parts = new Intl.DateTimeFormat("de-CH", {
      year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Zurich",
    }).formatToParts(now);
    const date = ["year", "month", "day"]
      .map((type) => parts.find((part) => part.type === type).value)
      .join("-");

    const years = Object.keys(TARIFFS);
    return years.findLast((year) => TARIFFS[year].validFrom <= date) ?? years[0];
  }

  function parseConsumption(input) {
    const text = input.trim();
    const ungrouped = /^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/;
    const grouped = /^\d{1,3}(?:['’\u00a0\u202f ]\d{3})+(?:[.,]\d*)?$/;

    if (!ungrouped.test(text) && !grouped.test(text)) {
      return null;
    }

    const value = Number(text.replace(/['’\u00a0\u202f ]/g, "").replace(",", "."));
    return Number.isFinite(value) ? value : null;
  }

  function calculatePrices(tariffYear) {
    const { components } = TARIFFS[tariffYear];
    const beforeVatRp = Object.values(components).reduce((sum, component) => sum + component, 0);
    return { beforeVatRp, gridRp: beforeVatRp + beforeVatRp * VAT_RATE };
  }

  function isCommunitySolarMonth(monthIndex) {
    return monthIndex >= 1 && monthIndex <= 9;
  }

  function roundThreshold(value, round) {
    const hundredths = value * 100;
    const nearest = Math.round(hundredths);
    // Gleicht Darstellungsfehler aus, wenn die rechnerische Grenze bereits auf einem Hundertstel liegt.
    if (Math.abs(hundredths - nearest) <= Math.abs(hundredths) * Number.EPSILON) {
      return nearest / 100;
    }
    return round(hundredths) / 100;
  }

  return {
    TARIFFS, VAT_RATE, DAY_SHARES, PRODUCTION_SHARES, HEAT_PUMP_SHARES, MONTH_NAMES, MONTHLY_FEE,
    getDefaultTariffYear, parseConsumption, calculatePrices, isCommunitySolarMonth, roundThreshold,
  };
})();

if (typeof module !== "undefined") {
  module.exports = solarCalculator;
}
