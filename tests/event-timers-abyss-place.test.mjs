import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// The Abyss's bosses and events show their place where a teleport number
// goes: the shipped abyssPlace, out of plugin.js, on the shipped schedule.
const source = readFileSync(new URL("../plugins/event-timers/plugin.js", import.meta.url), "utf8");
const start = source.indexOf("const ABYSS_MAPS");
const end = source.indexOf("\n};\n", source.indexOf("const abyssPlace")) + 4;
assert.ok(start > 0 && end > start, "the code is where the test expects it");
const schedule = readFileSync(new URL("../plugins/event-timers/schedule.js", import.meta.url), "utf8");
const EVENTS = JSON.parse(schedule.match(/const EVENTS = (\[[\s\S]*?\]);\n/)[1]);
const where = (id) => EVENTS.find((e) => e.id === id).where[0];

function page(language) {
  const FIELD_BOSSES = {
    2003: { where: where("boss-nahma") },
    2201: { where: where("boss-nahma-22") },
    101001: { where: "String_STR_Map_World_L_A_body" },
  };
  const context = vm.createContext({ language, EVENTS, FIELD_BOSSES });
  vm.runInContext(`${source.slice(start, end)}; globalThis.place = abyssPlace;`, context);
  return context.place;
}

test("Lower and Middle Reshanta's bosses, the siege on both, and the battle royale", () => {
  const place = page("en");
  assert.equal(place("field:2003"), "Low");
  assert.equal(place("field:2201"), "Mid");
  assert.equal(place("artifact"), "Low/Mid");
  assert.equal(place("outland"), "BR");
});

test("nothing for a world boss or a field event", () => {
  const place = page("en");
  assert.equal(place("field:101001"), "");
  assert.equal(place("invasion-elyos"), "");
  assert.equal(place("rift"), "");
});

test("in the player's language, English where it has none", () => {
  assert.equal(page("ko")("field:2201"), "중층");
  assert.equal(page("zh-Hans")("field:2003"), "下层");
  assert.equal(page("xx")("field:2003"), "Low");
});
