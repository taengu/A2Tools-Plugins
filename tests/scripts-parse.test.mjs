// Every plugin's scripts parse. A page loads them as plain scripts: one that
// doesn't parse loads nothing, and the plugin shows its empty page. Event
// Timers 0.9.7 had a line break inside a string, and its tests (which load
// only some of its files) passed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const root = new URL("../plugins/", import.meta.url);
const scripts = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (name.endsWith(".js")) scripts.push(path);
  }
};
walk(root.pathname.replace(/^\/([A-Za-z]:)/, "$1"));

test("every plugin script parses", () => {
  assert.ok(scripts.length > 10, `found ${scripts.length} scripts`);
  const bad = [];
  for (const file of scripts) {
    try {
      new vm.Script(readFileSync(file, "utf8"), { filename: file });
    } catch (e) {
      bad.push(`${file}: ${e.message}`);
    }
  }
  assert.deepEqual(bad, []);
});
