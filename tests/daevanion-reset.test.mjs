import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const context = vm.createContext({ window: {} });
for (const file of ["logic.js", "reset.js"]) {
  vm.runInContext(readFileSync(new URL("../plugins/daevanion-planner/" + file, import.meta.url), "utf8"), context);
}
const { createPlanner, previewPlannerReset } = context.window;
const nodes = [
  { id: 1, r: 1, c: 1, t: "Start", auto: true },
  { id: 2, r: 1, c: 2, cost: 2, gold: 10 },
  { id: 3, r: 2, c: 1, cost: 1 },
  { id: 4, r: 2, c: 2, cost: 3, gold: 20, stats: [["HP", 10]] },
  { id: 5, r: 2, c: 3, cost: 4, gold: 30 },
  { id: 6, r: 3, c: 1, auto: true, cost: 1 }
];
const boards = ["shared", "shared", "separate"].map((pool, i) => ({
  id: i + 1, class: "Fighter", level: 1, pool, nodes
}));
const planner = createPlanner({ boards, pools: { shared: { max: 20 }, separate: { max: 10 } } });
function setup(ids) {
  const build = planner.create("Fighter");
  build.nodes = { 1: ids, 2: [3], 3: [2] };
  return build;
}

test("an alternate route preserves nodes and protects Start and auto-learned nodes", () => {
  const build = setup([2, 3, 4, 5]);
  const result = previewPlannerReset(planner, build, [boards[0]], 2);
  assert.deepEqual([...result.next.nodes[1]], [3, 4, 5]);
  assert.deepEqual([...planner.reachable(result.next, boards[0])].sort((a, b) => a - b), [1, 3, 4, 5, 6]);
  assert.equal(result.kinah, 10);
  for (const id of [1, 6]) assert.equal(previewPlannerReset(planner, build, [boards[0]], id).affected.length, 0);
  assert.deepEqual(build.nodes[1], [2, 3, 4, 5]);
});

test("reset previews disconnected branches and refunds their points from the shared pool", () => {
  const build = setup([2, 4, 5]);
  const result = previewPlannerReset(planner, build, [boards[0]], 2);
  assert.deepEqual(Array.from(result.affected, item => item.node.id), [2, 4, 5]);
  assert.equal(result.refunds.shared, 9);
  assert.equal(result.kinah, 60);
  const totals = planner.totals(result.next);
  assert.equal(totals.spent.shared, 1);
  assert.equal(totals.spent.separate, 2);
  assert.equal(totals.stats.HP, undefined);
  assert.equal(planner.totals(build).stats.HP, 10);
});

test("reset all refunds each pool without changing budgets", () => {
  const build = setup([2, 4, 5]);
  const result = previewPlannerReset(planner, build, boards);
  assert.equal(result.refunds.shared, 10);
  assert.equal(result.refunds.separate, 2);
  assert.equal(result.affected.length, 5);
  assert.equal(result.next.budgets.shared, build.budgets.shared);
  assert.deepEqual(Object.keys(planner.totals(result.next).spent), []);
});
