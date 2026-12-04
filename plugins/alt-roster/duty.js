// The Duty tab: every offer on the Daily Duty board with the rewards rolled
// for it, which are taken or handed in, and the rewards added up. In game
// each offer has to be opened to see its rewards; the board the game sends
// (decoder "duty-board", see duty-logic.js) holds them all. Each character's
// last board is kept ("dutyBoards"), so it shows before the game sends it
// again. Apart from plugin.js: it shows the tab when told (RosterDuty.show)
// and hears the meter's events itself.
(() => {
  const $ = (s) => document.querySelector(`.dutyView ${s}`);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const L = globalThis.DutyLogic;
  const UI = globalThis.ROSTER_UI;
  // The game's grade colours, by DUTY_GRADES (Common, Rare, Legend, Unique,
  // Epic, Special), as its reward slots show them: grey, green, blue, gold,
  // orange, and teal for Special (soul crystals, keys, tickets, Odyle
  // energy). Legend shows as "Epic" in the English client.
  const GRADE_COLORS = ["#d6dce4", "#7ee08a", "#6fb6ff", "#f5cf6b", "#ff9f5a", "#45d6c9"];
  // The picker's sections, in order: rewardKey keys sort into them by kind.
  const SECTIONS = ["currency", "materials", "gear"];
  const STATE_WORDS = { 1: "stOpen", 2: "stTaken", 3: "stReady", 4: "stDone" };
  // A board read before the meter knew who is playing: at login the game
  // sends it several seconds before the record naming the character (22:44:31
  // board, 22:44:37 name, 2026-12-04). Filed under the character named next,
  // if soon.
  const UNFILED_FOR = 60_000;

  let lang = "en";
  let words = UI.en.duty;
  // boards: { "<name>@<server>": { name, serverId, at, reset, offers } }
  let boards = {};
  // wanted: the rewards (item ids) the player wants, a preference kept across
  // boards and characters; onlyWanted: the other offers hidden.
  // pickerOpen: the reward picker unfolded.
  let prefs = { filter: "all", totals: true, wanted: [], onlyWanted: false, pickerOpen: true, icons: true, labels: true, onlyWantedRewards: false };
  let current = null; // the character playing: { key, name, serverId }
  let shown = null; // the character whose board is on view
  let unfiled = null;
  // The meter's word on each character's duties today: key -> { serverId,
  // taken, at } (content count 0, [handed in, taken]).
  let counts = {};
  let visible = false;
  // Events wait until the kept boards are read, so none is lost under them.
  let loaded = false;
  const waiting = [];
  const once = (fn) => (...args) => (loaded ? fn(...args) : waiting.push(() => fn(...args)));

  const nf = () => new Intl.NumberFormat(lang);
  const num = (n) => nf().format(Math.round(n));
  const itemOf = (id) => {
    const it = DUTY_ITEMS[String(id)];
    return { name: it ? it[1][lang] || it[1].en : words.itemN(id), color: GRADE_COLORS[it ? it[0] : 0] };
  };
  const questOf = (o, i) => {
    const q = DUTY_QUESTS[String(o.quest)];
    return { name: (q && (q[1][lang] || q[1].en)) || words.offerN(i + 1), color: GRADE_COLORS[q ? q[0] : 0] };
  };
  const fixedOf = (quest) => DUTY_QUESTS[String(quest)]?.[2] || [];
  // What a reward counts under: gear by grade, anything else itself.
  const rewardKeyOf = (item) => L.rewardKey(item, DUTY_ITEMS);
  const gameWord = (w) => w?.[lang] || w?.en || "";
  const isGroup = (key) => typeof key === "string" && key.startsWith("gear:");
  // A reward key's name, colour, grade and picker section.
  const labelOf = (key) => {
    if (isGroup(key)) {
      const g = Number(key.slice(5));
      return { name: words.gearGroup(gameWord(DUTY_WORDS.grades[g]), gameWord(DUTY_WORDS.gear)), color: GRADE_COLORS[g] || GRADE_COLORS[0], grade: g, section: "gear" };
    }
    const it = DUTY_ITEMS[String(key)];
    return { ...itemOf(key), grade: it ? it[0] : 0, section: it?.[2] === L.KIND.currency ? "currency" : "materials" };
  };
  // Grade (highest first), then name.
  const byGradeThenName = (a, b) => b.label.grade - a.label.grade || a.label.name.localeCompare(b.label.name, lang);
  const amountText = (item, amount) => `${itemOf(item).name}${amount > 1 ? ` ${num(amount)}` : ""}`;
  const listText = (pairs) => {
    const parts = pairs.map(([item, count]) => `${num(count)} ${itemOf(item).name}`);
    return typeof Intl.ListFormat === "function" ? new Intl.ListFormat(lang, { type: "conjunction" }).format(parts) : parts.join(", ");
  };
  const now = () => a2.now?.() ?? Date.now();

  const save = () => a2.storage.set("dutyBoards", boards).catch(() => {});
  const saveCounts = () => a2.storage.set("dutyCounts", counts).catch(() => {});
  const savePrefs = () => a2.storage.set("dutyPrefs", prefs).catch(() => {});

  function translate() {
    for (const e of document.querySelectorAll(".dutyView [data-dt]")) {
      const text = words[e.dataset.dt];
      if (typeof text === "string") e.textContent = text;
    }
  }

  function renderChars() {
    const select = $(".dutyChar");
    const keys = Object.keys(boards).sort((a, b) => (boards[b].at ?? 0) - (boards[a].at ?? 0));
    if (current && !keys.includes(current.key)) keys.unshift(current.key);
    select.replaceChildren(
      ...keys.map((k) => {
        const o = el("option", null, boards[k]?.name || (current?.key === k ? current.name : k));
        o.value = k;
        return o;
      }),
    );
    select.hidden = !keys.length;
    if (shown) select.value = shown;
  }

  function renderReset(b) {
    const r = $(".dutyReset");
    if (!b || L.stale(b, now())) {
      r.textContent = "";
      return;
    }
    const mins = Math.max(0, Math.ceil((b.reset - now()) / 60000));
    r.textContent = words.resetsIn(words.dur(Math.floor(mins / 60), mins % 60));
  }

  // The game's item icons (duty-icons.js), and for a grade's gear the first
  // piece of that grade that has one.
  const ICONS = globalThis.DUTY_ICONS || [];
  const ITEM_ICONS = globalThis.DUTY_ITEM_ICONS || {};
  const gearIcon = {};
  for (const id of DUTY_REWARDS) {
    const it = DUTY_ITEMS[id];
    if (it?.[2] === L.KIND.gear && gearIcon[it[0]] == null && ITEM_ICONS[id] != null) gearIcon[it[0]] = ITEM_ICONS[id];
  }
  const short = (n) => new Intl.NumberFormat(lang, { notation: "compact", maximumFractionDigits: 1 }).format(n);
  // A reward's icon on its quality's square, as the game's slots show it,
  // with the count in the corner.
  function iconEl(key, color, count) {
    const box = el("span", "dutyIcon");
    box.style.setProperty("--g", color);
    const i = isGroup(key) ? gearIcon[Number(key.slice(5))] : ITEM_ICONS[String(key)];
    if (i != null && ICONS[i]) {
      const img = el("img");
      img.src = ICONS[i];
      img.alt = "";
      img.draggable = false;
      box.append(img);
    }
    if (count > 1) box.append(el("span", "dutyIconN", short(count)));
    return box;
  }

  function rewardChip(item, amount, chance) {
    const it = itemOf(item);
    const chip = el("li", `dutyRw${chance >= L.SURE ? " sure" : ""}${prefs.wanted.includes(rewardKeyOf(item)) ? " hit" : ""}`);
    chip.title = `${it.name}${amount > 1 ? ` ${num(amount)}` : ""}\n${words.chanceTip(L.percent(chance))}`;
    const name = el("span", "dutyRwName dutyLabel", it.name);
    name.style.setProperty("--g", it.color);
    chip.append(iconEl(item, it.color, amount), name, el("span", "dutyPct", `${L.percent(chance)}%`));
    return chip;
  }

  function render() {
    if (!visible) return;
    const b = shown ? boards[shown] : null;
    renderChars();
    renderReset(b);
    $(".dutyEmpty").hidden = !!b;
    $(".dutyBoard").hidden = !b;
    $(".dutySummary").hidden = !b;
    const stale = L.stale(b, now());
    $(".dutyStale").hidden = !b || !stale;
    if (!b) return;
    document.querySelector(".dutyView").classList.toggle("isStale", stale);

    const taken = b.offers.filter((o) => o.state !== L.STATE.open).length;
    const done = b.offers.filter((o) => o.state === L.STATE.done).length;
    const seen = b.at ? ` · ${words.seen(new Intl.DateTimeFormat(lang, { dateStyle: "short", timeStyle: "short" }).format(new Date(b.at)))}` : "";
    const rerolls = ` · ${words.rerolls(L.rerollsToday(b, now()), L.REROLLS_PER_DAY)}`;
    $(".dutySummary").textContent = words.summary(taken, done, b.offers.length) + rerolls + seen;
    // The server's limit, shared by its characters: today's board only.
    const used = stale ? 0 : L.serverDuties(boards, counts, b.serverId, b.reset);
    $(".dutyServer").textContent = words.duties(used, L.DUTIES_PER_SERVER);
    const full = used >= L.DUTIES_PER_SERVER;
    $(".dutyServer").classList.toggle("full", full);
    $(".dutyLimit").hidden = !full;
    document.querySelector(".dutyView").classList.toggle("limitReached", full);

    for (const f of document.querySelectorAll(".dutyFilters [data-filter]")) f.setAttribute("aria-selected", String(f.dataset.filter === prefs.filter));
    const offers = b.offers.map((o, i) => ({ o, i })).filter(({ o }) => L.keeps(prefs.filter, o));

    // The totals of the offers the filter keeps.
    const body = $(".dutyTotals tbody");
    body.replaceChildren();
    for (const t of L.groupedTotals(offers.map(({ o }) => o), fixedOf, rewardKeyOf)) {
      const it = labelOf(t.key);
      const on = prefs.wanted.includes(t.key);
      const tr = el("tr", on ? "hit" : null);
      const name = el("button", "dutyPick");
      name.append(el("span", "dutyLabel", it.name));
      name.title = it.name;
      name.type = "button";
      name.style.setProperty("--g", it.color);
      name.setAttribute("aria-pressed", String(on));
      // A grade's gear: its pieces on the board.
      if (isGroup(t.key)) name.title = t.items.map((item) => itemOf(item).name).sort((a, b) => a.localeCompare(b, lang)).join("\n");
      name.addEventListener("click", () => toggleWanted(t.key));
      const up = el("td", "num", num(t.upTo));
      up.title = words.average(num(t.expected));
      tr.append(el("td", "dutyName"), el("td", t.sure ? "num sure" : "num", t.sure ? num(t.sure) : "–"), up);
      name.prepend(iconEl(t.key, it.color));
      tr.firstChild.append(name);
      body.append(tr);
    }

    // The rewards wanted: every reward Duty can give (DUTY_REWARDS, from the
    // game's tables) and the ones wanted, under Currency, Materials and Gear
    // (by grade), each sorted by grade then name; the ones not on this board
    // dimmed. Folded, only the wanted ones show.
    const onBoard = new Set(L.groupedTotals(b.offers, fixedOf, rewardKeyOf).map((t) => t.key));
    const keys = new Set([...DUTY_REWARDS.map(rewardKeyOf), ...onBoard, ...prefs.wanted]);
    const entries = [...keys].map((key) => ({ key, label: labelOf(key) })).sort(byGradeThenName);
    const chip = ({ key, label }) => {
      const on = prefs.wanted.includes(key);
      const absent = !onBoard.has(key);
      const c = el("button", `dutyChip${on ? " on" : ""}${absent ? " absent" : ""}`);
      c.append(iconEl(key, label.color), el("span", "dutyChipName", label.name));
      c.type = "button";
      c.title = absent ? `${label.name}\n${words.notOffered}` : label.name;
      c.style.setProperty("--g", label.color);
      c.setAttribute("aria-pressed", String(on));
      c.addEventListener("click", (e) => {
        e.preventDefault();
        toggleWanted(key);
      });
      return c;
    };
    const sections = $(".dutySections");
    sections.replaceChildren();
    for (const s of SECTIONS) {
      const mine = entries.filter((e) => e.label.section === s);
      if (!mine.length) continue;
      const row = el("div", "dutySection");
      row.append(el("span", "dutySectionName", gameWord(DUTY_WORDS[s])));
      const grid = el("div", "dutyChips");
      grid.append(...mine.map(chip));
      row.append(grid);
      sections.append(row);
    }
    const chosen = $(".dutyChosen");
    chosen.replaceChildren(...entries.filter((e) => prefs.wanted.includes(e.key)).map(chip));
    $(".dutyWanted").open = prefs.pickerOpen;
    const anyWanted = prefs.wanted.length > 0;
    $(".dutyOnlyThese").hidden = !anyWanted;
    $(".dutyClear").hidden = !anyWanted;
    $(".dutyOnlyWanted").checked = prefs.onlyWanted;
    // Icons, labels, and each offer's rewards narrowed to the wanted ones.
    const board = $(".dutyBoard");
    board.classList.toggle("noIcons", !prefs.icons);
    board.classList.toggle("noLabels", !prefs.labels);
    $(".dutyShowIcons").checked = prefs.icons;
    $(".dutyShowLabels").checked = prefs.labels;
    $(".dutyShowWanted").checked = prefs.onlyWantedRewards;
    $(".dutyShowWanted").disabled = !anyWanted;
    $(".dutyShowWantedOpt").classList.toggle("off", !anyWanted);
    const onlyWantedRewards = anyWanted && prefs.onlyWantedRewards;
    const giving = offers.filter(({ o }) => L.wantedOf(o, prefs.wanted, fixedOf, rewardKeyOf).length).length;
    $(".dutyWantCount").textContent = anyWanted ? words.wantCount(giving, offers.length) : "";

    // The quests' fixed rewards: once when every offer gives the same.
    const shared = L.sharedFixed(b.offers, fixedOf);
    $(".dutyFixedAll").textContent = shared && shared.length ? words.fixedAll(listText(shared)) : "";
    $(".dutyFixedAll").hidden = !(shared && shared.length);

    const list = $(".dutyOffers");
    list.replaceChildren();
    const kept = offers.filter(({ o }) => !anyWanted || !prefs.onlyWanted || L.wantedOf(o, prefs.wanted, fixedOf, rewardKeyOf).length);
    if (!kept.length) list.append(el("li", "dutyNone", words.noOffers));
    for (const { o, i } of kept) {
      const q = questOf(o, i);
      const li = el("li", `dutyOffer st${o.state}${anyWanted && L.wantedOf(o, prefs.wanted, fixedOf, rewardKeyOf).length ? " want" : ""}`);
      const head = el("div", "dutyHead");
      const grade = el("span", "dutyGrade");
      grade.style.setProperty("--g", q.color);
      const name = el("span", "dutyQName", q.name);
      name.style.setProperty("--g", q.color);
      head.append(grade, name, el("span", `dutyPill st${o.state}`, words[STATE_WORDS[o.state]] || ""));
      const rewards = el("ul", "dutyRewards");
      const listed = onlyWantedRewards ? o.rewards.filter(([item]) => prefs.wanted.includes(rewardKeyOf(item))) : o.rewards;
      for (const [item, amount, chance] of listed) rewards.append(rewardChip(item, amount, chance));
      if (!listed.length) rewards.append(el("li", "dutyRwNone", words.noneWanted));
      li.append(head, rewards);
      const fixed = fixedOf(o.quest);
      if (!shared && fixed.length) li.append(el("div", "dutyFixed", `${words.fixed}: ${fixed.map(([item, count]) => amountText(item, count)).join(" · ")}`));
      list.append(li);
    }
  }

  // ----- Events -----

  // As Roster files characters: by name and server, only once both are known.
  const keyOf = (c) => {
    if (!c?.name || !c.serverId) return null;
    return { key: L.charKey(c), name: c.name, serverId: c.serverId };
  };
  // Who an event was for: the character the meter stamped it with, else the
  // one playing.
  const whoOf = (meta) => keyOf(meta?.character) || current;

  function store(who, b) {
    boards = L.keep(boards, who.key, { ...b, name: who.name, serverId: who.serverId });
    save();
  }

  a2.on("character", once((c) => {
    const who = keyOf(c);
    if (!who) return;
    const v = c.contentCounts?.[0];
    if (Array.isArray(v) && Number.isFinite(Number(v[1]))) {
      counts[who.key] = { serverId: who.serverId, taken: Number(v[1]), at: Date.now() };
      saveCounts();
    }
    const changed = current?.key !== who.key;
    current = who;
    if (changed) shown = who.key;
    if (unfiled && Date.now() - unfiled.seen <= UNFILED_FOR) store(who, unfiled.board);
    unfiled = null;
    render();
  }));

  a2.on("decoded:duty-board", once((d, meta) => {
    const who = whoOf(meta);
    const b = L.board(d, meta?.at ?? Date.now());
    if (!b) return;
    if (!who) {
      unfiled = { board: b, seen: Date.now() };
      return;
    }
    unfiled = null;
    store(who, b);
    if (!shown || shown === who.key || who.key === current?.key) shown = who.key;
    render();
  }));

  a2.on("decoded:duty-taken", once((d, meta) => {
    const who = whoOf(meta);
    const b = who && boards[who.key];
    const next = L.taken(b, d, meta?.at ?? now());
    if (!b || next === b) return;
    store(who, next);
    render();
  }));

  a2.on("decoded:duty-given-up", once((d, meta) => {
    const who = whoOf(meta);
    const b = who && boards[who.key];
    const next = L.givenUp(b, d, meta?.at ?? now());
    if (!b || next === b) return;
    store(who, next);
    render();
  }));

  a2.on("language", (code) => {
    const c = String(code || "");
    lang = UI[c] ? c : UI[c.split("-")[0]] ? c.split("-")[0] : "en";
    words = UI[lang].duty || UI.en.duty;
    translate();
    render();
  });

  $(".dutyChar").addEventListener("change", () => {
    shown = $(".dutyChar").value;
    render();
  });
  for (const f of document.querySelectorAll(".dutyFilters [data-filter]")) {
    f.addEventListener("click", () => {
      prefs.filter = f.dataset.filter;
      savePrefs();
      render();
    });
  }
  $(".dutyTotals").addEventListener("toggle", () => {
    if (prefs.totals === $(".dutyTotals").open) return;
    prefs.totals = $(".dutyTotals").open;
    savePrefs();
  });
  function toggleWanted(item) {
    prefs.wanted = L.toggleWanted(prefs.wanted, item);
    savePrefs();
    render();
  }
  $(".dutyWanted").addEventListener("toggle", () => {
    if (prefs.pickerOpen === $(".dutyWanted").open) return;
    prefs.pickerOpen = $(".dutyWanted").open;
    savePrefs();
  });
  $(".dutyOnlyWanted").addEventListener("change", () => {
    prefs.onlyWanted = $(".dutyOnlyWanted").checked;
    savePrefs();
    render();
  });
  // Icons or labels, never neither: a reward would be a blank otherwise.
  function showPart(part, on) {
    prefs[part] = on;
    if (!on) prefs[part === "icons" ? "labels" : "icons"] = true;
    savePrefs();
    render();
  }
  $(".dutyShowIcons").addEventListener("change", () => showPart("icons", $(".dutyShowIcons").checked));
  $(".dutyShowLabels").addEventListener("change", () => showPart("labels", $(".dutyShowLabels").checked));
  $(".dutyShowWanted").addEventListener("change", () => {
    prefs.onlyWantedRewards = $(".dutyShowWanted").checked;
    savePrefs();
    render();
  });
  $(".dutyClear").addEventListener("click", () => {
    prefs.wanted = [];
    prefs.onlyWanted = false;
    savePrefs();
    render();
  });

  // The time to the reset, and the day turning over.
  setInterval(render, 30_000);

  globalThis.RosterDuty = Object.freeze({
    // The tab shown (true) or another one.
    show(on) {
      visible = !!on;
      document.querySelector(".dutyView").hidden = !visible;
      render();
    },
  });

  (async () => {
    const kept = await a2.storage.get("dutyBoards").catch(() => null);
    if (kept && typeof kept === "object") boards = { ...kept, ...boards };
    const c = await a2.storage.get("dutyCounts").catch(() => null);
    if (c && typeof c === "object") counts = { ...c, ...counts };
    const p = await a2.storage.get("dutyPrefs").catch(() => null);
    if (p && typeof p === "object" && ["all", "taken", "open"].includes(p.filter)) prefs = { ...prefs, filter: p.filter };
    if (p && p.totals === false) prefs.totals = false;
    // Single gear items wanted (before gear was grouped) become their grade's.
    if (Array.isArray(p?.wanted)) prefs.wanted = L.migrateWanted(p.wanted.filter((x) => (Number.isSafeInteger(x) && x > 0) || (typeof x === "string" && /^gear:\d$/.test(x))), rewardKeyOf).slice(0, 200);
    if (p?.pickerOpen === false) prefs.pickerOpen = false;
    prefs.onlyWanted = p?.onlyWanted === true;
    prefs.icons = p?.icons !== false;
    prefs.labels = p?.labels !== false || !prefs.icons;
    prefs.onlyWantedRewards = p?.onlyWantedRewards === true;
    $(".dutyTotals").open = prefs.totals;
    if (!shown) shown = Object.keys(boards).sort((a, b) => (boards[b].at ?? 0) - (boards[a].at ?? 0))[0] ?? null;
    loaded = true;
    for (const fn of waiting.splice(0)) fn();
    translate();
    render();
  })();
})();
