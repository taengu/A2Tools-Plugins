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

test("unchecked skills consume ready alerts and keep their sound and voice choices", () => {
  let now = 10_000;
  const sounds = [], voices = [];
  const skill = { show: true, sound: "bell", voice: true };
  const cd = new Map([[1, { end: 11_000 }]]);
  const ctx = vm.createContext({
    Date: { now: () => now }, live: { cd, buffs: new Map() }, prefs: { lead: 3 },
    mine: { skills: { 1: skill }, buffs: {} }, probe: { on: false }, SKILLS: new Map(),
    ding: (name) => sounds.push(name), speak: (name) => voices.push(name), skillName: () => "Skill",
    checkAway() {}, changed() {}, setInterval() {},
  });
  vm.runInContext(alerts, ctx);
  const tick = () => vm.runInContext("checkAlerts()", ctx);
  tick();
  skill.show = false;
  now = 11_000;
  tick();
  cd.set(1, { end: 12_000 });
  now = 12_000;
  tick();
  assert.deepEqual(skill, { show: false, sound: "bell", voice: true });
  skill.show = true;
  tick();
  assert.deepEqual(sounds, []);
  assert.deepEqual(voices, []);
  cd.set(1, { end: 13_000 });
  now = 13_000;
  tick();
  assert.deepEqual(sounds, ["bell"]);
  assert.deepEqual(voices, ["Skill"]);
});

test("re-enabling before the alert check consumes the ready alert from while unchecked", () => {
  let now = 10_000;
  const sounds = [], voices = [];
  const skills = { 1: { show: false, sound: "bell", voice: true } };
  const cd = new Map([[1, { end: 11_000 }]]);
  const ctx = vm.createContext({
    Date: { now: () => now }, live: { cd, buffs: new Map() }, prefs: { lead: 3 },
    g: 1, mine: { skills, buffs: {} }, probe: { on: false }, SKILLS: new Map(),
    ding: (name) => sounds.push(name), speak: (name) => voices.push(name), skillName: () => "Skill",
    saveMine() {}, syncPreset() {}, placeWidgets() {}, checkAway() {}, changed() {}, setInterval() {},
  });
  const start = source.indexOf("const set = (key, value) =>", source.indexOf("function renderSkills()"));
  const set = source.slice(start, source.indexOf("return row(", start));
  vm.runInContext(`${alerts}\n${set}`, ctx);
  now = 11_100;
  vm.runInContext('set("show", true); checkAlerts();', ctx);
  assert.deepEqual({ ...skills[1] }, { show: true, sound: "bell", voice: true });
  assert.deepEqual(sounds, []);
  assert.deepEqual(voices, []);
  cd.set(1, { end: 12_000 });
  now = 12_000;
  vm.runInContext("checkAlerts()", ctx);
  assert.deepEqual(sounds, ["bell"]);
  assert.deepEqual(voices, ["Skill"]);
});

test("unchecked buffs alert only through a visible own-skill icon", () => {
  let now = 10_000;
  const sounds = [], voices = [];
  const buffs = new Map();
  const prefs = { lead: 3, ownBuffs: true, barOnly: true };
  const skills = { 1: { show: true } };
  const skillBar = new Set([1]);
  const ctx = vm.createContext({
    Date: { now: () => now }, live: { cd: new Map(), buffs }, prefs, skillBar,
    mine: { skills, buffs: {
      2: { show: false, sound: "chime", voice: true },
      3: { show: false, skill: 1, sound: "bell", voice: true },
    } },
    DATA: {}, SKILLS: new Map(), buffName: (id) => id,
    ding: (name) => sounds.push(name), speak: (name) => voices.push(name),
    checkAway() {}, setInterval() {},
  });
  const skillShown = source.slice(source.indexOf("const skillShown ="), source.indexOf("function takeCdr("));
  const buffOnSkill = source.slice(source.indexOf("const buffOnSkill ="), source.indexOf("function slots()"));
  vm.runInContext(`${skillShown}\n${buffOnSkill}\n${alerts}`, ctx);
  const tick = () => vm.runInContext("checkAlerts()", ctx);
  const refresh = () => {
    buffs.set(2, { a: 2, start: now - 4000, end: now + 2000 });
    buffs.set(3, { a: 3, skill: 1, start: now - 4000, end: now + 2000 });
  };
  refresh();
  tick();
  prefs.ownBuffs = false;
  now += 5000;
  refresh();
  tick();
  prefs.ownBuffs = true;
  tick();
  skills[1].show = false;
  now += 5000;
  refresh();
  tick();
  skills[1].show = true;
  skillBar.clear();
  now += 5000;
  refresh();
  tick();
  assert.deepEqual(sounds, ["bell"]);
  assert.deepEqual(voices, [3]);
});
