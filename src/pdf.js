import qrcode from "./lib/qrcode.js";

// Hand-rolled PDF writer replicating the ReportLab card deck: letter pages,
// 34 trade cards with QR codes, Code128 barcodes and base-14 fonts.

const INK = [0.0667, 0.1765, 0.251];
const ACCENT = [0.749, 0.9098, 0.4706];
const MUTED = [0.298, 0.4, 0.4431];
const BORDER = [0.6039, 0.6706, 0.6588];
const DIVIDER = [0.7373, 0.7882, 0.7765];

const PAGE_W = 612, PAGE_H = 792, CARD_W = 237, CARD_H = 149;
const X0 = [68, 307], TOP = 19, ROW_PITCH = 151, PER_PAGE = 10;
const ROWS = [["E", "F"], ["T", "L"], ["D", "G"], ["W", null]];
const LABEL = { E: "Energy", T: "Tech", D: "Military", W: "Manpower", F: "Food", L: "Land", G: "Goods" };

// Helvetica / Helvetica-Bold advance widths (AFM, chars 32..126); Courier is fixed 600.
const HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const HELVB = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

const widthOf = (bold, size, str) => {
  let total = 0;
  for (const ch of String(str)) {
    const c = ch.charCodeAt(0);
    total += (bold ? HELVB : HELV)[c - 32] ?? 556;
  }
  return (total * size) / 1000;
};

const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

// Code 128 subset B: pattern table (107 entries), start B, plain ASCII payload.
const C128 = ["212222","222122","222221","121223","121322","131222","122213","122312","132212","221213","221312","231212","112232","122132","122231","113222","123122","123221","223211","221132","221231","213212","223112","312131","311222","321122","321221","312212","322112","322211","212123","212321","232121","111323","131123","131321","112313","132113","132311","211313","231113","231311","112133","112331","132131","113123","113321","133121","313121","211331","231131","213113","213311","213131","311123","311321","331121","312113","312311","332111","314111","221411","431111","111224","111422","121124","121421","141122","141221","112214","112412","122114","122411","142112","142211","241211","221114","413111","241112","134111","111242","121142","121241","114212","124112","124211","411212","421112","421211","212141","214121","412121","111143","111341","131141","114113","114311","411113","411311","113141","114131","311141","411131","211412","211214","211232","2331112"];

function code128Modules(str) {
  const vals = [104];
  let sum = 104;
  for (let i = 0; i < str.length; i++) {
    const v = str.charCodeAt(i) - 32;
    if (v < 0 || v > 94) throw new Error("Code128B cannot encode " + str[i]);
    vals.push(v); sum += (i + 1) * v;
  }
  vals.push(sum % 103, 106);
  return vals.flatMap((v) => C128[v].split("").map(Number));
}

export function qrMatrix(payload) {
  const qr = qrcode(0, "M");
  qr.addData(payload);
  qr.make();
  const n = qr.getModuleCount();
  const m = [];
  for (let r = 0; r < n; r++) { m.push([]); for (let c = 0; c < n; c++) m[r].push(qr.isDark(r, c)); }
  return m;
}

const QRS = {};
const qrFor = (code, base) => (QRS[base + code] ??= qrMatrix(base + "?card=" + code));

const rgb = (c, op) => `${c[0].toFixed(4)} ${c[1].toFixed(4)} ${c[2].toFixed(4)} ${op}`;
const rect = (x, y, w, h) => `${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`;

function rounded(x, y, w, h, r, fill, stroke, lineWidth = 0.7) {
  const k = 0.5523 * r;
  const p = [
    `q`, `${lineWidth} w`,
    `${x} ${y + r} m`,
    `${x} ${y + r - k} ${x + r - k} ${y} ${x + r} ${y} c`,
    `${x + w - r} ${y} l`,
    `${x + w - r + k} ${y} ${x + w} ${y + r - k} ${x + w} ${y + r} c`,
    `${x + w} ${y + h - r} l`,
    `${x + w} ${y + h - r + k} ${x + w - r + k} ${y + h} ${x + w - r} ${y + h} c`,
    `${x + r} ${y + h} l`,
    `${x + r - k} ${y + h} ${x} ${y + h - r + k} ${x} ${y + h - r} c`,
    `h`, fill && stroke ? `B` : fill ? `f` : `S`, `Q`,
  ];
  return p.join(" ") + "\n";
}

function text(out, str, x, y, { font = "F1", size = 9, color = INK, right = false, center = false } = {}) {
  const bold = font === "F2";
  const w = font === "F3" ? (String(str).length * 600 * size) / 1000 : widthOf(bold, size, str);
  const tx = right ? x - w : center ? x - w / 2 : x;
  out.push(`q`, rgb(color, "rg"), `BT /${font} ${size} Tf 1 0 0 1 ${tx.toFixed(2)} ${y.toFixed(2)} Tm (${esc(str)}) Tj ET`, `Q`);
}

function drawQr(out, matrix, x, y, size = 51) {
  out.push(`q`, rgb([0, 0, 0], "rg"));
  const n = matrix.length, cell = size / n;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (matrix[r][c]) out.push(rect(x + c * cell, y + size - (r + 1) * cell, cell + 0.01, cell + 0.01), "f");
  }
  out.push(`Q`);
}

function drawBarcode(out, code, xCenter, y, barWidth = 0.72, barHeight = 12) {
  const payload = "TO-" + code;
  const modules = code128Modules(payload);
  const width = modules.reduce((a, b) => a + b, 0) * barWidth;
  let cx = xCenter - width / 2;
  out.push(`q`, rgb([0, 0, 0], "rg"));
  let bar = true;
  for (const m of modules) {
    if (bar) out.push(rect(cx, y, m * barWidth, barHeight), "f");
    bar = !bar; cx += m * barWidth;
  }
  out.push(`Q`);
  text(out, payload, xCenter, y - 10.2, { font: "F3", size: 7, center: true });
}

function drawCard(out, code, country, x, y, qrBase) {
  const f = country.facts;
  // body + header band (square bottom corners)
  out.push(`q`, rgb([1, 1, 1], "rg"), rgb(BORDER, "RG"), rounded(x, y, CARD_W, CARD_H, 8, true, true, 0.7), `Q`);
  out.push(`q`, rgb(INK, "rg"));
  out.push(rounded(x + 0.5, y + 120, CARD_W - 1, 28, 8, true, false));
  out.push(rect(x + 0.5, y + 120, CARD_W - 1, 14), "f", `Q`);
  text(out, "ASSEMBLY  /  EXCHANGE", x + 8, y + 129.1, { font: "F2", size: 9, color: [1, 1, 1] });
  text(out, "AX  /  " + code, x + 176, y + 128.5, { font: "F3", size: 8.2, color: ACCENT });
  text(out, country.short, x + 8, y + 101.5, { font: "F2", size: 15.5 });
  text(out, country.player, x + 8, y + 89.2, { font: "F1", size: 9, color: MUTED });
  ROWS.forEach(([left, right], i) => {
    const baseY = y + 59.3 - i * 9;
    [left, right].forEach((kind, col) => {
      if (!kind) return;
      text(out, LABEL[kind], x + 8 + col * 70, baseY, { font: "F1", size: 7.7, color: MUTED });
      text(out, String(f[kind].units), x + 135 + col * 70, baseY + 0.5, { font: "F2", size: 8.2, right: true });
    });
  });
  drawQr(out, qrFor(code, qrBase), x + 167.15, y + 60.15);
  drawBarcode(out, code, x + 192.5, y + 41);
  out.push(`q`, `0.45 w`, rgb(DIVIDER, "RG"), `${x + 7} ${y + 28} m ${x + 230} ${y + 28} l S`, `Q`);
  text(out, country.project, x + 8, y + 15.1, { font: "F2", size: 9 });
  const gain = "Gain " + country.needs.map(([k, n]) => n + " " + LABEL[k]).join(" and ");
  text(out, gain, x + 8, y + 4.6, { font: "F1", size: 8, color: MUTED });
}

// Assembles a minimal PDF 1.4 file: catalog, pages, 3 fonts, page+content objects, info.
export function buildCardsPdf(data, qrBase) {
  const pages = [];
  const codes = Object.keys(data.countries);
  for (let i = 0; i < codes.length; i += PER_PAGE) {
    const out = [];
    for (let slot = 0; slot < PER_PAGE && i + slot < codes.length; slot++) {
      const code = codes[i + slot];
      const col = Math.floor(slot / 5), row = slot % 5;
      drawCard(out, code, data.countries[code], X0[col], PAGE_H - (TOP + row * ROW_PITCH + CARD_H), qrBase);
    }
    pages.push(out.join("\n"));
  }

  const objects = []; // 1-indexed; object i stored at objects[i-1]
  const add = (body) => (objects.push(body), objects.length);
  const catalog = add("<< /Type /Catalog /Pages 2 0 R >>");
  const kids = pages.map((_, i) => (6 + i * 2) + " 0 R").join(" ");
  add(`<< /Type /Pages /Count ${pages.length} /Kids [${kids}] >>`);
  const font = (name) => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`;
  const f1 = add(font("Helvetica")), f2 = add(font("Helvetica-Bold")), f3 = add(font("Courier-Bold"));
  for (const content of pages) {
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R /F3 ${f3} 0 R >> >> /Contents ${objects.length + 2} 0 R >>`);
    add({ stream: content });
  }
  add(`<< /Title (Assembly Exchange | Delegation trade cards) /Author (Assembly Exchange) >>`);

  let pdf = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((obj, i) => {
    offsets.push(pdf.length);
    if (obj && obj.stream !== undefined) {
      pdf += `${i + 1} 0 obj\n<< /Length ${obj.stream.length} >>\nstream\n${obj.stream}\nendstream\nendobj\n`;
    } else {
      pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
    }
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += String(off).padStart(10, "0") + " 00000 n \n";
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${objects.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return pdf;
}
