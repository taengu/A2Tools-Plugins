import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Boss Callouts 0.2.16: the stagger card. Aqua, "Boss staggered", from the
// moment the boss is staggered (its Stagger buff, or the meter's gauge
// broken) until it ends; optionally "Stagger soon" as the targeted boss's
// gauge nears empty, hidden while the gauge is locked.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const plugin = path.join(root, "plugins", "boss-telegraph");
const source = (name) => fs.readFileSync(path.join(plugin, name), "utf8");
const context = vm.createContext({ window: {} });
for (const name of ["bosses.js", "actions.js"]) vm.runInContext(source(name), context);
const DATA = context.window.BOSS_CALLOUTS;
const ACTIONS = context.window.BOSS_ACTIONS;
const STAGGER = 10000002;
const kromedeCast = DATA.calls.find((c) => c.b === "kromede-s-desire" && c.t === "cast");

function harness(prefs = {}, lang = "en") {
  let now = 100_000;
  const spoken = [];
  const sandbox = vm.createContext({ window: {}, setTimeout: () => 0 });
  vm.runInContext(source("logic.js"), sandbox);
  const engine = sandbox.window.BossLogic.create(DATA, {
    now: () => now, prefs: () => prefs, lang: () => lang, actions: ACTIONS,
    say: (text, priority) => spoken.push({ text, priority }), beep() {}, show() {},
  });
  let sampleAt = 0;
  return {
    engine, prefs, spoken, now: () => now,
    advance(ms) {
      now += ms;
      engine.tick();
    },
    said: () => spoken.map((s) => s.text),
    // Copied out of the logic's realm, so deepEqual compares values.
    cards: () => JSON.parse(JSON.stringify(engine.items().map((x) => [x.kind, x.text]))),
    // Kromede's Desire, known as such once it casts one of its skills.
    kromede(entity = 1) {
      engine.cast({ caster: entity, skill: kromedeCast.id }, now);
      spoken.length = 0;
      engine.clear(now, { keepBosses: true });
      now += 10;
    },
    buff(entity, instance, length = 8000) {
      engine.added({ entity, abnormal: STAGGER, instance, length }, now);
    },
    gauge(fields) {
      now += 50;
      sampleAt = now;
      engine.encounterBoss({ encounterId: 7, entityId: 3, npcCode: 2300371, currentHp: 1000, staggerBroken: false, ...fields, at: sampleAt });
    },
  };
}

test("a staggered boss shows the aqua stagger card and says Boss staggered until the buff ends, not Watch the boss", () => {
  assert.ok(kromedeCast, "a Kromede's Desire cast to know the boss by");
  const h = harness();
  h.kromede();
  h.buff(1, 5, 8000);
  assert.deepEqual(h.spoken, [{ text: "Boss staggered", priority: "high" }]);
  assert.deepEqual(h.cards(), [["stagger", "Boss staggered"]]);
  assert.equal(h.engine.items()[0].end, h.now() + 8000, "the buff's length is its countdown");
  assert.ok(!h.said().includes(ACTIONS.watch.en));
  h.advance(3000);
  h.engine.removed({ entity: 1, instance: 5 }, h.now());
  assert.deepEqual(h.cards(), []);
  // Ended by its length when its removal isn't heard.
  h.advance(2000);
  h.buff(1, 6, 4000);
  h.advance(4001);
  assert.deepEqual(h.cards(), []);
});

test("a Stagger buff on anything but a known boss (a player) alerts nothing", () => {
  const h = harness();
  h.buff(99, 5);
  assert.deepEqual(h.spoken, []);
  assert.deepEqual(h.cards(), []);
});

test("with stagger alerts off nothing shows, and the buff still says no Watch the boss", () => {
  const h = harness({ stagger: false, staggerSoon: 20 });
  h.kromede();
  h.buff(1, 5);
  h.gauge({ staggerPercent: 90 });
  h.gauge({ staggerPercent: 100, staggerBroken: true });
  assert.deepEqual(h.spoken, []);
  assert.deepEqual(h.cards(), []);
});

test("the gauge breaking brings the card until it refills; the buff and the gauge make one card", () => {
  const h = harness();
  h.gauge({ staggerPercent: 50 });
  assert.deepEqual(h.cards(), []);
  h.gauge({ staggerPercent: 100, staggerBroken: true });
  assert.deepEqual(h.cards(), [["stagger", "Boss staggered"]]);
  assert.equal(h.engine.items()[0].end, 0, "no length known from the gauge");
  // The buff on the same boss: still one card and one voice, with its countdown.
  h.buff(3, 9, 6000);
  assert.equal(h.engine.items().length, 1);
  assert.equal(h.engine.items()[0].end, h.now() + 6000);
  assert.deepEqual(h.said(), ["Boss staggered"]);
  h.engine.removed({ entity: 3, instance: 9 }, h.now());
  h.gauge({ staggerPercent: 0, staggerBroken: false });
  assert.deepEqual(h.cards(), []);

  const g = harness();
  g.gauge({ staggerPercent: 100, staggerBroken: true });
  g.gauge({ staggerPercent: 0, staggerBroken: false });
  assert.deepEqual(g.cards(), [], "refilled: over");
});

test("stagger soon: at the share left, said once a gauge, hidden while locked and back after", () => {
  const h = harness({ staggerSoon: 20 });
  h.gauge({ staggerPercent: 70 });
  assert.deepEqual(h.cards(), [], "30% left");
  h.gauge({ staggerPercent: 81 });
  assert.deepEqual(h.cards(), [["stagger", "Stagger soon"]]);
  h.gauge({ staggerPercent: 86 });
  assert.equal(h.engine.items().length, 1);
  assert.deepEqual(h.said(), ["Stagger soon"]);
  // Locked (the boss can't be staggered in this phase): hidden, then back, not said again.
  h.gauge({ staggerPercent: 86, staggerLocked: true });
  assert.deepEqual(h.cards(), []);
  h.gauge({ staggerPercent: 87, staggerLocked: false });
  assert.deepEqual(h.cards(), [["stagger", "Stagger soon"]]);
  assert.deepEqual(h.said(), ["Stagger soon"]);
  // The break: the stagger card takes its place; refilled, the next gauge warns again.
  h.gauge({ staggerPercent: 100, staggerBroken: true });
  assert.deepEqual(h.cards(), [["stagger", "Boss staggered"]]);
  h.gauge({ staggerPercent: 0, staggerBroken: false });
  h.gauge({ staggerPercent: 90 });
  assert.deepEqual(h.said(), ["Stagger soon", "Boss staggered", "Stagger soon"]);
  // Another boss targeted: its own gauge.
  h.engine.encounterBoss(null);
  assert.deepEqual(h.cards(), []);
});

test("each share the player can pick, and off", () => {
  for (const share of [25, 20, 15, 10]) {
    const h = harness({ staggerSoon: share });
    h.gauge({ staggerPercent: 100 - share - 1 });
    assert.deepEqual(h.cards(), [], `${share}: not yet`);
    h.gauge({ staggerPercent: 100 - share });
    assert.deepEqual(h.cards(), [["stagger", "Stagger soon"]], `${share}: at it`);
  }
  const off = harness({ staggerSoon: 0 });
  off.gauge({ staggerPercent: 95 });
  assert.deepEqual(off.cards(), []);
});

test("the stagger card stays on top while other calls come, and turning alerts off takes it down", () => {
  const h = harness({ staggerSoon: 25 });
  h.kromede();
  h.buff(1, 5, 20000);
  for (const c of DATA.calls.filter((x) => x.t === "cast" && !x.bind && !x.npcCodes).slice(0, 3)) {
    h.advance(1500);
    h.engine.cast({ caster: 50, skill: c.id }, h.now());
  }
  assert.equal(h.engine.items()[0].kind, "stagger");
  h.prefs.stagger = false;
  h.engine.restagger();
  assert.ok(!h.engine.items().some((x) => x.kind === "stagger"));
});

test("the stagger words come in the player's language", () => {
  const h = harness({ staggerSoon: 15 }, "ko");
  h.gauge({ staggerPercent: 90 });
  h.gauge({ staggerPercent: 100, staggerBroken: true });
  assert.deepEqual(h.said(), [ACTIONS.stagger.soon.ko, ACTIONS.stagger.staggered.ko]);
  for (const k of ["staggered", "soon"]) {
    assert.equal(Object.keys(ACTIONS.stagger[k]).length, 10);
  }
});

// Kromede's Desire's fire wall (captures 2027-01-01, six kills, two locks
// each): the boss puts GroggyPause 568 on itself for 19 s and its gauge takes
// nothing meanwhile (status 03). The soon card hides until it's lifted, on
// any meter (the buff comes through the plugin's own decoders).
test("a stagger-paused boss (Kromede's fire wall, 568) hides Stagger soon until the pause ends", () => {
  const h = harness({ staggerSoon: 25 });
  h.gauge({ staggerPercent: 80 });
  assert.deepEqual(h.cards(), [["stagger", "Stagger soon"]]);
  h.engine.added({ entity: 3, abnormal: 568, instance: 40, length: 19000 }, h.now());
  assert.deepEqual(h.cards(), [], "paused: hidden");
  h.gauge({ staggerPercent: 80 });
  assert.deepEqual(h.cards(), [], "still paused");
  h.advance(5000);
  h.engine.removed({ entity: 3, instance: 40 }, h.now());
  assert.deepEqual(h.cards(), [["stagger", "Stagger soon"]], "lifted: back");
  assert.deepEqual(h.said(), ["Stagger soon"], "not said again");
  // Its length ends it when the removal isn't heard.
  h.engine.added({ entity: 3, abnormal: 568, instance: 41, length: 19000 }, h.now());
  assert.deepEqual(h.cards(), []);
  h.advance(19001);
  assert.deepEqual(h.cards(), [["stagger", "Stagger soon"]]);
  // A pause on anything else (a player) changes nothing.
  h.engine.added({ entity: 77, abnormal: 568, instance: 42, length: 19000 }, h.now());
  assert.deepEqual(h.cards(), [["stagger", "Stagger soon"]]);
});
