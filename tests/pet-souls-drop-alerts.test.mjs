import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Shugo's Ledger's drop alerts (0.9.0): default alerts, custom alerts by
// grade, category, item level, words and items, and the drops that alert
// (yours, fresh, from the sources turned on), a burst at once with one sound.
const read = (f) => readFileSync(new URL(`../plugins/pet-souls/${f}`, import.meta.url), "utf8");
const COLLECTION = read("collection.js");
const KINDS = read("item-kinds.js");
const ALERTS = read("drop-alerts.js");

const UNIQUE_86 = 110130051; // Enraged Kromede Claymore, Unique, item level 86
const HEROIC_110 = 110120011; // Ancient Spirit Greatsword, Heroic, 110
const UNIQUE_WINGS = 512400017; // Radiant Love Wings, Unique, not gear
const COMMON_SWORD = 110160017;
const SOUL = 534660001; // Soul: Krall Laborer
const EXPERT_STONE = 610530005; // Rare
const ARTISAN_STONE = 610530008; // Epic
const ARTISAN_BOUND = 630530003; // Epic, Bound
const ULTIMATE_STONE = 610530010; // Unique

function fresh(saved = null) {
  const timers = [];
  const handlers = new Map();
  const calls = { sounds: [], opened: [], sent: [], closed: 0, stored: {} };
  const context = vm.createContext({
    Date, Math, JSON, Promise, Number, String, Array, Object, Set, console,
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    clearTimeout: () => {},
    language: "en",
    playSound: (s) => calls.sounds.push(s),
    setSoundVolume: () => {},
    a2: {
      on: (event, fn) => handlers.set(event, fn),
      storage: {
        get: async (k) => (k === "dropAlerts" ? saved : null),
        set: async (k, v) => { calls.stored[k] = v; },
      },
      widgets: {
        open: async (name, size) => { calls.opened.push([name, size]); },
        send: async (name, data) => { calls.sent.push([name, data]); },
        close: async () => { calls.closed += 1; },
      },
    },
  });
  vm.runInContext(`${COLLECTION}\n${KINDS}\n${ALERTS}\nglobalThis.api = ledgerAlerts;`, context);
  const run = async () => {
    while (timers.length) timers.shift()();
    await new Promise((r) => setImmediate(r));
  };
  return { api: context.api, calls, run, handlers };
}
const on = (api, presets, extra = {}) => { api.config = { ...api.config, presets, ...extra }; };

// item-kinds.js leaves out the names collection.js has (-1), to keep the
// plugin under the catalog's 8 MB: each must be there, as every other's is
// in item-kinds.js, or an alert would name its item "#123".
test("every item an alert can name has a name, its own or collection.js's", () => {
  const context = vm.createContext({});
  vm.runInContext(`${COLLECTION}\n${KINDS}\nglobalThis.d = { ALERT_ITEMS, KIND_TEXT, KIND_LANGS, DROP_ITEMS, UNIQUE_ITEMS, COLLECTION_TEXT };`, context);
  const { ALERT_ITEMS, KIND_TEXT, KIND_LANGS, DROP_ITEMS, UNIQUE_ITEMS, COLLECTION_TEXT } = context.d;
  const unnamed = Object.entries(ALERT_ITEMS).filter(([id, [, , , name]]) => {
    if (name >= 0) return !KIND_TEXT[name]?.[0];
    const listed = DROP_ITEMS[id] || UNIQUE_ITEMS[id];
    return !(listed && COLLECTION_TEXT[listed[1]]?.en);
  }).map(([id]) => id);
  assert.deepEqual(unnamed, []);
  assert.equal(KIND_LANGS[0], "en");
  assert.ok(Object.keys(ALERT_ITEMS).length > 2000);
});

test("out of the box, Unique and above alerts, and nothing below it", async () => {
  const { api } = fresh();
  await api.loaded;
  assert.equal(api.alertFor(UNIQUE_86)?.id, "unique");
  assert.equal(api.alertFor(HEROIC_110)?.id, "unique");
  assert.equal(api.alertFor(ULTIMATE_STONE)?.id, "unique");
  assert.equal(api.alertFor(COMMON_SWORD), null);
  assert.equal(api.alertFor(ARTISAN_STONE), null);
  assert.equal(api.alertFor(SOUL), null);
});

test("Unique gear from an item level: gear only, at that level or above", async () => {
  const { api } = fresh();
  await api.loaded;
  on(api, { unique: { on: false }, gear: { on: true, level: 98 } });
  assert.equal(api.alertFor(HEROIC_110)?.id, "gear");
  assert.equal(api.alertFor(UNIQUE_86), null, "below the level");
  assert.equal(api.alertFor(UNIQUE_WINGS), null, "not gear");
  on(api, { unique: { on: false }, gear: { on: true, level: 86 } });
  assert.equal(api.alertFor(UNIQUE_86)?.id, "gear");
});

test("Epic refining stones and above, the Bound ones too", async () => {
  const { api } = fresh();
  await api.loaded;
  on(api, { unique: { on: false }, refining: { on: true } });
  for (const id of [ARTISAN_STONE, ARTISAN_BOUND, ULTIMATE_STONE]) assert.equal(api.alertFor(id)?.id, "refining", String(id));
  assert.equal(api.alertFor(EXPERT_STONE), null);
  assert.equal(api.alertFor(UNIQUE_86), null);
});

test("skins and pet souls", async () => {
  const { api } = fresh();
  await api.loaded;
  on(api, { unique: { on: false }, skins: { on: true }, souls: { on: true } });
  assert.equal(api.alertFor(533700110)?.id, "skins", "Poko's Skin Bundle");
  assert.equal(api.alertFor(SOUL)?.id, "souls");
  assert.equal(api.alertFor(COMMON_SWORD), null);
});

test("a custom alert needs all it names; one that names nothing is for nothing", async () => {
  const { api } = fresh();
  await api.loaded;
  const m = (rule, id) => api.matches(rule, id);
  assert.equal(m({ grades: [2], text: "refining" }, ARTISAN_STONE), true);
  assert.equal(m({ grades: [2], text: "refining" }, EXPERT_STONE), false);
  assert.equal(m({ grades: [2], text: "refining" }, HEROIC_110), false);
  assert.equal(m({ groups: ["Weapon"], kinds: ["Equip/Greatsword"], minLevel: 100 }, HEROIC_110), true);
  assert.equal(m({ groups: ["Weapon"], kinds: ["Equip/Greatsword"], minLevel: 100 }, UNIQUE_86), false);
  assert.equal(m({ groups: ["Armor"] }, HEROIC_110), false);
  assert.equal(m({ items: [SOUL] }, SOUL), true);
  assert.equal(m({ items: [SOUL] }, 534660002), false);
  assert.equal(m({}, UNIQUE_86), false);
  assert.equal(m({ grades: [], items: [], text: "  " }, UNIQUE_86), false);
  // Defaults first, then the custom alerts in order.
  on(api, { unique: { on: true } }, { custom: [{ id: "c1", on: true, name: "Stones", grades: [2, 3], text: "Refining Stone", sound: "gong" }] });
  assert.equal(api.alertFor(ARTISAN_STONE)?.label, "Stones");
  assert.equal(api.alertFor(ULTIMATE_STONE)?.id, "unique");
  assert.match(api.coverage({ grades: [2], text: "Refining Stone" }).some, /Artisan's Refining Stone/);
  assert.equal(api.coverage({ grades: [2], text: "Refining Stone" }).count, 3);
});

test("a fresh drop alerts once per burst, with the best item's sound and a card", async () => {
  const { api, calls, run } = fresh({ on: true, sound: "chime", card: true, presets: { refining: { on: true, sound: "ping" } }, custom: [] });
  await api.loaded;
  const now = Date.now();
  api.drop({ item: ARTISAN_STONE, count: 2, kind: "monsters", source: "Krall", at: now });
  api.drop({ item: UNIQUE_86, count: 1, kind: "monsters", source: "Krall", at: now });
  api.drop({ item: COMMON_SWORD, count: 1, kind: "monsters", source: "Krall", at: now });
  await run();
  assert.deepEqual(calls.sounds, ["chime"], "the Unique's alert (default sound), not the stone's ping");
  assert.equal(calls.opened.length, 1);
  assert.equal(calls.opened[0][0], "drops");
  const rows = JSON.parse(JSON.stringify(calls.sent.at(-1)[1].rows.map((r) => [r.name, r.count, r.grade])));
  assert.deepEqual(rows, [["Enraged Kromede Claymore", 1, 3], ["Artisan's Refining Stone", 2, 2]]);
  assert.equal(calls.stored.dropAlertLog.length, 2);
});

test("old drops (sent again as the window opens), drops off by source, and alerts off, stay quiet", async () => {
  const { api, calls, run } = fresh({ on: true, sound: "chime", card: false, sources: { gathering: false }, presets: {}, custom: [] });
  await api.loaded;
  api.drop({ item: UNIQUE_86, count: 1, kind: "monsters", at: Date.now() - 60_000 });
  api.drop({ item: UNIQUE_86, count: 1, kind: "gathering", at: Date.now() });
  await run();
  assert.deepEqual(calls.sounds, []);
  api.drop({ item: UNIQUE_86, count: 1, kind: "festival", at: Date.now() });
  await run();
  assert.deepEqual(calls.sounds, ["chime"]);
  assert.equal(calls.opened.length, 0, "no card when it's off");
  api.config = { ...api.config, on: false };
  api.drop({ item: HEROIC_110, count: 1, kind: "monsters", at: Date.now() });
  await run();
  assert.deepEqual(calls.sounds, ["chime"]);
});

test("a real drop replaces sample loot and keeps subsequent real drops together", async () => {
  const { api, calls, handlers } = fresh();
  await api.loaded;
  const settled = () => new Promise((r) => setImmediate(r));
  handlers.get("layout")({ editing: true });
  await settled();
  assert.ok(calls.sent.at(-1)[1].rows.length > 0);
  for (const item of [HEROIC_110, UNIQUE_86]) {
    api.drop({ item, count: 1, kind: "monsters", at: Date.now() });
    api.flush();
    await settled();
  }
  handlers.get("layout")({ editing: false });
  assert.equal(calls.closed, 0, "leaving the editor keeps the live card");
  assert.equal(calls.sent.at(-2)[1].rows.length, 1);
  assert.equal(calls.sent.at(-1)[1].rows.length, 2);
  assert.equal(calls.stored.dropAlertLog.length, 2);
});

test("an alert with No sound shows its card in silence", async () => {
  const { api, calls, run } = fresh({ on: true, sound: "chime", card: true, presets: { unique: { on: true, sound: "off" } }, custom: [] });
  await api.loaded;
  api.drop({ item: UNIQUE_86, count: 1, kind: "monsters", at: Date.now() });
  await run();
  assert.deepEqual(calls.sounds, []);
  assert.equal(calls.opened.length, 1);
});

// The Drops tab tells the alerts each drop it counts: yours only, gathering's
// extras, and an event's rewards with its cards.
test("collection-ui.js passes on your drops, gathering and rewards", () => {
  const ui = read("collection-ui.js");
  const logic = ui.slice(ui.indexOf("  const DROPS_KEY = "), ui.indexOf("  const pct = (x) =>"));
  const seen = [];
  const context = vm.createContext({ setInterval: () => 0, Date, seen });
  vm.runInContext(`
const DAY_MS = 86400000;
const dayOf = (ms) => Math.floor(ms / DAY_MS) * DAY_MS;
const words = (w) => w;
const DROP_ITEMS = {}, UNIQUE_ITEMS = {}, MOB_NAMES = { 7: "Krall" }, MOB_LISTS = {}, DROP_LISTS = {};
const characterKey = () => "me"; const me = () => "me";
const cprefs = { dropPeriod: "all" };
const renderDrops = () => {};
const ready = Promise.resolve();
const a2 = { on: () => {}, storage: { set: async () => {} } };
const t = (k) => k;
const num = (n) => String(n);
globalThis.ledgerAlerts = { drop: (e) => seen.push([e.item, e.count, e.kind, e.source]) };
${logic}
globalThis.api = { noteLoot };`, context);
  const T = Date.UTC(2027, 0, 2, 9);
  const { noteLoot } = context.api;
  noteLoot({ kind: "drops", at: T, drops: [
    { item: 1, count: 2, owner: "you", mob: 7 },
    { item: 2, count: 1, owner: "party", mob: 7 },
    { item: 3, count: 1, owner: "you" },
  ] });
  noteLoot({ kind: "gather", at: T, gather: { type: "done", status: 0, item: 10, count: 3, bonus: 0, extraItem: 533700110, extraCount: 1 } });
  noteLoot({ kind: "gather", at: T, gather: { type: "done", status: 2, item: 11, count: 0, bonus: 0, extraItem: 0 } });
  const place = { map: 0, dungeon: 0, content: 500031, contentState: 3 };
  noteLoot({ kind: "items", at: T, items: [{ item: 20, gained: 5 }], atPlace: place }); // before the cards
  noteLoot({ kind: "cards", at: T + 10, cards: [], atPlace: place });
  noteLoot({ kind: "items", at: T + 100, items: [{ item: 21, gained: 5 }, { item: 22, gained: 0 }], atPlace: place });
  assert.deepEqual(JSON.parse(JSON.stringify(seen)), [
    [1, 2, "monsters", "Krall"],
    [3, 1, "monsters", ""],
    [10, 3, "gathering", "gathering"],
    [533700110, 1, "gathering", "#10"],
    [21, 5, "invasion", "invasion"],
  ]);
});
