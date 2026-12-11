// Dais: Demographics tab (Dec 11). Loaded after dais.js and uses its helpers (el, $, view, engine, commit, cname,
// sorted, toast). The rules are in engine.js ("policy" event) and demog.js; the charts in demog-ui.js.
let dgSel = null; const dgTick = new Set();
function dgApply(c, id, on) {
  try { commit({ type: "policy", c, policy: id, on }); toast(cname(c) + ": " + SunDemog.POLICY[id].name + (on ? " adopted." : " ended.")); }
  catch (e) { alert(e.message); }
}
function renderDemog(st) {
  const box = $("p-demog"); if (!box) return;
  if (!st.demog) { box.replaceChildren(el("p", { className: "hint", textContent: "Demography is off for this game. Turn it on in Setup → Rules." })); return; }
  const Dm = SunDemog, U = SunDemogUI, S = engine.settings;
  if (!st.demog[dgSel]) dgSel = sorted()[0];
  const rows = sorted().map((c) => {
    const d = st.demog[c], x = st.countries[c], g = Dm.growthPct(c, d, d.policies);
    const tr = el("tr", { className: c === dgSel ? "sel" : "", onclick: () => { dgSel = c; dgTick.clear(); renderDemog(view.state); } },
      el("td", { className: "l", textContent: cname(c) }), el("td", { textContent: Dm.fmtM(d.pop) }), el("td", { textContent: Dm.fmtM(d.wa) }),
      el("td", { textContent: Math.round(100 * d.old / d.pop) + "%" }), el("td", { className: g >= 0 ? "dg-pos" : "dg-neg", textContent: U.pct(g) }),
      el("td", { textContent: x.popTok ?? engine.pTok0(c) ?? "–" }), el("td", { textContent: x.refill.W }),
      el("td", { className: "l pol", textContent: d.policies.map((id) => Dm.POLICY[id].short).join(", ") }));
    return tr;
  });
  const table = el("table", { className: "dg-table" },
    el("thead", {}, el("tr", {}, ...[["Country", "l"], ["People"], ["Age 15–64"], ["65+"], ["Growth"], ["Pop. tok.", "", "Population tokens (maintenance = median engine level × this)"], ["Manpower", "", "Manpower refill each turn"], ["Policies", "l"]].map(([t, cl, ti]) => el("th", { className: cl || "", textContent: t, title: ti || "" })))),
    el("tbody", {}, ...rows));
  const c = dgSel, d = st.demog[c];
  const YPT = Math.max(1, (typeof S !== "undefined" ? S : settings).yearsPerTurn || 5), ahead = Math.max(3, (S.turns - st.turn) * YPT), year0 = 2026 + (Math.max(1, st.turn) - 1) * YPT;
  const whatIf = dgTick.size ? Dm.toggled(d.policies, dgTick) : null;
  const pane = el("div", { className: "box" },
    el("div", { className: "row", style: "margin-top:0" }, el("h2", { style: "margin:0", textContent: cname(c) }), el("span", { className: "hint", textContent: "projection " + year0 + "–" + (year0 + ahead) + " (one turn = " + YPT + " years)" })),
    U.facts(c, d), U.charts(c, d, ahead, year0, whatIf),
    el("h3", { textContent: "Population policies" }),
    el("p", { className: "hint", textContent: "Tick a policy to see its effect (dashed). A policy in force is paid for each new turn after income; if the country can't pay, it lapses. Population tokens (maintenance) and Manpower follow the numbers from turn 2 on." }),
    U.policyList({ active: d.policies, ticked: dgTick, onTick: (id) => { dgTick.has(id) ? dgTick.delete(id) : dgTick.add(id); renderDemog(view.state); },
      action: (p, on) => el("button", { type: "button", className: on ? "light" : "go", textContent: on ? "End it" : "Adopt", onclick: () => dgApply(c, p.id, !on) }) }));
  box.replaceChildren(el("div", { className: "dg-wrap" }, el("div", { className: "box", style: "max-height:78vh;overflow:auto;padding:0" }, table), pane));
}
// Directives that ask for a policy start with "[POLICY baby-bonus on]" (the Planner writes it): offer the button.
function demogDirButton(d) {
  const m = /\[POLICY ([a-z-]+) (on|off)\]/.exec(d.text || ""), st = view.state; if (!m || !st.demog || !SunDemog.POLICY[m[1]]) return null;
  const p = SunDemog.POLICY[m[1]], on = m[2] === "on", done = st.demog[d.c]?.policies.includes(p.id) === on;
  return el("div", { className: "row" }, done ? el("span", { className: "hint", textContent: "✓ " + p.name + (on ? " is in force." : " has ended.") })
    : el("button", { type: "button", className: "go", textContent: (on ? "Apply policy: " : "End policy: ") + p.name, title: "Commits the policy for " + cname(d.c) + " (costs are taken from its holdings). Rule on the directive separately.", onclick: () => dgApply(d.c, p.id, on) }));
}
