import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const context = vm.createContext({});
vm.runInContext(readFileSync(new URL("../plugins/alt-roster/logic.js", import.meta.url), "utf8"), context);
vm.runInContext(readFileSync(new URL("../plugins/alt-roster/achievements.js", import.meta.url), "utf8"), context);
const L = context.RosterLogic;
const ACHV = context.ROSTER_ACHIEVEMENTS;
const manifest = JSON.parse(readFileSync(new URL("../plugins/alt-roster/manifest.json", import.meta.url), "utf8"));

// The meter's plugin decoder (src-tauri/src/plugins/decoder.rs), enough of
// it to read the manifest's fields the way the meter will.
function decode(fields, body, at = { pos: 0 }) {
  const out = {};
  const varint = () => {
    let v = 0;
    let shift = 0;
    for (;;) {
      const b = body[at.pos++];
      if (b === undefined) throw new Error("short");
      v += (b & 0x7f) * 2 ** shift;
      if (!(b & 0x80)) return v;
      shift += 7;
    }
  };
  const num = (kind) => {
    const dv = new DataView(body.buffer, body.byteOffset);
    const take = (n) => {
      if (at.pos + n > body.length) throw new Error("short");
      const p = at.pos;
      at.pos += n;
      return p;
    };
    if (kind === "u8") return body[take(1)];
    if (kind === "u16") return dv.getUint16(take(2), true);
    if (kind === "u32") return dv.getUint32(take(4), true);
    if (kind === "varint") return varint();
    throw new Error(kind);
  };
  for (const f of fields) {
    if (f.type.startsWith("skip:")) {
      at.pos += Number(f.type.slice(5));
      continue;
    }
    if (f.type === "list") {
      const n = num(f.count);
      out[f.name] = Array.from({ length: n }, () => decode(f.fields, body, at));
    } else out[f.name] = num(f.type);
  }
  return out;
}
const bytes = (hex) => Uint8Array.from(hex.trim().split(/\s+/), (h) => parseInt(h, 16));
const decoder = (name) => manifest.decoders.find((d) => d.name === name);

// Captured 2026-12-04 (an Elyos character's login): the frame after its
// length and type. The login list is cut to two of its 2,369 records; the
// group list after the records (bit-packed, unread) is kept.
const LOGIN = bytes(`
  02
  04 2a e3 11 06 00 00 00 7d 0c 66 20 a1 01 00 00 06
  a8 6c f2 11 bd 00 00 00 e7 21 09 3d a2 01 00 00 03
  17 65 a3 e1 11 06 df 66 a3 e1 11 06 31 67 a3 e1 11 06 0c`);
// The update as the character logged in again: "Log in" 189 -> 190.
const UPDATE = bytes("01 a8 6c f2 11 be 00 00 00 a1 bd 44 40 a2 01 00 00 03");

test("the manifest's decoders read the captured frames", () => {
  assert.equal(decoder("achievements").opcode, "83 56");
  assert.equal(decoder("achievement").opcode, "84 56");
  for (const d of manifest.decoders.filter((x) => x.name.startsWith("achievement"))) {
    assert.ok(manifest.permissions.includes(`decoder:${d.name}`));
  }
  const login = decode(decoder("achievements").fields, LOGIN);
  assert.deepEqual(JSON.parse(JSON.stringify(login.list)), [
    { id: 300100100, n: 6, s: 6 },
    { id: 301100200, n: 189, s: 3 },
  ]);
  const update = decode(decoder("achievement").fields, UPDATE);
  assert.deepEqual(JSON.parse(JSON.stringify(update.list)), [{ id: 301100200, n: 190, s: 3 }]);
  // An empty update (sent before each login's list).
  assert.deepEqual(JSON.parse(JSON.stringify(decode(decoder("achievement").fields, bytes("00")).list)), []);
});

test("the data names both factions' achievements, with their steps", () => {
  const login = ACHV.list[301100200];
  assert.ok(login, "Elyos 'Frequent Visitor to Atreia'");
  assert.deepEqual(Array.from(login[2]).slice(0, 3), [10, 50, 100]);
  assert.equal(ACHV.texts.en[login[3]], "Frequent Visitor to Atreia");
  assert.ok(ACHV.list[401100200], "the Asmodian one");
  // Every achievement is in a group, every group in a set, every text in English.
  for (const [id, def] of Object.entries(ACHV.list)) {
    const g = ACHV.groups[def[0]];
    assert.ok(g && ACHV.sets[g[0]], id);
    assert.ok(ACHV.texts.en[def[3]], `${id} has a name`);
    assert.ok(def[2].length > 0, `${id} has steps`);
  }
  for (const code of ["en", "ko", "ja", "de", "fr", "es", "pt", "ru", "zh-Hant", "zh-Hans"]) {
    assert.equal(ACHV.texts[code].length, ACHV.texts.en.length, code);
  }
});

test("a step is reached at its count; a taken step stays reached", () => {
  const def = [0, 0, [20, 40, 60, 80, 100]];
  let st = L.achvState(def, [26, 1]);
  assert.equal(st.reached, 1);
  assert.equal(st.target, 40);
  assert.equal(st.waiting, false);
  assert.equal(st.done, false);
  // Count dropped below a step already taken (nodes reset): 3 steps stand.
  st = L.achvState(def, [26, 3]);
  assert.equal(st.reached, 3);
  assert.equal(st.target, 80);
  // Reached, not taken: a reward waits.
  st = L.achvState(def, [65, 1]);
  assert.equal(st.reached, 3);
  assert.equal(st.waiting, true);
  st = L.achvState(def, [120, 5]);
  assert.equal(st.done, true);
  assert.equal(st.part, 1);
  assert.equal(L.achvState(def, undefined).count, 0, "never counted");
  assert.equal(L.achvState(def, [10, 0]).part, 0.5);
});

test("a login's list replaces, an update joins, only listed achievements kept", () => {
  const known = (id) => id === "1" || id === "2";
  const a = L.achvMerge(null, [{ id: 1, n: 5, s: 1 }, { id: 9, n: 1, s: 0 }], true, known);
  assert.deepEqual(JSON.parse(JSON.stringify(a)), { 1: [5, 1] });
  const b = L.achvMerge(a, [{ id: 2, n: 3, s: 0 }], false, known);
  assert.deepEqual(JSON.parse(JSON.stringify(b)), { 1: [5, 1], 2: [3, 0] });
  assert.equal(L.achvMerge(b, [{ id: 2, n: 3, s: 0 }], false, known), null, "nothing changed");
  const c = L.achvMerge(b, [{ id: 2, n: 4, s: 0 }], true, known);
  assert.deepEqual(JSON.parse(JSON.stringify(c)), { 2: [4, 0] });
});

test("tracking toggles, up to the most allowed", () => {
  assert.deepEqual(Array.from(L.achvToggle([], 5)), ["5"]);
  assert.deepEqual(Array.from(L.achvToggle(["5", "6"], "5")), ["6"]);
  assert.deepEqual(Array.from(L.achvToggle(["1", "2"], "3", 2)), ["1", "2"], "full: refused");
});

test("goals: {n}, one line per step, an empty line as the one before", () => {
  assert.equal(L.achvGoal("Log in {n} times", 2, "100"), "Log in 100 times");
  const text = "Make a friend\nMake {n} friends\n\n";
  assert.equal(L.achvGoal(text, 0, "1"), "Make a friend");
  assert.equal(L.achvGoal(text, 1, "3"), "Make 3 friends");
  assert.equal(L.achvGoal(text, 3, "10"), "Make 10 friends");
  // Every goal in the data renders without a leftover {n}.
  for (const def of Object.values(ACHV.list)) {
    for (const code of ["en", "ru", "ja"]) {
      const g = ACHV.texts[code][def[4]] || ACHV.texts.en[def[4]] || "";
      def[2].forEach((c, k) => assert.ok(!L.achvGoal(g, k, String(c)).includes("{n}")));
    }
  }
});

test("filters", () => {
  const st = (count, done, waiting) => ({ count, done, waiting });
  assert.equal(L.achvShown("todo", st(0, false, false), false), true);
  assert.equal(L.achvShown("progress", st(0, false, false), false), false);
  assert.equal(L.achvShown("progress", st(3, false, false), false), true);
  assert.equal(L.achvShown("done", st(3, true, false), false), true);
  assert.equal(L.achvShown("waiting", st(3, false, true), false), true);
  assert.equal(L.achvShown("tracked", st(3, false, false), true), true);
  assert.equal(L.achvShown("all", st(0, false, false), false), true);
});

// ── Season Missions and the Command Shops (2026-12-07) ─────────────────────
vm.runInContext(readFileSync(new URL("../plugins/alt-roster/shops.js", import.meta.url), "utf8"), context);
const SHOPS = context.ROSTER_SHOPS;

test("Season Missions: the window's tabs, steps and weekly ones", () => {
  // As the Season Mission window showed them: Abyss "Wandering Wraith of the
  // Floating Island I", 1026/2000 hunted in Reshanta; Challenge 27/50.
  const hunt = ACHV.list[230111200];
  assert.equal(ACHV.texts.en[hunt[3]], "Wandering Wraith of the Floating Island");
  assert.equal(hunt[2][0], 2000);
  const g = ACHV.groups[hunt[0]];
  assert.equal(ACHV.texts.en[g[1]], "Abyss");
  assert.equal(ACHV.sets[g[0]][2], 1, "a season's set");
  assert.equal(ACHV.texts.en[ACHV.sets[g[0]][1]], "Season Mission");
  assert.equal(ACHV.list[234111800][2][0], 50);
  // A weekly one, and the game's word for it.
  assert.equal(ACHV.list[230211500][5] & 2, 2);
  assert.equal(hunt[5] & 2, 0);
  assert.equal(ACHV.texts.en[ACHV.weekly], "Weekly Mission");
  // The achievements' own sets are no season's.
  assert.equal(ACHV.sets[ACHV.groups[ACHV.list[301100200][0]][0]][2], undefined);
});

test("a weekly record keeps when it was said", () => {
  const weekly = (id) => id === "230211500";
  const v = L.achvMerge({}, [{ id: 230211500, n: 1, s: 0 }, { id: 230111200, n: 1026, s: 0 }], true, null, weekly, 5000);
  assert.deepEqual(JSON.parse(JSON.stringify(v)), { 230211500: [1, 0, 5000], 230111200: [1026, 0] });
});

// The Abyss Command Shop as it opened with 5, 1 and 2 bought (21:31:55), the
// Verteron one with 12 (21:41:27); purchases of one each (21:31:45).
const SHOP_OPEN = bytes("00 00 cb 9e 01 03 3d fb fc 07 05 00 00 00 3e fb fc 07 01 00 00 00 3f fb fc 07 02 00 00 00 0d 33 b4 50 a2 01 00 00");
const VERTERON = bytes("00 00 f7 ef 01 01 fd b8 ed 07 0c 00 00 00 b8 ec bc 50 a2 01 00 00");
const BOUGHT = bytes("00 06 4b 4f 00 00 02 3e fb fc 07 01 00 00 00 3f fb fc 07 01 00 00 00");

test("Command Shops: the frames and the data", () => {
  for (const name of ["command-shop", "command-bought"]) assert.ok(manifest.permissions.includes(`decoder:${name}`), name);
  assert.equal(decoder("command-shop").opcode, "01 8C");
  assert.equal(decoder("command-bought").opcode, "03 8C");
  const open = decode(decoder("command-shop").fields, SHOP_OPEN);
  assert.deepEqual(JSON.parse(JSON.stringify(open.list)), [
    { id: 134019901, n: 5 }, { id: 134019902, n: 1 }, { id: 134019903, n: 2 },
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(decode(decoder("command-shop").fields, VERTERON).list)), [{ id: 133019901, n: 12 }]);
  assert.deepEqual(JSON.parse(JSON.stringify(decode(decoder("command-bought").fields, BOUGHT).list)), [
    { id: 134019902, n: 1 }, { id: 134019903, n: 1 },
  ]);
  // The limits as the shops showed them: 12 a week, 5 for each Abyss scroll.
  assert.deepEqual(Array.from(SHOPS.goods[133019901]).slice(0, 1), [12]);
  assert.equal(SHOPS.texts.en[SHOPS.goods[133019901][1]], "Command: Verteron");
  const abyss = SHOPS.shops.find(([, ids]) => ids.includes(134019901));
  assert.deepEqual(Array.from(abyss[1]), [134019901, 134019902, 134019903, 134019904]);
  assert.ok(abyss[1].every((id) => SHOPS.goods[id][0] === 5 && SHOPS.goods[id][2] === 1));
  assert.equal(SHOPS.texts.en[SHOPS.title], "Command Shop");
  for (const code of ["en", "ko", "ja", "de", "fr", "es", "pt", "ru", "zh-Hant", "zh-Hans"]) {
    assert.equal(SHOPS.texts[code].length, SHOPS.texts.en.length, code);
  }
});
