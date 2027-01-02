import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const plugin = path.join(root, "plugins", "boss-telegraph");
const source = (name) => fs.readFileSync(path.join(plugin, name), "utf8");
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const locales = ["en", "ko", "ja", "de", "fr", "es", "pt", "ru", "zh-Hant", "zh-Hans"];
const texts = (en) => Object.fromEntries(locales.map((locale) => [locale, en])); // Synthetic fixture values only.

function fixture(data) {
  const entry = (key, region, category, qualifier, en) => {
    const call = data.calls.find((row) => row.k === key);
    const field = call.line == null ? "act" : "line";
    return { k: call.k, bossKey: call.b, t: call.t, id: call.id, enabled: true, referenceOnly: false,
      verification: "guide-exact", source: { field, en: data.texts[call[field]].en }, text: texts(en),
      scope: { regions: [region], categories: [category], ...qualifier } };
  };
  const literal = entry("use:1604330:decaying-durvati", "Global", "conquest", {}, "Fixture literal destroy eggs");
  literal.verification = "game-explicit"; literal.scope = { universal: true };
  return {
    managedKeys: { fixture: [...new Set(data.calls.map((call) => call.k))] },
    dungeons: { "200001": { name: "Fixture Normal", difficulty: "normal" }, "200002": { name: "Fixture Hard", difficulty: "hard" } },
    entries: [
      literal,
      entry("thamon-violet", "Global", "conquest", { difficulties: ["normal"] }, "Fixture Global magic instruction"),
      entry("thamon-violet", "KR", "conquest", { difficulties: ["hard"] }, "Fixture KR magic instruction"),
      entry("thamon-red", "Global", "conquest", { difficulties: ["hard"] }, "Fixture Global physical instruction"),
      entry("talisra-dark-spear", "Global", "transcendence", { stages: [3] }, "Fixture Global shield reminder"),
      entry("talisra-dark-spear", "KR", "transcendence", { stages: [7] }, "Fixture KR shield reminder"),
      entry("cast:1800050:ultimate-berk", "Global", "conquest", { difficulties: ["normal"] }, "Fixture Global cover instruction"),
    ],
  };
}

class Element {
  constructor(type = "") {
    this.type = type; this.value = ""; this.children = []; this.dataset = {}; this.style = {}; this.events = {};
    this.classList = { toggle() {}, add() {}, remove() {} };
  }
  addEventListener(name, fn) { this.events[name] = fn; }
  replaceChildren(...children) { this.children = children; }
  append(...children) { this.children.push(...children); }
  prepend(...children) { this.children.unshift(...children); }
  setAttribute(name, value) { this.attributes ??= {}; this.attributes[name] = String(value); }
  focus() {}
}

async function page({ stored = null, registry = fixture, nightmareBeam = false, running = true, startGame = running, nativePreview } = {}) {
  let time = 100_000, timerId = 0;
  class ClockDate extends Date { static now() { return time; } }
  const elements = new Map(), handlers = new Map(), timers = new Map(), spoken = [], saved = [], widgetMessages = [];
  const get = (selector) => {
    if (!elements.has(selector)) elements.set(selector, new Element([".enabled", ".widget", ".lock", ".tellMeWhatToDo"].includes(selector) ? "checkbox" : ""));
    return elements.get(selector);
  };
  const sandbox = vm.createContext({
    Date: ClockDate,
    window: { speechSynthesis: { getVoices: () => [{ name: "Local", voiceURI: "local", lang: "en-US" }], addEventListener() {}, cancel() {}, speak: (utterance) => spoken.push(utterance.text) } },
    document: { documentElement: {}, body: { style: {} }, querySelector: get, querySelectorAll: () => [], createElement: () => new Element(), createTextNode: (text) => text },
    a2: { storage: { get: async () => structuredClone(stored), set: async (key, value) => saved.push({ key, value: structuredClone(value) }) }, on: (event, fn) => handlers.set(event, fn),
      widgets: { preview: nativePreview, locked: async () => false, open: async () => {}, close: async () => {}, send: async (_, data) => widgetMessages.push(data) }, ready() {} },
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    setTimeout: (fn, delay) => { const id = ++timerId; timers.set(id, { fn, at: time + delay }); return id; },
    clearTimeout: (id) => timers.delete(id), setInterval() {},
    atob: (encoded) => Buffer.from(encoded, "base64").toString("binary"),
  });
  for (const name of ["bosses.js", "actions.js", "i18n.js", "context.js", "activation.js", "logic.js", "voice.js"]) vm.runInContext(source(name), sandbox);
  if (nightmareBeam) vm.runInContext(source("nightmare.js"), sandbox);
  if (registry === "real") vm.runInContext(source("mechanics.js"), sandbox);
  else sandbox.window.BOSS_MECHANICS = registry(sandbox.window.BOSS_CALLOUTS);
  for (const name of ["BossLogic", "BossContext", "BossActivation"]) sandbox[name] = sandbox.window[name];
  vm.runInContext(source("plugin.js") + "\nglobalThis.scopeTest = { ui: UI, engine, callDescription, callRow, context: guideContext, prefs: () => prefs, data: DATA, registry: MECHANICS, activation, runTest };", sandbox);
  await flush();
  if (startGame) handlers.get("game")({ running: true });
  time += 1;
  const advance = async (ms = 1) => {
    time += ms;
    for (const [id, timer] of [...timers]) if (timer.at <= time) { timers.delete(id); timer.fn(); }
    sandbox.scopeTest.engine.tick(); await flush();
  };
  const choose = async (selector, value) => {
    const element = get(selector); element.value = String(value); element.events.change(); await advance();
  };
  const emit = async (key, { at = time, entity = 101, instance = 1, length = 10000 } = {}) => {
    const call = sandbox.scopeTest.data.calls.find((row) => row.k === key);
    assert.ok(call, key);
    const event = call.t === "cast" ? "boss-cast" : call.t === "use" ? "boss-skill" : "boss-buff-added";
    const fields = call.t === "abnormal" ? { entity, abnormal: call.id, instance, length } : { caster: entity, skill: call.id };
    handlers.get(`decoded:${event}`)(fields, { at }); await flush();
  };
  return { ...sandbox.scopeTest, elements, handlers, spoken, saved, widgetMessages, choose, advance, emit, now: () => time };
}

async function scope(h, region, category, qualifier, value) {
  if (region) await h.choose(".guideRegion", region);
  await h.choose(".guideCategory", category);
  if (qualifier) await h.choose(qualifier, value);
}

test("Global Talisra dark/light retains its original reminders and order without a selected stage", async () => {
  const h = await page({registry: "real", stored: {guideRegion: "Global"}});
  await h.emit("talisra-dark-spear"); assert.equal(h.spoken.at(-1), "Remember dark shield");
  await h.advance(1500); await h.emit("talisra-light-spear");
  assert.equal(h.spoken.at(-1), "Remember light shield");
  const item=h.engine.items().find(item=>item.key.startsWith("m:"));
  assert.equal(item.text,"Dark → Light"); assert.match(item.sub,/pulses|order|shield/i);
  assert.equal(h.context().stage,null); assert.equal(h.context().category,"auto");
});

test("the full captured-cadence order stays visible when other boss calls arrive", async () => {
  const h = await page({registry: "real", stored: {guideRegion: "Global"}});
  await h.emit("talisra-dark-spear"); await h.advance(1952); await h.emit("talisra-dark-spear");
  await h.advance(1945); await h.emit("talisra-light-spear");
  const calls=h.data.calls.filter(c=>c.b==='talisra-of-the-void'&&!c.mark&&['cast','use'].includes(c.t)).slice(0,3);
  assert.equal(calls.length,3);
  for(const call of calls){await h.advance(10);await h.emit(call.k);}
  const displayed=h.engine.items().slice(0,2);
  assert.equal(displayed[0].text,'Dark → Dark → Light');
  assert.equal(displayed[0].sub,h.engine.items().find(item=>item.key.startsWith('m:')).sub);
  await h.advance(13000); assert.ok(!h.engine.items().some(item=>item.key.startsWith('m:')));
});

test("sequence priority neither merges separate casters nor survives an encounter reset", async () => {
  const h=await page({registry:'real',stored:{guideRegion:'Global'}});
  await h.emit('talisra-dark-spear',{entity:101});await h.advance(1952);await h.emit('talisra-light-spear',{entity:202});
  const sequences=h.engine.items().filter(item=>item.key.startsWith('m:'));
  assert.equal(sequences.length,2);assert.deepEqual(Array.from(sequences,item=>item.text),['Light','Dark']);
  h.handlers.get('decoded:boss-map')({count:1,map:1010},{at:h.now()});await h.advance();
  assert.equal(h.engine.items().length,0);
});

test("Talisra speaks the shield action once after the signs pause, retaining the full order", async () => {
  const h=await page({registry:'real',stored:{guideRegion:'Global'}});
  await h.emit('talisra-dark-spear'); await h.advance(1952); await h.emit('talisra-dark-spear');
  await h.advance(1945); await h.emit('talisra-light-spear');
  const instruction='When the pulses begin, use matching shields in this order.';
  assert.equal(h.spoken.filter(s=>s===instruction).length,0);
  await h.advance(2499); assert.equal(h.spoken.at(-1),'Remember light shield');
  await h.advance(1); assert.equal(h.spoken.at(-1),instruction);
  assert.equal(h.engine.items()[0].text,'Dark → Dark → Light');
  await h.advance(1000); assert.equal(h.spoken.filter(s=>s===instruction).length,1);
  await h.advance(6000); await h.emit('talisra-light-spear'); await h.advance(2500);
  assert.equal(h.spoken.filter(s=>s===instruction).length,2);
  const clips=JSON.parse(source('voice.js').slice(source('voice.js').indexOf('{'),source('voice.js').lastIndexOf('}')+1));
  assert.ok(clips[instruction], 'the built-in voice must include the action instruction');
});

test("delayed sequence speech respects reset, disabled calls, custom wording and action opt-out", async () => {
  for(const mode of ['reset','disabled','custom','opt-out','stale']) {
    const h=await page({registry:'real',stored:{guideRegion:'Global'}});
    await h.emit('talisra-dark-spear'); const count=h.spoken.length;
    if(mode==='reset') h.engine.clear(h.now());
    if(mode==='disabled') h.prefs().offCall={'talisra-dark-spear':true};
    if(mode==='custom') h.prefs().custom={'talisra-dark-spear':'My sign'};
    if(mode==='opt-out') h.prefs().tellMeWhatToDo=false;
    await h.advance(mode==='stale'?13000:2500);
    assert.equal(h.spoken.length,count,mode);
  }
});


const shortCall=(h,key)=>{const c=h.data.calls.find(c=>c.k===key);return h.data.texts[c.act??c.line??c.n]?.en;};
test("unknown activity preserves legacy instructions and signs but keeps scoped Global Vakron short",async()=>{
 for(const region of ["Global","KR"]){
  const h=await page({registry:"real"});await h.choose(".guideRegion",region);
  assert.equal(h.context().category,"auto");
  for(const key of ["thamon-violet","vakron-jump"]){
   const entry=h.registry.entries.find(e=>e.k===key&&e.scope.regions.includes(region));
   const event=entry.t==="cast"?"boss-cast":"boss-skill";
   h.handlers.get(`decoded:${event}`)({caster:101,skill:entry.id},{at:h.now()});await h.advance();
   const expected=key==="vakron-jump" && region==="Global" ? "Jump!" : entry.text.en;
   assert.equal(h.spoken.at(-1),expected,`${region} ${key}`);
  }
  await h.choose(".guideCategory","transcendence");await h.emit("thamon-violet",{entity:202});
  assert.equal(h.spoken.at(-1),shortCall(h,"thamon-violet"),"a known, different activity keeps the short call");
  await h.choose(".guideCategory","auto");
  await h.emit("talisra-dark-spear");await h.advance(1500);await h.emit("talisra-dark-spear");await h.advance(1500);await h.emit("talisra-light-spear");
  assert.equal(h.engine.items().find(i=>i.sequence).text,"Dark → Dark → Light");
  assert.equal(h.spoken.at(-1),"Remember light shield");
 }
});
test("scoped added instructions require matching region and difficulty, otherwise original call remains",async()=>{
 for(const [region,difficulty,expected] of [["Global","normal","Fixture Global magic instruction"],["KR","hard","Fixture KR magic instruction"]]){
  const h=await page();await scope(h,region,"conquest",".guideDifficulty",difficulty);await h.emit("thamon-violet");assert.equal(h.spoken.at(-1),expected);
  await h.choose(".guideDifficulty",difficulty==="normal"?"hard":"normal");await h.emit("thamon-violet");assert.equal(h.spoken.at(-1),shortCall(h,"thamon-violet"));
 }
});
test("Global default is independent of language and explicit KR remains selected",async()=>{
 const h=await page({stored:{guideRegion:"unknown"}});assert.equal(h.context().region,"Global");h.handlers.get("language")("ko");assert.equal(h.context().region,"Global");
 await h.choose(".guideRegion","KR");h.handlers.get("language")("en");assert.equal(h.context().region,"KR");
});
test("activity and stage survive map, process boundaries and saved preference reload",async()=>{
 const h=await page();await scope(h,"Global","transcendence",".guideStage",3);
 h.handlers.get("decoded:boss-map")({count:1,map:200001},{at:h.now()});await h.advance();assert.equal(h.context().stage,3);assert.equal(h.context().category,"transcendence");assert.equal(h.context().difficulty,"normal");
 h.handlers.get("game")({running:false});h.handlers.get("game")({running:true});assert.equal(h.context().stage,3);
 const stored=h.saved.at(-1).value;const next=await page({stored});assert.equal(next.context().stage,3);assert.equal(next.context().category,"transcendence");
 await next.choose(".guideStage",7);assert.equal(next.context().stage,7);
});
test("empty registry still preserves original calls and marks without inventing added directions",async()=>{
 const h=await page({registry:()=>({entries:[],dungeons:{},managedKeys:{}})});await h.emit("thamon-violet");assert.equal(h.spoken.at(-1),shortCall(h,"thamon-violet"));
 await h.emit("talisra-dark-spear");assert.equal(h.engine.items()[0].text,"Dark");
});
test("map reset accepts a subsequent captured cast with the retained guide selection",async()=>{
 const h=await page();await scope(h,"Global","conquest",".guideDifficulty","normal");await h.advance(100);
 h.handlers.get("decoded:boss-map")({count:1,map:200001},{at:h.now()-30});await h.emit("thamon-violet",{at:h.now()-20});assert.equal(h.spoken.at(-1),"Fixture Global magic instruction");
});
function expectedWording(entry, ctx) {
  const variant = entry.scopedText;
  if (!variant) return entry.text.en;
  const { regions, categories, difficulties, stages } = variant.scope;
  return [[regions, ctx.region], [categories, ctx.category], [difficulties, ctx.difficulty], [stages, ctx.stage]]
    .every(([values, value]) => !values.length || values.includes(value)) ? variant.text.en : entry.text.en;
}

const reviewedSource = () => JSON.parse(fs.readFileSync(path.join(root, "tools/boss-telegraph/mechanics.json"), "utf8"));

test("generated scoped corrections never default to stale advice with missing context", async () => {
  const h = await page({ registry: "real" });
  for (const e of h.registry.entries.filter(e => e.scopedText)) {
    const c = h.data.calls.find(c => c.k === e.k && c.id === e.id && c.b === e.bossKey && c.t === e.t);
    const { regions, categories, difficulties, stages } = e.scopedText.scope;
    const ctx = { region: regions[0], category: categories[0], difficulty: difficulties[0], stage: stages[0] };
    for (const field of Object.keys(ctx).filter(k => ctx[k] != null)) {
      for (const preview of [true, false]) {
        const resolved = h.activation.resolve(c, { ...ctx, [field]: "auto" }, { preview });
        if (e.scopedText.requireContext && !e.requireContext) {
          if (resolved.text) assert.equal(resolved.text.en, e.text.en, e.k + " " + field);
        } else {
          assert.equal(resolved.text, null, e.k + " " + field);
        }
      }
    }
  }
});

test("source instructions preserve exact guards, action IDs, locales and regional isolation", async () => {
  const h = await page({ registry: reviewedSource });
  const seen = new Set();
  for (const entry of h.registry.entries) {
    const call = h.data.calls.find(c => c.id === entry.id && c.t === entry.t && c.b === entry.bossKey && c.k === entry.k);
    assert.ok(call, entry.k);
    assert.equal(h.data.texts[call[entry.source.field]].en, entry.source.en);
    for (const region of entry.scope.regions) {
      const key = [call.k, call.b, call.t, call.id, region].join("/");
      assert.ok(!seen.has(key), key);
      seen.add(key);
    }
    if (entry.review.phase !== "BC3" && !entry.review.bc3) continue;
    const version = entry.scopedText || entry;
    const { regions, categories, difficulties, stages } = version.scope;
    assert.ok(entry.evidence.length);
    assert.equal(version.actionId, "mechanic-" + createHash("sha256").update(version.text.en).digest("hex").slice(0, 16));
    assert.ok(version.text.en.length <= 100);
    assert.equal(Object.keys(version.text).length, 10);
    for (const locale of h.data.langs) assert.ok(version.text[locale]?.trim(), entry.k + " " + locale);
    for (const region of regions) for (const category of categories) {
      for (const difficulty of difficulties.length ? difficulties : [undefined]) {
        for (const stage of stages.length ? stages : [undefined]) {
          const ctx = { region, category, difficulty, stage };
          const result = h.activation.resolve(call, ctx, { preview: true });
          assert.equal(result.text?.en, version.text.en, entry.k);
          assert.equal(!!result.entry.informational, !!version.informational);
          const live = h.activation.resolve(call, ctx);
          if (call.id === 1604500) assert.equal(live.reason, "shared-trigger");
          else assert.equal(live.text?.en, version.text.en, entry.k);
          if (entry.requireContext) {
            assert.equal(h.activation.resolve(call, { region }).eligible, false);
            assert.equal(h.activation.resolve(call, { ...ctx, category: "trial" }).eligible, false);
          }
        }
      }
    }
  }
});

test("Global stage 2 personal circles are visual and spoken at use, with saved custom words taking priority", async () => {
  const k = "use:1804640:singing-ellyde";
  const h = await page({ registry: reviewedSource });
  const call = h.data.calls.find(c => c.k === k);
  const ctx = { region: "Global", category: "transcendence" };
  for (const stage of [null, 0, 1, 3, 4]) assert.equal(h.activation.resolve(call, { ...ctx, stage }).eligible, false);
  assert.equal(h.activation.resolve(call, { ...ctx, region: "KR", stage: 2 }).text.en, "Keep moving, jump into bubbled allies");
  await scope(h, "Global", "transcendence", ".guideStage", 2);
  await h.emit(k);
  assert.equal(h.spoken.at(-1), "Move out of each circle.");
  assert.equal(h.engine.items()[0].text, h.spoken.at(-1));
  assert.equal(h.engine.items()[0].end, 0);
  const custom = await page({ registry: reviewedSource, stored: { custom: { [k]: "My call" } } });
  await scope(custom, "Global", "transcendence", ".guideStage", 2);
  await custom.emit(k);
  assert.equal(custom.spoken.at(-1), "My call");
  assert.equal(custom.engine.items()[0].text, "My call");
});

test("Berk, Atiel, Emon and Ludra select by ID and context without changing deadlines", async () => {
  const h = await page({ registry: reviewedSource });
  const pick = (id, region, category, difficulty, stage) => h.activation.resolve(
    h.data.calls.find(c => c.id === id), { region, category, difficulty, stage }).text?.en;
  for (const region of ["Global", "KR"]) {
    assert.equal(pick(1800053, region, "conquest", "normal"), "Stay behind the rock");
    assert.equal(pick(1800053, region, "conquest", "hard"), "Stay behind the glowing rock.");
    assert.equal(pick(1800050, region, "conquest", "hard"), "Hide behind the glowing rock.");
  }
  assert.equal(pick(1800041, "Global", "conquest", "hard"), undefined);
  assert.equal(pick(1801460, "KR", "transcendence", null, 6), "Chained: run away from your partner");
  assert.equal(pick(1801460, "KR", "transcendence", null, 7), "Linked to the central player? Move away from them.");
  assert.equal(pick(1803571, "Global", "transcendence", null, 1), undefined);
  assert.equal(pick(1803571, "KR", "transcendence", null, 2), "Take a glowing outer pad. Glide down near Emon.");
  assert.equal(pick(1803200, "Global", "sanctuary", "normal"), "Jump into blue orbs. Tank blocks red. Below 35%, stay on your color’s side.");
  assert.equal(pick(1803360, "Global", "sanctuary", "normal"), "Stay on your color’s side. Jump blue orbs and rings. Tank blocks red.");
  await scope(h, "Global", "conquest", ".guideDifficulty", "hard");
  const start = h.now();
  await h.emit("cast:1800053:ultimate-berk");
  assert.equal(h.engine.items()[0].end, start + 6000);
  assert.equal(h.spoken.at(-1), "Stay behind the glowing rock.");
});

test("outcomes remain informational and retired Frenzy retains its previous wording", async () => {
  const h = await page({ registry: reviewedSource });
  const get = (k, category, difficulty) => h.activation.resolve(h.data.calls.find(c => c.k === k),
    { region: "Global", category, difficulty }, { uncertain: true });
  const sura = get("use:1600390:sealed-sura", "nightmare");
  assert.equal(sura.entry.informational, true);
  assert.equal(sura.text.en, "Sura is eating Odylium.");
  const rage = get("abnormal:10000008:ultimate-berk", "conquest", "normal");
  assert.equal(rage.entry.informational, true);
  assert.equal(rage.text.en, "The boss is enraged.");
  assert.equal(get("abnormal:10000008:terminator-bargott", "sanctuary", "normal").text.en,
    "Enraged: burn it down, use defensives");
  assert.equal(get("cast:1604500:tiere", "conquest", "exploration").eligible, false);
});

test("real regional guide resolver never substitutes a different region's added instructions",async()=>{
 const h=await page({registry:"real"});
 for(const entry of h.registry.entries.filter(e=>e.enabled&&!e.referenceOnly&&!e.scope.universal)){
  const region=entry.scope.regions[0],category=entry.scope.categories?.[0]||"auto",difficulty=entry.scope.difficulties?.[0],stage=entry.scope.stages?.[0];
  const context={region,category,difficulty,stage};const call=h.data.calls.find(c=>c.k===entry.k&&c.id===entry.id&&c.t===entry.t);if(!call)continue;
  const resolved=h.activation.resolve(call,context,{});if(resolved.eligible)assert.equal(resolved.text.en,expectedWording(entry,context));
  const other=h.activation.resolve(call,{...context,region:region==="Global"?"KR":"Global"},{});
  if(other.eligible) {
    const alternate = { ...context, region: region==="Global"?"KR":"Global" };
    assert.ok(h.registry.entries.some(e=>e.k===entry.k && e.id===entry.id && e.t===entry.t && e.bossKey===entry.bossKey
      && e.scope.regions?.includes(alternate.region) && expectedWording(e,alternate)===other.text.en));
  }
 }
});
test("shared Frenzy stays neutral without the stage and reports the outcome at a verified stage",async()=>{
 const h=await page({registry:"real",stored:{guideRegion:"Global"}});
 const frenzy=h.registry.entries.filter(e=>e.t==="abnormal"&&e.id===10000008);
 assert.ok(frenzy.length>=10);assert.equal(new Set(frenzy.map(e=>e.text.en)).size,1);
 const atiel=h.data.calls.find(c=>c.b==="atiel"&&c.t==="cast"&&!c.uncertain);
 h.handlers.get("decoded:boss-cast")({caster:303,skill:atiel.id},{at:h.now()});await h.advance(2000);
 h.handlers.get("decoded:boss-buff-added")({entity:303,abnormal:10000008,instance:4,length:10000},{at:h.now()});await h.advance();
 assert.equal(h.spoken.at(-1),"Watch the boss");
 await scope(h,"Global","transcendence",".guideStage",2);
 await h.advance(2000);
 h.handlers.get("decoded:boss-buff-added")({entity:303,abnormal:10000008,instance:5,length:10000},{at:h.now()});await h.advance();
 assert.equal(h.spoken.at(-1),"The boss is enraged.");
 const differing=h.registry.entries.filter(e=>e.k==="cast:1604500:vakron");
 assert.ok(differing.length>0,"a shared trigger with different texts stays neutral");
 h.handlers.get("decoded:boss-cast")({caster:404,skill:1604500},{at:h.now()});await h.advance();
 assert.ok(!h.registry.entries.some(e=>e.id===1604500&&e.text.en===h.spoken.at(-1)));
});

const recovery = "use:1600400:sealed-sura";
const summary = "Sura has regained its strength.";
const dialogue = "Damn it, it regained its strength!";
const reda = "cast:1601540:enraged-reda";
const ward = "Get inside the protective magic circle.";

function search(h, query) {
  const input = h.elements.get(".filter");
  input.value = query;
  input.events.input();
  return h.elements.get(".groups").children;
}

test("Nightmare uses existing settings rows, hides empty layers and separates future Gartua", async () => {
  const h = await page({ registry: "real" });
  const groups = search(h, "Nightmare");
  const group = groups.find(g => g.children[0].children[0].textContent === "Nightmare");
  assert.ok(group);
  const labels = group.children.map(el => el.children[0]?.children?.[0]?.textContent ?? el.children[0]?.textContent ?? el.textContent);
  assert.deepEqual(labels, ["Nightmare", "Layer II", "Enraged Reda", "Kaisinel's Illusion", "Sealed Sura",
    "Layer III", "Oathbreaker Gartua"]);
  const only = search(h, summary);
  assert.equal(only.length, 1);
  assert.equal(only[0].children.length, 3);
  assert.equal(only[0].children[1].textContent, "Layer II");
  const nodes = el => [el, ...(el.children || []).flatMap(nodes)];
  const row = nodes(only[0]).find(el => el.className === "callCard" && nodes(el).some(n => n.textContent === summary));
  assert.ok(nodes(row).some(n => n.textContent === "Outcome"));
  assert.ok(!nodes(row).some(n => n.className === "tag isCall" || n.className === "guideInstruction"));
  for (const name of ["Gartua", "Sealed Sura", "Enraged Reda", "Kaisinel's Illusion"]) {
    const hits = search(h, name);
    assert.equal(hits.filter(g => nodes(g).some(n => n?.textContent?.includes(name))).length, 1);
  }
  assert.equal(search(h, "Layer III")[0].children.length, 3);
  assert.equal(h.context().category, "auto");
  assert.equal(h.context().stage, null);
});

test("Nightmare recovery and labels are localized in every UI language, including system speech", async () => {
  const h = await page({ registry: "real" });
  for (const locale of locales) {
    const labels = h.ui[locale];
    for (const k of ["categoryNightmare", "nightmareII", "nightmareIII", "outcome", "suraRecovery"])
      assert.ok(labels[k]?.trim(), locale + " " + k);
    h.handlers.get("language")(locale);
    const group = search(h, labels.suraRecovery)[0];
    assert.equal(group.children[0].children[0].textContent, labels.categoryNightmare);
    assert.equal(group.children[1].textContent, labels.nightmareII);
    h.engine.preview(recovery);
    assert.equal(h.engine.items()[0].text, labels.suraRecovery);
    assert.equal(h.spoken.at(-1), labels.suraRecovery);
  }
});

test("Nightmare live outcome preserves trigger, duration, dialogue and duplicate suppression", async () => {
  const h = await page({ registry: "real" });
  h.handlers.get("decoded:boss-cast")({ caster: 101, skill: 1600400 }, { at: h.now() });
  await h.emit(recovery, { at: h.now() - 60000 });
  assert.deepEqual(h.spoken, []);
  const at = h.now();
  await h.emit(recovery);
  await h.emit(recovery);
  assert.deepEqual(h.spoken, [summary]);
  const item = h.engine.items()[0];
  assert.equal(item.text, summary);
  assert.equal(item.sub, dialogue);
  assert.equal(item.end, 0);
  assert.equal(item.until, at + 4000);
  assert.ok(!h.registry.entries.some(e => e.k === recovery));
});

test("Nightmare preserves Global and KR instructions, original timings and generic calls", async () => {
  for (const guideRegion of ["Global", "KR"]) {
    const h = await page({ registry: "real", stored: { guideRegion, guideCategory: "nightmare", guideStage: 3 } });
    assert.equal(h.context().region, guideRegion);
    await h.emit(reda);
    assert.equal(h.spoken.at(-1), ward);
    assert.equal(h.engine.items()[0].end, h.now() + 8000);
    // Without a matching Nightmare caster, Gartua's shared Absorb stays generic.
    const sura = guideRegion === "Global" ? "Sura is eating Odylium." : "Watch the boss";
    for (const [key, lead, said] of [["cast:1603600:kaisinel-s-illusion", 1670, "Move out of the crystal circles."],
      ["use:1600390:sealed-sura", 0, sura], ["use:1600490:oathbreaker-gartua", 0, "Watch the boss"]]) {
      await h.advance(5000);
      await h.emit(key);
      assert.equal(h.spoken.at(-1), said);
      assert.equal(h.engine.items()[0].end, lead ? h.now() + lead : 0);
    }
    await h.advance(5000);
    await h.emit(recovery);
    assert.equal(h.spoken.at(-1), summary);
  }
});

test("Nightmare retains existing saved boss and call switches, custom speech and boss lines mode", async () => {
  for (const [stored, expected] of [
    [{ offBoss: { "sealed-sura": true } }, []],
    [{ offCall: { [recovery]: true } }, []],
    [{ custom: { [recovery]: "My reminder" } }, ["My reminder"]],
    [{ tellMeWhatToDo: false }, [dialogue]],
  ]) {
    const h = await page({ registry: "real", stored });
    await h.emit(recovery);
    assert.deepEqual(h.spoken, expected);
    assert.equal(h.engine.items()[0]?.text, expected[0]);
  }
});

test("Nightmare presentation leaves all generated calls, groups and boss identities intact", async () => {
  const h = await page({ registry: "real" });
  const baseline = vm.createContext({ window: {} });
  vm.runInContext(source("bosses.js"), baseline);
  search(h, "Nightmare");
  await h.emit(recovery);
  assert.deepEqual(structuredClone(h.data), structuredClone(baseline.window.BOSS_CALLOUTS));
  const keys = new Set(["sealed-sura", "kaisinel-s-illusion", "enraged-reda", "oathbreaker-gartua"]);
  const triggers = Array.from(h.data.calls).filter(c => keys.has(c.b));
  assert.deepEqual(triggers.map(c => [c.t, c.id, c.b, c.lead ?? 0]).sort((a, b) => a[1] - b[1]), [
    ["use", 1600390, "sealed-sura", 0],
    ["use", 1600400, "sealed-sura", 0],
    ["use", 1600490, "oathbreaker-gartua", 0],
    ["cast", 1601540, "enraged-reda", 8000],
    ["cast", 1603600, "kaisinel-s-illusion", 1670],
  ]);
});

function encounterSample(h, fields = {}) {
  return { encounterId: 1, entityId: 101, npcCode: 2980010, hpPercent: 100, at: h.now(), ...fields };
}

test("Global instructions speak and display the 20 added responses in every language", async () => {
  const h = await page({ registry: "real" });
  const ids = [
    1808880, 1808885, 1806350, 1808662, 1603600, 1600490, 18060805, 1804160,
    1804420, 1805810, 1805840, 1803825, 1803860, 1805750, 1802154, 1608120, 1808130,
    1806660, 1806730, 1805250,
  ];
  const voice = vm.runInNewContext(source("voice.js") + "\nwindow.BOSS_VOICE", { window: {} });
  for (const id of ids) {
    const call = h.data.calls.find(c => c.id === id);
    const entry = h.registry.entries.find(e => e.k === call.k && e.scope.regions.includes("Global"));
    assert.ok(entry, call.k);
    const clip = Buffer.from(voice[entry.text.en], "base64");
    assert.equal(clip.subarray(0, 4).toString(), "OggS", call.k);
    assert.ok(clip.includes("OpusHead"), call.k);
    if (id === 1600490) h.handlers.get("encounterBoss")(encounterSample(h, { npcCode: 2980020 }));
    for (const locale of locales) {
      const expected = entry.text[locale];
      if (locale !== "en") assert.notEqual(expected, entry.text.en, call.k);
      h.handlers.get("language")(locale);
      await h.advance(6000);
      const count = h.spoken.length;
      await h.emit(call.k);
      await h.emit(call.k);
      assert.deepEqual(h.spoken.slice(count), [expected], call.k + " " + locale);
      assert.equal(h.engine.items()[0].text, expected);
      assert.equal(h.engine.items()[0].end, call.lead ? h.now() + call.lead : 0);
    }
    h.handlers.get("encounterBoss")(null);
  }
  // Awakened Alturadon's full-power cast (1806180) has none: nothing can be
  // done by then, and "next pull" foretold a wipe rather than what to do.
  assert.ok(!h.registry.entries.some((e) => e.k.startsWith("cast:1806180:")));
});

test("conditional instructions respect the selected stage, difficulty and region", async () => {
  const h = await page({ registry: "real" });
  const resolve = (id, ctx) => h.activation.resolve(h.data.calls.find(c => c.id === id), { region: "Global", ...ctx });
  assert.equal(resolve(1808662, { stage: 3 }).eligible, false);
  assert.equal(resolve(1808662, { stage: 4 }).text.en, "Heavy hit! If targeted, use a defensive.");
  assert.equal(resolve(1803825, { difficulty: "hard" }).eligible, false);
  assert.equal(resolve(1803825, { region: "KR" }).eligible, false);
  assert.equal(resolve(1802154, { difficulty: "normal" }).eligible, false);
  assert.equal(resolve(1802154, { difficulty: "hard" }).text.en, "Targeted? Keep the orb between you and the boss.");
  assert.equal(resolve(1608120, { stage: 5 }).eligible, false);
});

test("Gartua summon advice needs a living Nightmare caster for the shared skill", async () => {
  const h = await page({ registry: "real" });
  const key = "use:1600490:oathbreaker-gartua";
  const receive = h.handlers.get("encounterBoss");
  receive(encounterSample(h, { npcCode: 2980029, currentHp: 10 }));
  await h.emit(key, { entity: 202 });
  assert.deepEqual(h.spoken, ["Watch the boss"]);
  await h.advance(5000);
  receive(encounterSample(h, { npcCode: 2980029, currentHp: 0 }));
  await h.emit(key);
  assert.equal(h.spoken.at(-1), "Watch the boss");
  await h.advance(5000);
  receive(encounterSample(h, { npcCode: 2980140 }));
  await h.emit(key);
  assert.equal(h.spoken.length, 2);
});

test("Nightmare levels share each existing cue and keep HP updates silent", async () => {
  const manifest = JSON.parse(source("manifest.json"));
  assert.ok(manifest.permissions.includes("events:encounter-boss"));
  for (const [npc, key, phrase] of [
    [2980010, "use:1600390:sealed-sura", "Sura is eating Odylium."],
    [2980010, recovery, summary],
    [2980020, "use:1600490:oathbreaker-gartua", "Dodge any blasts from the summons."],
    [2980130, "cast:1603600:kaisinel-s-illusion", "Move out of the crystal circles."],
    [2980140, reda, ward],
  ]) {
    const h = await page({ registry: "real", stored: { guideCategory: "nightmare" } });
    const boss = h.data.calls.find(c => c.k === key).b;
    const receive = h.handlers.get("encounterBoss");
    for (let offset = 0; offset < 10; offset++) {
      const npcCode = npc + offset;
      receive(encounterSample(h, { npcCode }));
      assert.equal(h.engine.encounterBossFor(101)?.boss, boss);
      await h.advance();
      receive(encounterSample(h, { npcCode, hpPercent: 17 }));
      assert.equal(h.engine.encounterBossFor(101)?.npcCode, npcCode);
      assert.equal(h.spoken.length, offset);
      await h.emit(key);
      await h.emit(key);
      assert.equal(h.spoken.length, offset + 1);
      assert.equal(h.spoken.at(-1), phrase);
      await h.advance(1300);
    }
  }
});

test("Nightmare accepts a fresh startup snapshot sampled before the game notification", async () => {
  const h = await page({ registry: "real", startGame: false });
  h.handlers.get("encounterBoss")(encounterSample(h, { at: h.now() - 500, npcCode: 2980149 }));
  h.handlers.get("encounterBoss")(encounterSample(h, { at: h.now() - 600 }));
  assert.equal(h.engine.encounterBossFor(101), null);
  h.handlers.get("game")({ running: true });
  await h.advance();
  assert.equal(h.engine.encounterBossFor(101)?.boss, "enraged-reda");
  await h.emit(recovery);
  assert.deepEqual(h.spoken, []);
});

test("a clear before game startup invalidates even a replay of the previous snapshot", async () => {
  const h = await page({ registry: "real", startGame: false });
  const snapshot = encounterSample(h);
  const receive = h.handlers.get("encounterBoss");
  receive(snapshot);
  receive(null);
  receive(snapshot);
  h.handlers.get("game")({ running: true });
  receive(snapshot);
  assert.equal(h.engine.encounterBossFor(101), null);
});

test("Nightmare matches the caster and retains ordered snapshots until invalidated", async () => {
  const h = await page({ registry: "real" });
  const receive = h.handlers.get("encounterBoss");
  const unrelated = encounterSample(h, { npcCode: 2980149, hpPercent: null });
  receive(unrelated);
  assert.equal(h.engine.encounterBossFor(101)?.boss, "enraged-reda");
  assert.equal(h.engine.encounterBossFor(202), null);
  await h.emit(recovery); // A snapshot for this caster identifies Reda.
  assert.deepEqual(h.spoken, []);
  await h.emit(recovery, { entity: 202 }); // The tracked target is not this caster.
  assert.deepEqual(h.spoken, [summary]);

  await h.advance();
  receive(encounterSample(h, { entityId: 202, hpPercent: 101 }));
  assert.equal(h.engine.encounterBossFor(101), null);
  assert.equal(h.engine.encounterBossFor(202)?.encounterId, 1);
  receive(unrelated); // Delayed state from the previous target.
  assert.equal(h.engine.encounterBossFor(202)?.boss, "sealed-sura");

  await h.advance();
  receive(encounterSample(h, { npcCode: 2700003 })); // Same name, outside Nightmare.
  assert.equal(h.engine.encounterBossFor(202), null);
  await h.advance();
  receive(encounterSample(h, { npcCode: 2980149 }));
  await h.advance(3001);
  assert.equal(h.engine.encounterBossFor(101)?.boss, "enraged-reda");
  await h.emit(recovery); // The unchanged target still rules out the Sura cue.
  assert.deepEqual(h.spoken, [summary]);

  await h.advance();
  const live = encounterSample(h);
  receive(live);
  assert.ok(h.engine.encounterBossFor(101));
  receive(null);
  receive(live);
  assert.equal(h.engine.encounterBossFor(101), null);

  await h.advance(100);
  receive(encounterSample(h, { at: live.at + 1 }));
  assert.ok(h.engine.encounterBossFor(101));
  await h.advance();
  h.handlers.get("decoded:boss-map")({ count: 1, map: 123 }, { at: h.now() });
  receive(encounterSample(h, { at: h.now() - 1 }));
  assert.equal(h.engine.encounterBossFor(101), null);
  await h.advance();
  receive(encounterSample(h));
  assert.ok(h.engine.encounterBossFor(101));
  h.handlers.get("game")({ running: false });
  assert.equal(h.engine.encounterBossFor(101), null);
});

test("Nightmare cue deduplication survives delayed decoded events", async () => {
  const h = await page({ registry: "real" });
  await h.advance(1000);
  const at = h.now();
  await h.emit(recovery, { at });
  await h.advance(1000);
  await h.emit(recovery, { at: at - 500 });
  await h.emit(recovery);
  assert.deepEqual(h.spoken, [summary]);
});


test("out-of-order casts remain eligible for the same spawn and deduplicate by event time", async () => {
  const h = await page({ registry: "real", nightmareBeam: true, stored: { guideRegion: "Global" } });
  const receive = h.handlers.get("encounterBoss");
  const beam = "cast:1607060:kaisinel-s-illusion";
  receive(encounterSample(h, { npcCode: 2980130 }));
  await h.advance(150);
  const first = h.now();
  await h.advance(1500);
  receive(encounterSample(h, { npcCode: 2980130 }));
  await h.emit(beam);
  await h.emit(beam, { at: first });
  await h.emit(beam, { at: first });
  assert.equal(h.spoken.length, 2);
});

test("a reused entity cannot apply its new spawn snapshot to an older cast", async () => {
  const h = await page({ registry: "real", nightmareBeam: true, stored: { guideRegion: "Global" } });
  const receive = h.handlers.get("encounterBoss");
  const beam = "cast:1607060:kaisinel-s-illusion";
  receive(encounterSample(h, { npcCode: 2980130 }));
  const old = h.now();
  await h.advance(500);
  receive(encounterSample(h, { encounterId: 2, npcCode: 2980130 }));
  await h.emit(beam, { at: old });
  assert.deepEqual(h.spoken, []);
  await h.emit(beam);
  assert.deepEqual(h.spoken, ["Jump over the beams!"]);
});

test("the beam call still fires 4 s after the last boss change", async () => {
  const h = await page({ registry: "real", nightmareBeam: true, stored: { guideRegion: "Global" } });
  h.handlers.get("encounterBoss")(encounterSample(h, { npcCode: 2980130 }));
  await h.advance(4000);
  await h.emit("cast:1607060:kaisinel-s-illusion");
  assert.deepEqual(h.spoken, ["Jump over the beams!"]);
});

test("a startup snapshot whose state hasn't changed for 4 s is still the boss", async () => {
  const h = await page({ registry: "real", nightmareBeam: true, stored: { guideRegion: "Global" } });
  h.handlers.get("encounterBoss")(encounterSample(h, { npcCode: 2980130, at: h.now() - 4000 }));
  await h.emit("cast:1607060:kaisinel-s-illusion");
  assert.deepEqual(h.spoken, ["Jump over the beams!"]);
});

test("Kaisinel beam call requires the confirmed Global Level 1 caster and fires once at cast", async () => {
  for (const [guideRegion, npcCode, entityId, expected] of [
    ["Global", 2980130, 101, ["Jump over the beams!"]],
    ["Global", 2980131, 101, []],
    ["Global", 2980139, 101, []],
    ["Global", 2980130, 202, []],
    ["KR", 2980130, 101, []],
    ["Global", null, 101, []],
  ]) {
    const h = await page({ registry: "real", nightmareBeam: true, stored: { guideRegion } });
    if (npcCode !== null) h.handlers.get("encounterBoss")(encounterSample(h, { npcCode, entityId, hpPercent: null }));
    for (const skill of [1607110, 1607150, 1607090]) {
      h.handlers.get("decoded:boss-cast")({ caster: 101, skill }, { at: h.now() });
    }
    assert.deepEqual(h.spoken, []);
    await h.emit("cast:1607060:kaisinel-s-illusion");
    await h.emit("cast:1607060:kaisinel-s-illusion");
    assert.deepEqual(h.spoken, expected);
    await h.advance(12054);
    h.handlers.get("decoded:boss-skill")({ caster: 101, skill: 1607060 }, { at: h.now() });
    assert.deepEqual(h.spoken, expected);
  }
});

test("Dramata Global calls distinguish observed Normal, Hard and Exploration maps", async () => {
  const rock = "cast:1805110:decaying-durvati";
  const tall = "cast:1805120:decaying-durvati";
  const helpers = ["use:1604330:decaying-durvati", "cast:1805115:decaying-durvati"];
  for (const [map, difficulty, rockLine] of [
    [600042, "normal", "Climb a rock!"], [610044, "hard", "Separate! One player per rock!"],
  ]) {
    const h = await page({ registry: "real" });
    h.handlers.get("decoded:boss-map")({ count: 1, map }, { at: h.now() });
    await h.advance();
    assert.equal(h.context().difficulty, difficulty);
    await h.emit("use:1605370:broodkeeper-nayatman");
    assert.equal(h.spoken.at(-1), "Separate, then reunite!");
    await h.emit("cast:1606200:manager-nasium");
    assert.equal(h.spoken.at(-1), "Hide behind a pillar!");
    await h.emit(rock);
    assert.equal(h.spoken.at(-1), rockLine);
    await h.emit("cast:1604230:decaying-durvati");
    assert.equal(h.spoken.at(-1), "Poison small eggs first. Keep rocks clear. Return to the boss after the fourth drop!");
    await h.emit("cast:1604330:decaying-durvati");
    assert.equal(h.spoken.at(-1), "Kill the small hatchlings first!");
    const count = h.spoken.length;
    for (const helper of helpers) await h.emit(helper);
    assert.deepEqual(h.spoken.slice(count), ["Watch the boss", "Watch the boss"]);
    await h.emit(tall);
    if (difficulty === "hard") assert.equal(h.spoken.at(-1), "Climb to the top of a three-step rock!");
    else assert.equal(h.spoken.at(-1), "Watch the boss");
  }
  const exploration = await page({ registry: "real" });
  exploration.handlers.get("decoded:boss-map")({ count: 1, map: 600041 }, { at: exploration.now() });
  await exploration.advance();
  for (const helper of helpers) await exploration.emit(helper);
  assert.deepEqual(exploration.spoken, ["Destroy the eggs before they hatch.", "Climb to the top of the stone pillar."]);
  const kr = await page({ registry: "real", stored: { guideRegion: "KR", guideCategory: "conquest", guideDifficulty: "hard" } });
  await kr.emit(rock);
  assert.equal(kr.spoken.at(-1), "Climb at least two levels up an edge rock. On Hard, one per rock.");
});

test("Dramata Global Conquest instructions require context and stay out of all ten Transcendence stages", async () => {
  const maps = [600043, 600044, 600045, 600046, 600047, 600048, 600049, 610041, 610042, 610043];
  const keys = [
    "use:1605370:broodkeeper-nayatman", "cast:1606200:manager-nasium",
    "cast:1604230:decaying-durvati", "cast:1604330:decaying-durvati",
    "cast:1805110:decaying-durvati", "cast:1805120:decaying-durvati",
    "use:1604330:decaying-durvati", "cast:1805115:decaying-durvati",
  ];
  async function expectNeutral(h) {
    for (const key of keys) {
      const call = h.data.calls.find(row => row.k === key);
      assert.equal(h.activation.resolve(call, h.context(), { uncertain: false }).eligible, false, key);
      await h.emit(key);
    }
    assert.deepEqual(h.spoken, Array(keys.length).fill("Watch the boss"));
  }
  for (const [index, map] of maps.entries()) {
    for (const stored of [{}, { guideCategory: "conquest", guideDifficulty: "hard" }]) {
      const h = await page({ registry: "real", stored });
      h.handlers.get("decoded:boss-map")({ count: 1, map }, { at: h.now() });
      await h.advance();
      assert.equal(h.context().category, "transcendence");
      assert.equal(h.context().stage, index + 1);
      await expectNeutral(h);
    }
  }
  for (const stored of [{}, { guideDifficulty: "hard" }, { guideCategory: "conquest" },
    { guideCategory: "transcendence", guideDifficulty: "hard" }]) {
    await expectNeutral(await page({ registry: "real", stored }));
  }
  const manual = await page({ registry: "real", stored: { guideCategory: "conquest", guideDifficulty: "hard" } });
  await manual.emit(keys[0]);
  assert.equal(manual.spoken.at(-1), "Separate, then reunite!");
});

test("Durvati fallback calls survive unknown maps and observed Global map variants", async () => {
  const keys = ["use:1604330:decaying-durvati", "cast:1805115:decaying-durvati", "cast:1805120:decaying-durvati"];
  const cases = [
    ...["en", "ko", "zh-Hant"].flatMap(locale => [null, 999999].map(map => ({ locale, map }))),
    { locale: "ko", region: "KR", map: 999999 },
    { map: 600043 },
    { map: 610043 },
    { map: 600041, difficulty: "hard" },
    { map: 600042, difficulty: "exploration" },
    { map: 610044, difficulty: "exploration" },
  ];
  for (const { locale = "en", region, map, difficulty } of cases) {
    const h = await page({ registry: "real", stored: {
      tellMeWhatToDo: false, style: "line", guideRegion: region, guideDifficulty: difficulty,
    } });
    h.handlers.get("language")(locale);
    assert.equal(h.context().region, region || "Global");
    if (map) {
      h.handlers.get("decoded:boss-map")({ count: 1, map }, { at: h.now() });
      await h.advance();
    }
    for (const key of keys) await h.emit(key);
    assert.deepEqual(h.spoken, keys.map(key => {
      const line = h.data.texts[h.data.calls.find(call => call.k === key).line];
      return line[locale] || line.en;
    }), `${locale} / ${map}`);
  }
});

test("Bosses tab includes the localized fair-play boundary", async () => {
  const h = await page();
  const bosses = source("index.html").match(/<section[^>]*id="pane-bosses"[\s\S]*?<\/section>/)?.[0];
  assert.match(bosses, /data-t="boundary">Only what the game shows a sighted player:/);
  for (const locale of locales) assert.ok(h.ui[locale].boundary.trim(), locale);
});

test("Dramata Global wording has ten locales and matching embedded Opus clips", async () => {
  const h = await page({ registry: "real" });
  const voice = source("voice.js");
  const clips = JSON.parse(voice.slice(voice.indexOf("{"), voice.lastIndexOf("}") + 1));
  const entries = h.registry.entries.filter(e => e.review.basis === "BC-DRAMATA.1 Global cue review");
  assert.equal(entries.length, 6);
  for (const entry of entries) {
    for (const text of [entry.text, entry.scopedText?.text].filter(Boolean)) {
      for (const locale of locales) assert.ok(text[locale]?.trim(), entry.k + " " + locale);
      assert.equal(Buffer.from(clips[text.en], "base64").toString("ascii", 0, 4), "OggS", text.en);
    }
  }
});


test("Global Normal Rahu and Ketu use their scoped text on existing cues", async () => {
  const h = await page({ registry: "real", stored: { guideRegion: "Global", guideCategory: "sanctuary", guideDifficulty: "normal" } });
  const expected = [
    ["cast:1802900:isolation-specialist-rahu", "Stack on the marked player. Rotate together!"],
    ["cast:1801970:abyssal-wings-ketu", "Stack the cones. Break a soul stone just before the hit!"],
    ["abnormal:18019631:abyssal-wings-ketu", "Dodge the south laser. Clear spirits northward, then regroup in the center!"],
  ];
  for (const [key, text] of expected) {
    await h.emit(key);
    assert.equal(h.spoken.at(-1), text);
    await h.advance();
  }
});

test("closed-game Test falls back on older hosts and respects native cancellation", async () => {
  const key = "cast:1805110:decaying-durvati";
  const old = await page({ registry: "real", running: false });
  const status = {};
  await old.runTest(status, old.engine.previewSample(key, "hard"));
  assert.equal(old.spoken.at(-1), "Separate! One player per rock!");
  assert.match(status.textContent, /Hard/);
  assert.deepEqual(old.saved, []);
  const cancelled = await page({
    registry: "real", running: false, nativePreview: async () => ({ status: "cancelled" }),
  });
  const cancelledStatus = {};
  await cancelled.runTest(cancelledStatus, cancelled.engine.previewSample(key, "normal"));
  assert.deepEqual(cancelled.spoken, []);
  assert.equal(cancelledStatus.textContent, undefined);
});

function renderCall(h, call) {
  return h.callRow(call, h.callDescription(call, h.context()), () => {});
}

test("Hard Ludra uses shared events only with the matching map and tracked boss for guidance", async () => {
  const h = await page({ registry: "real" });
  const orb = "use:1803200:eternal-ludra";
  const bingo = "use:1803010:eternal-ludra";
  const color = "use:1803360:eternal-ludra";
  const hardOrb = "Jump into blue orbs. Tank blocks red.";
  const map = (id) => h.handlers.get("decoded:boss-map")({ map: id, count: 1 }, { at: h.now() });
  const sample = (entityId = 101, npcCode = 2300290, at = h.now()) =>
    h.handlers.get("encounterBoss")({ encounterId: 1, entityId, npcCode, at, hpPercent: 25 });

  map(600083);
  const beforeSample = h.now();
  await h.advance();
  sample(101, 2301014);
  await h.emit(orb);
  assert.notEqual(h.engine.items()[0].text, hardOrb);
  await h.advance(1500);
  sample();
  const spawnedAt = h.now();
  await h.advance(4000);
  await h.emit(orb, { entity: 102 });
  assert.notEqual(h.engine.items()[0].text, hardOrb);
  const castAt = h.now();
  await h.advance(5);
  sample();
  await h.emit(orb, { at: castAt });
  assert.equal(h.engine.items()[0].text, hardOrb);
  await h.emit(color, { at: spawnedAt - 1 });
  assert.notEqual(h.engine.items()[0].text, "Stay on your color’s side. Jump blue orbs and rings. Tank blocks red.");
  await h.advance(1500);
  await h.emit(bingo);
  assert.equal(h.engine.items()[0].text, "Reveal tiles with area attacks. Gather on the safe tile.");
  await h.emit(color);
  assert.equal(h.engine.items()[0].text, "Stay on your color’s side. Jump blue orbs and rings. Tank blocks red.");

  h.handlers.get("encounterBoss")(null);
  await h.advance(1500);
  await h.emit(orb);
  assert.notEqual(h.engine.items()[0].text, hardOrb);
  await h.advance();
  map(600083);
  await h.advance();
  sample(101, 2300290, beforeSample);
  await h.emit(orb);
  assert.notEqual(h.engine.items()[0].text, hardOrb);

  await h.advance();
  map(600082);
  await scope(h, "Global", "sanctuary", ".guideDifficulty", "hard");
  await h.emit(bingo);
  assert.equal(h.engine.items()[0].text, "Reveal tiles, gather on the safe tile");
  await h.advance(1500);
  await scope(h, "Global", "sanctuary", ".guideDifficulty", "normal");
  await h.emit(orb);
  assert.equal(h.engine.items()[0].text, "Jump into blue orbs. Tank blocks red. Below 35%, stay on your color’s side.");
  await h.emit(bingo);
  assert.equal(h.engine.items()[0].text, "Reveal tiles, gather on the safe tile");
});

test("Ludra Bosses rows list the Normal and Hard wording in Auto without changing live selection", async () => {
  const h = await page({ registry: "real" });
  const allText = (element) => [element.textContent, ...element.children.flatMap(allText)].filter(Boolean);
  const row = (id) => allText(renderCall(h, h.data.calls.find((call) => call.id === id && call.b === "eternal-ludra")));
  const orb = row(1803200);
  assert(orb.some((text) => text.includes("Normal") && text.includes("Below 35%")));
  assert(orb.some((text) => text.includes("Hard") && text.endsWith("Tank blocks red.")));
  const bingo = row(1803010);
  assert(bingo.some((text) => text.includes("Normal") && text.includes("Reveal tiles, gather")));
  assert(bingo.some((text) => text.includes("Hard") && text.includes("area attacks")));
  await h.emit("use:1803010:eternal-ludra");
  assert.equal(h.engine.items()[0].text, "Reveal tiles, gather on the safe tile");
  await h.choose(".guideRegion", "KR");
  assert(!row(1803200).some((text) => text.includes("Tank blocks red.")));
});

test("Auto Ludra orb previews speak and send the chosen instruction without changing live fallback", async () => {
  const h = await page({ registry: "real" });
  await h.advance();
  const key = "use:1803200:eternal-ludra";
  const row = renderCall(h, h.data.calls.find(c => c.k === key));
  const descendants = element => [element, ...element.children.flatMap(descendants)];
  const controls = descendants(row).filter(element => ["btn play", "btn previewMode"].includes(element.className));
  const click = control => control.events.click({ preventDefault() {} });
  const assertOutput = text => {
    assert.equal(h.spoken.at(-1), text);
    assert.equal(h.widgetMessages.at(-1).items[0].text, text);
  };
  assert.deepEqual(controls.map(button => button.className), ["btn previewMode", "btn previewMode", "btn play"]);
  assert.ok(controls.every(button => button.type === "button"));
  assert.ok(controls.every(button => button.attributes.tabindex === undefined && button.tabIndex === undefined));
  assert.ok(descendants(row).every(element => !element.className?.split(" ").includes("scopeTag")));
  const orb = h.registry.entries.find(entry => entry.k === key);
  for (const [button, difficulty, text] of [
    [controls[0], h.ui.en.difficultyNormal, orb.text.en],
    [controls[1], h.ui.en.difficultyHard, orb.scopedText.text.en],
  ]) {
    assert.ok(button.title.startsWith(h.ui.en.previewCall + " · "));
    assert.ok(button.title.endsWith(" · " + difficulty + " · " + text));
    assert.equal(button.attributes["aria-label"], button.title);
  }
  click(controls.find(control => control.className === "btn play"));
  assertOutput("Watch the boss");
  click(controls.find(control => control.title.includes("Normal")));
  assertOutput("Jump into blue orbs. Tank blocks red. Below 35%, stay on your color’s side.");
  click(controls.find(control => control.title.includes("Hard")));
  assertOutput("Jump into blue orbs. Tank blocks red.");
  await h.advance(5001);
  await h.emit(key);
  assertOutput("Watch the boss");
  assert.equal(h.saved.length, 0);

  h.handlers.get("language")("de");
  const localizedRow = renderCall(h, h.data.calls.find(c => c.k === key));
  const hardButton = descendants(localizedRow).filter(element => element.className === "btn previewMode")[1];
  assert.ok(hardButton.title.startsWith(h.ui.de.previewCall + " · "));
  assert.ok(hardButton.title.endsWith(" · " + h.ui.de.difficultyHard + " · " + orb.scopedText.text.de));
  assert.equal(hardButton.attributes["aria-label"], hardButton.title);
});

test("explicit previews remain available across configured difficulty, map, and stage", async () => {
  const h = await page({ registry: "real", stored: { guideDifficulty: "exploration" } });
  const descendants = element => [element, ...element.children.flatMap(descendants)];
  const controls = key => descendants(renderCall(h, h.data.calls.find(c => c.k === key)))
    .filter(element => ["btn play", "btn previewMode"].includes(element.className));
  const play = (options, label, text) => {
    const button = options.find(control => control.title.includes(label));
    assert.ok(button, label);
    button.events.click({ preventDefault() {} });
    assert.equal(h.spoken.at(-1), text);
    assert.equal(h.widgetMessages.at(-1).items[0].text, text);
  };
  h.handlers.get("decoded:boss-map")({ map: 600083, count: 1 }, { at: h.now() });
  await h.advance();
  const orb = controls("use:1803200:eternal-ludra");
  const original = h.registry.entries.find(e => e.k === "use:1803200:eternal-ludra");
  play(orb, "Normal", original.text.en);
  play(orb, "Hard", original.scopedText.text.en);
  const berk = controls("cast:1800053:ultimate-berk");
  play(berk, "Normal", "Stay behind the rock");
  play(berk, "Hard", "Stay behind the glowing rock.");
  assert.equal(h.prefs().guideDifficulty, "exploration");
  await h.choose(".guideRegion", "KR");
  await h.choose(".guideDifficulty", "normal");
  const atiel = controls("use:1801460:atiel");
  play(atiel, "Stage 1, 2, 3, 4, 5, 6", "Chained: run away from your partner");
  play(atiel, "Stage 7, 8, 9, 10", "Linked to the central player? Move away from them.");
  assert.equal(h.prefs().guideDifficulty, "normal");
});

test("Hard Ludra tiles guidance has distinct text in all ten locales and an existing English clip", async () => {
  const h = await page({ registry: "real" });
  const tiles = h.registry.entries.find(entry => entry.k === "use:1803010:eternal-ludra");
  for (const locale of locales) {
    assert.ok(tiles.scopedText.text[locale]?.trim(), locale);
    assert.notEqual(tiles.scopedText.text[locale], tiles.text[locale], locale);
  }
  const voice = vm.runInNewContext(source("voice.js") + "\nwindow.BOSS_VOICE", { window: {} });
  assert.equal(Buffer.from(voice[tiles.scopedText.text.en], "base64").subarray(0, 4).toString(), "OggS");
});
