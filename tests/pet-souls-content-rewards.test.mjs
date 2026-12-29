import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Shugo's Ledger's Drops tab, Dimensional Invasion and Shugo Festival rewards
// (0.8.23). Each content has a few ids, by side and variant, and only 500032
// and 500043 counted, so an Asmodian invasion (510027, reported 2026-12-29)
// and Global's festivals listed nothing. And the game states no end after
// "cleared": the loot picked up in the field afterwards came as the reward.
const ui = readFileSync(new URL("../plugins/pet-souls/collection-ui.js", import.meta.url), "utf8");
const logic = ui.slice(ui.indexOf("  const DROPS_KEY = "), ui.indexOf("  const pct = (x) =>"));
const STONES = 930100001, GEAR = 110260033, HERB = 610670041;

function fresh() {
  const context = vm.createContext({ setInterval: () => 0, Date });
  vm.runInContext(`
const DAY_MS = 86400000;
const dayOf = (ms) => Math.floor(ms / DAY_MS) * DAY_MS;
const words = (w) => w;
const DROP_ITEMS = {}, UNIQUE_ITEMS = {}, MOB_NAMES = {}, MOB_LISTS = {}, DROP_LISTS = {};
const characterKey = () => "me"; const me = () => "me";
const cprefs = { dropPeriod: "all" };
const renderDrops = () => {};
const ready = Promise.resolve();
const a2 = { on: () => {}, storage: { set: async () => {} } };
const t = (k) => k === "inRuns" ? (n, k) => n + "/" + k : k;
const num = (n) => String(n);
${logic}
globalThis.api = { noteLoot, dropRows };`, context);
  return context.api;
}
const T = Date.UTC(2026, 11, 29, 9, 34, 19);
const place = (content, contentState = 3) => ({ map: 0, dungeon: 0, content, contentState });
const cards = (at, content) => ({ kind: "cards", at, cards: [], atPlace: place(content) });
const items = (at, content, list, state = 3) =>
  ({ kind: "items", at, items: list.map(([item, gained]) => ({ item, total: gained, change: "changed", gained })), atPlace: place(content, state) });
const plain = (v) => JSON.parse(JSON.stringify(v));
const rewards = (api) => plain(api.dropRows()).filter((r) => r.kind === "invasion" || r.kind === "festival" || r.kind === "event")
  .map((r) => [r.kind, r.item, r.n, r.detail]).sort((a, b) => a[1] - b[1]);

test("every invasion and festival seen counts its rewards, the Asmodians' too", () => {
  const api = fresh();
  for (const [i, content] of [500031, 500032, 500033, 510026, 510027, 500042, 500052, 510047].entries()) {
    const at = T + i * 3_600_000;
    api.noteLoot(cards(at, content));
    api.noteLoot(items(at + 90, content, [[STONES, 5]]));
  }
  // A row per content, each a run with its 5 stones.
  const kinds = rewards(api).map(([kind, item, n, detail]) => `${kind} ${item === STONES} ${n} ${detail}`).sort();
  assert.deepEqual(kinds, [
    "festival true 5 1/1", "festival true 5 1/1", "festival true 5 1/1",
    "invasion true 5 1/1", "invasion true 5 1/1", "invasion true 5 1/1", "invasion true 5 1/1", "invasion true 5 1/1",
  ]);
});

test("only the items that come with the cards are the reward, not the field's loot after", () => {
  const api = fresh();
  api.noteLoot(items(T - 30_000, 510027, [[HERB, 1]], 2)); // during the run
  api.noteLoot(cards(T, 510027));
  api.noteLoot(items(T + 90, 510027, [[STONES, 5], [GEAR, 1]]));
  api.noteLoot(items(T + 140, 510027, [[GEAR, 0]])); // the gear named again
  api.noteLoot(items(T + 34_000, 510027, [[HERB, 1]])); // picked up in the field, still "cleared"
  api.noteLoot(items(T + 600_000, 510027, [[HERB, 2]]));
  assert.deepEqual(rewards(api), [["invasion", GEAR, 1, "1/1"], ["invasion", STONES, 5, "1/1"]].sort((a, b) => a[1] - b[1]));
});

test("no cards, no reward: a content the Ledger doesn't know, or items before its cards", () => {
  const api = fresh();
  api.noteLoot(cards(T, 600033)); // a dungeon
  api.noteLoot(items(T + 90, 600033, [[STONES, 5]]));
  api.noteLoot(items(T + 3_600_000, 500031, [[STONES, 5]])); // cards never seen
  api.noteLoot(cards(T + 7_200_000, 500031));
  api.noteLoot(items(T + 7_200_000 - 50, 500031, [[STONES, 5]])); // before them
  assert.deepEqual(rewards(api), []);
});
