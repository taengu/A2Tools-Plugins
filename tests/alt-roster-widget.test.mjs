import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../plugins/alt-roster/widget.js", import.meta.url), "utf8");
const hints = {
  hint: "Click to dismiss · drag to move",
  lockedHint: "Unlock widgets to dismiss or move",
};

function alertWidget(name) {
  const hint = {};
  const elements = {
    ".hint": hint,
    ".alert": { classList: { add() {} } },
    ".title": {},
    ".lines": { replaceChildren() {} },
  };
  const events = new Map();
  const mouse = new Map();
  const actions = [];
  vm.runInNewContext(source, {
    document: {
      querySelector: (selector) => elements[selector],
      addEventListener: (type, handler) => mouse.set(type, handler),
      body: { classList: { toggle() {} } },
    },
    a2: {
      on: (type, handler) => events.set(type, handler),
      ready() {},
      widget: {
        name,
        async post(message) { if (message.dismiss) actions.push("dismiss"); },
        async drag() { actions.push("drag"); },
      },
    },
  });
  return { hint, events, mouse, actions };
}

for (const name of ["alert", "cubes"]) {
  test(`${name} updates its hint immediately on lock and layout changes`, () => {
    const { hint, events } = alertWidget(name);
    events.get("locked")(true);
    events.get("widget")(hints);
    assert.equal(hint.textContent, hints.lockedHint);
    events.get("locked")(false);
    assert.equal(hint.textContent, hints.hint);
    events.get("locked")(true);
    assert.equal(hint.textContent, hints.lockedHint);
    events.get("layout")({ editing: true });
    assert.equal(hint.textContent, hints.hint);
    events.get("layout")({ editing: false });
    assert.equal(hint.textContent, hints.lockedHint);
  });
}

test("an unlocked alert still dismisses on one click and stays open on drag", () => {
  const { mouse, actions } = alertWidget("alert");
  const start = { button: 0, buttons: 1, screenX: 0, screenY: 0, preventDefault() {} };
  mouse.get("mousedown")(start);
  mouse.get("mouseup")(start);
  assert.deepEqual(actions, ["dismiss"]);
  mouse.get("mousedown")(start);
  mouse.get("mousemove")({ ...start, screenX: 4 });
  mouse.get("mouseup")(start);
  assert.deepEqual(actions, ["dismiss", "drag"]);
});
