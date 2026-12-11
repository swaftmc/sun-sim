// SUN demographics screens, shared by the Dais and the Planner: small projection charts (inline SVG, no libraries)
// and the policy list. Each page supplies the numbers and what the buttons do.
(function (root) {
  const Dm = root.SunDemog;
  const NS = "http://www.w3.org/2000/svg";
  const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.flat().filter((k) => k != null && k !== false)); return e; };
  const s = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.append(...kids); return e; };
  const pct = (x) => (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(2) + "%";
  const BASE_COL = "#1d4560", ALT_COL = "#c2571a";

  // One small line chart: base path solid, "what if" path dashed. ys: arrays of values, one per year.
  function lineChart(title, years, base, alt) {
    const W = 206, H = 112, L = 42, R = 10, T = 8, B = 20;
    const all = [...base, ...(alt || [])], lo0 = Math.min(...all), hi0 = Math.max(...all), pad = Math.max((hi0 - lo0) * 0.15, hi0 * 0.005, 0.001);
    const lo = lo0 - pad, hi = hi0 + pad;
    const X = (i) => L + (W - L - R) * (years.length > 1 ? i / (years.length - 1) : 0), Y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
    const path = (vs) => vs.map((v, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1)).join("");
    const svg = s("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "img", "aria-label": title, class: "dg-chart" });
    for (const v of [lo0, hi0]) {
      svg.append(s("line", { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: "#d3ddda", "stroke-width": 1 }));
      svg.append(s("text", { x: L - 4, y: Y(v) + 4, "text-anchor": "end", "font-size": 10, fill: "#557079" }, Dm.fmtM(v)));
    }
    svg.append(s("text", { x: L, y: H - 5, "font-size": 10, fill: "#557079" }, String(years[0])));
    svg.append(s("text", { x: W - R, y: H - 5, "text-anchor": "end", "font-size": 10, fill: "#557079" }, String(years[years.length - 1])));
    svg.append(s("path", { d: path(base), fill: "none", stroke: BASE_COL, "stroke-width": 2, "stroke-linejoin": "round" }));
    if (alt) svg.append(s("path", { d: path(alt), fill: "none", stroke: ALT_COL, "stroke-width": 2, "stroke-dasharray": "5 3", "stroke-linejoin": "round" }));
    const end = base[base.length - 1], endAlt = alt ? alt[alt.length - 1] : null;
    return h("figure", { className: "dg-fig" }, h("figcaption", {}, h("b", { textContent: title }), " ",
      h("span", { className: "hint", textContent: Dm.fmtM(base[0]) + " → " + Dm.fmtM(end) }),
      alt ? h("span", { className: "dg-alt", textContent: " (" + Dm.fmtM(endAlt) + ")" }) : null), svg);
  }

  // Three charts (population, working age, 65+) for country c from its current numbers d, `years` ahead.
  // whatIf: a policy list to compare with (dashed), or null.
  function charts(c, d, years, year0, whatIf) {
    const base = Dm.project(c, d, years, d.policies);
    const same = !whatIf || whatIf.slice().sort().join() === (d.policies || []).slice().sort().join();
    const alt = same ? null : Dm.project(c, d, years, whatIf);
    const ys = base.map((_, i) => year0 + i);
    const pick = (arr, k) => arr && arr.map((x) => x[k]);
    return h("div", { className: "dg-charts" },
      lineChart("Population", ys, pick(base, "pop"), pick(alt, "pop")),
      lineChart("Working age (15–64)", ys, pick(base, "wa"), pick(alt, "wa")),
      lineChart("Aged 65+", ys, pick(base, "old"), pick(alt, "old")),
      h("div", { className: "dg-key hint" }, h("span", { className: "dg-sw", style: "border-top:2px solid " + BASE_COL }), " current policies",
        alt ? [h("span", { className: "dg-sw", style: "border-top:2px dashed " + ALT_COL + ";margin-left:12px" }), " with the policies you ticked"] : null));
  }

  // Facts line under the charts.
  function facts(c, d) {
    const b = Dm.base(c), young = Math.max(0, d.pop - d.wa - d.old);
    const dep = d.wa ? Math.round(100 * (young + d.old) / d.wa) : 0;
    return h("div", { className: "dg-facts" },
      ...[["Population", Dm.fmtM(d.pop)], ["Working age", Dm.fmtM(d.wa)], ["Aged 65+", Dm.fmtM(d.old) + " (" + Math.round(100 * d.old / d.pop) + "%)"],
        ["Growth / year", pct(Dm.growthPct(c, d, d.policies))], ["Children per woman", (b.tfr).toFixed(1)], ["Median age", String(b.medAge)],
        ["Dependants per 100 workers", String(dep)]].map(([k, v]) => h("div", {}, h("span", { className: "hint", textContent: k }), h("b", { textContent: v }))));
  }

  // The policy list. opts: { active: [ids], ticked: Set of ids (what if), onTick(id), action(policy, isOn) -> element or null }
  function policyList(opts) {
    return h("div", { className: "dg-pols" }, ...Dm.POLICIES.map((p) => {
      const on = opts.active.includes(p.id), cost = Object.entries(p.cost);
      const tick = h("input", { type: "checkbox", checked: opts.ticked.has(p.id), title: "Show what this would do on the charts", onchange: () => opts.onTick(p.id) });
      return h("div", { className: "dg-pol" + (on ? " on" : "") },
        h("label", { className: "dg-ph" }, tick, " ", h("b", { textContent: p.name }), on ? h("span", { className: "dg-badge", textContent: "in force" }) : null),
        h("div", { className: "hint", textContent: p.what }),
        h("div", { className: "row", style: "margin:4px 0 0" }, h("span", { className: "dg-cost", textContent: cost.length ? "Costs " + cost.map(([k, n]) => n + " " + root.SunEngine.LABEL[k]).join(" + ") + " when adopted and each turn" : "No token cost" }), h("span", { className: "grow" }), opts.action ? opts.action(p, on) : null));
    }));
  }

  const CSS = `
.dg-charts { display:flex; flex-wrap:wrap; gap:6px 14px; align-items:flex-end; }
.dg-fig { margin:0; }
.dg-fig figcaption { font-size:13px; }
.dg-alt { color:#c2571a; font-size:13px; font-weight:600; }
.dg-key { width:100%; display:flex; align-items:center; gap:4px; }
.dg-sw { display:inline-block; width:22px; height:0; }
.dg-facts { display:grid; grid-template-columns:repeat(auto-fill, minmax(130px, 1fr)); gap:6px 12px; margin:10px 0; }
.dg-facts > div { display:flex; flex-direction:column; }
.dg-facts .hint { font-size:12px; }
.dg-pols { display:grid; grid-template-columns:repeat(auto-fill, minmax(260px, 1fr)); gap:8px; }
.dg-pol { border:1px solid var(--line, #d3ddda); border-radius:10px; padding:8px 10px; background:#fff; }
.dg-pol.on { border-color:#1f7a4d; background:#f3faf5; }
.dg-ph { display:flex; align-items:center; gap:4px; cursor:pointer; }
.dg-badge { margin-left:auto; white-space:nowrap; font-size:11px; font-weight:700; background:#1f7a4d; color:#fff; border-radius:999px; padding:1px 8px; }
.dg-cost { font-size:12.5px; font-weight:600; }
.dg-table { border-collapse:collapse; width:100%; font-size:13px; }
.dg-table th, .dg-table td { padding:4px 6px; border-bottom:1px solid var(--line, #d3ddda); text-align:right; white-space:nowrap; }
.dg-table th { font-size:12px; color:var(--muted, #557079); position:sticky; top:0; background:#fff; }
.dg-table td.l, .dg-table th.l { text-align:left; }
.dg-table tr.sel td { background:#eef6e0; }
.dg-table tbody tr { cursor:pointer; }
.dg-table tbody tr:hover td { background:#f3f6f5; }
.dg-pos { color:#1f7a4d; } .dg-neg { color:#b3261e; }
.dg-wrap { display:grid; grid-template-columns:minmax(560px, 1fr) minmax(0, 1fr); gap:14px; align-items:start; }
.dg-table td.pol { white-space:normal; min-width:90px; }
@media (max-width: 1250px) { .dg-wrap { grid-template-columns:1fr; } .dg-wrap > :first-child { order:2; max-height:55vh !important; } }
`;
  if (typeof document !== "undefined" && !document.getElementById("dg-css")) { const st = document.createElement("style"); st.id = "dg-css"; st.textContent = CSS; document.head.append(st); }

  root.SunDemogUI = { charts, facts, policyList, lineChart, pct };
})(typeof globalThis !== "undefined" ? globalThis : this);
