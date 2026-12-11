// SUN world map: works offline, in the style of a strategy game. One bright land color, a deep sea, borders,
// labels, and the dais's own edits on top: region names, who holds a region, markers and drawn areas.
//
// SunMap.draw(host, {
//   codes, fill(c), label(c), title(c), onPick(c), selected, mine, badge(c),
//   edits: { regions: { ISO: { label, holder } }, markers: [{ id, x, y, type, label, owner }], areas: [{ id, pts, label, owner }] },
//   onMap(x, y), onMarker(m), onArea(a), dragMarkers: bool, onMarkerMove(m, x, y), draft: [[x, y], …],
//   provinces: bool (draw the smaller states from SUN_PROVINCES), mil: { o: { prov: owner }, u: [units] },
//   onProv(p), selProv, targetProv, onUnit(u), selUnit, unitCls(u), cities: bool (default true: draw SUN_CITIES)
//   onCity(t), selCity, onBase(b, t), outposts: [{ id, prov, name, tank }], onOutpost(o), selOutpost
// })
// mil.b: bases, ["Paris:army2", …] or [{ city, kind, lv }]; drawn at their cities with level pips. Units carry a type
// (inf, tank, air, ship, sub) shown as an icon on the chip; hired mercenaries (merc) have a dashed gold chip.
// Land outside the game (bg, and game-map countries not in codes) is drawn grey and can't be clicked.
// Units may be { id, c, prov, n, type } or the turn code's compact [c, prov, n, type].
(function (root) {
  const NS = "http://www.w3.org/2000/svg";
  const mk = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v); return e; };
  const DOT = new Set(["FSM", "ISR", "CUB"]); // too small to click: a round marker on top
  const LAND = "#8fdc5a", BORDER = "#2d5a1f", OFF = "#8b8f86", OFF_BORDER = "#5d6158";
  const MARKERS = {
    capital: ["★", "Capital"], city: ["🏙️", "City"], base: ["🛡️", "Military base"], army: ["⚔️", "Army"], fleet: ["⚓", "Fleet"],
    air: ["✈️", "Airfield"], factory: ["🏭", "Industry"], oil: ["🛢️", "Oil"], mine: ["⛏️", "Mine"], farm: ["🌾", "Farmland"],
    science: ["🔬", "Science"], disaster: ["⚠️", "Disaster"], flag: ["🚩", "Claim"], note: ["📍", "Note"],
  };

  // Small pictograms (about 8 units across, centered), drawn as paths so they look the same on every laptop.
  const ICON = {
    inf: "M-1.5,-1.7a1.5,1.5 0 1,0 3,0a1.5,1.5 0 1,0 -3,0Z M-2.7,3.5 L-2.1,0.6 Q0,-0.4 2.1,0.6 L2.7,3.5Z",
    tank: "M-3.6,0.4 H3.6 a1.5,1.5 0 0 1 0,3 H-3.6 a1.5,1.5 0 0 1 0,-3Z M-2.2,-2 H1.4 V0.4 H-2.2Z M1.4,-1.4 H4.4 V-0.5 H1.4Z",
    air: "M0,-3.8 L0.7,-1.1 L3.9,0.7 L3.9,1.5 L0.7,0.6 L0.45,2.5 L1.5,3.3 L1.5,3.8 L0,3.3 L-1.5,3.8 L-1.5,3.3 L-0.45,2.5 L-0.7,0.6 L-3.9,1.5 L-3.9,0.7 L-0.7,-1.1Z",
    ship: "M-4.2,0.3 H4.2 L2.7,2.9 H-2.7Z M-1.8,-1.5 H1.3 V0.3 H-1.8Z M-0.5,-3.4 H0.2 V-1.5 H-0.5Z",
    sub: "M-4.2,1.2a4.2,1.7 0 1,0 8.4,0a4.2,1.7 0 1,0 -8.4,0Z M-1.2,-1.9 H0.8 V0.2 H-1.2Z",
    army: "M0,-3.7 L3.1,-2.5 L2.7,0.8 Q1.9,2.9 0,3.7 Q-1.9,2.9 -2.7,0.8 L-3.1,-2.5Z",
  };
  const BASE_ICON = { army: "army", air: "air", naval: "ship" }, BASE_LABEL = { army: "Army base", air: "Air base", naval: "Naval base" };
  const UNIT_LABEL = { inf: "Infantry", tank: "Tanks", air: "Aircraft", ship: "Warships", sub: "Submarines" };
  const icon = (k, attrs) => mk("path", { d: ICON[k] || ICON.inf, class: "ico", ...attrs });

  function draw(host, o = {}) {
    const M = root.SUN_MAP, codes = o.codes || Object.keys(M.countries), E = o.edits || {};
    const regions = E.regions || {};
    const svg = mk("svg", { viewBox: (host._vb || [0, 0, M.w, M.h]).join(" "), class: "sunmap", role: "img", "aria-label": "World map" });
    const defs = mk("defs");
    defs.innerHTML = '<linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#174f78"/><stop offset="1" stop-color="#0d3554"/></linearGradient>' +
      '<pattern id="held" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="none"/><line x1="0" y1="0" x2="0" y2="7" stroke="#163b10" stroke-width="2.2" stroke-opacity=".55"/></pattern>' +
      '<filter id="glow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="0" stdDeviation="2.2" flood-color="#fff" flood-opacity=".9"/></filter>';
    svg.append(defs);
    svg.append(mk("rect", { x: -2000, y: -2000, width: M.w + 4000, height: M.h + 4000, fill: "url(#sea)", class: "sea" }));
    const grat = mk("g", { class: "grat" });
    for (let x = 50; x < M.w; x += 50) grat.append(mk("line", { x1: x, y1: 0, x2: x, y2: M.h }));
    for (let y = 50; y < M.h; y += 50) grat.append(mk("line", { x1: 0, y1: y, x2: M.w, y2: y }));
    svg.append(grat);
    svg.append(mk("path", { d: M.bg, class: "land off", fill: o.bgFill || OFF, stroke: OFF_BORDER }));
    const inGame = new Set(codes);
    for (const [c, x] of Object.entries(M.countries)) if (!inGame.has(c)) svg.append(mk("path", { d: x.d, class: "land off", fill: o.bgFill || OFF, stroke: OFF_BORDER }));
    const labels = mk("g", { class: "labels" }), over = mk("g", { class: "over" });
    const capOf = {}; if (o.cities !== false) for (const t of root.SUN_CITIES?.cities || []) if (t.cap) capOf[t.c] = t;
    for (const c of codes) {
      const x = M.countries[c]; if (!x) continue;
      const g = mk("g", { class: "ctry" + (c === o.selected ? " sel" : "") + (c === o.mine ? " mine" : ""), tabindex: o.onPick ? 0 : null, "data-c": c });
      const fill = o.fill ? o.fill(c) : LAND;
      g.append(mk("path", { d: x.d, fill, stroke: BORDER }));
      if (DOT.has(c)) g.append(mk("circle", { cx: x.c[0], cy: x.c[1], r: c === "FSM" ? 8 : 5, fill, class: "dot", stroke: BORDER }));
      const held = regions[c]?.holder;
      if (held && held !== c) g.append(mk("path", { d: x.d, fill: "url(#held)", class: "heldfill" }));
      const t = mk("title"); t.textContent = (o.title ? o.title(c) : c) + (held && held !== c ? "\nHeld by " + (o.nameOf ? o.nameOf(held) : held) : ""); g.append(t);
      if (o.onPick) { g.addEventListener("click", (e) => { if (svg._dragged) return; e.stopPropagation(); o.onPick(c); }); g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); o.onPick(c); } }); }
      svg.append(g);
      const custom = regions[c]?.label;
      const label = custom || (o.label ? o.label(c) : c);
      if (label) {
        let ly = x.c[1] + (DOT.has(c) ? -11 : 4);
        const cap = !DOT.has(c) && capOf[c]; // keep the country's name off its capital's star and name
        if (cap && Math.abs(cap.x - x.c[0]) < 16 && cap.y + 9 > ly - 9 && cap.y - 4 < ly + 2) { // above or below it, nearest first, not onto a neighbour's name
          const free = (y) => !codes.some((d) => d !== c && M.countries[d] && Math.abs(M.countries[d].c[0] - x.c[0]) < 22 && Math.abs(M.countries[d].c[1] + (DOT.has(d) ? -11 : 4) - y) < 11);
          const opts = [cap.y - 6, cap.y + 18].sort((a, b) => Math.abs(a - ly) - Math.abs(b - ly)).filter(free);
          if (opts.length) ly = opts[0];
        }
        const tx = mk("text", { x: x.c[0], y: ly, class: "lbl" + (c === o.mine ? " mine" : "") });
        tx.textContent = label; labels.append(tx);
        if (held && held !== c) { const h = mk("text", { x: x.c[0], y: ly + 11, class: "lbl held" }); h.textContent = "held by " + held; labels.append(h); }
      }
      const b = o.badge ? o.badge(c) : null;
      if (b) {
        const bx = mk("g", { class: "badge " + (b.cls || ""), transform: "translate(" + (x.c[0] + 12) + "," + (x.c[1] - 12) + ")", "data-bx": x.c[0], "data-by": x.c[1] });
        bx.append(mk("circle", { r: 7.5 })); const bt = mk("text", { y: 3.3 }); bt.textContent = b.text; bx.append(bt); labels.append(bx);
      }
    }
    const P = root.SUN_PROVINCES, mil = o.mil || {}, owners = mil.o || {};
    if (o.provinces && P) {
      const pg = mk("g", { class: "provs" + (o.onProv ? " click" : "") }), plbl = mk("g", { class: "provlbls" });
      const want = new Set(codes);
      for (const p of P.provinces) {
        if (!want.has(p.c)) continue;
        const own = owners[p.id] || p.c, taken = own !== p.c;
        const g = mk("g", { class: "prov" + (p.id === o.selProv ? " sel" : "") + (p.id === o.targetProv ? " target" : "") + (taken ? " taken" : ""), "data-p": p.id });
        g.append(mk("path", { d: p.d }));
        if (taken) g.append(mk("path", { d: p.d, fill: "url(#held)", class: "heldfill" }));
        const t = mk("title"); t.textContent = (p.name || p.id) + " (" + p.id + ")" + (p.cap ? " · capital" : "") + "\nHeld by " + (o.nameOf ? o.nameOf(own) : own); g.append(t);
        if (o.onProv) g.addEventListener("click", (e) => { if (svg._dragged) return; e.stopPropagation(); o.onProv(p, own); });
        pg.append(g);
        if (taken) { const h = mk("text", { x: p.x, y: p.y + 3, class: "lbl provown" }); h.textContent = own; plbl.append(h); }
      }
      svg.append(pg); over.append(plbl);
    }
    for (const a of E.areas || []) {
      if (!a.pts || a.pts.length < 3) continue;
      const g = mk("g", { class: "area" + (o.onArea ? " click" : "") });
      g.append(mk("polygon", { points: a.pts.map((p) => p.join(",")).join(" ") }));
      const cx = a.pts.reduce((t, p) => t + p[0], 0) / a.pts.length, cy = a.pts.reduce((t, p) => t + p[1], 0) / a.pts.length;
      if (a.label || a.owner) { const t = mk("text", { x: cx, y: cy + 4, class: "lbl area-lbl" }); t.textContent = (a.label || "") + (a.owner ? " (" + a.owner + ")" : ""); g.append(t); }
      const tt = mk("title"); tt.textContent = (a.label || "Area") + (a.owner ? " · " + (o.nameOf ? o.nameOf(a.owner) : a.owner) : ""); g.append(tt);
      if (o.onArea) g.addEventListener("click", (e) => { if (svg._dragged) return; e.stopPropagation(); o.onArea(a); });
      over.append(g);
    }
    svg.append(over, labels);
    const C = root.SUN_CITIES; // above the country names, so a capital's name is never hidden under its country's
    if (C && o.cities !== false) svg.append(cityLayer(C.cities.filter((t) => inGame.has(t.c)), o));
    const pins = mk("g", { class: "pins" });
    for (const m of E.markers || []) {
      const [icon, kind] = MARKERS[m.type] || MARKERS.note;
      const g = mk("g", { class: "pin" + (o.onMarker ? " click" : "") + (o.dragMarkers ? " drag" : ""), transform: "translate(" + m.x + "," + m.y + ")" });
      g.append(mk("circle", { r: 8.5 }));
      const t = mk("text", { y: 4, class: "icon" }); t.textContent = icon; g.append(t);
      if (m.label) { const l = mk("text", { y: 19, class: "lbl pinlbl" }); l.textContent = m.label; g.append(l); }
      const tt = mk("title"); tt.textContent = kind + (m.label ? ": " + m.label : "") + (m.owner ? " · " + (o.nameOf ? o.nameOf(m.owner) : m.owner) : ""); g.append(tt);
      if (o.onMarker) g.addEventListener("click", (e) => { if (svg._dragged) return; e.stopPropagation(); o.onMarker(m); });
      if (o.dragMarkers) g.addEventListener("pointerdown", (e) => startDrag(e, svg, g, m, o));
      pins.append(g);
    }
    svg.append(pins);
    if (P && units(mil).length) { // infantry battalions, one chip per battalion, stacked in their province
      const at = {}; for (const p of P.provinces) at[p.id] = p;
      const ug = mk("g", { class: "units" }), stack = {};
      for (const u of units(mil)) {
        const p = at[u.prov]; if (!p) continue;
        const k = stack[u.prov] = (stack[u.prov] || 0) + 1;
        const g = mk("g", { class: "unit" + (u.c === o.mine ? " mine" : "") + (o.selUnit && u.id === o.selUnit ? " sel" : "") + (o.onUnit ? " click" : "") + (o.unitCls ? " " + o.unitCls(u) : ""), "data-x": p.x, "data-y": p.y, "data-k": k });
        if (u.merc) g.classList.add("merc");
        g.append(mk("rect", { x: -17, y: -5.5, width: 34, height: 11, rx: 2.5 }));
        g.append(icon(u.type || "inf", { transform: "translate(-11.5,0) scale(.95)" }));
        const t = mk("text", { x: 3.5, y: 3 }); t.textContent = u.c + " " + u.n; g.append(t);
        const tt = mk("title"); tt.textContent = (UNIT_LABEL[u.type] || "Infantry") + (u.merc ? " (hired mercenaries" + (u.until ? ", leave after turn " + u.until : "") + ")" : "") + ": " + u.n + " strength of " + (o.nameOf ? o.nameOf(u.c) : u.c) + " in " + (p.name || p.id); g.append(tt);
        if (o.onUnit) g.addEventListener("click", (e) => { if (svg._dragged) return; e.stopPropagation(); o.onUnit(u, p); });
        ug.append(g);
      }
      // Zoomed out, one chip per army and country instead (the province chips show once you zoom in).
      const agg = mk("g", { class: "units agg" }), sums = {};
      for (const u of units(mil)) { const home = u.prov.split("-")[0], k = home + "|" + u.c; sums[k] = (sums[k] || 0) + u.n; }
      const per = {};
      for (const [k, n] of Object.entries(sums)) {
        const [home, c] = k.split("|"), x = M.countries[home]; if (!x) continue;
        const i = per[home] = (per[home] || 0) + 1;
        const g = mk("g", { class: "unit" + (c === o.mine ? " mine" : "") + (o.unitCls ? " " + o.unitCls({ c }) : ""), transform: "translate(" + x.c[0] + "," + (x.c[1] + 10 + (i - 1) * 12) + ")" });
        g.append(mk("rect", { x: -18, y: -5.5, width: 36, height: 11, rx: 2.5 }));
        const t = mk("text", { y: 3 }); t.textContent = "⚔ " + c + " " + n; g.append(t);
        const tt = mk("title"); tt.textContent = n + " Military of " + (o.nameOf ? o.nameOf(c) : c) + (c === home ? "" : " in " + (o.nameOf ? o.nameOf(home) : home)) + ". Zoom in to see each battalion."; g.append(tt);
        agg.append(g);
      }
      svg.append(ug, agg);
    }
    // bases and outposts above the battalion chips: they're small, and must stay clickable
    const bs = bases(mil); if (C && bs.length) svg.append(baseLayer(bs, C.cities, o));
    if (P && o.outposts && o.outposts.length) svg.append(outpostLayer(o.outposts, P.provinces, o));
    svg.classList.toggle("far", (host._vb ? host._vb[2] : M.w) > 520);
    sizeUnits(svg, host._vb ? host._vb[2] : M.w);
    if (o.draft && o.draft.length) {
      const d = mk("g", { class: "draft" });
      d.append(mk("polyline", { points: o.draft.map((p) => p.join(",")).join(" ") }));
      for (const p of o.draft) d.append(mk("circle", { cx: p[0], cy: p[1], r: 3 }));
      svg.append(d);
    }
    if (o.onMap) svg.addEventListener("click", (e) => { if (svg._dragged) return; const [x, y] = toMap(svg, e); o.onMap(x, y, e); });
    attachZoom(host, svg);
    host.replaceChildren(zoomButtons(host, svg));
    return svg;
  }
  // Bases: a round badge per base kind just above and right of its city, with one pip per level.
  function baseLayer(list, cities, o) {
    const g = mk("g", { class: "bases" }), at = {}; for (const t of cities) at[t.n] = t;
    const per = {};
    for (const b of list) {
      const t = at[b.city]; if (!t) continue;
      const i = per[b.city] = (per[b.city] || 0) + 1, dx = 4.6 + (i - 1) * 7.2;
      const outer = mk("g", { class: "base " + b.kind + (o.onBase ? " click" : ""), "data-x": t.x, "data-y": t.y, transform: "translate(" + t.x + "," + t.y + ")" });
      const inner = mk("g", { transform: "translate(" + dx + ",-4.6)" });
      inner.append(mk("circle", { r: 3.3 }), icon(BASE_ICON[b.kind] || "army", { transform: "scale(.58)" }));
      for (let k = 0; k < b.lv; k++) inner.append(mk("circle", { cx: (k - (b.lv - 1) / 2) * 1.5, cy: 4.5, r: 0.7, class: "pip" }));
      outer.append(inner);
      const tt = mk("title"); tt.textContent = (BASE_LABEL[b.kind] || "Base") + " level " + b.lv + " in " + t.n + (b.c ? " · " + (o.nameOf ? o.nameOf(b.c) : b.c) : ""); outer.append(tt);
      if (o.onBase) outer.addEventListener("click", (e) => { if (e.currentTarget.ownerSVGElement?._dragged) return; e.stopPropagation(); o.onBase(b, t); });
      g.append(outer);
    }
    return g;
  }
  // Mercenary outposts: a gold coin at the side of their province's middle.
  function outpostLayer(list, provs, o) {
    const g = mk("g", { class: "outposts" }), at = {}; for (const p of provs) at[p.id] = p;
    for (const op of list) {
      const p = at[op.prov]; if (!p) continue;
      const x = p.x - 7, y = p.y - 5;
      const outer = mk("g", { class: "outpost" + (o.onOutpost ? " click" : "") + (o.selOutpost === op.id ? " sel" : ""), "data-x": x, "data-y": y, transform: "translate(" + x + "," + y + ")" });
      outer.append(mk("circle", { r: 3.3 })); const t = mk("text", { y: 1.75 }); t.textContent = "$"; outer.append(t);
      const tt = mk("title"); tt.textContent = "Mercenary outpost: " + op.name + " (" + op.prov + ")" + (op.tank ? " · infantry and tanks" : " · infantry"); outer.append(tt);
      if (o.onOutpost) outer.addEventListener("click", (e) => { if (e.currentTarget.ownerSVGElement?._dragged) return; e.stopPropagation(); o.onOutpost(op, p); });
      g.append(outer);
    }
    return g;
  }
  // Cities: a small block of houses sized by population, the capital a star that is always the biggest in its
  // country. Names: capitals once zoomed in a little, every city when zoomed in further (see sizeUnits).
  function cityLayer(list, o) {
    const g = mk("g", { class: "cities" }), size = (t) => Math.max(1.3, Math.min(3, 1.3 + 0.75 * Math.log10(Math.max(1, t.pop / 2e5))));
    const top = {}; for (const t of list) if (!t.cap) top[t.c] = Math.max(top[t.c] || 0, size(t));
    const caps = {}; for (const t of list) if (t.cap) caps[t.c] = t;
    for (const t of list.slice().sort((a, b) => !!a.cap - !!b.cap || a.pop - b.pop)) {
      const r = t.cap ? Math.max(3.4, (top[t.c] || 0) * 1.3) : size(t);
      const c = mk("g", { class: "city" + (t.cap ? " cap" : "") + (o.onCity ? " click" : "") + (o.selCity === t.n ? " sel" : ""), "data-x": t.x, "data-y": t.y, "data-r": r, transform: "translate(" + t.x + "," + t.y + ")" });
      if (o.onCity) { c.addEventListener("click", (e) => { if (c.ownerSVGElement?._dragged) return; e.stopPropagation(); o.onCity(t); }); const tt = mk("title"); tt.textContent = t.n + " (" + t.prov + ")"; c.append(tt); }
      if (t.cap) {
        c.append(mk("circle", { r: r * 0.95, class: "urb" }));
        c.append(mk("path", { d: star(r * 0.8), class: "star" }));
      } else { // three to five little blocks, like a town seen from above
        const b = r * 0.48, n = t.pop > 2e6 ? 5 : t.pop > 5e5 ? 4 : 3;
        const at = [[-0.55, -0.5], [0.45, -0.6], [-0.1, 0.45], [0.75, 0.35], [-0.95, 0.35]];
        for (let i = 0; i < n; i++) c.append(mk("rect", { x: at[i][0] * r - b / 2, y: at[i][1] * r - b / 2, width: b, height: b, rx: b * 0.18, class: "blk" }));
      }
      const cp = !t.cap && caps[t.c], side = cp && Math.hypot(cp.x - t.x, cp.y - t.y) < 8; // next to the capital: name on the side away from it
      const l = side ? mk("text", { x: (cp.x > t.x ? -1 : 1) * (r + 1.2), y: 1.6, class: "cname", style: "text-anchor:" + (cp.x > t.x ? "end" : "start") }) : mk("text", { y: r + (t.cap ? 4.6 : 3.6), class: "cname" });
      l.textContent = t.n; c.append(l);
      g.append(c);
    }
    return g;
  }
  function star(R) {
    let d = ""; for (let i = 0; i < 10; i++) { const a = Math.PI / 5 * i - Math.PI / 2, q = i % 2 ? R * 0.45 : R; d += (i ? "L" : "M") + (q * Math.cos(a)).toFixed(2) + "," + (q * Math.sin(a)).toFixed(2); }
    return d + "Z";
  }
  // Battalions from the engine ({ id, c, prov, n, type }), the turn code's string ("USA-3:4,RUS-1:2@USA") or older arrays.
  function units(mil) {
    const u = mil && mil.u; if (!u) return [];
    if (typeof u === "string") return u.split(",").filter(Boolean).map((t) => { const m = /^([A-Z]{3}-\d+):(\d+)(?:@([A-Z]{3}))?(?:~(\w+))?(?:\*(\d+))?$/.exec(t); return m && { prov: m[1], n: +m[2], c: m[3] || m[1].split("-")[0], type: m[4] || "inf", ...(m[5] ? { merc: true, until: +m[5] } : {}) }; }).filter(Boolean);
    return u.map((r) => Array.isArray(r) ? { c: r[0], prov: r[1], n: r[2], type: r[3] || "inf" } : r);
  }
  // Bases from the engine ({ city, kind, lv, prov }) or the turn code's ["Paris:army2", …]. Owner: who holds the province.
  function bases(mil) {
    const b = mil && mil.b; if (!Array.isArray(b)) return [];
    const at = {}; for (const t of root.SUN_CITIES?.cities || []) at[t.n] = t;
    return b.map((x) => { if (typeof x !== "string") return x; const m = /^(.*):([a-z]+)(\d)$/.exec(x); return m && { city: m[1], kind: m[2], lv: +m[3] }; }).filter(Boolean)
      .map((x) => { const prov = x.prov || at[x.city]?.prov; return { ...x, prov, c: prov ? (mil.o?.[prov] || prov.split("-")[0]) : undefined }; });
  }
  // Battalion chips keep about the same size on screen as you zoom in, so they don't cover the provinces.
  function sizeUnits(svg, w) {
    const k = Math.max(0.22, Math.min(1, w / root.SUN_MAP.w * 1.5));
    for (const g of svg.querySelectorAll(".badge[data-bx]")) { const x = +g.dataset.bx, y = +g.dataset.by; g.setAttribute("transform", "translate(" + (x + 12 * k) + "," + (y - 12 * k) + ") scale(" + k + ")"); } // crisis/sent badges keep their size on screen
    // cities grow a little on screen as you zoom in, but much slower than the map
    const kc = Math.pow(w / root.SUN_MAP.w, 0.5);
    svg.style.setProperty("--lk", Math.pow(w / root.SUN_MAP.w, 0.45).toFixed(3)); // country names too, so they don't cover the cities
    for (const g of svg.querySelectorAll(".city, .base, .outpost")) g.setAttribute("transform", "translate(" + g.dataset.x + "," + g.dataset.y + ") scale(" + kc.toFixed(3) + ")");
    svg.classList.toggle("near", w < 330);
    for (const g of svg.querySelectorAll(".units:not(.agg) .unit")) { const x = +g.dataset.x, y = +g.dataset.y, i = +g.dataset.k; g.setAttribute("transform", "translate(" + x + "," + (y + (9 + (i - 1) * 11) * k) + ") scale(" + k + ")"); }
  }
  function toMap(svg, e) { const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; const q = p.matrixTransform(svg.getScreenCTM().inverse()); return [Math.round(q.x), Math.round(q.y)]; }
  function startDrag(e, svg, g, m, o) {
    e.stopPropagation(); e.preventDefault();
    let moved = false; g.setPointerCapture?.(e.pointerId);
    const move = (ev) => { const [x, y] = toMap(svg, ev); moved = true; g.setAttribute("transform", "translate(" + x + "," + y + ")"); };
    const up = (ev) => { g.removeEventListener("pointermove", move); g.removeEventListener("pointerup", up); if (moved) { svg._dragged = true; setTimeout(() => svg._dragged = false, 50); const [x, y] = toMap(svg, ev); o.onMarkerMove?.(m, x, y); } };
    g.addEventListener("pointermove", move); g.addEventListener("pointerup", up);
  }
  // Wheel or pinch to zoom, drag to pan. The view is kept on the host, so redraws keep the same zoom.
  function attachZoom(host, svg) {
    const M = root.SUN_MAP;
    const set = (vb) => { const w = Math.max(80, Math.min(M.w, vb[2])), h = w * M.h / M.w; const x = Math.max(-40, Math.min(M.w - w + 40, vb[0])), y = Math.max(-40, Math.min(M.h - h + 40, vb[1])); host._vb = [x, y, w, h].map((v) => Math.round(v * 10) / 10); svg.setAttribute("viewBox", host._vb.join(" ")); svg.classList.toggle("far", w > 520); sizeUnits(svg, w); };
    svg._zoom = (f, cx, cy) => { const vb = host._vb || [0, 0, M.w, M.h]; const w = vb[2] * f, h = vb[3] * f; cx ??= vb[0] + vb[2] / 2; cy ??= vb[1] + vb[3] / 2; set([cx - (cx - vb[0]) * f, cy - (cy - vb[1]) * f, w, h]); };
    svg._reset = () => { host._vb = null; svg.setAttribute("viewBox", "0 0 " + M.w + " " + M.h); svg.classList.add("far"); sizeUnits(svg, M.w); };
    svg.addEventListener("wheel", (e) => { e.preventDefault(); const [x, y] = toMap(svg, e); svg._zoom(e.deltaY > 0 ? 1.2 : 1 / 1.2, x, y); }, { passive: false });
    let drag = null;
    svg.addEventListener("pointerdown", (e) => { if (e.button !== 0 || e.target.closest(".pin.drag")) return; drag = { x: e.clientX, y: e.clientY, vb: (host._vb || [0, 0, M.w, M.h]).slice(), moved: false }; });
    svg.addEventListener("pointermove", (e) => {
      if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      drag.moved = true; svg.classList.add("panning");
      const s = drag.vb[2] / svg.getBoundingClientRect().width; set([drag.vb[0] - dx * s, drag.vb[1] - dy * s, drag.vb[2], drag.vb[3]]);
    });
    const end = () => { if (drag?.moved) { svg._dragged = true; setTimeout(() => svg._dragged = false, 50); } drag = null; svg.classList.remove("panning"); };
    svg.addEventListener("pointerup", end); svg.addEventListener("pointerleave", end);
  }
  function zoomButtons(host, svg) {
    const d = document.createElement("div"); d.className = "zoombtns";
    for (const [t, f, title] of [["+", () => svg._zoom(1 / 1.4), "Zoom in"], ["−", () => svg._zoom(1.4), "Zoom out"], ["⟲", () => svg._reset(), "Whole world"]]) {
      const b = document.createElement("button"); b.type = "button"; b.textContent = t; b.title = title; b.onclick = f; d.append(b);
    }
    const wrap = document.createElement("div"); wrap.className = "mapbox"; wrap.append(svg, d);
    return wrap;
  }
  // A light-to-dark scale for "color by resource".
  function scale(v, max, hue = 95) { if (!max) return LAND; const t = Math.max(0, Math.min(1, v / max)); return `hsl(${hue} ${55 + 25 * t}% ${82 - 42 * t}%)`; }
  root.SunMap = { draw, scale, MARKERS, LAND, units, bases, ICON, UNIT_LABEL, BASE_LABEL, provsOf: (c) => (root.SUN_PROVINCES?.provinces || []).filter((p) => p.c === c), prov: (id) => (root.SUN_PROVINCES?.provinces || []).find((p) => p.id === id) };
})(typeof globalThis !== "undefined" ? globalThis : this);
