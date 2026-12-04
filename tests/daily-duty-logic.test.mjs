import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const context = vm.createContext({});
vm.runInContext(read("../plugins/daily-duty/logic.js"), context);
vm.runInContext(read("../plugins/daily-duty/data.js"), context);
const L = context.DutyLogic;
const plain = (v) => JSON.parse(JSON.stringify(v));
const manifest = JSON.parse(read("../plugins/daily-duty/manifest.json"));
const decoders = Object.fromEntries(manifest.decoders.map((d) => [d.name, d]));
const boards = JSON.parse(read("./daily-duty-boards.json"));

// The meter's decoder (src-tauri/src/plugins/decoder.rs), as it reads a
// frame's body: little-endian numbers, varints, skips and counted lists. A
// frame too short for the fields decodes to nothing.
function decode(fields, bytes) {
  let pos = 0;
  const take = (n) => {
    if (pos + n > bytes.length) throw new Error("short");
    const b = bytes.subarray(pos, pos + n);
    pos += n;
    return b;
  };
  const varint = () => {
    let v = 0n;
    for (let shift = 0n; shift < 64n; shift += 7n) {
      const b = take(1)[0];
      v |= BigInt(b & 0x7f) << shift;
      if (!(b & 0x80)) return Number(v);
    }
    throw new Error("varint");
  };
  const le = (n) => Number(take(n).reduceRight((v, b) => (v << 8n) | BigInt(b), 0n));
  const number = (kind) => ({ u8: () => le(1), u16: () => le(2), u32: () => le(4), u64: () => le(8), varint }[kind]());
  const fieldsOf = (list) => {
    const out = {};
    for (const f of list) {
      if (f.type.startsWith("skip:")) take(Number(f.type.slice(5)));
      else if (f.type === "list") {
        const count = number(f.count);
        out[f.name] = Array.from({ length: count }, () => fieldsOf(f.fields || []));
      } else out[f.name] = number(f.type);
    }
    return out;
  };
  try {
    return fieldsOf(fields);
  } catch {
    return null;
  }
}
const hex = (h) => Uint8Array.from(h.match(/../g).map((x) => parseInt(x, 16)));
const decodeBoard = (h) => decode(decoders["duty-board"].fields, hex(h));

test("every board captured reads whole, its reset given twice", () => {
  for (const b of boards) {
    const d = decodeBoard(b.body);
    assert.ok(d, b.capture);
    assert.equal(d.reset, d.resetAgain, b.capture);
    const kept = L.board(d, 1);
    assert.ok(kept, b.capture);
    if (b.offers) assert.equal(kept.offers.length, b.offers);
    if (b.reset) assert.equal(kept.reset, b.reset);
  }
});

test("a board's rewards: item, amount and chance, one per slot", () => {
  // 2026-12-04, the first offer handed in: Key: Hidden Cube, a weapon, a
  // gemstone, 500 Enhance Stones and an ore, at 100, 50, 33, 25 and 10%.
  const b = boards.find((x) => x.packet === 2436);
  const kept = L.board(decodeBoard(b.body), 1);
  const first = kept.offers[0];
  assert.deepEqual(plain(first), {
    offer: 2595, quest: 1302159, number: 408, state: 4,
    rewards: [[630900003, 1, 100000000], [110460032, 1, 50000000], [610660030, 1, 33000000], [930100023, 500, 25000000], [610610016, 1, 10000000]],
  });
  // As the board was read off the capture byte by byte.
  assert.deepEqual(plain(first), {
    offer: b.first.offer, quest: b.first.quest, number: b.first.number, state: b.first.state,
    rewards: b.first.rewards.map((r) => [r.item, r.amount, r.prob]),
  });
  const states = {};
  for (const o of kept.offers) states[o.state] = (states[o.state] || 0) + 1;
  assert.deepEqual(states, b.states);
  // Every offer has the five slots' chances, highest first.
  for (const o of kept.offers) assert.deepEqual(plain(o.rewards.map((r) => r[2])), [100000000, 50000000, 33000000, 25000000, 10000000]);
  // Every quest and item on it is named in the game's tables.
  for (const o of kept.offers) {
    assert.ok(context.DUTY_QUESTS[o.quest]?.[1]?.en, `quest ${o.quest}`);
    for (const [item] of o.rewards) assert.ok(context.DUTY_ITEMS[item]?.[1]?.en, `item ${item}`);
  }
});

test("the meter's 2026-10-24 boards: three taken, then one handed in of five", () => {
  const [before, after] = boards.filter((b) => b.capture.startsWith("meter test")).map((b) => L.board(decodeBoard(b.body), 1));
  assert.equal(before.offers.length, 15);
  assert.equal(before.reset, 1_792_911_600_000);
  const taken = before.offers.filter((o) => o.state === 2).map((o) => [o.offer, o.quest, o.number]);
  assert.deepEqual(plain(taken), [[37, 2302143, 263], [38, 2302119, 265], [42, 2302121, 264]]);
  assert.equal(after.offers.length, 20);
  assert.equal(after.offers.filter((o) => o.state === 4).length, 1);
  assert.equal(after.offers.filter((o) => o.state !== 1).length, 5);
});

test("what doesn't read as a board is dropped", () => {
  const b = boards[0];
  const d = decodeBoard(b.body);
  assert.equal(decodeBoard(b.body.slice(0, 200)), null);
  assert.equal(L.board({ ...d, resetAgain: d.reset + 1 }, 1), null);
  assert.equal(L.board({ ...d, reset: 5 }, 1), null);
  assert.equal(L.board({ ...d, offers: [] }, 1), null);
  const bad = plain(d);
  bad.offers[0].rewards[0].chance = 200000000;
  assert.equal(L.board(bad, 1), null);
  bad.offers[0].rewards[0].chance = 1;
  bad.offers[0].state = 9;
  assert.equal(L.board(bad, 1), null);
});

test("an offer taken and given up between boards", () => {
  const [before] = boards.filter((b) => b.capture.startsWith("meter test")).map((b) => L.board(decodeBoard(b.body), 1));
  const day = 1_792_900_000_000;
  // From the meter's test: offer 45 (quest 2302125) taken as number 266,
  // then given up.
  const takenD = decode(decoders["duty-taken"].fields, hex("0100002d000000ad2023000a010000"));
  assert.deepEqual(plain(takenD), { flag: 1, zero: 0, offer: 45, quest: 2302125, number: 266 });
  const t = L.taken(before, takenD, day);
  assert.notEqual(t, before);
  assert.deepEqual(plain(t.offers.find((o) => o.offer === 45)).state, 2);
  assert.equal(t.offers.filter((o) => o.state === 2).length, 4);
  const gaveUp = decode(decoders["duty-given-up"].fields, hex("00000a010000"));
  const g = L.givenUp(t, gaveUp, day);
  assert.deepEqual(plain(g.offers.find((o) => o.offer === 45)), plain(before.offers.find((o) => o.offer === 45)));
  // A quest not on the board, a record that only starts the same, and a
  // day past the reset change nothing.
  assert.equal(L.taken(before, { ...takenD, offer: 96, quest: 2302128 }, day), before);
  assert.equal(L.taken(before, { ...takenD, flag: 1, zero: 0xffff }, day), before);
  assert.equal(L.taken(before, takenD, before.reset + 1), before);
  assert.equal(L.givenUp(t, { zero: 0, number: 0x1ff }, day), t);
});

test("rewards added up: sure, up to, and on average", () => {
  const offers = [
    { quest: 1, state: 1, rewards: [[930100001, 8000, 100000000], [930100023, 1000, 50000000], [630900003, 1, 10000000]] },
    { quest: 2, state: 4, rewards: [[930100001, 2000, 100000000], [930100001, 30000, 25000000]] },
  ];
  const fixed = { 1: [[930100003, 2500], [930100001, 50000]], 2: [[930100003, 2500], [930100001, 50000]] };
  const t = plain(L.totals(offers, (q) => fixed[q]));
  assert.deepEqual(t, [
    { item: 930100001, sure: 110000, upTo: 140000, expected: 117500 },
    { item: 930100003, sure: 5000, upTo: 5000, expected: 5000 },
    { item: 930100023, sure: 0, upTo: 1000, expected: 500 },
    { item: 630900003, sure: 0, upTo: 1, expected: 0.1 },
  ]);
  assert.deepEqual(plain(L.sharedFixed(offers, (q) => fixed[q])), [[930100003, 2500], [930100001, 50000]]);
  assert.equal(L.sharedFixed(offers, (q) => (q === 1 ? fixed[1] : [])), null);
  assert.deepEqual(offers.filter((o) => L.keeps("taken", o)).map((o) => o.quest), [2]);
  assert.deepEqual(offers.filter((o) => L.keeps("open", o)).map((o) => o.quest), [1]);
  assert.equal(L.percent(33000000), 33);
  assert.equal(L.percent(100000000), 100);
  assert.equal(L.percent(1230000), 1.2);
});

test("the quests' fixed rewards come from the game's table", () => {
  // QuestReward: 2,500 Abyss Points and 50,000 Kina for the quests with a
  // reward package (the board's), 1,000 Abyss Points for the others.
  assert.deepEqual(plain(context.DUTY_QUESTS[1302159][2]), [[930100003, 2500], [930100001, 50000]]);
  assert.equal(context.DUTY_QUESTS[2302143][1].en, "Defiance II");
});

test("each character's board is kept, the ones seen longest ago go first", () => {
  let kept = {};
  for (let i = 0; i < L.KEEP + 3; i++) kept = L.keep(kept, `c${i}@1`, { at: i });
  assert.equal(Object.keys(kept).length, L.KEEP);
  assert.ok(!("c0@1" in kept) && !("c2@1" in kept) && "c3@1" in kept);
  assert.equal(L.charKey({ name: "Misti", serverId: 1304 }), "Misti@1304");
  assert.equal(L.charKey({}), null);
});
