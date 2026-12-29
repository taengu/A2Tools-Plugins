"use strict";
const data = window.DAEVANION;
const planner = window.createPlanner(data);
const $ = id => document.getElementById(id);
const classes = [...new Set(data.boards.map(board => board.class))];
const locales = window.plannerLocale;
let lang = "en";
let order = 1;
let build = planner.create("Sorcerer");
let current = null;
let focus = null;
let zoom = 1;
let saved = [];
let undo = null;
const drafts = new Map();
const sdk = window.a2;
const words = () => locales[lang].split("|");
const t = index => words()[index];
const nameOf = names => names?.[lang] || names?.en;
const number = value => value.toLocaleString(lang);
const format = (key, value) => data.stats[key]?.percent ? number(value / 100) + "%" : number(value);
const message = index => { $("status").textContent = index == null ? "" : t(index); };
const option = (value, name) => new Option(name, value);
const boardFor = () => data.boards.find(board => board.class === build.class && board.order === order);
const title = node => nameOf(data.titles[node.title]) || (node.skill ? nameOf(data.skills[node.skill[0]].name) : t(19));
const symbols = ["✧", "Ⅱ", "Σ", "◈"];

function fit() {
  const view = $("viewport");
  const board = boardFor();
  const grid = $("grid");
  const rows = board.nodes.map(node => node.r);
  const cols = board.nodes.map(node => node.c);
  const minRow = Math.min(...rows), maxRow = Math.max(...rows);
  const minCol = Math.min(...cols), maxCol = Math.max(...cols);
  const tracks = (length, min, max) => Array.from({ length }, (_, index) =>
    index + 1 >= min && index + 1 <= max ? "var(--cell)" : "0px").join(" ");
  grid.style.gridTemplateRows = tracks(data.grid[0], minRow, maxRow);
  grid.style.gridTemplateColumns = tracks(data.grid[1], minCol, maxCol);
  const cell = Math.min((view.clientWidth - 4) / (maxCol - minCol + 1),
    (view.clientHeight - 4) / (maxRow - minRow + 1));
  $("grid").style.setProperty("--cell", Math.max(12, cell * zoom) + "px");
}

function render() {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll("[data-t]")) el.textContent = t(+el.dataset.t);
  for (const el of document.querySelectorAll("[data-placeholder]")) {
    el.placeholder = t(+el.dataset.placeholder);
    el.setAttribute("aria-label", el.placeholder);
  }
  $("language").value = lang;
  $("saved").setAttribute("aria-label", t(45));
  if ($("saved").options.length) $("saved").options[0].textContent = t(45);
  $("class").value = build.class;
  $("level").value = build.level;
  const board = boardFor();
  $("boards").replaceChildren(...data.boards.filter(item => item.class === build.class).map(item => {
    const button = document.createElement("button");
    button.textContent = nameOf(item.name);
    button.setAttribute("aria-pressed", item === board);
    button.onclick = () => { order = item.order; focus = null; render(); };
    return button;
  }));
  const node = board.nodes.find(item => item.id === focus) || board.nodes.find(item => item.t === "Start");
  const active = planner.reachable(build, board);
  const route = planner.path(build, board, node.id);
  const pathIds = new Set(route?.ids);
  const totals = planner.totals(build);
  const budget = build.budgets[board.pool];
  const spent = totals.spent[board.pool] || 0;
  const grid = $("grid");
  const cells = new Map(board.nodes.map(item => [item.r + "," + item.c, item]));
  const edges = [];
  for (const item of board.nodes) {
    for (const [dr, dc] of [[0, 1], [1, 0]]) {
      const next = cells.get((item.r + dr) + "," + (item.c + dc));
      if (!next) continue;
      const edge = document.createElement("span");
      edge.className = "edge " + (dr ? "vertical" : "horizontal");
      edge.style.gridArea = item.r + "/" + item.c;
      edge.setAttribute("aria-hidden", "true");
      edge.classList.toggle("linked", active.has(item.id) && active.has(next.id));
      edge.classList.toggle("preview", (pathIds.has(item.id) || pathIds.has(next.id)) &&
        (active.has(item.id) || pathIds.has(item.id)) && (active.has(next.id) || pathIds.has(next.id)));
      edges.push(edge);
    }
  }
  grid.replaceChildren(...edges, ...board.nodes.map(item => {
    const button = document.createElement("button");
    const grade = data.grades.indexOf(item.g);
    const selected = active.has(item.id);
    button.className = "node " + (item.g?.toLowerCase() || "start");
    button.classList.toggle("active", selected);
    const adjacent = board.nodes.some(other => active.has(other.id) &&
      Math.abs(item.r - other.r) + Math.abs(item.c - other.c) === 1);
    const available = adjacent && planner.eligible(board, item, build.level) && item.cost <= budget - spent;
    button.classList.toggle("locked", !selected && !available);
    button.classList.toggle("available", !selected && available);
    button.classList.toggle("route", pathIds.has(item.id));
    button.classList.toggle("focus", item === node);
    button.style.gridArea = item.r + "/" + item.c;
    button.textContent = symbols[grade] || "✦";
    button.title = title(item);
    button.setAttribute("aria-label", button.title);
    button.setAttribute("aria-pressed", selected);
    button.onclick = () => {
      focus = item.id;
      render();
      grid.querySelector(".focus")?.focus({ preventScroll: true });
    };
    return button;
  }));
  $("legend").replaceChildren(...[31,32,33,34,35,36,37].map((index, i) => {
    const label = document.createElement("span");
    const swatch = document.createElement("i");
    swatch.className = "node swatch " + (i < 4 ? data.grades[i].toLowerCase() : ["active", "available", "locked"][i - 4]);
    swatch.textContent = symbols[i] || "";
    swatch.setAttribute("aria-hidden", "true");
    label.append(swatch, t(index));
    return label;
  }));
  const picks = planner.picked(build, board);
  $("boardName").textContent = nameOf(board.name);
  $("boardName").title = nameOf(board.about) || "";
  $("poolLabel").textContent = nameOf(data.pools[board.pool].name);
  $("budget").max = data.pools[board.pool].max;
  $("budget").value = budget;
  $("progress").max = budget || 1;
  $("progress").value = spent;
  $("progress").setAttribute("aria-label", nameOf(data.pools[board.pool].name));
  $("points").textContent = t(17) + " " + number(spent) + " / " + number(budget) + " · " + t(36) + " " + number(budget - spent);
  const boardGold = board.nodes.reduce((sum, item) => sum + (picks.includes(item.id) ? item.gold || 0 : 0), 0);
  $("kinah").textContent = t(48) + " · " + t(46) + " " + number(boardGold) + " · " + t(47) + " " + number(totals.gold);
  $("reset").disabled = !picks.length;
  $("resetAll").disabled = !Object.values(build.nodes).some(ids => ids.length);
  $("undo").disabled = !undo;
  $("nodeName").textContent = title(node);
  const effects = (node.stats || []).map(([key, value]) => nameOf(data.stats[key].name) + " +" + format(key, value));
  if (node.skill) effects.push(nameOf(data.skills[node.skill[0]].name) + " +" + number(node.skill[1]));
  $("effects").replaceChildren(...effects.map(value => {
    const row = document.createElement("div");
    row.textContent = value;
    return row;
  }));
  const remove = picks.includes(node.id);
  const reset = remove ? window.previewPlannerReset(planner, build, [board], node.id) : null;
  const canAfford = route && route.cost <= budget - spent;
  const required = Math.max(board.level, node.lv || 0);
  $("requirement").textContent = build.level < required ? t(23) + " " + required :
    planner.free(node) ? t(29) : remove ? (reset.affected.length > 1 ? t(30) : "") :
    !route ? t(24) : !canAfford ? t(25) : "";
  $("apply").textContent = remove ? t(20) : route ? t(route.ids.length > 1 ? 22 : 21) + " · " + number(route.cost) : t(21);
  $("apply").hidden = planner.free(node);
  $("apply").disabled = planner.free(node) || (!remove && !canAfford);
  $("apply").onclick = () => {
    if (reset) {
      confirmReset(reset, t(20) + " · " + title(node));
      return;
    }
    undo = null;
    build.nodes[board.id] = [...picks, ...route.ids];
    render();
  };
  const baseline = current || planner.create(build.class, 1);
  const before = planner.totals(baseline);
  const rows = [];
  for (const group of ["stats", "skills"]) {
    for (const key of new Set([...Object.keys(totals[group]), ...Object.keys(before[group])])) {
      const oldValue = before[group][key] || 0;
      const newValue = totals[group][key] || 0;
      const delta = newValue - oldValue;
      const display = value => group === "stats" ? format(key, value) : number(value);
      const row = document.createElement("tr");
      for (const value of [nameOf(data[group][key].name), display(oldValue), display(newValue), (delta > 0 ? "+" : "") + display(delta)]) {
        row.insertCell().textContent = value;
      }
      row.lastElementChild.className = delta > 0 ? "gain" : delta < 0 ? "loss" : "even";
      rows.push(row);
    }
  }
  if (!rows.length) {
    const row = document.createElement("tr");
    const cell = row.insertCell();
    cell.colSpan = 4;
    cell.className = "comparison-empty";
    cell.textContent = t(44);
    rows.push(row);
  }
  $("bonuses").replaceChildren(...rows);
  fit();
}

function change(value) {
  message();
  try { build = planner.validate(value); undo = null; }
  catch { message(26); }
  render();
}

function savedOptions() {
  const placeholder = option("", t(45));
  placeholder.disabled = true;
  $("saved").replaceChildren(placeholder, ...saved.map((item, index) => option(index, item.name)));
  $("saved").value = "";
  updateSavedActions();
}

function updateSavedActions() {
  $("load").disabled = $("delete").disabled = $("saved").value === "";
}

async function persist(next) {
  message();
  $("save").disabled = $("delete").disabled = true;
  try {
    if (!sdk) throw Error("storage");
    await sdk.storage.set("builds", next);
    saved = next;
    message(28);
  } catch { message(27); }
  finally {
    $("save").disabled = false;
    savedOptions();
  }
}

$("class").replaceChildren(...classes.map(key => option(key, key === "Fighter" ? "Brawler" : key)));
$("language").replaceChildren(...Object.keys(locales).map(key => option(key, new Intl.DisplayNames([key], { type: "language" }).of(key))));
$("language").onchange = () => { lang = $("language").value; message(); render(); };
$("class").onchange = () => {
  undo = null;
  drafts.set(build.class, build);
  build = drafts.get($("class").value) || planner.create($("class").value, build.level);
  order = 1;
  focus = null;
  current = null;
  message();
  render();
};
$("level").onchange = () => {
  const value = { ...build, level: $("level").valueAsNumber, nodes: {} };
  for (const board of data.boards.filter(board => board.class === build.class)) {
    const reachable = planner.reachable(value, board, planner.picked(build, board));
    value.nodes[board.id] = planner.picked(build, board).filter(id => reachable.has(id));
  }
  change(value);
};
$("budget").onchange = () => change({ ...build, budgets: { ...build.budgets, [boardFor().pool]: $("budget").valueAsNumber } });
function confirmReset(preview, label) {
  if (!preview.affected.length) return;
  $("resetTitle").textContent = label;
  $("confirmReset").textContent = label;
  const refunds = Object.entries(preview.refunds).map(([pool, value]) =>
    nameOf(data.pools[pool].name) + " +" + number(value));
  $("resetEstimate").textContent = [t(48) + " " + number(preview.kinah), ...refunds].join(" · ");
  $("resetNodes").replaceChildren(...preview.affected.map(({ board, node }) => {
    const item = document.createElement("li");
    item.textContent = nameOf(board.name) + " · " + title(node) + " (" + node.r + ", " + node.c + ")";
    return item;
  }));
  const dialog = $("resetDialog");
  $("cancelReset").onclick = () => dialog.close();
  $("confirmReset").onclick = () => {
    dialog.close();
    undo = build;
    build = preview.next;
    render();
  };
  dialog.showModal();
}
$("reset").onclick = () => confirmReset(window.previewPlannerReset(planner, build, [boardFor()]), t(4));
$("resetAll").onclick = () => confirmReset(window.previewPlannerReset(planner, build, data.boards), t(38));
$("undo").onclick = () => {
  if (!undo) return;
  build = undo;
  undo = null;
  render();
};
$("capture").onclick = () => { current = planner.validate(build); render(); };
$("plus").onclick = () => { zoom = Math.min(3, zoom * 1.2); fit(); };
$("minus").onclick = () => { zoom = Math.max(.4, zoom / 1.2); fit(); };
$("fit").onclick = () => { zoom = 1; fit(); };
new ResizeObserver(fit).observe($("viewport"));
$("export").onclick = () => { $("code").value = planner.encode(build); $("code").select(); };
function load(code) {
  message();
  try {
    const next = planner.decode(code.trim());
    if (next.class !== build.class) {
      drafts.set(build.class, build);
      current = null;
    }
    undo = null;
    build = next;
    order = 1;
    focus = null;
    render();
  } catch { message(26); }
}
$("import").onclick = () => load($("code").value);
$("saved").onchange = updateSavedActions;
$("load").onclick = () => load(saved[+$("saved").value].code);
$("delete").onclick = () => persist(saved.filter((_, index) => index !== +$("saved").value));
$("save").onclick = () => {
  const name = $("name").value.trim() || build.class + " " + (saved.length + 1);
  persist([...saved, { name, code: planner.encode(build) }]);
};
render();
savedOptions();
if (sdk) {
  $("save").disabled = true;
  sdk.on("language", code => {
    const aliases = { zh: "zh-Hans", tw: "zh-Hant", "zh-TW": "zh-Hant", "zh-CN": "zh-Hans" };
    lang = Object.hasOwn(locales, code) ? code : aliases[code] || "en";
    render();
  });
  sdk.storage.get("builds").then(items => {
    if (Array.isArray(items)) saved = items.filter(item => typeof item?.name === "string" && typeof item.code === "string");
  }).catch(() => message(27)).finally(() => { $("save").disabled = false; savedOptions(); });
  sdk.ready();
}
