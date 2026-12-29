import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// The region chips and "Show pets only from chests" (pet-souls/plugin.js).
// 0.8.19 took the pets no monster drops off the list once regions were picked,
// and chest-only pets are exactly those, so ticking the option listed none of
// them (reported 2026-12-29).
const source = readFileSync(new URL("../plugins/pet-souls/plugin.js", import.meta.url), "utf8");
const filters = source.slice(source.indexOf("// A pet no monster drops: its souls come only"), source.indexOf("const genusName"));
const sources = readFileSync(new URL("../plugins/pet-souls/sources.js", import.meta.url), "utf8");

const VERTERON = { region: "Verteron", map: "Verteron" };
const ALTGARD = { region: "Altgard", map: "Altgard" };
const CHEST = { name: "=Pet Soul Chest" };
const context = vm.createContext({});
vm.runInContext(`var prefs = {}; var state = { levels: {}, points: {} };
var PET_SOURCES = {
  1: { drops: [VERTERON], chests: [CHEST] },
  2: { drops: [ALTGARD], chests: [CHEST] },
  3: { drops: [], chests: [CHEST] },
  5: { drops: [], chests: [] },
};
const regionOf = (drop) => drop.region || "";
${filters}
globalThis.api = { inRegions, chestOnly };`, Object.assign(context, { VERTERON, ALTGARD, CHEST }));
const { api } = context;
const shown = (hidden, pinned = []) => ["1", "2", "3", "4", "5"].filter((id) => api.inRegions(id, new Set(hidden), pinned));

test("regions as they start: the other side's maps off, pets in no region stay", () => {
  context.prefs = { regionsPicked: false, chestOnly: true };
  assert.deepEqual(shown(["Verteron"]), ["2", "3", "4", "5"]);
  context.prefs = { regionsPicked: false, chestOnly: false };
  assert.deepEqual(shown(["Verteron"]), ["2", "3", "4", "5"]);
});

test("regions picked: chest-only pets stay while Show pets only from chests is ticked", () => {
  context.prefs = { regionsPicked: true, hiddenRegions: ["Verteron"], chestOnly: true };
  assert.deepEqual(shown(["Verteron"]), ["2", "3"]);
});

test("regions picked, option off: pets in no region leave unless pinned", () => {
  context.prefs = { regionsPicked: true, hiddenRegions: ["Verteron"], chestOnly: false };
  assert.deepEqual(shown(["Verteron"]), ["2"]);
  assert.deepEqual(shown(["Verteron"], ["3", "4"]), ["2", "3", "4"]);
});

test("no region turned off: every pet stays", () => {
  context.prefs = { regionsPicked: true, hiddenRegions: [], chestOnly: false };
  assert.deepEqual(shown([]), ["1", "2", "3", "4", "5"]);
});

test("the game's own sources: every chest-only pet shows with regions picked and the option ticked", () => {
  const real = vm.createContext({});
  vm.runInContext(`var prefs = { regionsPicked: true, chestOnly: true }; var state = { levels: {}, points: {} };
${sources}
const regionOf = (drop) => drop.region || "";
${filters}
const hidden = new Set(Object.values(PET_SOURCES).flatMap((s) => s.drops.map(regionOf)).filter(Boolean));
const ids = Object.keys(PET_SOURCES).filter(chestOnly);
globalThis.result = { ids, kept: ids.filter((id) => inRegions(id, hidden, [])), regions: hidden.size };`, real);
  const { ids, kept, regions } = real.result;
  assert.ok(regions > 1, "sources.js names regions");
  assert.ok(ids.length > 0, "sources.js has chest-only pets");
  assert.deepEqual([...kept], [...ids]);
});
