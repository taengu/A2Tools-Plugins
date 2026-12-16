import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const ctx = vm.createContext({ TextEncoder, setTimeout, clearTimeout });
for (const file of ["logic", "progress-logic", "progress-store", "i18n"]) {
  vm.runInContext(readFileSync(new URL("../plugins/alt-roster/" + file + ".js", import.meta.url), "utf8"), ctx);
}
const L = ctx.RosterProgressLogic;
const A = "Mira@101", B = "Mira@102", C = "Neri@101";
const T = Date.UTC(2026, 11, 14, 8), D = L.DAY;
const event = (value, at = T, key = A) => ({ key, at, values: Array.isArray(value) ? value : [value] });
const add = (data, ...args) => L.observe(data, event(...args));
const copy = x => JSON.parse(JSON.stringify(x));
const profile = (combatPower, gearScore, level) => ({ serverId: 101, combatPower, gearScore, level });
const turn = () => new Promise(resolve => setImmediate(resolve));

function harness(raw = null) {
  const h = { raw, writes: [], at: T };
  h.storage = {
    async get(k) { assert.equal(k, "rosterProgress"); return copy(h.raw); },
    async set(k, v) { assert.equal(k, "rosterProgress"); h.writes.push(v); h.raw = v; },
  };
  h.create = () => ctx.RosterProgressStore.create(h.storage, () => h.at, () => {});
  h.store = h.create();
  return h;
}

test("01 startup hello is a baseline, only post-start changes qualify", () => {
  const events = [], s = L.source(e => events.push(e));
  s.character(A, profile(960), T);
  s.game(false);
  s.game(true);
  s.character(A, { ...profile(960), kinahToday: 500 }, T);
  assert.equal(events.length, 0);
  s.character(A, profile(1000), T);
  assert.deepEqual(copy(events[0].values), [1000, null, null]);
  s.game(false);
  s.game(true);
  s.character(A, profile(1100), T + D);
  assert.equal(events.length, 1);
});

test("02 invalid profiles, identities and values", () => {
  const s = L.source(() => assert.fail());
  s.game(true);
  s.character(A, null, T);
  for (const key of [" @101", "Mira@", "Mira@0", "Mira"]) {
    s.character(key, profile(1), T);
    s.character(key, profile(2), T);
  }
  const data = L.empty();
  for (const n of [0, -1, null, NaN, Infinity, 1.5, 2 ** 53, "2"]) add(data, [n, n, n]);
  assert.equal(data.records.length, 0);
  assert.equal(L.goal(data, A, 0, 0, T), "invalid");
});

test("03 partial values retain individual times and accept a decrease", () => {
  const data = L.empty();
  add(data, [1000, 200, 40]);
  for (let i = 0; i < 2; i++) assert.equal(add(data, [1000, 200, 40]), undefined);
  const later = T + 3600000;
  add(data, [980, null, 41], later);
  assert.deepEqual(copy(data.records[0].days), [[L.day(T), [980, later], [200, T], [41, later]]]);
});

test("04 exact reset, independently supplied equal observations vs repeated broadcasts", () => {
  const data = L.empty(), reset = Date.UTC(2026, 11, 15, 7);
  add(data, 1000, reset - 1);
  add(data, 1000, reset);
  assert.equal(L.comparisons(data.records[0], 0)[0].delta, 0);
  const reports = [], src = L.source(e => reports.push(e));
  src.game(true);
  src.character(A, profile(900, 200), T);
  src.character(A, profile(1000, 200), reset - 1);
  src.character(A, profile(1000, null), reset);
  src.character(A, { ...profile(1000, 200), contentCounts: { 1: 2 } }, reset + 1);
  assert.deepEqual(copy(reports.map(e => e.values)), [[1000, null, null]]);
});

test("05 switches and renames stay separate", () => {
  const data = L.empty();
  for (const [key, value] of [[A, 1000], [B, 1500], [A, 1010], [C, 1030]]) add(data, value, T, key);
  assert.deepEqual(copy(data.records.map(r => [r.key, L.latest(r, 0)[0]])), [[A, 1010], [B, 1500], [C, 1030]]);
});

test("06 exact day/week/month baselines take precedence", () => {
  const data = L.empty();
  for (const [n, v] of [[30, 900], [7, 1050], [1, 1190], [0, 1200]]) add(data, v, T - n * D);
  const r = data.records[0], deltas = () => copy(L.comparisons(r, 0).map(x => x.delta));
  assert.deepEqual(deltas(), [10, 150, 300]);
});

test("day 9 uses day 1 for both day 8 and day 2 without filling gaps", () => {
  const data = L.empty();
  add(data, 900, T);
  add(data, 1200, T + 8 * D);
  const before = copy(data);
  const [daily, weekly, monthly] = L.comparisons(data.records[0], 0);
  assert.deepEqual([daily.start, weekly.start], [L.day(T) + 7 * D, L.day(T) + D]);
  assert.deepEqual([daily.delta, weekly.delta, monthly.delta], [300, 300, null]);
  assert.deepEqual(copy(data), before);
});

test("each metric uses its own latest observation and skips unrelated rows", () => {
  const data = L.empty();
  add(data, [900, 100, null], T - 12 * D);
  add(data, [950, null, null], T - 9 * D);
  add(data, [null, 120, null], T - 8 * D);
  add(data, [null, null, 41], T - 7 * D);
  add(data, [980, null, 42], T - 2 * D);
  add(data, [null, 150, null], T - D);
  add(data, [1000, null, null], T);
  const deltas = i => copy(L.comparisons(data.records[0], i).map(x => x.delta));
  assert.deepEqual(deltas(0), [20, 50, null]);
  assert.deepEqual(deltas(1), [30, 30, null]);
  assert.deepEqual(deltas(2), [1, null, null]);
});

test("a missing baseline never borrows a later observation", () => {
  const data = L.empty();
  add(data, 900, T - 6 * D);
  add(data, 1000, T);
  assert.deepEqual(copy(L.comparisons(data.records[0], 0).map(x => x.delta)), [100, null, null]);
});

test("07 previous month clamps at February 28 or 29", () => {
  for (const year of [2024, 2025]) {
    const data = L.empty();
    add(data, 1000, Date.UTC(year, 1, year === 2024 ? 29 : 28, 7));
    add(data, 999, Date.UTC(year, 2, 31, 7));
    assert.equal(L.comparisons(data.records[0], 0)[2].delta, -1);
  }
});

test("previous month uses the last retained value before a clamped boundary", () => {
  const data = L.empty();
  add(data, 900, Date.UTC(2024, 1, 27, 12));
  add(data, 950, Date.UTC(2024, 2, 1, 7));
  add(data, 1000, Date.UTC(2024, 2, 31, 7));
  const monthly = L.comparisons(data.records[0], 0)[2];
  assert.equal(monthly.start, Date.UTC(2024, 1, 29, 7));
  assert.equal(monthly.delta, 100);
});

test("the oldest retained baseline stops qualifying when it expires", () => {
  const data = L.empty();
  add(data, 900, T - 89 * D);
  add(data, 1000, T);
  const deltas = () => copy(L.comparisons(data.records[0], 0).map(x => x.delta));
  assert.deepEqual(deltas(), [100, 100, 100]);
  assert.equal(L.expire(data, T + D), true);
  assert.deepEqual(deltas(), [null, null, null]);
});

test("08 timer cannot refresh a stale value or fabricate GS", async () => {
  const raw = L.empty();
  add(raw, 1000);
  const h = harness(raw);
  await h.store.load();
  h.at += D;
  h.store.tick();
  const r = h.store.state.data.records[0];
  assert.equal(r.days.length, 1);
  assert.equal(L.latest(r, 0)[1], T);
  assert.equal(L.latest(r, 1), null);
  assert.equal(h.store.state.dirty, false);
});

test("09 bounded delayed startup, out of order, rollback, expiry", async () => {
  const h = harness(), s = h.store;
  const loading = s.load();
  for (let i = 1; i <= 65; i++) s.observe(event(i, T - 65 + i));
  await loading;
  assert.equal(s.state.warning, "gap");
  s.observe(event(3, T - 1));
  assert.equal(s.state.warning, "clock");
  h.at--;
  s.tick();
  assert.equal(s.state.warning, "clock");
  assert.deepEqual(copy(L.latest(s.state.data.records[0], 0)), [65, T]);
  h.at = T + 90 * D;
  s.tick();
  assert.equal(s.state.data.records.length, 0);
  await s.flush();
});

test("10 first crossing survives oscillation and reload, met and unknown targets", () => {
  const data = L.empty();
  add(data, 980);
  L.goal(data, A, 0, 1000, T);
  [1000, 970, 1010].forEach((n, i) => add(data, n, T + 1 + i));
  const restored = copy(data);
  L.goal(restored, A, 0, 1000, T + 4);
  add(restored, 970, T + 5);
  add(restored, 1010, T + 6);
  assert.deepEqual(restored.records[0].milestones, [[0, 1000, T, T + 1]]);
  assert.equal(L.latest(restored.records[0], 0)[0], 1010);
  L.goal(restored, A, 1, 200, T + 7);
  add(restored, [null, 201], T + 8);
  assert.equal(restored.records[0].milestones.length, 1);
});

test("11 erase serializes behind a delayed save, preserves B and optional thresholds", async () => {
  const h = harness(), s = h.store;
  await s.load();
  s.observe(event(5));
  s.goal(A, 0, 6);
  s.observe(event(6));
  s.observe(event(8, T, B));
  const set = h.storage.set;
  let release;
  h.storage.set = (k, v) => new Promise(resolve => { release = () => resolve(set(k, v)); });
  const first = s.flush();
  h.storage.set = set;
  s.clear(A, false);
  s.observe(event(7));
  assert.ok(s.state.clearing);
  release();
  await first;
  await turn();
  assert.equal(h.writes.length, 2);
  const reload = h.create();
  await reload.load();
  const [a, b] = reload.state.data.records;
  assert.deepEqual(a.days, []);
  assert.deepEqual(a.milestones, []);
  assert.equal(a.goals[0].target, 6);
  assert.equal(a.goals[0].crossed, null);
  assert.equal(b.days[0][1][0], 8);
  reload.clear(null, true);
  await turn();
  assert.equal(h.raw.records.length, 0);
});

test("12 removal suppresses queued data and startup replay, later changes start clean", async () => {
  const raw = L.empty();
  add(raw, 3);
  L.goal(raw, A, 0, 4, T);
  const h = harness(raw), s = h.store;
  s.observe(event(4));
  await s.load([A]);
  await turn();
  assert.equal(s.state.data.records.length, 0);
  const src = L.source(s.observe);
  src.game(true);
  src.character(A, profile(4), T);
  src.character(A, profile(4), T);
  assert.equal(s.state.data.records.length, 0);
  src.character(A, profile(5), T);
  assert.equal(s.state.data.records[0].goals[0], null);
  await s.flush();
});

test("13 maximum UTF-8 capacity, 91st day, 49th character, 13th milestone, burst", async () => {
  const data = L.empty(), max = Number.MAX_SAFE_INTEGER;
  for (let n = 0; n < 48; n++) {
    const key = "龍".repeat(120) + n + "@101";
    for (let j = 90; j >= 0; j--) add(data, [max, max, max], T - j * D, key);
    for (let j = 0; j < 13; j++) {
      add(data, max - 1, T + j, key);
      L.goal(data, key, 0, max, T + j);
      add(data, max, T + j, key);
    }
    for (const i of [1, 2]) L.goal(data, key, i, max, T + 12);
    const r = data.records[n];
    assert.equal(r.days.length, 90);
    assert.equal(r.days[0][0], L.day(T) - 89 * D);
    assert.equal(r.milestones.length, 12);
    assert.equal(r.milestones[0][3], T + 1);
  }
  assert.equal(add(data, 10), "capacity");
  assert.equal(L.validate(data), null);
  assert.equal(L.bytes(data), Buffer.byteLength(JSON.stringify(data)));
  assert.ok(L.bytes(data) <= L.LIMIT);
  const h = harness(data), s = h.store;
  h.at += 2000;
  await s.load();
  for (let i = 1; i <= 1000; i++) s.observe(event(i, T + 12 + i, data.records[0].key));
  await s.flush();
  assert.equal(h.writes.length, 1);
  s.state.data.records[0].key = "龍".repeat(270000);
  s.pause();
  assert.equal(s.state.error, "size");
  assert.equal(h.writes.length, 1);
  assert.equal(L.validate(s.state.data), "size");
});

test("14 read faults, invalid tuples, future schema, quota rejection and latest retry", async () => {
  const bad = L.empty();
  add(bad, 2);
  bad.records[0].days[0][1][1] += D;
  for (const [value, code] of [[bad, "corrupt"], [{version: 2}, "schema"], [undefined, "unreadable"]]) {
    const h = harness(value);
    if (value === undefined) h.storage.get = async () => { throw Error(); };
    await h.store.load();
    assert.equal(h.store.state.error, code);
    h.store.observe(event(4));
    await h.store.flush();
    assert.equal(h.writes.length, 0);
    h.storage.get = async () => null;
    await h.store.retry();
    await h.store.flush();
    assert.equal(h.raw.records.length, 1);
  }
  const h = harness(), s = h.store;
  await s.load();
  s.observe(event(5));
  const set = h.storage.set;
  h.storage.set = async () => { throw Error("quota"); };
  s.clear(A, true);
  s.pause();
  await turn();
  assert.ok(s.state.dirty && s.state.clearing);
  assert.equal(s.state.error, "failed");
  h.storage.set = set;
  await s.retry();
  assert.deepEqual(copy(h.raw), { version: 1, paused: true, records: [] });
  assert.ok(!s.state.dirty && !s.state.clearing);
});

test("all ten dictionaries provide the same nonempty Progress labels", () => {
  const locales = Object.keys(ctx.ROSTER_UI);
  assert.deepEqual(locales.sort(), ["de", "en", "es", "fr", "ja", "ko", "pt", "ru", "zh-Hans", "zh-Hant"]);
  assert.deepEqual(Intl.NumberFormat.supportedLocalesOf(locales), locales);
  assert.deepEqual(Intl.DateTimeFormat.supportedLocalesOf(locales), locales);
  const html = readFileSync(new URL("../plugins/alt-roster/index.html", import.meta.url), "utf8");
  const words = Array.from(html.matchAll(/data-word="([^"]+)"/g), match => match[1]);
  for (const locale of locales) {
    const t = ctx.ROSTER_UI[locale];
    assert.deepEqual(Object.keys(t.progress), Object.keys(ctx.ROSTER_UI.en.progress));
    assert.ok(Object.values(t.progress).every(label => typeof label === "string" && label.trim()));
    assert.ok([...words.map(word => t.progress[word]), t.sort.cp, t.sort.gs].every(Boolean));
    const number = new Intl.NumberFormat(locale);
    const delta = new Intl.NumberFormat(locale, { signDisplay: "exceptZero" });
    const parts = (value, type) => delta.formatToParts(value).some(part => part.type === type);
    assert.equal(delta.format(0), number.format(0));
    assert.ok(parts(1234, "plusSign"));
    assert.ok(parts(-1234, "minusSign"));
    const utc = new Intl.DateTimeFormat(locale, { timeZone: "UTC" });
    assert.equal(utc.format(T), new Date(T).toLocaleDateString(locale, { timeZone: "UTC" }));
  }
});

test("startup removal also drops queued changes when the persisted record was already erased", async () => {
  const h = harness();
  h.store.observe(event(99));
  await h.store.load([A]);
  assert.equal(h.store.state.data.records.length, 0);
  assert.equal(h.store.state.dirty, false);
});

test("pause and pending reads never backfill ignored changes", async () => {
  const raw = L.empty();
  raw.paused = true;
  const h = harness(raw);
  const src = L.source(h.store.observe);
  src.game(true);
  src.character(A, profile(900), T);
  src.character(A, profile(999), T);
  await h.store.load();
  h.store.pause();
  src.character(A, profile(999), T + 1);
  assert.equal(h.store.state.data.records.length, 0);
  h.at += 2;
  src.character(A, profile(901), h.at);
  assert.equal(L.latest(h.store.state.data.records[0], 0)[0], 901);
  await turn();
  await h.store.flush();
});

test("unidentified character ends the current observation baseline", () => {
  const reports = [], source = L.source(report => reports.push(report));
  source.game(true);
  source.character(A, profile(900), T);
  source.character(null, {}, T + 1);
  source.character(A, profile(1000), T + 2);
  assert.equal(reports.length, 0);
  source.character(A, profile(1050), T + 3);
  assert.deepEqual(copy(reports), [event([1050, null, null], T + 3)]);
});

test("clearing history while the clock is invalid retains a readable target", async () => {
  const raw = L.empty();
  add(raw, 900);
  L.goal(raw, A, 0, 1000, T);
  add(raw, 1050, T + 1);
  const h = harness(raw);
  h.at += 2;
  await h.store.load();
  h.at = NaN;
  h.store.clear(A, false);
  await turn();
  assert.equal(L.validate(h.raw), null);
  assert.deepEqual(copy(h.raw.records[0]), {
    key: A, days: [], milestones: [],
    goals: [{ target: 1000, at: T, below: false, met: false, crossed: null }, null, null],
  });
});
