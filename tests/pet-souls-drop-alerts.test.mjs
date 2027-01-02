import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Shugo's Ledger's drop alerts (0.9.0): default alerts, custom alerts by
// grade, category, item level, words and items, and the drops that alert
// (yours, fresh, from the sources turned on), a burst at once with one sound.
const read = (f) => readFileSync(new URL(`../plugins/pet-souls/${f}`, import.meta.url), "utf8");
const COLLECTION = read("collection.js");
const KINDS = read("item-kinds.js");
const ALERTS = read("drop-alerts.js");
const OWN = read("own-sounds.js");
// The Ledger's other names (currencies, coin shop and shop items), loaded before it.
const OTHER_NAMES = `${read("coins-data.js")}\n${read("shop.js")}`;

const UNIQUE_86 = 110130051; // Enraged Kromede Claymore, Unique, item level 86
const HEROIC_110 = 110120011; // Ancient Spirit Greatsword, Heroic, 110
const UNIQUE_WINGS = 512400017; // Radiant Love Wings, Unique, not gear
const COMMON_SWORD = 110160017;
const SOUL = 534660001; // Soul: Krall Laborer
const EXPERT_STONE = 610530005; // Rare
const ARTISAN_STONE = 610530008; // Epic
const ARTISAN_BOUND = 630530003; // Epic, Bound
const ULTIMATE_STONE = 610530010; // Unique

// A decoded sound, as Web Audio's AudioBuffer: `channels` of `length` samples.
class FakeBuffer {
  constructor({ length, numberOfChannels, sampleRate }) {
    Object.assign(this, { length, numberOfChannels, sampleRate });
    this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  getChannelData(c) { return this.data[c]; }
}
// A "sound file" here: "R", then its length in seconds (at 100 samples a
// second, stereo, every sample 1); anything else isn't a sound.
const soundBytes = (seconds) => new Uint8Array([0x52, seconds, 7, 7]);
class FakeOffline {
  decodeAudioData(ab) {
    const b = new Uint8Array(ab);
    if (b[0] !== 0x52) return Promise.reject(new Error("not audio"));
    const buffer = new FakeBuffer({ length: b[1] * 100, numberOfChannels: 2, sampleRate: 100 });
    buffer.data.forEach((d) => d.fill(1));
    return Promise.resolve(buffer);
  }
}
const fakeFile = (name, bytes, size = bytes.length) => ({ name, size, arrayBuffer: async () => bytes.slice().buffer });

// `stored`: the plugin's other saved keys; `refuse`: keys whose saving fails.
function fresh(saved = null, before = "", { stored = {}, refuse = null } = {}) {
  const timers = [];
  const handlers = new Map();
  const calls = { sounds: [], clips: [], opened: [], sent: [], closed: 0, stored: {} };
  const context = vm.createContext({
    Date, Math, JSON, Promise, Number, String, Array, Object, Set, console, btoa, atob,
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    clearTimeout: () => {},
    language: "en",
    playSound: (s) => calls.sounds.push(s),
    playClip: (b) => calls.clips.push(b),
    setSoundVolume: () => {},
    OfflineAudioContext: FakeOffline,
    AudioBuffer: FakeBuffer,
    a2: {
      on: (event, fn) => handlers.set(event, fn),
      storage: {
        get: async (k) => (k === "dropAlerts" ? saved : (stored[k] ?? null)),
        set: async (k, v) => {
          if (refuse?.test(k)) throw new Error("storage full");
          calls.stored[k] = v;
          if (v === null) delete stored[k];
          else stored[k] = v;
        },
      },
      widgets: {
        open: async (name, size) => { calls.opened.push([name, size]); },
        send: async (name, data) => { calls.sent.push([name, data]); },
        close: async () => { calls.closed += 1; },
      },
    },
  });
  vm.runInContext(`${before}\n${COLLECTION}\n${KINDS}\n${OWN}\n${ALERTS}\nglobalThis.api = ledgerAlerts;`, context);
  const run = async () => {
    while (timers.length) timers.shift()();
    await new Promise((r) => setImmediate(r));
  };
  return { api: context.api, calls, run, context, stored, handlers };
}
const on = (api, presets, extra = {}) => { api.config = { ...api.config, presets, ...extra }; };

// item-kinds.js leaves out the names collection.js has (-1), to keep the
// plugin under the catalog's 8 MB: each must be there, as every other's is
// in item-kinds.js, or an alert would name its item "#123".
test("every item an alert can name has a name, its own or collection.js's", () => {
  const context = vm.createContext({});
  vm.runInContext(`${COLLECTION}\n${KINDS}\nglobalThis.d = { ALERT_ITEMS, KIND_TEXT, KIND_LANGS, DROP_ITEMS, UNIQUE_ITEMS, COLLECTION_TEXT };`, context);
  const { ALERT_ITEMS, KIND_TEXT, KIND_LANGS, DROP_ITEMS, UNIQUE_ITEMS, COLLECTION_TEXT } = context.d;
  const unnamed = Object.entries(ALERT_ITEMS).filter(([id, [, , , name]]) => {
    if (name >= 0) return !KIND_TEXT[name]?.[0];
    const listed = DROP_ITEMS[id] || UNIQUE_ITEMS[id];
    return !(listed && COLLECTION_TEXT[listed[1]]?.en);
  }).map(([id]) => id);
  assert.deepEqual(unnamed, []);
  assert.equal(KIND_LANGS[0], "en");
  assert.ok(Object.keys(ALERT_ITEMS).length > 2000);
});

// A Shugo Festival's or Dimensional Invasion's reward can be an item no
// monster drops (crafted and quest gear) or a currency: the Drops tab showed
// those as "#930100031" (0.9.1).
test("event rewards and currencies have names for the Drops tab", async () => {
  const { api } = fresh(null, OTHER_NAMES);
  await api.loaded;
  assert.equal(api.name(930100031), "Kinah");
  assert.equal(api.name(930100001), "Kinah (Bound)");
  assert.equal(api.name(930100023), "Enhance Stone");
  assert.equal(api.name(110660032), "Forgotten Orb"); // a festival reward, Common gear no monster drops
  assert.equal(api.grade(110660032), 0);
  assert.equal(api.name(210750080), "Rainy Forest Cloak");
  assert.ok(api.name(563700004)); // a coin shop item (Growth Manastone Chest)
  assert.equal(api.name(1), "");
  assert.equal(api.grade(1), undefined);
  assert.equal(api.alertFor(930100031), null); // currencies are named only: no alert
});

test("names leave out the game's (Bound) in every language, and keep their other brackets", async () => {
  const { api, context } = fresh();
  await api.loaded;
  assert.equal(api.name(515810050), "Welkin Echo (Skin: Breastplate)");
  const d = vm.runInContext("({ ALERT_ITEMS, KIND_TEXT })", context);
  const own = Object.values(d.ALERT_ITEMS).filter((r) => r[3] >= 0).map((r) => d.KIND_TEXT[r[3]]);
  const ends = (i, tail) => own.filter((t) => (t[i] || "").endsWith(tail)).length;
  assert.equal(ends(0, "(Bound)"), 0);
  assert.equal(ends(1, "(각인)"), 0);
  assert.equal(ends(3, "(Gebunden)"), 0);
  assert.equal(ends(4, "(liée)") + ends(4, "(lié)") + ends(4, "(liés)") + ends(4, "(liées)"), 0);
  context.language = "ko";
  assert.equal(api.name(503700120), "작은 오드 에너지"); // Small Odyle Energy (Bound)
});

test("out of the box, Unique and above alerts, and nothing below it", async () => {
  const { api } = fresh();
  await api.loaded;
  assert.equal(api.alertFor(UNIQUE_86)?.id, "unique");
  assert.equal(api.alertFor(HEROIC_110)?.id, "unique");
  assert.equal(api.alertFor(ULTIMATE_STONE)?.id, "unique");
  assert.equal(api.alertFor(COMMON_SWORD), null);
  assert.equal(api.alertFor(ARTISAN_STONE), null);
  assert.equal(api.alertFor(SOUL), null);
});

test("Unique gear from an item level: gear only, at that level or above", async () => {
  const { api } = fresh();
  await api.loaded;
  on(api, { unique: { on: false }, gear: { on: true, level: 98 } });
  assert.equal(api.alertFor(HEROIC_110)?.id, "gear");
  assert.equal(api.alertFor(UNIQUE_86), null, "below the level");
  assert.equal(api.alertFor(UNIQUE_WINGS), null, "not gear");
  on(api, { unique: { on: false }, gear: { on: true, level: 86 } });
  assert.equal(api.alertFor(UNIQUE_86)?.id, "gear");
});

test("Epic refining stones and above, the Bound ones too", async () => {
  const { api } = fresh();
  await api.loaded;
  on(api, { unique: { on: false }, refining: { on: true } });
  for (const id of [ARTISAN_STONE, ARTISAN_BOUND, ULTIMATE_STONE]) assert.equal(api.alertFor(id)?.id, "refining", String(id));
  assert.equal(api.alertFor(EXPERT_STONE), null);
  assert.equal(api.alertFor(UNIQUE_86), null);
});

test("skins and pet souls", async () => {
  const { api } = fresh();
  await api.loaded;
  on(api, { unique: { on: false }, skins: { on: true }, souls: { on: true } });
  assert.equal(api.alertFor(533700110)?.id, "skins", "Poko's Skin Bundle");
  assert.equal(api.alertFor(SOUL)?.id, "souls");
  assert.equal(api.alertFor(COMMON_SWORD), null);
});

test("a custom alert needs all it names; one that names nothing is for nothing", async () => {
  const { api } = fresh();
  await api.loaded;
  const m = (rule, id) => api.matches(rule, id);
  assert.equal(m({ grades: [2], text: "refining" }, ARTISAN_STONE), true);
  assert.equal(m({ grades: [2], text: "refining" }, EXPERT_STONE), false);
  assert.equal(m({ grades: [2], text: "refining" }, HEROIC_110), false);
  assert.equal(m({ groups: ["Weapon"], kinds: ["Equip/Greatsword"], minLevel: 100 }, HEROIC_110), true);
  assert.equal(m({ groups: ["Weapon"], kinds: ["Equip/Greatsword"], minLevel: 100 }, UNIQUE_86), false);
  assert.equal(m({ groups: ["Armor"] }, HEROIC_110), false);
  assert.equal(m({ items: [SOUL] }, SOUL), true);
  assert.equal(m({ items: [SOUL] }, 534660002), false);
  assert.equal(m({}, UNIQUE_86), false);
  assert.equal(m({ grades: [], items: [], text: "  " }, UNIQUE_86), false);
  // Defaults first, then the custom alerts in order.
  on(api, { unique: { on: true } }, { custom: [{ id: "c1", on: true, name: "Stones", grades: [2, 3], text: "Refining Stone", sound: "gong" }] });
  assert.equal(api.alertFor(ARTISAN_STONE)?.label, "Stones");
  assert.equal(api.alertFor(ULTIMATE_STONE)?.id, "unique");
  assert.match(api.coverage({ grades: [2], text: "Refining Stone" }).some, /Artisan's Refining Stone/);
  assert.equal(api.coverage({ grades: [2], text: "Refining Stone" }).count, 3);
});

test("a fresh drop alerts once per burst, with the best item's sound and a card", async () => {
  const { api, calls, run } = fresh({ on: true, sound: "chime", card: true, presets: { refining: { on: true, sound: "ping" } }, custom: [] });
  await api.loaded;
  const now = Date.now();
  api.drop({ item: ARTISAN_STONE, count: 2, kind: "monsters", source: "Krall", at: now });
  api.drop({ item: UNIQUE_86, count: 1, kind: "monsters", source: "Krall", at: now });
  api.drop({ item: COMMON_SWORD, count: 1, kind: "monsters", source: "Krall", at: now });
  await run();
  assert.deepEqual(calls.sounds, ["chime"], "the Unique's alert (default sound), not the stone's ping");
  assert.equal(calls.opened.length, 1);
  assert.equal(calls.opened[0][0], "drops");
  const rows = JSON.parse(JSON.stringify(calls.sent.at(-1)[1].rows.map((r) => [r.name, r.count, r.grade])));
  assert.deepEqual(rows, [["Enraged Kromede Claymore", 1, 3], ["Artisan's Refining Stone", 2, 2]]);
  assert.equal(calls.stored.dropAlertLog.length, 2);
});

test("old drops (sent again as the window opens), drops off by source, and alerts off, stay quiet", async () => {
  const { api, calls, run } = fresh({ on: true, sound: "chime", card: false, sources: { gathering: false }, presets: {}, custom: [] });
  await api.loaded;
  api.drop({ item: UNIQUE_86, count: 1, kind: "monsters", at: Date.now() - 60_000 });
  api.drop({ item: UNIQUE_86, count: 1, kind: "gathering", at: Date.now() });
  await run();
  assert.deepEqual(calls.sounds, []);
  api.drop({ item: UNIQUE_86, count: 1, kind: "festival", at: Date.now() });
  await run();
  assert.deepEqual(calls.sounds, ["chime"]);
  assert.equal(calls.opened.length, 0, "no card when it's off");
  api.config = { ...api.config, on: false };
  api.drop({ item: HEROIC_110, count: 1, kind: "monsters", at: Date.now() });
  await run();
  assert.deepEqual(calls.sounds, ["chime"]);
});

test("a real drop replaces sample loot and keeps subsequent real drops together", async () => {
  const { api, calls, handlers } = fresh();
  await api.loaded;
  const settled = () => new Promise((r) => setImmediate(r));
  handlers.get("layout")({ editing: true });
  await settled();
  assert.ok(calls.sent.at(-1)[1].rows.length > 0);
  for (const item of [HEROIC_110, UNIQUE_86]) {
    api.drop({ item, count: 1, kind: "monsters", at: Date.now() });
    api.flush();
    await settled();
  }
  handlers.get("layout")({ editing: false });
  assert.equal(calls.closed, 0, "leaving the editor keeps the live card");
  assert.equal(calls.sent.at(-2)[1].rows.length, 1);
  assert.equal(calls.sent.at(-1)[1].rows.length, 2);
  assert.equal(calls.stored.dropAlertLog.length, 2);
});

test("an alert with No sound shows its card in silence", async () => {
  const { api, calls, run } = fresh({ on: true, sound: "chime", card: true, presets: { unique: { on: true, sound: "off" } }, custom: [] });
  await api.loaded;
  api.drop({ item: UNIQUE_86, count: 1, kind: "monsters", at: Date.now() });
  await run();
  assert.deepEqual(calls.sounds, []);
  assert.equal(calls.opened.length, 1);
});

// ---- The player's own sound files (0.9.1) -----------------------------------
test("own-sounds.js keeps a file of the most allowed in pieces the meter's storage takes", () => {
  const context = vm.createContext({ btoa, atob });
  vm.runInContext(`${OWN}\nglobalThis.S = LedgerSounds;`, context);
  const S = context.S;
  const big = new Uint8Array(S.MAX_BYTES).map((_, i) => (i * 7) & 255);
  const parts = S.pieces(S.toBase64(big));
  assert.ok(parts.length <= S.MAX_PIECES);
  assert.ok(parts.every((x) => x.length < 1024 * 1024), "each piece under the meter's 1 MB a value");
  assert.deepEqual([...S.fromBase64(parts.join(""))], [...big]);
  // Keys are letters, digits, '-' and '_' (the meter refuses others).
  const id = S.newId(["old"]);
  for (const key of [S.LIST_KEY, S.pieceKey(id, S.MAX_PIECES - 1)]) assert.match(key, /^[A-Za-z0-9_-]+$/);
  assert.notEqual(S.newId([S.newId([], 5)], 5), S.newId([], 5));
  assert.equal(S.fileOf(S.soundOf(id)), id);
  assert.equal(S.fileOf("chime"), null);
  assert.equal(S.shortName("C:\\fakepath\\Loot Goblin Scream.mp3"), "Loot Goblin Scream.mp3");
  assert.equal(S.shortName("a".repeat(50), 10), `${"a".repeat(9)}…`);
  const listed = S.list([{ id: "a1", name: "x.mp3", size: 3, pieces: 1 }, { id: "a1", name: "twin", pieces: 1 }, { id: "BAD!", pieces: 1 },
    { id: "b2", pieces: 99 }, null, { id: "c3", pieces: 1 }, { id: "d4", pieces: 1 }, { id: "e5", pieces: 1 }, { id: "f6", pieces: 1 }]);
  assert.deepEqual(listed.map((f) => f.id), ["a1", "c3", "d4", "e5"]);
});

test("an alert plays only a file's first 10 seconds, its end faded", () => {
  const context = vm.createContext({});
  vm.runInContext(`${OWN}\nglobalThis.S = LedgerSounds;`, context);
  const S = context.S;
  const long = new FakeBuffer({ length: 3000, numberOfChannels: 2, sampleRate: 100 });
  long.data.forEach((d) => d.fill(1));
  const cut = S.trimmed(long, (o) => new FakeBuffer(o));
  assert.equal(cut.length, S.MAX_SECONDS * 100);
  assert.equal(cut.numberOfChannels, 2);
  assert.equal(cut.getChannelData(1)[0], 1);
  assert.equal(cut.getChannelData(1).at(-1), 0);
  assert.ok(cut.getChannelData(0).at(-10) < 1);
  const short = new FakeBuffer({ length: 500, numberOfChannels: 1, sampleRate: 100 });
  assert.equal(S.trimmed(short, () => assert.fail("not cut")), short);
});

test("a sound file chosen is kept, listed in the Sound menus' choices, and plays for its alert", async () => {
  const { api, calls, run, stored } = fresh({ on: true, sound: "chime", card: false, presets: {}, custom: [] });
  await api.loaded;
  await api.sounds.add(fakeFile("C:\\fakepath\\my drop.mp3", soundBytes(30)));
  assert.equal(api.sounds.note, null);
  assert.equal(api.sounds.files.length, 1);
  const [f] = api.sounds.files;
  assert.equal(f.name, "my drop.mp3");
  assert.deepEqual(JSON.parse(JSON.stringify(stored.alertSoundFiles)), [f].map((x) => ({ ...x })));
  assert.equal(typeof stored[`alertSound-${f.id}-0`], "string");
  api.config = { ...api.config, presets: { unique: { on: true, sound: `file:${f.id}` } } };
  api.drop({ item: UNIQUE_86, count: 1, kind: "monsters", at: Date.now() });
  await run();
  assert.deepEqual(calls.sounds, []);
  assert.equal(calls.clips.length, 1);
  assert.equal(calls.clips[0].length, 1000, "cut to 10 seconds");
});

test("a saved file is read back and decoded for its alert; one that's gone plays the default", async () => {
  const bytes = soundBytes(2);
  const context = vm.createContext({ btoa, atob });
  vm.runInContext(`${OWN}\nglobalThis.S = LedgerSounds;`, context);
  const stored = {
    alertSoundFiles: [{ id: "k1", name: "gong.ogg", size: bytes.length, pieces: 1 }],
    "alertSound-k1-0": context.S.toBase64(bytes),
  };
  const { api, calls, run } = fresh({ on: true, sound: "file:k1", card: false,
    presets: { unique: { on: true, sound: "" }, heroic: { on: true, sound: "file:gone" } }, custom: [{ id: "c1", on: true, grades: [0], sound: "file:gone2" }] }, "", { stored });
  await api.loaded;
  assert.equal(api.config.presets.heroic.sound, "", "a file no longer listed: the default");
  assert.equal(api.config.custom[0].sound, "");
  assert.equal(api.config.sound, "file:k1");
  api.drop({ item: UNIQUE_86, count: 1, kind: "monsters", at: Date.now() });
  await run();
  assert.equal(calls.clips.length, 1);
  assert.equal(calls.clips[0].length, 200);
});

test("a listed file whose pieces can't be read plays the chime", async () => {
  const stored = { alertSoundFiles: [{ id: "k1", name: "lost.wav", size: 9, pieces: 2 }], "alertSound-k1-0": "UgI=" };
  const { api, calls, run } = fresh({ on: true, sound: "file:k1", card: false, presets: {}, custom: [] }, "", { stored });
  await api.loaded;
  api.drop({ item: UNIQUE_86, count: 1, kind: "monsters", at: Date.now() });
  await run();
  assert.deepEqual(calls.sounds, ["chime"]);
  assert.equal(calls.clips.length, 0);
});

test("removing a file empties its pieces and puts its alerts back on the default sound", async () => {
  const { api, stored } = fresh({ on: true, sound: "chime", card: false, presets: {}, custom: [] });
  await api.loaded;
  await api.sounds.add(fakeFile("a.mp3", soundBytes(1)));
  const id = api.sounds.files[0].id;
  api.config = { ...api.config, sound: `file:${id}`, presets: { unique: { on: true, sound: `file:${id}` } }, custom: [{ id: "c1", on: true, grades: [3], sound: `file:${id}` }] };
  await api.sounds.remove(id);
  assert.equal(api.sounds.files.length, 0);
  assert.equal(api.config.sound, "chime");
  assert.equal(api.config.presets.unique.sound, "");
  assert.equal(api.config.custom[0].sound, "");
  assert.deepEqual([...stored.alertSoundFiles], []);
  assert.ok(!Object.keys(stored).some((k) => k.startsWith("alertSound-")), Object.keys(stored).join());
});

test("a file too big, not a sound, past the fourth, or that can't be saved isn't added, and says why", async () => {
  const { api } = fresh();
  await api.loaded;
  await api.sounds.add(fakeFile("huge.wav", soundBytes(1), 4 * 1024 * 1024 + 1));
  assert.equal(api.sounds.note, "tooBig");
  await api.sounds.add(fakeFile("notes.txt", new Uint8Array([1, 2, 3])));
  assert.equal(api.sounds.note, "notAudio");
  for (let i = 0; i < 4; i++) await api.sounds.add(fakeFile(`s${i}.mp3`, soundBytes(1)));
  assert.equal(api.sounds.files.length, 4);
  assert.equal(new Set(api.sounds.files.map((f) => f.id)).size, 4);
  await api.sounds.add(fakeFile("fifth.mp3", soundBytes(1)));
  assert.equal(api.sounds.note, "full");
  assert.equal(api.sounds.files.length, 4);

  const refused = fresh(null, "", { refuse: /^alertSoundFiles$/ });
  await refused.api.loaded;
  await refused.api.sounds.add(fakeFile("a.mp3", soundBytes(1)));
  assert.equal(refused.api.sounds.note, "saveFailed");
  assert.equal(refused.api.sounds.files.length, 0);
  assert.ok(!Object.keys(refused.stored).some((k) => k.startsWith("alertSound-")), "its pieces emptied again");
});

test("the sound file words are in every language, with the limits own-sounds.js sets", () => {
  const context = vm.createContext({});
  vm.runInContext(`${OWN}\nglobalThis.S = LedgerSounds;`, context);
  const S = context.S;
  const words = ALERTS.slice(ALERTS.indexOf("const WORDS = {"), ALERTS.indexOf("// Event Timers' names"));
  const blocks = words.split(/\n    (?:"?[a-zA-Z-]+"?): \{\n/).slice(1);
  assert.equal(blocks.length, 10);
  for (const b of blocks) {
    for (const k of ["ownFiles", "addFile", "play", "removeFile", "full", "fileHelp", "tooBig", "notAudio", "saveFailed"]) assert.ok(b.includes(`${k}: "`), k);
    const help = b.match(/fileHelp: "([^"]+)"/)[1];
    assert.ok(help.includes(String(S.MAX_BYTES / 1024 / 1024)) && help.includes(String(S.MAX_SECONDS)), help);
    assert.ok(b.match(/full: "([^"]+)"/)[1].includes(String(S.MAX_FILES)));
  }
});

// The Drops tab tells the alerts each drop it counts: yours only, gathering's
// extras, and an event's rewards with its cards.
test("the Drops tab names and grades items collection.js doesn't list from drop-alerts.js", () => {
  const ui = read("collection-ui.js");
  const logic = ui.slice(ui.indexOf("  const DROPS_KEY = "), ui.indexOf("  const pct = (x) =>"));
  const context = vm.createContext({ setInterval: () => 0, Date });
  vm.runInContext(`
const DAY_MS = 86400000;
const dayOf = (ms) => Math.floor(ms / DAY_MS) * DAY_MS;
const words = (w) => w;
const DROP_ITEMS = { 5: [3, "Listed Sword"] }, UNIQUE_ITEMS = {}, MOB_NAMES = {}, MOB_LISTS = {}, DROP_LISTS = {};
const characterKey = () => "me"; const me = () => "me";
const cprefs = { dropPeriod: "all" };
const renderDrops = () => {};
const ready = Promise.resolve();
const a2 = { on: () => {}, storage: { set: async () => {} } };
const t = (k) => k;
const num = (n) => String(n);
const own = { 6: ["Kinah", undefined], 7: ["Mythic Wings", 5], 8: ["Pet Soul", 6] };
globalThis.ledgerAlerts = { drop: () => {}, name: (id) => own[id]?.[0] ?? "", grade: (id) => own[id]?.[1] };
${logic}
globalThis.api = { itemName, gradeOf, uniqueUp };`, context);
  const { itemName, gradeOf, uniqueUp } = context.api;
  assert.equal(itemName(5), "Listed Sword");
  assert.equal(itemName(6), "Kinah");
  assert.equal(itemName(9), "#9");
  assert.deepEqual([5, 6, 7, 8, 9].map(gradeOf), [3, 0, 5, 6, 0]);
  // Unique and above only: Unique, Heroic, Mythic; not Special (boxes, souls).
  assert.deepEqual([5, 6, 7, 8].map(uniqueUp), [true, false, true, false]);
});

test("collection-ui.js passes on your drops, gathering and rewards", () => {
  const ui = read("collection-ui.js");
  const logic = ui.slice(ui.indexOf("  const DROPS_KEY = "), ui.indexOf("  const pct = (x) =>"));
  const seen = [];
  const context = vm.createContext({ setInterval: () => 0, Date, seen });
  vm.runInContext(`
const DAY_MS = 86400000;
const dayOf = (ms) => Math.floor(ms / DAY_MS) * DAY_MS;
const words = (w) => w;
const DROP_ITEMS = {}, UNIQUE_ITEMS = {}, MOB_NAMES = { 7: "Krall" }, MOB_LISTS = {}, DROP_LISTS = {};
const characterKey = () => "me"; const me = () => "me";
const cprefs = { dropPeriod: "all" };
const renderDrops = () => {};
const ready = Promise.resolve();
const a2 = { on: () => {}, storage: { set: async () => {} } };
const t = (k) => k;
const num = (n) => String(n);
globalThis.ledgerAlerts = { drop: (e) => seen.push([e.item, e.count, e.kind, e.source]) };
${logic}
globalThis.api = { noteLoot };`, context);
  const T = Date.UTC(2027, 0, 2, 9);
  const { noteLoot } = context.api;
  noteLoot({ kind: "drops", at: T, drops: [
    { item: 1, count: 2, owner: "you", mob: 7 },
    { item: 2, count: 1, owner: "party", mob: 7 },
    { item: 3, count: 1, owner: "you" },
  ] });
  noteLoot({ kind: "gather", at: T, gather: { type: "done", status: 0, item: 10, count: 3, bonus: 0, extraItem: 533700110, extraCount: 1 } });
  noteLoot({ kind: "gather", at: T, gather: { type: "done", status: 2, item: 11, count: 0, bonus: 0, extraItem: 0 } });
  const place = { map: 0, dungeon: 0, content: 500031, contentState: 3 };
  noteLoot({ kind: "items", at: T, items: [{ item: 20, gained: 5 }], atPlace: place }); // before the cards
  noteLoot({ kind: "cards", at: T + 10, cards: [], atPlace: place });
  noteLoot({ kind: "items", at: T + 100, items: [{ item: 21, gained: 5 }, { item: 22, gained: 0 }], atPlace: place });
  assert.deepEqual(JSON.parse(JSON.stringify(seen)), [
    [1, 2, "monsters", "Krall"],
    [3, 1, "monsters", ""],
    [10, 3, "gathering", "gathering"],
    [533700110, 1, "gathering", "#10"],
    [21, 5, "invasion", "invasion"],
  ]);
});

// sounds.js's playClip: a file plays at the Volume (the master gain, past the
// limiter), and a new one cuts off the one still playing.
test("sounds.js plays a decoded file at the Volume, one at a time", () => {
  const sources = [];
  const node = (extra = {}) => ({ to: [], connect(n) { this.to.push(n); return n; }, ...extra });
  const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} });
  class FakeContext {
    constructor() { Object.assign(this, { state: "running", sampleRate: 100, currentTime: 0, destination: node() }); }
    resume() { return Promise.resolve(); }
    close() { return Promise.resolve(); }
    createDynamicsCompressor() { return node({ threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }); }
    createGain() { return node({ gain: param() }); }
    createConvolver() { return node({ buffer: null }); }
    createBuffer(channels, length) { return { getChannelData: () => new Float32Array(length) }; }
    createBufferSource() {
      const s = node({ started: 0, stopped: 0, start() { this.started += 1; }, stop() { this.stopped += 1; } });
      sources.push(s);
      return s;
    }
  }
  const context = vm.createContext({ AudioContext: FakeContext, setTimeout: () => 0, clearTimeout: () => {}, Math, Promise, Float32Array });
  vm.runInContext(read("sounds.js"), context);
  context.setSoundVolume(50);
  context.playClip({ id: 1 });
  context.playClip({ id: 2 });
  const master = vm.runInContext("output.master", context);
  assert.equal(master.gain.value, 0.25);
  assert.equal(sources.length, 2);
  assert.equal(sources[0].stopped, 1, "the first cut off");
  assert.deepEqual([sources[1].started, sources[1].stopped], [1, 0]);
  assert.equal(sources[1].buffer.id, 2);
  assert.equal(sources[1].to[0], master, "past the limiter, at the Volume");
  context.playClip(null);
  assert.equal(sources.length, 2);
});

// a2.pickFile (meter 2.1.33): the page's own file input opens nothing in the
// meter on Windows, so Add uses the meter's picker; its file goes in as one
// chosen in the page.
test("a file from the meter's picker is added as one chosen in the page", async () => {
  const { api, stored } = fresh();
  await api.loaded;
  await api.sounds.addPicked(null);
  assert.equal(api.sounds.files.length, 0, "cancelled");
  await api.sounds.addPicked({ name: "Drop Alert.mp3", size: 4, bytes: soundBytes(3) });
  assert.equal(api.sounds.note, null);
  assert.equal(api.sounds.files.length, 1);
  assert.equal(api.sounds.files[0].name, "Drop Alert.mp3");
  assert.equal(typeof stored[`alertSound-${api.sounds.files[0].id}-0`], "string");
  await api.sounds.addPicked({ name: "album.flac", size: 9_000_000, tooBig: true });
  assert.equal(api.sounds.note, "tooBig", "past the meter's 4 MB");
  assert.equal(api.sounds.files.length, 1);
});
