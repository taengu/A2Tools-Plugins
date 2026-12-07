"""Roster's achievements.js: the game's Achievements window (both factions'
lists), with each achievement's steps and its name and goal in the meter's
ten languages, from the game's tables.

    python tools/alt-roster/build_achievements.py --tables <Output>/AION2/Content/Data/Table \
        --l10n <Output>/AION2/Content/Data/Table/L10N \
        [--tw-l10n <Taiwan Output>/AION2/Content/Data/Table/L10N]

--tables holds Achievement, AchievementGroup, AchievementGroupSet,
AchievementStep and AchievementString; --l10n the Global client's
<lang>/L10NString.json (en ko ja de fr es pt ru; defaults to --tables/L10N).
--tw-l10n, a Taiwan client's, adds Traditional Chinese by the same keys;
Simplified is converted from it with OpenCC (t2s). Without it, or for a key
the Taiwan client lacks, Chinese shows English.

- The window's achievements are the groups of EAchievementCategory::Achievement
  (Group_L_* for Elyos, Group_D_* for Asmodians), in the window's sections
  (AchievementGroupSet: Growth, Challenge, Adventure, Dungeon, Item).
- An achievement has steps (AchievementStep: Step, Count): the game counts
  one number per achievement and a step is reached at its Count. Each step
  has its own title ("... I", "... II") and goal ("Complete 5 ..."): the name
  kept is the titles' shared part; the goals are kept with {n} for the step's
  count, one line per step only where they differ otherwise.
- StringParse Divide60: the count is minutes, the goal says hours.
- The Season Mission window too (EAchievementCategory::SeasonMission: its
  tabs Abyss, Arena, Transcendence, Nightmare, Challenge), each season's and
  each region's in a set of its own (kind 1): the login's list carries the
  current season's only, so the page shows the groups it has records for.
  ResetCycleType Weekly: back to 0 at the weekly reset (flag 2).

Texts are kept once in TEXTS (one array per language, the same index in
each): Elyos and Asmodian lists share most of theirs.
"""
import argparse
import json
import re
from pathlib import Path

LANG_DIRS = {"en": "en-US", "ko": "ko-KR", "ja": "ja-JP", "de": "de-DE", "fr": "fr-FR",
             "es": "es-ES", "pt": "pt-BR", "ru": "ru-RU"}
LANGS = ["en", "ko", "ja", "de", "fr", "es", "pt", "ru", "zh-Hant", "zh-Hans"]
OUT = Path(__file__).resolve().parents[2] / "plugins/alt-roster/achievements.js"
ROMAN = re.compile(r"[\sIVXⅠ-Ⅻ]+$")


def rows(path):
    return json.loads(path.read_text(encoding="utf-8"))["Properties"]["Data"]


def entries(path):
    return json.loads(path.read_text(encoding="utf-8"))["Entries"]


def good(t):
    t = (t or "").strip()
    return t if t and t not in ("???", "None") else None


def common_prefix(texts):
    p = texts[0]
    for t in texts[1:]:
        n = 0
        while n < min(len(p), len(t)) and p[n] == t[n]:
            n += 1
        p = p[:n]
    return p


def base_name(titles):
    """The steps' titles without their numerals: "Stories of the People"."""
    if len(titles) == 1:
        return titles[0]
    first = ROMAN.sub("", titles[0]).rstrip(" :-") or titles[0]
    p = ROMAN.sub("", common_prefix(titles)).rstrip(" :-")
    # Titles worded differently per step share little: the first's then.
    return p if len(p) >= len(first) / 2 else first


def number_forms(v):
    s = str(v)
    forms = [s]
    if v >= 1000:
        g = f"{v:,}"
        forms += [g, g.replace(",", "."), g.replace(",", " "), g.replace(",", "\u00a0"), g.replace(",", "\u202f")]
    return forms


def with_n(text, v):
    """The text with {n} where the step's number is, or as it is."""
    for f in number_forms(v):
        m = re.search(r"(?<![\d.,])" + re.escape(f) + r"(?![\d])", text)
        if m:
            return text[:m.start()] + "{n}" + text[m.end():]
    return text


def goals(descs, values):
    """The steps' goals in one text: each with {n} for its step's number;
    one text when they are all the same, else one line per step, a line the
    same as the one before left empty."""
    lines = [with_n(d, v) for d, v in zip(descs, values)]
    if all(x == lines[0] for x in lines):
        return lines[0]
    return "\n".join("" if i and x == lines[i - 1] else x for i, x in enumerate(lines))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tables", required=True, type=Path)
    ap.add_argument("--l10n", type=Path)
    ap.add_argument("--tw-l10n", type=Path)
    ap.add_argument("--out", type=Path, default=OUT)
    a = ap.parse_args()
    l10n = a.l10n or a.tables / "L10N"

    strings = {code: entries(l10n / folder / "L10NString.json") for code, folder in LANG_DIRS.items()}
    if a.tw_l10n:
        import opencc

        tw = entries(a.tw_l10n / "zh-TW" / "L10NString.json")
        t2s = opencc.OpenCC("t2s")
        strings["zh-Hant"] = tw
        strings["zh-Hans"] = {k: t2s.convert(v) for k, v in tw.items() if isinstance(v, str)}

    texts = {code: [] for code in LANGS}
    slots = {}

    def slot(per_lang):
        """The index of a text given per language (English required)."""
        en = per_lang.get("en")
        if not en:
            return None
        row = tuple(per_lang.get(code) or "" for code in LANGS)
        # The same as English is left empty: the page falls back to it.
        row = tuple("" if i and v == en else v for i, v in enumerate(row))
        if row not in slots:
            slots[row] = len(slots)
            for code, v in zip(LANGS, row):
                texts[code].append(v)
        return slots[row]

    def lookup(key):
        return {code: good(strings[code].get(key)) for code in strings} if key else {}

    groups_all = {g["Name"]: g for g in rows(a.tables / "AchievementGroup.json")}
    kinds = {"EAchievementCategory::Achievement": 0, "EAchievementCategory::SeasonMission": 1}
    groups = {n: g for n, g in groups_all.items() if g["Category"] in kinds}
    sets = []
    set_of = {}
    for s in rows(a.tables / "AchievementGroupSet.json"):
        # A set listing groups another already took (a season's set kept
        # twice under two names) adds nothing.
        members = [n for n in s["GroupList"] if n in groups and n not in set_of]
        if not members:
            continue
        race = 1 if s["Race"] == "ERace::Light" else 2
        kind = kinds[groups[members[0]]["Category"]]
        sets.append([race, slot(lookup(f"String_{s['Title']['Key']}_body"))] + ([kind] if kind else []))
        for n in members:
            set_of[n] = len(sets) - 1
    group_out = {}
    for n, g in groups.items():
        if n not in set_of:
            continue
        group_out[str(g["ID"]["Value"])] = [set_of[n], slot(lookup(f"String_{g['Title']['Key']}_body"))]
    group_id = {n: g["ID"]["Value"] for n, g in groups.items()}

    texts_of = {r["Name"]: r for r in rows(a.tables / "AchievementString.json")}
    steps = {}
    for s in rows(a.tables / "AchievementStep.json"):
        steps.setdefault(s["AchievementId"]["Value"], []).append(s)

    out = {}
    unnamed = 0
    templated = 0
    for ach in rows(a.tables / "Achievement.json"):
        if ach["GroupName"] not in groups or ach["GroupName"] not in set_of:
            continue
        aid = ach["AchievementId"]["Value"]
        st = sorted(steps.get(aid, []), key=lambda s: s["Step"])
        if not st:
            continue
        counts = [s["Count"] for s in st]
        minutes = ach.get("StringParse") == "EAchievementStringParse::Divide60"
        shown = [c // 60 if minutes else c for c in counts]
        titles, descs = {}, {}
        for code in strings:
            tt, dd = [], []
            for s in st:
                row = texts_of.get(s["AchievementText"]) or {}
                tt.append(good(strings[code].get((row.get("AchievementTitle") or {}).get("Key"))))
                dd.append(good(strings[code].get((row.get("ObjDesc") or {}).get("Key"))))
            if all(tt):
                titles[code] = base_name(tt)
            if all(dd):
                descs[code] = dd
        if "en" not in titles:
            unnamed += 1
            continue
        name = slot(titles)
        per_lang = {code: goals(d, shown) for code, d in descs.items()}
        goal = slot(per_lang)
        if goal is not None and "\n" not in per_lang["en"]:
            templated += 1
        flags = (1 if minutes else 0) | (2 if ach.get("ResetCycleType") == "EResetCycleType::Weekly" else 0)
        out[str(aid)] = [group_id[ach["GroupName"]], ach.get("DisplayOrder") or aid, counts, name, goal, flags]

    weekly = slot(lookup("String_STR_Group_Season_L_Weekly_body"))
    a.out.parent.mkdir(parents=True, exist_ok=True)
    with open(a.out, "w", encoding="utf-8", newline="\n") as f:
        f.write("// Generated by tools/alt-roster/build_achievements.py from the game's tables: do not edit.\n")
        f.write("// sets: [faction (1 Elyos, 2 Asmodian), title text, kind (1: a season's Season\n")
        f.write("//   Missions)] in the window's order.\n")
        f.write("// groups: group id -> [set index, title text].\n")
        f.write("// list: achievement id -> [group id, display order, step counts, name text,\n")
        f.write("//   goal text, flags (1: counts minutes, shown in hours; 2: weekly)].\n")
        f.write("// weekly: the game's word for a weekly mission.\n")
        f.write("// A goal text has {n} for the step's count, and one line per step where the steps'\n")
        f.write("//   goals differ otherwise (an empty line: the same as the one before).\n")
        f.write("// texts: language -> texts by index; empty = as English.\n")
        f.write("globalThis.ROSTER_ACHIEVEMENTS = {\n")
        f.write("sets:" + json.dumps(sets, separators=(",", ":")) + ",\n")
        f.write("groups:" + json.dumps(group_out, separators=(",", ":")) + ",\n")
        f.write("list:" + json.dumps(out, separators=(",", ":")) + ",\n")
        f.write("weekly:" + json.dumps(weekly) + ",\n")
        f.write("texts:{\n")
        for code in LANGS:
            f.write(json.dumps(code) + ":" + json.dumps(texts[code], ensure_ascii=False, separators=(",", ":")) + ",\n")
        f.write("}};\n")
    size = a.out.stat().st_size
    print(f"{len(out)} achievements ({templated} with one goal text in English, {unnamed} unnamed skipped), "
          f"{len(group_out)} groups, {len(sets)} sets, {len(slots)} texts -> {a.out} ({size // 1024} KB)")


if __name__ == "__main__":
    main()
