// The Duty tab's bookkeeping (duty.js), apart from the page so it can be tested.
//
// The board (decoder "duty-board", 1C 8D) comes at login, at a transfer and
// after a turn-in; opening the Daily Duty window doesn't send it again
// (2026-12-04: none in the capture after it opened). Read as:
//   rerolls u8 (the day's rerolls of the offers, for Kinah: 00 at login, 01
//   and 02 after the first and second, 2026-12-04), 7 bytes, offers varint,
//   then each offer:
//     offer u32, quest u32, number u32 (the taken quest's own number, 0 when
//     open), 4 bytes, state u8 (1 open, 2 taken, 3 ready to hand in,
//     4 handed in), rewards u8, then each reward:
//       item u32, amount varint, 1 byte, chance u32 (in 1/100,000,000:
//       100000000 is sure), 4 bytes
//   then the next reset (unix ms, u64), handed-in u8 then that many u32 (the
//   quest numbers handed in on the day before: 408 410 412 413 411 in the
//   first board after the 2026-12-04 reset, none in the others), and the
//   reset again.
// Every readable board replaces the character's kept one. A reroll sends one
// at once: the taken offers kept and 15 new open ones (2026-12-04: 16 offers
// after the first, 17 after the second), so a board can hold more than 15.
// The rewards are the ones rolled for each slot of the quest's reward
// package (DUTYMISSION_SLOT1..5: sure, 50%, 33%, 25%, 10%); the quest's
// fixed Abyss Points and Kina are in the game's table (DUTY_QUESTS), not on
// the board.
//
// Between boards: "duty-taken" (20 8D, `01 00 00 <offer> <quest> <number>`)
// an offer taken, "duty-given-up" (0D 8D, `00 00 <number>`) one given up.
(() => {
  const SURE = 100_000_000;
  // A reset a year either side of 2026 at most: anything else wasn't a board.
  const MIN_RESET = 1_750_000_000_000;
  const MAX_RESET = 1_850_000_000_000;
  const STATE = { open: 1, taken: 2, ready: 3, done: 4 };
  // How many times a day the offers can be rerolled (for Kinah).
  const REROLLS_PER_DAY = 10;
  // How many Duty quests a server's characters may take, all together, a day.
  const DUTIES_PER_SERVER = 5;
  const DAY = 86_400_000;
  // The most characters kept: the ones seen longest ago go first.
  const KEEP = 40;

  const int = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);

  // A decoded board as kept, or null when it doesn't read as one.
  function board(d, at) {
    if (!d || !Array.isArray(d.offers) || !d.offers.length || d.offers.length > 100) return null;
    const reset = int(d.reset);
    if (reset == null || reset < MIN_RESET || reset > MAX_RESET) return null;
    if (d.resetAgain != null && d.resetAgain !== reset) return null;
    const offers = [];
    for (const o of d.offers) {
      const offer = int(o?.offer);
      const quest = int(o?.quest);
      const state = int(o?.state);
      if (offer == null || quest == null || state == null || state < 1 || state > 4 || !Array.isArray(o.rewards)) return null;
      const rewards = [];
      for (const r of o.rewards) {
        const item = int(r?.item);
        const amount = int(r?.amount);
        const chance = int(r?.chance);
        if (item == null || amount == null || chance == null || chance > SURE) return null;
        rewards.push([item, amount, chance]);
      }
      offers.push({ offer, quest, number: int(o.number) ?? 0, state, rewards });
    }
    return { at: at ?? null, reset, rerolls: int(d.rerolls) ?? 0, offers };
  }

  // The board's day is over: the game sends the new one at the next login,
  // transfer or turn-in.
  const stale = (b, now) => !!b && now >= b.reset;

  // The rerolls used today: a board from before the reset used none of today's.
  const rerollsToday = (b, now) => (!b || stale(b, now) ? 0 : Math.min(b.rerolls || 0, REROLLS_PER_DAY));

  // An offer taken (20 8D). Other quests come the same way: only one of the
  // board's offers counts, and only on the board's own day.
  function taken(b, d, now) {
    if (!b || stale(b, now) || d?.flag !== 1 || d?.zero !== 0) return b;
    const i = b.offers.findIndex((o) => o.offer === d.offer && o.quest === d.quest);
    if (i < 0 || b.offers[i].state !== STATE.open) return b;
    const offers = b.offers.slice();
    offers[i] = { ...offers[i], state: STATE.taken, number: int(d.number) ?? 0 };
    return { ...b, offers };
  }

  // A quest given up (0D 8D): if one of the board's, it is open again.
  function givenUp(b, d, now) {
    if (!b || stale(b, now) || d?.zero !== 0 || !d?.number) return b;
    const i = b.offers.findIndex((o) => o.number === d.number && o.state !== STATE.open);
    if (i < 0) return b;
    const offers = b.offers.slice();
    offers[i] = { ...offers[i], state: STATE.open, number: 0 };
    return { ...b, offers };
  }

  // The duties taken or handed in on `serverId` in the day ending at `reset`,
  // by all its characters: each character's from its board for that day, or
  // the meter's count for it (counts: key -> { serverId, taken, at }, from the
  // character's content count 0) if it says more.
  function serverDuties(boards, counts, serverId, reset) {
    let n = 0;
    for (const key of new Set([...Object.keys(boards || {}), ...Object.keys(counts || {})])) {
      const b = boards?.[key];
      const m = counts?.[key];
      if ((b?.serverId ?? m?.serverId) !== serverId) continue;
      const fromBoard = b && b.reset === reset ? b.offers.filter((o) => o.state !== STATE.open).length : 0;
      const fromMeter = m && m.at >= reset - DAY && m.at < reset ? m.taken : 0;
      n += Math.max(fromBoard, fromMeter);
    }
    return n;
  }

  // An item's kind (DUTY_ITEMS' third field, from the game's ItemType).
  const KIND = { item: 0, gear: 1, currency: 2 };

  // What a reward counts under: a piece of gear its grade's group ("gear:3",
  // any Unique weapon, armour or accessory: each is a random piece of that
  // grade), anything else the item itself.
  const rewardKey = (item, items) => {
    const it = items?.[String(item)];
    return it && it[2] === KIND.gear ? `gear:${it[0]}` : item;
  };

  // The rewards a player wants (rewardKey keys, kept across boards and
  // characters) that an offer gives: rolled for it, or fixed by its quest.
  function wantedOf(o, wanted, fixedOf, keyOf = (item) => item) {
    const set = new Set(wanted || []);
    const out = [];
    for (const [item] of [...o.rewards, ...((fixedOf && fixedOf(o.quest)) || [])]) {
      const key = keyOf(item);
      if (set.has(key) && !out.includes(key)) out.push(key);
    }
    return out;
  }

  // Rewards wanted as kept by older versions (single gear items) as today's
  // keys: each piece of gear its grade's group, once.
  const migrateWanted = (wanted, keyOf) => [...new Set((wanted || []).map((w) => (typeof w === "number" ? keyOf(w) : w)))];

  // A reward wanted, or no longer.
  const toggleWanted = (wanted, item) => ((wanted || []).includes(item) ? wanted.filter((x) => x !== item) : [...(wanted || []), item]);

  // Which offers a filter keeps: "all", "taken" (taken, ready or handed in)
  // or "open".
  const keeps = (filter, o) => filter === "taken" ? o.state !== STATE.open : filter === "open" ? o.state === STATE.open : true;

  // The offers' rewards added up, by item: { item, sure, upTo, expected },
  // sure counting the quests' fixed rewards (fixedOf(quest) -> [[item,
  // count]]) and the rewards rolled at 100%, upTo every reward, expected
  // each at its chance. Most sure first, then most possible.
  function totals(offers, fixedOf) {
    const by = new Map();
    const add = (item, amount, chance) => {
      const t = by.get(item) || { item, sure: 0, upTo: 0, expected: 0 };
      if (chance >= SURE) t.sure += amount;
      t.upTo += amount;
      t.expected += (amount * Math.min(chance, SURE)) / SURE;
      by.set(item, t);
    };
    for (const o of offers) {
      for (const [item, count] of (fixedOf && fixedOf(o.quest)) || []) add(item, count, SURE);
      for (const [item, amount, chance] of o.rewards) add(item, amount, chance);
    }
    return [...by.values()].sort((a, b) => b.sure - a.sure || b.upTo - a.upTo || a.item - b.item);
  }

  // totals() by rewardKey: { key, items (the item ids under it), sure, upTo,
  // expected }, most sure first, then most possible.
  function groupedTotals(offers, fixedOf, keyOf) {
    const by = new Map();
    for (const t of totals(offers, fixedOf)) {
      const key = keyOf(t.item);
      const g = by.get(key) || { key, items: [], sure: 0, upTo: 0, expected: 0 };
      g.items.push(t.item);
      g.sure += t.sure;
      g.upTo += t.upTo;
      g.expected += t.expected;
      by.set(key, g);
    }
    return [...by.values()].sort((a, b) => b.sure - a.sure || b.upTo - a.upTo || String(a.key).localeCompare(String(b.key)));
  }

  // The fixed rewards every offer shares, or null when they differ.
  function sharedFixed(offers, fixedOf) {
    let first = null;
    for (const o of offers) {
      const f = JSON.stringify((fixedOf && fixedOf(o.quest)) || []);
      if (first == null) first = f;
      else if (f !== first) return null;
    }
    return first == null ? null : JSON.parse(first);
  }

  // A chance as a percentage: 33000000 -> 33, 12345678 -> 12.3.
  const percent = (chance) => {
    const p = (chance / SURE) * 100;
    return p >= 10 || p === Math.round(p) ? Math.round(p) : Math.round(p * 10) / 10;
  };

  const charKey = (c) => (c?.name ? `${c.name}@${c.serverId ?? ""}` : null);

  // The kept boards with one more, the ones seen longest ago dropped past KEEP.
  function keep(boards, key, b) {
    const next = { ...boards, [key]: b };
    const keys = Object.keys(next);
    if (keys.length <= KEEP) return next;
    keys.sort((x, y) => (next[y]?.at ?? 0) - (next[x]?.at ?? 0));
    for (const k of keys.slice(KEEP)) if (k !== key) delete next[k];
    return next;
  }

  globalThis.DutyLogic = { SURE, STATE, KEEP, REROLLS_PER_DAY, rerollsToday, DUTIES_PER_SERVER, serverDuties, KIND, rewardKey, wantedOf, migrateWanted, groupedTotals, toggleWanted, board, stale, taken, givenUp, keeps, totals, sharedFixed, percent, charKey, keep };
})();
