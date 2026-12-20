import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Cooldowns other skills' casts shorten (skills.js cuts, the game's
// DecreaseCooltime): a Gladiator's Ruinous Blow showed 3-5 s still to go
// when it was back (Bkjvk, 2026-12-18; a Gladiator's session replayed: 3 of
// 20 uses came while it showed none ready, 0 with the cuts).
const source = (name) => readFileSync(new URL(`../plugins/cooldowns/${name}`, import.meta.url), "utf8");
const RUINOUS_BLOW = 11100000;
const MASTERY_SKILL = 11190000;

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
    globalThis.api = { onCast, live, cuts: DATA.cuts, nextCharge };`, context);
  return { ...context.api, at: (ms) => { now = ms; } };
}
const cast = (p, skill, at) => { p.at(at); p.onCast({ caster: 9364, skill }, at); };

test("the game's cuts are in skills.js", () => {
  const p = plugin();
  assert.deepEqual(JSON.parse(JSON.stringify(p.cuts["11010047"])), [[-1000, "ms", [RUINOUS_BLOW]]]);
  assert.deepEqual(JSON.parse(JSON.stringify(p.cuts["11420047"])), [[-1000, "ms", [RUINOUS_BLOW]]]);
  const mastery = p.cuts["11280057"][0];
  assert.equal(mastery[0], -500);
  assert.ok(mastery[2].includes(RUINOUS_BLOW) && mastery[2].includes(MASTERY_SKILL));
});

test("Sharp Strike's part brings Ruinous Blow's charges back a second sooner (both used: the end of its lock, #229)", () => {
  const p = plugin();
  cast(p, 11100130, 10_000);
  cast(p, 11100130, 10_500);
  const c = p.live.charges.get(RUINOUS_BLOW);
  assert.ok(c, "Ruinous Blow has charges");
  const before = p.nextCharge(c, 10_500);
  cast(p, 11010047, 11_000);
  assert.equal(p.nextCharge(c, 11_000), before - 1000);
  assert.equal(p.live.cd.get(RUINOUS_BLOW).end, before - 1000, "shown as cooling until then");
});

test("a stagger hit takes half a second off a Mastery skill's cooldown, each hit", () => {
  const p = plugin();
  cast(p, 11190350, 10_000);
  const end = p.live.cd.get(MASTERY_SKILL).end;
  cast(p, 11280057, 12_000);
  cast(p, 11280057, 12_300);
  assert.equal(p.live.cd.get(MASTERY_SKILL).end, end - 1000);
});
