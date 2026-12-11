// Quick checks for the codes the Planner and the Dais pass to each other. Run: node sun/tests/sun-check.mjs
import { createRequire } from "module";
import fs from "fs";
const require = createRequire(import.meta.url);
globalThis.SunEngine = require("../src/engine.js");
const C = require("../src/codes.js");
const E = globalThis.SunEngine;
const D = Function(fs.readFileSync(new URL("../src/data.js", import.meta.url), "utf8") + "; return DEFAULTS;")();
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log("FAIL", m); } else console.log("ok  ", m); };

// action codes: made by the Planner, read by the engine
const code = C.makeSlip({ kind: "TRD", period: "P2", turn: 1, c: "USA", id: "ABC234", body: "to=CHN;give=E3;get=F2" });
const s = E.parseSlip(code); ok(s.to === "CHN" && s.give.E === 3 && s.get.F === 2 && !s.signed, "trade code round trip");
let threw = false; try { E.parseSlip(code.replace("E3", "E9")); } catch { threw = true; } ok(threw, "edited code is caught by its check");
ok(E.parseSlip("SUN1|TRD|P2|1|USA|OLD123|to=CHN;give=E3;get=F2").to === "CHN", "old codes without a check still read");
const signed = C.makeSlip({ kind: "UPG", period: "P2", turn: 1, c: "USA", id: "X1", body: "eng=T;from=3;to=4;pay=E8,W8", pin: "4821" });
ok(E.parseSlip(signed, () => "4821").signed === true, "PIN-signed code is marked signed");
threw = false; try { E.parseSlip(signed, () => "1111"); } catch { threw = true; } ok(threw, "wrong PIN is caught");
const say = "Launch a satellite; share | 100% \"data\"";
const dir = C.makeSlip({ kind: "DIR", period: "P2", turn: 1, c: "USA", id: "D1", body: "with=JPN;give=T2;say=" + encodeURIComponent(say).replace(/%20/g, "+") });
ok(E.parseSlip(dir).say === say, "directive text survives");
ok(C.findSlips("1\t12/11/26\tme@x.org\t" + code + " " + dir + "\n").length === 2, "codes found inside a Form row");

// turn code: made by the Dais, read by the Planner
const g = E.create(D.P2); const st = g.replay([{ type: "advance", id: "1" }]).state;
const tc = C.stateCode(g.stateCode(st), { formLink: "https://forms.office.com/x?id=1&r9=CODE", room: "ab12cd34", pins: true, applied: ["A1"], open: ["B2"], rejected: ["C3"], resolutions: [{ n: 2, title: "Clean seas" }], map: { regions: { UKR: { holder: "RUS" } }, markers: [], areas: [] } });
const b = C.parseState("Turn 1 code:\n" + tc.slice(0, 500) + "\n" + tc.slice(500) + " ​");
ok(b.turn === 1 && Object.keys(b.countries).length === 34 && b.countries.USA.pop === 34, "turn code round trip, even with a line break in it");
ok(b.formLink.endsWith("CODE") && b.room === "ab12cd34" && b.pins && b.applied.has("A1") && b.open.has("B2") && b.rejected.has("C3"), "turn code extras");
ok(b.resolutions[0].title === "Clean seas" && b.map.regions.UKR.holder === "RUS", "resolutions and map edits");
threw = false; try { C.parseState(tc.slice(0, tc.length - 40)); } catch { threw = true; } ok(threw, "cut-off turn code is caught");
// SUN2 (JSON) turn code, and the older formats still read
const ex = { formLink: "https://forms.office.com/x?id=1&r9=CODE", room: "ab12cd34", pins: true, applied: ["A1"], open: ["B2"], rejected: ["C3"], resolutions: [{ n: 2, title: "Clean seas \"ok\" | é" }], map: { regions: { UKR: { holder: "RUS" } }, markers: [], areas: [] }, mil: { o: { "UKR-1": "RUS" }, u: [{ id: "u1", c: "RUS", prov: "UKR-1", n: 3, type: "army" }] } };
const sun2 = C.stateCode(g.stateCode(st), ex, { format: "SUN2" }), sun1 = C.stateCode(g.stateCode(st), ex, { format: "SUN1" });
ok(/^SUN2:[A-Za-z0-9_-]+\.[0-9A-Z]{4}$/.test(sun2), "stateCode still makes SUN2 on request");
const plain = (x) => JSON.stringify(x, (k, v) => (v instanceof Set ? [...v].sort() : v));
const b2 = C.parseState("Turn 1:\n" + sun2.slice(0, 700) + "\n" + sun2.slice(700) + " ​\nthanks");
ok(b2.checked && b2.turn === 1 && Object.keys(b2.countries).length === 34 && b2.countries.USA.pop === 34 && b2.resolutions[0].title === ex.resolutions[0].title && b2.mil.u[0].prov === "UKR-1", "SUN2 round trip (line breaks, text after it)");
ok(plain(b2) === plain(C.parseState(sun1)), "SUN2 and SUN1 give the same turn");
const oldCode = C.stateCode(g.stateCode(st), { ...ex, mil: undefined }, { format: "SUN1" }); // as older dais pages made it
const old = C.parseState(oldCode.slice(0, 400) + "\n" + oldCode.slice(400)); ok(oldCode.startsWith("SUN1|STATE|") && old.turn === 1 && old.mil === null && old.room === "ab12cd34" && old.checked, "old SUN1 codes still parse (no mil)");
ok(C.parseState(sun1).mil.o["UKR-1"] === "RUS", "SUN1 W= field read as mil");
ok(C.parseState(g.stateCode(st)).turn === 1 && C.parseState(g.stateCode(st)).mil === null, "plain engine SUN1 code still parses");
const j = C.turnJson(g.stateCode(st), ex);
const bj = C.parseState("here:\n" + JSON.stringify(j, null, 2).replace(/"app"/, "“app”"));
ok(!bj.checked && plain({ ...bj, checked: true }) === plain(b2), "plain JSON pasted directly parses (even with curly quotes)");
const verbose = { ...j, cols: undefined, countries: Object.fromEntries(Object.entries(b2.countries)) };
ok(plain({ ...C.parseState(JSON.stringify(verbose)), checked: true }) === plain(b2), "JSON with countries written out in full parses");
for (const cut of [sun2.slice(0, sun2.length - 2), sun2.slice(0, sun2.length - 5), sun2.slice(0, 900), sun2.slice(0, 900) + sun2.slice(-5)]) { threw = false; try { C.parseState(cut); } catch { threw = true; } ok(threw, "cut-off SUN2 is caught (" + cut.length + " of " + sun2.length + ")"); }
threw = false; try { C.parseState(sun2.replace(/.(?=.{20}\.)/, (ch) => (ch === "A" ? "B" : "A"))); } catch { threw = true; } ok(threw, "edited SUN2 is caught");
ok(C.hasState(sun2) && C.hasState(tc) && C.hasState(JSON.stringify(j)) && !C.hasState("hello"), "paste detection");
// The default turn code (Dec 11): plain compact JSON with its check inside, k.
const jc = C.stateCode(g.stateCode(st), { ...ex, dais: "d7k2p9", resolutions: [{ n: 2, title: "Clean seas \"ok\" | é it's <b> & \\ end\\" }] });
const jo = JSON.parse(jc);
ok(jc.startsWith('{"app":"sun-turn","v":2,') && /^[\x20-\x7e]+$/.test(jc) && !/'/.test(jc) && /^[0-9A-Z]{4}$/.test(jo.k), "stateCode makes compact ASCII JSON with a check by default");
const bjc = C.parseState(jc);
ok(bjc.checked && bjc.dais === "d7k2p9" && bjc.resolutions[0].title === "Clean seas \"ok\" | é it's <b> & \\ end\\" && plain({ ...bjc, dais: null, resolutions: [] }) === plain({ ...b2, resolutions: [] }), "JSON turn code round trip (same turn as SUN2, dais id, odd title)");
const teams = (t) => t.replace(/"/g, (q, i) => (i % 3 ? "“" : "”")).replace(/'/g, "’"); // Teams curls quotes
const wrapped = "Turn 1 code:\n" + teams(jc.slice(0, 333)) + "\n" + teams(jc.slice(333, 1201)) + "\r\n" + teams(jc.slice(1201)) + "\u200b\nthanks {x}";
ok(C.hasState(wrapped) && C.parseState(wrapped).checked && C.parseState(wrapped).countries.USA.pop === 34, "JSON turn code with curly quotes, line breaks and text around it");
ok(C.hasState("{“app”:“sun-\nturn”"), "paste detection: curly quotes and a line break inside sun-turn");
for (const cut of [jc.slice(0, jc.length - 1), jc.slice(0, jc.length - 30), jc.slice(0, 900), jc.slice(0, 900) + jc.slice(-30)]) { threw = false; try { C.parseState(cut); } catch { threw = true; } ok(threw, "cut-off JSON turn code is caught (" + cut.length + " of " + jc.length + ")"); }
threw = false; try { C.parseState(jc.replace('"ghg":', '"ghg":1')); } catch { threw = true; } ok(threw, "edited JSON turn code is caught by k");
ok(!C.parseState(JSON.stringify({ ...jo, k: undefined })).checked, "JSON without k still loads, unchecked");
console.log("     turn code length, 34 countries, P2 turn 1: JSON " + C.stateCode(g.stateCode(st)).length + " vs SUN2 " + C.stateCode(g.stateCode(st), {}, { format: "SUN2" }).length + " vs SUN1 " + C.stateCode(g.stateCode(st), {}, { format: "SUN1" }).length + "; with extras " + sun2.length + " vs " + sun1.length);

// map military (Dec 11): unit types, starting troops (bases and mercenaries were removed the same day)
for (const [f, v] of [["provinces-data.js", "SUN_PROVINCES"], ["cities-data.js", "SUN_CITIES"], ["mil-geo-data.js", "SUN_MIL_GEO"]]) globalThis[v] = Function(fs.readFileSync(new URL("../src/" + f, import.meta.url), "utf8") + ";return " + v)();
require("../src/map.js");
{
  const adv = (n) => Array.from({ length: n }, (_, i) => ({ type: "advance", id: "a" + i }));
  // old games: no starting troops, deploy and move, replay unchanged
  const og = E.create(D.P2), oldEvents = [...adv(3), { type: "deploy", id: "d1", c: "USA", prov: "USA-1", n: 3 }, { type: "move", id: "m1", unit: "u1", to: "USA-7" }];
  const os = og.replay(oldEvents); ok(!os.broken.length && os.state.units.length === 1 && os.state.units[0].prov === "USA-7" && !os.state.milOn, "old game replays the same (deploy and move)");
  const ost = og.replay([...oldEvents, { type: "startTroops", id: "s1" }]).state;
  ok(ost.milOn && !ost.bases && ost.units.filter((u) => u.c === "USA").reduce((t, u) => t + u.n, 0) === 5, "Place starting troops on an old game: USA tops up to 5 infantry, no bases");
  // new games
  const ng = E.create({ ...D.P2, settings: { startTroops: true } }), s0 = ng.replay([]).state;
  const sumOf = (st, c) => st.units.filter((u) => u.c === c).reduce((t, u) => t + u.n, 0);
  ok(!s0.bases && s0.units.every((u) => u.type === "inf") && sumOf(s0, "USA") === 5 && sumOf(s0, "CHN") === Math.min(16, s0.countries.CHN.hold.D) && sumOf(s0, "FSM") === Math.min(2, s0.countries.FSM.hold.D), "new game: infantry from population, no bases (USA 5; CHN 16 and FSM 2, capped by their Military)");
  ok(s0.units.filter((u) => u.c === "CHN").length > 1 && s0.units.some((u) => u.c === "USA" && u.prov === "USA-7"), "starting infantry spread in battalions, capital first");
  ok(!E.MIL.bases && !E.MIL.merc && !E.MIL.outposts && Object.keys(E.MIL.units).join() === "inf,tank,air,ship,sub", "MIL table: unit types only");
  let ev = [...adv(3), ...["USA", "MEX"].map((c) => ({ type: "adjust", id: "g" + c, c, delta: { G: 20, E: 20, T: 20, D: 10 }, reason: "test" }))], id = 0; const go = (e) => { ev.push({ id: "x" + (++id), ...e }); return ng.replay(ev); };
  const g0 = ng.replay(ev).state.countries.USA.hold.G, t0 = ng.replay(ev).state.countries.USA.hold.T;
  let r = go({ type: "deploy", c: "USA", prov: "USA-6", unitType: "tank", n: 2 }); const tank = r.state.units.find((u) => u.type === "tank");
  ok(!r.broken.length && tank && tank.prov === "USA-6" && tank.n === 2 && r.state.countries.USA.hold.G === g0 - 2, "deploy 2 tanks inland without a base (1 goods each)");
  r = go({ type: "deploy", c: "USA", prov: "USA-6", unitType: "ship", n: 1 }); ok(r.broken.length === 1 && /coastal/.test(r.broken[0].error), "no warships inland"); ev.pop();
  r = go({ type: "deploy", c: "USA", prov: "USA-9", unitType: "ship", n: 2 }); const ship = r.state.units.find((u) => u.type === "ship"); ok(!r.broken.length && ship && ship.prov === "USA-9", "deploy 2 warships on the coast without a base");
  r = go({ type: "deploy", c: "USA", prov: "USA-9", unitType: "sub", n: 1 }); ok(!r.broken.length && r.state.countries.USA.hold.T === t0 - 1, "deploy a submarine (1 tech)");
  r = go({ type: "deploy", c: "USA", prov: "USA-6", unitType: "air", n: 1 }); ok(!r.broken.length && r.state.units.some((u) => u.type === "air" && u.prov === "USA-6"), "deploy aircraft inland");
  r = go({ type: "deploy", c: "USA", prov: "MEX-1", unitType: "inf", n: 1 }); ok(r.broken.length === 1, "can't deploy in a province you don't hold"); ev.pop();
  r = go({ type: "deploy", c: "USA", prov: "USA-6", unitType: "inf", n: 999 }); ok(r.broken.length === 1, "deploy capped by Military not on the map"); ev.pop();
  r = go({ type: "move", unit: ship.id, to: "USA-6" }); ok(r.broken.length === 1, "ships can't go inland"); ev.pop();
  r = go({ type: "move", unit: ship.id, to: "GBR-3" }); ok(r.broken.length === 1, "warships can't cross the Atlantic in one move (190 by sea, range 150)"); ev.pop();
  r = go({ type: "move", unit: ship.id, to: "USA-7" }); ok(!r.broken.length && r.state.units.find((u) => u.id === ship.id).prov === "USA-7", "warships sail along the coast");
  r = go({ type: "move", unit: tank.id, to: "MEX-2" }); ok(r.broken.length === 1, "tanks move 2 provinces through held ones only"); ev.pop();
  const mapStr = ng.milOf(r.state); ok(/~tank/.test(mapStr.u) && /~ship/.test(mapStr.u) && !mapStr.b && !/\*/.test(mapStr.u), "turn code carries unit types, no bases or merc suffix");
  const parsed = SunMap.units(mapStr); ok(parsed.some((u) => u.type === "ship" && u.c === "USA") && SunMap.units({ u: "USA-3:4,RUS-1:2@USA" }).length === 2, "SunMap.units reads the new and old strings");
  const oldMerc = SunMap.units({ u: "MEX-1:3@MEX*3,LBY-4:2@SDN~tank*4" }); ok(oldMerc.length === 2 && oldMerc.every((u) => !u.merc && !u.until) && oldMerc[1].type === "tank", "old turn codes with a merc *until suffix still parse");
  // attack: tanks take a province
  const ae = [...ev, { type: "setOwner", id: "o1", prov: "MEX-2", c: "MEX" }];
  const usaProvNextToMex = SUN_PROVINCES.provinces.find((p) => p.c === "USA" && p.n.includes("MEX-2"));
  const at = ng.replay([...ae, { type: "move", id: "mv", unit: tank.id, to: usaProvNextToMex.id, override: true }, { type: "attack", id: "k1", attacker: "USA", defender: "MEX", committed: 2, attackerLoss: 0, defenderLoss: 0, attackerWins: true, units: [tank.id], toProv: "MEX-2" }]);
  ok(!at.broken.length && at.state.provOwner["MEX-2"] === "USA" && at.state.units.find((u) => u.id === tank.id).prov === "MEX-2", "tanks win and take the province");
  // a game file saved with bases and mercenaries still opens: those events are skipped with a note
  const yesterday = [...adv(3), { type: "adjust", id: "y0", c: "USA", delta: { G: 20, E: 20, T: 20 }, reason: "test" },
    { type: "buildBase", id: "y1", c: "USA", city: "New York", kind: "naval" }, { type: "upgradeBase", id: "y2", c: "USA", city: "Washington", kind: "army" },
    { type: "mobilize", id: "y3", c: "USA", city: "Washington", unitType: "tank", n: 2 }, { type: "hireMerc", id: "y4", c: "MEX", outpost: "M11", n: 3 },
    { type: "deploy", id: "y5", c: "USA", prov: "USA-9", unitType: "ship", n: 1 }, { type: "advance", id: "y6" }];
  const yr = ng.replay(yesterday), yg = ng.replay(yesterday.filter((e) => !/Base|mobilize|hireMerc/.test(e.type))).state;
  ok(!yr.broken.length && yr.state.notes.filter((t) => /Skipped an old action/.test(t)).length === 4 && yr.state.turn === 2 && yr.state.units.some((u) => u.type === "ship") && !yr.state.units.some((u) => u.type === "tank" || u.merc)
    && JSON.stringify(yr.state.countries) === JSON.stringify(yg.countries), "old bases/mercs/mobilize events replay as no-ops with a note; nothing else changes");
}

// action codes as JSON
ok(C.readActionsJson(C.actionsJson([code, dir])).length === 2 && C.readActionsJson("SUN1|X") === null, "action codes JSON");

// dais game file
const oldGame = { config: D.P2, events: [{ type: "advance", id: "a1" }], seq: 1, inbox: [] };
const rg = C.readGameFile(JSON.stringify(oldGame)); ok(rg.config.period === D.P2.period && rg.events.length === 1 && rg.seq === 1 && !("app" in rg), "old dais game file loads");
const ng = C.readGameFile(JSON.parse(JSON.stringify(C.gameFile(oldGame)))); ok(ng.seq === 1 && !("app" in ng) && !("savedAt" in ng) && C.gameFile(oldGame).app === "sun-dais-game", "new game file round trip");
ok(C.readGameFile({ config: D.P2, events: [{ type: "advance", id: "a7" }] }).seq === 7, "game file with no seq gets one");
for (const bad of ["nope", { events: [] }, { app: "sun-planner", config: {}, events: [] }, []]) { threw = false; try { C.readGameFile(bad); } catch { threw = true; } ok(threw, "not a game file is refused"); }

// planner file
const v2 = { period: "P3", country: "USA", mine: null, board: { period: "P3", turn: 2, phase: "TRADE", ghg: 4, countries: { USA: { hold: {}, lvl: {}, crisis: 0 } }, pasted: "2026-01-01" } };
const p2 = C.readPlannerFile(JSON.stringify(v2)); ok(p2.period === "P3" && p2.country === "USA" && Array.isArray(p2.plan) && Array.isArray(p2.board.applied) && p2.board.turn === 2, "old sun-planner-v2 state migrates");
const pf = C.plannerFile({ ...p2, plan: [{ id: "X" }] }); const p3 = C.readPlannerFile(JSON.stringify(pf));
ok(pf.app === "sun-planner" && pf.v === 3 && p3.plan[0].id === "X" && !("app" in p3), "planner file round trip");
threw = false; try { C.readPlannerFile(C.gameFile(oldGame)); } catch { threw = true; } ok(threw, "dais file refused by the Planner");
ok(C.formUrl("https://forms.office.com/Pages/ResponsePage.aspx?id=AB&r1a2=CODE", "SUN1|X") === "https://forms.office.com/Pages/ResponsePage.aspx?id=AB&r1a2=SUN1%7CX", "pre-filled Form link");
ok(C.formUrl("https://forms.office.com/x?id=AB&r1=%22CODE%22", "A B") === "https://forms.office.com/x?id=AB&r1=%22A%20B%22", "pre-filled link with quotes");

// demography was removed (Dec 11, parent): old game files with policy events still replay, the event skipped
{
  const e = E.create(D.P2), evs = [{ type: "advance", id: "a" }, { type: "policy", id: "p", c: "JPN", policy: "one-child", on: true }, { type: "advance", id: "b" }];
  const r = e.replay(evs), plainR = e.replay([evs[0], evs[2]]);
  ok(!r.broken.length && r.state.notes.some((t) => /demographics is no longer/.test(t)) && e.stateCode(r.state) === e.stateCode(plainR.state), "old policy event is skipped");
  ok(C.parseState(C.stateCode(e.stateCode(r.state), { demog: { JPN: [1, 1, 0.3] } })).demog.JPN[0] === 1, "turn codes with demography from older dais pages still read");
}
// maintenance population scale (Dec 11 balance option): default is the written rule
{
  const run = (upk) => { const cf = JSON.parse(JSON.stringify(D.P2)); if (upk) cf.settings = { ...(cf.settings || {}), upkeepPop: upk }; const e = E.create(cf); return { e, st: e.replay([1, 2, 3].map((i) => ({ type: "advance", id: "u" + i }))).state }; };
  const all = run(), sq = run("sqrt"), hm = run("per100M");
  ok(all.st.countries.CHN.owed === 420 && all.st.countries.CHN.crisis, "default upkeep: China owes 420 (median 3 × 140) and goes into crisis");
  ok(sq.st.countries.CHN.owed === 36 && !sq.st.countries.CHN.crisis && !sq.st.countries.USA.crisis, "square root upkeep: China owes 36 and can pay");
  ok(hm.st.countries.CHN.owed === 42 && E.upkeepScale(3, "per100M") === 1 && E.upkeepScale(0, "sqrt") === 0, "per 100 million upkeep");
  const tcU = C.stateCode(sq.e.stateCode(sq.st), { upk: "sqrt" });
  ok(C.parseState(tcU).upk === "sqrt" && C.parseState(C.stateCode(all.e.stateCode(all.st), { upk: "all" })).upk === null, "upkeep scale rides in the turn code only when it isn't the default");
}
// lowering an engine (Dec 11, parent): gives back 75% of what those levels cost
{
  const e = E.create(D.P2), base = [{ type: "advance", id: "d0" }];
  const lv0 = e.replay(base).state.countries.DEU.levels.F;
  const up = { type: "upgrade", id: "d1", c: "DEU", eng: "F", to: lv0 + 1, pay: { L: (lv0 + 1) ** 2 - 1, E: 1 }, override: true };
  const r0 = e.replay(base).state.countries.DEU, r1 = e.replay([...base, up]).state.countries.DEU;
  const r2 = e.replay([...base, up, { type: "upgrade", id: "d2", c: "DEU", eng: "F", to: lv0, override: true }]);
  const back = Math.floor(0.75 * (lv0 + 1) ** 2), x = r2.state.countries.DEU;
  ok(!r2.broken.length && x.levels.F === lv0 && (x.hold.L - r1.hold.L) + (x.hold.E - r1.hold.E) === back && x.hold.L - r1.hold.L >= x.hold.E - r1.hold.E, "lowering gives back 75%, split like it was paid");
  ok(r2.state.notes.some((t) => /lowered its/.test(t)), "lowering is noted");
  const h = e.replay([...base, { type: "upgrade", id: "d3", c: "USA", eng: "E", to: e.replay(base).state.countries.USA.levels.E - 1, override: true }]);
  const lvU = e.replay(base).state.countries.USA.levels.E;
  if (lvU > 1) { const got = (h.state.countries.USA.hold.L - e.replay(base).state.countries.USA.hold.L) + (h.state.countries.USA.hold.T - e.replay(base).state.countries.USA.hold.T); ok(!h.broken.length && got === Math.floor(0.75 * lvU * lvU), "lowering with no record splits half and half"); }
  const lowest = Object.entries(r0.levels).find(([, l]) => l === 1);
  if (lowest) { const b = e.replay([...base, { type: "upgrade", id: "d4", c: "DEU", eng: lowest[0], to: 0, override: true }]); ok(b.broken.length === 1, "can't lower below level 1"); }
  const lim = e.replay([...base, up, { type: "upgrade", id: "d2", c: "DEU", eng: "F", to: lv0, override: true }]).state.countries.DEU.raised;
  ok(lim === 1, "lowering doesn't use up the levels-per-turn limit");
}
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
