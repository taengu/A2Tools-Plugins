# Daily Duty

Every Daily Duty offer's rewards at a glance. In game each offer has to be opened on its own to see what it gives; the board the game sends holds them all, so this lists them together.

- **Offers:** each offer on today's board in the game's order, with its name, whether it's open, taken, ready to hand in or handed in, and the rewards rolled for it with each one's chance (one sure reward, then 50%, 33%, 25% and 10%). The Abyss Points and Kina every offer gives on top are shown once.
- **Rewards added up:** for all offers, the ones taken or the ones still open: how much of each reward is sure and how much it could come to (hover for the average). Click a reward to see only the offers that give it.
- **Each character:** the last board of every character is kept, so it shows before the game sends it again; pick another character at the top. After the daily reset the old board is marked until Duty is opened again.

It updates whenever the game sends the board: logging in, changing channel or server, and handing an offer in (opening Duty in game doesn't send it again). Taking or giving up an offer updates it at once.

## Data

The board is read by the plugin's own decoders (`duty-board`, `1C 8D`; `duty-taken`, `20 8D`; `duty-given-up`, `0D 8D`), numbers only: each offer's quest id, state and rewards (item id, amount, chance), and the next reset. Their layout is in `logic.js`.

Quest and item names, grades and each quest's fixed rewards come from the game's own tables, in the eight languages of the Global client and Traditional Chinese from the Taiwan client (Simplified converted from it). Rebuild them with:

```
python tools/daily-duty/build_data.py --tables <Global Table folder> --tw-tables <Taiwan Table folder>
```

Needs A2Tools DPS Meter 2.0.62 or newer.
