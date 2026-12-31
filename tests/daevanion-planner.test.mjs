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
  assert.equal(model.encode(model.decode(code).build), code);
  assert.throws(() => model.decode(code.replace("DAEV1", "DAEV2")));
  assert.throws(() => model.decode("DAEV1.invalid"));
  for (const ids of [[4], [3, 3], [3, 4, 5], [100]]) {
    build.nodes[1] = ids;
    assert.throws(() => model.encode(build));
  }
});

const sorcererBoards = data.boards.filter(board => board.class === "Sorcerer");
function firstPick(build, board) {
  const start = board.nodes.find(node => node.t === "Start");
  const node = board.nodes.find(node => Math.abs(node.r - start.r) + Math.abs(node.c - start.c) === 1 &&
    !planner.free(node) && planner.eligible(board, node, build.level));
  return node.id;
}
const codeOf = json => "DAEV1." + btoa(json).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

test("real board selections, bonuses and reservations survive a level decrease", () => {
  const board = sorcererBoards.find(board => board.level === 45);
  const build = planner.create("Sorcerer");
  const id = firstPick(build, board);
  build.nodes[board.id] = [id];
  const low = planner.validate({ ...build, level: 44 });
  assert.deepEqual([...planner.picked(low, board)], [id]);
  assert.equal(planner.reachable(low, board).size, 0);
  assert.equal(planner.totals(low).spent[board.pool], undefined);
  assert.equal(planner.reserved(low)[board.pool], planner.totals(build).spent[board.pool]);
  const restored = planner.validate({ ...low, level: 45 });
  assert.ok(planner.reachable(restored, board).has(id));
  assert.deepEqual(planner.totals(restored), planner.totals(build));
});

test("real shared pool reserves dormant picks and stays separate from other pools", () => {
  const [first, second, , , separate] = sorcererBoards;
  const build = planner.create("Sorcerer");
  for (const board of [first, second, separate]) build.nodes[board.id] = [firstPick(build, board)];
  const low = planner.validate({ ...build, level: second.level - 1 });
  const reserved = planner.reserved(low);
  assert.ok(reserved[first.pool] > planner.totals(low).spent[first.pool]);
  assert.ok(reserved[separate.pool] > 0);
  low.budgets[first.pool] = reserved[first.pool] - 1;
  assert.throws(() => planner.validate(low), /budget/);
});

test("real codes round-trip with their client and migrate old or incompatible selections with warnings", () => {
  const [first, second] = sorcererBoards;
  const build = planner.create("Sorcerer");
  for (const board of [first, second]) build.nodes[board.id] = [firstPick(build, board)];
  const encoded = planner.encode(build);
  const decoded = planner.decode(encoded);
  assert.equal(decoded.build.client, data.client);
  assert.equal(planner.encode(decoded.build), encoded);
  assert.deepEqual([...decoded.warnings], []);
  const legacy = JSON.parse(JSON.stringify(build));
  delete legacy.client;
  assert.deepEqual([...planner.decode(codeOf(JSON.stringify(legacy))).warnings], ["legacy"]);
  legacy.client = "Older dataset";
  legacy.nodes[second.id] = [99999999];
  legacy.budgets[first.pool] = data.pools[first.pool].max + 1;
  const migrated = planner.decode(codeOf(JSON.stringify(legacy)));
  assert.deepEqual([...migrated.warnings], ["client", "adjusted"]);
  assert.deepEqual([...planner.picked(migrated.build, first)], [...planner.picked(build, first)]);
  assert.equal(planner.picked(migrated.build, second).length, 0);
  assert.equal(migrated.build.budgets[first.pool], data.pools[first.pool].max);
});

test("real planner rejects malformed and hostile codes", () => {
  const build = planner.create("Sorcerer");
  for (const json of ["null", "[]", JSON.stringify({ ...build, v: 9 }),
    JSON.stringify({ ...build, client: null }),
    JSON.stringify(build).replace('"nodes":{}', '"nodes":{"__proto__":[1]}'),
    JSON.stringify(build).replace('"nodes":{}', '"nodes":{"4100":["1"]}')]) {
    assert.throws(() => planner.decode(codeOf(json)));
  }
  assert.throws(() => planner.decode("DAEV1." + "z".repeat(32000)), /code/);
});
