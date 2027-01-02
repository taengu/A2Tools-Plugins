"""The items Shugo's Ledger's drop alerts know: every item that drops from
monsters, dungeons and raids, is gathered, or comes from a timed event or a
Hidden Cube (the game's "where to get it" lists), or that a Shugo Festival's
or Dimensional Invasion's reward cube can give, with the items the Ledger
already lists (collection.js). For each, its grade, the game's inventory group
and kind of item, its item level (gear) and its name in each language; the
groups', kinds' and grades' names as the game words them; and the families
the default alerts use. Writes plugins/pet-souls/item-kinds.js.

    python tools/game-souls/itemkinds.py --tables <Output>/AION2/Content/Data/Table --tw-tables <OutputTW>/AION2/Content/Data/Table

--tw-tables adds the Taiwan client's items (Korea and Taiwan get content
first), named in its English and Korean where Global has no name yet, and
gives zh-Hant (zh-TW) and zh-Hans (OpenCC t2s), as collection.py. Names
leave out the game's "(Bound)" in each language, as collection.js's do.
Currencies are left to coins-data.js.
"""
import argparse
import json
import os
import re
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "plugins", "pet-souls", "item-kinds.js")
COLLECTION = os.path.join(HERE, "..", "..", "plugins", "pet-souls", "collection.js")
LANG_DIRS = {"en": "en-US", "ko": "ko-KR", "ja": "ja-JP", "de": "de-DE", "fr": "fr-FR",
             "es": "es-ES", "pt": "pt-BR", "ru": "ru-RU"}
# As the game shows them (collection.py's, with the two above): white
# Common, green Rare, blue Epic (the tables' "Legend"), yellow Unique,
# orange Heroic (the tables' "Epic"), Mythic; Special (boxes, souls) apart.
GRADES = {"EItemGrade::Common": 0, "EItemGrade::Rare": 1, "EItemGrade::Legend": 2,
          "EItemGrade::Unique": 3, "EItemGrade::Epic": 4, "EItemGrade::Mythic": 5,
          "EItemGrade::Special": 6}
GRADE_KEYS = ["Common", "Rare", "Legend", "Unique", "Epic", "Mythic", "Special"]
# The routes that mean it can come to you as loot.
ROUTE_LISTS = ("MonsterGetRoutes", "PartyDungeonGetRoutes", "TrialDungeonGetRoutes", "GatherGetRoutes",
               "FieldEventInfo", "RaidInfo", "HiddenCubeInfo")
CATEGORY_FIELD = {"Equip": "EquipCategory", "Usable": "UsableCategory", "Misc": "MiscCategory",
                  "Currency": "CurrencyCategory"}


def load(tables, name):
    with open(os.path.join(tables, name + ".json"), encoding="utf-8") as f:
        return json.load(f)["Properties"]["Data"]


def strings(l10n, folder):
    with open(os.path.join(l10n, folder, "L10NString.json"), encoding="utf-8") as f:
        return json.load(f)["Entries"]


def known_items(path):
    """The items collection.js lists (DROP_ITEMS, UNIQUE_ITEMS): item id ->
    whether it names them (the Ledger shows their names from there)."""
    with open(path, encoding="utf-8") as f:
        src = f.read()
    ids = {}
    for name in ("DROP_ITEMS", "UNIQUE_ITEMS"):
        start = src.index(f"const {name} = {{")
        end = src.index("\n};", start)
        for m in re.finditer(r"^\s*(\d+): \[\d+, ?(null|\d+)\]", src[start:end], re.M):
            ids[int(m.group(1))] = ids.get(int(m.group(1))) or m.group(2) != "null"
    return ids


# A name's languages, in this order, as a list (shorter than an object
# naming each): trailing ones it lacks left off, others null.
TEXT_LANGS = ["en", "ko", "ja", "de", "fr", "es", "pt", "ru", "zh-Hant", "zh-Hans"]


def in_order(t):
    row = [t.get(code) for code in TEXT_LANGS]
    while row and row[-1] is None:
        row.pop()
    return row


# The last bracket of a name ("(Bound)", "(각인)").
LAST_BRACKET = re.compile(r"\s*[(（][^()（）]*[)）]\s*$")
REWARD_TABLES = ("FieldEvent", "RewardDataMonsterCube", "RewardItem", "RewardPackage", "RewardPackageItem")


def event_rewards(tables):
    """The items (internal names) the timed events' reward cubes can give:
    each FieldEvent's RewardMonsterCube, its RewardDataMonsterCube rows (a
    level band each), their RewardKey and RewardCommon lists in RewardItem and
    RewardPackage, and the packages' items (RewardPackageItem). The Ledger
    counts these rewards, and many are gear no monster drops. Empty when the
    tables weren't extracted (the Taiwan client's lack the reward ones)."""
    if not all(os.path.exists(os.path.join(tables, n + ".json")) for n in REWARD_TABLES):
        return set()
    cubes = {r["RewardMonsterCube"] for r in load(tables, "FieldEvent")
             if r.get("RewardMonsterCube") not in (None, "", "None")}
    lists = {r[k] for r in load(tables, "RewardDataMonsterCube") if r["GroupName"] in cubes
             for k in ("RewardKey", "RewardCommon") if r.get(k) not in (None, "", "None")}
    items = {r["Name"]: r["Items"] for r in load(tables, "RewardItem")}
    packages = {r["Name"]: r["PackageItems"] for r in load(tables, "RewardPackage")}
    package_items = {r["PackageName"]: r["Items"] for r in load(tables, "RewardPackageItem")}
    names, opened = set(), set()

    def open_package(name):
        if name in opened:
            return
        opened.add(name)
        for i in package_items.get(name, []):
            if i["ItemName"] in package_items:
                open_package(i["ItemName"])
            else:
                names.add(i["ItemName"])

    for name in lists:
        names |= {i["ItemName"] for i in items.get(name, [])}
        for p in packages.get(name, []):
            open_package(p["Item"])
    return names


def looted(route):
    if any(route.get(k) for k in ROUTE_LISTS):
        return True
    return bool((route.get("BossChallengeInfo") or {}).get("bBossChallenge")) or bool(route.get("SuppressionInfo"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tables", required=True)
    ap.add_argument("--tw-tables", default=None)
    ap.add_argument("--collection", default=COLLECTION)
    ap.add_argument("--out", default=OUT)
    args = ap.parse_args()
    T = args.tables

    langs = {code: strings(os.path.join(T, "L10N"), folder) for code, folder in LANG_DIRS.items()}
    tw_names = {}
    if args.tw_tables:
        tw_l10n = os.path.join(args.tw_tables, "L10N")
        tw = strings(tw_l10n, "zh-TW")
        langs["zh-Hant"] = tw
        import opencc
        t2s = opencc.OpenCC("t2s")
        langs["zh-Hans"] = {k: t2s.convert(v) for k, v in tw.items() if isinstance(v, str)}
        tw_names = {code: strings(tw_l10n, LANG_DIRS[code]) for code in ("en", "ko")}

    texts, text_index, by_content = [], {}, {}
    bound_words = {}

    def text(key, tw=False, unbound=False):
        """The index of a string in every language that has it, or None.
        `tw`: a key Global has no English for takes the Taiwan client's.
        `unbound`: an item's name, without its "(Bound)" (bound_words)."""
        en = langs["en"].get(key)
        fallback = {}
        if tw and (not en or en == key):
            fallback = {code: entries.get(key) for code, entries in tw_names.items()}
            en = fallback.get("en")
        if not en or en == key:
            return None
        cached = (key, unbound)
        if cached not in text_index:
            t = {"en": en}
            for code, entries in langs.items():
                x = entries.get(key) or fallback.get(code)
                if code != "en" and x and x != key and x != en:
                    t[code] = x
            if unbound and en.endswith("(Bound)"):
                for code, x in t.items():
                    m = LAST_BRACKET.search(x)
                    if m and m.group(0).strip() in bound_words.get(code, ()):
                        t[code] = x[: m.start()]
            same = json.dumps(t, ensure_ascii=False, sort_keys=True)
            if same not in by_content:
                by_content[same] = len(texts)
                texts.append(t)
            text_index[cached] = by_content[same]
        return text_index[cached]

    # Global's rows first; the Taiwan client's for the items Global lacks.
    items = {i["ID"]["Value"]: (i, False) for i in load(T, "Item")}
    routes = {r["ItemId"]["Value"]: r for r in load(T, "ItemGetRoute")}
    tw_items, tw_routes = {}, {}
    if args.tw_tables:
        tw_items = {i["ID"]["Value"]: i for i in load(args.tw_tables, "Item")}
        tw_routes = {r["ItemId"]["Value"]: r for r in load(args.tw_tables, "ItemGetRoute")}
        for iid, row in tw_items.items():
            items.setdefault(iid, (row, True))
    named_there = known_items(args.collection)
    wanted = set(named_there)
    for source in (routes, tw_routes):
        wanted |= {iid for iid, r in source.items() if looted(r)}
    by_name = {}
    for iid, (row, _) in items.items():
        by_name.setdefault(row["Name"], iid)
    rewarded = {by_name[n] for tables in (T, args.tw_tables) if tables
                for n in event_rewards(tables) if n in by_name}
    wanted |= rewarded

    # Each language's words for "(Bound)" ("(각인)", "(Gebunden)", "(liée)",
    # "(liés)", ...): the last brackets of the names whose English ends so,
    # those at least one in fifty of them end with.
    bound_names = []
    for row, from_tw in items.values():
        key = "String_%s_body" % row["Desc"]["Key"]
        en = langs["en"].get(key) or (tw_names.get("en", {}).get(key) if from_tw else None)
        if en and en.endswith("(Bound)"):
            bound_names.append(key)
    for code, entries in list(langs.items()) + [(c, e) for c, e in tw_names.items()]:
        tails = Counter(m.group(0).strip() for key in bound_names
                        for m in [LAST_BRACKET.search(entries.get(key) or "")] if m)
        bound_words.setdefault(code, set()).update(tail for tail, n in tails.items() if n * 50 >= len(bound_names))

    # The game's inventory groups (its filter tabs, in its order) and the
    # kinds of item in each.
    filters = {}
    group_order = []
    for r in load(T, "ItemTypeFilter"):
        group = r["Filter"].split("::")[-1]
        filters[(r["ItemType"].split("::")[-1], r["Category"])] = group
        if group not in group_order:
            group_order.append(group)
    tooltip = {}
    for key in langs["en"]:
        if key.startswith("String_STR_ITEM_TOOLTIP_") and key.endswith("_body"):
            tooltip.setdefault(key[len("String_STR_ITEM_TOOLTIP_"):-len("_body")].lower(), key)

    def group_text(group):
        return text("String_UI_ITEMFILTERTYPE_INVENTORY_%s_body" % group.upper())

    def kind_text(item_type, category):
        for name in (f"{item_type}_{category}", category):
            key = tooltip.get(name.lower())
            if key and text(key) is not None:
                return text(key)
        return None

    groups, kinds, kind_index = [], [], {}
    group_index = {}
    rows, families = {}, {"refining": [], "skins": []}
    for iid in sorted(wanted):
        if iid not in items:
            continue
        item, from_tw = items[iid]
        item_type = item["ItemType"].split("::")[-1]
        if item_type == "Currency":
            continue
        # Named by collection.js already (DROP_ITEMS, UNIQUE_ITEMS): -1, and
        # the Ledger takes its name from there. The names are most of this
        # file, and the plugin must stay under the catalog's 8 MB: so too,
        # Common and Rare gear only as collection.js lists it (the rest is
        # low-level gear from dungeons and quests no one alerts for).
        # Event rewards stay: the Drops tab lists them.
        if (not named_there.get(iid) and iid not in rewarded and item_type == "Equip"
                and GRADES.get(item.get("ItemGrade"), 0) <= 1):
            continue
        name = -1 if named_there.get(iid) else text("String_%s_body" % item["Desc"]["Key"], tw=True, unbound=True)
        if name is None:
            continue
        category = (item.get(CATEGORY_FIELD.get(item_type, "")) or "None").split("::")[-1]
        group = filters.get((item_type, category), "Misc")
        if group_text(group) is None:
            group = "Misc"
        if group not in group_index:
            group_index[group] = None
        key = (group, item_type, category)
        if key not in kind_index:
            kind_index[key] = len(kinds)
            kinds.append([group, kind_text(item_type, category), f"{item_type}/{category}"])
        level = (item.get("ItemLevel") or 0) if item_type == "Equip" else 0
        rows[iid] = [GRADES.get(item.get("ItemGrade"), 0), kind_index[key], level, name]
        internal = item["Name"]
        if "Smeltstone" in internal and not internal.startswith("Box_"):
            families["refining"].append(iid)
        # Skins: the boxes that give them (Poko's Skin Bundle) and the skin
        # vouchers that drop (a Welkin Echo helm's skin, ...).
        if (internal.startswith("Box_") and "_Skin" in internal) or category.lower() == "skinshop":
            families["skins"].append(iid)

    # Groups in the game's order; each kind named, else by its group. Kinds
    # the game words alike in a group are one ("Miscellaneous" thrice), under
    # the first one's key. The keys ("Weapon", "Usable/VehicleSoul") are what
    # a saved alert names: an index changes when the game adds items.
    groups = list(dict.fromkeys(g for g in group_order + ["Misc"] if g in group_index))
    order = {g: i for i, g in enumerate(groups)}
    kind_rows, merged, renumber = [], {}, []
    for g, t, key in kinds:
        row = (order[g], t if t is not None else group_text(g))
        if row not in merged:
            merged[row] = len(kind_rows)
            kind_rows.append([*row, key])
        renumber.append(merged[row])
    for row in rows.values():
        row[1] = renumber[row[1]]
    group_rows = [[g, group_text(g)] for g in groups]
    grade_rows = [text("String_Tooltip_Grade_%s_body" % g) for g in GRADE_KEYS]

    # Compact, a row a line: the file counts towards the plugin's 8 MB.
    def js(v):
        return json.dumps(v, ensure_ascii=False, separators=(",", ":"))

    def lines(d):
        return ",\n".join(f"{k}:{js(v)}" for k, v in sorted(d.items()))

    with open(args.out, "w", encoding="utf-8", newline="\n") as f:
        f.write(
            "// The items Shugo's Ledger's drop alerts know, and the game's words for them.\n"
            "// Generated by tools/game-souls/itemkinds.py from the game's tables: don't\n"
            "// edit by hand.\n"
            "// Each item that drops, is gathered, comes from a timed event or a Hidden\n"
            "// Cube or from an event's reward cube (item id -> [grade 0 Common, 1 Rare, 2 Epic, 3 Unique, 4 Heroic,\n"
            "// 5 Mythic, 6 Special; kind (index into ITEM_KINDS); item level (gear, else\n"
            "// 0); name (index into KIND_TEXT, without its \"(Bound)\", or -1:\n"
            "// collection.js's DROP_ITEMS or UNIQUE_ITEMS names it)]).\n"
            f"const ALERT_ITEMS = {{\n{lines(rows)},\n}};\n"
            "// The game's inventory groups, in its order: [key, name (index into KIND_TEXT)].\n"
            f"const ITEM_GROUPS = {json.dumps(group_rows)};\n"
            "// The kinds of item: [group (index into ITEM_GROUPS), name, key].\n"
            f"const ITEM_KINDS = {json.dumps(kind_rows)};\n"
            "// The grades' names, by grade.\n"
            f"const ITEM_GRADE_NAMES = {json.dumps(grade_rows)};\n"
            "// The items the default alerts name: refining stones, and skins (the boxes that\n"
            "// give them, and the skin vouchers that drop).\n"
            f"const ITEM_FAMILIES = {json.dumps(families)};\n"
            "// Every name above, in KIND_LANGS' order (missing or null: as English).\n"
            f"const KIND_LANGS = {json.dumps(TEXT_LANGS)};\n"
            "const KIND_TEXT = [\n" + ",\n".join(js(in_order(t)) for t in texts) + ",\n];\n"
        )
    print(f"bound words: { {c: sorted(w) for c, w in bound_words.items()} }")
    print(f"{len(rows)} items ({len(rewarded & set(rows))} event rewards), {len(group_rows)} groups, {len(kind_rows)} kinds, {len(texts)} texts, "
          f"{len(families['refining'])} refining stones, {len(families['skins'])} skin items -> {args.out} "
          f"({os.path.getsize(args.out):,} bytes)")


if __name__ == "__main__":
    main()
