// Heal Alert: for Clerics, a sound and a banner the moment a party member's
// HP drops under the line, and each member's HP as a bar.
const { Party } = globalThis.HealLogic;
const $ = (sel, root = document) => root.querySelector(sel);

// Events older than this are the meter's replay of what came before the
// window opened: no use for what is on now.
const STALE_MS = 5_000;
// The sound at most this often, however many members drop at once.
const SOUND_GAP_MS = 1_500;
// volume: every sound's loudness, 0-100 %.
// pin: the floating pin, "low" (only while someone is under the line, the
// default: the alert's picture since the window no longer pops up),
// "always" or "never"; pinChosen once the player has picked one.
const prefs = { line: 60, sound: "voice", volume: 100, pin: "low", pinChosen: false };
// Your own sound, as the file's bytes in base64 and its name.
let own = null; // { name, data }
// Most a file may be: the plugin's storage holds 1 MB.
const OWN_MAX = 600 * 1024;
const party = new Party();

// Only a Cleric is alerted. The meter names classes in Korean; null until
// it knows (it learns at login, or from your skills when started mid-game).
const CLERIC = "치유성";
let who = null;
let cleric = null;
a2.on("character", (c) => {
  const key = c?.name ? `${c.name}@${c.serverId}` : null;
  if (key && who && key !== who) party.clear();
  if (key) who = key;
  cleric = c?.class ? c.class === CLERIC : null;
  update();
});

// Party members' names and classes by the id their HP comes with (meter
// 2.1.18's events:party; names only for a plugin from the reviewed catalog).
let names = new Map();
a2.on("party", (members) => {
  names = new Map((Array.isArray(members) ? members : []).map((m) => [m.id, m]));
  update();
});

let lastSound = 0;
a2.on("decoded:party-hp", (d, meta) => {
  const at = meta.at || Date.now();
  if (Date.now() - at > STALE_MS) return;
  const dropped = party.update(d, at, prefs.line);
  if (dropped && cleric) alert();
  else if (cleric) warmSound();
  update();
});

// ── Alert ──────────────────────────────────────────────────────────────────
// The sound; the pin shows who (the window no longer pops up: it could take
// the game's focus on some Linux desktops, #112).
function alert() {
  const now = Date.now();
  if (now - lastSound >= SOUND_GAP_MS) {
    lastSound = now;
    playSound(prefs.sound);
  }
}

// ── Drawing ────────────────────────────────────────────────────────────────
function update() {
  party.prune(Date.now());
  const members = party.list();
  const low = cleric ? party.low(prefs.line) : [];
  // Each member's HP is drawn only on the pin (updatePin).
  $(".status").textContent =
    cleric === false ? "Not a Cleric: no alerts"
    : cleric === null ? "Waiting to learn your class"
    : members.length ? `Alert under ${prefs.line}%`
    : "No party members seen";
  $(".banner").hidden = !low.length;
  $(".banner").textContent = low.length
    ? `Heal! ${low.map((m) => `${party.list().indexOf(m) + 1}: ${Math.round(m.pct)}%`).join(" · ")}`
    : "";
  updatePin(members, low);
}

// ── The floating pin ───────────────────────────────────────────────────────
// Each party member's class, name and HP in a widget over the game: always,
// only while someone is under the line, or never. Placed in the meter's
// layout editor too, with sample members when no party is seen.
const PIN = "pin";
const PIN_WIDTH = 230;
const canPin = () => typeof a2.widgets?.open === "function";
let layoutEditing = false;
let pinOpen = false;
let pinSize = "";
let pinSent = "";
const SAMPLE = [
  { name: "Gladiator", class: "gladiator", pct: 88, state: "" },
  { name: "Templar", class: "templar", pct: 52, state: "low" },
  { name: "Sorcerer", class: "sorcerer", pct: 71, state: "mid" },
];
function pinRows(members) {
  return members.map((m, i) => {
    const who = names.get(m.id);
    return {
      name: who?.name || `#${i + 1}`,
      class: who?.class || null,
      pct: m.pct,
      state: m.hp === 0 ? "down" : m.pct < prefs.line ? "low" : m.pct < prefs.line + 20 ? "mid" : "",
    };
  });
}
async function updatePin(members, low) {
  if (!canPin()) return;
  const want = layoutEditing || prefs.pin === "always" || (prefs.pin === "low" && low.length > 0);
  if (!want) {
    if (pinOpen) {
      pinOpen = false;
      pinSize = "";
      pinSent = "";
      await a2.widgets.close(PIN).catch(() => {});
    }
    return;
  }
  const rows = members.length ? pinRows(members) : layoutEditing ? SAMPLE : [];
  const height = 30 + Math.max(1, rows.length) * 23;
  const size = `${PIN_WIDTH}x${height}`;
  if (!pinOpen || size !== pinSize) {
    pinOpen = true;
    pinSize = size;
    // The rows go with the opening, not after it: the meter keeps them for
    // the pin's page, so it shows them as it appears (a round trip sooner).
    const data = { rows, alerting: low.length > 0 };
    pinSent = JSON.stringify(data);
    const sent = a2.widgets.send(PIN, data).catch(() => {});
    await a2.widgets.open(PIN, { width: PIN_WIDTH, height }).catch(() => (pinOpen = false));
    await sent;
    return;
  }
  const data = { rows, alerting: low.length > 0 };
  const key = JSON.stringify(data);
  if (key === pinSent) return;
  pinSent = key;
  await a2.widgets.send(PIN, data).catch(() => {});
}
// The pin's window made ready at start, unseen: the first alert after a
// cold start waited for the meter to build the window and load its page.
// A widget closed is only hidden, so the alert then shows it at once. The
// page draws nothing until it has rows (widget.js), so nothing flashes.
const WARM_MS = 2500;
let warmed = false;
async function warmPin() {
  if (warmed || !canPin() || prefs.pin !== "low" || pinOpen) return;
  warmed = true;
  const height = 30 + 3 * 23;
  await a2.widgets.open(PIN, { width: PIN_WIDTH, height }).catch(() => {});
  // A live warning or layout preview may have taken over during the open.
  if (pinOpen) return;
  await a2.widgets.send(PIN, { rows: [], alerting: false, hidden: true }).catch(() => {});
  setTimeout(() => {
    // Not if an alert (or the layout editor) has opened it meanwhile.
    if (!pinOpen) a2.widgets.close(PIN).catch(() => {});
  }, WARM_MS);
}

a2.on("layout", (l) => {
  layoutEditing = !!l?.editing;
  update();
});
a2.on("widget-message", ({ data }) => {
  if (data?.open) a2.window?.show?.().catch?.(() => {});
});
a2.on("locked", (on) => {
  $(".pinLock").checked = !!on;
});

// ── Sounds ─────────────────────────────────────────────────────────────────
// Notes made with Web Audio, the voice (voice.js), or your own file. The page
// may load no audio files, so the clips are decoded from their bytes here.
const SOUNDS = {
  alarm: [
    [988, 0, 0.14, "square", 0.07], [784, 0.16, 0.14, "square", 0.07],
    [988, 0.32, 0.14, "square", 0.07], [784, 0.48, 0.14, "square", 0.07],
  ],
  chime: [[880, 0, 0.45, "sine", 0.25], [1320, 0.16, 0.5, "sine", 0.25]],
  ping: [[1760, 0, 0.3, "sine", 0.22], [1760, 0.35, 0.3, "sine", 0.14]],
};
let audio = null;
// Every sound goes out through one gain, the Volume setting: squared, so the
// slider follows how loud it sounds.
let out = null;
// An AudioContext is an audio engine of its own: on Linux a GStreamer
// pipeline with its own thread and buffers, some 40 MB, kept for the whole
// run (2026-10-29). Closed once nothing has played for IDLE_MS, made again
// for the next sound; decoded clips (AudioBuffers) work in the new one.
const IDLE_MS = 30_000;
let idleClose = null;
function audioUsed() {
  clearTimeout(idleClose);
  idleClose = setTimeout(() => {
    const ctx = audio;
    audio = null;
    out = null;
    ctx?.close().catch(() => {});
  }, IDLE_MS);
}
const gainOf = (percent) => Math.pow(Math.max(0, Math.min(100, Number(percent) || 0)) / 100, 2);
function setVolume() {
  if (out) out.gain.value = gainOf(prefs.volume);
}
const clips = new Map(); // base64 -> Promise<AudioBuffer>
function clip(base64) {
  if (!clips.has(base64)) {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    clips.set(base64, audio.decodeAudioData(bytes.buffer));
  }
  return clips.get(base64);
}
// The sound made ready before it's needed: once someone is within 20 of the
// line, the audio started and the clip decoded, so the alert only plays it
// (starting audio and decoding after a quiet spell took a moment).
function warmSound() {
  if (!party.low(Math.min(100, prefs.line + 20)).length) return;
  try {
    audio ||= new AudioContext();
    audioUsed();
    if (!out) {
      out = audio.createGain();
      out.connect(audio.destination);
      setVolume();
    }
    if (audio.state !== "running") audio.resume().catch(() => {});
    const data = prefs.sound === "voice" ? globalThis.HEAL_VOICE : prefs.sound === "own" ? own?.data : null;
    if (data) clip(data).catch(() => {});
  } catch {}
}
function playSound(name) {
  const data = name === "voice" ? globalThis.HEAL_VOICE : name === "own" ? own?.data : null;
  const notes = SOUNDS[name];
  if (!data && !notes) return;
  try {
    audio ||= new AudioContext();
    audioUsed();
    if (!out) {
      out = audio.createGain();
      out.connect(audio.destination);
      setVolume();
    }
    // Not awaited: in a hidden window WebKitGTK's resume() waits for the page
    // to be used, and a sound that waited for it stayed silent.
    if (audio.state !== "running") audio.resume().catch(() => {});
    if (data) {
      clip(data)
        .then((buffer) => {
          const src = audio.createBufferSource();
          src.buffer = buffer;
          src.connect(out);
          src.start();
        })
        // A file it can't play: the alarm, so the alert is never silent.
        .catch(() => playSound("alarm"));
      return;
    }
    for (const [freq, start, length, wave, volume] of notes) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = wave;
      osc.frequency.value = freq;
      const t = audio.currentTime + start;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(volume, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
      osc.connect(gain).connect(out);
      osc.start(t);
      osc.stop(t + length + 0.05);
    }
  } catch (e) {
    console.warn(e);
  }
}

// ── Settings ───────────────────────────────────────────────────────────────
$(".line").addEventListener("change", (e) => {
  prefs.line = Number(e.target.value);
  a2.storage.set("prefs", prefs).catch(() => {});
  update();
});
$(".sound").addEventListener("change", (e) => {
  prefs.sound = e.target.value;
  a2.storage.set("prefs", prefs).catch(() => {});
  showOwn();
  if (prefs.sound === "own" && !own) $(".file").click();
});
function showOwn() {
  $(".ownRow").hidden = prefs.sound !== "own";
  $(".ownName").textContent = own ? own.name : "none yet";
}
$(".choose").addEventListener("click", () => $(".file").click());
$(".file").addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  if (file.size > OWN_MAX) {
    $(".ownName").textContent = `Too big (${Math.round(OWN_MAX / 1024)} KB at most)`;
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    own = { name: file.name, data: String(reader.result).split(",")[1] || "" };
    showOwn();
    a2.storage.set("own", own).catch(() => ($(".ownName").textContent = "Could not keep the file"));
    playSound("own");
  };
  reader.readAsDataURL(file);
});
$(".volume").addEventListener("input", (e) => {
  prefs.volume = Number(e.target.value);
  setVolume();
  a2.storage.set("prefs", prefs).catch(() => {});
});
// Heard where the slider is let go.
$(".volume").addEventListener("change", () => playSound(prefs.sound));
$(".test").addEventListener("click", () => playSound(prefs.sound));
$(".pinMode").addEventListener("change", (e) => {
  prefs.pin = e.target.value;
  prefs.pinChosen = true;
  a2.storage.set("prefs", prefs).catch(() => {});
  update();
});
$(".pinLock").addEventListener("change", (e) => {
  a2.widgets?.lock?.(e.target.checked).catch(() => {});
});
a2.on("compact", (on) => document.body.classList.toggle("compact", !!on));

(async () => {
  const [savedPrefs, savedOwn] = await Promise.all([a2.storage.get("prefs").catch(() => null), a2.storage.get("own").catch(() => null)]);
  Object.assign(prefs, savedPrefs || {});
  delete prefs.showWindow;
  // 1.3.0 started the pin at Never: the pin now shows the alert, so once,
  // until picked here, it is on while someone is under the line.
  if (!prefs.pinChosen && prefs.pin !== "always") prefs.pin = "low";
  if (savedOwn?.data) own = savedOwn;
  $(".line").value = String(prefs.line);
  $(".sound").value = prefs.sound;
  $(".volume").value = String(prefs.volume);
  $(".pinMode").value = prefs.pin || "never";
  if (!canPin()) $(".pinRow").title = "Needs a newer meter";
  $(".pinLock").checked = canPin() ? await a2.widgets.locked().catch(() => false) : false;
  showOwn();
  update();
  a2.ready();
  setInterval(update, 500);
  warmPin();
})();
