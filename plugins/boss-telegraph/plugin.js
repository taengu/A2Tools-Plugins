// Boss Callouts (once Enhanced Boss Telegraph): a boss's lines and mechanics spoken and shown in big text.
// The rules are in logic.js; this page holds the settings, the voice and the
// widget. Nothing leaves the computer: no network, only the meter's storage.
const $ = (s) => document.querySelector(s);
const DATA = window.BOSS_CALLOUTS || { langs: ["en"], texts: [], groups: {}, bosses: {}, calls: [] };
const MECHANICS = Array.isArray(window.BOSS_MECHANICS?.entries) ? window.BOSS_MECHANICS : { entries: [], dungeons: {} };
const activation = BossActivation.create(MECHANICS);
const LUDRA_HARD_MAP = 600083;
const LUDRA_HARD_NPC = 2300290;

// Settings metadata only. Layer membership never selects a guide or binds an entity.
const NIGHTMARE_LAYERS = [
  { title: "nightmareII", bosses: ["sealed-sura", "kaisinel-s-illusion", "enraged-reda"] },
  { title: "nightmareIII", bosses: ["oathbreaker-gartua"] },
];
const nightmareLayer = new Map(NIGHTMARE_LAYERS.flatMap((layer, index) => layer.bosses.map(key => [key, index])));

// Completed outcomes replace only the neutral fallback in instruction mode.
const outcomes = new Map([
  ["use:1600400:sealed-sura", translations("suraRecovery")],
]);
function translations(key) {
  return Object.fromEntries(Object.entries(UI).map(([locale, labels]) => [locale, labels[key]]));
}
const outcomeOf = call => !call.uncertain && outcomes.get(call.k);

const DEFAULTS = {
  enabled: true, widget: true, style: "both", tellMeWhatToDo: true,
  // The stagger card (on), and its "soon" card at this share of the gauge
  // left (0: off; 25, 20, 15 or 10).
  stagger: true, staggerSoon: 0,
  theme: "clean", countdownProgress: false, effect: "neon", size: "60", fg: "#ffff00", safe: "#66ff66", bg: "#000000", bgOpacity: 85,
  volume: 100, voiceName: "", rate: "1",
  offBoss: {}, offCall: {}, waves: {}, custom: {},
  // This window's own text size (Look): the whole page scaled, for reduced vision.
  menuSize: "1",
  guideRegion: "Global",
};
let prefs = { ...DEFAULTS };
let lang = "en";
let words = UI.en;
let gameOpen = false;
let locked = false;
// Explicit guide choices persist until changed; observed encounter state resets separately.
let manualGuide = { category: "auto", difficulty: "auto", stage: 0 };
const GUIDE_KEYS = { guideCategory: "category", guideDifficulty: "difficulty", guideStage: "stage" };

function guideContext() {
  const map = encounterContext.snapshot().map;
  const globalDramata = prefs.guideRegion === "Global" && MECHANICS.dungeons?.[map?.mapId];
  // An observed Global Transcendence instance cannot use a Conquest guide.
  if (globalDramata?.globalDramataCategory === "transcendence") {
    return { region: prefs.guideRegion, category: "transcendence", stage: globalDramata.globalDramataStage };
  }
  const difficulty = globalDramata?.globalDramataDifficulty || map?.difficulty;
  const category = globalDramata?.globalDramataDifficulty ? "conquest" : "auto";
  return {
    region: prefs.guideRegion,
    category: manualGuide.category === "auto" ? category : manualGuide.category,
    difficulty: manualGuide.difficulty === "auto" ? difficulty : manualGuide.difficulty,
    stage: manualGuide.stage || null,
  };
}
function scopeLabel(badge) {
  if (!badge) return "";
  if (badge.universal) return words.scopeGame;
  const category = { conquest: "categoryConquest", transcendence: "categoryTranscendence", trial: "categoryTrial", nightmare: "categoryNightmare", sanctuary: "categorySanctuary" };
  const difficulty = { normal: "difficultyNormal", hard: "difficultyHard", exploration: "difficultyExploration" };
  return [
    ...badge.regions.map((value) => words[String(value).toLowerCase() === "kr" ? "regionKR" : "regionGlobal"]),
    ...badge.categories.map((value) => words[category[value]] || value),
    ...badge.difficulties.map((value) => words[difficulty[value]] || value),
    badge.stages.length ? `${words.guideStage} ${badge.stages.join(", ")}` : "",
  ].filter(Boolean).join(" · ");
}
function clearManualGuide() {
  manualGuide = { category: "auto", difficulty: "auto", stage: 0 };
  for (const [setting, field] of Object.entries(GUIDE_KEYS)) prefs[setting] = manualGuide[field];
  showPrefs();
  renderBosses();
}

const T = (i) => {
  if (i == null) return "";
  const t = DATA.texts[i];
  return (t && (t[lang] || t.en)) || "";
};
const save = () => a2.storage.set("prefs", prefs).catch(() => {});

// ---- The voice ---------------------------------------------------------

// The computer's voices come a moment after the page opens (voiceschanged).
// With none (Linux: the meter's web view has no speech), the built-in voice
// speaks: every line in English, made with Kokoro (voice.js).
const synth = window.speechSynthesis || null;
const KOKORO = "kokoro";
// The built-in voice's clips (megabytes of base64 Opus) run only once that
// voice is wanted: the page holds them as <script type="text/plain"
// data-clips="NAME" src="...">, which the web view neither fetches nor
// parses (parsed at every start, they were ~40% of all plugin script).
// Then the file is added as a script (Windows); on Linux the meter inlines
// every script, allowed by its hash, so the inlined text runs as a copy of
// itself. An older Linux meter ran it at start, and the clips are just there.
function loadClips(name) {
  loadClips.pending ||= {};
  if (window[name]) return Promise.resolve(window[name]);
  loadClips.pending[name] ||= new Promise((resolve) => {
    const tag = document.querySelector(`script[data-clips="${name}"]`);
    if (!tag) return resolve(null);
    const script = document.createElement("script");
    const done = () => resolve(window[name] || null);
    script.onload = script.onerror = done;
    if (tag.textContent.trim()) {
      script.textContent = tag.textContent;
      document.head.append(script);
      done();
    } else {
      script.src = tag.getAttribute("src");
      document.head.append(script);
    }
  });
  return loadClips.pending[name];
}
function clipsWaiting(name) {
  return !window[name] && !!document.querySelector(`script[data-clips="${name}"]`);
}
let CLIPS = window.BOSS_VOICE || {};
let hasClips = Object.keys(CLIPS).length > 0 || clipsWaiting("BOSS_VOICE");
// The clips run (loadClips); none, and the built-in voice is off.
function clipsReady() {
  return loadClips("BOSS_VOICE").then((loaded) => {
    CLIPS = loaded || {};
    hasClips = Object.keys(CLIPS).length > 0;
  });
}
// Each text in every language, to its English (the clips' keys).
const toEnglish = new Map();
for (const t of DATA.texts) if (t && t.en) for (const s of Object.values(t)) if (s) toEnglish.set(s, t.en);
for (const t of Object.values(window.BOSS_ACTIONS || {})) {
  // Action text is kept separately from the generated game dialogue.
  const texts = t.en ? [t] : Object.values(t);
  for (const entry of texts) if (entry?.en) for (const s of Object.values(entry)) if (s) toEnglish.set(s, entry.en);
}
for (const entry of MECHANICS.entries) {
  for (const words of [entry.text, entry.scopedText?.text]) {
    if (words) for (const text of Object.values(words)) toEnglish.set(text, words.en);
  }
}
for (const w of Object.values(UI)) if (w.preview) toEnglish.set(w.preview, UI.en.preview);
// Built-in can use the matching dialogue clip when a summary has no clip.
// System speech reads the localized summary directly.
const outcomeLines = new Map();
for (const call of DATA.calls) {
  const outcome = outcomeOf(call);
  if (!outcome) continue;
  for (const text of Object.values(outcome)) toEnglish.set(text, outcome.en);
  outcomeLines.set(outcome.en, DATA.texts[call.line]?.en);
}
let voices = [];
function loadVoices() {
  voices = synth?.getVoices?.() || [];
  fillVoices();
  showVoiceNote();
}
// A voice in the meter's language: for Traditional Chinese the Taiwan and
// Hong Kong voices, for Simplified the others.
const TRAD = /^zh[-_](tw|hk|mo|hant)/i;
function inLanguage(v) {
  const base = lang.split("-")[0].toLowerCase();
  const vl = (v.lang || "").toLowerCase();
  if (!vl.startsWith(base)) return false;
  if (base !== "zh") return true;
  return lang === "zh-Hant" ? TRAD.test(vl) : !TRAD.test(vl);
}
const sameBase = (v) => (v.lang || "").toLowerCase().startsWith(lang.split("-")[0].toLowerCase());
function pickVoice() {
  if (prefs.voiceName) {
    const v = voices.find((x) => x.voiceURI === prefs.voiceName || x.name === prefs.voiceName);
    if (v) return v;
  }
  return voices.find(inLanguage) || voices.find(sameBase) || null;
}
// The built-in voice: chosen, or the computer has none. On Windows the list
// is empty for a moment after the page opens, so "none" counts only once it
// has come (voiceschanged) or 1.5 s have passed; meanwhile the computer's
// default voice speaks.
let voicesSettled = false;
setTimeout(() => {
  voicesSettled = true;
  // The built-in voice in use: its clips now, so the first call isn't late.
  if (builtIn() && !window.BOSS_VOICE) clipsReady();
}, 1500);
const builtIn = () => hasClips && (prefs.voiceName === KOKORO || !synth || (voicesSettled && !voices.length));
const volumeGain = (percent) => Math.pow(Math.max(0, Math.min(100, Number(percent) || 0)) / 100, 2);

// What is waiting to be said: two at most. A new mechanic ("high") cuts off
// a boss's line still being read ("low") or a backlog, so the call that
// matters now is heard now; a line that comes while two wait is dropped.
const saying = new Map(); // utterance -> { at, prio }
function say(text, prio = "high", valid, queueBehindCurrent = false) {
  if (!text || prefs.volume <= 0 || (valid && !valid())) return;
  // The built-in voice says only its own lines: the player's own words for a
  // call go to the computer's voices, when it has any.
  // Its clips not run yet: once they are (or failed), the call again.
  if (builtIn() && !window.BOSS_VOICE) {
    const generation = audioGeneration;
    return void clipsReady().then(() => {
      if (generation === audioGeneration) say(text, prio, valid, queueBehindCurrent);
    });
  }
  if (builtIn() && (clip(text) || !synth || !voices.length)) return sayBuiltIn(text, prio, valid, queueBehindCurrent);
  if (!synth) return;
  const now = Date.now();
  for (const [u, s] of saying) if (now - s.at > 15_000) saying.delete(u);
  const lowWaiting = [...saying.values()].some((s) => s.prio === "low");
  if (prio === "high" && (saying.size >= 2 || lowWaiting)) {
    synth.cancel();
    saying.clear();
  } else if (prio === "low" && saying.size >= (valid && valid !== activeTest?.valid ? 1 : 2)) {
    return;
  }
  const u = new SpeechSynthesisUtterance(text);
  const voice = pickVoice();
  if (voice) u.voice = voice;
  u.lang = voice?.lang || lang;
  u.rate = Number(prefs.rate) || 1;
  u.pitch = 1;
  u.volume = volumeGain(prefs.volume);
  u.onend = u.onerror = () => saying.delete(u);
  saying.set(u, { at: now, prio, valid });
  synth.speak(u);
}

// The built-in voice, through Web Audio (the page may load no audio files,
// so the clips are decoded from their bytes), with the same queue: the one
// playing and one waiting, a "high" one cutting off a "low" one or a backlog.
let audio = null;
// An AudioContext is an audio engine of its own: on Linux a GStreamer
// pipeline with its own thread and buffers, some 40 MB, kept for the whole
// run (2026-10-29). Closed once nothing has played for IDLE_MS, made again
// for the next sound; decoded clips (AudioBuffers) work in the new one.
const IDLE_MS = 30_000;
let idleClose = null;
function audioUsed() {
  clearTimeout(idleClose);
  idleClose = setTimeout(() => {
    // Not while a line is still being said.
    if (playing && Date.now() < playing.until) return audioUsed();
    const ctx = audio;
    audio = null;
    ctx?.close().catch(() => {});
  }, IDLE_MS);
}
const context = () => {
  audio ||= new (window.AudioContext || window.webkitAudioContext)();
  audioUsed();
  if (audio.state !== "running") audio.resume().catch(() => {});
  return audio;
};
const decoded = new Map(); // English text -> Promise<AudioBuffer>
const stretched = new Map(); // "rate|text" -> AudioBuffer
let playing = null; // { node, prio, until }
let waiting = []; // [{ text, prio }]
let audioGeneration = 0;
const activeBeeps = new Set();
function clip(text) {
  let en = CLIPS[text] ? text : toEnglish.get(text);
  if (!CLIPS[en]) en = outcomeLines.get(en);
  if (!en || !CLIPS[en]) return null;
  if (!decoded.has(en)) {
    const bytes = Uint8Array.from(atob(CLIPS[en]), (c) => c.charCodeAt(0));
    decoded.set(en, context().decodeAudioData(bytes.buffer));
  }
  return { en, buffer: decoded.get(en) };
}
function sayBuiltIn(text, prio, valid, queueBehindCurrent) {
  if (!clip(text)) return;
  // A clip whose end never came (the audio output stopped) holds no one up.
  if (playing && Date.now() > playing.until) stopPlaying();
  const lowWaiting = (playing && playing.prio === "low") || waiting.some((w) => w.prio === "low");
  const count = (playing ? 1 : 0) + waiting.length;
  if (prio === "high" && (count >= 2 || lowWaiting)) {
    waiting = [];
    stopPlaying();
  } else if (prio === "low" && count >= (valid && !queueBehindCurrent ? 1 : 2)) {
    return;
  }
  waiting.push({ text, prio, valid });
  if (!playing) playNext();
}
function stopPlaying() {
  const p = playing;
  playing = null;
  // A clip still decoding has no node yet: playNext sees it was cut off.
  if (p?.node) {
    p.node.onended = null;
    try {
      p.node.stop();
    } catch {
      /* not started yet */
    }
  }
}
function resetAudio() {
  audioGeneration++;
  waiting = [];
  stopPlaying();
  for (const node of activeBeeps) {
    node.onended = null;
    try { node.stop(); } catch { /* already ended */ }
    node.disconnect?.();
  }
  activeBeeps.clear();
  for (const utterance of saying.keys()) utterance.onend = utterance.onerror = null;
  saying.clear();
  try { synth?.cancel(); } catch { /* speech device unavailable */ }
}
async function playNext() {
  const next = waiting.shift();
  if (!next) return;
  const c = clip(next.text);
  const rate = Number(prefs.rate) || 1;
  const slot = { node: null, prio: next.prio, valid: next.valid, until: Date.now() + 5000, generation: audioGeneration };
  playing = slot;
  let buffer;
  try {
    buffer = await c.buffer;
    if (playing !== slot || slot.generation !== audioGeneration) return;
    if (rate !== 1) {
      const key = `${rate}|${c.en}`;
      if (!stretched.has(key)) stretched.set(key, stretch(context(), buffer, rate));
      buffer = stretched.get(key);
    }
  } catch {
    buffer = null;
  }
  if (playing !== slot || slot.generation !== audioGeneration) return; // cut off while it decoded
  if (!buffer || (next.valid && !next.valid())) {
    playing = null;
    return playNext();
  }
  const ctx = context();
  const node = ctx.createBufferSource();
  node.buffer = buffer;
  const gain = ctx.createGain();
  gain.gain.value = volumeGain(prefs.volume);
  node.connect(gain).connect(ctx.destination);
  slot.node = node;
  slot.until = Date.now() + (buffer.duration * 1000) + 1000;
  node.onended = () => {
    if (playing !== slot || slot.generation !== audioGeneration) return;
    playing = null;
    playNext();
  };
  node.start();
}

// Faster or slower at the same pitch (WSOLA): 30 ms windows laid half over
// each other, each taken from where it best continues the last, within 10 ms
// of where the speed puts it. The search looks at every 4th sample, so a
// clip takes a few milliseconds.
function stretch(ctx, buffer, rate) {
  const x = buffer.getChannelData(0);
  const sr = buffer.sampleRate;
  const N = Math.round(sr * 0.03) & ~1;
  const H = N / 2; // output hop
  const tol = Math.round(sr * 0.01);
  const frames = Math.max(1, Math.floor((x.length / rate - N) / H) + 1);
  const y = new Float32Array((frames - 1) * H + N);
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  let prev = 0; // input start of the last frame
  for (let k = 0; k < frames; k++) {
    let pos = Math.round(k * H * rate);
    if (k > 0) {
      // The last frame's natural continuation, matched against candidates.
      const want = prev + H;
      let best = 0;
      let bestScore = -Infinity;
      for (let d = -tol; d <= tol; d += 4) {
        const p = pos + d;
        if (p < 0 || p + H > x.length || want + H > x.length) continue;
        let s = 0;
        for (let i = 0; i < H; i += 4) s += x[want + i] * x[p + i];
        if (s > bestScore) {
          bestScore = s;
          best = d;
        }
      }
      pos = Math.max(0, pos + best);
    }
    for (let i = 0; i < N && pos + i < x.length; i++) y[k * H + i] += x[pos + i] * win[i];
    prev = pos;
  }
  const out = ctx.createBuffer(1, y.length, sr);
  out.copyToChannel(y, 0);
  return out;
}

// A wave's beep: short, high, at the volume.
function beep() {
  if (prefs.volume <= 0) return;
  try {
    const audio = context();
    const t = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = "square";
    osc.frequency.value = 1320;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.25 * volumeGain(prefs.volume) + 0.0001, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    osc.connect(gain).connect(audio.destination);
    activeBeeps.add(osc);
    osc.onended = () => { activeBeeps.delete(osc); osc.disconnect?.(); gain.disconnect?.(); };
    osc.start(t);
    osc.stop(t + 0.14);
  } catch {
    /* no audio: the widget still shows */
  }
}

// ---- The widget --------------------------------------------------------

let shown = [];
const engine = BossLogic.create(DATA, {
  now: () => Date.now(),
  prefs: () => prefs,
  lang: () => lang,
  actions: window.BOSS_ACTIONS,
  instruction: (call, options) => {
    // Grandios also uses Absorb. Only give the summon advice for a
    // matching Nightmare Gartua caster. Previews have no live entity.
    if (!options.preview && call.k === "use:1600490:oathbreaker-gartua") {
      const boss = engine.encounterBossFor(options.entity, options.at);
      if (boss?.boss !== call.b || boss.currentHp === 0) return null;
    }
    const context = guideContext();
    if (options.preview && options.previewDifficulty) {
      context.category = "conquest";
      context.difficulty = options.previewDifficulty;
    } else if (!options.preview && call.b === "eternal-ludra") {
      const map = encounterContext.snapshot().map;
      if (map?.mapId === LUDRA_HARD_MAP) {
        const boss = engine.encounterBossFor(options.entity, options.at);
        if (boss?.npcCode === LUDRA_HARD_NPC && boss.since > map.at && boss.currentHp !== 0) {
          context.category = "sanctuary";
          context.difficulty = "hard";
        } else {
          context.difficulty = null;
        }
      } else if (context.difficulty === "hard") {
        context.difficulty = null;
      }
    }
    const result = activation.resolve(call, context, options);
    if (result.eligible) {
      const badge = options.previewDifficulty && result.scopeBadge
        ? { ...result.scopeBadge, difficulties: [options.previewDifficulty] }
        : result.scopeBadge;
      const label = scopeLabel(badge);
      return { text: result.text, scopeLabel: label, suppressLegacy: true };
    }
    const outcome = outcomeOf(call);
    if (outcome) return { text: outcome, scopeLabel: words.outcome };
    // Preserve the original short calls and sign order when no guide matches.
    return null;
  },
  say,
  beep,
  show: (items) => {
    shown = items;
    send();
  },
});

// Every page-level encounter reset also invalidates audio already decoding.
// Deliberate Test/preview calls remain available even while Callouts is off.
function resetLifecycle(at, options) {
  testRun++;
  stopTest();
  resetAudio();
  engine.clear(at, options);
}

let widgetOpen = false;
let lastSize = "";
let contentHeight = 0;
const widgetSize = () => {
  const s = Number(prefs.size) || 60;
  return { width: Math.round(Math.min(1100, Math.max(520, s * 13))), height: Math.max(contentHeight, Math.round(s * 3.4 + 48)) };
};
async function placeWidget() {
  const want = prefs.enabled && prefs.widget && gameOpen;
  const size = JSON.stringify(widgetSize());
  if (!want) {
    if (widgetOpen) await a2.widgets.close("callout").catch(() => {});
    widgetOpen = false;
    lastSize = "";
    contentHeight = 0;
    return;
  }
  if (!widgetOpen || size !== lastSize) {
    await a2.widgets.open("callout", widgetSize()).catch(() => {});
    widgetOpen = true;
    lastSize = size;
  }
  send();
}
function currentLook() {
  const { theme, effect, size, fg, safe, bg, bgOpacity, countdownProgress } = prefs;
  return { theme, effect, size: Number(size) || 60, fg, safe, bg, bgOpacity: bgOpacity / 100, countdownProgress };
}
function send() {
  if (!widgetOpen) return;
  const source = activeTest?.inline ? [activeTest.inline, ...shown] : shown;
  const items = source.slice(0, 2).map(({ kind, text, sub, start, end, until }) => ({ kind, text, sub, start, end, until }));
  a2.widgets.send("callout", {
    look: currentLook(), items, inlinePreview: !!activeTest?.inline,
    preview: { text: words.preview, sub: words.previewSub },
  }).catch(() => {});
}

// ---- The page ----------------------------------------------------------

const els = {
  enabled: $(".enabled"), widget: $(".widget"), style: $(".style"), tellMeWhatToDo: $(".tellMeWhatToDo"),
  theme: $(".theme"), effect: $(".effect"), size: $(".size"), fg: $(".fg"), safe: $(".safe"), bg: $(".bg"), bgOpacity: $(".bgOpacity"),
  volume: $(".volume"), voiceName: $(".voiceName"), rate: $(".rate"),
  menuSize: $(".menuSize"),
  countdownProgress: $(".countdownProgress"),
  stagger: $(".stagger"), staggerSoon: $(".staggerSoon"),
  guideRegion: $(".guideRegion"), guideCategory: $(".guideCategory"),
  guideDifficulty: $(".guideDifficulty"), guideStage: $(".guideStage"),
};
// The page at the size picked: zoom scales text, controls and spacing alike,
// so nothing overlaps or is cut off at 175%.
const MENU_SIZES = ["1", "1.25", "1.5", "1.75"];
function sizeMenu() {
  const z = MENU_SIZES.includes(String(prefs.menuSize)) ? Number(prefs.menuSize) : 1;
  document.body.style.zoom = String(z);
}

const samples = [...document.querySelectorAll("[data-example]")].map(stack => ({
  kind: stack.dataset.example, view: CalloutView.create(stack),
}));
function showAppearancePreview() {
  const look = currentLook();
  for (const { kind, view } of samples) {
    const staggered = window.BOSS_ACTIONS?.stagger?.staggered || {};
    const item = kind === "danger" ? { kind: "call", text: words.sampleDanger, sub: words.sampleDialogue } :
      kind === "safe" ? { kind, text: words.sampleSafe } :
      kind === "stagger" ? { kind, text: staggered[lang] || staggered.en || "" } :
      { kind, text: words.samplePhase, start: 0, end: 8000 };
    // A fixed snapshot uses the live renderer without starting a mechanic or a timer.
    view.render(look, [item], 3500);
  }
}
function translate() {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll("[data-t]")) {
    const text = words[el.dataset.t];
    if (text) el.textContent = text;
  }
  for (const el of document.querySelectorAll("[data-tp]")) el.placeholder = words[el.dataset.tp] || el.placeholder;
  // A share of the stagger gauge: "{n}% left", in the language's words.
  for (const el of document.querySelectorAll("[data-tn]")) el.textContent = (words.staggerLeft || "{n}% left").replace("{n}", el.dataset.tn);
  for (const el of document.querySelectorAll("[data-ta]")) el.setAttribute("aria-label", words[el.dataset.ta]);
  showAppearancePreview();
  fillVoices();
  showVoiceNote();
}

function showVoiceNote() {
  const provider = $(".voiceProvider");
  provider.value = prefs.voiceName === KOKORO ? KOKORO : "system";
  els.voiceName.disabled = provider.value === KOKORO;
  $(".voiceNote").textContent = provider.value === "system" && (!synth || !voices.length) ? words.noVoices : "";
  $(".audioState").textContent = !prefs.enabled || !Number(prefs.volume) ? words.audioMuted :
    builtIn() ? "Kokoro" : words.systemVoice;
  $(".volumeValue").textContent = new Intl.NumberFormat(lang, { style: "percent" }).format(prefs.volume / 100);
}

function fillVoices() {
  const el = els.voiceName;
  const opt = (value, text) => Object.assign(document.createElement("option"), { value, textContent: text });
  const byName = (x, y) => x.name.localeCompare(y.name);
  const others = voices.filter((v) => !inLanguage(v)).sort((x, y) => (x.lang || "").localeCompare(y.lang || "") || byName(x, y));
  const options = [opt("", words.voiceDefault), ...[...voices.filter(inLanguage).sort(byName), ...others].map((v) => opt(v.voiceURI || v.name, `${v.name} (${v.lang})`))];
  const name = prefs.voiceName === KOKORO ? prefs.systemVoiceName || "" : prefs.voiceName;
  if (name && !options.some((o) => o.value === name)) options.push(opt(name, name));
  el.replaceChildren(...options);
  el.value = name;
}

// The colour pickers are the Custom theme's: hidden for the others.
const THEMES = ["clean", "minimal", "light", "contrast", "custom", "tactical"];
function showColours() {
  $(".progressSetting").hidden = prefs.theme !== "tactical";
  for (const el of document.querySelectorAll(".customColour")) el.hidden = prefs.theme !== "custom";
}
function showPrefs() {
  for (const [key, el] of Object.entries(els)) {
    if (key === "voiceName") continue;
    if (GUIDE_KEYS[key]) { el.value = String(manualGuide[GUIDE_KEYS[key]]); continue; }
    if (key === "tellMeWhatToDo") el.value = prefs[key] === false ? "lines" : "instructions";
    else if (el.type === "checkbox") el.checked = !!prefs[key];
    else el.value = String(prefs[key]);
  }
  els.style.disabled = prefs.tellMeWhatToDo !== false;
  els.staggerSoon.disabled = prefs.stagger === false;
  showColours();
  sizeMenu();
}

// What a call is, in the list: a card with its short call (if curated) over
// the boss's line, what sets it off as tags, and ✎ for the player's own words.
function previewStatus() {
  const status = document.createElement("div");
  status.className = "callPreview";
  status.setAttribute("role", "status");
  return status;
}

function showPreview(status, item) {
  if (item) status.textContent = [item.text, item.sub].filter(Boolean).join(" · ");
}

const TEST_MS = 5000;
let testRun = 0;
let activeTest = null;
const endedTests = new Set();

function stopTest() {
  const test = activeTest;
  if (!test) return;
  activeTest = null;
  clearTimeout(test.timer);
  test.status.textContent = "";
  waiting = waiting.filter(({ valid }) => valid !== test.valid);
  if (playing?.valid === test.valid) {
    stopPlaying();
    playNext();
  }
  // The platform speech queue can only be cancelled as a whole. Leave it
  // alone once this test's utterances have already ended.
  if ([...saying.values()].some(({ valid }) => valid === test.valid)) {
    synth?.cancel();
    saying.clear();
  }
  if (test.inline) send();
}

a2.on("widget-preview-ended", ({ id }) => {
  endedTests.add(id);
  if (activeTest?.id === id) stopTest();
});

async function runTest(status, sample) {
  if (!sample?.text) return;
  const run = ++testRun;
  endedTests.clear();
  const { speech, lead, ...item } = sample;
  const countdown = Math.max(0, Math.min(TEST_MS, Number(lead) || 0));
  let result;
  if (typeof a2.widgets.preview === "function") {
    try {
      result = await a2.widgets.preview("callout", {
        data: { look: currentLook(), test: { ...item, countdown } },
      });
    } catch {
      // Older or unavailable hosts still show the instruction in settings.
    }
  }
  if (run !== testRun || result?.status === "cancelled" || endedTests.has(result?.id)) return;
  const start = Date.now();
  const authorized = result?.status === "started";
  const until = authorized && Number.isFinite(result.expiresAt) ? result.expiresAt : start + TEST_MS;
  if (until <= start) return;
  stopTest();
  const test = { id: result?.id, status, valid: () => activeTest === test && Date.now() < until };
  if (!authorized && widgetOpen) {
    test.inline = { ...item, start, end: countdown ? start + countdown : 0, until };
  }
  activeTest = test;
  showPreview(status, item);
  if (test.inline) send();
  test.timer = setTimeout(() => { if (activeTest === test) stopTest(); }, until - start);
  speech.forEach((text, i) => say(text, i ? "low" : "high", test.valid, true));
}

function callDescription(c, context) {
  const guide = activation.describe(c, context);
  const rockPreview = c.k === "cast:1805110:decaying-durvati" && context.region === "Global";
  const previewContext = rockPreview && !["normal", "hard"].includes(context.difficulty)
    ? { ...context, category: "conquest", difficulty: "normal" } : context;
  const demonstration = activation.resolve(c, previewContext, { preview: true });
  const variants = rockPreview ? [] : activation.previews(c, context.region);
  return { guide, rockPreview, demonstration, variants: variants.length > 1 ? variants : [] };
}

function callRow(c, description, onChanged) {
  const li = document.createElement("li");
  li.className = "callCard";
  const row = document.createElement("div");
  row.className = "call";
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = !prefs.offCall[c.k];
  box.addEventListener("change", () => {
    if (box.checked) delete prefs.offCall[c.k];
    else prefs.offCall[c.k] = true;
    li.classList.toggle("isOff", !box.checked);
    offTag.hidden = box.checked;
    save();
    onChanged();
  });
  const what = document.createElement("span");
  what.className = "what";
  const main = document.createElement("span");
  main.className = c.act ? "act" : "said";
  main.textContent = T(c.act) || T(c.line) || T(c.n);
  what.append(main);
  const { guide, rockPreview, demonstration, variants } = description;
  const outcome = !demonstration.eligible && outcomeOf(c);
  if (outcome) {
    const summary = document.createElement("span");
    summary.className = "said";
    summary.textContent = outcome[lang] || outcome.en;
    what.append(summary);
  }
  const instruction = demonstration.eligible && !variants.length ? document.createElement("span") : null;
  if (instruction) {
    instruction.className = "guideInstruction";
    instruction.textContent = demonstration.text[lang] || demonstration.text.en;
    what.prepend(instruction);
  }
  if (c.act && T(c.line)) {
    const line = document.createElement("span");
    line.className = "line";
    line.textContent = `“${T(c.line)}”`;
    what.append(line);
  }
  // The player's own words, when set: what is said and shown now.
  const mine = document.createElement("span");
  mine.className = "mine";
  what.prepend(mine);
  main.classList.add("callFallback");
  const tags = document.createElement("span");
  tags.className = "tags";
  const trig = c.t === "cast" ? words.trigCast : c.t === "use" ? words.trigUse : words.trigBuff;
  const tag = (text, cls = "") => Object.assign(document.createElement("span"), { className: `tag ${cls}`.trim(), textContent: text });
  tags.append(tag(trig));
  if (outcome) tags.append(tag(words.outcome));
  if (!c.uncertain) tags.append(tag(words.exactTrigger, "exactTag"));
  const scopeTags = [];
  if (instruction) {
    const matched = guide.eligible
      ? (demonstration.entry.verification === "game-explicit" ? words.scopeGame : words.scopeGuide)
      : words.scopeNeedsContext;
    scopeTags.push(tag(matched, guide.eligible ? "scopeTag exactTag" : "scopeTag contextTag"));
    scopeTags.push(tag(scopeLabel(demonstration.scopeBadge), "scopeTag"));
    tags.append(...scopeTags);
  }
  if (c.t === "abnormal" && T(c.n)) tags.append(tag(T(c.n)));
  if (c.lead) tags.append(tag(`${(c.lead / 1000).toFixed(1).replace(/\.0$/, "")} s`));
  const offTag = tag(words.tagOff, "isOffTag");
  offTag.hidden = box.checked;
  tags.append(offTag);
  const status = previewStatus();
  const buttons = document.createElement("span");
  buttons.className = "buttons";
  for (const difficulty of rockPreview ? ["normal", "hard"] : [undefined]) {
    const play = document.createElement("button");
    play.type = "button";
    play.className = difficulty ? "btn previewMode" : "btn play";
    const label = difficulty === "normal" ? words.difficultyNormal : words.difficultyHard;
    play.textContent = difficulty ? `${words.test} · ${label}` : words.test;
    play.title = words.previewCall + " · " + (difficulty ? label + " · " : "") + main.textContent;
    play.setAttribute("aria-label", play.title);
    play.addEventListener("click", (e) => {
      e.preventDefault();
      runTest(status, engine.previewSample(c.k, difficulty));
    });
    buttons.append(play);
  }
  for (const variant of variants) {
    const scope = scopeLabel(variant.scopeBadge);
    const line = document.createElement("span");
    line.className = "guideInstruction";
    const text = variant.text[lang] || variant.text.en;
    line.textContent = scope + ": " + text;
    const play = document.createElement("button");
    play.type = "button";
    play.className = "btn previewMode";
    play.textContent = words.test;
    play.title = [words.previewCall, scope, text].join(" · ");
    play.setAttribute("aria-label", play.title);
    play.addEventListener("click", (event) => {
      event.preventDefault();
      runTest(status, engine.previewSample(c.k, undefined, { text: variant.text, scopeLabel: scope }));
    });
    line.append(play);
    what.append(line);
  }
  row.append(box, what, tags, buttons);
  const advanced = document.createElement("details");
  advanced.className = "advanced";
  const summary = Object.assign(document.createElement("summary"), { textContent: words.advanced });
  advanced.append(summary);
  li.append(row, advanced, status);

  // ✎ opens a box for the player's own words: said and shown instead.
  const edit = document.createElement("div");
  edit.className = "ownBox";
  const label = Object.assign(document.createElement("span"), { className: "ownLabel", textContent: words.custom });
  const own = document.createElement("input");
  own.type = "text";
  own.maxLength = 80;
  own.placeholder = instruction?.textContent || main.textContent;
  own.value = prefs.custom[c.k] || "";
  own.setAttribute("aria-label", words.custom);
  const clear = Object.assign(document.createElement("button"), { type: "button", className: "clear", textContent: "×", title: words.customReset });
  const hint = Object.assign(document.createElement("p"), { className: "ownHint", textContent: words.customHint });
  edit.append(label, own, clear, hint);
  advanced.append(edit);
  const showMine = () => {
    const v = prefs.custom[c.k] || "";
    mine.textContent = v;
    mine.hidden = !v;
    if (instruction) {
      instruction.hidden = !!v || prefs.tellMeWhatToDo === false;
      for (const badge of scopeTags) badge.hidden = prefs.tellMeWhatToDo === false;
    }
    main.hidden = !!(v || (instruction && !instruction.hidden)) &&
      (c.act || main.textContent === instruction?.textContent);
    box.setAttribute("aria-label", v || (instruction && !instruction.hidden && instruction.textContent) ||
      main.textContent);
    li.classList.toggle("hasOwn", !!v);
  };
  const setOwn = (v) => {
    if (v) prefs.custom[c.k] = v;
    else delete prefs.custom[c.k];
    showMine();
    save();
  };
  own.addEventListener("change", () => setOwn(own.value.trim()));
  own.addEventListener("keydown", (e) => {
    if (e.key === "Enter") own.blur();
    if (e.key === "Escape") {
      own.value = prefs.custom[c.k] || "";
      advanced.open = false;
      summary.focus();
    }
  });
  clear.setAttribute("aria-label", words.customReset);
  clear.addEventListener("click", () => {
    own.value = "";
    setOwn("");
    own.focus();
  });
  showMine();
  li.classList.toggle("isOff", !box.checked);

  if (c.waves) {
    // Its waves' beep (03 38), on unless turned off.
    const w = document.createElement("label");
    w.className = "waves";
    const wb = document.createElement("input");
    wb.type = "checkbox";
    wb.checked = prefs.waves[c.k] !== false;
    wb.addEventListener("change", () => {
      prefs.waves[c.k] = wb.checked;
      save();
    });
    const t = document.createElement("span");
    t.textContent = words.beepWaves;
    w.append(wb, t);
    advanced.append(w);
  }
  return li;
}

// Keep the user's disclosures separate from the temporary search view.
const openGroups = new Set();
const openBosses = new Set();
// One boss in the Bosses list: its switch and its calls'.
const callsByBoss = new Map();
for (const call of DATA.calls) {
  if (!callsByBoss.has(call.b)) callsByBoss.set(call.b, new Map());
  const calls = callsByBoss.get(call.b);
  if (!calls.has(call.k)) calls.set(call.k, call);
}
function browserAccordion(className, name, key, expanded, searching, fill) {
  const details = Object.assign(document.createElement("details"), { className });
  const summary = document.createElement("summary");
  const label = Object.assign(document.createElement("span"), { textContent: name });
  const count = Object.assign(document.createElement("span"), { className: "mechanicCount" });
  summary.append(label, count);
  details.append(summary);
  details.open = searching || expanded.has(key);
  let filled = false;
  const ensureContent = () => {
    if (details.open && !filled) {
      filled = true;
      fill(details);
    }
  };
  ensureContent();
  details.addEventListener("toggle", () => {
    if (!details.isConnected) return;
    ensureContent();
    if (searching) return;
    if (details.open) expanded.add(key);
    else expanded.delete(key);
  });
  return { details, count };
}

function setCount(el, enabled, total) {
  el.textContent = `${enabled}/${total}`;
  el.setAttribute("aria-label", `${words.mechanicCount} ${enabled}/${total}`);
}

function renderBosses() {
  const search = $(".filter");
  const query = (search.value || "").trim().toLocaleLowerCase(lang);
  const mode = $(".mechanicFilter").value || "all";
  const searching = !!query || mode !== "all";
  const context = guideContext();
  const matches = (...texts) => texts.some(text => String(text || "").toLocaleLowerCase(lang).includes(query));
  const groupName = key => key === "c:Nightmare" ? words.categoryNightmare :
    T(DATA.groups[key]?.n) || (key === "c:Dungeon" ? words.groupDungeon : words.groupOther);
  const groups = new Map(Object.keys(DATA.groups).map(key => [key, []]));
  groups.set("c:Nightmare", []);
  for (const [key, boss] of Object.entries(DATA.bosses)) {
    const layer = nightmareLayer.get(key);
    const group = layer == null ? boss.g : "c:Nightmare";
    if (!groups.has(group)) continue;
    const name = T(boss.n);
    const nameHit = !query || matches(groupName(group), name, layer == null ? "" : words[NIGHTMARE_LAYERS[layer].title]);
    const allCalls = [...(callsByBoss.get(key)?.values() || [])];
    const enabled = () => prefs.offBoss[key] ? 0 : allCalls.filter(call => !prefs.offCall[call.k]).length;
    const total = allCalls.length;
    const calls = [];
    if (mode === "all" || (mode === "enabled" && !prefs.offBoss[key])) {
      for (const call of allCalls) {
        if (mode === "enabled" && prefs.offCall[call.k]) continue;
        const description = query && !nameHit ? callDescription(call, context) : null;
        const text = description?.demonstration.text;
        if (nameHit || matches(call.id, T(call.act), T(call.line), T(call.n), prefs.custom[call.k],
          text?.[lang] || text?.en, outcomeOf(call)?.[lang])) calls.push([call, description]);
      }
    }
    groups.get(group).push({ key, name, layer, enabled, total, calls });
  }

  const out = [];
  for (const [key, bosses] of groups) {
    const visible = bosses.filter(boss => boss.calls.length)
      .sort((x, y) => (x.layer ?? -1) - (y.layer ?? -1) || x.name.localeCompare(y.name, lang));
    if (!visible.length) continue;
    let groupCount;
    const updateGroup = () => setCount(groupCount,
      bosses.reduce((n, boss) => n + boss.enabled(), 0), bosses.reduce((n, boss) => n + boss.total, 0));
    const group = browserAccordion("group", groupName(key), key, openGroups, searching, details => {
      let previousLayer = null;
      for (const boss of visible) {
        if (boss.layer != null && boss.layer !== previousLayer) {
          const heading = document.createElement("h3");
          heading.className = "nightmareLayer";
          heading.textContent = words[NIGHTMARE_LAYERS[boss.layer].title];
          details.append(heading);
          previousLayer = boss.layer;
        }
        let bossCount;
        const update = () => {
          if (mode === "enabled") {
            renderBosses();
            $(".mechanicFilter").focus();
            return;
          }
          setCount(bossCount, boss.enabled(), boss.total);
          updateGroup();
        };
        const entry = browserAccordion("boss", boss.name, boss.key, openBosses, searching, disclosure => {
          const head = Object.assign(document.createElement("label"), { className: "bossHead" });
          const box = Object.assign(document.createElement("input"), { type: "checkbox", checked: !prefs.offBoss[boss.key] });
          head.append(box, document.createTextNode(boss.name));
          box.setAttribute("aria-label", `${words.enableBoss} ${boss.name}`);
          disclosure.classList.toggle("isOff", !box.checked);
          box.addEventListener("change", () => {
            if (box.checked) delete prefs.offBoss[boss.key];
            else prefs.offBoss[boss.key] = true;
            disclosure.classList.toggle("isOff", !box.checked);
            save();
            update();
          });
          const list = Object.assign(document.createElement("ul"), { className: "calls" });
          for (const [call, description] of boss.calls.sort(([x], [y]) => !!y.act - !!x.act)) {
            list.append(callRow(call, description || callDescription(call, context), update));
          }
          disclosure.append(head, list);
        });
        bossCount = entry.count;
        setCount(bossCount, boss.enabled(), boss.total);
        details.append(entry.details);
      }
    });
    groupCount = group.count;
    updateGroup();
    out.push(group.details);
  }
  $(".groups").replaceChildren(...out);
  $(".emptyResults").hidden = !!out.length;
}

const tabs = [...document.querySelectorAll(".tab")];
function selectTab(tab) {
  for (const button of tabs) {
    button.classList.toggle("isActive", button === tab);
    button.setAttribute("aria-selected", String(button === tab));
    button.tabIndex = button === tab ? 0 : -1;
  }
  for (const pane of document.querySelectorAll(".pane")) pane.hidden = pane.dataset.pane !== tab.dataset.tab;
}
tabs.forEach((tab, index) => {
  tab.addEventListener("click", () => selectTab(tab));
  tab.addEventListener("keydown", event => {
    const next = { ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    selectTab(tabs[next]);
    tabs[next].focus();
  });
});
$(".filter").addEventListener("input", renderBosses);
$(".mechanicFilter").addEventListener("change", renderBosses);
$(".allOn").addEventListener("click", () => {
  prefs.offBoss = {};
  prefs.offCall = {};
  save();
  renderBosses();
});
$(".allOff").addEventListener("click", () => {
  for (const k of Object.keys(DATA.bosses)) prefs.offBoss[k] = true;
  save();
  renderBosses();
});
const testButton = $(".test");
testButton.addEventListener("click", () => {
  let status = $(".generalPreview");
  if (!status) {
    status = previewStatus();
    status.classList.add("generalPreview");
    testButton.parentElement.after(status);
  }
  runTest(status, engine.previewSample());
});

$(".audioTest").addEventListener("click", () => say(words.preview));
$(".voiceProvider").addEventListener("change", event => {
  if (prefs.voiceName !== KOKORO) prefs.systemVoiceName = prefs.voiceName;
  prefs.voiceName = event.target.value === KOKORO ? KOKORO : prefs.systemVoiceName || "";
  save();
  fillVoices();
  showVoiceNote();
  say(words.preview);
});

for (const [key, el] of Object.entries(els)) {
  el.addEventListener(el.type === "range" || el.type === "color" ? "input" : "change", () => {
    let v = key === "tellMeWhatToDo" ? el.value === "instructions" : el.type === "checkbox" ? el.checked : el.value;
    if (GUIDE_KEYS[key]) {
      if (key === "guideStage") v = Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 24 ? Number(v) : 0;
      if (key === "guideCategory") manualGuide = { category: v, difficulty: "auto", stage: 0 };
      else manualGuide[GUIDE_KEYS[key]] = v;
      for (const [setting, field] of Object.entries(GUIDE_KEYS)) prefs[setting] = manualGuide[field];
      save();
      showPrefs();
      // A guide change keeps the bosses already known (logic.js clear).
      resetLifecycle(undefined, { keepBosses: true });
      renderBosses();
      return;
    }
    if (key === "volume" || key === "bgOpacity" || key === "staggerSoon") v = Number(v);
    if (key === "guideRegion" && !["Global", "KR"].includes(v)) return;
    prefs[key] = v;
    if (key === "guideRegion") {
      clearManualGuide();
      resetLifecycle(undefined, { keepBosses: true });
    }
    if (key === "tellMeWhatToDo") {
      els.style.disabled = v;
      renderBosses();
    }
    if (key === "theme") showColours();
    if (["theme", "effect", "size", "fg", "safe", "bg", "bgOpacity", "countdownProgress"].includes(key)) showAppearancePreview();
    if (key === "enabled" || key === "volume" || key === "voiceName") showVoiceNote();
    if (key === "stagger") els.staggerSoon.disabled = !v;
    save();
    if (key === "stagger" || key === "staggerSoon" || key === "enabled") engine.restagger();
    if (key === "menuSize") return sizeMenu();
    if (key === "size") contentHeight = 0;
    if (key === "enabled" || key === "widget" || key === "size") placeWidget();
    else send();
    if (key === "enabled" && !v) resetLifecycle();
    if (key === "voiceName" || key === "rate") say(words.preview);
  });
}
// The volume, heard where the slider is let go.
els.volume.addEventListener("change", () => say(words.preview));
$(".lock").addEventListener("change", (e) => a2.widgets.lock(e.target.checked).catch(() => {}));
if (synth) {
  loadVoices();
  if (typeof synth.addEventListener === "function") synth.addEventListener("voiceschanged", () => { voicesSettled = true; loadVoices(); });
  else synth.onvoiceschanged = loadVoices;
}
setInterval(() => engine.tick(), 100);
// The page runs hidden, and a hidden page's timers are held to about once a
// second there: "safe" at a countdown's end and the order's follow-up came up
// to a second late (Cooldowns' alerts measured 0.5-1 s, 2026-12-18). So the
// engine ticks too after each record (a message to itself, which isn't held;
// at most every 50 ms) and when the widget's countdown reaches an end (its
// timers keep time: it's shown).
const tickKick = typeof MessageChannel === "function" ? new MessageChannel() : null;
let tickQueued = false;
let lastKick = 0;
if (tickKick) tickKick.port1.onmessage = () => {
  tickQueued = false;
  lastKick = Date.now();
  engine.tick();
};
function tickSoon() {
  if (!tickKick || tickQueued || Date.now() - lastKick < 50) return;
  tickQueued = true;
  tickKick.port2.postMessage(0);
}

// ---- The meter ---------------------------------------------------------

const atOf = (meta) => {
  tickSoon();
  return meta && typeof meta.at === "number" ? meta.at : Date.now();
};
// A map load is an encounter boundary even when its map ID is unchanged.
// Only exact official dictionary values can supply an observed difficulty.
// Region, category and stage remain explicit guide choices.
const encounterContext = BossContext.create({ now: Date.now, dungeons: MECHANICS.dungeons || {} });
function updateEncounter(change, at) {
  const before = encounterContext.snapshot().generation;
  const contextBefore = guideContext();
  change();
  if (encounterContext.snapshot().generation !== before) {
    engine.clearEncounterBoss(at);
    resetLifecycle(at);
    const contextAfter = guideContext();
    if (contextBefore.category !== contextAfter.category || contextBefore.difficulty !== contextAfter.difficulty) renderBosses();
  }
}
a2.on("decoded:boss-map", (d, meta) => {
  if (gameOpen) updateEncounter(() => encounterContext.mapLoad(d, meta?.at), meta?.at);
});
const beamClip = DATA.texts[DATA.calls.find(c => c.k === "cast:1607060:kaisinel-s-illusion")?.act]?.en;
async function warmBeamAudio() {
  if (!beamClip || !builtIn() || prefs.volume <= 0 || !prefs.enabled) return;
  try {
    if (!window.BOSS_VOICE) await clipsReady();
    if (!gameOpen || !builtIn() || prefs.volume <= 0 || !prefs.enabled) return;
    context();
    await clip(beamClip)?.buffer;
  } catch {
    // Background preparation must stay silent if the audio device is unavailable.
  }
}
let pendingBoss;
let pendingBossAt = -Infinity;
a2.on("encounterBoss", (boss) => {
  if (!gameOpen) {
    if (boss === null) pendingBoss = null;
    else if (Number.isFinite(boss?.at) && boss.at > pendingBossAt) {
      pendingBossAt = boss.at;
      pendingBoss = boss;
    }
    return;
  }
  receiveEncounterBoss(boss);
});
function receiveEncounterBoss(boss) {
  engine.encounterBoss(boss);
  const tracked = boss && engine.encounterBossFor(boss.entityId);
  if (prefs.guideRegion === "Global" && tracked?.npcCode === 2980130) void warmBeamAudio();
}
a2.on("decoded:boss-cast", (d, meta) => engine.cast(d, atOf(meta)));
a2.on("decoded:boss-skill", (d, meta) => engine.use(d, atOf(meta)));
a2.on("decoded:boss-wave", (d, meta) => engine.wave(d, atOf(meta)));
a2.on("decoded:boss-buff-added", (d, meta) => engine.added(d, atOf(meta)));
a2.on("decoded:boss-buff-removed", (d, meta) => engine.removed(d, atOf(meta)));
a2.on("language", (code) => {
  lang = UI[code] ? code : UI[String(code).split("-")[0]] ? String(code).split("-")[0] : "en";
  words = UI[lang];
  translate();
  renderBosses();
  send();
});
a2.on("game", (d) => {
  const open = !!(d && d.running);
  if (open === gameOpen) return;
  gameOpen = open;
  if (!open) {
    pendingBoss = undefined;
    engine.clearEncounterBoss();
  }
  const contextBefore = guideContext();
  encounterContext.reset();
  resetLifecycle();
  const contextAfter = guideContext();
  if (contextBefore.category !== contextAfter.category || contextBefore.difficulty !== contextAfter.difficulty) renderBosses();
  if (open && pendingBoss !== undefined) {
    if (pendingBoss === null && Number.isFinite(pendingBossAt)) {
      engine.clearEncounterBoss(pendingBossAt);
    } else {
      receiveEncounterBoss(pendingBoss);
    }
    pendingBoss = undefined;
  }
  pendingBossAt = -Infinity;
  placeWidget();
});
a2.on("locked", (on) => {
  locked = !!on;
  $(".lock").checked = locked;
});
a2.on("widget-message", ({ name, data }) => {
  if (name === "callout" && widgetOpen && data?.fontSize === (Number(prefs.size) || 60)
    && Number.isFinite(data.contentHeight) && data.contentHeight > widgetSize().height) {
    // Grow only so wrapping and countdown ticks cannot repeatedly resize the window.
    const height = Math.min(800, Math.ceil(data.contentHeight));
    if (height > widgetSize().height) {
      contentHeight = height;
      placeWidget();
    }
  }
  if (data && data.open) a2.window?.show?.();
  if (name === "callout" && data?.edge) engine.tick();
});

(async () => {
  const stored = await a2.storage.get("prefs").catch(() => null);
  if (stored && typeof stored === "object") {
    prefs = { ...DEFAULTS, ...stored };
    prefs.tellMeWhatToDo = stored.tellMeWhatToDo !== false;
    // Themes came in 0.2.2: before, the colours were the look. Colours left
    // as they were (high contrast) get Clean; colours the player changed
    // stay theirs as Custom.
    if (!THEMES.includes(stored.theme)) {
      const changed = ["fg", "safe", "bg"].some((k) => stored[k] && String(stored[k]).toLowerCase() !== DEFAULTS[k])
        || (stored.bgOpacity != null && Number(stored.bgOpacity) !== DEFAULTS.bgOpacity);
      prefs.theme = changed ? "custom" : "clean";
    }
    prefs.guideRegion = ["Global", "KR"].includes(stored.guideRegion) ? stored.guideRegion : "Global";
    for (const [setting, field] of Object.entries(GUIDE_KEYS)) {
      const value = stored[setting];
      if (field === "stage") manualGuide.stage = Number.isInteger(value) && value >= 0 && value <= 24 ? value : 0;
      else if (field === "category" && ["auto", "conquest", "transcendence", "trial", "nightmare", "sanctuary"].includes(value)) manualGuide.category = value;
      else if (field === "difficulty" && ["auto", "normal", "hard", "exploration"].includes(value)) manualGuide.difficulty = value;
    }
    for (const k of ["offBoss", "offCall", "waves", "custom"]) prefs[k] = { ...(stored[k] || {}) };
  }
  locked = await a2.widgets.locked().catch(() => false);
  $(".lock").checked = locked;
  showPrefs();
  translate();
  renderBosses();
  placeWidget();
  a2.ready();
})();
