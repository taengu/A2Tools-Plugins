import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// tools/daevanion/daevanion.js, the Daevanion boards for a planner plugin
// (#79), regenerated after patches by build_daevanion.py: what a planner
// relies on stays true.
const context = vm.createContext({ window: {} });
vm.runInContext(readFileSync(new URL("../tools/daevanion/daevanion.js", import.meta.url), "utf8"), context);
const D = context.window.DAEVANION;
const LANGS = ["en", "ko", "ja", "de", "fr", "es", "pt", "ru", "zh-Hant", "zh-Hans"];

test("nine classes with seven boards each, in the game's order", () => {
  const byClass = {};
  for (const b of D.boards) (byClass[b.class] ||= []).push(b.order);
  assert.deepEqual(Object.keys(byClass).sort(),
    ["Assassin", "Chanter", "Cleric", "Elementalist", "Fighter", "Gladiator", "Ranger", "Sorcerer", "Templar"]);
  for (const orders of Object.values(byClass)) assert.deepEqual(orders.sort(), [1, 2, 3, 4, 5, 6, 7]);
  for (const b of D.boards) assert.ok(D.pools[b.pool], `board ${b.id}: pool ${b.pool}`);
});

test("each board has one Start and every node is reachable from it", () => {
  const [rows, cols] = D.grid;
  for (const b of D.boards) {
    const starts = b.nodes.filter((n) => n.t === "Start");
    assert.equal(starts.length, 1, `board ${b.id}`);
    const at = new Set(b.nodes.map((n) => `${n.r},${n.c}`));
    assert.equal(at.size, b.nodes.length, `board ${b.id}: one node per cell`);
    for (const n of b.nodes) assert.ok(n.r >= 1 && n.r <= rows && n.c >= 1 && n.c <= cols, `node ${n.id}`);
    const seen = new Set([`${starts[0].r},${starts[0].c}`]);
    const todo = [[starts[0].r, starts[0].c]];
    while (todo.length) {
      const [r, c] = todo.pop();
      for (const [nr, nc] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) {
        const k = `${nr},${nc}`;
        if (at.has(k) && !seen.has(k)) { seen.add(k); todo.push([nr, nc]); }
      }
    }
    assert.equal(seen.size, at.size, `board ${b.id}: ${at.size - seen.size} unreachable`);
  }
});

test("every node's effect is known and named in all ten languages", () => {
  for (const b of D.boards) {
    for (const lang of LANGS) assert.ok(b.name[lang], `board ${b.id} ${lang}`);
    for (const n of b.nodes) {
      if (n.t === "Start") continue;
      assert.ok(D.grades.includes(n.g), `node ${n.id} grade`);
      assert.ok(n.cost > 0, `node ${n.id} cost`);
      if (n.t === "Stat") {
        assert.ok(n.stats.length >= 1 && n.stats.every(([s, v]) => D.stats[s] && Number.isInteger(v) && v > 0), `node ${n.id}`);
      } else {
        assert.equal(n.t, "SkillLevel");
        assert.ok(D.skills[n.skill[0]] && n.skill[1] > 0, `node ${n.id}`);
      }
    }
  }
  for (const group of [D.stats, D.skills, D.pools]) {
    for (const [k, v] of Object.entries(group)) for (const lang of LANGS) assert.ok(v.name[lang], `${k} ${lang}`);
  }
});

test("percent stats are hundredths of a percent, as the game shows them", () => {
  assert.equal(D.stats.CombatSpeed.percent, true);
  assert.equal(D.stats.HPMax.percent, false);
  const nezekan = D.boards.find((b) => b.class === "Gladiator" && b.order === 1);
  assert.equal(nezekan.name.en, "Nezekan");
  assert.equal(D.pools[nezekan.pool].max, 840);
});
