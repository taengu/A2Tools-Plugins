import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// A passive's proc with a cooldown of its own: Blood Absorption's heal at 50%
// HP (Gladiator, 11730008, 60 s) comes only as your own 02 38 cast, never as
// an 01 38 or in a cooldown list (Hirai, 2026-12-16).
const source = (name) => readFileSync(new URL(`../plugins/cooldowns/${name}`, import.meta.url), "utf8");

function engine() {
  const context = vm.createContext({
    window: {}, UI: { en: {} }, TextEncoder,
    Date: class extends Date { static now() { return 1000; } },
    document: { querySelector: () => ({}) },
    setTimeout: () => 1, clearTimeout() {}, setInterval() {},
  });
  vm.runInContext(`${source("skills.js")}\n${source("plugin.js").split("// ---- The page")[0]}
    function renderSkills() {}
    globalThis.api = { onSkill, onCast, onCooldowns, cooldownOf, mine, live, LISTED };`, context);
  return context.api;
}

const PASSIVE = 11730000;
const HEAL = 11730008; // the 41% HP heal at 50% HP, 60 s
const ON_HIT = 11730007; // the heal on every hit, 1 s
const ACTIVE = 11120000; // the active skill of the same name, 40 s

test("the proc's cast starts the passive's 60 s cooldown", () => {
  const p = engine();
  p.onCast({ caster: 4812, skill: HEAL }, 10_000);
  assert.equal(p.mine.cls, "11");
  assert.deepEqual({ ...p.live.cd.get(PASSIVE) }, { start: 10_000, end: 70_000 });
});

test("the passive's other procs start nothing", () => {
  const p = engine();
  p.onCast({ caster: 4812, skill: ON_HIT }, 10_000);
  assert.equal(p.live.cd.size, 0);
  // Not from an 01 38 either.
  p.onSkill({ skill: ON_HIT }, 11_000);
  assert.equal(p.live.cd.get(PASSIVE), undefined);
});

test("since the 2026-12-16 patch (no 01 38 for your skills) your cast is the use; its triggered parts are not", () => {
  const p = engine();
  // A triggered part of the skill (last digit not 0): nothing.
  p.onCast({ caster: 4812, skill: ACTIVE + 7 }, 10_000);
  assert.equal(p.live.cd.size, 0);
  // The skill with its specialisations: its cooldown starts.
  p.onCast({ caster: 4812, skill: ACTIVE + 10 }, 10_000);
  assert.ok(p.live.cd.get(ACTIVE)?.end > 10_000);
  // The same use reported again (an 01 38 as well) counts once.
  const end = p.live.cd.get(ACTIVE).end;
  p.onCast({ caster: 4812, skill: ACTIVE + 10 }, 10_100);
  assert.equal(p.live.cd.get(ACTIVE).end, end);
});

test("cooldown reduction leaves the proc's time alone", () => {
  const p = engine();
  p.mine.cdr = 10;
  assert.equal(p.cooldownOf(PASSIVE), 60_000);
  assert.equal(p.cooldownOf(ACTIVE), 36_000);
});

test("the passive is listed beside the active skill of its name", () => {
  const p = engine();
  const gl = p.LISTED["11"].map((s) => s.g);
  assert.ok(gl.includes(PASSIVE));
  assert.ok(gl.includes(ACTIVE));
});

test("your own casts are decoded", () => {
  const manifest = JSON.parse(source("manifest.json"));
  const cast = manifest.decoders.find((d) => d.name === "skill-cast");
  assert.equal(cast.opcode, "02 38");
  assert.equal(cast.self, "caster");
  assert.deepEqual(cast.fields.map((f) => f.name || f.type), ["caster", "skip:1", "skill"]);
  assert.ok(manifest.permissions.includes("decoder:skill-cast"));
  assert.match(source("plugin.js"), /a2\.on\("decoded:skill-cast"/);
});
