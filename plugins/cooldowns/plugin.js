// Cooldowns: your skill cooldowns and buffs as icons over the game.
//
// What the game says (decoders in manifest.json; worked out from captures,
// 2026-10-20):
//   01 38  you used a skill: its id (a variant of the skill, e.g. 14060010 for
//          base 14060000; the base is the cooldown's group).
//   02 38  a skill cast, yours only (the meter passes on no one else's): your
//          skills' are 01 38's again, so only a passive's proc is taken from
//          it (skills.js proc: Blood Absorption's heal at 50% HP, 11730008,
//          which no 01 38 or cooldown list ever names).
//   47 38  cooldowns: a list of (group, ms left). One entry when something
//          changed a cooldown (a reset reads 0), the first of them after a
//          use giving the whole cooldown; for some classes every group at
//          once now and then. The game works the cooldown out itself, with
//          your cooldown reduction, so nothing says it when a skill is used.
//   2A 38 / 2B 38 / 2C 38  a buff on you added, changed, removed. Debuffs
//          too: those of controls.js are crowd control (the banner).
//   00 8D  your resources: (type, value) pairs, type = EResource + 1 (HP 1,
//          MP 2, FP 6; their maximums 8, 9, 13), in hundredths. Head 1 a
//          change, head 3 the whole sheet (login): the only one with the
//          maximums (capture/flight_power.rs in the meter).
//
// So a skill's cooldown starts from the game's base time (skills.js), and is
// replaced by what is measured: when a full list arrives, the time since the
// skill was used plus the time it still has left is its real cooldown (a
// Sorcerer's 60 s skills ran 27.8 s), unless something changed it meanwhile.
// Skills not yet measured scale by how far the measured ones are below base
// (not those cooldown reduction leaves alone, skills.js noCdr). A held skill
// (skills.js held) sends no 01 38: its cooldown starts with its first 47 38
// entry. A variant with charges (skills.js ch) is counted down per charge.
// A passive's proc (skills.js proc) is timed like a skill, from its cast.
const $ = (s) => document.querySelector(s);
const DATA = window.COOLDOWN_DATA || { classes: {}, buffs: {} };
// Crowd control (debuffs by kind) and buff stack limits (controls.js).
const CONTROLS = window.COOLDOWN_CONTROLS || { kinds: [], cc: {}, stacks: {}, icons: {} };
const LANGS = Object.keys(UI);

// Every class skill by its group: { g, cd, icon, n, cls }.
const SKILLS = new Map();
for (const [cls, c] of Object.entries(DATA.classes || {})) {
  for (const s of c.skills || []) SKILLS.set(s.g, { ...s, cls });
}
// The skills a class lists: none under 1.5 s (Dodge, a held skill's later
// stages), and one of each name, the longest (Cold Storm's 8 s and 0.3 s
// follow-ups share its name). A passive's proc is a name of its own: Blood
// Absorption's 60 s heal mustn't take the place of the 40 s skill.
const LISTED = {};
for (const [cls, c] of Object.entries(DATA.classes || {})) {
  const byName = new Map();
  for (const s of c.skills || []) {
    if (s.cd < 1500) continue;
    const name = `${s.proc ? "proc:" : ""}${s.n?.en || s.g}`;
    const had = byName.get(name);
    if (!had || s.cd > had.cd) byName.set(name, s);
  }
  const keep = new Set(byName.values());
  LISTED[cls] = (c.skills || []).filter((s) => keep.has(s));
}
const listed = (g) => (LISTED[SKILLS.get(g)?.cls] || []).some((s) => s.g === g);

// A passive's procs (skills.js proc): the proc's skill id -> the passive's id.
const PROCS = new Map();
for (const s of SKILLS.values()) for (const id of s.proc || []) PROCS.set(id, s.g);

const groupOf = (skill) => {
  const v = DATA.variants && DATA.variants[skill];
  if (v) return v;
  const g = skill - (skill % 10000);
  return SKILLS.has(g) ? g : SKILLS.has(skill) ? skill : null;
};

let lang = "en";
let words = UI.en;
const nameOf = (n) => (n && (n[lang] || n.en)) || "";
const skillName = (g) => nameOf(SKILLS.get(g)?.n) || String(g);
// A buff's names are shared with others of the same name (skills.js).
const buffName = (a) => nameOf(DATA.buffNames?.[DATA.buffs?.[a]?.t]) || `#${a}`;
const buffIcon = (a) => DATA.buffs?.[a]?.icon || "";

// The buffs your class's skills put on you (selfbuffs.js), listed on the
// Buffs tab before they have ever been on you. A buff comes in many ids (one
// per skill level or variant, one name and icon): it is kept, shown and
// alerted under the first, so ticking it once covers every rank.
const SELF = window.COOLDOWN_SELF_BUFFS || {};
const FAMILY = new Map(); // abnormal id -> the id its buff goes by
const SELF_SKILL = new Map(); // that id -> the skill (group) giving it
for (const list of Object.values(SELF)) {
  for (const [g, ids] of list) {
    const key = FAMILY.get(ids[0]) ?? ids[0];
    for (const a of ids) if (!FAMILY.has(a)) FAMILY.set(a, key);
    if (g && !SELF_SKILL.has(key)) SELF_SKILL.set(key, g);
  }
}
const buffKey = (a) => FAMILY.get(a) ?? a;
const classBuffs = (cls) => [...new Set((SELF[cls] || []).map(([, ids]) => buffKey(ids[0])))];
// A setup's buffs under the ids they go by: before 0.2.0 each rank of a buff
// was a row of its own. The row under the id itself wins, then a shown one.
function byFamily(buffs) {
  const out = {};
  const own = new Set();
  for (const [id, o] of Object.entries(buffs || {})) {
    const a = Number(id);
    const key = buffKey(a);
    const had = out[key];
    if (!had || a === key || (o.show && !had.show && !own.has(key))) {
      out[key] = { ...o, seen: Math.max(o.seen || 0, had?.seen || 0) || undefined };
      if (a === key) own.add(key);
    }
  }
  return out;
}

// ---- Settings ----------------------------------------------------------

// The look and the alerts, for every character.
const VITAL_HEIGHTS = { vitalsHpHeight: 12, vitalsMpHeight: 8, vitalsFpHeight: 6 };
const VITAL_MIN_HEIGHTS = { vitalsHpHeight: 10, vitalsMpHeight: 8, vitalsFpHeight: 6 };
const DEFAULTS = {
  show: true, autoAdd: true, ownBuffs: true, barOnly: true,
  layout: "combined", size: "42", direction: "right", perLine: 10, opacity: 100,
  numbers: true, readyGlow: true, sound: "chime", voice: false, lead: 3,
  combatOnly: false, combatAfter: 10,
  // 0.2.0: how a buff's time left shows ("bar": the green bar and border;
  // "ring": the border drains as a ring, the icon dims as it runs out), the
  // alerts' volume (%) and the voice ("": the first in the meter's language).
  buffStyle: "bar", volume: 100, voiceName: "",
  // 0.2.1: the Voice list's type ("any", "female", "male": voices.js) and
  // the voice's speed.
  voiceType: "any", voiceRate: 1,
  // 0.2.12: when a skill's icon shows ("cooling": while on cooldown, unless
  // the skill keeps showing when ready; "ready": while it can be used, its
  // place kept while it cools; "always").
  skillsShow: "cooling",
  // 0.3.0: bars of your own, each with its own look (barList; null until
  // the look above is moved onto them, migratePrefs), and the bar new skills
  // and buffs go on. The crowd control banner (its size, the kinds not
  // shown) and the HP and mana bars.
  bars: null, skillBar: null, buffBar: null,
  ccShow: true, ccSize: "medium", ccOff: ["slow", "blind"], ccColors: null,
  vitals: false, vitalsWidth: 220, ...VITAL_HEIGHTS, vitalsThird: "off", vitalsNumbers: true, vitalsBuffs: true,
  // 0.3.3: the way the buffs under the HP bars go ("left": a row from the
  // left edge, as before; "right": from the right edge; "down": a column
  // under the bars; "up": a column above them) and how many show at once.
  vitalsBuffsDir: "left", vitalsBuffsMax: 12,
};
let prefs = { ...DEFAULTS };
// Before 0.3.0 the look was one for all (layout "combined": one bar; "split":
// skills and buffs apart). It becomes the bars' own, under the widgets' old
// names, so each stays where it was placed.
function migratePrefs(p) {
  if (Array.isArray(p.bars) && p.bars.length) return p;
  const split = p.layout === "split";
  return { ...p, bars: legacyBars(p), skillBar: split ? "skills" : "bar", buffBar: split ? "buffs" : "bar" };
}
// What each character shows: { cls, skills: { g: opts }, buffs: { a: opts },
// learned: { g: ms }, cdr, spec: { g: skill id } }, by "name@server". cdr:
// the stat page's cooldown reduction in percent, as the meter last read it
// (2.0.96 on), kept so a meter started mid-session has it too. spec: the
// variant each skill was last used as, its specialisations, which can set
// its own cooldown (skills.js vc).
let charKey = "?";
let mine = { cls: null, skills: {}, buffs: {}, learned: {}, learnedV: 3 };
// Times learnt before 0.1.6, and again before 0.2.14, are dropped once: one
// early use could set a time far too short (0.1.6), and a proc's entry was
// taken for a whole cooldown (#183, 0.2.14). Nothing but an early use lowers
// a time again, and only a list raises it.
const LEARNED_V = 3;
const fresh = (m) => ({ ...(m.learnedV === LEARNED_V ? m : { ...m, learned: {}, learnedV: LEARNED_V }), buffs: byFamily(m.buffs) });

const save = () => a2.storage.set("prefs", prefs).catch(() => {});
// The storage key of a character's setup. The meter takes only letters,
// digits, "-" and "_" (up to 64): "char:name@server" was refused, and every
// character's ticked skills were lost with each restart. The name goes as
// its UTF-8 in hex (any script), a long one as a hash of it.
function charStoreKey(key) {
  if (key === "?") return "char_none";
  const at = key.lastIndexOf("@");
  const name = key.slice(0, at < 0 ? key.length : at);
  const server = (at < 0 ? "" : key.slice(at + 1)).replace(/[^0-9]/g, "");
  const hex = [...new TextEncoder().encode(name)].map((b) => b.toString(16).padStart(2, "0")).join("");
  let id = hex;
  if (`char_${hex}_${server}`.length > 64) {
    // FNV-1a, 32 bits, twice (two seeds): a name over ~27 bytes.
    const fnv = (seed) => {
      let h = seed >>> 0;
      for (const b of new TextEncoder().encode(name)) h = Math.imul(h ^ b, 16777619) >>> 0;
      return h.toString(16).padStart(8, "0");
    };
    id = `h${fnv(2166136261)}${fnv(84696351)}`;
  }
  return `char_${id}_${server}`;
}
const storeMine = (key, value) => a2.storage.set(charStoreKey(key), value).catch(() => {});
let saving = null;
// Per character, a moment after the last change (casts change it often).
const saveMine = () => {
  clearTimeout(saving);
  saving = setTimeout(() => storeMine(charKey, mine), 1500);
};

// The meter names classes in Korean; the skill data keys them by the skills'
// first two digits (entity/job_class.rs from_prefix).
const CLASS_IDS = { "검성": "11", "수호성": "12", "살성": "13", "궁성": "14", "마도성": "15", "정령성": "16", "치유성": "17", "호법성": "18", "권성": "19" };
let charName = null;
let loadingCharacter = null;

// The class the meter knows, over the one learnt from the last skill cast:
// so the right skills show from login, before anything is cast (Hirai).
// The cooldown reduction the meter read from the character's stats.
// The skills on the game's skill bar (the meter's skillBar, from the
// quick-slot list at login and map load; meter 2.1.27 on), as groups: with
// "Only skills on your skill bar", a ticked skill in another loadout keeps
// out of the overlay (Catson). Null until the meter says.
let skillBar = null;
function takeSkillBar(c) {
  if (!Array.isArray(c?.skillBar)) return;
  const next = new Set(c.skillBar.map((id) => groupOf(Number(id))).filter(Boolean));
  if (skillBar && next.size === skillBar.size && [...next].every((g) => skillBar.has(g))) return;
  skillBar = next;
  if (prefs.barOnly) placeWidgets();
}
// A ticked skill shows unless that option is on and it is off the bar. A
// passive's proc is never on the bar, so it always shows.
const skillShown = (g, o) => !!o?.show
  && !(prefs.barOnly && skillBar && !SKILLS.get(Number(g))?.proc && !skillBar.has(Number(g)));
function takeCdr(c) {
  const v = c?.cooldownReduction;
  if (typeof v !== "number" || !Number.isFinite(v) || mine.cdr === v) return;
  mine.cdr = v;
  saveMine();
  renderSkills();
}

// The class the meter names (null: it doesn't say): then a skill of another
// class (a Cleric's Summon Resurrection, cast by you on taking the summon) is
// no change of class (Hirai: a Brawler's setup swapped for the Cleric
// preset, 2026-12-22).
let meterCls = null;
function takeClass(c) {
  const cls = CLASS_IDS[c?.class];
  meterCls = cls || null;
  if (cls && mine.cls !== cls) {
    mine.cls = cls;
    saveMine();
    renderSkills();
  }
  // The class's preset in use, if this character doesn't have it yet.
  followPreset();
}

async function loadCharacter(c) {
  // No name: the meter is between zones, learning again who is playing.
  // That is no other character: what is shown stays. Taking it as one lost
  // the class and the ticked skills on entering a dungeon or the Shugo
  // Festival (Plexas, Hirai, 2026-10-22).
  // A meter started mid-game names no one until a map load, but says whom
  // it takes to be playing (the last played; meter 2.1.29 on): that one's
  // setup and kept skill bar, so "Only skills on your skill bar" works
  // from the start. The game's name replaces it.
  if (c && !c.name && c.assumed?.name) c = { ...c, name: c.assumed.name, serverId: c.assumed.serverId };
  if (!c || !c.name) return;
  const serverOf = (key) => Number(key.slice(key.lastIndexOf("@") + 1)) || 0;
  // The same name with another server is the same character, its server
  // reported again as the meter relearns it between zones (0.1.2); it moves
  // only from a server not known yet (0) to the real one, whose setup is the
  // one saved. Checked against the character being loaded first, then the
  // one shown.
  const server = Number(c.serverId) || 0;
  const sameAs = (known) => known && known.slice(0, known.lastIndexOf("@")) === c.name
    && (serverOf(known) || !server) ? known : null;
  const key = sameAs(loadingCharacter?.key) || sameAs(charKey) || `${c.name}@${server || ""}`;
  if (loadingCharacter?.key === key) {
    loadingCharacter.character = c;
    return;
  }
  if (key === charKey) {
    const pending = loadingCharacter;
    loadingCharacter = null;
    if (pending?.hideVitals) vitalsSoon();
    takeClass(c);
    takeCdr(c);
    takeSkillBar(c);
    return;
  }
  const carry = charKey === "?" || (c.name === charName && !serverOf(charKey));
  const request = { key, character: c, resources: new Map(), hideVitals: !carry };
  loadingCharacter = request;
  if (!carry) {
    vitalsSoon();
  }
  clearTimeout(saving);
  if (charKey !== "?" && !carry) await storeMine(charKey, mine);
  if (loadingCharacter !== request) return;
  const stored = await a2.storage.get(charStoreKey(key)).catch(() => null);
  if (loadingCharacter !== request) return;
  loadingCharacter = null;
  // A first character takes what was set up before its name came, and one
  // whose server just became known what was set up meanwhile.
  const carried = carry && !stored ? mine : null;
  charKey = key;
  charName = request.character.name;
  mine = fresh({ cls: null, skills: {}, buffs: {}, learned: {}, ...(stored || carried || {}) });
  if (!carry) {
    live.res.clear();
    live.hp = live.hpMax = null;
    // The next character's quick slots and target can arrive after its name.
    skillBar = null;
    live.target = null;
    live.debuffs.clear();
  }
  if (request.resources.size) onResources({ head: 1, values: [...request.resources.values()] });
  if (request.hp) onHp(...request.hp);
  takeClass(request.character);
  takeCdr(request.character);
  takeSkillBar(request.character);
  for (const state of [live.cd, live.used, live.unsure, live.changed, live.charges, live.samples, live.early, live.buffs]) {
    state.clear();
  }
  live.clock = null;
  $(".char").textContent = charName;
  renderAll();
}

// ---- What is happening -------------------------------------------------

const live = {
  cd: new Map(), // group -> { start, end }
  used: new Map(), // group -> when last used
  // Groups seen ready, or with more time left than they should have, since
  // their last use: used again unannounced (not every use sends 01 38), so
  // that use's time can't be measured.
  unsure: new Set(),
  changed: new Set(), // groups whose cooldown something changed since use
  // Groups with charges (the variant last used has them, skills.js ch):
  // group -> { max, per, full }, full = when every charge is back, one coming
  // back every `per` ms. live.cd is then the time with none left.
  charges: new Map(),
  samples: new Map(), // group -> the last few measured cooldowns
  early: new Map(), // group -> the last early use's gap, not yet seen twice
  buffs: new Map(), // instance -> { a, raw, skill, start, end }; raw: its own id
  // Your debuffs on others (debuff-added/-changed, caster you): "entity:instance"
  // -> { entity, a, raw, start, end }; and what you have selected (events:target).
  debuffs: new Map(),
  target: null,
  clock: null, // the server's clock minus ours (buff ends are in its time)
  // Your resources as last read (00 8D): type -> value, in hundredths.
  res: new Map(),
  // Your HP from the meter (a2.on("hp"), 2.1.13 on): null until known.
  hp: null,
  hpMax: null,
};

// How far measured cooldowns are below base: the median ratio, one per base
// time (the least reduced of those). An Elementalist's four 15 s summons run
// 12.9 s, more reduced than the rest (Curse 9.3 of 10, Corrode 41.85 of 45):
// counted four times they set every other skill's time 7% too short.
function reduction() {
  // The character's own cooldown reduction, once the meter has read it: what
  // every skill gets, exactly (300 + 130 hundredths for a sheet's -4.3%).
  // Times learnt are a poor guide to it: one learnt under a reduction that
  // lasts a while (a Chanter's Power of the Storm, Triniel's Dagger) took
  // every skill not yet timed down with it, a Cleric's to 78% of base where
  // the sheet said 93.3% (#183).
  if (hasCdr()) return 1 - mine.cdr / 100;
  const byBase = new Map();
  for (const [g, ms] of Object.entries(mine.learned)) {
    // Not the skills cooldown reduction doesn't touch (CoolTimeStat false).
    if (SKILLS.get(Number(g))?.noCdr) continue;
    const base = baseOf(Number(g));
    const x = ms / base;
    // Longer than its base is no reading of the reduction (one slow reading
    // mustn't lift it).
    if (!Number.isFinite(x) || x <= 0 || x > 1) continue;
    byBase.set(base, Math.max(byBase.get(base) || 0, x));
  }
  // The top of them, not the middle: what shortens one skill only (a stigma,
  // an Arcana, a specialisation) never lengthens another, so the skill
  // nearest its base shows the reduction every skill gets. The median of a
  // Cleric's took Earth Punishment's 30 s to 16 s where the game had 27 s;
  // the second highest kept a Chanter at 72% (Impactful Crush and Power of
  // the Storm, each shortened on its own) where Spinning Strike showed 87%
  // (#183).
  const r = [...byBase.values()];
  return r.length ? Math.max(...r) : 1;
}
// A skill's base cooldown as its specialisations set it: the variant it was
// last used as (Power of the Storm 120 s, 90 s with its -30 s), else the
// group's.
const baseOf = (g) => {
  const s = SKILLS.get(g);
  // A specialisation's own cooldown, 0 for one that removes it (Judgment 12240050).
  return s?.vc?.[mine.spec?.[g]] ?? s?.cd ?? 0;
};
const hasCdr = () => typeof mine.cdr === "number" && mine.cdr >= 0 && mine.cdr < 100;
const scaled = (g, ms) => (SKILLS.get(g)?.noCdr ? ms : Math.round(ms * reduction()));
// A time learnt well under what the sheet's reduction gives was read while
// something shortened it for a while (Bolt learnt 35 s, the sheet's 6.7%
// giving 41.99 s, #183): the sheet's time instead. A skill's own reduction
// (a specialisation's) is kept when it is within a tenth of it.
const usable = (g, learnt) => !learnt || !hasCdr() || learnt >= scaled(g, baseOf(g)) * 0.9;
const cooldownOf = (g) => {
  const learnt = mine.learned[g];
  return learnt && usable(g, learnt) ? learnt : scaled(g, baseOf(g));
};

// A use, announced (01 38) or seen in the cooldown list: the class, the
// skill added to the bar, the time of your last skill.
function took(g, at) {
  const s = SKILLS.get(g);
  if (meterCls && s.cls !== meterCls) return;
  if (mine.cls !== s.cls) {
    mine.cls = s.cls;
    renderSkills();
    followPreset();
  }
  if (!mine.skills[g] && prefs.autoAdd && listed(g)) {
    mine.skills[g] = { show: true };
    syncPreset();
    renderSkills();
  }
  lastSkillAt = Math.max(lastSkillAt, at);
  if (away) checkAway();
}

// Charges: how many are there at `t`, and when the first comes back with
// none left.
// A skill whose charges' times differ (skills.js ch third 1: Ruinous Blow,
// 20 s then 40 s) gives none back once the last is used until the whole
// chain is done (c.lock): the game showed 0 charges and 26 s where one came
// back after 9 s here (issue #229). Then one comes back and the next a
// charge's time later: its casts' own counts (02 38) say 0 left when used
// 1.5 s after the lock ended, and wait the rest of that charge plus one. The others give them back one
// by one from none too, as players' casts show.
const chargesAt = (c, t) => (c.lock > t ? 0 : c.max - Math.min(c.max, Math.ceil(Math.max(0, c.full - t) / c.per)));
const nextCharge = (c, t) => (c.lock > t ? c.lock : c.full - (c.max - 1) * c.per);
function chargesCooling(g, c, at, start) {
  if (chargesAt(c, at) > 0) {
    const was = live.cd.get(g);
    if (was && was.end > at) live.cd.set(g, { ...was, end: at });
  } else {
    live.cd.set(g, { start, end: nextCharge(c, at) });
  }
}

function onSkill(data, at) {
  const g = groupOf(Number(data.skill));
  if (!g) return;
  const s = SKILLS.get(g);
  if (!s.cd) return;
  // A passive's cooldown is its proc's: its other triggered skills (Blood
  // Absorption's heal on every hit, 11730007) don't start it.
  if (s.proc && !s.proc.includes(Number(data.skill))) return;
  took(g, at);
  // Its specialisations, which the cast names: a change of them is a new
  // cooldown, so what was learnt of the old one goes.
  const id = Number(data.skill);
  if ((mine.spec ||= {})[g] !== id) {
    const before = baseOf(g);
    mine.spec[g] = id;
    if (baseOf(g) !== before) {
      delete mine.learned[g];
      live.samples.delete(g);
      live.early.delete(g);
      renderSkills();
    }
    saveMine();
  }
  // A specialisation that removes the cooldown (Judgment's 12240050): nothing
  // to count down, and any cooldown still shown from before goes.
  if (!baseOf(g)) {
    if (live.cd.delete(g)) renderSkills();
    live.used.set(g, at);
    changed();
    return;
  }
  // A variant with charges (Healing Light 17100130: 3, one back every 6 s):
  // each use takes one, and they come back one after another.
  const ch = s.ch && s.ch[data.skill];
  if (ch) {
    const c = live.charges.get(g) || { full: 0 };
    // The game's own time for a charge (onGameCharges), until the variant
    // changes.
    if (c.variant !== String(data.skill)) c.gamePer = 0;
    c.variant = String(data.skill);
    const was = `${c.max}/${c.per}`;
    c.max = ch[0];
    // Recuperation's charges use the variant's reload time (15 or 12 s),
    // not the reduction inferred from ordinary skill cooldowns.
    c.per = c.gamePer || (g === 18120000 ? ch[1] : scaled(g, ch[1]));
    // All there before this use: the game's time to the next (skillCharges)
    // is then one whole charge's.
    c.fresh = !c.full || chargesAt(c, at) >= c.max;
    c.full = Math.min(Math.max(c.full, at) + c.per, at + c.max * c.per);
    // The last one used: none back for the rest of the charge coming plus
    // one more charge's time, then one, the rest a charge's time apart (a
    // use while locked means the game let it, so the lock goes).
    c.lock = 0;
    if (ch[2] && chargesAt(c, at) === 0) {
      c.lock = nextCharge(c, at) + c.per;
      c.full = c.lock + (c.max - 1) * c.per;
    }
    live.charges.set(g, c);
    if (was !== `${c.max}/${c.per}`) renderSkills();
    live.used.set(g, at);
    live.changed.delete(g);
    live.unsure.add(g); // a use's time to its next one says nothing here
    chargesCooling(g, c, at, at);
    saveMine();
    changed();
    return;
  }
  if (live.charges.delete(g)) renderSkills();
  // Used again before its cooldown was due: the game let it, so its real
  // cooldown is at most the time since the last use (a Chanter's Power of
  // the Storm with its -30 s, 90 s, showed the base 120 s: long cooldowns are
  // rarely measured from a full list). Not when something changed or reset
  // it meanwhile, and only from half the base up: a skill with charges is
  // used again at once.
  // Twice alike, though: once is no cooldown (an Elementalist's Curse, 9.3 s,
  // came again after 7.1 s once in 33 minutes, and showed 7.1 s from then on).
  const before = live.used.get(g);
  const due = live.cd.get(g)?.end;
  if (before && due && at < due - 1000 && !live.changed.has(g) && !live.unsure.has(g)) {
    const gap = Math.round((at - before) / 50) * 50;
    if (gap >= baseOf(g) * 0.5 && gap < cooldownOf(g)) {
      const was = live.early.get(g);
      live.early.set(g, gap);
      if (was && Math.abs(gap - was) <= Math.max(300, gap * 0.05)) {
        mine.learned[g] = Math.max(gap, was);
        renderSkills();
      }
    }
  }
  live.used.set(g, at);
  live.changed.delete(g);
  live.unsure.delete(g);
  live.cd.set(g, { start: at, end: at + cooldownOf(g) });
  saveMine();
  changed();
}

// A cast of yours (02 38). Since the 2026-12-16 patch the game no longer
// sends 01 38 for your own skills, so this is the use: it starts the
// cooldown and counts as activity. A toggle's casts (Undefeated Mantra) tick
// every second while it is on: no use and no activity. One use reported
// twice (01 38 and 02 38, should the game send both again) counts once.
const lastUse = new Map(); // skill id -> when its use was last taken
function freshUse(id, at) {
  const was = lastUse.get(id);
  lastUse.set(id, at);
  return !(was !== undefined && Math.abs(at - was) < 400);
}
// Cooldowns another skill's cast changes (skills.js cuts: the game's
// DecreaseCooltime and IncreaseCooltime effects). Gladiator: each 11010047 and
// 11420047 takes 1 s off Ruinous Blow, each 11280057 0.5 s off every Mastery
// skill, one per hit. For a skill with charges the game sends no new time, so
// Ruinous Blow showed 3-5 s still to go when it was back (Bkjvk, 2026-12-18);
// for the others its 47 38 comes ~50 ms later with the same time, and wins.
function applyCuts(id, at) {
  const list = DATA.cuts?.[id];
  if (!list) return;
  let any = false;
  for (const [delta, unit, groups] of list) {
    for (const g of groups) any = cutGroup(g, delta, unit, at) || any;
  }
  if (any) changed();
}
// One skill's time changed by `delta` ms, or (unit "ratio") that share of
// what's left (10000 = all); for charges the next charge, and each after it.
function cutGroup(g, delta, unit, at) {
  const c = live.charges.get(g);
  const cd = live.cd.get(g);
  if (c && c.full > at) {
    const d = unit === "ratio" ? Math.round((nextCharge(c, at) - at) * delta / 10000) : delta;
    c.full = Math.max(at, c.full + d);
    if (c.lock > at) c.lock = Math.max(at, c.lock + d);
    chargesCooling(g, c, at, cd && cd.end > at ? cd.start : at);
  } else if (!c && cd && cd.end > at) {
    const d = unit === "ratio" ? Math.round((cd.end - at) * delta / 10000) : delta;
    live.cd.set(g, { ...cd, end: Math.max(at, cd.end + d) });
  } else {
    return false;
  }
  // Not a time to learn the cooldown from.
  live.changed.add(g);
  return true;
}

// The game's own count (meter 2.1.30 on): each use of yours of a skill with
// charges says how many are left and when the next is back (skillCharges,
// from its 02 38). These replace what was worked out from the tables, a
// lock included (the time to the next is its end). A charge coming back
// (22 38, only ever sent about your own) would say so too, but reading it
// needs a new decoder permission, and that holds the update for a prompt.
function onGameCharges(skill, left, nextMs, at) {
  const g = groupOf(Number(skill));
  const c = g && live.charges.get(g);
  if (!c || !Number.isFinite(left)) return;
  const n = Math.max(0, Math.min(c.max, left));
  if (n >= c.max) {
    c.full = at;
    c.lock = 0;
  } else if (nextMs > 0) {
    // One whole charge's time, after a use from all there.
    if (c.fresh && n === c.max - 1 && g !== 18120000) c.per = c.gamePer = nextMs;
    const next = at + nextMs;
    const locks = !!SKILLS.get(g).ch?.[c.variant ?? String(skill)]?.[2] || c.lock > at;
    c.lock = n === 0 && locks ? next : 0;
    c.full = n === 0 && locks ? next + (c.max - 1) * c.per : next + (c.max - n - 1) * c.per;
  } else {
    // A charge back with no time given: the next a whole charge away.
    c.lock = 0;
    c.full = at + (c.max - n) * c.per;
  }
  c.fresh = false;
  const cd = live.cd.get(g);
  chargesCooling(g, c, at, cd && cd.end > at ? cd.start : at);
  live.changed.add(g);
  changed();
}

// A hit on you blocked or missed (the meter's combatEvent, 2.1.27 on): while
// a buff of yours that shortens a cooldown on it is on you (skills.js
// onEvent: Focused Block's 0.1 s off itself per block), at most once per its
// gap. The game sends no new time for these skills with charges.
const eventCutAt = new Map();
function onCombatEvent(kind, at) {
  const by = DATA.onEvent?.[kind];
  if (!by) return;
  const on = new Set();
  for (const b of live.buffs.values()) if (b.end > at && b.raw != null) on.add(b.raw);
  let any = false;
  for (const [abnormal, list] of Object.entries(by)) {
    if (!on.has(Number(abnormal))) continue;
    for (const [delta, unit, groups, gap] of list) {
      const key = `${abnormal}:${groups.join(",")}`;
      if (gap && at - (eventCutAt.get(key) ?? -Infinity) < gap) continue;
      eventCutAt.set(key, at);
      for (const g of groups) any = cutGroup(g, delta, unit, at) || any;
    }
  }
  if (any) changed();
}

// Uses the game names with a last digit other than 0 (skills.js uses): cast
// id -> its ...0 twin. Mocking Blade is cast as 11290141 for 11290140 (other
// animation), and showed no cooldown (a Japanese Gladiator, 2026-12-23).
const USES = new Map(Object.entries(DATA.uses || {}).map(([k, v]) => [Number(k), v]));

function onCast(data, at) {
  const cast = Number(data.skill);
  if (!Number.isSafeInteger(cast) || cast <= 0) return;
  applyCuts(cast, at);
  if (PROCS.has(cast)) {
    if (freshUse(cast, at)) onSkill({ skill: cast }, at);
    return;
  }
  // A use names the skill with its specialisations (last digit 0, as every
  // 01 38 did, or a twin of one in USES: taken as the ...0 id, so the two
  // count once); other casts are its triggered parts (Spinning Strike's
  // 18290007 after 18290150) or passives' hits.
  const id = USES.get(cast) ?? cast;
  if (id % 10 !== 0) return;
  const g = groupOf(id);
  if (g && SKILLS.get(g).toggle) return;
  if (!freshUse(id, at)) return;
  if (g) onSkill({ skill: id }, at);
  // A skill without a cooldown (a filler) is still a fight.
  lastSkillAt = Math.max(lastSkillAt, at);
  if (away) checkAway();
}

function onCooldowns(data, at) {
  const list = data.skills || [];
  const all = list.length > 1;
  let learnt = false;
  for (const { group, ms } of list) {
    const g = Number(group);
    if (!SKILLS.has(g)) continue;
    const was = live.cd.get(g);
    const used = live.used.get(g);
    const first = !live.changed.has(g);
    const c = live.charges.get(g);
    if (c) {
      // Charges: what the list says is when the next one comes back (0: it
      // is back). Nothing is learnt from these.
      const missing = c.max - chargesAt(c, at);
      if (ms) {
        if (!missing) took(g, at); // one used without a word
        c.full = at + ms + Math.max(0, missing - 1) * c.per;
      } else if (missing) {
        c.full = at + (missing - 1) * c.per;
      }
      if (c.lock > at) c.lock = ms ? c.full - (c.max - 1) * c.per : 0;
      chargesCooling(g, c, at, was && was.end > at ? was.start : at);
      if (!all) live.changed.add(g);
      continue;
    }
    if (!ms) {
      if (was && was.end > at) live.cd.set(g, { ...was, end: at });
      if (used) live.unsure.add(g);
    } else {
      // More left than it had: used again without a word. Not the first
      // entry since a use, within the base time of it: what it had was
      // only the estimate (an Ancient Spirit's 82.5 s against 77.4 s).
      const fits = first && used && at + ms <= used + baseOf(g) * 1.2;
      const left = was && was.end > at ? was.end - at : 0;
      if (ms > left + 1000 && !fits) {
        live.unsure.add(g);
        // And no 01 38 for it just now: a use the game didn't announce. A
        // held skill's never is (Bolt, a Cleric's: only these lists, its
        // first ~14-21 s left, 47 38 then taking time off and resetting it):
        // it is used now, for what the list says. Another skill's use is
        // put a whole cooldown before its end. Nothing is learnt from it.
        if (!used || at - used > 1500) {
          took(g, at);
          live.used.set(g, at);
          live.changed.add(g);
          const total = SKILLS.get(g).held ? ms : Math.max(ms, cooldownOf(g));
          live.cd.set(g, { start: at + ms - total, end: at + ms });
          continue;
        }
      }
      // Less than it had (a proc taking time off): it keeps its start.
      const start = was && was.end > at ? was.start : at + ms - Math.max(ms, cooldownOf(g));
      live.cd.set(g, { start, end: at + ms });
    }
    // A full list, or a group's first entry since its use: what is left,
    // plus the time since it was used, is its cooldown, when nothing changed
    // it and it wasn't used again unseen. An Elementalist's lists come one
    // group to a frame (its five summons, each proc that takes 1 s off
    // them), and the first after a cast always read the whole cooldown
    // (12.9 s of 15, 82.5 s of 90: 678 of 678 in a 50-minute capture).
    if (!all) live.changed.add(g);
    if (!first || !ms || !used || live.unsure.has(g) || at - used > 10 * 60_000) continue;
    // A one-skill entry seconds after the use isn't the use's: it is a proc
    // taking time off (a Cleric's Bolt, read 16 s after its release with
    // Earth's Retribution's 7 s gone, learnt 33.45 s of 41.99 s and scaled
    // every other skill to 74%, #183). Only one that comes with the use says
    // the whole cooldown (an Elementalist's, at once).
    if (!all && at - used > 2000) continue;
    const total = at - used + ms;
    const base = baseOf(g);
    if (total < base * 0.15 || total > base * 1.2) continue;
    // The longest of the last few, not their middle: the first entry after a
    // use is the whole cooldown only for some classes (an Elementalist's). A
    // Chanter's and a Cleric's come seconds later, when a proc takes time
    // off, so they read the cooldown less what the proc took: Spinning
    // Strike's 20.0, 26.0, 26.0, 21.85, 21.85 s, where the game has 26.0 s,
    // kept 21.85 s, and the skills not yet learnt were scaled down to match
    // (#183, AV4PSZ). A reading is never longer than the cooldown.
    const list5 = [...(live.samples.get(g) || []), total].slice(-5);
    live.samples.set(g, list5);
    const value = Math.round(Math.max(...list5) / 50) * 50;
    live.cd.set(g, { start: used, end: at + ms });
    if (mine.learned[g] !== value) {
      mine.learned[g] = value;
      learnt = true;
    }
  }
  if (learnt) {
    saveMine();
    renderSkills();
  }
  changed();
}

const ENDLESS = 1e15;

function onBuffAdded(d, at) {
  if (Number(d.length) >= ENDLESS) return;
  const length = Number(d.length);
  const end = Number(d.end);
  // Its start in the server's clock is the end less its length: now, for a
  // buff just added.
  live.clock = end - length - at;
  const raw = Number(d.abnormal);
  const a = buffKey(raw);
  const skill = d.flags & 2 ? groupOf(Number(d.skill)) : null;
  live.buffs.set(d.instance, { a, raw, skill, start: at, end: end - live.clock });
  // Only the buffs the game shows (skills.js has those): the rest are its
  // own markers, with no name or icon. A class's debuff on you (PvP) is not
  // one of your buffs.
  if (!mine.buffs[a] && DATA.buffs?.[a] && !DATA.buffs[a].d) {
    mine.buffs[a] = { show: false, seen: Date.now() };
    if (skill) mine.buffs[a].skill = skill;
    saveMine();
    if (tab === "buffs") renderBuffs();
  } else if (mine.buffs[a] && !mine.buffs[a].seen) {
    // A class buff ticked before it came: had now.
    mine.buffs[a].seen = Date.now();
    if (skill) mine.buffs[a].skill = skill;
    saveMine();
    if (tab === "buffs") renderBuffs();
  }
  changed();
}

function onBuffChanged(d, at) {
  if (Number(d.length) >= ENDLESS || live.clock == null) return;
  const b = live.buffs.get(d.instance);
  const end = Number(d.end) - live.clock;
  const length = Number(d.length);
  const knownStart = Number.isFinite(length) && length > 0;
  if (b) {
    b.end = end;
    // A refresh restarts the server's interval; a stack-only change keeps it.
    if (knownStart) b.start = end - length;
  }
  else live.buffs.set(d.instance, { a: buffKey(Number(d.abnormal)), raw: Number(d.abnormal), skill: null, start: knownStart ? end - length : at, end });
  changed();
}

// ---- Your debuffs on your target (Catson, 2026-12-18) ----
// What your skills put on others: 2A/2B 38 whose caster is you, by entity. A
// bar with "Your debuffs on your target" shows the ones on what you have
// selected. Their end comes from the records: removals aren't read (2C 38
// names no caster, and reading every one in a crowd costs too much), so one
// cleansed early runs out on its own.
function onDebuffAdded(d, at) {
  const entity = Number(d.entity);
  if (!entity || entity === Number(d.caster) || Number(d.length) >= ENDLESS) return;
  const end = Number(d.end);
  const length = Number(d.length);
  if (live.clock == null) live.clock = end - length - at;
  const raw = Number(d.abnormal);
  live.debuffs.set(`${entity}:${d.instance}`, { entity, a: buffKey(raw), raw, start: at, end: end - live.clock });
  pruneDebuffs(at);
  if (entity === live.target) debuffsChanged();
}
function onDebuffChanged(d, at) {
  const entity = Number(d.entity);
  if (!entity || entity === Number(d.caster) || Number(d.length) >= ENDLESS || live.clock == null) return;
  const key = `${entity}:${d.instance}`;
  const end = Number(d.end) - live.clock;
  const length = Number(d.length);
  const b = live.debuffs.get(key);
  if (b) {
    b.end = end;
    if (length > 0) b.start = end - length;
  } else {
    const raw = Number(d.abnormal);
    live.debuffs.set(key, { entity, a: buffKey(raw), raw, start: length > 0 ? end - length : at, end });
  }
  if (entity === live.target) debuffsChanged();
}
// Ended ones go once there are many (a long fight on many monsters).
function pruneDebuffs(now) {
  if (live.debuffs.size < 300) return;
  for (const [key, b] of live.debuffs) if (b.end <= now) live.debuffs.delete(key);
}
function onTarget(t) {
  const id = Number(t?.entityId) || null;
  if (id === live.target) return;
  live.target = id;
  debuffsChanged();
}
// Your debuffs on your target now: one per debuff (its latest end), with stacks.
function targetDebuffs(now = Date.now()) {
  if (!live.target) return [];
  const by = new Map();
  const counts = new Map();
  for (const b of live.debuffs.values()) {
    if (b.entity !== live.target || b.end <= now || !DATA.buffs?.[b.a]) continue;
    counts.set(b.raw, (counts.get(b.raw) || 0) + 1);
    const cur = by.get(b.a);
    if (!cur || cur.end < b.end) by.set(b.a, b);
  }
  return [...by.values()].map((b) => ({ ...b, stacks: stacksOf(counts, b.raw) }));
}
function debuffsChanged() {
  if (barList().some((b) => b.targetDebuffs)) changed();
}

function onBuffRemoved(d, at) {
  // Only the first removal of a record is read; the others run out in time.
  const b = live.buffs.get(d.instance);
  if (b) b.end = Math.min(b.end, at);
  changed();
}

// ---- Your resources --------------------------------------------------------

// Mana and flight power use the resource feed. HP comes from the meter's
// own HP event, in different units.
const RES = { mp: [1, 8], fp: [6, 13] };
function onResources(d) {
  const head = Number(d?.head);
  if (!(head >= 1 && head <= 3) || !Array.isArray(d?.values)) return;
  const values = d.values.map(v => ({ type: Number(v?.type), value: Number(v?.value) }))
    .filter(v => Number.isInteger(v.type) && v.type >= 1 && v.type <= 14
      && Number.isFinite(v.value) && v.value >= 0);
  if (!values.length) return;
  if (loadingCharacter) {
    for (const v of values) loadingCharacter.resources.set(v.type, v);
    return;
  }
  // Kept anew from 0.3.4: before, "hp" held the mana's maximum.
  const max = (mine.resMax2 ||= {});
  let saved = false;
  for (const v of values) live.res.set(v.type, v.value);
  for (const [key, [cur, top]] of Object.entries(RES)) {
    const sheet = values.find((v) => v.type === top && v.value > 0);
    const now = live.res.get(cur);
    const want = sheet ? sheet.value : Math.max(max[key] || 0, now || 0);
    if (want > 0 && want !== max[key]) {
      max[key] = want;
      saved = true;
    }
  }
  if (saved) saveMine();
  vitalsSoon();
}
// Your HP and its maximum, from the meter (2.1.13 on). A previous peak
// can outlive gear or buffs, so show an unknown percentage until max arrives.
function onHp(hp, max) {
  if (loadingCharacter) {
    loadingCharacter.hp = [hp, max];
    return;
  }
  live.hp = Number.isSafeInteger(hp) && hp >= 0 ? hp : null;
  live.hpMax = Number.isSafeInteger(max) && max > 0 ? max : null;
  vitalsSoon();
}
// What the HP and mana bars show: each resource's value and maximum.
function vitals() {
  const out = { hp: null, mp: null, fp: null };
  if (loadingCharacter?.hideVitals) return out;
  for (const [key, [cur]] of Object.entries(RES)) {
    const v = live.res.get(cur);
    const m = mine.resMax2?.[key] || 0;
    out[key] = v == null ? null : { v, max: Math.max(m, v) };
  }
  if (live.hp != null) out.hp = { v: live.hp, max: live.hpMax };
  return out;
}

// ---- Crowd control on you ------------------------------------------------

// The crowd control on you now (controls.js: a debuff with a stun, knockdown,
// root ... effect), the first kind in the list where several are, the one
// lasting longest of that kind. Kinds turned off in the settings are left out.
function crowdControl(now = Date.now()) {
  let best = null;
  for (const b of live.buffs.values()) {
    if (!(b.end > now)) continue;
    const cc = CONTROLS.cc[b.raw];
    if (!cc) continue;
    const kind = CONTROLS.kinds[cc[0]];
    if (!kind || (prefs.ccOff || []).includes(kind)) continue;
    if (!best || cc[0] < best.rank || (cc[0] === best.rank && b.end > best.end)) {
      best = { rank: cc[0], kind, icon: cc[1], start: b.start, end: b.end };
    }
  }
  return best;
}

// A buff's stacks: one instance per stack, as many as its limit at most (a
// stack past it pushes out the oldest, which no record ends).
function stackCounts(now = Date.now()) {
  const counts = new Map();
  for (const b of live.buffs.values()) {
    if (b.end > now && b.raw != null) counts.set(b.raw, (counts.get(b.raw) || 0) + 1);
  }
  return counts;
}
const stacksOf = (counts, raw) => {
  const limit = CONTROLS.stacks[raw] || 0;
  return limit > 1 ? Math.min(limit, counts.get(raw) || 0) : 0;
};

// ---- Presets ---------------------------------------------------------------

// Per class, saved setups: which skills and buffs are on which bar and their
// options. { [cls]: { active, list: [{ id, name, skills, buffs }] } }. The
// one in use (active) follows the changes made, and a character of the
// class that doesn't have it takes it (mine.preset: the one it has).
let presets = {};
const PRESET_KEYS = ["show", "bar", "always", "sound", "voice", "pin"];
const savePresets = () => a2.storage.set("presets", presets).catch(() => {});
function pick(o) {
  const out = {};
  for (const k of PRESET_KEYS) if (o?.[k] !== undefined) out[k] = o[k];
  return out;
}
function snapshot() {
  const skills = {};
  const buffs = {};
  for (const [g, o] of Object.entries(mine.skills)) skills[g] = pick(o);
  for (const [a, o] of Object.entries(mine.buffs)) if (Object.keys(pick(o)).length) buffs[a] = pick(o);
  return { skills, buffs, barOrder: copyBarOrder(mine.barOrder) };
}
const activePreset = (cls = mine.cls) => {
  const set = presets[cls];
  return set?.list?.find((p) => p.id === set.active) || null;
};
function applyPreset(p) {
  mine.skills = JSON.parse(JSON.stringify(p.skills || {}));
  // A buff keeps what was seen of it (when, from which skill); the options
  // are the preset's.
  const buffs = {};
  for (const [a, o] of Object.entries(mine.buffs)) {
    const keep = { ...o };
    for (const k of PRESET_KEYS) delete keep[k];
    buffs[a] = { ...keep, show: false };
  }
  for (const [a, o] of Object.entries(p.buffs || {})) buffs[a] = { ...(buffs[a] || { added: Date.now() }), ...o };
  mine.buffs = buffs;
  mine.barOrder = copyBarOrder(p.barOrder);
  mine.preset = p.id;
  saveMine();
}
function followPreset() {
  const p = activePreset();
  if (!p || mine.preset === p.id) return;
  applyPreset(p);
  renderSkills();
  if (typeof renderBuffs === "function") renderBuffs();
  placeWidgets();
}
// A change to the setup: into the preset in use.
let presetSaving = null;
function syncPreset(immediate = false) {
  const p = activePreset();
  if (!p || mine.preset !== p.id) return;
  Object.assign(p, snapshot());
  clearTimeout(presetSaving);
  if (immediate) return savePresets();
  presetSaving = setTimeout(savePresets, 1000);
}

// ---- The icons -------------------------------------------------------------

// The slots each widget shows: skills in the order of the class's list, then
// buffs by when they were first seen (or ticked). A buff set to keep showing
// stays, greyed, while it isn't on you.
function copyBarOrder(order) {
  return Object.fromEntries(Object.entries(order || {})
    .filter(([, keys]) => Array.isArray(keys))
    .map(([bar, keys]) => [bar, [...keys]]));
}
function orderedSlots(bar, slots) {
  const keys = mine.barOrder?.[bar];
  if (!Array.isArray(keys) || !keys.length) return slots;
  const rank = new Map(keys.map((key, index) => [key, index]));
  return slots.sort((a, b) => (rank.get(a.key) ?? keys.length) - (rank.get(b.key) ?? keys.length));
}
// Up's visual top-to-bottom order is the inverse of the canonical order.
function directionalOrder(bar, entries) {
  return growsOf(barById(bar)) === "up" ? [...entries].reverse() : entries;
}
function assignedSlots(bar) {
  const skills = (LISTED[mine.cls] || []).filter(({ g }) => {
    const o = mine.skills[g];
    return (o?.show || o?.bar === bar) && skillBarId(o) === bar;
  }).map(({ g, icon }) => ({ key: "s" + g, name: skillName(g), icon }));
  const buffs = Object.keys(mine.buffs).map(Number).filter((a) => {
    const o = mine.buffs[a];
    return DATA.buffs?.[a] && (o.show || o.bar === bar) && buffBarId(o) === bar;
  }).sort((a, b) => buffOrder(a) - buffOrder(b) || a - b)
    .map((a) => ({ key: "b" + a, name: buffName(a), icon: buffIcon(a) }));
  return orderedSlots(bar, [...skills, ...buffs]);
}
function setBarOrder(bar, keys) {
  const order = copyBarOrder(mine.barOrder);
  if (keys) order[bar] = keys;
  else delete order[bar];
  mine.barOrder = order;
  storeMine(charKey, mine);
  syncPreset(true);
  send();
}

const buffOrder = (a) => mine.buffs[a].seen || mine.buffs[a].added || 0;
const buffOnSkill = (b, o) => prefs.ownBuffs && b.skill && (o?.show !== false || o.skill);
// Which of a buff's instances its icon shows: the one lasting longest, and of
// those ending together the one begun last. Each stack is an instance of its
// own sharing one end, and a refresh restarts one of them while the other's
// interval runs on from its first application (Furor's 2B 38 lengths 10.5,
// 16.6, 20.6 s for a 10 s buff, 2026-12-29): showing that one, a refreshed
// buff's bar started lower each time, at 30% and falling, its time right.
const SAME_END_MS = 50;
const freshest = (cur, b) => !cur || b.end > cur.end + SAME_END_MS || (Math.abs(b.end - cur.end) <= SAME_END_MS && b.start > cur.start);
function slots() {
  const now = Date.now();
  const skills = [];
  const buffs = [];
  const onSkill = new Map(); // group -> its buff, for "both"
  const onBuff = new Map(); // a shown buff -> the one of it lasting longest
  for (const b of live.buffs.values()) {
    if (b.end <= now) continue;
    const o = mine.buffs[b.a];
    if (o?.show) {
      if (freshest(onBuff.get(b.a), b)) onBuff.set(b.a, b);
    } else if (buffOnSkill(b, o)) {
      if (freshest(onSkill.get(b.skill), b)) onSkill.set(b.skill, b);
    }
  }
  const counts = stackCounts(now);
  const shown = Object.keys(mine.buffs).map(Number).filter((a) => mine.buffs[a].show && DATA.buffs?.[a]);
  for (const a of shown.sort((x, y) => buffOrder(x) - buffOrder(y) || x - y)) {
    const b = onBuff.get(a);
    const option = mine.buffs[a];
    const bar = buffBarId(option);
    const always = !!option.always || barById(bar)?.skillsShow === "always";
    if (!b && !always) continue;
    buffs.push({
      key: `b${a}`, icon: buffIcon(a), name: buffName(a), bar, buff: true, always,
      buffStart: b?.start || 0, buffEnd: b?.end || 0, stacks: b ? stacksOf(counts, b.raw) : 0,
    });
  }
  const order = (LISTED[mine.cls] || []).map((s) => s.g);
  for (const g of order) {
    const o = mine.skills[g];
    if (!skillShown(g, o)) continue;
    const c = live.cd.get(g);
    const b = onSkill.get(g);
    // Charges: the widget counts them against its clock (one back every
    // chPer ms until chFull).
    const ch = live.charges.get(g);
    skills.push({
      key: `s${g}`, icon: SKILLS.get(g).icon, name: skillName(g), bar: skillBarId(o), always: !!o.always,
      cdStart: c?.start || 0, cdEnd: c?.end || 0,
      buffStart: b?.start || 0, buffEnd: b?.end || 0, stacks: b ? stacksOf(counts, b.raw) : 0,
      ...(ch ? { chMax: ch.max, chPer: ch.per, chFull: ch.full, chLock: ch.lock || 0 } : {}),
    });
  }
  // Your debuffs on your target, on each bar set to show them.
  const debuffBars = barList().filter((bar) => bar.targetDebuffs);
  if (debuffBars.length) {
    const on = targetDebuffs(now);
    for (const bar of debuffBars) {
      for (const b of on) {
        buffs.push({
          key: `d${b.a}`, icon: buffIcon(b.a), name: buffName(b.a), bar: bar.id, buff: true, always: false,
          buffStart: b.start, buffEnd: b.end, stacks: b.stacks,
        });
      }
    }
  }
  return { skills, buffs };
}

// A widget's window: its icons laid out in lines of `perLine` (a bar's own
// look); timer bars one under another, `timerWidth` long.
function sizeFor(count, perLine, bar = barList()[0]) {
  const s = Number(bar.size);
  const gap = Math.round(s * 0.08) + 2;
  const n = Math.max(1, count);
  if (bar.style === "timer") {
    return { width: Number(bar.timerWidth) + 2 * (gap + 4), height: n * (rowHeight(s) + gap) + gap + 8 };
  }
  const per = Math.max(1, perLine ?? Number(bar.perLine));
  const along = Math.min(n, per);
  const across = Math.ceil(n / per);
  const vertical = bar.direction === "down" || bar.direction === "up";
  // Round icons with the seconds under them: a line is that much taller.
  const tall = bar.style === "round" && bar.numberAt === "under" ? Math.round(s * 0.34) : 0;
  const w = (vertical ? across : along) * (s + gap) + gap + 8;
  const h = (vertical ? along * (s + tall + gap) : across * (s + tall + gap)) + gap + 8;
  return { width: w, height: h };
}
// A timer bar's height for an icon size.
const rowHeight = (s) => Math.max(20, Math.round(s * 0.6));

// The bars. Before 0.3.0 there was one look (prefs' own): it is the bar
// "bar", or "skills" and "buffs" with the layout split (migratePrefs).
const BAR_LOOK = {
  style: "square", size: "42", direction: "right", perLine: 10, opacity: 100, buffStyle: "bar", skillsShow: "cooling",
  numbers: true, readyGlow: true, glow: false, numberAt: "in", timerWidth: 220, timerFill: "drain",
  timerColorMode: "default", timerColorStart: "#f0b240", timerColorEnd: "#a86c16",
};
const timerColorKeys = ["timerColorMode", "timerColorStart", "timerColorEnd"];
const hexColor = (value, fallback) => /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
const timerColor = (bar, key) => hexColor(bar[key], BAR_LOOK[key]);
function fillPaint(mode, start, end) {
  if (mode === "solid") return start;
  if (mode === "gradient") return "linear-gradient(180deg, " + start + ", " + end + ")";
  return "";
}
function timerPaint(bar) {
  return fillPaint(bar.timerColorMode, timerColor(bar, "timerColorStart"), timerColor(bar, "timerColorEnd"));
}
const MAX_BARS = 10;
function legacyBars(p) {
  const look = { ...BAR_LOOK };
  for (const k of ["size", "direction", "perLine", "opacity", "buffStyle", "skillsShow", "numbers", "readyGlow"]) {
    if (p[k] !== undefined) look[k] = p[k];
  }
  return p.layout === "split"
    ? [{ id: "skills", name: "", ...look }, { id: "buffs", name: "", ...look }]
    : [{ id: "bar", name: "", ...look }];
}
function barList() {
  return Array.isArray(prefs.bars) && prefs.bars.length ? prefs.bars : legacyBars(prefs);
}
const barById = (id) => (id ? barList().find((b) => b.id === id) : null);
// A bar's name: its own, else "Skills" / "Buffs" for the split layout's, or
// "Bar n".
function barName(bar) {
  if (bar.name) return bar.name;
  if (bar.id === "skills") return words.skills;
  if (bar.id === "buffs") return words.buffs;
  return (words.barDefault || "Bar {n}").replace("{n}", String(barList().findIndex(b => b.id === bar.id) + 1));
}
// The widgets of bars no longer there, forgotten for good (meter 2.1.27 on):
// the layout editor kept showing a removed bar as an empty outline, after a
// restart too, for a week (Catson, 2026-12-18). The first bars were "bar", or
// "skills" and "buffs"; the added ones "bar-2" and up.
function forgetGoneBars() {
  if (typeof a2?.widgets?.forget !== "function") return;
  const have = new Set(barList().map((b) => b.id));
  const ids = ["bar", "skills", "buffs", ...Array.from({ length: MAX_BARS + 2 }, (_, i) => `bar-${i + 2}`)];
  for (const id of ids) {
    if (!have.has(id)) a2.widgets.forget(id).then(() => widgetCaptions.delete(id)).catch(() => {});
  }
}
// The bar a skill or buff is on: its own, else the one new ones go on (the
// first bar where that bar was removed).
const skillBarId = (o) => (barById(o?.bar) || barById(prefs.skillBar) || barById("skills") || barList()[0]).id;
const buffBarId = (o) => (barById(o?.bar) || barById(prefs.buffBar) || barById("buffs") || barList()[0]).id;
// Which way a bar's window grows when icons come and go: timer bars only
// down or up.
const growsOf = (bar) => (bar?.style === "timer" ? (bar.direction === "up" ? "up" : "down") : bar?.direction);

// The banner and the HP bars: a size of their own.
const CC_SCALE = { small: 0.8, medium: 1, large: 1.3 };
function ccSize() {
  const k = CC_SCALE[prefs.ccSize] || 1;
  return { width: Math.round(300 * k), height: Math.round(64 * k) };
}
function validVitalHeight(key, value) {
  const height = Number(value);
  if (!Number.isFinite(height) || height === 0) return VITAL_HEIGHTS[key];
  return Math.max(VITAL_MIN_HEIGHTS[key], Math.min(48, Math.round(height)));
}
function vitalsHeights() {
  return {
    hp: validVitalHeight("vitalsHpHeight", prefs.vitalsHpHeight),
    mp: validVitalHeight("vitalsMpHeight", prefs.vitalsMpHeight),
    fp: validVitalHeight("vitalsFpHeight", prefs.vitalsFpHeight),
  };
}
function vitalsSize() {
  const width = Math.max(120, Math.min(600, Number(prefs.vitalsWidth) || 220));
  const bars = vitalsHeights();
  let height = bars.hp + 3 + bars.mp;
  if (prefs.vitalsThird === "fp") height += 3 + bars.fp;
  if (prefs.vitalsBuffs) height += 4 + vitalsBuffBox(width).height;
  return { width: width + 12, height: height + 12 };
}
// The buffs under (or above) the HP bars: each 24 x 30 with 3 between, a row
// that wraps onto more lines (left, right) or a column (down, up), room kept
// for as many as show at once.
const VB_W = 24;
const VB_H = 30;
const VB_GAP = 3;
const VITALS_DIRS = ["left", "right", "down", "up"];
const vitalsDir = () => (VITALS_DIRS.includes(prefs.vitalsBuffsDir) ? prefs.vitalsBuffsDir : "left");
const vitalsMax = () => Math.max(1, Math.min(30, Math.round(Number(prefs.vitalsBuffsMax)) || DEFAULTS.vitalsBuffsMax));
function vitalsBuffBox(width) {
  const max = vitalsMax();
  const vertical = vitalsDir() === "down" || vitalsDir() === "up";
  const per = vertical ? 1 : Math.max(1, Math.floor((width + VB_GAP) / (VB_W + VB_GAP)));
  const lines = Math.ceil(max / per);
  return { per, lines, height: lines * VB_H + (lines - 1) * VB_GAP };
}

// Pinned buffs: each its own small widget (pin-<buff>), placed on its own.
// The meter opens at most MAX_WIDGETS per plugin: the bars, the banner and
// the HP bars come first, pins get the room left.
const MAX_WIDGETS = 16;
const PIN_PREFIX = "pin-";
const PIN_SIZE = 42;
const pinRoom = () => Math.max(0, MAX_WIDGETS - barList().length - 2);
// The buffs pinned, in the order they were first seen (or ticked).
const pinnedBuffs = () => Object.keys(mine.buffs).map(Number)
  .filter((a) => mine.buffs[a].pin && DATA.buffs?.[a])
  .sort((x, y) => buffOrder(x) - buffOrder(y) || x - y);
const pinSize = () => ({ width: PIN_SIZE + 16, height: PIN_SIZE + 16 + 14 });
const pinOf = (name) => (String(name).startsWith(PIN_PREFIX) ? Number(String(name).slice(PIN_PREFIX.length)) : null);

// The Buffs tab lists a buff under each id it comes in that the game names
// alike: one buff from several sources (a class skill, another class's, an
// item, a place), each with its own id, icon and effect. Rows sharing a name
// say where theirs comes from: the skill when known, else its id.
function sameNames(ids) {
  const by = new Map();
  for (const a of ids) {
    const t = DATA.buffs?.[a]?.t;
    by.set(t, (by.get(t) || 0) + 1);
  }
  return new Set(ids.filter((a) => by.get(DATA.buffs?.[a]?.t) > 1));
}
function buffNote(a, shared) {
  const skill = mine.buffs[a]?.skill || SELF_SKILL.get(a);
  if (skill) return skillName(skill);
  return shared.has(a) ? `#${a}` : "";
}

// Window size with the Text size correction (see fits). A bar whose window
// would be over 800 px puts icons on the next line.
function fitted(name, count, bar = barById(name) || barList()[0]) {
  const fit = fits.get(name) || { x: 1, y: 1 };
  if (count == null) {
    // A widget of a fixed size (the banner, the HP bars).
    const size = name === "control" ? ccSize() : name === "vitals" ? vitalsSize() : pinSize();
    return { width: Math.min(800, Math.ceil(size.width * fit.x)), height: Math.min(800, Math.ceil(size.height * fit.y)) };
  }
  for (let per = Number(bar.perLine); ; per--) {
    const size = sizeFor(count, per, bar);
    const width = Math.ceil(size.width * fit.x);
    const height = Math.ceil(size.height * fit.y);
    if ((width <= 800 && height <= 800) || per <= 1 || bar.style === "timer") return { width: Math.min(800, width), height: Math.min(800, height) };
  }
}

let gameOpen = false;
// Out of combat: no skill of yours for `combatAfter` seconds. The meter has
// no combat state for plugins; your own skills are the sign this plugin reads.
let lastSkillAt = 0;
let away = false;
function checkAway() {
  const now = prefs.combatOnly && Date.now() - lastSkillAt > prefs.combatAfter * 1000;
  if (now === away) return;
  away = now;
  send();
}
const widgetsWanted = () => prefs.show && gameOpen;
const openNow = new Map();
const widgetCaptions = new Map();

// The SDK exposes no host version field. This method is the capability
// check for the Meter version that ships the caption API.
function widgetCaption(id) {
  if (typeof a2.widgets.setDisplayName !== "function") return;
  if (!widgetCaptions.has(id) && widgetCaptions.size >= MAX_WIDGETS) return;
  if (id === "control") return words.ccTitle || "Crowd control on you";
  if (id === "vitals") return words.vitalsTitle || "Your HP and mana";
  const bar = barById(id);
  if (bar) return barName(bar);
}

async function updateWidgetCaption(id) {
  const caption = widgetCaption(id);
  if (caption === undefined || widgetCaptions.get(id) === caption) return;
  widgetCaptions.set(id, caption);
  try {
    await a2.widgets.setDisplayName(id, caption);
  } catch {
    // The host also enforces the limit, including names from older sessions.
    if (widgetCaptions.get(id) === caption) widgetCaptions.delete(id);
  }
}
let placing = false;
let placeAgain = false;
// Centered (saved to prevent rounding errors).
const middles = new Map();
// Text size correction per widget (from widget.js).
// Windows' Text size draws pages bigger than the window the meter gives them,
// which pushes the last icon into nothingness.
const fits = new Map(); // name -> { x, y }
// Saved between sessions, so after a restart the first open already has the
// right size (otherwise Centered and Up moved the bar on every start).
const saveFits = () => a2.storage.set("fits", Object.fromEntries(fits)).catch(() => {});
function useSavedFits(saved) {
  if (!saved || typeof saved !== "object") return;
  for (const [name, fit] of Object.entries(saved)) {
    if (fit && fit.x >= 1 && fit.x <= 3 && fit.y >= 1 && fit.y <= 3) fits.set(name, { x: fit.x, y: fit.y });
  }
}
// The size each widget's window was last given (incl. the correction).
const asked = new Map();

// The widgets' windows sized for every icon that may show (a skill set to
// show, a buff set to show), so nothing moves as cooldowns come and go.
async function placeWidgets() {
  placeAgain = true;
  if (placing) return;
  placing = true;
  try {
    while (placeAgain) {
      placeAgain = false;
      await reconcileWidgets();
    }
  } finally {
    placing = false;
  }
  send();
}

async function reconcileWidgets() {
  const want = new Map();
  if (widgetsWanted()) {
    // Each bar sized for every icon set to show on it.
    const counts = new Map();
    const add = (id) => counts.set(id, (counts.get(id) || 0) + 1);
    for (const [g, o] of Object.entries(mine.skills)) if (skillShown(g, o)) add(skillBarId(o));
    for (const o of Object.values(mine.buffs)) if (o.show) add(buffBarId(o));
    for (const bar of barList()) {
      // Room for your debuffs on your target: a line of them at least, so
      // the bar doesn't open and close as they come and go.
      if (bar.targetDebuffs) {
        const room = Math.max(bar.style === "timer" ? 4 : Number(bar.perLine) || 1, targetDebuffs().length);
        counts.set(bar.id, (counts.get(bar.id) || 0) + room);
      }
      if (counts.get(bar.id)) want.set(bar.id, fitted(bar.id, counts.get(bar.id), bar));
    }
    for (const a of pinnedBuffs().slice(0, pinRoom())) want.set(`${PIN_PREFIX}${a}`, fitted(`${PIN_PREFIX}${a}`));
  }
  // The crowd control banner and the HP bars, while the game is open.
  if (gameOpen && prefs.ccShow) want.set("control", fitted("control"));
  if (gameOpen && prefs.vitals) want.set("vitals", fitted("vitals"));
  asked.clear();
  for (const [name, size] of want) asked.set(name, size);
  for (const name of openNow.keys()) {
    if (placeAgain) return;
    if (!want.has(name)) {
      middles.delete(name);
      const closed = await a2.widgets.close(name).then(() => true, () => false);
      if (closed) openNow.delete(name);
    }
  }
  for (const [name, size] of want) {
    if (placeAgain) return;
    const old = openNow.get(name);
    if (old?.width === size.width && old.height === size.height) {
      await updateWidgetCaption(name);
      continue;
    }
    // The buffs above the HP bars grow up: the bars stay where they are.
    const grows = name === "vitals" ? (prefs.vitalsBuffs && vitalsDir() === "up" ? "up" : null) : growsOf(barById(name));
    const moves = old && (grows === "up" ? old.height !== size.height
      : grows === "center" && old.width !== size.width);
    const anchor = moves
      && typeof a2.widgets.where === "function" && typeof a2.widgets.place === "function";
    const at = anchor ? await a2.widgets.where(name).catch(() => null) : null;
    if (placeAgain) return;
    const opened = await a2.widgets.open(name, size).then(() => true, () => false);
    if (!opened) continue;
    openNow.set(name, size);
    await updateWidgetCaption(name);
    // On native Wayland the meter cannot know where a window is and says
    // 0,0. Let the window manager preserve the existing position there.
    if (at && (at.x || at.y)) {
      // Window positions are physical pixels.
      const scale = (typeof devicePixelRatio === "number" && devicePixelRatio > 0) ? devicePixelRatio : 1;
      if (grows === "up") {
        await a2.widgets.place(name, { x: at.x, y: Math.round(at.y + (old.height - size.height) * scale) }).catch(() => {});
      } else {
        // The saved middle, unless the widget was moved.
        const kept = middles.get(name);
        const middle = kept && kept.x === at.x ? kept.middle : at.x + (at.width || old.width * scale) / 2;
        const width = at.width ? size.width * (at.width / old.width) : size.width * scale;
        const x = Math.round(middle - width / 2);
        middles.set(name, { x, middle });
        await a2.widgets.place(name, { x, y: at.y }).catch(() => {});
      }
    }
  }
  // A hidden widget may still have an existing Edit Layout outline.
  for (const name of widgetCaptions.keys()) {
    if (placeAgain) return;
    if (!want.has(name)) await updateWidgetCaption(name);
  }
}

// widget.js reports how much room its page really has. If that's < its
// window size, windows get enlarged by that ratio from now on.
// Ignored: growing under 0.1% and shrinking under 2%. Rounding to whole pixels
// can make the measurement wobble, and without the margin the size kept flipping.
function onRoom(name, room, size) {
  if (!room || !size || !(room.width > 0) || !(room.height > 0) || !(size.width > 0) || !(size.height > 0)) return;
  const x = Math.min(3, Math.max(1, size.width / room.width));
  const y = Math.min(3, Math.max(1, size.height / room.height));
  const had = fits.get(name) || { x: 1, y: 1 };
  // Width and height each decide on their own; together, a change in one
  // dragged the other along and the two could keep swapping.
  const keep = (v, was) => v <= was * 1.001 && v >= was * 0.98;
  const fit = { x: keep(x, had.x) ? had.x : x, y: keep(y, had.y) ? had.y : y };
  if (fit.x === had.x && fit.y === had.y) return;
  fits.set(name, fit);
  saveFits();
  return placeWidgets();
}

// What each widget was last sent, for one whose page says hello once it
// listens: sent straight after opening, the first message was lost and the
// widget came up empty (meters before 2.1.12).
const widgetSent = new Map();
function sendWidget(name, data) {
  // Kept to send again to a widget that opens later: without the latency
  // probe's time, which would be old by then.
  const { probe: _probe, ...kept } = data;
  widgetSent.set(name, kept);
  return a2.widgets.send(name, data).catch(() => {});
}
function onWidgetHello(name) {
  if (widgetSent.has(name)) a2.widgets.send(name, widgetSent.get(name)).catch(() => {});
  else send();
}

function send() {
  if (!openNow.size) return;
  const probeRead = probeTake();
  const { skills, buffs } = slots();
  const all = [...skills, ...buffs];
  for (const bar of barList()) {
    if (!openNow.has(bar.id)) continue;
    const look = {
      size: Number(bar.size), direction: growsOf(bar), perLine: Number(bar.perLine), opacity: Number(bar.opacity) / 100,
      numbers: !!bar.numbers, readyGlow: !!bar.readyGlow, glow: !!bar.glow, ring: bar.buffStyle === "ring", show: bar.skillsShow,
      style: bar.style || "square", numberAt: bar.numberAt, timerFill: bar.timerFill, timerPaint: timerPaint(bar), away,
    };
    sendWidget(bar.id, { look, slots: orderedSlots(bar.id, all.filter((slot) => slot.bar === bar.id)), asked: asked.get(bar.id), ...(probeRead != null ? { probe: probeRead } : {}) });
  }
  sendControl();
  sendVitals();
  sendPins();
}

// A pinned buff: its icon, time left and stacks while it is on you; greyed
// while it isn't, if it keeps showing.
function pinData(a, now = Date.now()) {
  let best = null;
  for (const b of live.buffs.values()) {
    if (b.a === a && b.end > now && (!best || best.end < b.end)) best = b;
  }
  const o = mine.buffs[a] || {};
  return {
    kind: "pin", icon: buffIcon(a), name: buffName(a), always: !!o.always, away,
    start: best?.start || 0, end: best?.end || 0, stacks: best ? stacksOf(stackCounts(now), best.raw) : 0,
    asked: asked.get(`${PIN_PREFIX}${a}`),
  };
}
function sendPins() {
  const now = Date.now();
  for (const name of openNow.keys()) {
    const a = pinOf(name);
    if (a != null) sendWidget(name, pinData(a, now));
  }
}

function ccColors(value) {
  return {
    mode: ["solid", "gradient"].includes(value?.mode) ? value.mode : "default",
    start: hexColor(value?.start, "#ff5c5c"),
    end: hexColor(value?.end, "#a32f46"),
  };
}
function ccPaint(kind) {
  const { mode, start, end } = ccColors(prefs.ccColors?.[kind]);
  return { paint: fillPaint(mode, start, end), glow: mode === "default" ? "" : start };
}
function setCcColors(kind, value) {
  if (!CONTROLS.kinds.includes(kind)) return;
  const next = { ...prefs.ccColors };
  if (value) next[kind] = ccColors(value);
  else delete next[kind];
  prefs.ccColors = next;
  save();
  sendControl();
}

// The banner: the crowd control on you now, or nothing.
function sendControl() {
  if (!openNow.has("control")) return;
  const cc = crowdControl();
  const label = (kind) => words.cc?.[kind] || UI.en.cc?.[kind] || kind;
  const icon = (name) => (name && CONTROLS.icons[name]) || "";
  const sample = CONTROLS.cc[100] ? icon(CONTROLS.cc[100][1]) : "";
  sendWidget("control", {
    kind: "control", lang, secs: words.secondsLeft || UI.en.secondsLeft, scale: CC_SCALE[prefs.ccSize] || 1,
    cc: cc && { label: label(cc.kind), icon: icon(cc.icon), start: cc.start, end: cc.end, ...ccPaint(cc.kind) },
    sample: { label: label("stun"), icon: sample, ...ccPaint("stun") },
    asked: asked.get("control"),
  });
}

// The HP bars: the values and your buffs (the ones the game shows, timed).
function sendVitals() {
  if (!openNow.has("vitals")) return;
  const now = Date.now();
  const buffs = [];
  if (prefs.vitalsBuffs) {
    const counts = stackCounts(now);
    const best = new Map();
    for (const b of live.buffs.values()) {
      if (!(b.end > now) || !DATA.buffs?.[b.a] || CONTROLS.cc[b.raw]) continue;
      const had = best.get(b.a);
      if (!had || had.end < b.end) best.set(b.a, b);
    }
    for (const b of [...best.values()].sort((x, y) => x.end - y.end).slice(0, vitalsMax())) {
      buffs.push({ icon: buffIcon(b.a), start: b.start, end: b.end, stacks: stacksOf(counts, b.raw) });
    }
  }
  sendWidget("vitals", {
    kind: "vitals", res: vitals(), buffs,
    look: {
      third: prefs.vitalsThird, heights: vitalsHeights(), numbers: !!prefs.vitalsNumbers, showBuffs: !!prefs.vitalsBuffs,
      buffsDir: vitalsDir(), buffsHeight: vitalsBuffBox(Math.max(120, Math.min(600, Number(prefs.vitalsWidth) || 220))).height,
    },
    words: { hp: words.hp || "HP", mp: words.mp || "MP", fp: words.fp || "FP" },
    asked: asked.get("vitals"),
  });
}
// Resources change often (HP each hit, FP ten times a second in the air):
// the HP bars only, at most every 100 ms.
let vitalsTimer = null;
function vitalsSoon() {
  if (vitalsTimer) return;
  vitalsTimer = setTimeout(() => {
    vitalsTimer = null;
    sendVitals();
  }, 100);
}

// A change: the icons now, and soon again (several records come together).
// The windows are sized again too: at start the class and its skills come
// after the bar opens, and a bar sized for its first 2 or 3 icons wrapped
// the rest until a setting changed (placeWidgets resizes only on a change).
let sendSoon = null;
// ---- Latency probe -------------------------------------------------------
// Only with a development meter, whose events carry when they were sent
// (`meta.sent`): how long from the meter reading a record to this page
// having it, and to the widgets being sent what it changed; a line in the
// meter's log every 15 s. Release meters send no `sent`: nothing runs.
const probe = { on: false, read: [], hop: [], out: [], late: [], oldest: null, from: 0 };
function probeEvent(meta) {
  if (typeof meta?.sent !== "number" || typeof meta.at !== "number") return;
  const now = Date.now();
  if (!probe.on) {
    probe.on = true;
    probe.from = now;
    setInterval(probeReport, 15_000);
  }
  probe.read.push(now - meta.at);
  probe.hop.push(now - meta.sent);
  // Timed to the widgets only if its handler changes something (changed(),
  // in the same task): most records change nothing shown.
  probe.current = meta.at;
  queueMicrotask(() => { probe.current = null; });
}
function probeChanged() {
  if (probe.current != null && (probe.oldest == null || probe.current < probe.oldest)) probe.oldest = probe.current;
}
// The oldest record behind what goes to the widgets now, and that wait.
function probeTake() {
  if (!probe.on || probe.oldest == null) return null;
  const read = probe.oldest;
  probe.oldest = null;
  probe.out.push(Date.now() - read);
  return read;
}
function spread(list) {
  if (!list.length) return "none";
  const s = [...list].sort((a, b) => a - b);
  const q = (f) => s[Math.min(s.length - 1, Math.floor(f * s.length))];
  return `n ${s.length} median ${q(0.5)} p95 ${q(0.95)} max ${s[s.length - 1]} ms`;
}
function probeReport() {
  a2.log?.(`latency: read->page ${spread(probe.read)}; meter send->page ${spread(probe.hop)}; read->sent to widgets ${spread(probe.out)}; cooldown end->alert check ${spread(probe.late)}`);
  probe.late = [];
  probe.read = [];
  probe.hop = [];
  probe.out = [];
}

// What changed goes to the widgets as soon as the records already here are
// read (a burst still goes as one): a message to itself, not a timer. The
// page runs hidden, and a hidden page's timers are held to about once a
// second: a 16 ms wait took 0.5-1 s in play (a Gladiator's fight replayed,
// 2026-12-18), so a 3 s buff showed with 2.4 s left (Hirai).
const sendKick = typeof MessageChannel === "function" ? new MessageChannel() : null;
if (sendKick) sendKick.port1.onmessage = () => {
  sendSoon = null;
  placeWidgets();
};
function changed() {
  probeChanged();
  if (sendSoon) return;
  if (sendKick) {
    sendSoon = true;
    sendKick.port2.postMessage(0);
    return;
  }
  sendSoon = setTimeout(() => {
    sendSoon = null;
    placeWidgets();
  }, 16);
}

// ---- Alerts ------------------------------------------------------------

// The computer's voices (voices.js), set up with the page below: they come
// a moment after it opens (voiceschanged), and the Voice list is filled again
// then. What is waiting to be said is two at most, so names that come
// together are all heard but a burst of them never runs on long after.
let voice = null;
// `en`: the name in English, the built-in voice's clip (kokoro.js).
const say = (text, en) => voice?.say(text, en ? [en] : undefined);
const speak = (text, en) => prefs.voice && say(text, en);
const ding = (sound = prefs.sound) =>
  prefs.sound !== "off" && prefs.volume > 0 && SOUND_ORDER.includes(sound) &&
  typeof playSound === "function" && playSound(sound);
// A name to try a voice on: the first skill shown, or the word "Skills".
const sampleSkill = () => (LISTED[mine.cls] || []).find((s) => mine.skills[s.g]?.show)?.g;
const sample = () => {
  const g = sampleSkill();
  return g ? skillName(g) : words.skills;
};
const sampleEn = () => {
  const g = sampleSkill();
  return g ? SKILLS.get(g)?.n?.en : "Skills";
};

// What has alerted, so each alerts once: "g:<end>", "b:<instance>:<end>".
const alerted = new Map();
// A skill that came ready since the last check alerts, up to this late. The
// check is every 250 ms, but on Linux the web engine slows a window that
// isn't in view (the game focused) to a check every few seconds or more:
// with a 3-second limit the alerts were missed during play, and only Test
// played (#188). Event Timers, which catches up the same way, was heard.
const READY_LATE_MS = 60_000;
let lastAlertCheck = Date.now();
// The alerts are checked every 250 ms, but the page runs hidden and its
// timers are held to about once a second there: a skill's "ready" came up
// to a second late. So they're checked too after a record comes (at most
// every 50 ms; a message to itself, which isn't held) and when a bar
// redraws as a time runs out (widget.js "edge": a shown widget's timers
// keep time).
const alertKick = typeof MessageChannel === "function" ? new MessageChannel() : null;
let alertQueued = false;
if (alertKick) alertKick.port1.onmessage = () => {
  alertQueued = false;
  checkAlerts();
};
function alertSoon() {
  if (!alertKick || alertQueued || Date.now() - lastAlertCheck < 50) return;
  alertQueued = true;
  alertKick.port2.postMessage(0);
}
function checkAlerts() {
  const now = Date.now();
  const since = Math.min(lastAlertCheck, now - 3000);
  const previous = lastAlertCheck;
  lastAlertCheck = now;
  let any = false;
  for (const [g, c] of live.cd) {
    if (c.end > now || c.end <= since - 250 || now - c.end > READY_LATE_MS) continue;
    if (probe.on && c.end > previous) probe.late.push(now - c.end);
    const key = `g:${g}:${c.end}`;
    if (alerted.has(key)) continue;
    alerted.set(key, c.end + READY_LATE_MS);
    any = true;
    const o = mine.skills[g];
    if (o?.show === false) continue;
    if (o?.sound) ding(o.sound === true ? undefined : o.sound);
    if (o?.voice) speak(skillName(g), SKILLS.get(g)?.n?.en);
  }
  const lead = prefs.lead * 1000;
  for (const [instance, b] of live.buffs) {
    if (b.end <= now) {
      if (now - b.end > 60_000) live.buffs.delete(instance);
      continue;
    }
    if (b.end - now > lead || b.end - b.start <= lead) continue;
    const key = `b:${instance}:${b.end}`;
    if (alerted.has(key)) continue;
    alerted.set(key, b.end);
    const o = mine.buffs[b.a];
    if (o?.show === false && !(buffOnSkill(b, o) && skillShown(b.skill, mine.skills[b.skill]))) continue;
    if (o?.sound) ding(o.sound === true ? undefined : o.sound);
    if (o?.voice) speak(buffName(b.a), DATA.buffNames?.[DATA.buffs?.[b.a]?.t]?.en);
  }
  for (const [key, until] of alerted) {
    if (now > until) alerted.delete(key);
  }
  checkAway();
  // Icons that just ran out go (or turn ready).
  if (any) changed();
}
setInterval(checkAlerts, 250);
// Back in view or focused: a check at once, not at the slowed timer's next.
if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkAlerts(); });
}
if (typeof window !== "undefined" && typeof window.addEventListener === "function") window.addEventListener("focus", checkAlerts);

// ---- The page ----------------------------------------------------------

// The settings for every bar and character. A bar's own look is on the Bars
// tab (barEls).
const els = {
  show: $(".show"), lock: $(".lock"), autoAdd: $(".autoAdd"), barOnly: $(".barOnly"), ownBuffs: $(".ownBuffs"),
  sound: $(".sound"), voice: $(".voice"), lead: $(".lead"),
  combatOnly: $(".combatOnly"), combatAfter: $(".combatAfter"),
  volume: $(".volume"), voiceName: $(".voiceName"),
  voiceType: $(".voiceType"), voiceRate: $(".voiceRate"),
  skillBar: $(".skillBar"), buffBar: $(".buffBar"),
  ccShow: $(".ccShow"), ccSize: $(".ccSize"),
  vitals: $(".vitals"), vitalsWidth: $(".vitalsWidth"), vitalsThird: $(".vitalsThird"),
  vitalsHpHeight: $(".vitalsHpHeight"), vitalsMpHeight: $(".vitalsMpHeight"), vitalsFpHeight: $(".vitalsFpHeight"),
  vitalsNumbers: $(".vitalsNumbers"), vitalsBuffs: $(".vitalsBuffs"),
  vitalsBuffsDir: $(".vitalsBuffsDir"), vitalsBuffsMax: $(".vitalsBuffsMax"),
};
// The bar picked on the Bars tab, and its look's controls (data-bl).
let barPicked = null;
const barEls = Object.fromEntries([...document.querySelectorAll("[data-bl]")].map((el) => [el.dataset.bl, el]));
let tab = "skills";
let openRow = null;

function soundOptions(offText) {
  const names = SOUND_NAMES[lang] || SOUND_NAMES.en;
  return [...SOUND_ORDER, "off"].map((value) => Object.assign(document.createElement("option"), {
    value, textContent: value === "off" ? offText : names[value],
  }));
}

function translate() {
  for (const el of document.querySelectorAll("[data-t]")) {
    const text = words[el.dataset.t];
    if (text) el.textContent = text;
  }
  for (const el of document.querySelectorAll("[data-taria]")) el.setAttribute("aria-label", words[el.dataset.taria]);
  for (const el of document.querySelectorAll("[data-tp]")) el.placeholder = words[el.dataset.tp] || el.placeholder;
  for (const el of document.querySelectorAll("[data-ttitle]")) el.title = words[el.dataset.ttitle] || el.title;
  els.sound.replaceChildren(...soundOptions(words.none));
  els.sound.value = prefs.sound;
  fillVoices();
}

// The voices (voices.js): Default first, then the meter's language's, then
// the rest, each by name, only those of the type picked. A saved voice not
// listed (uninstalled, or not loaded yet) keeps its place, so the choice
// isn't lost.
function fillVoices() {
  if (!voice || !els.voiceName) return;
  const opt = (value, text) => Object.assign(document.createElement("option"), { value: String(value), textContent: text });
  els.voiceType.replaceChildren(...VOICE_TYPES.map((t) => opt(t, words.voiceTypes[t])));
  els.voiceType.value = VOICE_TYPES.includes(prefs.voiceType) ? prefs.voiceType : "any";
  els.voiceRate.replaceChildren(...VOICE_RATES.map((r) => opt(r, `${r.toLocaleString(lang)}×`)));
  els.voiceRate.value = String(VOICE_RATES.includes(Number(prefs.voiceRate)) ? Number(prefs.voiceRate) : 1);
  voice.fill(els.voiceName, words.voiceDefault);
}

const seconds = (ms) => {
  const s = ms / 1000;
  return s >= 100 ? `${Math.round(s)} s` : `${s.toFixed(1).replace(/\.0$/, "")} s`;
};

const img = (icon) => {
  const i = document.createElement("img");
  i.className = "ico";
  i.alt = "";
  // From icons.js: on Linux a file path set from a script shows nothing.
  const url = icon && window.COOLDOWN_ICONS?.[icon];
  if (url) i.src = url;
  return i;
};

// A check box with its words, for a row's options.
function check(text, on, change) {
  const label = document.createElement("label");
  label.className = "opt";
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = !!on;
  box.addEventListener("change", () => change(box.checked));
  label.append(box, " ", text);
  return label;
}

function soundChoice(text, sound, change) {
  const row = document.createElement("div");
  row.className = "opt soundChoice";
  const label = document.createElement("label");
  const select = document.createElement("select");
  select.setAttribute("aria-label", text);
  select.append(
    Object.assign(document.createElement("option"), { value: "default", textContent: words.soundDefault }),
    ...soundOptions(words.soundOff),
  );
  select.value = sound === true ? "default" : SOUND_ORDER.includes(sound) ? sound : "off";

  const test = document.createElement("button");
  test.type = "button";
  test.className = "btn";
  test.textContent = words.test;
  test.disabled = select.value === "off";
  test.addEventListener("click", () => ding(select.value === "default" ? undefined : select.value));
  select.addEventListener("change", () => {
    const value = select.value;
    test.disabled = value === "off";
    change(value === "default" ? true : value === "off" ? false : value);
  });
  label.append(text, " ", select);
  row.append(label, test);
  return row;
}

// One skill or buff: its icon, name and time, a show switch; a click opens its
// options under it.
function row({ id, icon, name, nameTitle, time, timeTitle, shown, onShow, options }) {
  const li = document.createElement("li");
  li.className = "item";
  if (openRow === id) li.classList.add("isOpen");
  const head = document.createElement("div");
  head.className = "head";
  const label = document.createElement("span");
  label.className = "name";
  label.textContent = name;
  label.title = nameTitle || name;
  const t = document.createElement("span");
  t.className = "time";
  t.textContent = time || "";
  if (timeTitle) t.title = timeTitle;
  const sw = document.createElement("input");
  sw.type = "checkbox";
  sw.className = "toggle";
  sw.checked = !!shown;
  sw.setAttribute("aria-label", words.optShow);
  sw.addEventListener("click", (e) => e.stopPropagation());
  sw.addEventListener("change", () => onShow(sw.checked));
  head.append(img(icon), label, t, sw);
  head.addEventListener("click", () => {
    openRow = openRow === id ? null : id;
    for (const other of document.querySelectorAll(".item.isOpen")) if (other !== li) other.classList.remove("isOpen");
    li.classList.toggle("isOpen", openRow === id);
  });
  const opts = document.createElement("div");
  opts.className = "opts";
  opts.append(...options);
  li.append(head, opts);
  return li;
}

const barOptions = (select, value) => {
  select.replaceChildren(...barList().map((b) => Object.assign(document.createElement("option"), { value: b.id, textContent: barName(b) })));
  select.value = value;
};
// The "On bar" option of a skill or buff, with more than one bar.
function barChoice(value, change) {
  const label = document.createElement("label");
  label.className = "opt";
  label.hidden = barList().length < 2;
  const select = document.createElement("select");
  select.className = "barChoice";
  barOptions(select, value);
  select.addEventListener("change", () => change(select.value));
  label.append(words.optBar, " ", select);
  return label;
}

function renderSkills() {
  const list = $(".skillList");
  const cls = mine.cls;
  $(".cls").textContent = cls ? words.classes[cls] || "" : words.noClass;
  const filter = $(".skillFilter").value.trim().toLowerCase();
  const skills = (LISTED[cls] || []).filter((s) => !filter || skillName(s.g).toLowerCase().includes(filter));
  list.replaceChildren(
    ...skills.map((s) => {
      const g = s.g;
      const o = mine.skills[g] || {};
      const measured = mine.learned[g] && usable(g, mine.learned[g]);
      const ch = live.charges.get(g);
      const set = (key, value) => {
        if (key === "show" && value && mine.skills[g]?.show === false) {
          // Consume a ready alert that the polling loop has not seen yet.
          const end = live.cd.get(g)?.end;
          const now = Date.now();
          if (end <= now && now - end <= READY_LATE_MS) alerted.set(`g:${g}:${end}`, end + READY_LATE_MS);
        }
        mine.skills[g] = { ...(mine.skills[g] || {}), [key]: value };
        saveMine();
        syncPreset();
        if (key === "show" || key === "bar") placeWidgets();
        else changed();
      };
      return row({
        // A passive's proc beside the active skill of its name (Blood
        // Absorption's 60 s heal by its 40 s skill) read as one skill twice.
        id: `s${g}`, icon: s.icon, name: s.proc ? `${skillName(g)} (${words.passive || "Passive"})` : skillName(g),
        time: ch ? `${ch.max} × ≈ ${seconds(ch.per)}` : `${measured || hasCdr() || s.proc ? "" : "≈ "}${seconds(cooldownOf(g))}`,
        timeTitle: s.proc ? words.proc : ch ? words.base : measured ? words.learned : hasCdr() ? words.sheet : words.base,
        shown: o.show, onShow: (on) => set("show", on),
        options: [
          barChoice(skillBarId(o), (v) => set("bar", v)),
          check(words.optAlways, o.always, (v) => set("always", v)),
          soundChoice(words.optSound, o.sound, (v) => set("sound", v)),
          check(words.optVoice, o.voice, (v) => set("voice", v)),
        ],
      });
    }),
  );
  $(".skillEmpty").hidden = !!skills.length || !!filter;
  // The class's presets (it may just have become known).
  renderPresets();
}

function renderBuffs() {
  const list = $(".buffList");
  const filter = $(".buffFilter").value.trim().toLowerCase();
  // The buffs you've had, latest first, then your class's own not had yet
  // (and any ticked before they came), by name.
  const had = Object.keys(mine.buffs).map(Number).filter((a) => mine.buffs[a].seen);
  const rest = [...new Set([...Object.keys(mine.buffs).map(Number), ...classBuffs(mine.cls)])].filter((a) => !mine.buffs[a]?.seen);
  const ids = [
    ...had.sort((x, y) => mine.buffs[y].seen - mine.buffs[x].seen),
    ...rest.sort((x, y) => buffName(x).localeCompare(buffName(y))),
  ]
    .filter((a) => DATA.buffs?.[a])
    .filter((a) => !filter || buffName(a).toLowerCase().includes(filter));
  const shared = sameNames(ids);
  const pins = pinnedBuffs();
  list.replaceChildren(
    ...ids.map((a) => {
      const o = mine.buffs[a] || {};
      const skill = o.skill || SELF_SKILL.get(a);
      const set = (key, value) => {
        // A class buff not had yet gets its row on its first change.
        const was = mine.buffs[a] || { show: false, added: Date.now(), ...(SELF_SKILL.has(a) ? { skill: SELF_SKILL.get(a) } : {}) };
        mine.buffs[a] = { ...was, [key]: value };
        saveMine();
        syncPreset();
        if (key === "show" || key === "bar" || key === "pin") placeWidgets();
        else changed();
        if (key === "pin") renderBuffs();
      };
      // A pin while there is room for its widget (pinRoom).
      const pin = check(words.optBuffPin || UI.en.optBuffPin, o.pin, (v) => set("pin", v));
      if (!o.pin && pins.length >= pinRoom()) {
        pin.querySelector("input").disabled = true;
        pin.title = words.pinFull || UI.en.pinFull;
      }
      return row({
        id: `b${a}`, icon: buffIcon(a), name: buffName(a), time: buffNote(a, shared),
        nameTitle: `${buffName(a)} (#${a})`, timeTitle: `${skill ? `${skillName(skill)} · ` : ""}#${a}`,
        shown: o.show, onShow: (on) => set("show", on),
        options: [
          barChoice(buffBarId(o), (v) => set("bar", v)),
          pin,
          check(words.optBuffAlways, o.always, (v) => set("always", v)),
          soundChoice(words.optBuffSound, o.sound, (v) => set("sound", v)),
          check(words.optBuffVoice, o.voice, (v) => set("voice", v)),
        ],
      });
    }),
  );
  $(".buffEmpty").hidden = !!ids.length || !!filter;
}

// The delay and the note about locking only with Hide outside combat on.
const showCombatAfter = () => {
  $(".combatAfterRow").hidden = !prefs.combatOnly;
  $("#combatLockNote").hidden = !prefs.combatOnly;
};
function renderAll() {
  translate();
  showCombatAfter();
  renderBars();
  for (const [key, el] of Object.entries(els)) {
    if (key === "lock" || !el || !(key in prefs)) continue;
    if (el.type === "checkbox") el.checked = !!prefs[key];
    else el.value = String(key in VITAL_HEIGHTS ? validVitalHeight(key, prefs[key]) : prefs[key] ?? "");
  }
  renderKinds();
  renderBarOrder();
  renderPresets();
  renderSkills();
  renderBuffs();
  placeWidgets();
}

// ---- Bars ------------------------------------------------------------------

const curBar = () => barById(barPicked) || barList()[0];
// The Bars tab: the bar picked, its look, and the bars new skills and buffs go on.
function renderBars() {
  const bar = curBar();
  barPicked = bar.id;
  barOptions($(".barSel"), bar.id);
  barOptions(els.skillBar, skillBarId(null));
  barOptions(els.buffBar, buffBarId(null));
  $(".removeBar").disabled = barList().length < 2;
  $(".addBar").disabled = barList().length >= MAX_BARS || barList().length + 2 + pinnedBuffs().length >= MAX_WIDGETS;
  for (const [key, el] of Object.entries(barEls)) {
    const v = el.type === "color" ? timerColor(bar, key) : bar[key] ?? BAR_LOOK[key] ?? "";
    if (el.type === "checkbox") el.checked = !!v;
    else el.value = String(v);
  }
  barEls.name.placeholder = barName({ ...bar, name: "" });
  // What applies to the bar's style only.
  for (const el of document.querySelectorAll("[data-for]")) {
    el.hidden = !el.dataset.for.split(" ").includes(bar.style || "square");
  }
  renderTimerPaint(bar);
  renderBarOrder();
}
function renderTimerPaint(bar) {
  const paint = timerPaint(bar);
  barEls.timerColorStart.disabled = !paint;
  barEls.timerColorEnd.disabled = bar.timerColorMode !== "gradient";
  $(".timerColorPreview").style.background = paint;
}
$(".timerColorReset").addEventListener("click", () => {
  const bar = curBar();
  for (const key of timerColorKeys) delete bar[key];
  save();
  renderBars();
  send();
});
for (const [key, el] of Object.entries(barEls)) {
  const update = () => {
    const bar = curBar();
    let v = el.type === "checkbox" ? el.checked : el.value;
    if (key === "perLine") v = Math.max(1, Math.min(20, Math.round(Number(v)) || BAR_LOOK.perLine));
    if (key === "timerWidth") v = Math.max(120, Math.min(600, Math.round(Number(v)) || BAR_LOOK.timerWidth));
    if (key === "opacity") v = Number(v);
    if (key === "name") v = String(v).slice(0, 24);
    if (el.type === "color" && bar[key] === v) return;
    bar[key] = v;
    if (el.type === "number") el.value = v;
    save();
    if (key === "name") {
      placeWidgets();
      barOptions($(".barSel"), bar.id);
      barOptions(els.skillBar, skillBarId(null));
      barOptions(els.buffBar, buffBarId(null));
      renderSkills();
      renderBuffs();
      return;
    }
    if (key === "style") renderBars();
    if (key === "direction") renderBarOrder();
    if (timerColorKeys.includes(key)) renderTimerPaint(bar);
    if (["size", "direction", "perLine", "style", "timerWidth", "numberAt", "targetDebuffs"].includes(key)) return placeWidgets();
    else send();
  };
  el.addEventListener(el.type === "range" || el.type === "text" || el.type === "color" ? "input" : "change", update);
  if (el.type === "color") el.addEventListener("change", update);
}
$(".barSel").addEventListener("change", (e) => {
  barPicked = e.target.value;
  renderBars();
});
// A new bar: the look of the one picked, on a widget of its own.
$(".addBar").addEventListener("click", () => {
  if (barList().length >= MAX_BARS || barList().length + 2 + pinnedBuffs().length >= MAX_WIDGETS) return;
  let n = 2;
  while (barById(`bar-${n}`)) n++;
  const from = curBar();
  const bar = { ...BAR_LOOK, ...from, id: `bar-${n}`, name: "" };
  prefs.bars = [...barList(), bar];
  barPicked = bar.id;
  save();
  renderBars();
  renderSkills();
  renderBuffs();
  // The id can already have saved assignments if this bar was removed before.
  return placeWidgets();
});
// Its skills and buffs go back on the bar new ones go on (the first, if it
// was that one).
$(".removeBar").addEventListener("click", () => {
  if (barList().length < 2) return;
  const gone = curBar().id;
  prefs.bars = barList().filter((b) => b.id !== gone);
  if (prefs.skillBar === gone) prefs.skillBar = prefs.bars[0].id;
  if (prefs.buffBar === gone) prefs.buffBar = prefs.bars[0].id;
  barPicked = prefs.bars[0].id;
  save();
  renderBars();
  renderSkills();
  renderBuffs();
  placeWidgets();
  forgetGoneBars();
});

// ---- Manual bar order ---------------------------------------------------------

const orderEditor = $(".barOrder");
const orderList = $(".barOrderList");
const orderStatus = $(".barOrderStatus");
let reorder = null;

function renderBarOrder(focusKey) {
  stopReorder();
  if (tab !== "look" || !orderEditor.open) return;
  const bar = curBar().id;
  const entries = directionalOrder(bar, assignedSlots(bar));
  $(".barOrderReset").disabled = !mine.barOrder?.[bar]?.length;
  $(".barOrderEmpty").hidden = entries.length > 0;
  orderList.replaceChildren(...entries.map(({ key, name, icon }) => {
    const item = document.createElement("li");
    item.dataset.key = key;
    const label = document.createElement("span");
    label.className = "barOrderName";
    label.textContent = label.title = name;
    const handle = document.createElement("button");
    handle.type = "button";
    handle.className = "barOrderHandle";
    handle.setAttribute("aria-label", words.orderMove + ": " + name);
    handle.setAttribute("aria-describedby", "barOrderHelp");
    handle.setAttribute("aria-pressed", "false");
    handle.disabled = entries.length < 2;
    item.append(img(icon), label, handle);
    if (key === focusKey) requestAnimationFrame(() => handle.focus());
    return item;
  }));
}

function startReorder(handle, pointer) {
  stopReorder();
  const item = handle.closest("li");
  const items = [...orderList.children];
  const from = items.indexOf(item);
  reorder = {
    handle, item, items, from, to: from, owner: mine, bar: curBar().id,
    pointer: pointer?.pointerId, x: pointer?.clientX, y: pointer?.clientY,
  };
  if (pointer) handle.setPointerCapture(pointer.pointerId);
  else showInsertion(from);
}

function showInsertion(to) {
  reorder.marker?.removeAttribute("data-insert");
  reorder.marker = null;
  reorder.to = to;
  reorder.item.classList.add("isMoving");
  reorder.handle.setAttribute("aria-pressed", "true");
  if (to == null) return;
  const remaining = reorder.items.filter((item) => item !== reorder.item);
  const before = remaining[to];
  reorder.marker = before || remaining.at(-1);
  reorder.marker.dataset.insert = before ? "before" : "after";
  const name = reorder.item.querySelector(".barOrderName").textContent;
  orderStatus.textContent = name + " (" + (to + 1) + "/" + reorder.items.length + ")";
}

function stopReorder(commit = false) {
  if (!reorder) return;
  const { handle, item, items, pointer, marker, owner, bar, from, to } = reorder;
  reorder = null;
  if (pointer != null && handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
  item.classList.remove("isMoving");
  marker?.removeAttribute("data-insert");
  handle.setAttribute("aria-pressed", "false");
  if (!commit || to == null || from === to || owner !== mine || bar !== curBar().id) {
    orderStatus.textContent = "";
    return;
  }
  const keys = items.map((entry) => entry.dataset.key);
  if (directionalOrder(bar, assignedSlots(bar)).map(({ key }) => key).join(",") !== keys.join(",")) {
    renderBarOrder(item.dataset.key);
    return;
  }
  const [key] = keys.splice(from, 1);
  keys.splice(to, 0, key);
  const saved = Array.isArray(mine.barOrder?.[bar]) ? mine.barOrder[bar] : [];
  setBarOrder(bar, [...directionalOrder(bar, keys), ...saved.filter((entry) => !keys.includes(entry))]);
  renderBarOrder(key);
}

function pointerInsertion(event) {
  const bounds = orderList.getBoundingClientRect();
  if (event.clientY < 0 || event.clientY >= window.innerHeight || event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) return null;
  const remaining = reorder.items.filter((item) => item !== reorder.item);
  const before = remaining.findIndex((item) => {
    const { top, height } = item.getBoundingClientRect();
    return event.clientY < top + height / 2;
  });
  return before < 0 ? remaining.length : before;
}

orderEditor.addEventListener("toggle", () => renderBarOrder());
$(".barOrderReset").addEventListener("click", () => {
  setBarOrder(curBar().id, null);
  renderBarOrder();
  orderEditor.querySelector("summary").focus();
});
orderList.addEventListener("pointerdown", (event) => {
  const handle = event.target.closest(".barOrderHandle");
  if (event.button === 0 && event.isPrimary && handle && !handle.disabled) startReorder(handle, event);
});
orderList.addEventListener("pointermove", (event) => {
  if (reorder?.pointer !== event.pointerId) return;
  if (!reorder.item.classList.contains("isMoving") &&
      Math.hypot(event.clientX - reorder.x, event.clientY - reorder.y) < 5) return;
  if (event.clientY < 28) window.scrollBy(0, -14);
  else if (event.clientY > window.innerHeight - 28) window.scrollBy(0, 14);
  showInsertion(pointerInsertion(event));
});
orderList.addEventListener("pointerup", (event) => {
  if (reorder?.pointer !== event.pointerId) return;
  if (reorder.item.classList.contains("isMoving")) showInsertion(pointerInsertion(event));
  stopReorder(true);
});
for (const type of ["pointercancel", "lostpointercapture"]) {
  orderList.addEventListener(type, (event) => {
    if (reorder?.pointer === event.pointerId) stopReorder();
  });
}
orderList.addEventListener("click", (event) => {
  const handle = event.target.closest(".barOrderHandle");
  if (event.detail !== 0 || !handle || handle.disabled) return;
  if (reorder?.handle === handle) stopReorder(true);
  else startReorder(handle);
});
orderList.addEventListener("keydown", (event) => {
  if (!reorder || reorder.pointer != null || event.target !== reorder.handle) return;
  const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
  if (!step) return;
  event.preventDefault();
  showInsertion(Math.max(0, Math.min(reorder.items.length - 1, reorder.to + step)));
  reorder.marker?.scrollIntoView({ block: "nearest" });
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !reorder) return;
  event.preventDefault();
  stopReorder();
});
orderList.addEventListener("focusout", (event) => {
  if (reorder && reorder.pointer == null && event.target === reorder.handle) stopReorder();
});
window.addEventListener("blur", () => stopReorder());

// ---- Presets (the page) --------------------------------------------------------

function renderPresets() {
  const set = presets[mine.cls];
  const sel = $(".presetSel");
  const opt = (value, text) => Object.assign(document.createElement("option"), { value, textContent: text });
  sel.replaceChildren(opt("", words.presetNone), ...(set?.list || []).map((p) => opt(p.id, p.name)));
  sel.value = activePreset()?.id || "";
  sel.disabled = !mine.cls;
  $(".presetSave").disabled = !mine.cls;
  $(".presetDelete").disabled = !activePreset();
  $(".presetNext").disabled = !(set?.list?.length);
}
// One picked: the setup it keeps, for every character of the class.
function usePreset(id) {
  const set = (presets[mine.cls] ||= { active: null, list: [] });
  set.active = set.list.some((p) => p.id === id) ? id : null;
  if (!set.active) delete mine.preset;
  savePresets();
  const p = activePreset();
  if (p) applyPreset(p);
  else saveMine();
  renderBarOrder();
  renderPresets();
  renderSkills();
  renderBuffs();
  placeWidgets();
}
// Next preset (the button, and its hotkey): the next of the class's, round.
function nextPreset() {
  const list = presets[mine.cls]?.list || [];
  if (!list.length) return;
  const at = list.findIndex((p) => p.id === activePreset()?.id);
  usePreset(list[(at + 1) % list.length].id);
}
$(".presetSel").addEventListener("change", (e) => usePreset(e.target.value));
$(".presetNext").addEventListener("click", nextPreset);
$(".presetSave").addEventListener("click", () => {
  if (!mine.cls) return;
  const set = (presets[mine.cls] ||= { active: null, list: [] });
  const input = $(".presetName");
  const name = input.value.trim().slice(0, 32) || (words.presetDefault || "Preset {n}").replace("{n}", String(set.list.length + 1));
  const p = { id: `p${Date.now().toString(36)}`, name, ...snapshot() };
  set.list.push(p);
  input.value = "";
  usePreset(p.id);
});
$(".presetDelete").addEventListener("click", () => {
  const set = presets[mine.cls];
  const p = activePreset();
  if (!set || !p) return;
  set.list = set.list.filter((x) => x.id !== p.id);
  usePreset("");
});

// ---- On you (the page) ---------------------------------------------------------

// The crowd control kinds, each a check box: those ticked show.
function renderKinds() {
  const box = $(".ccKinds");
  box.replaceChildren(...CONTROLS.kinds.map((kind) => check(words.cc?.[kind] || kind, !(prefs.ccOff || []).includes(kind), (on) => {
    const off = new Set(prefs.ccOff || []);
    if (on) off.delete(kind);
    else off.add(kind);
    prefs.ccOff = [...off];
    save();
    send();
  })));
  const selected = ccColorEffect.value;
  ccColorEffect.replaceChildren(...CONTROLS.kinds.map((kind) =>
    Object.assign(document.createElement("option"), { value: kind, textContent: words.cc?.[kind] || kind })));
  if (CONTROLS.kinds.includes(selected)) ccColorEffect.value = selected;
  renderCcColors();
}

const ccColorEffect = $(".ccColorEffect");
const ccColorMode = $(".ccColorMode");
const ccColorStart = $(".ccColorStart");
const ccColorEnd = $(".ccColorEnd");
function renderCcColors() {
  const kind = ccColorEffect.value;
  const { mode, start, end } = ccColors(prefs.ccColors?.[kind]);
  ccColorMode.value = mode;
  ccColorStart.value = start;
  ccColorEnd.value = end;
  ccColorStart.disabled = mode === "default";
  ccColorEnd.disabled = mode !== "gradient";
  $(".ccColorPreview").style.background = ccPaint(kind).paint;
}
function updateCcColors() {
  const kind = ccColorEffect.value;
  const next = ccColors({ mode: ccColorMode.value, start: ccColorStart.value, end: ccColorEnd.value });
  const current = ccColors(prefs.ccColors?.[kind]);
  if (next.mode === current.mode && next.start === current.start && next.end === current.end) return;
  setCcColors(kind, next);
  renderCcColors();
}
ccColorEffect.addEventListener("change", renderCcColors);
ccColorMode.addEventListener("change", updateCcColors);
for (const input of [ccColorStart, ccColorEnd]) {
  input.addEventListener("input", updateCcColors);
  input.addEventListener("change", updateCcColors);
}
$(".ccColorReset").addEventListener("click", () => {
  setCcColors(ccColorEffect.value, null);
  renderCcColors();
});

for (const b of document.querySelectorAll(".tab")) {
  b.addEventListener("click", () => {
    tab = b.dataset.tab;
    for (const x of document.querySelectorAll(".tab")) x.classList.toggle("isActive", x === b);
    for (const p of document.querySelectorAll(".pane")) p.hidden = p.dataset.pane !== tab;
    renderBarOrder();
    if (tab === "buffs") renderBuffs();
  });
}
$(".skillFilter").addEventListener("input", renderSkills);
$(".buffFilter").addEventListener("input", renderBuffs);

for (const [key, el] of Object.entries(els)) {
  if (key === "lock" || !el) continue;
  el.addEventListener(el.type === "range" ? "input" : "change", () => {
    let v = el.type === "checkbox" ? el.checked : el.value;
    if (key === "perLine") v = Math.max(1, Math.min(20, Math.round(Number(v)) || DEFAULTS.perLine));
    if (key === "lead") v = Math.max(1, Math.min(30, Math.round(Number(v)) || DEFAULTS.lead));
    if (key === "combatAfter") v = Math.max(3, Math.min(120, Math.round(Number(v)) || DEFAULTS.combatAfter));
    if (key === "vitalsWidth") v = Math.max(120, Math.min(600, Math.round(Number(v)) || DEFAULTS.vitalsWidth));
    if (key in VITAL_HEIGHTS) v = validVitalHeight(key, v);
    if (key === "vitalsBuffsMax") v = Math.max(1, Math.min(30, Math.round(Number(v)) || DEFAULTS.vitalsBuffsMax));
    if (key === "volume" || key === "voiceRate") v = Number(v);
    prefs[key] = v;
    if (el.type === "number") el.value = v;
    save();
    if (key in VITAL_HEIGHTS || ["show", "barOnly", "skillBar", "buffBar", "ccShow", "ccSize", "vitals", "vitalsWidth", "vitalsThird", "vitalsBuffs", "vitalsBuffsDir", "vitalsBuffsMax"].includes(key)) placeWidgets();
    else if (["ownBuffs", "vitalsNumbers"].includes(key)) send();
    if (key === "volume") setSoundVolume(v);
    // A voice of the other type gives way to the first of this one.
    if (key === "voiceType") {
      if (voice && !voice.savedFits()) {
        prefs.voiceName = "";
        save();
      }
      fillVoices();
    }
    // A voice or speed picked is heard at once.
    if (key === "voiceName" || key === "voiceRate") say(sample(), sampleEn());
    if (key === "combatOnly" || key === "combatAfter") {
      showCombatAfter();
      checkAway();
    }
  });
}
$(".vitalsHeightReset").addEventListener("click", () => {
  for (const [key, value] of Object.entries(VITAL_HEIGHTS)) {
    prefs[key] = value;
    els[key].value = value;
  }
  save();
  placeWidgets();
});
els.lock.addEventListener("change", () => a2.widgets.lock(els.lock.checked).catch(() => {}));
$(".test").addEventListener("click", (e) => {
  e.preventDefault();
  ding();
  speak(sample(), sampleEn());
});
// The volume, heard where the slider is let go.
els.volume.addEventListener("change", () => {
  ding();
  speak(sample(), sampleEn());
});
$(".testVoice").addEventListener("click", (e) => {
  e.preventDefault();
  voice?.stop();
  say(sample(), sampleEn());
});
voice = makeVoices({ lang: () => lang, prefs: () => prefs, onChange: () => fillVoices() });
fillVoices();

// ---- The meter -------------------------------------------------------------

const atOf = (meta) => {
  probeEvent(meta);
  alertSoon();
  return meta && typeof meta.at === "number" ? meta.at : Date.now();
};

a2.on("decoded:skill-used", (d, meta) => {
  const at = atOf(meta);
  if (freshUse(Number(d.skill), at)) onSkill(d, at);
});
// A held skill's release (a Cleric's Bolt: 1E 38, never an 01 38) is its use.
a2.on("decoded:skill-released", (d, meta) => {
  const at = atOf(meta);
  if (freshUse(Number(d.skill), at)) onSkill(d, at);
});
a2.on("decoded:skill-cast", (d, meta) => onCast(d, atOf(meta)));
a2.on("decoded:cooldowns", (d, meta) => onCooldowns(d, atOf(meta)));
a2.on("decoded:buff-added", (d, meta) => onBuffAdded(d, atOf(meta)));
a2.on("decoded:buff-changed", (d, meta) => onBuffChanged(d, atOf(meta)));
a2.on("decoded:buff-removed", (d, meta) => onBuffRemoved(d, atOf(meta)));
a2.on("decoded:debuff-added", (d, meta) => onDebuffAdded(d, atOf(meta)));
a2.on("decoded:debuff-changed", (d, meta) => onDebuffChanged(d, atOf(meta)));
a2.on("target", (t) => onTarget(t));
a2.on("combatEvent", (e, meta) => onCombatEvent(e?.kind, atOf(meta)));
a2.on("skillCharges", (e, meta) => onGameCharges(e?.skill, Number(e?.charges), Number(e?.nextMs) || 0, Number(e?.at) || atOf(meta)));
a2.on("decoded:resources", (d) => onResources(d));
a2.on("hp", (d) => onHp(d?.hp, d?.max));
a2.on("character", (c) => loadCharacter(c));
a2.on("game", (d) => {
  const open = !!(d && d.running);
  if (open === gameOpen) return;
  gameOpen = open;
  placeWidgets();
});
a2.on("language", (code) => {
  lang = UI[code] ? code : UI[String(code).split("-")[0]] ? String(code).split("-")[0] : "en";
  words = UI[lang];
  placeWidgets();
  translate();
  renderBars();
  renderKinds();
  renderPresets();
  renderSkills();
  renderBuffs();
});
a2.on("locked", (on) => {
  els.lock.checked = !!on;
});
// The Next preset key the player set in Settings → Keybinds (manifest
// "hotkeys", meter 2.1.10 on; older meters never send it).
a2.on("hotkey", (d) => {
  if (d && d.id === "next-preset") nextPreset();
});
a2.on("widget-message", ({ name, data }) => {
  if (data && data.room) onRoom(name, data.room, data.asked);
  if (data && data.open) a2.window?.show?.();
  if (data && data.edge) checkAlerts();
  // A widget's page has loaded: send it what it shows (widget.js; "ready"
  // from widgets of 0.3.2 and before).
  if (data && (data.hello || data.ready)) onWidgetHello(name);
});

(async () => {
  const stored = await a2.storage.get("prefs").catch(() => null);
  if (stored && typeof stored === "object") prefs = { ...DEFAULTS, ...stored };
  if (!Array.isArray(prefs.bars) || !prefs.bars.length) {
    prefs = migratePrefs(prefs);
    save();
  }
  forgetGoneBars();
  const savedPresets = await a2.storage.get("presets").catch(() => null);
  if (savedPresets && typeof savedPresets === "object") presets = savedPresets;
  useSavedFits(await a2.storage.get("fits").catch(() => null));
  setSoundVolume(prefs.volume);
  const before = await a2.storage.get(charStoreKey("?")).catch(() => null);
  // Only while no character has come yet: the meter can name one before this
  // read returns, and its own setup stands then.
  if (before && typeof before === "object" && charKey === "?") mine = fresh({ ...mine, ...before });
  followPreset();
  els.lock.checked = await a2.widgets.locked().catch(() => false);
  renderAll();
  a2.ready();
})();
