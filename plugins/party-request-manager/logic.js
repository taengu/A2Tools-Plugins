(() => {
  const classes = Object.freeze({
    assassin: ["Assassin", "damage"],
    chanter: ["Chanter", "support"],
    cleric: ["Cleric", "support"],
    elementalist: ["Spiritmaster", "damage"],
    fighter: ["Fighter", null],
    gladiator: ["Gladiator", "damage"],
    ranger: ["Ranger", "damage"],
    sorcerer: ["Sorcerer", "damage"],
    templar: ["Templar", "tank"],
  });

  function stat(value) {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }

  function snapshot(rows) {
    return rows.map((row) => ({
      name: typeof row?.name === "string" && row.name.trim() ? row.name : null,
      class: Object.hasOwn(classes, row?.class) ? row.class : null,
      level: stat(row?.level),
      combatPower: stat(row?.combatPower),
      deadline: stat(row?.deadline),
    }));
  }

  function visibleRows(rows, job, role, sort) {
    const filtered = rows.filter((row) =>
      (!job || row.class === job) && (!role || classes[row.class]?.[1] === role)
    );
    if (!sort) return filtered;
    return filtered.sort((a, b) => {
      if (a.combatPower === b.combatPower) return 0;
      if (a.combatPower === null) return 1;
      if (b.combatPower === null) return -1;
      return sort === "asc" ? a.combatPower - b.combatPower : b.combatPower - a.combatPower;
    });
  }

  function remainingTime(deadline, now) {
    return deadline === null ? "Time unavailable" : `${Math.max(0, Math.ceil((deadline - now) / 1000))}s left`;
  }

  const logic = { classes, snapshot, visibleRows, remainingTime };
  if (typeof module !== "undefined") module.exports = logic;
  else window.partyRequestLogic = logic;
})();
