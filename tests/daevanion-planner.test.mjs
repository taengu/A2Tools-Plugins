import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const context = vm.createContext({ window: {}, atob, btoa });
const plugin = "../plugins/daevanion-planner/";
const read = path => readFileSync(new URL(path, import.meta.url));
for (const file of ["daevanion.js", "logic.js"]) vm.runInContext(read(plugin + file).toString(), context);
const data = context.window.DAEVANION;
const planner = context.window.createPlanner(data);

test("plugin ships the exact source data for all 63 boards", () => {
  assert.deepEqual(read(plugin + "daevanion.js"), read("../tools/daevanion/daevanion.js"));
  assert.equal(data.boards.length, 63);
  assert.equal(data.boards.flatMap(board => board.nodes).length, 7587);
});

const nodes = [
  { id: 1, r: 1, c: 1, t: "Start", auto: true },
  { id: 2, r: 1, c: 2, cost: 4 },
  { id: 3, r: 2, c: 1, cost: 1, gold: 10, stats: [["HP", 100], ["Speed", 150]] },
  { id: 4, r: 2, c: 2, cost: 1, lv: 12, gold: 20, stats: [["Speed", 50]], skill: ["S", 2] },
  { id: 5, r: 3, c: 2, cost: 3, auto: true, skill: ["S", 1] }
];
const boards = ["shared", "shared", "separate"].map((pool, index) => ({ pool, id: index + 1, class: "Fighter", level: 10, nodes }));
const model = context.window.createPlanner({ boards, pools: { shared: { max: 6 }, separate: { max: 4 } } });
const fresh = () => model.create("Fighter", 12);

test("path is orthogonal, cheapest by points, and respects levels", () => {
  const build = fresh();
  const [board] = boards;
  assert.deepEqual([...model.reachable(build, board, [4])], [1]);
  assert.deepEqual([...model.path(build, board, 4).ids], [3, 4]);
  assert.equal(model.path(build, board, 5).cost, 2);
  assert.equal(model.path({ ...build, level: 11 }, board, 4), null);
  assert.equal(model.path({ ...build, level: 9 }, board, 3), null);
});

test("pools are shared only where declared and all effects accumulate", () => {
  const build = fresh();
  build.nodes = { 1: [3, 4], 2: [2], 3: [2] };
  model.validate(build);
  const totals = model.totals(build);
  assert.equal(totals.spent.shared, 6);
  assert.equal(totals.spent.separate, 4);
  assert.equal(totals.gold, 30);
  assert.equal(totals.stats.HP, 100);
  assert.equal(totals.stats.Speed, 200);
  assert.equal(totals.skills.S, 3);
  build.budgets.shared = 5;
  assert.throws(() => model.validate(build), /budget/);
});

test("versioned code round-trips and rejects invalid or disconnected picks", () => {
  const build = fresh();
  build.nodes[1] = [3, 4];
  const code = model.encode(build);
  assert.equal(model.encode(model.decode(code)), code);
  assert.throws(() => model.decode(code.replace("DAEV1", "DAEV2")));
  assert.throws(() => model.decode("DAEV1.invalid"));
  for (const ids of [[4], [3, 3], [3, 4, 5], [100]]) {
    build.nodes[1] = ids;
    assert.throws(() => model.encode(build));
  }
});
