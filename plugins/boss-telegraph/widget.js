// The big text: what the plugin's page sends ({ look, items, preview }), the
// seconds counted here against the clock. Unlocked and empty, a sample box
// shows so it can be placed; a double-click opens the settings.
const stack = document.querySelector(".stack");
const temporary = new URLSearchParams(location.search).get("preview") === "1";
let previewStart = 0;
let locked = false;
let look = { theme: "clean", effect: "neon", size: 60, fg: "#ffff00", safe: "#66ff66", bg: "#000000", bgOpacity: 0.85 };
let items = [];
let inlinePreview = false;
let preview = { text: "Boss Callouts", sub: "" };
const cards = CalloutView.create(stack, { fit: true });

function render() {
  const now = Date.now();
  // A message can render before the due timer and replace it.
  if (!temporary && now >= countdownEdge) {
    countdownEdge = Infinity;
    a2.widget?.post?.({ edge: true }).catch(() => {});
  }
  const live = items.filter((x) => x.until > now);
  const list = live.length ? live : locked || temporary ? [] : [{ kind: "preview", text: preview.text, sub: preview.sub, end: 0 }];
  cards.render(look, list, now);
  reportArea();
  reportHeight();
  // Counting down every 100 ms only while a call shows, then once more as
  // the last ends; with none, nothing runs (it ran 10 a second, always).
  clearTimeout(countdown);
  const next = live.reduce((m, x) => Math.min(m, x.until), Infinity);
  // A countdown's end, for the plugin: its page's own timers run late
  // hidden, and "safe" is said at the end (plugin.js tickSoon).
  countdownEdge = live.reduce((m, x) => (x.end > now && x.end < m ? x.end : m), Infinity);
  const soonest = Math.min(next, countdownEdge);
  if (soonest < Infinity) countdown = setTimeout(render, Math.max(0, Math.min(100, soonest - now)));
}
let countdown = 0;
let countdownEdge = Infinity;

let lastHeight = "";
function reportHeight() {
  if (temporary || inlinePreview) return;
  // Measure at the selected font size even if the renderer fitted the cards
  // to the current viewport while waiting for the host to grow it.
  const height = cards.preferredHeight();
  const key = `${look.size}:${height}`;
  if (key === lastHeight) return;
  lastHeight = key;
  a2.widget.post({ contentHeight: height, fontSize: look.size }).catch(() => {});
}

// Only the boxes take the mouse; around them clicks go through to the game.
let lastArea = "";
function reportArea() {
  if (temporary) return;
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
stack.addEventListener("animationend", reportArea);
window.addEventListener("resize", () => { cards.fit(); reportArea(); });

a2.on("widget-preview-start", ({ at }) => { previewStart = at; });

a2.on("widget", (d) => {
  if (!d) return;
  look = { ...look, ...(d.look || {}) };
  inlinePreview = d.inlinePreview === true;
  if (temporary && d.test) {
    const start = previewStart || Date.now();
    const { countdown, ...item } = d.test;
    items = [{ ...item, start, end: countdown ? start + countdown : 0, until: start + 5000 }];
  } else {
    items = Array.isArray(d.items) ? d.items : [];
  }
  if (d.preview) preview = d.preview;
  // The host may have reopened this page at its initial height.
  lastHeight = "";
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

// First drawn here, once everything it uses is declared: drawn above
// reportArea's lastArea, it threw (0.2.3) and the rest never ran, so the
// sample box stayed, deaf to Lock, Test and dragging.
render();
a2.ready();
