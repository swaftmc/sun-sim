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
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
