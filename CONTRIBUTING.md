# Writing a plugin

## Try it locally

1. Make a folder under `plugins/` named after your plugin's id (lowercase letters, digits, `-`).
2. In the meter, open **Settings → Plugins** and turn on **Plugin developer mode**.
3. Choose **Load plugin folder…** and pick your folder, then select **Open**.
4. After you edit your files, select **Check for updates**. The meter reads the folder again and reloads the plugin's page.

Developer-mode plugins carry an "Unreviewed plugin" badge.

## The folder

```
plugins/my-plugin/
  manifest.json   id, name, version, apiVersion, author, description, permissions, decoders, ui
  index.html      the page, shown in the plugin dock or the plugin's own window
  widget.html     a widget's page, if it has widgets (each opens it with ?name=<name>)
  *.js *.css      its scripts and styles (no inline scripts: script-src 'self')
  *.json *.png …  data and images
  README.md       for reviewers and players (not shipped)
  changes.json    What's new: each recent version's notes (not shipped; goes into the catalog)
  .unpublished    optional: checked, but kept out of the catalog (a plugin still in the works)
  .test           optional: published to the test catalog only (meter 2.0.78 on installs it by id)
```

Allowed file types: `.html .js .css .json .png .jpg .jpeg .webp .svg .gif .md .txt`. A plugin can be at most 8 MB.

`changes.json` says what each recent version added, shown to players in the meter's update prompt and in Settings → Plugins (meter 2.0.81 on). Newest first, at most 5 versions, none newer than the manifest's; English required, the other languages (`ko ja de fr es pt ru zh-Hant zh-Hans`) optional, each note at most 300 characters. It goes into the signed catalog, not the plugin's files, so a note can be added or corrected without a new version:

```json
[
  { "version": "1.1.0", "en": "A volume for its alerts.", "de": "Eine Lautstärke für die Alarme." },
  { "version": "1.0.0", "en": "First version." }
]
```

`manifest.json`:

```json
{
  "id": "my-plugin",
  "name": "My Plugin",
  "version": "1.0.0",
  "apiVersion": 2,
  "author": "Your name",
  "description": "One sentence: what it shows the player.",
  "permissions": ["storage"],
  "decoders": [],
  "ui": { "panel": { "width": 360, "height": 480 } }
}
```

## The API

Load `/_sdk/a2.js` before your own scripts. It provides `a2`. The full reference, with every field and the meter version each arrived in, is the comment at the top of [`a2.js`](https://github.com/taengu/A2Tools-DPS-Meter/blob/main/src-tauri/src/plugins/a2.js) in the meter's repository. In short, with the permission each needs:

```js
a2.ready()                            // once your handlers are set: queued events arrive then

// Events: a2.on(name, (data, { character, at }) => …)
"decoded:<name>"   // your decoder read a packet                                  (decoder:<name>)
"character"        // name, serverId, class, level, combatPower, gearScore,
                   // odyleEnergy, contentCounts, contentTimes, contentAdded,
                   // shopLimits, crafts, kinahToday, abyssPoints, …              (events:character)
                   //   …and inventory: bag and warehouse stacks (meter 2.1.7)    (+ events:inventory)
"stats"            // your stats by EStat id, and cooldownReduction               (events:stats)
"party"            // your party: [{ id, name, class }] (meter 2.1.18)            (events:party)
"ready"            // your party's Ready marks, counts only: { party, dungeon,
                   // leader, ready, others, othersReady } or null (meter 2.1.23) (events:ready)
"characterSheets"  // every character the meter has seen, with its code           (events:stats)
"loot"             // items gained or used, gathering, drops, kills               (events:loot)
"lootRoll"         // Dice Roll loot: open, rolls, passes, winner                 (events:loot-rolls)
"blackMarket"      // the Black Cloud Merchants' stock when a tab opens           (events:black-market)
"kda"              // kill, assist, death, Abyss Points, Abyss entered/left       (events:kda)
"target"           // what you selected: { entityId, player, name, class, level, gearScore,
                   //   combatPower, legion, serverId, abyssGrade, side } (events:target, meter 2.1.25 on)
"encounterBoss"    // the meter's tracked encounter boss                        (events:encounter-boss, meter 2.1.31 on)
"deathRecap"       // who killed you and what they did                            (events:death-recap)
"bossMap" "bossLive" "abyss"  // field boss timers, Abyss artifacts               (feed:boss-timers)
"fps"              // after a2.watchFps(true)                                     (fps)
"widget-message"   // what one of your widgets posted                             (widgets)
"hotkey"           // { id }: one of your manifest's "hotkeys" was pressed       (hotkeys, 2.1.10)
"language" "theme" "compact" "visible" "game" "ping" "clock" "layout"
"supplyBoards" "pairings" "abyssPairing"                                         // no permission

// Calls
await a2.storage.get("key") / set("key", value)          // your saved JSON      (storage)
a2.notify("Text")                                        // a short message      (notify)
await a2.window.show() / hide() / fit(height)            // see the dock below   (window, API 2)
await a2.characterSheets()                                                       // (events:stats)
await a2.bossTimers(serverId) / followBosses(serverId, ids) / abyssSiege(serverId)  // (feed:boss-timers)
await a2.watchFps(true) / a2.fpsAdmin()                                          // (fps)
await a2.screenshot({ x, y, width, height })             // part of your page    (screenshot)
await a2.widgets.open(name, { width, height }) / close / send / lock / locked / where / place  // (widgets)
a2.now()                                                 // Date.now() corrected to real time
```

A widget's page (`widget.html`) has `a2.widget.name`, `drag()`, `area(rect)`, `areas([rects])` and `post(data)`, and hears `widget`, `locked` and `layout`.

Use `a2.now()` (or `a2.now?.() ?? Date.now()` for older meters) for anything compared with the game server's times, and `Date.now()` for elapsed time. A link (`<a href="https://…">`) clicked in the page opens in the player's browser.

### Encounter boss state

Request `events:encounter-boss` and subscribe with `a2.on("encounterBoss", handler)` before calling `a2.ready()`. The plugin page receives the current snapshot at startup and then receives an event when the boss or a tracked value changes. A boss switch replaces the snapshot. A map load, a combat reset, a death or despawn of the tracked boss, or a switch to a different kind of target clears the snapshot with `null`. The event follows the meter's combat target. Older meters emit no event under this name.

| Field | Meaning |
| --- | --- |
| `encounterId` | Identifies this boss spawn, including when the runtime entity ID is reused |
| `entityId` | Runtime entity ID, scoped to the current game session |
| `npcCode` | NPC code of the tracked boss |
| `currentHp` | Last live HP reading, or `null` |
| `maxHp` | Confirmed maximum HP from the boss's spawn data, or `null` |
| `hpPercent` | Current HP as a percentage of confirmed maximum HP, or `null` if either is unknown or current HP exceeds that maximum |
| `staggerPercent` | Percentage of the stagger gauge depleted, from 0 to 100, or `null` |
| `staggerBroken` | Whether the stagger gauge is broken, or `null` before a gauge reading |
| `at` | Host sample time in Unix milliseconds. Opening the plugin page does not refresh this timestamp when the state is unchanged. |

Only the plugin page receives this event directly.

### Older meters

Players update at their own pace. Feature-test anything newer than your plugin's `apiVersion` needs (`a2.now?.()`, `typeof a2.characterSheets === "function"`), treat fields a meter doesn't send yet as unknown rather than zero, and say in the description when a plugin needs a recent meter.

## The plugin dock

Players see your page in the plugin dock, one window that holds every docked plugin as a tab or stacks them, unless they pop it out to a window of its own. Your page runs the same either way, in its own sandboxed frame, and needs nothing in the manifest for it:

- `a2.window.show()` and `hide()` show or hide your tab (or your own window).
- `a2.window.fit(height)` is for an alert. Docked, it opens your tab and marks it until `a2.window.fit()` puts it back, while the dock keeps its size. In its own window, the window fits the alert and hides its title bar.
- `"visible"` says whether your page is on view: docked, only while your tab is the open one (or the plugins are stacked) and the dock isn't folded. The page keeps running when it isn't, so pause costly drawing then, but keep handling events.
- `"compact"` is your panel's fold button: show only the essentials.
- `ui.panel` gives the size of your own window. Docked, the page takes the dock's size, so lay it out to fit narrow and wide windows.

Widgets are separate windows and stay up whether your page is docked, popped out or not on view.

## Look

Keep the page background transparent. The window paints the panel at the opacity the player picks. Don't set `color-scheme` on `:root` or `body` either: it makes the page opaque and the opacity slider stops working.

The window takes the colours the player picks in **Settings → Appearance → Settings colours**. Your page gets them as CSS variables (meter 2.0.76 and later):

| Variable | What it is |
|---|---|
| `--a2-accent` | the accent: selected tabs, switches, focus rings, highlights |
| `--a2-bg` | the panel's background |
| `--a2-panel` | a slightly different background, for lists and menus |

Use the accent for your interface's highlights, with a fallback for older meters, and mix it for tints:

```css
.tab.active { border-color: var(--a2-accent, #8fc2ff); }
.row:hover  { background: color-mix(in srgb, var(--a2-accent, #8fc2ff) 15%, transparent); }
```

Keep colours that mean something (ready green, low-HP red, rarity gold) as they are.

The meter also styles your page's selects, checkboxes, radio buttons, sliders and scrollbars to match the Settings window. Its rules have no specificity, so any rule of your own wins. If you style a `select` yourself, keep `appearance: none` and draw the chevron, or it falls back to the webview's grey box.

In a widget, report only what you draw with `a2.widget.areas`: the gaps between your icons, and room you keep for more, then let clicks through to the game. On older meters, fall back to one box around them with `a2.widget.area`.

## Decoders

A decoder turns one game packet (by its two-byte opcode) into numbers. It reads only what it names, and only from the player's own game data (or monsters' and bosses', see below).

```json
{ "name": "soul-gained", "opcode": "0D 90",
  "fields": [ { "type": "skip:1" }, { "name": "pet", "type": "u32" }, { "name": "amount", "type": "u32" } ] }
```

Field types: `u8 u16 u32 u64 i32 varint`, `skip:N`, and `list` (with a `count` of `u8 u16 u32 varint` and its own `fields`). Lists can nest two deep, and a decoder can read at most 32 fields. Each decoder needs the permission `decoder:<name>`. Some frames can't be read by any decoder: other players coming into view, and players' movement.

Before writing a decoder, check whether an event already gives you the data: the meter's events are parsed, tested and kept up to date when the game changes, a decoder isn't.

`"self": "<field>"` (plugin API 2) names a number field that holds an entity id: the meter passes the event on only when that entity is the player's own character. Use it to tell "I did this" without ever seeing anyone else.

With `events:character`, a plugin's events reach it half a second after they are read, stamped with the character: at login the game sends some data (the pet list) just before the record saying who is playing. `"immediate": true` on a decoder skips that wait, for records that never come at login, such as a soul picked up; it never overtakes an earlier event of the plugin that is still waiting.

### Monsters' and bosses' data

A plugin that needs it may read monsters' and bosses' casts and buffs (NPC data), for example `09 38` (a cast starts), `02 38` (a skill goes off), `2A 38` / `2C 38` (a buff added / removed), without `"self"`. These records come for every entity, players too, so the plugin must:

- keep only what its own table of NPC skill and buff ids names, and ignore the rest at once;
- never store, show or send on another player's id, casts or buffs, nor keep an entity id longer than it needs to tell which boss it is;
- read no other player's data in any other way (names, gear, damage, positions): that stays forbidden.

For accessibility plugins the boundary is what the game itself shows or plays: a boss's line, its cast bar, the buff on it and its time, a mechanic's colour or animation. Such a plugin may put that into words, sound or big text. It must not predict what the game doesn't show (a hidden timer, the next skill, who will be targeted), reveal hidden information, or act for the player.

## Plugin API versions

- `"apiVersion": 1` runs on meter 2.0.60 and later.
- `"apiVersion": 2` adds a decoder's `"self"` field and the `window` permission, and needs meter 2.0.62. Older meters say the plugin needs a newer meter rather than run it.

Everything added since works with either version: newer events simply don't arrive on older meters, and newer calls are missing there.

## Tests

Put logic worth testing in a plain script without the page (a `logic.js` the page loads, for example) and test it under `tests/<plugin>-<what>.test.mjs` with Node's test runner. CI runs them all:

```bash
node --test tests/*.test.mjs
```

## Submitting

Open a pull request. Raise the plugin's `version` in `manifest.json` and add a note to `changes.json` for anything players get. Before it's merged, review checks that:

- the permissions match what the plugin does;
- the decoders read only what the description says;
- nothing tries to leave the sandbox (other frames, the meter, the network);
- the player's data stays on their computer.

Before opening it, run the same checks as CI:

```bash
python tools/build_catalog.py
for f in $(git ls-files 'plugins/**/*.js'); do node --check "$f"; done
node --test tests/*.test.mjs
```

A plugin submitted here is published under this repository's [GPL-3.0](LICENSE) license.
