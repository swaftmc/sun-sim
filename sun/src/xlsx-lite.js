// Reads the first sheet of an .xlsx file (like a Microsoft Forms "Download a copy") into rows of text.
// No library: an .xlsx is a zip of XML files, and the browser can inflate zip data by itself.
(function (root) {
  async function inflate(bytes) {
    const ds = new DecompressionStream("deflate-raw");
    const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
    return new Uint8Array(await out.arrayBuffer());
  }
  async function unzip(buf) {
    const b = new Uint8Array(buf), v = new DataView(buf), files = {};
    let eocd = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw Error("That file isn't an Excel .xlsx file.");
    let p = v.getUint32(eocd + 16, true); const count = v.getUint16(eocd + 10, true);
    for (let k = 0; k < count; k++) {
      if (v.getUint32(p, true) !== 0x02014b50) break;
      const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nlen = v.getUint16(p + 28, true), xlen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
      const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nlen));
      files[name] = { method, csize, off };
      p += 46 + nlen + xlen + clen;
    }
    return async (name) => {
      const f = files[name]; if (!f) return null;
      const start = f.off + 30 + v.getUint16(f.off + 26, true) + v.getUint16(f.off + 28, true);
      const data = b.subarray(start, start + f.csize);
      const raw = f.method === 8 ? await inflate(data) : data;
      return new TextDecoder().decode(raw);
    };
  }
  const colNum = (ref) => { let n = 0; for (const ch of ref.replace(/\d+$/, "")) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  async function readXlsx(buf) {
    const get = await unzip(buf);
    const xml = (s) => new DOMParser().parseFromString(s, "application/xml");
    const shared = [];
    const ss = await get("xl/sharedStrings.xml");
    if (ss) for (const si of xml(ss).getElementsByTagNameNS("*", "si")) shared.push([...si.getElementsByTagNameNS("*", "t")].map((t) => t.textContent).join(""));
    let sheet = await get("xl/worksheets/sheet1.xml");
    if (!sheet) throw Error("No sheet found in that file.");
    const rows = [];
    for (const r of xml(sheet).getElementsByTagNameNS("*", "row")) {
      const row = [];
      for (const c of r.getElementsByTagNameNS("*", "c")) {
        const t = c.getAttribute("t"), vEl = c.getElementsByTagNameNS("*", "v")[0], isEl = c.getElementsByTagNameNS("*", "is")[0];
        let val = vEl ? vEl.textContent : isEl ? [...isEl.getElementsByTagNameNS("*", "t")].map((x) => x.textContent).join("") : "";
        if (t === "s") val = shared[Number(val)] ?? "";
        row[colNum(c.getAttribute("r") || "A1")] = val;
      }
      rows.push([...row].map((x) => x ?? ""));
    }
    return rows;
  }
  // CSV (Excel's "Save as CSV") into rows.
  function readCsv(text) {
    const rows = []; let row = [], cell = "", q = false;
    const sep = text.split("\n")[0].includes("\t") ? "\t" : ",";
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"') q = true;
      else if (ch === sep) { row.push(cell); cell = ""; }
      else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
      else cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  root.XlsxLite = { readXlsx, readCsv };
})(typeof globalThis !== "undefined" ? globalThis : this);
