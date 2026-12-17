import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// While Focused Block's buff is on you, each block takes 0.1 s off Focused
// Block (SkillAbnormalEffect DecreaseCooltimeBySelfBlock); the game sends no
// new time for a skill with charges, so the meter's combatEvent says when.
const source = (name) => readFileSync(new URL(`../plugins/cooldowns/${name}`, import.meta.url), "utf8");
const FOCUSED_BLOCK = 11110000;
const ITS_BUFF = 111100001;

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
    let tab = "skills";
    function renderSkills() {}
    function renderBuffs() {}
    globalThis.api = { onCast, onCombatEvent, onBuffAdded, live, nextCharge, onEvent: DATA.onEvent };`, context);
  return { ...context.api, at: (ms) => { now = ms; } };
}

test("the block cuts are in skills.js, the 50% one left out", () => {
  const p = plugin();
  assert.deepEqual(JSON.parse(JSON.stringify(p.onEvent.block[String(ITS_BUFF)])), [[-100, "ms", [FOCUSED_BLOCK], 0]]);
  assert.ok(!Object.keys(p.onEvent.evade).some((a) => a.startsWith("13370")), "Evasion Contract's 50% isn't sure");
});

test("a block while Focused Block's buff is on brings its next charge back 0.1 s sooner", () => {
  const p = plugin();
  p.at(10_000);
  p.onCast({ caster: 1, skill: FOCUSED_BLOCK + 30 }, 10_000);
  p.onCast({ caster: 1, skill: FOCUSED_BLOCK + 30 }, 10_600);
  const c = p.live.charges.get(FOCUSED_BLOCK);
  const before = p.nextCharge(c);
  p.onCombatEvent("block", 11_000);
  assert.equal(p.nextCharge(c), before, "no buff on: nothing");
  p.onBuffAdded({ entity: 1, flags: 0, instance: 9, abnormal: ITS_BUFF, length: 8_000, end: 19_000, caster: 1 }, 11_000);
  p.onCombatEvent("block", 11_200);
  p.onCombatEvent("block", 11_300);
  assert.equal(p.nextCharge(c), before - 200);
});
