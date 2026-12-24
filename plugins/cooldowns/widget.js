// A widget: a bar of icons (what the plugin's page sends it: { look, slots }),
// the crowd control banner ({ kind: "control" }) or your HP and mana
// ({ kind: "vitals" }) or one pinned buff ({ kind: "pin" }). Timed here against the clock, dragged unless locked;
// a double-click opens the settings.
const grid = document.querySelector(".grid");
let locked = false;
// The meter's Edit layout: placed as if unlocked.
let editing = false;
const held = () => locked && !editing;
let mode = "bar";
let look = { size: 42, direction: "right", opacity: 1, numbers: true, readyGlow: true, ring: false, show: "cooling", style: "square" };
let slots = [];
const nodes = new Map(); // key -> { el, slot, wasCooling }

const fmt = (ms) => {
  const s = ms / 1000;
  if (s >= 60) return `${Math.ceil(s / 60)}m`;
  if (s >= 10) return String(Math.ceil(s));
  return s.toFixed(1);
};

// The parts of an icon: the picture, the cooldown's sweep and ring, the
// buff's ring and bar, a timer bar's fill and name, and the numbers.
const PARTS = ["art", "sweep", "cring", "ring", "bar", "tfill", "label", "num cdNum", "num buffNum", "num chNum", "num stNum"];

function build() {
  if (mode !== "bar") return;
  document.documentElement.style.setProperty("--s", `${look.size}px`);
  document.documentElement.style.setProperty("--gap", `${Math.round(look.size * 0.08) + 2}px`);
  document.documentElement.style.setProperty("--rh", `${Math.max(20, Math.round(look.size * 0.6))}px`);
  grid.style.setProperty("--timer-paint", look.timerPaint || "");
  const style = look.style || "square";
  grid.className = `grid ${look.direction} style-${style}${style === "round" && look.numberAt === "under" ? " numUnder" : ""}${look.timerFill === "fill" ? " fillUp" : ""}${look.glow ? " glowReady" : ""}`;
  document.body.classList.toggle("noNumbers", !look.numbers);
  document.body.classList.toggle("ringMode", !!look.ring);
  // Out of combat the icons fade, unless they are unlocked to be placed.
  grid.style.opacity = look.away && held() ? "0" : String(look.opacity ?? 1);
  const keep = new Set(slots.map((s) => s.key));
  for (const [key, n] of nodes) {
    if (!keep.has(key)) {
      n.el.remove();
      nodes.delete(key);
    }
  }
  for (const s of slots) {
    let n = nodes.get(s.key);
    if (!n) {
      const el = document.createElement("div");
      el.className = "slot";
      for (const c of PARTS) {
        const part = document.createElement(c.startsWith("num") || c === "label" ? "span" : "div");
        part.className = c;
        el.append(part);
      }
      n = { el, art: el.querySelector(".art"), wasCooling: false, filter: "" };
      nodes.set(s.key, n);
    }
    n.slot = s;
    // From icons.js: on Linux a file path set from a script shows nothing.
    const url = s.icon && window.COOLDOWN_ICONS?.[s.icon];
    n.art.style.backgroundImage = url ? `url("${url}")` : "";
    const label = n.el.querySelector(".label");
    if (label && label.textContent !== (s.name || "")) label.textContent = s.name || "";
    grid.append(n.el);
  }
  tick();
}

function tick() {
  if (mode === "control") return tickControl();
  if (mode === "vitals") return tickVitals();
  if (mode === "pin") return tickPin();
  const now = Date.now();
  const fillUp = look.timerFill === "fill";
  for (const n of nodes.values()) {
    const s = n.slot;
    const el = n.el;
    const cooling = s.cdEnd > now;
    const buffing = s.buffEnd > now;
    // Charges (a skill's variant with them): how many there are now, one
    // back every chPer ms until chFull; the count shows while there are any.
    // None while locked (chLock: the last used, none back until all are).
    const charges = !s.chMax || s.chLock > now ? 0 : s.chMax - Math.min(s.chMax, Math.ceil(Math.max(0, s.chFull - now) / s.chPer));
    const recharging = !!s.chMax && charges < s.chMax;
    // A skill can be usable while a spent charge is still coming back.
    // Show that next charge's timer without changing its ready-flash state.
    const timing = cooling || recharging;
    const end = cooling ? s.cdEnd : s.chFull - (s.chMax - charges - 1) * s.chPer;
    const start = cooling ? s.cdStart : end - s.chPer;
    el.classList.toggle("cooling", timing);
    el.classList.toggle("buffing", buffing);
    el.classList.toggle("both", timing && buffing);
    // A skill that can be used: glows, with Glow while ready.
    el.classList.toggle("ready", !s.buff && !cooling);
    // Still usable (a charge left): a lighter sweep, so it doesn't look
    // like a skill on cooldown.
    el.classList.toggle("charged", !cooling && recharging);
    const chNum = el.querySelector(".chNum");
    const chText = s.chMax && charges ? String(charges) : "";
    if (chNum.textContent !== chText) chNum.textContent = chText;
    // A buff's stacks, from two.
    const stNum = el.querySelector(".stNum");
    const stText = buffing && s.stacks >= 2 ? String(s.stacks) : "";
    if (stNum && stNum.textContent !== stText) stNum.textContent = stText;
    const active = cooling || buffing || recharging || s.always;
    // Settings' Show skill icons: while on cooldown (as a buff, while on
    // you), when ready (a charge left counts; its place kept while it
    // cools, so the others don't move with each cast), or always.
    const when = s.buff ? "cooling" : look.show;
    const shown = when === "always" || (when === "ready" ? !cooling : active);
    el.hidden = !shown && held() && when !== "ready";
    el.classList.toggle("vanish", !shown && held() && when === "ready");
    // Ready, in "when ready", is the point: not dimmed.
    el.classList.toggle("idle", !active && when !== "ready");
    const cdNum = el.querySelector(".cdNum");
    // How much of the cooldown is left, 0-1 (a timer bar's fill).
    let fill = 1;
    if (timing) {
      const total = Math.max(1, end - start);
      fill = Math.max(0, Math.min(1, (end - now) / total));
      el.style.setProperty("--p", `${Math.min(360, ((end - now) / total) * 360)}deg`);
      cdNum.textContent = fmt(end - now);
    } else {
      cdNum.textContent = "";
    }
    // How much of the buff is left, 0-1: the bar, or the ring around the
    // icon, drains with it.
    let left = 1;
    if (buffing) {
      const total = Math.max(1, s.buffEnd - s.buffStart);
      left = Math.max(0, Math.min(1, (s.buffEnd - now) / total));
      el.style.setProperty("--w", `${left * 100}%`);
      el.style.setProperty("--r", `${left * 360}deg`);
      el.querySelector(".buffNum").textContent = fmt(s.buffEnd - now);
      if (!timing) fill = left;
    }
    // A timer bar: what is left drains (or what has passed fills); a ready
    // skill's is full.
    const f = timing || buffing ? (fillUp ? 1 - fill : fill) : 1;
    el.style.setProperty("--f", `${(f * 100).toFixed(1)}%`);
    el.style.setProperty("--fn", f.toFixed(3));
    // A buff kept on screen while it isn't on you: near black. With the
    // ring, a buff's own icon dims and greys as it runs out.
    // (A boolean: toggle() with undefined flips the class at every tick.)
    const off = !!s.buff && !buffing;
    el.classList.toggle("off", off);
    const fade = 1 - left;
    const filter = off
      ? "grayscale(1) brightness(0.3)"
      : look.ring && s.buff && buffing
        ? `grayscale(${(fade * 0.85).toFixed(2)}) brightness(${(1 - fade * 0.55).toFixed(2)})`
        : "";
    if (filter !== n.filter) {
      n.filter = filter;
      n.art.style.filter = filter;
    }
    // Ready again: a flash.
    if (n.wasCooling && !cooling && look.readyGlow && !el.hidden) {
      el.classList.remove("flash");
      void el.offsetWidth;
      el.classList.add("flash");
    }
    n.wasCooling = cooling;
  }
  reportArea();
}
// Something counting down (a cooldown, buff, charge, control or pin), or
// just ended (the ready flash, the last redraw): only then the 100 ms tick.
// Idle, it redrew 10 times a second for nothing; the plugin's messages
// still redraw at once (a2.on "widget" below).
const ENDED_MS = 400;
function counting(now) {
  const t = now - ENDED_MS;
  if (mode === "control") return !!control?.cc && control.cc.end > t;
  if (mode === "vitals") return (vit?.buffs || []).some((b) => b.end > t);
  if (mode === "pin") return !!pin && pin.end > t;
  return slots.some((s) => s.cdEnd > t || s.buffEnd > t || (!!s.chMax && s.chFull > t));
}
setInterval(() => {
  if (counting(Date.now())) tick();
}, 100);
// And at the moment the next time runs out, not up to 100 ms after it: a
// skill shows ready when it is (Hirai).
let edgeTimer = null;
function nextEdge(now) {
  let next = Infinity;
  for (const s of slots) {
    for (const t of [s.cdEnd, s.buffEnd, s.chMax ? s.chFull : 0]) if (t > now && t < next) next = t;
  }
  if (control?.cc?.end > now) next = Math.min(next, control.cc.end);
  if (pin?.end > now) next = Math.min(next, pin.end);
  return next;
}
function edgeSoon() {
  clearTimeout(edgeTimer);
  const now = Date.now();
  const wait = nextEdge(now) - now;
  if (wait < 100) edgeTimer = setTimeout(() => {
    tick();
    // The plugin's alerts, at the moment (its own timers run late hidden).
    a2.widget?.post?.({ edge: true }).catch(() => {});
    edgeSoon();
  }, Math.max(0, wait) + 1);
}
setInterval(edgeSoon, 50);
// Text set only when it differs: setting the same text still redid the layout.
function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

// ---- The crowd control banner ------------------------------------------------

let control = null; // what the plugin last sent
let ccEl = null;
function controlEl() {
  if (ccEl) return ccEl;
  ccEl = document.createElement("div");
  ccEl.className = "cc";
  ccEl.innerHTML = '<div class="ccIcon"></div><div class="ccText"><div class="ccName"></div><div class="ccTime"></div></div><div class="ccLine"><i></i></div>';
  document.body.append(ccEl);
  return ccEl;
}
// "1.7 seconds", in the meter's language (its decimal comma too).
function secondsText(ms) {
  const s = Math.max(0, ms) / 1000;
  let n;
  try {
    n = s.toLocaleString(control?.lang || "en", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  } catch {
    n = s.toFixed(1);
  }
  return String(control?.secs || "{s} seconds").replace("{s}", n);
}
function tickControl() {
  if (!control) return;
  const el = controlEl();
  const now = Date.now();
  el.style.setProperty("--k", String(control.scale || 1));
  const cc = control.cc && control.cc.end > now ? control.cc : null;
  // Unlocked, a stand-in shows where it goes.
  const shown = cc || (!held() && control.sample);
  el.hidden = !shown;
  el.classList.toggle("sample", !cc);
  if (shown) {
    const it = cc || control.sample;
    el.style.setProperty("--cc-paint", it.paint || "");
    el.style.setProperty("--cc-glow", it.glow || "");
    const icon = el.querySelector(".ccIcon");
    const url = it.icon ? `url("${it.icon}")` : "";
    if (icon.style.backgroundImage !== url) icon.style.backgroundImage = url;
    const name = el.querySelector(".ccName");
    if (name.textContent !== it.label) name.textContent = it.label;
    const left = cc ? cc.end - now : 1700;
    el.querySelector(".ccTime").textContent = secondsText(left);
    const total = cc ? Math.max(1, cc.end - cc.start) : 2500;
    el.style.setProperty("--w", `${Math.max(0, Math.min(1, left / total)) * 100}%`);
  }
  reportArea();
}

// ---- Your HP and mana ----------------------------------------------------------

let vit = null;
let vitEl = null;
function vitalsEl() {
  if (vitEl) return vitEl;
  vitEl = document.createElement("div");
  vitEl.className = "vit";
  vitEl.innerHTML = ["hp", "mp", "fp"].map((k) => `<div class="vbar ${k}"><i></i><b></b><span></span></div>`).join("") + '<div class="vbuffs"></div>';
  document.body.append(vitEl);
  return vitEl;
}
function tickVitals() {
  if (!vit) return;
  const el = vitalsEl();
  const now = Date.now();
  for (const key of ["hp", "mp", "fp"]) {
    const row = el.querySelector(`.vbar.${key}`);
    const r = vit.res?.[key];
    const p = r && r.max > 0 ? Math.max(0, Math.min(1, r.v / r.max)) : null;
    row.hidden = key === "fp" && vit.look?.third !== "fp";
    const height = vit.look?.heights?.[key];
    const cssHeight = Number.isFinite(height) ? height + "px" : "";
    if (row.style.height !== cssHeight) row.style.height = cssHeight;
    row.style.setProperty("--f", `${p == null ? 0 : (p * 100).toFixed(1)}%`);
    row.classList.toggle("unknown", p == null);
    setText(row.querySelector("b"), vit.words?.[key] || key.toUpperCase());
    setText(row.querySelector("span"), vit.look?.numbers ? (p == null ? "—" : Math.round(p * 100) + "%") : "");
  }
  const box = el.querySelector(".vbuffs");
  box.hidden = !vit.look?.showBuffs;
  // Their way (left, right, down, up) and the room kept for them.
  const dir = ["left", "right", "down", "up"].includes(vit.look?.buffsDir) ? vit.look.buffsDir : "left";
  const cls = `vbuffs dir-${dir}`;
  if (box.className !== cls) box.className = cls;
  const h = vit.look?.buffsHeight > 0 ? `${vit.look.buffsHeight}px` : "";
  if (box.style.height !== h) box.style.height = h;
  const buffs = (vit.buffs || []).filter((b) => b.end > now);
  while (box.children.length > buffs.length) box.lastChild.remove();
  while (box.children.length < buffs.length) {
    const b = document.createElement("div");
    b.className = "vb";
    b.innerHTML = "<i></i><span class=\"t\"></span><span class=\"st\"></span>";
    box.append(b);
  }
  buffs.forEach((b, i) => {
    const node = box.children[i];
    const url = b.icon && window.COOLDOWN_ICONS?.[b.icon];
    const bg = url ? `url("${url}")` : "";
    const art = node.querySelector("i");
    if (art.style.backgroundImage !== bg) art.style.backgroundImage = bg;
    node.querySelector(".t").textContent = fmt(b.end - now);
    node.querySelector(".st").textContent = b.stacks >= 2 ? String(b.stacks) : "";
    node.style.setProperty("--w", `${Math.max(0, Math.min(1, (b.end - now) / Math.max(1, b.end - b.start))) * 100}%`);
  });
  reportArea();
}

// ---- A pinned buff -------------------------------------------------------------

let pin = null;
let pinEl = null;
function pinNode() {
  if (pinEl) return pinEl;
  pinEl = document.createElement("div");
  pinEl.className = "pin";
  pinEl.innerHTML = '<i></i><span class="st"></span><span class="t"></span>';
  document.body.append(pinEl);
  return pinEl;
}
// Shown while the buff is on you; greyed while it isn't, if it keeps
// showing; and while unlocked, so it can be placed.
function tickPin() {
  if (!pin) return;
  const el = pinNode();
  const now = Date.now();
  const on = pin.end > now;
  const url = pin.icon && window.COOLDOWN_ICONS?.[pin.icon];
  const bg = url ? `url("${url}")` : "";
  const art = el.querySelector("i");
  if (art.style.backgroundImage !== bg) art.style.backgroundImage = bg;
  if (el.title !== (pin.name || "")) el.title = pin.name || "";
  el.hidden = !on && !pin.always && held();
  el.classList.toggle("off", !on);
  el.style.opacity = pin.away && held() ? "0" : "";
  setText(el.querySelector(".t"), on ? fmt(pin.end - now) : "");
  setText(el.querySelector(".st"), on && pin.stacks >= 2 ? String(pin.stacks) : "");
  el.style.setProperty("--w", on ? `${Math.max(0, Math.min(1, (pin.end - now) / Math.max(1, pin.end - pin.start))) * 100}%` : "0%");
  reportArea();
}

// Latency probe (a development meter, see plugin.js): from the record's read
// to this bar drawing what it changed, the frame after it came.
let probeDrawn = [];
let probeTimer = null;
let probeLast = null;
function probeDraw(read) {
  if (read === probeLast) return;
  probeLast = read;
  requestAnimationFrame(() => {
    probeDrawn.push(Date.now() - read);
    probeTimer ??= setInterval(() => {
      if (!probeDrawn.length) return;
      const s = probeDrawn.sort((a, b) => a - b);
      const q = (f) => s[Math.min(s.length - 1, Math.floor(f * s.length))];
      a2.log?.(`latency: read->drawn on a bar: n ${s.length} median ${q(0.5)} p95 ${q(0.95)} max ${s[s.length - 1]} ms`);
      probeDrawn = [];
    }, 15_000);
  });
}

a2.on("widget", (d) => {
  if (!d) return;
  if (typeof d.probe === "number") probeDraw(d.probe);
  if (d.kind === "control" || d.kind === "vitals" || d.kind === "pin") {
    if (mode !== d.kind) {
      mode = d.kind;
      document.body.classList.add(`mode-${mode}`);
      grid.hidden = true;
    }
    if (mode === "control") control = d;
    else if (mode === "pin") pin = d;
    else vit = d;
  } else {
    look = { ...look, ...(d.look || {}) };
    slots = d.slots || [];
  }
  if (d.asked && JSON.stringify(d.asked) !== JSON.stringify(asked)) {
    asked = d.asked;
    roomSoon();
  }
  if (mode === "bar") build();
  else tick();
});

// Tells the plugin how much room the page really has given the window size (see fits in plugin.js)
let asked = null;
let roomTimer = null;
let lastRoom = "";
function roomSoon() {
  clearTimeout(roomTimer);
  roomTimer = setTimeout(reportRoom, 200);
}
function reportRoom() {
  if (!asked) return;
  const r = document.documentElement.getBoundingClientRect();
  const room = { width: Math.round(r.width * 100) / 100, height: Math.round(r.height * 100) / 100 };
  const key = JSON.stringify([room, asked]);
  if (key === lastRoom) return;
  lastRoom = key;
  a2.widget.post({ room, asked }).catch(() => {});
}
window.addEventListener?.("resize", roomSoon);
const relock = () => {
  document.body.classList.toggle("locked", held());
  build();
  tick();
};
a2.on("locked", (on) => {
  locked = !!on;
  relock();
});
a2.on("layout", (d) => {
  editing = !!d?.editing;
  relock();
});

// Only what shows takes the mouse; clicks beside it go through to the game
// (meter 2.0.70 on, Linux).
let lastArea = "";
function reportArea() {
  if (typeof a2.widget.area !== "function") return;
  let rs;
  if (mode === "control") rs = ccEl && !ccEl.hidden ? [ccEl.getBoundingClientRect()] : [];
  else if (mode === "vitals") rs = vitEl ? [vitEl.getBoundingClientRect()] : [];
  else if (mode === "pin") rs = pinEl && !pinEl.hidden ? [pinEl.getBoundingClientRect()] : [];
  else rs = [...nodes.values()].filter((n) => !n.el.hidden && !n.el.classList.contains("vanish")).map((n) => n.el.getBoundingClientRect());
  let area = { x: 0, y: 0, width: 1, height: 1 };
  if (rs.length) {
    const x = Math.max(0, Math.floor(Math.min(...rs.map((r) => r.left))));
    const y = Math.max(0, Math.floor(Math.min(...rs.map((r) => r.top))));
    area = { x, y, width: Math.ceil(Math.max(...rs.map((r) => r.right)) - x), height: Math.ceil(Math.max(...rs.map((r) => r.bottom)) - y) };
  }
  const key = JSON.stringify(area);
  if (key === lastArea) return;
  lastArea = key;
  a2.widget.area(area).catch(() => {});
}

// A press becomes a drag once the pointer moves, so a double-click still
// reaches the page (as Event Timers' icons do).
const DRAG_PX = 4;
const DOUBLE_MS = 400;
let press = null;
let lastClick = 0;
document.addEventListener("mousedown", (e) => {
  if (e.button !== 0 || held() || !e.target.closest?.(".slot, .cc, .vit, .pin")) return;
  e.preventDefault();
  press = { x: e.screenX, y: e.screenY };
});
document.addEventListener("mousemove", (e) => {
  if (!press) return;
  if (!(e.buttons & 1)) {
    press = null;
    return;
  }
  if (Math.abs(e.screenX - press.x) + Math.abs(e.screenY - press.y) >= DRAG_PX) {
    press = null;
    lastClick = 0;
    a2.widget.drag().catch(() => {});
  }
});
document.addEventListener("mouseup", (e) => {
  if (e.button !== 0 || !press) return;
  press = null;
  const now = Date.now();
  if (now - lastClick <= DOUBLE_MS) {
    lastClick = 0;
    a2.widget.post({ open: true }).catch(() => {});
  } else {
    lastClick = now;
  }
});
document.addEventListener("contextmenu", (e) => e.preventDefault());

a2.ready();
// What to show, again: a widget just opened missed what was sent while its
// page loaded (meters before 2.1.12), and stayed empty until the next
// cooldown or buff changed (#130).
a2.widget.post({ hello: true }).catch(() => {});
