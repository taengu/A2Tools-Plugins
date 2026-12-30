import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Abyss Outland's matches start hidden: the shipped applyOffByDefault, out
// of plugin.js, and the schedule it acts on.
const source = readFileSync(new URL("../plugins/event-timers/plugin.js", import.meta.url), "utf8");
const start = source.indexOf("const OFF_BY_DEFAULT");
const end = source.indexOf("\n}\n", source.indexOf("function applyOffByDefault")) + 3;
assert.ok(start > 0 && end > start, "the code is where the test expects it");
const context = vm.createContext({});
vm.runInContext(`${source.slice(start, end)}; globalThis.apply = applyOffByDefault;`, context);
const schedule = readFileSync(new URL("../plugins/event-timers/schedule.js", import.meta.url), "utf8");
const EVENTS = JSON.parse(schedule.match(/const EVENTS = (\[[\s\S]*?\]);\n/)[1]);
const copy = (x) => JSON.parse(JSON.stringify(x));

test("the schedule has Abyss Outland's matches, entered in their first 3 minutes", () => {
  const ev = EVENTS.find((e) => e.id === "outland");
  assert.ok(ev, "outland is listed");
  assert.equal(ev.starts.length, 14);
  assert.equal(ev.enter, 180);
});

test("a new player starts with them hidden", () => {
  const p = { hidden: [] };
  assert.equal(context.apply(p, EVENTS), true);
  assert.deepEqual(copy(p), { hidden: ["outland"], offApplied: ["outland"] });
});

test("a player's own hidden list is kept, the match added once", () => {
  const p = { hidden: ["festival-elyos"] };
  context.apply(p, EVENTS);
  assert.deepEqual(copy(p.hidden), ["festival-elyos", "outland"]);
  assert.equal(context.apply(p, EVENTS), false, "the second start changes nothing");
});

test("shown again, they stay shown", () => {
  const p = { hidden: [], offApplied: ["outland"] };
  assert.equal(context.apply(p, EVENTS), false);
  assert.deepEqual(copy(p.hidden), []);
});

test("an event the schedule doesn't have isn't recorded", () => {
  const p = { hidden: [] };
  assert.equal(context.apply(p, EVENTS.filter((e) => e.id !== "outland")), false);
  assert.deepEqual(copy(p), { hidden: [], offApplied: [] });
});
