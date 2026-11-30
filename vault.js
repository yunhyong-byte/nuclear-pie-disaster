"use strict";

const SHIFT_SECONDS = 70;
const FREEZER_CAPACITY = 2;
const COLUMNS = 5;
const ROWS = 5;

const NORTH = 1;
const EAST = 2;
const SOUTH = 4;
const WEST = 8;

const directions = [
  { bit: NORTH, opposite: SOUTH, dx: 0, dy: -1, name: "north" },
  { bit: EAST, opposite: WEST, dx: 1, dy: 0, name: "east" },
  { bit: SOUTH, opposite: NORTH, dx: 0, dy: 1, name: "south" },
  { bit: WEST, opposite: EAST, dx: -1, dy: 0, name: "west" },
];

const straight = (turns) => ({ kind: "pipe", name: "Straight pipe", ports: EAST | WEST, turns });
const bend = (ports, turns) => ({ kind: "pipe", name: "Elbow pipe", ports, turns });
const junction = (ports, turns) => ({ kind: "pipe", name: "Three-way pipe", ports, turns });
const rack = (label) => ({ kind: "rack", label, ports: WEST });

const blueprint = [
  bend(EAST | SOUTH, 1), bend(SOUTH | WEST, 2), bend(EAST | SOUTH, 1), straight(1), rack("A"),
  bend(NORTH | EAST, 3), bend(NORTH | WEST, 1), junction(NORTH | EAST | SOUTH, 3), straight(0), rack("B"),
  { kind: "pump", ports: EAST }, straight(1), junction(NORTH | SOUTH | WEST, 1), bend(SOUTH | EAST, 0), bend(SOUTH | WEST, 3),
  null, null, junction(NORTH | EAST | SOUTH, 3), straight(1), rack("C"),
  null, null, bend(NORTH | EAST, 2), straight(0), rack("D"),
];

const catalogue = [
  { rack: "A", id: "A-17", name: "Beef mince pie", date: "c. 1670", initialThaw: 71, thawRate: 2.6 },
  { rack: "B", id: "B-04", name: "Lemon mince pie", date: "c. 1824", initialThaw: 36, thawRate: 1.4 },
  { rack: "C", id: "C-12", name: "Plum and suet pie", date: "c. 1756", initialThaw: 43, thawRate: 1.8 },
  { rack: "D", id: "D-09", name: "Spiced apple mince pie", date: "c. 1912", initialThaw: 19, thawRate: 1.3 },
];

const byId = (id) => document.getElementById(id);
const screens = [byId("briefing"), byId("vault"), byId("report")];
const intervalDelay = 125;

let shift;
let timer;
let tileViews = [];
let specimenViews = [];

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function showScreen(id) {
  for (const screen of screens) screen.hidden = screen.id !== id;
  window.scrollTo(0, 0);
  byId(id + "-title").focus({ preventScroll: true });
}

function rotate(ports) {
  return ((ports << 1) & 15) | (ports >> 3);
}

function initialPorts(tile) {
  let ports = tile.ports;
  for (let turn = 0; turn < (tile.turns ?? 0); turn++) ports = rotate(ports);
  return ports;
}

function findFlow() {
  const pump = shift.tiles.findIndex((tile) => tile?.kind === "pump");
  const queue = [pump];
  const flowing = new Set(queue);
  const racks = new Set();

  for (const index of queue) {
    const tile = shift.tiles[index];
    if (tile.kind === "rack") racks.add(tile.label);

    for (const { bit, opposite, dx, dy } of directions) {
      if (!(tile.ports & bit)) continue;

      const x = index % COLUMNS + dx;
      const y = Math.floor(index / COLUMNS) + dy;
      if (x < 0 || x >= COLUMNS || y < 0 || y >= ROWS) continue;

      const next = y * COLUMNS + x;
      if (!(shift.tiles[next]?.ports & opposite) || flowing.has(next)) continue;
      flowing.add(next);
      queue.push(next);
    }
  }

  shift.flowing = flowing;
  shift.cooling = racks;
}

function buildBoard() {
  const board = byId("pipe-board");
  board.replaceChildren();
  tileViews = shift.tiles.map((tile, index) => {
    if (!tile) {
      const blank = element("div", "board-tile blank");
      blank.setAttribute("aria-hidden", "true");
      board.append(blank);
      return null;
    }

    const isPipe = tile.kind === "pipe";
    const node = element(isPipe ? "button" : "div", "board-tile");
    const shape = element("span", "pipe-shape");
    shape.setAttribute("aria-hidden", "true");

    const arms = directions.map(({ name }) => element("span", name));
    shape.append(...arms, element("i"));
    node.append(shape);

    if (isPipe) {
      node.type = "button";
      node.addEventListener("click", () => turnPipe(index));
    } else {
      const isPump = tile.kind === "pump";
      node.append(element("span", "terminal-tag", isPump ? "Pump" : "Rack " + tile.label));
    }
    board.append(node);
    return { node, arms };
  });
}

function buildSpecimens() {
  const list = byId("specimens");
  specimenViews = shift.specimens.map((specimen) => {
    const row = element("li");
    const button = element("button", "specimen-button");
    button.type = "button";
    const name = element("span", "specimen-name", specimen.name);
    name.append(element("small", "", "Rack " + specimen.rack + " · " + specimen.id));
    const status = element("span", "specimen-state");
    const meter = element("progress");
    meter.max = 100;
    meter.setAttribute("aria-label", specimen.name + " thaw");
    const statusLabel = element("span");
    status.append(meter, statusLabel);
    button.append(name, status);
    button.addEventListener("click", () => selectSpecimen(specimen.id));
    row.append(button);
    return { row, button, status, meter, statusLabel };
  });
  list.replaceChildren(...specimenViews.map(({ row }) => row));
}

function updateBoard() {
  for (const [index, view] of tileViews.entries()) {
    if (!view) continue;
    const tile = shift.tiles[index];
    view.node.classList.toggle("flowing", shift.flowing.has(index));
    for (const [direction, arm] of view.arms.entries()) {
      arm.hidden = !(tile.ports & directions[direction].bit);
    }
    if (tile.kind !== "pipe") continue;

    const row = Math.floor(index / COLUMNS) + 1;
    const column = index % COLUMNS + 1;
    const outlets = directions.filter(({ bit }) => tile.ports & bit).map(({ name }) => name).join(", ");
    const label = tile.name + ", row " + row + ", column " + column + ", open " + outlets;
    view.node.setAttribute("aria-label", label + (shift.flowing.has(index) ? ", coolant flowing" : ""));
    view.node.setAttribute("aria-disabled", String(shift.phase !== "running"));
  }
  byId("cooling-count").textContent = shift.cooling.size + " of " + catalogue.length + " racks cooling";
}

function isSelectable(specimen) {
  return shift.phase === "running" && !specimen.spoiled && !specimen.transferred;
}

function updateSpecimens() {
  for (const [index, specimen] of shift.specimens.entries()) {
    const view = specimenViews[index];
    const thaw = Math.floor(specimen.thaw);
    let state = "Warming";
    if (specimen.spoiled) state = "Spoiled";
    else if (specimen.transferred) state = "In freezer";
    else if (shift.cooling.has(specimen.rack)) state = "Cooling";

    view.status.dataset.state = state;
    view.statusLabel.textContent = thaw + "% thaw · " + state;
    view.meter.value = thaw;
    view.button.setAttribute("aria-pressed", String(shift.selected === specimen.id));
    view.button.setAttribute("aria-disabled", String(!isSelectable(specimen)));
  }
}

function updateFreezer() {
  const occupied = shift.specimens.filter(({ transferred }) => transferred);
  const free = FREEZER_CAPACITY - occupied.length;
  byId("freezer-capacity").textContent = free + " of " + FREEZER_CAPACITY + " slots free";

  const slots = byId("freezer-slots").children;
  for (const [index, slot] of Array.from(slots).entries()) {
    const specimen = occupied[index];
    slot.textContent = specimen ? specimen.id + " · Stored" : "Empty slot";
    slot.classList.toggle("occupied", Boolean(specimen));
  }

  byId("transfer-pie").setAttribute("aria-disabled", String(!shift.selected || free === 0));
}

function updateClock() {
  const seconds = Math.ceil(shift.seconds);
  const minutes = String(Math.floor(seconds / 60)).padStart(2, "0");
  const remainder = String(seconds % 60).padStart(2, "0");
  const clock = byId("clock");
  const time = minutes + ":" + remainder;
  if (clock.value !== time) clock.value = time;
  clock.parentElement.classList.toggle("urgent", seconds <= 10);
}

function announce(message) {
  const status = byId("shift-message");
  status.textContent = message;
}

function openVault() {
  clearInterval(timer);
  shift = {
    phase: "inspection",
    seconds: SHIFT_SECONDS,
    tiles: blueprint.map((tile) => tile && { ...tile, ports: initialPorts(tile) }),
    specimens: catalogue.map((entry) => ({ ...entry, thaw: entry.initialThaw, transferred: false, spoiled: false })),
    selected: null,
    lastUpdate: null,
  };

  byId("start-shift").hidden = false;
  byId("back-to-briefing").hidden = false;
  byId("shift-in-progress").hidden = true;
  byId("shift-message").hidden = false;
  byId("shift-instructions").textContent = "Inspect the racks and check the backup freezer. The shift clock starts when you’re ready.";
  announce("");
  findFlow();
  buildBoard();
  buildSpecimens();
  updateBoard();
  updateSpecimens();
  updateFreezer();
  updateClock();
  showScreen("vault");
}

function startShift() {
  if (shift.phase !== "inspection") return;
  shift.phase = "running";
  shift.lastUpdate = performance.now();
  byId("start-shift").hidden = true;
  byId("back-to-briefing").hidden = true;
  byId("shift-in-progress").hidden = false;
  byId("shift-instructions").textContent = "Restore coolant to the racks and move the worst-affected specimens to the backup freezer.";
  updateBoard();
  updateSpecimens();
  byId("vault-title").focus({ preventScroll: true });
  announce("Shift started.");
  timer = setInterval(tick, intervalDelay);
}

function tick() {
  if (shift.phase !== "running") return;
  const now = performance.now();
  const elapsed = Math.min(shift.seconds, Math.max(0, (now - shift.lastUpdate) / 1000));
  shift.lastUpdate = now;
  shift.seconds = Math.max(0, shift.seconds - elapsed);

  for (const specimen of shift.specimens) {
    if (specimen.spoiled || specimen.transferred || shift.cooling.has(specimen.rack)) continue;
    specimen.thaw = Math.min(100, specimen.thaw + elapsed * specimen.thawRate);
    if (specimen.thaw < 100) continue;
    specimen.spoiled = true;
    if (shift.selected === specimen.id) shift.selected = null;
    announce(specimen.name + " has spoiled.");
  }

  updateClock();
  if (!finishIfResolved()) {
    updateSpecimens();
    updateFreezer();
  }
}

function turnPipe(index) {
  if (shift.phase !== "running") return;
  tick();
  if (shift.phase !== "running") return;
  const previousCooling = shift.cooling;
  shift.tiles[index].ports = rotate(shift.tiles[index].ports);
  findFlow();
  for (const { rack: label } of catalogue) {
    if (shift.cooling.has(label) && !previousCooling.has(label)) announce("Rack " + label + " is cooling.");
    if (!shift.cooling.has(label) && previousCooling.has(label)) announce("Rack " + label + " has lost coolant.");
  }
  if (finishIfResolved()) return;
  updateBoard();
  updateSpecimens();
}

function selectSpecimen(id) {
  if (shift.phase !== "running") return;
  tick();
  if (shift.phase !== "running") return;
  const specimen = shift.specimens.find((entry) => entry.id === id);
  if (!isSelectable(specimen)) return;
  shift.selected = shift.selected === id ? null : id;
  updateSpecimens();
  updateFreezer();
}

function transferPie() {
  if (shift.phase !== "running" || !shift.selected) return;
  tick();
  if (shift.phase !== "running" || !shift.selected) return;
  if (shift.specimens.filter(({ transferred }) => transferred).length >= FREEZER_CAPACITY) return;

  const specimen = shift.specimens.find(({ id }) => id === shift.selected);
  specimen.transferred = true;
  shift.selected = null;
  announce(specimen.name + " moved to the backup freezer.");
  if (finishIfResolved()) return;
  updateSpecimens();
  updateFreezer();
}

function finishIfResolved() {
  const allResolved = shift.specimens.every(
    (specimen) => specimen.spoiled || specimen.transferred || shift.cooling.has(specimen.rack)
  );
  if (shift.seconds > 0 && !allResolved) return false;

  clearInterval(timer);
  shift.phase = "reported";

  const spoiled = shift.specimens.filter((specimen) => specimen.spoiled);
  const transferred = shift.specimens.filter((specimen) => specimen.transferred).length;
  const totals = [
    ["Survived on racks", catalogue.length - spoiled.length - transferred],
    ["In backup freezer", transferred],
    ["Spoiled specimens", spoiled.length],
  ];
  byId("report-totals").replaceChildren(...totals.map(([label, value]) => {
    const total = element("div");
    total.append(element("dt", "", label), element("dd", "", value));
    return total;
  }));

  byId("appeal-copy").textContent = spoiled.length
    ? "The Archive would be grateful for replacements for the following specimens."
    : "All specimens survived this shift. No replacement pies are required.";
  byId("appeal-list").replaceChildren(...spoiled.map(({ name, date, id }) =>
    element("li", "", name + ", " + date + " (" + id + ")")
  ));
  byId("appeal-list").nextElementSibling.hidden = !spoiled.length;

  showScreen("report");
  return true;
}

byId("open-vault").addEventListener("click", openVault);
byId("reopen-vault").addEventListener("click", openVault);
byId("start-shift").addEventListener("click", startShift);
byId("transfer-pie").addEventListener("click", transferPie);
byId("back-to-briefing").addEventListener("click", () => showScreen("briefing"));
byId("read-briefing").addEventListener("click", () => showScreen("briefing"));
