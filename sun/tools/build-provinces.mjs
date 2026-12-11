// Builds sun/src/provinces-data.js: smaller "provinces" (groups of admin-1 states) inside each game country,
// drawn in the same Robinson projection / 1000x508 viewBox as sun/src/map-data.js (see build-map.mjs).
//
// Inputs (all public domain Natural Earth data):
//   - node_modules/world-atlas/countries-110m.json + countries-50m.json  (only to rebuild the exact map projection
//     and to decide which country each admin-1 polygon is drawn inside)
//   - ne_10m_admin_1_states_provinces.geojson from
//     https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces.geojson
// npm packages (resolved from the CURRENT directory): world-atlas topojson-client topojson-server topojson-simplify
//   d3-geo d3-geo-projection
//
// Usage (run from a scratch folder that has those node_modules):
//   node /path/to/sun/tools/build-provinces.mjs ne_10m_admin_1_states_provinces.geojson /path/to/sun/src/provinces-data.js
//
// Method: admin-1 units are assigned to the game country whose map outline contains them (so disputed areas follow
// map-data.js), far-off parts outside the map outline are dropped, then units are greedily merged (smallest first,
// adjacent only, same Natural Earth region first) down to a per-country target count and dissolved with topojson.merge.
import fs from "fs";
import path from "path";
import { createRequire } from "module";
const require = createRequire(path.join(process.cwd(), "noop.js"));
const { feature, merge, neighbors } = require("topojson-client");
const { topology } = require("topojson-server");
const { presimplify, simplify, quantile, filter, filterWeight } = require("topojson-simplify");
const { geoPath, geoArea, geoCentroid, geoContains } = require("d3-geo");
const { geoRobinson } = require("d3-geo-projection");

const SRC = process.argv[2] || "ne_10m_admin_1_states_provinces.geojson";
const OUT = process.argv[3] || "provinces-data.js";
const W = 1000, H = 508;

const NUM = { AGO:"024",ARG:"032",AUS:"036",BRA:"076",CHN:"156",CUB:"192",COD:"180",ETH:"231",FRA:"250",DEU:"276",IND:"356",IDN:"360",ISR:"376",ITA:"380",JPN:"392",KAZ:"398",KEN:"404",LBY:"434",MEX:"484",FSM:"583",NER:"562",NGA:"566",PAK:"586",RUS:"643",SAU:"682",ZAF:"710",SSD:"728",ESP:"724",SDN:"729",TUR:"792",UKR:"804",GBR:"826",USA:"840",VNM:"704" };
// target number of provinces per country
const K = { RUS:12, CHN:10, USA:10, BRA:10, IND:10, AUS:7, KAZ:6, ARG:8, MEX:8, IDN:9, COD:8, SAU:6, LBY:5, SDN:6, AGO:6, ETH:6, NER:5,
  NGA:7, PAK:5, ZAF:6, SSD:4, ESP:7, FRA:7, DEU:6, ITA:6, GBR:6, TUR:8, UKR:7, JPN:8, VNM:6, KEN:5, ISR:3, CUB:3, FSM:4 };
const CNAME = { AGO:"Angola",ARG:"Argentina",AUS:"Australia",BRA:"Brazil",CHN:"China",CUB:"Cuba",COD:"Congo",ETH:"Ethiopia",FRA:"France",
  DEU:"Germany",IND:"India",IDN:"Indonesia",ISR:"Israel",ITA:"Italy",JPN:"Japan",KAZ:"Kazakhstan",KEN:"Kenya",LBY:"Libya",MEX:"Mexico",
  FSM:"Micronesia",NER:"Niger",NGA:"Nigeria",PAK:"Pakistan",RUS:"Russia",SAU:"Arabia",ZAF:"South Africa",SSD:"South Sudan",ESP:"Spain",
  SDN:"Sudan",TUR:"Turkey",UKR:"Ukraine",GBR:"Britain",USA:"USA",VNM:"Vietnam" };
const GENERIC = { Northern:"Northern #", Southern:"Southern #", Eastern:"Eastern #", Western:"Western #", Central:"Central #",
  "North Eastern":"Northeast #", "North Western":"Northwest #", Coast:"# Coast", "East Midlands & West Midlands":"Midlands",
  "West Midlands & East Midlands":"Midlands" };
// countries whose admin-1 units are first dissolved into their Natural Earth region (names then come from regions)
const PREDISSOLVE = new Set(["ITA", "ESP", "FRA", "GBR"]);
const IDN_REG = [[/Sumatra|Riau|Jambi|Bengkulu|Lampung|Bangka|Aceh/, "Sumatra"], [/Java|Jakarta|Banten|Yogyakarta/, "Java"],
  [/Kalimantan/, "Borneo"], [/Sulawesi|Gorontalo/, "Sulawesi"], [/Bali|Nusa Tenggara/, "Bali & Nusa Tenggara"], [/Maluku/, "Maluku"], [/Papua/, "Papua"]];
// capital cities [lon, lat]
const CAP = { AGO:[13.23,-8.84],ARG:[-58.38,-34.6],AUS:[149.13,-35.28],BRA:[-47.88,-15.79],CHN:[116.4,39.9],CUB:[-82.37,23.11],
  COD:[15.31,-4.32],ETH:[38.75,9.03],FRA:[2.35,48.86],DEU:[13.4,52.52],IND:[77.21,28.61],IDN:[106.85,-6.2],ISR:[35.21,31.77],
  ITA:[12.5,41.9],JPN:[139.69,35.69],KAZ:[71.45,51.17],KEN:[36.82,-1.29],LBY:[13.19,32.89],MEX:[-99.13,19.43],FSM:[158.16,6.92],
  NER:[2.11,13.51],NGA:[7.49,9.06],PAK:[73.05,33.68],RUS:[37.62,55.75],SAU:[46.72,24.71],ZAF:[28.19,-25.75],SSD:[31.58,4.85],
  ESP:[-3.7,40.42],SDN:[32.53,15.5],TUR:[32.85,39.93],UKR:[30.52,50.45],GBR:[-0.13,51.51],USA:[-77.04,38.9],VNM:[105.85,21.03] };
// which Natural Earth field gives sensible regions (merged first) per country
const REGION_FIELD = { IDN:"-",  RUS:"region_sub", USA:"region_sub", CHN:"region", IND:"region", JPN:"region", ITA:"region", ESP:"region",
  FRA:"region", GBR:"region", SDN:"region", VNM:"region" };
const BRA_REG = { N:"AC AM RR RO PA AP TO", NE:"MA PI CE RN PB PE AL SE BA", CO:"MT MS GO DF", SE:"MG ES RJ SP", S:"PR SC RS" };
const REGION_FIX = { Ladakh:"North", Saga:"Kyushu", Nagasaki:"Kyushu", Alaska:"Alaska", Hawaii:"Hawaii" };
const NICE = {
  USA: { Pacific:"Pacific West", Mountain:"Mountain West", "West North Central":"Great Plains", "East North Central":"Great Lakes",
    "Middle Atlantic":"Mid-Atlantic", "New England":"New England", "West South Central":"Texas & South Central",
    "East South Central":"Deep South", "South Atlantic":"Southeast", Alaska:"Alaska", Hawaii:"Hawaii" },
  RUS: { "West Siberian":"West Siberia", "East Siberian":"East Siberia", "Far Eastern":"Far East", "North Caucasus":"North Caucasus",
    Northern:"Russian North", Northwestern:"Northwest Russia", Central:"Central Russia", "Central Black Earth":"Black Earth",
    Urals:"Urals", Volga:"Volga", "Volga-Vyatka":"Volga-Vyatka", Kaliningrad:"Kaliningrad" },
  IND: { North:"North India", South:"South India", East:"East India", West:"West India", Central:"Central India", Northeast:"Northeast India" },
  BRA: { N:"Amazonia", NE:"Northeast Brazil", CO:"Central-West", SE:"Southeast Brazil", S:"South Brazil" },
  VNM: { "Tây Bắc":"Northwest", "Đông Bắc":"Northeast", "Ðông B?c":"Northeast", "Đồng Bằng Sông Hồng":"Red River Delta",
    "Bắc Trung Bộ":"North Central Coast", "Nam Trung Bộ":"South Central Coast", "Tây Nguyên":"Central Highlands",
    "Đông Nam Bộ":"Southeast", "đồng bằng sông Cửu Long":"Mekong Delta" },
  SDN: { Khartum:"Khartoum" },
  ITA: { Sicily:"Sicily", Sardegna:"Sardinia", Lombardia:"Lombardy", Piemonte:"Piedmont", Toscana:"Tuscany", Apulia:"Apulia" },
};

// ---- projection, exactly as build-map.mjs ----
const t110 = JSON.parse(fs.readFileSync(require.resolve("world-atlas/countries-110m.json")));
const t50 = JSON.parse(fs.readFileSync(require.resolve("world-atlas/countries-50m.json")));
const f110 = feature(t110, t110.objects.countries).features.filter(f => f.id !== "010");
const f50 = feature(t50, t50.objects.countries).features;
const proj = geoRobinson().fitExtent([[4, 4], [W - 4, H - 4]], { type: "FeatureCollection", features: f110 });
const path1 = geoPath(proj).digits(1);

// map outlines of the game countries (same filtering as build-map.mjs), as projected rings
const mapRings = {};
for (const [iso, num] of Object.entries(NUM)) {
  const f = f110.find(x => x.id === num) || f50.find(x => x.id === num);
  let g = f.geometry;
  if (g.type === "Polygon") g = { type: "MultiPolygon", coordinates: [g.coordinates] };
  if (iso !== "FSM" && iso !== "IDN" && iso !== "JPN") {
    const areas = g.coordinates.map(p => geoArea({ type: "Polygon", coordinates: p }));
    const max = Math.max(...areas);
    g = { type: "MultiPolygon", coordinates: g.coordinates.filter((p, i) => areas[i] > max * 0.004) };
  }
  if (iso === "FRA") g = { type: "MultiPolygon", coordinates: g.coordinates.filter(p => { const [x, y] = geoCentroid({ type: "Polygon", coordinates: p }); return x > -6 && x < 10 && y > 40; }) };
  mapRings[iso] = { geo: g, rings: projRings(g) };
}
function projRings(g) {
  const out = [];
  const s = { x: [], cur: null };
  const ctx = { moveTo(x, y) { s.cur = [[x, y]]; out.push(s.cur); }, lineTo(x, y) { s.cur.push([x, y]); }, closePath() {}, arc() {} };
  geoPath(proj, ctx)(g);
  return out;
}
function inRings(rings, x, y) {
  let ins = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  let t = l ? ((px - ax) * dx + (py - ay) * dy) / l : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
function ringsDist(rings, x, y) {
  let d = Infinity;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) d = Math.min(d, segDist(x, y, r[i][0], r[i][1], r[j][0], r[j][1]));
  return d;
}
const bboxOf = rings => { let a = [Infinity, Infinity, -Infinity, -Infinity]; for (const r of rings) for (const [x, y] of r) { a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y); a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y); } return a; };
for (const m of Object.values(mapRings)) m.bbox = bboxOf(m.rings);

// ---- load admin-1 units, assign each polygon to the map country that contains it ----
const A3 = { SDS: "SSD" };
const src = JSON.parse(fs.readFileSync(SRC));
const unitMap = new Map();
let dropped = [], moved = new Set();
const DROP = new Set(["Ceuta", "Melilla"]);
for (const f of src.features) {
  const p = f.properties;
  const own = A3[p.adm0_a3] || p.adm0_a3;
  if (!NUM[own] || !f.geometry) continue;
  const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const poly of polys) {
    const pg = { type: "Polygon", coordinates: poly };
    const rings = projRings(pg);
    if (!rings.length) continue;
    // test point: centroid if inside the polygon, else first vertex
    let [x, y] = proj(geoCentroid(pg));
    if (!inRings(rings, x, y)) [x, y] = rings[0][0];
    let iso = null;
    if (DROP.has(p.name) || !p.name) { dropped.push(own + ":" + p.name); continue; }
    // own country first (incl. coastal islands just outside the coarse outline), else whichever map country contains it
    if (inRings(mapRings[own].rings, x, y) || ringsDist(mapRings[own].rings, x, y) < 4) iso = own;
    else for (const c of Object.keys(NUM)) { const m = mapRings[c], b = m.bbox; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue; if (inRings(m.rings, x, y)) { iso = c; break; } }
    if (iso && iso !== own) moved.add(own + ":" + (p.name_en || p.name) + "->" + iso);
    if (!iso) { dropped.push(own + ":" + (p.name_en || p.name)); continue; }
    let region = unitRegion(p, iso, own);
    const pre = PREDISSOLVE.has(iso) && iso === own;
    const key = (pre ? region : p.adm1_code) + "|" + iso;
    if (!unitMap.has(key)) {
      unitMap.set(key, { type: "Feature", id: key, properties: { iso, name: pre ? ((NICE[iso] && NICE[iso][region]) || region) : (p.name_en || p.name || p.adm1_code), region }, geometry: { type: "MultiPolygon", coordinates: [] } });
    }
    unitMap.get(key).geometry.coordinates.push(poly);
  }
}
function unitRegion(p, iso, own) {
      let region = REGION_FIX[p.name] || (REGION_FIELD[iso] && iso === own ? p[REGION_FIELD[iso]] : null) || "";
      if (iso === "GBR" && p.geonunit !== "England") region = p.geonunit;
      if (iso === "BRA") region = Object.keys(BRA_REG).find(k => BRA_REG[k].split(" ").includes(p.postal)) || "";
      if (iso === "IDN") region = (IDN_REG.find(([re]) => re.test(p.name_en || p.name)) || [, ""])[1];
      if (!region) region = "_" + p.adm1_code; // no region: only merges in phase 2
      return region;
}
const units = [...unitMap.values()];
for (const u of units) u.properties.area = geoArea(u);
console.log("moved to another map country:", [...moved].join(", "));
console.log("units", units.length, "dropped polygons", dropped.length, [...new Set(dropped)].slice(0, 60).join(", "));

// ---- topology + simplification ----
let topo = topology({ u: { type: "FeatureCollection", features: units } }, 2e5);
const geoms = topo.objects.u.geometries;
const nb = neighbors(geoms); // indexes into geoms (same order as units)
topo = presimplify(topo);
const MINW = +(process.env.MINW || 0.02);           // planar triangle area in degrees^2 (1 px is roughly 0.1 deg^2)
topo = simplify(topo, MINW);
const topoFull = topo; // unfiltered, for groups whose rings are all tiny (e.g. FSM islands)
topo = filter(topo, filterWeight(topo, +(process.env.MINRING || 0.004)));  // drop rings smaller than this (deg^2); FSM islands survive

const simpById = new Map(topo.objects.u.geometries.map(g => [g.id, g]));
const fullById = new Map(topoFull.objects.u.geometries.map(g => [g.id, g]));
// ---- greedy merge per country ----
const provinces = [];
const byIso = {};
units.forEach((u, i) => (byIso[u.properties.iso] = byIso[u.properties.iso] || []).push(i));
for (const iso of Object.keys(NUM)) {
  const idx = byIso[iso] || [];
  if (!idx.length) { console.error("NO UNITS", iso); continue; }
  const set = new Set(idx);
  const cent = {}; for (const i of idx) cent[i] = proj(geoCentroid(units[i]));
  // unit adjacency within this country (value true = sea link); connect islands to the nearest other component
  const adj = {}; for (const i of idx) adj[i] = new Map();
  for (const i of idx) for (const j of nb[i]) if (set.has(j) && j !== i) { adj[i].set(j, false); adj[j].set(i, false); }
  for (;;) {
    const comp = {}; let n = 0;
    for (const i of idx) if (comp[i] === undefined) { const st = [i]; comp[i] = n; while (st.length) { const a = st.pop(); for (const b of adj[a].keys()) if (comp[b] === undefined) { comp[b] = n; st.push(b); } } n++; }
    if (n <= 1) break;
    const sizes = {}; for (const i of idx) sizes[comp[i]] = (sizes[comp[i]] || 0) + units[i].properties.area;
    const small = +Object.keys(sizes).sort((a, b) => sizes[a] - sizes[b])[0];
    let best = null;
    for (const i of idx) if (comp[i] === small) for (const j of idx) if (comp[j] !== small) { const d = Math.hypot(cent[i][0] - cent[j][0], cent[i][1] - cent[j][1]); if (!best || d < best[0]) best = [d, i, j]; }
    adj[best[1]].set(best[2], true); adj[best[2]].set(best[1], true);
  }
  let groups = idx.map(i => ({ units: [i], area: units[i].properties.area, region: units[i].properties.region, adj: new Map([...adj[i]].map(([j, sea]) => [String(j), sea])), id: String(i) }));
  const gmap = new Map(groups.map(g => [g.id, g]));
  const doMerge = (g, h) => { // merge g into h
    h.units.push(...g.units); h.area += g.area;
    for (const [a, sea] of g.adj) if (a !== h.id) {
      h.adj.set(a, (h.adj.has(a) ? h.adj.get(a) : true) && sea);
      const o = gmap.get(a); const s2 = o.adj.get(g.id); o.adj.delete(g.id); o.adj.set(h.id, (o.adj.has(h.id) ? o.adj.get(h.id) : true) && s2);
    }
    h.adj.delete(g.id); gmap.delete(g.id); groups = groups.filter(x => x !== g);
  };
  const k = K[iso];
  // phase 0: tiny groups (< 3% of the country) merge into their cheapest neighbour first (islands, exclaves, city-states);
  // then merge the pair with the smallest combined area; crossing a region border costs x3, a sea link x2.
  const total = groups.reduce((s, g) => s + g.area, 0);
  for (;;) {
    if (groups.length <= k) break;
    const g = groups.filter(g => g.area < total * 0.03 && g.adj.size && (![...g.adj.keys()].some(a => gmap.get(a).region === g.region) || [...g.adj.values()].every(sea => sea))).sort((a, b) => a.area - b.area)[0];
    if (!g) break;
    let h = null;
    for (const [a, sea] of g.adj) { const o = gmap.get(a); const sc = o.area * (o.region === g.region ? 1 : 20) * (sea ? 2 : 1); if (!h || sc < h[0]) h = [sc, o]; }
    if (g.area > h[1].area) h[1].region = g.region;
    doMerge(g, h[1]);
  }
  for (const phase of [1, 2]) {
    while (groups.length > k) {
      let best = null;
      for (const g of groups) for (const [a, sea] of g.adj) {
        const o = gmap.get(a); const same = o.region === g.region;
        if (phase === 1 && !same) continue;
        const sc = (g.area + o.area) * (same ? 1 : 3) * (sea ? 2 : 1);
        if (!best || sc < best[0]) best = [sc, g, o];
      }
      if (!best) break;
      const [, g, o] = best[1].area < best[2].area ? best : [0, best[2], best[1]];
      doMerge(g, o); // the bigger one (o) keeps its region label
    }
  }
  // names
  const regionCount = {}; for (const i of idx) regionCount[units[i].properties.region] = (regionCount[units[i].properties.region] || 0) + 1;
  const nice = r => (NICE[iso] && NICE[iso][r]) || r;
  const used = {};
  const cc = proj(geoCentroid({ type: "FeatureCollection", features: idx.map(i => units[i]) }));
  const bb = mapRings[iso].bbox;
  const compass = (iso, us) => {
    const c = proj(geoCentroid({ type: "FeatureCollection", features: us.map(i => units[i]) }));
    const dx = (c[0] - cc[0]) / Math.max(10, bb[2] - bb[0]) * 2, dy = (cc[1] - c[1]) / Math.max(10, bb[3] - bb[1]) * 2;
    if (Math.hypot(dx, dy) < 0.22) return "Central " + CNAME[iso];
    const dirs = ["Eastern", "Northeast", "Northern", "Northwest", "Western", "Southwest", "Southern", "Southeast"];
    return dirs[(Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8] + " " + CNAME[iso];
  };
  const cap = proj(CAP[iso]);
  const list = groups.map(g => {
    const mem = g.units.map(i => units[i]).sort((a, b) => b.properties.area - a.properties.area);
    const regs = [...new Set(mem.map(u => u.properties.region))];
    const whole = regs.every(r => !r.startsWith("_") && mem.filter(u => u.properties.region === r).length === regionCount[r]);
    let name;
    if (whole && regs.length === 1 && mem.length > 1) name = nice(regs[0]);
    else if (whole && regs.length === 2 && !PREDISSOLVE.has(iso) && mem[0].properties.area > 0.85 * g.area) name = mem[0].properties.name;
    else if (whole && regs.length === 2) name = nice(regs[0]) + " & " + nice(regs[1]);
    else if (mem.length === 1 || mem[0].properties.area > 0.85 * g.area) name = mem[0].properties.name;
    else if ((!REGION_FIELD[iso] && iso !== "BRA") || PREDISSOLVE.has(iso)) name = compass(iso, g.units);
    if (GENERIC[name]) name = GENERIC[name].replace("#", CNAME[iso]);
    if (!name || used[name]) name = GENERIC[mem[0].properties.name] ? GENERIC[mem[0].properties.name].replace("#", CNAME[iso]) : mem[0].properties.name + " region";
    if (used[name]) name = mem[0].properties.name + " region";
    name = name.replace(/ State region$/, " region");
    used[name] = 1;
    let geo = merge(topo, g.units.map(i => simpById.get(units[i].id)).filter(Boolean));
    if (!geo.coordinates.length) geo = merge(topoFull, g.units.map(i => fullById.get(units[i].id)));
    return { g, geo, name, area: g.area };
  });
  list.sort((a, b) => b.area - a.area);
  // capital province: the one whose rings contain the capital, else nearest label
  let capI = -1;
  list.forEach((p, n) => { p.rings = projRings(p.geo); if (capI < 0 && inRings(p.rings, cap[0], cap[1])) capI = n; });
  if (capI < 0) { let best = Infinity; list.forEach((p, n) => { const d = ringsDist(p.rings, cap[0], cap[1]); if (d < best) { best = d; capI = n; } }); }
  list.forEach((p, n) => {
    const d = path1(p.geo);
    if (!d) { console.error("empty province", iso, p.name); return; }
    const [lx, ly] = labelPoint(p.rings);
    const pr = { id: iso + "-" + (n + 1), c: iso, name: p.name, d, x: Math.round(lx), y: Math.round(ly), n: [] };
    if (n === capI) pr.cap = true;
    pr._rings = p.rings; pr._bbox = bboxOf(p.rings); pr._units = new Set(p.g.units);
    provinces.push(pr);
  });
}

// ---- pole of inaccessibility on the largest ring (grid search + refinement) ----
function ringArea(r) { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2); }
function labelPoint(rings) {
  // group: outer ring = largest; holes are ignored for the test except via inRings on all rings of that polygon set
  const big = rings.slice().sort((a, b) => ringArea(b) - ringArea(a))[0];
  const b = bboxOf([big]);
  let best = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], bd = -1;
  let step = Math.max(b[2] - b[0], b[3] - b[1]) / 24 || 1;
  let x0 = b[0], x1 = b[2], y0 = b[1], y1 = b[3];
  for (let it = 0; it < 4; it++) {
    for (let x = x0; x <= x1; x += step) for (let y = y0; y <= y1; y += step) {
      if (!inRings([big], x, y) || !inRings(rings, x, y)) continue;
      const d = ringsDist(rings, x, y);
      if (d > bd) { bd = d; best = [x, y]; }
    }
    x0 = best[0] - step; x1 = best[0] + step; y0 = best[1] - step; y1 = best[1] + step; step /= 4;
  }
  if (bd < 0) { const r = big; let sx = 0, sy = 0; for (const [x, y] of r) { sx += x; sy += y; } best = [sx / r.length, sy / r.length]; }
  return best;
}

// ---- neighbours: shared topology border, or borders within 1.5 px (across countries), plus sea links ----
const unitProv = {}; provinces.forEach((p, n) => { for (const u of p._units) unitProv[u] = n; });
const link = (a, b) => { if (a === b) return; const A = provinces[a], B = provinces[b]; if (!A.n.includes(B.id)) A.n.push(B.id); if (!B.n.includes(A.id)) B.n.push(A.id); };
nb.forEach((list, i) => { for (const j of list) if (unitProv[i] !== undefined && unitProv[j] !== undefined) link(unitProv[i], unitProv[j]); });
const minDist = (A, B, cut) => {
  let d = Infinity;
  for (const r of A._rings) for (const [x, y] of r) {
    if (x < B._bbox[0] - cut || x > B._bbox[2] + cut || y < B._bbox[1] - cut || y > B._bbox[3] + cut) continue;
    d = Math.min(d, ringsDist(B._rings, x, y)); if (d < 0.01) return d;
  }
  return d;
};
const near = (A, B, cut) => !(A._bbox[0] > B._bbox[2] + cut || B._bbox[0] > A._bbox[2] + cut || A._bbox[1] > B._bbox[3] + cut || B._bbox[1] > A._bbox[3] + cut);
for (let a = 0; a < provinces.length; a++) for (let b = a + 1; b < provinces.length; b++) {
  const A = provinces[a], B = provinces[b];
  if (A.n.includes(B.id) || !near(A, B, 1.5)) continue;
  if (Math.min(minDist(A, B, 1.5), minDist(B, A, 1.5)) < 1.5) link(a, b);
}
// sea links: provinces with no neighbour get up to 3 links to provinces within 40 px (or the nearest one), and every
// country's own provinces are made connected by linking the closest pair between its components.
const seaLinks = [];
const idIndex = new Map(provinces.map((p, i) => [p.id, i]));
const pairDist = (A, B) => Math.min(minDist(A, B, 1e9), minDist(B, A, 1e9));
provinces.forEach((A, a) => {
  if (A.n.length) return;
  const cand = [];
  provinces.forEach((B, b) => { if (b !== a && near(A, B, 40)) { const d = pairDist(A, B); if (d <= 40) cand.push([d, b]); } });
  cand.sort((x, y) => x[0] - y[0]);
  const pick = cand.length ? cand.slice(0, 3) : [[0, provinces.map((B, b) => [Math.hypot(A.x - B.x, A.y - B.y), b]).filter(z => z[1] !== a).sort((x, y) => x[0] - y[0])[0][1]]];
  for (const [, b] of pick) { link(a, b); seaLinks.push(A.id + "~" + provinces[b].id); }
});
for (const iso of Object.keys(NUM)) {
  const ps = provinces.map((p, i) => i).filter(i => provinces[i].c === iso);
  for (;;) {
    const seen = new Set([ps[0]]), st = [ps[0]];
    while (st.length) { const a = st.pop(); for (const id of provinces[a].n) { const j = idIndex.get(id); if (provinces[j].c === iso && !seen.has(j)) { seen.add(j); st.push(j); } } }
    if (seen.size === ps.length) break;
    let best = null;
    for (const a of seen) for (const b of ps) if (!seen.has(b)) { const d = pairDist(provinces[a], provinces[b]); if (!best || d < best[0]) best = [d, a, b]; }
    link(best[1], best[2]); seaLinks.push(provinces[best[1]].id + "~" + provinces[best[2]].id + "(" + Math.round(best[0]) + "px)");
  }
}

const outProv = provinces.map(({ _rings, _bbox, _units, ...p }) => p);
const js = "// Generated by sun/tools/build-provinces.mjs from Natural Earth 10m admin-1 (public domain); same Robinson projection as map-data.js, 1000x508.\nvar SUN_PROVINCES = " + JSON.stringify({ w: W, h: H, provinces: outProv }) + ";\n";
fs.writeFileSync(OUT, js);
const per = {}; for (const p of outProv) per[p.c] = (per[p.c] || 0) + 1;
console.log("bytes", js.length, "provinces", outProv.length);
console.log(Object.entries(per).map(([k, v]) => k + ":" + v).join(" "));
console.log("sea links", seaLinks.join(" "));
for (const iso of Object.keys(NUM)) console.log(iso, outProv.filter(p => p.c === iso).map(p => p.name + (p.cap ? "*" : "") + "[" + p.n.length + "]").join("; "));
