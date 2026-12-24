import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Uses the game names with a last digit other than 0 (skills.js uses): a
// Japanese Gladiator's Mocking Blade never counted down (2026-12-23), as its
// casts are 11290141 and the like (17 of 18 in a Gladiator's captures).
const source = (name) => readFileSync(new URL(`../plugins/cooldowns/${name}`, import.meta.url), "utf8");
const MOCKING_BLADE = 11290000;
const SHADOW_FALL = 13220000;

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
    globalThis.api = { onCast, live, onSkillCount: () => uses };
    var uses = 0;
    const realOnSkill = onSkill;
    onSkill = (d, at) => { uses++; return realOnSkill(d, at); };`, context);
  return { ...context.api, at: (ms) => { now = ms; } };
}
const cast = (p, skill, at) => { p.at(at); p.onCast({ caster: 9364, skill }, at); };

test("Mocking Blade and Shadow Fall cast as their twins start the cooldown", () => {
  for (const [id, g] of [[11290141, MOCKING_BLADE], [11290001, MOCKING_BLADE], [13220131, SHADOW_FALL]]) {
    const p = plugin();
    cast(p, id, 10_000);
    const cd = p.live.cd.get(g);
    assert.ok(cd, `${id} starts ${g}`);
    // As long as the ...0 use's (a specialisation's shorter cooldown too).
    const q = plugin();
    cast(q, id - (id % 10), 10_000);
    const want = q.live.cd.get(g);
    assert.ok(want.end - want.start >= 15_000);
    assert.equal(cd.end - cd.start, want.end - want.start);
  }
});

test("a use and its twin together count once", () => {
  const p = plugin();
  cast(p, 11290140, 10_000);
  cast(p, 11290141, 10_050);
  assert.equal(p.onSkillCount(), 1);
});

test("a triggered part (last digit not 0, no twin) is still no use", () => {
  const p = plugin();
  cast(p, 18290007, 10_000);
  assert.equal(p.live.cd.get(18290000), undefined);
});
