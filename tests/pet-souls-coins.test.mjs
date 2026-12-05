import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Shugo's Ledger's Kinah tab (0.8.12): Kinah and Abyss Points per hour, and
// the spending log. coins.js without a page: its logic only.
const context = vm.createContext({ Date, Math, Number, Object, JSON, Map, Set, Array, globalThis: {} });
context.globalThis = context;
for (const f of ["coins-data.js", "coins.js"]) vm.runInContext(readFileSync(new URL(`../plugins/pet-souls/${f}`, import.meta.url), "utf8"), context);
const L = context.CoinLedger;
const plain = (v) => JSON.parse(JSON.stringify(v));
const MIN = 60_000, HOUR = 60 * MIN;
// A Wednesday 12:00 UTC: the day's reset (07:00 UTC) is behind it.
const T = Date.UTC(2026, 11, 2, 12);
const KINAH = 930100031, BOUND = 930100001, AP = 930100003, STONE = 930100023;
const CRYSTAL = 510116010, GEAR = 110250049;

test("a count's rises are gains; a drop is a reset only once a reset has passed", () => {
  const c = {};
  assert.equal(L.countStep(c, 1000, T), 0, "the first count only says where it starts");
  assert.equal(L.countStep(c, 1500, T + MIN), 500);
  assert.equal(L.countStep(c, 1500, T + 2 * MIN), 0);
  assert.equal(L.countStep(c, 200, T + 3 * MIN), 0, "lower without a reset: not this count's, start again from it");
  assert.equal(L.countStep(c, 300, T + 4 * MIN), 100);
  assert.equal(L.countStep(c, 50, T + 5 * MIN, { reset: true }), 50, "after a reset the count is all new");
  assert.equal(L.countStep(c, 900, T + 6 * MIN, { settling: true }), 0, "just after a switch: no gain");
  assert.equal(c.total, 650);
});

test("a drop and back (a meter's stale reading) counts only what is above where it was", () => {
  const c = {};
  L.countStep(c, 100_000, T);
  assert.equal(L.countStep(c, 100_900, T + MIN), 900);
  assert.equal(L.countStep(c, 100_000, T + MIN + 1000), 0, "back to the login's for a moment");
  assert.equal(L.countStep(c, 101_800, T + MIN + 4000), 900, "not 1,800: 900 of it was counted");
  assert.equal(L.countStep(c, 100_000, T + 2 * MIN), 0);
  assert.equal(L.countStep(c, 102_700, T + 2 * MIN + 3000), 900);
  assert.equal(c.total, 2_700);
});

test("Kinah today and the week's Abyss Points: gains, the daily reset, a character switch", () => {
  const sessions = {};
  const s = L.switchTo(sessions, "main", T);
  // Within the switch's settling time: where the counts start.
  L.noteCounts(s, { kinahToday: 400_000, abyssPoints: [10_000, 2_500_000] }, T + 1000);
  assert.deepEqual(plain(L.noteCounts(s, { kinahToday: 410_000, abyssPoints: [10_900, 2_500_000] }, T + MIN)), { kinah: 10_000, ap: 900 });
  // The next day (past 07:00 UTC): Kinah today starts again.
  const next = Date.UTC(2026, 11, 3, 7, 5);
  assert.deepEqual(plain(L.noteCounts(s, { kinahToday: 2_000, abyssPoints: [11_000, 2_500_000] }, next)), { kinah: 2_000, ap: 100 });
  // Another character: its counts are its own, and the main's stop.
  const alt = L.switchTo(sessions, "alt", next + MIN);
  L.noteCounts(alt, { kinahToday: 2_000, abyssPoints: [11_000, 2_500_000] }, next + MIN + 1000);
  L.noteCounts(alt, { kinahToday: 90_000, abyssPoints: [500, 2_500_000] }, next + MIN + 5000);
  assert.equal(alt.kinah.total || 0, 0, "the main's counts carried over the switch are not gains");
  assert.equal(L.noteCounts(alt, { kinahToday: 95_000 }, next + 2 * MIN).kinah, 5_000);
  assert.equal(s.kinah.total, 12_000);
});

test("per hour over the time played, and over the last hour", () => {
  const sessions = {};
  const s = L.switchTo(sessions, "main", T);
  L.noteCounts(s, { kinahToday: 0 }, T + 20_000);
  L.noteCounts(s, { kinahToday: 30_000 }, T + 30 * MIN);
  L.switchTo(sessions, "alt", T + 60 * MIN);
  L.switchTo(sessions, "main", T + 120 * MIN);
  L.noteCounts(s, { kinahToday: 60_000 }, T + 150 * MIN);
  const r = L.rates(s, T + 150 * MIN);
  assert.equal(r.played, 90 * MIN, "the hour on the alt doesn't count");
  assert.equal(r.kinah.gained, 60_000);
  assert.equal(r.kinah.perHour, 40_000);
  // The last hour: 30 minutes played, 30,000 gained in them.
  assert.equal(r.kinah.lastHour, 60_000);
  assert.equal(r.ap.perHour, 0);
  // Under five minutes played: no rate yet.
  const fresh = L.switchTo({}, "x", T);
  L.noteCounts(fresh, { kinahToday: 1 }, T + 20_000);
  L.noteCounts(fresh, { kinahToday: 5_000 }, T + 2 * MIN);
  assert.equal(L.rates(fresh, T + 2 * MIN).kinah.perHour, null);
});

// Records as the meter sends them (capture of 2026-12-03 21:02).
const items = (at, list, map = 0) => ({ kind: "items", at, items: list, atPlace: { map, dungeon: 0, content: 0, contentState: 0 } });

test("a currency going down is a spend, with what went with it", () => {
  const counts = {};
  L.seedCounts(counts, "main", [
    { item: BOUND, count: 174_558, place: "bag", expires: null },
    { item: KINAH, count: 2_059_467, place: "bag", expires: null },
    { item: CRYSTAL, count: 57, place: "bag", expires: null },
    { item: STONE, count: 169_000, place: "warehouse", expires: null },
  ], T);
  // Crafting: 8,000 Bound Kinah and 10 of a material.
  const craft = L.spendsOf(counts, "main", items(T + MIN, [
    { item: CRYSTAL, total: 47, change: "changed", gained: 0 },
    { item: BOUND, total: 166_558, change: "changed", gained: 0 },
  ], 1001));
  assert.deepEqual(plain(craft), [{ at: T + MIN, c: BOUND, n: 8_000, left: 166_558, map: 1001, got: [], used: [[CRYSTAL, 10]] }]);
  // The Market: unbound Kinah alone.
  assert.deepEqual(plain(L.spendsOf(counts, "main", items(T + 2 * MIN, [{ item: KINAH, total: 1_709_467, change: "changed", gained: 0 }]))).map((s) => [s.c, s.n, s.got.length, s.used.length]), [[KINAH, 350_000, 0, 0]]);
  // Dismantling: Kinah, the gear gone, Enhance Stones gained (the warehouse's
  // stack isn't the bag's count: only the gain the meter names counts).
  const dismantle = L.spendsOf(counts, "main", items(T + 3 * MIN, [
    { item: BOUND, total: 152_558, change: "changed", gained: 0 },
    { item: GEAR, total: 0, change: "removed", gained: 0 },
    { item: GEAR, total: 0, change: "removed", gained: 0 },
    { item: STONE, total: 169_762, change: "changed", gained: 762 },
  ]));
  assert.deepEqual(plain(dismantle[0].got), [[STONE, 762]]);
  assert.deepEqual(plain(dismantle[0].used), [[GEAR, null]]);
  assert.equal(dismantle[0].n, 14_000);
  // Gains are not spends.
  assert.deepEqual(plain(L.spendsOf(counts, "main", items(T + 4 * MIN, [{ item: KINAH, total: 1_727_244, change: "changed", gained: 17_777 }]))), []);
  assert.equal(counts.main[KINAH][0], 1_727_244);
});

test("the first count of a currency only says where it starts; records older than the bag's list are skipped", () => {
  const counts = {};
  assert.deepEqual(plain(L.spendsOf(counts, "main", items(T, [{ item: AP, total: 80_218, change: "changed", gained: null }]))), []);
  assert.equal(L.spendsOf(counts, "main", items(T + MIN, [{ item: AP, total: 78_218, change: "changed", gained: 0 }]))[0].n, 2_000);
  // The list at a login, then records from before it, sent again as the window opens.
  const later = {};
  L.seedCounts(later, "alt", [{ item: BOUND, count: 100_000, place: "bag" }], T + HOUR);
  assert.deepEqual(plain(L.spendsOf(later, "alt", items(T, [{ item: BOUND, total: 50_000, change: "changed", gained: 0 }]))), []);
  assert.equal(later.alt[BOUND][0], 100_000);
  // A list after a record already read doesn't undo it.
  L.seedCounts(later, "alt", [{ item: BOUND, count: 1, place: "bag" }], T + 2 * HOUR);
  assert.equal(later.alt[BOUND][0], 100_000);
  // Characters are apart.
  assert.deepEqual(plain(L.spendsOf(later, "main", items(T + 3 * HOUR, [{ item: BOUND, total: 10, change: "changed", gained: 0 }]))), []);
});

test("the log: a record sent again is skipped, the same spend again is one row ×n, rows are capped", () => {
  const log = {};
  const row = (at, n = 8_000, left = 100_000) => ({ at, c: BOUND, n, left, map: 1001, got: [], used: [[CRYSTAL, 10]] });
  assert.equal(L.addSpends(log, "main", [row(T)], { name: "Main", serverId: 1001 }, T), true);
  assert.equal(L.addSpends(log, "main", [row(T)], null, T), false, "the same record again");
  L.addSpends(log, "main", [row(T + MIN, 8_000, 92_000)], null, T + MIN);
  L.addSpends(log, "main", [row(T + 2 * MIN, 8_000, 84_000)], null, T + 2 * MIN);
  assert.equal(log.main.rows.length, 1);
  assert.deepEqual(plain(log.main.rows[0]), { at: T, c: BOUND, n: 8_000, left: 84_000, map: 1001, got: [], used: [[CRYSTAL, 30]], x: 3, last: T + 2 * MIN });
  assert.deepEqual(plain(L.spentSince(log.main, T)), [[BOUND, 24_000]]);
  // Long after: a row of its own.
  L.addSpends(log, "main", [row(T + HOUR, 8_000, 76_000)], null, T + HOUR);
  assert.equal(log.main.rows.length, 2);
  // Kept: the last 300, and not older than 60 days.
  for (let i = 0; i < 400; i++) L.addSpends(log, "main", [row(T + 2 * HOUR + i * 10 * MIN, 1 + i, 1_000_000 - i)], null, T + 2 * HOUR + i * 10 * MIN);
  assert.equal(log.main.rows.length, 300);
  L.addSpends(log, "main", [row(T + 90 * 24 * HOUR, 5, 5)], null, T + 90 * 24 * HOUR);
  assert.equal(log.main.rows.length, 1);
  assert.equal(log.main.name, "Main");
});

test("every currency has an English name, and Kinah is spelled as the tab spells it", () => {
  for (const [id, names] of Object.entries(L.COINS)) {
    assert.ok(names.en, id);
    assert.ok(Number(id) >= 930_000_000 && Number(id) < 970_000_000, id);
  }
  assert.equal(L.COINS[KINAH].en, "Kinah");
  assert.ok(L.isCoin(AP) && !L.isCoin(CRYSTAL));
});
