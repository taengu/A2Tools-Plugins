"""Build the Pet Soul Tracker's sources.js from AION 2's own game data.

    python tools/game-souls/gamesouls.py --tables <...>/Output/AION2/Content/Data/Table

The data comes from the game client, extracted to JSON from these paths:
    AION2/Content/Data/Table, AION2/Content/Data/Map, AION2/Content/Data/MapDataHierarchy
--tables is the Table folder; Map and MapDataHierarchy are found beside it.
Writes plugins/pet-souls/sources.js: PET_SOURCES (ids, numbers and text keys)
and SOURCE_TEXT (each text key in every language the client has). The Global
client has eight languages; --tw-l10n <...>/L10N from the Taiwan client adds
Traditional Chinese, and Simplified Chinese is converted from it (OpenCC).
--compare <old sources.js> also writes a report of what changed in English
(--report), --debug the ids behind each row. --only-maps 23 keeps the current
sources.js (--base, default --out) and only adds this build's drops on those
maps: a newly opened map from a newer, partial extract laid over a full one
(--only-maps dungeons: every open dungeon's maps, e.g. after a patch adds souls
to dungeon monsters).

Chain (all client tables under AION2/Content/Data/Table):
  VehicleList.ID (pet id) .SoulItemName -> Item.Name (soul item; also
      Item.UseEffect == GetVehicleSoul, UseEffectValues[0] == pet id)
  drops:  NpcLoot (NpcId, VehicleSoulItemId)  +  ItemGetRoute[soul].MonsterGetRoutes
            (NpcId, RegionInfo.MapId/SubzoneId/KibeliskIds)
          + every NPC that spawns somewhere whose own reward lists hold the
            soul (RewardData below, and reward_*_<npc id>_participant_all)
          NpcData[NpcId]  -> name (Desc), Level
          RewardData[NpcId].BasicRewardName/LevelscaleBasicRewardName
            -> RewardItem[name].Items[ItemName == soul].ItemProb (1e8 = 100%)
            -> RewardPackage[name].PackageItems (Prob, 1e8) -> RewardPackageItem items
          Subzone[SubzoneId].DisplayName, Map[MapId].Desc -> "zone · map"
          EnvObjData[KibeliskId].Desc (Kibelisk name),
            .UsageValue "TeleportArtifact_<id>" -> TeleportArtifact.Order (map number)
  chests: BoxReward(Group).PackageItems(Prob, 1e4 = 100%) -> RewardPackageItem items
          (1e8 = 100%); box item = Item whose UseEffectValues[0] == Group;
          where the box comes from = the box item's own ItemGetRoute entry.
  spawns: Map/**/MapData.json SpawnInfoList (NPC ids, positions); the zone is
          the smallest SubzoneVolumeInfoMap polygon holding the spawn; the
          Kibelisk is the TeleportArtifact env object nearest the spawns'
          medoid (per side in the Abyss, where each side has its own).
"""
import argparse
import math
import json
import os
import re
import sys
from collections import defaultdict

DEFAULT_TABLES = os.environ.get("A2_GAME_TABLES", "")
REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def load(tables, name):
    with open(os.path.join(tables, name), encoding="utf-8") as f:
        return json.load(f)["Properties"]["Data"]


def v(x):
    return x["Value"] if isinstance(x, dict) else x


def pct(p, scale):
    """A probability as the plugin shows it: 100%, 2.44%."""
    x = p * 100.0 / scale
    if abs(x - round(x)) < 1e-9:
        return f"{int(round(x))}%"
    s = f"{x:.2f}".rstrip("0").rstrip(".")
    return s + "%"


# Where a box comes from, from its own ItemGetRoute entry (field -> label).
# The meter's language codes, and the client's L10N folder for each.
LANG_DIRS = {"en": "en-US", "ko": "ko-KR", "ja": "ja-JP", "de": "de-DE", "fr": "fr-FR",
             "es": "es-ES", "pt": "pt-BR", "ru": "ru-RU"}
# Where a box comes from, as the game words it where it has a string for it.
ROUTE_TEXT_KEYS = {"BattlePassInfo": "STR_ITEM_TOOLTIP_BattlePass"}

ROUTE_LABELS = [
    ("BattlePassInfo", "Battle pass"),
    ("MembershipPassInfo", "Membership pass"),
    ("AchievementInfo", "Achievements"),
    ("AttendanceInfo", "Attendance"),
    ("BMShopInfo", "Shop"),
    ("CoinShopInfo", "Coin shop"),
    ("NPCShopInfo", "NPC shop"),
    ("RandomShopInfo", "Random shop"),
    ("QuestGetRoutes", "Quests"),
    ("MonsterGetRoutes", "Monsters"),
    ("PartyDungeonGetRoutes", "Party dungeons"),
    ("TrialDungeonGetRoutes", "Trial dungeons"),
    ("RaidInfo", "Raids"),
    ("FieldEventInfo", "Field events"),
    ("PeriodCollectionInfo", "Collections"),
    ("OnboardingInfo", "Onboarding"),
    ("DailyInfo", "Daily dungeons"),
    ("SubscribeInfo", "Subscription"),
    ("CraftGetRoutes", "Crafting"),
    ("DecomposeItemInfos", "Decomposing"),
    ("ConversionRecipeGetRoutes", "Conversion"),
    ("MonolithInfo", "Monoliths"),
    ("HiddenCubeInfo", "Hidden cubes"),
    ("AwakenInfo", "Awakening"),
    ("AscensionInfo", "Ascension"),
    ("RankingInfo", "Rankings"),
    ("SuppressionInfo", "Suppression"),
    ("ExtraInfo", "Other"),
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tables", default=DEFAULT_TABLES)
    ap.add_argument("--lang", default="en-US")
    ap.add_argument("--out", default=os.path.join(REPO, "plugins", "pet-souls", "sources.js"))
    ap.add_argument("--compare", default=None, help="an earlier sources.js to report the changes against")
    ap.add_argument("--report", default="diff_report.txt")
    ap.add_argument("--debug", action="store_true", help="also write <out>_debug.json: the ids behind each row")
    ap.add_argument("--tw-l10n", default=None, help="the Taiwan client's extracted Table/L10N folder (zh-TW)")
    ap.add_argument("--chances", action=argparse.BooleanOptionalAction, default=True,
                    help="include drop chances (from RewardData/RewardItem)")
    ap.add_argument("--all-maps", action="store_true",
                    help="keep drops on maps this client has not opened yet (see live_maps)")
    ap.add_argument("--open-maps", default=None,
                    help="comma-separated map ids that are open although no item route names them "
                         "(seen open in uploaded logs: Corroded Decontamination Facility 620011)")
    ap.add_argument("--only-maps", default=None,
                    help="comma-separated map ids: keep --base as it is and only add this build's "
                         "drops on these maps (a newly opened map, without rebuilding the rest); "
                         "'dungeons' stands for every open dungeon's maps")
    ap.add_argument("--base", default=None, help="the sources.js --only-maps adds to (default: --out)")
    ap.add_argument("--infer-model-key", action="store_true",
                    help="also list Abyss NPCs whose reward_<ResourceKey>_key holds the soul")
    a = ap.parse_args()
    T = a.tables
    if not T or not os.path.isdir(T):
        sys.exit("--tables: the extracted Data/Table folder (or set A2_GAME_TABLES)")

    with open(os.path.join(T, "L10N", a.lang, "L10NString.json"), encoding="utf-8") as f:
        S = json.load(f)["Entries"]

    def tr(key):
        if not key or key == "None":
            return ""
        return S.get(key) or S.get("String_" + key + "_body") or key

    # Every language's strings, for SOURCE_TEXT.
    langs = {}
    for code, folder in LANG_DIRS.items():
        fp = os.path.join(T, "L10N", folder, "L10NString.json")
        if os.path.exists(fp):
            with open(fp, encoding="utf-8") as f:
                langs[code] = json.load(f)["Entries"]
    if a.tw_l10n:
        with open(os.path.join(a.tw_l10n, "zh-TW", "L10NString.json"), encoding="utf-8") as f:
            langs["zh-Hant"] = json.load(f)["Entries"]
    TEXT = {}

    def tk(key):
        """A text key for SOURCE_TEXT: the client's string key, registered
        with its text in every language that has its own."""
        if not key or key == "None":
            return None
        k = key if key in S else "String_" + key + "_body"
        if k not in S:
            return lit(key)
        if k not in TEXT:
            t = {"en": S[k]}
            for code, E in langs.items():
                x = E.get(k)
                if code != "en" and x and x != k and x.strip() not in ("???", "None") and x != S[k]:
                    t[code] = x
            TEXT[k] = t
        return k

    def lit(text):
        """A text the client has no string for, kept as it is."""
        k = "=" + text
        TEXT.setdefault(k, {"en": text})
        return k

    print("loading tables...", file=sys.stderr)
    vehicles = load(T, "VehicleList.json")
    items = load(T, "Item.json")
    item_by_name = {x["Name"]: x for x in items}
    item_by_id = {v(x["ID"]): x for x in items}
    npcs = {v(x["ID"]): x for x in load(T, "NpcData.json")}
    reward_data = {v(x["ID"]): x for x in load(T, "RewardData.json")}
    reward_item = {x["Name"]: x["Items"] for x in load(T, "RewardItem.json")}
    reward_pkg = {x["Name"]: x["PackageItems"] for x in load(T, "RewardPackage.json")}
    pkg_items = {x["PackageName"]: x["Items"] for x in load(T, "RewardPackageItem.json")}
    subzones = {v(x["ID"]): x for x in load(T, "Subzone.json")}
    maps = {v(x["ID"]): x for x in load(T, "Map.json")}
    env = {v(x["ID"]): x for x in load(T, "EnvObjData.json")}
    tele_art = {v(x["ID"]): x for x in load(T, "TeleportArtifact.json")}
    boxes = load(T, "BoxReward.json")
    routes = {v(x["ItemId"]): x for x in load(T, "ItemGetRoute.json")}

    # The maps this client has opened: the client ships maps before they open
    # (Eltnen, Morheim and Middle Reshanta came with Global's client ahead of
    # their chapter), but its "where to get it" routes (ItemGetRoute, for every
    # item) only name the open ones: the fields their monster routes are on,
    # and the dungeons their party dungeon, raid and daily dungeon routes name.
    # PartyDungeonGetRoutes holds {Key: difficulty, Value: {TableIds: [...]}},
    # RaidInfo the dungeon ids themselves ([{Value: 600081}, ...]: Ludra) and
    # DailyInfo {Key: race, Value: {GrowthDungeonIds, DailyDungeonIds}}.
    dungeons = {v(x["ID"]): x for x in load(T, "Dungeon.json")}
    live_maps = set()

    def route_dungeon_ids(val):
        if isinstance(val, dict) and "Value" in val:
            val = val["Value"]
        if isinstance(val, int):
            return [val]
        if isinstance(val, dict):
            return [v(t) for key in ("TableIds", "GrowthDungeonIds", "DailyDungeonIds") for t in val.get(key, [])]
        return []

    for r in routes.values():
        for m in r.get("MonsterGetRoutes", []):
            live_maps.add(v(m["RegionInfo"]["MapId"]))
        for key in ("PartyDungeonGetRoutes", "RaidInfo", "DailyInfo"):
            for kv in r.get(key) or []:
                for t in route_dungeon_ids(kv):
                    if t in dungeons:
                        live_maps.add(v(dungeons[t]["MapId"]))
    # Open maps no route names (their items come from elsewhere): from logs.
    if a.open_maps:
        live_maps |= {int(x) for x in a.open_maps.split(",") if x.strip()}
    # The open dungeons' maps, for --only-maps dungeons.
    open_dungeon_maps = {v(d["MapId"]) for d in dungeons.values()} & live_maps
    open_dungeon_maps -= {v(x["RegionInfo"]["MapId"]) for r in routes.values() for x in r.get("MonsterGetRoutes", [])}
    npc_loot = defaultdict(list)
    for x in load(T, "NpcLoot.json"):
        if v(x["VehicleSoulItemId"]):
            npc_loot[v(x["VehicleSoulItemId"])].append(v(x["NpcId"]))
    box_item_by_group = {}
    for x in items:
        if x.get("UseEffect") == "EItemUseEffect::RewardBox" and x.get("UseEffectValues"):
            box_item_by_group.setdefault(x["UseEffectValues"][0], x)

    # A boss's participant reward, which everyone who takes part in the fight
    # gets: reward_<kind>_<npc id>_participant_all (RewardLevelScaleData
    # lists them; RewardData doesn't name them).
    participant = defaultdict(list)
    for n in reward_item:
        m = re.search(r"_(\d+)_participant_all$", n)
        if m:
            participant[int(m.group(1))].append(n)

    def own_lists(npc_id):
        """The NPC's own reward lists: RewardData's, then its participant reward."""
        rd = reward_data.get(npc_id)
        names = []
        if rd:
            names = list(rd["BasicRewardName"]) + list(rd["LevelscaleBasicRewardName"]) + list(rd["BasicKeyRewards"])
            for n in (rd["RewardName"], rd["BasicRewardNameNoLvgap"], rd["LevelscaleBasicRewardNameNoLvgap"]):
                if n and n != "None":
                    names.append(n)
        return names + participant.get(npc_id, [])

    def npc_chance(npc_id, soul_name):
        """Best chance one kill drops the soul, from the NPC's reward lists."""
        names = own_lists(npc_id)
        if not names:
            return None, []
        best, via = None, []
        for n in dict.fromkeys(names):
            for it in reward_item.get(n, []):
                if it["ItemName"] == soul_name:
                    p = it["ItemProb"] / 1e8
                    via.append(n)
                    best = max(best or 0, p)
            for pk in reward_pkg.get(n, []):
                for it in pkg_items.get(pk["Item"], []):
                    if it["ItemName"] == soul_name:
                        p = pk["Prob"] / 1e8 * it["ItemProb"] / 1e8
                        via.append(n + ">" + pk["Item"])
                        best = max(best or 0, p)
        return best, via

    def abyss_style(npc_id):
        rd = reward_data.get(npc_id)
        return bool(rd) and not (rd["BasicRewardName"] or rd["LevelscaleBasicRewardName"] or rd["BasicKeyRewards"])

    soul_names = {x["SoulItemName"] for x in vehicles}
    # The monsters whose own reward lists hold each soul. The item routes and
    # the map hierarchy don't name all of them (Defiled Poison Blood in the
    # Corroded Decontamination Facility), so these count too where they
    # spawn. A list named after a monster's model (reward_<ResourceKey>_key)
    # isn't its own: only Abyss monsters are known to use those (below).
    list_souls = defaultdict(set)
    for n, its in reward_item.items():
        for it in its:
            if it["ItemName"] in soul_names:
                list_souls[n].add(it["ItemName"])
    for n, pks in reward_pkg.items():
        for pk in pks:
            for it in pkg_items.get(pk["Item"], []):
                if it["ItemName"] in soul_names:
                    list_souls[n].add(it["ItemName"])
    own_droppers = defaultdict(set)
    for npc_id in set(reward_data) | set(participant):
        for n in own_lists(npc_id):
            for s in list_souls.get(n, ()):
                own_droppers[s].add(npc_id)
    model_key_npcs = defaultdict(list)
    for npc_id, n in npcs.items():
        if not abyss_style(npc_id) or not n["Name"].startswith("M_AR"):
            continue
        for it in reward_item.get("reward_" + n["ResourceKey"] + "_key", []):
            if it["ItemName"] in soul_names:
                model_key_npcs[it["ItemName"]].append(npc_id)

    # Area code in the NPC's internal name -> map id (codes seen with map ids
    # in WorldMapFieldNamed/PeriodSpawn). Used only when no route gives a map.
    AREA_MAP = {"L1": 1010, "D1": 1110, "L2": 1011, "D2": 1111, "AR1": 20, "AR3": 22}

    def map_from_name(n):
        m = re.match(r"M_([A-Z]+\d*)_", n["Name"])
        return AREA_MAP.get(m.group(1)) if m else None

    def kibelisk(ids):
        for i in ids:
            e = env.get(v(i))
            if not e:
                continue
            name = tr(e["Desc"]["Key"])
            order = None
            m = re.match(r"TeleportArtifact_(\d+)$", e.get("UsageValue", ""))
            if m and int(m.group(1)) in tele_art:
                order = tele_art[int(m.group(1))]["Order"]
            return name, order
        return None, None

    # Soul -> chests: every BoxReward whose packages hold the soul.
    chests_by_soul = defaultdict(list)
    for b in boxes:
        for pk in b["PackageItems"]:
            for it in pkg_items.get(pk["Item"], []):
                chests_by_soul[it["ItemName"]].append((b, pk["Prob"] / 1e4 * it["ItemProb"] / 1e8))
        for it in b["Items"]:
            if "Prob" in it:
                chests_by_soul[it["Item"]].append((b, it["Prob"] / 1e4))

    def box_from_keys(box_item):
        """Where a box comes from, as text keys."""
        r = routes.get(v(box_item["ID"])) if box_item else None
        if not r:
            return []
        keys = [tk(ROUTE_TEXT_KEYS[key]) if key in ROUTE_TEXT_KEYS else lit(lab)
                for key, lab in ROUTE_LABELS if r.get(key)]
        if r.get("RewardBoxInfo", {}).get("BoxDatas") or r.get("RewardBoxInfo", {}).get("BoxClassDatas"):
            keys.append(lit("Other boxes"))
        return keys

    def box_from(box_item):
        r = routes.get(v(box_item["ID"])) if box_item else None
        if not r:
            return ""
        labels = [lab for key, lab in ROUTE_LABELS if r.get(key)]
        if r.get("RewardBoxInfo", {}).get("BoxDatas") or r.get("RewardBoxInfo", {}).get("BoxClassDatas"):
            labels.append("Other boxes")
        return "The box comes from " + ", ".join(labels) if labels else ""

    # ---- Map data: spawns, subzone volumes, Kibelisk positions -------------
    data_dir = os.path.dirname(os.path.normpath(T))  # .../Content/Data
    print("loading map data...", file=sys.stderr)
    hierarchy = defaultdict(list)  # soul item id -> [(map, subzone, npc)]
    hier_npc_subzones = defaultdict(set)  # (map, npc) -> {subzone}
    hp = os.path.join(data_dir, "MapDataHierarchy", "MapDataHierarchy.json")
    if os.path.exists(hp):
        with open(hp, encoding="utf-8") as f:
            H = json.load(f)
        soul_ids = {v(x["ID"]) for x in items if x.get("UseEffect") == "EItemUseEffect::GetVehicleSoul"}
        for w in H["Worlds"]:
            for sz in w["SubZones"]:
                for t in sz["NPCTypes"]:
                    for n in t["NPCs"]:
                        hier_npc_subzones[(w["Id"], n["Id"])].add(sz["Id"])
                        for it in n["Items"]:
                            if it["Id"] in soul_ids:
                                hierarchy[it["Id"]].append((w["Id"], sz["Id"], n["Id"]))
    spawns = defaultdict(lambda: defaultdict(list))  # npc -> map -> [(x,y,z)]
    volumes = defaultdict(list)  # map -> [(priority, subzone id, zmin, zmax, bbox, poly)]
    kibs = defaultdict(list)  # map -> [(envobj id, (x,y,z))]
    layer_maps = set()
    for root, _, files in os.walk(os.path.join(data_dir, "Map")):
        if "MapData.json" not in files:
            continue
        with open(os.path.join(root, "MapData.json"), encoding="utf-8") as f:
            md = json.load(f)["Properties"]["Data"]
        mid = md["MapId"]
        if "InstanceLayer" in root.replace("\\", "/").split("/"):
            layer_maps.add(mid)
        for sp in md["SpawnInfoList"]:
            pos = [(p["Location"]["X"], p["Location"]["Y"], p["Location"]["Z"]) for p in sp["Positions"]]
            for x in sp["NpcIdList"]:
                spawns[v(x)][mid].extend(pos)
            for x in sp["EnvObjIdList"]:
                e = env.get(v(x))
                if e and e.get("Usage") == "EEnvObjectUsage::TeleportArtifact":
                    kibs[mid].extend((v(x), q) for q in pos)
        for kv in md.get("SubzoneVolumeInfoMap", []):
            vol = kv["Value"]
            sid_ = vol["SubzoneTableId"]
            b = vol["Boundary2D"]
            poly = [(q["X"], q["Y"]) for q in vol["Points"]]
            # Finest area wins: sort key is the polygon's area (the map-wide
            # subzone, e.g. "Verteron", is the largest and only a fallback).
            pr = abs(sum(poly[i][0] * poly[i - 1][1] - poly[i - 1][0] * poly[i][1] for i in range(len(poly)))) / 2 or float("inf")
            volumes[mid].append((pr, sid_, vol["HeightMin"], vol["HeightMax"],
                                 (b["Min"]["X"], b["Min"]["Y"], b["Max"]["X"], b["Max"]["Y"]), poly))
    for mid in volumes:
        volumes[mid].sort(key=lambda t: t[0])  # smallest area first

    def inside(poly, x, y):
        c = False
        j = len(poly) - 1
        for i in range(len(poly)):
            xi, yi = poly[i]
            xj, yj = poly[j]
            if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-9) + xi:
                c = not c
            j = i
        return c

    def subzone_at(mid, x, y, z):
        for pr, sid_, zmin, zmax, bb, poly in volumes.get(mid, []):
            if bb[0] <= x <= bb[2] and bb[1] <= y <= bb[3] and zmin <= z <= zmax and inside(poly, x, y):
                return sid_
        # Height ranges are sometimes tight; retry ignoring height.
        for pr, sid_, zmin, zmax, bb, poly in volumes.get(mid, []):
            if bb[0] <= x <= bb[2] and bb[1] <= y <= bb[3] and inside(poly, x, y):
                return sid_
        return None

    def kib_race(eid):
        """A Kibelisk's side: "elyos", "asmodian", or None for either."""
        m = re.match(r"TeleportArtifact_(\d+)$", env[eid].get("UsageValue", ""))
        race = tele_art.get(int(m.group(1)), {}).get("Race", "") if m else ""
        return {"ERace::Light": "elyos", "ERace::Dark": "asmodian"}.get(race)

    def nearest_kibelisk(mid, pos, side=None):
        """Nearest Kibelisk to the spawn medoid (the spawn point with the
        smallest summed 2D distance to the others), measured in 2D. With
        `side`, only that side's Kibelisks (and those of either side)."""
        cands = kibs.get(mid)
        if side:
            cands = [c for c in cands or [] if kib_race(c[0]) in (side, None)]
        if not cands or not pos:
            return None
        sample = pos if len(pos) <= 400 else pos[:: max(1, len(pos) // 400)]
        med = min(sample, key=lambda p: sum(math.hypot(p[0] - o[0], p[1] - o[1]) for o in sample))
        eid, q = min(cands, key=lambda c: math.hypot(c[1][0] - med[0], c[1][1] - med[1]))
        dist = math.hypot(q[0] - med[0], q[1] - med[1]) / 100.0  # cm -> m
        e = env[eid]
        order = None
        m = re.match(r"TeleportArtifact_(\d+)$", e.get("UsageValue", ""))
        if m and int(m.group(1)) in tele_art:
            order = tele_art[int(m.group(1))]["Order"]
        return tr(e["Desc"]["Key"]), round(dist), order, eid, e["Desc"]["Key"], med, q

    def join_zones(subs):
        if len(subs) <= 1:
            return "".join(subs)
        if len(subs) == 2:
            return " and ".join(subs)
        return ", ".join(subs[:-1]) + ", and " + subs[-1]

    out, debug, data = {}, {}, {}
    for veh in vehicles:
        if veh["SoulItemName"] == "None":
            continue
        pet_id = v(veh["ID"])
        soul = item_by_name.get(veh["SoulItemName"])
        if not soul:
            print(f"pet {pet_id}: soul item {veh['SoulItemName']} missing", file=sys.stderr)
            continue
        sid = v(soul["ID"])
        sname = soul["Name"]
        route = routes.get(sid, {})
        # Which NPCs drop the soul, and which maps each source puts them on.
        npc_src = defaultdict(set)
        npc_maps = defaultdict(set)
        route_kib = {}
        for r in route.get("MonsterGetRoutes", []):
            nid, ri = v(r["NpcId"]), r["RegionInfo"]
            npc_src[nid].add("route")
            npc_maps[nid].add(v(ri["MapId"]))
            route_kib.setdefault(nid, [v(k) for k in ri.get("KibeliskIds", [])])
        for mid, szid, nid in hierarchy.get(sid, []):
            npc_src[nid].add("hierarchy")
            npc_maps[nid].add(mid)
        for nid in npc_loot.get(sid, []):
            npc_src[nid].add("npcloot")
        for nid in own_droppers.get(sname, ()):
            if nid in spawns:
                npc_src[nid].add("rewards")
        if a.infer_model_key:
            for nid in model_key_npcs.get(sname, []):
                npc_src[nid].add("model_key")
        drops, dbg, sdrops = [], [], []
        unreleased_rows = 0
        for npc_id in sorted(npc_src):
            n = npcs.get(npc_id)
            if not n:
                continue
            chance, via = npc_chance(npc_id, sname)
            # An Abyss monster's soul is in its model's reward list; so too
            # for Abyss monsters these tables have no reward row for yet (a
            # newer client's spawns with older reward tables).
            if chance is None and (abyss_style(npc_id) or npc_id not in reward_data and n["Name"].startswith("M_AR")):
                for it in reward_item.get("reward_" + n["ResourceKey"] + "_key", []):
                    if it["ItemName"] == sname:
                        chance = it["ItemProb"] / 1e8
                        via = ["reward_" + n["ResourceKey"] + "_key (by model, inferred)"]
            # One row per map the NPC spawns on (instance layers only when it
            # spawns nowhere else); maps named by the routes/hierarchy without
            # spawn data still get a row.
            sp_maps = dict(spawns.get(npc_id, {}))
            main = {m: p for m, p in sp_maps.items() if m not in layer_maps}
            use = dict(main or sp_maps)
            if not use:  # no spawn data at all: rows for the maps the routes/hierarchy name
                for m in npc_maps[npc_id]:
                    use.setdefault(m, [])
            if not use:
                use = {None: []}
            for mid, pos in sorted(use.items(), key=lambda kv: -len(kv[1])):
                base_ = v(maps[mid]["BaseMapId"]) if mid in maps else 0
                if not a.all_maps and mid is not None and mid not in live_maps and base_ not in live_maps:
                    unreleased_rows += 1
                    continue
                d = {"name": tr(n["Desc"]["Key"]), "level": str(n["Level"])}
                sd = {"npc": tk(n["Desc"]["Key"]), "level": n["Level"], "npcId": npc_id}
                if mid is not None:
                    sd["mapId"] = mid
                if a.chances:
                    d["chance"] = pct(chance, 1) if chance is not None else "?"
                    if chance is not None:
                        sd["chance"] = d["chance"]
                cnt = defaultdict(int)
                for x, y, z in pos:
                    cnt[subzone_at(mid, x, y, z)] += 1
                sub_ids = [s_ for s_, _ in sorted(cnt.items(), key=lambda kv: -kv[1]) if s_ in subzones]
                subs = [tr(subzones[s_]["DisplayName"]["Key"]) for s_ in sub_ids]
                if not subs:  # no spawn data: hierarchy, then route subzones
                    ids_ = sorted(hier_npc_subzones.get((mid, npc_id), ()))
                    ids_ += [v(r["RegionInfo"]["SubzoneId"]) for r in route.get("MonsterGetRoutes", [])
                             if v(r["NpcId"]) == npc_id and v(r["RegionInfo"]["MapId"]) == mid]
                    sub_ids = [s_ for s_ in ids_ if s_ in subzones]
                    subs = [tr(subzones[s_]["DisplayName"]["Key"]) for s_ in sub_ids]
                subs = list(dict.fromkeys(subs))
                sd["zones"] = list(dict.fromkeys(tk(subzones[s_]["DisplayName"]["Key"]) for s_ in sub_ids))
                parts = [join_zones(subs) or "?"]
                if mid in maps:
                    parts.append(tr(maps[mid]["Desc"]["Key"]) or maps[mid]["Name"])
                    # The region chips go by the English map name (saved choices too).
                    sd["region"] = parts[-1]
                    sd["map"] = tk(maps[mid]["Desc"]["Key"]) or lit(maps[mid]["Name"])
                if pos:
                    sd["spawns"] = len(pos)
                if pos:
                    parts.append(f"{len(pos)} spawn" + ("" if len(pos) == 1 else "s"))
                d["where"] = " · ".join(parts)
                k = nearest_kibelisk(mid, pos)
                if k:
                    d["kibelisk"] = f"{k[0]} · {k[1]:,} m"
                    if k[2]:
                        d["teleport"] = k[2]
                    sd["kibelisk"] = {"name": tk(k[4]), "m": k[1], **({"teleport": k[2]} if k[2] else {}),
                                      "at": [round(k[5][0]), round(k[5][1])], "to": [round(k[6][0]), round(k[6][1])]}
                # In the Abyss each side has Kibelisks of its own: the nearest
                # one each side can use, where the two differ.
                races = {kib_race(c[0]) for c in kibs.get(mid, [])}
                if {"elyos", "asmodian"} <= races:
                    by_side, s_by_side = {}, {}
                    for side in ("elyos", "asmodian"):
                        ks = nearest_kibelisk(mid, pos, side)
                        if ks:
                            by_side[side] = {"kibelisk": f"{ks[0]} · {ks[1]:,} m", **({"teleport": ks[2]} if ks[2] else {})}
                            s_by_side[side] = {"name": tk(ks[4]), "m": ks[1], **({"teleport": ks[2]} if ks[2] else {}),
                                               "at": [round(ks[5][0]), round(ks[5][1])], "to": [round(ks[6][0]), round(ks[6][1])]}
                    if by_side:
                        d["bySide"] = by_side
                        sd["bySide"] = s_by_side
                drops.append(d)
                sdrops.append(sd)
                dbg.append({"npc": npc_id, "npc_name": n["Name"], "grade": n["Grade"], "map": mid,
                            "sources": sorted(npc_src[npc_id]), "rewards": via,
                            "chance": chance, "spawns": len(pos), "route_kibelisk": route_kib.get(npc_id),
                            "kibelisk_envobj": k[3] if k else None,
                            "subzone_counts": {str(s_): c for s_, c in cnt.items()}})
        chests, schests = [], []
        for b, p in chests_by_soul.get(sname, []):
            bi = box_item_by_group.get(b["Group"])
            c = {"name": tr(bi["Desc"]["Key"]) if bi else b["Group"], "chance": pct(p, 1) + " per opening"}
            f = box_from(bi)
            if f:
                c["from"] = f
            chests.append(c)
            sc = {"name": tk(bi["Desc"]["Key"]) if bi else lit(b["Group"]), "chance": pct(p, 1)}
            if box_from_keys(bi):
                sc["from"] = box_from_keys(bi)
            schests.append(sc)
        out[str(pet_id)] = {"title": tr(soul["Desc"]["Key"]), "soul_item": sid, "drops": drops, "chests": chests}
        data[str(pet_id)] = {"title": tk(soul["Desc"]["Key"]), "drops": sdrops, "chests": schests}
        # Every monster that drops it is on a map not open yet: not on this
        # client's servers yet, so the plugin leaves it out of the list.
        if unreleased_rows and not sdrops:
            data[str(pet_id)]["unreleased"] = True
        debug[str(pet_id)] = dbg

    text_out = source_text(TEXT)
    if a.only_maps:
        only = set()
        for x in a.only_maps.split(","):
            only |= open_dungeon_maps if x.strip() == "dungeons" else {int(x)}
        data, text_out = add_maps(a.base or a.out, data, text_out, only)
    with open(a.out, "w", encoding="utf-8", newline="\n") as f:
        f.write("// Where each pet's souls come from, keyed by pet id: the monsters that drop\n")
        f.write("// them and the chests that hold them, from the game's own tables and map\n")
        f.write("// data. Generated by tools/game-souls/gamesouls.py: don't edit by hand.\n")
        f.write("// Text values are keys into SOURCE_TEXT, which holds each in every language\n")
        f.write("// that has its own (English otherwise).\n")
        f.write("const PET_SOURCES = " + json.dumps(data, ensure_ascii=False, indent=1, sort_keys=True) + ";\n")
        f.write("const SOURCE_TEXT = " + json.dumps(text_out, ensure_ascii=False, indent=1, sort_keys=True) + ";\n")
    if a.debug:
        with open(os.path.splitext(a.out)[0] + "_debug.json", "w", encoding="utf-8") as f:
            json.dump(debug, f, ensure_ascii=False, indent=1)
    print(f"wrote {a.out}: {len(out)} pets, {sum(1 for e in out.values() if e['drops'])} with drops, "
          f"{sum(1 for e in out.values() if e['chests'])} with chests", file=sys.stderr)

    if a.compare and os.path.exists(a.compare):
        compare(legacy_rows(data, text_out) if a.only_maps else out, a.compare, a.report)


def read_sources(path):
    """A sources.js's PET_SOURCES and SOURCE_TEXT."""
    t = open(path, encoding="utf-8").read()
    a_, b_ = t.split("const SOURCE_TEXT = ", 1)
    return json.loads(a_[a_.index("{"): a_.rindex("}") + 1]), json.loads(b_[b_.index("{"): b_.rindex("}") + 1])


def looks(d):
    """A drop row as the plugin shows it (no ids)."""
    return (d.get("npc"), d.get("level"), d.get("chance"), d.get("map"), tuple(d.get("zones", [])), d.get("spawns"))


def add_maps(base_path, data, text, maps):
    """The sources.js at base_path as it is, plus this build's drops on `maps`
    (each pet's new rows after its own, a pet no longer unreleased once it has
    one) and the texts they name that it lacks; its other rows and texts stay."""
    base, base_text = read_sources(base_path)
    added = 0
    for pid, src in data.items():
        rows = [d for d in src["drops"] if d.get("mapId") in maps]
        if not rows:
            continue
        if pid not in base:
            base[pid] = {"title": src["title"], "drops": [], "chests": src["chests"]}
        have = {(d.get("npcId"), d.get("mapId")) for d in base[pid]["drops"]}
        # A dungeon can field one monster under two NPC ids (Fire Temple Easy's
        # Spark and Flame Spirits): rows that would read the same are kept once.
        shown = {looks(d) for d in base[pid]["drops"]}
        for d in rows:
            if (d.get("npcId"), d.get("mapId")) in have or looks(d) in shown:
                continue
            shown.add(looks(d))
            base[pid]["drops"].append(d)
            added += 1
            kibs = [d.get("kibelisk") or {}] + list((d.get("bySide") or {}).values())
            for k in [d.get("npc"), d.get("map"), d.get("title")] + d.get("zones", []) + [x.get("name") for x in kibs]:
                if k and k not in base_text and k in text:
                    base_text[k] = text[k]
        if pid in base and src["title"] not in base_text and src["title"] in text:
            base_text[src["title"]] = text[src["title"]]
        base[pid].pop("unreleased", None)
    print(f"--only-maps {sorted(maps)}: added {added} drops to {base_path}", file=sys.stderr)
    return base, base_text


def source_text(text):
    """SOURCE_TEXT, with Simplified Chinese converted from Traditional."""
    try:
        import opencc
        t2s = opencc.OpenCC("t2s").convert
    except ImportError:
        t2s = None
        print("opencc missing: no zh-Hans", file=sys.stderr)
    out = {}
    for k, t in text.items():
        t = dict(t)
        if t2s and "zh-Hant" in t:
            t["zh-Hans"] = t2s(t["zh-Hant"])
        out[k] = t
    return out


def legacy_rows(data, text):
    """A structured sources.js rendered as the English rows the report compares."""
    en = lambda k: (text.get(k) or {}).get("en", k[1:] if k and k.startswith("=") else k or "")

    def zones(subs):
        if len(subs) <= 1:
            return "".join(subs)
        if len(subs) == 2:
            return " and ".join(subs)
        return ", ".join(subs[:-1]) + ", and " + subs[-1]

    out = {}
    for pid, src in data.items():
        drops = []
        for sd in src["drops"]:
            parts = [zones([en(z) for z in sd.get("zones", [])]) or "?"]
            if sd.get("map"):
                parts.append(en(sd["map"]))
            if sd.get("spawns"):
                parts.append(f"{sd['spawns']} spawn" + ("" if sd["spawns"] == 1 else "s"))
            d = {"name": en(sd["npc"]), "level": str(sd["level"]), "chance": sd.get("chance", "?"), "where": " · ".join(parts)}
            if sd.get("kibelisk"):
                d["kibelisk"] = f"{en(sd['kibelisk']['name'])} · {sd['kibelisk']['m']:,} m"
                if sd["kibelisk"].get("teleport"):
                    d["teleport"] = sd["kibelisk"]["teleport"]
            drops.append(d)
        chests = []
        for sc in src["chests"]:
            c = {"name": en(sc["name"]), "chance": sc["chance"] + " per opening"}
            if sc.get("from"):
                c["from"] = "The box comes from " + ", ".join(en(k) for k in sc["from"])
            chests.append(c)
        out[pid] = {"title": en(src["title"]), "drops": drops, "chests": chests}
    return out


def compare(game, path, report):
    t = open(path, encoding="utf-8").read()
    if "SOURCE_TEXT" in t:
        a_, b_ = t.split("const SOURCE_TEXT = ", 1)
        meta = legacy_rows(json.loads(a_[a_.index("{"): a_.rindex("}") + 1]),
                           json.loads(b_[b_.index("{"): b_.rindex("}") + 1]))
    else:
        t = t[t.index("{"): t.rindex("}") + 1]
        meta = json.loads(t)
    L = []
    stats = defaultdict(int)

    def split_where(d):
        w = d.get("where", "").split(" · ")
        zone = w[0] if w else ""
        mp = w[1] if len(w) > 1 else ""
        sp = None
        if len(w) > 2:
            m_ = re.match(r"([\d,]+) spawns?", w[2])
            sp = int(m_.group(1).replace(",", "")) if m_ else None
        zones = None if zone in ("", "?") else {x.strip() for x in re.split(r",? and |, ", zone) if x.strip()}
        return zones, mp, sp

    def split_kib(d):
        k = d.get("kibelisk", "")
        if not k:
            return None, None
        parts = k.split(" · ")
        dist = None
        if len(parts) > 1:
            m_ = re.match(r"([\d,]+) m", parts[1])
            dist = int(m_.group(1).replace(",", "")) if m_ else None
        return parts[0], dist

    ids = sorted(set(game) | set(meta), key=int)
    for pid in ids:
        g, m = game.get(pid), meta.get(pid)
        if not m:
            stats["pets_only_game"] += 1
            if g and (g["drops"] or g["chests"]):
                L.append(f"{pid} {g['title']}: only in game data ({len(g['drops'])} drops, {len(g['chests'])} chests)")
            continue
        if not g:
            stats["pets_only_earlier"] += 1
            L.append(f"{pid} {m['title']}: only in the earlier file")
            continue
        stats["pets_both"] += 1
        if g["drops"]:
            stats["pets_game_has_drops"] += 1
        if m["drops"]:
            stats["pets_earlier_has_drops"] += 1
        msgs = []
        if g["title"] != m["title"]:
            msgs.append(f"  title game={g['title']!r} earlier={m['title']!r}")

        def dk(d):
            return (d["name"], str(d.get("level")), split_where(d)[1])
        gk, mk = {}, {}
        for d in g["drops"]:
            gk.setdefault(dk(d), d)
        for d in m["drops"]:
            mk.setdefault(dk(d), d)
        # A side without a map matches the other side's entry by name + level.
        for side, other in ((gk, mk), (mk, gk)):
            for k in [k for k in side if k not in other]:
                cands = [o for o in other if o[:2] == k[:2] and o not in side]
                if len(cands) == 1 and (not k[2] or not cands[0][2]):
                    side[cands[0]] = side.pop(k)
        for k in sorted(set(gk) | set(mk)):
            gd, md = gk.get(k), mk.get(k)
            if not md:
                stats["drop_only_game"] += 1
                msgs.append(f"  + game-only drop: {gd['name']} Lv {gd['level']} @ {gd.get('where', '?')} (kibelisk {gd.get('kibelisk', '-')} #{gd.get('teleport', '-')})")
                continue
            if not gd:
                stats["drop_only_earlier"] += 1
                msgs.append(f"  - earlier-only drop: {md['name']} Lv {md.get('level')} {md.get('chance')} @ {md.get('where', '?')}")
                continue
            stats["drop_match"] += 1
            if "chance" in gd and str(gd.get("chance")) != str(md.get("chance")):
                stats["drop_chance_diff"] += 1
            gz, _, gs = split_where(gd)
            mz, _, ms = split_where(md)
            if gz is not None and mz is not None:
                mz2 = {x.split(" - ")[0] for x in mz}
                gz2 = {x.split(" - ")[0] for x in gz}
                if gz == mz:
                    stats["zones_same"] += 1
                elif gz2 == mz2:
                    stats["zones_same_area"] += 1
                else:
                    stats["zones_diff"] += 1
                    msgs.append(f"  ~ {k[0]} Lv {k[1]} ({k[2]}): zones game={sorted(gz)} earlier={sorted(mz)}")
            if ms is not None:
                if gs == ms:
                    stats["spawns_same"] += 1
                elif ms == 60 and gs is not None and gs > 60:
                    stats["spawns_earlier_capped_at_60"] += 1
                elif gs is None:
                    stats["spawns_missing_game"] += 1
                else:
                    stats["spawns_diff"] += 1
                    msgs.append(f"  ~ {k[0]} Lv {k[1]} ({k[2]}): spawns game={gs} earlier={ms}")
            elif gs is not None:
                stats["spawns_only_game"] += 1
            gkn, gdist = split_kib(gd)
            mkn, mdist = split_kib(md)
            if mkn:
                if gkn == mkn:
                    stats["kibelisk_same"] += 1
                    if gdist is not None and mdist is not None:
                        stats["kibelisk_dist_exact" if gdist == mdist else
                              "kibelisk_dist_within_5m" if abs(gdist - mdist) <= 5 else "kibelisk_dist_diff"] += 1
                else:
                    stats["kibelisk_diff"] += 1
                    msgs.append(f"  ~ {k[0]} Lv {k[1]} ({k[2]}): kibelisk game={gd.get('kibelisk')!r} earlier={md.get('kibelisk')!r}")
            elif gkn:
                stats["kibelisk_only_game"] += 1
            if "teleport" in md:
                if str(gd.get("teleport")) in str(md["teleport"]).split("/"):
                    stats["teleport_same"] += 1
                else:
                    stats["teleport_diff"] += 1
            elif "teleport" in gd:
                stats["teleport_only_game"] += 1
        gc = {c["name"]: c for c in g["chests"]}
        mc = {c["name"]: c for c in m["chests"]}
        for n in sorted(set(gc) | set(mc)):
            if n not in mc:
                stats["chest_only_game"] += 1
                msgs.append(f"  + game-only chest: {n} {gc[n]['chance']} ({gc[n].get('from', '')})")
            elif n not in gc:
                stats["chest_only_earlier"] += 1
                msgs.append(f"  - earlier-only chest: {n} {mc[n]['chance']}")
            else:
                stats["chest_match"] += 1
                if gc[n]["chance"] != mc[n]["chance"]:
                    stats["chest_chance_diff"] += 1
                    msgs.append(f"  ~ chest {n}: game={gc[n]['chance']} earlier={mc[n]['chance']}")
                if gc[n].get("from") != mc[n].get("from"):
                    stats["chest_from_diff"] += 1
                    msgs.append(f"  ~ chest {n}: from game={gc[n].get('from')!r} earlier={mc[n].get('from')!r}")
        if msgs:
            stats["pets_with_diffs"] += 1
            L.append(f"{pid} {g['title']}:")
            L.extend(msgs)
        else:
            stats["pets_identical"] += 1
    head = ["Summary (this build vs the earlier sources.js):"] + [f"  {k}: {stats[k]}" for k in sorted(stats)] + [""]
    with open(report, "w", encoding="utf-8") as f:
        f.write("\n".join(head + L) + "\n")
    print("\n".join(head), file=sys.stderr)
    print(f"wrote {report}", file=sys.stderr)


if __name__ == "__main__":
    main()
