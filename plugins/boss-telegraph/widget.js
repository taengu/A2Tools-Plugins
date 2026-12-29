// The big text: what the plugin's page sends ({ look, items, preview }), the
// seconds counted here against the clock. Unlocked and empty, a sample box
// shows so it can be placed; a double-click opens the settings.
const stack = document.querySelector(".stack");
let locked = false;
let look = { theme: "clean", effect: "none", size: 60, fg: "#ffff00", safe: "#66ff66", bg: "#000000", bgOpacity: 0.85 };
const THEMES = ["clean", "minimal", "light", "contrast", "custom"];
// The headline's effect (widget.css, body[data-effect]): on the first call only,
// never on the countdown, so the seconds stay readable.
const EFFECTS = ["none", "pulse", "glitch", "trackingIn", "shimmer", "echo", "underline", "fire", "neon"];
let items = [];
let preview = { text: "Boss Callouts", sub: "" };

const hex = (c, a) => {
  const m = /^#([0-9a-f]{6})$/i.exec(c || "");
  if (!m) return `rgba(0, 0, 0, ${a})`;
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};
const secs = (ms) => {
  const s = ms / 1000;
  return s >= 10 ? `${Math.ceil(s)} s` : `${s.toFixed(1)} s`;
};

function style() {
  const r = document.documentElement.style;
  r.setProperty("--s", `${look.size}px`);
  r.setProperty("--fg", look.fg);
  r.setProperty("--safe", look.safe);
  r.setProperty("--bg", hex(look.bg, look.bgOpacity ?? 0.85));
  // The theme's own colours (widget.css) win over these, except for Custom.
  document.body.dataset.theme = THEMES.includes(look.theme) ? look.theme : "clean";
  document.body.dataset.effect = EFFECTS.includes(look.effect) ? look.effect : "none";
}

let lastKey = "";
function render() {
  const now = Date.now();
  const live = items.filter((x) => x.until > now);
  const list = live.length ? live : locked ? [] : [{ kind: "preview", text: preview.text, sub: preview.sub, end: 0 }];
  // Rebuilt only when the words (or the effect, so an entrance plays again on
  // picking it) change; the seconds are updated in place.
  const key = JSON.stringify([look.effect, list.map((x) => [x.kind, x.text, x.sub, !!x.end])]);
  if (key !== lastKey) {
    lastKey = key;
    stack.replaceChildren(
      ...list.map((x, i) => {
        const box = document.createElement("div");
        box.className = `box ${x.kind}${i ? " second" : ""}`;
        const big = document.createElement("div");
        big.className = "big";
        const text = document.createElement("span");
        text.className = "head";
        text.textContent = x.text;
        // The copies the effects draw (echo, glitch, shimmer) are of these words.
        text.dataset.text = x.text;
        big.append(text);
        if (x.end) {
          // "Dodge the wave: 9.0 s"
          big.append(document.createTextNode(": "));
          const s = document.createElement("span");
          s.className = "secs";
          big.append(s);
        }
        box.append(big);
        if (x.sub) {
          const sub = document.createElement("div");
          sub.className = "sub";
          sub.textContent = x.sub;
          box.append(sub);
        }
        return box;
      }),
    );
  }
  [...stack.children].forEach((box, i) => {
    const s = box.querySelector(".secs");
    if (s && list[i]) {
      const t = secs(Math.max(0, list[i].end - now));
      if (s.textContent !== t) s.textContent = t;
    }
  });
  reportArea();
  reportHeight();
  // Counting down every 100 ms only while a call shows, then once more as
  // the last ends; with none, nothing runs (it ran 10 a second, always).
  clearTimeout(countdown);
  const next = live.reduce((m, x) => Math.min(m, x.until), Infinity);
  // A countdown's end, for the plugin: its page's own timers run late
  // hidden, and "safe" is said at the end (plugin.js tickSoon).
  const edge = live.reduce((m, x) => (x.end > now && x.end < m ? x.end : m), Infinity);
  const soonest = Math.min(next, edge);
  if (soonest < Infinity) countdown = setTimeout(() => {
    if (edge < Infinity && Date.now() >= edge) a2.widget?.post?.({ edge: true }).catch(() => {});
    render();
  }, Math.max(0, Math.min(100, soonest - now)));
}
let countdown = 0;

let lastHeight = "";
function reportHeight() {
  // The stack includes both cards, their gap and the outer padding.
  const height = stack.offsetHeight + 1; // Offset height rounds fractional CSS pixels.
  const key = `${look.size}:${height}`;
  if (key === lastHeight) return;
  lastHeight = key;
  a2.widget.post({ contentHeight: height, fontSize: look.size }).catch(() => {});
}

// Only the boxes take the mouse; around them clicks go through to the game.
let lastArea = "";
function reportArea() {
  const rs = [...stack.children].map((b) => b.getBoundingClientRect());
  const areas = rs.map((r) => ({ x: Math.floor(r.left), y: Math.floor(r.top), width: Math.ceil(r.width), height: Math.ceil(r.height) }));
  const key = JSON.stringify(areas);
  if (key === lastArea) return;
  lastArea = key;
  if (typeof a2.widget.areas === "function") a2.widget.areas(areas).catch(() => {});
  else if (typeof a2.widget.area === "function") {
    const r = areas[0] || { x: 0, y: 0, width: 1, height: 1 };
    a2.widget.area(r).catch(() => {});
  }
}

// An entrance effect done, the boxes measured again for the mouse.
stack.addEventListener("animationend", () => reportArea());

a2.on("widget", (d) => {
  if (!d) return;
  look = { ...look, ...(d.look || {}) };
  items = Array.isArray(d.items) ? d.items : [];
  if (d.preview) preview = d.preview;
  // The host may have reopened this page at its initial height.
  lastHeight = "";
  style();
  render();
});
a2.on("locked", (on) => {
  locked = !!on;
  render();
});

// A press becomes a drag once the pointer moves, so a double-click still
// reaches the page.
const DRAG_PX = 4;
const DOUBLE_MS = 400;
let press = null;
let lastClick = 0;
stack.addEventListener("mousedown", (e) => {
  if (e.button !== 0 || locked || !e.target.closest(".box")) return;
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

style();
// First drawn here, once everything it uses is declared: drawn above
// reportArea's lastArea, it threw (0.2.3) and the rest never ran, so the
// sample box stayed, deaf to Lock, Test and dragging.
render();
a2.ready();
