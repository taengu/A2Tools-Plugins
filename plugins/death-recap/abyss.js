// PvP Tracker's Abyss time left: each Abyss zone's usage time, which zone
// you are in, its countdown, the weekly reset and the low-time alert. No page
// code here, so it can be tried on its own.
//
// The game's ContentsTicket: 3 the Lower Abyss, 9 the Middle Abyss (open
// from 2026-12-30), 13 the Outer Abyss. Each has a basic time (1 h at most,
// RechargeMaxTime 3600 s) and the time items such as Rift Stones added (7 h at
// most, ItemChargeMaxTime 25200 s); the basic time is used first. The meter's
// "character" event has them as contentTimes ({ id: [basic ms, seen at] },
// stamped anew only when the time changes) and contentAdded ({ id: ms }).
//
// The game sends a zone's time at login, with each map load that leaves it
// (a teleport or revive within it too) and when an item is used: nothing on
// entering one, and nothing while inside. So the time runs down here while
// you are inside: between the kda event "zone" with abyss true and the next
// with abyss false. Which zone: the one whose time the game sent last since
// you went in. The update that comes with the load into the Abyss is the zone
// left (seen 2026-12-30: the Outer Abyss's, in the same moment as the load
// into the Lower Abyss), so one within ENTRY_MS of going in doesn't count.
// Until a later one comes (a teleport, a revive, a Rift Stone), the zone is
// not known and nothing runs down. Meter 2.1.32 on names the map entered on
// the "zone" event (20, 22, 23), and again on moving between them: then the
// zone is known from the start (`inside.map`).
globalThis.AbyssTime = (() => {
  const ZONES = [
    { id: 3, name: "lower", map: 20 },
    { id: 9, name: "middle", map: 22 },
    { id: 13, name: "outer", map: 23 },
  ];
  const HOUR = 3_600_000;
  // The basic time the weekly reset brings each zone back to (WeeklyRecharge-
  // AddTime 3600 s, up to RechargeMaxTime 3600 s).
  const BASIC_MAX = HOUR;
  // What items can add to a zone at most.
  const ADDED_MAX = 7 * HOUR;
  const ENTRY_MS = 2_000;
  // The alert's choices, in minutes (0 off).
  const ALERT_MINUTES = [0, 5, 10, 15, 30, 60];

  // The game's weekly reset, Wednesday 07:00 UTC (as Roster counts it).
  function nextWeekly(now) {
    const d = new Date(now);
    let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 7);
    if (t <= now) t += 86_400_000;
    while (new Date(t).getUTCDay() !== 3) t += 86_400_000;
    return t;
  }
  // The weekly resets after `from`, up to and with `to`.
  function weeklyResets(from, to) {
    const out = [];
    for (let t = nextWeekly(from); t <= to && out.length < 60; t += 7 * 86_400_000) out.push(t);
    return out;
  }

  const fresh = () => ({ zones: {}, last: null, fired: {} });
  const alertMinutes = (v) => (ALERT_MINUTES.includes(Number(v)) ? Number(v) : 0);

  // A character event's zone times into `state` (one character's): each zone
  // as the game last said it, { basic, added, at } (`at` when that was so),
  // and `last`, the newest update that shows where time went: "used" (it fell:
  // you were in that zone until then) or "added" (an item added to it). `at`
  // is the event's time, for an added time that changed alone (the meter
  // stamps only the basic time). True when anything changed.
  function read(state, c, at) {
    const times = c?.contentTimes;
    if (!times || typeof times !== "object") return false;
    const addedAll = c.contentAdded && typeof c.contentAdded === "object" ? c.contentAdded : {};
    let changed = false;
    for (const { id } of ZONES) {
      const v = times[id];
      if (v == null) continue;
      const basic = Number(Array.isArray(v) ? v[0] : v);
      if (!Number.isFinite(basic) || basic < 0) continue;
      const seenAt = Array.isArray(v) && Number.isFinite(Number(v[1])) ? Number(v[1]) : at;
      const added = Math.max(0, Number(addedAll[id]) || 0);
      const old = state.zones[id];
      // Older than what is kept, or the same again.
      if (old && seenAt < old.seenAt) continue;
      if (old && seenAt === old.seenAt && basic === old.basic && added === old.added) continue;
      const when = old && seenAt === old.seenAt ? Math.max(at, seenAt) : seenAt;
      const kind = !old ? null : added > old.added ? "added" : basic + added < old.basic + old.added ? "used" : null;
      state.zones[id] = { basic, added, at: when, seenAt };
      if (kind && (!state.last || when >= state.last.at)) state.last = { zone: id, at: when, kind };
      changed = true;
    }
    return changed;
  }

  // The zone you are in (its id), or null: none while outside (`inside`
  // null), and none until the game has sent a zone's time since you went in.
  function zoneIn(state, inside) {
    if (inside?.map != null) {
      const z = ZONES.find((x) => x.map === inside.map);
      return z && state?.zones?.[z.id] ? z.id : null;
    }
    const last = state?.last;
    if (!inside || !last) return null;
    return last.at > inside.since + ENTRY_MS && state.zones[last.zone] ? last.zone : null;
  }

  // A zone's time left at `now`: { basic, added, total }, from what the game
  // last said (`seen`), running down from `from` on (the moment you went in;
  // null while you are elsewhere): the basic time first, then the added, to
  // 0. Each weekly reset since brings the basic time back up to BASIC_MAX and
  // keeps the added.
  function left(seen, now, from = null) {
    if (!seen) return null;
    let basic = seen.basic;
    let added = seen.added;
    let t = seen.at;
    const run = (until) => {
      if (from == null) return;
      const ms = Math.max(0, until - Math.max(t, from));
      const used = Math.min(basic, ms);
      basic -= used;
      added = Math.max(0, added - (ms - used));
    };
    for (const reset of weeklyResets(seen.at, now)) {
      run(reset);
      basic = Math.max(basic, BASIC_MAX);
      t = reset;
    }
    run(now);
    return { basic, added, total: basic + added };
  }

  // Each zone now: { id, name, seen (false before the game said), inside,
  // basic, added, total }.
  function zonesNow(state, inside, now) {
    const here = zoneIn(state, inside);
    return ZONES.map((z) => {
      const seen = state?.zones?.[z.id];
      const t = seen ? left(seen, now, z.id === here ? inside.since : null) : null;
      return { id: z.id, name: z.name, seen: !!seen, inside: z.id === here, basic: t?.basic ?? null, added: t?.added ?? null, total: t?.total ?? null };
    });
  }

  // The low-time alert for zone `id` at `total` left, `minutes` the setting:
  // armed again once the time is back above it (an item used) or a weekly
  // reset has passed since it went. True when it should go now (once).
  function rearm(state, id, total, minutes, now) {
    const at = state.fired[id];
    if (at == null) return false;
    if (total > minutes * 60_000 || weeklyResets(at, now).length > 0) {
      delete state.fired[id];
      return true;
    }
    return false;
  }
  function alertNow(state, id, total, minutes, now) {
    rearm(state, id, total, minutes, now);
    if (!(minutes > 0) || state.fired[id] != null || total > minutes * 60_000) return false;
    state.fired[id] = now;
    return true;
  }

  // A span as Roster writes it ("2h 4m", "45m"), in the words' units.
  function span(ms, u) {
    const m = Math.max(0, Math.round(ms / 60_000));
    if (m >= 60) return `${Math.floor(m / 60)}${u.h}${u.sep}${m % 60}${u.m}`;
    return `${m}${u.m}`;
  }

  // Wanderer's Coin (CoinOutland, item 930100052), from the Battle Royale in
  // the Outland (the game's 30 December 2026 update): at most 15,000 earned
  // a week (AbyssOutlandCoinLimit, reset with the weekly one), by a server's
  // characters together. The balance comes with the bag (the "character"
  // event's inventory, permission "events:inventory": the login's list and
  // each change), but the game sends no count of the week's as it does for
  // the Abyss Points. So the week's is what the server's characters'
  // balances rose by since the reset, as seen here: coins earned while the
  // meter was off count at the next login, unless some were spent meanwhile.
  const COIN = 930100052;
  const COIN_WEEK = 15_000;
  // A character event's coins, or null when it has no inventory.
  function coinsOf(inventory) {
    if (!Array.isArray(inventory)) return null;
    return inventory.reduce((n, s) => n + (s?.item === COIN && s.place !== "server" ? Number(s.count) || 0 : 0), 0);
  }
  // The server's week ({ n, at }, `at` the last rise) after a character's
  // balance went from `before` to `after` at `now`: the rise added, anew
  // after a weekly reset. The first balance seen (`before` null) only sets
  // the base; a fall (coins spent) adds nothing. The same object when
  // nothing was added.
  function coinWeek(week, before, after, now) {
    if (before == null || !(after > before)) return week ?? null;
    const n = week && weeklyResets(week.at, now).length === 0 ? week.n : 0;
    return { n: n + (after - before), at: now };
  }
  // The week's coins at `now`: 0 once a weekly reset has passed since.
  const coinWeekNow = (week, now) => (week && weeklyResets(week.at, now).length === 0 ? week.n : 0);

  return { ZONES, BASIC_MAX, ADDED_MAX, ENTRY_MS, ALERT_MINUTES, fresh, alertMinutes, nextWeekly, weeklyResets, read, zoneIn, left, zonesNow, rearm, alertNow, span,
    COIN, COIN_WEEK, coinsOf, coinWeek, coinWeekNow };
})();
