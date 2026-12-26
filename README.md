# A2 Tools plugins

Reviewed plugins for the [A2 Tools DPS Meter](https://a2tools.app), the damage meter for AION 2. Plugins add features beside the meter, each in a window of its own or a tab of the plugin dock, and some as small widgets you place over the game.

| Plugin | What it does |
|---|---|
| [Roster / Content Overview](plugins/alt-roster) | Every character you play in one window: combat power, gear score, Odyle energy (with what's held in the bag and warehouse), Shugo Festival and Invasion keys, Abyss time, and what each has left of the limited content, with the week's crafts, shop limits and Abyss Points, and each character's code for sites such as aion2lab.dev. |
| [Shugo's Ledger](plugins/pet-souls) | Pets, Kinah, drops and skins: souls each pet still needs and where they drop, the time to the daily 1,000,000 Kinah, your drop rates beside the game's chances, gathering upgrades, and your Closet against every skin in the game. |
| [Event Timers](plugins/event-timers) | Countdowns to events and bosses in your server's time, with alerts before the ones you pick, and any timer pinned as an icon over the game. |
| [Cooldowns](plugins/cooldowns) | Your skill cooldowns and buffs as icons you place anywhere over the game, with a sound or the skill's name spoken when one is ready. |
| [PvP Tracker](plugins/death-recap) | Your kills, deaths and assists against players, with kill sounds, the Abyss Points you earn against the week's cap, and after a player kills you, who they were and what they did to you. |
| [Dice Rolls](plugins/dice-rolls) | Dice Roll loot as it happens: the item, every player's roll with yours marked, the time left and who won, on a card on screen and in a history. |
| [Mantra Watch](plugins/mantra-watch) | For Chanters: your mantras on or off, how many party members they reach, an alert the moment one drops in a fight, and each fight's uptime. |
| [Heal Alert](plugins/heal-alert) | For Clerics: a sound and a red banner the moment a party member's HP drops under 60% (or the level you pick), with each member's HP as a bar. |
| [Daily Checklist](plugins/checklist) | Your dailies, weeklies and one-time goals, ticked per character and cleared at reset, with a reminder before reset. |
| [Ping](plugins/ping) | Your ping to the game server in a widget you can drag anywhere, coloured by how good it is, the game's FPS if you want it, and a chart of the last day. |

## Install a plugin

1. Update the meter to the latest version. A plugin that needs a newer meter says so instead of running.
2. Open **Settings → Plugins**.
3. Under **Available**, choose **Install**. The meter lists what the plugin will be able to do before you agree.
4. Choose **Open** to show it. Plugins update by themselves; **Check for updates** fetches newer versions at once, and the update prompt shows what changed.

### The plugin dock

Plugins open together in the plugin dock, one window with a tab for each, or all of them stacked. Drag the tabs to reorder them, and fold the dock to its tab strip when you only need the tabs. To give a plugin a window of its own, pop it out with its tab's button or in **Settings → Plugins**, and dock it back the same way. A plugin's widgets stay on screen wherever its page is.

## How plugins are checked

Every plugin here is reviewed before it's published, and the meter installs nothing else:

1. A plugin lives in its own folder under `plugins/`, and every change arrives as a pull request.
2. **Check plugins** runs on each pull request. It checks the manifest, the permissions, the decoders and the file types (`tools/build_catalog.py`), that every script parses, and runs the plugins' tests.
3. After review, the change is merged. **Publish plugins** then:
   - builds the catalog, `index.json`, which lists every plugin's version and permissions and the SHA-256 of each of its files and of its one-download pack;
   - signs it with an Ed25519 key that only this workflow holds;
   - uploads the catalog and the files to `cdn.a2tools.app/plugins/`.
4. The meter installs only from a catalog whose signature matches the public key built into it, and only files whose hashes match that catalog. A plugin from anywhere else won't install.

A published version never changes. To change a plugin, raise its `version`: the workflow refuses changed files under a version that's already out.

### Verify the catalog yourself

The catalog's public key (Ed25519, hex) is:

```
d71e888cd5530b57254a4f87bf8f1861d8ddd8f7ddf45ecdba0771bb8f7d54ae
```

With OpenSSL 3:

```bash
curl -sO https://cdn.a2tools.app/plugins/index.json
curl -sO https://cdn.a2tools.app/plugins/index.json.sig
printf '302a300506032b6570032100%s' d71e888cd5530b57254a4f87bf8f1861d8ddd8f7ddf45ecdba0771bb8f7d54ae | xxd -r -p > pub.der
openssl pkey -pubin -inform DER -in pub.der -out pub.pem
xxd -r -p index.json.sig > index.sig
openssl pkeyutl -verify -pubin -inkey pub.pem -rawin -in index.json -sigfile index.sig
```

It prints `Signature Verified Successfully`. Each file's SHA-256 in `index.json` then matches the file at `cdn.a2tools.app/plugins/<id>/<version>/<file>`.

## What a plugin can and can't do

A plugin runs in a sandboxed frame with no network, no access to the meter, and no access to other plugins. It gets only what its manifest asks for, and the player sees those permissions in plain words before installing:

| Permission | What it allows |
|---|---|
| `storage` | Save its own data on this computer (per plugin, up to 1 MB per key) |
| `notify` | Show short messages in its window |
| `window` | Show and hide its own window, without taking focus from the game |
| `widgets` | Show small windows of its own, which the player can move anywhere and lock in place |
| `events:character` | See the player's own character: name, server, class, level, combat power, gear score, Odyle energy and content counts |
| `events:stats` | See the player's own character's stats and Genus, and the character code |
| `events:inventory` | See the items in the player's own bag and personal warehouse |
| `events:party` | See the player's party members' names and classes (names only to reviewed plugins) |
| `events:ready` | See how many of the player's party have marked Ready, not who |
| `events:loot` | See the player's own loot: items picked up or received, and what they gather |
| `events:loot-rolls` | See Dice Roll loot: the item, who rolled what, and who won it |
| `events:black-market` | See the Black Cloud Merchants' stock when the player opens their shop |
| `events:kda` | Count the player's kills, assists and deaths against players, naming the players they kill or help kill |
| `events:encounter-boss` | See the meter's tracked encounter boss, including its HP and stagger gauge (meter 2.1.31 on) |
| `events:target` | See whom the player has targeted: a player's name, class, level, gear score and combat power (meter 2.1.25 on) |
| `events:death-recap` | After a player kills the player: who they were and the damage they did |
| `feed:boss-timers` | Read the field boss timers and Abyss siege state players share through a2tools.app |
| `fps` | Show the game's frame rate (on Windows, the meter asks to run as administrator for it) |
| `screenshot` | Take screenshots of its own window, to the clipboard and the player's screenshot folder |
| `hotkeys` | Hear the global hotkeys its manifest declares, once the player sets keys for them in Settings → Keybinds (meter 2.1.10); it is told only of those |
| `decoder:<name>` | Receive the numbers its own named decoder reads from the game data |

Decoders read numbers only, never text, so no name can be read from game data, and no decoder may read other players coming into view or anyone's movement. A decoder can also ask the meter to pass an event on only when a given entity is the player's own character: the plugin then never sees anyone else's id.

## Write a plugin

See [CONTRIBUTING.md](CONTRIBUTING.md): how to try one locally in the meter's developer mode, the manifest, the API, decoders, tests, and how to submit.

## Problems

Report a problem with a plugin in this repository's issues, and a problem with the meter in [A2Tools-DPS-Meter](https://github.com/taengu/A2Tools-DPS-Meter/issues).

## License

[GPL-3.0](LICENSE), like the meter. The data the plugins ship (pets, souls, skins, drops, schedules, skills) is read from AION 2's own game files; see each plugin's README and `tools/` for how it is built.
