// SUN codes: everything the Planner and the Dais pass to each other, in one place.
//
//   Planner -> Dais   action codes   SUN1|KIND|PERIOD|TURN|ISO3|ID|body|CHECK   (one or more, space-separated)
//   Dais -> Planner   turn code      {"app":"sun-turn","v":2,...,"k":"CHECK"}   (plain JSON, made now)
//                                    SUN2:<base64url of JSON>.CHECK   (Dec 2026, still read)
//                                    SUN1|STATE|PERIOD|TURN|PHASE|GHG|rows|END<n>|F=..|V=..|R=..|O=..|X=..|K=CHECK   (older, still read)
//
// SUN2 JSON ("sun-turn", v 2): { app, v, period, turn, phase, ghg, cols: { hold: "EGFTDWL", lvl: "EGFTD" },
//   countries: { ISO3: [[hold...], [lvl...], crisisUntil, population] }, formLink?, room?, pins?, map?,
//   resolutions?: [{ n, title }], applied?: [ids], open?: [ids], rejected?: [ids],
//   mil?: { o: { provinceId: ownerISO3 }, u: [{ id, c, prov, n, type }] },
//   demog?: { ISO3: [population, workingAge, over65, ...policyIds] }, dais?: id, k?: CHECK }
//   (mil: changed province owners and military units; dais: which dais made it, so a Planner stays with that one)
// countries may also be written out in full ({ hold: { E, G, ... }, lvl: { E, ... }, crisis, pop }); both read the same.
// The turn code is that JSON, compact, with k = check4 over the JSON of everything else (k left out). It's written in
// plain ASCII: every non-ASCII character and every ' " < > & inside a string is a \u escape, so the only quotes are
// JSON's own. Teams can curl those (“ ”) and wrap lines; the reader undoes both before checking k. SUN2 wrapped the
// same JSON in base64url; it still reads. JSON with no k (typed or edited by hand) loads too, unchecked.
//
// SUN1 rows: ISO3:E,G,F,T,D,W,L:lvE,lvG,lvF,lvT,lvD:crisisUntil:population;...
// F = Microsoft Form pre-filled link (base64url), V = open resolutions (n~title64,...),
// R = action IDs the dais applied this turn, O = trade offers still waiting for the partner, X = rejected action IDs,
// W = military map (base64url JSON, same as SUN2's mil), Y = demography (base64url JSON, same as SUN2's demog). Every field after END<n> is optional, so a plain engine turn code still loads.
//
// Files: the dais's game file is JSON { app: "sun-dais-game", v: 2, savedAt, config, events, seq, inbox? } (older files
// without app/v/savedAt still load: readGameFile). The Planner's file is { app: "sun-planner", v: 3, savedAt, ...state }
// (readPlannerFile also takes the older "sun-planner-v2" shape). Action codes stay SUN1 pipe codes; the dais also
// takes them as JSON { app: "sun-actions", codes: [...] } (readActionsJson).
(function (root) {
  const E = root.SunEngine || (typeof require !== "undefined" ? require("./engine.js") : null);
  const ORDER = ["E", "G", "F", "T", "D", "W", "L"], ENG = ["E", "G", "F", "T", "D"];

  // Text copied out of Teams, Excel or Forms picks up line breaks, bullets, zero-width spaces and quotes.
  const clean = (t) => String(t || "").replace(/[​-‍⁠﻿]/g, "").replace(/ /g, " ");

  const b64e = (s) => { const b = new TextEncoder().encode(String(s)); let bin = ""; for (const x of b) bin += String.fromCharCode(x); return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
  const b64d = (s) => { const bin = atob(String(s).replace(/-/g, "+").replace(/_/g, "/")); return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))); };

  // ----- action codes (Planner -> Dais) -----
  const newId = () => { let s = ""; const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; const r = crypto.getRandomValues(new Uint8Array(6)); for (const x of r) s += a[x % a.length]; return s; };
  function makeSlip({ kind, period, turn, c, id, body, pin }) {
    const base = ["SUN1", kind, period, turn, c, id || newId(), body].join("|");
    return base + "|" + E.check4(pin ? base + "#" + pin : base);
  }
  // Every action code inside some text: a Form row, a whole Excel sheet, a chat message.
  function findSlips(text) {
    const t = clean(text);
    return [...t.matchAll(/SUN1\|(?:TRD|MNT|OFR|DIR|UPG)\|[^\s"]+/g)].map((m) => m[0]);
  }

  // ----- action codes as JSON (optional) -----
  const actionsJson = (codes) => JSON.stringify({ app: "sun-actions", v: 1, codes: [...codes] });
  // The codes inside a pasted { "app": "sun-actions", "codes": [...] }, or null if the text isn't that.
  function readActionsJson(text) {
    const t = clean(text).replace(/[“”]/g, '"'), a = t.indexOf("{"), z = t.lastIndexOf("}");
    if (a < 0 || z < a || !t.includes("sun-actions")) return null;
    let o; try { o = JSON.parse(t.slice(a, z + 1)); } catch { return null; }
    if (!o || o.app !== "sun-actions" || !Array.isArray(o.codes)) return null;
    return o.codes.map(String).flatMap(findSlips);
  }

  // ----- turn code (Dais -> Planner) -----
  const HOLD_COLS = ORDER.join(""), LVL_COLS = ENG.join("");
  // An engine turn code (SUN1|STATE|..., no extras) as the parts the JSON needs.
  function engineParts(engineCode) {
    const p = clean(engineCode).replace(/\s+/g, "").split("|");
    if (p[0] !== "SUN1" || p[1] !== "STATE" || p.length < 7) throw Error("Not an engine turn code.");
    return { period: p[2], turn: Number(p[3]), phase: p[4], ghg: Number(p[5]), countries: readRows(p[6]) };
  }
  function readRows(rows) {
    const countries = {};
    for (const row of rows.split(";")) {
      if (!row) continue;
      const [c, h = "", l = "", cr, pop] = row.split(":");
      const hv = h.split(",").map(Number), lv = l.split(",").map(Number);
      if (hv.length !== 7 || lv.length !== 5 || [...hv, ...lv].some((x) => !Number.isFinite(x))) throw Error("The turn code is damaged near " + c + ". Copy it again.");
      countries[c] = { hold: Object.fromEntries(ORDER.map((k, i) => [k, hv[i]])), lvl: Object.fromEntries(ENG.map((k, i) => [k, lv[i]])), crisis: Number(cr) || 0, pop: pop === undefined || pop === "" ? null : Number(pop) };
    }
    return countries;
  }
  // The turn as a JSON object (the SUN2 payload).
  function turnJson(engineCode, extras = {}) {
    const e = engineParts(engineCode);
    const o = { app: "sun-turn", v: 2, period: e.period, turn: e.turn, phase: e.phase, ghg: e.ghg, cols: { hold: HOLD_COLS, lvl: LVL_COLS }, countries: {} };
    for (const [c, x] of Object.entries(e.countries)) o.countries[c] = [ORDER.map((k) => x.hold[k]), ENG.map((k) => x.lvl[k]), x.crisis, x.pop];
    if (extras.formLink) o.formLink = String(extras.formLink);
    if (extras.room) o.room = String(extras.room).replace(/[^a-z0-9]/gi, "");
    if (extras.pins) o.pins = true;
    if (extras.map) o.map = extras.map;
    if (extras.resolutions?.length) o.resolutions = extras.resolutions.map((r) => ({ n: r.n, title: r.title || "" }));
    for (const k of ["applied", "open", "rejected"]) if (extras[k]?.length) o[k] = [...extras[k]];
    if (extras.mil) o.mil = extras.mil;
    if (extras.dais) o.dais = String(extras.dais).replace(/[^a-z0-9]/gi, "").slice(0, 24);
    if (extras.demog) o.demog = extras.demog;
    if (extras.upk === "sqrt" || extras.upk === "per100M") o.upk = extras.upk; // maintenance population scale, when not the written rule
    return o;
  }
  // Compact JSON in plain ASCII: what Teams can't change by accident.
  const asciiJson = (o) => JSON.stringify(o).replace(/\\\\|\\"|[\u007f-\uffff'<>&]/g, (m) => m === "\\\\" ? m : m === '\\"' ? "\\u0022" : "\\u" + m.charCodeAt(0).toString(16).padStart(4, "0"));
  const jsonCheck = (o) => { const { k, ...rest } = o; return E.check4(asciiJson(rest)); };
  // Older pipe format, still made on request (opts.format = "SUN1"), for Planners from before SUN2.
  function stateCodeSun1(engineCode, extras = {}) {
    const parts = [engineCode];
    if (extras.formLink) parts.push("F=" + b64e(extras.formLink));
    if (extras.room) parts.push("L=" + extras.room.replace(/[^a-z0-9]/gi, ""));
    if (extras.pins) parts.push("S=1");
    if (extras.map) parts.push("M=" + b64e(JSON.stringify(extras.map)));
    if (extras.resolutions?.length) parts.push("V=" + extras.resolutions.map((r) => r.n + "~" + b64e(r.title || "")).join(","));
    if (extras.applied?.length) parts.push("R=" + extras.applied.join(","));
    if (extras.open?.length) parts.push("O=" + extras.open.join(","));
    if (extras.rejected?.length) parts.push("X=" + extras.rejected.join(","));
    if (extras.mil) parts.push("W=" + b64e(JSON.stringify(extras.mil)));
    if (extras.demog) parts.push("Y=" + b64e(JSON.stringify(extras.demog)));
    const body = parts.join("|");
    return body + "|K=" + E.check4(body);
  }
  // The turn code: plain JSON by default. opts.format "SUN2" or "SUN1" makes the older formats.
  function stateCode(engineCode, extras = {}, opts = {}) {
    if (opts.format === "SUN1") return stateCodeSun1(engineCode, extras);
    const o = turnJson(engineCode, extras);
    if (opts.format === "SUN2") { const body = b64e(JSON.stringify(o)); return "SUN2:" + body + "." + E.check4(body); }
    o.k = jsonCheck(o);
    return asciiJson(o);
  }
  // Is there a turn code (any format) in this text? For paste handlers. Teams may break lines anywhere and curl quotes.
  const hasState = (text) => { const t = clean(text).replace(/\s+/g, ""); return /SUN1\|STATE\||SUN2:|sun-turn/.test(t); };

  // A turn JSON object -> the object parseState returns.
  function fromTurnJson(o, checked) {
    if (!o || typeof o !== "object" || o.app !== "sun-turn") throw Error("That isn't a SUN turn code. Copy the whole code from Teams.");
    if (Number(o.v) > 2) throw Error("This turn code is from a newer version of the dais. Open the newest Planner.");
    const hc = String(o.cols?.hold || HOLD_COLS).split(""), lc = String(o.cols?.lvl || LVL_COLS).split("");
    const countries = {};
    for (const [c, x] of Object.entries(o.countries || {})) {
      let hold, lvl, crisis, pop;
      if (Array.isArray(x)) {
        const [h = [], l = [], cr, pp] = x;
        hold = Object.fromEntries(hc.map((k, i) => [k, Number(h[i])])); lvl = Object.fromEntries(lc.map((k, i) => [k, Number(l[i])])); crisis = cr; pop = pp;
      } else if (x && typeof x === "object") {
        hold = Object.fromEntries(ORDER.map((k) => [k, Number(x.hold?.[k])])); lvl = Object.fromEntries(ENG.map((k) => [k, Number(x.lvl?.[k])])); crisis = x.crisis; pop = x.pop;
      }
      hold = hold && Object.fromEntries(ORDER.map((k) => [k, hold[k]])); lvl = lvl && Object.fromEntries(ENG.map((k) => [k, lvl[k]]));
      if (!hold || !lvl || [...Object.values(hold), ...Object.values(lvl)].some((v) => !Number.isFinite(v))) throw Error("The turn code is damaged near " + c + ". Copy it again.");
      countries[c] = { hold, lvl, crisis: Number(crisis) || 0, pop: pop === undefined || pop === null || pop === "" ? null : Number(pop) };
    }
    if (!Object.keys(countries).length) throw Error("That turn code has no countries in it. Copy it again.");
    const list = (k) => new Set((Array.isArray(o[k]) ? o[k] : []).map(String).filter(Boolean));
    const resolutions = (Array.isArray(o.resolutions) ? o.resolutions : []).map((r) => ({ n: Number(r.n), title: String(r.title || "") }));
    const room = o.room ? String(o.room).replace(/[^a-z0-9]/gi, "") || null : null;
    return { period: String(o.period ?? ""), turn: Number(o.turn), phase: String(o.phase ?? ""), ghg: Number(o.ghg), countries, formLink: o.formLink ? String(o.formLink) : null, resolutions, applied: list("applied"), open: list("open"), rejected: list("rejected"), checked: !!checked, room, pins: !!o.pins, map: o.map && typeof o.map === "object" ? o.map : null, mil: o.mil && typeof o.mil === "object" ? o.mil : null, demog: o.demog && typeof o.demog === "object" && !Array.isArray(o.demog) ? o.demog : null, dais: o.dais ? String(o.dais) : null, upk: o.upk === "sqrt" || o.upk === "per100M" ? o.upk : null };
  }
  function parseSun2(text) {
    let t = clean(text).replace(/\s+/g, "");
    t = t.slice(t.indexOf("SUN2:") + 5);
    const m = t.match(/^([A-Za-z0-9_-]*)(?:\.([A-Za-z0-9]{0,4}))?/);
    const body = m[1], ck = m[2];
    if (!body || ck === undefined || ck.length < 4) throw Error("The turn code is cut off at the end. Copy all of it again.");
    if (E.check4(body) !== ck.toUpperCase()) throw Error("The turn code was changed or cut off on the way. Copy all of it again.");
    let o; try { o = JSON.parse(b64d(body)); } catch { throw Error("The turn code is damaged. Copy all of it again."); }
    return fromTurnJson(o, true);
  }
  // The end of the JSON object that starts at a (strings skipped), or -1 if it never closes.
  function objectEnd(t, a) {
    let depth = 0, str = false;
    for (let i = a; i < t.length; i++) {
      const ch = t[i];
      if (str) { if (ch === "\\") i++; else if (ch === '"') str = false; }
      else if (ch === '"') str = true;
      else if (ch === "{") depth++;
      else if (ch === "}" && --depth === 0) return i;
    }
    return -1;
  }
  function parsePlainJson(text) {
    const t0 = clean(text).replace(/[“”„‟″〝〞＂]/g, '"').replace(/[‘’]/g, "'");
    // Our codes have no line breaks in them, so a line break is Teams wrapping: drop it. Hand-typed JSON may have
    // them between items or in place of a space: try that next.
    for (const t of [t0.replace(/[\r\n]+/g, ""), t0.replace(/\s*[\r\n]+\s*/g, " "), t0]) {
      const m = t.match(/\{\s*"app"\s*:\s*"sun-turn"/), a = m ? m.index : t.indexOf("{");
      if (a < 0) continue;
      const z = objectEnd(t, a);
      if (z < 0) continue;
      let o; try { o = JSON.parse(t.slice(a, z + 1)); } catch { continue; }
      if (!o || typeof o !== "object") continue;
      if (o.k !== undefined && jsonCheck(o) !== String(o.k).toUpperCase()) continue;
      return fromTurnJson(o, o.k !== undefined);
    }
    const t = t0.replace(/[\r\n]+/g, ""), m = t.match(/\{\s*"app"\s*:\s*"sun-turn"/), a = m ? m.index : t.indexOf("{");
    if (a < 0 || objectEnd(t, a) < 0) throw Error("The turn code is cut off at the end. Copy all of it again.");
    let o; try { o = JSON.parse(t.slice(a, objectEnd(t, a) + 1)); } catch { throw Error("The turn code is cut off or damaged. Copy all of it again."); }
    if (o && o.k !== undefined) throw Error("The turn code was changed or cut off on the way. Copy all of it again.");
    return fromTurnJson(o, false);
  }
  function parseState(text) {
    const raw = clean(text);
    // Whichever format starts first in the text wins (a title inside the JSON could mention another format).
    const flat = raw.replace(/\s+/g, ""), at = (re) => { const m = flat.match(re); return m ? m.index : Infinity; };
    const iJ = /sun-turn/.test(flat) ? at(/\{/) : Infinity, i2 = at(/SUN2:/), i1 = at(/SUN1\|STATE\|/);
    if (iJ < i2 && iJ < i1) return parsePlainJson(raw);
    if (i2 < i1) return parseSun2(raw);
    let t = raw.replace(/\s+/g, "");
    const start = t.indexOf("SUN1|STATE|");
    if (start < 0) throw Error("That isn't a SUN turn code. Copy the whole code from Teams. It starts with {\"app\":\"sun-turn\" (or SUN2: or SUN1|STATE| for older codes).");
    t = t.slice(start);
    const stop = t.search(/[^A-Za-z0-9|,;:=~_\-]/); // first character that can't be part of a code
    if (stop > 0) t = t.slice(0, stop);
    const p = t.split("|");
    if (p.length < 7) throw Error("The turn code is cut off. Copy all of it again.");
    const extra = {};
    for (const f of p.slice(7)) { const i = f.indexOf("="); if (i > 0) extra[f.slice(0, i)] = f.slice(i + 1); }
    if (!extra.K && Object.keys(extra).length) throw Error("The turn code is cut off at the end. Copy all of it again.");
    if (extra.K) {
      const body = t.slice(0, t.lastIndexOf("|K="));
      if (E.check4(body) !== extra.K.toUpperCase()) throw Error("The turn code was changed or cut off on the way. Copy all of it again.");
    }
    const countries = readRows(p[6]);
    const n = Object.keys(countries).length;
    if (!n) throw Error("That turn code has no countries in it. Copy it again.");
    const end = p.find((x) => /^END\d+$/.test(x));
    if (end && Number(end.slice(3)) !== n) throw Error("The turn code is cut off (" + n + " of " + end.slice(3) + " countries). Copy all of it again.");
    let formLink = null; try { if (extra.F) formLink = b64d(extra.F); } catch {}
    const list = (k) => new Set((extra[k] || "").split(",").filter(Boolean));
    const resolutions = (extra.V || "").split(",").filter(Boolean).map((x) => { const [num, tt] = x.split("~"); let title = ""; try { title = b64d(tt || ""); } catch {} return { n: Number(num), title }; });
    let map = null; try { if (extra.M) map = JSON.parse(b64d(extra.M)); } catch {}
    let mil = null; try { if (extra.W) mil = JSON.parse(b64d(extra.W)); } catch {}
    let demog = null; try { if (extra.Y) demog = JSON.parse(b64d(extra.Y)); } catch {}
    return { period: p[2], turn: Number(p[3]), phase: p[4], ghg: Number(p[5]), countries, formLink, resolutions, applied: list("R"), open: list("O"), rejected: list("X"), checked: !!extra.K, room: extra.L || null, pins: extra.S === "1", map, mil, demog, dais: null, upk: null };
  }

  // ----- saved files -----
  // The dais's game file. Takes the object (or its text) from any version and gives back the game to keep:
  // { config, events, seq, inbox?, ...other saved fields }, without the file's own app/v/savedAt labels.
  function gameFile(game) { return { app: "sun-dais-game", v: 2, savedAt: new Date().toISOString(), ...game }; }
  function readGameFile(obj) {
    let g = obj;
    if (typeof g === "string") { try { g = JSON.parse(g); } catch { throw Error("That file isn't a saved SUN game (it isn't JSON)."); } }
    if (!g || typeof g !== "object" || Array.isArray(g)) throw Error("That file isn't a saved SUN game.");
    if (g.app && g.app !== "sun-dais-game") throw Error(g.app === "sun-planner" ? "That's a Planner file, not a dais game file." : "That file isn't a saved SUN game.");
    if (Number(g.v) > 2) throw Error("That game file is from a newer version of the dais. Open the newest dais.");
    const { app, v, savedAt, ...game } = g;
    if (!game.config || typeof game.config !== "object" || !Array.isArray(game.events)) throw Error("That file isn't a saved SUN game.");
    const seqs = game.events.map((e) => Number(String(e?.id || "").replace(/^a/, ""))).filter(Number.isFinite);
    game.seq = Number.isFinite(Number(game.seq)) && game.seq !== null && game.seq !== "" ? Number(game.seq) : 0;
    game.seq = Math.max(game.seq, ...seqs, 0);
    if (game.inbox !== undefined && !Array.isArray(game.inbox)) delete game.inbox;
    return game;
  }
  // The Planner's own saved state: what goes in localStorage (Sets as arrays). File = this plus app/v/savedAt.
  function plannerFile(state) { return { app: "sun-planner", v: 3, savedAt: new Date().toISOString(), ...state }; }
  // Takes a Planner file, or saved state from any version ("sun-planner-v3" or the older "sun-planner-v2":
  // { period, mine, board, country }), and gives back the v3 state with plain arrays (the Planner makes them Sets).
  function readPlannerFile(obj) {
    let s = obj;
    if (typeof s === "string") { try { s = JSON.parse(s); } catch { throw Error("That file isn't a saved Planner (it isn't JSON)."); } }
    if (!s || typeof s !== "object" || Array.isArray(s)) throw Error("That file isn't a saved Planner.");
    if (s.app && s.app !== "sun-planner") throw Error(s.app === "sun-dais-game" ? "That's the dais's game file, not a Planner file." : "That file isn't a saved Planner.");
    if (Number(s.v) > 3) throw Error("That Planner file is from a newer version. Open the newest Planner.");
    const { app, v, savedAt, ...out } = s;
    if (!s.app && !["period", "country", "board", "plan", "mine"].some((k) => k in out)) throw Error("That file isn't a saved Planner.");
    out.period = typeof out.period === "string" && out.period ? out.period : "P2";
    out.country = typeof out.country === "string" ? out.country : "";
    out.plan = Array.isArray(out.plan) ? out.plan : [];
    out.pins = out.pins && typeof out.pins === "object" ? out.pins : {};
    out.mine = out.mine && typeof out.mine === "object" && out.mine.hold ? out.mine : null;
    const b = out.board;
    if (b && typeof b === "object" && b.countries) {
      out.board = { ...b, period: b.period || out.period, resolutions: Array.isArray(b.resolutions) ? b.resolutions : [] };
      for (const k of ["applied", "open", "rejected"]) out.board[k] = Array.isArray(b[k]) ? b[k] : b[k] instanceof Set ? [...b[k]] : [];
      delete out.board.pasted; // v2 kept when the code was pasted here
    } else out.board = null;
    return out;
  }

  // ----- Microsoft Forms pre-filled link -----
  // The dais makes one pre-filled link in Forms (… → Get pre-filled URL) with the answer CODE in the code question.
  // We swap CODE for the player's codes, so the Form opens already filled in and the player only presses Submit.
  function formUrl(link, codes) {
    if (!link) return null;
    const v = encodeURIComponent(codes);
    let out = link.replace(/=(%22|")CODE(%22|")/i, "=%22" + v + "%22");
    if (out === link) out = link.replace(/=CODE(?=&|$|#)/i, "=" + v);
    return out === link ? null : out;
  }
  const formLinkOk = (link) => /^https:\/\/[^\s]*forms\.(office|microsoft)\.com\//i.test(link || "") || /^https:\/\/[^\s]+/.test(link || "");
  const formLinkHasCode = (link) => /=(%22|")?CODE(%22|")?(&|$|#)/i.test(link || "");

  // ----- flags -----
  const ISO2 = { AGO:"AO", ARG:"AR", AUS:"AU", BRA:"BR", CHN:"CN", COD:"CD", CUB:"CU", DEU:"DE", ESP:"ES", ETH:"ET", FRA:"FR", FSM:"FM", GBR:"GB", IDN:"ID", IND:"IN", ISR:"IL", ITA:"IT", JPN:"JP", KAZ:"KZ", KEN:"KE", LBY:"LY", MEX:"MX", NER:"NE", NGA:"NG", PAK:"PK", RUS:"RU", SAU:"SA", SDN:"SD", SSD:"SS", TUR:"TR", UKR:"UA", USA:"US", VNM:"VN", ZAF:"ZA" };
  // Windows doesn't draw flag emoji (it shows two letters instead), so check once and fall back to a code badge.
  let flagsWork = null;
  function canFlag() {
    if (flagsWork !== null) return flagsWork;
    try {
      const cv = document.createElement("canvas"); cv.width = cv.height = 32; const x = cv.getContext("2d");
      x.font = "24px sans-serif"; x.textBaseline = "top"; x.fillText("\u{1F1FA}\u{1F1F8}", 0, 0);
      const d = x.getImageData(0, 0, 32, 32).data; let colors = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0 && !(d[i] === d[i + 1] && d[i + 1] === d[i + 2])) { colors++; if (colors > 20) break; }
      flagsWork = colors > 20; // a real flag has color; two letters are gray
    } catch { flagsWork = false; }
    return flagsWork;
  }
  const flagEmoji = (c) => ISO2[c] ? [...ISO2[c]].map((ch) => String.fromCodePoint(0x1F1E6 + ch.charCodeAt(0) - 65)).join("") : "";
  function flagEl(c, size) {
    const s = document.createElement("span");
    if (canFlag() && ISO2[c]) { s.className = "flag"; s.textContent = flagEmoji(c); }
    else { s.className = "flag code"; s.textContent = c; }
    if (size) s.style.fontSize = size + "px";
    return s;
  }

  // ----- live link (optional) -----
  // A place to plug in a live connection later (for example a relay that gets through the school network).
  // A transport is { name, available(): bool, send(codes): Promise, onTurnCode(cb) }. When none is available,
  // the pages fall back to Microsoft Forms and Teams, which is what the class uses now.
  const SunLink = {
    transports: [],
    register(t) { this.transports.push(t); },
    live() { return this.transports.find((t) => { try { return t.available(); } catch { return false; } }) || null; },
  };

  const api = { clean, b64e, b64d, newId, makeSlip, findSlips, actionsJson, readActionsJson, stateCode, turnJson, hasState, parseState, gameFile, readGameFile, plannerFile, readPlannerFile, formUrl, formLinkOk, formLinkHasCode, ISO2, flagEmoji, flagEl, canFlag, SunLink, ORDER };
  if (typeof module !== "undefined") module.exports = api; else { root.SunCodes = api; root.SunLink = SunLink; }
})(typeof globalThis !== "undefined" ? globalThis : this);
