// Builds sun/src/cities-data.js: the capital and the larger cities of each game country, drawn in the same
// Robinson projection / 1000x508 viewBox as sun/src/map-data.js (see build-map.mjs and build-provinces.mjs).
//
// Inputs (public domain Natural Earth data):
//   - node_modules/world-atlas/countries-110m.json (only to rebuild the exact map projection)
//   - ne_10m_populated_places_simple.geojson from
//     https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_populated_places_simple.geojson
//   - sun/src/provinces-data.js (each city is placed in the province that contains it; cities outside every
//     province of their country, such as overseas territories, are dropped)
// npm packages (resolved from the CURRENT directory): world-atlas topojson-client d3-geo d3-geo-projection
//
// Usage (run from a scratch folder that has those node_modules):
//   node /path/to/sun/tools/build-cities.mjs ne_10m_populated_places_simple.geojson /path/to/sun/src/provinces-data.js /path/to/sun/src/cities-data.js
//
// One capital per country (the Natural Earth place nearest to the seat of government in CAP, the same table as
// build-provinces.mjs), then the most populous other places, skipping any too close to a city already chosen.
import fs from "fs";
import path from "path";
import vm from "vm";
import { createRequire } from "module";
const require = createRequire(path.join(process.cwd(), "noop.js"));
const { feature } = require("topojson-client");
const { geoDistance } = require("d3-geo");
const { geoRobinson } = require("d3-geo-projection");

const SRC = process.argv[2] || "ne_10m_populated_places_simple.geojson";
const PROV = process.argv[3] || "provinces-data.js";
const OUT = process.argv[4] || "cities-data.js";
const W = 1000, H = 508;

// seat of government [lon, lat], as in build-provinces.mjs
const CAP = { AGO:[13.23,-8.84],ARG:[-58.38,-34.6],AUS:[149.13,-35.28],BRA:[-47.88,-15.79],CHN:[116.4,39.9],CUB:[-82.37,23.11],
  COD:[15.31,-4.32],ETH:[38.75,9.03],FRA:[2.35,48.86],DEU:[13.4,52.52],IND:[77.21,28.61],IDN:[106.85,-6.2],ISR:[35.21,31.77],
  ITA:[12.5,41.9],JPN:[139.69,35.69],KAZ:[71.45,51.17],KEN:[36.82,-1.29],LBY:[13.19,32.89],MEX:[-99.13,19.43],FSM:[158.16,6.92],
  NER:[2.11,13.51],NGA:[7.49,9.06],PAK:[73.05,33.68],RUS:[37.62,55.75],SAU:[46.72,24.71],ZAF:[28.19,-25.75],SSD:[31.58,4.85],
  ESP:[-3.7,40.42],SDN:[32.53,15.5],TUR:[32.85,39.93],UKR:[30.52,50.45],GBR:[-0.13,51.51],USA:[-77.04,38.9],VNM:[105.85,21.03] };
// number of cities per country, capital included
const N = { RUS:8, CHN:8, USA:8, BRA:7, IND:8, AUS:6, KAZ:5, ARG:5, MEX:6, IDN:7, COD:5, SAU:5, LBY:4, SDN:4, AGO:4, ETH:4, NER:3,
  NGA:6, PAK:5, ZAF:5, SSD:3, ESP:5, FRA:5, DEU:5, ITA:5, GBR:5, TUR:5, UKR:5, JPN:6, VNM:4, KEN:3, ISR:3, CUB:3, FSM:1 };
const MIN_GAP = { ISR: 1.2, CUB: 2.5, FSM: 1 }; // minimum distance (map units) between two cities of a country; default 4
const A3 = { SDS: "SSD" };
const SKIP = new Set(["Amaravati"]); // pop_max counts a planned capital region, not a city
const RENAME = { "Washington, D.C.": "Washington", Shenyeng: "Shenyang", Banghazi: "Benghazi", Tubruq: "Tobruk", "Nur-Sultan": "Astana",
  "Ōsaka": "Osaka", Qaraghandy: "Karaganda", "Al-Ubayyid": "El Obeid" };

const t110 = JSON.parse(fs.readFileSync(require.resolve("world-atlas/countries-110m.json")));
const f110 = feature(t110, t110.objects.countries).features.filter(f => f.id !== "010");
const proj = geoRobinson().fitExtent([[4, 4], [W - 4, H - 4]], { type: "FeatureCollection", features: f110 });

// provinces as projected rings, parsed from their path data (absolute M/L/Z only)
const ctx = {}; vm.runInNewContext(fs.readFileSync(PROV, "utf8"), ctx);
const provs = ctx.SUN_PROVINCES.provinces.map(p => ({ id: p.id, c: p.c, rings: p.d.split("Z").filter(s => s.trim()).map(s => s.replace(/^M/, "").split(/[ML]/).map(q => q.split(",").map(Number))) }));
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
function provOf(c, x, y) {
  const mine = provs.filter(p => p.c === c);
  const hit = mine.find(p => inRings(p.rings, x, y));
  if (hit) return hit.id;
  let best = null, bd = 2.5; // coastal cities just outside the simplified coastline
  for (const p of mine) for (const r of p.rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const d = segDist(x, y, r[i][0], r[i][1], r[j][0], r[j][1]); if (d < bd) { bd = d; best = p.id; }
  }
  return best;
}

const src = JSON.parse(fs.readFileSync(SRC));
const by = {};
for (const f of src.features) {
  const p = f.properties, c = A3[p.adm0_a3] || p.adm0_a3;
  if (!CAP[c] || !(p.pop_max > 0)) continue;
  const name = p.name.replace(/\s+/g, " ");
  if (SKIP.has(name)) continue;
  const pop = p.pop_max;
  (by[c] ||= []).push({ name: RENAME[name] || name, lon: p.longitude, lat: p.latitude, pop, rank: p.scalerank, cap0: p.featurecla === "Admin-0 capital" });
}
const cities = [], log = [];
for (const c of Object.keys(CAP)) {
  const list = by[c] || [];
  // the national capital Natural Earth marks near the seat of government (within ~150 km), else the nearest place
  const dist = (q) => geoDistance([q.lon, q.lat], CAP[c]) + (q.cap0 ? 0 : 0.025);
  const cap = list.reduce((a, b) => dist(b) < dist(a) ? b : a);
  const chosen = [];
  const add = (q, isCap) => {
    const [x, y] = proj([q.lon, q.lat]), prov = provOf(c, x, y);
    if (!prov) return false;
    const gap = MIN_GAP[c] ?? 4;
    if (!isCap && chosen.some(o => Math.hypot(o.x - x, o.y - y) < gap)) return false;
    const o = { n: q.name, c, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
    if (isCap) o.cap = true;
    o.pop = Math.round(q.pop / 1000) * 1000; o.prov = prov;
    chosen.push(o); return true;
  };
  if (!add(cap, true)) throw new Error("capital outside the map: " + c + " " + cap.name);
  // well-known places first (Natural Earth scalerank 0-5), then any others for small countries
  const rest = list.filter(q => q !== cap && q.name !== cap.name).sort((a, b) => (a.rank > 5) - (b.rank > 5) || b.pop - a.pop);
  for (const q of rest) { if (chosen.length >= N[c]) break; add(q, false); }
  cities.push(...chosen);
  log.push(c + ": " + chosen.map(o => o.n + (o.cap ? "*" : "")).join(", "));
}
const js = "// Generated by sun/tools/build-cities.mjs from Natural Earth 10m populated places (public domain); same Robinson projection as map-data.js, 1000x508.\n" +
  "// cap: seat of government (one per country). pop: Natural Earth pop_max, rounded. prov: the province (provinces-data.js) it lies in.\n" +
  "var SUN_CITIES = {\"cities\":[\n" + cities.map(o => JSON.stringify(o)).join(",\n") + "\n]};\n";
fs.writeFileSync(OUT, js);
console.log(log.join("\n"));
console.log("cities", cities.length, "bytes", js.length);
