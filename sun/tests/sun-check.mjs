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
ok(C.formUrl("https://forms.office.com/Pages/ResponsePage.aspx?id=AB&r1a2=CODE", "SUN1|X") === "https://forms.office.com/Pages/ResponsePage.aspx?id=AB&r1a2=SUN1%7CX", "pre-filled Form link");
ok(C.formUrl("https://forms.office.com/x?id=AB&r1=%22CODE%22", "A B") === "https://forms.office.com/x?id=AB&r1=%22A%20B%22", "pre-filled link with quotes");
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
