// SUN demographics: baseline numbers, population policies, and a simple yearly projection (one turn = one year).
// Shared by the engine (it advances each country one year per turn), the Dais and the Planner (charts, "what if").
// Works in the browser (window.SunDemog) and in node (require("./demog.js")).
(function (root) {
  // Approximate values for about 2023–2024, rounded, from UN World Population Prospects 2024 / World Bank figures
  // as remembered (not looked up line by line): treat them as classroom estimates, not statistics.
  // [total fertility rate, annual population growth %, net migration per 1000, share aged 65+ %, median age, births per 1000]
  // The death rate is derived so that births − deaths + migration = growth (so the baseline path matches growth).
  const BASE = {
    AGO: [5.1, 3.0, 0, 2.5, 16.5, 37], ARG: [1.5, 0.35, 0.1, 12, 33, 11], AUS: [1.5, 1.3, 8, 17, 38, 11.5],
    BRA: [1.6, 0.4, 0, 10.5, 34, 12], CHN: [1.0, -0.15, -0.2, 14.5, 39.5, 6.4], CUB: [1.4, -1.0, -10, 16.5, 42, 8.5],
    COD: [6.0, 3.2, -0.2, 3, 16, 41], DEU: [1.35, 0.1, 4.5, 22.5, 45.5, 8.1], ESP: [1.12, 0.6, 9, 20.5, 45.5, 6.6],
    ETH: [4.0, 2.5, 0.2, 3.1, 19, 31], FRA: [1.65, 0.25, 1.5, 21.5, 42, 10], FSM: [2.7, 0.5, -10, 6, 25, 21],
    GBR: [1.45, 0.7, 7, 19, 40.5, 9.8], IDN: [2.15, 0.8, -0.3, 7.5, 30, 15.5], IND: [2.0, 0.9, -0.4, 7.1, 28.8, 16.2],
    ISR: [2.9, 1.6, 1, 12.5, 30, 19.5], ITA: [1.2, -0.05, 4.5, 24.5, 48, 6.4], JPN: [1.2, -0.55, 1.2, 29.5, 49, 6],
    KAZ: [3.0, 1.2, -0.5, 8.5, 31, 20], KEN: [3.3, 2.0, -0.2, 3, 20, 26.5], LBY: [2.4, 1.1, -0.5, 5, 29, 17],
    MEX: [1.8, 0.75, -0.5, 8.5, 30, 14], NER: [6.1, 3.7, -0.2, 2.6, 15, 45], NGA: [4.5, 2.1, -0.3, 3, 18, 33],
    PAK: [3.5, 1.9, -1, 4.3, 20.5, 27], RUS: [1.41, -0.3, 1, 16.5, 40, 8.6], SAU: [2.3, 1.5, 3, 3, 30, 15],
    SDN: [4.4, 2.0, -4, 3.5, 19, 33], SSD: [4.3, 1.6, -2, 3, 19, 29], TUR: [1.51, 0.5, -1, 10.2, 33.5, 12.5],
    UKR: [1.0, -1.0, -2, 19, 42, 6], USA: [1.62, 0.5, 3, 18, 38.5, 10.7], VNM: [1.9, 0.7, -0.6, 9.5, 33, 13.5],
    ZAF: [2.2, 1.05, 1.5, 6.5, 28, 18.5],
  };
  const FALLBACK = [2.2, 1.0, 0, 8, 30, 18];
  function base(c) {
    const [tfr, growth, mig, old65, medAge, cbr] = BASE[c] || FALLBACK;
    return { tfr, growth, mig, old65, medAge, cbr, cdr: Math.max(1, cbr + mig - growth * 10), known: !!BASE[c] };
  }

  // Policies. Effects multiply the baseline rates (or add to them). Costs are flat, in game tokens: paid when the
  // policy is adopted and again each new turn after income (big countries already pay big maintenance, so no
  // size scaling). Numbers are modest on purpose.
  const POLICIES = [
    { id: "one-child", name: "One-child policy", short: "One child",
      effect: { birth: 0.6 }, cost: {}, conflicts: ["baby-bonus"],
      what: "Births fall by 40%. No token cost, but deeply unpopular: the dais may rule unrest. Fewer children now means fewer workers ~15 years later." },
    { id: "baby-bonus", name: "Pay families to have children (baby bonus)", short: "Baby bonus",
      effect: { birth: 1.12 }, cost: { G: 1, F: 1 }, conflicts: ["one-child"],
      what: "Births rise by 12% (about what cash bonuses achieved in Hungary or Poland). Babies take ~15 years to reach working age, so in this game it mostly adds population (and maintenance)." },
    { id: "open-imm", name: "Open immigration", short: "Open borders",
      effect: { migAdd: 4 }, cost: { F: 1 }, conflicts: ["limit-imm"],
      what: "4 more immigrants per 1000 people each year, almost all of working age: Manpower grows right away." },
    { id: "limit-imm", name: "Restrict immigration", short: "Closed borders",
      effect: { migCap: 0.3 }, cost: {}, conflicts: ["open-imm"],
      what: "Net immigration falls to 30% of today (emigration is unchanged). No cost; working-age population grows more slowly." },
    { id: "retire-later", name: "Raise the retirement age", short: "Retire later",
      effect: { retire: 0.7 }, cost: {},
      what: "30% fewer people leave the workforce each year. No token cost; pension protests are likely." },
    { id: "health", name: "Public healthcare push", short: "Healthcare",
      effect: { death: 0.9 }, cost: { T: 1 },
      what: "Deaths fall by 10%. People live longer: more population and more over-65s." },
  ];
  const POLICY = Object.fromEntries(POLICIES.map((p) => [p.id, p]));
  const costOf = (id) => ({ ...(POLICY[id]?.cost || {}) });

  const r3 = (x) => Math.round(x * 1000) / 1000;
  // Starting numbers (millions) from the config's facts: P raw = total population, W raw = population aged 15–64.
  function start(c, facts) {
    const b = base(c), f = facts || {};
    const pop = f.P?.raw ? f.P.raw / 1e6 : (f.P?.units || f.W?.units || 1) * 10;
    const wa = f.W?.raw ? f.W.raw / 1e6 : pop * 0.64;
    const old = Math.min(pop - wa, pop * b.old65 / 100);
    return { pop: r3(pop), wa: r3(wa), old: r3(Math.max(0, old)), policies: [] };
  }

  // One year. d = { pop, wa, old, policies }. Cohort-lite: under-15s age into working age at 1/15 a year (so births
  // reach the workforce only after ~15 years), working-age people turn 65 at a rate that grows with median age,
  // deaths fall mostly on the over-65s, and migrants arrive at working age.
  function step(c, d, policies) {
    const b = base(c), pol = (policies || d.policies || []).map((id) => POLICY[id]).filter(Boolean);
    let birth = 1, death = 1, migAdd = 0, migCap = 1, retire = 1;
    for (const p of pol) { const e = p.effect; if (e.birth) birth *= e.birth; if (e.death) death *= e.death; if (e.migAdd) migAdd += e.migAdd; if (e.migCap != null) migCap = Math.min(migCap, e.migCap); if (e.retire) retire *= e.retire; }
    const pop = d.pop, young = Math.max(0, pop - d.wa - d.old);
    const mig = (b.mig > 0 ? b.mig * migCap : b.mig) + migAdd;
    const B = b.cbr * birth * pop / 1000, D = b.cdr * death * pop / 1000, M = mig * pop / 1000;
    const wO = d.old * 0.05, wR = (pop - d.old) * 0.003, toOld = wO + wR > 0 ? D * wO / (wO + wR) : 0, toRest = D - toOld;
    const dY = pop - d.old > 0 ? toRest * young / (pop - d.old) : 0, dW = toRest - dY;
    const age1 = young / 15, age2 = d.wa * 0.02 * Math.pow(b.medAge / 45, 1.5) * retire;
    const ny = Math.max(0, young + B - dY - age1);
    const nw = Math.max(0, d.wa + age1 - age2 - dW + M);
    const no = Math.max(0, d.old + age2 - toOld);
    return { pop: r3(ny + nw + no), wa: r3(nw), old: r3(no), policies: [...(d.policies || [])] };
  }
  // Yearly path for `years` years after d (index 0 = d itself).
  function project(c, d, years, policies) {
    const out = [{ ...d }]; let x = d;
    for (let i = 0; i < years; i++) { x = step(c, x, policies); out.push(x); }
    return out;
  }
  // The policy list with some toggled (on → off, off → on); a policy turned on drops the ones it conflicts with.
  function toggled(active, ticks) {
    let out = (active || []).filter((id) => !ticks.has(id));
    for (const id of ticks) if (!(active || []).includes(id) && POLICY[id]) { out = out.filter((q) => !(POLICY[id].conflicts || []).includes(q)); out.push(id); }
    return out;
  }
  const growthPct = (c, d, policies) => { const n = step(c, d, policies); return d.pop ? (n.pop / d.pop - 1) * 100 : 0; };

  // Tokens: maintenance population and the Manpower refill follow population and working age relative to the start.
  const tokens = (d, s, pTok0, wTok0) => ({ P: Math.max(0, Math.round(pTok0 * d.pop / s.pop)), W: Math.max(0, Math.round(wTok0 * d.wa / s.wa)) });

  // Compact form for the turn code: [pop, wa, old, ...policyIds] in millions to 0.01.
  const r2 = (x) => Math.round(x * 100) / 100;
  const pack = (d) => [r2(d.pop), r2(d.wa), r2(d.old), ...(d.policies || [])];
  function unpack(a) {
    if (!Array.isArray(a) || a.length < 3 || ![a[0], a[1], a[2]].every((v) => Number.isFinite(Number(v)))) return null;
    return { pop: Number(a[0]), wa: Number(a[1]), old: Number(a[2]), policies: a.slice(3).map(String).filter((id) => POLICY[id]) };
  }
  const fmtM = (m) => m >= 100 ? Math.round(m) + "M" : m >= 10 ? m.toFixed(1) + "M" : m >= 1 ? m.toFixed(2) + "M" : Math.round(m * 1000) + "k";

  const api = { BASE, base, POLICIES, POLICY, costOf, toggled, start, step, project, growthPct, tokens, pack, unpack, fmtM };
  if (typeof module !== "undefined") module.exports = api; else root.SunDemog = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
