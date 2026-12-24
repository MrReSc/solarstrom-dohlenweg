"use strict";

const calculationExplanation = (() => {
  const { TARIFFS, MONTHLY_FEE, DAY_SHARES, HEAT_PUMP_DAY_SHARE, PRODUCTION_SHARES, HEAT_PUMP_SHARES, MONTH_NAMES, getTariffPrice } =
    typeof module === "undefined" ? solarCalculator : require("./calculator.js");
  const { CUSTOM_TARIFF, savingsAt, priceLimitFor, smallestBenefitAt } =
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
  // In Tabellen halten feste Stellen die Dezimalpunkte einer Spalte untereinander.
  const kwhFixed = formatter(2, 2);
  const wholeKwh = formatter(0, 0);
  const chf = formatter(2, 2);
  // Der Netzstrompreis hat fünf Nachkommastellen. Gekürzt liesse sich die Rechnung nicht genau nachvollziehen.
  const rp = formatter(2, 5);
  // Feste Stellen halten die Preisgrenzen in der Tabelle untereinander und stimmen mit dem Rechenweg überein.
  const limitRp = formatter(5, 5);
  const factor = formatter(0, 5);
  const percent = (share) => `${kwh(share * 100)} %`;
  const sum = (values, format) => values.length ? values.map((value, index) =>
    index === 0 ? format(value) : value < 0 ? `− ${format(-value)}` : `+ ${format(value)}`).join(" ") : "0";

  const FORMULAS = {
    grid: "Netzstrompreis = (Energie + Netznutzung + lokale Abgaben + Swissgrid + Bundesabgaben) × (1 + MWST)",
    fee: "Gebühr = Monatsgebühr × 12 × (1 + MWST)",
    consumption: "Ohne Wärmepumpe:  Monatsverbrauch = Jahresverbrauch ÷ 12\nMit Wärmepumpe:   Monatsverbrauch = (Jahresverbrauch − Wärmepumpe) ÷ 12 + Wärmepumpe × Monatsanteil",
    daytime: "Ohne Wärmepumpe:  Solarstundenverbrauch = Monatsverbrauch × Tagesanteil\nMit Wärmepumpe:   Solarstundenverbrauch = Haushalt × Tagesanteil + Wärmepumpe × 50 %",
    production: "Monatsproduktion = Anlagengrösse × Solarertrag pro Jahr × Monatsanteil",
    own: "Eigenverbrauch = kleinerer Wert von (Monatsproduktion, Solarstundenverbrauch)",
    balance: "Überschuss = Monatsproduktion − Eigenverbrauch\nRestbedarf = Solarstundenverbrauch − Eigenverbrauch",
    shared: "Geteilter Strom = kleinerer Wert von (Überschuss aller Häuser, Restbedarf aller Häuser)",
    sold: "Verkauft = Geteilter Strom × Überschuss des Hauses ÷ Überschuss aller Häuser",
    bought: "Gekauft = Geteilter Strom × Restbedarf des Hauses ÷ Restbedarf aller Häuser",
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
    formula: "Netzstrompreis = eigene Eingabe × (1 + MWST)",
    text: "Der Preis für Strom aus dem Netz ist selber eingegeben. Er muss alle Abgaben enthalten, sonst fällt der Vorteil zu klein aus. Dazu kommt die Mehrwertsteuer.",
  };

  // Ein Schritt kann mehrere Formeln enthalten, wenn erst sie zusammen das angezeigte Ergebnis liefern.
  const GROUPS = [
    {
      title: "Grundlage",
      steps: [{
        key: "grid", title: "Netzstrompreis", parts: ["grid"],
        text: "Der Preis für Strom aus dem Netz besteht aus mehreren Teilen. Dazu kommt die Mehrwertsteuer.",
      }, {
        key: "fee", title: "Gebühr pro Haus", parts: ["fee"],
        text: "Thurplus misst und verrechnet den geteilten Strom. Das kostet jedes Haus eine feste Gebühr pro Monat. Dazu kommt die Mehrwertsteuer.",
      }],
    },
    {
      title: "Strom in einem Monat", scope: "month",
      steps: [{
        key: "demand", title: "Verbrauch in den Solarstunden", parts: ["consumption", "daytime"],
        text: "Der Verbrauch im Haushalt wird gleichmässig auf zwölf Monate verteilt. Eine Wärmepumpe braucht den Strom vor allem im Winter. Ihr Verbrauch hat deshalb für jeden Monat einen festen Anteil. Die Anteile stammen aus Messwerten einer Wärmepumpe am Dohlenweg von September 2025 bis August 2026.\nSolarstrom hilft nur, wenn er gleichzeitig gebraucht wird. Die Angabe «Tagsüber zuhause» bestimmt, welcher Teil des Haushaltstroms in die Solarstunden fällt. Bei «Wenig» sind es 35 %, bei «Mittel» 50 % und bei «Viel» 65 %. Die Werte gelten für das ganze Jahr und gleichen lange Sommertage und kurze Wintertage aus. Eine Wärmepumpe läuft unabhängig davon, ob jemand zuhause ist. Für ihren Strom gelten deshalb immer 50 %.",
      }, {
        key: "production", title: "Produktion der eigenen Anlage", parts: ["production"],
        text: "Die Anlagengrösse und der Solarertrag ergeben die Produktion pro Jahr. Im Sommer ist sie höher als im Winter, deshalb hat jeder Monat einen festen Anteil. Ohne eigene Anlage ist die Produktion null.",
      }, {
        key: "own", title: "Eigenverbrauch, Überschuss und Restbedarf", parts: ["own", "balance"],
        text: "Das Haus braucht zuerst seinen eigenen Solarstrom. Es kann höchstens so viel nutzen, wie es produziert, und höchstens so viel, wie es in den Solarstunden braucht. Der kleinere Wert zählt.\nProduziert das Haus mehr, entsteht ein Überschuss. Ist sein Bedarf in den Solarstunden noch nicht gedeckt, bleibt ein Restbedarf.",
      }, {
        key: "shared", title: "Geteilter Strom in der Siedlung", parts: ["shared"],
        text: "Nun werden alle Häuser zusammen betrachtet. Geteilt werden kann nur, was vorhanden ist und auch gebraucht wird. Im Winter bleibt wenig übrig, weil die Häuser ihren Solarstrom dann meist selber brauchen.",
      }, {
        key: "trade", title: "Verkauf und Kauf unter Nachbarn", parts: ["sold", "bought"],
        text: "Der geteilte Strom wird im Verhältnis zum jeweiligen Verbrauch auf die Häuser aufgeteilt. Es zählt der Restbedarf, also der Verbrauch in den Solarstunden, den die eigene Anlage nicht deckt. Wer mehr braucht, bekommt entsprechend mehr.\nDer Verkauf richtet sich nach dem Überschuss. Wer mehr in die Gemeinschaft liefert, verkauft entsprechend mehr.",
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

  const vatFactor = (vatPercent) => `(1 + ${factor(vatPercent / 100)})`;

  function gridLines({ tariffYear, gridPriceRp, vatPercent }, gridRp) {
    const custom = tariffYear === CUSTOM_TARIFF;
    const beforeVatRp = custom ? gridPriceRp : getTariffPrice(tariffYear);
    const total = `Netzstrompreis = ${rp(beforeVatRp)} × ${vatFactor(vatPercent)} = ${rp(gridRp)} Rp./kWh`;
    if (custom) {
      return [total];
    }
    return [`Summe = ${Object.values(TARIFFS[tariffYear].components).map(rp).join(" + ")} = ${rp(beforeVatRp)} Rp./kWh`, total];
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
    return {
      consumption: input.hasHeatPump ? [
        `Haushalt = (${kwh(input.consumptionKwh)} − ${kwh(input.heatPumpKwh)}) ÷ 12 = ${kwh(household)} kWh`,
        `Wärmepumpe = ${kwh(input.heatPumpKwh)} × ${HEAT_PUMP_SHARES[month]} % = ${kwh(heatPump)} kWh`,
        `Monatsverbrauch = ${kwh(household)} + ${kwh(heatPump)} = ${kwh(flow.consumption)} kWh`,
      ] : [`Monatsverbrauch = ${kwh(input.consumptionKwh)} ÷ 12 = ${kwh(flow.consumption)} kWh`],
      daytime: [input.hasHeatPump
        ? `Solarstundenverbrauch = ${kwh(household)} × ${percent(DAY_SHARES[input.profile])} + ${kwh(heatPump)} × ${percent(HEAT_PUMP_DAY_SHARE)} = ${kwh(flow.daytime)} kWh`
        : `Solarstundenverbrauch = ${kwh(flow.consumption)} × ${percent(DAY_SHARES[input.profile])} = ${kwh(flow.daytime)} kWh`],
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
        `Geteilter Strom = kleinerer Wert von (${kwh(all.supply)}, ${kwh(all.demand)}) = ${kwh(all.sold)} kWh`,
      ],
      sold: flow.supply > 0 ? [
        `Verkauft = ${kwh(all.sold)} × ${kwh(flow.supply)} ÷ ${kwh(all.supply)} = ${kwh(flow.sold)} kWh`,
      ] : ["Dieses Haus hat keinen Überschuss.", "Verkauft = 0 kWh"],
      bought: flow.demand > 0 ? [
        `Gekauft = ${kwh(all.bought)} × ${kwh(flow.demand)} ÷ ${kwh(all.demand)} = ${kwh(flow.bought)} kWh`,
      ] : ["Dieses Haus hat keinen Restbedarf.", "Gekauft = 0 kWh"],
      rest: [
        `Netzstrom = ${kwh(flow.consumption)} − ${kwh(flow.own)} − ${kwh(flow.bought)} = ${kwh(flow.grid)} kWh`,
        `Eingespeist = ${kwh(flow.supply)} − ${kwh(flow.sold)} = ${kwh(flow.fedIn)} kWh`,
      ],
    };
  }

  const benefitCalculation = ({ gridRp, feedInRp, feeChf }, house, price) =>
    `[${kwh(house.sold)} × (${rp(price)} − ${rp(feedInRp)}) + ${kwh(house.bought)} × (${rp(gridRp)} − ${rp(price)})] ÷ 100 − ${chf(feeChf)}`;

  function limitCalculation({ gridRp, feedInRp, feeChf }, house) {
    const fee = `${chf(feeChf)} × 100`;
    if (house.bought === 0) {
      return `${rp(feedInRp)} + ${fee} ÷ ${kwh(house.sold)}`;
    }
    if (house.sold === 0) {
      return `${rp(gridRp)} − ${fee} ÷ ${kwh(house.bought)}`;
    }
    return `(${fee} + ${kwh(house.sold)} × ${rp(feedInRp)} − ${kwh(house.bought)} × ${rp(gridRp)}) ÷ (${kwh(house.sold)} − ${kwh(house.bought)})`;
  }

  function yearLines(result, number) {
    const house = result.houses.find((entry) => entry.number === number);
    const { gridRp, feedInRp, feeChf, chosenPriceRp: price } = result;
    return {
      without: [
        `Kosten ohne = [(${kwh(house.consumption)} − ${kwh(house.own)}) × ${rp(gridRp)} − (${kwh(house.production)} − ${kwh(house.own)}) × ${rp(feedInRp)}] ÷ 100`,
        `            = CHF ${chf(house.without)}`,
      ],
      with: [
        `Kosten mit = [${kwh(house.grid)} × ${rp(gridRp)} + ${kwh(house.bought)} × ${rp(price)} − ${kwh(house.sold)} × ${rp(price)} − ${kwh(house.fedIn)} × ${rp(feedInRp)}] ÷ 100 + ${chf(feeChf)}`,
        `           = CHF ${chf(house.withCommunity)}`,
      ],
      benefit: [
        `Vorteil = ${chf(house.without)} − ${house.withCommunity < 0 ? `(${chf(house.withCommunity)})` : chf(house.withCommunity)} = CHF ${chf(house.benefit)}`,
        "",
        `Kontrolle: ${benefitCalculation(result, house, price)} = CHF ${chf(house.benefit)}`,
      ],
    };
  }

  function boundLine(result, label, limit, fallback) {
    if (!limit.numbers.length) {
      return `${label} = ${fallback}`;
    }
    const house = result.houses.find(({ number }) => number === limit.numbers[0]);
    return `${label}, Dohlenweg ${house.number} = ${limitCalculation(result, house)} = ${rp(limit.value)} Rp./kWh`;
  }

  // Der Vergleich mit den Nachbarpreisen macht sichtbar, dass es auf beiden Seiten nicht besser wird.
  const comparedPrices = ({ fairPriceRp, bounds }) => [-0.1, 0, 0.1].map((step) => fairPriceRp + step)
    .filter((price) => price >= bounds.firstPrice - 1e-9 && price <= bounds.lastPrice + 1e-9);

  function settlementLines(result) {
    const { bounds, status, fairPriceRp, gridRp, feedInRp, feeChf, houses, annual, totalBenefit } = result;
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
      fair = comparedPrices(result).map((price) => {
        const smallest = smallestBenefitAt(houses, price, result);
        return `Bei ${chf(price)} Rp.: kleinster Vorteil = CHF ${chf(smallest.benefit)} (Nr. ${smallest.number})`;
      });
      fair.push(`Fairer Preis = ${chf(fairPriceRp)} Rp./kWh`);
    }

    return {
      range, fair,
      total: [
        `Vorteil der Siedlung = ${sum(houses.map(({ benefit }) => benefit), chf)} = CHF ${chf(totalBenefit)}`,
        "",
        `Kontrolle: ${kwh(annual.sold)} × (${rp(gridRp)} − ${rp(feedInRp)}) ÷ 100 − ${houses.length} × ${chf(feeChf)} = CHF ${chf(totalBenefit)}`,
      ],
    };
  }

  function yearTable(result, number) {
    const house = result.houses.find((entry) => entry.number === number);
    const columns = [
      ["Verbrauch", "consumption"], ["Produktion", "production"], ["Eigenverbrauch", "own"], ["Gekauft", "bought"],
      ["Netzstrom", "grid"], ["Verkauft", "sold"], ["Eingespeist", "fedIn"],
    ];
    const row = (name, flow) => ({ name, values: columns.map(([, key]) => kwhFixed(flow[key])) });
    return {
      label: "Monatswerte", heading: "Monat",
      columns: columns.map(([label]) => `${label}\nkWh`),
      rows: house.months.map((flow, month) => row(MONTH_NAMES[month], flow)),
      total: row("Jahr", house),
    };
  }

  function limitPart(result, house, { isMinimum, value }) {
    const name = isMinimum ? "Mindestpreis" : "Höchstpreis";
    let gain = "der Mehrerlös beim Verkauf und die Ersparnis beim Kauf zusammen";
    let formula = "(Gebühr × 100 + Verkauft × Einspeisevergütung − Gekauft × Netzstrompreis) ÷ (Verkauft − Gekauft)";
    if (house.bought === 0) {
      gain = "der Mehrerlös gegenüber der Einspeisung";
      formula = "Einspeisevergütung + Gebühr × 100 ÷ Verkauft";
    } else if (house.sold === 0) {
      gain = "die Ersparnis gegenüber dem Netzstrom";
      formula = "Netzstrompreis − Gebühr × 100 ÷ Gekauft";
    }
    return {
      text: `Beim ${name} ${house.bought > 0 && house.sold > 0 ? "decken" : "deckt"} ${gain} genau die Gebühr. Der Vorteil ist dann null. Ist der Solarpreis ${isMinimum ? "tiefer" : "höher"}, zahlt das Haus drauf.`,
      formula: `${name} = ${formula}`,
      lines: [`${name} = ${limitCalculation(result, house)} = ${limitRp(value)} Rp./kWh`],
    };
  }

  // Die Summen der Siedlung gehören dazu, weil sich Kauf und Verkauf eines Hauses nur mit ihnen nachrechnen lassen.
  function houseDetail(result, house, prices) {
    const columns = ["Solarstundenverbrauch", "Produktion", "Eigenverbrauch", "Überschuss", "Restbedarf",
      "Überschuss alle", "Restbedarf alle", "Verkauft", "Gekauft"].map((label) => `${label}\nkWh`);
    const row = (name, flow, all) => ({
      name, values: [flow.daytime, flow.production, flow.own, flow.supply, flow.demand, all.supply, all.demand, flow.sold, flow.bought]
        .map((value) => kwhFixed(value)),
    });
    const own = priceLimitFor(house, result);
    return {
      table: {
        label: `Monatswerte von Dohlenweg ${house.number}`, heading: "Monat", columns,
        rows: house.months.map((flow, month) => row(MONTH_NAMES[month], flow, result.months[month])),
        total: row("Jahr", house, result.annual),
      },
      parts: [
        own ? limitPart(result, house, own)
          : { text: "Kauf und Verkauf sind gleich gross. Das Haus hat deshalb keinen Grenzpreis." },
        {
          text: "Der Vorteil besteht aus dem Mehrerlös beim Verkauf und der Ersparnis beim Kauf. Davon wird die Gebühr abgezogen.",
          formula: "Vorteil = [Verkauft × (Solarpreis − Einspeisevergütung) + Gekauft × (Netzstrompreis − Solarpreis)] ÷ 100 − Gebühr",
          lines: prices.map((price) =>
            `Vorteil bei ${chf(price)} Rp. = ${benefitCalculation(result, house, price)} = CHF ${chf(savingsAt(house, price, result))}`),
        },
      ],
    };
  }

  function priceTable(result) {
    const { bounds, fairPriceRp, chosenPriceRp, houses } = result;
    // Ohne fairen Preis gibt es nichts zu vergleichen. Der eingestellte Preis zeigt dann, welche Häuser draufzahlen.
    const prices = fairPriceRp === null ? [chosenPriceRp] : comparedPrices(result);
    const smallest = prices.map((price) => smallestBenefitAt(houses, price, result).benefit);
    const limit = (applies, value) => applies ? limitRp(value) : "keiner";
    return {
      label: "Preisgrenzen und Vorteil pro Haus", heading: "Dohlenweg",
      columns: ["Verkauft\nkWh", "Gekauft\nkWh", "Mindestpreis\nRp./kWh", "Höchstpreis\nRp./kWh",
        ...prices.map((price) => `Vorteil bei ${chf(price)} Rp.\nCHF`)],
      rows: houses.map((house) => {
        const own = priceLimitFor(house, result);
        const benefits = prices.map((price) => savingsAt(house, price, result));
        const decisive = [
          false, false, bounds.minimum.numbers.includes(house.number), bounds.maximum.numbers.includes(house.number),
          // Häuser mit gleichen Angaben sind gleich massgebend, auch wenn die Gleitkommawerte minimal abweichen.
          ...benefits.map((benefit, index) => benefit - smallest[index] < 1e-9),
        ];
        return {
          name: String(house.number),
          values: [
            kwhFixed(house.sold), kwhFixed(house.bought),
            // Eine Grenze unter null oder über dem Netzstrompreis schränkt den Preis nicht ein.
            limit(own?.isMinimum && own.value > 0, own?.value),
            limit(own && !own.isMinimum && own.value < result.gridRp, own?.value),
            ...benefits.map(chf),
          ],
          decisive,
          // Der Regler zeichnet laufend neu. Die Einzelheiten werden deshalb nur für aufgeklappte Häuser gerechnet.
          detail: () => houseDetail(result, house, prices),
        };
      }),
      total: {
        name: "Massgebend",
        values: ["", "", limit(bounds.minimum.numbers.length, bounds.minimum.value),
          limit(bounds.maximum.numbers.length, bounds.maximum.value),
          ...smallest.map(chf)],
      },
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
    const lines = {
      grid: result.gridRp === null ? null : gridLines(state, result.gridRp),
      fee: result.feeChf === null ? null
        : [`Gebühr = ${chf(MONTHLY_FEE)} × 12 × ${vatFactor(state.vatPercent)} = CHF ${chf(result.feeChf)}`],
      ...(ready && { ...monthLines(state, result, number, month), ...yearLines(result, number), ...settlementLines(result) }),
    };
    const results = {
      grid: result.gridRp === null ? null : `${chf(result.gridRp)} Rp./kWh`,
      fee: result.feeChf === null ? null : `CHF ${chf(result.feeChf)}`,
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
        more: key === "price" && result.bounds ? {
          title: "Werte aller Häuser",
          text: "Verkauft und gekauft sind die Mengen unter Nachbarn in einem Jahr. Der Vorteil ist gleich berechnet wie die Kontrolle beim Schritt «Kosten ohne und mit Teilnahme». Massgebend und gelb markiert sind der höchste Mindestpreis, der tiefste Höchstpreis und der kleinste Vorteil.",
          table: priceTable(result),
        } : null,
      })),
    }));
  }

  return { explain };
})();

if (typeof module !== "undefined") {
  module.exports = calculationExplanation;
}
