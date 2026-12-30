"use strict";

window.createPlanner = function (data) {
  const boards = new Map(data.boards.map(board => [board.id, board]));
  const graphs = new Map(data.boards.map(board => {
    const cells = new Map(board.nodes.map(node => [node.r + "," + node.c, node]));
    const neighbors = new Map(board.nodes.map(({ id, r, c }) => [id,
      [[r-1,c], [r+1,c], [r,c-1], [r,c+1]].map(cell => cells.get(cell.join(","))).filter(Boolean)]));
    return [board.id, { neighbors, start: board.nodes.find(node => node.t === "Start") }];
  }));
  const eligible = (board, node, level) => level >= Math.max(board.level, node.lv || 0);
  const free = node => node.auto || node.t === "Start";
  const picked = (build, board) => build.nodes[board.id] || [];

  function reachable(build, board, ids = picked(build, board)) {
    const { start, neighbors } = graphs.get(board.id);
    if (!eligible(board, start, build.level)) return new Set();
    const selected = new Set(ids);
    const seen = new Set([start.id]);
    const queue = [start];
    for (const node of queue) {
      for (const next of neighbors.get(node.id)) {
        if (seen.has(next.id) || !eligible(board, next, build.level)) continue;
        if (!free(next) && !selected.has(next.id)) continue;
        seen.add(next.id);
        queue.push(next);
      }
    }
    return seen;
  }

  function totals(build) {
    const spent = {}, stats = {}, skills = {};
    let gold = 0;
    for (const board of data.boards.filter(board => board.class === build.class)) {
      const active = reachable(build, board);
      for (const node of board.nodes) {
        if (!active.has(node.id)) continue;
        if (!free(node)) {
          spent[board.pool] = (spent[board.pool] || 0) + node.cost;
          gold += node.gold || 0;
        }
        for (const [key, value] of node.stats || []) stats[key] = (stats[key] || 0) + value;
        if (node.skill) {
          const [key, value] = node.skill;
          skills[key] = (skills[key] || 0) + value;
        }
      }
    }
    return { spent, stats, skills, gold };
  }

  function path(build, board, target) {
    const active = reachable(build, board);
    if (!active.size) return null;
    const selected = new Set(picked(build, board));
    const { neighbors } = graphs.get(board.id);
    const distance = new Map([...active].map(id => [id, 0]));
    const previous = new Map();
    const pending = new Set(active);
    while (pending.size) {
      const id = [...pending].reduce((best, next) => distance.get(next) < distance.get(best) ? next : best);
      pending.delete(id);
      if (id === target) {
        const ids = [];
        for (let cursor = id; !active.has(cursor); cursor = previous.get(cursor)) {
          const node = board.nodes.find(node => node.id === cursor);
          if (!free(node) && !selected.has(cursor)) ids.unshift(cursor);
        }
        return { ids, cost: distance.get(id) };
      }
      for (const next of neighbors.get(id)) {
        if (!eligible(board, next, build.level)) continue;
        const cost = distance.get(id) + (free(next) || selected.has(next.id) ? 0 : next.cost);
        if (cost >= (distance.get(next.id) ?? Infinity)) continue;
        distance.set(next.id, cost);
        previous.set(next.id, id);
        pending.add(next.id);
      }
    }
    return null;
  }

  const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const safeKey = key => !["__proto__", "constructor", "prototype"].includes(key);

  function reserved(build) {
    return totals({ ...build, level: 999 }).spent;
  }

  function validate(value, migrate = false, warnings = new Set()) {
    if (!object(value) || value.v !== 1 || !data.boards.some(board => board.class === value.class) ||
        !Number.isInteger(value.level) || value.level < 1 || value.level > 999 ||
        !object(value.nodes) || !object(value.budgets) ||
        ![value, value.nodes, value.budgets].every(group => Object.keys(group).every(safeKey))) throw Error("build");
    const build = { v: 1, client: data.client || "", class: value.class, level: value.level, budgets: {}, nodes: {} };
    for (const [pool, budget] of Object.entries(value.budgets)) {
      if (!Number.isInteger(budget) || budget < 0) throw Error("budget");
      if (!Object.hasOwn(data.pools, pool)) {
        if (!migrate) throw Error("budget");
        warnings.add("adjusted");
      }
    }
    for (const [pool, { max }] of Object.entries(data.pools)) {
      const budget = value.budgets[pool] ?? max;
      if (budget > max) {
        if (!migrate) throw Error("budget");
        warnings.add("adjusted");
      }
      build.budgets[pool] = Math.min(max, budget);
    }
    const spent = {};
    for (const [key, ids] of Object.entries(value.nodes)) {
      if (!/^[1-9][0-9]*$/.test(key) || !Array.isArray(ids) ||
          ids.some(id => !Number.isSafeInteger(id) || id < 1) || new Set(ids).size !== ids.length) throw Error("node");
      const board = boards.get(Number(key));
      if (!board || board.class !== build.class) {
        if (!migrate) throw Error("board");
        warnings.add("adjusted");
        continue;
      }
      const paid = new Map(board.nodes.filter(node => !free(node)).map(node => [node.id, node.cost]));
      if (!migrate) {
        const active = reachable({ ...build, level: 999 }, board, ids);
        if (ids.some(id => !paid.has(id) || !active.has(id))) throw Error("node");
        build.nodes[key] = [...ids];
        continue;
      }

      const kept = [];
      const selected = new Set(ids);
      const { start, neighbors } = graphs.get(board.id);
      const visited = new Set([start.id]);
      const queue = [start];
      for (const node of queue) {
        for (const next of neighbors.get(node.id)) {
          if (visited.has(next.id)) continue;
          visited.add(next.id);
          if (!free(next)) {
            if (!selected.has(next.id)) continue;
            const total = (spent[board.pool] || 0) + next.cost;
            if (total > build.budgets[board.pool]) continue;
            spent[board.pool] = total;
            kept.push(next.id);
          }
          queue.push(next);
        }
      }
      if (kept.length !== ids.length) warnings.add("adjusted");
      build.nodes[key] = kept;
    }
    const committed = reserved(build);
    if (Object.keys(committed).some(pool => committed[pool] > build.budgets[pool])) throw Error("budget");
    return build;
  }

  return {
    reachable, totals, reserved, path, eligible, free, picked, validate,
    create: (className, level = 45) => validate({ v: 1, class: className, level, budgets: {}, nodes: {} }),
    encode: build => "DAEV1." + btoa(JSON.stringify(validate(build)).replace(/[^\x00-\x7f]/g, char =>
      "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"))).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_"),
    decode(code) {
      if (code.length > 32000 || !/^DAEV1\.[A-Za-z0-9_-]+$/.test(code)) throw Error("code");
      const value = JSON.parse(atob(code.slice(6).replace(/-/g, "+").replace(/_/g, "/")));
      if (!object(value) || (Object.hasOwn(value, "client") && typeof value.client !== "string")) throw Error("client");
      const warnings = new Set();
      if (!Object.hasOwn(value, "client")) warnings.add("legacy");
      else if (value.client !== (data.client || "")) warnings.add("client");
      let build;
      try { build = validate(value); }
      catch { build = validate(value, true, warnings); }
      return { build, warnings: [...warnings] };
    }
  };
};
