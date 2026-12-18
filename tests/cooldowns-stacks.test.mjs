import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Furor stacks to 2 since the 2026-12-16 client (SkillAbnormal
// AbnormalOverlapCount); each stack is its own instance (two live at once in
// a Gladiator's capture, 2026-12-17). Without its limit in controls.js the
// count never showed (Hirai, 2026-12-19).
const source = (name) => readFileSync(new URL(`../plugins/cooldowns/${name}`, import.meta.url), "utf8");
const FUROR = 111000071;

function plugin() {
  let now = 10_000;
  const context = vm.createContext({
    window: {}, UI: { en: {} }, TextEncoder,
    Date: class extends Date { static now() { return now; } },
    document: { querySelector: () => ({}) },
    setTimeout: () => 1, clearTimeout() {}, setInterval() {},
    a2: { widgets: { send: async () => {} } },
  });
  vm.runInContext(`${source("controls.js")}\n${source("skills.js")}\n${source("plugin.js").split("// ---- The page")[0]}
    let tab = "skills";
    function renderSkills() {}
    function renderBuffs() {}
    globalThis.api = { onBuffAdded, stackCounts, stacksOf, limit: (a) => CONTROLS.stacks[a] };`, context);
  return { ...context.api, at: (ms) => { now = ms; } };
}
const furor = (instance, end) => ({ entity: 1, flags: 0, instance, abnormal: FUROR, length: 10_000, end, caster: 1 });

test("Furor holds 2 stacks", () => {
  assert.equal(plugin().limit(String(FUROR)), 2);
});

test("two Furor instances show 2; a third doesn't go past the limit", () => {
  const p = plugin();
  p.onBuffAdded(furor(551, 20_000), 10_000);
  assert.equal(p.stacksOf(p.stackCounts(10_000), FUROR), 1);
  p.onBuffAdded(furor(559, 20_600), 10_600);
  assert.equal(p.stacksOf(p.stackCounts(10_600), FUROR), 2);
  p.onBuffAdded(furor(560, 21_000), 11_000);
  assert.equal(p.stacksOf(p.stackCounts(11_000), FUROR), 2);
});
