// PvP Tracker (Death Recap until 0.2.0, with Nullception's K/D/A Counter in
// it since): your kills, deaths and assists against players, with a sound
// for each kill that climbs as you chain them, and the Abyss Points earned
// in the Abyss (the PvP tab, a2.on("kda"), permission "events:kda", meter
// 2.0.94 on); each Abyss zone's time left, with a low-time alert (a2.on(
// "character"), permission "events:character", meter 2.1.7 on); and who
// killed you, once you are dead.
//
// Death Recap: who killed you, once you are dead. The meter hands it over
// only then (a2.on("deathRecap"), permission "events:death-recap", meter
// 2.0.81 on): the killer's name, server, legion, class, level, gear score
// and combat power, and the damage they did to you. Nothing about other
// players reaches this plugin while you live.
//
// Each death is kept (history and tallies), shown in this window, and
// briefly as a popup widget; clicking the popup opens this window.
const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const L = globalThis.RecapLogic;

const DEFAULTS = { style: "toast", hideAfter: 10, size: "1", targetPin: "players", popupOpacity: 100, pinOpacity: 50 };
let prefs = { ...DEFAULTS };
let history = [];
let tab = "pvp";
let tallyBy = "player";
// The death the Last death tab shows (an index into history).
let shown = 0;
// Assists listed before the "Show all" bar; and whether it is open.
const ASSISTS_SHOWN = 5;
let assistsOpen = false;
let lang = "en";
let words = RECAP_UI.en;
let popupTimer = null;

const nf = () => new Intl.NumberFormat(lang);
const num = (n) => (typeof n === "number" ? nf().format(n) : "–");
const serverName = (id) => (id == null ? "" : RECAP_SERVERS[lang]?.[id] || RECAP_SERVERS.en?.[id] || words.serverN(id));
const className = (key) => {
  const i = RECAP_CLASS_KEYS.indexOf(key);
  return i < 0 ? "" : (RECAP_CLASSES[lang] || RECAP_CLASSES.en)[i];
};
const classIcon = (key) => (RECAP_CLASS_KEYS.includes(key) ? RECAP_ICONS[key] : null);
// The popup is its own page and loads the file.
const classFile = (key) => (RECAP_CLASS_KEYS.includes(key) ? `icons/${key}.png` : null);
const when = (at) => {
  const d = new Date(at);
  const today = new Date().toDateString() === d.toDateString();
  return new Intl.DateTimeFormat(lang, today ? { timeStyle: "short" } : { dateStyle: "medium", timeStyle: "short" }).format(d);
};
const fightText = (ms) => (typeof ms === "number" ? words.seconds((ms / 1000).toLocaleString(lang, { maximumFractionDigits: 1 })) : "–");
// "First-Class Soldier · DISSONATA · Lumiel · Gladiator · Lv 45", leaving
// out what isn't known (the Abyss rank from meter 2.1.0 on).
const subline = (h) =>
  [rankName(h.rank, lang), h.legion || words.noLegion, serverName(h.serverId), className(h.class), h.level ? words.lv(h.level) : ""].filter(Boolean).join(" · ");

function translate() {
  for (const e of document.querySelectorAll("[data-t]")) {
    const text = words[e.dataset.t];
    if (typeof text === "string") e.textContent = text;
  }
  for (const e of document.querySelectorAll("[data-t-label]")) {
    const text = words[e.dataset.tLabel];
    if (typeof text === "string") {
      e.setAttribute("aria-label", text);
      e.title = text;
    }
  }
  for (const o of $(".hideAfter").options) if (o.value !== "0") o.textContent = words.seconds(o.value);
}

// ----- The window -----


function stat(label, value, cls) {
  const box = el("div", "stat");
  box.append(el("div", "label", label), el("div", `value ${cls || ""}`, value));
  return box;
}

// Combat power or gear score with the game's icon, the words for screen
// readers and on hover.
function score(kind, value) {
  const label = kind === "cp" ? words.cp : words.gs;
  const box = el("span", `score ${kind}`);
  box.title = label;
  const icon = el("img", "scoreIcon");
  icon.src = RECAP_ICONS[kind];
  icon.alt = "";
  box.append(icon, el("span", "visuallyHidden", `${label} `), el("span", "value", value));
  return box;
}

function renderLast() {
  const view = $('[data-view="last"]');
  view.replaceChildren();
  const h = history[shown];
  if (!h) {
    view.append(el("p", "empty", words.empty), el("p", "note", words.old));
    return;
  }
  const head = el("div", "head");
  const icon = classIcon(h.class);
  if (icon) {
    const img = el("img", "classIcon");
    img.src = icon;
    img.alt = className(h.class);
    head.append(img);
  }
  const who = el("div", "who");
  who.append(
    el("div", "killedBy", words.killedBy),
    el("div", "name", h.name),
    el("div", "sub", subline(h)),
    el("div", "when", `${when(h.at)} · ${words.times(L.timesBy(history, h))}`),
  );
  head.append(who);

  const scores = el("div", "scores");
  scores.append(score("cp", L.cpText(h.cp, lang)), score("gs", num(h.gs)));
  who.insertBefore(scores, who.lastChild);

  const fight = el("div", "fight");
  fight.append(stat(words.damage, num(h.damage)), stat(words.hits, num(h.hits)), stat(words.fight, fightText(h.durationMs)), stat(words.dps, num(h.dps)));

  const skills = el("div", "skills");
  skills.append(el("div", "label", words.skills));
  if (!h.skills.length) skills.append(el("p", "note", words.noHits));
  const top = Math.max(1, ...h.skills.map((s) => s.damage));
  for (const s of h.skills) {
    const row = el("div", "skill");
    const line = el("div", "skillLine");
    line.append(el("span", null, s.name || `#${s.id}`), el("span", "skillNum", `${num(s.damage)} · ${words.hitCount(s.hits)}`));
    const bar = el("div", "bar");
    const fill = el("div", "fill");
    fill.style.width = `${Math.round((s.damage / top) * 100)}%`;
    bar.append(fill);
    row.append(line, bar);
    skills.append(row);
  }
  view.append(head, fight);
  // The others who damaged you in that fight.
  const assists = h.assists || [];
  if (assists.length) {
    const box = el("div", "assists");
    box.append(el("div", "label", words.assistedBy));
    for (const a of assistsOpen ? assists : assists.slice(0, ASSISTS_SHOWN)) {
      const row = el("div", "assist");
      const img = el("img", "rowIcon");
      if (classIcon(a.class)) img.src = classIcon(a.class);
      img.alt = className(a.class);
      const text = el("div", "rowText");
      text.append(
        el("div", "rowName", a.name || "?"),
        el("div", "rowSub", [rankName(a.rank, lang), a.legion, serverName(a.serverId), className(a.class), a.level ? words.lv(a.level) : ""].filter(Boolean).join(" · ")),
      );
      const right = el("div", "rowRight");
      right.append(el("div", "rowNum", num(a.damage)), el("div", null, words.hitCount(a.hits)));
      // Their combat power beside their name, as the killer's: icon and number.
      if (typeof a.cp === "number") text.firstChild.append(score("cp", L.cpText(a.cp, lang)));
      row.append(img, text, right);
      box.append(row);
    }
    // The rest behind a bar.
    if (assists.length > ASSISTS_SHOWN) {
      const more = el("button", "moreBar", assistsOpen ? words.showFewer : words.showAll(assists.length));
      more.type = "button";
      more.setAttribute("aria-expanded", String(assistsOpen));
      more.addEventListener("click", () => {
        assistsOpen = !assistsOpen;
        renderLast();
        $(".moreBar")?.focus();
      });
      box.append(more);
    }
    view.append(box);
  }
  view.append(skills);
}

function renderHistory() {
  const view = $('[data-view="history"]');
  view.replaceChildren();
  if (!history.length) {
    view.append(el("p", "empty", words.empty));
    return;
  }
  const list = el("ol", "history");
  history.forEach((h, i) => {
    const item = el("li");
    const b = el("button", "deathRow");
    b.type = "button";
    const icon = classIcon(h.class);
    const img = el("img", "rowIcon");
    if (icon) img.src = icon;
    img.alt = className(h.class);
    const text = el("div", "rowText");
    text.append(el("div", "rowName", h.name), el("div", "rowSub", subline(h)));
    const right = el("div", "rowRight");
    right.append(el("div", "rowNum cpText", L.cpText(h.cp, lang)), el("div", null, when(h.at)));
    b.append(img, text, right);
    b.addEventListener("click", () => {
      shown = i;
      assistsOpen = false;
      setTab("last");
    });
    item.append(b);
    list.append(item);
  });
  view.append(list);
}

function renderTally() {
  for (const b of document.querySelectorAll(".tallyBy button")) b.setAttribute("aria-pressed", String(b.dataset.by === tallyBy));
  const list = $(".tallyList");
  list.replaceChildren();
  if (!history.length) {
    list.append(el("li", "empty", words.empty));
    return;
  }
  for (const g of L.tally(history, tallyBy)) {
    const h = g.sample;
    const item = el("li", "tallyRow");
    const title =
      tallyBy === "player" ? h.name : tallyBy === "legion" ? h.legion || words.noLegion : serverName(h.serverId) || "–";
    const sub =
      tallyBy === "player" ? subline(h) : tallyBy === "legion" ? serverName(h.serverId) : "";
    const text = el("div", "rowText");
    text.append(el("div", "rowName", title));
    if (sub) text.append(el("div", "rowSub", sub));
    const right = el("div", "rowRight");
    right.append(el("div", "count", words.deaths(g.count)), el("div", null, words.last(when(g.last))));
    if (tallyBy === "player" && classIcon(h.class)) {
      const img = el("img", "rowIcon");
      img.src = classIcon(h.class);
      img.alt = className(h.class);
      item.append(img);
    }
    item.append(text, right);
    list.append(item);
  }
}

function render() {
  // The camera: on the last death, when there is one to show.
  $(".shot").hidden = tab !== "last" || !history.length;
  renderLast();
  renderHistory();
  renderTally();
}

function setTab(name) {
  tab = name;
  for (const b of document.querySelectorAll(".tabs [role=tab]")) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
  for (const v of document.querySelectorAll(".view")) v.hidden = v.dataset.view !== tab;
  render();
}

// ----- The popup -----

// Each style's size at scale 1 (CSS px), with room for its shadow.
const POPUP_SIZE = { toast: [476, 144], banner: [716, 244], strip: [760, 68] };

function popupData(h) {
  return {
    style: prefs.style,
    scale: Number(prefs.size),
    opacity: Number(prefs.popupOpacity ?? 100) / 100,
    killedBy: words.killedBy,
    name: h.name,
    icon: classFile(h.class),
    className: className(h.class),
    level: h.level ? words.lv(h.level) : "",
    legion: h.legion || "",
    rank: rankName(h.rank, lang),
    server: serverName(h.serverId),
    cp: L.cpText(h.cp, lang),
    cpLabel: words.cp,
    gs: num(h.gs),
    gsLabel: words.gs,
    damage: num(h.damage),
    damageLabel: words.damage,
    dmg: words.dmg,
    dps: num(h.dps),
    fight: fightText(h.durationMs),
    fightLabel: words.fight,
    times: words.times(L.timesBy(history, h)),
    topSkill: h.skills[0] ? `${h.skills[0].name || `#${h.skills[0].id}`} ${num(h.skills[0].damage)}` : "",
    assists: (h.assists || []).length ? words.assists(h.assists.length) : "",
    hideLabel: words.hide,
    // The popup names four at most, then how many more.
    assistNames: (h.assists || []).length
      ? `${words.assistedBy}: ${h.assists.slice(0, 4).map((a) => a.name || "?").join(", ")}${h.assists.length > 4 ? ` +${h.assists.length - 4}` : ""}`
      : "",
  };
}

// What the popup shows now: sent again when its page says it is ready, as
// the meter drops what is sent to a widget whose page is still loading (the
// first popup after the meter starts never showed, 2026-10-28).
let popupNow = null;

async function closePopup() {
  clearTimeout(popupTimer);
  popupTimer = null;
  popupNow = null;
  await a2.widgets.close("popup").catch(() => {});
}

async function showPopup(h) {
  if (prefs.style === "off" || !h) return;
  const [w, hgt] = POPUP_SIZE[prefs.style] || POPUP_SIZE.toast;
  const scale = Number(prefs.size) || 1;
  await a2.widgets.open("popup", { width: Math.round(w * scale), height: Math.round(hgt * scale) }).catch(() => {});
  popupNow = popupData(h);
  await a2.widgets.send("popup", popupNow).catch(() => {});
  clearTimeout(popupTimer);
  const secs = Number(prefs.hideAfter);
  if (secs > 0) popupTimer = setTimeout(closePopup, secs * 1000);
}

// ----- The target pin -----

// The player you have selected (meter 2.1.25 on, "target"): their class,
// level, combat power and gear score in a small widget at the top of the
// screen, beside where the game shows its target. Shown for players only;
// for enemies only, or not at all, as set.
const PIN_SIZE = [300, 58]; // CSS px, with room for its shadow
let pinNow = null;
let pinOpen = false;
let target = null;

function pinData(t) {
  return {
    kind: "target",
    side: t.side || "",
    name: t.name || "",
    icon: classFile(t.class),
    className: className(t.class),
    level: t.level ? words.lv(t.level) : "",
    // Their Abyss rank in its place, the level only when it isn't known.
    rank: rankName(t.abyssGrade, lang),
    opacity: Number(prefs.pinOpacity ?? 50) / 100,
    legion: t.legion || "",
    server: serverName(t.serverId),
    cp: t.combatPower ? L.cpText(t.combatPower, lang) : "–",
    cpLabel: words.cp,
    gs: num(t.gearScore),
    gsLabel: words.gs,
  };
}

const pinWanted = (t) =>
  prefs.targetPin !== "off" && !!t?.player && !!(t.combatPower || t.gearScore) && (prefs.targetPin !== "enemies" || t.side === "enemy");

// Its first place: left of the game's target bar, which sits centred at the
// top of the screen about 0.35 of the screen's height wide (measured on the
// game at 1434 px high), its name about 3% down, on the game's screen (the
// meter says which: this window may be on another). Moved by the player, it
// stays where they put it.
async function placePinFirst() {
  if (await a2.storage.get("targetPinOnGame").catch(() => true)) return;
  if (typeof a2.widgets.place !== "function") return;
  const game = typeof a2.widgets.screen === "function" ? await a2.widgets.screen().catch(() => null) : null;
  const dpr = game?.scale || window.devicePixelRatio || 1;
  const s = window.screen || {};
  const width = game?.width || (s.width || 1920) * dpr;
  const height = game?.height || (s.height || 1080) * dpr;
  const left = game ? game.x : (s.left ?? s.availLeft ?? 0) * dpr;
  const top = game ? game.y : (s.top ?? s.availTop ?? 0) * dpr;
  const pinWidth = PIN_SIZE[0] * dpr;
  const x = Math.round(left + width / 2 - height * 0.185 - pinWidth);
  const y = Math.round(top + height * 0.018);
  await a2.widgets.place("target", { x: Math.max(left, x), y }).catch(() => {});
  // Kept as placed only when the meter said where the game is: otherwise
  // this was a guess, made again next time.
  if (game) await a2.storage.set("targetPinOnGame", true).catch(() => {});
}

async function showPin(t) {
  target = t;
  if (!pinWanted(t)) {
    if (pinNow) {
      pinNow = null;
      a2.widgets.send("target", { kind: "target", hide: true }).catch(() => {});
    }
    return;
  }
  if (!pinOpen) {
    // Placed before it opens (a widget not open yet opens where it was
    // placed), so it never shows first on another screen.
    await placePinFirst();
    await a2.widgets.open("target", { width: PIN_SIZE[0], height: PIN_SIZE[1] }).catch(() => {});
    pinOpen = true;
  }
  pinNow = pinData(t);
  a2.widgets.send("target", pinNow).catch(() => {});
}

async function closePin() {
  pinNow = null;
  pinOpen = false;
  await a2.widgets.close("target").catch(() => {});
}

a2.on("target", (t) => showPin(t));

// A made-up death to place the popup by, when none is kept yet.
const SAMPLE = {
  at: Date.now(), name: "NotYourSnack", serverId: 2304, legion: "DISSONATA", class: "gladiator", level: 45, gs: 2783, cp: 170738, rank: 10,
  damage: 22042, hits: 13, durationMs: 1898, dps: 11613, skills: [{ id: 11440000, name: "Upward Strike", damage: 6436, hits: 1 }],
  assists: [{ name: "Tewy", class: "ranger", level: 45, gs: 2690, cp: 152300, damage: 8120, hits: 6 }],
};

// ----- Events -----

a2.on("deathRecap", async (recap) => {
  const before = history.length;
  history = L.add(history, recap);
  if (history.length === before) return;
  shown = 0;
  assistsOpen = false;
  await a2.storage.set("history", history).catch(() => {});
  render();
  showPopup(history[0]);
});
a2.on("widget-message", async ({ name, data }) => {
  if (name === "target") {
    if (data?.hello) a2.widgets.send("target", pinNow || { kind: "target", hide: true }).catch(() => {});
    else if (data?.open) a2.window?.show?.();
    return;
  }
  if (data?.dismiss) {
    await closePopup();
    return;
  }
  if (data?.hello) {
    if (popupNow) a2.widgets.send("popup", popupNow).catch(() => {});
    return;
  }
  if (!data || !data.open) return;
  // The Abyss time alert opens the PvP tab, where the times are.
  const was = popupNow?.kind;
  await closePopup();
  shown = 0;
  setTab(was === "abyss" ? "pvp" : "last");
  a2.window?.show?.();
});
a2.on("language", (code) => {
  lang = RECAP_UI[code] ? code : RECAP_UI[String(code).split("-")[0]] ? String(code).split("-")[0] : "en";
  words = RECAP_UI[lang];
  translate();
  kdaTranslate(lang);
  render();
  if (pinNow) showPin(target);
});

for (const b of document.querySelectorAll(".tabs [role=tab]")) b.addEventListener("click", () => setTab(b.dataset.tab));

// The recap as a picture: the card (not the tabs) to the clipboard and the
// meter's screenshot folder. Meter 2.0.81 on.
let shotTimer = null;
const shotSay = (text) => {
  $(".shotStatus").textContent = text;
  clearTimeout(shotTimer);
  shotTimer = setTimeout(() => ($(".shotStatus").textContent = ""), 4000);
};
$(".shot").addEventListener("click", async () => {
  if (typeof a2.screenshot !== "function") return shotSay(words.old);
  const r = $('[data-view="last"]').getBoundingClientRect();
  const bottom = Math.min(r.bottom, window.innerHeight);
  try {
    const got = await a2.screenshot({ x: Math.max(0, r.left - 8), y: Math.max(0, r.top - 6), width: r.width + 16, height: bottom - r.top + 12 });
    shotSay(got?.file ? words.shotSaved : got?.clipboard ? words.shotCopied : words.shotFailed);
  } catch {
    shotSay(words.shotFailed);
  }
});
for (const b of document.querySelectorAll(".tallyBy button")) {
  b.addEventListener("click", () => {
    tallyBy = b.dataset.by;
    renderTally();
  });
}
// The backgrounds' opacity (0-100, in steps of 10): the card behind the
// text, never the text or icons. Shown on the widget as it is dragged.
for (const key of ["popupOpacity", "pinOpacity"]) {
  $(`.${key}`).addEventListener("input", () => {
    prefs[key] = Number($(`.${key}`).value);
    $(`.${key}Out`).textContent = `${prefs[key]}%`;
    if (key === "pinOpacity" && pinNow) showPin(target);
    if (key === "popupOpacity" && popupNow) {
      popupNow = { ...popupNow, opacity: prefs.popupOpacity / 100 };
      a2.widgets.send("popup", popupNow).catch(() => {});
    }
  });
  $(`.${key}`).addEventListener("change", () => a2.storage.set("prefs", prefs).catch(() => {}));
}
for (const key of ["style", "hideAfter", "size", "targetPin"]) {
  $(`.${key}`).addEventListener("change", async () => {
    prefs[key] = key === "hideAfter" ? Number($(`.${key}`).value) : $(`.${key}`).value;
    await a2.storage.set("prefs", prefs).catch(() => {});
    if (prefs.style === "off") closePopup();
    if (key === "targetPin") {
      if (prefs.targetPin === "off") closePin();
      else showPin(target);
    }
  });
}
$(".test").addEventListener("click", () => {
  const was = prefs.style;
  if (was === "off") prefs.style = "toast";
  showPopup(history[0] || SAMPLE);
  prefs.style = was;
});
// Two clicks: the first asks.
let clearArmed = false;
$(".clear").addEventListener("click", async () => {
  if (!history.length) return;
  if (!clearArmed) {
    clearArmed = true;
    $(".clear").textContent = words.clearConfirm(history.length);
    setTimeout(() => {
      clearArmed = false;
      $(".clear").textContent = words.clear;
    }, 4000);
    return;
  }
  clearArmed = false;
  history = [];
  shown = 0;
  $(".clear").textContent = words.clear;
  await a2.storage.set("history", history).catch(() => {});
  render();
});

// ----- The PvP tab: kills, deaths and assists (Nullception's K/D/A Counter) -----

const { apply: kdaApply, notes: kdaNotes, fresh: kdaFresh, kda: kdaRatio, clock: kdaClock, logVictim: kdaLogVictim, freshVictims: kdaFreshVictims, apEach: kdaApEach, freshRanked: kdaFreshRanked, applyRanking: kdaApplyRanking, rebaseRanked: kdaRebaseRanked, rankedRows: kdaRankedRows, MAX_STREAK } = globalThis.KdaLogic;
const K = (s) => document.querySelector(s);
let kdaWords = globalThis.KDA_UI.en;
// An event older than this is the meter's replay of what came before the
// window opened: counted, not played.
const KDA_STALE_MS = 5_000;
// Off at first: Death Recap's players never asked for sounds or a window
// opening by itself, so these wait to be turned on in Settings.
const kdaPrefs = { volume: 0, assistSound: true, deathSound: false, abyssPopup: false, arenaAlert: false, spreeAt: globalThis.KdaSounds.SPREE_DEFAULT, abyssAlert: 0 };
let kdaState = kdaFresh();
// Kept apart from the counts: the reset clears those, not this.
let kdaVictims = kdaFreshVictims();
let kdaHeard = false;
// Your rows of the game's PvP rankings: kept apart, the reset only rebases them.
let kdaRanked = kdaFreshRanked();
let audio = null;
const kdaSave = () => {
  a2.storage.set("kdaState", kdaState).catch(() => {});
  a2.storage.set("kdaVictims", kdaVictims).catch(() => {});
  a2.storage.set("kdaRanked", kdaRanked).catch(() => {});
};
const kdaSavePrefs = () => a2.storage.set("kdaPrefs", kdaPrefs).catch(() => {});

function kdaPlay(kind, streak) {
  if (!kdaPrefs.volume || (kind === "assist" && !kdaPrefs.assistSound) || (kind === "death" && !kdaPrefs.deathSound)) return;
  try {
    audio ||= new AudioContext();
    // Not awaited: in a hidden window WebKitGTK's resume() waits for the page
    // to be used, and a sound that waited for it stayed silent.
    if (audio.state !== "running") audio.resume().catch(() => {});
    // The player's own sound for it, when they chose one.
    const slot = Snd.slotFor(kind, streak, kdaPrefs.spreeAt, clipBuffers);
    if (slot) return playClip(slot);
    for (const [freq, start, length, wave, volume] of kdaNotes(kind, streak)) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = wave;
      osc.frequency.value = freq;
      const t = audio.currentTime + start;
      const peak = Math.max(0.0002, volume * (kdaPrefs.volume / 100));
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(peak, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + length + 0.05);
    }
  } catch (e) {
    console.warn(e);
  }
}

function kdaDraw() {
  K(".kdaKills b").textContent = kdaState.kills;
  K(".kdaDeaths b").textContent = kdaState.deaths;
  K(".kdaAssists b").textContent = kdaState.assists;
  const streak = K(".kdaStreak");
  streak.textContent = kdaState.streak
    ? kdaWords.streak(Math.min(kdaState.streak, 99), kdaState.best, kdaState.streak >= MAX_STREAK)
    : kdaState.best ? kdaWords.bestStreak(kdaState.best) : "";
  streak.classList.toggle("hot", kdaState.streak >= 2);
  K(".kdaRatio").textContent = kdaState.kills + kdaState.assists + kdaState.deaths ? kdaWords.kda(kdaRatio(kdaState)) : "";
  // In the Abyss, or with points earned there since the reset.
  K(".kdaAbyss").hidden = !kdaState.inAbyss && !kdaState.abyssPoints;
  K(".kdaAbyss b").textContent = kdaState.abyssPoints.toLocaleString(lang);
  // The week's points against their cap, as the game last sent them.
  const week = K(".kdaWeek");
  week.hidden = !(kdaState.limit > 0);
  if (!week.hidden) {
    K(".kdaWeekOf").textContent = kdaWords.weekOf(kdaState.week.toLocaleString(lang), kdaState.limit.toLocaleString(lang));
    K(".kdaWeekBar i").style.width = `${Math.min(100, (kdaState.week / kdaState.limit) * 100)}%`;
  }
  const each = kdaApEach(kdaVictims.items);
  K(".kdaApEach").textContent = [
    each.kill != null ? kdaWords.apPerKill(each.kill.toLocaleString(lang)) : "",
    each.assist != null ? kdaWords.apPerAssist(each.assist.toLocaleString(lang)) : "",
  ].filter(Boolean).join(" · ");
  kdaDrawRanked();
  kdaDrawVictims();
}

// Your place and points in the Abyss and Arena rankings, and what changed
// since the reset.
function kdaDrawRanked() {
  const rows = kdaRankedRows(kdaRanked);
  K(".kdaRanked").hidden = !rows.length;
  const names = { 1: kdaWords.rankAbyss, 5: kdaWords.rankSolo, 6: kdaWords.rankCoop };
  const signed = (n) => `${n > 0 ? "+" : "−"}${Math.abs(n).toLocaleString(lang)}`;
  K(".kdaRankedList").replaceChildren(
    ...rows.map((r) => {
      const row = el("li");
      const left = el("div", "rk");
      left.append(
        el("div", "rkName", names[r.type]),
        el("div", "rkSub", [kdaWords.place(r.place.toLocaleString(lang)), rankName(r.grade, lang), r.was ? kdaWords.placeWas(r.was.toLocaleString(lang)) : "", when(r.at)].filter(Boolean).join(" · ")),
      );
      const right = el("div", "rkPts");
      const pts = el("div");
      pts.append(el("b", "", r.points.toLocaleString(lang)), ` ${kdaWords.points}`);
      right.append(pts, el("div", `rkGain${r.gained > 0 ? " up" : ""}`, r.gained ? kdaWords.sinceReset(signed(r.gained)) : ""));
      row.append(left, right);
      return row;
    }),
  );
}

// Who you killed or helped kill, newest first.
const VICTIMS_SHOWN = 100;
function kdaDrawVictims() {
  const list = K(".kdaVictims");
  K(".kdaVictimsHead").hidden = !kdaVictims.items.length;
  list.replaceChildren(
    ...kdaVictims.items.slice(0, VICTIMS_SHOWN).map((v) => {
      const row = el("li", "victim");
      const icon = classIcon(v.class);
      if (icon) {
        const img = el("img", "classIcon");
        img.src = icon;
        img.alt = className(v.class);
        row.append(img);
      } else {
        row.append(el("span", "classIcon"));
      }
      const who = el("div", "who");
      const name = el("div", "rowName", v.name || "?");
      name.append(el("span", `badge is-${v.kind}`, v.kind === "kill" ? kdaWords.kill : kdaWords.assist));
      who.append(name, el("div", "rowSub", [rankName(v.rank, lang), v.legion || words.noLegion, serverName(v.serverId), className(v.class), v.level ? words.lv(v.level) : ""].filter(Boolean).join(" · ")));
      const side = el("div", "side");
      side.append(el("div", "ap", v.ap > 0 ? `+${v.ap.toLocaleString(lang)}` : ""), el("div", "when", when(v.at)));
      row.append(who, side);
      return row;
    }),
  );
}
function kdaTick() {
  K(".kdaTime").textContent = kdaClock(kdaState.since ? Date.now() - kdaState.since : 0);
}
function kdaTranslate(code) {
  const ui = globalThis.KDA_UI;
  kdaWords = ui[code] || ui[String(code).split("-")[0]] || ui.en;
  for (const e of document.querySelectorAll("[data-k]")) e.textContent = kdaWords[e.dataset.k];
  for (const e of document.querySelectorAll("[data-k-title]")) e.title = kdaWords[e.dataset.kTitle];
  kdaDraw();
  drawClips();
  drawAbyssAlert();
  abyssDraw();
}

a2.on("kda", (e, meta) => {
  kdaHeard = true;
  K(".kdaOld").hidden = true;
  // In the Abyss or not, for its time left: each event, those the counts
  // already took too (the meter tells them again to a window opened later).
  if (e?.kind === "zone") abyssZone(e);
  if (!kdaApply(kdaState, e)) return;
  kdaLogVictim(kdaVictims, e);
  const live = Date.now() - (e.at || meta?.at || Date.now()) <= KDA_STALE_MS;
  if (live && e.kind === "zone" && e.abyss && kdaPrefs.abyssPopup) {
    setTab("pvp");
    Promise.resolve(a2.window?.show?.()).catch(() => {});
  }
  if (live && (e.kind === "kill" || e.kind === "assist" || e.kind === "death")) kdaPlay(e.kind, kdaState.streak);
  kdaDraw();
  kdaSave();
});

// Your own row of a ranking table, sent as its tab opens in the game's
// Ranking window (decoder "own-ranking", 57 8D).
a2.on("decoded:own-ranking", (row, meta) => {
  if (!kdaApplyRanking(kdaRanked, row, meta?.at)) return;
  kdaDrawRanked();
  a2.storage.set("kdaRanked", kdaRanked).catch(() => {});
});

K(".kdaReset").addEventListener("click", () => {
  // Keeps the events already counted, so a replay can't count them again,
  // and the week's points, which are the game's and no reset of ours.
  const { seen, inAbyss, week, limit, weekAt } = kdaState;
  kdaState = { ...kdaFresh(), seen, inAbyss, week, limit, weekAt };
  kdaRebaseRanked(kdaRanked);
  kdaDraw();
  kdaTick();
  kdaSave();
});
K(".kdaVolume").addEventListener("input", (e) => {
  kdaPrefs.volume = Number(e.target.value);
  kdaSavePrefs();
});
for (const [cls, key] of [["kdaAssistSound", "assistSound"], ["kdaDeathSound", "deathSound"], ["kdaAbyssPopup", "abyssPopup"], ["kdaArenaAlert", "arenaAlert"]]) {
  K(`.${cls}`).addEventListener("change", (e) => {
    kdaPrefs[key] = e.target.checked;
    kdaSavePrefs();
  });
}
// One button per step of the climb, then the other two. A test plays even
// where that sound is off, at the volume set (half where it is 0).
for (const [label, kind, streak] of [["1", "kill", 1], ["2", "kill", 2], ["3", "kill", 3], ["4", "kill", 4], ["5", "kill", 5], ["6", "kill", 6], ["A", "assist", 3], ["D", "death", 0]]) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  b.addEventListener("click", () => {
    const keep = { ...kdaPrefs };
    kdaPrefs.assistSound = kdaPrefs.deathSound = true;
    kdaPrefs.volume ||= 50;
    kdaPlay(kind, streak);
    Object.assign(kdaPrefs, keep);
  });
  K(".kdaTests").append(b);
}

// ----- Arena match found -----
// The game's queue state for the arenas (decoder "arena-queue", 0F E3):
// { arena: 1 Solitude, 2 Co-operation, 3 Tactics (the game's
// ARENA_TYPE_SINGLE, TEAM, STRATEGY); state: 2 queued, 3 match found, 4 once
// the match goes ahead, 0 out of the queue }. Seen 2026-12-13: entered, found
// 1.1 s later, then 0 when the match fell through; 2026-12-14 (Catson,
// Tactics): queued, found 2.4 s later, 4 sixteen seconds after that.
// Co-operation's match found not seen yet, its queue reads the same. A sound
// and the popup on 3, for a player tabbed out or crafting; gone when the
// state changes or after ARENA_POPUP_S.
const ARENA_NAMES = { 1: "rankSolo", 2: "rankCoop", 3: "rankTactics" };
const ARENA_POPUP_S = 20;
// Older than this, an event is the meter's replay for a window opened since.
const ARENA_STALE_MS = 15_000;
let arenaShown = false;
let arenaTimer = null;

// The alert sound: an arena match found ("arena", the player's own sound for
// it when they chose one), and the Abyss time running low (slot null).
function alertChime(slot) {
  try {
    audio ||= new AudioContext();
    if (audio.state !== "running") audio.resume().catch(() => {});
    // The Volume slider's level, or 70 % where it is at 0 (the kill sounds
    // off): an alert must be heard. The player's own sound for it when
    // they chose one, else three rising pairs, unlike any kill sound.
    const level = (kdaPrefs.volume || 70) / 100;
    if (slot && Snd.slotFor(slot, 0, kdaPrefs.spreeAt, clipBuffers)) return playClip(slot, level);
    const volume = 0.5 * level;
    for (const at of [0, 0.7, 1.4]) {
      for (const [freq, start] of [[880, 0], [1318.5, 0.16]]) {
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        osc.type = "triangle";
        osc.frequency.value = freq;
        const t = audio.currentTime + at + start;
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(volume, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
        osc.connect(gain).connect(audio.destination);
        osc.start(t);
        osc.stop(t + 0.4);
      }
    }
  } catch (e) {
    console.warn(e);
  }
}

async function arenaPopup(arena) {
  const [w, hgt] = POPUP_SIZE.toast;
  const scale = Number(prefs.size) || 1;
  await a2.widgets.open("popup", { width: Math.round(w * scale), height: Math.round(hgt * scale) }).catch(() => {});
  popupNow = { kind: "arena", style: "toast", scale, title: kdaWords.arenaFound, sub: [kdaWords[ARENA_NAMES[arena]], kdaWords.arenaHint].filter(Boolean).join(" · "), hideLabel: words.hide };
  await a2.widgets.send("popup", popupNow).catch(() => {});
  arenaShown = true;
  clearTimeout(popupTimer);
  clearTimeout(arenaTimer);
  arenaTimer = setTimeout(arenaDone, ARENA_POPUP_S * 1000);
}

async function arenaDone() {
  clearTimeout(arenaTimer);
  if (!arenaShown) return;
  arenaShown = false;
  if (popupNow?.kind === "arena") await closePopup();
}

a2.on("decoded:arena-queue", (d, meta) => {
  const at = Number(meta?.at) || Date.now();
  if (Date.now() - at > ARENA_STALE_MS) return;
  if (Number(d?.state) !== 3) {
    arenaDone();
    return;
  }
  if (!kdaPrefs.arenaAlert || !ARENA_NAMES[Number(d.arena)]) return;
  alertChime("arena");
  arenaPopup(Number(d.arena));
});
K(".kdaArenaTest").addEventListener("click", () => {
  alertChime("arena");
  arenaPopup(1);
});

// ----- Abyss time left -----
// Each Abyss zone's usage time, the current character's, from the meter's
// "character" event (contentTimes, contentAdded; meter 2.1.7 on): kept as the
// game last said it, and run down here while you are in the zone (abyss.js).
// The low-time alert sounds and pops up once while inside, when the time left
// falls to the minutes set, and again after a Rift Stone or a new week.
const AT = globalThis.AbyssTime;
const ABYSS_POPUP_S = 20;
// Each character's zones: { "<name>@<server>": AbyssTime state }.
let abyssChars = {};
let abyssWho = null;
// { since } while in the Abyss (the kda event "zone"), and the newest such
// event's time. Not saved: the meter tells its events again when this page
// opens, and a meter started again has none from before.
let abyssInside = null;
let abyssZoneAt = 0;
// A static block is drawn again only at the next weekly reset.
let abyssStaticUntil = 0;
const abyssState = () => (abyssWho ? abyssChars[abyssWho] : null);
const abyssSave = () => a2.storage.set("abyssTime", abyssChars).catch(() => {});

// Wanderer's Coin (abyss.js): each character's balance ({ "<name>@<server>":
// { n, at } }) and each server's coins earned this week ({ "<server>": { n,
// at } }), counted from the balances' rises.
let coinData = { chars: {}, servers: {} };
const coinSave = () => a2.storage.set("outlandCoins", coinData).catch(() => {});
// A character event's coins into coinData: true when anything changed.
function coinRead(c, who) {
  const n = AT.coinsOf(c.inventory);
  if (n == null) return false;
  const server = String(c.serverId ?? "");
  const now = Date.now();
  const before = coinData.chars[who]?.n ?? null;
  const week = AT.coinWeek(coinData.servers[server], before, n, now);
  let changed = false;
  if (week !== (coinData.servers[server] ?? null)) {
    coinData.servers[server] = week;
    changed = true;
  }
  if (before !== n) {
    coinData.chars[who] = { n, at: now };
    changed = true;
  }
  return changed;
}
// The coins of who is playing, and their server's this week against the cap.
function coinDraw() {
  const box = K(".kdaCoins");
  const mine = abyssWho ? coinData.chars[abyssWho] : null;
  box.hidden = !mine;
  if (!mine) return;
  const server = abyssWho.slice(abyssWho.lastIndexOf("@") + 1);
  const week = AT.coinWeekNow(coinData.servers[server], Date.now());
  K(".kdaCoinsHave").textContent = mine.n.toLocaleString(lang);
  K(".kdaCoinsOf").textContent = kdaWords.weekOf(week.toLocaleString(lang), AT.COIN_WEEK.toLocaleString(lang));
  K(".kdaCoinsBar i").style.width = `${Math.min(100, (week / AT.COIN_WEEK) * 100)}%`;
}

function abyssZone(e) {
  const at = Number(e.at) || Date.now();
  if (at < abyssZoneAt) return;
  abyssZoneAt = at;
  // The map entered (meter 2.1.32 on): the zone is known at once.
  abyssInside = e.abyss === true ? { since: at, map: Number.isFinite(Number(e.map)) && e.map != null ? Number(e.map) : null } : null;
  abyssDraw();
}

function abyssDraw() {
  coinDraw();
  const box = K(".kdaZones");
  const s = abyssState();
  const now = Date.now();
  const rows = s ? AT.zonesNow(s, abyssInside, now) : [];
  box.hidden = !rows.some((r) => r.seen);
  abyssStaticUntil = AT.nextWeekly(now);
  if (box.hidden) return;
  const u = kdaWords.units;
  const max = AT.span(AT.ADDED_MAX, u);
  K(".kdaZonesList").replaceChildren(
    ...rows.map((r) => {
      const row = el("li", r.inside ? "here" : "");
      const name = el("div", "zName");
      name.append(el("span", null, kdaWords.zones[r.name]));
      if (r.inside) name.append(el("span", "badge is-here", kdaWords.here));
      const side = el("div", "zLeft");
      // The zone you're in to the second, the others to the minute.
      const total = !r.seen ? "—" : r.inside ? kdaClock(r.total) : AT.span(r.total, u);
      side.append(el("b", !r.seen ? "none" : r.total <= 0 ? "spent" : "", total));
      if (r.seen && r.added > 0) side.append(el("div", "zAdded", kdaWords.basicAdded(AT.span(r.basic, u), AT.span(r.added, u))));
      row.title = `${kdaWords.zones[r.name]}: ${r.seen ? kdaWords.zoneTip(AT.span(r.basic, u), AT.span(r.added, u), max) : kdaWords.notSeen}`;
      row.append(name, side);
      return row;
    }),
  );
  // In the Abyss, the zone not known yet.
  K(".kdaZonesWhere").hidden = !abyssInside || rows.some((r) => r.inside);
}

// While you're in a zone: the low-time alert when it's due; for the others,
// armed again once their time is back above the minutes set.
function abyssCheck() {
  const s = abyssState();
  if (!s) return;
  const minutes = AT.alertMinutes(kdaPrefs.abyssAlert);
  const now = Date.now();
  let changed = false;
  for (const r of AT.zonesNow(s, abyssInside, now)) {
    if (!r.seen) continue;
    if (r.inside && AT.alertNow(s, r.id, r.total, minutes, now)) {
      changed = true;
      abyssAlert(r.name, r.total);
    } else if (!r.inside && AT.rearm(s, r.id, r.total, minutes, now)) changed = true;
  }
  if (changed) abyssSave();
}

// Once a second: drawn and checked only while a zone runs down.
function abyssTick() {
  const s = abyssState();
  if (!s) return;
  const running = AT.zoneIn(s, abyssInside) != null;
  if (running || Date.now() >= abyssStaticUntil) abyssDraw();
  if (running) abyssCheck();
}

// The sound, and the popup the arena match uses: "Abyss time low", the zone
// and its time left. Clicking it opens the PvP tab.
async function abyssAlert(name, total) {
  alertChime(null);
  const [w, hgt] = POPUP_SIZE.toast;
  const scale = Number(prefs.size) || 1;
  await a2.widgets.open("popup", { width: Math.round(w * scale), height: Math.round(hgt * scale) }).catch(() => {});
  popupNow = { kind: "abyss", style: "toast", scale, title: kdaWords.abyssLow, sub: `${kdaWords.zones[name]} · ${kdaWords.timeLeft(AT.span(total, kdaWords.units))}`, hideLabel: words.hide };
  await a2.widgets.send("popup", popupNow).catch(() => {});
  clearTimeout(popupTimer);
  popupTimer = setTimeout(closePopup, ABYSS_POPUP_S * 1000);
}

function drawAbyssAlert() {
  const select = K(".kdaAbyssAlert");
  if (select.dataset.lang !== lang) {
    select.replaceChildren(...AT.ALERT_MINUTES.map((n) => new Option(n ? kdaWords.minutes(n) : kdaWords.alertOff, String(n))));
    select.dataset.lang = lang;
  }
  select.value = String(AT.alertMinutes(kdaPrefs.abyssAlert));
}

a2.on("character", (c, meta) => {
  if (!c?.name) return;
  abyssWho = `${c.name}@${c.serverId ?? ""}`;
  const s = (abyssChars[abyssWho] ||= AT.fresh());
  if (AT.read(s, c, Number(meta?.at) || Date.now())) {
    abyssCheck();
    abyssSave();
  }
  if (coinRead(c, abyssWho)) coinSave();
  abyssDraw();
});
K(".kdaAbyssAlert").addEventListener("change", (e) => {
  kdaPrefs.abyssAlert = AT.alertMinutes(e.target.value);
  kdaSavePrefs();
  abyssCheck();
});
// A test plays even with the alert off, as it would at the time set (10
// minutes where it is off).
K(".kdaAbyssTest").addEventListener("click", () => abyssAlert("lower", (AT.alertMinutes(kdaPrefs.abyssAlert) || 10) * 60_000));

// ----- The player's own sounds (kill, assist, spree, death) -----
// A chosen file is kept in the plugin's storage in pieces (KdaSounds) and
// decoded once; it plays through Web Audio, as the page may load no media.
const Snd = globalThis.KdaSounds;
const clipBuffers = {};
const clipNames = {};
let clipPlaying = null;
let clipSlot = null;
const decode = (bytes) => new OfflineAudioContext(1, 1, 44100).decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

function playClip(slot, volume = kdaPrefs.volume / 100) {
  const buffer = clipBuffers[slot];
  if (!buffer) return;
  try { clipPlaying?.stop(); } catch {}
  const src = audio.createBufferSource();
  const gain = audio.createGain();
  src.buffer = buffer;
  gain.gain.value = volume;
  src.connect(gain).connect(audio.destination);
  src.onended = () => { if (clipPlaying === src) clipPlaying = null; };
  src.start();
  clipPlaying = src;
}

function clipSay(word) {
  const note = K(".kdaClipNote");
  note.textContent = word ? kdaWords[word] : kdaWords.clipHelp;
  note.classList.toggle("bad", Boolean(word));
}

function clipButton(text, title, onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = text;
  if (title) {
    b.title = kdaWords[title];
    b.dataset.kTitle = title;
  }
  b.addEventListener("click", onClick);
  return b;
}

function drawClips() {
  for (const row of document.querySelectorAll(".kdaClip")) {
    const slot = row.dataset.slot;
    const file = row.querySelector(".kdaClipFile");
    const name = document.createElement("span");
    name.className = "kdaClipName";
    name.textContent = clipNames[slot] ? Snd.shortName(clipNames[slot]) : kdaWords.builtIn;
    name.title = clipNames[slot] || "";
    name.classList.toggle("own", Boolean(clipNames[slot]));
    const parts = [name, clipButton(kdaWords.choose, null, () => chooseClip(slot))];
    if (clipBuffers[slot]) {
      parts.push(clipButton("▶", "play", () => {
        audio ||= new AudioContext();
        if (audio.state !== "running") audio.resume().catch(() => {});
        const keep = kdaPrefs.volume;
        kdaPrefs.volume ||= 50;
        playClip(slot);
        kdaPrefs.volume = keep;
      }));
      parts.push(clipButton("✕", "useBuiltIn", () => clearClip(slot)));
    }
    file.replaceChildren(...parts);
  }
  const spree = K(".kdaSpreeAt");
  if (spree.options.length !== Snd.SPREE_MAX - Snd.SPREE_MIN + 1 || spree.dataset.lang !== lang) {
    spree.replaceChildren();
    for (let n = Snd.SPREE_MIN; n <= Snd.SPREE_MAX; n++) spree.append(new Option(kdaWords.spreeKills(n), String(n)));
    spree.dataset.lang = lang;
  }
  spree.value = String(kdaPrefs.spreeAt);
}

// The meter's picker where it has one (2.1.33 on): a frame's own file input
// opens nothing in the meter on Windows.
function chooseClip(slot) {
  clipSlot = slot;
  if (typeof a2.pickFile === "function") {
    a2.pickFile({ accept: "audio" }).then((f) => f && setClip(slot, Snd.fromPicked(f)), (e) => console.warn(e));
  } else {
    K(".kdaClipPick").click();
  }
}

async function setClip(slot, file) {
  if (!file || !Snd.SLOTS.includes(slot)) return;
  if (file.size > Snd.MAX_BYTES) return clipSay("tooBig");
  let bytes, buffer;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
    buffer = await decode(bytes);
  } catch {
    return clipSay("notAudio");
  }
  try {
    const parts = Snd.pieces(Snd.toBase64(bytes));
    for (let i = 0; i < parts.length; i++) await a2.storage.set(Snd.pieceKey(slot, i), parts[i]);
    await a2.storage.set(Snd.metaKey(slot), { name: file.name, size: file.size, pieces: parts.length });
  } catch (e) {
    console.warn(e);
    return clipSay("saveFailed");
  }
  clipBuffers[slot] = buffer;
  clipNames[slot] = file.name;
  clipSay(null);
  drawClips();
}

async function clearClip(slot) {
  delete clipBuffers[slot];
  delete clipNames[slot];
  drawClips();
  // No delete in the storage: the details go first, then the pieces are emptied.
  await a2.storage.set(Snd.metaKey(slot), null).catch(() => {});
  for (let i = 0; i < Snd.MAX_PIECES; i++) await a2.storage.set(Snd.pieceKey(slot, i), null).catch(() => {});
}

async function loadClip(slot) {
  const meta = await a2.storage.get(Snd.metaKey(slot)).catch(() => null);
  if (!meta || !(meta.pieces > 0) || meta.pieces > Snd.MAX_PIECES) return;
  try {
    const parts = [];
    for (let i = 0; i < meta.pieces; i++) parts.push(await a2.storage.get(Snd.pieceKey(slot, i)));
    if (parts.some((p) => typeof p !== "string")) return;
    clipBuffers[slot] = await decode(Snd.fromBase64(parts.join("")));
    clipNames[slot] = String(meta.name || "?");
  } catch (e) {
    console.warn(e);
  }
}

K(".kdaClipPick").addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (clipSlot) setClip(clipSlot, file);
});
// Dropping a file on a row sets that row's sound.
for (const row of document.querySelectorAll(".kdaClip")) {
  row.addEventListener("dragover", (e) => {
    e.preventDefault();
    row.classList.add("drop");
  });
  row.addEventListener("dragleave", () => row.classList.remove("drop"));
  row.addEventListener("drop", (e) => {
    e.preventDefault();
    row.classList.remove("drop");
    setClip(row.dataset.slot, e.dataTransfer?.files?.[0]);
  });
}
K(".kdaSpreeAt").addEventListener("change", (e) => {
  kdaPrefs.spreeAt = Snd.spreeAt(e.target.value);
  kdaSavePrefs();
});

(async () => {
  const kp = await a2.storage.get("kdaPrefs").catch(() => null);
  if (kp && typeof kp === "object") Object.assign(kdaPrefs, kp);
  kdaPrefs.spreeAt = Snd.spreeAt(kdaPrefs.spreeAt);
  kdaPrefs.abyssAlert = AT.alertMinutes(kdaPrefs.abyssAlert);
  const ab = await a2.storage.get("abyssTime").catch(() => null);
  if (ab && typeof ab === "object") {
    for (const [who, s] of Object.entries(ab)) {
      if (s && typeof s.zones === "object" && !abyssChars[who]) abyssChars[who] = { ...AT.fresh(), ...s, fired: s.fired || {} };
    }
  }
  // Before a2.ready() below: the meter's kept character events come after.
  const oc = await a2.storage.get("outlandCoins").catch(() => null);
  if (oc && typeof oc === "object") coinData = { chars: oc.chars || {}, servers: oc.servers || {} };
  await Promise.all(Snd.SLOTS.map(loadClip));
  const ks = await a2.storage.get("kdaState").catch(() => null);
  if (ks && typeof ks.kills === "number") kdaState = { ...kdaFresh(), ...ks };
  const kv = await a2.storage.get("kdaVictims").catch(() => null);
  if (kv && Array.isArray(kv.items)) kdaVictims = { ...kdaFreshVictims(), ...kv };
  const kr = await a2.storage.get("kdaRanked").catch(() => null);
  // Rows read before the storage came keep the stored base of the same character.
  if (kr && typeof kr === "object") {
    for (const [type, stored] of Object.entries(kr)) {
      const live = kdaRanked[type];
      if (!live) kdaRanked[type] = stored;
      else if (live.who === stored?.who && stored.base) live.base = stored.base;
    }
  }
  K(".kdaVolume").value = kdaPrefs.volume;
  K(".kdaAssistSound").checked = kdaPrefs.assistSound;
  K(".kdaDeathSound").checked = kdaPrefs.deathSound;
  K(".kdaAbyssPopup").checked = kdaPrefs.abyssPopup;
  K(".kdaArenaAlert").checked = kdaPrefs.arenaAlert;
  kdaTranslate(lang);
  kdaTick();
  setInterval(() => {
    kdaTick();
    abyssTick();
  }, 1000);
  // A meter before 2.0.94 sends no kda events: say so once it has had time.
  setTimeout(() => { if (!kdaHeard && !kdaState.kills && !kdaState.deaths && !kdaState.assists) K(".kdaOld").hidden = false; }, 15_000);
  const stored = await a2.storage.get("prefs").catch(() => null);
  if (stored && typeof stored === "object") prefs = { ...DEFAULTS, ...stored };
  const kept = await a2.storage.get("history").catch(() => null);
  if (Array.isArray(kept)) history = kept;
  $(".style").value = prefs.style;
  $(".hideAfter").value = String(prefs.hideAfter);
  $(".size").value = String(prefs.size);
  $(".targetPin").value = prefs.targetPin;
  for (const key of ["popupOpacity", "pinOpacity"]) {
    $(`.${key}`).value = String(prefs[key]);
    $(`.${key}Out`).textContent = `${prefs[key]}%`;
  }
  translate();
  setTab("pvp");
  // Only now the meter hands over the events it kept: the saved counts are in.
  a2.ready();
})();
