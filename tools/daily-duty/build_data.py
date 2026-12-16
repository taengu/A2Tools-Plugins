"""Alt Roster's duty-data.js (its Duty tab): the Daily Duty quests' names and fixed rewards, and
the names of every item a Daily Duty offer can give, from the game's tables.

    python tools/daily-duty/build_data.py --tables <Output>/AION2/Content/Data/Table \
        [--tw-tables <Taiwan Output>/AION2/Content/Data/Table]

--tables is a Global client's Table folder as the Aion2DataExtractor writes it
(Quest, QuestString, QuestReward, RewardPackage, RewardPackageItem, Item and
L10N/<lang>/L10NString.json: en ko ja de fr es pt ru). --tw-tables, a Taiwan
client's, adds Traditional Chinese by the same string keys; Simplified is
converted from it with OpenCC (t2s). Without it, Chinese shows English.

- A quest is one of Quest's EQuestType::DutyMission rows. Its name is
  QuestString[QuestText].Title; its fixed rewards are QuestReward's
  ItemRewards (Abyss Points and Kina), given with every turn-in.
- An item's kind is its Item row's ItemType: Equip is gear (weapons, armour,
  accessories), Currency is currency (Kina, Abyss Points, Enhance Stones),
  anything else an item (crystals, keys, tickets, ores).
- The words the Duty tab shows for those come from the game's L10N too: the
  grades (Tooltip_Grade_*; Legend shows as "Epic" in English), Gear,
  Currency and Materials (the inventory filters' and shop's words).
- An offer's other rewards are rolled when the board is made, one per slot of
  the quest's RandomReward package (PKG_DUTYQUEST_*: DUTYMISSION_SLOT1..5,
  each with its chance); the board (1C 8D) carries what was rolled. Every item
  those slots can hold is named here.

With --icons (the extractor's UI/Resource/Texture/Item folder, from a run
with TextureInclude "AION2/Content/UI/Resource/Texture/Item"), it also writes
duty-icons.js: each reward's icon at 32 x 32 as a webp data: URL (a file path
set from a script shows nothing on Linux, as in Cooldowns). Item.IconRes
names the icon, but the textures were renamed since; the table mapping them
isn't extracted, so icon_files() tries the renamings seen, each checked to be
a file: Icon_GM_x -> Icon_Equip_AR_L_x (armour), Icon_WP_x ->
Icon_Equip_WP_L_x (weapons), Icon_Item_[Usable_]x -> Icon_x or
Icon_BMShop_x, Icon_goldbinding -> Icon_Currency_Coin_GoldBinding (Kina).
Rewards none of them find (4 gathered foods on 2026-11-28) get no icon.
"""
import argparse
import base64
import io
import re
import json
from pathlib import Path

LANG_DIRS = {"en": "en-US", "ko": "ko-KR", "ja": "ja-JP", "de": "de-DE", "fr": "fr-FR",
             "es": "es-ES", "pt": "pt-BR", "ru": "ru-RU"}
GRADES = ["Common", "Rare", "Legend", "Unique", "Epic", "Special"]
# An item's kind (DUTY_ITEMS' third field), from Item.ItemType.
KINDS = {"EItemType::Equip": 1, "EItemType::Currency": 2}
# The game's words for the Duty tab: grades by GRADES, then the headings.
GRADE_KEYS = [f"String_Tooltip_Grade_{g}_body" for g in GRADES]
WORD_KEYS = {"gear": "InventoryFilter_equip_desc", "currency": "String_UI_ITEMFILTERTYPE_INVENTORY_CURRENCY_body",
             "materials": "String_UI_COIN_SHOP_CATEGORY_CRAFTMISC_body"}
ICON_SIZE = 32
ICONS_OUT = "duty-icons.js"


def icon_candidates(name):
    yield name
    for pattern, repl in ((r"Icon_GM_(.*)", r"Icon_Equip_AR_L_\1"), (r"Icon_WP_(.*)", r"Icon_Equip_WP_L_\1")):
        if re.fullmatch(pattern, name):
            yield re.sub(pattern, repl, name)
    m = re.fullmatch(r"Icon_Item_(?:Usable_)?(.*)", name)
    if m:
        yield "Icon_" + m.group(1)
        yield "Icon_BMShop_" + m.group(1)
    if name == "Icon_goldbinding":
        yield "Icon_Currency_Coin_GoldBinding"


def icon_files(root):
    return {p.stem.lower(): p for p in root.rglob("*.png")}


def icon_url(path):
    from PIL import Image

    im = Image.open(path).convert("RGBA").resize((ICON_SIZE, ICON_SIZE), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "WEBP", quality=76, method=6)
    return "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode()


OUT = Path(__file__).resolve().parents[2] / "plugins/alt-roster/duty-data.js"


def rows(path):
    return json.loads(path.read_text(encoding="utf-8"))["Properties"]["Data"]


def strings(tables, folder):
    path = tables / "L10N" / folder / "L10NString.json"
    return json.loads(path.read_text(encoding="utf-8"))["Entries"]


def good(t):
    t = (t or "").strip()
    return t if t and t not in ("???", "None") else None


def names(key, lang_strings):
    en = good(lang_strings["en"].get(key))
    if not en:
        return None
    out = {"en": en}
    for code, entries in lang_strings.items():
        t = good(entries.get(key))
        if code != "en" and t and t != en:
            out[code] = t
    return out


def grade(value):
    g = str(value).split("::")[-1]
    return GRADES.index(g) if g in GRADES else 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tables", required=True, type=Path)
    ap.add_argument("--tw-tables", type=Path)
    ap.add_argument("--out", type=Path, default=OUT)
    ap.add_argument("--icons", type=Path)
    a = ap.parse_args()

    lang_strings = {code: strings(a.tables, folder) for code, folder in LANG_DIRS.items()}
    if a.tw_tables:
        import opencc

        tw = strings(a.tw_tables, "zh-TW")
        lang_strings["zh-Hant"] = tw
        t2s = opencc.OpenCC("t2s")
        lang_strings["zh-Hans"] = {k: t2s.convert(v) for k, v in tw.items() if isinstance(v, str)}

    items = rows(a.tables / "Item.json")
    by_name = {x["Name"]: x for x in items}
    by_id = {x["ID"]["Value"]: x for x in items}
    quest_strings = {r["Name"]: r for r in rows(a.tables / "QuestString.json")}
    quest_rewards = {r["Group"]: r for r in rows(a.tables / "QuestReward.json")}
    packages = {r["Name"]: r for r in rows(a.tables / "RewardPackage.json")}
    package_items = {r["PackageName"]: r["Items"] for r in rows(a.tables / "RewardPackageItem.json")}

    wanted = set()
    # The items a board's slots can roll (every DUTYMISSION_SLOT package).
    rolled = set()
    quests = {}
    for q in rows(a.tables / "Quest.json"):
        if q.get("Type") != "EQuestType::DutyMission":
            continue
        qid = q["ID"]["Value"]
        title = (quest_strings.get(q.get("QuestText")) or {}).get("Title") or {}
        n = names(title.get("Key"), lang_strings) if title.get("Key") else None
        reward = quest_rewards.get(str(qid)) or {}
        fixed = []
        for r in reward.get("ItemRewards") or []:
            it = by_name.get(r["Item"])
            if it and r.get("Count"):
                fixed.append([it["ID"]["Value"], r["Count"]])
                wanted.add(r["Item"])
        pkg = packages.get(reward.get("RandomReward"))
        for slot in (pkg or {}).get("PackageItems") or []:
            for x in package_items.get(slot["Item"], []):
                wanted.add(x["ItemName"])
                rolled.add(x["ItemName"])
        quests[str(qid)] = [grade(q.get("Grade")), n or {}, fixed]

    # Rewards an earlier build listed stay listed while the Item table has them:
    # a board saved before a patch still shows them (Season 1's challenge
    # tickets, 503700032-36, left the slot packages on 2026-12-16).
    if a.out.exists():
        m = re.search(r"DUTY_REWARDS = (\[[^\]]*\])", a.out.read_text(encoding="utf-8"))
        for item_id in json.loads(m.group(1)) if m else []:
            if item_id in by_id:
                wanted.add(by_id[item_id]["Name"])

    item_names = {}
    for name in sorted(wanted):
        it = by_name.get(name)
        if not it:
            continue
        desc = it.get("Desc")
        key = desc.get("Key") if isinstance(desc, dict) else None
        keys = ([f"String_{key}_body"] if key else []) + ["String_STR_ITEM_" + it["Name"].upper() + "_body"]
        key = next((k for k in keys if good(lang_strings["en"].get(k))), None)
        if key:
            entry = [grade(it.get("ItemGrade")), names(key, lang_strings)]
            kind = KINDS.get(it.get("ItemType"), 0)
            if kind:
                entry.append(kind)
            item_names[str(it["ID"]["Value"])] = entry

    # Every reward a Duty offer can give: what any quest's slots can roll and
    # its fixed rewards, the named ones (all, so far).
    rewards = sorted(int(k) for k in item_names)
    unnamed = sorted(n for n in wanted if n not in by_name or str(by_name[n]["ID"]["Value"]) not in item_names)
    if unnamed:
        print(f"{len(unnamed)} rewards without a name left out: {unnamed[:10]}")

    def every(key):
        out = {}
        for code, entries in lang_strings.items():
            t = good(entries.get(key))
            if t:
                out[code] = t
        return out

    words = {"grades": [every(k) for k in GRADE_KEYS], **{w: every(k) for w, k in WORD_KEYS.items()}}

    a.out.parent.mkdir(parents=True, exist_ok=True)
    with open(a.out, "w", encoding="utf-8", newline="\n") as f:
        f.write("// Generated by tools/daily-duty/build_data.py from the game's tables: do not edit.\n")
        f.write("// DUTY_QUESTS: quest id -> [grade, names, fixed rewards [[item id, count]]].\n")
        f.write("// DUTY_ITEMS: item id -> [grade, names, kind?]. Grades index DUTY_GRADES; names are\n")
        f.write("// English and the languages that differ from it; kind 1 is gear, 2 currency, none an item.\n")
        f.write("// DUTY_REWARDS: every item id a Duty offer can give (any quest's slot packages and fixed rewards).\n")
        f.write("// DUTY_WORDS: the game's words for the grades (by DUTY_GRADES), gear, currency, materials.\n")
        f.write("globalThis.DUTY_GRADES = " + json.dumps(GRADES) + ";\n")
        f.write("globalThis.DUTY_QUESTS = ")
        json.dump(quests, f, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
        f.write(";\nglobalThis.DUTY_ITEMS = ")
        json.dump(item_names, f, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
        f.write(";\nglobalThis.DUTY_REWARDS = ")
        json.dump(rewards, f, separators=(",", ":"))
        f.write(";\nglobalThis.DUTY_WORDS = ")
        json.dump(words, f, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
        f.write(";\n")
    if a.icons:
        files = icon_files(a.icons)
        urls, of_item, none = [], {}, []
        index = {}
        for item_id in rewards:
            res = by_id[item_id].get("IconRes") or ""
            path = next((files[c.lower()] for c in icon_candidates(res) if c.lower() in files), None)
            if not path:
                none.append(f"{item_id} {res}")
                continue
            if path not in index:
                index[path] = len(urls)
                urls.append(icon_url(path))
            of_item[str(item_id)] = index[path]
        out = a.out.parent / ICONS_OUT
        with open(out, "w", encoding="utf-8", newline="\n") as f:
            f.write("// Generated by tools/daily-duty/build_data.py from the game's item icons: do not edit.\n")
            f.write(f"// DUTY_ICONS: {ICON_SIZE} x {ICON_SIZE} webp data: URLs; DUTY_ITEM_ICONS: item id -> its index.\n")
            f.write("globalThis.DUTY_ICONS = ")
            json.dump(urls, f, separators=(",", ":"))
            f.write(";\nglobalThis.DUTY_ITEM_ICONS = ")
            json.dump(of_item, f, separators=(",", ":"), sort_keys=True)
            f.write(";\n")
        print(f"{len(of_item)} of {len(rewards)} rewards with an icon ({len(urls)} icons) -> {out} ({out.stat().st_size // 1024} KB); none for {none}")
    named = sum(1 for q in quests.values() if q[1])
    print(f"{len(rolled)} items rolled in slots, {len(wanted)} rewards in all")
    print(f"{len(quests)} quests ({named} named), {len(item_names)} items -> {a.out} ({a.out.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
