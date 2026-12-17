"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  calculatePrices, getDefaultTariffYear, parseConsumption,
} = require("./calculator.js");

test("verwendet die veröffentlichten Basistarife mit MWST", () => {
  for (const [year, beforeVat, grid] of [
    ["2026", "25.76", "27.84656"],
    ["2027", "21.48", "23.21988"],
  ]) {
    const prices = calculatePrices(year);
    assert.equal(prices.beforeVatRp.toFixed(2), beforeVat);
    assert.equal(prices.gridRp.toFixed(5), grid);
  }
});

test("wechselt das Standardtarifjahr um Mitternacht in der Schweiz", () => {
  assert.equal(getDefaultTariffYear(new Date("2026-12-31T22:59:59Z")), "2026");
  assert.equal(getDefaultTariffYear(new Date("2026-12-31T23:00:00Z")), "2027");
  assert.equal(getDefaultTariffYear(new Date("2028-01-01T00:00:00Z")), "2027");
});

test("akzeptiert Schweizer Zahlenformate und weist ungültige Werte zurück", () => {
  for (const [input, expected] of [
    ["0", 0], [" 100 ", 100], ["1’200", 1200], ["1'234.5", 1234.5],
    ["1 234,5", 1234.5], ["0,5", 0.5], [".5", 0.5],
  ]) {
    assert.equal(parseConsumption(input), expected);
  }
  for (const input of ["", " ", "-1", "1.2.3", "1’23", "100 kWh", "Infinity", "1e3"]) {
    assert.equal(parseConsumption(input), null);
  }
});
