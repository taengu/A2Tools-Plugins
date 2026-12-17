import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// A removed bar's widget is forgotten (meter 2.1.27's a2.widgets.forget), so
// the layout editor stops showing it as an empty outline (Catson, 2026-12-18).
const source = (name) => readFileSync(new URL(`../plugins/cooldowns/${name}`, import.meta.url), "utf8");

function plugin(widgets) {
  const context = vm.createContext({
    window: {}, UI: { en: {} }, TextEncoder,
    document: { querySelector: () => ({}) },
    setTimeout: () => 1, clearTimeout() {}, setInterval() {},
    a2: { widgets },
  });
  vm.runInContext(`${source("skills.js")}\n${source("plugin.js").split("// ---- The page")[0]}
    globalThis.api = { forgetGoneBars, setBars: (bars) => { prefs.bars = bars; } };`, context);
  return context.api;
}

test("the old first bars and unused added ones are forgotten, the bars there are not", () => {
  const forgotten = [];
  const p = plugin({ send: async () => {}, forget: async (name) => { forgotten.push(name); } });
  p.setBars([{ id: "bar-2" }, { id: "bar-3" }, { id: "bar-4" }]);
  p.forgetGoneBars();
  for (const gone of ["bar", "skills", "buffs", "bar-5", "bar-11"]) assert.ok(forgotten.includes(gone), gone);
  for (const kept of ["bar-2", "bar-3", "bar-4", "control", "vitals"]) assert.ok(!forgotten.includes(kept), kept);
});

test("a meter without forget is left alone", () => {
  const p = plugin({ send: async () => {} });
  p.setBars([{ id: "bar-2" }]);
  assert.doesNotThrow(() => p.forgetGoneBars());
});
