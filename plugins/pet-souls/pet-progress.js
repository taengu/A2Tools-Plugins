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
  steps.title = p.target ? `${p.points}/${p.target} souls toward level ${p.level + 1}` : "Level 3";
  for (let l = 0; l < MAX_LEVEL; l += 1) {
    const step = el("i");
    const fill = l < p.level ? 1 : l === p.level && p.target ? p.points / p.target : 0;
    step.style.setProperty("--f", `${Math.min(100, fill * 100)}%`);
    steps.append(step);
  }
  souls.append(steps, el("span", "count", p.target ? `${p.points}/${p.target}` : "MAX"));
  return souls;
}

function levelRing(p) {
  const NS = "http://www.w3.org/2000/svg";
  const box = document.createElement("span");
  box.className = "ring";
  box.title = `Level ${Math.min(p.level, MAX_LEVEL)}`;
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

const FARM_WIDGET_ROW = 52;
const FARM_WIDGET_CHROME = 39;
