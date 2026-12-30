"""Daevanion boards for a planner plugin (issue #79), from the game's own tables.

    python tools/daevanion/build_daevanion.py --tables <Global Table dir> \
        --tw-l10n <Taiwan Table/L10N dir> [--client "Global 2026-12-24"] [--out tools/daevanion/daevanion.js]

Reads DaevanionBoard (63 rows: nine classes, seven boards each), DaevanionNode
(14,175 cells, a 15 x 15 grid per board; empty cells left out),
DaevanionMaxCapacity (the point pools), StatCorrectionNumber (how the game
shows each stat), Skill (the skills a node raises) and the client's L10N.
English, Korean, Japanese, German, French, Spanish, Portuguese and Russian
come from the Global client, Traditional Chinese from the Taiwan client and
Simplified Chinese from it by OpenCC (t2s). Run it again after a patch; the
format is in tools/daevanion/README.md.

It checks what a planner relies on: one Start node per board, and every node
reachable from it through its four neighbours (Global's data has no other
prerequisites: NeedConditionType is None on every node).
"""
import argparse
import json
import re
from collections import Counter, deque
from pathlib import Path

LANGS = {"en": "en-US", "ko": "ko-KR", "ja": "ja-JP", "de": "de-DE", "fr": "fr-FR",
         "es": "es-ES", "pt": "pt-BR", "ru": "ru-RU"}
GRADES = ["Common", "Rare", "Legend", "Unique"]
TAG = re.compile(r"<[^>]*>")


def rows(path):
    d = json.loads(Path(path).read_text(encoding="utf-8"))
    p = d.get("Properties", d)
    return next(iter(p.values()), []) if isinstance(p, dict) else p


def enum(v):
    return str(v).split("::")[-1]


def value(v):
    return v.get("Value") if isinstance(v, dict) else v


class Texts:
    """One L10N key in every language there is text for."""

    def __init__(self, tables, tw_l10n):
        self.by_lang = {}
        for code, folder in LANGS.items():
            self.by_lang[code] = self._load(Path(tables) / "L10N" / folder / "L10NString.json")
        self.by_lang["zh-Hant"] = self._load(Path(tw_l10n) / "zh-TW" / "L10NString.json")
        import opencc
        self.t2s = opencc.OpenCC("t2s")

    @staticmethod
    def _load(path):
        return json.loads(Path(path).read_text(encoding="utf-8"))["Entries"]

    def get(self, key):
        out = {}
        for code, entries in self.by_lang.items():
            text = entries.get(key)
            if text:
                out[code] = TAG.sub("", text).strip()
        if "zh-Hant" in out:
            out["zh-Hans"] = self.t2s.convert(out["zh-Hant"])
        return out


def build(tables, tw_l10n, client):
    tables = Path(tables)
    texts = Texts(tables, tw_l10n)
    boards = rows(tables / "DaevanionBoard.json")
    nodes = rows(tables / "DaevanionNode.json")
    shown = {enum(r["StatName"]): r for r in rows(tables / "StatCorrectionNumber.json")}
    skills = {value(r["ID"]): r for r in rows(tables / "Skill.json")}

    pools = {}
    for r in rows(tables / "DaevanionMaxCapacity.json"):
        category = enum(r["CurrencyCategory"])
        pools[enum(r["DaevanionPointType"])] = {"max": r["MaxValue"], "name": texts.get(f"CurrencyInfo_{category}_desc")}

    used_stats, used_skills, titles = set(), set(), {}
    out_boards = []
    by_board = {}
    for n in nodes:
        by_board.setdefault(value(n["Board"]), []).append(n)

    for b in sorted(boards, key=lambda r: (enum(r["Class"]), r["Order"])):
        bid = value(b["ID"])
        cells = []
        start = None
        for n in sorted(by_board.get(bid, []), key=lambda r: (r["Row"], r["Col"])):
            kind = enum(n["Type"])
            if kind == "None":
                continue
            assert enum(n["NeedConditionType"]) == "None", f"node {value(n['ID'])} has a condition"
            cell = {"id": value(n["ID"]), "r": n["Row"], "c": n["Col"], "t": kind}
            grade = enum(n["Grade"])
            if grade in GRADES:
                cell["g"] = grade
            if n["CostDaevanionPoint"]:
                cell["cost"] = n["CostDaevanionPoint"]
            if n["ResetGold"]:
                cell["gold"] = n["ResetGold"]
            if n["NeedLevel"]:
                cell["lv"] = n["NeedLevel"]
            if n["bAutoLearn"]:
                cell["auto"] = True
            v = [n[f"Value{i:02d}"] for i in range(1, 11)]
            if kind == "Stat":
                fx = [[v[i], int(v[i + 1])] for i in range(0, 10, 2) if v[i]]
                cell["stats"] = fx
                used_stats.update(s for s, _ in fx)
            elif kind == "SkillLevel":
                cell["skill"] = [int(v[0]), int(v[1])]
                used_skills.add(int(v[0]))
            elif kind == "Start":
                start = cell
                about = v[0]
            title = n["Title"]["Key"]
            if title and title != "None":
                cell["title"] = title
                titles.setdefault(title, texts.get(f"String_{title}_body"))
            cells.append(cell)
        assert start is not None, f"board {bid} has no Start node"
        # Reachability from Start through the four neighbours.
        at = {(c["r"], c["c"]) for c in cells}
        seen, todo = {(start["r"], start["c"])}, deque([(start["r"], start["c"])])
        while todo:
            r, c = todo.popleft()
            for nb in ((r - 1, c), (r + 1, c), (r, c - 1), (r, c + 1)):
                if nb in at and nb not in seen:
                    seen.add(nb)
                    todo.append(nb)
        unreachable = len(at) - len(seen)
        assert unreachable == 0, f"board {bid}: {unreachable} nodes not reachable from Start"
        pool = enum(b["CostPointType"])
        assert pool in pools, f"board {bid}: unknown point pool {pool}"
        out_boards.append({
            "id": bid,
            "class": enum(b["Class"]),
            "order": b["Order"],
            "level": b["NeedLevel"],
            "pool": pool,
            "icon": b["Icon"],
            "name": texts.get(f"String_{b['Title']['Key']}_body"),
            "about": texts.get(f"String_{about}_body") if about else {},
            "nodes": cells,
        })

    stats = {}
    for s in sorted(used_stats):
        r = shown[s]
        stats[s] = {
            # PlusMinusPercent stats are hundredths of a percent (CombatSpeed 150 = +1.5%).
            "percent": enum(r["IndicationStatWindow"]) == "PlusMinusPercent",
            "name": texts.get(f"String_{r['Desc']['Key']}_body"),
        }
    out_skills = {}
    for s in sorted(used_skills):
        key = skills[s]["SkillString_Key"]
        out_skills[str(s)] = {"name": texts.get(f"SkillString_{key}_skill_name")}

    return {
        "client": client,
        "grid": [15, 15],
        "grades": GRADES,
        "pools": pools,
        "stats": stats,
        "skills": out_skills,
        "titles": titles,
        "boards": out_boards,
    }


def write(data, out):
    """One node per line, so a patch's changes read as a diff."""
    dump = lambda v: json.dumps(v, ensure_ascii=False, separators=(",", ":"))
    lines = [
        "// Daevanion boards, from the game's own tables: generated by",
        "// tools/daevanion/build_daevanion.py (format: tools/daevanion/README.md). Do not edit.",
        "window.DAEVANION = {",
    ]
    for key in ("client", "grid", "grades", "pools", "stats", "skills", "titles"):
        lines.append(f"  {dump(key)}: {dump(data[key])},")
    lines.append('  "boards": [')
    for i, b in enumerate(data["boards"]):
        head = {k: v for k, v in b.items() if k != "nodes"}
        lines.append("    " + dump(head)[:-1] + ',"nodes":[')
        for j, n in enumerate(b["nodes"]):
            lines.append("      " + dump(n) + ("," if j < len(b["nodes"]) - 1 else ""))
        lines.append("    ]}" + ("," if i < len(data["boards"]) - 1 else ""))
    lines.append("  ],")
    lines.append("};")
    Path(out).write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--tables", required=True, help="the Global client's Data/Table folder")
    ap.add_argument("--tw-l10n", required=True, help="the Taiwan client's Data/Table/L10N folder (zh-TW)")
    ap.add_argument("--client", default="Global", help='which client and date, e.g. "Global 2026-12-24"')
    ap.add_argument("--out", default=str(Path(__file__).with_name("daevanion.js")))
    a = ap.parse_args()
    data = build(a.tables, a.tw_l10n, a.client)
    write(data, a.out)
    per_class = Counter(b["class"] for b in data["boards"])
    kinds = Counter(n["t"] for b in data["boards"] for n in b["nodes"])
    print(f"{len(data['boards'])} boards ({dict(per_class)}), nodes {dict(kinds)}, "
          f"{len(data['stats'])} stats, {len(data['skills'])} skills, {len(data['pools'])} pools -> {a.out}")
    missing = [(k, lang) for group in ("stats", "skills") for k, v in data[group].items()
               for lang in list(LANGS) + ["zh-Hant", "zh-Hans"] if lang not in v["name"]]
    missing += [(f"board {b['id']}", lang) for b in data["boards"] for lang in list(LANGS) + ["zh-Hant", "zh-Hans"] if lang not in b["name"]]
    print(f"names missing: {len(missing)}" + (f" (e.g. {missing[:5]})" if missing else ""))


if __name__ == "__main__":
    main()
