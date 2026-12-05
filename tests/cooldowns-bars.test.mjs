// Bars of your own, presets per class, crowd control on you, stacks and your
// HP and mana (Cooldowns 0.3.0).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = (name) => readFileSync(new URL(`../plugins/cooldowns/${name}`, import.meta.url), "utf8");

function engine({ prefs = {}, now = 1000 } = {}) {
  const clock = { now };
  const stored = {};
  const context = vm.createContext({
    window: {}, UI: { en: { cc: {} } }, TextEncoder, clock,
    Date: class extends Date { static now() { return clock.now; } },
    document: { querySelector: () => ({}) },
    setTimeout: () => 1, clearTimeout() {}, setInterval() {},
    a2: { storage: { async set(k, v) { stored[k] = v; } }, widgets: {} },
  });
  vm.runInContext(`${source("skills.js")}\n${source("controls.js")}\n${source("plugin.js").split("// ---- The page")[0]}
    function renderSkills() {}
    prefs = { ...prefs, ...${JSON.stringify(prefs)} };
    globalThis.api = {
      migratePrefs, barList, skillBarId, buffBarId, sizeFor, slots, crowdControl, onBuffAdded, onSkill, onResources, onHp, vitals,
      applyPreset, followPreset, syncPreset, snapshot, buffKey,
      get mine() { return mine; }, set mine(v) { mine = v; },
      get prefs() { return prefs; }, set prefs(v) { prefs = v; },
      setPresets(v) { presets = v; }, get presets() { return presets; },
    };`, context);
  return { api: context.api, clock, stored };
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

test("HP and mana: the sheet's maximum, raised by a value above it, kept per character", () => {
  const { api } = engine();
  assert.equal(api.vitals().hp, null);
  // Type 1 is the mana, its maximum 8 (#205); 2 and 9, if they come, the HP.
  api.onResources({ head: 3, values: [{ type: 1, value: 5000 }, { type: 8, value: 10000 }, { type: 2, value: 300 }, { type: 9, value: 600 }] });
  assert.deepEqual({ ...api.vitals().mp }, { v: 5000, max: 10000 });
  assert.deepEqual({ ...api.vitals().hp }, { v: 300, max: 600 });
  api.onResources({ head: 1, values: [{ type: 1, value: 12000 }] });
  assert.deepEqual({ ...api.vitals().mp }, { v: 12000, max: 12000 });
  assert.equal(api.mine.resMax2.mp, 12000);
  api.onResources({ head: 1, values: [{ type: 99, value: 1 }] });
  assert.equal(api.vitals().mp.v, 12000, "a record with an unknown resource is not read");
});

test("your HP from the meter, its maximum the highest seen", () => {
  const { api } = engine();
  api.onHp(19580);
  assert.deepEqual({ ...api.vitals().hp }, { v: 19580, max: 19580 });
  api.onHp(8365);
  assert.deepEqual({ ...api.vitals().hp }, { v: 8365, max: 19580 });
  assert.equal(api.mine.resMax2.hpLive, 19580);
  api.onHp(null);
  assert.equal(api.vitals().hp, null, "not known (another character, not yet read)");
  // The game's maximum when it has sent one: a buff's higher HP seen before
  // doesn't keep the bar short of full.
  api.onHp(18000, 18000);
  assert.deepEqual({ ...api.vitals().hp }, { v: 18000, max: 18000 });
});

test("the mana alone, as the game sends it: no HP to show", () => {
  const { api } = engine();
  api.onResources({ head: 3, values: [{ type: 8, value: 342800 }, { type: 10, value: 158000 }, { type: 13, value: 669807 }] });
  api.onResources({ head: 1, values: [{ type: 1, value: 111600 }] });
  assert.deepEqual({ ...api.vitals().mp }, { v: 111600, max: 342800 });
  assert.equal(api.vitals().hp, null);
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
