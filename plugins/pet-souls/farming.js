const FARM_WIDGET_PRESETS = {
  compact: { width: 260, rows: 3 },
  normal: { width: 310, rows: 6 },
  large: { width: 420, rows: 11 },
};
const FARM_SIZE_LIMITS = {
  width: { min: 240, max: 720, fallback: 310 },
  height: { min: 91, max: 640, fallback: 300 },
};
const farmSizeKey = (choice) => choice === "custom" || Object.hasOwn(FARM_WIDGET_PRESETS, choice) ? choice : "normal";
const boundedFarmSize = (value, { min, max }, fallback) => Number.isFinite(value)
  ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
const FARM_WIDGET_ROW = 52;
const FARM_WIDGET_CHROME = 39;

function farmViewport(choice, custom, count, sourceOpen, filters, screenHeight) {
  const preset = FARM_WIDGET_PRESETS[choice];
  const rows = choice === "large" ? preset.rows
    : Math.min(preset?.rows ?? 0, Math.max(1, count) + (sourceOpen ? 2 : 0));
  const { width, height: base } = preset
    ? { width: preset.width, height: FARM_WIDGET_CHROME + FARM_WIDGET_ROW * rows }
    : custom;
  const height = filters ? Math.max(base, Math.min(base + filters.height, filters.limit)) : base;
  return { width, height: Math.min(height, screenHeight) };
}

function farmingDisplay({ farmed, live, manualFarm, widget, popup }) {
  if (!farmed || !live || manualFarm) return null;
  return widget ? "widget" : popup ? "popup" : null;
}

const showCompletedPets = (hideMax, picked, maxLevel) => !hideMax || picked.includes(String(maxLevel));
const showFarmLevel = (level, hideMax, picked, maxLevel) =>
  (level < maxLevel || showCompletedPets(hideMax, picked, maxLevel))
  && (!picked.length || picked.includes(String(Math.min(level, maxLevel))));

function orderedFarmPets(active, listed, descending) {
  const activeIds = new Set(active.map((pet) => pet.id));
  return [...active, ...listed.filter((pet) => !activeIds.has(pet.id))
    .sort((a, b) => (descending ? b.left - a.left : a.left - b.left) || a.id - b.id)];
}

const farmSearchText = (text, language) => text.normalize("NFKC").trim().toLocaleLowerCase(language);

function farmFilterPreferences(source = {}) {
  return {
    genus: [...(source.genus ?? [])],
    level: [...(source.level ?? [])],
    hiddenRegions: source.hiddenRegions == null ? null : [...source.hiddenRegions],
    regionsPicked: !!source.regionsPicked,
    hideMax: source.hideMax !== false,
    chestOnly: !!source.chestOnly,
    descending: !!source.descending,
  };
}

function toggleFarmChoice(choices, value) {
  if (!value) return [];
  return choices.includes(value) ? choices.filter((choice) => choice !== value) : [...choices, value];
}

function farmDimensionKey(value, key, replace, digits) {
  if (key === "backspace") return replace ? "" : value.slice(0, -1);
  return (replace ? key : value + key).slice(0, digits);
}

const FARM_MESSAGE_BYTES = 64 * 1024;
const farmMessageBytes = (json) => new TextEncoder().encode(json).length;
function* farmMessages(json) {
  if (farmMessageBytes(json) <= FARM_MESSAGE_BYTES) {
    yield JSON.parse(json);
    return;
  }
  // At most six encoded bytes per UTF-16 unit after JSON escaping, plus keys.
  // Keep surrogate pairs together and apply the snapshot only once complete.
  for (let start = 0; start < json.length;) {
    let end = Math.min(start + 10_000, json.length);
    if (json.charCodeAt(end - 1) >= 0xd800 && json.charCodeAt(end - 1) <= 0xdbff) end--;
    yield { part: json.slice(start, end), first: start === 0, last: end === json.length };
    start = end;
  }
}

function farmMessageReader() {
  let parts = null;
  return (message) => {
    if (typeof message?.part !== "string") {
      parts = null;
      return message;
    }
    if (message.first) parts = [];
    if (!parts) return;
    parts.push(message.part);
    if (!message.last) return;
    const json = parts.join("");
    parts = null;
    return JSON.parse(json);
  };
}

function farmMessageSender(send) {
  let next, sent, pending;
  let generation = 0;
  async function flush() {
    while (next !== undefined) {
      const json = next;
      const sendingGeneration = generation;
      next = undefined;
      if (json !== sent) {
        try {
          for (const message of farmMessages(json)) await send(message);
          if (sendingGeneration === generation) sent = json;
        } catch {
          sent = undefined;
        }
      }
    }
    pending = undefined;
  }
  return {
    push(data) {
      next = JSON.stringify(data);
      return pending ??= Promise.resolve().then(flush);
    },
    reset() {
      generation++;
      sent = next = undefined;
    },
  };
}

function throttleFarmUsage(notify) {
  let last = -Infinity;
  return (now) => {
    if (now - last < 1000) return;
    last = now;
    notify();
  };
}
