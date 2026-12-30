import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const context = vm.createContext({});
vm.runInContext(readFileSync(new URL("../plugins/alt-roster/logic.js", import.meta.url), "utf8"), context);
const L = context.RosterLogic;
const plain = (value) => JSON.parse(JSON.stringify(value));

const HOUR = 3_600_000;
// 02:00 UTC on a day: the last refill was 01:00, the next is 04:00.
const now = Date.UTC(2026, 10, 7, 2, 0, 0);

test("Roster content is off for missing, malformed, and legacy preferences", () => {
  const off = { nightmare: false, ascension: false, duty: false };
  for (const prefs of [undefined, null, { showKeys: false }, { rosterContent: true },
    { rosterContent: [] }, { rosterContent: "nightmare" },
    { rosterContent: { nightmare: "true", ascension: 1, duty: {} } }]) {
    assert.deepEqual(plain(L.rosterContentPrefs(prefs?.rosterContent)), off);
  }
});

const nightmare = { id: 4, cap: 14, add: 2, every: "daily" };
const ascension = { id: 80000001, cap: 3, add: 3, every: "weekly" };
const duty = { id: 0, cap: 5, add: 5, every: "daily", used: true };
const dayReset = Date.UTC(2026, 11, 8, 7);
const weekReset = Date.UTC(2026, 11, 9, 7);

test("unseen entries differ from observed zero, with extra entries tracked separately", () => {
  assert.equal(L.countNow(nightmare, undefined, dayReset - 1), null);
  assert.deepEqual(plain(L.countNow(nightmare, { v: [0, 2], at: dayReset - HOUR }, dayReset - 1)),
    { left: 0, extra: 2, gained: 0, full: false });
});

test("Nightmare recharges at the daily boundary and caps the estimate", () => {
  const seen = { v: [13, 2], at: dayReset - HOUR };
  assert.equal(L.countNow(nightmare, seen, dayReset - 1).gained, 0);
  assert.deepEqual(plain(L.countNow(nightmare, seen, dayReset)),
    { left: 14, extra: 2, gained: 1, full: true });
});

test("Ascension waits for the weekly boundary, keeping extra entries", () => {
  const seen = { v: [0, 1], at: dayReset - HOUR };
  assert.equal(L.countNow(ascension, seen, dayReset).left, 0);
  assert.equal(L.countNow(ascension, seen, weekReset - 1).left, 0);
  assert.deepEqual(plain(L.countNow(ascension, seen, weekReset)),
    { left: 3, extra: 1, gained: 3, full: true });
});

const dutyChar = (serverId, seen) => ({ ch: { serverId, counts: { 0: seen } } });

test("each visible server totals completed and taken separately across all its saved characters", () => {
  const visible = dutyChar(1001, { v: [1, 2], at: dayReset });
  const filtered = dutyChar("1001", { v: [2, 3], at: dayReset + 1 });
  const secondServer = dutyChar(1002, { v: [0, 1], at: dayReset });
  const hiddenServer = dutyChar(2001, { v: [4, 4], at: dayReset });
  const all = [visible, filtered, secondServer, hiddenServer];
  assert.deepEqual(plain(L.rosterDutyTotals(duty, [visible, filtered, secondServer], all, dayReset + 1)), [
    { serverId: "1001", characters: 2, total: { v: [3, 5], observed: 2, at: dayReset + 1 } },
    { serverId: "1002", characters: 1, total: { v: [0, 1], observed: 1, at: dayReset } },
  ]);
  assert.deepEqual(plain(L.rosterDutyTotals(duty, [visible], all, dayReset + 1)), [
    { serverId: "1001", characters: 2, total: { v: [3, 5], observed: 2, at: dayReset + 1 } },
  ]);
});

test("Daily Duty drops stale counts at reset and reports observation coverage", () => {
  const stale = dutyChar(1001, { v: [4, 5], at: dayReset - 1 });
  const missing = dutyChar(1001);
  const freshZero = dutyChar(1001, { v: [0, 1], at: dayReset });
  assert.equal(L.rosterDutyTotals(duty, [stale], [stale, missing], dayReset - 1)[0].total.v[0], 4);
  const unknown = L.rosterDutyTotals(duty, [stale], [stale, missing], dayReset)[0];
  assert.equal(unknown.total, undefined);
  assert.equal(unknown.characters, 2);
  const partial = L.rosterDutyTotals(duty, [stale], [stale, missing, freshZero], dayReset)[0];
  assert.equal(partial.characters, 3);
  assert.deepEqual(plain(partial.total), { v: [0, 1], at: dayReset, observed: 1 });
});

test("all ten Roster locales have content labels and visible Duty coverage", () => {
  vm.runInContext(readFileSync(new URL("../plugins/alt-roster/i18n.js", import.meta.url), "utf8"), context);
  const locales = Object.values(context.ROSTER_UI);
  assert.equal(locales.length, 10);
  for (const words of locales) {
    for (const name of ["nightmare", "ascension", "duty"]) assert.ok(words.names[name]);
    assert.ok(words.dutyCompletedToday);
    const coverage = words.dutyCoverage("1", "2");
    assert.match(coverage, /1/);
    assert.match(coverage, /2/);
  }
});

test("the next refill is wasted above cap - 15", () => {
  const seen = (basic) => ({ basic, charged: 0, at: now });
  assert.equal(L.wastesNext(seen(825), 840, now), null, "825 + 15 is exactly 840");
  assert.equal(L.wastesNext(seen(830), 840, now), Date.UTC(2026, 10, 7, 4, 0, 0));
  assert.equal(L.wastesNext(seen(835), 840, now), Date.UTC(2026, 10, 7, 4, 0, 0));
  assert.equal(L.wastesNext(seen(840), 840, now), Date.UTC(2026, 10, 7, 4, 0, 0), "full");
  assert.equal(L.wastesNext(seen(550), 560, now), Date.UTC(2026, 10, 7, 4, 0, 0), "without membership");
  assert.equal(L.wastesNext(null, 840, now), null);
});

test("it goes by the estimate, refills since included", () => {
  // 815 seen at 00:30, a refill at 01:00 since: about 830 now.
  const seen = { basic: 815, charged: 0, at: now - 1.5 * HOUR };
  assert.equal(L.estimate(seen, now, 840).basic, 830);
  assert.ok(L.wastesNext(seen, 840, now));
});

test("each alert mode's mark", () => {
  assert.equal(L.alertMark(840, "off"), null);
  assert.equal(L.alertMark(840, "waste"), 825, "over 825: the next +15 is wasted");
  assert.equal(L.alertMark(840, "early1"), 810);
  assert.equal(L.alertMark(840, "early3"), 780);
  assert.equal(L.alertMark(840, "full"), 839, "over 839: at the cap");
  assert.equal(L.alertMark(560, "waste"), 545);
});

test("an alert fires once as a character goes over, again after using energy", () => {
  const ch = (key, basic, extra = {}) => ({ key, energy: { basic, charged: 0, at: now }, cap: 840, ...extra });
  // Naicha over the mark, Bo under it.
  let r = L.alertsDue([ch("naicha", 830), ch("bo", 700)], "waste", "all", {}, now);
  assert.deepEqual([...r.fire], ["naicha"]);
  // Still over: no second alert.
  r = L.alertsDue([ch("naicha", 835)], "waste", "all", r.alerted, now);
  assert.deepEqual([...r.fire], []);
  // Energy used, under again: forgotten, so going over alerts again.
  r = L.alertsDue([ch("naicha", 500)], "waste", "all", r.alerted, now);
  assert.deepEqual([...r.fire], []);
  r = L.alertsDue([ch("naicha", 830)], "waste", "all", r.alerted, now);
  assert.deepEqual([...r.fire], ["naicha"]);
  // A refill between sightings takes 815 seen at 00:30 over at 01:00.
  const grown = { key: "x", energy: { basic: 815, charged: 0, at: now - 1.5 * HOUR }, cap: 840 };
  assert.deepEqual([...L.alertsDue([grown], "waste", "all", {}, now).fire], ["x"]);
  // A changed mode alerts again for one still over.
  assert.deepEqual([...L.alertsDue([ch("naicha", 830)], "early1", "all", r.alerted, now).fire], ["naicha"]);
});

test("only ticked characters, or none when off", () => {
  const chars = [
    { key: "a", energy: { basic: 838, charged: 0, at: now }, cap: 840, watched: true },
    { key: "b", energy: { basic: 838, charged: 0, at: now }, cap: 840, watched: false },
  ];
  assert.deepEqual([...L.alertsDue(chars, "waste", "ticked", {}, now).fire], ["a"]);
  assert.deepEqual([...L.alertsDue(chars, "waste", "all", {}, now).fire], ["a", "b"]);
  assert.deepEqual([...L.alertsDue(chars, "off", "all", {}, now).fire], []);
  assert.deepEqual([...L.alertsDue(chars, "full", "all", {}, now).fire], [], "838 isn't full");
});

test("the Abyss side comes from the pairing, the faction only without one", () => {
  // 26 November: 2303 and 2304, both Asmodian, paired; 2303 on side 1.
  assert.equal(L.abyssSide(2303, 1), "elyos");
  assert.equal(L.abyssSide(2304, 2), "asmodian");
  assert.equal(L.abyssSide(2303, undefined), "asmodian");
  assert.equal(L.abyssSide(1304, undefined), "elyos");
  assert.equal(L.abyssSide(undefined, undefined), undefined);
});

test("the corridors open are those whose artifact the side holds", () => {
  // As 2303's Abyss map had them: Root and Siel's Wings side 1, Sulfur side 2.
  const holders = { 1001: "elyos", 1002: "asmodian", 1003: "elyos" };
  assert.deepEqual([...L.corridorsOpen(holders, L.abyssSide(2303, 1))], [true, false, true]);
  assert.deepEqual([...L.corridorsOpen(holders, "asmodian")], [false, true, false]);
  assert.deepEqual([...L.corridorsOpen({ 1001: "none", 1002: "unknown-3" }, "elyos")], [false, true, true]);
  assert.deepEqual([...L.corridorsOpen(holders, undefined)], [true, true, true]);
});

test("combat power shortens as the game shows it", () => {
  assert.equal(L.shortPower(113_170), "113.1K");
  assert.equal(L.shortPower(113_199), "113.1K", "cut down, not rounded");
  assert.equal(L.shortPower(98_000), "98K");
  assert.equal(L.shortPower(1_000), "1K");
  assert.equal(L.shortPower(950), "950");
  assert.equal(L.shortPower(1_254_300), "1.2M");
  assert.equal(L.shortPower(113_170, "de"), "113,1K", "the language's decimal mark");
});

test("unobtained cubes warn once at 1 left, again lower, and again after going back up", () => {
  let r = L.cubesDue({ 2001: 10, 2002: 1 }, {});
  assert.deepEqual([...r.fire], ["2002"]);
  r = L.cubesDue({ 2001: 10, 2002: 1 }, r.warned);
  assert.deepEqual([...r.fire], [], "not twice at the same count");
  r = L.cubesDue({ 2002: 0 }, r.warned);
  assert.deepEqual([...r.fire], ["2002"], "again at 0");
  r = L.cubesDue({ 2002: 10 }, r.warned);
  assert.deepEqual({ ...r.warned }, {}, "forgotten once back over");
  assert.deepEqual([...L.cubesDue({ 2002: 1 }, r.warned).fire], ["2002"]);
  assert.deepEqual([...L.cubesDue({ 2002: 2 }, {}).fire], [], "2 left is no warning");
});

test("dungeon ids name the dungeon and mode as the Expedition window showed them", () => {
  const of = (id) => { const d = L.dungeonOf(id); return d && [d.key, d.mode]; };
  assert.deepEqual(of(600001), ["KraoCave", "normal"]);
  assert.deepEqual(of(600002), ["KraoCave", "exploration"]);
  assert.deepEqual(of(600011), ["Urugugu_Canyon", "exploration"]);
  assert.deepEqual(of(600032), ["Draupnir", "normal"]);
  assert.deepEqual(of(600031), ["Draupnir", "exploration"]);
  assert.deepEqual(of(600072), ["BakronIsland", "normal"]);
  assert.deepEqual(of(600073), ["BakronIsland", "hard"]);
  assert.equal(of(60001201), null, "an old ticket id isn't a dungeon");
  assert.equal(L.rewardGoal(600072), 21);
  assert.equal(L.rewardGoal(600091), null);
  assert.ok(L.dungeonOf(600001).order < L.dungeonOf(600004).order && L.dungeonOf(600004).order < L.dungeonOf(600002).order);
});

test("content count estimates preserve explicit shop resets, cycles, and amounts above cap", () => {
  const shop = { used: true, cap: 5, every: "weekly" };
  const seen = { v: [3, 0], at: dayReset - HOUR, reset: dayReset + 1 };
  assert.equal(L.countNow(shop, seen, dayReset).reset, false);
  assert.equal(L.countNow(shop, seen, dayReset + 1).left, 0);
  const cycled = { cap: 14, add: 1, every: "daily", cycle: 12 };
  const nextCycle = dayReset + 12 * HOUR;
  assert.equal(L.nextCycle(12, dayReset), nextCycle);
  assert.equal(L.countNow(cycled, { v: [0, 0], at: dayReset }, nextCycle - 1).left, 0);
  assert.equal(L.countNow(cycled, { v: [0, 0], at: dayReset }, nextCycle).left, 1);
  assert.equal(L.countNow(nightmare, { v: [15, 0], at: dayReset - 1 }, dayReset).left, 15);
});

test("siege expiry takes precedence over a guessed corridor count", () => {
  const corridors = { cap: 3, used: true, siege: true };
  const guessed = { guess: true, reset: dayReset };
  assert.deepEqual(plain(L.countNow(corridors, guessed, dayReset - 1)),
    { left: 0, extra: 0, gained: 0, full: false, reset: true });
  assert.equal(L.countNow(corridors, guessed, dayReset), null);
});

// Run the actual page handlers with just the DOM and SDK calls they use.
async function startRoster(stored) {
  const read = (file) => readFileSync(new URL(`../plugins/alt-roster/${file}`, import.meta.url), "utf8");
  const element = () => ({
    value: "", dataset: {}, style: { setProperty() {} }, children: [],
    classList: { add() {}, toggle() {} }, setAttribute() {},
    addEventListener(event, handler) { this[event] = handler; },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
  });
  const elements = new Map();
  const select = (selector) => {
    if (!elements.has(selector)) elements.set(selector, element());
    return elements.get(selector);
  };
  const controls = Object.fromEntries([...read("index.html").matchAll(/data-roster-content="([^"]+)"/g)].map(([, name]) => {
    const input = element();
    input.dataset.rosterContent = name;
    return [name, input];
  }));
  const listeners = {};
  let pendingSave;
  let at = dayReset - 1;
  let ready;
  const started = new Promise((resolve) => { ready = resolve; });
  const page = vm.createContext({
    document: {
      body: element(), createElement: element, querySelector: select,
      querySelectorAll: (selector) => selector === "[data-roster-content]" ? Object.values(controls) : [],
    },
    a2: {
      ready,
      on(event, handler) { listeners[event] = handler; },
      storage: {
        async get(key) { return structuredClone(stored[key]); },
        async set(key, value) { stored[key] = plain(value); },
      },
    },
    Date: class extends Date { static now() { return at; } },
    setTimeout(callback) { pendingSave = callback; return 1; },
    clearTimeout() { pendingSave = undefined; },
    setInterval() {},
  });
  for (const file of ["logic.js", "i18n.js", "items.js", "plugin.js"]) vm.runInContext(read(file), page, { filename: file });
  await started;
  return { controls, select, setTime(value) { at = value; }, flushSave() { pendingSave?.(); }, listeners };
}

test("Roster checkbox events save independent settings and reload with the Keys preference", async () => {
  const stored = { prefs: { showKeys: false, rewardsRefiled: true } };
  let roster = await startRoster(stored);
  for (const input of Object.values(roster.controls)) assert.equal(input.checked, false);
  assert.equal(roster.select(".showKeys").checked, false);
  roster.controls.nightmare.checked = true;
  roster.controls.nightmare.change();
  roster.controls.duty.checked = true;
  roster.controls.duty.change();
  roster.flushSave();
  assert.deepEqual(stored.prefs.rosterContent, { nightmare: true, ascension: false, duty: true });
  assert.equal(stored.prefs.showKeys, false);

  roster = await startRoster(stored);
  assert.deepEqual(Object.values(roster.controls).map((input) => input.checked), [true, false, true]);
  const keys = roster.select(".showKeys");
  assert.equal(keys.checked, false);
  keys.checked = true;
  keys.change({ target: keys });
  roster.flushSave();
  assert.equal(stored.prefs.showKeys, true);
  assert.deepEqual(stored.prefs.rosterContent, { nightmare: true, ascension: false, duty: true });
});

test("Roster renders coverage states and keeps identical Duty snapshots stale after reset", async () => {
  const stored = {
    prefs: { rosterContent: { duty: true }, rewardsRefiled: true, display: "server" },
    chars: {
      "Alt@1001": { name: "Alt", serverId: "1001", counts: { 0: { v: [0, 0], at: dayReset - 1 } } },
    },
  };
  const roster = await startRoster(stored);
  const character = (name, completed, taken) => roster.listeners.character({
    name, serverId: 1001, contentCounts: { 0: [completed, taken] },
  });
  const summary = () => {
    const chips = roster.select(".rosterDutyTotals").children;
    assert.equal(chips.length, 1);
    const [line, coverage] = chips[0].children;
    return [line.children[1].textContent, coverage.textContent];
  };
  character("Main", 0, 0);
  assert.deepEqual(summary(), ["0", "Today’s records: 2 of 2 characters"]);
  assert.equal(roster.select(".list").children.length, 2, "Current Server accepts both ID types");

  roster.setTime(dayReset);
  character("Main", 0, 0);
  roster.flushSave();
  assert.equal(stored.chars["Main@1001"].counts[0].at, dayReset - 1);
  assert.deepEqual(summary(), ["?", "Today’s records: 0 of 2 characters"]);

  character("Main", 0, 1);
  assert.deepEqual(summary(), ["0", "Today’s records: 1 of 2 characters"]);
  character("Main", 1, 2);
  assert.deepEqual(summary(), ["1", "Today’s records: 1 of 2 characters"]);
});

// Wanderer's Coin (item 930100052): the balance from the bag's stacks, and the
// week's coins for a server counted from the balances' rises.
test("Wanderer's Coin: the balance comes from the inventory's coin stacks", () => {
  assert.equal(L.coinsOf(null), null, "no inventory: not known");
  assert.equal(L.coinsOf([]), 0, "an inventory without coins: none");
  assert.equal(L.coinsOf([
    { item: 930100052, count: 1500, place: "bag" },
    { item: 930100003, count: 99897, place: "bag" },
    { item: 930100052, count: 500, place: "server" },
  ]), 1500, "only the character's own stacks count");
});

test("Wanderer's Coin: rises add to the server's week, which a weekly reset starts again", () => {
  // Monday 28 December 2026 12:00 UTC; the weekly reset is Wednesday 07:00.
  const monday = Date.UTC(2026, 11, 28, 12);
  const wednesday = Date.UTC(2026, 11, 30, 7);
  let week = L.coinWeek(null, null, 2000, monday);
  assert.equal(week, null, "the first balance seen is only the base");
  week = L.coinWeek(week, 2000, 5000, monday + 1000);
  assert.deepEqual(plain(week), { n: 3000, at: monday + 1000 });
  assert.equal(L.coinWeek(week, 5000, 4000, monday + 2000), week, "coins spent add nothing");
  week = L.coinWeek(week, 500, 2500, monday + 3000);
  assert.equal(week.n, 5000, "another character's rise adds to the same week");
  assert.equal(L.coinWeekNow(week, wednesday - 1), 5000);
  assert.equal(L.coinWeekNow(week, wednesday), 0, "nothing earned since the reset");
  week = L.coinWeek(week, 4000, 5000, wednesday + 1000);
  assert.deepEqual(plain(week), { n: 1000, at: wednesday + 1000 }, "a new week starts from the rise");
});

test("Roster counts the server's Wanderer's Coin from each character's balance", async () => {
  const monday = Date.UTC(2026, 11, 28, 12);
  const stored = { prefs: { rewardsRefiled: true } };
  const roster = await startRoster(stored);
  const coins = (name, n) => roster.listeners.character({
    name, serverId: 1001, inventory: n == null ? [] : [{ item: 930100052, count: n, place: "bag", expires: null }],
  });
  roster.setTime(monday);
  coins("Main", 1000);
  coins("Alt", null);
  roster.setTime(monday + 60_000);
  coins("Main", 4000);
  coins("Main", 3500);
  coins("Alt", 2000);
  roster.flushSave();
  assert.equal(stored.servers["1001"].coinWeek.n, 5000, "3,000 and 2,000 earned; 500 spent");
  assert.deepEqual(stored.servers["1001"].counts["outland:week"].v, [5000, 0]);
  assert.deepEqual([stored.chars["Main@1001"].coins.n, stored.chars["Alt@1001"].coins.n], [3500, 2000]);
  // After Wednesday's reset, the same balances: none this week yet.
  roster.setTime(Date.UTC(2026, 11, 30, 8));
  coins("Main", 3500);
  roster.flushSave();
  assert.deepEqual(stored.servers["1001"].counts["outland:week"].v, [0, 0]);
});
