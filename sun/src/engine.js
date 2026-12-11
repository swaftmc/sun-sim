// SUN dais engine. Pure, event-sourced: state = replay(config, events). Every rule lives here.
// Rule citations refer to sun-rules-draft.md (Draft 3). Open gaps are settings, never hard-coded guesses.
(function (root) {
  const TRADABLE = ["E", "G", "F", "T", "D"];
  const ALL = ["E", "G", "F", "T", "D", "W", "L"];
  const ENGINES = { E: ["L", "T"], G: ["T", "W"], F: ["L", "E"], T: ["E", "W"], D: ["T", "W"] }; // rules §2
  const LABEL = { E: "Energy", G: "Manufactured goods", F: "Food", T: "Technology", D: "Military", W: "Manpower", L: "Land use" };
  const PHASES = ["NEWS", "TRADE", "MAINT", "SPEND"]; // Tillotson, Dec 10: news and income, trading, spending (maintenance is skipped as a stage when automatic)
  const PHASE_LABEL = { NEWS: "News and income", TRADE: "Trading", MAINT: "Maintenance", SPEND: "Spending (upgrades, directives, resolutions)", SETUP: "Setup", OVER: "Game over" };
  const SLIP_PHASE = { TRD: "TRADE", MNT: "MAINT", OFR: "SPEND", DIR: "SPEND", UPG: "SPEND" };
  const VETO = ["USA", "GBR", "FRA", "RUS", "CHN"]; // Note 103

  // Settings that cover gaps in the rules. Defaults are flagged in the UI; Tillotson decides.
  const DEFAULT_SETTINGS = {
    turns: 9,                     // Note 97
    crisisCycles: 2,              // Tillotson, Dec 10: a country pulls out of crisis on its own after 2 cycles
    maxLevel: 20,                 // Note 27
    maxLevelsPerTurn: 2,          // Notes 106–107
    ghgLimit: 750,                // Note A7 (was 125, Note 89)
    ghgRemovedPerTurn: 10,        // Notes 90–91
    ghgStart: 0,                  // GAP: starting total not stated
    ghgFloorZero: true,           // Tillotson, Dec 9: "The total cannot go below 0."
    ghgRemoveAt: "MAINT",         // Tillotson, Dec 9: gas is added and removed in the Maintenance phase
    skipTurn1Production: false,   // Tillotson, Dec 9: "we are essentially going to start with a production round"
    startEmpty: false,            // Tillotson, Dec 10: countries open with the weighting app's starting numbers
    crisisHalvesWL: false,        // Tillotson, Dec 9: Manpower and Land use fill all the way each turn, crisis or not
    maintRequireEach: true,       // Note 73 "each needs to cover some" read as at least 1 of each; GAP: minimum not stated
    landRule: true,               // Tillotson, Dec 9: allowed, but spending all Land use 2 turns in a row causes a crisis
    autoMaint: true,              // Note A8: the dais draws maintenance itself, Food then goods, alternating
    enforcePhases: true,
    demography: true,             // Dec 11 (parent): populations change each turn (demog.js); policies change them
    yearsPerTurn: 5,              // the rules: each turn stands for five years (also the AI judge text)
    startTroops: false,           // Dec 11 (parent): new games open with an army base in each capital and infantry from population (the Dais turns this on for new games; old games keep false)
    mil: {},                      // overrides of the MIL balance table below, e.g. { mobilizePerLevel: 4, merc: { turns: 2 } }
  };

  // Map military balance (Dec 11, parent: bases, unit types, mercenaries). Every number the military rules use is
  // here, and the dais can override any of them per game with settings.mil. GAP: all numbers are first guesses.
  // A unit's strength n is Military tokens; regular units count against the country's Military holdings, mercs don't.
  const MIL = {
    units: { // base/lv: base kind and level needed to mobilize. weight: combat strength per token, only used to pre-fill
      //        the dais's attack box (Note 117: the dais decides). move: land units, provinces per move through provinces
      //        the country holds; aircraft, provinces (by land or one sea hop) from where they stand. range: ships and
      //        subs, distance by sea per move in map units (the map is 1000 wide, so 150 is about 6,000 km).
      //        cost: resources per strength paid when mobilized, on top of the Military tokens.
      inf:  { label: "Infantry",   domain: "land", base: "army",  lv: 1, weight: 1,    move: 1,    cost: {} },
      tank: { label: "Tanks",      domain: "land", base: "army",  lv: 2, weight: 1.5,  move: 2,    cost: { G: 1 } },
      air:  { label: "Aircraft",   domain: "air",  base: "air",   lv: 1, weight: 1.5,  move: 3,    cost: { T: 1 } },
      ship: { label: "Warships",   domain: "sea",  base: "naval", lv: 1, weight: 1.25, range: 150, cost: { G: 1 } },
      sub:  { label: "Submarines", domain: "sea",  base: "naval", lv: 2, weight: 1.5,  range: 200, cost: { T: 1 } },
    },
    bases: { // cost[i] = price of reaching level i+1 (build = level 1). Naval bases only in coastal provinces.
      army:  { label: "Army base",  cost: [{ G: 2, E: 1 }, { G: 3, E: 2, T: 1 }, { G: 5, E: 3, T: 2 }] },
      air:   { label: "Air base",   cost: [{ G: 2, E: 1, T: 2 }, { G: 3, E: 2, T: 3 }, { G: 5, E: 3, T: 4 }] },
      naval: { label: "Naval base", cost: [{ G: 3, E: 1, T: 1 }, { G: 4, E: 2, T: 2 }, { G: 6, E: 3, T: 3 }], coastal: true },
    },
    maxBaseLevel: 3,
    mobilizePerLevel: 3,  // a base mobilizes up to this × its level in strength per turn
    seaLink: 40,          // map units by sea: coastal provinces this close are one hop apart for aircraft
    start: { base: 2, perPop: 10, min: 2, battalion: 3 }, // starting infantry = clamp(round(base + P / perPop), min, Military), battalions of about 3
    merc: { cost: { E: 1, G: 1 }, tankCost: { E: 1, G: 2 }, upkeep: { G: 1 }, upkeepPer: 2, turns: 3, perTurn: 4 },
    // upkeep: paid at the start of each later turn for every upkeepPer strength (rounded up); unpaid mercs leave.
    // turns: they serve the turn they're hired and the next turns-1 turns. perTurn: strength each outpost offers a turn.
    outposts: [ // neutral mercenary outposts. Hire: hold the outpost's province or a neighbouring one. tank: also hires tanks
      { id: "M1", prov: "LBY-4", name: "Fezzan" }, { id: "M2", prov: "NER-1", name: "Agadez" },
      { id: "M3", prov: "SDN-4", name: "Darfur" }, { id: "M4", prov: "COD-8", name: "Kivu", tank: true },
      { id: "M5", prov: "ETH-2", name: "Ogaden" }, { id: "M6", prov: "NGA-1", name: "Lake Chad" },
      { id: "M7", prov: "SAU-6", name: "Empty Quarter", tank: true }, { id: "M8", prov: "PAK-1", name: "Balochistan", tank: true },
      { id: "M9", prov: "KAZ-3", name: "Semirechye" }, { id: "M10", prov: "UKR-7", name: "Donbas", tank: true },
      { id: "M11", prov: "MEX-1", name: "Sonora" }, { id: "M12", prov: "BRA-1", name: "Amazonas" },
      { id: "M13", prov: "IDN-1", name: "Papua" }, { id: "M14", prov: "AGO-3", name: "Moxico" },
    ],
  };
  const isObj = (o) => o && typeof o === "object" && !Array.isArray(o);
  const deepMerge = (a, b) => { if (!isObj(b)) return b === undefined ? a : b; const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = isObj(a?.[k]) ? deepMerge(a[k], v) : v; return o; };

  // Note A8: draw Food, goods, Food, goods… one unit at a time until the cost is paid. When one runs out, the rest
  // comes from the other. Returns null if the country can't pay (GAP: whether a partial payment is still taken).
  // Tillotson, Dec 9: draw Food, goods, Food, goods… "If either consumer goods or food runs out prematurely, you are
  // cooked and you go into crisis mode." Tokens already drawn are still taken. Returns { pay, ok }.
  function maintDraw(owed, F, G) {
    const pay = { F: 0, G: 0 };
    for (let i = 0; i < owed; i++) {
      const k = i % 2 === 0 ? "F" : "G";
      if (pay[k] >= (k === "F" ? F : G)) return { pay, ok: false };
      pay[k]++;
    }
    return { pay, ok: true };
  }
  const median = (lv) => { const v = Object.keys(ENGINES).map((k) => lv[k]).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };
  const half = (n) => Math.floor(n / 2); // Note 119: round down
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const amountsText = (o) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => v + " " + LABEL[k]).join(", ") || "nothing";

  function parseAmounts(s) {
    const o = {};
    if (!s) return o;
    for (const part of s.split(",")) {
      const m = /^([EGFTDWL])(\d{1,6})$/.exec(part.trim());
      if (!m) throw Error("Bad amount '" + part + "' on the slip.");
      o[m[1]] = (o[m[1]] || 0) + Number(m[2]);
    }
    return o;
  }

  // Short check value for codes (FNV-1a, 4 base-36 characters). It catches codes that were cut off or edited by
  // accident when copied through Teams or Forms. It is not a password: anyone with the Planner can make one.
  function check4(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return ((h >>> 0) % 1679616).toString(36).toUpperCase().padStart(4, "0");
  }

  // SUN1|KIND|PERIOD|TURN|ISO3|ID|k=v;k=v[|CHECK]   (the check is optional, so older Planner codes still work)
  // pinFor(iso3) gives a country's PIN when the dais uses PINs: a code made with the PIN is marked signed.
  function parseSlip(raw, pinFor) {
    let text = String(raw).trim(), signed = false;
    const p = text.split("|");
    if (p[0] !== "SUN1" || (p.length !== 7 && p.length !== 8)) return null;
    if (p.length === 8) {
      const base = p.slice(0, 7).join("|"), ck = p[7].toUpperCase(), pin = pinFor ? pinFor(p[4]) : "";
      if (pin && check4(base + "#" + pin) === ck) signed = true;
      else if (check4(base) !== ck) throw Error(pin ? "This code doesn't match " + p[4] + "'s PIN, or it was changed on the way." : "This code was changed or cut off on the way. Ask the player to send it again from the Planner.");
      p.pop(); text = base;
    }
    const [, kind, period, turn, c, id, body] = p;
    if (!SLIP_PHASE[kind]) throw Error("Unknown slip type " + kind + ".");
    const f = {};
    for (const kv of body.split(";")) { const i = kv.indexOf("="); if (i > 0) f[kv.slice(0, i)] = kv.slice(i + 1); }
    const slip = { kind, period, turn: Number(turn), c, id, raw: text, signed };
    if (kind === "TRD") Object.assign(slip, { to: f.to, give: parseAmounts(f.give), get: parseAmounts(f.get) });
    if (kind === "MNT") Object.assign(slip, { pay: parseAmounts(f.pay) });
    if (kind === "OFR") Object.assign(slip, { res: Number(f.res), give: parseAmounts(f.give) });
    if (kind === "DIR") { // say = the student's description (Tillotson, Dec 10), URL-encoded with + for spaces
      let say = ""; try { say = decodeURIComponent((f.say || "").replace(/\+/g, " ")); } catch { say = (f.say || "").replace(/\+/g, " "); }
      Object.assign(slip, { with: (f.with || "").split(",").filter(Boolean), give: parseAmounts(f.give), say });
    }
    if (kind === "UPG") Object.assign(slip, { eng: f.eng, from: Number(f.from), to: Number(f.to), pay: parseAmounts(f.pay) });
    return slip;
  }

  function create(config) {
    const S = { ...DEFAULT_SETTINGS, ...(config.settings || {}) };
    const codes = Object.keys(config.countries);
    const cname = (c) => config.countries[c]?.name || c;
    // Demography (Dec 11, parent's rule addition): each new turn every country ages one year (births, deaths,
    // migration, active population policies). Maintenance population tokens and the Manpower refill follow
    // population and working age relative to the start, so nothing changes until a turn has passed.
    const Dm = S.demography ? (root.SunDemog || (typeof require !== "undefined" ? require("./demog.js") : null)) : null;
    const dStart = {}, pTok0 = {}, wTok0 = {};
    if (Dm) for (const c of codes) { const f = config.countries[c].facts || {}; dStart[c] = Dm.start(c, f); pTok0[c] = f.P?.units != null ? Math.floor(f.P.units) : null; wTok0[c] = Math.max(0, Math.floor(f.W?.units ?? f.W?.start ?? 0)); }

    function initial() {
      const st = { turn: 0, phase: "SETUP", ghg: S.ghgStart, lost: false, usedSlips: {}, matched: {}, resolutions: {}, directives: {}, offers: {}, notes: [], countries: {}, units: [], provOwner: {}, unitSeq: 0, bases: [], baseSeq: 0, milOn: false, hired: {} };
      for (const c of codes) {
        const cc = config.countries[c];
        const hold = {}; for (const k of ALL) hold[k] = S.startEmpty && TRADABLE.includes(k) ? 0 : Math.max(0, Math.floor(cc.facts[k]?.units ?? cc.facts[k]?.start ?? cc.start?.[k] ?? 0)); // weighting exports may call it start
        const levels = {}; for (const k of Object.keys(ENGINES)) levels[k] = Math.min(S.maxLevel, Math.max(1, Math.floor(cc.engineLevels?.[k] || 1)));
        st.countries[c] = { hold, levels, refill: { W: hold.W, L: hold.L }, crisis: 0, causes: {}, crisisLog: [], owed: 0, paid: null, raised: 0, directive: null, landAllSpent: [] };
      }
      if (Dm) { st.demog = {}; for (const c of codes) st.demog[c] = { ...dStart[c], policies: [] }; }
      if (S.startTroops) placeStart(st); // new games only (the Dais sets startTroops when it makes one)
      return st;
    }

    const need = (cond, msg) => { if (!cond) throw Error(msg); };
    // Map military (Dec 11): a country's Military tokens can stand on the map as infantry battalions in provinces
    // ("USA-3"). A province belongs to the country in its id unless it was conquered (st.provOwner).
    // Battalions never add Military: their total is capped at what the country holds (plus Military
    // committed to an open directive), and losses come off the battalions after every event.
    const provHome = (p) => String(p).split("-")[0];
    const ownerOf = (st, p) => st.provOwner[p] || provHome(p);
    const unitsOf = (st, c) => st.units.filter((u) => u.c === c && !u.merc); // regular units: mercs don't count against Military
    const unitSum = (st, c) => unitsOf(st, c).reduce((t, u) => t + u.n, 0);
    function milCap(st, c) {
      let cap = st.countries[c].hold.D;
      for (const d of Object.values(st.directives)) if (!d.ruling && d.commit && d.commit[c]) cap += d.commit[c].D || 0;
      return cap;
    }
    function relocate(st, u, prov, n) { // move n of battalion u; keeps its id when the whole battalion moves and none is there
      const same = st.units.find((v) => v !== u && v.c === u.c && v.prov === prov && v.type === u.type && !v.merc === !u.merc && v.until === u.until);
      if (!same && n === u.n) { u.prov = prov; return u; }
      u.n -= n; return placeUnit(st, u.c, prov, n, u.type, u.merc ? { merc: true, until: u.until } : null);
    }
    function placeUnit(st, c, prov, n, type, merc) { // merc: { merc: true, until } for hired battalions
      const same = st.units.find((u) => u.c === c && u.prov === prov && u.type === (type || "inf") && !u.merc === !merc && u.until === merc?.until);
      if (same) { same.n += n; return same; }
      const u = { id: "u" + (++st.unitSeq), c, prov, n, type: type || "inf", ...(merc || {}) }; st.units.push(u); return u;
    }
    function cutUnits(list, n) { // take n strength off these battalions, largest first
      let left = n;
      while (left > 0) { const u = list.filter((v) => v.n > 0).sort((a, b) => b.n - a.n)[0]; if (!u) break; const k = Math.min(u.n, Math.max(1, Math.ceil(left / 2))); u.n -= k; left -= k; }
      return n - left;
    }
    function trimUnits(st) {
      for (const c of codes) { const over = unitSum(st, c) - milCap(st, c); if (over > 0) cutUnits(unitsOf(st, c), over); }
      st.units = st.units.filter((u) => u.n > 0);
    }

    // ---- bases, unit types and mercenaries (Dec 11, parent). Numbers: MIL above, overridden by settings.mil. ----
    const R = deepMerge(MIL, S.mil || {});
    let GEO = null;
    function geo() { // province and city data (provinces-data.js, cities-data.js, mil-geo-data.js); config.geo can stand in
      if (GEO) return GEO;
      const g = config.geo || (typeof globalThis !== "undefined" ? globalThis : root), P = g.SUN_PROVINCES?.provinces || [], C = g.SUN_CITIES?.cities || [], coast = g.SUN_MIL_GEO?.coast || null, seaD = g.SUN_MIL_GEO?.sea || null, cityCoast = g.SUN_MIL_GEO?.cityCoast || null;
      const prov = {}; for (const p of P) prov[p.id] = p;
      const city = {}; for (const t of C) city[t.n] = t;
      GEO = { P, C, prov, city, coast, seaD, cityCoast };
      return GEO;
    }
    const coastal = (id) => { const G = geo(); return G.coast ? !!G.coast[id] : true; }; // without the data, anywhere goes
    const coastCity = (t) => { const G = geo(); return G.cityCoast ? G.cityCoast.includes(t.n) : coastal(t.prov); };
    const seaDist = (a, b) => { const G = geo(); if (a === b) return 0; if (!G.seaD) return 0; return G.seaD[a]?.[b] ?? Infinity; };
    const seaNbrs = (id) => { const d = geo().seaD?.[id] || {}; return Object.keys(d).filter((k) => d[k] <= R.seaLink); };
    // Fewest hops from a to b (or Infinity past max). via(id) says whether a province can be passed through.
    function hops(a, b, max, next, via) {
      if (a === b) return 0;
      let front = [a]; const seen = new Set(front);
      for (let d = 1; d <= max; d++) {
        const nx = [];
        for (const p of front) for (const q of next(p)) { if (seen.has(q)) continue; if (q === b) return d; seen.add(q); if (!via || via(q)) nx.push(q); }
        front = nx; if (!front.length) break;
      }
      return Infinity;
    }
    const landN = (id) => geo().prov[id]?.n || [];
    const reach = { // can unit u go from its province to `to` under the rules?
      land: (st, u, to) => hops(u.prov, to, R.units[u.type]?.move ?? 1, landN, (q) => ownerOf(st, q) === u.c) <= (R.units[u.type]?.move ?? 1),
      air: (st, u, to) => hops(u.prov, to, R.units[u.type]?.move ?? 3, (q) => [...landN(q), ...seaNbrs(q)]) <= (R.units[u.type]?.move ?? 3),
      sea: (st, u, to) => coastal(to) && seaDist(u.prov, to) <= (R.units[u.type]?.range ?? 150),
    };
    const domainOf = (type) => R.units[type]?.domain || "land";
    const baseOwner = (st, b) => ownerOf(st, b.prov); // a base changes hands with its province
    const findBase = (st, city, kind) => st.bases.find((b) => b.city === city && b.kind === kind);
    const costText = (o) => amountsText(o);
    const times = (o, k) => { const r = {}; for (const [a, v] of Object.entries(o || {})) r[a] = v * k; return r; };
    function addBase(st, t, kind, lv) { const b = { id: "b" + (++st.baseSeq), city: t.n, prov: t.prov, kind, lv }; st.bases.push(b); return b; }
    // Starting troops: an army base in the capital and infantry from population, capital first, then nearest provinces.
    function placeStart(st) {
      const G = geo();
      for (const c of codes) {
        const cap = G.C.find((t) => t.c === c && t.cap);
        if (cap && ownerOf(st, cap.prov) === c && !findBase(st, cap.n, "army")) addBase(st, cap, "army", 1);
        const x = st.countries[c], want = Math.min(x.hold.D, Math.max(R.start.min, Math.round(R.start.base + popOf(c, x) / R.start.perPop)));
        let free = want - unitSum(st, c); if (free < 1) continue;
        const capP = cap ? G.prov[cap.prov] : null;
        const mine = G.P.filter((p) => ownerOf(st, p.id) === c).sort((a, b) => (capP ? Math.hypot(a.x - capP.x, a.y - capP.y) - Math.hypot(b.x - capP.x, b.y - capP.y) : 0) || (a.id < b.id ? -1 : 1));
        if (!mine.length) continue;
        const k = Math.min(mine.length, Math.max(1, Math.ceil(free / R.start.battalion)));
        for (let i = 0; i < k; i++) { const n = Math.floor(free / (k - i)); free -= n; if (n > 0) placeUnit(st, c, mine[i].id, n, "inf"); }
      }
      st.milOn = true;
    }
    function mercTurn(st) { // at the start of a turn: mercs whose time is up leave; the rest are paid or leave
      for (const u of st.units.filter((v) => v.merc)) {
        if (st.turn > u.until) { st.notes.push(cname(u.c) + "'s " + u.n + " mercenaries in " + u.prov + " finished their contract and left."); u.n = 0; continue; }
        const due = times(R.merc.upkeep, Math.ceil(u.n / R.merc.upkeepPer)), h = st.countries[u.c].hold;
        if (Object.entries(due).every(([k, v]) => h[k] >= v)) { for (const [k, v] of Object.entries(due)) h[k] -= v; }
        else { st.notes.push(cname(u.c) + " couldn't pay its mercenaries in " + u.prov + " (" + costText(due) + "), so they left."); u.n = 0; }
      }
      st.units = st.units.filter((v) => v.n > 0);
    }
    const baseOwnerOk = (st, t, c) => ownerOf(st, t.prov) === c;
    const ruleErr = (cond, msg) => { if (!cond) { const e = Error(msg + " (The dais can overrule this.)"); e.rule = true; throw e; } };
    const country = (st, c) => { need(st.countries[c], "Unknown country " + c + "."); return st.countries[c]; };
    function spend(st, c, amounts, why) {
      const h = country(st, c).hold;
      for (const [k, n] of Object.entries(amounts)) {
        need(Number.isSafeInteger(n) && n >= 0, "Amounts must be whole numbers.");
        need(h[k] >= n, cname(c) + " holds only " + h[k] + " " + LABEL[k] + (why ? " (" + why + ")" : "") + ".");
      }
      for (const [k, n] of Object.entries(amounts)) h[k] -= n;
    }
    const give = (st, c, amounts) => { const h = country(st, c).hold; for (const [k, n] of Object.entries(amounts)) h[k] += n; };
    function phaseIs(st, ph, ev) { if (S.enforcePhases && !ev.override) need(st.phase === ph, "This can only happen in the " + PHASE_LABEL[ph] + " phase. It's now " + PHASE_LABEL[st.phase] + "."); }
    function checkSlip(st, slip, ev) {
      need(!st.usedSlips[slip.id], "This slip (" + slip.id + ") was already used.");
      if (config.period) need(slip.period === config.period, "This slip is for " + slip.period + ", not " + config.period + ".");
      need(slip.turn === st.turn, "This slip is for turn " + slip.turn + ". It's turn " + st.turn + ".");
      if (ev.cards) need(ev.cards[0] === slip.c, "The slip belongs to " + cname(slip.c) + ", but the card scanned was " + cname(ev.cards[0]) + ".");
      phaseIs(st, SLIP_PHASE[slip.kind], ev);
    }

    // Crisis (Tillotson, Dec 10): a country pulls out on its own after 2 cycles. It loses half its tokens once, when
    // the crisis begins; it stays in crisis for the rest of that turn and the next 2 turns (halved production in both);
    // it is out at the start of the turn after that. A new cause while in crisis doesn't extend it. Causes are kept
    // only as labels for the log. Example: enters in 2026 → in crisis 2031 and 2036 → out in 2041.
    const CAUSE = { maint: "can't meet maintenance", land: "spending all Land use", occupation: "occupied", homeland: "lost its homeland defense", dais: "dais ruling" };
    function enterCrisis(st, c, why, cause = "dais") {
      const x = country(st, c);
      const running = x.crisis > 0;
      x.causes[cause] = true;
      if (!running) {
        x.crisis = 1; x.crisisFrom = st.turn; x.crisisUntil = st.turn + S.crisisCycles;
        for (const k of ALL) if (S.crisisHalvesWL || (k !== "W" && k !== "L")) x.hold[k] = half(x.hold[k]); // Notes 65, 67; once
      }
      x.crisisLog.push({ turn: st.turn, why, cause, continued: running || undefined });
      st.notes.push(cname(c) + (running ? " is already in crisis (it ends after turn " + x.crisisUntil + "): " : " is in crisis until the end of turn " + x.crisisUntil + ": ") + why + ".");
    }
    function endCause(st, c, cause) { delete country(st, c).causes[cause]; } // a label only; the crisis runs its 2 cycles
    function endCrisis(st, c, why) {
      const x = country(st, c); if (!x.crisis) return;
      x.crisis = 0; x.causes = {}; x.crisisUntil = null;
      x.crisisLog.push({ turn: st.turn, ended: true, why: "out of crisis: " + why }); st.notes.push(cname(c) + " is out of crisis (" + why + ").");
    }

    function produce(st) {
      for (const c of codes) {
        const x = st.countries[c];
        const halved = x.crisis > 0;
        for (const k of Object.keys(ENGINES)) x.hold[k] += halved ? half(x.levels[k]) : x.levels[k];
        // Note 47: Land use and Manpower come back each turn.
        for (const k of ["W", "L"]) x.hold[k] = halved && S.crisisHalvesWL ? half(x.refill[k]) : x.refill[k];
      }
    }

    function endTurnChecks(st) {
      if (!S.landRule) return;
      for (const c of codes) {
        const x = st.countries[c];
        const all = x.hold.L === 0 && x.refill.L > 0;
        x.landAllSpent.push(all);
        const n = x.landAllSpent.length;
        if (all && n >= 2 && x.landAllSpent[n - 2]) enterCrisis(st, c, "spent all its Land use two turns in a row (environmental disaster)", "land"); // Notes 54–55, Tillotson Dec 9
        else if (!all) endCause(st, c, "land");
      }
    }

    function addGhg(st, n) {
      st.ghg += n;
      if (S.ghgFloorZero && st.ghg < 0) st.ghg = 0;
      if (st.ghg >= S.ghgLimit && !st.lost) { st.lost = true; st.notes.push("Greenhouse gas reached " + st.ghg + ". Everyone loses (Notes 89, 95, A7)."); }
    }

    function syncPop(st, c) { // tokens follow the people (see Dm above)
      const d = st.demog[c], x = st.countries[c]; if (!d || !dStart[c].pop || !dStart[c].wa) return;
      const t = Dm.tokens(d, dStart[c], pTok0[c] ?? 0, wTok0[c]);
      if (pTok0[c] != null) x.popTok = t.P;
      if (wTok0[c] > 0) x.refill.W = Math.max(1, t.W);
    }
    // A policy is paid for when adopted, then again each new turn right after income. Unpaid: it lapses.
    const canPay = (x, cost) => Object.entries(cost).every(([k, n]) => x.hold[k] >= n);
    function demogYear(st) { for (const c of codes) { const d = st.demog?.[c]; if (d) { let x = d; for (let y = 0; y < Math.max(1, S.yearsPerTurn || 1); y++) x = Dm.step(c, x, d.policies); st.demog[c] = x; syncPop(st, c); } } }
    function demogPay(st) {
      for (const c of codes) {
        const d = st.demog?.[c], x = st.countries[c]; if (!d) continue;
        d.policies = d.policies.filter((id) => {
          const cost = Dm.costOf(id);
          if (canPay(x, cost)) { for (const [k, n] of Object.entries(cost)) x.hold[k] -= n; return true; }
          st.notes.push(cname(c) + " couldn't pay for " + Dm.POLICY[id].name + " (" + amountsText(cost) + "), so the policy lapsed."); return false;
        });
      }
    }
    function advance(st) {
      need(st.phase !== "OVER", "The game is over.");
      if (st.phase === "SETUP" || st.phase === "SPEND") {
        const newYear = st.phase === "SPEND"; // a year passes between turns (not between Setup and turn 1)
        if (st.phase === "SPEND") endTurnChecks(st);
        if (st.turn >= S.turns) { st.phase = "OVER"; return; }
        st.turn += 1; st.phase = "NEWS";
        for (const c of codes) { const x = st.countries[c]; if (x.crisis && st.turn > x.crisisUntil) endCrisis(st, c, "pulled out on its own after " + S.crisisCycles + " turns"); }
        for (const c of codes) Object.assign(st.countries[c], { raised: 0, directive: null, paid: null, owed: 0, maintFailed: false, drawn: null });
        if (Dm && newYear) demogYear(st); // the year passes (new population and tokens), then income, then policy costs
        // News and income (Tillotson, Dec 10): production happens as the turn starts.
        if (!(st.turn === 1 && S.skipTurn1Production)) produce(st);
        if (Dm && newYear) demogPay(st);
        if (st.units.some((u) => u.merc)) mercTurn(st);
        if (S.ghgRemoveAt === "PROD") addGhg(st, -S.ghgRemovedPerTurn);
        return;
      }
      const i = PHASES.indexOf(st.phase);
      st.phase = PHASES[i + 1];
      if (st.phase === "MAINT") { for (const o of Object.values(st.offers)) st.notes.push("Trade offer from " + cname(o.c) + " to " + cname(o.to) + " expired with no matching slip."); st.offers = {}; }
      // Notes 70–71; Tillotson, Dec 9: maintenance is based on overall population, Manpower on ages 18–65.
      // Uses the config's population units (facts.P) when the starting numbers have them, else Manpower.
      if (st.phase === "MAINT") for (const c of codes) { const x = st.countries[c]; const P = config.countries[c].facts.P?.units; x.owed = median(x.levels) * popOf(c, x); }
      if (st.phase === "MAINT" && S.autoMaint) { // Note A8; Tillotson, Dec 9
        let used = 0;
        for (const c of codes) {
          const x = st.countries[c]; if (!x.owed) { endCause(st, c, "maint"); continue; }
          const had = x.hold.F + " Food and " + x.hold.G + " Manufactured goods";
          const { pay, ok } = maintDraw(x.owed, x.hold.F, x.hold.G);
          x.hold.F -= pay.F; x.hold.G -= pay.G; used += pay.F + pay.G; // drawn tokens are taken either way
          if (ok) { x.paid = pay; endCause(st, c, "maint"); }
          else { x.drawn = pay; x.maintFailed = true; enterCrisis(st, c, "could not pay maintenance (owed " + x.owed + ", held " + had + "; " + (pay.F + pay.G) + " drawn before running out)", "maint"); }
        }
        // Emissions equal the Food and goods consumed (Notes 92–93); the carbon cycle removes 10 in the same phase.
        addGhg(st, used - (S.ghgRemoveAt === "MAINT" ? S.ghgRemovedPerTurn : 0));
        st.phase = "SPEND"; // automatic maintenance happens between Trading and Spending, with no stage of its own
      } else if (st.phase === "MAINT" && S.ghgRemoveAt === "MAINT") addGhg(st, -S.ghgRemovedPerTurn);
      if (st.phase === "SPEND" && !S.autoMaint) { // leaving maintenance: anyone who hasn't paid is in crisis (Note 74)
        for (const c of codes) { const x = st.countries[c]; if (x.owed > 0 && !x.paid && !x.maintFailed) enterCrisis(st, c, "did not pay maintenance (owed " + x.owed + ")", "maint"); }
      }
      if (st.phase === "SPEND" && S.ghgRemoveAt === "UPGRADE") addGhg(st, -S.ghgRemovedPerTurn);
    }

    function apply(st, ev) {
      switch (ev.type) {
        case "advance": advance(st); break;

        case "trade": { // A6: a trade goes through automatically when two players propose the identical trade
          const s = ev.slip;
          if (s) checkSlip(st, s, ev); else phaseIs(st, "TRADE", ev);
          const a = s ? s.c : ev.a, b = s ? s.to : ev.b, ga = s ? s.give : ev.give, gb = s ? s.get : ev.get;
          need(a !== b, "Choose two different countries."); country(st, a); country(st, b);
          for (const k of [...Object.keys(ga), ...Object.keys(gb)]) need(TRADABLE.includes(k), LABEL[k] + " can't be traded.");
          need(Object.values(ga).some(Boolean) || Object.values(gb).some(Boolean), "The trade is empty.");
          if (!s) { spend(st, a, ga); spend(st, b, gb); give(st, b, ga); give(st, a, gb); break; } // dais-typed trade
          const same = (x, y) => { const ks = new Set([...Object.keys(x), ...Object.keys(y)]); for (const k of ks) if ((x[k] || 0) !== (y[k] || 0)) return false; return true; };
          const match = Object.values(st.offers).find((o) => o.c === b && o.to === a && same(o.give, gb) && same(o.get, ga));
          if (match) {
            spend(st, a, ga, "trade"); spend(st, b, gb, "trade by " + cname(b)); give(st, b, ga); give(st, a, gb);
            delete st.offers[match.id];
            st.usedSlips[s.id] = ev.id;
            st.matched[s.id] = st.matched[match.id] = true; // bookkeeping only: lets the turn code tell both players it went through
            st.lastTrade = { done: true, a, b, ga, gb, with: match.id };
          } else {
            const h = country(st, a).hold;
            for (const [k, v] of Object.entries(ga)) need(h[k] >= v, cname(a) + " holds only " + h[k] + " " + LABEL[k] + ".");
            st.offers[s.id] = { id: s.id, c: a, to: b, give: ga, get: gb, event: ev.id };
            st.usedSlips[s.id] = ev.id;
            st.lastTrade = { done: false, a, b };
          }
          break;
        }
        case "cancelOffer": { const o = st.offers[ev.offer]; need(o, "That offer isn't open."); delete st.offers[ev.offer]; break; }

        case "maint": { // Notes 70–75
          const s = ev.slip; const c = s ? s.c : ev.c; const pay = s ? s.pay : ev.pay;
          s ? checkSlip(st, s, ev) : phaseIs(st, "MAINT", ev);
          const x = country(st, c);
          need(!S.autoMaint, "Maintenance is automatic this game (Note A8). The dais already drew it.");
          need(!x.paid, cname(c) + " already paid maintenance this turn.");
          for (const k of Object.keys(pay)) need(k === "F" || k === "G", "Maintenance is paid in Food and Manufactured goods.");
          const f = pay.F || 0, g = pay.G || 0;
          need(f + g === x.owed, cname(c) + " owes " + x.owed + " but the payment is " + (f + g) + ".");
          if (S.maintRequireEach && x.owed >= 2) need(f >= 1 && g >= 1, "Food and Manufactured goods each need to cover some (Note 73).");
          spend(st, c, pay, "maintenance");
          x.paid = { F: f, G: g }; endCause(st, c, "maint");
          addGhg(st, f + g); // Notes 92–93: emissions equal consumption
          if (s) st.usedSlips[s.id] = ev.id;
          break;
        }

        case "upgrade": { // Notes 26, 46, 106–107
          const s = ev.slip; const c = s ? s.c : ev.c;
          s ? checkSlip(st, s, ev) : phaseIs(st, "SPEND", ev);
          const eng = s ? s.eng : ev.eng, to = s ? s.to : ev.to, pay = s ? s.pay : ev.pay;
          const x = country(st, c); need(ENGINES[eng], "Unknown engine.");
          const from = x.levels[eng];
          if (s) need(s.from === from, cname(c) + "'s " + LABEL[eng] + " engine is at level " + from + ", not " + s.from + ". The slip was made from old numbers.");
          need(to > from && to <= S.maxLevel, "Target level must be above " + from + " and at most " + S.maxLevel + ".");
          need(x.raised + (to - from) <= S.maxLevelsPerTurn, "That's " + (x.raised + to - from) + " levels this turn for " + cname(c) + " (already raised " + x.raised + "). The limit is " + S.maxLevelsPerTurn + " across all engines.");
          let cost = 0; for (let l = from + 1; l <= to; l++) cost += l * l;
          const [a, b] = ENGINES[eng];
          for (const k of Object.keys(pay)) need(k === a || k === b, LABEL[eng] + " upgrades are paid in " + LABEL[a] + " and " + LABEL[b] + ".");
          need((pay[a] || 0) >= 1 && (pay[b] || 0) >= 1, "Pay at least 1 " + LABEL[a] + " and 1 " + LABEL[b] + " (Note 46).");
          need((pay[a] || 0) + (pay[b] || 0) === cost, "The cost is " + cost + ", but the payment is " + ((pay[a] || 0) + (pay[b] || 0)) + ".");
          spend(st, c, pay, "upgrade");
          x.levels[eng] = to; x.raised += to - from;
          if (s) st.usedSlips[s.id] = ev.id;
          break;
        }

        case "directive": { // Notes 31–41, 121–123. Resources are held until the dais rules.
          const s = ev.slip; const c = s ? s.c : ev.c;
          s ? checkSlip(st, s, ev) : phaseIs(st, "SPEND", ev);
          const mine = st.directives[country(st, c).directive];
          if (mine && mine.partners.includes(c) && !mine.commit[c] && !mine.ruling) { // a partner's own slip joins the joint directive
            const commit = s ? s.give : ev.give;
            spend(st, c, commit, "directive"); mine.commit[c] = commit;
            const t = ev.text || s?.say; if (t) mine.text += "\n[" + cname(c) + "] " + t;
            if (s) st.usedSlips[s.id] = ev.id;
            break;
          }
          const partners = (s ? s.with : ev.with || []).filter((p) => p !== c);
          const all = [c, ...partners];
          for (const p of all) need(!country(st, p).directive, cname(p) + " has already used its directive this turn (Note 41).");
          const commit = s ? s.give : ev.give;
          spend(st, c, commit, "directive");
          const id = ev.id;
          st.directives[id] = { id, turn: st.turn, c, partners, commit: { [c]: commit }, text: ev.text || s?.say || "", military: !!ev.military, ruling: null };
          for (const p of all) country(st, p).directive = id;
          if (s) st.usedSlips[s.id] = ev.id;
          break;
        }
        case "directiveJoin": { // a partner's own commitment to a joint directive
          const d = st.directives[ev.directive]; need(d && !d.ruling, "No open directive " + ev.directive + ".");
          need(d.partners.includes(ev.c), cname(ev.c) + " isn't a partner on this directive.");
          spend(st, ev.c, ev.give, "directive");
          const prev = d.commit[ev.c] || {}; for (const [k, n] of Object.entries(ev.give)) prev[k] = (prev[k] || 0) + n; d.commit[ev.c] = prev;
          break;
        }
        case "rule": { // success: resources go to the bank (Notes 38, 120). fail: half back (Note 36), military: all lost (Note 37)
          const d = st.directives[ev.directive]; need(d && !d.ruling, "This directive was already ruled on.");
          d.ruling = ev.success ? "success" : "fail"; d.outcome = ev.outcome || ""; d.military = ev.military ?? d.military;
          if (ev.ghg) addGhg(st, Math.trunc(ev.ghg)); // Tillotson, Dec 9: a carbon capture directive can lower greenhouse gases
          if (!ev.success && !d.military) for (const [c, amt] of Object.entries(d.commit)) { const back = {}; for (const [k, n] of Object.entries(amt)) back[k] = half(n); give(st, c, back); }
          break;
        }

        case "attack": { // Notes 81–87, 110–117. Numbers are the dais's call (Note 117); the UI pre-fills the rule-of-thumb.
          phaseIs(st, "SPEND", ev);
          const A = country(st, ev.attacker), D = country(st, ev.defender);
          need(ev.attacker !== ev.defender, "Choose two different countries.");
          // Note A7: an attack uses the attacker's one directive for the turn. If the attacker already sent a
          // directive this turn, it counts only when that directive is marked as a military action (the same move).
          // Dec 10 fix: an attack sent in as a special directive uses the Military committed on that directive
          // (already taken from holdings), so it isn't counted twice. Survivors go back to the attacker. The attack
          // is the directive's ruling: win = success, loss = failed military action (other committed resources are lost).
          const viaDir = ev.directive ? st.directives[ev.directive] : null;
          let escrow = 0;
          if (ev.directive) {
            need(viaDir && viaDir.c === ev.attacker && !viaDir.ruling, "That directive isn't an open directive of " + cname(ev.attacker) + ".");
            // Tillotson, Dec 10: a joint special directive that attacks uses every partner's committed Military.
            escrow = Object.values(viaDir.commit).reduce((t, a) => t + ((a || {}).D || 0), 0);
            need((ev.committed || 0) <= escrow, "This directive committed " + escrow + " Military in all.");
          } else {
            const prior = st.directives[A.directive];
            need(!A.directive || (prior && prior.military && prior.c === ev.attacker), cname(ev.attacker) + " has already used its directive this turn, and an attack uses one (Notes 41, A7). If that directive is this attack, use Record as attack on it instead.");
            if (!A.directive) A.directive = "attack:" + ev.id;
            need((ev.committed || 0) <= A.hold.D, cname(ev.attacker) + " holds only " + A.hold.D + " Military.");
          }
          need(ev.attackerLoss <= (ev.committed ?? A.hold.D) && ev.defenderLoss <= D.hold.D, "Losses can't exceed the military each side has in the fight.");
          // Tillotson, Dec 10: in any attack, homeland or not, any other country may contribute Military to the
          // attacker's side or the defender's side. helpers: [{ c, side: "A" | "D", pledged, loss }].
          // (Older games stored "opposers", which are defender-side helpers.)
          const helpers = [...(ev.helpers || []), ...(ev.opposers || []).map((o) => ({ ...o, side: "D" }))].filter((o) => o && o.c);
          const seenH = new Set();
          for (const o of helpers) {
            need(o.c !== ev.attacker && o.c !== ev.defender, "A helper must be a third country.");
            need(!seenH.has(o.c), cname(o.c) + " is listed twice."); seenH.add(o.c);
            need((o.loss || 0) <= country(st, o.c).hold.D && (o.pledged ?? o.loss) <= country(st, o.c).hold.D, cname(o.c) + " holds only " + country(st, o.c).hold.D + " Military.");
            need((o.loss || 0) <= (o.pledged ?? o.loss), cname(o.c) + " can't lose more than it sent.");
          }
          if (viaDir) {
            // Survivors go back to each country in proportion to what it committed (largest remainders first).
            const parts = Object.entries(viaDir.commit).map(([c, a]) => ({ c, d: (a || {}).D || 0 })).filter((q) => q.d > 0);
            const surv = Math.max(0, escrow - ev.attackerLoss);
            for (const q of parts) { q.back = escrow ? Math.floor(surv * q.d / escrow) : 0; q.rem = escrow ? surv * q.d / escrow - q.back : 0; }
            let rest = surv - parts.reduce((t, q) => t + q.back, 0);
            for (const q of [...parts].sort((a, b) => b.rem - a.rem)) { if (rest <= 0) break; q.back++; rest--; }
            for (const q of parts) country(st, q.c).hold.D += q.back;
            viaDir.ruling = ev.attackerWins ? "success" : "fail"; viaDir.military = true; viaDir.outcome = viaDir.outcome || ("Attack on " + cname(ev.defender) + (ev.attackerWins ? ": won" : ": failed")); }
          else A.hold.D -= ev.attackerLoss;
          D.hold.D -= ev.defenderLoss;
          for (const o of helpers) country(st, o.c).hold.D -= (o.loss || 0);
          if (ev.toProv || (ev.units && ev.units.length)) { // map side of the attack
            if (ev.toProv) need(ownerOf(st, ev.toProv) === ev.defender, cname(ev.defender) + " doesn't hold " + ev.toProv + ".");
            const att = st.units.filter((u) => (ev.units || []).includes(u.id) && u.c === ev.attacker);
            // Hired mercenaries take losses first, and their losses don't come off Military holdings (they aren't Military).
            const mA = cutUnits(att.filter((u) => u.merc), ev.attackerLoss); cutUnits(att.filter((u) => !u.merc), ev.attackerLoss - mA); A.hold.D += mA;
            const there = st.units.filter((u) => u.c === ev.defender && u.prov === ev.toProv);
            const mD = cutUnits(there.filter((u) => u.merc), ev.defenderLoss); D.hold.D += mD;
            const cut = mD + cutUnits(there.filter((u) => !u.merc), ev.defenderLoss - mD); cutUnits(unitsOf(st, ev.defender).filter((u) => u.prov !== ev.toProv), ev.defenderLoss - cut);
            // Only ground troops take a province: an air or sea attack that wins clears the defenders but doesn't hold it.
            const ground = !att.length || att.some((u) => u.n > 0 && domainOf(u.type) === "land");
            if (ev.attackerWins && ev.toProv) {
              for (const u of st.units) if (u.prov === ev.toProv && u.c !== ev.attacker) u.n = 0; // defenders still there retreat off the map
              if (ground) {
                if (ev.attacker === provHome(ev.toProv)) delete st.provOwner[ev.toProv]; else st.provOwner[ev.toProv] = ev.attacker;
                for (const u of att) if (u.n > 0 && domainOf(u.type) === "land") relocate(st, u, ev.toProv, u.n);
                const bs = st.bases.filter((b) => b.prov === ev.toProv);
                st.notes.push(cname(ev.attacker) + " took " + ev.toProv + " from " + cname(ev.defender) + (bs.length ? ", with its " + bs.map((b) => R.bases[b.kind].label.toLowerCase() + " in " + b.city).join(", ") : "") + ".");
              } else st.notes.push(cname(ev.attacker) + " struck " + ev.toProv + " from the air or sea and cleared it, but only ground troops can take it.");
            }
            st.units = st.units.filter((u) => u.n > 0);
          }
          const left = (ev.committed || 0) - ev.attackerLoss;
          if (ev.attackerWins && ev.homeland) {
            enterCrisis(st, ev.defender, "lost an attack on its homeland to " + cname(ev.attacker) + (left > 0 ? ", which occupies it" : ""), left > 0 ? "occupation" : "homeland");
            if (left > 0) { D.occupiedBy = ev.attacker; D.occupiers = left; st.notes.push(cname(ev.attacker) + " occupies " + cname(ev.defender) + " with " + left + " Military left after the attack."); } // Tillotson, Dec 9
          }
          break;
        }

        case "deploy": { // dais: put Military on the map as a battalion
          need(Number.isSafeInteger(ev.n) && ev.n > 0, "Give a whole number of Military.");
          need(ownerOf(st, ev.prov) === ev.c, cname(ev.c) + " doesn't hold " + ev.prov + ".");
          need(unitSum(st, ev.c) + ev.n <= milCap(st, ev.c), cname(ev.c) + " has only " + (milCap(st, ev.c) - unitSum(st, ev.c)) + " Military not on the map yet.");
          if (st.milOn && !ev.override) ruleErr(false, "Troops are mobilized at a base now: click a base on the map.");
          if (ev.unitType) need(R.units[ev.unitType], "Unknown unit type " + ev.unitType + ".");
          placeUnit(st, ev.c, ev.prov, ev.n, ev.unitType); break;
        }
        case "startTroops": { // dais: an older game gets the starting bases and troops (new games get them at the start)
          need(!st.milOn, "Starting troops were already placed.");
          placeStart(st); st.notes.push("Starting troops placed: an army base in every capital and infantry from each country's population."); break;
        }
        case "buildBase": case "upgradeBase": { // Dec 11 (parent): army, air and naval bases in cities, levels 1 to 3
          phaseIs(st, "SPEND", ev);
          const t = geo().city[ev.city], B = R.bases[ev.kind]; need(t, "Unknown city " + ev.city + "."); need(B, "Unknown base kind " + ev.kind + ".");
          need(baseOwnerOk(st, t, ev.c), cname(ev.c) + " doesn't hold " + t.n + " (" + t.prov + ").");
          if (B.coastal && !ev.override) ruleErr(coastCity(t), t.n + " isn't on the coast, so it can't have a naval base.");
          const b = findBase(st, t.n, ev.kind), to = b ? b.lv + 1 : 1;
          if (ev.type === "buildBase") need(!b, t.n + " already has a " + B.label.toLowerCase() + " (level " + (b && b.lv) + "). Upgrade it instead.");
          else need(b, t.n + " has no " + B.label.toLowerCase() + " to upgrade.");
          need(to <= R.maxBaseLevel, B.label + " in " + t.n + " is already at the top level (" + R.maxBaseLevel + ").");
          const cost = B.cost[to - 1] || B.cost[B.cost.length - 1];
          spend(st, ev.c, cost, B.label.toLowerCase() + " level " + to);
          if (b) b.lv = to; else addBase(st, t, ev.kind, 1);
          break;
        }
        case "mobilize": { // Dec 11 (parent): new units come from a base of the right kind and level, in its province
          const T = R.units[ev.unitType]; need(T, "Unknown unit type " + ev.unitType + ".");
          need(Number.isSafeInteger(ev.n) && ev.n > 0, "Give a whole number of Military.");
          const b = findBase(st, ev.city, T.base); need(b, (ev.city || "That city") + " has no " + R.bases[T.base].label.toLowerCase() + ".");
          need(baseOwner(st, b) === ev.c, cname(ev.c) + " doesn't hold the " + R.bases[T.base].label.toLowerCase() + " in " + b.city + ".");
          need(b.lv >= T.lv, T.label + " need a level " + T.lv + " " + R.bases[T.base].label.toLowerCase() + ". The one in " + b.city + " is level " + b.lv + ".");
          const used = b.mob && b.mob.turn === st.turn ? b.mob.n : 0, lim = R.mobilizePerLevel * b.lv;
          if (!ev.override) ruleErr(used + ev.n <= lim, "The level " + b.lv + " base in " + b.city + " mobilizes up to " + lim + " a turn" + (used ? " and already mobilized " + used : "") + ".");
          need(unitSum(st, ev.c) + ev.n <= milCap(st, ev.c), cname(ev.c) + " has only " + (milCap(st, ev.c) - unitSum(st, ev.c)) + " Military not on the map yet.");
          spend(st, ev.c, times(T.cost, ev.n), T.label.toLowerCase());
          b.mob = { turn: st.turn, n: used + ev.n };
          placeUnit(st, ev.c, b.prov, ev.n, ev.unitType); break;
        }
        case "hireMerc": { // Dec 11 (parent): mercenaries from a neutral outpost, paid in resources, not Military
          phaseIs(st, "SPEND", ev);
          const o = R.outposts.find((x) => x.id === ev.outpost); need(o, "Unknown outpost " + ev.outpost + ".");
          const type = ev.unitType || "inf"; need(type === "inf" || (type === "tank" && o.tank), o.name + " hires " + (o.tank ? "infantry or tanks" : "infantry only") + ".");
          need(Number.isSafeInteger(ev.n) && ev.n > 0, "Give a whole number of mercenaries.");
          need(ownerOf(st, o.prov) === ev.c || landN(o.prov).some((q) => ownerOf(st, q) === ev.c), cname(ev.c) + " must hold " + o.prov + " or a province next to it to hire at " + o.name + ".");
          const k = st.turn + ":" + o.id, used = st.hired[k] || 0;
          if (!ev.override) ruleErr(used + ev.n <= R.merc.perTurn, o.name + " has " + (R.merc.perTurn - used) + " mercenaries for hire this turn.");
          spend(st, ev.c, times(type === "tank" ? R.merc.tankCost : R.merc.cost, ev.n), "mercenaries");
          st.hired[k] = used + ev.n;
          placeUnit(st, ev.c, o.prov, ev.n, type, { merc: true, until: st.turn + R.merc.turns - 1 }); break;
        }
        case "move": { // dais: move a battalion (or part of it) to another province the country holds
          const u = st.units.find((v) => v.id === ev.unit); need(u, "That battalion is gone.");
          const own = ownerOf(st, ev.to), dom = domainOf(u.type);
          if (st.milOn && !ev.override) { // Dec 11 (parent): movement rules by unit type
            if (dom === "land") ruleErr(reach.land(st, u, ev.to), R.units[u.type].label + " move " + R.units[u.type].move + " province(s) at a time, over land, through provinces " + cname(u.c) + " holds.");
            if (dom === "air") ruleErr(reach.air(st, u, ev.to), "Aircraft fly up to " + R.units[u.type].move + " provinces from where they are.");
            if (dom === "sea") ruleErr(reach.sea(st, u, ev.to), R.units[u.type].label + " stay in coastal provinces and sail up to " + R.units[u.type].range + " map units by sea (" + ev.to + " is " + (coastal(ev.to) ? (seaDist(u.prov, ev.to) === Infinity ? "not reachable by sea" : seaDist(u.prov, ev.to) + " away") : "inland") + ").");
          }
          if (dom === "sea") need(coastal(ev.to) || ev.override, ev.to + " has no coast.");
          if (own !== u.c && dom === "air") need(false, "Aircraft only land in provinces " + cname(u.c) + " holds. To hit " + ev.to + ", record an attack.");
          if (own !== u.c && dom === "land") { // Dec 11 (parent): infantry can occupy a province with no defending troops in it
            need(!st.units.some((v) => v.prov === ev.to && v.c !== u.c), ev.to + " has troops in it. To take it, record an attack.");
            if (u.c === provHome(ev.to)) delete st.provOwner[ev.to]; else st.provOwner[ev.to] = u.c;
            st.notes.push(cname(u.c) + " occupied " + ev.to + " (no troops defended it)" + (own !== provHome(ev.to) ? ", taking it from " + cname(own) : "") + ".");
          }
          const n = ev.n == null ? u.n : ev.n; need(Number.isSafeInteger(n) && n > 0 && n <= u.n, "That battalion has " + u.n + ".");
          relocate(st, u, ev.to, n); st.units = st.units.filter((v) => v.n > 0); break;
        }
        case "disband": { const u = st.units.find((v) => v.id === ev.unit); need(u, "That battalion is gone."); const n = ev.n == null ? u.n : Math.min(u.n, ev.n); u.n -= n; st.units = st.units.filter((v) => v.n > 0); break; } // the Military stays in holdings
        case "setOwner": { // dais ruling on who holds a province
          need(ev.prov, "Pick a province."); country(st, ev.c);
          if (ev.c === provHome(ev.prov)) delete st.provOwner[ev.prov]; else st.provOwner[ev.prov] = ev.c;
          for (const u of st.units) if (u.prov === ev.prov && u.c !== ev.c) u.n = 0; // other troops there leave the map
          st.units = st.units.filter((v) => v.n > 0); st.notes.push(ev.prov + " is now held by " + cname(ev.c) + "."); break;
        }

        case "resolution": { // Notes 98–104
          phaseIs(st, "SPEND", ev);
          need(!st.resolutions[ev.n], "Resolution " + ev.n + " already exists.");
          st.resolutions[ev.n] = { n: ev.n, turn: st.turn, title: ev.title || "", pledges: [], vote: null };
          break;
        }
        case "offer": {
          const s = ev.slip; const c = s ? s.c : ev.c; const n = s ? s.res : ev.res; const amt = s ? s.give : ev.give;
          s ? checkSlip(st, s, ev) : phaseIs(st, "SPEND", ev);
          const r = st.resolutions[n]; need(r, "There's no Resolution " + n + " yet.");
          need(!r.vote, "Resolution " + n + " has already been voted on.");
          for (const k of Object.keys(amt)) need(TRADABLE.includes(k), LABEL[k] + " can't be offered.");
          const h = country(st, c).hold; for (const [k, v] of Object.entries(amt)) need(h[k] >= v, cname(c) + " holds only " + h[k] + " " + LABEL[k] + ".");
          spend(st, c, amt, "offering"); // Tillotson, Dec 10: offered resources leave the game when offered, pass or fail
          r.pledges.push({ c, give: amt, slip: s?.id, collected: amt });
          if (s) st.usedSlips[s.id] = ev.id;
          break;
        }
        case "vote": {
          const r = st.resolutions[ev.n]; need(r && !r.vote, "No open Resolution " + ev.n + ".");
          const vetoes = (ev.vetoes || []).filter((c) => VETO.includes(c));
          const passed = ev.yes > ev.no && vetoes.length === 0; // Note 125: majority of the countries that vote; Note 103 veto
          r.vote = { yes: ev.yes, no: ev.no, vetoes, passed };
          // Offerings were already taken when offered, and aren't given back if it fails (Tillotson, Dec 10).
          break;
        }

        case "adjust": { // dais correction, always logged with a reason
          need(ev.reason, "Give a reason for the correction.");
          const x = country(st, ev.c);
          for (const [k, n] of Object.entries(ev.delta || {})) { need(x.hold[k] + n >= 0, "That would make " + LABEL[k] + " negative."); x.hold[k] += n; }
          for (const [k, l] of Object.entries(ev.levels || {})) x.levels[k] = l;
          if (ev.crisis === 0) endCrisis(st, ev.c, "dais correction");
          if (ev.ghg != null) { st.ghg += ev.ghg; if (S.ghgFloorZero && st.ghg < 0) st.ghg = 0; }
          break;
        }
        case "jump": { // dais setting: put the game at a turn and phase without running income or maintenance
          need(ev.turn >= 1 && ev.turn <= S.turns && ["NEWS", "TRADE", "SPEND"].includes(ev.phase), "Pick a turn from 1 to " + S.turns + " and a phase.");
          st.turn = ev.turn; st.phase = ev.phase; st.offers = {};
          for (const c of codes) Object.assign(st.countries[c], { raised: 0, directive: null, paid: null, owed: 0, maintFailed: false, drawn: null });
          st.notes.push("The dais set the game to turn " + ev.turn + ", " + PHASE_LABEL[ev.phase] + ".");
          break;
        }
        case "importState": { // dais: start from a turn code (e.g. a game played before this dais). Sets numbers as they were.
          need(ev.turn >= 0 && ev.turn <= S.turns && PHASES.includes(ev.phase), "That turn code has no valid turn and phase.");
          st.turn = ev.turn; st.phase = ev.phase; st.offers = {};
          if (ev.ghg != null) st.ghg = ev.ghg;
          for (const [c, row] of Object.entries(ev.countries || {})) {
            if (!st.countries[c]) continue; const x = st.countries[c];
            for (const k of ALL) if (row.hold && row.hold[k] != null) x.hold[k] = Math.max(0, Math.floor(row.hold[k]));
            for (const k of Object.keys(ENGINES)) if (row.lvl && row.lvl[k] != null) x.levels[k] = row.lvl[k];
            Object.assign(x, { raised: 0, directive: null, paid: null, owed: 0, maintFailed: false, drawn: null });
            if (row.crisisUntil > 0) { x.crisis = 1; x.crisisFrom = Math.min(st.turn, row.crisisUntil); x.crisisUntil = row.crisisUntil; x.causes = { [ev.cause || "maint"]: true }; x.crisisLog.push({ turn: st.turn, why: "carried over from the loaded turn code", cause: ev.cause || "maint" }); }
            else if (x.crisis) { x.crisis = 0; x.causes = {}; }
          }
          if (Dm && ev.demog) for (const [c, a] of Object.entries(ev.demog)) { const d = st.demog[c] && Dm.unpack(a); if (d) { st.demog[c] = d; syncPop(st, c); } }
          st.notes.push("The dais loaded the numbers from " + (ev.label || "a turn code") + ": turn " + ev.turn + ", " + PHASE_LABEL[ev.phase] + ".");
          break;
        }
        case "policy": { // dais: a country turns a population policy on or off (any phase); costs are paid each new turn
          need(Dm, "Demography is turned off in Setup.");
          const p = Dm.POLICY[ev.policy]; need(p, "Unknown policy " + ev.policy + "."); country(st, ev.c);
          const d = st.demog[ev.c]; need(d, "No population numbers for " + cname(ev.c) + ".");
          if (ev.on) {
            need(!d.policies.includes(p.id), cname(ev.c) + " already has " + p.name + ".");
            for (const k of p.conflicts || []) if (d.policies.includes(k)) { d.policies = d.policies.filter((q) => q !== k); st.notes.push(cname(ev.c) + " dropped " + Dm.POLICY[k].name + "."); }
            const cost = Dm.costOf(p.id), x = st.countries[ev.c];
            need(canPay(x, cost), cname(ev.c) + " can't pay for " + p.name + " (" + amountsText(cost) + " now, and each turn).");
            for (const [k, n] of Object.entries(cost)) x.hold[k] -= n;
            d.policies.push(p.id);
            st.notes.push(cname(ev.c) + " adopted " + p.name + (Object.keys(cost).length ? " (paid " + amountsText(cost) + "; the same each new turn)" : "") + ".");
          } else {
            need(d.policies.includes(p.id), cname(ev.c) + " doesn't have " + p.name + ".");
            d.policies = d.policies.filter((q) => q !== p.id); st.notes.push(cname(ev.c) + " ended " + p.name + ".");
          }
          break;
        }
        case "withdraw": { const x = country(st, ev.c); need(x.occupiedBy, cname(ev.c) + " isn't occupied."); st.notes.push(cname(x.occupiedBy) + " has left " + cname(ev.c) + "."); x.occupiedBy = null; x.occupiers = 0; endCause(st, ev.c, "occupation"); break; }
        case "crisis": enterCrisis(st, ev.c, ev.reason || "dais ruling", "dais"); break;
        case "endCrisis": { const x = country(st, ev.c); need(x.crisis, cname(ev.c) + " isn't in crisis."); endCrisis(st, ev.c, ev.reason || "dais ruling"); break; }
        default: throw Error("Unknown event " + ev.type);
      }
      trimUnits(st);
      return st;
    }

    // Replays every event that isn't voided. Returns the state plus any event that no longer applies (e.g. after an undo).
    function replay(events) {
      const st = initial(); const broken = [];
      for (const ev of events) {
        if (ev.voided) continue;
        const before = clone(st);
        try { apply(st, ev); } catch (e) { broken.push({ id: ev.id, error: e.message }); Object.assign(st, before); }
      }
      return { state: st, broken };
    }

    // Try an event against the current state without committing.
    function check(events, ev) { const { state } = replay(events); apply(clone(state), ev); return true; }

    // A6: the turn code the dais pastes into Teams. Everyone sees everyone (perfect information).
    // Population tokens for maintenance (Notes A9–A10): facts.P when the starting numbers have it, else Manpower.
    const popOf = (c, x) => { if (x.popTok != null) return x.popTok; const P = config.countries[c].facts.P?.units; return P != null ? Math.floor(P) : x.hold.W; };
    function stateCode(st) {
      const rows = codes.map((c) => { const x = st.countries[c]; return c + ":" + ALL.map((k) => x.hold[k]).join(",") + ":" + Object.keys(ENGINES).map((k) => x.levels[k]).join(",") + ":" + (x.crisis ? x.crisisUntil : 0) + ":" + popOf(c, x); }); // crisis field = last turn of the crisis (0 = none)
      return ["SUN1", "STATE", config.period || "", st.turn, st.phase, st.ghg, rows.join(";"), "END" + rows.length].join("|"); // END<n> lets the Planner spot a cut-off code
    }

    // Demography for the turn code: only countries that differ from the start (none in turn 1), packed small.
    const demogOf = (st) => { if (!st.demog) return null; const o = {}; for (const c of codes) { const a = Dm.pack(st.demog[c]), s = Dm.pack(dStart[c]); if (a.join() !== s.join()) o[c] = a; } return Object.keys(o).length ? o : null; };
    const demogStart = (c) => dStart[c];
    // compact map military for the turn code: u "USA-3:4,RUS-1:2@USA~tank,LBY-4:3@SDN*4" (~type, *last turn of a merc
    // contract), b ["Paris:army2", "Marseille:naval1"] (city:kind level). Older readers ignore b and the suffixes.
    const milOf = (st) => { const m = { o: { ...st.provOwner }, u: st.units.map((u) => u.prov + ":" + u.n + (u.c !== provHome(u.prov) ? "@" + u.c : "") + (u.type !== "inf" ? "~" + u.type : "") + (u.merc ? "*" + u.until : "")).join(",") }; if (st.bases?.length) m.b = st.bases.map((b) => b.city + ":" + b.kind + b.lv); return m; };
    // For the dais: what the military rules allow (no state change).
    const mil = { rules: R, coastal, coastCity, seaDist, seaNbrs, city: (n) => geo().city[n], canReach: (st, u, to) => (reach[domainOf(u.type)] || reach.land)(st, u, to), baseOwner, findBase, outpostOpen: (st, o, c) => ownerOf(st, o.prov) === c || landN(o.prov).some((q) => ownerOf(st, q) === c),
      baseCost: (kind, lv) => R.bases[kind].cost[lv - 1], mobilized: (st, b) => (b.mob && b.mob.turn === st.turn ? b.mob.n : 0), hiredAt: (st, o) => st.hired?.[st.turn + ":" + o.id] || 0, free: (st, c) => milCap(st, c) - unitSum(st, c) };
    return { settings: S, codes, stateCode, milOf, demogOf, demogStart, pTok0: (c) => pTok0[c], ownerOf, cname, initial, apply, replay, check, mil };
  }

  const CAUSE_LABEL = { maint: "can't meet maintenance", land: "spending all Land use", occupation: "occupied", homeland: "lost its homeland defense", dais: "dais ruling" };
  const api = { MIL, CAUSE_LABEL, create, parseSlip, check4, median, maintDraw, TRADABLE, ALL, ENGINES, LABEL, PHASES, PHASE_LABEL, SLIP_PHASE, VETO, DEFAULT_SETTINGS, amountsText };
  if (typeof module !== "undefined") module.exports = api; else root.SunEngine = api;
})(this);
