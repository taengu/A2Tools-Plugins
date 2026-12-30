import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const context = vm.createContext({ TextEncoder });
for (const file of ["farming.js", "farm-text.js", "pet-progress.js"]) {
  const script = new URL(`../plugins/pet-souls/${file}`, import.meta.url);
  vm.runInContext(readFileSync(script, "utf8"), context);
}
const {
  boundedFarmSize, farmViewport, farmSizeKey, FARM_SIZE_LIMITS, farmingDisplay,
  showCompletedPets, showFarmLevel, orderedFarmPets, farmMessages, farmMessageReader,
  farmMessageSender, throttleFarmUsage, farmText, farmSearchText, FARM_UI, LAYOUT_NAMES,
  farmFilterPreferences, toggleFarmChoice, farmDimensionKey,
} = vm.runInContext(`({
  boundedFarmSize, farmViewport, farmSizeKey, FARM_SIZE_LIMITS, farmingDisplay,
  showCompletedPets, showFarmLevel, orderedFarmPets, farmMessages, farmMessageReader,
  farmMessageSender, throttleFarmUsage, farmText, farmSearchText, FARM_UI, LAYOUT_NAMES,
  farmFilterPreferences, toggleFarmChoice, farmDimensionKey,
})`, context);

test("a live soul gain leaves a manually opened Ledger Farming view alone", () => {
  const live = { farmed: true, live: true, manualFarm: false, widget: true, popup: true };
  assert.equal(farmingDisplay(live), "widget");
  assert.equal(farmingDisplay({ ...live, manualFarm: true }), null);
  assert.equal(farmingDisplay({ ...live, widget: false }), "popup");
  assert.equal(farmingDisplay({ ...live, live: false }), null);
  assert.equal(farmingDisplay({ ...live, farmed: false }), null);
  assert.equal(farmingDisplay({ ...live, widget: false, popup: false }), null);
});

test("completed pets follow the hide-max preference and explicit level selection", () => {
  assert.equal(showCompletedPets(true, ["3"], 3), true);
  assert.equal(showFarmLevel(3, true, [], 3), false);
  assert.equal(showFarmLevel(3, true, ["3"], 3), true);
  assert.equal(showFarmLevel(3, false, [], 3), true);
  assert.equal(showFarmLevel(3, false, ["2"], 3), false);
  assert.equal(showFarmLevel(2, true, ["3"], 3), false);
});

test("active pets keep their order ahead of a separately sorted, deduplicated list", () => {
  const active = [{ id: "5", left: 50 }, { id: "3", left: 3 }];
  const listed = [{ id: "5", left: 50 }, { id: "4", left: 11 }, { id: "2", left: 11 }, { id: "1", left: 0 }];
  assert.deepEqual(Array.from(orderedFarmPets(active, listed, false), ({ id }) => id), ["5", "3", "1", "2", "4"]);
  assert.deepEqual(Array.from(orderedFarmPets(active, listed, true), ({ id }) => id), ["5", "3", "2", "4", "1"]);
});

test("preset widths and custom bounds are stable when the screen clamps height", () => {
  assert.equal(farmSizeKey("unknown"), "normal");
  assert.equal(farmSizeKey("custom"), "custom");
  const { width, height } = FARM_SIZE_LIMITS;
  assert.equal(boundedFarmSize(34, width, width.fallback), 240);
  assert.equal(boundedFarmSize(900, height, height.fallback), 640);
  assert.equal(boundedFarmSize(NaN, height, height.fallback), 300);
  const custom = { width: 345, height: 640 };
  const viewport = (choice, screen = 1048, filters = null) => ({ ...farmViewport(choice, custom, 25, false, filters, screen) });
  assert.deepEqual(viewport("compact"), { width: 260, height: 195 });
  assert.deepEqual(viewport("normal"), { width: 310, height: 351 });
  assert.deepEqual(viewport("large"), { width: 420, height: 611 });
  assert.deepEqual(viewport("custom", 450), { width: 345, height: 450 });
  assert.deepEqual(viewport("custom"), custom);
  assert.deepEqual(viewport("compact", 400, { height: 300, limit: 500 }), { width: 260, height: 400 });
});

test("oversized multilingual snapshots retain every row and source under the Meter limit", () => {
  const snapshot = {
    rows: Array.from({ length: 700 }, (_, id) => ({ id, name: "ペット🐾".repeat(12) })),
    source: { pet: "17", markup: '<div title="情報🐾">\n</div>'.repeat(5500) },
  };
  const reader = farmMessageReader();
  const frames = Array.from(farmMessages(JSON.stringify(snapshot)));
  assert.ok(frames.length > 1);
  for (const frame of frames.slice(0, -1)) {
    assert.ok(Buffer.byteLength(JSON.stringify(frame)) <= 64 * 1024);
    assert.equal(reader(frame), undefined);
  }
  assert.ok(Buffer.byteLength(JSON.stringify(frames.at(-1))) <= 64 * 1024);
  assert.equal(JSON.stringify(reader(frames.at(-1))), JSON.stringify(snapshot));
  assert.equal(reader(frames.at(-1)), undefined);
});

test("message deduplication coalesces pending updates and allows a fresh widget to resync", async () => {
  const seen = [];
  let release;
  const first = new Promise((resolve) => { release = resolve; });
  const sender = farmMessageSender(async (message) => {
    seen.push(message.value);
    if (seen.length === 1) await first;
  });
  const sending = sender.push({ value: 1 });
  await Promise.resolve();
  sender.push({ value: 2 });
  sender.reset();
  sender.push({ value: 3 });
  release();
  await sending;
  await sender.push({ value: 3 });
  assert.deepEqual(seen, [1, 3]);
  sender.reset();
  await sender.push({ value: 3 });
  assert.deepEqual(seen, [1, 3, 3]);
});

test("usage notifications are limited to one per second", () => {
  let calls = 0;
  const used = throttleFarmUsage(() => calls++);
  for (const at of [0, 1, 999, 1000, 1001, 2000]) used(at);
  assert.equal(calls, 3);
});

test("widget search normalizes localized names and user input", () => {
  assert.equal(farmSearchText("  ÉLAN  ", "fr"), farmSearchText("E\u0301lan", "fr"));
  assert.ok(farmSearchText("シルバーウルフ", "ja").includes(farmSearchText(" ｳﾙﾌ ", "ja")));
  assert.equal(farmSearchText("  ", "en"), "");
  for (const language of Object.keys(FARM_UI)) {
    assert.ok(farmText(language).search, language);
    assert.ok(farmText(language).clearSearch, language);
  }
});

test("widget filters inherit existing values once and reset independently", () => {
  const ledger = { genus: ["fera"], level: ["3"], hiddenRegions: ["dungeon"], regionsPicked: true, hideMax: false, chestOnly: true };
  const widget = farmFilterPreferences({ ...ledger, descending: true });
  assert.equal(widget.hideMax, false);
  assert.equal(widget.chestOnly, true);
  assert.equal(widget.descending, true);
  assert.deepEqual(Array.from(widget.level), ["3"]);
  widget.genus = toggleFarmChoice(widget.genus, "natura");
  ledger.hiddenRegions.push("other");
  assert.deepEqual(ledger.genus, ["fera"]);
  assert.deepEqual(Array.from(widget.hiddenRegions), ["dungeon"]);
  assert.deepEqual(Array.from(toggleFarmChoice(widget.genus, "")), []);
  assert.equal(farmFilterPreferences().hideMax, true);
  assert.equal(farmFilterPreferences().descending, false);
});

test("dimension keypad replaces a saved value and supports bounded digit entry", () => {
  assert.equal(farmDimensionKey("310", "3", true, 3), "3");
  assert.equal(farmDimensionKey("3", "4", false, 3), "34");
  assert.equal(farmDimensionKey("34", "5", false, 3), "345");
  assert.equal(farmDimensionKey("345", "6", false, 3), "345");
  assert.equal(farmDimensionKey("345", "backspace", false, 3), "34");
});

test("all Meter languages define every farming label and layout keys retain their original order", () => {
  assert.equal(Object.keys(FARM_UI).length, 10);
  for (const language of Object.keys(FARM_UI)) {
    const labels = farmText(language);
    assert.ok(Object.values(labels).every(Boolean), language);
    assert.equal(FARM_UI[language].split("|").length, Object.keys(labels).length, language);
  }
  assert.deepEqual(Object.entries(LAYOUT_NAMES), [
    ["cards", "Cards"], ["filled", "Filled cards"], ["rows", "Rows"], ["classic", "Classic"],
  ]);
});
