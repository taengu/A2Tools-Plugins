(() => {
  const { classes, snapshot, visibleRows, remainingTime } = window.partyRequestLogic;
  const status = document.getElementById("status");
  const filters = document.getElementById("filters");
  const job = document.getElementById("class");
  const role = document.getElementById("role");
  const sort = document.getElementById("sort");
  const requests = document.getElementById("requests");
  const number = new Intl.NumberFormat();
  let rows = [];
  let receiving = false;
  let countdownTimer;

  for (const [key, [label]] of Object.entries(classes)) job.add(new Option(label, key));

  function render() {
    const anyPower = rows.some((row) => row.combatPower !== null);
    sort.disabled = !anyPower;
    filters.hidden = false;
    const visible = visibleRows(rows, job.value, role.value, anyPower ? sort.value : "");
    status.textContent = rows.length
      ? `${visible.length} of ${rows.length} pending`
      : "No pending applications.";

    clearInterval(countdownTimer);
    const clocks = [];
    requests.replaceChildren(...visible.map((row) => {
      const item = document.createElement("li");
      const identity = document.createElement("div");
      const name = document.createElement("strong");
      const details = document.createElement("span");
      name.textContent = row.name ?? "Name hidden";
      if (row.name) name.title = row.name;
      details.textContent = [
        classes[row.class]?.[0] ?? "Class unknown",
        row.level === null ? null : `Lv. ${number.format(row.level)}`,
      ].filter(Boolean).join(" · ");
      identity.append(name, details);
      item.append(identity);
      const stats = document.createElement("div");
      stats.className = "stats";
      if (anyPower) {
        const power = document.createElement("span");
        power.className = "power";
        power.textContent = row.combatPower === null ? "CP unavailable" : `${number.format(row.combatPower)} CP`;
        stats.append(power);
      }
      const time = document.createElement("span");
      if (row.deadline === null) time.textContent = remainingTime(null);
      else clocks.push({ time, deadline: row.deadline });
      stats.append(time);
      item.append(stats);
      return item;
    }));

    if (clocks.length) {
      const updateClocks = () => {
        const now = window.a2.now?.() ?? Date.now();
        for (const { time, deadline } of clocks) time.textContent = remainingTime(deadline, now);
        if (clocks.every(({ deadline }) => deadline <= now)) clearInterval(countdownTimer);
      };
      countdownTimer = setInterval(updateClocks, 250);
      updateClocks();
    }
  }

  function unavailable() {
    if (!receiving) status.textContent = "Party applications require a Meter version with Party Requests SDK support.";
  }

  for (const control of [job, role, sort]) control.addEventListener("change", render);
  const sdk = window.a2;
  if (!sdk || typeof sdk.on !== "function" || typeof sdk.ready !== "function") {
    unavailable();
    return;
  }

  // Older hosts silently ignore this event. An empty snapshot still proves
  // support, and a late snapshot replaces the fallback message.
  const timeout = setTimeout(unavailable, 3000);
  sdk.on("partyRequests", (data) => {
    if (!Array.isArray(data)) return;
    receiving = true;
    clearTimeout(timeout);
    rows = snapshot(data);
    render();
  });
  Promise.resolve(sdk.ready()).catch(unavailable);
})();
