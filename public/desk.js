// Assembly Exchange desk client. Server (Durable Object) is the source of truth;
// local engine mirrors it for instant previews, and a 4s poll converges devices.
// Standalone single-file builds set window.__SINGLE__ and fall back to localStorage.
const $ = (id) => document.getElementById(id);
const SINGLE = !!window.__SINGLE__;
const SERVER = SINGLE ? "https://assembly-exchange.swaft.workers.dev" : "";

const DATA = SINGLE ? window.__DATA__ : await (await fetch("/api/data")).json();
const { countries, resources, sources, cards, upgrades, nonTradable } = DATA;
const codes = Object.keys(countries), kinds = Object.keys(resources);
const nonTrade = new Set(nonTradable || []);
const tradeKinds = kinds.filter((k) => k !== "C" && !nonTrade.has(k));
const alpha = [...codes].sort((a, b) => countries[a].short.localeCompare(countries[b].short));
const el = (tag, text) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; return e; };
const full = (c) => countries[c].short + " · " + countries[c].player;
const short = (c) => countries[c].short, label = (k) => resources[k].label;
const opening = (c, k) => countries[c].facts[k].units;
const num = (n) => n.toLocaleString("en-US", { maximumFractionDigits: 3 });
const clean = (s) => String(s).trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[.,]/g, "").replace(/\s+/g, " ");
const who = new Map(), what = new Map();
for (const c of codes) for (const key of [c, "TO-" + c, short(c), countries[c].name, countries[c].player, full(c)]) who.set(clean(key), c);
for (const [alias, c] of Object.entries({ us: "USA", america: "USA", "united states of america": "USA", uk: "GBR", britain: "GBR", drc: "COD", "dr congo": "COD", turkiye: "TUR", fsm: "FSM" })) who.set(alias, c);
const aliases = { E: ["power", "electricity"], T: ["tech"], D: ["military", "defense", "defence"], W: ["workers", "worker", "labor", "labour", "workforce"], F: ["food"], L: ["land", "farmland"], G: ["goods", "manufactured", "factory goods", "mfg", "manufacturing"] };
for (const k of kinds) for (const word of [k, label(k), ...aliases[k]]) what.set(clean(word), k);

const game = SINGLE
  ? window.exchangeEngine(DATA)
  : (await import("./desk-engine.js")).exchangeEngine(DATA);
const { inventory, check } = game;

const TOKEN_KEY = "assembly-exchange-token";
let token = sessionStorage.getItem(TOKEN_KEY) || "";
let loginWait = null, loginResolve = null;
function setToken(value) {
  token = value || "";
  if (token) sessionStorage.setItem(TOKEN_KEY, token); else sessionStorage.removeItem(TOKEN_KEY);
}
async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (token) headers.set("x-desk-token", token);
  const res = await fetch(SERVER + path, { ...options, headers });
  if (res.status === 401) { setToken(""); const err = Error("Password required."); err.unauth = true; throw err; }
  return res;
}
function requireLogin(message = "") {
  if (loginWait) return loginWait;
  $("loginNote").textContent = message; $("loginNote").hidden = !message;
  $("loginPassword").value = ""; $("login").showModal(); $("loginPassword").focus();
  loginWait = new Promise((resolve) => { loginResolve = resolve; });
  return loginWait;
}
$("loginForm").onsubmit = async (e) => {
  e.preventDefault();
  const btn = $("loginForm").querySelector("button"), pw = $("loginPassword").value;
  btn.disabled = true; $("loginNote").hidden = true;
  try {
    const res = await fetch(SERVER + "/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: pw }) });
    const data = await res.json();
    if (!res.ok) throw Error(data.error || "Wrong password.");
    setToken(data.token); $("login").close();
    const done = loginResolve; loginWait = null; loginResolve = null; done?.(true);
  } catch (err) { $("loginNote").textContent = err.message; $("loginNote").hidden = false; $("loginPassword").select(); }
  finally { btn.disabled = false; }
};
$("login").oncancel = (e) => e.preventDefault();

let state = null, ready = true, busy = false, mode = "guided", page = "trade", online = true, serverMode = false;
let ledger = null, activeSerial = "", adminDirty = false;
const STORE = "assembly-exchange-state-v2";
function loadLocal() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) || "null");
    if (s && s.version === game.initial().version && Array.isArray(s.rounds) && s.rounds.length && Array.isArray(s.rounds.at(-1).trades)) return s;
  } catch {}
  return game.initial();
}
function saveLocal() { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch {} }
const active = () => state.rounds.at(-1);
const getRound = (id) => state.rounds.find((r) => r.id === Number(id)) || active();
const countryOptions = (select, blank) => select.replaceChildren(...(blank ? [new Option(blank, "")] : []), ...alpha.map((c) => new Option(full(c), c)));
const kindOptions = (select, blank) => select.replaceChildren(...(blank ? [new Option(blank, "")] : []), ...kinds.map((k) => new Option(label(k), k)));
function note(text, error = false) { $("note").textContent = text; $("note").hidden = !text; $("note").classList.toggle("err", error); }
function conn(ok, message) {
  online = ok;
  $("connection").hidden = ok;
  if (!ok) $("system").textContent = message || "Lost contact with the desk.";
}
function net(inv, c, k) { return inv.quantities[c][k] - opening(c, k); }
function progress(inv, c) { return countries[c].needs.map(([k, want]) => ({ k, want, have: net(inv, c, k), done: net(inv, c, k) >= want })); }
function score(inv, c) { return progress(inv, c).filter((g) => g.done).length; }

function identify(value) {
  const raw = String(value || "").trim();
  if (raw.startsWith("https://") || raw.startsWith("http://")) {
    try {
      const u = new URL(raw);
      const card = u.searchParams.get("card");
      if (card) return who.get(clean(card));
    } catch {}
    return;
  }
  return who.get(clean(raw));
}
function readCountry(value) { const c = identify(value); if (!c) throw Error("Choose a country or delegate from the roster."); return c; }
function amount(s) { const n = Number(s); if (!/^\d+$/.test(String(s).trim()) || !Number.isSafeInteger(n) || n < 1) throw Error("Enter a positive whole number of units."); return n; }
function resource(s) { const k = what.get(clean(s)); if (!k) throw Error("Use energy, tech, military, manpower, food, land or goods."); return k; }
function offer(s) {
  const m = String(s).trim().match(/^(.+?)\s+(?:(?:gives|sends|offers|trades)\s+)?(\d+)\s+(.+)$/i);
  if (!m) throw Error("Use a name, amount and resource, like “Meet 2 goods”.");
  return { c: readCountry(m[1]), n: amount(m[2]), k: resource(m[3]) };
}
function item(s) {
  const m = String(s).trim().match(/^(\d+)\s+(.+)$/);
  if (!m) throw Error("Use an amount and resource, like “2 goods”.");
  return { k: resource(m[2]), n: amount(m[1]) };
}
const splitItems = (s) => String(s).split(/\s*(?:\+|,| and )\s*/i).filter(Boolean);
function itemList(s) { return splitItems(s).map(item); }
function side(s, allowEmpty = false) {
  const parts = splitItems(s);
  let first;
  try { first = offer(parts[0]); }
  catch (err) {
    if (!allowEmpty) throw err;
    return { c: readCountry(s), items: [] };
  }
  return { c: first.c, items: [{ k: first.k, n: first.n }, ...parts.slice(1).map(item)] };
}
function typedDeal(s) {
  s = s.trim();
  if (!s) throw Error("Type a deal, or choose Use lists.");
  const toParts = s.split(/\s+to\s+/i);
  if (toParts.length > 2) throw Error("Use one “to” in a gift.");
  if (toParts.length === 2) {
    const a = side(toParts[0]); const right = toParts[1].split(/\s+for\s+/i);
    if (right.length > 2) throw Error("Enter one return deal.");
    return [a, right[1] ? { c: readCountry(right[0]), items: itemList(right[1]) } : side(right[0], true)];
  }
  const pair = s.split(/\s+(?:for|in exchange for)\s+/i);
  if (pair.length !== 2) throw Error("Use “for” for a swap, or “to” for a gift.");
  const from = pair[1].match(/^(.+?)\s+from\s+(.+)$/i);
  return [side(pair[0]), from ? { c: readCountry(from[2]), items: itemList(from[1]) } : side(pair[1])];
}
function guidedDeal() {
  const leg = (i) => ({
    c: readCountry($("c" + i).value),
    items: [...$("items" + i).querySelectorAll(".itemrow")]
      .map((row) => ({ k: row.querySelector(".k").value, n: row.querySelector(".n").value }))
      .filter((x) => x.k)
      .map((x) => ({ k: x.k, n: amount(x.n) })),
  });
  return [leg(0), leg(1)];
}
function summarize(moves) {
  const totals = new Map();
  for (const m of moves) {
    const k = cards[m.id][1], key = [m.from, m.to, k].join(".");
    if (!totals.has(key)) totals.set(key, { from: m.from, to: m.to, k, n: 0 }); totals.get(key).n += m.n;
  }
  return [...totals.values()];
}
const unitText = (k, n) => n + (n === 1 ? " unit of " : " units of ") + label(k).toLowerCase();
const describe = (legs) => legs.map((x) => short(x.from) + " → " + short(x.to) + " · " + unitText(x.k, x.n)).join("   /   ");
const sentenceOf = (legs) => legs.filter((leg) => leg.items.length).map((leg) => short(leg.c) + " gives " + leg.items.map((x) => unitText(x.k, x.n)).join(" + ")).join(" · ");
function currentOffer() { return check(mode === "quick" ? typedDeal($("sentence").value) : guidedDeal(), ledger); }

function preview() {
  const box = $("preview"); box.hidden = true; box.classList.remove("err"); $("record").disabled = true;
  for (let i = 0; i < 2; i++) {
    const c = identify($("c" + i).value);
    const used = [...new Set([...$("items" + i).querySelectorAll(".itemrow")].map((row) => row.querySelector(".k").value).filter(Boolean))];
    $("stock" + i).textContent = c && used.length ? "Available · " + used.map((k) => label(k) + " " + ledger.quantities[c][k]).join(" · ") : "";
  }
  if (active().ended) return;
  try {
    const [a, b] = currentOffer();
    box.textContent = b.items.length || !a.items.length ? sentenceOf([a, b]) : sentenceOf([a]) + " to " + short(b.c);
    box.hidden = false; $("record").disabled = !ready || busy;
  } catch (err) {
    if (/holds only|different countries|positive whole|cannot be traded|at least one/.test(err.message)) { box.textContent = err.message; box.hidden = false; box.classList.add("err"); }
  }
}
function setMode(m, focus = true) {
  mode = m; $("quick").hidden = m !== "quick"; $("guided").hidden = m !== "guided";
  $("quickTab").hidden = m === "quick" || !!active().ended; $("guidedTab").hidden = m === "guided" || !!active().ended;
  $("quickTab").setAttribute("aria-pressed", String(m === "quick")); $("guidedTab").setAttribute("aria-pressed", String(m === "guided"));
  $("entryHint").textContent = m === "quick" ? "Press Enter to record the deal." : "For a gift, remove every resource line on the partner’s side.";
  if (focus) $(m === "quick" ? "sentence" : "c0").focus(); preview();
}
function selectPage(p) {
  page = p; for (const k of ["trade", "needs", "results", "history", "upgrades", "admin"]) $(k).hidden = k !== p;
  for (const b of document.querySelectorAll("[data-page]")) { if (b.dataset.page === p) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); }
  if (p === "admin") { if (!adminDirty) renderAdmin(true); loadLogPreview(); }
}
for (const b of document.querySelectorAll("[data-page]")) b.onclick = () => selectPage(b.dataset.page);
$("quickTab").onclick = () => setMode("quick"); $("guidedTab").onclick = () => setMode("guided");
for (const c of alpha) { const o = el("option"); o.value = full(c); $("roster").append(o); }
function addItem(i, kind = i ? "G" : "E") {
  const row = el("div"); row.className = "itemrow";
  const sel = el("select"); sel.className = "k"; sel.setAttribute("aria-label", "Resource");
  const pick = (k) => ({ G: "Goods", D: "Military" }[k] || label(k));
  sel.replaceChildren(...tradeKinds.map((k) => new Option(pick(k), k)));
  sel.value = tradeKinds.includes(kind) ? kind : i ? "G" : "E";
  const n = el("input"); n.className = "n"; n.type = "number"; n.min = "1"; n.step = "1"; n.value = 1; n.inputMode = "numeric"; n.setAttribute("aria-label", "Units");
  const rm = el("button", "×"); rm.type = "button"; rm.className = "removeitem"; rm.setAttribute("aria-label", "Remove resource"); rm.title = "Remove resource";
  row.append(sel, n, rm); $("items" + i).append(row);
}
for (let i = 0; i < 2; i++) {
  const leg = el("div"); leg.className = "leg";
  leg.innerHTML = '<div class="legstep">Card 0' + (i + 1) + '</div><h3>' + (i ? "Partner gives back" : "Sender gives") + '</h3><div class="field"><label for="c' + i + '">Country or delegate</label><input id="c' + i + '" list="roster" placeholder="Choose a country" autocomplete="off"></div><div class="items" id="items' + i + '"></div><button type="button" class="small additem" data-add="' + i + '">+ Add resource</button><small class="stock" id="stock' + i + '"></small>';
  $("legs").append(leg);
  addItem(i);
  const input = $("c" + i);
  input.onchange = () => { const c = identify(input.value); if (c) { input.value = full(c); if (!i) chooseWallet(c); } };
  input.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); const c = identify(input.value); if (c) { input.value = full(c); if (!i) chooseWallet(c); $("items" + i).querySelector(".n").focus(); preview(); } } };
}
$("legs").addEventListener("click", (e) => {
  const add = e.target.closest("[data-add]"), rm = e.target.closest(".removeitem");
  if (add) { addItem(Number(add.dataset.add)); $("items" + add.dataset.add).lastElementChild.querySelector(".n").focus(); preview(); return; }
  if (rm) { rm.closest(".itemrow").remove(); preview(); }
});
$("dealForm").oninput = () => { note(""); preview(); };
$("dealForm").onchange = () => preview();
function exportFile(blob, name) { const u = URL.createObjectURL(blob), a = el("a"); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 30000); }
function csv(rows, name) { const quote = (v) => '"' + String(v).replace(/"/g, '""') + '"'; exportFile(new Blob(["\ufeff" + rows.map((r) => r.map(quote).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }), name); }
function tbody(id, rows) { $(id).replaceChildren(...rows.map((values) => { const tr = el("tr"); values.forEach((v) => { const cell = el("td"); if (v instanceof Node) cell.append(v); else { cell.textContent = v; if (typeof v === "number" || /^[+-]?\d+$/.test(v)) cell.className = "num"; } tr.append(cell); }); return tr; })); }
function asDate(t) { return new Date(t).toLocaleString(); }

function renderWallet() {
  const c = $("walletChoice").value, r = countries[c]; if (!r) return;
  $("cardCode").textContent = "AX / " + c; $("cardName").textContent = short(c); $("cardDelegate").textContent = r.player;
  $("cardQr").src = (window.badges && window.badges[c]) || "/qr/" + c + ".svg"; $("cardProject").textContent = r.project;
  const goals = progress(ledger, c).map((g) => { const row = el("div"); row.className = "miniGoal"; row.append(el("span", label(g.k)), el("span", g.done ? "Need met" : (g.want - g.have) + " more needed")); return row; });
  $("cardGoals").replaceChildren(...goals);
}
function chooseWallet(c) { $("walletChoice").value = c; renderWallet(); }
function renderNeeds() {
  const c = $("country").value, r = countries[c], wrap = el("div"); wrap.className = "goals";
  for (const g of progress(ledger, c)) { const box = el("div"); box.className = "goal" + (g.done ? " done" : ""); box.append(el("strong", "Gain " + g.want + " " + label(g.k)), el("small", g.done ? "Need met" : (g.want - g.have) + " more needed"), el("small", "Target " + (opening(c, g.k) + g.want) + " · Current " + ledger.quantities[c][g.k])); wrap.append(box); }
  $("goals").replaceChildren(el("h3", r.project), wrap);
  tbody("balanceRows", kinds.map((k) => [label(k), r.facts[k].base, r.facts[k].grant, opening(c, k), ledger.quantities[c][k]]));
  tbody("factRows", kinds.map((k) => { const f = r.facts[k], res = resources[k], a = el("a", f.year + " · " + sources[f.source][0]); a.href = sources[f.source][1]; a.target = "_blank"; a.rel = "noopener"; return [label(k), res.meaning + " · " + (res.unit === "US$" ? "$" + num(Math.round(f.raw)) : num(f.raw) + " " + res.unit), res.one, a]; }));
}
function upgradeLevel(c, engine) {
  let level = upgrades.startLevel ?? 1;
  for (const r of state.rounds) for (const u of r.upgrades || []) if (u.c === c && u.engine === engine) level = Math.max(level, u.level);
  return level;
}
function upgradeCost(engine, level) {
  return Object.entries(upgrades.engines[engine].costs || {}).map(([k, per]) => ({ k, n: per * level }));
}
function renderUpgrades() {
  const c = $("upgradeCountry").value, wrap = el("div"); wrap.className = "engines";
  for (const engine of Object.keys(upgrades.engines)) {
    const spec = upgrades.engines[engine], level = upgradeLevel(c, engine), maxed = level >= upgrades.maxLevel;
    const box = el("div"); box.className = "engine";
    box.append(el("strong", spec.label), el("span", "Level " + level + " of " + upgrades.maxLevel));
    box.append(el("small", "Produces +" + level + " " + label(engine) + " at the start of every new round."));
    if (maxed) box.append(el("small", "Maximum level reached."));
    else {
      const cost = upgradeCost(engine, level), readyToBuy = cost.every((x) => ledger.quantities[c][x.k] >= x.n);
      box.append(el("small", "Next level: " + cost.map((x) => unitText(x.k, x.n)).join(" + ") + (readyToBuy ? "" : " · not enough yet")));
      const btn = el("button", "Upgrade to level " + (level + 1));
      btn.className = "small"; btn.disabled = !ready || busy || !readyToBuy || active().ended;
      btn.onclick = async () => { if (await send("upgrade", { c, engine })) note(short(c) + " upgraded " + spec.label + " to level " + (level + 1) + "."); };
      box.append(btn);
    }
    wrap.append(box);
  }
  $("engines").replaceChildren(wrap);
}
function renderAdmin(force = false) {
  if (!state || page !== "admin" || (adminDirty && !force)) return;
  adminDirty = false;
  const c = $("adminCountry").value; if (!countries[c]) return;
  const inv = inventory(active()), q = clean($("adminFilter").value), all = $("adminAll").checked;
  const rows = [];
  for (const [id, [origin, kind]] of Object.entries(cards)) {
    const now = inv.lots[id]?.[c] || 0;
    if (!all && !now && !q && origin !== c) continue;
    if (q && !clean(id + " " + kind + " " + label(kind) + " " + origin + " " + short(origin) + " " + countries[origin].name).includes(q)) continue;
    const tr = el("tr"); tr.dataset.lot = id; tr.dataset.now = now;
    const input = el("input"); input.className = "lotcount"; input.type = "number"; input.min = "0"; input.step = "1"; input.value = now; input.inputMode = "numeric"; input.setAttribute("aria-label", "Units of " + id + " held by " + short(c));
    const cells = [id, label(kind), short(origin) + " · " + countries[origin].name, now, input];
    for (const value of cells) { const td = el("td"); if (value instanceof Node) td.append(value); else { td.textContent = value; if (typeof value === "number") td.className = "num"; } tr.append(td); }
    rows.push(tr);
  }
  $("adminRows").replaceChildren(...rows);
  const held = Object.keys(cards).filter((id) => (inv.lots[id]?.[c] || 0) > 0).length;
  $("adminSummary").textContent = short(c) + " holds " + held + " printed lots · " + kinds.map((k) => label(k) + " " + inv.quantities[c][k]).join(" · ") + " · " + rows.length + " rows shown.";
  $("adminSave").disabled = true;
  $("adminRows").querySelectorAll("tr").forEach((tr) => tr.classList.remove("changed"));
}
$("adminRows").addEventListener("input", (e) => {
  const input = e.target.closest(".lotcount"); if (!input) return;
  const tr = input.closest("tr");
  tr.classList.toggle("changed", input.value.trim() !== tr.dataset.now);
  adminDirty = true; $("adminSave").disabled = false;
});
$("adminFilter").oninput = () => { adminDirty = false; renderAdmin(true); };
$("adminAll").onchange = () => { adminDirty = false; renderAdmin(true); };
$("adminCountry").onchange = () => { adminDirty = false; renderAdmin(true); };
$("adminSave").onclick = async () => {
  const c = $("adminCountry").value, changes = [];
  for (const tr of $("adminRows").querySelectorAll("tr[data-lot]")) {
    const input = tr.querySelector(".lotcount"), raw = input.value.trim(), n = Number(raw), now = Number(tr.dataset.now);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(n)) { note("Every lot count must be a whole number of zero or more.", true); return; }
    if (n !== now) changes.push({ id: tr.dataset.lot, c, n });
  }
  if (!changes.length) { note("No lot counts changed.", true); return; }
  if (await send("adjust", { changes })) {
    adminDirty = false; note("Saved " + changes.length + " lot " + (changes.length === 1 ? "change" : "changes") + " for " + short(c) + ".");
    renderAdmin(true); loadLogPreview();
  }
};
function logLine(entry) {
  const detail = entry.detail && Object.keys(entry.detail).length ? " · " + JSON.stringify(entry.detail) : "";
  return entry.time + " · " + entry.action + (entry.round ? " · round " + entry.round : "") + detail;
}
async function loadLogPreview() {
  if (SINGLE || !serverMode) { $("logPreview").textContent = "The action log is stored by the Worker. Open the hosted desk to read it."; return; }
  try {
    const res = await api("/api/log");
    const data = await res.json(), log = data.log || [];
    $("logPreview").textContent = log.length ? log.slice(-12).reverse().map(logLine).join("\n") : "No actions recorded yet.";
  } catch { $("logPreview").textContent = "The action log is unavailable."; }
}
$("logCsv").onclick = async () => {
  if (SINGLE) { note("The action log is only available on the hosted desk.", true); return; }
  try {
    const res = await api("/api/log"), data = await res.json();
    const rows = [["UTC time", "Action", "Round", "Event time", "Detail"]];
    for (const e of data.log || []) rows.push([e.time, e.action, e.round || "", e.eventTime || "", e.detail ? JSON.stringify(e.detail) : ""]);
    csv(rows, "assembly-exchange-log.csv");
  } catch { note("Could not download the action log.", true); }
};
$("passwordForm").onsubmit = async (e) => {
  e.preventDefault();
  const noteBox = $("passwordNote"), current = $("currentPassword").value, next = $("nextPassword").value, confirm = $("confirmPassword").value;
  if (next !== confirm) { noteBox.textContent = "The new passwords do not match."; noteBox.hidden = false; return; }
  try {
    const res = await api("/api/password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ current, next }) });
    const data = await res.json();
    if (!res.ok) throw Error(data.error || "Could not change the password.");
    setToken(data.token); $("passwordForm").reset(); noteBox.textContent = "Password changed. Every other open desk will ask for the new password."; noteBox.hidden = false;
    loadLogPreview();
  } catch (err) { noteBox.textContent = err.message; noteBox.hidden = false; }
};
$("logout").onclick = async () => {
  if (!serverMode) return;
  try { await api("/api/logout", { method: "POST" }); } catch {}
  setToken(""); location.reload();
};

function renderResults() {
  const r = getRound($("resultRound").value), inv = inventory(r);
  const order = [...alpha].sort((a, b) => score(inv, b) - score(inv, a));
  const all = order.filter((c) => score(inv, c) === 2).length, total = order.reduce((v, c) => v + score(inv, c), 0);
  $("resultTitle").textContent = r.ended ? "Final results" : "Live results";
  $("scoreSummary").textContent = all + " of " + codes.length + " projects complete · " + total + " of " + (codes.length * 2) + " needs met.";
  $("debrief").hidden = !r.ended;
  const archived = r.id !== active().id;
  $("resume").hidden = $("newRound").hidden = archived || !r.ended;
  tbody("scores", order.map((c) => [full(c), countries[c].project, progress(inv, c).map((g) => label(g.k) + " · " + (g.done ? "met" : (g.want - g.have) + " more")).join(" / "), score(inv, c) + " / 2"]));
}
function traceReport(round, ids, box) {
  box.replaceChildren(); const wanted = new Set(ids);
  if (!wanted.size) { box.append(el("p", "This country started with zero units of this resource.")); return; }
  const inv = inventory(round), held = {}; for (const id of wanted) for (const [c, n] of Object.entries(inv.lots[id])) if (n) held[c] = (held[c] || 0) + n;
  box.append(el("p", "Current holders · " + Object.entries(held).map(([c, n]) => short(c) + " " + n).join(", ")));
  const list = el("ul"); for (const t of round.trades) { if (t.voided) continue; const lines = t.moves.filter((m) => wanted.has(m.id)); if (lines.length) list.append(el("li", "Trade " + t.id + " · " + describe(summarize(lines)))); }
  if (list.children.length) box.append(list); else box.append(el("small", "No transfers for these units in this round."));
}
function traceOld(r) {
  const box = $("oldReport"); box.replaceChildren(); if (!activeSerial) return;
  if (Object.hasOwn(cards, activeSerial)) traceReport(r, [activeSerial], box);
  else box.append(el("p", "No matching resource lot in this deck."));
}
function renderHistory() {
  const r = getRound($("historyRound").value), filter = $("filter").value;
  const list = el("ul"), all = r.trades.filter((t) => !filter || t.moves.some((m) => m.from === filter || m.to === filter));
  const bought = (r.upgrades || []).filter((u) => !filter || u.c === filter);
  const entry = (text, kind, id, reverted) => {
    const li = el("li", text);
    if (!reverted) {
      const btn = el("button", "Revert"); btn.type = "button"; btn.className = "textbtn revert";
      btn.onclick = async () => {
        if (await send("undo", { kind, id, round: r.id })) note((kind === "upgrade" ? "Upgrade " : "Trade ") + id + " reverted. Balances and project progress are restored.");
      };
      li.append(" ", btn);
    }
    return li;
  };
  const events = [
    ...all.map((t) => ({ time: t.time, text: "Trade " + t.id + (t.voided ? " · Reverted" : "") + " · " + describe(summarize(t.moves)) + " · " + asDate(t.time), kind: "trade", id: t.id, reverted: !!t.voided })),
    ...bought.map((u) => ({ time: u.time, text: "Upgrade " + u.id + (u.voided ? " · Reverted" : "") + " · " + short(u.c) + " · " + (upgrades.engines[u.engine]?.label || u.engine) + " → level " + u.level + " · " + u.costs.map((x) => unitText(x.k, x.n)).join(" + ") + " · " + asDate(u.time), kind: "upgrade", id: u.id, reverted: !!u.voided })),
  ].sort((a, b) => String(b.time).localeCompare(String(a.time)));
  for (const e of events) list.append(entry(e.text, e.kind, e.id, e.reverted));
  $("logRows").replaceChildren(list.children.length ? list : el("p", "No trades recorded for this selection."));
  const c = $("origin").value, k = $("kind").value;
  traceReport(r, Object.keys(cards).filter((id) => cards[id][0] === c && cards[id][1] === k), $("traceRows")); traceOld(r);
}
const lastValid = (r) => r.trades.filter((t) => !t.voided).at(-1);
function roundPicker(id, force) {
  const s = $(id), prior = s.value; s.replaceChildren(...[...state.rounds].reverse().map((r) => new Option("Round " + r.id + (r.ended ? " · closed" : " · open"), r.id))); s.value = force || !prior ? active().id : prior;
}

function render(forceRound = false) {
  if (!state) return;
  const r = active(); ledger = inventory(r);
  $("roundInfo").textContent = "Round " + String(r.id).padStart(2, "0") + " · " + (r.ended ? "Closed" : "Trading open");
  $("roundInfo").parentElement.classList.toggle("closed", !!r.ended);
  $("finish").textContent = r.ended ? "View final results" : "End round"; $("finish").disabled = !ready || busy;
  $("dealForm").hidden = !!r.ended; $("closedMessage").hidden = !r.ended;
  $("quickTab").hidden = !!r.ended || mode === "quick"; $("guidedTab").hidden = !!r.ended || mode === "guided";
  const t = lastValid(r); $("lastArea").hidden = !t; $("undo").hidden = !!r.ended; $("undo").disabled = !ready || busy;
  if (t) $("last").textContent = describe(summarize(t.moves));
  roundPicker("resultRound", forceRound); roundPicker("historyRound", forceRound);
  renderWallet(); renderNeeds(); renderResults(); renderHistory(); renderUpgrades(); renderAdmin(); preview();
  $("newRound").disabled = $("resume").disabled = !ready || busy;
}
for (const id of ["country", "filter", "origin"]) countryOptions($(id), id === "filter" ? "All countries" : null);
$("walletChoice").replaceChildren(...alpha.map((c) => new Option(short(c), c)));
$("upgradeCountry").replaceChildren(...alpha.map((c) => new Option(full(c), c)));
$("adminCountry").replaceChildren(...alpha.map((c) => new Option(full(c), c)));
$("walletChoice").value = $("country").value = $("upgradeCountry").value = $("adminCountry").value = "FSM"; $("origin").value = "CHN"; kindOptions($("kind")); $("kind").value = "G";
$("walletChoice").onchange = renderWallet; $("country").onchange = renderNeeds; $("upgradeCountry").onchange = renderUpgrades;
$("viewWallet").onclick = () => { $("country").value = $("walletChoice").value; renderNeeds(); selectPage("needs"); };
$("resultRound").onchange = renderResults;
for (const id of ["filter", "origin", "kind", "historyRound"]) $(id).onchange = renderHistory;
$("traceOld").onclick = () => { activeSerial = $("serial").value.trim().toUpperCase(); traceOld(getRound($("historyRound").value)); };
$("startCsv").onclick = () => {
  const rows = [["Country", "Delegate", "Resource", "Base units", "Game bonus", "Opening units", "Real-world value", "Measure", "Unit", "Year", "Value per game unit", "Source", "Project", "Goal gain"]];
  for (const c of codes) for (const k of kinds) {
    const co = countries[c], f = co.facts[k], r = resources[k];
    rows.push([co.name, co.player, r.label, f.base, f.grant, f.units, f.raw, r.meaning, r.unit, f.year || "", r.scale, sources[f.source][1], co.project, co.needs.find((x) => x[0] === k)?.[1] || 0]);
  }
  csv(rows, "Delegation-opening-balances.csv");
};
$("scoreCsv").onclick = () => { const r = getRound($("resultRound").value), inv = inventory(r), rows = [["Round", "Status", "Country", "Student", "Project", "Resource goal", "Gain needed", "Current gain", "Goal met", "Total points"]];
  for (const c of codes) for (const g of progress(inv, c)) rows.push([r.id, r.ended ? "Closed" : "Open", countries[c].name, countries[c].player, countries[c].project, label(g.k), g.want, g.have, g.done, score(inv, c)]);
  csv(rows, "Round-" + r.id + "-results.csv"); };
$("resetDesk").onclick = async () => {
  if (!confirm("Reset the whole desk? Every round, trade and upgrade will be erased and Round 01 will start over.")) return;
  if (await send("reset")) { resetAmounts(); setMode("guided", false); selectPage("trade"); note("Desk reset. Round 01 is open."); }
};
$("tradeCsv").onclick = () => { const r = getRound($("historyRound").value), rows = [["Trade", "UTC time", "Status", "From", "To", "Resource", "Units", "Origin", "Earlier serial"]]; for (const t of r.trades) for (const m of t.moves) rows.push([t.id, t.time, t.voided ? "Undone" : "Recorded", short(m.from), short(m.to), label(cards[m.id][1]), m.n, short(cards[m.id][0]), m.id]); csv(rows, "Round-" + r.id + "-trades.csv"); };

async function send(type, extra = {}) {
  if (busy) return false;
  busy = true; render();
  if (!serverMode) {
    try {
      if (type === "reset") { state = game.initial(); saveLocal(); ready = true; return true; }
      const event = game.decide(state, { type, round: extra.round ?? active().id, ...extra }, new Date().toISOString());
      game.apply(state, event); saveLocal();
      ready = true; return true;
    } catch (err) { note(err.message, true); return false; }
    finally { busy = false; render(); }
  }
  try {
    const body = JSON.stringify({ type, round: extra.round ?? active().id, ...extra });
    const post = () => api("/api/command", { method: "POST", headers: { "content-type": "application/json" }, body });
    let res;
    try { res = await post(); }
    catch (err) {
      if (!err.unauth) throw err;
      await requireLogin("The desk session expired. Enter the password again.");
      res = await post();
    }
    const data = await res.json();
    state = data.state ?? state;
    conn(true);
    if (!res.ok) { note(data.error, true); return false; }
    return true;
  } catch {
    conn(false, "Could not reach the desk. Your change was not recorded.");
    return false;
  } finally { busy = false; render(); }
}
function resetAmounts() {
  $("sentence").value = "";
  for (let i = 0; i < 2; i++) { $("c" + i).value = ""; $("items" + i).replaceChildren(); addItem(i); }
  preview();
}
$("dealForm").onsubmit = async (e) => {
  e.preventDefault(); if (!ready || busy || active().ended) return;
  let offers; try { offers = currentOffer(); } catch (err) { note(err.message, true); return; }
  if (await send("trade", { offers })) {
    resetAmounts(); note("Trade recorded. " + describe(summarize(lastValid(active()).moves)) + ".");
    $(mode === "quick" ? "sentence" : "c0").focus({ preventScroll: true });
  }
};
$("undo").onclick = async () => { const t = lastValid(active()); if (t && await send("undo", { id: t.id })) note("Trade " + t.id + " undone. Its balances and project progress have been restored."); };
$("finish").onclick = async () => {
  if (!active().ended && !(await send("end"))) return;
  note(""); $("resultRound").value = active().id; renderResults(); selectPage("results");
};
$("resume").onclick = async () => { if (await send("resume")) { selectPage("trade"); note("Round " + active().id + " is open again."); } };
$("newRound").onclick = async () => { if (await send("new")) { resetAmounts(); setMode("guided", false); selectPage("trade"); note("Round " + active().id + " is open. Earlier rounds are available in Results and History."); } };
let stream, frame, generation = 0, scanLeg = 0;
function stopCamera() {
  generation++; if (frame) cancelAnimationFrame(frame); stream?.getTracks().forEach((t) => t.stop()); stream = null;
  $("vid").srcObject = null; $("cameraView").hidden = true;
}
$("cam").onclose = stopCamera; $("closeCam").onclick = () => $("cam").close(); window.addEventListener("pagehide", stopCamera);
function scanPrompt() {
  $("camTitle").textContent = scanLeg ? "Scan partner’s card" : "Scan sender’s card";
  $("camNote").textContent = scanLeg ? short(readCountry($("c0").value)) + " selected. Now scan a different delegation." : "Scan the delegation that is sending the first item.";
}
function acceptScan(raw) {
  const c = identify(raw);
  if (!c) { $("camNote").textContent = "Unrecognized card. Scan a class card or type its printed code."; return false; }
  if (scanLeg === 1 && c === identify($("c0").value)) { $("camNote").textContent = short(c) + " is the sender. Scan the partner’s card."; return false; }
  $("c" + scanLeg).value = full(c); $("scanInput").value = "";
  if (scanLeg === 0) { chooseWallet(c); scanLeg = 1; scanPrompt(); preview(); $("scanInput").focus(); return false; }
  $("cam").close(); preview(); const amount = $("items0").querySelector(".n"); amount.focus(); amount.select(); return true;
}
$("scanForm").onsubmit = (e) => { e.preventDefault(); const raw = $("scanInput").value; $("scanInput").value = ""; acceptScan(raw); };
async function openCamera() {
  if (active().ended) return;
  setMode("guided", false); stopCamera(); const gen = generation, dialog = $("cam"), v = $("vid");
  scanLeg = identify($("c0").value) && !identify($("c1").value) ? 1 : 0;
  if (scanLeg === 0) { $("c0").value = ""; $("c1").value = ""; preview(); }
  $("scanInput").value = ""; dialog.showModal(); scanPrompt(); $("scanInput").focus();
  $("cameraStatus").textContent = "Allow the camera to scan QR codes, or scan the stripes with a USB reader.";
  try {
    const incoming = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } } });
    if (gen !== generation || !dialog.open) { incoming.getTracks().forEach((t) => t.stop()); return; }
    stream = incoming; v.srcObject = stream; await v.play(); if (gen !== generation || !dialog.open) return;
    if (typeof window.jsQR !== "function") throw Error("Decoder unavailable");
    $("cameraView").hidden = false; $("cameraStatus").textContent = "Keep the square QR code inside the camera view.";
    const canvas = el("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true }); let last = 0;
    function inspect(at) {
      if (gen !== generation || !dialog.open) return;
      if (v.readyState >= 2 && at - last >= 130 && v.videoWidth > 0 && v.videoHeight > 0) {
        last = at; canvas.width = Math.min(900, v.videoWidth); canvas.height = Math.round(canvas.width * v.videoHeight / v.videoWidth);
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height); const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const hit = window.jsQR(pixels.data, pixels.width, pixels.height, { inversionAttempts: "dontInvert" });
        if (hit && acceptScan(hit.data)) return;
      }
      frame = requestAnimationFrame(inspect);
    }
    frame = requestAnimationFrame(inspect);
  } catch { if (gen === generation && dialog.open) { stopCamera(); $("cameraStatus").textContent = "Camera unavailable. Use a USB reader or type the code beneath the stripes."; } }
}
$("scanPair").onclick = openCamera;

// USB barcode scanners act as keyboards: a fast code plus Enter should count from anywhere.
let scanKeys = "", scanStarted = 0;
function scanCard(raw) {
  const c = identify(String(raw || "").trim());
  if (!c) return false;
  if (active().ended) { note("This round has ended. Reopen trading before scanning cards.", true); return true; }
  setMode("guided", false); selectPage("trade");
  const sender = identify($("c0").value), partner = identify($("c1").value);
  if (!sender || partner) { $("c0").value = full(c); $("c1").value = ""; chooseWallet(c); note(short(c) + " scanned as sender. Scan the partner’s card."); }
  else if (sender === c) note(short(c) + " is already the sender. Scan a different card.", true);
  else { $("c1").value = full(c); note(short(c) + " scanned as partner. Add the resources and record the trade."); }
  preview(); return true;
}
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const typing = e.target.closest?.("input, textarea, select, [contenteditable], dialog[open]");
  if (typing || document.activeElement?.closest?.("dialog[open]")) return;
  if (e.key === "Enter") {
    const raw = scanKeys, quick = Date.now() - scanStarted < 900;
    scanKeys = "";
    if (quick && raw.length >= 5 && scanCard(raw)) e.preventDefault();
    return;
  }
  if (e.key.length !== 1) return;
  if (!scanKeys) scanStarted = Date.now();
  scanKeys += e.key;
  if (scanKeys.length > 200) scanKeys = scanKeys.slice(-200);
});

// Server sync: poll while visible so every device converges on the shared desk.
async function getState(signal) {
  try {
    const res = await api("/api/state", { signal });
    if (!res.ok) throw Error("Desk unavailable.");
    return await res.json();
  } catch (err) {
    if (!err.unauth) throw err;
    await requireLogin("Enter the desk password to open the shared desk.");
    const res = await api("/api/state");
    if (!res.ok) throw Error("Desk unavailable.");
    return res.json();
  }
}
async function refresh() {
  if (!serverMode) return;
  try {
    const s = await getState();
    if (!state || JSON.stringify(s) !== JSON.stringify(state)) { state = s; render(true); }
    conn(true);
  } catch { conn(false); }
}
setInterval(() => { if (serverMode && document.visibilityState === "visible" && !busy) refresh(); }, 4000);
window.addEventListener("focus", () => { if (serverMode && !busy) refresh(); });
document.addEventListener("visibilitychange", () => { if (serverMode && document.visibilityState === "visible" && !busy) refresh(); });
$("retry").onclick = refresh;

const arriving = identify(new URLSearchParams(location.search).get("card") || "");
if (!window.__OFFLINE__) {
  try {
    if (!token) await requireLogin("Enter the desk password to open the shared desk.");
    const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 3000);
    try { state = await getState(ctrl.signal); serverMode = true; }
    finally { clearTimeout(timer); }
  } catch { state = loadLocal(); }
} else {
  state = loadLocal();
}
if (SINGLE) {
  $("logout").hidden = true;
  $("passwordForm").closest(".panel").hidden = true;
  $("logCsv").closest(".panel").hidden = true;
}
if (arriving && state) { $("c0").value = full(arriving); chooseWallet(arriving); note(short(arriving) + " selected as sender. Scan or choose the partner to enter a trade."); }
selectPage("trade"); setMode("guided", false); render(true);
