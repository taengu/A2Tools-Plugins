// Pinned buffs, the way and number of the buffs under the HP bars, and rows
// that share a buff's name (Cooldowns 0.3.3).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = (name) => readFileSync(new URL(`../plugins/cooldowns/${name}`, import.meta.url), "utf8");

function engine({ prefs = {}, now = 1000 } = {}) {
  const clock = { now };
  const opened = new Map();
  const sent = [];
  const context = vm.createContext({
    window: {}, UI: { en: { cc: {} } }, TextEncoder, clock,
    Date: class extends Date { static now() { return clock.now; } },
    document: { querySelector: () => ({}) },
    setTimeout: () => 1, clearTimeout() {}, setInterval() {},
    a2: {
      storage: { async set() {} },
      widgets: {
        async open(name, size) { opened.set(name, size); },
        async close(name) { opened.delete(name); },
        async send(name, data) { sent.push([name, data]); },
      },
    },
  });
  vm.runInContext(`${source("skills.js")}\n${source("selfbuffs.js")}\n${source("controls.js")}\n${source("plugin.js").split("// ---- The page")[0]}
    function renderSkills() {}
    function renderBuffs() {}
    var tab = "skills";
    prefs = { ...prefs, ...${JSON.stringify(prefs)} };
    gameOpen = true;
    globalThis.api = {
      vitalsSize, vitalsBuffBox, pinnedBuffs, pinRoom, pinData, sameNames, buffNote, placeWidgets, onBuffAdded, onWidgetHello, send,
      get mine() { return mine; }, set mine(v) { mine = v; },
      get prefs() { return prefs; }, set prefs(v) { prefs = v; },
      openNow,
    };`, context);
  return { api: context.api, clock, opened, sent };
}

test("the buffs under the HP bars keep room for as many as show at once, a row or a column", () => {
  const { api } = engine({ prefs: { vitals: true, vitalsWidth: 220, vitalsBuffs: true } });
  const row = api.vitalsBuffBox(220);
  assert.equal(row.per, 8, "24 px icons with 3 between: 8 in 220 px");
  assert.equal(row.lines, 2, "12 (the default, as before 0.3.3) take two lines");
  api.prefs = { ...api.prefs, vitalsBuffsMax: 8 };
  assert.equal(api.vitalsBuffBox(220).lines, 1);
  const one = api.vitalsSize().height;
  api.prefs = { ...api.prefs, vitalsBuffsDir: "down", vitalsBuffsMax: 4 };
  const col = api.vitalsBuffBox(220);
  assert.equal(col.per, 1);
  assert.equal(col.height, 4 * 30 + 3 * 3);
  assert.equal(api.vitalsSize().height - one, col.height - 30);
  api.prefs = { ...api.prefs, vitalsBuffsDir: "sideways", vitalsBuffsMax: 99 };
  const bad = api.vitalsBuffBox(220);
  assert.equal(bad.per, 8, "an unknown way is a row from the left");
  assert.equal(bad.lines, Math.ceil(30 / 8), "at most 30");
});

test("a pinned buff opens a widget of its own and shows its time and stacks", async () => {
  const { api, opened, sent } = engine({ prefs: { show: true, ccShow: false, bars: [{ id: "bar", size: "42", perLine: 10 }] } });
  const a = 112500001; // Zikel's Blessing
  api.mine = { ...api.mine, buffs: { [a]: { show: false, pin: true, added: 1 } } };
  await api.placeWidgets();
  assert.ok(opened.has(`pin-${a}`));
  assert.equal(opened.size, 1, "nothing on the bar: no bar widget");
  api.onBuffAdded({ instance: 7, abnormal: 112500101, flags: 0, length: 10_000, end: 1000 + 10_000, skill: 0 }, 1000);
  const d = api.pinData(a, 2000);
  assert.equal(d.kind, "pin");
  assert.equal(d.end, 11_000, "a rank of the buff counts as the buff");
  sent.length = 0;
  api.onWidgetHello(`pin-${a}`);
  assert.equal(sent.length, 1, "a widget saying hello gets what it was last sent");
  assert.equal(sent[0][0], `pin-${a}`);
  api.mine.buffs[a].pin = false;
  await api.placeWidgets();
  assert.ok(!opened.has(`pin-${a}`), "unpinned: its widget closes");
});

test("pins get only the widgets left after the bars, the banner and the HP bars", async () => {
  const bars = Array.from({ length: 10 }, (_, i) => ({ id: i ? `bar-${i + 1}` : "bar", size: "42", perLine: 10 }));
  const { api, opened } = engine({ prefs: { show: true, ccShow: true, vitals: true, bars } });
  assert.equal(api.pinRoom(), 4);
  const buffs = {};
  [112500001, 112700001, 113400271, 113500071, 111000071, 111100381].forEach((a, i) => { buffs[a] = { pin: true, added: i + 1 }; });
  api.mine = { ...api.mine, buffs };
  await api.placeWidgets();
  const pins = [...opened.keys()].filter((n) => n.startsWith("pin-"));
  assert.equal(pins.length, 4);
  assert.ok(opened.size <= 16, "within the meter's 16 widgets");
});

test("rows sharing a buff's name say where theirs comes from", () => {
  const { api } = engine();
  // Protective Shield: Templar's Poach and Grapple, an Elementalist's Siphon, and others.
  const ids = [121300402, 122200002, 160600301, 12181101];
  const shared = api.sameNames(ids);
  assert.equal(shared.size, 4);
  assert.notEqual(api.buffNote(121300402, shared), api.buffNote(122200002, shared), "each its own skill");
  assert.equal(api.buffNote(12181101, shared), "#12181101", "no skill known: its id");
  assert.equal(api.sameNames([12181101]).size, 0);
  assert.equal(api.buffNote(12181101, api.sameNames([12181101])), "", "a name of its own needs no note");
});
