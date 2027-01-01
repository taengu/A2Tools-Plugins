// Pet Soul Tracker's map, popped out: a widget drawing the scene the window
// sends it (plugin.js), the same map as in the window (minimap.js).
const $ = (s) => document.querySelector(s);
const bar = $(".bar");
const farmingWidget = a2.widget.name === "farming";
// A drop alert's card (drop-alerts.js opens it and sends its rows).
const dropWidget = a2.widget.name === "drops";
let farmEditing = false;
if (farmingWidget) {
  const toggle = $(".size");
  toggle.className = "farmFilterToggle";
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-controls", "farm-filters");
  const shortcut = $(".farmSizeShortcut");
  const sizeChoices = $(".farmSizeChoices");
  shortcut.hidden = false;
  const customForm = $(".farmCustomForm");
  const widthInput = customForm.elements.width;
  const heightInput = customForm.elements.height;
  const dimensionKeys = $(".farmDimensionKeys");
  const filterPanel = $(".farmFilters");
  const hideMaxInput = $(".farmHideMax");
  const chestOnlyInput = $(".farmChestOnly");
  const content = $(".farmContent");
  content.hidden = false;
  let savedSize;
  let savedCustomSize;
  let dimensionInput;
  let replaceDimension;

  // Meter's Windows widget can receive pointer events without owning the
  // foreground keyboard. Its inputs remain usable by mouse in that state.
  for (const key of "1234567890".split("").concat("backspace")) {
    const button = el("button", "", key === "backspace" ? "⌫" : key);
    button.type = "button";
    button.dataset.dimensionKey = key;
    dimensionKeys.append(button);
  }
  for (const input of [widthInput, heightInput]) {
    input.addEventListener("click", () => {
      if (locked) return;
      dimensionInput = input;
      replaceDimension = true;
      dimensionKeys.hidden = false;
      dimensionKeys.setAttribute("aria-label", labels[input.name]);
      input.select();
    });
    input.addEventListener("input", () => {
      if (input === dimensionInput) replaceDimension = false;
    });
  }
  dimensionKeys.addEventListener("click", (event) => {
    const key = event.target.closest("[data-dimension-key]")?.dataset.dimensionKey;
    if (locked || !dimensionInput || !key) return;
    dimensionInput.value = farmDimensionKey(dimensionInput.value, key, replaceDimension, dimensionInput.max.length);
    replaceDimension = false;
  });

  function updateCustomFields() {
    widthInput.value = savedCustomSize.width;
    heightInput.value = savedCustomSize.height;
  }

  function showSizeChoices(open) {
    if (sizeChoices.hidden === !open) return;
    sizeChoices.hidden = !open;
    shortcut.setAttribute("aria-expanded", String(open));
  }
  shortcut.addEventListener("click", () => {
    if (locked || !savedCustomSize) return;
    customForm.hidden = true;
    showSizeChoices(sizeChoices.hidden);
    if (!sizeChoices.hidden) content.scrollTop = 0;
  });
  sizeChoices.addEventListener("click", (event) => {
    const choice = event.target.closest("[data-size]")?.dataset.size;
    if (locked || !choice || !savedCustomSize) return;
    showSizeChoices(false);
    if (choice === "custom") {
      customForm.hidden = false;
      dimensionKeys.hidden = true;
      updateCustomFields();
      content.scrollTop = 0;
      widthInput.focus({ preventScroll: true });
      return;
    }
    customForm.hidden = true;
    if (choice !== savedSize) a2.widget.post({ size: choice }).catch(() => {});
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || (sizeChoices.hidden && customForm.hidden)) return;
    showSizeChoices(false);
    customForm.hidden = true;
    shortcut.focus();
  });
  document.addEventListener("pointerdown", (event) => {
    if (!shortcut.contains(event.target) && !sizeChoices.contains(event.target)) showSizeChoices(false);
  });
  // Meter's widget iframe disallows form submission. Apply through the SDK.
  function applyCustomSize() {
    if (locked || customForm.hidden || !customForm.reportValidity()) return;
    dimensionKeys.hidden = true;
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
  for (const [group, input] of [["hideMax", hideMaxInput], ["chestOnly", chestOnlyInput]]) {
    input.addEventListener("change", () => { if (!locked) postFilter(group, input.checked); });
  }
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
        groups[group].forEach(({ value, label, count, pressed }, index) => {
          const button = buttons[index] || el("button");
          if (!buttons[index]) {
            button.type = "button";
            button.dataset.filter = group;
            field.append(button);
          }
          button.dataset.value = value;
          const caption = count == null ? label : `${label} (${count})`;
          if (button.textContent !== caption) button.textContent = caption;
          button.setAttribute("aria-pressed", String(pressed));
        });
      }
      filterPanel.querySelector('[data-filter="sort"]').textContent = descending
        ? labels.most : labels.least;
    }
    reportFilterSize();
    reportArea();
  }
  $(".mapBox").remove();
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
  let labels;
  let labelLanguage;
  let hasSnapshot = false;
  const choices = [...Object.keys(FARM_WIDGET_PRESETS), "custom"];
  function labelFarming(language, drag) {
    if (labelLanguage === language) return;
    labelLanguage = language;
    labels = farmText(language);
    document.documentElement.lang = language;
    document.title = labels.title;
    if (!hasSnapshot) $(".title").textContent = labels.title;
    bar.title = drag || labels.drag;
    toggle.textContent = toggle.title = labels.filters;
    toggle.setAttribute("aria-label", labels.filters);
    shortcut.title = labels.size;
    shortcut.setAttribute("aria-label", labels.size);
    sizeChoices.setAttribute("aria-label", labels.size);
    customForm.setAttribute("aria-label", labels.custom);
    customForm.querySelector('[data-farm-label="width"]').textContent = labels.width;
    customForm.querySelector('[data-farm-label="height"]').textContent = labels.height;
    $(".farmCustomApply").textContent = labels.apply;
    $('[data-filter="reset"]').textContent = labels.reset;
    $('[data-farm-label="hideMax"]').textContent = labels.hideMax;
    $('[data-farm-label="chestOnly"]').textContent = labels.chestOnly;
    const backspace = $('[data-dimension-key="backspace"]');
    backspace.title = labels.deleteDigit;
    backspace.setAttribute("aria-label", labels.deleteDigit);
    for (const group of ["genus", "region", "level"]) {
      $(`[data-group="${group}"] legend`).textContent = labels[group];
    }
    $(".dock").setAttribute("aria-label", labels.close);
    $(".dock").title = labels.close;
    if (!sizeChoices.children.length) {
      for (const choice of choices) {
        const button = el("button");
        button.type = "button";
        button.dataset.size = choice;
        sizeChoices.append(button);
      }
    }
    for (const button of sizeChoices.children) button.textContent = labels[button.dataset.size];
  }
  labelFarming("en");
  let preview = false;
  let widgetLanguage = "en";
  function renderStandIn() {
    if (hasSnapshot) return;
    labelFarming(widgetLanguage);
    shortcut.hidden = toggle.hidden = $(".dock").hidden = true;
    rows.replaceChildren(...(farmEditing || preview ? [el("li", "farmEmpty", labels.preview)] : []));
  }
  a2.on("language", (language) => { widgetLanguage = language; renderStandIn(); });
  a2.on("layout", ({ editing } = {}) => {
    farmEditing = !!editing;
    document.body.classList.toggle("farmEditing", farmEditing);
    renderStandIn();
    reportArea();
  });
  renderStandIn();
  for (const [axis, input] of [["width", widthInput], ["height", heightInput]]) {
    input.min = FARM_SIZE_LIMITS[axis].min;
    input.max = FARM_SIZE_LIMITS[axis].max;
  }
  const readFarmMessage = farmMessageReader();
  a2.on("widget", (message) => {
    const data = readFarmMessage(message);
    if (data?.closed || data?.preview) {
      hasSnapshot = false;
      preview = !!data.preview;
      if (typeof data.language === "string") widgetLanguage = data.language;
      customForm.hidden = true;
      showSizeChoices(false);
      filterPanel.hidden = true;
      renderStandIn();
      reportArea();
      return;
    }
    if (!Array.isArray(data?.rows)) return;
    const { active, rows: pets, layout, filtersOpen, filters, descending, source, size, hideMax, chestOnly, customSize, language, drag } = data;
    hasSnapshot = true;
    preview = false;
    labelFarming(language, drag);
    shortcut.hidden = toggle.hidden = $(".dock").hidden = false;
    savedSize = size;
    for (const button of sizeChoices.children) {
      button.setAttribute("aria-pressed", String(size === button.dataset.size));
    }
    if (customSize && (customSize.width !== savedCustomSize?.width || customSize.height !== savedCustomSize?.height)) {
      savedCustomSize = customSize;
      updateCustomFields();
    }
    hideMaxInput.checked = !!hideMax;
    chestOnlyInput.checked = !!chestOnly;
    const scroll = content.scrollTop;
    const focusedPet = document.activeElement?.closest(".farmCard")?.dataset.pet;
    $(".title").textContent = active ? labels.title : labels.pets;
    rows.dataset.layout = petLayout(layout);
    const build = LAYOUTS[rows.dataset.layout];
    rows.replaceChildren(...pets.map((p) => {
      const row = build({ ...p, words: labels }, null, farmNameOf);
      if (p.colour) row.style.setProperty("--g", p.colour);
      row.classList.toggle("max", p.level >= MAX_LEVEL);
      const card = el("button", "farmCard");
      card.append(...row.childNodes);
      card.type = "button";
      card.dataset.pet = p.id;
      card.title = labels.sources;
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
    if (!pets.length) rows.append(el("li", "farmEmpty", labels.empty));
    content.scrollTop = scroll;
    const cards = [...rows.querySelectorAll(".farmCard")];
    if (focusedPet) cards.find((card) => card.dataset.pet === focusedPet)?.focus({ preventScroll: true });
    if (source?.pet && source.pet !== lastSourcePet) {
      cards.find((card) => card.dataset.pet === source.pet)?.scrollIntoView({ block: "nearest" });
    }
    lastSourcePet = source?.pet;
    updateFilters(filtersOpen, filters, descending);
  });
  const notifyUsed = throttleFarmUsage(() => a2.widget.post({ used: true }).catch(() => {}));
  const used = () => {
    if (hasSnapshot && !locked) notifyUsed(performance.now());
  };
  for (const type of ["pointerdown", "keydown", "wheel"]) {
    document.addEventListener(type, used, { passive: true });
  }
  setInterval(() => { if (!locked && panel.matches(":hover")) used(); }, 1000);
} else if (dropWidget) {
  // The drops that alerted, the latest first: each item's name in its
  // grade's colour, how many, where it came from and which alert it met.
  document.body.classList.add("dropWidget");
  const rows = $(".dropRows");
  rows.hidden = false;
  $(".title").textContent = "";
  a2.on("widget", (card) => {
    if (!card || typeof card !== "object") return;
    $(".title").textContent = card.title || "";
    if (card.labels?.drag) bar.title = card.labels.drag;
    if (card.labels?.close) {
      $(".dock").title = card.labels.close;
      $(".dock").setAttribute("aria-label", card.labels.close);
    }
    rows.replaceChildren(...(Array.isArray(card.rows) ? card.rows : []).map((r) => {
      const li = document.createElement("li");
      li.className = `g${Math.max(0, Math.min(6, Number(r.grade) || 0))}`;
      const name = document.createElement("b");
      name.textContent = `${r.name || ""}${Number(r.count) > 1 ? ` ×${Number(r.count).toLocaleString()}` : ""}`;
      const sub = document.createElement("span");
      sub.textContent = [r.source, r.label].filter(Boolean).join(" · ");
      li.append(name, sub);
      return li;
    }));
    reportArea();
  });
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
// report only Close for farming and the existing action regions for the map.
// Meter decides whether a locked window receives clicks at all.
let lastArea = "";
function reportArea() {
  const several = typeof a2.widget.areas === "function";
  if (!several && typeof a2.widget.area !== "function") return;
  const parts = !locked ? [$(".pop")] : farmingWidget
    ? [farmEditing ? bar : $(".dock")]
    : dropWidget
      ? [$(".dock")]
      : [...document.querySelectorAll(".bar button, .mapButtons button:not([hidden]), .mapCredit")];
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
    const shortcut = $(".farmSizeShortcut");
    shortcut.disabled = locked;
    if (locked) {
      $(".farmCustomForm").hidden = true;
      $(".farmSizeChoices").hidden = true;
      shortcut.setAttribute("aria-expanded", "false");
    }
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
  if (e.button !== 0 || (locked && !farmEditing)) return;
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
