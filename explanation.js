"use strict";

const calculationExplanation = (() => {
  const { TARIFFS, VAT_RATE, DAY_SHARES, PRODUCTION_SHARES, HEAT_PUMP_SHARES, MONTH_NAMES, calculatePrices, isCommunitySolarMonth } =
    typeof module === "undefined" ? solarCalculator : require("./calculator.js");
  const { FEE_CHF, CUSTOM_TARIFF, smallestBenefitAt } =
    typeof module === "undefined" ? settlementCalculator : require("./settlement-calculator.js");

  const formatter = (minimumFractionDigits, maximumFractionDigits) => {
    const format = new Intl.NumberFormat("de-CH", { minimumFractionDigits, maximumFractionDigits });
    return (value) => {
      const text = format.format(Math.abs(value));
      // Ein gerundeter Betrag von null soll kein Minuszeichen tragen.
      return value < 0 && /[1-9]/.test(text) ? `−${text}` : text;
    };
  };
  const kwh = formatter(0, 2);
  const wholeKwh = formatter(0, 0);
  const chf = formatter(2, 2);
  // Der Netzstrompreis hat fünf Nachkommastellen. Gekürzt liesse sich die Rechnung nicht genau nachvollziehen.
  const rp = formatter(2, 5);
  const factor = formatter(0, 5);
  const percent = (share) => `${kwh(share * 100)} %`;
  const sum = (values, format) => values.length ? values.map((value, index) =>
    index === 0 ? format(value) : value < 0 ? `− ${format(-value)}` : `+ ${format(value)}`).join(" ") : "0";

  const FORMULAS = {
    grid: "Netzstrompreis = (Energie + Netznutzung + lokale Abgaben + Swissgrid + Bundesabgaben) × (1 + MWST)",
    consumption: "Ohne Wärmepumpe:  Monatsverbrauch = Jahresverbrauch ÷ 12\nMit Wärmepumpe:   Monatsverbrauch = (Jahresverbrauch − Wärmepumpe) ÷ 12 + Wärmepumpe × Monatsanteil",
    daytime: "Solarstundenverbrauch = Monatsverbrauch × Tagesanteil",
    production: "Monatsproduktion = Anlagengrösse × Solarertrag pro Jahr × Monatsanteil",
    own: "Eigenverbrauch = kleinerer Wert von (Monatsproduktion, Solarstundenverbrauch)",
    balance: "Überschuss = Monatsproduktion − Eigenverbrauch\nRestbedarf = Solarstundenverbrauch − Eigenverbrauch",
    shared: "Februar bis Oktober:  Geteilter Strom = kleinerer Wert von (Überschuss aller Häuser, Restbedarf aller Häuser)\nNovember bis Januar:  Geteilter Strom = 0",
    sold: "Verkaufsanteil = Geteilter Strom ÷ Überschuss aller Häuser\nVerkauft = Überschuss des Hauses × Verkaufsanteil",
    bought: "Strom reicht für alle:  Gekauft = Restbedarf\nStrom ist knapp:        Zuteilung = noch verfügbarer Strom ÷ Monatsverbrauch der Häuser mit offenem Bedarf\n                        Gekauft = kleinerer Wert von (Restbedarf, Monatsverbrauch × Zuteilung)",
    rest: "Netzstrom = Monatsverbrauch − Eigenverbrauch − Gekauft\nEingespeist = Überschuss − Verkauft",
    year: "Jahreswert = Januar + Februar + … + Dezember",
    without: "Kosten ohne = [(Verbrauch − Eigenverbrauch) × Netzstrompreis\n               − (Produktion − Eigenverbrauch) × Einspeisevergütung] ÷ 100",
    with: "Kosten mit = [Netzstrom × Netzstrompreis + Gekauft × Solarpreis\n              − Verkauft × Solarpreis − Eingespeist × Einspeisevergütung] ÷ 100 + Gebühr",
    benefit: "Vorteil = Kosten ohne − Kosten mit\n\nKontrolle: Vorteil = [Verkauft × (Solarpreis − Einspeisevergütung)\n                      + Gekauft × (Netzstrompreis − Solarpreis)] ÷ 100 − Gebühr",
    range: "Mindestpreis Verkäufer = Einspeisevergütung + Gebühr × 100 ÷ Verkauft\nHöchstpreis Käufer     = Netzstrompreis − Gebühr × 100 ÷ Gekauft\n\nHaus mit Kauf und Verkauf:\nGrenzpreis = (Gebühr × 100 + Verkauft × Einspeisevergütung − Gekauft × Netzstrompreis) ÷ (Verkauft − Gekauft)",
    fair: "Fairer Preis = Preis, bei dem der kleinste Vorteil aller Häuser am grössten ist",
    total: "Vorteil der Siedlung = Summe der Vorteile aller Häuser\n\nKontrolle: Geteilter Strom im Jahr × (Netzstrompreis − Einspeisevergütung) ÷ 100 − Anzahl Häuser × Gebühr",
  };

  const CUSTOM_GRID = {
    formula: "Netzstrompreis = eigene Eingabe",
    text: "Der Preis für Strom aus dem Netz ist selber eingegeben. Er muss alle Abgaben und die Mehrwertsteuer enthalten, sonst fällt der Vorteil zu klein aus.",
  };

  // Ein Schritt kann mehrere Formeln enthalten, wenn erst sie zusammen das angezeigte Ergebnis liefern.
  const GROUPS = [
    {
      title: "Grundlage",
      steps: [{
        key: "grid", title: "Netzstrompreis", parts: ["grid"],
        text: "Der Preis für Strom aus dem Netz besteht aus mehreren Teilen. Dazu kommt die Mehrwertsteuer.",
      }],
    },
    {
      title: "Strom in einem Monat", scope: "month",
      steps: [{
        key: "demand", title: "Verbrauch in den Solarstunden", parts: ["consumption", "daytime"],
        text: "Der Verbrauch im Haushalt wird gleichmässig auf zwölf Monate verteilt. Eine Wärmepumpe braucht den Strom vor allem im Winter. Ihr Verbrauch hat deshalb für jeden Monat einen festen Anteil. Die Anteile stammen aus Messwerten einer Wärmepumpe am Dohlenweg von September 2025 bis August 2026.\nSolarstrom hilft nur, wenn er gleichzeitig gebraucht wird. Die Angabe «Tagsüber zuhause» bestimmt, welcher Teil des Verbrauchs in die Solarstunden fällt. Bei «Wenig» sind es 25 %, bei «Mittel» 50 % und bei «Viel» 75 %.",
      }, {
        key: "production", title: "Produktion der eigenen Anlage", parts: ["production"],
        text: "Die Anlagengrösse und der Solarertrag ergeben die Produktion pro Jahr. Im Sommer ist sie höher als im Winter, deshalb hat jeder Monat einen festen Anteil. Ohne eigene Anlage ist die Produktion null.",
      }, {
        key: "own", title: "Eigenverbrauch, Überschuss und Restbedarf", parts: ["own", "balance"],
        text: "Das Haus braucht zuerst seinen eigenen Solarstrom. Es kann höchstens so viel nutzen, wie es produziert, und höchstens so viel, wie es in den Solarstunden braucht. Der kleinere Wert zählt.\nProduziert das Haus mehr, entsteht ein Überschuss. Ist sein Bedarf in den Solarstunden noch nicht gedeckt, bleibt ein Restbedarf.",
      }, {
        key: "shared", title: "Geteilter Strom in der Siedlung", parts: ["shared"],
        text: "Nun werden alle Häuser zusammen betrachtet. Geteilt werden kann nur, was vorhanden ist und auch gebraucht wird. Von November bis Januar rechnet das Modell vorsichtig mit null.",
      }, {
        key: "trade", title: "Verkauf und Kauf unter Nachbarn", parts: ["sold", "bought"],
        text: "Alle Häuser mit Überschuss verkaufen denselben Prozentsatz davon. Wer mehr in die Gemeinschaft liefert, verkauft also entsprechend mehr.\nReicht der geteilte Strom für alle, erhält jedes Haus seinen ganzen Restbedarf. Reicht er nicht, wird er nach dem Monatsverbrauch aufgeteilt. Kein Haus erhält mehr, als es braucht. Was dabei frei wird, geht an die Häuser mit offenem Bedarf.",
      }, {
        key: "rest", title: "Netzstrom und Einspeisung", parts: ["rest"],
        text: "Was weder die eigene Anlage noch die Nachbarn decken, kommt aus dem Netz. Überschuss, den kein Nachbar braucht, wird eingespeist.",
      }],
    },
    {
      title: "Kosten in einem Jahr", scope: "house",
      steps: [{
        key: "year", title: "Summe über das Jahr", parts: ["year"],
        text: "Die bisherigen Schritte werden für jeden Monat gemacht. Danach werden die zwölf Monatswerte zusammengezählt.",
      }, {
        key: "costs", title: "Kosten ohne und mit Teilnahme", parts: ["without", "with", "benefit"],
        text: "Ohne Teilnahme kauft das Haus allen fehlenden Strom aus dem Netz und speist den ganzen Überschuss ein. Mit Teilnahme gilt für den Strom unter Nachbarn der Solarpreis, der oben am Regler eingestellt ist. Dazu kommt die Jahresgebühr. Geteilt durch 100 werden aus Rappen Franken. Negative Kosten sind ein Erlös.\nDer Vorteil ist der Unterschied zwischen den beiden Kosten. Ist er positiv, lohnt sich die Teilnahme. Zur Kontrolle lässt er sich auch direkt aus dem gehandelten Strom berechnen.",
      }],
    },
    {
      title: "Preis und Siedlung",
      steps: [{
        key: "price", title: "Preisbereich und fairer Preis", parts: ["range", "fair"],
        text: "Ein Verkäufer braucht einen Mindestpreis, damit er seine Gebühr deckt. Ein Käufer hat aus demselben Grund einen Höchstpreis. Zwischen dem höchsten Mindestpreis und dem tiefsten Höchstpreis zahlt niemand drauf.\nIn diesem Bereich prüft der Rechner die Preise in Schritten von 0.01 Rp. Bei jedem Preis schaut er auf das Haus, das am wenigsten profitiert. Fair ist der Preis, bei dem dieses Haus am besten dasteht. Sind mehrere Preise gleich gut, gilt jener, der am nächsten bei der Mitte des Bereichs liegt.",
      }, {
        key: "total", title: "Vorteil der Siedlung", parts: ["total"],
        text: "Zum Schluss werden die Vorteile aller Häuser zusammengezählt. Der Solarpreis hat darauf keinen Einfluss, weil er nur Geld zwischen den Häusern verschiebt. Das zeigt die Kontrolle, in der er gar nicht vorkommt.",
      }],
    },
  ];

  function gridLines(tariffYear) {
    const parts = Object.values(TARIFFS[tariffYear].components);
    const { beforeVatRp, gridRp } = calculatePrices(tariffYear);
    return [
      `Summe = ${parts.map(rp).join(" + ")} = ${rp(beforeVatRp)} Rp./kWh`,
      `Netzstrompreis = ${rp(beforeVatRp)} × (1 + ${factor(VAT_RATE)}) = ${rp(gridRp)} Rp./kWh`,
    ];
  }

  function monthLines(state, result, number, month) {
    const input = state.houses.find((house) => house.number === number);
    const flow = result.houses.find((house) => house.number === number).months[month];
    const all = result.months[month];
    const flows = result.houses.map((house) => ({ number: house.number, ...house.months[month] }));
    const contributions = (key) => {
      const entries = flows.filter((entry) => entry[key] > 0).map((entry) => `${kwh(entry[key])} (Nr. ${entry.number})`);
      return entries.length > 1 ? `${entries.join(" + ")} = ${kwh(all[key])}` : entries[0] ?? "0";
    };

    const heatPump = input.heatPumpKwh * HEAT_PUMP_SHARES[month] / 100;
    const household = (input.consumptionKwh - input.heatPumpKwh) / 12;
    let bought;
    if (all.bought === 0) {
      bought = ["In diesem Monat wird kein Strom geteilt.", "Gekauft = 0 kWh"];
    } else if (!all.allocation) {
      bought = ["Der geteilte Strom reicht für alle.", `Gekauft = Restbedarf = ${kwh(flow.bought)} kWh`];
    } else {
      const { remaining, weight, share } = all.allocation;
      const covered = all.bought - remaining;
      bought = ["Der geteilte Strom ist knapp."];
      if (covered > 1e-9) {
        bought.push(`Noch verfügbar = ${kwh(all.bought)} − ${kwh(covered)} für voll gedeckte Häuser = ${kwh(remaining)} kWh`);
      }
      bought.push(
        `Zuteilung = ${kwh(remaining)} ÷ ${kwh(weight)} = ${factor(share)}`,
        `Gekauft = kleinerer Wert von (${kwh(flow.demand)}, ${kwh(flow.consumption)} × ${factor(share)} = ${kwh(flow.consumption * share)}) = ${kwh(flow.bought)} kWh`,
      );
    }

    const sharedPercent = all.supply > 0 ? all.sold / all.supply : 0;
    return {
      consumption: input.hasHeatPump ? [
        `Haushalt = (${kwh(input.consumptionKwh)} − ${kwh(input.heatPumpKwh)}) ÷ 12 = ${kwh(household)} kWh`,
        `Wärmepumpe = ${kwh(input.heatPumpKwh)} × ${HEAT_PUMP_SHARES[month]} % = ${kwh(heatPump)} kWh`,
        `Monatsverbrauch = ${kwh(household)} + ${kwh(heatPump)} = ${kwh(flow.consumption)} kWh`,
      ] : [`Monatsverbrauch = ${kwh(input.consumptionKwh)} ÷ 12 = ${kwh(flow.consumption)} kWh`],
      daytime: [`Solarstundenverbrauch = ${kwh(flow.consumption)} × ${percent(DAY_SHARES[input.profile])} = ${kwh(flow.daytime)} kWh`],
      production: input.hasPv
        ? [`Monatsproduktion = ${kwh(input.capacityKwp)} kWp × ${kwh(state.yieldKwhPerKwp)} kWh/kWp × ${PRODUCTION_SHARES[month]} % = ${kwh(flow.production)} kWh`]
        : ["Dieses Haus hat keine Solaranlage.", "Monatsproduktion = 0 kWh"],
      own: [`Eigenverbrauch = kleinerer Wert von (${kwh(flow.production)}, ${kwh(flow.daytime)}) = ${kwh(flow.own)} kWh`],
      balance: [
        `Überschuss = ${kwh(flow.production)} − ${kwh(flow.own)} = ${kwh(flow.supply)} kWh`,
        `Restbedarf = ${kwh(flow.daytime)} − ${kwh(flow.own)} = ${kwh(flow.demand)} kWh`,
      ],
      shared: [
        `Überschuss aller Häuser = ${contributions("supply")} kWh`,
        `Restbedarf aller Häuser = ${contributions("demand")} kWh`,
        isCommunitySolarMonth(month)
          ? `Geteilter Strom = kleinerer Wert von (${kwh(all.supply)}, ${kwh(all.demand)}) = ${kwh(all.sold)} kWh`
          : `Geteilter Strom im ${MONTH_NAMES[month]} = 0 kWh`,
      ],
      sold: flow.supply > 0 ? [
        `Verkaufsanteil = ${kwh(all.sold)} ÷ ${kwh(all.supply)} = ${percent(sharedPercent)}`,
        `Verkauft = ${kwh(flow.supply)} × ${percent(sharedPercent)} = ${kwh(flow.sold)} kWh`,
      ] : ["Dieses Haus hat keinen Überschuss.", "Verkauft = 0 kWh"],
      bought,
      rest: [
        `Netzstrom = ${kwh(flow.consumption)} − ${kwh(flow.own)} − ${kwh(flow.bought)} = ${kwh(flow.grid)} kWh`,
        `Eingespeist = ${kwh(flow.supply)} − ${kwh(flow.sold)} = ${kwh(flow.fedIn)} kWh`,
      ],
    };
  }

  function yearLines(result, number) {
    const house = result.houses.find((entry) => entry.number === number);
    const { gridRp, feedInRp, chosenPriceRp: price } = result;
    return {
      without: [
        `Kosten ohne = [(${kwh(house.consumption)} − ${kwh(house.own)}) × ${rp(gridRp)} − (${kwh(house.production)} − ${kwh(house.own)}) × ${rp(feedInRp)}] ÷ 100`,
        `            = CHF ${chf(house.without)}`,
      ],
      with: [
        `Kosten mit = [${kwh(house.grid)} × ${rp(gridRp)} + ${kwh(house.bought)} × ${rp(price)} − ${kwh(house.sold)} × ${rp(price)} − ${kwh(house.fedIn)} × ${rp(feedInRp)}] ÷ 100 + ${chf(FEE_CHF)}`,
        `           = CHF ${chf(house.withCommunity)}`,
      ],
      benefit: [
        `Vorteil = ${chf(house.without)} − ${house.withCommunity < 0 ? `(${chf(house.withCommunity)})` : chf(house.withCommunity)} = CHF ${chf(house.benefit)}`,
        "",
        `Kontrolle: [${kwh(house.sold)} × (${rp(price)} − ${rp(feedInRp)}) + ${kwh(house.bought)} × (${rp(gridRp)} − ${rp(price)})] ÷ 100 − ${chf(FEE_CHF)} = CHF ${chf(house.benefit)}`,
      ],
    };
  }

  function boundLine(result, label, limit, fallback) {
    if (!limit.numbers.length) {
      return `${label} = ${fallback}`;
    }
    const house = result.houses.find(({ number }) => number === limit.numbers[0]);
    const fee = `${chf(FEE_CHF)} × 100`;
    let calculation;
    if (house.bought === 0) {
      calculation = `${rp(result.feedInRp)} + ${fee} ÷ ${kwh(house.sold)}`;
    } else if (house.sold === 0) {
      calculation = `${rp(result.gridRp)} − ${fee} ÷ ${kwh(house.bought)}`;
    } else {
      calculation = `(${fee} + ${kwh(house.sold)} × ${rp(result.feedInRp)} − ${kwh(house.bought)} × ${rp(result.gridRp)}) ÷ (${kwh(house.sold)} − ${kwh(house.bought)})`;
    }
    return `${label}, Dohlenweg ${house.number} = ${calculation} = ${rp(limit.value)} Rp./kWh`;
  }

  function settlementLines(result) {
    const { bounds, status, fairPriceRp, gridRp, feedInRp, houses, annual, totalBenefit } = result;
    let range = ["Es wird kein Strom geteilt. Deshalb gibt es keinen Preisbereich."];
    if (bounds) {
      range = [
        boundLine(result, "Höchster Mindestpreis", bounds.minimum, "0 Rp./kWh, kein Verkäufer setzt eine höhere Grenze"),
        boundLine(result, "Tiefster Höchstpreis", bounds.maximum, `${rp(gridRp)} Rp./kWh, das ist der Netzstrompreis`),
      ];
      if (status === "feasible") {
        range.push(`Gerundet auf 0.01 Rp.: ${chf(bounds.firstPrice)} bis ${chf(bounds.lastPrice)} Rp./kWh`);
      } else if (status === "uncovered") {
        range.push(`Dohlenweg ${bounds.uncovered.join(", ")} kann die Gebühr bei keinem Preis decken.`);
      } else if (status === "conflict") {
        range.push("Der Mindestpreis liegt über dem Höchstpreis. Deshalb gibt es keinen Preis, der für alle passt.");
      } else {
        range.push("Zwischen den Grenzen liegt kein Preis mit zwei Nachkommastellen.");
      }
    }

    let fair = ["Es gibt keinen Preis, bei dem niemand draufzahlt. Deshalb gibt es keinen fairen Preis."];
    if (fairPriceRp !== null) {
      // Der Vergleich mit den Nachbarpreisen macht sichtbar, dass es auf beiden Seiten nicht besser wird.
      fair = [-0.1, 0, 0.1].map((step) => fairPriceRp + step)
        .filter((price) => price >= bounds.firstPrice - 1e-9 && price <= bounds.lastPrice + 1e-9)
        .map((price) => {
          const smallest = smallestBenefitAt(houses, price, gridRp, feedInRp);
          return `Bei ${chf(price)} Rp.: kleinster Vorteil = CHF ${chf(smallest.benefit)} (Nr. ${smallest.number})`;
        });
      fair.push(`Fairer Preis = ${chf(fairPriceRp)} Rp./kWh`);
    }

    return {
      range, fair,
      total: [
        `Vorteil der Siedlung = ${sum(houses.map(({ benefit }) => benefit), chf)} = CHF ${chf(totalBenefit)}`,
        "",
        `Kontrolle: ${kwh(annual.sold)} × (${rp(gridRp)} − ${rp(feedInRp)}) ÷ 100 − ${houses.length} × ${chf(FEE_CHF)} = CHF ${chf(totalBenefit)}`,
      ],
    };
  }

  function yearTable(result, number) {
    const house = result.houses.find((entry) => entry.number === number);
    const columns = [
      ["Verbrauch", "consumption"], ["Produktion", "production"], ["Eigenverbrauch", "own"], ["Verkauft", "sold"],
      ["Gekauft", "bought"], ["Netzstrom", "grid"], ["Eingespeist", "fedIn"],
    ];
    const row = (name, flow) => ({ name, values: columns.map(([, key]) => kwh(flow[key])) });
    return {
      columns: columns.map(([label]) => label),
      rows: house.months.map((flow, month) => row(MONTH_NAMES[month], flow)),
      total: row("Jahr", house),
    };
  }

  function stepResults(result, number, month) {
    const house = result.houses.find((entry) => entry.number === number);
    const flow = house.months[month];
    const energy = (label, value) => `${label} ${wholeKwh(value)} kWh`;
    return {
      demand: energy("", flow.daytime).trim(),
      production: energy("", flow.production).trim(),
      own: flow.supply > 0 ? energy("Überschuss", flow.supply) : energy("Restbedarf", flow.demand),
      shared: energy("", result.months[month].sold).trim(),
      trade: flow.supply > 0 ? energy("Verkauft", flow.sold) : energy("Gekauft", flow.bought),
      rest: energy("Netzstrom", flow.grid),
      year: house.sold >= house.bought ? energy("Verkauft", house.sold) : energy("Gekauft", house.bought),
      costs: `Vorteil CHF ${chf(house.benefit)}`,
      price: result.fairPriceRp === null ? "Kein fairer Preis" : `${chf(result.fairPriceRp)} Rp./kWh`,
      total: `CHF ${chf(result.totalBenefit)}`,
    };
  }

  function explain(state, result, number, month) {
    const ready = Boolean(result.houses);
    const custom = state.tariffYear === CUSTOM_TARIFF;
    const customPrice = result.gridRp === null ? null : [`Netzstrompreis = ${rp(result.gridRp)} Rp./kWh`];
    const lines = {
      grid: custom ? customPrice : gridLines(state.tariffYear),
      ...(ready && { ...monthLines(state, result, number, month), ...yearLines(result, number), ...settlementLines(result) }),
    };
    const results = {
      grid: result.gridRp === null ? null : `${chf(result.gridRp)} Rp./kWh`,
      ...(ready && stepResults(result, number, month)),
    };
    const scopes = { month: `Dohlenweg ${number}, ${MONTH_NAMES[month]}`, house: `Dohlenweg ${number}` };
    return GROUPS.map(({ title, scope, steps }) => ({
      title: scope && ready ? `${title}: ${scopes[scope]}` : title,
      steps: steps.map(({ key, title: stepTitle, text, parts }) => ({
        key, title: stepTitle, text: custom && key === "grid" ? CUSTOM_GRID.text : text, result: results[key] ?? null,
        parts: parts.map((part) => ({
          formula: custom && part === "grid" ? CUSTOM_GRID.formula : FORMULAS[part], lines: lines[part] ?? null,
          table: part === "year" && ready ? yearTable(result, number) : null,
        })),
      })),
    }));
  }

  return { explain };
})();

if (typeof module !== "undefined") {
  module.exports = calculationExplanation;
}
