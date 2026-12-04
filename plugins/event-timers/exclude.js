// Excluded bosses: world and Abyss bosses the player never wants on the
// timers, whatever would bring them in: an alert of its own, All world
// bosses, Rare world bosses, a map's All, World Boss Train, the Spacetime
// Rift's enemy list. An excluded boss gets no row on the Bosses tab, no icon,
// no place in the anchor's grid or list, no alert, no voice, no "being
// fought" call. prefs.excluded: their "field:<id>" ids (an enemy boss of a
// rift by its own world-map id too). Kept apart from the alerts, so
// including one again brings back what it had.
// Loaded before plugin.js: prefs, language, ALL_FIELD and savePrefs are
// plugin.js's, read only when these are called.

const EXCLUDE_UI = {
  en: { head: "Excluded bosses", tag: "Excluded", exclude: "Exclude: never on the timers, icons or alerts", include: "Include again",
        note: "Left out everywhere, even with World Boss Train, a quick pick or an alert of its own. Click one to bring it back." },
  ko: { head: "제외한 보스", tag: "제외됨", exclude: "제외: 타이머·아이콘·알림에 나오지 않음", include: "다시 포함",
        note: "월드 보스 트레인, 빠른 선택, 개별 알림이 있어도 어디에도 나오지 않습니다. 클릭하면 다시 포함합니다." },
  ja: { head: "除外したボス", tag: "除外中", exclude: "除外：タイマー・アイコン・通知に出さない", include: "再び含める",
        note: "ワールドボストレイン、まとめて選ぶ、個別の通知があっても、どこにも出ません。クリックで元に戻します。" },
  de: { head: "Ausgeschlossene Bosse", tag: "Ausgeschlossen", exclude: "Ausschließen: nie in Timern, Symbolen oder Alarmen", include: "Wieder aufnehmen",
        note: "Überall ausgelassen, auch mit Weltboss-Train, einer Schnellauswahl oder eigenem Alarm. Zum Zurückholen anklicken." },
  fr: { head: "Boss exclus", tag: "Exclu", exclude: "Exclure : jamais dans les minuteurs, icônes ou alertes", include: "Réintégrer",
        note: "Laissé de côté partout, même avec le Train de boss mondiaux, un choix rapide ou sa propre alerte. Cliquez dessus pour le réintégrer." },
  es: { head: "Jefes excluidos", tag: "Excluido", exclude: "Excluir: nunca en temporizadores, iconos ni alertas", include: "Volver a incluir",
        note: "Se omite en todas partes, incluso con el Tren de jefes mundiales, una selección rápida o una alerta propia. Haz clic para recuperarlo." },
  pt: { head: "Chefes excluídos", tag: "Excluído", exclude: "Excluir: nunca nos timers, ícones ou alertas", include: "Incluir de novo",
        note: "Fica de fora em tudo, mesmo com o Trem de chefes mundiais, uma escolha rápida ou um alerta próprio. Clique para trazê-lo de volta." },
  ru: { head: "Исключённые боссы", tag: "Исключён", exclude: "Исключить: не показывать в таймерах, значках и оповещениях", include: "Вернуть",
        note: "Не показывается нигде, даже с трейном мировых боссов, быстрым выбором или собственным оповещением. Нажмите, чтобы вернуть." },
  "zh-Hant": { head: "已排除的首領", tag: "已排除", exclude: "排除：不在計時、圖示和提醒中出現", include: "重新加入",
        note: "在任何地方都不顯示，即使開啟世界首領車隊、快速選擇或它自己的提醒。點擊即可重新加入。" },
  "zh-Hans": { head: "已排除的首领", tag: "已排除", exclude: "排除：不在计时、图标和提醒中出现", include: "重新加入",
        note: "在任何地方都不显示，即使开启世界首领车队、快速选择或它自己的提醒。点击即可重新加入。" },
};
const xui = () => EXCLUDE_UI[language] || EXCLUDE_UI.en;

// A boss's key in prefs.excluded: "field:<id>" for a world boss's own id, a
// rift icon's ("rift:<id>") or a bare world-map id; null for anything else
// (events, All world bosses).
const excludeKey = (id) => {
  const s = String(id ?? "");
  if (s.startsWith("rift:")) return s.length > 5 ? `field:${s.slice(5)}` : null;
  if (s.startsWith("field:")) return s === ALL_FIELD || s.length <= 6 ? null : s;
  return /^\d+$/.test(s) ? `field:${s}` : null;
};
const excludedIds = () => (Array.isArray(prefs.excluded) ? prefs.excluded : []);
function isExcluded(id) {
  const list = excludedIds();
  if (!list.length) return false;
  const key = excludeKey(id);
  return !!key && list.includes(key);
}
// Takes the excluded bosses out of an { id: ... } map (the icons to show).
function dropExcluded(out) {
  if (!excludedIds().length) return out;
  for (const id of Object.keys(out)) if (isExcluded(id)) delete out[id];
  return out;
}
// Excludes a boss (on) or includes it again; true if that changed anything.
function setExcluded(id, on) {
  const key = excludeKey(id);
  if (!key) return false;
  const list = excludedIds().filter((x) => x !== key);
  if (on) list.push(key);
  const changed = list.length !== excludedIds().length;
  prefs.excluded = list;
  if (changed) savePrefs();
  return changed;
}

// The excluded bosses as a line of buttons, each bringing its boss back
// (`after` runs then); null when none is excluded. `note` adds the
// explanation under the heading.
function excludedBlock({ note = false, after = () => {} } = {}) {
  const ids = excludedIds().filter((key) => FIELD_BOSSES[key.slice(6)]);
  if (!ids.length) return null;
  const x = xui();
  const box = document.createElement("div");
  box.className = "excludedBox";
  const head = document.createElement("h2");
  head.className = "group excludedHead";
  head.textContent = `${x.head} (${ids.length})`;
  box.append(head);
  if (note) {
    const p = document.createElement("p");
    p.className = "note excludedNote";
    p.textContent = x.note;
    box.append(p);
  }
  const chips = document.createElement("div");
  chips.className = "excludedChips";
  const named = ids.map((key) => ({ key, b: FIELD_BOSSES[key.slice(6)] }))
    .sort((p, q) => text(p.b.name).localeCompare(text(q.b.name)));
  for (const { key, b } of named) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "excludedChip";
    btn.dataset.id = key;
    const where = b.where ? text(b.where) : "";
    btn.textContent = text(b.name);
    btn.title = [x.include, where].filter(Boolean).join(" · ");
    btn.setAttribute("aria-label", `${x.include}: ${text(b.name)}`);
    btn.addEventListener("click", () => {
      setExcluded(key, false);
      after();
    });
    chips.append(btn);
  }
  box.append(chips);
  return box;
}
