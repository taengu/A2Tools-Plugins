// The popup: one death as the plugin's page sends it (all the text ready),
// in the style the player picked: a corner toast, a centre banner or a slim
// strip. A click opens the plugin's window; a press that moves drags it.
const $ = (s) => document.querySelector(s);
const card = $(".card");
const pin = $(".pin");
// The target pin and the popup share this page; the widget's name says which.
const isPin = a2.widget.name === "target";
if (isPin) document.body.classList.add("pinPage");
const box = isPin ? pin : card;

// The pin: the player you have selected, or nothing (it lets clicks through).
let pinShown = null;
let editing = false;
const PIN_SAMPLE = { side: "enemy", name: "NotYourSnack", icon: "icons/gladiator.png", className: "", level: "Lv 45", rank: "", cp: "170.7k", gs: "2,783" };
function renderPin(d) {
  if (d && !d.hide) pinShown = d;
  else if (d?.hide) pinShown = null;
  const show = pinShown || (editing ? PIN_SAMPLE : null);
  if (!show) {
    pin.hidden = true;
    reportArea();
    return;
  }
  pin.dataset.side = show.side || "";
  pin.style.setProperty("--bg-a", String(show.opacity ?? 1));
  for (const icon of document.querySelectorAll(".pinIcon")) {
    const on = !!show.icon && show.icon === `icons/${icon.dataset.class}.png`;
    icon.hidden = !on;
    icon.alt = on ? show.className || "" : "";
  }
  $(".pinName").textContent = show.name;
  $(".pinLevel").textContent = show.rank || show.level || "";
  $(".pinCp").textContent = show.cp;
  $(".pinCpBox").title = show.cpLabel || "";
  $(".pinGs").textContent = show.gs;
  $(".pinGsBox").title = show.gsLabel || "";
  pin.title = [show.className, show.legion, show.server].filter(Boolean).join(" · ");
  pin.hidden = false;
  reportArea();
}
a2.on("layout", (e) => {
  editing = !!e?.editing;
  if (isPin) renderPin(null);
});

a2.on("widget", (d) => {
  if (!d) return;
  if (isPin) {
    renderPin(d);
    return;
  }
  card.dataset.style = d.style || "toast";
  card.style.setProperty("--bg-a", String(d.opacity ?? 1));
  document.documentElement.style.setProperty("--scale", String(d.scale || 1));
  // An arena match found, or the Abyss time running low: a title and a
  // line, nothing of a death's.
  const notice = d.kind === "arena" || d.kind === "abyss";
  card.classList.toggle("arena", notice);
  if (notice) {
    for (const icon of document.querySelectorAll(".classIcon")) icon.hidden = true;
    $(".dismiss").setAttribute("aria-label", d.hideLabel || "Hide");
    $(".dismiss").title = d.hideLabel || "Hide";
    $(".killedBy").textContent = "";
    $(".name").textContent = d.title;
    $(".assistCount").textContent = "";
    $(".sub").textContent = d.sub;
    card.hidden = false;
    reportArea();
    return;
  }
  for (const icon of document.querySelectorAll(".classIcon")) {
    const shown = !!d.icon && d.icon === `icons/${icon.dataset.class}.png`;
    icon.hidden = !shown;
    icon.alt = shown ? d.className || "" : "";
  }
  $(".dismiss").setAttribute("aria-label", d.hideLabel || "Hide");
  $(".dismiss").title = d.hideLabel || "Hide";
  $(".killedBy").textContent = d.killedBy;
  $(".name").textContent = d.name;
  // The strip has the least room: level and legion only.
  const parts = d.style === "strip" ? [d.rank, d.level, d.legion] : [d.rank, d.className && d.level ? `${d.className} ${d.level}` : d.className || d.level, d.legion, d.server];
  $(".sub").textContent = parts.filter(Boolean).join(" · ");
  $(".cp").textContent = d.cp;
  $(".cpBox").title = d.cpLabel;
  $(".gs").textContent = d.gs;
  $(".gsBox").title = d.gsLabel;
  $(".damage").textContent = `${d.damage} ${d.dmg}`;
  $(".dps").textContent = `${d.dps} DPS`;
  $(".fight").textContent = d.fight;
  $(".extra").textContent = d.style === "banner" ? [d.assistNames, d.times].filter(Boolean).join(" · ") : d.style === "toast" ? d.assists || "" : "";
  $(".assistCount").textContent = d.style === "strip" ? d.assists || "" : "";
  card.hidden = false;
  reportArea();
});

// Only the card takes the mouse; nothing does while it is hidden.
function reportArea() {
  if (box.hidden && typeof a2.widget.areas === "function") {
    a2.widget.areas([]).catch(() => {});
    return;
  }
  if (typeof a2.widget.area !== "function") return;
  const r = box.getBoundingClientRect();
  a2.widget.area({ x: Math.max(0, Math.floor(r.left)), y: Math.max(0, Math.floor(r.top)), width: Math.ceil(r.width), height: Math.ceil(r.height) }).catch(() => {});
}
addEventListener("resize", reportArea);

const DRAG_PX = 4;
let press = null;
// The X: hide it now, without opening the window.
$(".dismiss").addEventListener("click", (e) => {
  e.stopPropagation();
  a2.widget.post({ dismiss: true }).catch(() => {});
});
box.addEventListener("mousedown", (e) => {
  if (e.button !== 0 || e.target.closest(".dismiss")) return;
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
  a2.widget.post({ open: true }).catch(() => {});
});
document.addEventListener("contextmenu", (e) => e.preventDefault());

a2.ready();
// Ready: ask for what to show, in case it was sent before this page loaded.
a2.widget.post({ hello: true }).catch(() => {});
