// The energy alert over the game (plugin.js sends it what to show): each
// character near or at the Odyle cap. Dragged with the mouse, a click (no
// drag) dismisses it.
// The "achievements" widget is the tracked achievements instead (below):
// dragged unless the widgets are locked, never dismissed by a click.
const box = document.querySelector(".alert");
const isAchv = a2.widget?.name === "achievements";
let alertHints = {};

function updateAlertHint() {
  if (isAchv) return;
  document.querySelector(".hint").textContent = (held() ? alertHints.lockedHint : alertHints.hint) || "";
}

a2.on("widget", (d) => {
  if (!d) return;
  if (isAchv) {
    showAchv(d);
    return;
  }
  document.querySelector(".title").textContent = d.title || "";
  alertHints = { hint: d.hint, lockedHint: d.lockedHint };
  updateAlertHint();
  document.querySelector(".lines").replaceChildren(
    ...(d.lines || []).map((line) => {
      const li = document.createElement("li");
      if (line.full) li.className = "full";
      const name = document.createElement("span");
      name.className = "name";
      name.textContent = line.name;
      const energy = document.createElement("span");
      energy.className = "energy";
      energy.textContent = line.energy;
      const note = document.createElement("span");
      note.className = "note";
      note.textContent = line.note;
      li.append(name, energy, note);
      return li;
    }),
  );
  document.title = d.title || "Odyle energy";
});

// A press becomes a drag once the pointer moves; a click without one
// dismisses (as Event Timers' icons: a drag started at once took the mouse,
// and the release never reached the page).
const DRAG_PX = 4;
let press = null;
document.addEventListener("mousedown", (e) => {
  if (e.button !== 0) return;
  if (isAchv && held()) return;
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
    a2.widget.drag().catch(() => {});
  }
});
document.addEventListener("mouseup", (e) => {
  if (e.button !== 0 || !press) return;
  press = null;
  if (isAchv) return;
  box.classList.add("leaving");
  a2.widget.post({ dismiss: true }).catch(() => {});
});

// ── Tracked achievements ───────────────────────────────────────────────────
// { title, items: [{ name, goal, nums, step, part (0-1), done, waiting }] }.
let locked = false;
let editing = false;
// Locked, all widgets or the tracker alone (Roster's Lock tracker), and the
// layout not being edited: clicks go through to the game.
let pinned = false;
const held = () => (locked || pinned) && !editing;
let card = null;
if (isAchv) {
  box.hidden = true;
  card = document.createElement("div");
  card.className = "achv";
  document.body.append(card);
  document.body.classList.add("achvBody");
}
function showAchv(d) {
  const title = document.createElement("div");
  title.className = "title";
  title.textContent = d.title || "";
  const list = document.createElement("ul");
  list.className = "achvItems";
  for (const x of d.items || []) {
    const li = document.createElement("li");
    if (x.done) li.className = "done";
    const top = document.createElement("div");
    top.className = "top";
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = x.name || "";
    const nums = document.createElement("span");
    nums.className = "nums";
    nums.textContent = x.nums || "";
    top.append(name, nums);
    const goal = document.createElement("div");
    goal.className = "goal";
    goal.textContent = [x.step, x.waiting, x.goal].filter(Boolean).join(" · ");
    const bar = document.createElement("div");
    bar.className = "bar";
    const fill = document.createElement("i");
    fill.style.width = `${Math.round(Math.max(0, Math.min(1, Number(x.part) || 0)) * 100)}%`;
    bar.append(fill);
    li.append(top, goal, bar);
    list.append(li);
  }
  card.replaceChildren(title, list);
  document.title = d.title || "Achievements";
  pinned = d.lock === true;
  document.body.classList.toggle("locked", held());
  reportArea();
}
let lastArea = "";
function reportArea() {
  if (!isAchv || typeof a2.widget.areas !== "function") return;
  const r = card.getBoundingClientRect();
  const areas = held() ? [] : [{ x: Math.floor(r.left), y: Math.floor(r.top), width: Math.ceil(r.width), height: Math.ceil(r.height) }];
  const key = JSON.stringify(areas);
  if (key === lastArea) return;
  lastArea = key;
  a2.widget.areas(areas).catch(() => {});
}
a2.on("locked", (on) => {
  locked = !!on;
  updateAlertHint();
  document.body.classList.toggle("locked", held());
  reportArea();
});
a2.on("layout", (d) => {
  editing = !!d?.editing;
  updateAlertHint();
  document.body.classList.toggle("locked", held());
  reportArea();
});

a2.ready();
// What to show, again: the plugin's first message can come before this page
// listens (on meters before 2.1.12), which left the pop-up empty.
a2.widget.post({ hello: true }).catch(() => {});
