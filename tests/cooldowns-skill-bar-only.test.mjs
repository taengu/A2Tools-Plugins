import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// "Only skills on your skill bar": a ticked skill in another loadout keeps
// out of the overlay (Catson, 2026-12-18), from the meter's skillBar.
const source = (name) => readFileSync(new URL(`../plugins/cooldowns/${name}`, import.meta.url), "utf8");

function plugin() {
  const context = vm.createContext({
    window: {}, UI: { en: {} }, TextEncoder,
    document: { querySelector: () => ({}) },
    setTimeout: () => 1, clearTimeout() {}, setInterval() {},
    a2: { widgets: { send: async () => {} } },
  });
  vm.runInContext(`${source("skills.js")}\n${source("plugin.js").split("// ---- The page")[0]}
    placeWidgets = () => {};
    globalThis.api = { skillShown, takeSkillBar, prefs: () => prefs,
      proc: [...SKILLS.values()].find((s) => s.proc).g,
      two: [...SKILLS.values()].filter((s) => !s.proc && s.cls === "11" && s.g % 10000 === 0).slice(0, 2).map((s) => s.g) };`, context);
  return context.api;
}

test("with the option on, a ticked skill off the bar is hidden; one on it, and a passive's proc, show", () => {
  const p = plugin();
  const [onBar, offBar] = p.two;
  p.prefs().barOnly = true;
  p.takeSkillBar({ skillBar: [onBar + 30] });
  assert.equal(p.skillShown(onBar, { show: true }), true);
  assert.equal(p.skillShown(offBar, { show: true }), false);
  assert.equal(p.skillShown(p.proc, { show: true }), true, "a proc is never on the bar");
  assert.equal(p.skillShown(onBar, { show: false }), false, "not ticked");
});

test("off, or before the meter has said what is on the bar, every ticked skill shows", () => {
  const p = plugin();
  const [, offBar] = p.two;
  p.prefs().barOnly = true;
  assert.equal(p.skillShown(offBar, { show: true }), true, "no bar known yet");
  p.takeSkillBar({ skillBar: [] });
  p.prefs().barOnly = false;
  assert.equal(p.skillShown(offBar, { show: true }), true);
});
