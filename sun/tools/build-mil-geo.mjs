// Builds sun/src/mil-geo-data.js: which provinces and cities are coastal, and how far apart coastal provinces are by
// sea. Ships and submarines stand only in coastal provinces and sail up to a sea distance per move (SunEngine.MIL);
// naval bases go only in coastal cities. The limits live in the engine, so they can be tuned without rebuilding this.
//
// Inputs: sun/src/map-data.js (land outline of the world), sun/src/provinces-data.js, sun/src/cities-data.js. No downloads, no packages.
// Usage: node sun/tools/build-mil-geo.mjs        (rerun after build-map.mjs or build-provinces.mjs)
//
// Method: rasterize all land (every country's outline plus the grey background land) at 4 cells per map unit, find
// the connected bodies of water and keep only the big ones (oceans, seas, the Caspian; not slivers between
// provinces), then a province is coastal when at least 2 of its outline points have such water within 1.2 map units. Sea
// distances between coastal provinces come from a shortest path over the water (2 cells per map unit, wrapping east-west).
import fs from "fs";
import path from "path";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const load = (f, v) => Function(fs.readFileSync(path.join(root, "src", f), "utf8") + ";return " + v)();
const M = load("map-data.js", "SUN_MAP"), P = load("provinces-data.js", "SUN_PROVINCES");
const R = 4, GW = M.w * R, GH = M.h * R;
const land = new Uint8Array(GW * GH);

function rings(d) { // "M…L…Z" paths → arrays of [x, y]
  const out = []; let cur = null;
  for (const m of d.matchAll(/([MLZ])([^MLZ]*)/g)) {
    if (m[1] === "Z") { if (cur) out.push(cur); cur = null; continue; }
    const [x, y] = m[2].split(",").map(Number);
    if (m[1] === "M") { if (cur) out.push(cur); cur = [[x, y]]; } else cur.push([x, y]);
  }
  if (cur) out.push(cur);
  return out;
}
function fill(d) { // even-odd scanline fill of one path into the land grid
  const edges = [];
  for (const r of rings(d)) for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; if (a[1] !== b[1]) edges.push(a[1] < b[1] ? [a[0] * R, a[1] * R, b[0] * R, b[1] * R] : [b[0] * R, b[1] * R, a[0] * R, a[1] * R]); }
  let y0 = Infinity, y1 = -Infinity; for (const e of edges) { y0 = Math.min(y0, e[1]); y1 = Math.max(y1, e[3]); }
  const rows = new Map(); for (const e of edges) for (let y = Math.max(0, Math.ceil(e[1] - 0.5)); y + 0.5 < e[3] && y < GH; y++) { if (y + 0.5 < e[1]) continue; (rows.get(y) || rows.set(y, []).get(y)).push(e); }
  for (const [y, es] of rows) {
    const yc = y + 0.5, xs = es.map((e) => e[0] + (yc - e[1]) * (e[2] - e[0]) / (e[3] - e[1])).sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.max(0, Math.ceil(xs[i] - 0.5)); x + 0.5 < xs[i + 1] && x < GW; x++) land[y * GW + x] ^= 1;
  }
  return [Math.max(0, Math.floor(y0)), Math.min(GH, Math.ceil(y1) + 1)];
}
// Each outline toggles separately (even-odd inside one path), then is OR-ed into the land grid.
const tmp = new Uint8Array(GW * GH);
for (const d of [M.bg, ...Object.values(M.countries).map((c) => c.d), ...P.provinces.map((p) => p.d)]) {
  const [a, b] = fill(d); for (let i = a * GW; i < b * GW; i++) { tmp[i] |= land[i]; land[i] = 0; }
}
land.set(tmp);
// Straits too narrow for this map: carve a channel so the seas on both sides join (Bosporus and Dardanelles,
// Gibraltar, Danish straits). [x1, y1, x2, y2] in map units.
const STRAITS = [[576.5, 156.5, 574.3, 159.8], [574.3, 159.8, 571, 162.5], [571, 162.5, 568.5, 164.5], [568.5, 164.5, 565.5, 165.5], [483, 174.5, 488, 174.5], [526.5, 114, 535, 114]];
for (const [x1, y1, x2, y2] of STRAITS) for (let t = 0; t <= 1; t += 0.01) { const gx = Math.floor((x1 + (x2 - x1) * t) * R), gy = Math.floor((y1 + (y2 - y1) * t) * R); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) land[(gy + dy) * GW + gx + dx] = 0; }
if (process.env.PROBE) { // print a land/water picture around a point: PROBE=x,y
  const [px, py] = process.env.PROBE.split(",").map(Number);
  for (let y = py - 8; y <= py + 8; y += 0.5) { let row = ""; for (let x = px - 12; x <= px + 12; x += 0.5) row += land[Math.floor(y * R) * GW + Math.floor(x * R)] ? "#" : "."; console.log(row, y); }
  process.exit(0);
}
// Bodies of water: label 4-connected water cells, keep the big ones.
const comp = new Int32Array(GW * GH).fill(-1), sizes = [];
for (let s = 0; s < GW * GH; s++) {
  if (land[s] || comp[s] >= 0) continue;
  const id = sizes.length; let n = 0; const st = [s]; comp[s] = id;
  while (st.length) { const i = st.pop(); n++; const x = i % GW, y = (i / GW) | 0;
    for (const j of [x > 0 ? i - 1 : -1, x < GW - 1 ? i + 1 : -1, y > 0 ? i - GW : -1, y < GH - 1 ? i + GW : -1]) if (j >= 0 && !land[j] && comp[j] < 0) { comp[j] = id; st.push(j); } }
  sizes.push(n);
}
const BIG = 30 * R * R; // 30 square map units
const sea = (x, y) => { const gx = Math.floor(x * R), gy = Math.floor(y * R); if (gx < 0 || gy < 0 || gx >= GW || gy >= GH) return true; const i = gy * GW + gx; return !land[i] && sizes[comp[i]] >= BIG; };
// Coastal provinces, and the water cells (at 2 per map unit) along each one's shore.
const Q = 2, QW = M.w * Q, QH = M.h * Q, water = new Uint8Array(QW * QH);
for (let y = 0; y < QH; y++) for (let x = 0; x < QW; x++) { // a coarse cell is water if any of its fine cells is (keeps straits open)
  let w = 0; for (let dy = 0; dy < R / Q && !w; dy++) for (let dx = 0; dx < R / Q && !w; dx++) w = sea((x + (dx + 0.5) * Q / R) / Q, (y + (dy + 0.5) * Q / R) / Q) ? 1 : 0;
  water[y * QW + x] = w;
}
const coast = {}, shore = {};
for (const p of P.provinces) {
  let n = 0; const cells = new Set();
  for (const r of rings(p.d)) for (const [x, y] of r) {
    let hit = false;
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, sx = x + 1.2 * Math.cos(a), sy = y + 1.2 * Math.sin(a); if (sea(sx, sy)) { hit = true; const gx = Math.floor(sx * Q), gy = Math.floor(sy * Q); if (gx >= 0 && gy >= 0 && gx < QW && gy < QH && water[gy * QW + gx]) cells.add(gy * QW + gx); } }
    if (hit) n++;
  }
  if (n >= 2 && cells.size) { coast[p.id] = 1; shore[p.id] = [...cells]; }
}
// Sea distance between coastal provinces: fewest water steps (8 directions, diagonal √2) from one shore to the other.
const MAXD = 320, ids = Object.keys(coast), sea2 = {};
const dist = new Float32Array(QW * QH);
for (const a of ids) {
  dist.fill(Infinity); let front = shore[a].slice(); for (const c of front) dist[c] = 0;
  // Dial-like relaxation in rounds: good enough for map distances
  const owner = new Map(); for (const b of ids) if (b !== a) for (const c of shore[b]) { if (!owner.has(c)) owner.set(c, []); owner.get(c).push(b); }
  const best = {};
  const steps = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  // bucketed Dijkstra (buckets of 0.5 cells)
  const buckets = [front]; let bi = 0;
  while (bi < buckets.length) {
    const cur = buckets[bi] || []; buckets[bi] = null;
    for (const c of cur) {
      const d = dist[c]; if (Math.floor(d * 2) !== bi) continue;
      const own = owner.get(c); if (own) for (const b of own) if (!(b in best) || d < best[b]) best[b] = d;
      if (d / Q > MAXD) continue;
      const x = c % QW, y = (c / QW) | 0;
      for (const [dx, dy, w] of steps) {
        let nx = x + dx; const ny = y + dy; if (ny < 0 || ny >= QH) continue; if (nx < 0) nx += QW; if (nx >= QW) nx -= QW; // the map wraps east–west
        const j = ny * QW + nx; if (!water[j]) continue;
        const nd = d + w; if (nd < dist[j]) { dist[j] = nd; const k = Math.floor(nd * 2); (buckets[k] || (buckets[k] = [])).push(j); }
      }
    }
    bi++;
  }
  sea2[a] = {}; for (const [b, d] of Object.entries(best)) if (d / Q <= MAXD) sea2[a][b] = Math.round(d / Q);
}
// Cities on the coast (water within 2.5 map units): only those can have a naval base.
const C = load("cities-data.js", "SUN_CITIES");
const cityCoast = C.cities.filter((t) => { for (let r = 0.6; r <= 2.5; r += 0.6) for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8; if (sea(t.x + r * Math.cos(a), t.y + r * Math.sin(a))) return true; } return false; }).map((t) => t.n);
const out = "// Generated by sun/tools/build-mil-geo.mjs from map-data.js, provinces-data.js and cities-data.js. coast: coastal provinces.\n" +
  "// sea: distance by water in map units (the map is 1000 wide) between coastal provinces, up to " + MAXD + ". cityCoast: cities on the coast.\n" +
  "var SUN_MIL_GEO = " + JSON.stringify({ coast, sea: sea2, cityCoast }) + ";\n";
fs.writeFileSync(path.join(root, "src", "mil-geo-data.js"), out);
console.log("mil-geo-data.js:", Object.keys(coast).length, "coastal of", P.provinces.length, "provinces,", cityCoast.length, "coastal cities of", C.cities.length + ",", Math.round(out.length / 1024), "KB");
console.log("inland:", P.provinces.filter((p) => !coast[p.id]).map((p) => p.id).join(" "));
console.log("inland cities:", C.cities.filter((t) => !cityCoast.includes(t.n)).map((t) => t.n).join(", "));
