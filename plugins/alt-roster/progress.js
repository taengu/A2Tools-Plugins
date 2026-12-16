(() => {
  const L = RosterProgressLogic;
  const root = document.querySelector(".progressView");
  const q = selector => root.querySelector(selector);
  const action = name => q('[data-action="' + name + '"]');
  const picker = q(".pWho"), form = q("form"), input = q("form input"), svg = q("svg");
  const now = () => a2.now?.() ?? Date.now();
  const store = RosterProgressStore.create(a2.storage, now, render);
  const source = L.source(store.observe);
  let context, key, pinned = "", metric = 0, range = 30, selected, table = false;
  let points = [], signature, confirming, options;

  function node(tag, text) {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
  }

  function plot(rows, today, date, number) {
    points = rows.map(row => ({ day: row[0], value: row[metric + 1][0] }));
    const values = points.map(p => p.value);
    const lo = Math.min(...values), hi = Math.max(...values);
    const index = selected == null ? points.length - 1 : points.findIndex(p => p.day === selected);
    const active = index < 0 ? points.length - 1 : index;
    const point = points[active];
    q(".pPlot").hidden = table || !point;
    q("table").hidden = !table || !point;
    q(".pEmpty").hidden = !!point;
    if (!point) return;
    if (table) {
      q("tbody").replaceChildren(...points.map(p => {
        const tr = node("tr", "");
        tr.append(node("td", date(p.day)), node("td", number(p.value)));
        return tr;
      }));
      return;
    }
    action("prev").disabled = active === 0;
    action("next").disabled = active === points.length - 1;
    q("output").textContent = date(point.day) + " · " + number(point.value);
    q(".pAxis").replaceChildren(node("span", date(today - (range - 1) * L.DAY)), node("span", date(today)));
    const shapes = [];
    function shape(tag, attrs) {
      const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      shapes.push(el);
    }
    for (const y of [10, 54, 98]) shape("line", { x1: 8, x2: 532, y1: y, y2: y, stroke: "var(--line)" });
    let path = "";
    for (const [i, p] of points.entries()) {
      p.x = 532 - (today - p.day) / L.DAY * 524 / (range - 1);
      p.y = hi === lo ? 54 : 98 - (p.value - lo) / (hi - lo) * 88;
      path += (p.day - points[i - 1]?.day === L.DAY ? "L" : "M") + p.x + " " + p.y;
    }
    shape("path", { d: path, fill: "none", stroke: "currentColor", "stroke-width": 2 });
    for (const p of points) shape("circle", { cx: p.x, cy: p.y, r: p === point ? 5 : 3, fill: p === point ? "var(--text)" : "currentColor" });
    svg.replaceChildren(...shapes);
  }

  function resetEdit() {
    form.hidden = true;
    confirming = null;
    q(".pConfirm").hidden = true;
    q(".pConfirm input").checked = false;
  }

  function render() {
    if (!context || root.hidden) return;
    const { current, keys, lang, t, fmt } = context();
    const { data, error, warning, dirty, clearing, revision } = store.state;
    const w = t.progress, today = L.day(now());
    const names = [t.sort.cp, t.sort.gs, w.level];
    const choices = [...new Set([...keys.filter(L.identity), ...(data?.records.map(r => r.key) || [])])];
    if (!choices.includes(pinned)) pinned = "";
    const next = pinned || (choices.includes(current) ? current : choices[0]);
    if (key !== next) {
      key = next;
      selected = null;
      resetEdit();
    }
    const list = JSON.stringify([lang, choices, current]);
    if (options !== list) {
      options = list;
      picker.replaceChildren(new Option(w.follow + " · " + (choices.includes(current) ? current : choices[0] || "—"), ""),
        ...choices.map(k => new Option(k, k)));
      picker.value = pinned;
      for (const el of root.querySelectorAll("[data-word]")) el.textContent = w[el.dataset.word];
      picker.setAttribute("aria-label", w.follow);
    }
    const status = [error, warning, dirty && "saving", data?.paused && "paused", !data && !error && "loading",
      data && !key && "noChar", data?.records.length === 48 && "capacity"].filter(Boolean);
    const statusText = [...new Set(status)].map(k => w[k]).join(" · ");
    const statusNode = q(".pStatus");
    if (statusNode.textContent !== statusText) statusNode.textContent = statusText;
    action("retry").hidden = !error;
    action("history").disabled = !data;
    action("pause").textContent = data?.paused ? w.resume : w.pause;
    action("one").disabled = !key || clearing;
    action("all").disabled = action("edit").disabled = clearing;
    q(".pData").hidden = !data || !key;
    if (confirming) q(".pConfirm strong").textContent = w.confirm + " · " + (confirming === "*" ? w.all : confirming);
    if (!data || !key) return;
    const sig = JSON.stringify([list, key, metric, range, table, selected, today, revision]);
    if (sig === signature) return;
    signature = sig;
    const record = data.records.find(r => r.key === key);
    const date = at => new Date(at).toLocaleDateString(lang, { timeZone: "UTC" });
    const stamp = at => new Date(at).toLocaleString(lang, { timeZone: "UTC" }) + " UTC";
    const number = fmt.format;
    const signed = new Intl.NumberFormat(lang, { signDisplay: "exceptZero" });
    for (const b of root.querySelectorAll("[data-metric]")) {
      const i = +b.dataset.metric, pair = L.latest(record, i);
      b.setAttribute("aria-pressed", String(metric === i));
      b.replaceChildren(names[i], node("b", pair ? number(pair[0]) : "—"),
        node("small", !pair ? w.absent : L.day(pair[1]) === today ? w.observed : w.stale));
    }
    const last = L.latest(record, metric);
    q(".pStamp").textContent = last ? w.report + " · " + stamp(last[1]) : w.wait;
    q(".pCompare").replaceChildren(...L.comparisons(record, metric).map(({ start, end, delta }, i) => {
      const cell = node("div", [w.day, w.week, w.month][i]);
      cell.append(node("b", delta === null ? "—" : signed.format(delta)), node("small", date(start) + " → " + date(end)));
      return cell;
    }));
    for (const b of root.querySelectorAll("[data-range]")) {
      b.textContent = b.dataset.range + " " + w.days;
      b.setAttribute("aria-pressed", String(range === +b.dataset.range));
    }
    action("table").setAttribute("aria-pressed", String(table));
    action("prev").setAttribute("aria-label", w.prev);
    action("next").setAttribute("aria-label", w.next);
    const label = names[metric];
    svg.setAttribute("aria-label", label + " · " + date(today - (range - 1) * L.DAY) + " → " + date(today));
    q("th:last-child").textContent = label;
    q(".pEmpty").textContent = w.empty;
    const rows = (record?.days || []).filter(r => r[metric + 1] && r[0] <= today && today - r[0] < range * L.DAY);
    plot(rows, today, date, number);
    const g = record?.goals[metric];
    q(".pGoal").textContent = w.goal + " · " + (g ? number(g.target) : "—") +
      (g && last ? " · " + w.left + " " + number(Math.max(0, g.target - last[0])) : "") + (g?.met ? " · " + w.met : "");
    q("ol").replaceChildren(...(record?.milestones || []).slice().reverse().map(([i, value, , at]) =>
      node("li", names[i] + " · " + number(value) + " · " + stamp(at))));
    q("summary").textContent = w.milestones + " (" + (record?.milestones.length || 0) + ")";
  }

  picker.onchange = () => { pinned = picker.value; render(); };
  form.onsubmit = e => {
    e.preventDefault();
    if (store.goal(key, metric, Number(input.value))) {
      form.hidden = true;
      action("edit").focus();
    }
  };
  function step(direction) {
    let i = points.findIndex(p => p.day === selected);
    if (i < 0) i = points.length - 1;
    if (points[i + direction]) selected = points[i + direction].day;
    render();
  }
  svg.onkeydown = e => {
    if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.preventDefault();
      step(e.key === "ArrowLeft" ? -1 : 1);
    }
  };
  svg.onclick = e => {
    const box = svg.getBoundingClientRect();
    const x = (e.clientX - box.left) * 540 / box.width;
    selected = points.reduce((a, b) => Math.abs(a.x - x) < Math.abs(b.x - x) ? a : b).day;
    render();
  };
  root.onclick = e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.metric) {
      metric = +b.dataset.metric;
      selected = null;
      form.hidden = true;
    }
    if (b.dataset.range) {
      range = +b.dataset.range;
      selected = null;
    }
    switch (b.dataset.action) {
      case "prev": return step(-1);
      case "next": return step(1);
      case "table": table = !table; break;
      case "edit":
        form.hidden = false;
        input.value = store.state.data.records.find(r => r.key === key)?.goals[metric]?.target || "";
        input.focus();
        break;
      case "dismiss": form.hidden = true; action("edit").focus(); break;
      case "history":
        resetEdit();
        q(".pManage").hidden = !q(".pManage").hidden;
        b.setAttribute("aria-expanded", String(!q(".pManage").hidden));
        break;
      case "pause": store.pause(); break;
      case "retry": store.retry(); break;
      case "one":
      case "all":
        resetEdit();
        confirming = b.dataset.action === "one" ? key : "*";
        q(".pConfirm").hidden = false;
        action("cancel").focus();
        break;
      case "cancel":
        action(confirming === "*" ? "all" : "one").focus();
        resetEdit();
        break;
      case "erase":
        if (confirming) store.clear(confirming === "*" ? null : confirming, q(".pConfirm input").checked);
        resetEdit();
        selected = null;
        break;
    }
    render();
  };
  window.addEventListener("pagehide", store.flush);
  document.addEventListener("visibilitychange", () => { if (document.hidden) store.flush(); });
  globalThis.RosterProgress = {
    start(getContext, removed) { context = getContext; store.load(removed); },
    character(key, c) { source.character(key, c, now()); },
    game: source.game, tick: store.tick, render,
    has(id) { return !store.state.data || store.state.data.records.some(r => r.key === id); },
    remove(id) { store.clear(id, true); },
  };
})();
