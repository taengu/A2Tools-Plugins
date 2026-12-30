"use strict";

window.previewPlannerReset = function (planner, build, boards, target) {
  const next = planner.validate(build);
  const affected = [];
  const refunds = {};
  let kinah = 0;
  for (const board of boards.filter(item => item.class === build.class)) {
    const selected = planner.picked(build, board);
    if (target != null && !selected.includes(target)) continue;
    const remaining = target == null ? [] : selected.filter(id => id !== target);
    const reachable = planner.reachable({ ...build, level: 999 }, board, remaining);
    const retained = remaining.filter(id => reachable.has(id));
    const retainedIds = new Set(retained);
    const removed = selected.filter(id => !retainedIds.has(id));
    if (!removed.length) continue;

    next.nodes[board.id] = retained;
    for (const node of board.nodes.filter(item => removed.includes(item.id))) {
      affected.push({ board, node });
      refunds[board.pool] = (refunds[board.pool] || 0) + node.cost;
      kinah += node.gold || 0;
    }
  }
  return { next, affected, refunds, kinah };
};
