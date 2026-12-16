// All timestamps are receipt times. Rows are [gameDay, CP, GS, level],
// where each metric is null or [value, receivedAt].
(() => {
  const DAY = 86400000, LIMIT = 768 * 1024;
  const day = at => RosterLogic.nextDaily(at) - DAY;
  const positive = n => Number.isSafeInteger(n) && n > 0;
  const time = n => positive(n) && n < 8640000000000000;
  const identity = key => typeof key === "string" && key.length <= 128 && /^\S+@[1-9]\d*$/.test(key);
  const bytes = value => new TextEncoder().encode(JSON.stringify(value)).length;
  const empty = () => ({ version: 1, paused: false, records: [] });
  const triple = () => [null, null, null];

  // The host compares the entire local profile, including currencies and
  // timers. Neither a hello nor a change of identity proves a measurement.
  function source(accept) {
    let running = false, key, previous;
    return {
      game(on) {
        if (running && on !== true) key = null;
        running = on === true;
      },
      character(id, c, at) {
        if (!identity(id) || !positive(c?.serverId) || !id.endsWith("@" + c.serverId) || !time(at)) {
          key = null;
          return;
        }
        if (key !== id) previous = triple();
        const values = [c.combatPower, c.gearScore, c.level].map((v, i) => {
          if (!positive(v)) return null;
          const changed = key === id && previous[i] !== v;
          previous[i] = v;
          return changed ? v : null;
        });
        key = id;
        if (running && values.some(positive)) accept({ key, values, at });
      },
    };
  }

  function latestOnOrBefore(record, metricIndex, start) {
    const rows = record?.days || [];
    // A newer row may contain only other metrics.
    for (let j = rows.length - 1; j >= 0; j--) {
      const row = rows[j];
      if (row[0] <= start && row[metricIndex + 1]) return row[metricIndex + 1];
    }
    return null;
  }

  function latest(record, i) {
    return latestOnOrBefore(record, i, Infinity);
  }

  function comparisons(record, i) {
    const pair = latest(record, i);
    if (!pair) return [];
    const end = day(pair[1]), d = new Date(end);
    const y = d.getUTCFullYear(), m = d.getUTCMonth();
    const date = Math.min(d.getUTCDate(), new Date(Date.UTC(y, m, 0)).getUTCDate());
    return [end - DAY, end - 7 * DAY, Date.UTC(y, m - 1, date, 7)].map(start => {
      const before = latestOnOrBefore(record, i, start);
      return { start, end, delta: before ? pair[0] - before[0] : null };
    });
  }

  function ensure(data, key) {
    let r = data.records.find(r => r.key === key);
    if (!r && data.records.length < 48 && identity(key)) {
      r = { key, days: [], goals: triple(), milestones: [] };
      data.records.push(r);
    }
    return r;
  }

  function goal(data, key, i, target, at) {
    if (!positive(target) || !time(at)) return "invalid";
    const r = ensure(data, key);
    if (!r) return "capacity";
    const value = latest(r, i)?.[0];
    r.goals[i] = { target, at, below: value < target, met: value >= target, crossed: null };
    return "changed";
  }

  function observe(data, { key, values, at }) {
    if (data.paused || !time(at) || !values.some(positive) || !identity(key)) return;
    const r = ensure(data, key);
    if (!r) return "capacity";
    const start = day(at);
    let row = r.days.at(-1);
    if (row?.[0] > start) return "clock";
    let changed = false, rollback = false;
    values.forEach((v, i) => {
      if (!positive(v)) return;
      const last = latest(r, i);
      const g = r.goals[i];
      if (last?.[1] > at || g?.at > at || g?.crossed > at) {
        rollback = true;
        return;
      }
      if (last?.[1] === at && last[0] === v) return;
      if (row?.[0] !== start) {
        row = [start, ...triple()];
        r.days = r.days.filter(d => d[0] >= start - 89 * DAY);
        r.days.push(row);
      }
      row[i + 1] = [v, at];
      changed = true;
      if (!g || g.met || g.crossed) return;
      if (v < g.target) g.below = true;
      else if (g.below) {
        g.crossed = at;
        r.milestones.push([i, g.target, g.at, at]);
        if (r.milestones.length > 12) r.milestones.shift();
      }
    });
    if (changed) return "changed";
    if (rollback) return "clock";
  }

  function erase(data, key, removeGoals) {
    data.records = data.records.filter(r => {
      if (key && r.key !== key) return true;
      if (removeGoals || !r.goals.some(Boolean)) return false;
      r.days = [];
      r.milestones = [];
      r.goals = r.goals.map(g => g && ({ target: g.target, at: g.at, below: false, met: false, crossed: null }));
      return true;
    });
  }

  function expire(data, now) {
    let changed = false;
    const cutoff = day(now) - 89 * DAY;
    data.records = data.records.filter(r => {
      if (r.days[0]?.[0] < cutoff) {
        r.days = r.days.filter(row => row[0] >= cutoff);
        changed = true;
      }
      return r.days.length || r.goals.some(Boolean) || r.milestones.length;
    });
    return changed;
  }

  // Reject unknown fields as well as malformed tuples. Never normalize a
  // partially readable store into something the next write could destroy.
  function validate(data) {
    if (data?.version !== 1) return "schema";
    if (bytes(data) > LIMIT) return "size";
    const shape = (obj, n) => obj && typeof obj === "object" && !Array.isArray(obj) && Object.keys(obj).length === n;
    const list = (a, n) => Array.isArray(a) && a.length === n;
    const keys = new Set();
    if (!shape(data, 3) || typeof data.paused !== "boolean" || !Array.isArray(data.records) || data.records.length > 48) return "corrupt";
    for (const r of data.records) {
      if (!shape(r, 4) || !identity(r.key) || keys.has(r.key) || !Array.isArray(r.days) || r.days.length > 90 ||
          !list(r.goals, 3) || !Array.isArray(r.milestones) || r.milestones.length > 12) return "corrupt";
      keys.add(r.key);
      let prev = 0;
      for (const row of r.days) {
        if (!list(row, 4) || !time(row[0]) || row[0] !== day(row[0]) || row[0] <= prev || !row.slice(1).some(Boolean)) return "corrupt";
        prev = row[0];
        for (const p of row.slice(1)) if (p !== null && !(list(p, 2) && positive(p[0]) && time(p[1]) && day(p[1]) === prev)) return "corrupt";
      }
      for (const g of r.goals) if (g !== null && !(shape(g, 5) && positive(g.target) && time(g.at) &&
        typeof g.below === "boolean" && typeof g.met === "boolean" && !(g.met && g.below) &&
        (g.crossed === null || (g.below && time(g.crossed) && g.crossed >= g.at)))) return "corrupt";
      for (const m of r.milestones) if (!(list(m, 4) && [0, 1, 2].includes(m[0]) && positive(m[1]) &&
        time(m[2]) && time(m[3]) && m[3] >= m[2])) return "corrupt";
    }
    return null;
  }

  globalThis.RosterProgressLogic = { DAY, LIMIT, day, bytes, identity, time, empty, source, latest, comparisons, goal, observe, erase, expire, validate };
})();
