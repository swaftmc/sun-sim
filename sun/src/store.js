// Storage that survives sandboxed pages (SharePoint Embed, Teams tabs): if the browser blocks
// localStorage/sessionStorage, keep everything in memory instead of crashing.
function sunStore(kind) {
  try { const s = window[kind]; const t = "__sun_test__"; s.setItem(t, "1"); s.removeItem(t); return s; }
  catch (e) {
    console.warn("[SUN] " + kind + " is blocked here (" + e.message + "). Using memory only: reloading the page clears it.");
    const m = new Map();
    return { blocked: true, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
  }
}
const safeLocal = sunStore("localStorage"), safeSession = sunStore("sessionStorage");
function noSaveBanner(text) {
  if (!safeLocal.blocked) return;
  const b = document.createElement("div");
  b.setAttribute("role", "status");
  b.style.cssText = "background:#fff4ce;color:#5c4400;border-bottom:1px solid #e0c060;padding:8px 14px;font:14px system-ui,sans-serif";
  b.textContent = text;
  document.body.prepend(b);
}
// Never print "null" or "false" on the page: skip empty parts when building screens.
for (const P of [Element.prototype, DocumentFragment.prototype]) for (const m of ["append", "prepend", "replaceChildren"]) {
  const orig = P[m]; P[m] = function (...a) { return orig.apply(this, a.filter((x) => x != null && x !== false)); };
}
