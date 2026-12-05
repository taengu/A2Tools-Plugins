// Shugo's Ledger's Kinah tab, continued (0.8.12): Kinah and Abyss Points per
// hour this session, and a log of what each currency was spent on.
//
// Rates: the meter's character event counts the Kinah gained today (toward
// the daily 1,000,000) and the Abyss Points gained this week (toward the
// week's limit). Each rise of a count is a gain for the character playing.
// A count that goes down is the game's reset (daily for Kinah, weekly for
// Abyss Points) when a reset has passed since the last count, and otherwise
// a count that isn't this character's yet (just after a character switch):
// neither is a gain. Time counts only while that character is the one
// played; a session is the character's time since the meter started.
//
// Spending: the game keeps every currency as an item stack (Kinah 930100031,
// Bound Kinah 930100001, Abyss Points 930100003, ...: the Item table's
// Currency items), and its item record (1B 56) gives a stack's count after
// each change: the meter's loot event (kind "items"). A currency whose count
// goes down was spent. Read 2026-12-03 (capture of 21:02): crafting 8,000
// Bound Kinah each, with 10 of a material in the same record; dismantling
// gear for 14,000 with the gear gone and Enhance Stones gained; the Market,
// unbound Kinah alone (-350,000). The record names no shop or NPC, so the
// log says what went with the spend (items gained or used up in the same
// record) and the map you were on. The count before the first change comes
// from the bag's list at login (the character event's inventory).
(() => {
  const HOUR = 3_600_000;
  const DAY_MS = 24 * HOUR;
  const RESET_MS = 7 * HOUR;
  const dayOf = (ms) => Math.floor((ms - RESET_MS) / DAY_MS) * DAY_MS + RESET_MS;
  // A rate needs this much time behind it.
  const MIN_RATE_MS = 5 * 60_000;
  // Counts this soon after a character switch may still be the last
  // character's: they only set where the new one starts.
  const SETTLE_MS = 15_000;
  const LOG_KEY = "coinLog";
  // Log rows kept per character, characters kept, days kept.
  const KEEP_ROWS = 300;
  const KEEP_CHARS = 30;
  const KEEP_DAYS = 60;
  // The same spend again this soon (crafting ten times) is one row, ×n.
  const SAME_MS = 5 * 60_000;
  const ROWS_SHOWN = 40;
  const KINAH = 930100031, BOUND_KINAH = 930100001, AP = 930100003;

  // The game's currencies and their names (coins-data.js, from the Item
  // table's Currency items).
  const COINS = typeof COIN_NAMES !== "undefined" ? COIN_NAMES : {};
  const isCoin = (item) => Object.prototype.hasOwnProperty.call(COINS, item);

  // ---- Rates ------------------------------------------------------------------

  // A count's next value: what it gained. c = { last, at, total, gains: [[at, n]] }.
  // `reset` says whether the game's reset of this count has passed since c.at.
  function countStep(c, value, at, { settling = false, reset = false } = {}) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
    let gain = 0;
    if (settling || reset) c.high = null;
    if (c.last != null && !settling) {
      if (value >= c.last) {
        // Back past where it was before a drop: only what is above that is
        // new. Meters to 2.1.12 dropped the week's Abyss Points back to the
        // login's for 3 s after each kill, and each climb back was counted
        // again (1.16M AP in 40 min).
        gain = c.high != null && value >= c.high ? value - c.high : value - c.last;
        if (c.high != null && value >= c.high) c.high = null;
      } else if (reset) gain = value;
      else c.high = Math.max(c.high ?? 0, c.last);
    }
    c.last = value;
    c.at = at;
    if (gain > 0) {
      c.total = (c.total || 0) + gain;
      (c.gains ||= []).push([at, gain]);
      // Only the last hour's are needed one by one.
      while (c.gains.length && c.gains[0][0] < at - HOUR) c.gains.shift();
    }
    return gain;
  }

  // The time in [from, to] covered by spans ([[start, end or null]]).
  function playedIn(spans, from, to) {
    let ms = 0;
    for (const [a, b] of spans) ms += Math.max(0, Math.min(b ?? to, to) - Math.max(a, from));
    return ms;
  }

  // Sessions: character key -> { since, spans, switchedAt, kinah, ap }.
  function switchTo(sessions, ck, now) {
    for (const [k, s] of Object.entries(sessions)) {
      const open = s.spans[s.spans.length - 1];
      if (k !== ck && open && open[1] == null) open[1] = now;
    }
    if (!ck) return null;
    const s = (sessions[ck] ||= { since: now, spans: [], switchedAt: now, kinah: {}, ap: {} });
    const open = s.spans[s.spans.length - 1];
    if (!open || open[1] != null) {
      s.spans.push([now, null]);
      s.switchedAt = now;
    }
    // Only the last hour's spans need to stay apart.
    while (s.spans.length > 1 && s.spans[0][1] != null && s.spans[0][1] < now - HOUR) {
      s.base = (s.base || 0) + (s.spans[0][1] - s.spans[0][0]);
      s.spans.shift();
    }
    return s;
  }

  // A character event: the session's counts move on.
  function noteCounts(s, character, now) {
    const settling = now - s.switchedAt < SETTLE_MS;
    const passed = (c) => c.at != null && dayOf(c.at) !== dayOf(now);
    const out = {};
    if (typeof character?.kinahToday === "number") {
      out.kinah = countStep(s.kinah, character.kinahToday, now, { settling, reset: passed(s.kinah) });
    }
    const ap = Array.isArray(character?.abyssPoints) ? character.abyssPoints[0] : null;
    if (typeof ap === "number") {
      // The weekly reset is at a daily one too.
      out.ap = countStep(s.ap, ap, now, { settling, reset: passed(s.ap) });
    }
    return out;
  }

  // The rates of a session at `now`: per hour over the session and the last hour.
  function rates(s, now) {
    const played = (s.base || 0) + playedIn(s.spans, 0, now);
    const lastHourPlayed = playedIn(s.spans, now - HOUR, now);
    const one = (c) => {
      const gained = c.total || 0;
      const lastHour = (c.gains || []).filter(([at]) => at >= now - HOUR).reduce((n, [, g]) => n + g, 0);
      return {
        gained,
        perHour: played >= MIN_RATE_MS ? (gained * HOUR) / played : null,
        lastHour: lastHourPlayed >= MIN_RATE_MS ? (lastHour * HOUR) / lastHourPlayed : null,
      };
    };
    return { played, kinah: one(s.kinah), ap: one(s.ap) };
  }

  // ---- Spending ---------------------------------------------------------------

  // Counts known: character key -> { [item]: [count, at] }. Each item's,
  // so what a spend used up can say how many. An item record gives one
  // stack's count, so only items with one stack in the bag are taken from
  // the bag's list (a currency has one).
  function seedCounts(counts, ck, inventory, now) {
    if (!ck || !Array.isArray(inventory)) return;
    const mine = (counts[ck] ||= {});
    const seen = new Map();
    for (const s of inventory) {
      const item = Number(s?.item), n = Number(s?.count);
      if (!item || !(n >= 0) || (s.place && s.place !== "bag")) continue;
      seen.set(item, seen.has(item) ? null : n);
    }
    // Only what isn't known: a list sent before an item record already read
    // would undo it.
    for (const [item, n] of seen) if (n != null && !mine[item]) mine[item] = [n, now];
  }

  // An item record (the loot event, kind "items"): the spends in it, each
  // { at, c (currency), n, left, map, got: [[item, n]], used: [[item, n or null]] }.
  function spendsOf(counts, ck, e) {
    if (!ck || e?.kind !== "items" || !Array.isArray(e.items)) return [];
    const at = Number(e.at) > 0 ? Number(e.at) : Date.now();
    const mine = (counts[ck] ||= {});
    const spent = [], got = new Map(), used = new Map();
    for (const i of e.items) {
      const item = Number(i?.item), total = Number(i?.total);
      if (!item || !Number.isFinite(total)) continue;
      const known = mine[item];
      // A count known from later than this record (the login list read
      // before records replayed as the window opened) says nothing of it.
      if (known && known[1] > at) continue;
      const before = known ? known[0] : null;
      mine[item] = [total, at];
      if (isCoin(item)) {
        if (before != null && total < before) spent.push({ c: item, n: before - total, left: total });
        else {
          const more = before != null ? total - before : Number(i.gained) || 0;
          if (more > 0) got.set(item, (got.get(item) || 0) + more);
        }
        continue;
      }
      const gained = Number(i.gained) > 0 ? Number(i.gained) : i.change === "new" ? total : before != null && total > before ? total - before : 0;
      if (gained > 0) got.set(item, (got.get(item) || 0) + gained);
      else if (i.change === "removed" || (before != null && total < before)) {
        // How many, when the count before is known.
        const n = before != null && before > total ? before - total : null;
        const was = used.get(item);
        used.set(item, n == null ? (was ?? null) : (was || 0) + n);
      }
    }
    if (!spent.length) return [];
    const map = Number(e.atPlace?.map) || 0;
    const list = (m) => [...m.entries()].slice(0, 4);
    return spent.map((s) => ({ at, ...s, map, got: list(got), used: list(used) }));
  }

  const sameRow = (a, b) => a.c === b.c && a.n === b.n && a.map === b.map
    && JSON.stringify(a.got.map(([i]) => i)) === JSON.stringify(b.got.map(([i]) => i))
    && JSON.stringify(a.used.map(([i]) => i)) === JSON.stringify(b.used.map(([i]) => i));

  // Into the log, newest last. A row already there (the same record sent
  // again) is skipped; the same spend again soon after is counted on its row.
  function addSpends(log, ck, rows, character, now = Date.now()) {
    if (!ck || !rows.length) return false;
    const who = (log[ck] ||= { name: character?.name || "", server: Number(character?.serverId) || 0, rows: [] });
    if (character?.name) who.name = character.name;
    let changed = false;
    for (const r of rows) {
      if (who.rows.some((o) => o.c === r.c && o.left === r.left && (o.at === r.at || o.last === r.at))) continue;
      const prev = who.rows[who.rows.length - 1];
      if (prev && sameRow(prev, r) && r.at >= (prev.last || prev.at) && r.at - (prev.last || prev.at) < SAME_MS) {
        prev.x = (prev.x || 1) + 1;
        prev.last = r.at;
        prev.left = r.left;
        for (const [k, n] of r.got) {
          const g = prev.got.find(([i]) => i === k);
          if (g && n != null) g[1] = (g[1] || 0) + n;
        }
        for (const [k, n] of r.used) {
          const u = prev.used.find(([i]) => i === k);
          if (u && n != null && u[1] != null) u[1] += n;
        }
      } else {
        who.rows.push({ ...r, got: r.got.map((g) => [...g]), used: r.used.map((u) => [...u]) });
      }
      changed = true;
    }
    who.rows.sort((a, b) => a.at - b.at);
    prune(log, now);
    return changed;
  }

  function prune(log, now) {
    for (const [ck, who] of Object.entries(log)) {
      who.rows = who.rows.filter((r) => (r.last || r.at) >= now - KEEP_DAYS * DAY_MS).slice(-KEEP_ROWS);
      if (!who.rows.length) delete log[ck];
    }
    const chars = Object.entries(log);
    if (chars.length > KEEP_CHARS) {
      const latest = ([, w]) => Math.max(...w.rows.map((r) => r.last || r.at));
      chars.sort((a, b) => latest(b) - latest(a));
      for (const [ck] of chars.slice(KEEP_CHARS)) delete log[ck];
    }
  }

  // Spent from `from` on, by currency: [[currency, amount]], most first.
  function spentSince(who, from) {
    const by = new Map();
    for (const r of who?.rows || []) {
      if ((r.last || r.at) < from) continue;
      by.set(r.c, (by.get(r.c) || 0) + r.n * (r.x || 1));
    }
    return [...by.entries()].sort((a, b) => b[1] - a[1]);
  }

  globalThis.CoinLedger = { COINS, isCoin, countStep, playedIn, switchTo, noteCounts, rates, seedCounts, spendsOf, addSpends, spentSince, KINAH, BOUND_KINAH, AP };

  // ---- In the page ------------------------------------------------------------
  if (typeof a2 === "undefined" || typeof document === "undefined" || !document.querySelector) return;

  const UI = {
    en: { session: "This session", gained: "Gained", perHour: "Per hour", lastHour: "Last hour", played: (d) => `${d} played`, noSession: "Rates start with the next Kinah or Abyss Points you gain.", rateNote: "Kinah counts what goes toward the daily 1,000,000, Abyss Points what goes toward the week's limit. Per hour is over the time this character has been played since the meter started; the last hour, over the time played in it.", spending: "Spending", spentToday: "Spent today", allCoins: "All currencies", noSpends: "Nothing spent yet: each currency is logged as it goes down.", spendNote: "From the game's currency counts as they go down. What came or went with a spend is shown when the game sends it at the same moment, and the place is the map you were on: the game doesn't say which shop or NPC. The last 300 per character are kept, for 60 days." },
    ko: { session: "이번 세션", gained: "획득", perHour: "시간당", lastHour: "최근 1시간", played: (d) => `${d} 플레이`, noSession: "다음에 키나나 어비스 포인트를 얻으면 집계가 시작됩니다.", rateNote: "키나는 하루 1,000,000 한도에 들어가는 양을, 어비스 포인트는 주간 한도에 들어가는 양을 셉니다. 시간당은 미터를 켠 뒤 이 캐릭터로 플레이한 시간 기준이고, 최근 1시간은 그 1시간 중 플레이한 시간 기준입니다.", spending: "지출", spentToday: "오늘 지출", allCoins: "모든 재화", noSpends: "아직 지출이 없습니다. 재화가 줄어들 때마다 기록됩니다.", spendNote: "게임의 재화 수량이 줄어들 때 기록합니다. 같은 순간에 게임이 보낸 획득·사용 아이템을 함께 보여 주며, 장소는 당시 있던 지역입니다. 어느 상점이나 NPC인지는 게임이 알려 주지 않습니다. 캐릭터마다 최근 300건을 60일간 보관합니다." },
    ja: { session: "今回のセッション", gained: "獲得", perHour: "1時間あたり", lastHour: "直近1時間", played: (d) => `${d} プレイ`, noSession: "次にキナかアビスポイントを得ると集計が始まります。", rateNote: "キナは1日1,000,000の上限に入る分を、アビスポイントは週の上限に入る分を数えます。1時間あたりはメーター起動後このキャラクターでプレイした時間、直近1時間はその1時間内のプレイ時間で計算します。", spending: "支出", spentToday: "今日の支出", allCoins: "すべての通貨", noSpends: "まだ支出はありません。通貨が減るたびに記録されます。", spendNote: "ゲームの通貨の数が減ったときに記録します。同じ瞬間にゲームが送った入手・使用アイテムも表示し、場所はそのときいたマップです。どのショップやNPCかはゲームが送りません。キャラクターごとに直近300件を60日間保存します。" },
    de: { session: "Diese Sitzung", gained: "Erhalten", perHour: "Pro Stunde", lastHour: "Letzte Stunde", played: (d) => `${d} gespielt`, noSession: "Die Raten beginnen mit dem nächsten Kinah oder den nächsten Abysspunkten.", rateNote: "Kinah zählt, was auf die täglichen 1.000.000 angerechnet wird, Abysspunkte, was auf das Wochenlimit zählt. Pro Stunde bezieht sich auf die Zeit, die dieser Charakter seit dem Start des Meters gespielt wurde; die letzte Stunde auf die darin gespielte Zeit.", spending: "Ausgaben", spentToday: "Heute ausgegeben", allCoins: "Alle Währungen", noSpends: "Noch nichts ausgegeben: Jede Währung wird protokolliert, wenn sie sinkt.", spendNote: "Aus den Währungsständen des Spiels, wenn sie sinken. Was mit einer Ausgabe kam oder ging, steht dabei, wenn das Spiel es im selben Moment sendet; der Ort ist die Karte, auf der du warst: Welcher Laden oder NPC, sagt das Spiel nicht. Die letzten 300 je Charakter bleiben 60 Tage." },
    fr: { session: "Cette session", gained: "Gagné", perHour: "Par heure", lastHour: "Dernière heure", played: (d) => `${d} de jeu`, noSession: "Les taux commencent avec les prochains kinah ou points d'Abysse gagnés.", rateNote: "Les kinah comptent ce qui va vers le million quotidien, les points d'Abysse ce qui va vers la limite de la semaine. Par heure porte sur le temps joué avec ce personnage depuis le lancement du compteur ; la dernière heure, sur le temps joué pendant celle-ci.", spending: "Dépenses", spentToday: "Dépensé aujourd'hui", allCoins: "Toutes les monnaies", noSpends: "Rien de dépensé pour l'instant : chaque monnaie est notée quand elle baisse.", spendNote: "D'après les montants de monnaie du jeu quand ils baissent. Ce qui est venu ou parti avec une dépense s'affiche quand le jeu l'envoie au même moment, et le lieu est la carte où vous étiez : le jeu ne dit pas quelle boutique ni quel PNJ. Les 300 dernières par personnage sont gardées 60 jours." },
    es: { session: "Esta sesión", gained: "Ganado", perHour: "Por hora", lastHour: "Última hora", played: (d) => `${d} jugado`, noSession: "Las tasas empiezan con el próximo kinah o puntos de Abismo que ganes.", rateNote: "El kinah cuenta lo que va hacia el 1.000.000 diario; los puntos de Abismo, lo que va hacia el límite semanal. Por hora es sobre el tiempo jugado con este personaje desde que arrancó el medidor; la última hora, sobre el tiempo jugado en ella.", spending: "Gastos", spentToday: "Gastado hoy", allCoins: "Todas las monedas", noSpends: "Aún no hay gastos: cada moneda se anota cuando baja.", spendNote: "Según las cantidades de moneda del juego cuando bajan. Lo que llegó o se fue con un gasto se muestra cuando el juego lo envía en el mismo momento, y el lugar es el mapa donde estabas: el juego no dice qué tienda ni qué PNJ. Se guardan los últimos 300 por personaje durante 60 días." },
    pt: { session: "Esta sessão", gained: "Ganho", perHour: "Por hora", lastHour: "Última hora", played: (d) => `${d} jogado`, noSession: "As taxas começam com o próximo kinah ou pontos do Abismo que você ganhar.", rateNote: "O kinah conta o que vai para o 1.000.000 diário; os pontos do Abismo, o que vai para o limite da semana. Por hora é sobre o tempo jogado com este personagem desde que o medidor começou; a última hora, sobre o tempo jogado nela.", spending: "Gastos", spentToday: "Gasto hoje", allCoins: "Todas as moedas", noSpends: "Nada gasto ainda: cada moeda é registrada quando diminui.", spendNote: "A partir das quantidades de moeda do jogo quando diminuem. O que veio ou foi com um gasto aparece quando o jogo o envia no mesmo momento, e o lugar é o mapa onde você estava: o jogo não diz qual loja ou NPC. Os últimos 300 por personagem ficam guardados por 60 dias." },
    ru: { session: "Этот сеанс", gained: "Получено", perHour: "В час", lastHour: "Последний час", played: (d) => `${d} в игре`, noSession: "Скорость начнёт считаться со следующих кинаров или очков Бездны.", rateNote: "Кинары считаются те, что идут в дневной лимит 1 000 000, очки Бездны — те, что идут в недельный лимит. «В час» — за время игры этим персонажем с запуска счётчика; «последний час» — за время игры в нём.", spending: "Траты", spentToday: "Потрачено сегодня", allCoins: "Все валюты", noSpends: "Трат пока нет: каждая валюта записывается, когда её становится меньше.", spendNote: "По количеству валюты в игре, когда оно уменьшается. Что пришло или ушло вместе с тратой, показано, если игра прислала это в тот же момент; место — карта, где вы были: какой магазин или NPC, игра не сообщает. Хранятся последние 300 записей на персонажа, 60 дней." },
    "zh-Hant": { session: "本次連線", gained: "獲得", perHour: "每小時", lastHour: "最近 1 小時", played: (d) => `已遊玩 ${d}`, noSession: "下次獲得基納或深淵點數時開始計算。", rateNote: "基納計算計入每日 1,000,000 上限的部分,深淵點數計算計入每週上限的部分。每小時以計量器啟動後此角色的遊玩時間計算;最近 1 小時以其中的遊玩時間計算。", spending: "支出", spentToday: "今日支出", allCoins: "所有貨幣", noSpends: "尚無支出:每種貨幣減少時都會記錄。", spendNote: "依遊戲的貨幣數量減少時記錄。遊戲在同一時刻送出的獲得或用掉的物品會一併顯示,地點為當時所在地圖:遊戲不會告知是哪個商店或 NPC。每個角色保留最近 300 筆,保存 60 天。" },
    "zh-Hans": { session: "本次连线", gained: "获得", perHour: "每小时", lastHour: "最近 1 小时", played: (d) => `已游玩 ${d}`, noSession: "下次获得基纳或深渊点数时开始计算。", rateNote: "基纳计算计入每日 1,000,000 上限的部分,深渊点数计算计入每周上限的部分。每小时以计量器启动后此角色的游玩时间计算;最近 1 小时以其中的游玩时间计算。", spending: "支出", spentToday: "今日支出", allCoins: "所有货币", noSpends: "尚无支出:每种货币减少时都会记录。", spendNote: "依游戏的货币数量减少时记录。游戏在同一时刻送出的获得或用掉的物品会一并显示,地点为当时所在地图:游戏不会告知是哪个商店或 NPC。每个角色保留最近 300 笔,保存 60 天。" },
  };
  const w = (k) => UI[language]?.[k] ?? UI.en[k];
  const coinName = (item) => COINS[item]?.[language] ?? COINS[item]?.en ?? `#${item}`;
  const nameOf = (item) => {
    if (isCoin(item)) return coinName(item);
    const stack = typeof COIN_ITEMS !== "undefined" && COIN_ITEMS[item];
    if (stack) return COIN_TEXT[stack[1]]?.[language] ?? COIN_TEXT[stack[1]]?.en ?? `#${item}`;
    const known = globalThis.ledger?.itemName?.(item);
    if (known && known !== `#${item}`) return known;
    const shop = typeof SHOP_ITEMS !== "undefined" && SHOP_ITEMS[item];
    if (shop && typeof SHOP_TEXT !== "undefined") return SHOP_TEXT[shop[2]]?.[language] ?? SHOP_TEXT[shop[2]]?.en ?? `#${item}`;
    return `#${item}`;
  };
  const mapName = (id) => {
    if (!id) return "";
    if (typeof MAP_NAMES !== "undefined" && MAP_NAMES[id] && typeof text === "function") return text(MAP_NAMES[id]);
    return (typeof PET_MAPS !== "undefined" && PET_MAPS[id]?.name) || "";
  };

  const sessions = {};
  const counts = {};
  let log = {};
  let current = null;
  let coinPick = "";
  let dirty = false;
  const loaded = a2.storage.get(LOG_KEY).then((v) => { if (v && typeof v === "object") log = v; }).catch(() => {});
  setInterval(() => {
    if (!dirty) return;
    dirty = false;
    a2.storage.set(LOG_KEY, log).catch(() => {});
  }, 5_000);
  const rerender = () => {
    if (globalThis.ledger?.prefs?.().tab === "kinah") globalThis.renderKinahTab?.();
  };

  a2.on("character", (c) => loaded.then(() => {
    const ck = typeof characterKey === "function" ? characterKey(c) : null;
    const now = Date.now();
    if (ck !== current) current = ck;
    const s = switchTo(sessions, ck, now);
    if (!s) return;
    seedCounts(counts, ck, c?.inventory, now);
    const got = noteCounts(s, c, now);
    if (got.kinah > 0 || got.ap > 0) rerender();
  }));
  a2.on("loot", (e, meta) => loaded.then(() => {
    const ck = (typeof characterKey === "function" ? characterKey(meta?.character) : null) || current;
    const rows = spendsOf(counts, ck, e);
    if (addSpends(log, ck, rows, meta?.character)) {
      dirty = true;
      rerender();
    }
  }));

  // The Kinah tab's two sections, for collection-ui.js's renderKinah.
  globalThis.coinSections = ({ node, num, span, clock, me }) => {
    const parts = [];
    const ck = me();
    const s = ck && sessions[ck];
    const now = Date.now();

    parts.push(node("div", "kSect", w("session")));
    if (!s || (!s.kinah.total && !s.ap.total)) {
      parts.push(node("p", "kEmpty", w("noSession")));
    } else {
      const r = rates(s, now);
      const table = node("table", "kTable");
      const th = node("tr");
      th.append(node("th", null, w("played")(span(r.played))), node("th", "r", w("gained")), node("th", "r", w("perHour")), node("th", "r", w("lastHour")));
      table.append(th);
      for (const [label, x] of [[globalThis.ledger?.t?.("kinah") || "Kinah", r.kinah], [coinName(AP), r.ap]]) {
        const tr = node("tr");
        tr.append(node("td", null, label), node("td", "r", num(x.gained)), node("td", "r", x.perHour == null ? "—" : num(x.perHour)), node("td", "r", x.lastHour == null ? "—" : num(x.lastHour)));
        table.append(tr);
      }
      parts.push(table);
    }

    const session = parts.splice(0);
    const who = ck && log[ck];
    const sect = node("div", "kSect", w("spending"));
    const coinsSeen = [...new Set((who?.rows || []).map((r) => r.c))];
    if (coinsSeen.length > 1) {
      const select = node("select", "kChar kCoin");
      select.append(Object.assign(document.createElement("option"), { value: "", textContent: w("allCoins"), selected: !coinPick }));
      for (const c of coinsSeen) select.append(Object.assign(document.createElement("option"), { value: String(c), textContent: coinName(c), selected: String(c) === coinPick }));
      const right = node("span", "kRight");
      right.append(select);
      sect.append(right);
    }
    parts.push(sect);
    const today = spentSince(who, dayOf(now));
    if (today.length) {
      const line = node("p", "kSpent");
      line.append(`${w("spentToday")}: `);
      today.forEach(([c, n], i) => {
        if (i) line.append(" · ");
        line.append(node("b", null, num(n)), ` ${coinName(c)}`);
      });
      parts.push(line);
    }
    const rows = (who?.rows || []).filter((r) => !coinPick || String(r.c) === coinPick).slice(-ROWS_SHOWN).reverse();
    const list = node("ul", "kLog kSpend");
    for (const r of rows) {
      const li = node("li");
      const when = r.last || r.at;
      const stamp = dayOf(when) === dayOf(now) ? clock(when) : new Date(when).toLocaleDateString(language, { month: "short", day: "numeric" });
      const what = node("span", "kWhat");
      what.append(node("b", "kMinus", `−${num(r.n * (r.x || 1))}`), ` ${coinName(r.c)}`);
      if (r.x > 1) what.append(node("span", "muted", ` (${num(r.n)} ×${r.x})`));
      // What came (+) and went (−) in the same moment.
      const bits = [
        ...(r.got || []).map(([i, n]) => `+${n > 0 ? num(n) : ""} ${nameOf(i)}`),
        ...(r.used || []).map(([i, n]) => `−${n > 0 ? num(n) : ""} ${nameOf(i)}`),
      ];
      if (bits.length) what.append(node("span", "kDetail", bits.join(" · ")));
      li.append(node("span", "kAt", stamp), what);
      const place = mapName(r.map);
      if (place) li.append(node("span", "kWhere", place));
      list.append(li);
    }
    if (!rows.length) list.append(node("li", "muted", w("noSpends")));
    parts.push(list);
    return { session, spending: parts, note: `${w("rateNote")} ${w("spendNote")}` };
  };
  document.addEventListener("change", (e) => {
    if (!e.target.classList?.contains("kCoin")) return;
    e.stopPropagation();
    coinPick = e.target.value;
    rerender();
  }, true);
})();
