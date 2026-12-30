import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const context = vm.createContext({});
vm.runInContext(readFileSync(new URL("../plugins/death-recap/abyss.js", import.meta.url), "utf8"), context);
const A = context.AbyssTime;
// Plain values: what the script builds comes from another realm.
const plain = (v) => JSON.parse(JSON.stringify(v));

const MIN = 60_000;
const HOUR = 60 * MIN;
// Tuesday 2026-12-29 18:00 UTC: the weekly reset is Wednesday 07:00 UTC.
const TUE = Date.UTC(2026, 11, 29, 18);
const RESET = Date.UTC(2026, 11, 30, 7);

// A character event as the meter sends it: contentTimes [basic, seen at],
// contentAdded ms (none when 0).
const event = (times, added = {}) => ({
  contentTimes: Object.fromEntries(Object.entries(times).map(([id, [ms, at]]) => [id, [ms, at]])),
  contentAdded: Object.keys(added).length ? added : null,
});

test("each zone is kept as the game said it, with the time items added apart", () => {
  const s = A.fresh();
  assert.equal(A.read(s, event({ 3: [HOUR, TUE], 9: [HOUR, TUE], 13: [HOUR, TUE] }, { 3: 64 * MIN }), TUE), true);
  assert.deepEqual(plain(s.zones[3]), { basic: HOUR, added: 64 * MIN, at: TUE, seenAt: TUE });
  assert.equal(s.zones[9].added, 0);
  // Lower 1h basic + 1h 04m added = 2h 04m.
  assert.equal(A.left(s.zones[3], TUE + HOUR).total, 124 * MIN);
  // The same again changes nothing; other entries (passages) are not zones.
  assert.equal(A.read(s, event({ 3: [HOUR, TUE], 9: [HOUR, TUE], 13: [HOUR, TUE], 10000001: [HOUR, TUE] }, { 3: 64 * MIN }), TUE + 5), false);
  assert.equal(s.zones[10000001], undefined);
  // The login's list says nothing of where you are.
  assert.equal(s.last, null);
});

test("a zone not yet seen is unknown, and the others show", () => {
  const s = A.fresh();
  A.read(s, event({ 3: [HOUR, TUE], 13: [HOUR, TUE] }), TUE);
  const rows = A.zonesNow(s, null, TUE + MIN);
  assert.deepEqual(plain(rows.map((r) => [r.name, r.seen, r.total])), [["lower", true, HOUR], ["middle", false, null], ["outer", true, HOUR]]);
});

test("outside a zone the time stands still; inside it runs down, basic first, then the added, to 0", () => {
  const seen = { basic: 10 * MIN, added: 30 * MIN, at: TUE };
  assert.equal(A.left(seen, TUE + 20 * MIN).total, 40 * MIN);
  const after15 = A.left(seen, TUE + 15 * MIN, TUE);
  assert.equal(after15.basic, 0);
  assert.equal(after15.added, 25 * MIN);
  const after50 = A.left(seen, TUE + 50 * MIN, TUE);
  assert.deepEqual(plain(after50), { basic: 0, added: 0, total: 0 });
  // From when you went in, if that was after the game said it.
  assert.equal(A.left(seen, TUE + 15 * MIN, TUE + 10 * MIN).total, 35 * MIN);
});

test("the zone you are in is the one whose time came last after you went in, not the one left on the way in", () => {
  const s = A.fresh();
  // 2026-12-30 (local 18:05): login on the Outer Abyss's map, then a load
  // into the Lower Abyss, the Outer Abyss's time (19 s used) in the same
  // moment as the load; a Rift Stone used in the Lower Abyss 112 s later.
  const login = TUE;
  A.read(s, event({ 3: [HOUR, login], 9: [HOUR, login], 13: [HOUR, login] }, { 3: 3_868_000 }), login);
  const load = login + 24_000;
  A.read(s, event({ 3: [HOUR, login], 9: [HOUR, login], 13: [3_581_000, load] }, { 3: 3_868_000 }), load);
  assert.deepEqual(plain(s.last), { zone: 13, at: load, kind: "used" });
  const inside = { since: load };
  // Not the Outer Abyss, and no zone yet: nothing runs down.
  assert.equal(A.zoneIn(s, inside), null);
  assert.deepEqual(plain(A.zonesNow(s, inside, load + 60_000).map((r) => r.inside)), [false, false, false]);
  // The Rift Stone: 1 h more added, and the basic time used since.
  const stone = load + 112_000;
  A.read(s, event({ 3: [3_492_751, stone], 9: [HOUR, login], 13: [3_581_000, load] }, { 3: 7_468_000 }), stone);
  assert.deepEqual(plain(s.last), { zone: 3, at: stone, kind: "added" });
  assert.equal(A.zoneIn(s, inside), 3);
  // It runs down from the stone's update: 122 s later the game said 3,371,650.
  const lower = A.zonesNow(s, inside, stone + 122_000)[0];
  assert.equal(lower.inside, true);
  assert.equal(lower.basic, 3_492_751 - 122_000);
  assert.equal(lower.added, 7_468_000);
  // Out of the Abyss: it stands still again.
  assert.equal(A.zoneIn(s, null), null);
  assert.equal(A.zonesNow(s, null, stone + 600_000)[0].total, 3_492_751 + 7_468_000);
});

test("a teleport within a zone (its time sent with the load) tells the zone too", () => {
  const s = A.fresh();
  A.read(s, event({ 3: [HOUR, TUE], 9: [HOUR, TUE] }), TUE);
  const inside = { since: TUE + MIN };
  const port = TUE + 11 * MIN;
  A.read(s, event({ 3: [HOUR, TUE], 9: [50 * MIN, port] }), port);
  assert.equal(A.zoneIn(s, inside), 9);
  assert.equal(A.zonesNow(s, inside, port + 5 * MIN)[1].total, 45 * MIN);
  // Before you went in, an update tells nothing.
  assert.equal(A.zoneIn(s, { since: port + MIN }), null);
});

test("with the map entered (meter 2.1.32 on), the zone is known and runs down at once", () => {
  const s = A.fresh();
  A.read(s, event({ 3: [HOUR, TUE], 9: [HOUR, TUE], 13: [HOUR, TUE] }, { 3: 64 * MIN }), TUE);
  // The Outer Abyss's update came last, as on the way out of it, yet the map
  // says the Lower Abyss.
  A.read(s, event({ 3: [HOUR, TUE], 9: [HOUR, TUE], 13: [HOUR - 19_000, TUE + MIN] }, { 3: 64 * MIN }), TUE + MIN);
  const inside = { since: TUE + MIN, map: 20 };
  assert.equal(A.zoneIn(s, inside), 3);
  const lower = plain(A.zonesNow(s, inside, TUE + 11 * MIN)).find((z) => z.id === 3);
  assert.equal(lower.inside, true);
  assert.equal(lower.total, HOUR + 64 * MIN - 10 * MIN);
  // On to the Middle Abyss: its own count starts, the Lower Abyss stops.
  const middle = { since: TUE + 11 * MIN, map: 22 };
  const now = plain(A.zonesNow(s, middle, TUE + 16 * MIN));
  assert.equal(now.find((z) => z.id === 9).total, HOUR - 5 * MIN);
  assert.equal(now.find((z) => z.id === 3).inside, false);
  // The Outer Abyss is map 23; a map that isn't a zone names none.
  assert.equal(A.zoneIn(s, { since: TUE, map: 23 }), 13);
  assert.equal(A.zoneIn(s, { since: TUE, map: 190 }), null);
});

test("an added time that changed alone counts from the event's time", () => {
  const s = A.fresh();
  A.read(s, event({ 3: [0, TUE] }, { 3: 2 * HOUR }), TUE);
  const inside = { since: TUE + MIN };
  // The basic time is spent, so only the added changes: the meter keeps the stamp.
  const port = TUE + 31 * MIN;
  assert.equal(A.read(s, event({ 3: [0, TUE] }, { 3: 90 * MIN }), port), true);
  assert.equal(s.zones[3].at, port);
  assert.equal(A.zoneIn(s, inside), 3);
  assert.equal(A.zonesNow(s, inside, port + 10 * MIN)[0].total, 80 * MIN);
});

test("a newer update replaces the estimate; an older one is left out", () => {
  const s = A.fresh();
  A.read(s, event({ 3: [40 * MIN, TUE] }), TUE);
  A.read(s, event({ 3: [30 * MIN, TUE + 20 * MIN] }), TUE + 20 * MIN);
  assert.equal(A.read(s, event({ 3: [40 * MIN, TUE] }), TUE + 21 * MIN), false);
  assert.equal(s.zones[3].basic, 30 * MIN);
});

test("the weekly reset gives each zone its hour of basic time back and keeps the added", () => {
  const seen = { basic: 5 * MIN, added: 2 * HOUR, at: TUE };
  const after = A.left(seen, RESET + MIN);
  assert.equal(after.basic, HOUR);
  assert.equal(after.added, 2 * HOUR);
  // Not before it.
  assert.equal(A.left(seen, RESET - MIN).basic, 5 * MIN);
  // Inside across it: run down until the reset, back to an hour, then down again.
  const inside = A.left({ basic: 10 * MIN, added: 0, at: RESET - 20 * MIN }, RESET + 5 * MIN, RESET - 20 * MIN);
  assert.equal(inside.basic, HOUR - 5 * MIN);
  assert.equal(inside.added, 0);
  // Two resets give no more than one hour.
  assert.equal(A.left(seen, RESET + 7 * 86_400_000 + MIN).basic, HOUR);
  assert.equal(A.nextWeekly(TUE), RESET);
  assert.equal(A.nextWeekly(RESET), RESET + 7 * 86_400_000);
});

test("the low-time alert goes once at the time set, and again after a stone or a new week", () => {
  const fired = { fired: {} };
  assert.equal(A.alertNow(fired, 3, 11 * MIN, 10, TUE), false);
  assert.equal(A.alertNow(fired, 3, 10 * MIN, 10, TUE + MIN), true);
  assert.equal(A.alertNow(fired, 3, 9 * MIN, 10, TUE + 2 * MIN), false);
  assert.equal(A.alertNow(fired, 3, 0, 10, TUE + 12 * MIN), false);
  // Another zone has its own.
  assert.equal(A.alertNow(fired, 9, 4 * MIN, 10, TUE + 2 * MIN), true);
  // A Rift Stone: above the time set again, so the next fall alerts again.
  assert.equal(A.alertNow(fired, 3, 69 * MIN, 10, TUE + 13 * MIN), false);
  assert.equal(fired.fired[3], undefined);
  assert.equal(A.alertNow(fired, 3, 10 * MIN, 10, TUE + 72 * MIN), true);
  // A new week re-arms it, even at the same time left.
  assert.equal(A.alertNow(fired, 3, 10 * MIN, 10, RESET - MIN), false);
  assert.equal(A.alertNow(fired, 3, 10 * MIN, 10, RESET + MIN), true);
  // Off: never.
  assert.equal(A.alertNow({ fired: {} }, 3, 0, 0, TUE), false);
});

test("the alert's setting is one of its choices, else off", () => {
  assert.equal(A.alertMinutes(15), 15);
  assert.equal(A.alertMinutes("30"), 30);
  assert.equal(A.alertMinutes(7), 0);
  assert.equal(A.alertMinutes(undefined), 0);
});

test("spans read as Roster writes them", () => {
  const u = { h: "h", m: "m", sep: " " };
  assert.equal(A.span(124 * MIN, u), "2h 4m");
  assert.equal(A.span(HOUR, u), "1h 0m");
  assert.equal(A.span(45 * MIN + 20_000, u), "45m");
  assert.equal(A.span(-5, u), "0m");
});

// Wanderer's Coin (item 930100052): the balance from the inventory, and the
// server's week counted from the balances' rises.
test("the Wanderer's Coin balance comes from the inventory's coin stacks", () => {
  assert.equal(A.coinsOf(undefined), null, "no inventory: not known");
  assert.equal(A.coinsOf([{ item: 930100003, count: 5, place: "bag" }]), 0);
  assert.equal(A.coinsOf([{ item: 930100052, count: 2500, place: "bag" }, { item: 930100052, count: 9, place: "server" }]), 2500);
  assert.equal(A.COIN_WEEK, 15_000);
});

test("coins earned add to the server's week; spent ones don't; the weekly reset starts it again", () => {
  let week = A.coinWeek(undefined, null, 1000, TUE);
  assert.equal(week, null, "the first balance is the base");
  week = A.coinWeek(week, 1000, 4000, TUE + MIN);
  assert.deepEqual(plain(week), { n: 3000, at: TUE + MIN });
  assert.equal(A.coinWeek(week, 4000, 2500, TUE + 2 * MIN), week, "spent: unchanged");
  week = A.coinWeek(week, 0, 1500, TUE + 3 * MIN);
  assert.equal(A.coinWeekNow(week, RESET - 1), 4500, "another character's coins count too");
  assert.equal(A.coinWeekNow(week, RESET), 0);
  week = A.coinWeek(week, 2500, 3500, RESET + MIN);
  assert.deepEqual(plain(week), { n: 1000, at: RESET + MIN });
});
