// Bars of your own, presets per class, crowd control on you, stacks and your
// HP and mana (Cooldowns 0.3.0).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = (name) => readFileSync(new URL(`../plugins/cooldowns/${name}`, import.meta.url), "utf8");

function engine({ prefs = {}, now = 1000, readStorage = async () => null, setDisplayName } = {}) {
  const clock = { now };
  const stored = {};
  const opened = [];
  const sent = new Map();
  const handlers = new Map();
  const plugin = source("plugin.js");
  const barActions = plugin.slice(plugin.indexOf("for (const [key, el] of Object.entries(barEls)) {", plugin.indexOf("function renderTimerPaint(")),
    plugin.indexOf("// Its skills and buffs go back"));
  const context = vm.createContext({
    window: {}, UI: { en: { cc: {} } }, TextEncoder, clock,
    Date: class extends Date { static now() { return clock.now; } },
    document: { querySelector: () => ({}) },
    setTimeout: () => 1, clearTimeout() {}, setInterval() {},
    a2: {
      storage: { get: readStorage, async set(k, v) { stored[k] = JSON.parse(JSON.stringify(v)); } },
      widgets: {
        async open(name) { opened.push(name); },
        async close() {},
        setDisplayName,
        async send(name, data) { sent.set(name, data); },
      },
    },
    pageButton(selector, type) {
      return { type, addEventListener(event, fn) { handlers.set(selector + ":" + event, fn); } };
    },
  });
  vm.runInContext(`${source("skills.js")}\n${source("controls.js")}\n${source("plugin.js").split("// ---- The page")[0]}
    function renderSkills() {}
    function renderAll() {}
    function renderBars() {}
    function renderBuffs() {}
    function renderBarOrder() {}
    let barPicked = "bar";
    const curBar = () => barById(barPicked) || barList()[0];
    const barEls = {
      skillsShow: pageButton("skillsShow"),
      direction: pageButton("direction"),
      timerColorMode: pageButton("timerColorMode"),
      timerColorStart: pageButton("timerColorStart", "color"),
      timerColorEnd: pageButton("timerColorEnd", "color"),
    };
    const renderTimerPaint = () => {};
    document.querySelector = pageButton;
    ${barActions}
    prefs = { ...prefs, ...${JSON.stringify(prefs)} };
    globalThis.api = {
      setBarOrder, assignedSlots, directionalOrder,
      migratePrefs, barList, skillBarId, buffBarId, sizeFor, slots, crowdControl, onBuffAdded, onSkill, onResources, onHp, vitals, vitalsSize, timerPaint, loadCharacter,
      applyPreset, followPreset, syncPreset, snapshot, buffKey, setCcColors, sendControl,
      buffIds: () => Object.keys(DATA.buffs).map(Number),
      startWidgets() { gameOpen = true; return placeWidgets(); },
      get mine() { return mine; }, set mine(v) { mine = v; },
      get prefs() { return prefs; }, set prefs(v) { prefs = v; },
      setPresets(v) { presets = v; }, get presets() { return presets; },
    };`, context);
  return {
    api: context.api, clock, stored, opened, sent,
    addBar: () => handlers.get(".addBar:click")(),
    setVisibility(value) {
      vm.runInContext("barEls.skillsShow.value = " + JSON.stringify(value), context);
      handlers.get("skillsShow:change")();
    },
    setBarOption(key, value, event = "change") {
      vm.runInContext("barEls[" + JSON.stringify(key) + "].value = " + JSON.stringify(value), context);
      return handlers.get(key + ":" + event)();
    },
  };
}

const add = (api, instance, abnormal, at, ms, extra = {}) =>
  api.onBuffAdded({ instance, abnormal, flags: 0, length: ms, end: at + ms, skill: 0, ...extra }, at);

test("an old split layout becomes two bars, skills and buffs each on their own as before", () => {
  const { api } = engine();
  const p = api.migratePrefs({ layout: "split", size: "54", direction: "up", perLine: 6, opacity: 80, buffStyle: "ring", skillsShow: "ready" });
  assert.deepEqual([...p.bars.map((b) => b.id)], ["skills", "buffs"]);
  assert.equal(p.bars[0].size, "54");
  assert.equal(p.bars[1].direction, "up");
  assert.equal(p.bars[0].buffStyle, "ring");
  assert.equal(p.bars[0].style, "square");
  api.prefs = p;
  assert.equal(api.skillBarId({ show: true }), "skills");
  assert.equal(api.buffBarId({ show: true }), "buffs");
  assert.equal(api.buffBarId({ show: true, bar: "gone" }), "buffs", "a removed bar's items go to the default");
  const one = api.migratePrefs({ layout: "combined" });
  assert.deepEqual([...one.bars.map((b) => b.id)], ["bar"]);
  assert.equal(api.migratePrefs(p), p, "migrated prefs are left alone");
});

test("each skill goes to the widget of its bar", () => {
  const { api } = engine({ prefs: { bars: [{ id: "bar", size: "42", perLine: 10 }, { id: "bar-2", size: "42", perLine: 10, style: "timer", timerWidth: 200 }], skillBar: "bar" } });
  api.mine = { ...api.mine, cls: "15", skills: { 15020000: { show: true }, 15040000: { show: true, bar: "bar-2" } } };
  const bars = api.slots().skills.map((s) => [s.key, s.bar, typeof s.name]);
  assert.deepEqual(JSON.parse(JSON.stringify(bars)), [["s15020000", "bar", "string"], ["s15040000", "bar-2", "string"]]);
  const timer = api.sizeFor(3, undefined, api.barList()[1]);
  assert.equal(timer.width, 200 + 2 * (Math.round(42 * 0.08) + 2 + 4));
  assert.ok(timer.height > 3 * 20);
});

test("widget captions use the SDK capability and retain internal widget IDs on every Meter", async () => {
  for (const capable of [false, true]) {
    const names = [];
    const h = engine({
      prefs: { ccShow: false, vitals: false, bars: [{ id: "bar", name: "Raid", size: "42", perLine: 4, skillsShow: "always" }] },
      setDisplayName: capable ? async (...args) => names.push(args) : undefined,
    });
    h.api.mine = { ...h.api.mine, cls: "15", skills: { 15020000: { show: true, bar: "bar" } } };
    await h.api.startWidgets();
    assert.deepEqual(h.opened, ["bar"]);
    assert.deepEqual(names, capable ? [["bar", "Raid"]] : []);
    h.api.prefs.bars[0].name = "Party";
    await h.api.startWidgets();
    assert.deepEqual(h.opened, ["bar"]);
    assert.deepEqual(names, capable ? [["bar", "Raid"], ["bar", "Party"]] : []);
    assert.equal(h.api.mine.skills[15020000].bar, "bar");
  }
});


test("adding an empty bar keeps it unopened when Always is selected", async () => {
  const h = engine({ prefs: { ccShow: false } });
  await h.api.startWidgets();
  await h.addBar();
  h.setVisibility("always");
  assert.equal(h.opened.includes("bar-2"), false);
  assert.equal(h.stored.prefs.bars[1].skillsShow, "always");
});

test("adding back an assigned bar opens it and delivers its own saved visibility mode", async () => {
  const h = engine({ prefs: { ccShow: false } });
  h.api.mine = { ...h.api.mine, cls: "15", skills: { 15020000: { show: true }, 15040000: { show: true, bar: "bar-2" } } };
  await h.api.startWidgets();
  await h.addBar();
  h.setVisibility("always");
  assert.ok(h.opened.includes("bar-2"), "Add reconciles a widget with restored assignments immediately");
  assert.equal(h.sent.get("bar-2").look.show, "always");
  assert.deepEqual(Array.from(h.sent.get("bar-2").slots, (s) => s.key), ["s15040000"]);
  assert.equal(h.sent.get("bar").look.show, "cooling");

  const reloaded = engine({ prefs: h.stored.prefs });
  reloaded.api.mine = h.api.mine;
  await reloaded.api.startWidgets();
  assert.equal(reloaded.sent.get("bar-2").look.show, "always");
  assert.equal(reloaded.sent.get("bar").look.show, "cooling");
});

test("Always keeps assigned inactive buffs visible only on that bar", async () => {
  const h = engine({ prefs: { ccShow: false, bars: [
    { id: "bar", size: "42", perLine: 10, skillsShow: "cooling" },
    { id: "bar-2", size: "42", perLine: 10, skillsShow: "always" },
  ] } });
  const [regular, always, disabled, optIn] = h.api.buffIds();
  h.api.mine = { ...h.api.mine, buffs: {
    [regular]: { show: true, bar: "bar" },
    [always]: { show: true, bar: "bar-2" },
    [disabled]: { show: false, bar: "bar-2" },
    [optIn]: { show: true, bar: "bar", always: true },
  } };
  await h.api.startWidgets();
  assert.deepEqual(Array.from(h.sent.get("bar-2").slots, (s) => [s.key, s.always, s.buffEnd]), [["b" + always, true, 0]]);
  assert.deepEqual(Array.from(h.sent.get("bar").slots, (s) => s.key), ["b" + optIn]);
  h.api.prefs.bars[1].skillsShow = "ready";
  assert.deepEqual(Array.from(h.api.slots().buffs, (s) => s.key), ["b" + optIn]);
});

test("crowd control: the first kind wins, kinds turned off are left out, the banner ends with it", () => {
  const { api, clock } = engine();
  add(api, 1, 100000011, 1000, 5000); // Slow
  assert.equal(api.crowdControl(), null, "slows are off by default");
  add(api, 2, 100, 1000, 2000); // Stun
  add(api, 3, 102, 1000, 4000); // Knockback
  const cc = api.crowdControl();
  assert.equal(cc.kind, "stun");
  assert.equal(cc.end, 3000);
  assert.equal(cc.icon, "ICON_Abnormal_Stun");
  clock.now = 3500;
  assert.equal(api.crowdControl().kind, "knockback");
  api.prefs = { ...api.prefs, ccOff: ["knockback", "slow", "blind"] };
  assert.equal(api.crowdControl(), null);
  api.prefs = { ...api.prefs, ccOff: ["slow"] };
  assert.equal(api.crowdControl().kind, "knockback");
});

test("crowd control timer colors save independently and reset without changing effect timing", async () => {
  const { api, clock, sent, stored } = engine();
  await api.startWidgets();
  add(api, 1, 100, 1000, 2000);
  add(api, 2, 102, 1000, 4000);
  api.setCcColors("stun", { mode: "gradient", start: "#112233", end: "#445566" });
  api.setCcColors("knockback", { mode: "solid", start: "#aabbcc" });
  assert.equal(sent.get("control").cc.paint, "linear-gradient(180deg, #112233, #445566)");
  assert.equal(sent.get("control").cc.end, 3000);
  assert.equal(sent.get("control").sample.glow, "#112233");
  clock.now = 3500;
  api.sendControl();
  assert.equal(sent.get("control").cc.paint, "#aabbcc");
  assert.equal(sent.get("control").cc.end, 5000);
  api.setCcColors("knockback", null);
  assert.equal(sent.get("control").cc.paint, "");
  assert.equal(stored.prefs.ccColors.knockback, undefined);
  assert.equal(stored.prefs.ccColors.stun.start, "#112233");
});

test("a buff's stacks are its live instances, no more than its limit", () => {
  const { api } = engine();
  const [id, limit] = Object.entries(window_controls().stacks).map(([k, v]) => [Number(k), v])[0];
  api.mine = { ...api.mine, buffs: { [api.buffKey(id)]: { show: true, seen: 1 } } };
  add(api, 10, id, 1000, 10000);
  assert.equal(api.slots().buffs[0].stacks, 1);
  for (let i = 1; i < limit + 2; i++) add(api, 10 + i, id, 1000, 10000);
  assert.equal(api.slots().buffs[0].stacks, limit);
});

function window_controls() {
  const context = vm.createContext({ window: {} });
  vm.runInContext(source("controls.js"), context);
  return context.window.COOLDOWN_CONTROLS;
}

test("mana and flight use their own resource entries, never the possible HP entries", () => {
  const { api } = engine();
  assert.equal(api.vitals().hp, null);
  api.onResources({ head: 3, values: [
    { type: 1, value: 5000 }, { type: 8, value: 10000 }, { type: 2, value: 300 }, { type: 9, value: 600 },
    { type: 6, value: 200 }, { type: 13, value: 600 },
  ] });
  assert.deepEqual({ ...api.vitals().mp }, { v: 5000, max: 10000 });
  assert.deepEqual({ ...api.vitals().fp }, { v: 200, max: 600 });
  assert.equal(api.vitals().hp, null);
  api.onResources({ head: 1, values: [{ type: 6, value: NaN }] });
  assert.equal(api.vitals().fp.v, 200);
  api.onResources({ head: 1, values: [{ type: 1, value: 12000 }] });
  assert.deepEqual({ ...api.vitals().mp }, { v: 12000, max: 12000 });
  assert.equal(api.mine.resMax2.mp, 12000);
  api.onResources({ head: 1, values: [{ type: 99, value: 1 }] });
  assert.equal(api.vitals().mp.v, 12000, "a record with an unknown resource is not read");
});

test("HP waits for the Meter maximum even with a saved peak", () => {
  const { api } = engine();
  api.mine = { ...api.mine, resMax2: { hpLive: 45065 } };
  api.onHp(25000);
  assert.deepEqual({ ...api.vitals().hp }, { v: 25000, max: null });
  api.onHp(25000, 25000);
  assert.deepEqual({ ...api.vitals().hp }, { v: 25000, max: 25000 });
  api.onHp(null);
  assert.equal(api.vitals().hp, null);
  api.onHp(25000);
  assert.deepEqual({ ...api.vitals().hp }, { v: 25000, max: null });
});

test("HP follows damage, healing, gear and buff maximums, death and resurrection", () => {
  const { api } = engine();
  for (const [v, max] of [
    [25000, 25000], [12500, 25000], [25000, 25000], [25000, 30000],
    [30000, 30000], [20000, 20000], [0, 20000], [10000, 20000], [20000, 20000],
  ]) {
    api.onHp(v, max);
    assert.deepEqual({ ...api.vitals().hp }, { v, max });
  }
  assert.equal(api.mine.resMax2?.hpLive, undefined);
});

test("the mana alone, as the game sends it: no HP to show", () => {
  const { api } = engine();
  api.onResources({ head: 3, values: [{ type: 8, value: 342800 }, { type: 10, value: 158000 }, { type: 13, value: 669807 }] });
  api.onResources({ head: 1, values: [{ type: 1, value: 111600 }] });
  assert.deepEqual({ ...api.vitals().mp }, { v: 111600, max: 342800 });
  assert.equal(api.vitals().hp, null);
});

test("a character change clears old resources and buffers new samples until storage is ready", async () => {
  let release;
  const storage = new Promise((resolve) => { release = resolve; });
  const { api } = engine({ readStorage: async (key) => key.endsWith("_2") ? storage : null });
  await api.loadCharacter({ name: "First", serverId: 1 });
  api.onResources({ head: 3, values: [{ type: 1, value: 5000 }, { type: 8, value: 10000 }, { type: 6, value: 100 }] });
  const next = api.loadCharacter({ name: "Second", serverId: 2 });
  api.onResources({ head: 1, values: [{ type: 1, value: 3000 }] });
  api.onHp(800, 1000);
  assert.equal(api.vitals().mp, null);
  assert.equal(api.mine.resMax2.mp, 10000);
  release({ resMax2: { mp: 4000, hpLive: 45065 } });
  await next;
  assert.deepEqual({ ...api.vitals().mp }, { v: 3000, max: 4000 });
  assert.deepEqual({ ...api.vitals().hp }, { v: 800, max: 1000 });
  assert.equal(api.vitals().fp, null);
});

test("resource widget size preserves defaults and respects independent bounded heights", () => {
  const { api } = engine({ prefs: { vitalsBuffs: false, vitalsThird: "fp" } });
  assert.deepEqual({ ...api.vitalsSize() }, { width: 232, height: 44 });
  api.prefs = { ...api.prefs, vitalsWidth: 130, vitalsHpHeight: 4, vitalsMpHeight: 24, vitalsFpHeight: 100 };
  assert.deepEqual({ ...api.vitalsSize() }, { width: 142, height: 100 });
  api.prefs = { ...api.prefs, vitalsThird: "off" };
  assert.equal(api.vitalsSize().height, 49);
});

test("the widget keeps an unknown HP row visible without inventing a value", () => {
  const widget = source("widget.js").split("// ---- Your HP and mana")[1].split("// ---- A pinned buff")[0];
  const rows = Object.fromEntries(["hp", "mp", "fp"].map((key) => {
    const nodes = { b: {}, span: {} };
    return [".vbar." + key, {
      nodes, style: { setProperty(key, value) { this[key] = value; } },
      classList: { toggle() {} }, querySelector: (selector) => nodes[selector],
    }];
  }));
  rows[".vbuffs"] = { style: {}, children: [] };
  vm.runInNewContext(widget.slice(widget.indexOf("let vit =")) + [
    "vitEl = { querySelector: (selector) => rows[selector] };",
    'vit = { res: { hp: null, mp: { v: 5, max: 10 } }, look: { numbers: true, heights: { hp: 25 } } };',
    "tickVitals();",
    "rows.unknown = rows['.vbar.hp'].nodes.span.textContent;",
    "vit.res.hp = { v: 25000, max: null }; tickVitals();",
    "rows.unknownMax = rows['.vbar.hp'].nodes.span.textContent;",
    "vit.res.hp = { v: 25000, max: 25000 }; tickVitals();",
  ].join("\n"), { rows, reportArea() {}, setText(node, value) { node.textContent = value; } });
  assert.equal(rows[".vbar.hp"].hidden, false);
  assert.equal(rows[".vbar.hp"].style.height, "25px");
  assert.equal(rows[".vbar.hp"].style["--f"], "100.0%");
  assert.equal(rows.unknown, "\u2014");
  assert.equal(rows.unknownMax, "\u2014");
  assert.equal(rows[".vbar.hp"].nodes.span.textContent, "100%");
  assert.equal(rows[".vbar.mp"].nodes.span.textContent, "50%");
  assert.equal(rows[".vbar.fp"].hidden, true);
});

test("a committed color picker value persists and updates only the selected timer bar", async () => {
  const h = engine({ prefs: { ccShow: false, bars: [
    { id: "bar", style: "timer", size: "42", perLine: 10, opacity: 100, skillsShow: "always" },
    { id: "bar-2", style: "timer", size: "42", perLine: 10, opacity: 100, skillsShow: "always" },
  ] } });
  h.api.mine = { ...h.api.mine, cls: "15", skills: {
    15020000: { show: true }, 15040000: { show: true, bar: "bar-2" },
  } };
  await h.api.startWidgets();
  h.setBarOption("timerColorMode", "gradient");
  h.setBarOption("timerColorStart", "#102030", "input");
  h.setBarOption("timerColorEnd", "#aabbcc", "change");
  assert.equal(h.stored.prefs.bars[0].timerColorEnd, "#aabbcc");
  assert.equal(h.sent.get("bar").look.timerPaint, "linear-gradient(180deg, #102030, #aabbcc)");
  assert.equal(h.sent.get("bar-2").look.timerPaint, "");

  h.setBarOption("timerColorMode", "default");
  assert.equal(h.sent.get("bar").look.timerPaint, "");
});

test("timer paint retains the default and only accepts valid color stops", () => {
  const { api } = engine();
  assert.equal(api.timerPaint({}), "");
  assert.equal(api.timerPaint({ timerColorMode: "solid", timerColorStart: "#124578" }), "#124578");
  assert.equal(api.timerPaint({ timerColorMode: "gradient", timerColorStart: "url(invalid)", timerColorEnd: "#aabbcc" }),
    "linear-gradient(180deg, #f0b240, #aabbcc)");
});

test("presets: a class's preset is taken by its characters and follows changes", () => {
  const { api } = engine();
  api.setPresets({ 15: { active: "pvp", list: [{ id: "pvp", name: "PvP", skills: { 15030000: { show: true, bar: "bar" } }, buffs: { 7: { show: true } } }] } });
  api.mine = { ...api.mine, cls: "15", skills: { 15040000: { show: true } }, buffs: { 7: { show: false, seen: 55 } } };
  api.followPreset();
  assert.deepEqual(Object.keys(api.mine.skills), ["15030000"]);
  assert.equal(api.mine.buffs[7].show, true);
  assert.equal(api.mine.buffs[7].seen, 55, "what was seen of a buff stays");
  assert.equal(api.mine.preset, "pvp");
  api.mine.skills[15050000] = { show: true, sound: true };
  api.syncPreset();
  assert.deepEqual({ ...api.presets[15].list[0].skills[15050000] }, { show: true, sound: true });
});

test("mixed manual order reaches the widget, persists per character and preset, and resets per bar", async () => {
  const h = engine({ prefs: { ccShow: false, bars: [
    { id: "bar", size: "42", perLine: 4, skillsShow: "always" },
    { id: "bar-2", size: "42", perLine: 4, skillsShow: "always" },
  ] } });
  const [buff, otherBuff] = h.api.buffIds();
  h.api.mine = { ...h.api.mine, cls: "15", skills: {
    15020000: { show: true, bar: "bar" }, 15040000: { show: true, bar: "bar" },
  }, buffs: {
    [buff]: { show: true, bar: "bar" },
    [otherBuff]: { show: true, bar: "bar-2" },
  } };
  const preset = { id: "manual", ...h.api.snapshot() };
  const alternate = { id: "alternate", ...h.api.snapshot(), barOrder: { "bar": ["s15040000"] } };
  h.api.setPresets({ "15": { active: preset.id, list: [preset, alternate] } });
  h.api.applyPreset(preset);
  await h.api.startWidgets();
  const keys = (bar) => Array.from(h.sent.get(bar).slots, (slot) => slot.key);
  const natural = keys("bar");
  assert.deepEqual(natural.slice(-1), ["b" + buff]);
  const manual = ["b" + buff, ...natural.slice(0, -1).reverse()];
  h.api.setBarOrder("bar-2", ["b" + otherBuff]);
  h.api.setBarOrder("bar", manual);
  assert.deepEqual(keys("bar"), manual);
  assert.deepEqual(Array.from(h.api.assignedSlots("bar"), (slot) => slot.key), manual);
  assert.deepEqual(h.stored.char_none.barOrder.bar, manual);
  assert.deepEqual(h.stored.presets["15"].list[0].barOrder.bar, manual);
  const visual = () => Array.from(h.api.directionalOrder("bar", h.api.assignedSlots("bar")), (slot) => slot.key);
  await h.setBarOption("direction", "down");
  assert.deepEqual(visual(), manual);
  await h.setBarOption("direction", "up");
  assert.equal(h.sent.get("bar").look.direction, "up");
  assert.deepEqual(keys("bar"), manual);
  assert.deepEqual(visual(), [...manual].reverse());
  await h.setBarOption("direction", "down");
  assert.deepEqual(visual(), manual);
  assert.deepEqual(h.api.mine.barOrder.bar, manual);
  await h.setBarOption("direction", "up");
  const moved = visual();
  moved.push(moved.shift());
  const canonical = Array.from(h.api.directionalOrder("bar", moved));
  h.api.setBarOrder("bar", canonical);
  assert.deepEqual(visual(), moved);
  assert.deepEqual(h.stored.char_none.barOrder.bar, canonical);
  await h.setBarOption("direction", "down");
  assert.equal(h.sent.get("bar").look.direction, "down");
  assert.deepEqual(visual(), canonical);
  assert.deepEqual(h.stored.presets["15"].list[0].barOrder.bar, canonical);
  h.api.setBarOrder("bar", manual);
  h.api.applyPreset(alternate);
  await h.api.startWidgets();
  assert.equal(keys("bar")[0], "s15040000");
  h.api.applyPreset(preset);
  await h.api.startWidgets();
  assert.deepEqual(keys("bar"), manual);
  const reloaded = engine({ prefs: h.api.prefs });
  reloaded.api.mine = h.stored.char_none;
  await reloaded.api.startWidgets();
  assert.deepEqual(Array.from(reloaded.sent.get("bar").slots, (slot) => slot.key), manual);
  h.api.setBarOrder("bar", null);
  assert.deepEqual(keys("bar"), natural);
  assert.deepEqual(h.stored.char_none.barOrder, { "bar-2": ["b" + otherBuff] });
});
