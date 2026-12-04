import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const context = vm.createContext({});
vm.runInContext(read("../plugins/alt-roster/duty-logic.js"), context);
vm.runInContext(read("../plugins/alt-roster/duty-data.js"), context);
vm.runInContext(read("../plugins/alt-roster/i18n.js"), context);
const L = context.DutyLogic;
const plain = (v) => JSON.parse(JSON.stringify(v));
const manifest = JSON.parse(read("../plugins/alt-roster/manifest.json"));
const decoders = Object.fromEntries(manifest.decoders.map((d) => [d.name, d]));
const boards = JSON.parse(read("./alt-roster-duty-boards.json"));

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

// 2026-12-04 22:44:07: the first board after the reset, sent twice; the
// second time with the quest numbers handed in the day before.
const AFTER_RESET = "00000000000000000f600a000000de130000000000000000000105bbee6524010000e1f5050000000080ca8f0c010080f0fa02000000006626b41fc80100408af7010000000083559506010040787d01000000006426b41fc801008096980000000000610a000008de130000000000000000000105b9ee6524010000e1f5050000000021337037e05d0080f0fa02000000006626b41fc80100408af7010000000037337037dc0b0040787d01000000002133703780f104008096980000000000620a000071de1300000000000000000001059bc76524010000e1f505000000006526b41fc8010080f0fa02000000006426b41fc80100408af7010000000040da051e010040787d01000000006626b41fc801008096980000000000630a00005fde13000000000000000000010537337037f4030000e1f505000000006826b41fc8010080f0fa0200000000842e95060100408af7010000000037337037e8070040787d010000000021337037a08d06008096980000000000640a000069de1300000000000000000001053733703790030000e1f5050000000022e48c0c010080f0fa020000000021337037c0bb0100408af7010000000037337037e8070040787d01000000006626b41fc801008096980000000000650a00006bde1300000000000000000001054350880c010000e1f505000000006826b41fc8010080f0fa020000000021337037e0da0100408af7010000000021337037a099020040787d01000000006f52652401008096980000000000660a00008fde1300000000000000000001056726b41fc8010000e1f5050000000037337037f4030080f0fa020000000040da051e0100408af7010000000021337037a099020040787d01000000006726b41fc801008096980000000000670a000089de13000000000000000000010537337037ac020000e1f5050000000037337037f4030080f0fa020000000037337037f40300408af701000000006e526524010040787d010000000021337037a08d06008096980000000000680a00009dde1300000000000000000001056826b41fc8010000e1f5050000000021337037904e0080f0fa02000000006826b41fc80100408af7010000000040da051e010040787d0100000000c3ee652401008096980000000000690a0000a0de1300000000000000000001056426b41fc8010000e1f505000000006426b41fc8010080f0fa02000000006426b41fc80100408af7010000000021337037d089020040787d01000000006626b41fc8010080969800000000006a0a0000fadd13000000000000000000010537337037640000e1f5050000000021337037904e0080f0fa020000000021337037c0bb0100408af701000000002133703780fa010040787d010000000021337037a08d060080969800000000006b0a000093de13000000000000000000010521337037a01f0000e1f505000000006726b41fc8010080f0fa02000000002133703790cb0100408af7010000000021337037b0ea010040787d0100000000dd1c8e0c010080969800000000006c0a0000a4de13000000000000000000010521337037d00f0000e1f5050000000021337037807d0080f0fa0200000000dd1566240100408af7010000000021337037b0ea010040787d01000000007a2e9506010080969800000000006d0a00006fde13000000000000000000010537337037ac020000e1f50500000000bcee6524010080f0fa02000000006426b41fc80100408af70100000000beee6524010040787d01000000006826b41fc8010080969800000000006e0a000070de1300000000000000000001056826b41fc8010000e1f5050000000023c59a25010080f0fa020000000023c59a250100408af701000000006826b41fc8010040787d010000000037337037a01f00809698000000000080a50045a20100000080a50045a2010000";
const AFTER_RESET_HANDED_IN = "00000000000000000f600a000000de130000000000000000000105bbee6524010000e1f5050000000080ca8f0c010080f0fa02000000006626b41fc80100408af7010000000083559506010040787d01000000006426b41fc801008096980000000000610a000008de130000000000000000000105b9ee6524010000e1f5050000000021337037e05d0080f0fa02000000006626b41fc80100408af7010000000037337037dc0b0040787d01000000002133703780f104008096980000000000620a000071de1300000000000000000001059bc76524010000e1f505000000006526b41fc8010080f0fa02000000006426b41fc80100408af7010000000040da051e010040787d01000000006626b41fc801008096980000000000630a00005fde13000000000000000000010537337037f4030000e1f505000000006826b41fc8010080f0fa0200000000842e95060100408af7010000000037337037e8070040787d010000000021337037a08d06008096980000000000640a000069de1300000000000000000001053733703790030000e1f5050000000022e48c0c010080f0fa020000000021337037c0bb0100408af7010000000037337037e8070040787d01000000006626b41fc801008096980000000000650a00006bde1300000000000000000001054350880c010000e1f505000000006826b41fc8010080f0fa020000000021337037e0da0100408af7010000000021337037a099020040787d01000000006f52652401008096980000000000660a00008fde1300000000000000000001056726b41fc8010000e1f5050000000037337037f4030080f0fa020000000040da051e0100408af7010000000021337037a099020040787d01000000006726b41fc801008096980000000000670a000089de13000000000000000000010537337037ac020000e1f5050000000037337037f4030080f0fa020000000037337037f40300408af701000000006e526524010040787d010000000021337037a08d06008096980000000000680a00009dde1300000000000000000001056826b41fc8010000e1f5050000000021337037904e0080f0fa02000000006826b41fc80100408af7010000000040da051e010040787d0100000000c3ee652401008096980000000000690a0000a0de1300000000000000000001056426b41fc8010000e1f505000000006426b41fc8010080f0fa02000000006426b41fc80100408af7010000000021337037d089020040787d01000000006626b41fc8010080969800000000006a0a0000fadd13000000000000000000010537337037640000e1f5050000000021337037904e0080f0fa020000000021337037c0bb0100408af701000000002133703780fa010040787d010000000021337037a08d060080969800000000006b0a000093de13000000000000000000010521337037a01f0000e1f505000000006726b41fc8010080f0fa02000000002133703790cb0100408af7010000000021337037b0ea010040787d0100000000dd1c8e0c010080969800000000006c0a0000a4de13000000000000000000010521337037d00f0000e1f5050000000021337037807d0080f0fa0200000000dd1566240100408af7010000000021337037b0ea010040787d01000000007a2e9506010080969800000000006d0a00006fde13000000000000000000010537337037ac020000e1f50500000000bcee6524010080f0fa02000000006426b41fc80100408af70100000000beee6524010040787d01000000006826b41fc8010080969800000000006e0a000070de1300000000000000000001056826b41fc8010000e1f5050000000023c59a25010080f0fa020000000023c59a250100408af701000000006826b41fc8010040787d010000000037337037a01f00809698000000000080a50045a201000005980100009a0100009c0100009d0100009b01000080a50045a2010000";

test("the first board after a reset may list the day before's hand-ins", () => {
  const plainBoard = decodeBoard(AFTER_RESET);
  const withList = decodeBoard(AFTER_RESET_HANDED_IN);
  assert.deepEqual(plain(plainBoard.handedIn), []);
  assert.deepEqual(plain(withList.handedIn.map((h) => h.number)), [408, 410, 412, 413, 411]);
  assert.equal(withList.reset, 1_796_454_000_000);
  assert.equal(withList.resetAgain, withList.reset);
  // Both read as the same board, every offer open.
  const a = L.board(plainBoard, 1);
  const b = L.board(withList, 1);
  assert.ok(a && b);
  assert.deepEqual(plain(b.offers), plain(a.offers));
  assert.equal(b.offers.length, 15);
  assert.ok(b.offers.every((o) => o.state === L.STATE.open));
});

test("every language has the Duty tab's words", () => {
  const en = Object.keys(context.ROSTER_UI.en.duty).sort();
  for (const [lang, words] of Object.entries(context.ROSTER_UI)) {
    assert.deepEqual(Object.keys(words.duty || {}).sort(), en, lang);
    assert.equal(typeof words.duty.tab, "string", lang);
  }
});

// 2026-12-04 22:57:15: Duty's offers rerolled for Kinah. The answer is an
// ordinary board (its first byte 01, not 00): offer 2670, taken at 22:57:09,
// kept; the 14 open ones (2656-2669) replaced by 2671-2685.
const REROLLED = "0100000000000000106e0a000070de13006a0100000000000002056826b41fc8010000e1f5050000000023c59a25010080f0fa020000000023c59a250100408af701000000006826b41fc8010040787d010000000037337037a01f0080969800000000006f0a000097de13000000000000000000010521337037904e0000e1f5050000000037337037f4030080f0fa02000000006626b41fc80100408af701000000007ea38f0c010040787d010000000040da051e01008096980000000000700a0000a5de13000000000000000000010521337037a01f0000e1f5050000000021337037b06d0080f0fa02000000006526b41fc80100408af701000000006129880c010040787d010000000021337037a08d06008096980000000000710a0000a1de13000000000000000000010537337037c8010000e1f5050000000063f18f0c010080f0fa02000000006426b41fc80100408af7010000000021337037a099020040787d01000000006726b41fc801008096980000000000720a00008ade13000000000000000000010521337037a01f0000e1f5050000000023c59a25010080f0fa02000000006426b41fc80100408af7010000000021337037d089020040787d010000000037337037b817008096980000000000730a000061de13000000000000000000010537337037ac020000e1f5050000000037337037e8070080f0fa020000000037337037e80700408af701000000007c2e9506010040787d01000000002133703780f104008096980000000000740a000003de13000000000000000000010521337037904e0000e1f5050000000037337037e8070080f0fa020000000037337037f40300408af701000000006626b41fc8010040787d01000000006426b41fc801008096980000000000750a00007bde130000000000000000000105da156624010000e1f5050000000037337037f4030080f0fa020000000040bd8c0c0100408af701000000006426b41fc8010040787d01000000006726b41fc801008096980000000000760a00007ade13000000000000000000010521337037f02e0000e1f505000000006726b41fc8010080f0fa020000000037337037f40300408af70100000000a1368b0c010040787d01000000006626b41fc801008096980000000000770a00009dde13000000000000000000010537337037c8010000e1f50500000000825d8b0c010080f0fa020000000023dc96060100408af70100000000dd156624010040787d01000000009fc7652401008096980000000000780a000008de13000000000000000000010521337037c03e0000e1f5050000000021337037d08c010080f0fa020000000021337037c0bb0100408af7010000000037337037d00f0040787d010000000037337037b817008096980000000000790a000075de13000000000000000000010537337037640000e1f505000000006426b41fc8010080f0fa02000000006726b41fc80100408af7010000000040da051e010040787d01000000003733703788270080969800000000007a0a000068de13000000000000000000010541da051e010000e1f505000000006526b41fc8010080f0fa02000000005e2b65240100408af701000000006526b41fc8010040787d0100000000fc88890c010080969800000000007b0a0000ffdd13000000000000000000010537337037ac020000e1f505000000006626b41fc8010080f0fa0200000000dd1566240100408af7010000000037337037f4030040787d010000000021337037e0d4030080969800000000007c0a000065de13000000000000000000010521337037c03e0000e1f505000000006526b41fc8010080f0fa020000000021337037b0ea0100408af701000000005f2b6524010040787d010000000037337037a01f0080969800000000007d0a000071de13000000000000000000010521337037c03e0000e1f5050000000037337037f4030080f0fa02000000006826b41fc80100408af701000000006426b41fc8010040787d01000000002133703780f10400809698000000000080a50045a20100000080a50045a2010000";

test("a reroll's board replaces the kept one, the taken offer kept", () => {
  const before = L.board(decodeBoard(AFTER_RESET), 1);
  const after = L.board(decodeBoard(REROLLED), 2);
  assert.ok(after);
  assert.equal(after.reset, 1_796_454_000_000);
  assert.equal(after.offers.length, 16);
  const ids = after.offers.map((o) => o.offer).sort((a, b) => a - b);
  assert.deepEqual(plain(ids), [2670, ...Array.from({ length: 15 }, (_, i) => 2671 + i)]);
  assert.equal(after.offers.find((o) => o.offer === 2670).state, L.STATE.taken);
  assert.ok(after.offers.filter((o) => o.offer !== 2670).every((o) => o.state === L.STATE.open));
  // Kept per character, the newest board wins whatever its offers.
  let kept = L.keep({}, "Naicha@1001", before);
  kept = L.keep(kept, "Naicha@1001", after);
  assert.equal(kept["Naicha@1001"], after);
  // The day's hand-ins and give-ups then apply to the new offers.
  const t = L.taken(after, { flag: 1, zero: 0, offer: 2671, quest: after.offers.find((o) => o.offer === 2671).quest, number: 999 }, 1_796_400_000_000);
  assert.equal(t.offers.find((o) => o.offer === 2671).state, L.STATE.taken);
});

// 22:58:05: the second reroll. Offers 2670 and 2674 (taken at 22:58:00)
// kept, 15 new ones (2686-2700); the board's first byte counts the rerolls.
const REROLLED_TWICE = "0200000000000000116e0a000070de13006a0100000000000002056826b41fc8010000e1f5050000000023c59a25010080f0fa020000000023c59a250100408af701000000006826b41fc8010040787d010000000037337037a01f008096980000000000720a00008ade13006b01000000000000020521337037a01f0000e1f5050000000023c59a25010080f0fa02000000006426b41fc80100408af7010000000021337037d089020040787d010000000037337037b8170080969800000000007e0a000090de13000000000000000000010537337037640000e1f505000000006526b41fc8010080f0fa020000000037337037dc0b00408af7010000000037337037f4030040787d01000000006626b41fc8010080969800000000007f0a00009ede13000000000000000000010521337037904e0000e1f505000000006426b41fc8010080f0fa0200000000daa793060100408af7010000000037337037d00f0040787d01000000002133703780f104008096980000000000800a000006de13000000000000000000010521337037a01f0000e1f505000000004250880c010080f0fa020000000021337037e0da0100408af7010000000037337037e8070040787d010000000037337037d00f008096980000000000810a0000a5de1300000000000000000001056726b41fc8010000e1f5050000000021337037e05d0080f0fa020000000023c59a250100408af7010000000021337037b0ea010040787d010000000037337037d00f008096980000000000820a000094de13000000000000000000010537337037f4030000e1f505000000006626b41fc8010080f0fa020000000021337037c0bb0100408af7010000000021337037c0b8020040787d010000000037337037d00f008096980000000000830a0000a1de1300000000000000000001056826b41fc8010000e1f50500000000f03c6624010080f0fa020000000023c59a250100408af701000000006826b41fc8010040787d01000000002133703780f104008096980000000000840a000061de1300000000000000000001059bc76524010000e1f50500000000c26a8e0c010080f0fa020000000037337037e80700408af7010000000037337037e8070040787d01000000007ce88a0c01008096980000000000850a000096de13000000000000000000010537337037640000e1f5050000000021337037b06d0080f0fa0200000000de1c8e0c0100408af701000000006826b41fc8010040787d01000000006726b41fc801008096980000000000860a000093de1300000000000000000001056426b41fc8010000e1f5050000000037337037e8070080f0fa020000000001709b060100408af701000000006526b41fc8010040787d010000000021337037e0d403008096980000000000870a00006fde13000000000000000000010537337037ac020000e1f5050000000021337037904e0080f0fa020000000081ca8f0c0100408af701000000006726b41fc8010040787d01000000002133703780f104008096980000000000880a000092de13000000000000000000010537337037f4030000e1f5050000000037337037e8070080f0fa020000000021337037e0da0100408af701000000003b219206010040787d0100000000c1ee652401008096980000000000890a0000a0de13000000000000000000010540da051e010000e1f505000000006626b41fc8010080f0fa020000000021337037e0da0100408af7010000000037337037d00f0040787d01000000009fc76524010080969800000000008a0a00008fde130000000000000000000105d9156624010000e1f5050000000037337037e8070080f0fa02000000006726b41fc80100408af701000000006626b41fc8010040787d01000000006426b41fc8010080969800000000008b0a0000a2de130000000000000000000105ec3c6624010000e1f50500000000807c9506010080f0fa020000000042da051e0100408af7010000000021337037b0ea010040787d01000000006726b41fc8010080969800000000008c0a000003de1300000000000000000001056826b41fc8010000e1f505000000006626b41fc8010080f0fa02000000006426b41fc80100408af7010000000037337037e8070040787d0100000000fd88890c0100809698000000000080a50045a20100000080a50045a2010000";

test("the day's rerolls are counted, and a board may hold more than 15 offers", () => {
  assert.equal(decodeBoard(AFTER_RESET).rerolls, 0);
  assert.equal(L.board(decodeBoard(AFTER_RESET), 1).rerolls, 0);
  assert.equal(L.board(decodeBoard(REROLLED), 1).rerolls, 1);
  const b = L.board(decodeBoard(REROLLED_TWICE), 3);
  assert.equal(b.rerolls, 2);
  assert.equal(b.offers.length, 17);
  assert.deepEqual(plain(b.offers.filter((o) => o.state === L.STATE.taken).map((o) => o.offer).sort()), [2670, 2674]);
  const open = b.offers.filter((o) => o.state === L.STATE.open).map((o) => o.offer).sort((x, y) => x - y);
  assert.deepEqual(plain(open), Array.from({ length: 15 }, (_, i) => 2686 + i));
  // Ten a day; a board from before the reset used none of today's.
  assert.equal(L.REROLLS_PER_DAY, 10);
  assert.equal(L.rerollsToday(b, b.reset - 1), 2);
  assert.equal(L.rerollsToday(b, b.reset), 0);
  assert.equal(L.rerollsToday(null, 0), 0);
  for (const [lang, words] of Object.entries(context.ROSTER_UI)) assert.match(words.duty.rerolls(2, 10), /2.*10/, lang);
});

test("a server's duties today: every character's, five at most", () => {
  const reset = 1_796_454_000_000;
  const board = (serverId, states, r = reset) => ({ serverId, reset: r, offers: states.map((state, i) => ({ offer: i, quest: i, number: 0, state, rewards: [] })) });
  const boards = {
    "A@1001": board(1001, [2, 4, 1, 1]),
    "B@1001": board(1001, [3, 1, 1]),
    "C@2001": board(2001, [4, 4, 4]),
    // Yesterday's board doesn't count today.
    "D@1001": board(1001, [4, 4], reset - 86_400_000),
  };
  assert.equal(L.DUTIES_PER_SERVER, 5);
  assert.equal(L.serverDuties(boards, {}, 1001, reset), 3);
  assert.equal(L.serverDuties(boards, {}, 2001, reset), 3);
  // The meter's count for a character without today's board, or that says more.
  const counts = {
    "E@1001": { serverId: 1001, taken: 2, at: reset - 3_600_000 },
    "B@1001": { serverId: 1001, taken: 1, at: reset - 3_600_000 },
    "D@1001": { serverId: 1001, taken: 2, at: reset - 90_000_000 },
  };
  assert.equal(L.serverDuties(boards, counts, 1001, reset), 5);
  for (const [lang, words] of Object.entries(context.ROSTER_UI)) {
    assert.match(words.duty.duties(5, 5), /5.*5/, lang);
    assert.equal(typeof words.duty.limitReached, "string", lang);
  }
});

test("rewards wanted: the offers giving them, rolled or fixed", () => {
  const fixed = { 1: [[930100003, 2500], [930100001, 50000]] };
  const fixedOf = (q) => fixed[q] || [];
  const a = { quest: 1, rewards: [[531900006, 200, 33000000], [630900003, 1, 10000000]] };
  const b = { quest: 2, rewards: [[930100023, 1500, 25000000]] };
  assert.deepEqual(plain(L.wantedOf(a, [630900003], fixedOf)), [630900003]);
  assert.deepEqual(plain(L.wantedOf(b, [630900003], fixedOf)), []);
  // A quest's fixed Abyss Points count too; each item once.
  assert.deepEqual(plain(L.wantedOf(a, [930100003, 531900006], fixedOf)), [531900006, 930100003]);
  assert.deepEqual(plain(L.wantedOf(a, [], fixedOf)), []);
  // On the real board after the second reroll: Key: Hidden Cube (Bound).
  const board = L.board(decodeBoard(REROLLED_TWICE), 1);
  const real = (q) => context.DUTY_QUESTS[String(q)]?.[2] || [];
  const giving = board.offers.filter((o) => L.wantedOf(o, [630900003], real).length);
  assert.ok(giving.length > 0 && giving.length < board.offers.length);
  let w = L.toggleWanted([], 630900003);
  assert.deepEqual(plain(w), [630900003]);
  w = L.toggleWanted(w, 930100023);
  assert.deepEqual(plain(w), [630900003, 930100023]);
  assert.deepEqual(plain(L.toggleWanted(w, 630900003)), [930100023]);
  assert.deepEqual(plain(L.toggleWanted(undefined, 5)), [5]);
});

test("gear counts by grade: any weapon, armour or accessory of it", () => {
  const items = context.DUTY_ITEMS;
  const keyOf = (item) => L.rewardKey(item, items);
  const byName = (en) => Number(Object.keys(items).find((id) => items[id][1].en === en));
  // From the game's ItemType: Equip is gear, Currency is currency.
  assert.equal(keyOf(byName("Wisdom Pauldrons")), "gear:3");
  assert.equal(keyOf(byName("Wisdom Greatsword")), "gear:3");
  assert.equal(keyOf(byName("Elder Greatsword")), "gear:2");
  assert.equal(keyOf(byName("Rainy Forest Greatsword")), "gear:1");
  assert.equal(keyOf(byName("Forgotten Greatsword")), "gear:0");
  for (const en of ["Kina (Bound)", "Abyss Points", "Enhance Stone"]) assert.equal(items[byName(en)][2], L.KIND.currency, en);
  for (const en of ["Key: Hidden Cube (Bound)", "Special Soul Crystal (Bound)", "Yggdrasil Log"]) assert.equal(keyOf(byName(en)), byName(en), en);
  // Every gear item is a weapon, armour or accessory piece the game calls Equip.
  assert.ok(Object.values(items).filter((it) => it[2] === L.KIND.gear).length > 300);

  // The real board after the second reroll: gear rows summed by grade.
  const board = L.board(decodeBoard(REROLLED_TWICE), 1);
  const real = (q) => context.DUTY_QUESTS[String(q)]?.[2] || [];
  const grouped = L.groupedTotals(board.offers, real, keyOf);
  const single = L.totals(board.offers, real);
  for (const g of grouped.filter((x) => typeof x.key === "string")) {
    const pieces = single.filter((t) => keyOf(t.item) === g.key);
    assert.deepEqual(plain(g.items.slice().sort()), plain(pieces.map((t) => t.item).sort()));
    assert.equal(g.upTo, pieces.reduce((n, t) => n + t.upTo, 0));
  }
  assert.ok(grouped.length < single.length);
  assert.equal(grouped.reduce((n, g) => n + g.upTo, 0), single.reduce((n, t) => n + t.upTo, 0));
  // Wanting Unique gear marks every offer with any Unique piece.
  const unique = board.offers.filter((o) => L.wantedOf(o, ["gear:3"], real, keyOf).length);
  assert.deepEqual(plain(unique.map((o) => o.offer)), plain(board.offers.filter((o) => o.rewards.some(([item]) => keyOf(item) === "gear:3")).map((o) => o.offer)));
});

test("single gear items wanted before move to their grade's group", () => {
  const items = context.DUTY_ITEMS;
  const keyOf = (item) => L.rewardKey(item, items);
  const byName = (en) => Number(Object.keys(items).find((id) => items[id][1].en === en));
  const kina = byName("Kina (Bound)");
  assert.deepEqual(plain(L.migrateWanted([byName("Wisdom Pauldrons"), byName("Wisdom Greatsword"), kina, "gear:2"], keyOf)), ["gear:3", kina, "gear:2"]);
  assert.deepEqual(plain(L.migrateWanted(undefined, keyOf)), []);
});

test("the game's words for grades, gear, currency and materials, in every language", () => {
  const W = context.DUTY_WORDS;
  assert.equal(W.grades.length, context.DUTY_GRADES.length);
  // The English client calls Legend "Epic".
  assert.equal(W.grades[2].en, "Epic");
  assert.equal(W.grades[3].en, "Unique");
  for (const lang of Object.keys(context.ROSTER_UI)) {
    for (const g of W.grades) assert.ok(g[lang], `${lang} grade`);
    for (const w of ["gear", "currency", "materials"]) assert.ok(W[w][lang], `${lang} ${w}`);
    const name = context.ROSTER_UI[lang].duty.gearGroup(W.grades[3][lang], W.gear[lang]);
    assert.ok(name.includes(W.grades[3][lang]) && name.includes(W.gear[lang]), lang);
  }
  assert.equal(context.ROSTER_UI.en.duty.gearGroup(W.grades[3].en, W.gear.en), "Unique Gear");
});

test("every reward Duty can give is listed, from the game's tables", () => {
  const R = context.DUTY_REWARDS;
  assert.ok(R.length >= 400);
  assert.deepEqual(plain(R.slice().sort((a, b) => a - b)), plain(R));
  // Each is named, and every item on a captured board is among them.
  for (const id of R) assert.ok(context.DUTY_ITEMS[id]?.[1]?.en, `item ${id}`);
  for (const h of [AFTER_RESET, REROLLED, REROLLED_TWICE]) {
    for (const o of L.board(decodeBoard(h), 1).offers) for (const [item] of o.rewards) assert.ok(R.includes(item), `item ${item}`);
  }
  // Gear of every grade a slot can roll: Common, Rare, Legend and Unique.
  const keyOf = (item) => L.rewardKey(item, context.DUTY_ITEMS);
  assert.deepEqual(plain([...new Set(R.map(keyOf).filter((k) => typeof k === "string"))].sort()), ["gear:0", "gear:1", "gear:2", "gear:3"]);
});

test("the rewards' icons: the game's own, small, nearly every reward has one", () => {
  vm.runInContext(read("../plugins/alt-roster/duty-icons.js"), context);
  const icons = context.DUTY_ICONS;
  const of = context.DUTY_ITEM_ICONS;
  for (const url of icons) assert.match(url, /^data:image\/webp;base64,/);
  for (const [id, i] of Object.entries(of)) {
    assert.ok(context.DUTY_REWARDS.includes(Number(id)), id);
    assert.ok(Number.isInteger(i) && i >= 0 && i < icons.length, id);
  }
  // Only 4 gathered foods have no icon the textures name (2026-11-28).
  assert.ok(Object.keys(of).length >= context.DUTY_REWARDS.length - 4);
  const byName = (en) => Object.keys(context.DUTY_ITEMS).find((id) => context.DUTY_ITEMS[id][1].en === en);
  for (const en of ["Kina (Bound)", "Enhance Stone", "Wisdom Pauldrons", "Key: Hidden Cube (Bound)"]) assert.ok(of[byName(en)] != null, en);
  assert.ok(read("../plugins/alt-roster/duty-icons.js").length < 400_000);
});
