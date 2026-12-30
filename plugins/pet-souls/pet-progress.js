// Souls a pet needs to go from level N to N + 1. The first is inferred: 26
// pets at level 0 held 1 to 4 souls, none 5 or more.
const NEEDED = [5, 25, 75];
const MAX_LEVEL = NEEDED.length;

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};
// The way to level 3 in its three steps (5, 25 and 75 souls): the steps
// done full, the current one by its souls, the count beside it.
function stepsOf(p) {
  const souls = el("span", "souls");
  const steps = el("span", "steps");
  steps.title = p.target
    ? (p.words ? farmFormat(p.words.towards, p.points, p.target, p.level + 1) : `${p.points}/${p.target} souls toward level ${p.level + 1}`)
    : levelTitle(p);
  for (let l = 0; l < MAX_LEVEL; l += 1) {
    const step = el("i");
    const fill = l < p.level ? 1 : l === p.level && p.target ? p.points / p.target : 0;
    step.style.setProperty("--f", `${Math.min(100, fill * 100)}%`);
    steps.append(step);
  }
  souls.append(steps, el("span", "count", p.target ? `${p.points}/${p.target}` : (p.words?.max ?? "MAX")));
  return souls;
}

function levelRing(p) {
  const NS = "http://www.w3.org/2000/svg";
  const box = document.createElement("span");
  box.className = "ring";
  box.title = levelTitle(p);
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 36 36");
  svg.setAttribute("aria-hidden", "true");
  const circle = (cls, part) => {
    const c = document.createElementNS(NS, "circle");
    c.setAttribute("class", cls);
    c.setAttribute("cx", "18");
    c.setAttribute("cy", "18");
    c.setAttribute("r", "15");
    c.setAttribute("pathLength", "100");
    if (part != null) c.setAttribute("stroke-dasharray", `${part} 100`);
    return c;
  };
  svg.append(circle("track"), circle("arc", Math.round(Math.min(1, p.progress) * 100)));
  const n = document.createElement("b");
  n.textContent = String(Math.min(p.level, MAX_LEVEL));
  box.append(svg, n);
  return box;
}

const levelTitle = (p) => p.words ? farmFormat(p.words.levelShort, Math.min(p.level, MAX_LEVEL)) : `Level ${Math.min(p.level, MAX_LEVEL)}`;
const leftTitle = (p) => (p.target ? (p.words ? `${p.left} ${p.words.toMax}` : `${p.left} souls to level 3`) : "");

const LAYOUTS = {
  // A card: the level ring, the name and the souls left in its corner, and
  // under them the three steps.
  cards(p, flags, nameOf) {
    const li = el("li");
    const left = el("span", "left");
    if (p.target) left.append(el("b", "", String(p.left)), ` ${p.words?.left ?? "left"}`);
    left.title = leftTitle(p);
    const top = el("div", "line");
    top.append(nameOf(p, flags), left);
    const main = el("div", "main");
    main.append(top, stepsOf(p));
    li.append(levelRing(p), main);
    return li;
  },
  // A card that fills with the souls toward the next level: its genus icon,
  // its level as dots, the souls left large.
  filled(p, flags, nameOf) {
    const li = el("li");
    li.style.setProperty("--p", `${Math.min(100, p.progress * 100)}%`);
    const main = el("div", "main");
    const sub = el("div", "line sub");
    const pips = el("span", "pips");
    pips.title = levelTitle(p);
    for (let l = 0; l < MAX_LEVEL; l += 1) pips.append(el("i", l < p.level ? "on" : ""));
    sub.append(pips, el("span", "count", p.target ? `${p.points}/${p.target}` : (p.words?.max ?? "MAX")));
    if (p.genus) sub.append(el("span", "genusName", (p.genusLabel ?? genusName(p.genus))));
    const top = el("div", "line");
    top.append(nameOf(p, flags, { genus: false }));
    main.append(top, sub);
    const left = el("span", "left");
    if (p.target) left.append(el("b", "", String(p.left)), el("small", "", p.words?.toMax ?? "to Lv 3"));
    left.title = leftTitle(p);
    li.append(genusIcon(p.genus), main, left);
    return li;
  },
  // One line: the level ring, the name, the three steps, the souls left.
  rows(p, flags, nameOf) {
    const li = el("li");
    const left = el("span", "left", p.target ? String(p.left) : "");
    left.title = leftTitle(p);
    li.append(levelRing(p), nameOf(p, flags), stepsOf(p), left);
    return li;
  },
  // The table as it was: level, name, a bar of the souls toward the next
  // level, the souls left.
  classic(p, flags, nameOf) {
    const li = el("li");
    const bar = el("span", "bar");
    const fill = el("span");
    fill.style.width = `${Math.min(100, p.progress * 100)}%`;
    bar.append(fill, el("span", "count", p.target ? `${p.points}/${p.target}` : ""));
    const left = el("span", "left", p.target ? String(p.left) : "");
    left.title = leftTitle(p);
    li.append(el("span", "level", p.level >= MAX_LEVEL ? (p.words?.max ?? "MAX") : (p.words ? levelTitle(p) : `Lv ${p.level}`)), nameOf(p, flags), bar, left);
    return li;
  },
};
const LAYOUT_NAMES = { cards: "Cards", filled: "Filled cards", rows: "Rows", classic: "Classic" };

// Each genus's mark: an eye (Cogni), a paw (Fera), a leaf (Natura), a
// spiral (Varian).
const GENUS_ICONS = {
  cogni: "M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Zm9.5 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  fera: "M12 13c-3 0-5.5 3-5.5 5.2 0 1.6 1.4 2.3 2.8 2.3 1.2 0 1.8-.6 2.7-.6s1.5.6 2.7.6c1.4 0 2.8-.7 2.8-2.3C17.5 16 15 13 12 13ZM5 11.5a2 2.4 0 1 0 0 .01M19 11.5a2 2.4 0 1 0 0 .01M9 7a2 2.5 0 1 0 0 .01M15 7a2 2.5 0 1 0 0 .01",
  natura: "M5 19C5 10 10 5 20 4c0 9-5 15-13 15m-2 0 8-8",
  varian: "M12 12m-1 0a1 1 0 1 1 2 0 3 3 0 1 1-6 0 5 5 0 1 1 10 0 7 7 0 1 1-14 0 9 9 0 0 1 9-9",
};
function genusIcon(genus) {
  const NS = "http://www.w3.org/2000/svg";
  const box = el("span", "icon");
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", GENUS_ICONS[genus] || "M12 12m-4 0a4 4 0 1 0 8 0 4 4 0 1 0-8 0");
  svg.append(path);
  box.append(svg);
  return box;
}

// A pet's level in a ring of its genus colour, the ring filling with the
// souls toward the next level (full and gold at level 3).

const petLayout = (value) => Object.hasOwn(LAYOUT_NAMES, value) ? value : "cards";
