import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const context = vm.createContext({});
vm.runInContext(readFileSync(new URL("../plugins/alt-roster/logic.js", import.meta.url), "utf8"), context);
const L = context.RosterLogic;

const HOUR = 3_600_000;
// 02:00 UTC on a day: the last refill was 01:00, the next is 04:00.
const now = Date.UTC(2026, 10, 7, 2, 0, 0);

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
