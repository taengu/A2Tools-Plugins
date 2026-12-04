// Daily Duty's bookkeeping, apart from the page so it can be tested.
//
// The board (decoder "duty-board", 1C 8D) comes at login, at a transfer and
// after a turn-in; opening the Daily Duty window doesn't send it again
// (2026-12-04: none in the capture after it opened). Read as:
//   <8 bytes> <offers varint> then each offer:
//     offer u32, quest u32, number u32 (the taken quest's own number, 0 when
//     open), 4 bytes, state u8 (1 open, 2 taken, 3 ready to hand in,
//     4 handed in), rewards u8, then each reward:
//       item u32, amount varint, 1 byte, chance u32 (in 1/100,000,000:
//       100000000 is sure), 4 bytes
//   then the next reset (unix ms, u64), 1 byte and the reset again.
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
    return { at: at ?? null, reset, offers };
  }

  // The board's day is over: the game sends the new one at the next login,
  // transfer or turn-in.
  const stale = (b, now) => !!b && now >= b.reset;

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

  globalThis.DutyLogic = { SURE, STATE, KEEP, board, stale, taken, givenUp, keeps, totals, sharedFixed, percent, charKey, keep };
})();
