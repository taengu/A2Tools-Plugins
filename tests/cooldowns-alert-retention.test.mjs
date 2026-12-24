import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../plugins/cooldowns/plugin.js", import.meta.url), "utf8");
const alerts = source.slice(source.indexOf("const alerted ="), source.indexOf("// ---- The page"));

test("expired dedupe entries cannot evict an active buff warning", () => {
  let now = 10_000, tick, chimes = 0;
  const buffs = new Map([[2, { a: 2, start: 1000, end: 12_000 }]]);
  const ctx = vm.createContext({ Date: { now: () => now }, live: { cd: new Map(), buffs }, prefs: { lead: 3 },
    mine: { skills: {}, buffs: { 2: { sound: true } } }, checkAway() {}, ding: () => { chimes++; },
    setInterval: (fn) => { tick = fn; },
  });
  vm.runInContext(`${alerts}\nfor (let i=0; i<500; i++) alerted.set("old:" + i, 9000);`, ctx);
  tick();
  tick();
  assert.equal(chimes, 1);
  assert.equal(vm.runInContext("alerted.size", ctx), 1);
  now = 12_001;
  tick();
  assert.equal(vm.runInContext("alerted.size", ctx), 0);
});

test("skill and buff sound choices preserve legacy defaults and global mute", () => {
  const now = 10_000;
  const sounds = [], voices = [];
  const skills = { 1: { sound: true }, 2: { sound: "bell" }, 3: { sound: false, voice: true } };
  const buffs = { 4: { sound: "sonar" }, 5: { sound: true }, 6: {}, 7: { sound: "unknown" }, 8: { sound: "off" } };
  const prefs = { lead: 3, sound: "chime", volume: 100 };
  const ctx = vm.createContext({
    Date: { now: () => now }, prefs, mine: { skills, buffs }, SOUND_ORDER: ["chime", "bell", "sonar"],
    live: {
      cd: new Map(Object.keys(skills).map((id) => [id, { end: now }])),
      buffs: new Map(Object.keys(buffs).map((id) => [id, { a: id, start: 1000, end: now + 2000 }])),
    },
    probe: { on: false }, SKILLS: new Map(), skillName: (id) => id,
    playSound: (name) => sounds.push(name), speak: (name) => voices.push(name),
    checkAway() {}, changed() {}, setInterval() {},
  });
  const ding = source.slice(source.indexOf("const ding ="), source.indexOf(";", source.indexOf("const ding =")) + 1);
  vm.runInContext(`${ding}
${alerts}
checkAlerts();`, ctx);
  assert.deepEqual(sounds, ["chime", "bell", "sonar", "chime"]);
  assert.deepEqual(voices, ["3"]);
  prefs.sound = "off";
  vm.runInContext('ding("bell")', ctx);
  prefs.sound = "chime";
  prefs.volume = 0;
  vm.runInContext('ding("bell")', ctx);
  assert.equal(sounds.length, 4);
});
