import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const context = vm.createContext({});
vm.runInContext(readFileSync(new URL("../plugins/death-recap/kda.js", import.meta.url), "utf8"), context);
const K = context.KdaLogic;

// Your Abyss row as the own-ranking decoder reads it from a 2026-12-03 capture
// (57 8D: place 2748, 217426 points, grade 19 Trainee).
const abyss = { status: 0, type: 1, place: 2748, character: 235669, nameBytes: [], legionBytes: [], points: 217426, recordBytes: [], grade: 19 };

test("a ranking row is kept with its place, points and Abyss grade", () => {
  const r = K.freshRanked();
  assert.equal(K.applyRanking(r, abyss, 1000), true);
  const [row] = K.rankedRows(r);
  assert.equal(row.type, 1);
  assert.equal(row.place, 2748);
  assert.equal(row.points, 217426);
  assert.equal(row.grade, 19);
  assert.equal(row.gained, null);
  assert.equal(row.climbed, null);
});

test("a table with no place of yours, other tables and the same row again change nothing", () => {
  const r = K.freshRanked();
  // The row the game sends for a table you have no place in (status 0x3E40).
  assert.equal(K.applyRanking(r, { status: 15936, type: 1, place: 0, character: 0, points: 0, grade: 0 }, 1000), false);
  // Nightmare (3) and Ascension Trial (21) are no PvP rankings.
  assert.equal(K.applyRanking(r, { ...abyss, type: 3, place: 2389, points: 321014, grade: 11 }, 1000), false);
  assert.equal(K.applyRanking(r, { ...abyss, type: 21 }, 1000), false);
  assert.equal(K.rankedRows(r).length, 0);
  K.applyRanking(r, abyss, 1000);
  assert.equal(K.applyRanking(r, abyss, 2000), false);
});

test("points gained and places climbed count from the first row after a reset", () => {
  const r = K.freshRanked();
  K.applyRanking(r, abyss, 1000);
  K.applyRanking(r, { ...abyss, place: 2700, points: 220000, grade: 18 }, 2000);
  let [row] = K.rankedRows(r);
  assert.equal(row.gained, 2574);
  assert.equal(row.climbed, 48);
  assert.equal(row.was, 2748);
  assert.equal(row.grade, 18);
  K.rebaseRanked(r);
  [row] = K.rankedRows(r);
  assert.equal(row.gained, null);
  assert.equal(row.climbed, null);
  K.applyRanking(r, { ...abyss, place: 2710, points: 220500 }, 3000);
  [row] = K.rankedRows(r);
  assert.equal(row.gained, 500);
  assert.equal(row.climbed, -10);
});

test("an older row replayed after a newer one is ignored", () => {
  const r = K.freshRanked();
  K.applyRanking(r, { ...abyss, points: 220000 }, 2000);
  assert.equal(K.applyRanking(r, abyss, 1000), false);
  assert.equal(K.rankedRows(r)[0].points, 220000);
});

test("another character's row starts its own count; Arena rows have no Abyss grade", () => {
  const r = K.freshRanked();
  K.applyRanking(r, abyss, 1000);
  K.applyRanking(r, { ...abyss, character: 999, place: 10, points: 5000000, grade: 7 }, 2000);
  assert.equal(K.rankedRows(r)[0].gained, null);
  K.applyRanking(r, { ...abyss, type: 6, place: 120, points: 1450, grade: 3 }, 3000);
  K.applyRanking(r, { ...abyss, type: 5, place: 80, points: 1500, grade: 3 }, 3000);
  K.applyRanking(r, { ...abyss, type: 5, place: 85, points: 1480, grade: 3 }, 4000);
  const rows = K.rankedRows(r);
  assert.deepEqual(Array.from(rows, (x) => x.type), [1, 5, 6]);
  assert.equal(rows[1].grade, null);
  assert.equal(rows[1].gained, -20);
});
