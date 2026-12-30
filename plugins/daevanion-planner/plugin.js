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
const baselines = new Map();
let saveTimer;
let writingDraft = Promise.resolve();
const warnings = new Set();
const sdk = window.a2;
const t = index => locales[lang][index];
const className = key => window.plannerClasses[lang][key.toUpperCase()];
const nameOf = names => names?.[lang] || names?.en;
const number = value => value.toLocaleString(lang);
const format = (key, value) => data.stats[key]?.percent ? number(value / 100) + "%" : number(value);
const message = index => { $("status").textContent = index == null ? "" : t(index); };
const option = (value, name) => new Option(name, value);
const boardFor = () => data.boards.find(board => board.class === build.class && board.order === order);
const title = node => nameOf(data.titles[node.title]) || (node.skill ? nameOf(data.skills[node.skill[0]].name) : t(16));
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
  $("grid").style.setProperty("--cell", Math.max(14, cell * zoom) + "px");
}

function render() {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll("[data-t]")) el.textContent = t(+el.dataset.t);
  for (const el of document.querySelectorAll("[data-label]")) el.setAttribute("aria-label", t(+el.dataset.label));
  for (const el of document.querySelectorAll("[data-placeholder]")) {
    el.placeholder = t(+el.dataset.placeholder);
    el.setAttribute("aria-label", el.placeholder);
  }
  $("class").replaceChildren(...classes.map(key => option(key, className(key))));
  $("warnings").textContent = [...warnings].map(key => t({ legacy: 47, client: 48, adjusted: 49, invalid: 50 }[key])).join(" ");
  $("saved").setAttribute("aria-label", t(42));
  if ($("saved").options.length) $("saved").options[0].textContent = t(42);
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
  const picks = planner.picked(build, board);
  const taken = new Set(picks);
  const route = planner.path(build, board, node.id);
  const pathIds = new Set(route?.ids);
  const totals = planner.totals(build);
  const budget = build.budgets[board.pool];
  const spent = totals.spent[board.pool] || 0;
  const reserved = planner.reserved(build)[board.pool] || 0;
  const availablePoints = budget - reserved;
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
    const dormant = !selected && taken.has(item.id);
    button.className = "node " + (item.g?.toLowerCase() || "start");
    button.classList.toggle("active", selected);
    button.classList.toggle("dormant", dormant);
    const adjacent = board.nodes.some(other => active.has(other.id) &&
      Math.abs(item.r - other.r) + Math.abs(item.c - other.c) === 1);
    const available = adjacent && planner.eligible(board, item, build.level) && item.cost <= availablePoints;
    button.classList.toggle("locked", !selected && !dormant && !available);
    button.classList.toggle("available", !selected && !dormant && available);
    button.classList.toggle("route", pathIds.has(item.id));
    button.classList.toggle("focus", item === node);
    button.style.gridArea = item.r + "/" + item.c;
    button.textContent = symbols[grade] || "✦";
    button.title = title(item);
    button.setAttribute("aria-label", dormant ? button.title + " (" + t(54) + ")" : button.title);
    button.setAttribute("aria-pressed", selected || dormant);
    button.onclick = () => {
      focus = item.id;
      render();
      grid.querySelector(".focus")?.focus({ preventScroll: true });
    };
    return button;
  }));
  $("legend").replaceChildren(...[28,29,30,31,32,33,34,54].map((index, i) => {
    const label = document.createElement("span");
    const swatch = document.createElement("i");
    swatch.className = "node swatch " + (i < 4 ? data.grades[i].toLowerCase() : ["active", "available", "locked", "dormant"][i - 4]);
    swatch.textContent = symbols[i] || "";
    swatch.setAttribute("aria-hidden", "true");
    label.append(swatch, t(index));
    return label;
  }));
  $("poolLabel").textContent = nameOf(data.pools[board.pool].name);
  $("budget").max = data.pools[board.pool].max;
  $("budget").value = budget;
  $("progress").max = budget || 1;
  $("progress").value = spent;
  $("progress").setAttribute("aria-label", nameOf(data.pools[board.pool].name));
  $("points").textContent = t(15) + " " + number(spent) + " / " + number(budget) + " · " + t(46) + " " + number(availablePoints) +
    (reserved > spent ? " · " + t(51) + " " + number(reserved - spent) : "");
  const boardGold = board.nodes.reduce((sum, item) => sum + (picks.includes(item.id) ? item.gold || 0 : 0), 0);
  $("kinah").textContent = t(45) + " · " + t(43) + " " + number(boardGold) + " · " + t(44) + " " + number(planner.totals({ ...build, level: 999 }).gold);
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
  const canAfford = route && route.cost <= availablePoints;
  const required = Math.max(board.level, node.lv || 0);
  $("requirement").textContent = build.level < required ? t(20) + " " + required :
    planner.free(node) ? t(26) : remove ? (reset.affected.length > 1 ? t(27) : "") :
    !route ? t(21) : !canAfford ? t(22) : "";
  $("apply").textContent = remove ? t(17) : route ? t(route.ids.length > 1 ? 19 : 18) + " · " + number(route.cost) : t(18);
  $("apply").hidden = planner.free(node);
  $("apply").disabled = planner.free(node) || (!remove && !canAfford);
  $("apply").onclick = () => {
    if (reset) {
      confirmReset(reset, t(17) + " · " + title(node));
      return;
    }
    undo = null;
    build.nodes[board.id] = [...picks, ...route.ids];
    changed();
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
    cell.textContent = t(41);
    rows.push(row);
  }
  $("bonuses").replaceChildren(...rows);
  fit();
}

function change(value) {
  message();
  try { build = planner.validate(value); undo = null; changed(); return; }
  catch { message(23); }
  render();
}

function savedOptions() {
  const placeholder = option("", t(42));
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
    message(25);
  } catch { message(24); }
  finally {
    $("save").disabled = false;
    savedOptions();
  }
}

function stash() {
  drafts.set(build.class, build);
  if (current) baselines.set(build.class, current);
}

function flushDraft() {
  if (saveTimer == null) return;
  clearTimeout(saveTimer);
  saveTimer = undefined;
  stash();
  const encode = entries => Object.fromEntries([...entries].map(([key, value]) => [key, planner.encode(value)]));
  const snapshot = { class: build.class, drafts: encode(drafts), baselines: encode(baselines) };
  writingDraft = writingDraft.then(() => sdk.storage.set("drafts", snapshot)).catch(() => message(24));
}

function changed() {
  if (sdk) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushDraft, 300);
  }
  render();
}

function restoreDraft(snapshot) {
  if (snapshot == null) return;
  function restore(source, target) {
    for (const [key, code] of Object.entries(source || {})) {
      try {
        const result = planner.decode(code);
        if (result.build.class !== key) throw Error("class");
        target.set(key, result.build);
        for (const warning of result.warnings) warnings.add(warning);
      } catch { warnings.add("invalid"); }
    }
  }
  restore(snapshot.drafts, drafts);
  restore(snapshot.baselines, baselines);
  build = drafts.get(snapshot.class) || build;
  current = baselines.get(build.class) || null;
}

$("class").onchange = () => {
  undo = null;
  stash();
  build = drafts.get($("class").value) || planner.create($("class").value, build.level);
  order = 1;
  focus = null;
  current = baselines.get(build.class) || null;
  message();
  changed();
};
$("level").onchange = () => change({ ...build, level: $("level").valueAsNumber });
$("budget").onchange = () => change({ ...build, budgets: { ...build.budgets, [boardFor().pool]: $("budget").valueAsNumber } });
function confirmReset(preview, label) {
  if (!preview.affected.length) return;
  $("resetTitle").textContent = label;
  $("confirmReset").textContent = label;
  const refunds = Object.entries(preview.refunds).map(([pool, value]) =>
    nameOf(data.pools[pool].name) + " +" + number(value));
  $("resetEstimate").textContent = [t(45) + " " + number(preview.kinah), ...refunds].join(" · ");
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
    changed();
  };
  dialog.showModal();
}
$("reset").onclick = () => confirmReset(window.previewPlannerReset(planner, build, [boardFor()]), t(4));
$("resetAll").onclick = () => confirmReset(window.previewPlannerReset(planner, build, data.boards), t(35));
$("undo").onclick = () => {
  if (!undo) return;
  build = undo;
  undo = null;
  changed();
};
$("capture").onclick = () => { current = planner.validate(build); changed(); };
$("plus").onclick = () => { zoom = Math.min(3, zoom * 1.2); fit(); };
$("minus").onclick = () => { zoom = Math.max(.4, zoom / 1.2); fit(); };
$("fit").onclick = () => { zoom = 1; fit(); };
new ResizeObserver(fit).observe($("viewport"));
$("export").onclick = () => { $("code").value = planner.encode(build); $("code").select(); };
function load(code) {
  message();
  try {
    const result = planner.decode(code.trim());
    const next = result.build;
    if (next.class !== build.class) {
      stash();
      current = baselines.get(next.class) || null;
    }
    warnings.clear();
    for (const warning of result.warnings) warnings.add(warning);
    undo = null;
    build = next;
    order = 1;
    focus = null;
    changed();
  } catch { message(23); }
}
$("import").onclick = () => load($("code").value);
$("saved").onchange = updateSavedActions;
$("load").onclick = () => load(saved[+$("saved").value].code);
$("delete").onclick = () => persist(saved.filter((_, index) => index !== +$("saved").value));
$("save").onclick = () => {
  const name = $("name").value.trim() || className(build.class) + " " + (saved.length + 1);
  persist([...saved, { name, code: planner.encode(build) }]);
};
render();
savedOptions();
if (sdk) {
  document.body.inert = true;
  sdk.on("language", code => {
    const aliases = { zh: "zh-Hans", tw: "zh-Hant", "zh-TW": "zh-Hant", "zh-CN": "zh-Hans" };
    lang = Object.hasOwn(locales, code) ? code : aliases[code] || "en";
    render();
  });
  Promise.all([
    sdk.storage.get("builds").then(items => {
      if (Array.isArray(items)) saved = items.filter(item => typeof item?.name === "string" && typeof item.code === "string");
    }).catch(() => message(24)),
    sdk.storage.get("drafts").then(restoreDraft).catch(() => message(24))
  ]).finally(() => {
    document.body.inert = false;
    savedOptions();
    render();
  });
  window.addEventListener("pagehide", flushDraft);
  sdk.ready();
}
