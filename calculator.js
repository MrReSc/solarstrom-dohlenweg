"use strict";

const solarCalculator = (() => {
  const MONTHLY_FEE = 3;
  // Nur ein Startwert. Der Satz ist in den Annahmen änderbar, damit eine Erhöhung keine Anpassung am Code braucht.
  const DEFAULT_VAT_PERCENT = 8.1;
  // Ein Wert pro Stufe gilt fürs ganze Jahr und gleicht lange Sommertage und kurze Wintertage aus. Abgestimmt sind die Werte
  // auf eine Stundenrechnung der Siedlung mit gemessener Produktion von August 2025 bis Juli 2026 und typischen Tagesverläufen.
  const DAY_SHARES = { low: 0.35, medium: 0.5, high: 0.65 };
  // Eine Wärmepumpe läuft nach Wetter und Steuerung, unabhängig davon ob jemand zuhause ist. Der Wert ist mit derselben
  // Stundenrechnung auf eine Wärmepumpe abgestimmt, die Tag und Nacht gleichmässig läuft. Die gemessene Wärmepumpe am
  // Dohlenweg taugt dafür nicht, weil sie im Herbst und Frühling nachts von Hand ausgeschaltet wird.
  const HEAT_PUMP_DAY_SHARE = 0.4;
  // Geprüft mit den Messwerten einer Anlage am Dohlenweg von Juni 2024 bis November 2026 und mit Satellitendaten für alle
  // Dachrichtungen. Für die ganze Siedlung weichen die Anteile weniger als 1.5 Prozentpunkte ab, der Ertrag von 1000 kWh/kWp
  // liegt rund 4 % unter dem gerechneten Wert. Eigene Anteile pro Haus ändern das Ergebnis kaum und fehlen deshalb.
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

  // Die Abrechnung blickt nach vorne, deshalb gilt der neuste veröffentlichte Tarif auch vor seinem Gültigkeitsbeginn.
  function getDefaultTariffYear() {
    return Object.keys(TARIFFS).at(-1);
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

  const addVat = (amount, vatPercent) => amount + amount * vatPercent / 100;

  // Der Tarif ist wie im Tarifblatt ohne MWST angegeben.
  const getTariffPrice = (tariffYear) =>
    Object.values(TARIFFS[tariffYear].components).reduce((sum, component) => sum + component, 0);

  // Thurplus weist die Gebühr im Preisblatt ohne MWST aus. Verglichen wird sie mit Preisen inklusive MWST.
  const calculateFee = (vatPercent) => addVat(MONTHLY_FEE * MONTH_NAMES.length, vatPercent);

  function roundThreshold(value, round) {
    const hundredths = value * 100;
    const nearest = Math.round(hundredths);
    // Gleicht Darstellungsfehler aus, wenn die rechnerische Grenze bereits auf einem Hundertstel liegt.
    if (Math.abs(hundredths - nearest) <= Math.abs(hundredths) * Number.EPSILON * 8) {
      return nearest / 100;
    }
    return round(hundredths) / 100;
  }

  return {
    TARIFFS, DEFAULT_VAT_PERCENT, DAY_SHARES, HEAT_PUMP_DAY_SHARE, PRODUCTION_SHARES, HEAT_PUMP_SHARES, MONTH_NAMES, MONTHLY_FEE,
    getDefaultTariffYear, parseConsumption, getTariffPrice, addVat, calculateFee, roundThreshold,
  };
})();

if (typeof module !== "undefined") {
  module.exports = solarCalculator;
}
