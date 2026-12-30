// Roster / Content Overview: every character you play, with what the meter last saw of
// them (class, level, combat power, gear score, Odyle energy), kept between
// sessions. Basic energy refills while you are away, so it is shown as it
// likely is now (≈), until the game says again.
const { CAPS, STEP, ALERT_MODES, nextRefill, estimate, fullAt, EVERY, wastesNext, alertsDue, abyssSide: sideIn, corridorsOpen, shortPower, cubesDue, dungeonOf, rewardGoal,
  achvState, achvMerge, achvToggle, achvGoal, achvShown,
  nextDaily, nextWeekly, nextCycle, resetsBetween, countNow, sumOfChars, serverGroupId, rosterDutyTotals, rosterContentPrefs,
  COIN_WEEK, coinsOf, coinWeek, coinWeekNow } =
  globalThis.RosterLogic;
const SERVERS = globalThis.ROSTER_SERVERS || {};
const UI = globalThis.ROSTER_UI;
const $ = (sel, root = document) => root.querySelector(sel);
// A row's bell (the energy alert's "Ticked characters").
const BELL_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>';

// The page's words in the meter's language (i18n.js), English until it says.
let lang = "en";
let t = UI.en;

// The meter names classes in Korean: each one's place in the words' class
// list, its colour, and its emblem (icons/, as on the Discord status).
const CLASSES = {
  "검성": [0, "#e0a04a", "gladiator"],
  "수호성": [1, "#7fa7d9", "templar"],
  "살성": [2, "#c46ad1", "assassin"],
  "궁성": [3, "#7cc46a", "ranger"],
  "마도성": [4, "#e06a6a", "sorcerer"],
  "정령성": [5, "#6ad1c4", "elementalist"],
  "치유성": [6, "#f0d36a", "cleric"],
  "호법성": [7, "#d18f6a", "chanter"],
  "권성": [8, "#a3a3a3", "fighter"],
};

// chars: { "<name>@<server>": { name, serverId, class, level, cp, gs,
//   energy: { basic, charged, at }, cap, seen, counts } }
// servers: { "<serverId>": { counts } } for content shared on a server.
// counts: { "<entry id>": { v: [left, extra], at } } as the game last said.
// prefs.alert / alertWho / sound: the energy alert (checkAlerts);
// prefs.alerted: { key: mode } the characters alerted for and still over.
// A character's `watch`: its bell, for "Alert for: Ticked characters".
// account.memberEnds: when the account's membership ends (unix ms, 0 none),
// as the game's subscription list last said (meter 2.1.9 on).
const state = {
  chars: {},
  servers: {},
  account: {},
  prefs: { sort: "name", tab: "roster", display: "all", alert: "waste", alertWho: "all", sound: "chime", volume: 100, showKeys: true, alerted: {}, hidden: [], showHidden: false, cubesWarned: {}, removed: {}, rosterContent: rosterContentPrefs() },
};
let current = null; // the key of who is playing now
let gameRunning = true; // meters before 2.0.65 don't say
let saveTimer = 0;
// What each key last held in storage: only a key that changed is written.
const written = {};
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    for (const key of ["chars", "prefs", "servers", "account"]) {
      const json = JSON.stringify(state[key]);
      if (written[key] === json) continue;
      written[key] = json;
      a2.storage.set(key, state[key]).catch((e) => console.warn(e));
    }
  }, 400);
}

const num = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
// What was seen again unchanged keeps when it was first seen: the meter sends
// its last values with every character event, so a count from Monday sent
// again on Wednesday is still Monday's, and its reset has passed since.
// This includes Daily Duty: character.contentCounts[0] has no board timestamp
// or reset, so an unchanged pair cannot confirm a new day's observation.
const same = (a, b) => JSON.stringify({ ...a, at: 0 }) === JSON.stringify({ ...b, at: 0 });
const kept = (prev, next) => (prev && same(prev, next) ? prev : next);

// ── What the meter says ────────────────────────────────────────────────────
// Each character's sheet the meter keeps (meter 2.1.7 on, permission
// "events:stats"): stats and Genus, and the character code a site such as
// aion2lab.dev reads. Characters the meter saw before Roster was installed
// join the list from it.
const sheets = {};
const COPY_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
let copied = null;
// The build code for aion2maps.com's Build Analyzer (meter 2.1.27 on, the
// sheet's plannerCode): titles, wings, pets, Genus and combat power.
const BUILD_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 2 9 5-9 5-9-5 9-5z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/></svg>';
let copiedBuild = null;
// Sheets that come before the saved list is read wait for it (start).
let sheetsReady = false;
let sheetsWaiting = null;
function takeSheets(list) {
  if (!Array.isArray(list)) return;
  if (!sheetsReady) {
    sheetsWaiting = list;
    return;
  }
  let added = false;
  for (const sh of list) {
    if (!sh?.name || !sh.serverId || !sh.code || !realName(sh.name)) continue;
    const key = `${sh.name}@${sh.serverId}`;
    sheets[key] = sh;
    if (state.chars[key]) continue;
    // Removed here (×): the meter's sheet brings it back only once the meter
    // has seen it since. It came straight back on every start (a player's
    // phantom characters, 2026-12-08).
    const removedAt = state.prefs.removed?.[key];
    if (removedAt && !(num(sh.seenAt) > removedAt)) continue;
    state.chars[key] = { name: sh.name, serverId: sh.serverId, cap: CAPS[1], seen: num(sh.seenAt) || undefined };
    const ch = state.chars[key];
    if (sh.className) ch.class = sh.className;
    if (num(sh.level)) ch.level = sh.level;
    if (num(sh.combatPower)) ch.cp = sh.combatPower;
    if (num(sh.gearScore)) ch.gs = sh.gearScore;
    added = true;
  }
  if (added) save();
  render();
}
a2.on("characterSheets", takeSheets);
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    document.body.append(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch {}
    area.remove();
    return ok;
  }
}

// A name the game could give a character: no spaces. Meters before 2.1.10
// took a browser window titled "AION2 ..." for the game, and the rest of its
// title for the character ("TIMERS — Dashboard de Resultados - Google
// Chrome"), and Roster kept it.
const realName = (name) => typeof name === "string" && name.trim() !== "" && !/\s/.test(name.trim());

a2.on("character", (c) => {
  // Only once the server is known: a meter started before the game says the
  // last name played before it knows where, and that made a second, empty
  // character of it (#122).
  if (!c?.name || !c.serverId || !realName(c.name)) {
    globalThis.RosterProgress?.character(null, c);
    return;
  }
  const key = `${c.name}@${c.serverId ?? ""}`;
  // Played again: no longer removed.
  if (state.prefs.removed?.[key]) delete state.prefs.removed[key];
  // 560 until more is seen: only a membership goes over it.
  const ch = (state.chars[key] ||= { name: c.name, serverId: c.serverId, cap: CAPS[1] });
  ch.name = c.name;
  if (c.serverId) ch.serverId = c.serverId;
  if (c.class) ch.class = c.class;
  if (num(c.level)) ch.level = c.level;
  // Meters before 2.0.78 send none of these: what was seen stays.
  if (num(c.combatPower)) ch.cp = c.combatPower;
  if (num(c.gearScore)) ch.gs = c.gearScore;
  // The game's word on the membership (meter 2.1.9 on): a new one wins over
  // caps set by hand, as the energy over 560 does.
  if (typeof c.membershipEnds === "number" && c.membershipEnds !== state.account.memberEnds) {
    state.account.memberEnds = c.membershipEnds;
    for (const other of Object.values(state.chars)) other.capSet = false;
  }
  const e = c.odyleEnergy;
  if (e && Number.isFinite(e.basic) && Number.isFinite(e.charged)) {
    ch.energy = kept(ch.energy, { basic: e.basic, charged: e.charged, at: Date.now() });
    // Over 560 can only be with a membership.
    if (e.basic > CAPS[1]) {
      ch.cap = CAPS[0];
      ch.memberAt = Date.now();
      // The game's own word over a cap set by hand.
      ch.capSet = false;
    }
  }
  // Content counts (meters that send them): each kept with the character or
  // its server, as the content is counted.
  const counts = c.contentCounts;
  if (counts && typeof counts === "object") {
    const at = Date.now();
    for (const x of CONTENT) {
      const v = x.id == null ? null : counts[x.id];
      if (!Array.isArray(v)) continue;
      const home = x.scope === "server" && !x.ofChars ? (state.servers[ch.serverId ?? ""] ||= {}) : ch;
      home.counts ||= {};
      home.counts[x.id] = kept(home.counts[x.id], { v: [Number(v[0]) || 0, Number(v[1]) || 0], at });
    }
  }
  // Wanderer's Coin (logic.js): this character's balance, and what it rose
  // by added to the server's week. Only with an inventory (meter 2.1.7 on).
  const coins = coinsOf(c.inventory);
  let coinsWeek;
  if (coins != null) {
    const server = (state.servers[ch.serverId ?? ""] ||= {});
    const now = Date.now();
    server.coinWeek = coinWeek(server.coinWeek, ch.coins?.n ?? null, coins, now);
    if (ch.coins?.n !== coins) ch.coins = { n: coins, at: now };
    coinsWeek = coinWeekNow(server.coinWeek, now);
  }
  // The shop's weekly limits and the crafts made (meter 2.0.78 on), once the
  // shop or the crafting window has opened: each kept the same way.
  // Kinah gained today and the week's Abyss Points, with its limit (it
  // grows each week).
  const from = { shop: c.shopLimits, craft: c.crafts, kinah: { today: c.kinahToday }, abyss: { week: c.abyssPoints }, outland: { week: coinsWeek } };
  for (const x of OTHER) {
    const [kind, id] = x.id.split(":");
    // An Elyos character's own recipe first: the game lists both sides'
    // recipes, the other side's at 0, which used to win (#123).
    const own = x.elyos && sideOf(ch.serverId) === "elyos" ? from[kind]?.[x.elyos] : undefined;
    const v = own ?? from[kind]?.[id] ?? (x.elyos && from[kind]?.[x.elyos]);
    if (v == null) continue;
    const home = x.scope === "server" ? (state.servers[ch.serverId ?? ""] ||= {}) : ch;
    const n = Array.isArray(v) ? v[0] : v;
    // A shop limit past its reset comes as [0, null]: the next reset isn't
    // known until the shop opens again, so the game's weekly one counts.
    const second = Array.isArray(v) && Number.isFinite(v[1]) ? v[1] : undefined;
    const seen = { v: [Number(n) || 0, 0], at: Date.now() };
    if (x.capFromGame) seen.cap = second;
    else if (second !== undefined) seen.reset = second;
    home.counts ||= {};
    home.counts[x.id] = kept(home.counts[x.id], seen);
  }
  // Abyss Corridors: passage 1000000N is the corridor of artifact 100N
  // (Reshanta's Root, Sulfur Tree Island, Siel's Wings: the two run on
  // 2026-10-25 were 10000001 and 10000002). One still to run has its usage
  // time left (2:10; contentTimes [time, seen at]), a used one comes as a
  // plain 0. Kept only when all three are known (a meter started
  // mid-session has only what changed); counted with the siege (corridors()).
  if (counts && typeof counts === "object") {
    const times = c.contentTimes || {};
    const time = (id) => Number(Array.isArray(times[id]) ? times[id][0] : times[id]);
    const states = PASSAGES.map((id) => (time(id) > 0 ? "left" : Array.isArray(counts[id]) ? "used" : null));
    if (!states.includes(null)) ch.passages = states;
    const pity = time(PITY) > 0 ? "left" : Array.isArray(counts[PITY]) ? "used" : null;
    if (pity) ch.pity = pity;
    // One with time left: the passages were handed out for the holding
    // that lasts until the next siege (or, not known, the weekly reset).
    // Refreshed every 5 minutes at most, so a repeated event writes nothing.
    const until = state.servers[ch.serverId ?? ""]?.siege?.next;
    const left = ch.passagesLeft;
    if ((states.includes("left") || pity === "left") && (!left || left.until !== until || Date.now() - left.at > 300_000)) {
      ch.passagesLeft = { at: Date.now(), until };
    }
  }
  // The Abyss zones' usage time left (ABYSS_ZONES), each as the game last
  // said it: it runs down only while inside, and the game sends the change.
  // Only those that came (a meter started mid-session has only the changed).
  // With it the time Rift Stones added (meter 2.1.7 on), 0 when none.
  const zoneTimes = c.contentTimes || {};
  for (const z of ABYSS_ZONES) {
    const v = zoneTimes[z.id];
    const ms = Number(Array.isArray(v) ? v[0] : v);
    if (v == null || !Number.isFinite(ms)) continue;
    const at = Array.isArray(v) && Number.isFinite(Number(v[1])) ? Number(v[1]) : Date.now();
    const added = Number(c.contentAdded?.[z.id]) || 0;
    (ch.abyss ||= {})[z.id] = { ms, at, added };
  }
  // The items in the bag and personal warehouse that add to content
  // (items.js: Odyle energy, entry tickets, Rift Stones, the selection
  // chests), from each login's list and each change (meter 2.1.7 on, the
  // "events:inventory" permission). Only those are kept. The Server Storage
  // ("server", meter 2.1.12 on) is every character's on the server at once:
  // counted with each, it would be counted as many times, so it isn't.
  if (Array.isArray(c.inventory)) {
    ch.items = {
      at: Date.now(),
      stacks: c.inventory
        .filter((s) => s?.place !== "server" && (ROSTER_ITEMS.adds[s?.item] || ROSTER_ITEMS.chests[s?.item]))
        .map((s) => ({ item: s.item, count: Number(s.count) || 0, place: s.place, expires: Number(s.expires) || null })),
    };
  }
  corridors(ch);
  // Seen now: kept fresh every 30 s while playing (below), so an event alone
  // doesn't write storage again.
  if (key !== current || Date.now() - (ch.seen || 0) > 300_000) ch.seen = Date.now();
  current = key;
  globalThis.RosterProgress?.character(key, c);
  if (achvHeld && key !== achvHeld.was) fileHeld(key);
  if (rewardsHeld && key !== rewardsHeld.was) fileRewards(key);
  save();
  render();
  checkCubes();
  sendTracked();
});
// The Expedition window's Guaranteed Reward progress (decoder 12 57, at
// login): each party dungeon with progress, its count and whether the reward
// was taken. One missing has none yet. Kept whole, as the game said it.
// It comes with the login's lists, 3-4 s before the game names who logged in
// (2026-12-06, three switches): filed with who was playing, each character
// got the one played before's (xanthic). So it waits as a login's
// achievements do: for the next character named who isn't the one playing
// when it came, else REWARDS_HOLD (the same one logged in again), and then
// goes to whoever plays by then.
const REWARDS_HOLD = 10_000;
let rewardsHeld = null; // { v, was: current, timer }
function fileRewards(key) {
  const held = rewardsHeld;
  if (!held) return;
  rewardsHeld = null;
  clearTimeout(held.timer);
  const ch = key ? state.chars[key] : null;
  if (!ch) return;
  ch.rewards = { at: Date.now(), v: held.v };
  save();
  render();
}
a2.on("decoded:dungeon-rewards", (d) => {
  if (!Array.isArray(d?.list)) return;
  const v = {};
  for (const r of d.list) {
    if (!dungeonOf(r?.dungeon)) continue;
    v[r.dungeon] = [Number(r.progress) || 0, r.claimed ? 1 : 0];
  }
  if (rewardsHeld) clearTimeout(rewardsHeld.timer);
  rewardsHeld = { v, was: current, timer: setTimeout(() => fileRewards(current), REWARDS_HOLD) };
});

// The Abyss Artifact Siege (permission "feed:boss-timers"): who holds each
// corridor's artifact, and when the holding resets. From the game as you
// enter the Abyss or open its map (a2.on("abyss")), else the site's copy
// (a2.abyssSiege). Kept per server.
function keepSiege(serverId, d) {
  if (!serverId || !d || !Array.isArray(d.artifacts)) return;
  const holders = {};
  for (const a of d.artifacts) if (a?.id) holders[a.id] = a.owner;
  const war = (d.wars || []).find((w) => w?.event === 1001);
  const next = Number(war?.until) > 0 ? Number(war.until) * 1000 : undefined;
  const server = (state.servers[serverId] ||= {});
  const siege = { holders, next, at: (Number(d.observedAt) || 0) * 1000 || Date.now() };
  if (server.siege && same(server.siege, siege)) return;
  server.siege = siege;
  for (const ch of Object.values(state.chars)) if (ch.serverId === serverId) corridors(ch);
  save();
  render();
}
a2.on("abyss", (d) => keepSiege(state.chars[current]?.serverId, d));
// The side each server plays in the Abyss this matchmaking: two servers of
// one faction can be paired, one of them then on the Elyos side (2303 on 1
// and 2304 on 2, 26 November), and the artifacts' holders are sides, not
// factions. Kept per server until the next matchmaking (the pairings' from).
function recountServer(serverId) {
  for (const ch of Object.values(state.chars)) if (String(ch.serverId) === String(serverId)) corridors(ch);
}
a2.on("abyssPairing", (d) => {
  const now = Date.now();
  const changed = [];
  let wrote = false;
  for (const s of Array.isArray(d?.servers) ? d.servers : []) {
    const id = String(s?.server || "");
    if (!id || (s.side !== 1 && s.side !== 2)) continue;
    const server = (state.servers[id] ||= {});
    if (server.role?.side === s.side && now - server.role.at < 3_600_000) continue;
    if (server.role?.side !== s.side) changed.push(id);
    server.role = { side: s.side, at: now };
    wrote = true;
  }
  if (!wrote) return;
  changed.forEach(recountServer);
  save();
  if (changed.length) render();
});
a2.on("pairings", (p) => {
  const from = Date.parse(p?.from);
  if (!Number.isFinite(from)) return;
  const dropped = Object.entries(state.servers).filter(([, s]) => s?.role && s.role.at < from).map(([id]) => id);
  if (!dropped.length) return;
  for (const id of dropped) delete state.servers[id].role;
  dropped.forEach(recountServer);
  save();
  render();
});
const abyssSide = (serverId) => sideIn(serverId, state.servers[serverId ?? ""]?.role?.side);
// The site's copy, for a server not seen in the Abyss yet this session, or
// once the siege known has passed: asked again after 10 minutes at most.
const asked = new Map();
function askSiege(serverId) {
  if (!serverId || typeof a2.abyssSiege !== "function") return;
  const siege = state.servers[serverId]?.siege;
  if (siege?.next > Date.now() && asked.has(serverId)) return;
  if (Date.now() - (asked.get(serverId) || 0) < 600_000) return;
  asked.set(serverId, Date.now());
  a2.abyssSiege(serverId).then((d) => {
    if (!d || (state.servers[serverId]?.siege?.at || 0) > (Number(d.observedAt) || 0) * 1000) return;
    keepSiege(serverId, d);
  }).catch(() => {});
}

// The corridors a character has done since the last siege: a side can run
// only the ones it holds, so the limit is how many, and done is how many of
// those have no time left. No time on any is all used, or the passages not
// handed out yet (on the first Abyss visit after a siege): all done only
// when one had time left in this holding, else a guess of none done (≈0)
// that the next look at the passages, or a siege arriving, rewrites.
// Without the siege known, all three count and the week's reset stands in
// for it (an estimate). An artifact no side holds closes its corridor to
// both (as far as known); one the meter can't name doesn't.
function corridors(ch) {
  const states = ch.passages;
  if (!states && !ch.pity) return;
  askSiege(ch.serverId);
  const now = Date.now();
  const siege = state.servers[ch.serverId ?? ""]?.siege;
  const side = abyssSide(ch.serverId);
  const ours = corridorsOpen(siege?.holders, side);
  // A side that holds none (its side known) has the pity corridor instead.
  const pity = ours.every((open) => !open);
  const cap = pity ? 1 : ours.filter(Boolean).length;
  if (!pity && !states) return;
  const done = pity ? (ch.pity === "used" ? 1 : 0) : states.filter((st, k) => ours[k] && st === "used").length;
  const prev = ch.counts?.["abyss:corridors"];
  const inPeriod = (x) => x && (x.until ?? x.reset ? now < (x.until ?? x.reset) : !resetsBetween("weekly", x.at, now));
  // None held: nothing to run, whatever the timers say.
  const sure = cap === 0 || done < cap || inPeriod(ch.passagesLeft) || (!prev?.guess && inPeriod(prev));
  ch.counts ||= {};
  ch.counts["abyss:corridors"] = sure
    ? kept(prev, { v: [done, 0], at: now, reset: siege?.next, cap, ...(pity && { pity: true }) })
    : kept(prev, { v: [0, 0], at: now, reset: siege?.next, cap, guess: true, ...(pity && { pity: true }) });
}

a2.on("game", ({ running }) => {
  globalThis.RosterProgress?.game(running);
  gameRunning = !!running;
  if (!gameRunning && current && state.chars[current]) state.chars[current].seen = Date.now();
  if (!gameRunning) current = null;
  save();
  render();
});
a2.on("compact", (on) => document.body.classList.toggle("compact", !!on));
a2.on("language", (code) => {
  const c = String(code || "");
  lang = UI[c] ? c : UI[c.split("-")[0]] ? c.split("-")[0] : "en";
  t = UI[lang];
  fmt = new Intl.NumberFormat(lang);
  applyLanguage();
  render();
  sendTracked();
});

// ── Drawing ────────────────────────────────────────────────────────────────
let fmt = new Intl.NumberFormat("en");
// The game's Odyle Energy crystal, beside what counts it.
function withOdyle(node) {
  node.prepend(odyleIcon());
  return node;
}
function odyleIcon() {
  const img = el("img", "odyleIcon");
  img.src = "icons/odyle.png";
  img.alt = "";
  img.setAttribute("aria-hidden", "true");
  return img;
}
function span(ms) {
  const m = Math.max(0, Math.round(ms / 60_000));
  const u = t.units;
  if (m >= 1440) return `${Math.floor(m / 1440)}${u.d}${u.sep}${Math.floor((m % 1440) / 60)}${u.h}`;
  if (m >= 60) return `${Math.floor(m / 60)}${u.h}${u.sep}${m % 60}${u.m}`;
  return `${m}${u.m}`;
}
function ago(at, now) {
  const m = Math.round((now - at) / 60_000);
  const u = t.units;
  if (m < 2) return t.justNow;
  if (m < 60) return t.ago(`${m}${u.m}`);
  if (m < 48 * 60) return t.ago(`${Math.round(m / 60)}${u.h}`);
  return t.ago(`${Math.round(m / 1440)}${u.d}`);
}
const clock = (at) => new Date(at).toLocaleString(lang, { weekday: "short", hour: "2-digit", minute: "2-digit" });
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const serverName = (id) => SERVERS[lang]?.[id] || SERVERS.en?.[id] || (id ? t.serverN(id) : "");

// A membership is the account's, not a character's: once any character has
// been seen over 560, every one fills to 840 (#121: one at 840/840, two on
// the same server still counted to 560, the third "full" two days late).
// The evidence holds a month, as long as a membership runs, and each
// sighting over 560 renews it; a character seen at 840 before this counts
// from its last reading.
const MEMBER_KEEP_MS = 31 * 24 * 60 * 60 * 1000;
const memberSince = (ch) => ch.memberAt || (ch.cap === CAPS[0] ? ch.energy?.at || 0 : 0);
function capFor(ch, now) {
  // Set by hand (a click on its cap): the player's word.
  if (ch.capSet) return ch.cap;
  // The game's subscription list, when the meter sent it: the membership's
  // end, so an ended one shows 560 again (Catson: 840 two days after it
  // ended, the energy seen over 560 kept it a month).
  const ends = state.account.memberEnds;
  if (typeof ends === "number") return now < ends ? CAPS[0] : CAPS[1];
  const latest = Math.max(0, ...Object.values(state.chars).map(memberSince));
  return latest && now - latest <= MEMBER_KEEP_MS ? CAPS[0] : ch.cap ?? CAPS[1];
}

// Each character's numbers as they likely are now.
function view(key, ch, now) {
  const cap = capFor(ch, now);
  const est = estimate(ch.energy, now, cap);
  const full = fullAt(ch.energy, cap);
  return { key, ch, cap, est, full, playing: key === current && gameRunning };
}

// Each order as it first comes (#125): the character by server then name,
// soonest full first, the numbers largest first. A header clicked again
// turns it around (prefs.sortDir "flip").
const byName = (a, b) => a.ch.name.localeCompare(b.ch.name);
const ORDERS = {
  name: (a, b) => (serverName(a.ch.serverId) || "").localeCompare(serverName(b.ch.serverId) || "") || byName(a, b),
  cp: (a, b) => (b.ch.cp || 0) - (a.ch.cp || 0),
  gs: (a, b) => (b.ch.gs || 0) - (a.ch.gs || 0),
  energy: (a, b) => (b.est?.basic ?? -1) - (a.est?.basic ?? -1),
  charged: (a, b) => (b.est?.charged ?? -1) - (a.est?.charged ?? -1),
  full: (a, b) => (a.est?.full ? 0 : a.full ?? Infinity) - (b.est?.full ? 0 : b.full ?? Infinity),
  seen: (a, b) => (b.playing - a.playing) || (b.ch.seen || 0) - (a.ch.seen || 0),
};
function sorted(rows) {
  const by = ORDERS[state.prefs.sort] || ORDERS.name;
  const dir = state.prefs.sortDir === "flip" ? -1 : 1;
  return rows.sort((a, b) => dir * by(a, b) || byName(a, b));
}

// The headers: which one sorts, and which way.
function renderHead() {
  for (const b of document.querySelectorAll(".head button")) {
    const on = b.dataset.sort === state.prefs.sort;
    b.classList.toggle("on", on);
    b.dataset.dir = on ? (state.prefs.sortDir === "flip" ? "flip" : "first") : "";
  }
}

// Display filtering never removes saved characters or changes their totals.
function visibleCharacter({ key, ch }) {
  const playing = state.chars[current];
  if (!playing) return true;
  if (state.prefs.display === "character") return key === current;
  if (state.prefs.display === "server") return sameServer(ch.serverId, playing.serverId);
  if (state.prefs.display === "faction") {
    const side = sideOf(playing.serverId);
    return !side || sideOf(ch.serverId) === side;
  }
  return true;
}

const sameServer = (a, b) => (serverGroupId(a) ?? a) === (serverGroupId(b) ?? b);

function render() {
  if (state.prefs.tab === "progress") return RosterProgress.render();
  // The Duty tab draws itself (duty.js).
  if (state.prefs.tab === "duty") return;
  if (state.prefs.tab === "achv") {
    renderAchv();
    return;
  }
  if (state.prefs.tab !== "roster") {
    renderContent();
    return;
  }
  const now = Date.now();
  // The refill dial: how far through the 3 hours to the next +15.
  const next = nextRefill(now);
  const done = 100 - ((next - now) / EVERY) * 100;
  $(".dialFill").style.strokeDasharray = `${done} 100`;
  $(".refillIn").textContent = t.in(span(next - now));
  $(".refillIn").title = t.atYourTime(clock(next));
  const daily = nextDaily(now);
  const weekly = nextWeekly(now);
  $(".resets").replaceChildren(
    resetChip(t.dailyReset, daily, now),
    resetChip(t.weeklyReset, weekly, now),
  );

  const q = $(".search").value.trim().toLowerCase();
  const all = Object.entries(state.chars).map(([key, ch]) => view(key, ch, now));
  const rows = sorted(all.filter(visibleCharacter).filter((r) => !q || `${r.ch.name} ${serverName(r.ch.serverId)}`.toLowerCase().includes(q)));
  $(".count").textContent = all.length ? t.count(rows.length, all.length) : "";
  renderRosterDuty(rows, all, now);

  // Full: each refill until they spend some is lost.
  const capped = all.filter((r) => r.est?.full && !r.playing);
  $(".capped").hidden = !capped.length;
  if (capped.length) {
    $(".capped").replaceChildren(
      el("strong", null, t.cappedTitle),
      ...capped.map((r) => el("span", "cappedName", r.ch.name)),
    );
  }

  // Items ending within the week: who, how much Odyle energy, and when.
  const ending = all
    .map((r) => ({ r, e: odyleEnding(heldOf(r.ch, now)) }))
    .filter(({ e }) => e && e.at - now < ENDS_WARN_MS)
    .sort((a, b) => a.e.at - b.e.at);
  $(".ending").hidden = !ending.length;
  if (ending.length) {
    $(".ending").replaceChildren(
      withOdyle(el("strong", null, t.endingTitle)),
      ...ending.map(({ r, e }) => el("span", `endingName${e.at - now < ENDS_URGENT_MS ? " urgent" : ""}`, t.endingLine(r.ch.name, fmt.format(e.amount), span(e.at - now)))),
    );
  }

  renderHead();
  const list = $(".list");
  const entries = ROSTER_ENTRIES.filter((c) => state.prefs.rosterContent[c.name]);
  list.replaceChildren(...rows.map((r) => rowOf(r, now, entries)));
  const empty = $(".empty");
  empty.hidden = rows.length > 0;
  empty.textContent = all.length ? t.noMatch : t.empty;
  const anyStats = all.some((r) => r.ch.cp || r.ch.gs || r.ch.energy);
  $(".foot").textContent = all.length && !anyStats ? t.footOld : t.foot;
}

// ── Content ────────────────────────────────────────────────────────────────
// Each content's cap and recharge, as the game's own tooltips give them
// (Nightmare, Shugo Festival, Ascension Trial, 2026-10-22); Invasion and
// Daily Duty as another roster app shows them. scope: "char" counts per
// character, "server" is shared by every character on a server. The extra
// count the game sends beside one (recharge items) comes on top.
// id: its entry in the game's entry counts (2026-10-24: Nightmare 1+1 and
// Ascension 3+1 as the game showed; Invasion 7 to 6 as a key was used).
// Daily Duty (id 0) is no entry of the game's: the meter reads the Daily
// Duty board, [completed, taken] today. Only completed is shown (taken but
// not done isn't progress); it counts up: "used".
// name: its key among the words' names.
const CONTENT = [
  { name: "nightmare", id: 4, scope: "char", cap: 14, add: 2, every: "daily" },
  { name: "shugo", id: 1, scope: "server", cap: 21, add: 3, every: "daily" },
  { name: "invasion", id: 8, scope: "server", cap: 7, add: 1, every: "daily" },
  // The limit is the server's, the sum of each character's today: each has
  // its own board (the meter sends the one logged in, 0 for one not used
  // since the reset). Kept per character, shown as the server's total.
  { name: "duty", id: 0, scope: "server", ofChars: true, cap: 5, add: 5, every: "daily", used: true },
  { name: "ascension", id: 80000001, scope: "char", cap: 3, add: 3, every: "weekly" },
  // From the passages' timers (see the character event): 0/3 on Nully with
  // three, 2/3 on Nullception with one, as the game showed (2026-10-25).
  { name: "corridors", id: "abyss:corridors", scope: "char", cap: 3, add: 3, every: "weekly", used: true, siege: true },
  // The game's tooltip: 14/14 (+3), +14 a week, applied per server; the
  // only 14+3 entry in the list (2026-10-24).
  { name: "dungeon", id: 101, scope: "server", cap: 14, add: 14, every: "weekly" },
  // The other instanced content with limited entries, rewards or boss kills
  // (the game's ContentsTicket, 2026-11-28 tables): the daily dungeons, the
  // Transcendence and Conquest reward counts, Subjugation, the Ordeal and
  // the three Sanctuaries' attempts and final boss kills. cycle: one comes
  // every so many hours instead of at the daily reset; taken to fall on the
  // hours that meet it, as Odyle energy's do (not seen refilling yet).
  { name: "balaur", id: 102, scope: "char", cap: 7, add: 1, every: "daily" },
  { name: "fafnium", id: 103, scope: "char", cap: 7, add: 1, every: "daily" },
  { name: "deus", id: 60005301, scope: "char", cap: 4, add: 2, every: "daily" },
  { name: "arkanis", id: 60006301, scope: "char", cap: 4, add: 2, every: "daily" },
  { name: "transcend", id: 60000002, scope: "char", cap: 14, add: 1, every: "daily", cycle: 12 },
  { name: "conquest", id: 60000006, scope: "char", cap: 21, add: 1, every: "daily", cycle: 8 },
  { name: "subjugation", id: 70000001, scope: "char", cap: 3, add: 3, every: "weekly" },
  { name: "ordeal", id: 60015101, scope: "char", cap: 7, add: 7, every: "weekly" },
  { name: "forge", id: 90000001, scope: "char", cap: 4, add: 4, every: "weekly" },
  { name: "forgeBoss", id: 90000002, bossOf: "forge", scope: "char", cap: 1, add: 1, every: "weekly" },
  { name: "decon", id: 90000003, scope: "char", cap: 4, add: 4, every: "weekly" },
  { name: "deconBoss", id: 90000004, bossOf: "decon", scope: "char", cap: 7, add: 7, every: "weekly" },
  { name: "chalice", id: 90000005, scope: "char", cap: 4, add: 4, every: "weekly" },
  { name: "chaliceBoss", id: 90000006, bossOf: "chalice", scope: "char", cap: 2, add: 2, every: "weekly" },
  // The game's Remaining Unobtained Cube Count (ContentsTicket 60000009),
  // shared by a server's characters: one goes each time a dungeon's final
  // boss falls and its final Odyle cube is left unopened (against carrying
  // others through for nothing). 10 as the Expedition window showed on every
  // Conquest dungeon (2026-12-04). It isn't refilled by a reset that we know
  // of, so nothing is estimated: the game's word only.
  { name: "cubes", id: 60000009, scope: "server", cap: 10, add: 0, every: "weekly", group: "conquest", cubes: true },
];
const ROSTER_ENTRIES = CONTENT.filter((c) => c.name === "nightmare" || c.name === "ascension");
const ROSTER_DUTY = CONTENT.find((c) => c.name === "duty");
// A content row's name: a dungeon's from the game's map names.
// A Sanctuary's final boss goes by the boss's name (sanctuaryBossName).
const contentName = (c) => (c.bossOf ? sanctuaryBossName(c.bossOf) : c.label != null ? shopText(c.label) : c.name.startsWith("dungeon:") ? t.dungeons[c.name.slice(8)] : t.names[c.name]);
// The Other tab: weekly limits from the shop and the crafting window. id:
// "shop:<item>" or "craft:<recipe>" (as the meter names them, 2026-10-25:
// the server's Odyle Energy craft 1, 2, 3 and the character's 0 to 1, as the
// game showed 3/16 and 1/4). The shop's Odyle Energy, 4 a character and 16 a
// server (BMShopGoods 1209 and 1210), replaced 20 a character (100134) and
// Rift Stones (100135) on 2026-10-29 (#123).
// Each side crafts its own recipe: 3207000N Asmodian, 3107000N Elyos (the
// game's ConversionRecipe table; #123). Kept under the Asmodian id either way.
const OTHER = [
  { name: "odyleCraft", id: "craft:32070001", elyos: "31070001", scope: "server", cap: 16, add: 16, every: "weekly", used: true },
  { name: "odyleCraft", id: "craft:32070002", elyos: "31070002", scope: "char", cap: 4, add: 4, every: "weekly", used: true },
  { name: "buyOdyle", id: "shop:1210", scope: "server", cap: 16, add: 16, every: "weekly", used: true },
  { name: "buyOdyle", id: "shop:1209", scope: "char", cap: 4, add: 4, every: "weekly", used: true },
  // The game's own: 1534 Kinah and 50659 Abyss Points of 2,000,000 as it
  // showed them (2026-10-25). The Abyss limit comes with the points.
  { name: "kinah", id: "kinah:today", scope: "char", cap: 1_000_000, add: 0, every: "daily", used: true },
  { name: "abyss", id: "abyss:week", scope: "char", cap: 2_000_000, add: 0, every: "weekly", used: true, capFromGame: true },
  // Wanderer's Coin earned this week by the server's characters, counted
  // here from their balances (logic.js); each one's balance in its column.
  { name: "outlandCoin", id: "outland:week", scope: "server", cap: COIN_WEEK, add: 0, every: "weekly", used: true, coins: true },
];
// The Command Shops (shops.js, the game's tables): each scroll's weekly
// limit, shared by your characters on a server. The shop says how many were
// bought this week as it opens (01 8C: only those bought, so the shop's
// others are at 0), and how many each purchase took (03 8C), as Verteron's
// 12/12 and the Abyss shop's 5, 1, 2 of 5 showed (2026-12-07).
const SHOPS = globalThis.ROSTER_SHOPS || { shops: [], goods: {}, title: null, texts: { en: [] } };
const shopText = (i) => (i == null ? "" : SHOPS.texts[lang]?.[i] || SHOPS.texts.en?.[i] || "");
for (const [, ids, kind] of SHOPS.shops) {
  for (const id of ids) {
    const [cap, label, shared] = SHOPS.goods[id] || [];
    if (!cap) continue;
    OTHER.push({ name: "command", label, id: `cmd:${id}`, goods: id, kind, scope: shared ? "server" : "char", cap, add: cap, every: "weekly", used: true, group: "commands" });
  }
}
// Which a character can buy in Global (as players know it, 2026-12-07; the
// tables tag Eltnen's as Elyos): a region's, Verteron for the Elyos and
// Eltnen for the Asmodians; the Abyss's by the side the server fights on
// there (an Asmodian server paired against another Asmodian one may be on
// the Elyos side), the Western Root's for the Elyos side, the Eastern's for
// the Asmodian. Any the game has given a count for shows whatever this
// says, and then another of the same name without one doesn't.
const COMMAND_REGION = { elyos: 133019901, asmodian: 144019901 };
const COMMAND_ABYSS = { elyos: 1, asmodian: 2 };
function commandRows(rows, serverId, now) {
  const counts = state.servers[serverId ?? ""]?.counts || {};
  const known = (c) => !!countNow(c, counts[c.id], now);
  const named = new Set(rows.filter(known).map((c) => c.label));
  const side = sideOf(serverId);
  const abyss = abyssSide(serverId);
  return rows.filter((c) => {
    if (known(c)) return true;
    if (named.has(c.label)) return false;
    if (c.kind === 0) return !side || c.goods === COMMAND_REGION[side];
    return !abyss || c.kind === COMMAND_ABYSS[abyss];
  });
}
const PASSAGES = [10000001, 10000002, 10000003];
// The pity corridor (Dungeon_Artifact_Lose_L_01 / _D_01): a portal in each
// side's base for a side that holds none of the artifacts, one run until the
// next siege, on passage 103 (ContentsTicket 10000009; 10000010 is the
// second layer's, level 99, not open yet).
const PITY = 10000009;
// The Abyss zones' usage time, each character's own (the game's
// ContentsTicket: Abyss 3, Abyss_Reshanta_B 9, Abyss_Reshanta_D 13; time
// entries in ms; MapEntrance: 3 Lower Reshanta (map 20), 9 Middle Reshanta
// (map 22, open from 2026-12-30), 13 Outer Reshanta (map 23)). It falls
// only while inside (Lower Abyss on map 20, read 2026-11-28) and is back to
// its basic time at the weekly reset: 1 h each (RechargeMaxTime 3600; all
// three at 1 h after the 2026-12-30 reset, where 7 h, 7 h and 3 h were
// listed), the time items added kept apart (contentAdded, ADDED_MAX).
const ABYSS_ZONES = [
  { id: 3, name: "lower", max: 3_600_000 },
  { id: 9, name: "middle", max: 3_600_000 },
  { id: 13, name: "outer", max: 3_600_000 },
];
// A zone's time left now: the basic time again once a weekly reset has
// passed since the game said it.
function zoneNow(z, seen, now) {
  if (!seen) return null;
  return resetsBetween("weekly", seen.at, now) > 0 ? Math.max(seen.ms, z.max) : seen.ms;
}
// A server's side, as its id says: 1xxx Elyos, 2xxx Asmodian.
const sideOf = (serverId) => ({ 1: "elyos", 2: "asmodian" })[String(serverId ?? "")[0]];

function renderContent() {
  const now = Date.now();
  const other = state.prefs.tab === "other";
  const list = other ? OTHER : CONTENT;
  const table = $(".contentTable");
  // The server and characters of who is playing, else of the last played.
  const chars = Object.entries(state.chars).map(([key, ch]) => ({ key, ch }));
  const lead = state.chars[current] || chars.slice().sort((a, b) => (b.ch.seen || 0) - (a.ch.seen || 0))[0]?.ch;
  const serverId = lead?.serverId;
  const mine = chars.filter((c) => sameServer(c.ch.serverId, serverId))
    .sort((a, b) => (b.key === current) - (a.key === current) || a.ch.name.localeCompare(b.ch.name));
  const visible = mine.filter(visibleCharacter);

  const head = el("tr");
  head.append(el("th", null, t.content));
  const server = el("th", "serverCol", t.server);
  server.append(el("span", "colSub", serverName(serverId) || t.allChars));
  head.append(server);
  for (const { key, ch } of visible) {
    const th = el("th", null, ch.name);
    th.append(el("span", "colSub", key === current && gameRunning ? t.playing : ch.seen ? t.seenAgo(ago(ch.seen, now)) : ""));
    head.append(th);
  }
  const thead = el("thead");
  thead.append(head);

  const tbody = el("tbody");
  const cols = 2 + visible.length;
  const hidden = new Set(state.prefs.hidden);
  const showHidden = !!state.prefs.showHidden;
  let hiddenHere = 0;
  const rewardIds = other ? [] : [...new Set(mine.flatMap((m) => Object.keys(m.ch.rewards?.v || {})))]
    .map((id) => ({ id: Number(id), d: dungeonOf(id) }))
    .filter((r) => r.d)
    .sort((a, b) => a.d.order - b.d.order);
  for (const key of ["daily", "weekly", "conquest", "exploration", "commands"]) {
    let rows = list.filter((x) => (x.group || x.every) === key);
    if (key === "commands") rows = commandRows(rows, serverId, now);
    if (key === "conquest" || key === "exploration") {
      for (const r of rewardIds) {
        if ((r.d.mode === "exploration") === (key === "exploration")) rows.push({ reward: true, id: `reward:${r.id}`, dungeon: r.id, d: r.d, scope: "char", every: "none" });
      }
    }
    // A section hidden whole, or rows hidden one by one (prefs.hidden):
    // left out, or shown dimmed with "Show hidden" on.
    const groupKey = `group:${other ? "other:" : ""}${key}`;
    const groupHidden = rows.length > 0 && hidden.has(groupKey);
    if (groupHidden) hiddenHere++;
    if (groupHidden && !showHidden) continue;
    // A heading's refill: its rows' own when they all share one.
    const kinds = new Set(rows.filter((x) => !x.reward && !x.cubes).map((x) => x.every));
    const every = kinds.size === 1 ? [...kinds][0] : null;
    const headAt = every === "daily" ? nextDaily(now) : every === "weekly" ? nextWeekly(now) : null;
    const group = el("tr", "group");
    const th = el("th", null, key === "daily" ? t.dailyRecharge : key === "weekly" ? t.weeklyRecharge : key === "commands" ? shopText(SHOPS.title) : t.dungeonGroups[key]);
    th.colSpan = cols;
    if (headAt) {
      th.append(el("span", "when", t.in(span(headAt - now))));
      th.title = t.yourTime(clock(headAt));
    }
    th.append(hideButton(groupKey, groupHidden));
    group.append(th);
    if (groupHidden) group.classList.add("isHidden");
    tbody.append(group);
    if (!rows.length) {
      group.remove();
      continue;
    }
    for (const c of rows) {
      const rowKey = String(c.id);
      const rowHidden = hidden.has(rowKey);
      if (rowHidden && !groupHidden) hiddenHere++;
      if (rowHidden && !showHidden) continue;
      const every = c.every;
      const at = every === "daily" ? nextDaily(now) : nextWeekly(now);
      if (c.reward) {
        tbody.append(rewardRow(c, visible, rowKey, rowHidden, groupHidden));
        continue;
      }
      const tr = el("tr", rowHidden || groupHidden ? "isHidden" : null);
      const name = el("td");
      const label = contentName(c);
      const cName = el("div", c.bossOf ? "cName cNameBoss" : "cName", label);
      cName.append(hideButton(rowKey, rowHidden));
      if (c.name === "odyleCraft" || c.name === "buyOdyle") cName.prepend(odyleIcon());
      name.append(cName);
      const meta = el("div", "cMeta");
      meta.append(el("span", `scope ${c.scope}`, c.scope === "char" ? t.perChar : t.serverWide),
        el("span", null, c.cubes ? t.cubesMeta(c.cap) : c.siege ? t.perSiege(c.cap) : c.used ? (every === "weekly" ? t.perWeek(fmt.format(c.cap)) : t.perDay(fmt.format(c.cap)))
          : c.cycle ? t.capCycle(c.cap, c.add, c.cycle) : t.capLine(c.cap, c.add, every === "weekly")));
      name.append(meta);
      tr.append(name);
      const shared = c.ofChars ? sumOfChars(c, mine, now) : state.servers[serverId ?? ""]?.counts?.[c.id];
      const rowAt = c.cycle ? nextCycle(c.cycle, now) : at;
      // Tickets held for it: each character's, or on the server row all of
      // the server's characters'.
      const heldBy = (list) => list.reduce((n, m) => n + (heldOf(m.ch, now).adds[c.id] || 0), 0);
      tr.append(c.scope === "server" ? withHeld(cellOf(c, shared, rowAt, now, "serverCol"), heldBy(mine)) : el("td", "serverCol na"));
      for (const m of visible) tr.append(c.scope === "char" ? withHeld(cellOf(c, m.ch.counts?.[c.id], rowAt, now), heldBy([m])) : c.coins ? coinCell(m.ch, now) : el("td", "na"));
      tbody.append(tr);
    }
  }
  table.replaceChildren(thead, tbody);
  // "Show hidden": there only while something is hidden here (or it's on).
  const toggle = $(".showHidden");
  toggle.hidden = !hiddenHere && !showHidden;
  toggle.textContent = showHidden ? t.hideHiddenAgain : t.showHidden(hiddenHere);
  toggle.setAttribute("aria-pressed", String(showHidden));
  // Meters before 2.0.78 send no counts: say so rather than only "?".
  const ids = new Set(list.map((x) => String(x.id)));
  const has = (counts) => counts && Object.keys(counts).some((id) => ids.has(id));
  const any = chars.some(({ ch }) => has(ch.counts)) || Object.values(state.servers).some((s) => has(s.counts));
  $(".placeholder").textContent = other ? (any ? t.otherNote : t.otherNone) : any ? t.placeholder : t.placeholderNone;
}

// A Guaranteed Reward row: the dungeon and mode, then each character's
// progress to the goal (where the window has shown it) as the game last said
// at that character's login, or "?" for one not logged in since.
function rewardRow(c, visible, rowKey, rowHidden, groupHidden) {
  const now = Date.now();
  const goal = rewardGoal(c.dungeon);
  const tr = el("tr", rowHidden || groupHidden ? "isHidden" : null);
  const name = el("td");
  const cName = el("div", "cName", c.d.key ? t.dungeons[c.d.key] || t.dungeonN(c.d.base) : t.dungeonN(c.d.base));
  cName.append(hideButton(rowKey, rowHidden));
  name.append(cName);
  const meta = el("div", "cMeta");
  meta.append(el("span", "scope char", t.perChar), el("span", null, [t.guaranteed, t.modes[c.d.mode]].filter(Boolean).join(" · ")));
  name.append(meta);
  tr.append(name, el("td", "serverCol na"));
  for (const m of visible) {
    const rec = m.ch.rewards;
    const td = el("td", "cell");
    if (!rec) {
      td.append(el("div", "cellValue unknownValue", "?"), el("div", "bar"), el("div", "cellNote", ""));
      td.title = t.guaranteedNone;
      tr.append(td);
      continue;
    }
    const [n, claimed] = rec.v[c.dungeon] || [0, 0];
    const value = el("div", "cellValue");
    value.append(el("b", null, fmt.format(n)));
    if (goal) value.append(el("span", "of", ` / ${fmt.format(goal)}`));
    const bar = el("div", "bar");
    const fill = el("span", "barSeen");
    fill.style.width = `${goal ? Math.min(100, (claimed ? 1 : n / goal) * 100) : 0}%`;
    bar.append(fill);
    td.append(value, bar, el("div", "cellNote", claimed ? t.claimed : ""));
    if (claimed) td.classList.add("claimed");
    td.title = `${t.tipGuaranteed}
${t.tipSaid(ago(rec.at, now), 0)}`;
    tr.append(td);
  }
  return tr;
}

function sanctuaryBossName(dungeonKey) {
  const dungeon = t.names[dungeonKey];
  const boss = t.sanctuaryBosses?.[dungeonKey];
  return boss ? `${dungeon} · ${boss}` : t.finalBoss(dungeon);
}

// A row's or section's hide button (prefs.hidden holds the keys): "Hide",
// or "Show" on one hidden and shown with "Show hidden" on.
function hideButton(key, isHidden) {
  const b = el("button", "hideRow", isHidden ? t.unhide : t.hide);
  b.type = "button";
  b.title = isHidden ? t.unhideTip : t.hideTip;
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    const list = new Set(state.prefs.hidden);
    if (list.has(key)) list.delete(key);
    else list.add(key);
    state.prefs.hidden = [...list];
    save();
    render();
  });
  return b;
}

// A content cell with the tickets held for it under its note.
function withHeld(td, n) {
  if (n > 0) {
    const note = el("div", "cellHeld", t.heldTickets(fmt.format(n)));
    note.title = t.tipHeldCell;
    td.append(note);
  }
  return td;
}

// A character's Wanderer's Coin balance, under the server's week: "?" until
// the meter has sent its inventory.
function coinCell(ch, now) {
  const td = el("td", "cell");
  const n = ch.coins?.n;
  const value = el("div", `cellValue${n == null ? " unknownValue" : ""}`);
  value.append(el("b", null, n == null ? "?" : fmt.format(n)));
  td.append(value, el("div", "bar"), el("div", "cellNote", n == null ? "" : t.coinsHeld));
  td.title = n == null ? t.tipNotSeen : t.tipCoinsHeld(ago(ch.coins.at, now));
  return td;
}

// A count: left / cap (+extra), a bar, and when it next recharges. "?" when
// the game hasn't said it yet (or its entry isn't known).
function cellOf(c, seen, at, now, cls = "") {
  if (seen?.cap >= 0 && (seen.cap > 0 || c.siege)) c = { ...c, cap: seen.cap };
  // Odyle Energy's rows in the energy's blue.
  const odyle = c.name === "odyleCraft" || c.name === "buyOdyle" ? " odyle" : "";
  const td = el("td", `cell${odyle} ${cls}`.trim());
  // Nothing to do (your side holds no corridor's artifact): a dash.
  if (c.cap === 0 && seen) {
    td.append(el("div", "cellValue unknownValue", "—"), el("div", "bar"), el("div", "cellNote", c.siege ? t.noneHeld : ""));
    td.title = c.siege ? t.tipNoneHeld : "";
    return td;
  }
  const est = countNow(c, seen, now);
  const value = el("div", `cellValue${est ? "" : " unknownValue"}`);
  value.append(el("b", null, est ? `${est.gained || est.reset ? "≈" : ""}${fmt.format(est.left)}` : "?"), el("span", "of", ` / ${fmt.format(c.cap)}`));
  if (est?.extra && !c.used) value.append(el("span", "extra", ` +${est.extra}`));
  const bar = el("div", "bar");
  if (est) {
    const fill = el("span", "barSeen");
    fill.style.width = `${Math.min(100, ((est.left - est.gained) / c.cap) * 100)}%`;
    const grown = el("span", "barGrown");
    grown.style.width = `${Math.min(100, (est.gained / c.cap) * 100)}%`;
    bar.append(fill, grown);
  }
  const next = seen?.reset && seen.reset > now ? seen.reset : at;
  const note = c.used
    ? (c.siege ? (est && seen.reset > now ? t.untilSiege(span(seen.reset - now)) : "")
      : est?.full ? (c.name === "command" || c.name === "buyOdyle" ? t.allBought : t.allDone) : c.id === 0 ? t.doneToday(span(at - now)) : c.every === "daily" ? t.usedToday(span(next - now)) : t.usedWeek(span(next - now)))
    : est?.full ? t.full : t.plusIn(c.add, span(at - now));
  td.append(value, bar, el("div", `cellNote${est?.full ? " isFull" : ""}`, seen?.pity ? [t.pity, note].filter(Boolean).join(" · ") : note));
  if (est?.full) td.classList.add("full");
  td.title = !est
    ? (c.id == null ? t.tipUnknownRecord : c.siege ? (seen ? t.tipAfterSiege : t.tipCorridorsUnknown) : t.tipNotSeen)
    : c.used
      ? (c.id !== 0 ? (est.reset ? t.tipUsedReset(seen.v[0]) : c.id.startsWith("shop:") || c.id.startsWith("craft:") || c.id.startsWith("cmd:") ? t.tipUsed(est.left, ago(seen.at, now)) : t.tipSaid(ago(seen.at, now), 0))
        : est.reset ? t.tipDutyReset(seen.v[0]) : t.tipDutyToday(est.left, seen.v[1]))
    : est.gained
      ? t.tipGained(est.left - est.gained, ago(seen.at, now), est.gained, est.extra)
      : t.tipSaid(ago(seen.at, now), est.extra);
  if (seen?.pity) td.title = `${t.tipPity}
${td.title}`.trim();
  // Wanderer's Coin: counted here from the balances, not the game's count.
  if (c.coins) td.title = t.tipCoins(fmt.format(c.cap));
  // Unobtained cubes: all left is the usual state, not a refill going to
  // waste; low is the warning (cubesDue).
  if (c.cubes) {
    td.classList.remove("full");
    const low = est && est.left <= CUBES_MARK;
    td.classList.toggle("low", !!low);
    td.querySelector(".cellNote").replaceChildren(est ? (low ? t.cubesLow(est.left) : "") : "");
    td.querySelector(".cellNote").className = `cellNote${low ? " isLow" : ""}`;
    td.title = est ? `${t.tipCubes}
${t.tipSaid(ago(seen.at, now), 0)}` : t.tipCubes;
  }
  return td;
}

function showTab(tab) {
  if (tab === "progress" && !globalThis.RosterProgress) tab = "roster";
  state.prefs.tab = ["content", "other", "duty", "achv", "progress"].includes(tab) ? tab : "roster";
  const duty = state.prefs.tab === "duty";
  const achv = state.prefs.tab === "achv";
  const progress = state.prefs.tab === "progress";
  document.body.classList.toggle("tab-progress", progress);
  $(".progressView").hidden = !progress;
  const table = state.prefs.tab !== "roster" && !achv && !progress;
  document.body.classList.toggle("tab-content", table);
  document.body.classList.toggle("tab-duty", duty);
  document.body.classList.toggle("tab-achv", achv);
  $(".contentView").hidden = !table || duty;
  $(".achvView").hidden = !achv;
  achvKey = "";
  globalThis.RosterDuty?.show(duty);
  for (const b of document.querySelectorAll(".tabs button")) b.setAttribute("aria-selected", String(b.dataset.tab === state.prefs.tab));
  revealTab();
  render();
}
function revealTab() {
  document.querySelector('.tabs [aria-selected="true"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
}
$(".tabs").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-tab]");
  if (!b) return;
  showTab(b.dataset.tab);
  save();
});

function resetChip(label, at, now) {
  const chip = el("span", "chip");
  chip.append(el("span", "chipLabel", label), el("span", "chipValue", span(at - now)));
  chip.title = t.yourTime(clock(at));
  return chip;
}
// What a character holds that adds to content, as last seen, without what
// has ended since: by content id how much (a count, or ms of time), the
// selection chests, and each stack that ends, with how much and when.
function heldOf(ch, now) {
  const out = { adds: {}, chests: 0, ending: [] };
  for (const s of ch.items?.stacks || []) {
    if (s.expires && s.expires <= now) continue;
    const add = ROSTER_ITEMS.adds[s.item];
    if (add) {
      const amount = add[1] * s.count;
      out.adds[add[0]] = (out.adds[add[0]] || 0) + amount;
      if (s.expires) out.ending.push({ content: add[0], amount, at: s.expires });
    } else if (ROSTER_ITEMS.chests[s.item]) {
      out.chests += s.count;
      if (s.expires) out.ending.push({ content: "chest", amount: s.count, at: s.expires });
    }
  }
  return out;
}
const ODYLE = 60000001;
// What items can add to an Abyss zone at most (the game's "Added Usage
// Time", ContentsTicket ItemChargeMaxTime): 7 h each.
const ADDED_MAX = 7 * 3_600_000;
// Items ending this soon are called out (amber), and sooner still (red).
const ENDS_WARN_MS = 7 * 86_400_000;
const ENDS_URGENT_MS = 2 * 86_400_000;
// The soonest Odyle energy to end: { amount, at } (all that ends that day).
function odyleEnding(held) {
  const ends = held.ending.filter((e) => e.content === ODYLE).sort((a, b) => a.at - b.at);
  if (!ends.length) return null;
  const first = ends[0].at;
  return { at: first, amount: ends.filter((e) => e.at - first < 86_400_000).reduce((n, e) => n + e.amount, 0) };
}

function renderRosterDuty(rows, all, now) {
  const summary = $(".rosterDutyTotals");
  const totals = state.prefs.rosterContent.duty ? rosterDutyTotals(ROSTER_DUTY, rows, all, now) : [];
  summary.hidden = !totals.length;
  summary.replaceChildren(...totals.map(({ serverId, characters, total }) => {
    const observed = total?.observed ?? 0;
    const chip = el("div", `facet${total ? "" : " unknown"}`);
    const line = el("span", "rosterDutyValue");
    line.append(
      el("b", null, `${serverName(serverId)} · ${t.dutyCompletedToday}`),
      el("span", "v", total ? fmt.format(total.v[0]) : "?"),
    );
    chip.append(line, el("span", "rosterDutyCoverage", t.dutyCoverage(fmt.format(observed), fmt.format(characters))));
    return chip;
  }));
}

// Under each character: its server's keys and its own content and items.
// Shugo keys fill to 12, 21 with a membership (ContentsTicket 1).
function extrasOf(ch, now, entries) {
  const line = el("div", "extras");
  const shared = state.servers[ch.serverId ?? ""]?.counts || {};
  const keys = el("span", "group keys");
  keys.append(el("b", "groupName", t.short.keys));
  let refill = null;
  for (const name of ["shugo", "invasion"]) {
    const base = CONTENT.find((x) => x.name === name);
    const c = name === "shugo" ? { ...base, cap: capFor(ch, now) === CAPS[0] ? 21 : 12 } : base;
    const n = countNow(c, shared[c.id], now);
    const item = el("span", `facet keys ${name}${n ? (n.left >= c.cap ? " full" : "") : " unknown"}`);
    item.append(el("b", null, t.short[name]), el("span", "v", n ? `${n.left}/${c.cap}` : "—"));
    item.title = `${t.names[name]}: ${n ? t.tipKeys(c.add) : t.tipNotSeen}`;
    if (n && n.left < c.cap) refill = nextDaily(now);
    keys.append(item);
  }
  // Both come at the daily reset: said once.
  if (refill) keys.append(el("span", "facet when", t.refillIn(span(refill - now))));
  const zones = el("span", "group");
  zones.append(el("b", "groupName", t.short.abyss));
  const held = heldOf(ch, now);
  for (const z of ABYSS_ZONES) {
    const seen = ch.abyss?.[z.id];
    const ms = zoneNow(z, seen, now);
    const added = seen?.added || 0;
    const item = el("span", `facet zone${ms == null ? " unknown" : ms + added <= 0 ? " spent" : ""}`);
    item.append(el("b", null, t.short[z.name]), el("span", "v", ms == null ? "—" : span(ms)));
    // The time Rift Stones added, apart, as the game shows it.
    if (added > 0) item.append(el("span", "plus", `+${span(added)}`));
    item.title = `${t.zones[z.name]}: ${ms == null ? t.tipNotSeen : t.tipZone(span(z.max), clock(nextWeekly(now)))}`
      + (ms == null ? "" : `\n${t.tipAdded(span(added), span(ADDED_MAX))}`);
    zones.append(item);
  }
  // Rift Stones held for each zone (the Middle Abyss's own from 2026-12-30),
  // and how much of them fits.
  for (const z of ABYSS_ZONES) {
    const stones = held.adds[z.id] || 0;
    if (stones <= 0) continue;
    const room = Math.max(0, ADDED_MAX - (ch.abyss?.[z.id]?.added || 0));
    const item = el("span", "facet held");
    item.append(el("b", null, `${t.short.stones} ${t.short[z.name]}`), el("span", "v", span(stones)));
    item.title = t.tipStones(t.zones[z.name], span(stones), span(room));
    zones.append(item);
  }
  line.append(keys, zones);

  if (entries.length) {
    const group = el("span", "group");
    for (const c of entries) {
      const seen = ch.counts?.[c.id];
      const n = countNow(c, seen, now);
      const chip = el("span", `facet${n ? "" : " unknown"}`);
      chip.append(el("b", null, t.names[c.name]),
        el("span", "v", n ? `${n.gained ? "≈" : ""}${fmt.format(n.left)}/${fmt.format(c.cap)}` : "?"));
      if (n?.extra) chip.append(el("span", "plus", `+${fmt.format(n.extra)}`));
      chip.title = !n ? t.tipNotSeen : n.gained
        ? t.tipGained(n.left - n.gained, ago(seen.at, now), n.gained, n.extra)
        : t.tipSaid(ago(seen.at, now), n.extra);
      group.append(chip);
    }
    line.append(group);
  }

  // Odyle energy held in items, what it all comes to, and the soonest to end.
  const stored = held.adds[ODYLE] || 0;
  if (ch.items && stored > 0) {
    const odyle = el("span", "group odyleHeld");
    odyle.append(withOdyle(el("b", "groupName", t.short.odyle)));
    const est = estimate(ch.energy, now, capFor(ch, now));
    const heldChip = el("span", "facet odyle");
    heldChip.append(el("b", null, t.short.held), el("span", "v", fmt.format(stored)));
    heldChip.title = t.tipHeld;
    odyle.append(heldChip);
    if (est) {
      const total = el("span", "facet odyle");
      total.append(el("b", null, t.short.total), el("span", "v", fmt.format(est.basic + est.charged + stored)));
      total.title = t.tipTotal(fmt.format(est.basic), fmt.format(est.charged), fmt.format(stored));
      odyle.append(total);
    }
    const ending = odyleEnding(held);
    if (ending) {
      const left = ending.at - now;
      const chip = el("span", `facet ends${left < ENDS_URGENT_MS ? " urgent" : left < ENDS_WARN_MS ? " warn" : ""}`);
      chip.append(el("span", "v", fmt.format(ending.amount)), el("b", null, t.endsIn(span(left))));
      chip.title = t.tipEnds(fmt.format(ending.amount), clock(ending.at));
      odyle.append(chip);
    }
    line.append(odyle);
  }
  if (ch.items) {
    // Entry tickets and selection chests held, by content.
    const tickets = el("span", "group tickets");
    tickets.append(el("b", "groupName", t.short.items));
    for (const c of CONTENT) {
      const n = held.adds[c.id];
      if (!n) continue;
      const chip = el("span", "facet held");
      // contentName: the bosses' entries have no t.names of their own.
      chip.append(el("b", null, t.short[c.name] || contentName(c)), el("span", "v", `+${fmt.format(n)}`));
      chip.title = t.tipTickets(contentName(c), fmt.format(n));
      tickets.append(chip);
    }
    if (held.chests) {
      const chip = el("span", "facet held");
      chip.append(el("b", null, t.short.chests), el("span", "v", fmt.format(held.chests)));
      chip.title = t.tipChests;
      tickets.append(chip);
    }
    if (tickets.children.length > 1) line.append(tickets);
  }
  return line;
}

function rowOf(r, now, entries) {
  const { ch, cap: capOf, est, full, playing } = r;
  const li = el("li", "row");
  li.dataset.key = r.key;
  if (playing) li.classList.add("playing");
  if (est?.full) li.classList.add("full");
  const [classAt, color, icon] = CLASSES[ch.class] || [null, "#8a93a6", null];
  const className = classAt == null ? null : t.classes[classAt];
  li.style.setProperty("--c", color);

  const who = el("div", "who");
  // The class emblem; the name's initial while the class isn't known.
  const badge = el("span", icon ? "badge emblem" : "badge", icon ? "" : ch.name.slice(0, 1).toUpperCase());
  if (icon) {
    const img = el("img");
    img.src = `icons/${icon}.png`;
    img.alt = "";
    badge.append(img);
  }
  badge.title = className || t.classUnknown;
  const names = el("div", "names");
  const nameLine = el("div", "name", ch.name);
  if (playing) nameLine.append(el("span", "now", t.playing));
  const sub = [className, ch.level ? t.lv(ch.level) : null, serverName(ch.serverId)].filter(Boolean).join(" · ");
  names.append(nameLine, el("div", "sub", sub));
  if (!playing && ch.seen) names.append(el("div", "seen", t.playedAgo(ago(ch.seen, now))));
  // The Abyss Corridors this siege (corridors()): done of the ones its side
  // holds; ≈ a guess (passages not handed out yet), ? not known since the
  // siege; none shown when the side holds none.
  const corr = CONTENT.find((x) => x.name === "corridors");
  const seenCorr = ch.counts?.["abyss:corridors"];
  if (seenCorr && seenCorr.cap !== 0) {
    const n = countNow(corr, seenCorr, now);
    const cap = seenCorr.cap ?? corr.cap;
    const done = n ? Math.min(n.left, cap) : null;
    // In the character's faction's colour while it has corridors to run.
    const side = sideOf(ch.serverId);
    const pill = el("span", `corr${done == null ? " unknown" : done >= cap ? " done" : " todo"}${side ? ` ${side}` : ""}`,
      `${t.names.corridors} ${done == null ? "?" : `${seenCorr.guess ? "≈" : ""}${done}/${cap}`}`);
    pill.title = done == null ? t.corrUnknown : done >= cap ? t.corrDone : t.corrTodo(cap - done);
    names.append(pill);
  }
  const remove = el("button", "remove", "×");
  remove.type = "button";
  remove.title = t.removeTip;
  const bell = el("button", `bell${ch.watch ? " on" : ""}`);
  bell.type = "button";
  bell.title = t.bellTip;
  bell.setAttribute("aria-pressed", String(!!ch.watch));
  bell.innerHTML = BELL_SVG;
  const sheet = sheets[r.key];
  const parts = [badge, names];
  if (sheet) {
    const done = copied?.key === r.key && Date.now() - copied.at < 2000;
    const code = el("button", `copyCode${done ? " done" : ""}`);
    code.type = "button";
    code.title = done ? t.codeCopied : sheet.genus ? t.codeTip : `${t.codeTip}
${t.codeNoGenus}`;
    code.innerHTML = done ? "✓" : COPY_SVG;
    parts.push(code);
    if (sheet.plannerCode) {
      const built = copiedBuild?.key === r.key && Date.now() - copiedBuild.at < 2000;
      const build = el("button", `copyCode copyBuild${built ? " done" : ""}`);
      build.type = "button";
      build.title = built ? t.buildCopied : sheet.titles && sheet.wings ? t.buildTip : `${t.buildTip}
${t.buildMissing}`;
      build.innerHTML = built ? "✓" : BUILD_SVG;
      parts.push(build);
    }
  }
  who.append(...parts, bell, remove);

  const cp = el("div", `num cp${ch.cp ? "" : " none"}`, ch.cp ? shortPower(ch.cp, lang) : "—");
  if (ch.cp) cp.title = fmt.format(ch.cp);
  cp.dataset.label = t.colCombat;
  const gs = el("div", `num gs${ch.gs ? "" : " none"}`, ch.gs ? fmt.format(ch.gs) : "—");
  gs.dataset.label = t.colGear;

  const energy = el("div", "energy");
  if (est) {
    const top = el("div", "energyTop");
    const value = el("span", "energyValue", `${est.gained ? "≈" : ""}${fmt.format(est.basic)}`);
    const cap = el("button", "cap", `/ ${capOf}`);
    cap.type = "button";
    cap.title = t.capTip;
    top.append(value, cap);
    const bar = el("div", "bar");
    const seenPart = el("span", "barSeen");
    seenPart.style.width = `${Math.min(100, (ch.energy.basic / capOf) * 100)}%`;
    const grownPart = el("span", "barGrown");
    grownPart.style.width = `${Math.min(100, (est.gained / capOf) * 100)}%`;
    bar.append(seenPart, grownPart);
    energy.append(top, bar);
    energy.title = est.gained
      ? t.energyGained(ch.energy.basic, ago(ch.energy.at, now), est.gained)
      : t.energySaid(ago(ch.energy.at, now));
    // Too near the cap for the next +15: say when to use some by.
    const wasteAt = wastesNext(ch.energy, capOf, now);
    if (wasteAt) {
      value.classList.add("wastes");
      energy.title += `\n${t.wastesNext(clock(wasteAt))}`;
    }
  } else {
    energy.append(el("span", "unknown", "—"));
    energy.title = t.tipNotSeen;
  }

  const charged = el("div", `num charged${est ? "" : " none"}`, est ? fmt.format(est.charged) : "—");
  charged.dataset.label = t.colCharged;
  charged.title = t.colCharged;
  const fullIn = el("div", "num fullIn");
  if (!est) fullIn.append(el("span", "unknown", "—"));
  else if (est.full) fullIn.append(el("span", "isFull", t.fullLabel));
  else {
    fullIn.append(el("span", null, span(full - now)), el("span", "fullWhen", clock(full)));
  }
  fullIn.dataset.label = t.colFullIn;

  li.append(who, cp, gs, energy, charged, fullIn, extrasOf(ch, now, entries));
  return li;
}

// ── Using it ───────────────────────────────────────────────────────────────
$(".list").addEventListener("click", (e) => {
  const li = e.target.closest("li[data-key]");
  if (!li) return;
  const ch = state.chars[li.dataset.key];
  if (!ch) return;
  if (e.target.closest(".copyBuild")) {
    const code = sheets[li.dataset.key]?.plannerCode;
    if (!code) return;
    copyText(code).then((ok) => {
      if (!ok) return;
      copiedBuild = { key: li.dataset.key, at: Date.now() };
      render();
      setTimeout(render, 2100);
    });
  } else if (e.target.closest(".copyCode")) {
    const sheet = sheets[li.dataset.key];
    if (!sheet) return;
    copyText(sheet.code).then((ok) => {
      if (!ok) return;
      copied = { key: li.dataset.key, at: Date.now() };
      render();
      setTimeout(render, 2100);
    });
  } else if (e.target.closest(".bell")) {
    ch.watch = !ch.watch;
    save();
    render();
    checkAlerts();
  } else if (e.target.closest(".cap")) {
    // From what it shows now (the account's 840 too), to the other.
    ch.cap = capFor(ch, Date.now()) === CAPS[0] ? CAPS[1] : CAPS[0];
    ch.capSet = true;
    save();
    render();
  } else if (e.target.closest(".remove")) {
    // A second click within 3 s removes it.
    const button = e.target.closest(".remove");
    if (button.classList.contains("confirm")) {
      globalThis.RosterProgress?.remove(li.dataset.key);
      delete state.chars[li.dataset.key];
      // Kept removed: not brought back by the meter's character sheets.
      (state.prefs.removed ||= {})[li.dataset.key] = Date.now();
      save();
      render();
    } else {
      button.classList.add("confirm");
      button.textContent = globalThis.RosterProgress?.has(li.dataset.key) ? t.progress.remove : t.removeConfirm;
      setTimeout(() => render(), 3000);
    }
  }
});
$(".search").addEventListener("input", render);
$(".sort").addEventListener("change", (e) => {
  state.prefs.sort = e.target.value;
  state.prefs.sortDir = "";
  save();
  render();
});
$(".head").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-sort]");
  if (!b) return;
  const again = state.prefs.sort === b.dataset.sort;
  state.prefs.sort = b.dataset.sort;
  state.prefs.sortDir = again && state.prefs.sortDir !== "flip" ? "flip" : "";
  $(".sort").value = state.prefs.sort;
  save();
  render();
});
$(".display").addEventListener("change", (e) => {
  state.prefs.display = e.target.value;
  save();
  render();
});
// The Shugo Festival and Dimensional Invasion keys under each character.
$(".showKeys").addEventListener("change", (e) => {
  state.prefs.showKeys = e.target.checked;
  document.body.classList.toggle("hideKeys", !state.prefs.showKeys);
  save();
});
const rosterContentControls = document.querySelectorAll("[data-roster-content]");
for (const input of rosterContentControls) {
  input.addEventListener("change", () => {
    state.prefs.rosterContent[input.dataset.rosterContent] = input.checked;
    save();
    render();
  });
}

// ── Achievements ───────────────────────────────────────────────────────────
// The game's Achievements window per character (achievements.js: the
// window's list, steps, names and goals), from the list the game sends at
// each login (83 56) and each change after (84 56). Each achievement is
// kept as [count, steps whose reward was taken] (logic.js achvState). Up to
// ACHV_MAX picked ("tracked") per character show in a window over the game
// (the "achievements" widget), live as the counts change.
const ACHV = globalThis.ROSTER_ACHIEVEMENTS || { sets: [], groups: {}, list: {}, texts: { en: [] } };
const ACHV_WIDGET = "achievements";
const ACHV_MAX = 10;
const achvKnown = (id) => Object.prototype.hasOwnProperty.call(ACHV.list, id);
// A Season Mission that starts again each week (achievements.js flag 2).
const achvWeekly = (id) => !!(ACHV.list[id]?.[5] & 2);
// A season's set (kind 1): every season's and region's are listed, the
// login's list carries the current one's, so only groups with records show.
const achvSeasonSet = (s) => ACHV.sets[s]?.[2] === 1;
const achvText = (i) => (i == null ? "" : ACHV.texts[lang]?.[i] || ACHV.texts.en?.[i] || "");
// Sets open in the list (closed ones are remembered for the run).
const achvClosed = new Set();
let achvKey = "";

// Whose events: the character the meter stamps it with, else who plays now.
function achvOwner(meta) {
  const c = meta?.character;
  if (c?.name && c?.serverId) {
    const key = `${c.name}@${c.serverId}`;
    state.chars[key] ||= { name: c.name, serverId: c.serverId, cap: CAPS[1] };
    return key;
  }
  return current;
}
// A login's whole list (83 56) comes some seconds before the game names the
// character (its self record, ~4 s after, 2026-12-05), so the meter can't say
// whose it is yet, or names the one played before a switch: it was dropped.
// It waits for the next character named who isn't the one playing when it
// came, else ACHV_HOLD and then goes to whoever plays by then. Changes that
// come meanwhile (84 56) follow it.
const ACHV_HOLD = 10_000;
let achvHeld = null; // { lists: [[records, full], ...], was: current, timer }
function fileHeld(key) {
  const held = achvHeld;
  if (!held) return;
  achvHeld = null;
  clearTimeout(held.timer);
  for (const [records, full] of held.lists) fileAchievements(key, records, full);
}
function takeAchievements(records, full, meta) {
  if (achvHeld) {
    achvHeld.lists.push([records, full]);
    return;
  }
  if (full) {
    achvHeld = { lists: [[records, full]], was: current, timer: setTimeout(() => fileHeld(current), ACHV_HOLD) };
    return;
  }
  fileAchievements(achvOwner(meta), records, full);
}
function fileAchievements(key, records, full) {
  const ch = key ? state.chars[key] : null;
  if (!ch) return;
  const next = achvMerge(ch.achv?.v, records, full, achvKnown, achvWeekly, Date.now());
  if (!next) return;
  ch.achv = { at: Date.now(), v: next };
  save();
  if (state.prefs.tab === "achv") render();
  sendTracked();
}
// ── Command Shops ──────────────────────────────────────────────────────────
// A shop opening (01 8C): the goods bought this week, those with none left
// out, so its others are at 0 (by the shop that sells the first listed; a
// shop with none bought lists nothing, and nothing is changed). A purchase
// (03 8C): how many of each it took, on top of the week's count (the shop
// was opened just before, so the count is known; else none this week).
function commandHome(meta, row) {
  const key = achvOwner(meta);
  const ch = key ? state.chars[key] : null;
  if (!ch) return null;
  if (row.scope === "char") return ch;
  return ch.serverId ? (state.servers[ch.serverId] ||= {}) : null;
}
const commandRow = (id) => OTHER.find((x) => x.id === `cmd:${id}`);
function putCommand(meta, id, n, now) {
  const row = commandRow(id);
  const home = row && commandHome(meta, row);
  if (!home) return;
  home.counts ||= {};
  home.counts[row.id] = { v: [Math.max(0, Math.min(row.cap, n)), 0], at: now };
}
a2.on("decoded:command-shop", (d, meta) => {
  const list = (Array.isArray(d?.list) ? d.list : []).filter((x) => commandRow(x?.id));
  if (!list.length) return;
  const now = Date.now();
  const shop = SHOPS.shops.find(([, ids]) => ids.includes(Number(list[0].id)));
  for (const id of shop?.[1] || []) putCommand(meta, id, 0, now);
  for (const x of list) putCommand(meta, x.id, Number(x.n) || 0, now);
  save();
  if (state.prefs.tab === "other") render();
});
a2.on("decoded:command-bought", (d, meta) => {
  const now = Date.now();
  let any = false;
  for (const x of Array.isArray(d?.list) ? d.list : []) {
    const row = commandRow(x?.id);
    const home = row && commandHome(meta, row);
    if (!home) continue;
    const was = countNow(row, home.counts?.[row.id], now)?.left ?? 0;
    putCommand(meta, x.id, was + (Number(x.n) || 0), now);
    any = true;
  }
  if (!any) return;
  save();
  if (state.prefs.tab === "other") render();
});

a2.on("decoded:achievements", (d, meta) => takeAchievements(d?.list, true, meta));
a2.on("decoded:achievement", (d, meta) => takeAchievements(d?.list, false, meta));

// The character the tab shows: the one picked, else who plays, else the
// first with achievements.
function achvWho() {
  const withData = Object.keys(state.chars).filter((k) => state.chars[k]?.achv);
  const picked = state.prefs.achvWho;
  if (picked && state.chars[picked]) return picked;
  if (current && state.chars[current]) return current;
  return withData[0] || Object.keys(state.chars)[0] || null;
}
// The faction an achievement list is for: the character's server, else
// what the game listed (Elyos ids 3xx, Asmodian 4xx).
function achvSide(ch) {
  const side = sideOf(ch?.serverId);
  if (side) return side === "elyos" ? 1 : 2;
  // Season Missions (2xx: 23x Elyos, 24x Asmodian) say it too.
  const ids = Object.keys(ch?.achv?.v || {});
  const any = ids.find((id) => id[0] === "3" || id[0] === "4");
  if (any) return any[0] === "4" ? 2 : 1;
  return ids.some((id) => id.startsWith("24")) ? 2 : 1;
}
const achvNum = (def, n) => (def[5] & 1 ? t.achvHours(fmt.format(Math.floor(n / 60))) : fmt.format(n));
// One achievement as shown: its name, the goal of the step worked on, the
// numbers and how far.
function achvItem(id, ch) {
  const def = ACHV.list[id];
  // A weekly one said before the last weekly reset: started again since.
  let seen = ch?.achv?.v?.[id];
  const weekly = !!(def[5] & 2);
  if (weekly && seen && resetsBetween("weekly", seen[2] || ch.achv.at || 0, Date.now()) > 0) seen = undefined;
  const st = achvState(def, seen);
  const n = def[5] & 1 ? Math.floor(st.target / 60) : st.target;
  return {
    id,
    def,
    st,
    weekly,
    name: achvText(def[3]),
    goal: achvGoal(achvText(def[4]), st.step, fmt.format(n)),
    nums: st.done ? achvNum(def, Math.max(st.count, st.target)) : `${achvNum(def, st.count)} / ${achvNum(def, st.target)}`,
    stepText: st.done ? t.achvDone : t.achvStep(st.reached + 1, st.steps),
  };
}

const STAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z"/></svg>';

function renderAchv() {
  const who = achvWho();
  const ch = state.chars[who];
  // The character picker: everyone, those with achievements known first.
  const keys = Object.keys(state.chars).sort((a, b) => !!state.chars[b].achv - !!state.chars[a].achv || state.chars[a].name.localeCompare(state.chars[b].name));
  const pick = $(".achvWho");
  const opts = keys.map((k) => [k, `${state.chars[k].name} · ${serverName(state.chars[k].serverId)}`]);
  const optKey = JSON.stringify(opts) + lang;
  if (pick.dataset.key !== optKey) {
    pick.dataset.key = optKey;
    pick.replaceChildren(...(opts.length ? opts : [["", t.achvNoChars]]).map(([v, label]) => {
      const o = el("option", null, label);
      o.value = v;
      return o;
    }));
  }
  pick.value = who || "";
  $(".achvOverlayOn").checked = state.prefs.achvOverlay !== false;
  $(".achvLockOn").checked = state.prefs.achvLock === true;
  $(".achvLockOn").disabled = state.prefs.achvOverlay === false;
  $(".achvGrowPick").value = state.prefs.achvGrow === "up" ? "up" : "down";
  $(".achvGrowPick").disabled = state.prefs.achvOverlay === false;

  const q = $(".achvSearch").value.trim().toLowerCase();
  const filter = state.prefs.achvFilter || "all";
  const tracked = new Set(ch?.achvTracked || []);
  // Rebuilt only when something shown changed (the page redraws every 30 s).
  const picked = new Set((state.prefs.achvSets || []).map(Number));
  const key = JSON.stringify([who, lang, q, filter, ch?.achv?.at, [...tracked], [...achvClosed], [...picked]]);
  if (key === achvKey) return;
  achvKey = key;

  const empty = $(".achvEmpty");
  const list = $(".achvList");
  if (!ch?.achv) {
    list.replaceChildren();
    $(".achvSets").replaceChildren();
    $(".achvSummary").replaceChildren();
    empty.hidden = false;
    empty.textContent = t.achvEmpty;
    return;
  }
  const side = achvSide(ch);
  // A season's groups: only those the game listed (the current season's).
  const listed = new Set(Object.keys(ch.achv.v).map((id) => String(ACHV.list[id]?.[0])));
  const ids = Object.keys(ACHV.list)
    .filter((id) => {
      const g = ACHV.list[id][0];
      const s = ACHV.groups[g]?.[0];
      return ACHV.sets[s]?.[0] === side && (!achvSeasonSet(s) || listed.has(String(g)));
    })
    .sort((a, b) => ACHV.list[a][1] - ACHV.list[b][1]);
  const items = ids.map((id) => achvItem(id, ch));
  const doneAll = items.filter((x) => x.st.done).length;
  $(".achvSummary").replaceChildren(
    el("strong", null, t.achvSummary(fmt.format(doneAll), fmt.format(items.length))),
    el("span", "achvAsOf", t.achvAsOf(ago(ch.achv.at, Date.now()))),
  );

  // The section picker: All, then each section this character has, by its
  // title (the same on both sides and in every season), in the window's
  // order. All by default; one or more picked instead show just those.
  const setTitle = (x) => ACHV.sets[ACHV.groups[x.def[0]][0]][1];
  const titles = [...new Set(items.map((x) => [ACHV.groups[x.def[0]][0], setTitle(x)]).sort((a, b) => a[0] - b[0]).map((p) => p[1]))];
  const shown = new Set([...picked].filter((s) => titles.includes(s)));
  const chip = (value, label, on) => {
    const b = el("button", "achvSetPick", label);
    b.type = "button";
    b.dataset.set = value;
    b.setAttribute("aria-pressed", String(on));
    return b;
  };
  $(".achvSets").replaceChildren(
    chip("all", t.achvFilter.all, shown.size === 0),
    ...titles.map((s) => chip(s, achvText(s), shown.has(s))),
  );

  // Sets in the window's order, groups in theirs.
  const bySet = new Map();
  for (const x of items) {
    if (shown.size && !shown.has(setTitle(x))) continue;
    if (!achvShown(filter, x.st, tracked.has(x.id))) continue;
    if (q && !`${x.name} ${x.goal}`.toLowerCase().includes(q)) continue;
    const g = String(x.def[0]);
    const s = ACHV.groups[g][0];
    if (!bySet.has(s)) bySet.set(s, new Map());
    const groups = bySet.get(s);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(x);
  }
  const totals = (g) => {
    const all = items.filter((x) => String(x.def[0]) === g);
    return `${all.filter((x) => x.st.done).length}/${all.length}`;
  };
  const sections = [...bySet.keys()].sort((a, b) => a - b).map((s) => {
    const box = el("details", "achvSet");
    // Searching opens every set with a match.
    box.open = !!q || !achvClosed.has(s);
    box.dataset.set = s;
    const setItems = [...bySet.get(s).values()].flat();
    const sum = el("summary", null);
    sum.append(el("span", "achvSetName", achvText(ACHV.sets[s][1])), el("span", "achvSetCount", `${setItems.filter((x) => x.st.done).length}/${setItems.length}`));
    box.append(sum);
    for (const [g, xs] of bySet.get(s)) {
      const head = el("div", "achvGroupHead");
      head.append(el("span", null, achvText(ACHV.groups[g][1])), el("span", "achvGroupCount", totals(g)));
      box.append(head, ...xs.map((x) => achvRow(x, tracked.has(x.id))));
    }
    return box;
  });
  list.replaceChildren(...sections);
  empty.hidden = sections.length > 0;
  empty.textContent = t.achvNoMatch;
}

function achvRow(x, isTracked) {
  const row = el("div", `achvRow${x.st.done ? " done" : ""}${isTracked ? " tracked" : ""}`);
  const star = el("button", "achvTrack");
  star.type = "button";
  star.innerHTML = STAR_SVG;
  star.dataset.id = x.id;
  star.setAttribute("aria-pressed", String(isTracked));
  star.title = isTracked ? t.achvUntrack : t.achvTrack;
  const main = el("div", "achvMain");
  const name = el("div", "achvName", x.name);
  if (x.weekly && ACHV.weekly != null) name.append(el("span", "achvWeekly", achvText(ACHV.weekly)));
  if (x.st.waiting) {
    const w = el("span", "achvWaiting", t.achvWaiting);
    w.title = t.achvWaitingTip;
    name.append(w);
  }
  main.append(name, el("div", "achvGoal", x.goal));
  const prog = el("div", "achvProg");
  const nums = el("div", "achvNums");
  nums.append(el("span", "achvStep", x.stepText), el("span", "achvCount", x.nums));
  const bar = el("div", "achvBarTrack");
  const fill = el("i");
  fill.style.width = `${Math.round(x.st.part * 100)}%`;
  bar.append(fill);
  prog.append(nums, bar);
  row.append(star, main, prog);
  return row;
}

$(".achvList").addEventListener("click", (e) => {
  const b = e.target.closest(".achvTrack");
  if (!b) return;
  const ch = state.chars[achvWho()];
  if (!ch) return;
  const before = ch.achvTracked || [];
  const next = achvToggle(before, b.dataset.id, ACHV_MAX);
  if (next.length === before.length) {
    b.title = t.achvTrackFull(ACHV_MAX);
    b.classList.add("refused");
    setTimeout(() => b.classList.remove("refused"), 600);
    return;
  }
  ch.achvTracked = next;
  save();
  render();
  sendTracked();
});
$(".achvList").addEventListener("toggle", (e) => {
  const box = e.target;
  if (!(box instanceof HTMLDetailsElement) || $(".achvSearch").value.trim()) return;
  const s = Number(box.dataset.set);
  if (box.open) achvClosed.delete(s);
  else achvClosed.add(s);
  achvKey = "";
}, true);
$(".achvWho").addEventListener("change", (e) => {
  state.prefs.achvWho = e.target.value === current ? "" : e.target.value;
  save();
  render();
});
$(".achvSearch").addEventListener("input", () => render());
// All, or a section switched on or off; none left is All again.
$(".achvSets").addEventListener("click", (e) => {
  const b = e.target.closest(".achvSetPick");
  if (!b) return;
  const now = new Set((state.prefs.achvSets || []).map(Number));
  if (b.dataset.set === "all") now.clear();
  else {
    const s = Number(b.dataset.set);
    if (now.has(s)) now.delete(s);
    else now.add(s);
  }
  state.prefs.achvSets = [...now];
  save();
  render();
});
$(".achvFilter").addEventListener("change", (e) => {
  state.prefs.achvFilter = e.target.value;
  save();
  render();
});
$(".achvOverlayOn").addEventListener("change", (e) => {
  state.prefs.achvOverlay = e.target.checked;
  save();
  sendTracked();
});
// Locked, the tracker lets every click through to the game (widget.js), the
// other widgets as they were; the meter's Edit layout still moves it.
$(".achvLockOn").addEventListener("change", (e) => {
  state.prefs.achvLock = e.target.checked;
  save();
  sendTracked();
});
// Which way the tracker grows as achievements are tracked or untracked: down
// keeps its top edge where it was left, up its bottom edge (for a tracker
// left low on the screen).
$(".achvGrowPick").addEventListener("change", (e) => {
  state.prefs.achvGrow = e.target.value === "up" ? "up" : "down";
  save();
});

// The window over the game: who plays (else the last who did), their
// tracked achievements in the order picked. Closed with none tracked, or
// with "Tracked on screen" off.
// Whether the tracker is open: not known (null) until Roster opens or closes
// it, since the meter brings back a widget left open, and a reload of Roster
// leaves it up: unticking "Tracked on screen" then left an empty window.
let achvOpen = null;
let achvSentKey = "";
// One at a time: two at once (who plays named as the tracker said hello, at
// start) both opened it before either knew it was open, and the meter made
// two windows; the first stayed on screen frozen, the other character's
// (Catson, KDE, 2026-12-06).
let achvQueue = Promise.resolve();
function sendTracked() {
  achvQueue = achvQueue.then(sendTrackedNow, sendTrackedNow);
  return achvQueue;
}
async function sendTrackedNow() {
  if (!canAlert()) return;
  const who = current && state.chars[current] ? current : state.prefs.achvLast;
  const ch = state.chars[who];
  if (current && current !== state.prefs.achvLast && state.chars[current]) {
    state.prefs.achvLast = current;
    save();
  }
  const ids = (ch?.achvTracked || []).filter(achvKnown);
  if (state.prefs.achvOverlay === false || !ids.length) {
    achvSentKey = "";
    if (achvOpen !== false) {
      achvOpen = false;
      await a2.widgets.close(ACHV_WIDGET).catch(() => {});
    }
    return;
  }
  const items = ids.map((id) => {
    const x = achvItem(id, ch);
    return { name: x.name, goal: x.goal, nums: x.nums, step: x.stepText, part: x.st.part, done: x.st.done, waiting: x.st.waiting ? t.achvWaiting : "" };
  });
  const data = { kind: "achv", title: `${t.achvWidgetTitle} · ${ch.name}`, items, lock: state.prefs.achvLock === true };
  const key = JSON.stringify(data);
  if (key === achvSentKey && achvOpen) return;
  achvSentKey = key;
  const size = { width: 300, height: 34 + items.length * 46 };
  // Growing up: the bottom edge stays put, so the window moves by what its
  // height changes, from where it is now (open) or opens again (its top
  // left as it was left, its last height kept in the prefs).
  const was = Number(state.prefs.achvHeight) || 0;
  const up = state.prefs.achvGrow === "up" && was > 0 && was !== size.height
    && typeof a2.widgets.where === "function" && typeof a2.widgets.place === "function";
  const before = up && achvOpen ? await a2.widgets.where(ACHV_WIDGET).catch(() => null) : null;
  if (await a2.widgets.open(ACHV_WIDGET, size).then(() => true, () => false)) {
    const at = up ? before || await a2.widgets.where(ACHV_WIDGET).catch(() => null) : null;
    if (at) {
      // where and place are in screen pixels; the sizes in CSS px.
      const scale = typeof devicePixelRatio === "number" && devicePixelRatio > 0 ? devicePixelRatio : 1;
      // Not above the top of its screen: grown from the top edge, it went
      // off screen (KDE VM, 2026-12-05).
      const top = Number.isFinite(at.screen?.y) ? at.screen.y : -Infinity;
      const y = Math.max(top, Math.round(at.y + (was - size.height) * scale));
      if (y !== at.y) await a2.widgets.place(ACHV_WIDGET, { x: at.x, y }).catch(() => {});
    }
    if (state.prefs.achvHeight !== size.height) {
      state.prefs.achvHeight = size.height;
      save();
    }
    achvOpen = true;
    sendWidget(ACHV_WIDGET, data);
  }
}

// ── The energy alert ───────────────────────────────────────────────────────
// A pop-up over the game (a widget) naming each character over the mark the
// Alert setting picks, with a chime: once each time one goes over (logic.js
// alertsDue), for every character, played or not, as their energy is
// estimated to grow. A click on it dismisses it; one whose energy is used
// leaves it.
const ALERT = "alert";
// Most characters listed; the rest as "and N more".
const ALERT_LINES = 6;
// The characters on the pop-up now.
let alertShown = new Set();

const canAlert = () => !!(a2.widgets && typeof a2.widgets.open === "function");

function alertLine(key, now) {
  const ch = state.chars[key];
  if (!ch) return null;
  const cap = capFor(ch, now);
  const est = estimate(ch.energy, now, cap);
  if (!est) return null;
  const note = est.full
    ? t.alertFull
    : est.basic > cap - STEP
      ? t.alertWastes(clock(nextRefill(now)))
      : t.alertFullIn(span(fullAt(ch.energy, cap) - now));
  return { name: ch.name, energy: `${fmt.format(est.basic)} / ${cap}`, note, full: est.full };
}

// One at a time, as the tracker (sendTracked): two opens at once made two
// windows.
let alertQueue = Promise.resolve();
function showAlert(keys, now) {
  const run = () => showAlertNow(keys, now);
  alertQueue = alertQueue.then(run, run);
  return alertQueue;
}
async function showAlertNow(keys, now) {
  if (!canAlert()) return;
  const lines = keys.map((key) => alertLine(key, now)).filter(Boolean);
  if (!lines.length) {
    await a2.widgets.close(ALERT).catch(() => {});
    return;
  }
  const shown = lines.slice(0, ALERT_LINES);
  if (lines.length > shown.length) shown.push({ name: "", energy: "", note: t.alertMore(lines.length - shown.length) });
  const size = { width: 320, height: 46 + shown.length * 21 };
  if (await a2.widgets.open(ALERT, size).then(() => true, () => false)) {
    sendWidget(ALERT, { title: t.alertTitle, lines: shown, hint: t.alertHint, lockedHint: t.alertLockedHint });
  }
}

// The alert's sound: one of Event Timers' (sounds.js), or none.
const SOUND_ORDER = ["chime", "bell", "sparkle", "ping", "soft", "gong", "horn", "harp", "alarm", "crystal", "marimba", "kalimba", "epiano", "sonar", "fanfare", "warhorn", "taiko"];
function chime() {
  const sound = state.prefs.sound;
  if (!sound || sound === "off" || typeof playSound !== "function") return;
  try {
    playSound(sound);
  } catch {}
}

function checkAlerts() {
  const now = Date.now();
  const chars = Object.entries(state.chars).map(([key, ch]) => ({ key, energy: ch.energy, cap: capFor(ch, now), watched: !!ch.watch }));
  const { fire, alerted } = alertsDue(chars, state.prefs.alert, state.prefs.alertWho, state.prefs.alerted, now);
  const changed = JSON.stringify(alerted) !== JSON.stringify(state.prefs.alerted);
  state.prefs.alerted = alerted;
  if (changed) save();
  // Those no longer over leave the pop-up; those just over join it.
  const before = alertShown.size;
  alertShown = new Set([...alertShown].filter((key) => key in alerted));
  for (const key of fire) alertShown.add(key);
  if (fire.length) chime();
  if (fire.length || alertShown.size !== before) showAlert([...alertShown], now);
}

// What each pop-up was last sent, for one that asks once its page listens:
// sent straight after opening, a new pop-up's first message was lost and it
// came up empty, with its chime (meters before 2.1.12).
const widgetSent = {};
function sendWidget(name, data) {
  widgetSent[name] = data;
  a2.widgets.send(name, data).catch(() => {});
}

a2.on("widget-message", (msg) => {
  if (msg?.data?.hello) {
    // A tracker Roster didn't open this run: filled, or closed if not wanted.
    if (msg.name === ACHV_WIDGET && !widgetSent[msg.name]) {
      achvOpen = null;
      achvSentKey = "";
      sendTracked();
      return;
    }
    if (widgetSent[msg.name]) a2.widgets.send(msg.name, widgetSent[msg.name]).catch(() => {});
    return;
  }
  if (!msg?.data?.dismiss) return;
  if (msg.name === CUBES_ALERT) {
    a2.widgets?.close?.(CUBES_ALERT).catch(() => {});
    return;
  }
  alertShown.clear();
  a2.widgets?.close?.(ALERT).catch(() => {});
});

// ── The unobtained cubes warning ───────────────────────────────────────────
// A pop-up over the game (as the energy alert, on its own) once a server's
// Remaining Unobtained Cube Count gets to CUBES_MARK or below, and again if
// it falls further: leaving a dungeon with its final cube unopened takes one,
// and none left means none to obtain. Always on: it comes rarely.
const CUBES_ALERT = "cubes";
const CUBES_MARK = 1;
const CUBES_ID = 60000009;

function checkCubes() {
  const left = {};
  for (const [id, server] of Object.entries(state.servers)) {
    const seen = server?.counts?.[CUBES_ID];
    if (id && Array.isArray(seen?.v)) left[id] = Number(seen.v[0]);
  }
  const { fire, warned } = cubesDue(left, state.prefs.cubesWarned, CUBES_MARK);
  if (JSON.stringify(warned) !== JSON.stringify(state.prefs.cubesWarned)) {
    state.prefs.cubesWarned = warned;
    save();
  }
  if (!fire.length || !canAlert()) return;
  const lines = fire.map((id) => ({ name: serverName(id), energy: `${fmt.format(left[id])} / 10`, note: t.cubesAlertNote(left[id]), full: true }));
  chime();
  a2.widgets.open(CUBES_ALERT, { width: 360, height: 46 + lines.length * 21 }).then(
    () => sendWidget(CUBES_ALERT, { title: t.cubesAlertTitle, lines, hint: t.alertHint, lockedHint: t.alertLockedHint }),
    () => {},
  );
}

$(".showHidden").addEventListener("click", () => {
  state.prefs.showHidden = !state.prefs.showHidden;
  save();
  render();
});
$(".alertMode").addEventListener("change", (e) => {
  state.prefs.alert = e.target.value;
  save();
  checkAlerts();
});
$(".alertWho").addEventListener("change", (e) => {
  state.prefs.alertWho = e.target.value;
  document.body.classList.toggle("alertTicked", state.prefs.alertWho === "ticked");
  save();
  checkAlerts();
});
$(".alertSound").addEventListener("change", (e) => {
  state.prefs.sound = e.target.value;
  chime();
  save();
});
// The alert's volume (0-100 %, as Event Timers' Volume): set as the slider
// moves, played once at the new level when it is let go.
$(".alertVolume").addEventListener("input", (e) => {
  state.prefs.volume = Number(e.target.value);
  if (typeof setSoundVolume === "function") setSoundVolume(state.prefs.volume);
});
$(".alertVolume").addEventListener("change", () => {
  chime();
  save();
});
// What it looks like: the characters over the mark now, else the one played
// (or the first), and the chime; nothing is marked alerted.
$(".alertTest").addEventListener("click", () => {
  const now = Date.now();
  const chars = Object.entries(state.chars).map(([key, ch]) => ({ key, energy: ch.energy, cap: capFor(ch, now), watched: true }));
  const over = alertsDue(chars, state.prefs.alert === "off" ? "waste" : state.prefs.alert, "all", {}, now).fire;
  const sample = over.length ? over : [current in state.chars ? current : Object.keys(state.chars)[0]].filter(Boolean);
  chime();
  if (!canAlert()) return;
  alertShown = new Set(sample);
  showAlert(sample, now);
});

// The page's fixed words (index.html), in the meter's language.
function applyLanguage() {
  document.documentElement.lang = lang;
  const tabs = { roster: t.tabRoster, content: t.tabContent, other: t.tabOther, duty: t.duty?.tab ?? UI.en.duty.tab, achv: t.tabAchv, progress: t.progress.tab };
  for (const b of document.querySelectorAll(".tabs button")) b.textContent = tabs[b.dataset.tab];
  revealTab();
  $(".refillLabel").textContent = t.nextRefill;
  $(".achvWhoLabel span").textContent = t.achvWho;
  $(".achvSearch").placeholder = t.achvSearch;
  for (const o of $(".achvFilter").options) o.textContent = t.achvFilter[o.value] ?? o.textContent;
  $(".achvOverlay span").textContent = t.achvOverlay;
  $(".achvOverlay").title = t.achvOverlayTip;
  $(".achvLock span").textContent = t.achvLock;
  $(".achvLock").title = t.achvLockTip;
  $(".achvGrow span").textContent = t.achvGrow;
  $(".achvGrow").title = t.achvGrowTip;
  $(".achvGrowPick").options[0].textContent = t.achvGrowDown;
  $(".achvGrowPick").options[1].textContent = t.achvGrowUp;
  achvKey = "";
  $(".search").placeholder = t.search;
  $(".sort").title = t.order;
  $(".displayFilter span").textContent = t.show;
  $(".keysToggle span").textContent = t.short.keys;
  $(".keysToggle").title = t.keysToggleTip;
  for (const input of rosterContentControls) input.nextElementSibling.textContent = t.names[input.dataset.rosterContent];
  $(".alertLabel").textContent = t.alertLabel;
  for (const o of $(".alertMode").options) o.textContent = t.alertModes[o.value] ?? o.textContent;
  $(".alertForLabel").textContent = t.alertFor;
  for (const o of $(".alertWho").options) o.textContent = t.alertWho[o.value] ?? o.textContent;
  $(".soundLabel").textContent = t.alertSound;
  $(".volumeLabel").textContent = t.alertVolume;
  $(".alertSound").replaceChildren(...[...SOUND_ORDER, "off"].map((v) => {
    const o = el("option", null, v === "off" ? t.soundNone : t.sounds[v]);
    o.value = v;
    return o;
  }));
  $(".alertSound").value = state.prefs.sound;
  $(".alertTest").textContent = t.alertTest;
  $(".alertTest").title = t.alertTestTip;
  for (const o of $(".display").options) o.textContent = t.display[o.value];
  for (const o of $(".sort").options) o.textContent = t.sort[o.value] ?? (o.value === "charged" ? t.colCharged : o.textContent);
  const cols = [t.colChar, t.colCombat, t.colGear, t.colBasic, t.colCharged, t.colFullIn];
  document.querySelectorAll(".head button").forEach((s, i) => {
    s.textContent = cols[i] ?? s.textContent;
    if (s.dataset.sort === "energy" || s.dataset.sort === "charged") s.prepend(odyleIcon());
  });
}

// ── Start ──────────────────────────────────────────────────────────────────
(async () => {
  const [chars, prefs, servers, account] = await Promise.all([
    a2.storage.get("chars").catch(() => null),
    a2.storage.get("prefs").catch(() => null),
    a2.storage.get("servers").catch(() => null),
    a2.storage.get("account").catch(() => null),
  ]);
  if (chars && typeof chars === "object") state.chars = chars;
  // Characters made from a window title (realName): gone.
  for (const [key, ch] of Object.entries(state.chars)) {
    if (!realName(ch?.name)) delete state.chars[key];
  }
  if (servers && typeof servers === "object") state.servers = servers;
  if (account && typeof account === "object") state.account = account;
  Object.assign(state.prefs, prefs || {});
  state.prefs.rosterContent = rosterContentPrefs(state.prefs.rosterContent);
  // Before 1.4.19 a Chime box: off stays off, on is the chime.
  if (prefs?.chime === false && !prefs.sound) state.prefs.sound = "off";
  delete state.prefs.chime;
  for (const key of ["chars", "prefs", "servers", "account"]) written[key] = JSON.stringify(state[key]);
  // Characters kept with no server (#122): gone where the same name has its
  // server, what they had that it lacks kept with it.
  let merged = false;
  for (const [key, ch] of Object.entries(state.chars)) {
    if (ch?.serverId) continue;
    const real = Object.values(state.chars).find((other) => other !== ch && other?.serverId && other.name === ch?.name);
    if (!real) continue;
    for (const [field, value] of Object.entries(ch)) if (real[field] == null) real[field] = value;
    delete state.chars[key];
    merged = true;
  }
  // Guaranteed Rewards kept before 1.4.31 can be the character played
  // before's (above): dropped once, each character's comes again at its
  // next login.
  if (!state.prefs.rewardsRefiled) {
    for (const ch of Object.values(state.chars)) if (ch) delete ch.rewards;
    state.prefs.rewardsRefiled = true;
    merged = true;
  }
  if (merged) save();
  $(".sort").value = state.prefs.sort;
  if (!["all", "faction", "server", "character"].includes(state.prefs.display)) state.prefs.display = "all";
  $(".display").value = state.prefs.display;
  if (!ALERT_MODES.includes(state.prefs.alert)) state.prefs.alert = "waste";
  if (!["all", "ticked"].includes(state.prefs.alertWho)) state.prefs.alertWho = "all";
  if (!state.prefs.alerted || typeof state.prefs.alerted !== "object") state.prefs.alerted = {};
  if (!Array.isArray(state.prefs.hidden)) state.prefs.hidden = [];
  if (!state.prefs.cubesWarned || typeof state.prefs.cubesWarned !== "object") state.prefs.cubesWarned = {};
  state.prefs.showHidden = !!state.prefs.showHidden;
  if (!["all", "todo", "progress", "done", "waiting", "tracked"].includes(state.prefs.achvFilter)) state.prefs.achvFilter = "all";
  $(".achvFilter").value = state.prefs.achvFilter;
  $(".alertMode").value = state.prefs.alert;
  $(".alertWho").value = state.prefs.alertWho;
  if (state.prefs.sound !== "off" && !SOUND_ORDER.includes(state.prefs.sound)) state.prefs.sound = "chime";
  const volume = Number(state.prefs.volume);
  state.prefs.volume = Number.isFinite(volume) ? Math.max(0, Math.min(100, volume)) : 100;
  $(".alertVolume").value = String(state.prefs.volume);
  if (typeof setSoundVolume === "function") setSoundVolume(state.prefs.volume);
  $(".alertSound").value = state.prefs.sound;
  document.body.classList.toggle("alertTicked", state.prefs.alertWho === "ticked");
  state.prefs.showKeys = state.prefs.showKeys !== false;
  $(".showKeys").checked = state.prefs.showKeys;
  for (const input of rosterContentControls) input.checked = state.prefs.rosterContent[input.dataset.rosterContent];
  document.body.classList.toggle("hideKeys", !state.prefs.showKeys);
  globalThis.RosterProgress?.start(() => ({ keys: Object.keys(state.chars), current, lang, t, fmt }), Object.keys(state.prefs.removed || {}));
  showTab(state.prefs.tab);
  a2.ready();
  sheetsReady = true;
  if (sheetsWaiting) takeSheets(sheetsWaiting);
  if (typeof a2.characterSheets === "function") a2.characterSheets().then(takeSheets, () => {});
  // The countdowns, and the one playing stays "seen now" (saved every 5 min).
  let seenSaved = Date.now();
  setInterval(() => {
    if (current && gameRunning && state.chars[current]) {
      state.chars[current].seen = Date.now();
      if (Date.now() - seenSaved >= 300_000) {
        seenSaved = Date.now();
        save();
      }
    }
    // The siege known passed: the site's next one (askSiege waits 10 min
    // between asks).
    const playing = state.chars[current];
    if (playing && state.servers[playing.serverId ?? ""]?.siege?.next <= Date.now()) askSiege(playing.serverId);
    globalThis.RosterProgress?.tick();
    if (!document.querySelector(".remove.confirm")) render();
    checkAlerts();
  }, 30_000);
  checkAlerts();
  checkCubes();
  sendTracked();
})();
