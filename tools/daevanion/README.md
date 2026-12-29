# Daevanion boards

`daevanion.js` is every class's Daevanion boards, from the game's own tables, for a planner plugin (#79). Copy it into the plugin and load it with a `<script>` tag: it sets `window.DAEVANION`. Don't edit it; regenerate it after a patch:

```
python tools/daevanion/build_daevanion.py --tables <Global Data/Table> --tw-l10n <Taiwan Data/Table/L10N> --client "Global 2026-12-24"
```

The script checks that each board has one Start node, that every node is reachable from it through its four neighbours, and that every stat, skill and board has a name in all ten languages. `tests/daevanion-data.test.mjs` checks the file itself.

## Format

```js
window.DAEVANION = {
  client: "Global 2026-12-24",       // the client the tables came from
  grid: [15, 15],                    // rows, columns of every board
  grades: ["Common", "Rare", "Legend", "Unique"],
  pools: { DaevanionCrystal: { max: 840, name }, ConquestCrystal: {...}, ... },
  stats: { CombatSpeed: { percent: true, name }, HPMax: { percent: false, name }, ... },
  skills: { "11010000": { name }, ... },
  titles: { STR_Daevanion_Node_Stat_Title_03: { en: "Max HP", ... }, ... },
  boards: [{ id, class, order, level, pool, icon, name, about, nodes: [...] }, ...],
};
```

`name`, `about` and every `titles` entry are `{ en, ko, ja, de, fr, es, pt, ru, "zh-Hant", "zh-Hans" }`: the Global client's text for the first eight, the Taiwan client's for Traditional Chinese, and Simplified Chinese converted from it.

A board:

| Field | Meaning |
| --- | --- |
| `id` | The game's board id |
| `class` | `Gladiator`, `Templar`, `Assassin`, `Ranger`, `Sorcerer`, `Elementalist`, `Cleric`, `Chanter` or `Fighter` (Brawler) |
| `order` | 1 to 7, as the game lists them: Nezekan, Zikel, Vaizel, Triniel, Ariel, Azphel, Marchutan |
| `level` | Character level the board opens at |
| `pool` | The points it costs, a key of `pools`. Nezekan to Triniel share Daevanion Crystal (840 at most); Ariel, Azphel and Marchutan each have their own (232) |
| `icon` | The game's icon name |
| `nodes` | Its nodes; empty cells are left out |

A node:

| Field | Meaning |
| --- | --- |
| `id` | The game's node id |
| `r`, `c` | Row and column, 1 to 15. Two nodes are connected when they are next to each other (up, down, left, right) |
| `t` | `Start` (one per board, where every path begins), `Stat` or `SkillLevel` |
| `g` | Grade, one of `grades` (none on Start) |
| `cost` | Points to learn it (none on Start) |
| `gold` | Kinah to reset it, when there is a charge |
| `lv` | Character level it needs, when it needs one |
| `auto` | Learned without spending points |
| `stats` | `[[stat, value], ...]`, one or two. A `percent` stat's value is hundredths of a percent: `["CombatSpeed", 150]` shows as +1.5%; others show as they are: `["HPMax", 100]` is +100 |
| `skill` | `[skill id, levels]`: the skill (a key of `skills`) and how many levels it adds |
| `title` | The node's title, a key of `titles` |

Global's data has no other prerequisites: a node can be learned once a neighbour is.
