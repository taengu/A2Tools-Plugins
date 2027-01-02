import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../plugins/heal-alert/plugin.js", import.meta.url), "utf8");
const pins = source.slice(source.indexOf("const PIN ="), source.indexOf('a2.on("layout"'));

function setup() {
  const sent = [], timers = [];
  let finish, opens = 0, closes = 0;
  const ctx = vm.createContext({
    prefs: { pin: "low", line: 60 }, names: new Map(),
    setTimeout: (fn) => timers.push(fn),
    a2: { widgets: {
      open: () => ++opens === 1 ? new Promise((resolve) => { finish = resolve; }) : Promise.resolve(),
      send: async (_, data) => sent.push(data),
      close: async () => { closes++; },
    } },
  });
  vm.runInContext(pins, ctx);
  return { sent, warm: ctx.warmPin, update: ctx.updatePin, finish: () => finish(),
    expire: () => timers.forEach((fn) => fn()), closes: () => closes };
}

test("late pin warm-up cannot hide the first live warning, even if HP stays unchanged", async () => {
  const pin = setup();
  const warming = pin.warm();
  const low = [{ id: 7, hp: 25, pct: 25 }];
  await pin.update(low, low);
  pin.finish();
  await warming;
  await pin.update(low, low);
  pin.expire();
  assert.equal(pin.sent.at(-1).alerting, true);
  assert.equal(pin.sent.at(-1).rows[0].pct, 25);
  assert.equal(pin.closes(), 0);
});

test("an idle pin still warms unseen and closes", async () => {
  const pin = setup();
  const warming = pin.warm();
  pin.finish();
  await warming;
  assert.equal(pin.sent.at(-1).hidden, true);
  pin.expire();
  assert.equal(pin.closes(), 1);
});
