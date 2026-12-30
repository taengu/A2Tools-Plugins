// Roster / Content Overview's rules, without the page: when basic Odyle energy refills, and
// what a character's energy is likely to be now. plugin.js uses them; a
// test can load this file alone.
(() => {
  const HOUR = 3_600_000;
  // Basic energy: +15 every 3 hours, on the hours that meet the 07:00 UTC
  // daily reset (01:00, 04:00, 07:00 … UTC), up to the cap.
  const STEP = 15;
  const EVERY = 3 * HOUR;
  const OFFSET = 1 * HOUR;
  // The cap: 840 with a membership, 560 without. Charged energy never refills.
  const CAPS = [840, 560];

  const tick = (t) => Math.floor((t - OFFSET) / EVERY);
  // When the next refill comes after `now`.
  const nextRefill = (now) => (tick(now) + 1) * EVERY + OFFSET;
  // How many refills came after `from`, up to and with `to`.
  const refillsBetween = (from, to) => (to > from ? tick(to) - tick(from) : 0);

  // What energy seen as `seen` ({ basic, charged, at }) is likely to be at
  // `now`: { basic, charged, gained, full }. gained: what refills added since.
  function estimate(seen, now, cap) {
    if (!seen) return null;
    const grown = Math.min(cap, seen.basic + refillsBetween(seen.at, now) * STEP);
    const basic = Math.max(seen.basic, grown);
    return { basic, charged: seen.charged, gained: basic - seen.basic, full: basic >= cap };
  }

  // When basic energy reaches the cap: null when it already has.
  function fullAt(seen, cap) {
    if (!seen || seen.basic >= cap) return null;
    const needed = Math.ceil((cap - seen.basic) / STEP);
    return nextRefill(seen.at) + (needed - 1) * EVERY;
  }

  // Whether the next refill would be wasted, all or part of it: basic energy
  // above cap - STEP at `now` (830 or 835 of 840, or full). Then the time of
  // that refill, by which energy wants using; else null.
  function wastesNext(seen, cap, now) {
    const est = estimate(seen, now, cap);
    if (!est || est.basic <= cap - STEP) return null;
    return nextRefill(now);
  }

  // The energy alert (Roster's "Alert" setting): a character's basic energy
  // over its mark. "waste": the next refill would be wasted (over cap -
  // STEP); "early1" to "early3": that many refills (3 h each) sooner; "full":
  // at the cap; "off": never.
  const ALERT_MODES = ["off", "waste", "early1", "early2", "early3", "full"];
  function alertMark(cap, mode) {
    if (mode === "full") return cap - 1;
    if (mode === "waste") return cap - STEP;
    const early = /^early([1-3])$/.exec(mode || "");
    return early ? cap - STEP * (Number(early[1]) + 1) : null;
  }

  // Who to alert for at `now`, once each time they go over the mark.
  // chars: [{ key, energy, cap, watched }]; who: "all", or "ticked" (only the
  // watched); alerted: { key: mode } as kept, each one alerted and still
  // over. Returns { fire: [keys], alerted }: a character that dropped back
  // under (energy used) is forgotten, so it alerts again next time.
  function alertsDue(chars, mode, who, alerted, now) {
    const kept = {};
    const fire = [];
    for (const { key, energy, cap, watched } of chars) {
      const mark = alertMark(cap, mode);
      const est = estimate(energy, now, cap);
      if (mark == null || !est || est.basic <= mark) continue;
      if (who === "ticked" && !watched) continue;
      kept[key] = mode;
      if (alerted?.[key] !== mode) fire.push(key);
    }
    return { fire, alerted: kept };
  }

  // The side a server plays in the Abyss: its side in the game's pairing
  // (1 Elyos, 2 Asmodian; two servers of one faction can be paired, one then
  // on the Elyos side), else its faction from the id (1xxx, 2xxx).
  function abyssSide(serverId, pairedSide) {
    const sides = { 1: "elyos", 2: "asmodian" };
    return sides[pairedSide] || sides[String(serverId ?? "")[0]];
  }

  // Which of the three corridors a side can run: those whose artifact it
  // holds; all when the side or a holder isn't known, or the holder is one
  // the meter can't name.
  function corridorsOpen(holders, side) {
    return [1001, 1002, 1003].map((id) => {
      const h = holders?.[id];
      return !side || !h || h === side || String(h).startsWith("unknown");
    });
  }

  // Combat power as the game shows it: 113,170 as 113.1K, cut down rather
  // than rounded (113,190 is still 113.1K); millions as M, under 1,000 whole.
  function shortPower(n, lang = "en") {
    const one = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
    if (n >= 1_000_000) return `${one.format(Math.floor(n / 100_000) / 10)}M`;
    if (n >= 1_000) return `${one.format(Math.floor(n / 100) / 10)}K`;
    return one.format(Math.floor(n));
  }

  // The servers to warn about their unobtained cubes (the game's Remaining
  // Unobtained Cube Count, shared by a server's characters): each at `mark`
  // left or fewer, once as it gets there and again if it falls further.
  // left: { serverId: count }; warned: { serverId: count warned at }. One
  // back over the mark is forgotten, to warn again next time.
  function cubesDue(left, warned, mark = 1) {
    const fire = [];
    const next = {};
    for (const [id, n] of Object.entries(left || {})) {
      if (!Number.isFinite(n) || n > mark) continue;
      next[id] = n;
      const was = warned?.[id];
      if (!Number.isFinite(was) || n < was) fire.push(id);
    }
    return { fire, warned: next };
  }

  // A party dungeon by its id in the Expedition window's records (12 57):
  // its name's key (the words' dungeons) and mode. The dungeon is the id
  // without its last digit (as the old entry tickets, id x 100 + 1, had it);
  // the last is the mode: 1 Exploration, 2 Normal, 3 Hard, as the window
  // showed them on 2026-12-04, except Krao Cave, the first: 1 Normal,
  // 2 Exploration (4 Hard, from the game's map names).
  const DUNGEONS = {
    60000: "KraoCave", 60001: "Urugugu_Canyon", 60002: "Fire_Temple", 60003: "Draupnir", 60004: "DeadDramataNest",
    60007: "BakronIsland", 60009: "HornCave", 60012: "CradleNihility", 60013: "PhantomsHall", 60014: "BlueBreathIsle",
  };
  const DUNGEON_ORDER = Object.keys(DUNGEONS).map(Number);
  function dungeonOf(id) {
    const n = Number(id);
    if (!Number.isInteger(n) || n < 600000 || n > 609999) return null;
    const base = Math.floor(n / 10);
    const digit = n % 10;
    const mode = (base === 60000 ? { 1: "normal", 2: "exploration", 4: "hard" } : { 1: "exploration", 2: "normal", 3: "hard" })[digit] || null;
    const at = DUNGEON_ORDER.indexOf(base);
    return { base, key: DUNGEONS[base] || null, mode, order: (at < 0 ? 1000 + base : at) * 10 + ({ normal: 1, hard: 2, exploration: 3 }[mode] || 9) };
  }
  // Each Guaranteed Reward's goal, where the window has shown it (2026-12-04):
  // Krao and Draupnir Normal 14, Vakron Normal 21, Hard 28, Fire Temple
  // Normal 28; Exploration Draupnir 14, the other Exploration ones 1.
  const REWARD_GOALS = { 600001: 14, 600032: 14, 600072: 21, 600022: 28, 600033: 28, 600073: 28, 600031: 14, 600002: 1, 600011: 1, 600021: 1 };
  const rewardGoal = (id) => REWARD_GOALS[id] ?? null;


  // ── Achievements ──────────────────────────────────────────────────────────
  // The game's Achievements window (achievements.js): each achievement counts
  // one number, and a step is reached at its count. The game keeps, beside
  // the count, how many steps' rewards were taken: a step reached and not
  // taken shows as a reward waiting. A count can go down again (Daevanion
  // nodes reset), the steps taken don't: those count as reached.
  // def: [group, order, step counts, name, goal, flags] (achievements.js);
  // seen: [count, steps taken], or nothing for one the game hasn't counted.
  function achvState(def, seen) {
    const counts = def?.[2] || [];
    const steps = counts.length;
    const count = Math.max(0, Number(seen?.[0]) || 0);
    const taken = Math.min(steps, Math.max(0, Number(seen?.[1]) || 0));
    const byCount = counts.filter((c) => count >= c).length;
    const reached = Math.max(byCount, taken);
    const done = steps > 0 && reached >= steps;
    // The step worked on now (0-based), the last one once all are done.
    const step = Math.min(reached, steps - 1);
    const target = counts[step] ?? 0;
    const from = step > 0 ? counts[step - 1] : 0;
    // How far through it: the whole bar once done.
    const part = done ? 1 : target > 0 ? Math.max(0, Math.min(1, count / target)) : 0;
    return { steps, count, taken, reached, done, step, target, from, part, waiting: reached > taken };
  }

  // A login's list (full) replaces a character's; an update's records join
  // it. Only achievements the window lists (known) are kept. A record is
  // { id, n (count), s (steps taken) }. A weekly one (weekly(id)) keeps when
  // it was said (`at`), to count as 0 again past the weekly reset. Returns
  // the new map, or null when nothing changed.
  function achvMerge(prev, records, full, known, weekly, at) {
    const next = full ? {} : { ...(prev || {}) };
    for (const r of Array.isArray(records) ? records : []) {
      const id = String(r?.id ?? "");
      if (!id || (known && !known(id))) continue;
      const v = [Math.max(0, Number(r.n) || 0), Math.max(0, Number(r.s) || 0)];
      if (weekly?.(id) && at) v.push(at);
      next[id] = v;
    }
    const before = JSON.stringify(prev || {});
    return JSON.stringify(next) === before ? null : next;
  }

  // The tracked list with one achievement switched on or off; at most `max`.
  function achvToggle(list, id, max = 10) {
    const ids = (Array.isArray(list) ? list : []).map(String);
    const key = String(id);
    if (ids.includes(key)) return ids.filter((x) => x !== key);
    return ids.length >= max ? ids : [...ids, key];
  }

  // A goal text for one step (achievements.js): one line per step where they
  // differ, an empty line the same as the one before; {n} the step's count.
  function achvGoal(text, step, n) {
    const lines = String(text || "").split("\n");
    let line = "";
    for (let i = Math.min(step, lines.length - 1); i >= 0; i--) {
      if (lines[i]) {
        line = lines[i];
        break;
      }
    }
    return line.replace("{n}", n);
  }

  // Which of an achievement's states a filter keeps.
  function achvShown(filter, st, tracked) {
    if (filter === "progress") return !st.done && st.count > 0;
    if (filter === "todo") return !st.done;
    if (filter === "done") return st.done;
    if (filter === "waiting") return st.waiting;
    if (filter === "tracked") return tracked;
    return true;
  }

  // The game's resets: 07:00 UTC daily, Wednesday 07:00 UTC weekly.
  function nextDaily(now) {
    const d = new Date(now);
    let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 7);
    if (t <= now) t += 86_400_000;
    return t;
  }
  function nextWeekly(now) {
    let t = nextDaily(now);
    while (new Date(t).getUTCDay() !== 3) t += 86_400_000;
    return t;
  }

  // A cycled count's steps: every `hours`, on the hours that meet the 07:00
  // UTC daily reset.
  const cycleTick = (hours, t) => Math.floor((t - 7 * 3_600_000) / (hours * 3_600_000));
  const nextCycle = (hours, now) => (cycleTick(hours, now) + 1) * hours * 3_600_000 + 7 * 3_600_000;

  // The recharges between two times: daily or weekly resets passed.
  function resetsBetween(every, from, to) {
    let n = 0;
    for (let t = every === "daily" ? nextDaily(from) : nextWeekly(from); t <= to && n < 60;
      t += every === "daily" ? 86_400_000 : 7 * 86_400_000) n++;
    return n;
  }

  // A count as it likely is now: { left, extra, gained, full }, from what the
  // game last said and the recharges since (a daily reset back to its cap).
  function countNow(c, seen, now) {
    if (!seen) return null;
    // Past a siege the corridors may or may not have reset: not known until
    // the game says again.
    if (c.siege && seen.reset && now >= seen.reset) return null;
    // No time on any passage and none seen this holding: likely none done.
    if (seen.guess) return { left: 0, extra: 0, gained: 0, full: false, reset: true };
    // The shop says when its count resets; else the game's daily or weekly.
    const passed = seen.reset ? (now >= seen.reset ? 1 : 0)
      : c.cycle ? Math.max(0, cycleTick(c.cycle, now) - cycleTick(c.cycle, seen.at))
      : resetsBetween(c.every, seen.at, now);
    const [was, extra] = seen.v;
    // Taken today: none again after a reset.
    if (c.used) {
      const left = passed ? 0 : was;
      return { left, extra, gained: 0, full: left >= c.cap, reset: passed > 0 };
    }
    const grown = Math.min(c.cap, was + passed * c.add);
    const left = Math.max(was, grown);
    return { left, extra, gained: left - was, full: left >= c.cap };
  }

  // Add today's snapshots and retain coverage. No observation means unknown.
  function sumOfChars(c, chars, now) {
    const today = chars.map((m) => m.ch.counts?.[c.id]).filter((seen) => seen && !countNow(c, seen, now).reset);
    if (!today.length) return undefined;
    return {
      v: [today.reduce((n, s) => n + s.v[0], 0), today.reduce((n, s) => n + s.v[1], 0)],
      observed: today.length,
      at: Math.max(...today.map((s) => s.at)),
    };
  }

  // Normalize grouping only. Saved character identity keys stay as they are.
  function serverGroupId(id) {
    if (typeof id === "string" && /^\d+$/.test(id)) id = Number(id);
    return Number.isSafeInteger(id) && id > 0 ? String(id) : null;
  }

  // Each visible server uses all its saved characters, even those filtered out.
  function rosterDutyTotals(c, rows, all, now) {
    const byServer = new Map();
    for (const { ch } of rows) {
      const id = serverGroupId(ch.serverId);
      if (id && !byServer.has(id)) byServer.set(id, []);
    }
    for (const row of all) byServer.get(serverGroupId(row.ch.serverId))?.push(row);
    return [...byServer].map(([serverId, chars]) => ({
      serverId,
      characters: chars.length,
      total: sumOfChars(c, chars, now),
    }));
  }

  function rosterContentPrefs(saved) {
    return {
      nightmare: saved?.nightmare === true,
      ascension: saved?.ascension === true,
      duty: saved?.duty === true,
    };
  }

  // Wanderer's Coin (CoinOutland, item 930100052), from the Battle Royale in
  // the Outland (the game's 30 December 2026 update): at most 15,000 earned
  // a week (AbyssOutlandCoinLimit, reset with the weekly one), by a server's
  // characters together. The game sends the balance with the bag, as a stack
  // in the login's list and each change (the "events:inventory" permission),
  // but no count of the week's as it does for the Abyss Points. So the week's
  // is what the characters' balances rose by since the reset, as seen here:
  // coins earned while the meter was off count at the next login, unless
  // some were spent meanwhile.
  const COIN_OUTLAND = 930100052;
  const COIN_WEEK = 15_000;
  // A character event's coins, or null when it has no inventory (an older
  // meter, or none since the meter started).
  function coinsOf(inventory) {
    if (!Array.isArray(inventory)) return null;
    return inventory.reduce((n, s) => n + (s?.item === COIN_OUTLAND && s.place !== "server" ? Number(s.count) || 0 : 0), 0);
  }
  // The server's week ({ n, at }, `at` the last rise) after a character's
  // balance went from `before` to `after` at `now`: the rise added, anew
  // after a weekly reset. The first balance seen (`before` null) only sets
  // the base; a fall (coins spent) adds nothing. The same object when
  // nothing was added.
  function coinWeek(week, before, after, now) {
    if (before == null || !(after > before)) return week ?? null;
    const n = week && resetsBetween("weekly", week.at, now) === 0 ? week.n : 0;
    return { n: n + (after - before), at: now };
  }
  // The week's coins at `now`: 0 once a weekly reset has passed since.
  const coinWeekNow = (week, now) => (week && resetsBetween("weekly", week.at, now) === 0 ? week.n : 0);

  globalThis.RosterLogic = {
    STEP, EVERY, CAPS, ALERT_MODES, nextRefill, refillsBetween, estimate, fullAt, wastesNext, alertMark, alertsDue,
    abyssSide, corridorsOpen, shortPower, cubesDue, dungeonOf, rewardGoal,
    achvState, achvMerge, achvToggle, achvGoal, achvShown,
    nextDaily, nextWeekly, nextCycle, resetsBetween, countNow, sumOfChars, serverGroupId, rosterDutyTotals, rosterContentPrefs,
    COIN_OUTLAND, COIN_WEEK, coinsOf, coinWeek, coinWeekNow,
  };
})();
