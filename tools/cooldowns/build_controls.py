"""Build the Cooldowns plugin's controls.js: crowd control and buff stacks.

    python tools/cooldowns/build_controls.py --tables <...>/Output/AION2/Content/Data/Table
        [--cache <folder for downloaded PNGs>]

Reads (client tables under AION2/Content/Data/Table):
  SkillAbnormal.json        each abnormal's type (Buff, DeBuff, ...), its own
                            AbnormalEffectType, icon and AbnormalOverlapCount
  SkillAbnormalEffect.json  the effects each abnormal applies (AbnormalId,
                            AbnormalEffectType): Sleep is a Stun effect on an
                            abnormal whose own type says None, a knock back a
                            Move_CannotUseSkill effect
and plugins/cooldowns/skills.js (the buffs it lists, for their stack limits).

Crowd control is a DeBuff with one of the effect types in KINDS (its own type
or one of its effects'); where several apply, the first kind in KINDS wins.
Slowed and Blinded leave you in control and are off by default in the plugin.

Writes plugins/cooldowns/controls.js (window.COOLDOWN_CONTROLS):
  kinds   the kinds, in the order of KINDS
  cc      { abnormal id: [kind index, icon] }
  stacks  { abnormal id: stacks it can hold } for skills.js's buffs, above 1
  icons   { icon: data: URL } for the crowd control icons (skills.js's own
          icons are in icons.js)
Icons are fetched once from the game's CDN (build_skills.py's fetch, its
CDN_PROXY) and kept in --cache.
"""

import argparse
import base64
import json
import os
import re
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_skills import OUT, SIZE, fetch, rows  # noqa: E402

# kind: the effect types that make it, the icon for one whose own is missing.
KINDS = {
    "stun": (["Stun"], "ICON_Abnormal_Stun"),
    "paralyze": (["Paralysis"], "ICON_Abnormal_Stun"),
    "sleep": (["Sleep"], "ICON_Abnormal_Sleep"),
    "knockdown": (["KnockdownInstant"], "ICON_Abnormal_Knockdown"),
    "airborne": (["Aerial"], "ICON_Abnormal_Airborne"),
    "knockback": (["Move_CannotUseSkill"], "ICON_Abnormal_Move"),
    "frozen": (["Frozen", "Stone"], "ICON_Abnormal_Frozen"),
    "fear": (["Fear", "DeletableFear", "UndeletableFear"], "ICON_Abnormal_Fear"),
    "polymorph": (["Polymorph", "Polymorph_CannotMove"], "ICON_Abnormal_Polymorph"),
    "root": (["Hold", "Bind"], "ICON_Abnormal_HOLD"),
    "silence": (["Silence"], "ICON_Abnormal_Silence"),
    "seal": (["BlockActive", "Blockade"], "ICON_Abnormal_Blockade"),
    "taunt": (["Taunt"], "ICON_TE_SKILL_012"),
    "confuse": (["ReverseMove"], "ICON_Abnormal_Fear"),
    "slow": (["Snare", "Slow"], "ICON_Common_Abnormal_MoveSpeedDown"),
    "blind": (["Blind"], "ICON_Abnormal_Blind"),
}
ORDER = list(KINDS)
PLACEHOLDERS = {"ICON_Abnormal_DotMp", "ICON_Abnormal_DotHp"}
BY_EFFECT = {e: kind for kind, (effects, _) in KINDS.items() for e in effects}


def kind_of(types):
    found = [BY_EFFECT[t] for t in types if t in BY_EFFECT]
    return min(found, key=ORDER.index) if found else None


def stem(path):
    return (path or "").rsplit("/", 1)[-1]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tables", required=True, type=Path)
    ap.add_argument("--cache", type=Path, default=Path(os.environ.get("CLAUDE_JOB_DIR", ".")) / "tmp" / "cdicons")
    args = ap.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)

    abnormals = {r["ID"]["Value"]: r for r in rows(args.tables, "SkillAbnormal.json")}
    effects = {}
    for r in rows(args.tables, "SkillAbnormalEffect.json"):
        effects.setdefault(r["AbnormalId"]["Value"], set()).add(r["AbnormalEffectType"].split("::")[-1])

    cc = {}
    for aid, r in abnormals.items():
        if r["AbnormalType"] != "EAbnormalType::DeBuff":
            continue
        kind = kind_of({r["AbnormalEffectType"].split("::")[-1]} | effects.get(aid, set()))
        if kind:
            own = stem(r["AbnormalIcon"])
            # The tables give many of them the damage-over-time placeholder
            # (Stun 100: ICON_Abnormal_DotMp): the kind's own icon instead.
            cc[aid] = [ORDER.index(kind), KINDS[kind][1] if not own or own in PLACEHOLDERS else own]

    skills_js = (OUT / "skills.js").read_text(encoding="utf-8")
    data = json.loads(re.search(r"window\.COOLDOWN_DATA = (.*);\s*$", skills_js, re.S).group(1))
    stacks = {}
    for aid in data["buffs"]:
        n = int(abnormals.get(int(aid), {}).get("AbnormalOverlapCount") or 1)
        if n > 1:
            stacks[aid] = n

    # Icons: each one used, as a data: URL; a missing one falls back to its
    # kind's own.
    webp = args.cache / "webp"
    webp.mkdir(parents=True, exist_ok=True)
    icons = {}

    def icon_url(name):
        if name in icons:
            return name
        raw = fetch(name, args.cache)
        if not raw:
            return None
        dest = webp / f"{name}.webp"
        if not dest.is_file():
            Image.open(raw).convert("RGBA").resize((SIZE, SIZE), Image.LANCZOS).save(dest, "WEBP", quality=80, method=6)
        icons[name] = "data:image/webp;base64," + base64.b64encode(dest.read_bytes()).decode()
        return name

    lost = set()
    for aid, entry in cc.items():
        got = icon_url(entry[1]) or icon_url(KINDS[ORDER[entry[0]]][1])
        if not got:
            lost.add(entry[1])
        entry[1] = got or ""

    out = {"kinds": ORDER, "cc": {str(k): v for k, v in sorted(cc.items())}, "stacks": stacks,
           "icons": dict(sorted(icons.items()))}
    js = ("// Generated by tools/cooldowns/build_controls.py from the game's SkillAbnormal and\n"
          "// SkillAbnormalEffect tables. Do not edit.\n"
          "// kinds: crowd control kinds; cc[abnormal] = [kind index, icon]; stacks[abnormal] = the\n"
          "// stacks a buff of skills.js can hold (above 1); icons[icon] = data: URL.\n"
          "window.COOLDOWN_CONTROLS = " + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n")
    (OUT / "controls.js").write_text(js, encoding="utf-8", newline="\n")
    per = {k: sum(1 for v in cc.values() if v[0] == i) for i, k in enumerate(ORDER)}
    print("crowd control:", len(cc), per)
    print("stacking buffs:", len(stacks), "icons:", len(icons), "missing:", sorted(lost))


if __name__ == "__main__":
    main()
