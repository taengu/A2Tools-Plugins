// Daily Duty: every offer on the Duty board with the rewards rolled for it,
// which are taken or handed in, and the rewards added up. In game each offer
// has to be opened to see its rewards; the board the game sends (decoder
// "duty-board", see logic.js) holds them all. Each character's last board is
// kept, so it shows before the game sends it again.
const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const L = globalThis.DutyLogic;
// The game's grade colours, by DUTY_GRADES: Common, Rare, Legend, Unique,
// Epic, Special.
const GRADE_COLORS = ["#e8edf3", "#7ee08a", "#6fb6ff", "#f5cf6b", "#ff9f5a", "#e59bff"];
const STATE_WORDS = { 1: "stOpen", 2: "stTaken", 3: "stReady", 4: "stDone" };

let lang = "en";
let words = DUTY_UI.en;
// boards: { "<name>@<server>": { name, serverId, at, reset, offers } }
let boards = {};
let prefs = { filter: "all", totals: true };
let current = null; // the character playing: { key, name, serverId }
let shown = null; // the character whose board is on view
let onlyItem = null; // the reward the offers are narrowed to
let compact = false;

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
const amountText = (item, amount) => `${itemOf(item).name}${amount > 1 ? ` ${num(amount)}` : ""}`;
const listText = (pairs) => {
  const parts = pairs.map(([item, count]) => `${num(count)} ${itemOf(item).name}`);
  return typeof Intl.ListFormat === "function" ? new Intl.ListFormat(lang, { type: "conjunction" }).format(parts) : parts.join(", ");
};
const now = () => a2.now?.() ?? Date.now();

const save = () => a2.storage.set("boards", boards).catch(() => {});

function translate() {
  for (const e of document.querySelectorAll("[data-t]")) {
    const text = words[e.dataset.t];
    if (typeof text === "string") e.textContent = text;
  }
}

function renderChars() {
  const select = $(".char");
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
  const r = $(".reset");
  if (!b || L.stale(b, now())) {
    r.textContent = "";
    return;
  }
  const mins = Math.max(0, Math.ceil((b.reset - now()) / 60000));
  r.textContent = words.resetsIn(words.dur(Math.floor(mins / 60), mins % 60));
}

function rewardChip(item, amount, chance) {
  const it = itemOf(item);
  const chip = el("li", `rw${chance >= L.SURE ? " sure" : ""}${onlyItem === item ? " hit" : ""}`);
  chip.title = words.chanceTip(L.percent(chance));
  const name = el("span", "rwName", it.name);
  name.style.setProperty("--g", it.color);
  chip.append(name);
  if (amount > 1) chip.append(el("span", "amt", num(amount)));
  chip.append(el("span", "pct", `${L.percent(chance)}%`));
  return chip;
}

function render() {
  const b = shown ? boards[shown] : null;
  renderChars();
  renderReset(b);
  $(".empty").hidden = !!b;
  $(".board").hidden = !b;
  $(".summary").hidden = !b;
  const stale = L.stale(b, now());
  $(".stale").hidden = !b || !stale;
  if (!b) return;
  document.body.classList.toggle("isStale", stale);
  document.body.classList.toggle("compact", compact);

  const taken = b.offers.filter((o) => o.state !== L.STATE.open).length;
  const done = b.offers.filter((o) => o.state === L.STATE.done).length;
  const seen = b.at ? ` · ${words.seen(new Intl.DateTimeFormat(lang, { dateStyle: "short", timeStyle: "short" }).format(new Date(b.at)))}` : "";
  $(".summary").textContent = words.summary(taken, done, b.offers.length) + seen;

  for (const f of document.querySelectorAll(".filters [data-filter]")) f.setAttribute("aria-selected", String(f.dataset.filter === prefs.filter));
  const offers = b.offers.map((o, i) => ({ o, i })).filter(({ o }) => L.keeps(prefs.filter, o));

  // The totals of the offers the filter keeps.
  const body = $(".totals tbody");
  body.replaceChildren();
  for (const t of L.totals(offers.map(({ o }) => o), fixedOf)) {
    const it = itemOf(t.item);
    const tr = el("tr", onlyItem === t.item ? "hit" : null);
    const name = el("button", "pick", it.name);
    name.type = "button";
    name.style.setProperty("--g", it.color);
    name.addEventListener("click", () => {
      onlyItem = onlyItem === t.item ? null : t.item;
      render();
    });
    const up = el("td", "n", num(t.upTo));
    up.title = words.average(num(t.expected));
    tr.append(el("td", "name"), el("td", t.sure ? "n sure" : "n", t.sure ? num(t.sure) : "–"), up);
    tr.firstChild.append(name);
    body.append(tr);
  }

  const only = $(".only");
  only.hidden = onlyItem == null;
  if (onlyItem != null) $(".onlyText").textContent = words.only(itemOf(onlyItem).name);

  // The quests' fixed rewards: once when every offer gives the same.
  const shared = L.sharedFixed(b.offers, fixedOf);
  $(".fixedAll").textContent = shared && shared.length ? words.fixedAll(listText(shared)) : "";
  $(".fixedAll").hidden = !(shared && shared.length);

  const list = $(".offers");
  list.replaceChildren();
  const visible = offers.filter(({ o }) => onlyItem == null || o.rewards.some(([item]) => item === onlyItem) || fixedOf(o.quest).some(([item]) => item === onlyItem));
  if (!visible.length) list.append(el("li", "none", words.noOffers));
  for (const { o, i } of visible) {
    const q = questOf(o, i);
    const li = el("li", `offer st${o.state}`);
    const head = el("div", "head");
    const grade = el("span", "grade");
    grade.style.setProperty("--g", q.color);
    const name = el("span", "qName", q.name);
    name.style.setProperty("--g", q.color);
    head.append(grade, name, el("span", `pill st${o.state}`, words[STATE_WORDS[o.state]] || ""));
    const rewards = el("ul", "rewards");
    for (const [item, amount, chance] of o.rewards) rewards.append(rewardChip(item, amount, chance));
    li.append(head, rewards);
    const fixed = fixedOf(o.quest);
    if (!shared && fixed.length) li.append(el("div", "fixed", `${words.fixed}: ${fixed.map(([item, count]) => amountText(item, count)).join(" · ")}`));
    list.append(li);
  }
}

// ----- Events -----

const keyOf = (c) => {
  const key = L.charKey(c);
  return key ? { key, name: c.name, serverId: c.serverId ?? null } : null;
};
// Who an event was for: the character the meter stamped it with, else the
// one playing.
const whoOf = (meta) => keyOf(meta?.character) || current;

function store(who, b) {
  boards = L.keep(boards, who.key, { ...b, name: who.name, serverId: who.serverId });
  save();
}

// A board read before the meter knew who is playing: at login the game sends
// it several seconds before the record naming the character (22:44:31 board,
// 22:44:37 name, 2026-12-04). Filed under the character named next, if soon.
let unfiled = null;
const UNFILED_FOR = 60_000;

a2.on("character", (c) => {
  const who = keyOf(c);
  if (!who) return;
  const changed = current?.key !== who.key;
  current = who;
  if (changed) {
    shown = who.key;
    onlyItem = null;
  }
  if (unfiled && Date.now() - unfiled.seen <= UNFILED_FOR) store(who, unfiled.board);
  unfiled = null;
  render();
});

a2.on("decoded:duty-board", (d, meta) => {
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
});

a2.on("decoded:duty-taken", (d, meta) => {
  const who = whoOf(meta);
  const b = who && boards[who.key];
  const next = L.taken(b, d, meta?.at ?? now());
  if (!b || next === b) return;
  store(who, next);
  render();
});

a2.on("decoded:duty-given-up", (d, meta) => {
  const who = whoOf(meta);
  const b = who && boards[who.key];
  const next = L.givenUp(b, d, meta?.at ?? now());
  if (!b || next === b) return;
  store(who, next);
  render();
});

a2.on("language", (code) => {
  const c = String(code);
  lang = DUTY_UI[c] ? c : DUTY_UI[c.split("-")[0]] ? c.split("-")[0] : "en";
  words = DUTY_UI[lang];
  translate();
  render();
});

a2.on("compact", (on) => {
  compact = !!on;
  render();
});

$(".char").addEventListener("change", () => {
  shown = $(".char").value;
  onlyItem = null;
  render();
});
for (const f of document.querySelectorAll(".filters [data-filter]")) {
  f.addEventListener("click", () => {
    prefs.filter = f.dataset.filter;
    a2.storage.set("prefs", prefs).catch(() => {});
    render();
  });
}
$(".totals").addEventListener("toggle", () => {
  if (prefs.totals === $(".totals").open) return;
  prefs.totals = $(".totals").open;
  a2.storage.set("prefs", prefs).catch(() => {});
});
$(".showAll").addEventListener("click", () => {
  onlyItem = null;
  render();
});

// The time to the reset, and the day turning over.
setInterval(render, 30_000);

(async () => {
  const kept = await a2.storage.get("boards").catch(() => null);
  if (kept && typeof kept === "object") boards = kept;
  const p = await a2.storage.get("prefs").catch(() => null);
  if (p && typeof p === "object" && ["all", "taken", "open"].includes(p.filter)) prefs = { ...prefs, filter: p.filter };
  if (p && p.totals === false) prefs.totals = false;
  $(".totals").open = prefs.totals;
  if (!shown) shown = Object.keys(boards).sort((a, b) => (boards[b].at ?? 0) - (boards[a].at ?? 0))[0] ?? null;
  translate();
  render();
  a2.ready();
})();
