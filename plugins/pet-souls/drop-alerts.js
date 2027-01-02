// Shugo's Ledger's drop alerts, on the Drops tab: a sound, and a card on
// screen, when an item you want drops for you, is gathered, or comes with a
// Shugo Festival or Dimensional Invasion reward.
//
// Default alerts are kinds of item worth knowing about (Unique and above,
// Unique gear from an item level, Epic refining stones and above, skins, pet
// souls), each on or off. Custom alerts name any of: grades, a category and
// type of item (the game's inventory groups), an item level, words in the
// name, and chosen items; an item must meet every one it names. The first
// alert an item meets, defaults first, picks the sound.
//
// collection-ui.js tells it each drop (ledgerAlerts.drop), as it counts it;
// item-kinds.js knows every item that can drop, with the game's words.
//
// In a function of its own: plugin.js's names (language, ...) are global.
(() => {
  const KEY = "dropAlerts";
  const LOG_KEY = "dropAlertLog";
  // A drop older than this doesn't alert: the meter sends a window's events
  // again as it opens.
  const LIVE_MS = 15_000;
  const CARD = "drops";
  const CARD_MS = 8_000;
  const CARD_ROWS = 4;
  const CARD_WIDTH = 300;
  const LOG_KEEP = 30;
  const LOG_SHOWN = 8;
  // Drops this close together alert once (a boss's loot, a gather's extra).
  const BURST_MS = 400;
  const SOUND_GAP_MS = 1_000;
  const SOUNDS_IN_ORDER = ["chime", "bell", "sparkle", "ping", "soft", "gong", "horn", "harp", "alarm", "crystal", "marimba", "kalimba", "epiano", "sonar", "fanfare", "warhorn", "taiko"];
  // The grades, in the order a player ranks them (Special is boxes and souls).
  const GRADES = [0, 1, 2, 3, 4, 5, 6];
  const RANK = { 0: 0, 1: 1, 2: 2, 6: 2.5, 3: 3, 4: 4, 5: 5 };
  const GEAR = ["Weapon", "Armor", "Accessory"];
  const GEAR_LEVEL = 86;
  const POKO_BUNDLE = 533700110;
  const REFINING_STONE = 610530001;

  // ---- Words, in each of the meter's languages ------------------------------
  // The game's own words (grades, categories, item names) come from
  // item-kinds.js; these are the Ledger's.
  const WORDS = {
    en: {
      title: "Drop alerts", nOn: (n) => (n === 1 ? "1 on" : `${n} on`), off: "Off", alertMe: "Alerts on",
      sound: "Sound", volume: "Volume", test: "Test", noSound: "No sound", defaultSound: (s) => `Default (${s})`, card: "Card on screen",
      from: "Alert for", monsters: "Monster drops", gathering: "Gathering", rewards: "Event rewards",
      defaults: "Default alerts", yours: "Your alerts", add: "New alert", noneYet: "None yet: add one for the items you want.",
      andAbove: (g) => `${g} and above`, gear: (g) => `${g} gear from item level`, refining: (stone, g) => `${stone}: ${g} and above`,
      skins: "Skins", souls: "Pet souls", soulsSub: "A soul of any pet",
      edit: "Edit", remove: "Delete", save: "Save", cancel: "Cancel", up: "Move up",
      name: "Name", namePh: "Optional: shown on the card", grade: "Grade", group: "Category", kind: "Type", any: "Any",
      level: "Item level from", levelPh: "any", words: "Name contains", wordsPh: "e.g. Refining Stone",
      items: "Items", itemsPh: "Search for an item to add", levelPlus: (n) => `item level ${n}+`, nItems: (n) => `${n} items`,
      matches: (n, some) => `Matches ${n === 1 ? "1 item" : `${n} items`}: ${some}`, matchesNone: "Matches nothing yet: choose a grade, a category, words or items.",
      recent: "Recent alerts", noRecent: "No alerts yet.", sample: "Test", close: "Close", drag: "Drag to move",
      note: "An alert comes as an item drops for you (in a party, your own drops), as you gather it, or with a Shugo Festival or Dimensional Invasion reward; items you buy, craft or receive don't alert. A custom alert needs all it names. The first alert an item meets, defaults first, picks the sound.",
    },
    ko: {
      title: "드롭 알림", nOn: (n) => `${n}개 켜짐`, off: "꺼짐", alertMe: "알림 켜기",
      sound: "소리", volume: "음량", test: "테스트", noSound: "소리 없음", defaultSound: (s) => `기본 (${s})`, card: "화면에 카드 표시",
      from: "알림 대상", monsters: "몬스터 드롭", gathering: "채집", rewards: "이벤트 보상",
      defaults: "기본 알림", yours: "내 알림", add: "새 알림", noneYet: "아직 없음: 원하는 아이템 알림을 추가하세요.",
      andAbove: (g) => `${g} 이상`, gear: (g) => `${g} 장비, 아이템 레벨`, refining: (stone, g) => `${stone}: ${g} 이상`,
      skins: "외형", souls: "펫 영혼", soulsSub: "모든 펫의 영혼",
      edit: "편집", remove: "삭제", save: "저장", cancel: "취소", up: "위로",
      name: "이름", namePh: "선택: 카드에 표시", grade: "등급", group: "분류", kind: "종류", any: "전체",
      level: "아이템 레벨", levelPh: "전체", words: "이름에 포함", wordsPh: "예: 제련석",
      items: "아이템", itemsPh: "추가할 아이템 검색", levelPlus: (n) => `아이템 레벨 ${n} 이상`, nItems: (n) => `아이템 ${n}개`,
      matches: (n, some) => `아이템 ${n}개 해당: ${some}`, matchesNone: "아직 해당 없음: 등급, 분류, 이름 또는 아이템을 고르세요.",
      recent: "최근 알림", noRecent: "아직 알림이 없습니다.", sample: "테스트", close: "닫기", drag: "끌어서 이동",
      note: "아이템이 내게 드롭될 때(파티에서는 내 드롭), 채집할 때, 슈고 축제나 차원 침공 보상으로 받을 때 알립니다. 구매, 제작, 수령한 아이템은 알리지 않습니다. 사용자 알림은 지정한 조건을 모두 만족해야 합니다. 소리는 아이템이 처음 맞는 알림(기본 알림 먼저)을 따릅니다.",
    },
    ja: {
      title: "ドロップ通知", nOn: (n) => `${n}件オン`, off: "オフ", alertMe: "通知をオン",
      sound: "サウンド", volume: "音量", test: "テスト", noSound: "サウンドなし", defaultSound: (s) => `既定 (${s})`, card: "画面にカードを表示",
      from: "通知の対象", monsters: "モンスタードロップ", gathering: "採集", rewards: "イベント報酬",
      defaults: "既定の通知", yours: "自分の通知", add: "新しい通知", noneYet: "まだありません。欲しいアイテムの通知を追加しましょう。",
      andAbove: (g) => `${g}以上`, gear: (g) => `${g}装備 アイテムレベル`, refining: (stone, g) => `${stone}: ${g}以上`,
      skins: "外見", souls: "ペットの魂", soulsSub: "すべてのペットの魂",
      edit: "編集", remove: "削除", save: "保存", cancel: "キャンセル", up: "上へ",
      name: "名前", namePh: "任意: カードに表示", grade: "等級", group: "分類", kind: "種類", any: "すべて",
      level: "アイテムレベル", levelPh: "すべて", words: "名前に含む", wordsPh: "例: 精錬石",
      items: "アイテム", itemsPh: "追加するアイテムを検索", levelPlus: (n) => `アイテムレベル${n}以上`, nItems: (n) => `${n}個のアイテム`,
      matches: (n, some) => `${n}個のアイテムが該当: ${some}`, matchesNone: "まだ該当なし: 等級、分類、名前、アイテムを選んでください。",
      recent: "最近の通知", noRecent: "まだ通知はありません。", sample: "テスト", close: "閉じる", drag: "ドラッグで移動",
      note: "アイテムが自分にドロップしたとき(パーティーでは自分のドロップ)、採集したとき、シュゴ祭りや次元侵攻の報酬で得たときに通知します。購入・製作・受け取ったアイテムは通知しません。カスタム通知は指定した条件をすべて満たす必要があります。サウンドはアイテムが最初に該当した通知(既定が先)に従います。",
    },
    de: {
      title: "Beute-Alarme", nOn: (n) => `${n} an`, off: "Aus", alertMe: "Alarme an",
      sound: "Ton", volume: "Lautstärke", test: "Testen", noSound: "Kein Ton", defaultSound: (s) => `Standard (${s})`, card: "Karte auf dem Bildschirm",
      from: "Alarm für", monsters: "Monsterbeute", gathering: "Sammeln", rewards: "Event-Belohnungen",
      defaults: "Standard-Alarme", yours: "Deine Alarme", add: "Neuer Alarm", noneYet: "Noch keine: füge einen für die Gegenstände hinzu, die du willst.",
      andAbove: (g) => `${g} und höher`, gear: (g) => `${g}-Ausrüstung ab Gegenstandsstufe`, refining: (stone, g) => `${stone}: ${g} und höher`,
      skins: "Aussehen", souls: "Begleiterseelen", soulsSub: "Die Seele jedes Begleiters",
      edit: "Bearbeiten", remove: "Löschen", save: "Speichern", cancel: "Abbrechen", up: "Nach oben",
      name: "Name", namePh: "Optional: auf der Karte gezeigt", grade: "Qualität", group: "Kategorie", kind: "Art", any: "Alle",
      level: "Gegenstandsstufe ab", levelPh: "alle", words: "Name enthält", wordsPh: "z. B. Veredelungsstein",
      items: "Gegenstände", itemsPh: "Gegenstand zum Hinzufügen suchen", levelPlus: (n) => `Gegenstandsstufe ${n}+`, nItems: (n) => `${n} Gegenstände`,
      matches: (n, some) => `Trifft ${n === 1 ? "1 Gegenstand" : `${n} Gegenstände`}: ${some}`, matchesNone: "Trifft noch nichts: wähle eine Qualität, eine Kategorie, Wörter oder Gegenstände.",
      recent: "Letzte Alarme", noRecent: "Noch keine Alarme.", sample: "Testen", close: "Schließen", drag: "Ziehen zum Verschieben",
      note: "Ein Alarm kommt, wenn ein Gegenstand für dich fällt (in einer Gruppe deine eigene Beute), wenn du ihn sammelst oder als Belohnung des Shugo-Fests oder einer Dimensionsinvasion; Gekauftes, Hergestelltes oder Erhaltenes löst keinen aus. Ein eigener Alarm braucht alles, was er nennt. Der erste passende Alarm, Standard zuerst, wählt den Ton.",
    },
    fr: {
      title: "Alertes de butin", nOn: (n) => `${n} activée${n === 1 ? "" : "s"}`, off: "Désactivées", alertMe: "Alertes activées",
      sound: "Son", volume: "Volume", test: "Tester", noSound: "Aucun son", defaultSound: (s) => `Par défaut (${s})`, card: "Carte à l'écran",
      from: "Alerter pour", monsters: "Butin de monstres", gathering: "Récolte", rewards: "Récompenses d'événement",
      defaults: "Alertes par défaut", yours: "Vos alertes", add: "Nouvelle alerte", noneYet: "Aucune pour l'instant : ajoutez-en une pour les objets voulus.",
      andAbove: (g) => `${g} et plus`, gear: (g) => `Équipement ${g} dès le niveau d'objet`, refining: (stone, g) => `${stone} : ${g} et plus`,
      skins: "Apparences", souls: "Âmes de familier", soulsSub: "L'âme de n'importe quel familier",
      edit: "Modifier", remove: "Supprimer", save: "Enregistrer", cancel: "Annuler", up: "Monter",
      name: "Nom", namePh: "Facultatif : affiché sur la carte", grade: "Qualité", group: "Catégorie", kind: "Type", any: "Tous",
      level: "Niveau d'objet dès", levelPh: "tous", words: "Le nom contient", wordsPh: "ex. Pierre d'affinage",
      items: "Objets", itemsPh: "Chercher un objet à ajouter", levelPlus: (n) => `niveau d'objet ${n}+`, nItems: (n) => `${n} objets`,
      matches: (n, some) => `Correspond à ${n === 1 ? "1 objet" : `${n} objets`} : ${some}`, matchesNone: "Ne correspond encore à rien : choisissez une qualité, une catégorie, des mots ou des objets.",
      recent: "Alertes récentes", noRecent: "Aucune alerte pour l'instant.", sample: "Tester", close: "Fermer", drag: "Glisser pour déplacer",
      note: "Une alerte vient quand un objet tombe pour vous (en groupe, votre propre butin), quand vous le récoltez, ou avec une récompense du Festival Shugo ou d'une Invasion dimensionnelle ; les objets achetés, fabriqués ou reçus n'alertent pas. Une alerte personnalisée exige tout ce qu'elle nomme. La première alerte correspondante, par défaut d'abord, choisit le son.",
    },
    es: {
      title: "Alertas de botín", nOn: (n) => `${n} activa${n === 1 ? "" : "s"}`, off: "Desactivadas", alertMe: "Alertas activadas",
      sound: "Sonido", volume: "Volumen", test: "Probar", noSound: "Sin sonido", defaultSound: (s) => `Predeterminado (${s})`, card: "Tarjeta en pantalla",
      from: "Alertar por", monsters: "Botín de monstruos", gathering: "Recolección", rewards: "Recompensas de evento",
      defaults: "Alertas predeterminadas", yours: "Tus alertas", add: "Nueva alerta", noneYet: "Aún ninguna: añade una para los objetos que quieras.",
      andAbove: (g) => `${g} o superior`, gear: (g) => `Equipo ${g} desde nivel de objeto`, refining: (stone, g) => `${stone}: ${g} o superior`,
      skins: "Apariencias", souls: "Almas de mascota", soulsSub: "El alma de cualquier mascota",
      edit: "Editar", remove: "Eliminar", save: "Guardar", cancel: "Cancelar", up: "Subir",
      name: "Nombre", namePh: "Opcional: se muestra en la tarjeta", grade: "Grado", group: "Categoría", kind: "Tipo", any: "Todos",
      level: "Nivel de objeto desde", levelPh: "todos", words: "El nombre contiene", wordsPh: "p. ej. Piedra de refinamiento",
      items: "Objetos", itemsPh: "Buscar un objeto para añadir", levelPlus: (n) => `nivel de objeto ${n}+`, nItems: (n) => `${n} objetos`,
      matches: (n, some) => `Coincide con ${n === 1 ? "1 objeto" : `${n} objetos`}: ${some}`, matchesNone: "Aún no coincide con nada: elige un grado, una categoría, palabras u objetos.",
      recent: "Alertas recientes", noRecent: "Aún no hay alertas.", sample: "Probar", close: "Cerrar", drag: "Arrastra para mover",
      note: "Una alerta llega cuando un objeto cae para ti (en grupo, tu propio botín), al recolectarlo, o con una recompensa del Festival Shugo o de una Invasión dimensional; los objetos comprados, fabricados o recibidos no alertan. Una alerta personalizada exige todo lo que nombra. La primera alerta que cumple un objeto, predeterminadas primero, elige el sonido.",
    },
    pt: {
      title: "Alertas de saque", nOn: (n) => `${n} ativo${n === 1 ? "" : "s"}`, off: "Desligados", alertMe: "Alertas ligados",
      sound: "Som", volume: "Volume", test: "Testar", noSound: "Sem som", defaultSound: (s) => `Padrão (${s})`, card: "Cartão na tela",
      from: "Alertar para", monsters: "Saque de monstros", gathering: "Coleta", rewards: "Recompensas de evento",
      defaults: "Alertas padrão", yours: "Seus alertas", add: "Novo alerta", noneYet: "Nenhum ainda: adicione um para os itens que você quer.",
      andAbove: (g) => `${g} ou acima`, gear: (g) => `Equipamento ${g} a partir do nível de item`, refining: (stone, g) => `${stone}: ${g} ou acima`,
      skins: "Aparências", souls: "Almas de mascote", soulsSub: "A alma de qualquer mascote",
      edit: "Editar", remove: "Excluir", save: "Salvar", cancel: "Cancelar", up: "Subir",
      name: "Nome", namePh: "Opcional: mostrado no cartão", grade: "Grau", group: "Categoria", kind: "Tipo", any: "Todos",
      level: "Nível de item a partir de", levelPh: "todos", words: "O nome contém", wordsPh: "ex.: Pedra de Refino",
      items: "Itens", itemsPh: "Buscar um item para adicionar", levelPlus: (n) => `nível de item ${n}+`, nItems: (n) => `${n} itens`,
      matches: (n, some) => `Corresponde a ${n === 1 ? "1 item" : `${n} itens`}: ${some}`, matchesNone: "Ainda não corresponde a nada: escolha um grau, uma categoria, palavras ou itens.",
      recent: "Alertas recentes", noRecent: "Nenhum alerta ainda.", sample: "Testar", close: "Fechar", drag: "Arraste para mover",
      note: "Um alerta vem quando um item cai para você (em grupo, seu próprio saque), ao coletá-lo, ou com uma recompensa do Festival Shugo ou de uma Invasão Dimensional; itens comprados, fabricados ou recebidos não alertam. Um alerta personalizado exige tudo o que nomeia. O primeiro alerta que o item atende, padrão primeiro, escolhe o som.",
    },
    ru: {
      title: "Оповещения о добыче", nOn: (n) => `Вкл.: ${n}`, off: "Выкл.", alertMe: "Оповещения вкл.",
      sound: "Звук", volume: "Громкость", test: "Проверить", noSound: "Без звука", defaultSound: (s) => `По умолчанию (${s})`, card: "Карточка на экране",
      from: "Оповещать о", monsters: "Добыча с монстров", gathering: "Сбор", rewards: "Награды событий",
      defaults: "Стандартные оповещения", yours: "Ваши оповещения", add: "Новое оповещение", noneYet: "Пока нет: добавьте оповещение для нужных предметов.",
      andAbove: (g) => `${g} и выше`, gear: (g) => `Снаряжение «${g}» от уровня предмета`, refining: (stone, g) => `${stone}: ${g} и выше`,
      skins: "Облики", souls: "Души питомцев", soulsSub: "Душа любого питомца",
      edit: "Изменить", remove: "Удалить", save: "Сохранить", cancel: "Отмена", up: "Выше",
      name: "Название", namePh: "Необязательно: видно на карточке", grade: "Качество", group: "Категория", kind: "Тип", any: "Все",
      level: "Уровень предмета от", levelPh: "любой", words: "Название содержит", wordsPh: "напр. Камень очищения",
      items: "Предметы", itemsPh: "Найти предмет, чтобы добавить", levelPlus: (n) => `уровень предмета ${n}+`, nItems: (n) => `предметов: ${n}`,
      matches: (n, some) => `Подходит предметов: ${n} — ${some}`, matchesNone: "Пока ничего не подходит: выберите качество, категорию, слова или предметы.",
      recent: "Последние оповещения", noRecent: "Оповещений пока нет.", sample: "Проверить", close: "Закрыть", drag: "Перетащите, чтобы переместить",
      note: "Оповещение приходит, когда предмет выпадает вам (в группе — ваша собственная добыча), когда вы его собираете или получаете в награду за Фестиваль шугов или Пространственное вторжение; купленные, созданные или полученные предметы не оповещают. Своё оповещение требует всего, что в нём указано. Звук выбирает первое подходящее оповещение, стандартные первыми.",
    },
    "zh-Hant": {
      title: "掉落提醒", nOn: (n) => `已開啟 ${n} 個`, off: "關閉", alertMe: "開啟提醒",
      sound: "音效", volume: "音量", test: "測試", noSound: "無音效", defaultSound: (s) => `預設(${s})`, card: "在畫面上顯示卡片",
      from: "提醒來源", monsters: "怪物掉落", gathering: "採集", rewards: "活動獎勵",
      defaults: "預設提醒", yours: "我的提醒", add: "新增提醒", noneYet: "尚無:為想要的物品新增提醒。",
      andAbove: (g) => `${g}以上`, gear: (g) => `${g}裝備,物品等級`, refining: (stone, g) => `${stone}:${g}以上`,
      skins: "外觀", souls: "寵物靈魂", soulsSub: "任何寵物的靈魂",
      edit: "編輯", remove: "刪除", save: "儲存", cancel: "取消", up: "上移",
      name: "名稱", namePh: "選填:顯示在卡片上", grade: "等級", group: "分類", kind: "類型", any: "全部",
      level: "物品等級從", levelPh: "全部", words: "名稱包含", wordsPh: "例:精煉石",
      items: "物品", itemsPh: "搜尋要新增的物品", levelPlus: (n) => `物品等級 ${n} 以上`, nItems: (n) => `${n} 個物品`,
      matches: (n, some) => `符合 ${n} 個物品:${some}`, matchesNone: "尚無符合:請選擇等級、分類、文字或物品。",
      recent: "最近的提醒", noRecent: "尚無提醒。", sample: "測試", close: "關閉", drag: "拖曳以移動",
      note: "物品掉落給你(組隊時為你自己的掉落)、採集到,或從修果慶典、次元侵略獎勵獲得時提醒;購買、製作或收到的物品不提醒。自訂提醒須符合所有指定條件。音效依物品最先符合的提醒(預設優先)。",
    },
    "zh-Hans": {
      title: "掉落提醒", nOn: (n) => `已开启 ${n} 个`, off: "关闭", alertMe: "开启提醒",
      sound: "音效", volume: "音量", test: "测试", noSound: "无音效", defaultSound: (s) => `默认(${s})`, card: "在画面上显示卡片",
      from: "提醒来源", monsters: "怪物掉落", gathering: "采集", rewards: "活动奖励",
      defaults: "默认提醒", yours: "我的提醒", add: "新增提醒", noneYet: "尚无:为想要的物品新增提醒。",
      andAbove: (g) => `${g}以上`, gear: (g) => `${g}装备,物品等级`, refining: (stone, g) => `${stone}:${g}以上`,
      skins: "外观", souls: "宠物灵魂", soulsSub: "任何宠物的灵魂",
      edit: "编辑", remove: "删除", save: "保存", cancel: "取消", up: "上移",
      name: "名称", namePh: "选填:显示在卡片上", grade: "等级", group: "分类", kind: "类型", any: "全部",
      level: "物品等级从", levelPh: "全部", words: "名称包含", wordsPh: "例:精炼石",
      items: "物品", itemsPh: "搜索要新增的物品", levelPlus: (n) => `物品等级 ${n} 以上`, nItems: (n) => `${n} 个物品`,
      matches: (n, some) => `符合 ${n} 个物品:${some}`, matchesNone: "尚无符合:请选择等级、分类、文字或物品。",
      recent: "最近的提醒", noRecent: "尚无提醒。", sample: "测试", close: "关闭", drag: "拖动以移动",
      note: "物品掉落给你(组队时为你自己的掉落)、采集到,或从修果庆典、次元侵略奖励获得时提醒;购买、制作或收到的物品不提醒。自定义提醒须符合所有指定条件。音效依物品最先符合的提醒(默认优先)。",
    },
  };
  // Event Timers' names for the same sounds (sounds.js is shared).
  const SOUND_WORDS = {
    en: { chime: "Chime", bell: "Bell", sparkle: "Sparkle", ping: "Ping", soft: "Soft", gong: "Gong", horn: "Horn", harp: "Harp", alarm: "Alarm", crystal: "Crystal", marimba: "Marimba", kalimba: "Kalimba", epiano: "Electric piano", sonar: "Sonar", fanfare: "Fanfare", warhorn: "War horn", taiko: "Taiko drums" },
    ko: { chime: "차임", bell: "종", sparkle: "반짝임", ping: "핑", soft: "부드러움", gong: "징", horn: "뿔피리", harp: "하프", alarm: "경보", crystal: "크리스털", marimba: "마림바", kalimba: "칼림바", epiano: "일렉트릭 피아노", sonar: "소나", fanfare: "팡파르", warhorn: "전투 뿔피리", taiko: "태고 북" },
    ja: { chime: "チャイム", bell: "ベル", sparkle: "きらめき", ping: "ピン", soft: "ソフト", gong: "銅鑼", horn: "ホルン", harp: "ハープ", alarm: "アラーム", crystal: "クリスタル", marimba: "マリンバ", kalimba: "カリンバ", epiano: "エレピ", sonar: "ソナー", fanfare: "ファンファーレ", warhorn: "戦の角笛", taiko: "和太鼓" },
    de: { chime: "Glockenspiel", bell: "Glocke", sparkle: "Funkeln", ping: "Ping", soft: "Sanft", gong: "Gong", horn: "Horn", harp: "Harfe", alarm: "Alarm", crystal: "Kristall", marimba: "Marimba", kalimba: "Kalimba", epiano: "E-Piano", sonar: "Sonar", fanfare: "Fanfare", warhorn: "Kriegshorn", taiko: "Taiko-Trommeln" },
    fr: { chime: "Carillon", bell: "Cloche", sparkle: "Scintillement", ping: "Ping", soft: "Doux", gong: "Gong", horn: "Cor", harp: "Harpe", alarm: "Alarme", crystal: "Cristal", marimba: "Marimba", kalimba: "Kalimba", epiano: "Piano électrique", sonar: "Sonar", fanfare: "Fanfare", warhorn: "Cor de guerre", taiko: "Tambours taiko" },
    es: { chime: "Campanilla", bell: "Campana", sparkle: "Destello", ping: "Ping", soft: "Suave", gong: "Gong", horn: "Cuerno", harp: "Arpa", alarm: "Alarma", crystal: "Cristal", marimba: "Marimba", kalimba: "Kalimba", epiano: "Piano eléctrico", sonar: "Sonar", fanfare: "Fanfarria", warhorn: "Cuerno de guerra", taiko: "Tambores taiko" },
    pt: { chime: "Carrilhão", bell: "Sino", sparkle: "Brilho", ping: "Ping", soft: "Suave", gong: "Gongo", horn: "Trompa", harp: "Harpa", alarm: "Alarme", crystal: "Cristal", marimba: "Marimba", kalimba: "Kalimba", epiano: "Piano elétrico", sonar: "Sonar", fanfare: "Fanfarra", warhorn: "Trompa de guerra", taiko: "Tambores taiko" },
    ru: { chime: "Перезвон", bell: "Колокол", sparkle: "Искры", ping: "Пинг", soft: "Мягкий", gong: "Гонг", horn: "Рог", harp: "Арфа", alarm: "Тревога", crystal: "Кристалл", marimba: "Маримба", kalimba: "Калимба", epiano: "Электропиано", sonar: "Сонар", fanfare: "Фанфары", warhorn: "Боевой рог", taiko: "Барабаны тайко" },
    "zh-Hant": { chime: "鐘聲", bell: "鈴聲", sparkle: "閃爍", ping: "叮", soft: "柔和", gong: "銅鑼", horn: "號角", harp: "豎琴", alarm: "警報", crystal: "水晶", marimba: "馬林巴", kalimba: "卡林巴", epiano: "電鋼琴", sonar: "聲納", fanfare: "凱旋號角", warhorn: "戰爭號角", taiko: "太鼓" },
    "zh-Hans": { chime: "钟声", bell: "铃声", sparkle: "闪烁", ping: "叮", soft: "柔和", gong: "铜锣", horn: "号角", harp: "竖琴", alarm: "警报", crystal: "水晶", marimba: "马林巴", kalimba: "卡林巴", epiano: "电钢琴", sonar: "声呐", fanfare: "凯旋号角", warhorn: "战争号角", taiko: "太鼓" },
  };

  const lang = () => (typeof language === "string" && WORDS[language] ? language : "en");
  const w = (k) => WORDS[lang()]?.[k] ?? WORDS.en[k];
  // A text in a language, else English: item-kinds.js's are lists in
  // KIND_LANGS' order, collection.js's objects by language.
  const inLanguage = (t, code) => {
    if (!t) return "";
    if (Array.isArray(t)) return t[KIND_LANGS.indexOf(code)] ?? t[0] ?? "";
    return t[code] ?? t.en ?? "";
  };
  const code = () => (typeof language === "string" ? language : "en");
  const kindText = (i) => (i == null || i < 0 ? "" : inLanguage(KIND_TEXT[i], code()));
  // An item's name in every language: its own, or collection.js's (-1).
  function nameOf(id) {
    const i = ALERT_ITEMS[id]?.[3];
    if (i >= 0) return KIND_TEXT[i];
    const listed = (typeof DROP_ITEMS !== "undefined" && DROP_ITEMS[id]) || (typeof UNIQUE_ITEMS !== "undefined" && UNIQUE_ITEMS[id]);
    return listed && typeof COLLECTION_TEXT !== "undefined" ? COLLECTION_TEXT[listed[1]] : null;
  }
  // The name without the game's last bracket ("(Bound)"), as the Drops tab lists it.
  const plain = (s) => String(s || "").replace(/\s*[(（][^()（）]*[)）]\s*$/, "");
  const itemName = (id) => plain(inLanguage(nameOf(id), code())) || `#${id}`;
  const gradeName = (g) => kindText(ITEM_GRADE_NAMES[g]);
  const groupKeyOf = (kind) => ITEM_GROUPS[ITEM_KINDS[kind]?.[0]]?.[0];
  const kindKeyOf = (kind) => ITEM_KINDS[kind]?.[2];
  const groupName = (key) => kindText(ITEM_GROUPS.find(([k]) => k === key)?.[1]);
  const kindName = (key) => kindText(ITEM_KINDS.find((k) => k[2] === key)?.[1]);
  const soundName = (s) => SOUND_WORDS[lang()]?.[s] ?? SOUND_WORDS.en[s] ?? s;
  const num = (n) => Math.round(n).toLocaleString(typeof language === "string" ? language : "en");

  // ---- Which items an alert is for ------------------------------------------
  // A rule: { items, grades, groups, kinds (their keys), minLevel, text }, all
  // optional; an item meets it when it meets every one it names, and a rule
  // that names nothing is met by nothing.
  function nameHas(id, words) {
    const t = nameOf(id);
    return [inLanguage(t, code()), inLanguage(t, "en")].some((n) => n && n.toLowerCase().includes(words));
  }
  function matches(rule, id) {
    const row = ALERT_ITEMS[id];
    if (!row || !rule) return false;
    const [grade, kind, level] = row;
    let named = false;
    const need = (list, value) => {
      if (!Array.isArray(list) || !list.length) return true;
      named = true;
      return list.includes(value);
    };
    if (!need(rule.items, Number(id)) || !need(rule.grades, grade) || !need(rule.groups, groupKeyOf(kind)) || !need(rule.kinds, kindKeyOf(kind))) return false;
    if (Number(rule.minLevel) > 0) {
      named = true;
      if (!(level >= Number(rule.minLevel))) return false;
    }
    const words = String(rule.text || "").trim().toLowerCase();
    if (words) {
      named = true;
      if (!nameHas(id, words)) return false;
    }
    return named;
  }

  // The default alerts, in order: what each is for (given its saved
  // settings), and its label.
  const PRESETS = [
    { id: "unique", on: true, rule: () => ({ grades: [3, 4, 5] }),
      label: () => w("andAbove")(gradeName(3)), sub: () => [3, 4, 5].map(gradeName).join(", ") },
    { id: "heroic", rule: () => ({ grades: [4, 5] }),
      label: () => w("andAbove")(gradeName(4)), sub: () => [4, 5].map(gradeName).join(", ") },
    { id: "gear", rule: (p) => ({ grades: [3, 4, 5], groups: GEAR, minLevel: Number(p?.level) > 0 ? Number(p.level) : GEAR_LEVEL }),
      label: () => w("gear")(gradeName(3)), sub: () => GEAR.map(groupName).join(", ") },
    { id: "refining", rule: () => ({ items: ITEM_FAMILIES.refining, grades: [2, 3, 4, 5] }),
      label: () => w("refining")(itemName(REFINING_STONE), gradeName(2)),
      sub: () => [...new Set(ITEM_FAMILIES.refining.filter((id) => [2, 3, 4, 5].includes(ALERT_ITEMS[id]?.[0])).map(itemName))].join(", ") },
    { id: "skins", rule: () => ({ items: ITEM_FAMILIES.skins }),
      label: () => w("skins"), sub: () => [itemName(POKO_BUNDLE), kindName("Usable/SkinShop") || ""].filter(Boolean).join(", ") },
    { id: "souls", rule: () => ({ kinds: ["Usable/VehicleSoul"] }),
      label: () => w("souls"), sub: () => w("soulsSub") },
  ];

  // Saved: on; sound and volume; card; which drops alert; each default's on,
  // sound (and the gear's level); the custom alerts, in order.
  let cfg = { on: true, sound: "chime", volume: 70, card: true, sources: { monsters: true, gathering: true, rewards: true }, presets: {}, custom: [], open: false };
  let log = [];
  const presetOn = (p) => cfg.presets[p.id]?.on ?? !!p.on;
  // Every alert on, in order: { label, sound, rule }.
  function active() {
    const list = [];
    for (const p of PRESETS) if (presetOn(p)) list.push({ id: p.id, label: p.label(), sound: cfg.presets[p.id]?.sound || "", rule: p.rule(cfg.presets[p.id]) });
    for (const c of cfg.custom) if (c.on !== false) list.push({ id: c.id, label: c.name || summary(c), sound: c.sound || "", rule: c });
    return list;
  }
  // The first alert an item meets, or null.
  const alertFor = (id) => (cfg.on ? active().find((a) => matches(a.rule, id)) || null : null);

  // A custom alert in words, when it has no name.
  function summary(rule) {
    const parts = [];
    if (rule.grades?.length) parts.push(rule.grades.map(gradeName).join("/"));
    if (rule.kinds?.length) parts.push(rule.kinds.map(kindName).join("/"));
    else if (rule.groups?.length) parts.push(rule.groups.map(groupName).join("/"));
    if (Number(rule.minLevel) > 0) parts.push(w("levelPlus")(rule.minLevel));
    if (String(rule.text || "").trim()) parts.push(`“${rule.text.trim()}”`);
    if (rule.items?.length) parts.push(rule.items.length <= 2 ? rule.items.map(itemName).join(", ") : w("nItems")(rule.items.length));
    return parts.join(" · ") || "—";
  }
  // The items a rule is for: how many, and the first few named.
  function coverage(rule) {
    const ids = Object.keys(ALERT_ITEMS).map(Number).filter((id) => matches(rule, id));
    const names = [...new Set(ids.sort((a, b) => ALERT_ITEMS[b][0] - ALERT_ITEMS[a][0] || a - b).map(itemName))];
    return { count: ids.length, some: names.slice(0, 3).join(", ") + (names.length > 3 ? ", …" : "") };
  }

  // ---- A drop ---------------------------------------------------------------
  const sourceOf = (kind) => (kind === "monsters" ? "monsters" : kind === "gathering" ? "gathering" : "rewards");
  let queue = [];
  let flushTimer = null;
  let lastSoundAt = 0;
  let cardRows = [];
  let cardTimer = null;
  let cardShown = false;
  let cardSample = false;

  // collection-ui.js: { item, count, kind ("monsters", "gathering",
  // "festival", "invasion", "event"), source (words), at (ms) }.
  function drop(e) {
    if (!cfg.on || !e || !e.item) return;
    const at = Number(e.at) || Date.now();
    if (!(Date.now() - at < LIVE_MS)) return;
    if (cfg.sources?.[sourceOf(e.kind)] === false) return;
    const hit = alertFor(Number(e.item));
    if (!hit) return;
    queue.push({ at, item: Number(e.item), count: Number(e.count) || 1, kind: e.kind, source: e.source || "", label: hit.label, sound: hit.sound });
    if (!flushTimer) flushTimer = setTimeout(flush, BURST_MS);
  }

  function flush() {
    flushTimer = null;
    const burst = queue;
    queue = [];
    if (!burst.length) return;
    log = [...burst.map((a) => [a.at, a.item, a.count, a.kind, a.source, a.label]).reverse(), ...log].slice(0, LOG_KEEP);
    a2.storage.set(LOG_KEY, log).catch(() => {});
    // The sound of the best item's alert.
    const best = burst.reduce((a, b) => ((RANK[ALERT_ITEMS[b.item]?.[0]] ?? 0) > (RANK[ALERT_ITEMS[a.item]?.[0]] ?? 0) ? b : a));
    play(best.sound || cfg.sound);
    if (cfg.card) showCard(burst);
    renderPanel();
  }

  function play(sound) {
    if (!sound || sound === "off" || typeof playSound !== "function") return;
    const now = Date.now();
    if (now - lastSoundAt < SOUND_GAP_MS) return;
    lastSoundAt = now;
    if (typeof setSoundVolume === "function") setSoundVolume(cfg.volume);
    playSound(sound);
  }

  // ---- The card (a widget: widget.js draws it) ------------------------------
  const canCard = () => !!(a2.widgets && typeof a2.widgets.open === "function");
  const cardRow = (a) => ({ name: itemName(a.item), grade: ALERT_ITEMS[a.item]?.[0] ?? 0, count: a.count, source: a.source || "", label: a.label || "" });
  async function showCard(burst, { sample = false, keep = false } = {}) {
    if (!canCard()) return;
    const previous = sample || cardSample ? [] : cardRows;
    cardSample = sample;
    cardRows = [...burst.map(cardRow).reverse(), ...previous].slice(0, CARD_ROWS);
    const height = 34 + cardRows.length * 40 + 8;
    const opened = await a2.widgets.open(CARD, { width: CARD_WIDTH, height, displayName: w("title") }).then(() => true, () => false);
    if (!opened || sample !== cardSample) return;
    cardShown = true;
    sendCard();
    clearTimeout(cardTimer);
    cardTimer = keep ? null : setTimeout(closeCard, CARD_MS);
  }
  function sendCard() {
    if (!cardShown) return;
    a2.widgets.send(CARD, { title: w("title"), rows: cardRows, labels: { close: w("close"), drag: w("drag") } }).catch(() => {});
  }
  function closeCard() {
    clearTimeout(cardTimer);
    cardTimer = null;
    cardRows = [];
    cardSample = false;
    if (cardShown) a2.widgets.close(CARD).catch(() => {});
    cardShown = false;
  }
  // A few real items, for Test and while the layout is edited.
  function sampleBurst() {
    const pick = (test) => Number(Object.keys(ALERT_ITEMS).find((id) => test(ALERT_ITEMS[id], Number(id))));
    const stone = ITEM_FAMILIES.refining.find((id) => ALERT_ITEMS[id]?.[0] === 2) || REFINING_STONE;
    const gear = pick(([g, kind, level]) => g === 3 && GEAR.includes(groupKeyOf(kind)) && level >= GEAR_LEVEL);
    const now = Date.now();
    return [
      { at: now, item: stone, count: 2, kind: "monsters", source: w("monsters"), label: w("sample") },
      ...(gear ? [{ at: now, item: gear, count: 1, kind: "monsters", source: w("monsters"), label: w("sample") }] : []),
    ];
  }
  a2.on("widget-message", (msg) => {
    if (msg?.name !== CARD) return;
    if (msg.data?.hello) sendCard();
    if (msg.data?.close) closeCard();
  });
  // Shown while the layout is edited, so it can be placed.
  a2.on("layout", ({ editing } = {}) => {
    if (editing && cfg.on && cfg.card) showCard(sampleBurst(), { sample: true, keep: true });
    else if (!editing && cardSample) closeCard();
  });

  // ---- Saved ----------------------------------------------------------------
  const save = () => a2.storage.set(KEY, cfg).catch(() => {});
  const loaded = Promise.all([
    a2.storage.get(KEY).catch(() => null),
    a2.storage.get(LOG_KEY).catch(() => null),
  ]).then(([saved, savedLog]) => {
    if (saved && typeof saved === "object") {
      cfg = { ...cfg, ...saved, sources: { ...cfg.sources, ...(saved.sources || {}) }, presets: { ...(saved.presets || {}) },
        custom: Array.isArray(saved.custom) ? saved.custom : [] };
    }
    if (Array.isArray(savedLog)) log = savedLog.slice(0, LOG_KEEP);
    renderPanel();
  });

  // ---- The panel, above the Drops list --------------------------------------
  const view = typeof document !== "undefined" ? document.querySelector(".dropAlerts") : null;
  // The custom alert being made or edited (a copy until saved), and its item search.
  let draft = null;
  let itemSearch = "";
  const h = (tag, props, ...children) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else if (k.startsWith("data-") || k.startsWith("aria-") || k === "role" || k === "title" || k === "for") e.setAttribute(k, v === true ? "" : v);
      else e[k] = v;
    }
    for (const c of children.flat()) if (c != null && c !== false) e.append(c);
    return e;
  };
  const tick = (cls, on, label, data = {}) => h("label", { class: `kRadio ${cls}` }, h("input", { type: "checkbox", checked: !!on, ...data }), ` ${label}`);
  function soundSelect(value, data, withDefault) {
    const sel = h("select", { class: `kChar daSound${withDefault && !value ? " isDefault" : ""}`, ...data });
    if (withDefault) sel.append(h("option", { value: "", text: w("defaultSound")(cfg.sound === "off" ? w("noSound") : soundName(cfg.sound)) }));
    for (const s of SOUNDS_IN_ORDER) sel.append(h("option", { value: s, text: soundName(s) }));
    sel.append(h("option", { value: "off", text: w("noSound") }));
    sel.value = value ?? "";
    return sel;
  }

  // A line icon, drawn in the text's colour.
  function icon(cls, d) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", cls);
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
    return svg;
  }
  const bellIcon = () => icon("daBell", "M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0");

  function renderPanel() {
    if (!view) return;
    const typing = view.contains(document.activeElement) && document.activeElement.dataset?.keep
      ? { key: document.activeElement.dataset.keep, caret: document.activeElement.selectionStart } : null;
    const on = active().length;
    const head = h("button", { type: "button", class: "daHead", "aria-expanded": String(!!cfg.open), "data-act": "toggle" },
      bellIcon(), h("b", { text: w("title") }),
      h("span", { class: `daState${cfg.on && on ? " on" : ""}`, text: cfg.on && on ? w("nOn")(on) : w("off") }),
      h("span", { class: "daChevron", "aria-hidden": "true", text: cfg.open ? "▴" : "▾" }));
    const parts = [head];
    if (cfg.open) parts.push(body());
    view.replaceChildren(...parts);
    if (typing) {
      const again = view.querySelector(`[data-keep="${typing.key}"]`);
      if (again) {
        again.focus();
        if (typing.caret != null) try { again.setSelectionRange(typing.caret, typing.caret); } catch {}
      }
    }
  }

  function body() {
    const box = h("div", { class: "daBody" });
    // On, sound, card; which drops alert.
    const top = h("div", { class: "sRow daTop" },
      tick("daOn", cfg.on, w("alertMe"), { "data-set": "on" }),
      h("span", { class: "muted dLabel", text: w("sound") }), soundSelect(cfg.sound, { "data-set": "sound" }),
      h("input", { type: "range", class: "daVolume", min: 0, max: 100, step: 5, value: cfg.volume, title: `${w("volume")} ${cfg.volume}%`, "aria-label": w("volume"), "data-set": "volume" }),
      h("button", { type: "button", class: "chipBtn", "data-act": "test", text: w("test") }));
    const opts = h("div", { class: "sRow daOpts" },
      tick("", cfg.card, w("card"), { "data-set": "card" }),
      h("span", { class: "muted dLabel", text: w("from") }),
      ...["monsters", "gathering", "rewards"].map((s) => tick("", cfg.sources?.[s] !== false, w(s), { "data-source": s })));
    box.append(top, opts);
    if (!cfg.on) box.classList.add("off");

    // The default alerts.
    box.append(h("div", { class: "daTitle", text: w("defaults") }));
    const presets = h("div", { class: "daList" });
    for (const p of PRESETS) {
      const saved = cfg.presets[p.id] || {};
      const label = h("label", { class: "daName" }, h("input", { type: "checkbox", checked: presetOn(p), "data-preset": p.id }), ` ${p.label()}`);
      if (p.id === "gear") {
        label.append(" ", h("input", { type: "number", class: "daLevel", min: 1, max: 999, step: 1, value: Number(saved.level) > 0 ? saved.level : GEAR_LEVEL, "aria-label": w("level"), "data-gear-level": "1" }));
      }
      presets.append(h("div", { class: `daRow${presetOn(p) ? " on" : ""}` },
        h("div", { class: "daMain" }, label, h("div", { class: "daSub", text: p.sub() })),
        soundSelect(saved.sound || "", { "data-preset-sound": p.id }, true)));
    }
    box.append(presets);

    // Custom alerts.
    box.append(h("div", { class: "daTitle", text: w("yours") }));
    const custom = h("div", { class: "daList" });
    cfg.custom.forEach((c, i) => {
      if (draft && draft.id === c.id) {
        custom.append(editor());
        return;
      }
      custom.append(h("div", { class: `daRow${c.on !== false ? " on" : ""}` },
        h("div", { class: "daMain" },
          h("label", { class: "daName" }, h("input", { type: "checkbox", checked: c.on !== false, "data-custom": c.id }), ` ${c.name || summary(c)}`),
          h("div", { class: "daSub", text: c.name ? summary(c) : "" })),
        soundSelect(c.sound || "", { "data-custom-sound": c.id }, true),
        h("span", { class: "daBtns" },
          i > 0 ? h("button", { type: "button", class: "iconBtn", title: w("up"), "aria-label": w("up"), "data-act": "up", "data-id": c.id }, icon("daIcon", "M12 19V5M6 11l6-6 6 6")) : null,
          h("button", { type: "button", class: "chipBtn", "data-act": "edit", "data-id": c.id, text: w("edit") }),
          h("button", { type: "button", class: "iconBtn", title: w("remove"), "aria-label": w("remove"), "data-act": "remove", "data-id": c.id, text: "×" }))));
    });
    if (draft && !cfg.custom.some((c) => c.id === draft.id)) custom.append(editor());
    if (!cfg.custom.length && !draft) custom.append(h("p", { class: "muted daEmpty", text: w("noneYet") }));
    box.append(custom);
    if (!draft) box.append(h("button", { type: "button", class: "chipBtn daAdd", "data-act": "add", text: `+ ${w("add")}` }));

    // What alerted lately.
    box.append(h("div", { class: "daTitle", text: w("recent") }));
    if (!log.length) box.append(h("p", { class: "muted daEmpty", text: w("noRecent") }));
    else {
      const list = h("ul", { class: "daLog" });
      for (const [at, item, count, , source] of log.slice(0, LOG_SHOWN)) {
        const time = new Date(at).toLocaleTimeString(typeof language === "string" ? language : "en", { hour: "2-digit", minute: "2-digit" });
        list.append(h("li", null, h("span", { class: "kAt", text: time }),
          h("span", { class: `gName g${ALERT_ITEMS[item]?.[0] ?? 0}`, text: `${itemName(item)}${count > 1 ? ` ×${num(count)}` : ""}` }),
          h("span", { class: "muted", text: source || "" })));
      }
      box.append(list);
    }
    box.append(h("p", { class: "kNote", text: w("note") }));
    return box;
  }

  // The custom alert being made or edited.
  function editor() {
    const d = draft;
    const form = h("div", { class: "daEdit" });
    form.append(h("label", { class: "daField" }, h("span", { class: "muted", text: w("name") }),
      h("input", { type: "text", class: "search daText", value: d.name || "", placeholder: w("namePh"), maxLength: 60, spellcheck: false, "data-draft": "name", "data-keep": "name" })));

    const grades = h("div", { class: "chips daGrades", role: "group", "aria-label": w("grade") });
    for (const g of GRADES) {
      grades.append(h("button", { type: "button", class: `g${g}`, "aria-pressed": String(!!d.grades?.includes(g)), "data-grade": g, text: gradeName(g) }));
    }
    form.append(h("div", { class: "daField" }, h("span", { class: "muted", text: w("grade") }), grades));

    const group = h("select", { class: "kChar", "data-draft": "group", "aria-label": w("group") }, h("option", { value: "", text: w("any") }),
      ...ITEM_GROUPS.map(([key, name]) => h("option", { value: key, text: kindText(name) })));
    group.value = d.groups?.[0] || "";
    const kinds = ITEM_KINDS.filter(([g]) => ITEM_GROUPS[g]?.[0] === group.value);
    const kind = h("select", { class: "kChar", "data-draft": "kind", "aria-label": w("kind"), disabled: !group.value || kinds.length < 2 },
      h("option", { value: "", text: w("any") }), ...kinds.map(([, name, key]) => h("option", { value: key, text: kindText(name) })));
    kind.value = d.kinds?.[0] || "";
    form.append(h("div", { class: "daField" }, h("span", { class: "muted", text: w("group") }), group, h("span", { class: "muted", text: w("kind") }), kind));

    form.append(h("div", { class: "daField" },
      h("span", { class: "muted", text: w("level") }),
      h("input", { type: "number", class: "daLevel", min: 0, max: 999, step: 1, value: Number(d.minLevel) > 0 ? d.minLevel : "", placeholder: w("levelPh"), "data-draft": "minLevel" }),
      h("span", { class: "muted", text: w("words") }),
      h("input", { type: "text", class: "search daText daWords", value: d.text || "", placeholder: w("wordsPh"), maxLength: 40, spellcheck: false, "data-draft": "text", "data-keep": "text" })));

    const chosen = h("div", { class: "chips daChosen" });
    for (const id of d.items || []) {
      chosen.append(h("button", { type: "button", class: `g${ALERT_ITEMS[id]?.[0] ?? 0}`, "data-unpick": id, title: w("remove"), text: `${itemName(id)} ×` }));
    }
    form.append(h("div", { class: "daField daItems" }, h("span", { class: "muted", text: w("items") }),
      h("input", { type: "search", class: "search daText", value: itemSearch, placeholder: w("itemsPh"), spellcheck: false, "data-item-search": "1", "data-keep": "items" })),
    h("div", { class: "daResults" }, results()), chosen);

    form.append(h("p", { class: "daMatches" }, matchLine()));
    form.append(h("div", { class: "daBtns" },
      h("button", { type: "button", class: "chipBtn primary", "data-act": "save", text: w("save") }),
      h("button", { type: "button", class: "chipBtn", "data-act": "cancel", text: w("cancel") })));
    return form;
  }
  function matchLine() {
    const { count, some } = coverage(draft);
    return count ? w("matches")(num(count), some) : w("matchesNone");
  }
  // Up to 8 items whose name has the words searched, the best grades first.
  function results() {
    const q = itemSearch.trim().toLowerCase();
    if (q.length < 2) return [];
    const picked = new Set(draft.items || []);
    const seen = new Set();
    const found = Object.keys(ALERT_ITEMS).map(Number).filter((id) => !picked.has(id) && nameHas(id, q))
      .sort((a, b) => (RANK[ALERT_ITEMS[b][0]] ?? 0) - (RANK[ALERT_ITEMS[a][0]] ?? 0) || itemName(a).localeCompare(itemName(b)))
      .filter((id) => {
        // One of each name and grade (the Bound copy of an item is the same to a player)...
        const k = `${itemName(id)}|${ALERT_ITEMS[id][0]}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      }).slice(0, 8);
    return found.map((id) => h("button", { type: "button", class: `daResult gName g${ALERT_ITEMS[id][0]}`, "data-pick": id },
      `+ ${itemName(id)}`, ALERT_ITEMS[id][2] ? h("small", { class: "muted", text: ` Lv.${ALERT_ITEMS[id][2]}` }) : null));
  }
  // ...and picking one picks its copies of the same name and grade too.
  function copiesOf(id) {
    const name = itemName(id), grade = ALERT_ITEMS[id]?.[0];
    return Object.keys(ALERT_ITEMS).map(Number).filter((x) => itemName(x) === name && ALERT_ITEMS[x][0] === grade);
  }
  function refreshDraft() {
    if (!view || !draft) return;
    const line = view.querySelector(".daMatches");
    if (line) line.replaceChildren(matchLine());
    const res = view.querySelector(".daResults");
    if (res) res.replaceChildren(...results());
  }

  let volumeSave = null;
  if (view) {
    view.addEventListener("click", (e) => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      const id = e.target.closest("[data-id]")?.dataset.id;
      const grade = e.target.closest("[data-grade]")?.dataset.grade;
      const pick = e.target.closest("[data-pick]")?.dataset.pick;
      const unpick = e.target.closest("[data-unpick]")?.dataset.unpick;
      if (grade != null && draft) {
        const g = Number(grade);
        draft.grades = draft.grades?.includes(g) ? draft.grades.filter((x) => x !== g) : [...(draft.grades || []), g].sort();
      } else if (pick != null && draft) {
        draft.items = [...new Set([...(draft.items || []), ...copiesOf(Number(pick))])];
        itemSearch = "";
      } else if (unpick != null && draft) {
        const drop = new Set(copiesOf(Number(unpick)));
        draft.items = (draft.items || []).filter((x) => !drop.has(x));
      } else if (act === "toggle") {
        cfg.open = !cfg.open;
        save();
      } else if (act === "test") {
        if (typeof setSoundVolume === "function") setSoundVolume(cfg.volume);
        if (cfg.sound !== "off" && typeof playSound === "function") playSound(cfg.sound);
        if (cfg.card) showCard(sampleBurst(), { sample: true });
        return;
      } else if (act === "add") {
        draft = { id: `c${Date.now().toString(36)}`, on: true, name: "", grades: [], groups: [], kinds: [], minLevel: 0, text: "", items: [], sound: "" };
        itemSearch = "";
      } else if (act === "edit") {
        const c = cfg.custom.find((x) => x.id === id);
        if (c) draft = JSON.parse(JSON.stringify(c));
        itemSearch = "";
      } else if (act === "cancel") {
        draft = null;
      } else if (act === "save" && draft) {
        draft.name = String(draft.name || "").trim();
        const i = cfg.custom.findIndex((x) => x.id === draft.id);
        if (i >= 0) cfg.custom[i] = draft;
        else cfg.custom.push(draft);
        draft = null;
        save();
      } else if (act === "remove") {
        cfg.custom = cfg.custom.filter((x) => x.id !== id);
        if (draft?.id === id) draft = null;
        save();
      } else if (act === "up") {
        const i = cfg.custom.findIndex((x) => x.id === id);
        if (i > 0) [cfg.custom[i - 1], cfg.custom[i]] = [cfg.custom[i], cfg.custom[i - 1]];
        save();
      } else {
        return;
      }
      renderPanel();
    });
    view.addEventListener("input", (e) => {
      const t = e.target;
      if (t.dataset.set === "volume") {
        cfg.volume = Number(t.value);
        t.title = `${w("volume")} ${cfg.volume}%`;
        clearTimeout(volumeSave);
        volumeSave = setTimeout(save, 500);
      } else if (t.dataset.itemSearch && draft) {
        itemSearch = t.value;
        refreshDraft();
      } else if ((t.dataset.draft === "name" || t.dataset.draft === "text") && draft) {
        draft[t.dataset.draft] = t.value;
        refreshDraft();
      }
    });
    view.addEventListener("change", (e) => {
      const t = e.target;
      const d = t.dataset;
      if (d.set === "on") cfg.on = t.checked;
      else if (d.set === "card") cfg.card = t.checked;
      else if (d.set === "sound") cfg.sound = t.value;
      else if (d.set === "volume") cfg.volume = Number(t.value);
      else if (d.source) cfg.sources = { ...cfg.sources, [d.source]: t.checked };
      else if (d.preset) cfg.presets[d.preset] = { ...cfg.presets[d.preset], on: t.checked };
      else if (d.presetSound) cfg.presets[d.presetSound] = { ...cfg.presets[d.presetSound], sound: t.value };
      else if (d.gearLevel) cfg.presets.gear = { ...cfg.presets.gear, level: Math.max(1, Math.round(Number(t.value)) || GEAR_LEVEL) };
      else if (d.custom) {
        const c = cfg.custom.find((x) => x.id === d.custom);
        if (c) c.on = t.checked;
      } else if (d.customSound) {
        const c = cfg.custom.find((x) => x.id === d.customSound);
        if (c) c.sound = t.value;
      } else if (draft && d.draft === "group") {
        draft.groups = t.value ? [t.value] : [];
        draft.kinds = [];
      } else if (draft && d.draft === "kind") draft.kinds = t.value ? [t.value] : [];
      else if (draft && d.draft === "minLevel") draft.minLevel = Math.max(0, Math.round(Number(t.value)) || 0);
      else return;
      if (!draft || !d.draft) save();
      renderPanel();
    });
    if (typeof setSoundVolume === "function") loaded.then(() => setSoundVolume(cfg.volume));
  }
  a2.on("language", () => {
    renderPanel();
    sendCard();
  });

  globalThis.ledgerAlerts = { drop, matches, alertFor, summary, coverage, presets: PRESETS, get config() { return cfg; }, set config(v) { cfg = v; }, flush, loaded };
})();
