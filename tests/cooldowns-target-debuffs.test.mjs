import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// A bar of your debuffs on your target (Catson, 2026-12-18): 2A/2B 38 whose
// caster is you, shown for what you have selected.
const source = (name) => readFileSync(new URL(`../plugins/cooldowns/${name}`, import.meta.url), "utf8");
const EARTHS_PROMISE = 187800011; // a Chanter's debuff, in skills.js with "d"

function plugin() {
  let now = 10_000;
  const context = vm.createContext({
    window: {}, UI: { en: {} }, TextEncoder,
    Date: class extends Date { static now() { return now; } },
    document: { querySelector: () => ({}) },
    setTimeout: () => 1, clearTimeout() {}, setInterval() {},
    a2: { widgets: { send: async () => {} } },
  });
  vm.runInContext(`${source("skills.js")}\n${source("plugin.js").split("// ---- The page")[0]}
    function renderSkills() {}
    function renderBuffs() {}
    prefs.bars = [{ id: "bar-2", name: "", targetDebuffs: true }, { id: "bar-3", name: "" }];
    globalThis.api = { onDebuffAdded, onDebuffChanged, onTarget, slots, isDebuff: (a) => !!DATA.buffs[a]?.d };`, context);
  return { ...context.api, at: (ms) => { now = ms; } };
}
// A record as the decoder gives it: end in the server's clock (here = ours).
const added = (entity, caster, instance, length, end) =>
  ({ entity, caster, instance, abnormal: EARTHS_PROMISE, length, end, flags: 0, level: 1, skill: 0 });

test("your debuff on your target shows on the bar set for it, until it ends", () => {
  const p = plugin();
  assert.ok(p.isDebuff(EARTHS_PROMISE), "skills.js marks it a debuff");
  p.onTarget({ entityId: 500 });
  p.onDebuffAdded(added(500, 100, 1, 5_000, 15_000), 10_000);
  const on = p.slots().buffs.filter((s) => s.key === `d${EARTHS_PROMISE}`);
  assert.equal(on.length, 1);
  assert.equal(on[0].bar, "bar-2");
  assert.equal(on[0].buffEnd, 15_000);
  p.at(16_000);
  assert.equal(p.slots().buffs.filter((s) => s.key.startsWith("d")).length, 0, "ended");
});

test("not on another target, not your own buff on you, and a refresh moves its end", () => {
  const p = plugin();
  p.onTarget({ entityId: 500 });
  p.onDebuffAdded(added(600, 100, 1, 5_000, 15_000), 10_000);
  p.onDebuffAdded(added(100, 100, 2, 5_000, 15_000), 10_000);
  assert.equal(p.slots().buffs.filter((s) => s.key.startsWith("d")).length, 0);
  p.onTarget({ entityId: 600 });
  assert.equal(p.slots().buffs.filter((s) => s.key.startsWith("d")).length, 1, "the other target, once selected");
  p.onDebuffChanged({ entity: 600, caster: 100, instance: 1, abnormal: EARTHS_PROMISE, length: 5_000, end: 18_000, flags: 0 }, 13_000);
  assert.equal(p.slots().buffs.find((s) => s.key.startsWith("d")).buffEnd, 18_000);
});
