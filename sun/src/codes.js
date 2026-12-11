// SUN codes: everything the Planner and the Dais pass to each other, in one place.
//
//   Planner -> Dais   action codes   SUN1|KIND|PERIOD|TURN|ISO3|ID|body|CHECK   (one or more, space-separated)
//   Dais -> Planner   turn code      SUN1|STATE|PERIOD|TURN|PHASE|GHG|rows|END<n>|F=..|V=..|R=..|O=..|X=..|K=CHECK
//
// rows: ISO3:E,G,F,T,D,W,L:lvE,lvG,lvF,lvT,lvD:crisisUntil:population;...
// F = Microsoft Form pre-filled link (base64url), V = open resolutions (n~title64,...),
// R = action IDs the dais applied this turn, O = trade offers still waiting for the partner, X = rejected action IDs.
// Every field after END<n> is optional, so a plain engine turn code still loads.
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

  // ----- turn code (Dais -> Planner) -----
  function stateCode(engineCode, extras = {}) {
    const parts = [engineCode];
    if (extras.formLink) parts.push("F=" + b64e(extras.formLink));
    if (extras.room) parts.push("L=" + extras.room.replace(/[^a-z0-9]/gi, ""));
    if (extras.pins) parts.push("S=1");
    if (extras.map) parts.push("M=" + b64e(JSON.stringify(extras.map)));
    if (extras.resolutions?.length) parts.push("V=" + extras.resolutions.map((r) => r.n + "~" + b64e(r.title || "")).join(","));
    if (extras.applied?.length) parts.push("R=" + extras.applied.join(","));
    if (extras.open?.length) parts.push("O=" + extras.open.join(","));
    if (extras.rejected?.length) parts.push("X=" + extras.rejected.join(","));
    const body = parts.join("|");
    return body + "|K=" + E.check4(body);
  }
  function parseState(text) {
    let t = clean(text).replace(/\s+/g, "");
    const start = t.indexOf("SUN1|STATE|");
    if (start < 0) throw Error("That isn't a SUN turn code. Copy the whole code from Teams. It starts with SUN1|STATE|.");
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
    const countries = {};
    for (const row of p[6].split(";")) {
      if (!row) continue;
      const [c, h = "", l = "", cr, pop] = row.split(":");
      const hv = h.split(",").map(Number), lv = l.split(",").map(Number);
      if (hv.length !== 7 || lv.length !== 5 || [...hv, ...lv].some((x) => !Number.isFinite(x))) throw Error("The turn code is damaged near " + c + ". Copy it again.");
      countries[c] = { hold: Object.fromEntries(ORDER.map((k, i) => [k, hv[i]])), lvl: Object.fromEntries(ENG.map((k, i) => [k, lv[i]])), crisis: Number(cr) || 0, pop: pop === undefined || pop === "" ? null : Number(pop) };
    }
    const n = Object.keys(countries).length;
    if (!n) throw Error("That turn code has no countries in it. Copy it again.");
    const end = p.find((x) => /^END\d+$/.test(x));
    if (end && Number(end.slice(3)) !== n) throw Error("The turn code is cut off (" + n + " of " + end.slice(3) + " countries). Copy all of it again.");
    let formLink = null; try { if (extra.F) formLink = b64d(extra.F); } catch {}
    const list = (k) => new Set((extra[k] || "").split(",").filter(Boolean));
    const resolutions = (extra.V || "").split(",").filter(Boolean).map((x) => { const [num, tt] = x.split("~"); let title = ""; try { title = b64d(tt || ""); } catch {} return { n: Number(num), title }; });
    let map = null; try { if (extra.M) map = JSON.parse(b64d(extra.M)); } catch {}
    return { period: p[2], turn: Number(p[3]), phase: p[4], ghg: Number(p[5]), countries, formLink, resolutions, applied: list("R"), open: list("O"), rejected: list("X"), checked: !!extra.K, room: extra.L || null, pins: extra.S === "1", map };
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

  const api = { clean, b64e, b64d, newId, makeSlip, findSlips, stateCode, parseState, formUrl, formLinkOk, formLinkHasCode, ISO2, flagEmoji, flagEl, canFlag, SunLink, ORDER };
  if (typeof module !== "undefined") module.exports = api; else { root.SunCodes = api; root.SunLink = SunLink; }
})(typeof globalThis !== "undefined" ? globalThis : this);
