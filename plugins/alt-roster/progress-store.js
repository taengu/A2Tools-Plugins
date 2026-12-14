(() => {
  const L = RosterProgressLogic;
  const KEY = "rosterProgress";

  function create(storage, now, notify) {
    let data, reading = false, error, warning, pending = [], timer, attempts = 0;
    let revision = 0, saved = 0, writing = false, clearing = 0, lastTime = 0;
    const removals = new Set();
    const blocked = new Set();

    function changed(urgent = false) {
      revision++;
      if (urgent) flush();
      else timer ??= setTimeout(flush, 400);
      notify();
    }

    async function flush() {
      clearTimeout(timer);
      timer = undefined;
      if (writing || !data || saved === revision) return;
      const ticket = revision;
      writing = true;
      try {
        const serialized = JSON.stringify(data);
        if (new TextEncoder().encode(serialized).length > L.LIMIT) {
          error = "size";
          return;
        }
        // SDK serializes synchronously. Snapshot also isolates delayed adapters.
        await storage.set(KEY, JSON.parse(serialized));
        saved = ticket;
        if (saved >= clearing) {
          blocked.clear();
          clearing = 0;
        }
        error = null;
        attempts = 0;
      } catch {
        error = "failed";
        if (attempts < 3) timer ??= setTimeout(flush, 1000 * 2 ** attempts++);
      } finally {
        writing = false;
        if (revision > ticket) flush();
        notify();
      }
    }

    function tick() {
      if (!data) return;
      const at = now();
      if (!L.time(at) || at < lastTime || (lastTime && at - lastTime > 90 * L.DAY)) {
        warning = "clock";
        return false;
      }
      if (warning === "clock") warning = null;
      const reset = L.day(at) !== L.day(lastTime);
      lastTime = at;
      if (reset && L.expire(data, at)) changed();
      return true;
    }

    function observe(event) {
      if (removals.has(event.key) || blocked.has(event.key) || blocked.has("*")) return;
      if (!data) {
        if (pending.length === 64) {
          pending.shift();
          warning = "gap";
        }
        pending.push(event);
        return;
      }
      if (!tick() || event.at > lastTime || L.day(event.at) < L.day(lastTime) - 89 * L.DAY) return;
      const result = L.observe(data, event);
      if (result === "changed") changed();
      else if (result) {
        warning = result;
        notify();
      }
    }

    function clear(key, goals) {
      pending = pending.filter(e => key && e.key !== key);
      if (!data) {
        if (key) removals.add(key);
        return;
      }
      L.erase(data, key, goals);
      blocked.add(key || "*");
      clearing = revision + 1;
      warning = null;
      changed(true);
    }

    async function load(removed = []) {
      if (reading || data) return;
      for (const key of removed) removals.add(key);
      reading = true;
      error = null;
      notify();
      try {
        const raw = await storage.get(KEY);
        const next = raw === null ? L.empty() : raw;
        error = L.validate(next);
        if (!error) data = next;
      } catch {
        error = "unreadable";
      } finally {
        reading = false;
      }
      if (data) {
        pending = pending.filter(e => !removals.has(e.key));
        for (const key of removals) {
          if (data.records.some(r => r.key === key)) clear(key, true);
        }
        removals.clear();
        for (const r of data.records) {
          for (const row of r.days) for (const pair of row.slice(1)) lastTime = Math.max(lastTime, pair?.[1] || 0);
          for (const g of r.goals) lastTime = Math.max(lastTime, g?.at || 0, g?.crossed || 0);
          for (const m of r.milestones) lastTime = Math.max(lastTime, m[3]);
        }
        // Expire normally across launches. A future timestamp suspends capture.
        if (lastTime <= now()) lastTime = 0;
        tick();
        for (const event of pending.splice(0)) observe(event);
      }
      notify();
    }

    return {
      load, observe, clear, tick, flush,
      retry() {
        attempts = 0;
        return data ? flush() : load();
      },
      goal(key, metric, value) {
        if (!tick() || clearing) return;
        const result = L.goal(data, key, metric, value, now());
        if (result === "changed") {
          if (warning === "invalid") warning = null;
          changed();
        } else { warning = result; notify(); }
        return result === "changed";
      },
      pause() {
        if (!data) return;
        data.paused = !data.paused;
        changed(true);
      },
      get state() {
        return { data, error, warning, clearing: !!clearing, dirty: revision !== saved, revision };
      },
    };
  }
  globalThis.RosterProgressStore = { create };
})();
