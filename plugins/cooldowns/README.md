# Cooldowns

Your skill cooldowns and buffs on bars you place anywhere over the game, the crowd control on you as a banner, and your HP and mana as thin bars.

- **Skills:** every skill of your class with a cooldown. Turn on the ones to show; with "Add skills as you use them" on, each one you use turns itself on. A dark sweep and the seconds left run over each icon while it cools down; it flashes when ready. Click a skill for its options: keep it showing when ready, a sound when ready, its name spoken when ready.
- **Buffs:** every buff you've had, and your class's own buffs from the start (those its skills put on you, `selfbuffs.js`). Show any as its own icon; a buff from one of your skills shows on that skill's icon too. Options: keep it showing (greyed, near black) while it isn't on you, a sound or its name spoken just before it ends. A buff's ranks and variants (one name, one icon) are one row. Other buffs of that name are other abnormal ids (the same kind of effect from another class's skill, an item, a place or an NPC: Protective Shield comes from Poach, Grapple, Siphon and more): each is a row of its own, which says the skill it came from, else its id (`sameNames`, `buffNote`). Any buff can be pinned: a widget of its own (`pin-<id>`, icon, seconds left, stacks), as many as the meter's 16 widgets a plugin leave after the bars, the banner and the HP bars (`pinRoom`).
- **Bars:** as many as ten, each a widget of its own with its own look and place. A skill's or buff's options name its bar ("On bar"); new ones go on the bar set for them. Each bar's look: **square icons** (the dark sweep), **round icons** (a ring that drains round the icon, the seconds in it or under it) or **timer bars** (icon, name and the seconds left on the right, over a fill that drains or fills), icon size, the way it grows, icons per line, bar length, opacity, a buff's time left (square: a green bar, or a ring round the icon that drains while the icon dims and greys), when skill icons show, seconds, the flash, and a glow while a skill is ready. Buffs show their stacks (from two). Before 0.3.0 the look was one for all: it becomes the bars' own (`migratePrefs`), one bar `bar`, or `skills` and `buffs` with the layout split, so each widget stays where it was placed.
- **Presets:** per class, which skills and buffs are on which bar, with their options. The one in use follows the changes made, and every character of the class takes it (at login, or when its class becomes known). Next preset steps through them, and so does its hotkey: the manifest declares `next-preset` (no key at first, permission `hotkeys`), which the player sets in the meter's Settings → Keybinds, under Plugins (meter 2.1.10 on; older meters ignore it and the button still works).
- **On you:** crowd control (stun, knockdown, airborne, knock back, root, fear, ...) as a banner with its icon, its name ("Stunned"), the seconds left ("1.7 seconds") and a line that drains; a widget of its own to place above your character, each kind on or off (Slowed and Blinded off at first). Your HP, mana and, if you like, flight power as thin bars with the percent, and your buffs under them as small icons: a row from the left (as before) or the right, or a column down or up, as many at once as set (12 at first).
- **Alerts:** the sound, its volume (for the spoken names too), spoken names and the voice (any of your computer's voices, Default being the first in the meter's language; or the built-in English one, Kokoro, `kokoro.js` from `tools/voices/make_voice.py`, which speaks when the computer has none, as on Linux), its type (Any, Female, Male: told by the voice's name, `voices.js`, the same file as Event Timers'), its speed and Test voice, how long before a buff ends to warn. Names that come together are queued, two at most.
- Each widget page says hello once it listens (`{ hello: true }`) and gets what it was last sent: sent straight after opening, a first message was lost on meters before 2.1.12.
- Settings are per character.

## Where the times come from

The game works cooldowns out itself, so nothing in its traffic says how long a skill's cooldown is when you use it. The plugin reads (all decoders in `manifest.json`):

| Opcode | What it is |
| --- | --- |
| `01 38` | You used a skill: its id (a variant of the skill; its cooldown group is the base, see `skills.js` `variants`). |
| `02 38` | A skill cast, yours only (`"self": "caster"`): `<caster varint> 00 <skill u32>`. Your skills come as `01 38` too, so only a passive's proc is taken from it (`skills.js` `proc`): it sends no `01 38` and no list entry. |
| `47 38` | Cooldowns: a list of (group, ms left). One entry when something changed a cooldown (0: it was reset); every group at once now and then. |
| `2A 38`, `2B 38`, `2C 38` | A buff on you added, changed, removed (`capture/abnormal.rs` in the meter has the layout). Debuffs come too: those in `controls.js` are crowd control. A stacking buff is one instance per stack; its stacks are the live ones, its limit at most. |
| `00 8D` | Your resources: `<entity> <head> <n> (<type u8> <value u32>)*`, type = EResource + 1 (HP 1, MP 2, FP 6, their maximums 8, 9, 13), in hundredths. Head 1 a change, head 3 the whole sheet at login, the only one with the maximums: they are kept per character and raised to any value above them (`capture/flight_power.rs` in the meter). |

A skill starts at the game's base time (Skill table `NeedCoolTime`, shown with ≈). Whenever a full list arrives, the time since you used a skill plus the time it has left is its real cooldown, with your cooldown reduction in it (a Sorcerer's 60 s skills ran 27.8 s). The median of the last five is kept, per character. A measurement is dropped when the skill was reset meanwhile, or was used again without `01 38` (not every use sends it: the list then shows it ready, or with more left than it should have). Skills not yet measured scale by how far the measured ones are below base.

A passive's proc with a cooldown of its own is a skill too, under the passive's id: Blood Absorption's heal at 50% HP (Gladiator, 11730008) has 60 s, from its cast. Its time is the table's (a TriggerSkill effect's third value), which cooldown reduction leaves alone (`noCdr`). Which passives are listed is `PROCS` in `build_skills.py`, each checked in a capture first.

## Data

`skills.js` and `icons/` are built by `tools/cooldowns/build_skills.py` from the game's Skill, SkillAbnormal and SkillAbnormalEffect tables and the meter's skill and buff names:

```
python tools/cooldowns/build_skills.py --tables <extractor>/Output/AION2/Content/Data/Table
python tools/cooldowns/build_self_buffs.py --tables <extractor>/Output/AION2/Content/Data/Table
```

`controls.js` comes from the same tables:

```
python tools/cooldowns/build_controls.py --tables <extractor>/Output/AION2/Content/Data/Table
```

It lists the crowd control: every DeBuff whose own `AbnormalEffectType` or one of whose effects (SkillAbnormalEffect) is a kind of `KINDS` in the script (Stun, Paralysis, Sleep, KnockdownInstant, Aerial, Move_CannotUseSkill as knock back, Frozen and Stone, the Fears, Polymorph, Hold and Bind, Silence, BlockActive and Blockade as sealed, Taunt, ReverseMove as confused, Snare and Slow, Blind); the first kind wins where several apply, and the tables' damage-over-time placeholder icon gives way to the kind's own. Also each buff's stack limit (`AbnormalOverlapCount`), and the icons as data: URLs.

`selfbuffs.js` (the second, after `skills.js`) lists the buffs each class's skills put on yourself: a class skill's effects (Skill `SkillEffectTimeDataList`) aimed at yourself or at friends (SkillEffectFilter `Self`, or friendly), whose SkillEffect rows apply an abnormal (`Abnormal`, `Abnormal_True`: the third value), kept to the buffs `skills.js` has; a passive's own skills count too.

## Not yet

Party members' cooldowns, debuffs on your target, the boss's casts and presets you can share: the decoders only read your own character for now.
