// Event Timers: an excluded boss stays off the icons, the anchor's grid and
// the alerts, whatever would bring it in (its own alert, All world bosses,
// World Boss Train, the Spacetime Rift), and nothing changes while none is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (name) => readFileSync(new URL(`../plugins/event-timers/${name}`, import.meta.url), "utf8");
const exclude = read("exclude.js");
const pins = read("pins.js");
const anchor = read("anchor.js");
const plugin = read("plugin.js");
const cut = (source, from, to) => {
  const a = source.indexOf(from);
  const b = source.indexOf(to, a);
  assert.ok(a >= 0 && b > a, `${from} … ${to}`);
  return source.slice(a, b);
};
const MIN = 60_000;
const BOSSES = { "1001": { name: "A", where: "M" }, "1002": { name: "B", where: "M" }, "1003": { name: "C", where: "M" }, "2101": { name: "Enemy", where: "E", side: "asmodian" } };

function load(prefs, { rift = [], saved = [] } = {}) {
  const context = vm.createContext({
    prefs,
    language: "en",
    ALL_FIELD: "field:*",
    FIELD_BOSSES: BOSSES,
    EVENTS: [],
    text: (k) => k,
    savePrefs: () => saved.push(JSON.stringify(prefs.excluded)),
    canPlace: () => true,
    canPin: () => true,
    iconStyle: () => true,
    serverNow: () => 0,
    serverSide: () => null,
    migratePins: () => {},
    overrides: () => ({}),
    respawnOf: () => 600,
    fieldBosses: () => ["1001", "1002", "1003"].map((id) => ({ id, ...BOSSES[id] })),
    riftPins: (out, cfg) => { for (const id of rift) out[`rift:${id}`] = { ...cfg(`rift:${id}`), always: true, lead: 0 }; },
  });
  vm.runInContext(
    `${exclude}
     ${cut(anchor, "const TRAIN_LEADS", "// List layout")}
     const anchorOn = () => canPlace() && iconStyle() && !!prefs.anchorMode;
     ${cut(anchor, "const trainOn = ", "const gridSize")}
     ${cut(anchor, "const RIFT_TRAIN_MIN", "// Which comes first")}
     ${cut(pins, "function iconPins()", "// The game's own icon")}
     ${cut(pins, "function fieldAlertKey(", "// Each check")}
     Object.assign(globalThis, { excludeKey, isExcluded, dropExcluded, setExcluded, iconPins, foughtWatched });`,
    context,
  );
  return context;
}

test("keys: world bosses, rift icons and bare ids; never events or All world bosses", () => {
  const t = load({ excluded: [] });
  assert.equal(t.excludeKey("field:1001"), "field:1001");
  assert.equal(t.excludeKey("rift:2101"), "field:2101");
  assert.equal(t.excludeKey("1001"), "field:1001");
  assert.equal(t.excludeKey("field:*"), null);
  assert.equal(t.excludeKey("festival-elyos"), null);
  assert.equal(t.excludeKey("rift"), null);
});

test("exclude and include: saved, and only on a change", () => {
  const saved = [];
  const prefs = {};
  const t = load(prefs, { saved });
  assert.equal(t.isExcluded("field:1001"), false);
  assert.equal(t.setExcluded("field:1001", true), true);
  assert.equal(t.setExcluded("field:1001", true), false);
  assert.equal(t.isExcluded("field:1001"), true);
  assert.equal(t.isExcluded("rift:1001"), true);
  assert.equal(t.isExcluded("field:1002"), false);
  assert.equal(t.setExcluded("festival-elyos", true), false);
  assert.equal(t.setExcluded("field:1001", false), true);
  assert.equal(t.isExcluded("field:1001"), false);
  assert.deepEqual(saved, ['["field:1001"]', "[]"]);
});

test("nothing excluded: the icons are as before", () => {
  const base = { alerts: { "field:1001": 5, "field:*": 5 }, anchorMode: true, anchorTrain: true };
  const t = load({ ...base, excluded: [] }, { rift: ["2101"] });
  const without = load({ ...base }, { rift: ["2101"] });
  assert.deepEqual(Object.keys(t.iconPins()).sort(), ["field:1001", "field:1002", "field:1003", "rift:2101"]);
  assert.deepEqual(JSON.stringify(t.iconPins()), JSON.stringify(without.iconPins()));
});

test("an excluded boss gets no icon from its own alert, All world bosses, the train or the rift", () => {
  const t = load({ alerts: { "field:1001": 5, "field:*": 5 }, anchorMode: true, anchorTrain: true,
    excluded: ["field:1001", "field:1002", "field:2101"] }, { rift: ["2101"] });
  assert.deepEqual(Object.keys(t.iconPins()), ["field:1003"]);
});

test("World Boss Train alone: the excluded boss stays off the grid", () => {
  const t = load({ alerts: {}, anchorMode: true, anchorTrain: true, excluded: ["field:1002"] });
  const out = t.iconPins();
  assert.deepEqual(Object.keys(out).sort(), ["field:1001", "field:1003"]);
  assert.equal(out["field:1001"].train, true);
});

test("an excluded boss isn't watched for being fought", () => {
  const prefs = { alerts: { "field:*": 5 }, fought: { "field:*": true }, excluded: ["field:1003"] };
  const t = load(prefs);
  assert.deepEqual([...t.foughtWatched()], ["field:1001", "field:1002"]);
  prefs.excluded = [];
  assert.deepEqual([...t.foughtWatched()], ["field:1001", "field:1002", "field:1003"]);
});

// The alerts themselves (plugin.js checkAlerts): a world boss due in 5
// minutes, with All world bosses and an alert of its own on.
function alerts(prefs) {
  const said = [];
  const context = vm.createContext({
    prefs, language: "en", ALL_FIELD: "field:*", FIELD_BOSSES: BOSSES, EVENTS: [], text: (k) => k,
    savePrefs: () => {}, gameRunning: true, serverNow: () => 0,
    timeZone: () => "UTC", aui: () => ({}), ui: () => ({ bossSoon: (n, m) => `${n} in ${m}`, bossNow: (n) => `${n} now` }),
    defaultClosed: () => 15, scheduled: () => [], nextOf: () => null, isChance: () => false, listening: () => true,
    fieldBosses: () => ["1001", "1002"].map((id) => ({ id, ...BOSSES[id] })),
    feedEntry: () => ({ state: "dead", nextSpawn: (10 * MIN) / 1000 }),
    SPOKEN: { name: (n) => n, bossSoon: (m) => m, bossNow: "" },
    alertBanner: (message) => said.push(message), speakAlert: () => {}, soundAlert: () => {},
    pinnedIconOnly: () => false, riftWindow: () => null, checkFights: () => {},
  });
  vm.runInContext(
    `${exclude}
     ${cut(plugin, "let lastCheck = serverNow();", "// The world boss timers for the player's server")}
     globalThis.run = (now) => checkAlerts(now);`,
    context,
  );
  context.run(5 * MIN);
  return said;
}

test("alerts: an excluded boss is silent, its own alert and All world bosses notwithstanding", () => {
  assert.deepEqual(alerts({ alerts: { "field:1001": 5, "field:*": 5 }, closedLeads: {}, excluded: [] }), ["A in 5", "B in 5"]);
  assert.deepEqual(alerts({ alerts: { "field:1001": 5, "field:*": 5 }, closedLeads: {}, excluded: ["field:1001"] }), ["B in 5"]);
  assert.deepEqual(alerts({ alerts: { "field:1001": 5, "field:*": 5 }, closedLeads: {}, excluded: ["field:1001", "field:1002"] }), []);
});
