// The floating pin: what the plugin's page sends it ({ rows, alerting }),
// dragged by the pin unless locked (then clicks go through to the game); a
// double-click opens Heal Alert's window. Locked in its settings, or with a
// double-click in the meter's layout editor.
const pin = document.querySelector(".pin");
const list = document.querySelector(".rows");
const empty = document.querySelector(".empty");
let locked = false;
let editing = false;

a2.on("widget", (d) => {
  if (!d) return;
  // Opened unseen to be ready (plugin.js warmPin): nothing drawn.
  document.body.classList.toggle("unseen", !!d.hidden);
  const rows = Array.isArray(d.rows) ? d.rows : [];
  while (list.children.length < rows.length) {
    const li = document.createElement("li");
    li.innerHTML = '<img alt="" /><span class="who"><span class="fill"></span><span class="name"></span></span><span class="pct"></span>';
    list.append(li);
  }
  while (list.children.length > rows.length) list.lastChild.remove();
  rows.forEach((r, i) => {
    const li = list.children[i];
    li.className = r.state || "";
    const img = li.querySelector("img");
    const src = r.class ? `icons/${r.class}.png` : "";
    if (img.getAttribute("src") !== src) {
      if (src) img.src = src; else img.removeAttribute("src");
    }
    img.className = src ? "" : "none";
    li.querySelector(".name").textContent = r.name;
    li.querySelector(".fill").style.width = `${Math.max(0, Math.min(100, r.pct))}%`;
    li.querySelector(".pct").textContent = r.state === "down" ? "down" : `${Math.round(r.pct)}%`;
  });
  empty.hidden = rows.length > 0;
  document.body.classList.add("ready");
  pin.classList.toggle("alerting", !!d.alerting);
  reportArea();
});
a2.on("locked", (on) => {
  locked = !!on;
  document.body.classList.toggle("locked", locked && !editing);
});
// The layout editor: movable whatever the lock.
a2.on("layout", (l) => {
  editing = !!l?.editing;
  document.body.classList.toggle("locked", locked && !editing);
});

// Only the pin takes the mouse.
let lastArea = "";
function reportArea() {
  if (typeof a2.widget.area !== "function") return;
  // Warming unseen (plugin.js warmPin): it takes no clicks.
  const r = document.body.classList.contains("unseen") ? { left: 0, top: 0, width: 1, height: 1 } : pin.getBoundingClientRect();
  const area = { x: Math.max(0, Math.floor(r.left)), y: Math.max(0, Math.floor(r.top)), width: Math.ceil(r.width), height: Math.ceil(r.height) };
  const key = JSON.stringify(area);
  if (key === lastArea) return;
  lastArea = key;
  a2.widget.area(area).catch(() => {});
}
addEventListener("resize", () => {
  lastArea = "";
  reportArea();
});

// A press becomes a drag once the pointer moves, so a double-click still
// reaches the page (as Ping's pill).
const DRAG_PX = 4;
const DOUBLE_MS = 400;
let press = null;
let lastClick = 0;
pin.addEventListener("mousedown", (e) => {
  if (e.button !== 0 || (locked && !editing)) return;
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

reportArea();
a2.ready();
