"""Build the Cooldowns plugin's skills.js and icons from AION 2's own game data.

    python tools/cooldowns/build_skills.py --tables <...>/Output/AION2/Content/Data/Table
        [--meter <A2Tools-DPS-Meter>] [--cache <folder for downloaded PNGs>]

Reads (client tables under AION2/Content/Data/Table):
  Skill.json          class skills: ESkillType::Active rows keyed STR_SKILL_PC_<CLASS>_,
                      NeedCoolTime > 0, grouped by GroupCoolTimeId (the id the server's
                      cooldown list, 47 38, names); cd from the group's base row.
                      Per group too: the variants with charges (AutoLoadType Time,
                      AutoLoadCount 2-5: NeedCoolTime 0, each charge back after its
                      AutoLoadTimeList time), CoolTimeStat false (cooldown reduction
                      doesn't apply) and held skills (a ChargeId in SkillCharge.json),
                      and each variant's own cooldown where its specialisations change
                      it (Power of the Storm 120 s, its variants 90 s)
  SkillAbnormal.json  buffs: AbnormalType Buff with bAbnormalIconView
  SkillAbnormalEffect.json  the procs of the passives in PROCS: a TriggerSkill*
                      effect's proc skill and its cooldown
Names come from the meter's own translations (src/data/i18n/skills and
abnormals, by id); buffs have no Chinese, so they fall back to English.

Writes plugins/cooldowns/skills.js (window.COOLDOWN_DATA) and
plugins/cooldowns/icons/<stem>.webp (48 x 48), each icon fetched once from the
game's CDN and kept in --cache. The table cooldowns are the base values: the
plugin learns the real ones (cooldown stats, talents) from the server's lists.
"""

import argparse
import base64
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "plugins" / "cooldowns"

# Markers the game keeps off its buff bar that players still want timed, by
# the skill (group) they belong to: named and drawn as that skill. Judgment's
# window (122400071): the skills that open Judgment put it on for 2 or 3 s,
# and with Judgment's "Remove cooldown" speciality that window is what
# counts (Hirai, 2026-12-14).
SHOWN_MARKERS = {122400071: 12240000}
LANGS = ["en", "ko", "ja", "de", "fr", "es", "pt", "ru", "zh-Hant", "zh-Hans"]
CLASSES = {"GLADIATOR": ("11", "GL"), "TEMPLAR": ("12", "TE"), "ASSASSIN": ("13", "AS"), "RANGER": ("14", "RA"),
           "SORCERER": ("15", "SO"), "ELEMENTALIST": ("16", "EL"), "CLERIC": ("17", "CL"), "CHANTER": ("18", "CH"),
           "FIGHTER": ("19", "GT")}
CDN = "https://assets.playnccdn.com/static-aion2-gamedata/resources/"
PROXY = os.environ.get("CDN_PROXY", "http://192.168.0.113:16005")
SIZE = 48
# The tables give Zikel's Blessing and Lunge Stance each other's icon: the
# game draws Zikel's Blessing with 040 and Lunge Stance with 024 (#130).
# Two one-way redirects as well, where the build fetches another file from the
# CDN than the one the tables name:
# - Prayer of Amplification: the tables give it a shield icon, 043, but the game
#   shows the praying hands, 044.
# - Earth's Blessing: the tables name 040_Buff, which the CDN doesn't have (404).
#   The same picture is on the CDN as 030.
SWAPPED = {"ICON_GL_SKILL_024": "ICON_GL_SKILL_040", "ICON_GL_SKILL_040": "ICON_GL_SKILL_024",
           "ICON_CL_SKILL_043": "ICON_CL_SKILL_044", "ICON_CL_SKILL_040_Buff": "ICON_CL_SKILL_030"}
# Icons set per skill, for skills where the tables name the wrong one. The
# skill's buffs get the same icon (a buff's id is its skill's id plus one digit).
# Astralia, which reads the live client, shows the right ones:
# - Salvation, Power Burst, Absolution and Voice of Doom: the tables this was
#   built from give them the icon of their later variants, one number too high.
#   They're set per skill instead of redirected by name, so that newer tables,
#   where the numbers are already right, don't get shifted down a second time.
# - Prayer of Concentration: its buff shows Passive_006, not Passive_007.
# - Survival Willpower: the Cleric's buff shows the Gladiator's picture. The
#   Cleric copy on the CDN is a different picture.
PINNED = {17270000: "ICON_CL_SKILL_026", 17280000: "ICON_CL_SKILL_027",
          17290000: "ICON_CL_SKILL_028", 17300000: "ICON_CL_SKILL_029",
          17770000: "ICON_CL_SKILL_Passive_006", 17790000: "ICON_GL_SKILL_Passive_009"}
# Passives whose proc has a cooldown of its own, timed like a skill under the
# passive's id: a TriggerSkill* effect of its abnormal (SkillAbnormalEffect)
# names the proc's skill and, as its third value, the proc's cooldown in ms.
# The proc's cast (02 38, your own entity, the proc's skill id; never an
# 01 38, never in the cooldown list) starts it. Cooldown reduction leaves a
# proc's cooldown alone: a Cleric's 5 s procs (17800001) came 5.1 s apart at
# the least under a -6.7% sheet. Listed by hand, each checked in a capture
# first, and only procs of PROC_MIN_MS and more (the 1 s on-hit ones aren't
# worth a bar):
# - Blood Absorption (Gladiator): the 41% HP heal at 50% HP or less,
#   11730008, 60 s (Hirai, 2026-12-16).
PROCS = {11730000}
PROC_MIN_MS = 10000


def rows(tables, name):
    return json.loads((tables / name).read_text(encoding="utf-8"))["Properties"]["Data"]


def names(meter, kind):
    out = {}
    for lang in LANGS:
        path = meter / "src" / "data" / "i18n" / kind / f"{lang}.json"
        out[lang] = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}
    return out


def named(table, key):
    """Every language's name for `key`; English where one is missing."""
    en = table["en"].get(key)
    if not en:
        return None
    n = {}
    for lang in LANGS:
        v = table[lang].get(key) or en
        if lang == "en" or v != en:
            n[lang] = v
    return n


def stem(icon_path):
    name = icon_path.rsplit("/", 1)[-1]
    return SWAPPED.get(name, name)


def fetch(name, cache):
    raw = cache / f"{name}.png"
    if raw.is_file():
        return raw
    missing = cache / f"{name}.404"
    if missing.is_file():
        return None
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({"http": PROXY, "https": PROXY}) if PROXY else urllib.request.ProxyHandler({}))
    for attempt in range(4):
        try:
            with opener.open(CDN + name + ".png", timeout=12) as r:
                raw.write_bytes(r.read())
                return raw
        except urllib.error.HTTPError as e:
            if e.code == 404:
                missing.write_text("")
                return None
        except Exception:
            pass
        time.sleep(2)
    return None


def build_cuts(tables, listed):
    """Cooldowns other skills change: SkillEffect DecreaseCooltime and
    IncreaseCooltime, keyed by the skill whose cast (02 38) runs the effect
    (Skill SkillEffectTimeDataList). Each [delta, unit, groups]: delta ms
    (negative: shorter) or, unit "ratio", the share of what's left (10000 =
    all of it); groups the cooldown groups it acts on, "Mastery" being the
    caster's class's Mastery skills (SkillAcquireData). Only groups listed.
    Gladiator: 11010047 and 11420047 take 1 s off Ruinous Blow, 11280057 0.5 s
    off every Mastery skill, and the game says nothing (Bkjvk, 2026-12-18).
    In skills.js as cuts[skill id]."""
    v = lambda x: x["Value"] if isinstance(x, dict) else x
    effects = {}
    for r in rows(tables, "SkillEffect.json"):
        kind = r["EffectType"].split("::")[-1]
        if kind not in ("DecreaseCooltime", "IncreaseCooltime"):
            continue
        vals = list(r.get("EffectValueList") or []) + ["None"] * 5
        unit = {"Millisecond": "ms", "CurrentRatio": "ratio"}.get(vals[0])
        try:
            amount = int(vals[1])
        except ValueError:
            continue
        if not unit or amount <= 0:
            continue
        targets = [int(t) for t in str(vals[2]).replace(" ", "").split(",") if t.isdigit()]
        effects.setdefault(v(r["SkillEffectGroupId"]), []).append(
            (-amount if kind == "DecreaseCooltime" else amount, unit, targets, vals[4] == "Mastery"))
    mastery = {}
    for r in rows(tables, "SkillAcquireData.json"):
        if r.get("AcquireType") == "ESkillAcquireType::Mastery":
            sid = v(r["SkillId"])
            mastery.setdefault(sid // 1000000, set()).add(sid - sid % 10000)
    cuts = {}
    for r in rows(tables, "Skill.json"):
        sid = v(r["ID"])
        for e in r.get("SkillEffectTimeDataList") or []:
            for delta, unit, targets, by_mastery in effects.get(v(e["SkillEffectGroupId"]), []):
                groups = sorted(mastery.get(sid // 1000000, set())) if by_mastery else [t - t % 10000 for t in targets]
                groups = [g for g in dict.fromkeys(groups) if g in listed]
                if groups:
                    cuts.setdefault(str(sid), []).append([delta, unit, groups])
    return cuts


def build_event_cuts(tables, listed):
    """Cooldowns a buff of yours shortens when a hit on you is blocked or
    misses (SkillAbnormalEffect DecreaseCooltimeBySelfBlock / BySelfEvade):
    {"block"|"evade": {abnormal id: [[delta, unit, groups, gap ms]]}}, while
    that buff is on you, at most once per gap. Only the sure ones (chance
    10000): a 50% one can't be told from the records. The game sends no new
    time for the skills with charges among them (Focused Block, Shield of
    Protection, Focused Defense, Evasion Stance); the meter's combatEvent
    (2.1.27) says when. On a kill it does send one, so kills aren't kept."""
    v = lambda x: x["Value"] if isinstance(x, dict) else x
    out = {}
    for r in rows(tables, "SkillAbnormalEffect.json"):
        event = {"DecreaseCooltimeBySelfBlock": "block", "DecreaseCooltimeBySelfEvade": "evade"}.get(
            (r.get("AbnormalEffectType") or "").split("::")[-1])
        if not event:
            continue
        vals = list(r.get("Values") or []) + ["None"] * 9
        unit = {"Millisecond": "ms", "CurrentRatio": "ratio"}.get(vals[0])
        try:
            amount, chance, gap = int(vals[1]), int(vals[3]), int(vals[4])
        except ValueError:
            continue
        if not unit or amount <= 0 or chance != 10000:
            continue
        groups = [g for g in dict.fromkeys(int(t) - int(t) % 10000 for t in str(vals[2]).replace(" ", "").split(",") if t.isdigit()) if g in listed]
        if groups:
            out.setdefault(event, {}).setdefault(str(v(r["AbnormalId"])), []).append([-amount, unit, groups, gap])
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tables", required=True, type=Path)
    ap.add_argument("--meter", type=Path, default=ROOT.parent / "A2Tools-DPS-Meter")
    ap.add_argument("--cache", type=Path, default=Path(os.environ.get("CLAUDE_JOB_DIR", ".")) / "tmp" / "cdicons")
    args = ap.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)

    skills = rows(args.tables, "Skill.json")
    charge_ids = {r["ID"]["Value"] for r in rows(args.tables, "SkillCharge.json")}
    by_id = {r["ID"]["Value"]: r for r in skills}
    skill_names = names(args.meter, "skills")

    classes = {prefix: {"code": code, "skills": []} for prefix, code in CLASSES.values()}
    groups = {}
    variants = {}
    charges = {}  # group -> {skill id: [charges, ms per charge]}
    held = set()
    # A specialisation that takes the cooldown away (Judgment's "Remove
    # cooldown", 12240050): group -> its ids, a cooldown of 0 in `vc`.
    free = {}
    for r in skills:
        m = re.match(r"STR_SKILL_PC_([A-Z]+)_", r["SkillString_Key"])
        if not m or m.group(1) not in CLASSES or r["SkillType"] != "ESkillType::Active":
            continue
        # Charges: no cooldown of its own (NeedCoolTime 0), each charge back
        # after its time (Healing Light 17100010: 3 x 6 s).
        times = r.get("AutoLoadTimeList") or []
        # Up to 5 since the 2026-12-16 client: Judgment's 5th speciality,
        # once "Remove cooldown", is 5 charges (12240050), and 13350000's
        # alike; with 2-3 only they fell to the free ones below and showed
        # no charges.
        stacked = r.get("AutoLoadType") == "ESkillAutoLoadType::Time" and 2 <= (r.get("AutoLoadCount") or 0) <= 5 and times
        if not r["NeedCoolTime"] and not stacked:
            sid = r["ID"]["Value"]
            if sid % 10 == 0 and r["GroupCoolTimeId"] != sid and r["GroupCoolTimeId"] == sid - sid % 10000:
                free.setdefault(r["GroupCoolTimeId"], []).append(sid)
            continue
        prefix, _ = CLASSES[m.group(1)]
        sid, group = r["ID"]["Value"], r["GroupCoolTimeId"]
        if not str(group).startswith(prefix):
            continue
        if group != sid - sid % 10000:
            variants[sid] = group
        if stacked:
            # Unequal times (Ruinous Blow 20 s, 40 s): once the last charge
            # is used, none comes back until the whole chain is done (the
            # game showed 0 charges and 26 s, issue #229), so a third 1.
            charges.setdefault(group, {})[str(sid)] = [r["AutoLoadCount"], int(times[0])] + ([1] if len({int(t) for t in times}) > 1 else [])
        # A held skill: its use sends no 01 38, only the cooldown list.
        if (r.get("ChargeId") or {}).get("Value") in charge_ids:
            held.add(group)
        groups.setdefault((prefix, group), []).append(r)

    # A use the game names with a last digit other than 0: a twin of the
    # ...0 variant, same name, group and cooldown, another animation
    # (Mocking Blade 11290141 beside 11290140, "_Immune"). The plugin takes
    # only ...0 casts as uses (the others are triggered parts), so it showed
    # no cooldown for these (a Japanese Gladiator, 2026-12-23).
    uses = {}
    for (prefix, group), members in groups.items():
        for r in members:
            sid = r["ID"]["Value"]
            twin = by_id.get(sid - sid % 10)
            if (sid % 10 and r["NeedCoolTime"] and twin is not None
                    and twin["SkillType"] == "ESkillType::Active"
                    and twin["SkillString_Key"] == r["SkillString_Key"]
                    and twin["GroupCoolTimeId"] == r["GroupCoolTimeId"]
                    and int(twin["NeedCoolTime"]) == int(r["NeedCoolTime"])):
                uses[sid] = sid - sid % 10

    icons = set()
    for (prefix, group), members in sorted(groups.items()):
        timed = [r for r in members if r["NeedCoolTime"]]
        base = by_id[group] if group in by_id and by_id[group]["NeedCoolTime"] else None
        base = base or min(timed or members, key=lambda r: r["ID"]["Value"])
        # A group of charges only: a charge's time is its cooldown.
        cd = int(base["NeedCoolTime"]) or min(ms for _, ms in charges.get(group, {}).values())
        n = (named(skill_names, str(group))
             or next((named(skill_names, str(r["ID"]["Value"])) for r in members if named(skill_names, str(r["ID"]["Value"]))), None)
             or named(skill_names, str(group - group % 10000)))
        if not n:
            print(f"no name: {group}", file=sys.stderr)
            continue
        icon = PINNED.get(group) or stem(base["SkillIcon"])
        icons.add(icon)
        s = {"g": group, "cd": cd, "icon": icon, "n": n}
        if group in charges:
            s["ch"] = charges[group]
        # A specialisation's cooldown, by the variant a cast names (01 38
        # carries it): Power of the Storm's -30 s.
        vc = {str(r["ID"]["Value"]): int(r["NeedCoolTime"]) for r in timed if int(r["NeedCoolTime"]) != cd}
        for sid in free.get(group, ()):
            vc.setdefault(str(sid), 0)
        if vc:
            s["vc"] = vc
        if base.get("CoolTimeStat") is False:
            s["noCdr"] = True
        if group in held:
            s["held"] = True
        # A toggle (Undefeated Mantra): while on, the game reports a cast of
        # it (02 38) every second, which is no use of it.
        if any((r.get("ToggleOnAbnormalId") or {}).get("Value") for r in members):
            s["toggle"] = True
        classes[prefix]["skills"].append(s)

    # Passives' procs (PROCS): the passive's own id, name and icon, the
    # proc's cooldown, and the proc skill ids whose cast starts it.
    triggers = {}  # abnormal id -> [(proc skill id, ms)]
    for r in rows(args.tables, "SkillAbnormalEffect.json"):
        v = r.get("Values") or []
        if r["AbnormalEffectType"].startswith("EAbnormalEffectType::TriggerSkill") and len(v) >= 3:
            try:
                triggers.setdefault(r["AbnormalId"]["Value"], []).append((int(v[0]), int(v[2])))
            except ValueError:
                pass
    for pid in sorted(PROCS):
        r = by_id[pid]
        m = re.match(r"STR_SKILL_PC_([A-Z]+)_", r["SkillString_Key"])
        prefix, _ = CLASSES[m.group(1)]
        found = [t for e in r.get("SkillEffectTimeDataList") or []
                 for t in triggers.get(e["SkillEffectGroupId"]["Value"], []) if t[1] >= PROC_MIN_MS]
        n = named(skill_names, str(pid))
        if not found or not n:
            print(f"no proc or name: {pid}", file=sys.stderr)
            continue
        icon = PINNED.get(pid) or stem(r["SkillIcon"])
        icons.add(icon)
        classes[prefix]["skills"].append({"g": pid, "cd": max(ms for _, ms in found), "icon": icon, "n": n,
                                          "noCdr": True, "proc": sorted({sid for sid, _ in found})})
        classes[prefix]["skills"].sort(key=lambda s: s["g"])

    buff_names = names(args.meter, "abnormals")
    buffs = {}
    for r in rows(args.tables, "SkillAbnormal.json"):
        # Debuffs too, the ones a class's skills put on others (shown, named),
        # marked "d": for the bar of your debuffs on your target (Catson,
        # 2026-12-18). Not a buff of yours: the Buffs tab leaves them out.
        debuff = r["AbnormalType"] == "EAbnormalType::DeBuff" and 11_000_000 <= r["ID"]["Value"] // 10 < 20_000_000
        if (r["AbnormalType"] != "EAbnormalType::Buff" and not debuff) or not r["bAbnormalIconView"] or not r["AbnormalIcon"]:
            continue
        n = named(buff_names, str(r["ID"]["Value"]))
        if not n:
            continue
        skill = r["ID"]["Value"] // 10
        icon = PINNED.get(skill - skill % 10000) or stem(r["AbnormalIcon"])
        icons.add(icon)
        buffs[str(r["ID"]["Value"])] = {"icon": icon, "n": n, **({"d": 1} if debuff else {})}
    for a, group in SHOWN_MARKERS.items():
        skill = next(s for c in classes.values() for s in c["skills"] if s["g"] == group)
        buffs[str(a)] = {"icon": skill["icon"], "n": skill["n"]}

    # Names repeat a lot among buffs (ranks of one buff): keep each set once.
    texts, index = [], {}
    for b in buffs.values():
        key = json.dumps(b["n"], ensure_ascii=False, sort_keys=True)
        if key not in index:
            index[key] = len(texts)
            texts.append(b["n"])
        b["t"] = index[key]
        del b["n"]

    # Icons, resized into the cache, then written into icons.js as data:
    # URLs. On Linux the meter serves a plugin page with its files inlined
    # (WebKitGTK refuses every file a sandboxed frame asks for), and an image
    # path set from a script is never inlined: icons/<name>.webp showed
    # nothing there (Hirai, CachyOS, 2026-10-22).
    webp = args.cache / "webp"
    webp.mkdir(parents=True, exist_ok=True)
    # The tables spell some icons two ways (ICON_Abnormal_StatUp / _Statup).
    # Windows sees one file, the CDN and Linux two: every spelling points at
    # the file's own name. have: lowercase name -> file name.
    have, lost = {}, []
    for name in sorted(icons):
        if name.lower() in have:
            continue
        raw = fetch(name, args.cache)
        if not raw:
            lost.append(name)
            continue
        dest = webp / f"{name}.webp"
        if not dest.is_file():
            Image.open(raw).convert("RGBA").resize((SIZE, SIZE), Image.LANCZOS).save(dest, "WEBP", quality=80, method=6)
        have[name.lower()] = next(p.stem for p in webp.iterdir() if p.stem.lower() == name.lower())
    for c in classes.values():
        for s in c["skills"]:
            s["icon"] = have.get(s["icon"].lower(), "")
    for b in buffs.values():
        b["icon"] = have.get(b["icon"].lower(), "")

    used = sorted(set(have.values()))
    def data_url(name):
        return "data:image/webp;base64," + base64.b64encode((webp / f"{name}.webp").read_bytes()).decode()
    icons_js = ("// Generated by tools/cooldowns/build_skills.py: each icon skills.js names,\n"
                "// by name, as a data: URL (a file path set from a script shows nothing on Linux).\n"
                "window.COOLDOWN_ICONS = {\n"
                + "".join(f"  {json.dumps(n)}: {json.dumps(data_url(n))},\n" for n in used)
                + "};\n")
    (OUT / "icons.js").write_text(icons_js, encoding="utf-8", newline="\n")

    listed = {s["g"] for c in classes.values() for s in c["skills"]}
    cuts = build_cuts(args.tables, listed)
    on_event = build_event_cuts(args.tables, listed)
    print("on block/evade:", {k: len(v) for k, v in on_event.items()})
    print("cuts:", len(cuts), {k: cuts[k] for k in list(cuts)[:4]})
    data = {"classes": classes, "variants": {str(k): v for k, v in sorted(variants.items())}, "buffs": buffs, "buffNames": texts, "cuts": cuts, "onEvent": on_event,
            "uses": {str(k): v for k, v in sorted(uses.items())}}
    js = ("// Generated by tools/cooldowns/build_skills.py from the game's Skill and\n"
          "// SkillAbnormal tables and the meter's translations. Do not edit.\n"
          "// classes[prefix].skills: g = cooldown group (the id the server's cooldown list uses),\n"
          "// cd = the table's base cooldown in ms, icon = a key of COOLDOWN_ICONS (icons.js), n = names;\n"
          "// where the tables have them: ch = {skill id: [charges, ms per charge]} (the variants with\n"
          "// charges), vc = {skill id: ms} (a variant whose specialisations change the cooldown),\n"
          "// noCdr = cooldown reduction doesn't apply, held = a held (charged) skill, toggle = it\n"
          "// switches an endless buff on (its casts tick every second while that is on),\n"
          "// proc = a passive's proc: the skill ids whose cast (02 38) starts its cooldown.\n"
          "// variants: skill ids whose group isn't id - id % 10000. buffs[abnormal]: t indexes buffNames.\n"
          "// uses: {cast id: its ...0 twin}, a use the game names with a last digit other than 0.\n"
          "window.COOLDOWN_DATA = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n")
    (OUT / "skills.js").write_text(js, encoding="utf-8", newline="\n")

    print("skills per class:", {c["code"]: len(c["skills"]) for c in classes.values()})
    every = [s for c in classes.values() for s in c["skills"]]
    print("with charges:", {s["g"]: sorted({tuple(v) for v in s["ch"].values()}) for s in every if "ch" in s})
    print("noCdr:", [s["g"] for s in every if s.get("noCdr")])
    print("held:", [s["g"] for s in every if s.get("held")])
    print("toggle:", [s["g"] for s in every if s.get("toggle")])
    print("variants (group != id - id % 10000):", len(variants), dict(list(sorted(variants.items()))[:10]))
    print("uses (twins of a ...0 use):", len(uses), sorted({v - v % 10000 for v in uses.values()}))
    print("buffs:", len(buffs), "name sets:", len(texts))
    print("icons:", len(have), "missing:", lost)


if __name__ == "__main__":
    main()
