"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  addVat, calculateFee, getTariffPrice, getDefaultTariffYear, parseConsumption,
} = require("./calculator.js");

test("verwendet die veröffentlichten Basistarife mit MWST", () => {
  for (const [year, beforeVat, grid] of [
    ["2026", "25.76", "27.84656"],
    ["2027", "21.48", "23.21988"],
  ]) {
    assert.equal(getTariffPrice(year).toFixed(2), beforeVat);
    assert.equal(addVat(getTariffPrice(year), 8.1).toFixed(5), grid);
  }
});

test("rechnet Preise und Gebühr mit dem angegebenen MWST-Satz", () => {
  assert.equal(calculateFee(8.1).toFixed(3), "38.916");
  assert.equal(calculateFee(0), 36);
  assert.equal(addVat(20, 0), 20);
  assert.equal(addVat(20, 10), 22);
});

test("verwendet den neusten Thurplus Tarif als Standard", () => {
  assert.equal(getDefaultTariffYear(), "2027");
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
