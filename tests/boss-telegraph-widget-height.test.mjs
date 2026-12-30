import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = name => readFileSync(new URL("../plugins/boss-telegraph/" + name, import.meta.url), "utf8");

function widget(search) {
  const handlers = new Map();
  const heights = [];
  const edges = [];
  let now = 100_000;
  const stack = { children: [], addEventListener() {} };
  let renders = 0;
  vm.runInNewContext(source("widget.js"), {
    URLSearchParams, location: { search }, Date: { now: () => now },
    window: { addEventListener() {} },
    document: { querySelector: () => stack, addEventListener() {} },
    setTimeout: () => 1, clearTimeout() {},
    CalloutView: { create: () => ({ render: () => { renders++; }, preferredHeight: () => 421 }) },
    a2: {
      on: (name, handler) => handlers.set(name, handler),
      widget: { post: async ({ contentHeight, edge }) => {
        if (contentHeight !== undefined) heights.push(contentHeight);
        if (edge) edges.push(now);
      } },
      ready() {},
    },
  });
  return { heights, edges, handlers, advance: (ms) => { now += ms; }, now: () => now, renders: () => renders };
}

test("temporary previews render without reporting live height", () => {
  const h = widget("?preview=1");
  h.handlers.get("widget-preview-start")({ at: h.now() });
  h.handlers.get("widget")({ test: { kind: "phase", text: "Wrap this preview", countdown: 3000 } });
  assert.ok(h.renders() > 1);
  assert.deepEqual(h.heights, []);
});

test("the live widget resumes height reporting after an inline preview", () => {
  const h = widget("");
  const receive = h.handlers.get("widget");
  assert.deepEqual(h.heights, [421]);
  receive({ inlinePreview: true });
  assert.deepEqual(h.heights, [421]);
  receive({ items: [] });
  assert.deepEqual(h.heights, [421, 421]);
});

test("height is measured before applying the renderer's viewport fit", () => {
  let font = "30px";
  const stack = {
    closest: () => ({}),
    get offsetHeight() { return font ? 240 : 420; },
    style: {
      getPropertyValue: () => font,
      removeProperty: () => { font = ""; },
      setProperty: (_, value) => { font = value; },
    },
  };
  const cards = vm.runInNewContext(source("widget-render.js") + "\nCalloutView.create(stack)", { stack });
  assert.equal(cards.preferredHeight(), 421);
  assert.equal(font, "30px");
});

test("a live widget render reports the elapsed edge once before replacing its timer", () => {
  const h = widget("");
  const receive = h.handlers.get("widget");
  const end = h.now() + 3000;
  receive({ items: [{ kind: "phase", text: "Stop attacking", end, until: end }] });
  h.advance(3000);
  receive({ items: [] });
  receive({ items: [] });
  assert.deepEqual(h.edges, [end]);
});

test("a temporary preview render never posts a countdown edge", () => {
  const h = widget("?preview=1");
  const receive = h.handlers.get("widget");
  h.handlers.get("widget-preview-start")({ at: h.now() });
  receive({ test: { kind: "phase", text: "Stop attacking", countdown: 3000 } });
  h.advance(3000);
  receive({});
  assert.deepEqual(h.edges, []);
});
