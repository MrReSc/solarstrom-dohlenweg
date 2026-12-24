"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { initialState, calculateSettlement } = require("./settlement-calculator.js");
const { explain } = require("./explanation.js");

// Die Tests sollen nicht von den geschätzten Startwerten abhängen, die sich jederzeit ändern dürfen.
function blankState() {
  const state = { ...initialState(), vatPercent: 8.1 };
  state.houses = state.houses.map((house) => ({
    ...house, active: true, capacityKwp: null, profile: "medium", consumptionKwh: null, hasHeatPump: false, heatPumpKwh: 3000,
  }));
  return state;
}

// Jeder Eintrag enthält Anlagengrösse, Jahresverbrauch und optional das Profil.
function scenario(entries, overrides = {}) {
  const state = { ...blankState(), tariffYear: "2026", ...overrides };
  state.houses = state.houses.map((house) => {
    const [kwp, consumptionKwh, profile = "medium"] = entries[house.number] ?? [];
    return { ...house, active: house.number in entries, hasPv: kwp > 0, capacityKwp: kwp || null, consumptionKwh, profile };
  });
  return state;
}

const stepsFor = (state, number, month = 5) =>
  explain(state, calculateSettlement(state), number, month).flatMap(({ steps }) => steps);
const linesFor = (state, number, key, month) => stepsFor(state, number, month).find((step) => step.key === key)
  .parts.flatMap(({ lines }) => lines ?? []).join("\n");

test("zeigt die Rechnung eines Verkäufers und eines Käufers mit den aktuellen Angaben", () => {
  const state = scenario({ 4: [8, 1200], 6: [0, 1200] });
  assert.match(linesFor(state, 4, "grid"), /25\.76 × \(1 \+ 0\.081\) = 27\.84656/);
  assert.match(linesFor(state, 4, "production"), /8 kWp × 1[’']000 kWh\/kWp × 14 % = 1[’']120 kWh/);
  assert.match(linesFor(state, 4, "trade"), /= 50 kWh/);
  assert.match(linesFor(state, 6, "trade"), /50 × 100 % = 50 kWh/);
  assert.match(linesFor(state, 6, "costs"), /600 × \(27\.84656 − 17\.92\)\] ÷ 100 − 38\.92 = CHF 20\.64/);
  assert.match(linesFor(state, 4, "fee"), /3\.00 × 12 × \(1 \+ 0\.081\) = CHF 38\.92/);
  assert.match(linesFor(state, 4, "price"), /Fairer Preis = 17\.92/);
  assert.match(linesFor(state, 4, "shared", 0), /kleinerer Wert von \(110, 50\) = 50 kWh/);
});

test("zeigt den Verbrauch der Wärmepumpe getrennt vom Haushalt", () => {
  const state = scenario({ 4: [8, 1200], 6: [0, 6000] });
  state.houses.find(({ number }) => number === 6).hasHeatPump = true;
  const lines = linesFor(state, 6, "demand", 0);
  assert.match(lines, /3[’']000 × 24 % = 720 kWh/);
  assert.match(lines, /250 \+ 720 = 970 kWh/);
});

test("erklärt die Zuteilung bei knappem Strom", () => {
  const state = scenario({ 4: [2, 0], 6: [0, 4800, "low"], 8: [0, 4800, "high"] });
  const lines = linesFor(state, 8, "trade");
  // Im Juni sind 280 kWh vorhanden. Haus 6 braucht davon 100 und Haus 8 300 kWh.
  assert.match(lines, /Kaufanteil = 280 ÷ 400 = 70 %/);
  assert.match(lines, /300 × 70 % = 210 kWh$/);
});

test("liefert für jedes Haus, jeden Monat und jeden Ausgang vollständige Schritte", () => {
  const scenarios = [
    { 4: [8, 1200], 6: [0, 9600], 10: [2, 2400] },
    { 4: [8, 1200], 6: [0, 200] },
    { 6: [0, 1200] },
    { 4: [8, 1200], 6: [0, 1200], 8: [0, 0] },
  ];
  const expected = ["feasible", "conflict", "no-trade", "uncovered"];
  for (const [index, entries] of scenarios.entries()) {
    const state = scenario(entries, { priceRp: 12 });
    assert.equal(calculateSettlement(state).status, expected[index]);
    for (const number of Object.keys(entries).map(Number)) {
      for (let month = 0; month < 12; month++) {
        const steps = stepsFor(state, number, month);
        assert.equal(steps.length, 12);
        for (const { title, text, result, parts } of steps) {
          assert.ok(title && text && result && parts.length);
          assert.ok(parts.every(({ formula, lines, table }) => formula && (lines?.length || table)));
          assert.doesNotMatch(JSON.stringify([result, parts.map(({ lines }) => lines ?? [])]), /NaN|undefined|null|Infinity|∞/);
        }
      }
    }
  }
});

test("zeigt Erklärung und Formel auch bei unvollständigen Angaben", () => {
  const steps = stepsFor(blankState(), 4);
  assert.equal(steps.length, 12);
  assert.ok(steps.slice(0, 2).every(({ result, parts }) => result && parts[0].lines));
  assert.ok(steps.slice(2).every(({ result, parts }) =>
    result === null && parts.every(({ formula, lines, table }) => formula && !lines && !table)));
});

test("zeigt die Monatswerte als Tabelle, deren Summe in die Jahreskosten eingeht", () => {
  const state = scenario({ 4: [8, 1200], 6: [0, 1200] });
  const { table } = stepsFor(state, 6).find(({ key }) => key === "year").parts[0];
  const column = table.columns.indexOf("Gekauft");
  assert.equal(table.rows.length, 12);
  assert.equal(table.rows.reduce((total, { values }) => total + Number(values[column]), 0), 600);
  assert.equal(table.total.values[column], "600");
});

test("erklärt den selber eingegebenen Netzstrompreis ohne Tarifbestandteile", () => {
  const entries = { 4: [8, 1200], 6: [0, 1200] };
  const [step] = stepsFor(scenario(entries, { tariffYear: "custom", gridPriceRp: 31.5 }), 4);
  assert.equal(step.result, "34.05 Rp./kWh");
  assert.equal(step.parts[0].formula, "Netzstrompreis = eigene Eingabe × (1 + MWST)");
  assert.deepEqual(step.parts[0].lines, ["Netzstrompreis = 31.50 × (1 + 0.081) = 34.0515 Rp./kWh"]);
  const [empty] = stepsFor(scenario(entries, { tariffYear: "custom", gridPriceRp: null }), 4);
  assert.equal(empty.result, null);
});

test("lässt Netzstrompreis und Gebühr ohne MWST-Satz offen", () => {
  const steps = stepsFor(scenario({ 4: [8, 1200], 6: [0, 1200] }, { vatPercent: null }), 4);
  assert.ok(steps.every(({ result, parts }) => result === null && parts.every(({ lines }) => !lines)));
});
