"use strict";

const { TARIFFS, MONTH_NAMES, getTariffPrice, parseConsumption } = solarCalculator;
const { CUSTOM_TARIFF, initialState, emptyState, readState, isAmount, isWorthwhile, isHeatPumpTooHigh, missingFor, calculateSettlement } = settlementCalculator;

const { explain } = calculationExplanation;

const byId = (id) => document.getElementById(id);
const storageKey = "solarstrom.dohlenweg.v1";
const savedMessage = "Deine Angaben werden nur in diesem Browser gespeichert.";
const notSavedMessage = "Der Browser kann deine Angaben nicht speichern. Sichere sie mit «Exportieren».";
const quantity = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });
const editable = new Intl.NumberFormat("de-CH", { useGrouping: false, maximumFractionDigits: 20 });
const money = new Intl.NumberFormat("de-CH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const wholeFrancs = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });
const formatPrice = (value) => `${money.format(value)} Rp./kWh`;
const address = (number) => `Dohlenweg ${number}`;
const editableText = (value) => value === null ? "" : editable.format(value);

function formatBenefit(value) {
  // Beträge unter einem Franken behalten die Rappen, damit ein knapper Vorteil nicht als null erscheint.
  const amount = (Math.abs(value) < 1 ? money : wholeFrancs).format(Math.abs(value));
  const sign = value >= 0.005 ? "+" : value <= -0.005 ? "−" : "";
  return `${sign} CHF ${amount}`.trim();
}

const mapImage = byId("site-map-image");
const mapWidth = Number(mapImage.getAttribute("width"));
const mapHeight = Number(mapImage.getAttribute("height"));

// Die Eckpunkte folgen den Gebäudekanten in den Pixelkoordinaten des Originalbildes.
const houseFootprints = {
  4: [[469, 7], [596, 85], [581, 109], [541, 84], [522, 115], [435, 63], [445, 48], [441, 31], [458, 26]],
  6: [[435, 63], [522, 115], [491, 167], [404, 114], [414, 99], [410, 82], [426, 78]],
  8: [[404, 114], [491, 167], [472, 197], [514, 221], [476, 285], [391, 233], [415, 193], [372, 168], [383, 150], [379, 133], [396, 129]],
  10: [[349, 207], [476, 285], [463, 306], [422, 282], [404, 313], [317, 260], [325, 245], [322, 228], [338, 223]],
  12: [[317, 260], [404, 313], [373, 363], [285, 311], [295, 296], [291, 279], [307, 275]],
  14: [[285, 311], [373, 363], [341, 414], [254, 362], [263, 347], [259, 331], [276, 326]],
  16: [[254, 362], [341, 414], [322, 446], [363, 471], [337, 514], [288, 485], [264, 491], [209, 458], [231, 422], [223, 417], [233, 400], [228, 382], [245, 379]],
  18: [[163, 515], [289, 594], [276, 615], [235, 591], [217, 621], [131, 569], [141, 552], [137, 537], [153, 533]],
  20: [[131, 569], [217, 621], [187, 668], [102, 616], [111, 601], [107, 586], [123, 582]],
  22: [[102, 616], [187, 668], [158, 714], [74, 663], [83, 648], [78, 634], [94, 630]],
  24: [[74, 663], [158, 714], [147, 735], [155, 767], [59, 792], [48, 749], [29, 738]],
  26: [[59, 792], [155, 767], [163, 798], [186, 813], [134, 899], [57, 853], [69, 833]],
  19: [[224, 835], [284, 872], [232, 957], [171, 920], [185, 899], [179, 895], [200, 853], [209, 859]],
  17: [[284, 872], [314, 890], [346, 882], [370, 979], [332, 989], [320, 948], [300, 953], [279, 987], [232, 957]],
  15: [[346, 882], [379, 873], [396, 849], [480, 900], [454, 943], [417, 923], [399, 928], [409, 968], [370, 979]],
  13: [[396, 849], [480, 900], [522, 831], [437, 780]],
  11: [[437, 780], [522, 831], [563, 762], [503, 726], [512, 711], [486, 695], [479, 708], [438, 683], [425, 705], [466, 730]],
};

// Diese Häuser können nicht teilnehmen. Sie sind nur gezeichnet und nicht wählbar, damit niemand Angaben dazu erwartet.
const excludedFootprints = {
  5: [[746, 174], [872, 250], [839, 306], [864, 321], [844, 356], [732, 289], [759, 244], [718, 219]],
  7: [[643, 345], [769, 421], [736, 477], [761, 492], [741, 527], [629, 459], [656, 415], [615, 390]],
  9: [[526, 538], [580, 570], [593, 548], [666, 592], [632, 648], [658, 663], [637, 698], [551, 646], [512, 711], [486, 695], [479, 708], [438, 683], [501, 581]],
};

// Die Positionen sind von Hand gewählt, damit das Symbol keine Hausnummer im Bild verdeckt.
const solarPositions = {
  4: [480, 46], 6: [448, 92], 8: [416, 145], 10: [358, 237], 12: [327, 290], 14: [296, 341], 16: [256, 415], 18: [173, 547],
  20: [142, 599], 22: [114, 647], 24: [88, 715], 26: [97, 835], 19: [222, 912], 17: [283, 920], 15: [434, 887], 13: [480, 849], 11: [517, 776],
};

const storageStatus = byId("storage-status");
const priceSlider = byId("price-slider");
const consumption = byId("house-consumption");
const capacity = byId("house-capacity");
const tariff = byId("settlement-tariff");
const active = byId("house-active");
const hasPv = byId("house-pv");
const hasHeatPump = byId("house-heat-pump");
const heatPump = byId("house-heat-pump-kwh");
const profiles = [...document.querySelectorAll('input[name="profile"]')];
const stepHouse = byId("step-house");
const stepMonth = byId("step-month");
const importFile = byId("import-file");
const replaceDialog = byId("replace-dialog");
const importStatus = byId("import-status");
const settingFields = [["settlement-custom-price", "gridPriceRp"], ["settlement-vat", "vatPercent"], ["settlement-feed-in", "feedInRp"], ["settlement-yield", "yieldKwhPerKwp"]];
const houseButtons = new Map();
// Die Schritte werden bei jeder Eingabe neu gezeichnet. Ohne diese Merkliste würden sie dabei zuklappen.
const openSteps = new Set();
let state = initialState();
let selectedNumber = state.houses[0].number;
let calculation;
// Import und Zurücksetzen ersetzen alle Angaben. Deshalb laufen sie über dieselbe Bestätigung.
let pendingReplace;

function tableRow(heading, values, decisive = []) {
  const row = document.createElement("tr");
  const label = document.createElement("th");
  label.scope = "row";
  label.textContent = heading;
  row.append(label);
  for (const [index, value] of values.entries()) {
    const cell = document.createElement("td");
    cell.append(decisive[index] ? createElement("mark", "", value) : value);
    row.append(cell);
  }
  return row;
}

function report(element, message, error = false) {
  element.hidden = !message;
  element.textContent = message;
  element.dataset.error = String(error);
}

function loadSaved() {
  let saved;
  try {
    saved = localStorage.getItem(storageKey);
  } catch {
    report(storageStatus, notSavedMessage, true);
    return;
  }
  report(storageStatus, savedMessage);
  if (!saved) {
    return;
  }
  try {
    state = readState(JSON.parse(saved));
  } catch {
    report(storageStatus, "Die gespeicherten Angaben konnten nicht geladen werden. Es gelten die Startwerte.", true);
  }
}

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
    report(storageStatus, savedMessage);
  } catch {
    report(storageStatus, notSavedMessage, true);
  }
}

const currentHouse = () => state.houses.find(({ number }) => number === selectedNumber);
const resultFor = (number) => calculation.houses?.find((house) => house.number === number);

function selectHouse(number, focus = true) {
  selectedNumber = number;
  renderHouseForm();
  renderHouseResult();
  renderHouseButtons();
  renderSteps();
  if (focus) {
    byId("house-title").focus();
  }
}

function createOutline(number, points, left, top, width, height) {
  const create = (name, attributes) => {
    const element = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [key, value] of Object.entries(attributes)) {
      element.setAttribute(key, value);
    }
    return element;
  };
  const svg = create("svg", { class: "map-house-drawing", "aria-hidden": "true", viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: "none" });
  // Die Kontur verwendet dieselben Eckpunkte wie die Klickfläche und bleibt beim Skalieren gleich dick.
  const outline = create("polygon", {
    class: "map-house-outline", points: points.map((point) => point.join(",")).join(" "), "vector-effect": "non-scaling-stroke",
  });
  const [x, y] = solarPositions[number];
  const solar = create("use", { class: "map-house-solar", href: "#solar-icon", x: x - left - 20, y: y - top - 20, width: 40, height: 40 });
  svg.append(solar, outline);
  return svg;
}

function createHouseButton(number, className) {
  const button = createElement("button", className);
  button.type = "button";
  button.setAttribute("aria-controls", "house-title");
  button.addEventListener("click", () => selectHouse(number));
  return button;
}

function createMapHouse(number) {
  const button = createHouseButton(number, "map-house");
  const { left, top, width, height, points } = placeOnMap(button, houseFootprints[number]);
  button.append(createOutline(number, points, left, top, width, height));
  return button;
}

function createBenefitRow(number) {
  const button = createHouseButton(number, "benefit-row");
  button.append(
    createElement("span", "benefit-number", String(number)),
    createElement("span", "benefit-plot", createElement("span", "benefit-bar")),
    createElement("span", "benefit-value"),
  );
  return button;
}

function placeOnMap(element, footprint) {
  const xs = footprint.map(([x]) => x);
  const ys = footprint.map(([, y]) => y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const width = Math.max(...xs) - left;
  const height = Math.max(...ys) - top;
  const points = footprint.map(([x, y]) => [x - left, y - top]);
  element.style.left = `${left / mapWidth * 100}%`;
  element.style.top = `${top / mapHeight * 100}%`;
  element.style.width = `${width / mapWidth * 100}%`;
  element.style.height = `${height / mapHeight * 100}%`;
  element.style.setProperty("--footprint", `polygon(${points.map(([x, y]) => `${x / width * 100}% ${y / height * 100}%`).join(", ")})`);
  return { left, top, width, height, points };
}

function outcomeFor(house) {
  if (!house.active) {
    return "inactive";
  }
  if (Object.values(missingFor(house)).some(Boolean)) {
    return "missing";
  }
  const result = resultFor(house.number);
  if (!result) {
    return "ready";
  }
  return isWorthwhile(result.benefit) ? "gain" : "loss";
}

// Von Hand gewählte Preise liegen auf Zehntelrappen. Grenzen ausserhalb dieses Rasters wären nicht erreichbar.
function sliderRange({ feedInRp, gridRp }) {
  const first = Math.ceil(Math.min(feedInRp, gridRp) * 10 - 1e-9) / 10;
  return { first, last: Math.max(first, Math.floor(gridRp * 10 + 1e-9) / 10) };
}

// Die Skala umfasst alle Werte des ganzen Reglerbereichs. So bleibt sie beim Schieben stehen und die Balken sind vergleichbar.
function benefitScale(result) {
  const { first, last } = sliderRange(result);
  const values = result.houses.flatMap(({ benefit, sold, bought }) =>
    [first, last].map((price) => benefit + (sold - bought) * (price - result.chosenPriceRp) / 100));
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  return (value) => high > low ? (value - low) / (high - low) * 100 : 0;
}

function renderBenefitRow(row, outcome, result, scale) {
  // Ohne Karte ist das Diagramm der einzige Weg zu einem Haus, das nicht teilnimmt.
  row.hidden = outcome === "inactive" && !byId("map-viewport").hidden;
  const value = row.querySelector(".benefit-value");
  const zero = scale ? scale(0) : 0;
  row.style.setProperty("--zero", `${zero}%`);
  if (!result) {
    value.textContent = { inactive: "Nimmt nicht teil", missing: "Angaben fehlen", ready: "Vollständig" }[outcome];
    return;
  }
  value.textContent = formatBenefit(result.benefit).replace("CHF ", "");
  const end = scale(result.benefit);
  row.style.setProperty("--start", `${Math.min(zero, end)}%`);
  row.style.setProperty("--length", `${Math.abs(end - zero)}%`);
}

function renderHouseButtons() {
  const labels = {
    inactive: "nimmt nicht teil", missing: "Angaben fehlen", ready: "Angaben vollständig", gain: "lohnt sich", loss: "lohnt sich nicht",
  };
  const present = new Set();
  const scale = calculation.houses && benefitScale(calculation);
  byId("benefit-rows").dataset.pending = String(!scale);
  for (const house of state.houses) {
    const outcome = outcomeFor(house);
    present.add(outcome);
    if (house.hasPv) {
      present.add("pv");
    }
    const result = resultFor(house.number);
    const label = [address(house.number), house.hasPv && "mit Solaranlage", house.hasHeatPump && "mit Wärmepumpe", labels[outcome], result && `${formatBenefit(result.benefit)} pro Jahr`]
      .filter(Boolean).join(", ");
    for (const button of houseButtons.get(house.number)) {
      button.dataset.outcome = outcome;
      button.dataset.pv = String(house.hasPv);
      button.setAttribute("aria-pressed", String(house.number === selectedNumber));
      button.setAttribute("aria-label", label);
      button.title = label;
    }
    renderBenefitRow(houseButtons.get(house.number)[1], outcome, result, scale);
  }
  for (const key of document.querySelectorAll("[data-key]")) {
    key.hidden = !present.has(key.dataset.key);
  }
}

function numericValue(field, positive = false) {
  const value = parseConsumption(field.value);
  const valid = isAmount(value) && (!positive || value > 0);
  field.setAttribute("aria-invalid", String(field.value.trim() !== "" && !valid));
  return valid ? value : null;
}

function renderHouseForm() {
  const house = currentHouse();
  byId("house-title").textContent = address(house.number);
  active.checked = house.active;
  hasPv.checked = house.hasPv;
  capacity.value = editableText(house.capacityKwp);
  consumption.value = editableText(house.consumptionKwh);
  hasHeatPump.checked = house.hasHeatPump;
  heatPump.value = editableText(house.heatPumpKwh);
  for (const field of [capacity, consumption, heatPump]) {
    field.setAttribute("aria-invalid", "false");
  }
  for (const option of profiles) {
    option.checked = option.value === house.profile;
  }
}

function renderHouseResult() {
  const house = currentHouse();
  byId("house-fields").hidden = !house.active;
  byId("house-result").hidden = !house.active;
  byId("solar-fields").hidden = !house.hasPv;
  byId("heat-pump-fields").hidden = !house.hasHeatPump;

  const line = byId("house-result");
  const outcome = outcomeFor(house);
  const result = resultFor(house.number);
  const tooHigh = isHeatPumpTooHigh(house);
  const invalid = [consumption, house.hasPv && capacity, house.hasHeatPump && heatPump]
    .some((field) => field && field.getAttribute("aria-invalid") === "true");
  const missing = missingFor(house);
  line.dataset.outcome = house.active && (invalid || tooHigh) ? "invalid" : outcome;
  byId("house-result-amount").textContent = result ? `${formatBenefit(result.benefit)} / Jahr` : "";
  byId("house-result-label").textContent = {
    missing: invalid ? "Gib eine gültige Zahl ein."
      : tooHigh ? "Die Wärmepumpe verbraucht mehr als das ganze Haus. Prüfe die beiden Werte."
      : `Es fehlt: ${[missing.capacity && "Anlagengrösse", missing.consumption && "Stromverbrauch", missing.heatPump && "Verbrauch der Wärmepumpe"].filter(Boolean).join(", ")}.`,
    ready: "Angaben vollständig.",
  }[outcome] ?? "";
}

function renderSettings() {
  tariff.value = state.tariffYear;
  for (const [id, key] of settingFields) {
    byId(id).value = editableText(state[key]);
    byId(id).setAttribute("aria-invalid", "false");
  }
}

function describeResult(result) {
  switch (result.status) {
    case "no-participants":
      return ["Kein Haus nimmt teil", "Wähle ein Haus und schalte «Nimmt teil» ein."];
    case "incomplete": {
      const count = result.missing.length;
      const houses = count === 1 ? "Bei einem Haus fehlen Angaben." : `Bei ${count} von ${result.activeCount} Häusern fehlen Angaben.`;
      const settings = "Unter «Berechnung im Detail» fehlt eine Annahme.";
      return ["Noch kein Ergebnis", [count && houses, result.missingSettings && settings].filter(Boolean).join(" ")];
    }
    case "feasible":
      return ["", ""];
    case "no-trade":
      return ["Lohnt sich so nicht", "Die Häuser können keinen Solarstrom teilen. Jedes bezahlt nur die Gebühr."];
    default:
      return ["Kein Preis passt für alle", "Verschiebe den Regler, um zu sehen, für wen es sich lohnt."];
  }
}

function renderSlider(result) {
  const { first, last } = sliderRange(result);
  const control = byId("price-control");
  const place = (name, price) => control.style.setProperty(name, last > first ? Math.min(1, Math.max(0, (price - first) / (last - first))) : 0);
  priceSlider.min = first;
  priceSlider.max = last;
  priceSlider.value = result.chosenPriceRp;
  priceSlider.setAttribute("aria-valuetext", formatPrice(result.chosenPriceRp));
  byId("price-feed-in").textContent = formatPrice(result.feedInRp);
  byId("price-grid").textContent = formatPrice(result.gridRp);

  const feasible = result.status === "feasible";
  control.dataset.feasible = String(feasible);
  if (feasible) {
    place("--low", result.bounds.firstPrice);
    place("--high", result.bounds.lastPrice);
  }

  const fair = result.fairPriceRp;
  byId("fair-marker").hidden = fair === null;
  if (fair !== null) {
    byId("fair-price").textContent = formatPrice(fair);
    place("--fair", fair);
  }
  byId("use-fair-price").hidden = fair === null || state.priceRp === null;
}

function renderPrice(result) {
  const hasResult = Boolean(result.houses);
  const [headline, context] = describeResult(result);
  byId("price-headline").hidden = !headline;
  byId("price-headline").textContent = headline;
  byId("price-context").textContent = context;
  byId("price-note").hidden = !context;
  byId("price-values").hidden = !hasResult;
  byId("price-amount").hidden = !hasResult;
  byId("use-fair-price").hidden = true;
  byId("price-breakdown").hidden = !hasResult;
  byId("next-incomplete").hidden = !result.missing?.length;
  let announcement = `${headline} ${context}`.trim();
  let outcome = "pending";

  if (hasResult) {
    const count = `${result.positiveCount} von ${result.houses.length}`;
    byId("price-number").textContent = money.format(result.chosenPriceRp);
    byId("price-positive-count").textContent = `${count} Häusern`;
    byId("price-total").textContent = `${formatBenefit(result.totalBenefit)} / Jahr`;
    renderSlider(result);
    announcement += ` Lohnt sich für ${count} Häusern.`;
    outcome = result.positiveCount === result.houses.length ? "savings" : "cost";
  }
  byId("price-result").dataset.outcome = outcome;
  if (byId("price-status").textContent !== announcement) {
    byId("price-status").textContent = announcement;
  }
}

function createElement(tag, className, ...children) {
  const element = document.createElement(tag);
  element.className = className;
  element.append(...children);
  return element;
}

function createIcon(id, label) {
  const namespace = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(namespace, "svg");
  const title = document.createElementNS(namespace, "title");
  const use = document.createElementNS(namespace, "use");
  icon.setAttribute("class", "equipment-icon");
  icon.setAttribute("role", "img");
  icon.setAttribute("aria-label", label);
  title.textContent = label;
  use.setAttribute("href", `#${id}`);
  icon.append(title, use);
  return icon;
}

function createDisclosureIcon() {
  const icon = createElement("span", "disclosure-icon");
  icon.setAttribute("aria-hidden", "true");
  return icon;
}

function createPart({ formula, lines }) {
  const part = createElement("div", "step-part",
    createElement("pre", "step-formula", createElement("span", "sr-only", "Formel: "), formula));
  if (lines) {
    part.append(createElement("pre", "step-values", createElement("span", "sr-only", "Rechnung: "), lines.join("\n")));
  }
  return part;
}

function createTableRows({ name, values, decisive, detail }) {
  if (!detail) {
    return [tableRow(name, values, decisive)];
  }
  const key = `house-${name}`;
  const row = tableRow("", values, decisive);
  const button = createElement("button", "row-toggle", createElement("span", "sr-only", "Dohlenweg "),
    createElement("span", "house-number", name), createDisclosureIcon());
  button.type = "button";
  row.firstElementChild.append(button);
  const cell = createElement("td", "");
  cell.colSpan = values.length + 1;
  const detailRow = createElement("tr", "row-detail", cell);
  const render = () => {
    const open = openSteps.has(key);
    button.setAttribute("aria-expanded", String(open));
    detailRow.hidden = !open;
    cell.replaceChildren();
    if (open) {
      const { table, parts } = detail();
      cell.append(createElement("div", "row-detail-content", createTable(table),
        ...parts.flatMap((part) => [createElement("p", "", part.text), ...(part.formula ? [createPart(part)] : [])])));
    }
  };
  button.addEventListener("click", () => {
    if (!openSteps.delete(key)) {
      openSteps.add(key);
    }
    render();
  });
  render();
  return [row, detailRow];
}

function createTable({ label, heading, columns, rows, total }) {
  const header = tableRow(heading, []);
  for (const column of columns) {
    const [name, unit] = column.split("\n");
    const cell = createElement("th", "", name, createElement("br", ""), createElement("span", "", unit));
    cell.scope = "col";
    header.append(cell);
  }
  const container = createElement("div", "table-scroll",
    createElement("table", "", createElement("thead", "", header),
      createElement("tbody", "", ...rows.flatMap(createTableRows)),
      createElement("tfoot", "", tableRow(total.name, total.values))));
  container.tabIndex = 0;
  container.setAttribute("role", "region");
  container.setAttribute("aria-label", label);
  return container;
}

function rememberOpen(details, key) {
  details.open = openSteps.has(key);
  details.addEventListener("toggle", () => {
    // Beim Neuzeichnen entfernte Schritte können noch ein verspätetes Ereignis auslösen. Dieses darf den Zustand nicht ändern.
    if (!details.isConnected) {
      return;
    }
    if (details.open) {
      openSteps.add(key);
    } else {
      openSteps.delete(key);
    }
    renderToggleSteps();
  });
}

function createStep({ key, title, text, result, parts, more }, number) {
  const details = createElement("details", "step",
    createElement("summary", "", createElement("span", "step-number", String(number)), createElement("span", "step-title", title),
      createElement("span", "step-result", result ?? ""), createDisclosureIcon()));
  const body = createElement("div", "step-body", ...text.split("\n").map((paragraph) => createElement("p", "", paragraph)));
  for (const part of parts) {
    body.append(createPart(part));
    if (part.table) {
      body.append(createTable(part.table));
    }
  }
  if (result === null) {
    body.append(createElement("p", "", "Die Rechnung erscheint, sobald alle Angaben vollständig sind."));
  }
  if (more) {
    const extra = createElement("details", "step-more",
      createElement("summary", "", createElement("span", "step-title", more.title), createDisclosureIcon()),
      createElement("p", "", more.text), createTable(more.table));
    rememberOpen(extra, `${key}-more`);
    body.append(extra);
  }
  details.append(body);
  rememberOpen(details, key);
  return details;
}

function renderToggleSteps() {
  const allOpen = [...document.querySelectorAll(".step")].every((step) => step.open);
  byId("toggle-steps").textContent = allOpen ? "Alle schliessen" : "Alle öffnen";
}

function renderSteps() {
  const participants = state.houses.filter((house) => house.active).map(({ number }) => number).sort((left, right) => left - right);
  // Ein Haus ohne Teilnahme hat keine Rechnung. Deshalb zeigt der Rechenweg dann das erste teilnehmende Haus.
  const number = participants.includes(selectedNumber) ? selectedNumber : participants[0];
  stepHouse.replaceChildren(...participants.map((entry) => new Option(address(entry), entry)));
  stepHouse.disabled = !participants.length;
  stepHouse.value = number ?? "";

  // Die Nummern laufen über alle Abschnitte weiter, damit ein Schritt eindeutig benannt werden kann.
  let position = 0;
  byId("steps").replaceChildren(...explain(state, calculation, number, Number(stepMonth.value)).map(({ title, steps }) =>
    createElement("section", "", createElement("h3", "", title),
      createElement("div", "steps", ...steps.map((step) => createStep(step, ++position))))));
  renderToggleSteps();
}

function renderDetails(result) {
  byId("custom-price").hidden = state.tariffYear !== CUSTOM_TARIFF;
  byId("settlement-grid-price").textContent = result.gridRp === null ? "" : formatPrice(result.gridRp);
  byId("settlement-fee").textContent = result.feeChf === null ? "" : `CHF ${money.format(result.feeChf)}`;
  const pending = !result.houses;
  byId("detail-pending").hidden = !pending;
  byId("detail-results").hidden = pending;
  if (pending) {
    return;
  }

  byId("house-results-price").textContent = formatPrice(result.chosenPriceRp);
  byId("settlement-house-rows").replaceChildren(...result.houses.map((house) => {
    const input = state.houses.find(({ number }) => number === house.number);
    const row = tableRow("", [
      ...[house.consumption, house.own, house.bought, house.grid, house.sold, house.fedIn].map((value) => quantity.format(value)),
      ...[house.without, house.withCommunity, house.benefit].map((value) => money.format(value).replace("-", "−")),
    ]);
    const equipment = createElement("span", "equipment");
    if (input.hasPv) {
      equipment.append(createIcon("pv-icon", "Solaranlage"));
    }
    if (input.hasHeatPump) {
      equipment.append(createIcon("heat-pump-icon", "Wärmepumpe"));
    }
    row.firstElementChild.append(createElement("span", "house-number", String(house.number)), equipment);
    row.lastElementChild.classList.toggle("negative", !isWorthwhile(house.benefit));
    return row;
  }));

  const monthlyRow = (name, month) => tableRow(name, [
    month.consumption, month.production, month.own, month.bought, month.grid, month.fedIn,
  ].map((value) => quantity.format(value)));
  byId("settlement-month-rows").replaceChildren(...result.months.map((month) => monthlyRow(month.name, month)));
  byId("settlement-annual-row").replaceChildren(monthlyRow("Jahr", result.annual));
}

function update(persist = true) {
  if (persist) {
    save();
  }
  calculation = calculateSettlement(state);
  renderHouseResult();
  renderHouseButtons();
  renderPrice(calculation);
  renderDetails(calculation);
  renderSteps();
}

function nextHouse(numbers) {
  const all = state.houses.map(({ number }) => number);
  const index = all.indexOf(selectedNumber);
  const following = [...all.slice(index + 1), ...all.slice(0, index + 1)];
  const next = following.find((number) => numbers.includes(number));
  if (next !== undefined) {
    selectHouse(next);
  }
}

for (const year of Object.keys(TARIFFS)) {
  tariff.add(new Option(`Thurplus ${year}`, year));
}
tariff.add(new Option("Selber eingeben", CUSTOM_TARIFF));
for (const [index, name] of MONTH_NAMES.entries()) {
  stepMonth.add(new Option(name, index));
}
// Im Juni wird am meisten produziert. Damit sind alle Schritte von Beginn an gut sichtbar.
stepMonth.value = "5";
for (const { number } of state.houses) {
  const map = createMapHouse(number);
  const row = createBenefitRow(number);
  byId("site-map").append(map);
  houseButtons.set(number, [map, row]);
}
// Die Daten folgen der Reihenfolge entlang der Strasse. Im Diagramm findet man ein Haus schneller nach Nummer.
byId("benefit-rows").append(...[...houseButtons].sort(([left], [right]) => left - right).map(([, [, row]]) => row));

for (const [number, footprint] of Object.entries(excludedFootprints)) {
  const label = `${address(number)}, kann nicht teilnehmen`;
  const area = createElement("div", "map-excluded");
  area.title = label;
  area.setAttribute("role", "img");
  area.setAttribute("aria-label", label);
  placeOnMap(area, footprint);
  byId("site-map").append(area);
}

function showMapFallback() {
  byId("map-viewport").hidden = true;
  byId("map-image-error").hidden = false;
  if (calculation) {
    renderHouseButtons();
  }
}

mapImage.addEventListener("error", showMapFallback);
if (mapImage.complete && !mapImage.naturalWidth) {
  showMapFallback();
}

function choosePriceTenths(tenths) {
  const price = Math.round(tenths) / 10;
  state.priceRp = Math.min(Number(priceSlider.max), Math.max(Number(priceSlider.min), price));
  update();
}

// Der faire Preis ist auf Hundertstelrappen genau. Ein festes Raster am Regler würde den Griff neben die Markierung setzen.
// Deshalb wird erst die Eingabe gerundet.
priceSlider.addEventListener("input", () => choosePriceTenths(Number(priceSlider.value) * 10));
priceSlider.addEventListener("keydown", (event) => {
  const direction = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
  if (!direction || event.altKey || event.ctrlKey || event.metaKey) {
    return;
  }
  // Ohne festes Raster bestimmt der Browser die Schrittweite der Pfeiltasten. Sie soll einen Zehntelrappen betragen.
  event.preventDefault();
  const tenths = Math.round(Number(priceSlider.value) * 1000) / 100;
  choosePriceTenths(direction > 0 ? Math.floor(tenths) + 1 : Math.ceil(tenths) - 1);
});
byId("use-fair-price").addEventListener("click", () => {
  state.priceRp = null;
  update();
  // Der Knopf verschwindet nach dem Klick. Ohne neuen Fokus ginge die Position für die Tastatur verloren.
  priceSlider.focus();
});
byId("next-incomplete").addEventListener("click", () => nextHouse(calculation.missing));
active.addEventListener("change", () => {
  currentHouse().active = active.checked;
  update();
});
hasPv.addEventListener("change", () => {
  currentHouse().hasPv = hasPv.checked;
  update();
});
capacity.addEventListener("input", () => {
  currentHouse().capacityKwp = numericValue(capacity, true);
  update();
});
consumption.addEventListener("input", () => {
  currentHouse().consumptionKwh = numericValue(consumption);
  update();
});
hasHeatPump.addEventListener("change", () => {
  currentHouse().hasHeatPump = hasHeatPump.checked;
  update();
});
heatPump.addEventListener("input", () => {
  currentHouse().heatPumpKwh = numericValue(heatPump);
  update();
});
for (const option of profiles) {
  option.addEventListener("change", () => {
    currentHouse().profile = option.value;
    update();
  });
}
stepHouse.addEventListener("change", () => selectHouse(Number(stepHouse.value), false));
stepMonth.addEventListener("change", renderSteps);
byId("toggle-steps").addEventListener("click", () => {
  const steps = [...document.querySelectorAll(".step")];
  const open = steps.some((step) => !step.open);
  for (const step of steps) {
    step.open = open;
  }
});
tariff.addEventListener("change", () => {
  // Der bisherige Preis dient als Startwert. Ein leeres Feld würde das ganze Ergebnis ausblenden.
  if (tariff.value === CUSTOM_TARIFF && state.gridPriceRp === null) {
    state.gridPriceRp = Math.round(getTariffPrice(state.tariffYear) * 100) / 100;
  }
  state.tariffYear = tariff.value;
  renderSettings();
  update();
});
for (const [id, key] of settingFields) {
  byId(id).addEventListener("input", () => {
    state[key] = numericValue(byId(id), key === "gridPriceRp");
    update();
  });
}

byId("export-data").addEventListener("click", () => {
  const file = new Blob([JSON.stringify(state, null, 2) + "\n"], { type: "application/json" });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = "dohlenweg-solarstrom.json";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  report(importStatus, "Die Exportdatei wird heruntergeladen.");
});
byId("import-data").addEventListener("click", () => importFile.click());
importFile.addEventListener("change", async () => {
  const [file] = importFile.files;
  importFile.value = "";
  if (!file) {
    return;
  }

  let imported;
  try {
    imported = readState(JSON.parse(await file.text()));
  } catch (error) {
    const message = error instanceof SyntaxError ? "Die Datei ist keine gültige Exportdatei." : error.message;
    report(importStatus, `Import fehlgeschlagen. ${message}`, true);
    return;
  }

  confirmReplace({
    state: imported, origin: byId("import-data"),
    title: "Angaben aus Datei übernehmen?",
    text: "Die Datei ersetzt die Angaben aller 17 Häuser, die Annahmen und den Solarstrompreis.",
    action: "Angaben ersetzen",
    done: "Die Angaben wurden aus der Datei übernommen.",
  });
});
byId("reset-initial").addEventListener("click", () => confirmReplace({
  state: initialState(), origin: byId("reset-initial"),
  title: "Auf Startwerte zurücksetzen?",
  text: "Die Startwerte ersetzen die Angaben aller 17 Häuser, die Annahmen und den Solarstrompreis.",
  action: "Zurücksetzen",
  done: "Die Startwerte wurden wiederhergestellt.",
}));
byId("reset-empty").addEventListener("click", () => confirmReplace({
  state: emptyState(), origin: byId("reset-empty"),
  title: "Alle Angaben leeren?",
  text: "Die Angaben aller 17 Häuser werden gelöscht, und alle Häuser nehmen teil. Annahmen und Solarstrompreis werden auf die Startwerte zurückgesetzt.",
  action: "Angaben leeren",
  done: "Alle Angaben wurden geleert.",
}));

function confirmReplace(request) {
  pendingReplace = request;
  byId("replace-title").textContent = request.title;
  byId("replace-text").textContent = request.text;
  byId("replace-confirm").textContent = request.action;
  replaceDialog.returnValue = "cancel";
  replaceDialog.showModal();
}

replaceDialog.addEventListener("close", () => {
  if (replaceDialog.returnValue === "replace" && pendingReplace) {
    state = pendingReplace.state;
    renderSettings();
    renderHouseForm();
    update();
    report(importStatus, pendingReplace.done);
  }
  pendingReplace?.origin.focus();
  pendingReplace = null;
});

loadSaved();
renderSettings();
renderHouseForm();
update(false);
