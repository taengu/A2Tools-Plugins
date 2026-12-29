// Pet Soul Tracker's map, popped out: a widget drawing the scene the window
// sends it (plugin.js), the same map as in the window (minimap.js).
const $ = (s) => document.querySelector(s);
const bar = $(".bar");
const farmingWidget = a2.widget.name === "farming";
if (farmingWidget) {
  document.title = "Pet farming";
  $(".title").textContent = "Pet farming";
  const toggle = $(".size");
  toggle.className = "farmFilterToggle";
  toggle.textContent = "Filters";
  toggle.title = "Filters";
  toggle.setAttribute("aria-label", "Filters");
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-controls", "farm-filters");
  const shortcut = $(".farmSizeShortcut");
  const sizeSelect = shortcut.querySelector("select");
  shortcut.hidden = false;
  const customForm = $(".farmCustomForm");
  const widthInput = customForm.elements.width;
  const heightInput = customForm.elements.height;
  const filterPanel = $(".farmFilters");
  const hideMaxInput = $(".farmHideMax");
  const content = $(".farmContent");
  content.hidden = false;
  let savedSize;
  let savedCustomSize;

  function updateCustomFields() {
    widthInput.value = savedCustomSize.width;
    heightInput.value = savedCustomSize.height;
  }

  sizeSelect.addEventListener("change", () => {
    if (locked) return;
    if (sizeSelect.value === "custom") {
      customForm.hidden = false;
      updateCustomFields();
      content.scrollTop = 0;
      widthInput.focus({ preventScroll: true });
      sizeSelect.value = savedSize === "custom" ? "" : savedSize;
      return;
    }
    customForm.hidden = true;
    a2.widget.post({ size: sizeSelect.value }).catch(() => {});
  });
  // Meter's widget iframe disallows form submission. Apply through the SDK.
  function applyCustomSize() {
    if (locked || customForm.hidden || !customForm.reportValidity()) return;
    customForm.hidden = true;
    a2.widget.post({
      customSize: { width: widthInput.valueAsNumber, height: heightInput.valueAsNumber },
    }).catch(() => {});
  }
  $(".farmCustomApply").addEventListener("click", applyCustomSize);
  customForm.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.target.tagName !== "INPUT") return;
    event.preventDefault();
    applyCustomSize();
  });
  hideMaxInput.addEventListener("change", () => {
    if (!locked) a2.widget.post({ hideMax: hideMaxInput.checked }).catch(() => {});
  });
  let reportedScreenHeight = 0;
  function reportScreenHeight() {
    const height = screen.availHeight;
    if (!height || height === reportedScreenHeight) return;
    reportedScreenHeight = height;
    a2.widget.post({ screenHeight: height }).catch(() => {});
  }
  addEventListener("resize", reportScreenHeight);
  reportScreenHeight();
  let reportedSize = "";
  function reportFilterSize() {
    if (filterPanel.hidden) return;
    const height = Math.ceil(filterPanel.getBoundingClientRect().height);
    const limit = Math.min(640, Math.floor((screen.availHeight || 720) * 0.75));
    const key = `${height}:${limit}`;
    if (key === reportedSize) return;
    reportedSize = key;
    a2.widget.post({ filterSize: { height, limit } }).catch(() => {});
  }
  new ResizeObserver(reportFilterSize).observe(filterPanel);
  addEventListener("resize", reportFilterSize);
  const postFilter = (group, value) => a2.widget.post({ filter: { group, value } }).catch(() => {});
  toggle.addEventListener("click", () => postFilter("toggle"));
  filterPanel.addEventListener("click", (e) => {
    const button = e.target.closest("button[data-filter]");
    if (button) postFilter(button.dataset.filter, button.dataset.value);
  });

  function updateFilters(open, groups, descending) {
    toggle.setAttribute("aria-expanded", String(open));
    if (filterPanel.hidden === open) {
      content.scrollTop = 0;
      reportedSize = "";
    }
    filterPanel.hidden = !open;
    if (groups) {
      for (const field of filterPanel.querySelectorAll("fieldset")) {
        const group = field.dataset.group;
        const buttons = field.querySelectorAll("button");
        groups[group].forEach(({ value, label, pressed }, index) => {
          const button = buttons[index] || el("button");
          if (!buttons[index]) {
            button.type = "button";
            button.dataset.filter = group;
            field.append(button);
          }
          button.dataset.value = value;
          if (button.textContent !== label) button.textContent = label;
          button.setAttribute("aria-pressed", String(pressed));
        });
      }
      filterPanel.querySelector('[data-filter="sort"]').textContent = descending
        ? "Souls left: most first" : "Souls left: fewest first";
    }
    reportFilterSize();
    reportArea();
  }
  $(".mapBox").remove();
  $(".dock").title = "Close farming widget";
  const panel = $(".pop");
  panel.classList.add("farmPop");
  panel.style.setProperty("--farm-row", `${FARM_WIDGET_ROW}px`);
  const rows = $(".farmRows");
  rows.addEventListener("click", (event) => {
    const map = event.target.closest(".farmSource a");
    if (map) {
      event.preventDefault();
      event.stopPropagation();
      if (locked) return;
      a2.widget.post({ sourceMap: map.href }).catch(() => {});
      return;
    }
    const button = event.target.closest(".farmCard[data-pet]");
    if (button && !locked) a2.widget.post({ source: button.dataset.pet }).catch(() => {});
  });
  function farmNameOf(p, _flags, { genus = true } = {}) {
    const identity = el("span", "farmIdentity");
    const name = el("strong", "farmName", p.name);
    name.title = p.name;
    identity.append(name);
    if (genus && p.genusLabel) identity.append(el("span", "farmGenus", p.genusLabel));
    return identity;
  }
  let lastSourcePet;
  a2.on("widget", ({ active, rows: pets, layout, filtersOpen, filters, descending, source, size, sizes, hideMax, customSize, sizeLimits } = {}) => {
    if (!Array.isArray(pets)) return;
    if (!sizeSelect.options.length && Array.isArray(sizes)) {
      sizeSelect.replaceChildren(...sizes.map(([value, label]) => new Option(label, value)));
    }
    savedSize = size;
    const choice = size === "custom" ? "" : size;
    if (sizeSelect.value !== choice) sizeSelect.value = choice;
    if (sizeLimits) {
      for (const [axis, input] of [["width", widthInput], ["height", heightInput]]) {
        input.min = sizeLimits[axis].min;
        input.max = sizeLimits[axis].max;
      }
    }
    if (customSize && (customSize.width !== savedCustomSize?.width || customSize.height !== savedCustomSize?.height)) {
      savedCustomSize = customSize;
      updateCustomFields();
    }
    hideMaxInput.checked = !!hideMax;
    const scroll = content.scrollTop;
    const focusedPet = document.activeElement?.closest(".farmCard")?.dataset.pet;
    $(".title").textContent = active ? "Pet farming" : "Incomplete pets";
    rows.dataset.layout = petLayout(layout);
    const build = LAYOUTS[rows.dataset.layout];
    rows.replaceChildren(...pets.map((p) => {
      const row = build(p, null, farmNameOf);
      if (p.colour) row.style.setProperty("--g", p.colour);
      row.classList.toggle("max", p.level >= MAX_LEVEL);
      const card = el("button", "farmCard");
      card.append(...row.childNodes);
      card.type = "button";
      card.dataset.pet = p.id;
      card.title = "Toggle pet sources";
      const expanded = source?.pet === p.id;
      card.setAttribute("aria-expanded", String(expanded));
      card.append(el("span", "farmSourceArrow"));
      row.append(card);
      if (expanded) {
        const sources = el("div", "farmSource");
        sources.id = "farm-pet-source";
        card.setAttribute("aria-controls", sources.id);
        // The Ledger sends its own rendering of the pet source data.
        sources.innerHTML = source.markup;
        row.append(sources);
      }
      return row;
    }));
    if (!pets.length) rows.append(el("li", "farmEmpty", "No incomplete pets match your filters"));
    content.scrollTop = scroll;
    const cards = [...rows.querySelectorAll(".farmCard")];
    if (focusedPet) cards.find((card) => card.dataset.pet === focusedPet)?.focus({ preventScroll: true });
    if (source?.pet && source.pet !== lastSourcePet) {
      cards.find((card) => card.dataset.pet === source.pet)?.scrollIntoView({ block: "nearest" });
    }
    lastSourcePet = source?.pet;
    updateFilters(filtersOpen, filters, descending);
  });
  const used = () => a2.widget.post({ used: true }).catch(() => {});
  for (const type of ["pointerdown", "keydown", "wheel"]) {
    document.addEventListener(type, used, { passive: true });
  }
  setInterval(() => { if (!locked && panel.matches(":hover")) used(); }, 1000);
} else {
  const where = $(".where");
  let zoomFromWindow = false;
  const map = new PetMiniMap.MiniMap(
    { canvas: $(".minimap"), zoomIn: $(".zoomIn"), zoomOut: $(".zoomOut"), follow: $(".follow"), note: $(".mapNote") },
    { onZoom: (zoom) => a2.widget.post({ zoom }).catch(() => {}) },
  );

  a2.on("widget", (scene) => {
    if (!scene || typeof scene !== "object") return;
    // Its zoom is kept by the window: taken once, then this widget's own.
    if (!zoomFromWindow && scene.zoom != null) {
      zoomFromWindow = true;
      map.setZoom(scene.zoom);
    }
    $(".title").textContent = scene.title || "Around you";
    label(scene.labels || {});
    where.textContent = scene.where || "";
    where.title = scene.whereTitle || "";
    where.className = `where ${scene.whereClass || ""}`.trim();
    $(".count").textContent = scene.count || "";
    map.set(scene);
    reportArea();
  });

  // The page's words in the meter's language, as the window sends them.
  function label(t) {
    const set = (sel, title, text) => {
      const node = $(sel);
      if (!node) return;
      if (title) node.title = title;
      if (text) node.textContent = text;
    };
    set(".bar", t.drag);
    set(".size", t.bigger);
    set(".dock", t.backIn);
    set(".zoomIn", t.zoomIn);
    set(".zoomOut", t.zoomOut);
    set(".follow", t.back);
    set(".minimap", t.mapTip);
    // Aion 2 Timers' badge: its tooltip, and its two lines (not its text,
    // which holds the logo).
    set(".mapCredit", t.credit);
    set(".creditLive", null, t.creditLive);
    set(".creditBy", null, t.creditBy);
    if (t.mapLabel) $(".minimap").setAttribute("aria-label", t.mapLabel);
  }

}

// What takes the mouse (CONTRIBUTING: only what is drawn). Unlocked, the
// whole panel: its bar moves the widget, and the map pans and zooms. Locked,
// only its buttons: the map is something to look at, and clicks on it go
// through to the game like the plugin's other locked widgets.
let lastArea = "";
function reportArea() {
  const several = typeof a2.widget.areas === "function";
  if (!several && typeof a2.widget.area !== "function") return;
  const parts = locked ? [...document.querySelectorAll(".bar button, .mapButtons button:not([hidden]), .mapCredit")] : [$(".pop")];
  if (locked && farmingWidget) parts.length = 0;
  const boxes = parts.map((el) => el.getBoundingClientRect()).filter((r) => r.width && r.height).map((r) => ({
    x: Math.max(0, Math.floor(r.left)),
    y: Math.max(0, Math.floor(r.top)),
    width: Math.ceil(r.right - Math.max(0, Math.floor(r.left))),
    height: Math.ceil(r.bottom - Math.max(0, Math.floor(r.top))),
  }));
  let payload = boxes;
  if (!several) {
    // Older meters take one box: around the buttons, else the panel.
    const all = boxes.reduce((a, b) => (a ? {
      x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
      width: Math.max(a.x + a.width, b.x + b.width) - Math.min(a.x, b.x),
      height: Math.max(a.y + a.height, b.y + b.height) - Math.min(a.y, b.y),
    } : b), null);
    payload = all || { x: 0, y: 0, width: 1, height: 1 };
  }
  const key = JSON.stringify(payload);
  if (key === lastArea) return;
  lastArea = key;
  (several ? a2.widget.areas(payload) : a2.widget.area(payload)).catch(() => {});
}
addEventListener("resize", () => {
  lastArea = "";
  reportArea();
});

// The bar moves the widget (unlocked); its buttons don't.
let locked = false;
a2.on("locked", (on) => {
  locked = !!on;
  document.body.classList.toggle("locked", locked);
  if (farmingWidget) {
    $(".farmFilterToggle").disabled = locked;
    $(".farmSizeShortcut select").disabled = locked;
    if (locked) $(".farmCustomForm").hidden = true;
    $(".dock").disabled = locked;
    $(".farmFilters").inert = locked;
    $(".farmRows").inert = locked;
  }
  reportArea();
});
// Heard on the page and placed by where the press is, not by its target: a
// pointer the map still held would send the press there, and the widget
// could no longer be moved until it was opened again.
document.addEventListener("pointerdown", (e) => {
  // Any capture left over goes first (the map takes a new one for its own drag).
  for (const el of document.querySelectorAll("canvas")) if (el.hasPointerCapture?.(e.pointerId)) el.releasePointerCapture(e.pointerId);
  if (e.button !== 0 || locked) return;
  const r = bar.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
  if (document.elementsFromPoint(e.clientX, e.clientY).some((el) => el.closest?.("button, .farmSizeShortcut"))) return;
  e.preventDefault();
  a2.widget.drag().catch(() => {});
}, true);
$(".size")?.addEventListener("click", () => a2.widget.post({ size: true }).catch(() => {}));
$(".dock").addEventListener("click", () => a2.widget.post({ close: true }).catch(() => {}));

a2.ready();
reportArea();
// Ask for the scene: the window sends one as it changes, and at once on this.
a2.widget.post({ hello: true }).catch(() => {});
