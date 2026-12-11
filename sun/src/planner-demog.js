// Planner: Demographics tab (Dec 11). Loaded after planner.js and uses its helpers (st, board, cfg, roster, nameOf,
// el, $, showTab, toast, refresh, turn, settings). Numbers come from the turn code's demog field; before a turn has
// passed every country is at its starting numbers (demog.js, from the class's starting data).
let dgC = ""; const dgTicks = new Set();
function demogOf(c) {
  const packed = board()?.demog?.[c];
  return (packed && SunDemog.unpack(packed)) || SunDemog.start(c, cfg().countries[c]?.facts);
}
function requestPolicy(p, on) {
  const tag = "[POLICY " + p.id + " " + (on ? "on" : "off") + "] ";
  const cost = Object.entries(p.cost).map(([k, n]) => n + " " + LABEL[k]).join(" and ");
  const say = $("dirSay").value.replace(/^\[POLICY [a-z-]+ (on|off)\]\s*/, "");
  $("dirSay").value = tag + (say || (on ? nameOf(st.country) + " adopts " + p.name.toLowerCase() + "." + (cost ? " We pay " + cost + " now and each turn." : "") : nameOf(st.country) + " ends " + p.name.toLowerCase() + "."));
  showTab("DIR"); $("dirSay").focus();
  toast("Added to your directive. Explain why, then press Add to my plan. It uses your one directive this turn.");
}
function renderDemogPane() {
  const box = $("pane-DEM"), U = SunDemogUI, Dm = SunDemog;
  const codes = roster(); if (!codes.includes(dgC)) dgC = codes.includes(st.country) ? st.country : codes[0];
  const c = dgC, d = demogOf(c), mine = c === st.country, t = turn();
  const YPT = Math.max(1, settings.yearsPerTurn || 5), ahead = Math.max(3, ((settings.turns || 9) - t) * YPT), year0 = 2026 + (Math.max(1, t) - 1) * YPT;
  const sel = el("select", { style: "width:auto", onchange: () => { dgC = sel.value; dgTicks.clear(); renderDemogPane(); } },
    ...codes.map((x) => el("option", { value: x, textContent: nameOf(x) + (x === st.country ? " (you)" : ""), selected: x === c })));
  const whatIf = dgTicks.size ? Dm.toggled(d.policies, dgTicks) : null;
  box.replaceChildren(
    el("div", { className: "row", style: "margin-top:0" }, el("h2", { style: "margin:0", textContent: "Demographics" }), el("span", { className: "grow" }), sel),
    el("p", { className: "hint", textContent: "Projection " + year0 + "–" + (year0 + ahead) + " (one turn = " + YPT + " years). Population sets your maintenance (population tokens) and working age sets your Manpower each turn. Babies take about 15 years to reach working age; immigrants count right away." }),
    U.facts(c, d), U.charts(c, d, ahead, year0, whatIf),
    el("h3", { textContent: mine ? "Population policies: tick one to see what it would do" : "Population policies (" + nameOf(c) + ")" }),
    U.policyList({ active: d.policies, ticked: dgTicks, onTick: (id) => { dgTicks.has(id) ? dgTicks.delete(id) : dgTicks.add(id); renderDemogPane(); },
      action: mine ? (p, on) => el("button", { type: "button", className: "btn small" + (on ? "" : " go"), textContent: on ? "Request to end it" : "Request this policy", onclick: () => requestPolicy(p, !on) }) : null }),
    el("p", { className: "hint", textContent: "A request goes to the dais as your directive. The dais adopts the policy and takes its cost from your holdings; after that it costs the same each turn, right after income. If you can't pay, it lapses." }));
}
