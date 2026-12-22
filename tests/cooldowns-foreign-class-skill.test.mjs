import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../plugins/cooldowns/plugin.js", import.meta.url), "utf8");
const cut = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const takeClass = cut("let meterCls = null;", "async function loadCharacter");
const took = cut("function took(g, at)", "\n}\n") + "\n}\n";

function run(meterClass) {
  const ctx = vm.createContext({
    CLASS_IDS: { "권성": "19", "치유성": "17" },
    SKILLS: new Map([[19280000, { cls: "19" }], [17390000, { cls: "17" }]]),
    mine: { cls: null, skills: {} }, prefs: { autoAdd: true }, lastSkillAt: 0, away: false,
    listed: () => true, saveMine() {}, renderSkills() {}, followPreset() {}, syncPreset() {}, checkAway() {},
  });
  vm.runInContext(`${takeClass}\n${took}\nvar takeClassFn = takeClass, tookFn = took;`, ctx);
  ctx.takeClassFn({ class: meterClass });
  ctx.tookFn(19280000, 1000);
  // Taking a Cleric's summon: your client casts Summon Resurrection.
  ctx.tookFn(17390000, 2000);
  return ctx.mine;
}

test("a skill of another class doesn't change the class the meter names", () => {
  const mine = run("권성");
  assert.equal(mine.cls, "19");
  assert.equal(mine.skills[17390000], undefined);
});

test("without the meter's class a cast still sets it", () => {
  const mine = run(null);
  assert.equal(mine.cls, "17");
});
