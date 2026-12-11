// SUN Delegation Planner. Each student's own page. Main path (Dec 11): the student types the Dais code, and the
// live link brings every turn and takes the plan straight to the dais. Backup, with no network needed: the turn code
// (JSON) pasted from Teams, and the plan sent as codes in the class Microsoft Form (pre-filled, one click).
const { LABEL, ENGINES, TRADABLE, ALL, median, maintDraw, DEFAULT_SETTINGS: SET } = SunEngine;
const C = SunCodes;
const $ = (id) => document.getElementById(id);
function el(tag, props = {}, ...kids) { const e = Object.assign(document.createElement(tag), props); e.append(...kids.flat().filter((k) => k != null && k !== false)); return e; }
const chip = (k, text) => el("span", { className: "rc r-" + k, textContent: text || LABEL[k] });
const n = (v) => { const x = Math.floor(Number(v)); return Number.isFinite(x) && x > 0 ? x : 0; };
const words = (o) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => v + " " + LABEL[k]).join(", ") || "nothing";
const fmt = (o) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => k + v).join(",");
const PH = [["NEWS", "News & income"], ["TRADE", "Trading"], ["SPEND", "Spending"]];
const PHASE_NAME = { SETUP: "Before the game", NEWS: "News & income", TRADE: "Trading", MAINT: "Maintenance", SPEND: "Spending", OVER: "Game over" };
const KIND_PHASE = { TRD: "TRADE", UPG: "SPEND", DIR: "SPEND", OFR: "SPEND" };
const KIND_NAME = { TRD: "Trade", UPG: "Upgrade", DIR: "Directive", OFR: "Offering" };

// ---------- saved state ----------
const store = sunStore("localStorage");
const KEY = "sun-planner-v3";
// Older Planners saved under "sun-planner-v2" ({ period, mine, board, country }): read that once if there's no v3 yet.
let st; try { const raw = store.getItem(KEY) ?? store.getItem("sun-planner-v2"); st = raw ? C.readPlannerFile(raw) : {}; } catch { st = {}; }
function settle() {
  st.period ??= "P2"; st.country ??= ""; st.board ??= null; st.plan ??= []; st.pins ??= {}; st.mine ??= null; st.treqs ??= [];
  if (st.board) for (const k of ["applied", "open", "rejected"]) st.board[k] = new Set(st.board[k] || []);
}
settle();
const saved = () => { const b = st.board; return { ...st, board: b && { ...b, applied: [...b.applied], open: [...b.open], rejected: [...b.rejected] } }; };
function save() { store.setItem(KEY, JSON.stringify(saved())); }
// This laptop's device ID: made once and kept apart from the plan (a loaded planner file doesn't change it).
// Every live message carries it, so the dais can show which laptop sent what, and lock a country to its laptop.
const DEV = (() => { const k = "sun-planner-device", had = store.getItem(k); if (had && /^[0-9a-f]{4}$/.test(had)) return had;
  const d = Array.from(crypto.getRandomValues(new Uint8Array(2)), (b) => b.toString(16).padStart(2, "0")).join(""); store.setItem(k, d); return d; })();
const netSend = (m) => SunNet.send({ ...m, dev: DEV });

const cfg = () => DEFAULTS[st.period];
const roster = () => Object.keys(cfg().countries).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
const nameOf = (c) => DEFAULTS[st.period]?.countries[c]?.name || c;
const playerOf = (c) => DEFAULTS[st.period]?.countries[c]?.player || "";
const board = () => (st.board && st.board.period === st.period ? st.board : null);
const turn = () => board()?.turn || 0;
const phase = () => board()?.phase || null;
const settings = SET;

// One country's numbers: from the turn code, or the built-in starting numbers before the first code.
function countryNow(c) {
  if (c === st.country && st.mine) { const base = countryNow2(c); return base && { ...base, hold: { ...st.mine.hold }, lvl: { ...st.mine.lvl } }; }
  return countryNow2(c);
}
function countryNow2(c) {
  const b = board()?.countries[c];
  if (b) return { hold: { ...b.hold }, lvl: { ...b.lvl }, crisis: b.crisis, pop: b.pop ?? popStart(c) };
  const x = cfg().countries[c]; if (!x) return null;
  const hold = {}; for (const k of ALL) hold[k] = Math.max(0, Math.floor(x.facts[k]?.units || 0));
  const lvl = {}; for (const k of Object.keys(ENGINES)) lvl[k] = Math.max(1, Math.floor(x.engineLevels?.[k] || 1));
  return { hold, lvl, crisis: 0, pop: popStart(c) };
}
function popStart(c) { const f = cfg().countries[c]?.facts; return f?.P?.units != null ? Math.floor(f.P.units) : Math.floor(f?.W?.units || 0); }

// ---------- plan status ----------
function status(it) {
  const b = board();
  if (b && b.turn === it.turn) {
    if (b.open.has(it.id)) return "partner";
    if (b.applied.has(it.id)) return "done";
    if (b.rejected.has(it.id)) return "bad";
  }
  return it.sent ? "sent" : "new";
}
const pending = (it) => ["new", "sent", "partner"].includes(status(it));
const thisTurn = () => st.plan.filter((it) => it.turn === turn() && it.c === st.country && it.period === st.period);

// Resources after the plan: trades, then maintenance (if it hasn't happened yet), then spending.
function project() {
  const me = countryNow(st.country); if (!me) return null;
  const h = { ...me.hold }, l = { ...me.lvl };
  const items = thisTurn().filter(pending);
  for (const it of items.filter((x) => x.kind === "TRD")) { for (const [k, v] of Object.entries(it.d.give)) h[k] -= v; for (const [k, v] of Object.entries(it.d.get)) h[k] += v; }
  const afterTrades = { ...h };
  let maint = null;
  const ph = phase();
  if (ph !== "SPEND" && ph !== "OVER") {
    const upPop = SunEngine.upkeepScale(me.pop || 0, board()?.upk);
    const owed = median(l) * upPop;
    const r = maintDraw(owed, Math.max(0, h.F), Math.max(0, h.G));
    maint = { owed, pay: r.pay, ok: r.ok, pop: me.pop, upPop, med: median(l) };
    h.F -= r.pay.F; h.G -= r.pay.G;
    // Same as the dais: running out puts the country in crisis, which halves its tokens once (not Manpower or Land use).
    if (!r.ok && !me.crisis) for (const k of ALL) if (settings.crisisHalvesWL || (k !== "W" && k !== "L")) h[k] = Math.floor(h[k] / 2);
  }
  const afterMaint = { ...h };
  const raised = {};
  for (const it of items.filter((x) => x.kind !== "TRD")) {
    for (const [k, v] of Object.entries(it.d.give || it.d.pay || {})) h[k] -= v;
    for (const [k, v] of Object.entries(it.d.back || {})) h[k] += v; // lowering an engine: about 75% back
    if (it.kind === "UPG") { l[it.d.eng] = it.d.to; raised[it.d.eng] = (raised[it.d.eng] || 0) + it.d.to - it.d.from; }
  }
  return { now: me, h, l, afterTrades, afterMaint, maint, items };
}
const raisedThisTurn = () => thisTurn().filter((it) => it.kind === "UPG" && status(it) !== "bad").reduce((t, it) => t + Math.max(0, it.d.to - it.d.from), 0);

// ---------- turn code in ----------
function loadCode(text, opts = {}) {
  let b;
  try { b = C.parseState(text); }
  catch (e) { if (!opts.live) { $("pasteArea").hidden = false; $("codeErr").replaceChildren(el("div", { className: "msg bad", textContent: e.message })); toast(e.message, true); } return false; }
  if (b.period && b.period !== st.period && DEFAULTS[b.period]) { st.period = b.period; if (!cfg().countries[st.country]) st.country = ""; }
  const prev = board();
  const wasCrisis = prev?.countries[st.country]?.crisis;
  // Actions from earlier turns can't be applied any more: drop them, and say if any never went through.
  const old = st.plan.filter((it) => it.turn < b.turn);
  const lost = old.filter((it) => !(prev && prev.turn === it.turn && prev.applied.has(it.id) && !prev.open.has(it.id)));
  st.plan = st.plan.filter((it) => it.turn >= b.turn);
  st.treqs = st.treqs.filter((r) => r.period === st.period && r.turn >= b.turn); // requests from earlier turns can't be traded any more
  const changed = !prev || prev.turn !== b.turn || prev.phase !== b.phase;
  if (changed || !opts.live) st.mine = null; // the dais's numbers replace "my own records" changes
  if (b.map) st.map = b.map;
  st.board = b; st.loadedAt = new Date().toISOString(); save();
  // A pasted code says which dais (and room) it came from: lock on to that one. A live one came from the dais we're on.
  if (!opts.live && b.dais && b.dais !== st.daisId) { st.daisId = b.dais; st.daisInfo = { id: b.dais, period: b.period, room: b.room || st.room }; liveState.other = null; save(); }
  if (b.room && b.room !== st.room) { st.room = b.room; if (!b.dais) st.daisId = null; save(); liveStart(); }
  $("codeIn").value = ""; $("codeErr").replaceChildren(); $("pasteArea").hidden = true;
  renderAll();
  const mine = b.countries[st.country];
  if (opts.live && !changed) { if (mine?.crisis && !wasCrisis) crisisPopup(mine.crisis); return true; }
  toast((opts.live ? "Live: " : "") + "Turn " + b.turn + " · " + (PHASE_NAME[b.phase] || b.phase) + " loaded ✓" + (lost.length ? " · " + lost.length + " action(s) from turn " + lost[0].turn + " were not applied" : ""));
  if (mine?.crisis && !wasCrisis) crisisPopup(mine.crisis);
  return true;
}
document.addEventListener("paste", (e) => {
  const t = e.target; const text = e.clipboardData?.getData("text") || "";
  if (!C.hasState(text)) return; // ordinary pasting into the directive box etc.
  e.preventDefault(); loadCode(text);
});
$("codeIn").addEventListener("input", () => { if (C.hasState($("codeIn").value)) loadCode($("codeIn").value); });
const pasteFromTeams = async () => {
  try { const t = await navigator.clipboard.readText(); if (t && C.hasState(t)) { loadCode(t); return; } } catch {}
  $("pasteArea").hidden = false; $("codeIn").focus();
};

// ---------- top + now box ----------
function renderTop() {
  const b = board(), ph = phase();
  const idx = PH.findIndex(([p]) => p === (ph === "MAINT" ? "SPEND" : ph));
  $("steps").replaceChildren(...PH.map(([p, label], i) => el("li", { className: i === idx ? "on" : i < idx || ph === "OVER" ? "done" : "", textContent: label })));
  $("turnTop").textContent = b ? "Turn " + b.turn + " of " + settings.turns + " · " + st.period : st.period;
  const g = b ? b.ghg : null, lim = settings.ghgLimit;
  $("ghgNum").textContent = g == null ? "–" : g; $("ghgMax").textContent = "/ " + lim;
  $("ghgMeter").firstElementChild.style.width = g == null ? "0" : Math.min(100, 100 * g / lim) + "%"; $("ghgMeter").classList.toggle("hot", g >= 0.8 * lim);
  const box = $("nowBox"), txt = $("nowText");
  const plan = thisTurn(), unsent = plan.filter((it) => status(it) === "new").length;
  let head, body, cls = "";
  const teams = "If your teacher says the live link isn't working, copy the code they post in Teams and press Ctrl+V anywhere here.";
  if (!st.room && !b) { head = "Type the Dais code to connect."; body = "It's on the board. " + teams; cls = "need"; }
  else if (!st.country) { head = "Pick your country to start."; body = "Press Pick, then click your own country."; cls = "need"; }
  else if (!b) { head = liveUp() ? "Connected. Waiting for the dais…" : "Connecting to dais " + roomFmt(st.room) + "…"; body = "Your numbers arrive by themselves. Until then you see your starting numbers. " + teams; cls = "need"; }
  else if (ph === "OVER") { head = "The game is over."; body = "Thanks for playing. Your final numbers are below."; cls = "over"; }
  else if (ph === "SETUP") { head = "The game hasn't started yet."; body = "Look around. Your numbers update by themselves when the dais starts turn 1."; }
  else if (ph === "NEWS") { head = "News and income."; body = "Listen to the news. Your income is in. You can already plan trades and spending; send them when Trading opens."; }
  else if (ph === "TRADE") { head = "Trading is open."; body = "Agree trades, add each one to your plan, and press Send to the dais before the cutoff. You can add upgrades and a directive now too: the dais applies them in Spending, after maintenance."; }
  else { head = "Spending."; body = "Maintenance has been taken. Add upgrades, a directive or an offering, then press Send to the dais."; }
  if (b && unsent && ph !== "OVER") { body += " You have " + unsent + " action(s) not sent yet."; cls = "need"; }
  box.className = "nowbox " + cls;
  txt.replaceChildren(el("b", { className: "big", textContent: head }), el("span", { textContent: body }));
  const at = new Date(st.loadedAt || Date.now()).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  $("codeInfo").replaceChildren(...(b ? [el("div", { textContent: "Numbers from the dais, " + at }), el("div", { textContent: liveUp() ? "Live: new numbers come by themselves." : "Code from Teams? Press Ctrl+V anywhere." })] : [el("div", { textContent: st.room ? "Dais code " + roomFmt(st.room) : "Not connected yet" })]));
  const needRoom = !st.room && !b;
  $("pasteBtn").textContent = needRoom ? "Enter Dais code" : "Paste from Teams";
  $("pasteBtn").className = needRoom || (!b && !liveUp()) ? "btn primary" : "btn";
  $("pasteBtn").onclick = needRoom ? openPick : pasteFromTeams;
}

function renderMe() {
  const c = st.country;
  if (!c) { $("me").replaceChildren(el("div", { className: "name", textContent: "No country yet" }), el("button", { className: "btn small", textContent: "Pick", onclick: openPick })); return; }
  const x = countryNow(c);
  $("me").replaceChildren(C.flagEl(c), el("div", { className: "grow" }, el("div", { className: "name", textContent: nameOf(c) }), el("div", { className: "sub", textContent: "Delegate " + playerOf(c) + " · " + (st.period === "P2" ? "Period 2" : st.period === "P3" ? "Period 3" : st.period) }),
    x?.crisis ? el("span", { className: "tag bad", textContent: "In crisis through turn " + x.crisis }) : null), el("button", { className: "btn small", textContent: "Change", onclick: openPick }));
  if (board()?.pins) {
    const k = st.period + ":" + c, has = !!st.pins[k];
    const inp = el("input", { type: "password", inputMode: "numeric", maxLength: 8, placeholder: "PIN", style: "width:80px;padding:4px 6px;border:1px solid var(--line);border-radius:6px" });
    $("me").append(el("div", { style: "flex-basis:100%;margin-top:8px" }, has ? el("span", { className: "hint" }, "Delegation PIN saved ✓ ", el("button", { className: "btn link", type: "button", textContent: "change", onclick: () => { delete st.pins[k]; save(); renderMe(); } }))
      : el("div", { className: "msg warn" }, el("b", { textContent: "Enter your delegation PIN" }), " (from the dais, on paper). Without it the dais won't accept your plan. ", inp, " ", el("button", { className: "btn small primary", type: "button", textContent: "Save", onclick: () => { const v = inp.value.trim(); if (!/^\d{4,8}$/.test(v)) { toast("A PIN is 4 digits.", true); return; } st.pins[k] = v; save(); renderMe(); } }))));
  }
}

// ---------- holdings ----------
function renderHold() {
  const p = project(); const tb = $("holdRows"); tb.replaceChildren();
  if (!p) { $("maintBox").replaceChildren(); return; }
  const hasPlan = p.items.length || p.maint;
  $("afterHead").textContent = p.maint ? "After plan + upkeep" : "After plan";
  for (const k of ALL) {
    const now = p.now.hold[k], after = p.h[k], d = after - now;
    const nowCell = st.mine ? el("td", { className: "n" }, el("input", { type: "number", min: "0", value: now, oninput: (e) => { st.mine.hold[k] = n(e.target.value); save(); renderHoldSoon(); }, onchange: () => renderHold() })) : el("td", { className: "n num", textContent: now });
    tb.append(el("tr", {}, el("td", {}, chip(k)), nowCell,
      el("td", { className: "n num after " + (d > 0 ? "up" : d < 0 ? "down" : ""), textContent: after + (d ? (d > 0 ? " ▲" : " ▼") : "") }),
      el("td", { className: "lv" }, ENGINES[k] ? (st.mine ? el("input", { type: "number", min: "1", max: String(settings.maxLevel), value: st.mine.lvl[k], title: "Engine level", oninput: (e) => { st.mine.lvl[k] = Math.min(settings.maxLevel, n(e.target.value) || 1); save(); renderHoldSoon(); }, onchange: () => renderHold() }) : p.l[k] !== p.now.lvl[k] ? "Lv " + p.now.lvl[k] + " → " + p.l[k] : "Lv " + p.now.lvl[k]) : "refills")));
  }
  $("holdNote").textContent = st.mine ? "my own changes" : board() ? "turn " + turn() : "starting numbers";
  $("editMine").checked = !!st.mine; $("editMine").disabled = !st.country; $("editHint").hidden = !st.mine;
  const m = p.maint, box = $("maintBox");
  if (!m) { box.replaceChildren(...(phase() === "SPEND" ? [el("div", { className: "msg info", textContent: "Maintenance for this turn has been taken." })] : [])); return; }
  const neg = ALL.filter((k) => p.h[k] < 0);
  box.replaceChildren(
    el("div", { className: "msg " + (m.ok ? "info" : "bad") },
      el("b", { textContent: "Maintenance (upkeep): " + m.owed }), el("span", { className: "hint", textContent: " = median engine level " + m.med + " × population " + (m.upPop !== m.pop ? m.upPop + " (" + (board()?.upk === "sqrt" ? "square root of " : "per 100 million, from ") + m.pop + ")" : m.pop) }), el("br"),
      m.ok ? "After your trades, the dais will take " + words(m.pay) + "." : "⚠ You can't pay it. After your trades you'd have " + p.afterTrades.F + " Food and " + p.afterTrades.G + " goods; the dais takes them in turn, so you'd run out and go into crisis" + (p.now.crisis ? "." : ", which halves your tokens (the After column shows that). Trade for more Food or goods.")),
    ...(neg.length ? [el("div", { className: "msg bad", textContent: "Your plan spends more " + neg.map((k) => LABEL[k]).join(" and ") + " than you'll have." })] : []));
}

// ---------- plan list + sending ----------
const STATUS = { new: ["Not sent yet", "info"], sent: ["Sent · waiting for the dais", "accent"], partner: ["Waiting for partner's matching trade", "warn"], done: ["Done ✓", "ok"], bad: ["Not applied", "bad"] };
function renderPlan() {
  const items = thisTurn();
  $("planEmpty").hidden = !!items.length;
  $("planCount").textContent = items.length ? items.filter((i) => status(i) === "done").length + " of " + items.length + " done" : "";
  $("plan").replaceChildren(...items.map((it) => {
    const s = status(it), [label, cls] = STATUS[s];
    const extra = s === "partner" ? el("div", { className: "hint", textContent: nameOf(it.d.to) + " must send: trading with " + nameOf(st.country) + ", give " + words(it.d.get) + ", get " + words(it.d.give) + "." })
      : s === "bad" ? el("div", { className: "hint", style: "color:var(--bad)", textContent: it.kind === "TRD" ? "No matching trade came in, or someone didn't have enough. Remove it and add it again if you still agree." : "The dais couldn't apply this, probably because the numbers changed. Remove it, check your resources, and add it again." }) : null;
    return el("li", { className: s === "done" ? "done" : s === "bad" ? "bad" : "" },
      el("div", { className: "k", textContent: KIND_NAME[it.kind] + (KIND_PHASE[it.kind] === "SPEND" && phase() !== "SPEND" ? " · applied in Spending" : "") }),
      el("div", { className: "s", textContent: it.summary }), extra, reqNote(it, s),
      it.got && s === "sent" ? el("div", { className: "hint", textContent: "The dais received it ✓" }) : null,
      it.nope && s !== "done" ? el("div", { className: "msg bad", textContent: "✗ The dais says: " + it.nope.why }) : null,
      it.showQr ? el("div", { className: "qr", innerHTML: qrSvg(codeOf(it)) }) : null,
      el("div", { className: "x" }, el("span", { className: "tag " + cls, textContent: s === "sent" && it.got ? "Received · waiting for its phase" : label }),
        el("button", { className: "btn small", type: "button", textContent: it.showQr ? "Hide QR" : "QR", title: "Show this action's code as a QR (backup for scanning)", onclick: () => { it.showQr = !it.showQr; renderPlan(); } }),
        s === "done" ? null : el("button", { className: "btn small danger", type: "button", textContent: "Remove", title: s === "sent" || s === "partner" ? "Removes it here. If you already sent it, tell the dais too." : "", onclick: () => removeItem(it) })));
  }));
  const fresh = items.filter((i) => status(i) === "new"), again = items.filter((i) => status(i) === "sent");
  const live = SunLink.live() || (SunNet.upCount() ? { name: "the live link" } : null);
  $("sendBtn").disabled = !board() || (!fresh.length && !again.length) || phase() === "OVER";
  $("sendBtn").textContent = fresh.length ? "Send " + fresh.length + " action" + (fresh.length > 1 ? "s" : "") + " to the dais" + (live ? "" : " ▸") : again.length ? "Send again" : "Send to the dais";
  if (!$("sendHelp").dataset.keep) $("sendHelp").replaceChildren(fresh.length ? el("p", { className: "hint", textContent: live ? "Sends straight to the dais over " + live.name + "." : formLink() ? "The class Form opens with your plan filled in. Press Submit there." : "Your codes are copied. Paste them into the class Form and press Submit." }) : again.length ? el("p", { className: "hint", textContent: "Didn't press Submit in the Form? Send again. The dais never applies an action twice." }) : "");
}
// Trades sent as a live request: what the partner answered.
function reqNote(it, s) {
  if (it.kind !== "TRD" || !it.req) return null;
  const who = nameOf(it.d.to);
  if (it.ans?.ok) return el("div", { className: "hint", style: "color:var(--ok)", textContent: "Accepted by " + who + " ✓" });
  if (it.ans) return el("div", { className: "hint", style: "color:var(--bad)", textContent: "Declined by " + who + ". Remove it if the trade is off." });
  return s === "done" || s === "bad" ? null : el("div", { className: "hint", textContent: "Trade request sent to " + who + " · waiting for them to accept" });
}
function removeItem(it) {
  if ((status(it) === "sent" || status(it) === "partner") && !confirm("You already sent this. Remove it from your plan anyway? (If the dais applies it, it still counts.)")) return;
  if (it.kind === "TRD" && it.req && !it.ans && SunNet.upCount()) netSend({ t: "tcan", id: it.id, c: st.country, to: it.d.to }); // withdraw the request
  st.plan = st.plan.filter((x) => x !== it); save(); renderAll();
}
const formLink = () => board()?.formLink || CONFIG.FORM_LINK || "";
$("sendBtn").onclick = async () => {
  const items = thisTurn(), fresh = items.filter((i) => status(i) === "new");
  const list = fresh.length ? fresh : items.filter((i) => status(i) === "sent");
  if (!list.length) return;
  const codes = list.map((i) => codeOf(i)).join(" ");
  const live = SunLink.live();
  const help = $("sendHelp"); help.dataset.keep = "1";
  if (SunNet.upCount() && !live) {
    if (sendLive(list)) { markSentLive(list); save(); renderAll(); help.dataset.keep = "1"; help.replaceChildren(el("div", { className: "msg ok", textContent: "Sent over the live link. It turns to Received when the dais has it." }), el("button", { className: "btn small", type: "button", textContent: "Use the Form instead", onclick: () => sendForm(list) })); return; }
  }
  sendForm(list);
};
async function sendForm(list) {
  const codes = list.map((i) => codeOf(i)).join(" ");
  const help = $("sendHelp"); help.dataset.keep = "1";
  const live = null;
  if (live) {
    try { await live.send(codes); for (const i of list) i.sent = new Date().toISOString(); save(); renderAll(); help.replaceChildren(el("div", { className: "msg ok", textContent: "Sent to the dais ✓" })); return; }
    catch (e) { help.replaceChildren(el("div", { className: "msg warn", textContent: "The live link didn't work (" + e.message + "). Using the Form instead." })); }
  }
  let copied = false; try { await navigator.clipboard.writeText(codes); copied = true; } catch {}
  const url = C.formUrl(formLink(), codes);
  const plain = formLink() && !url ? formLink() : null;
  let opened = null;
  if (url || plain) { try { opened = window.open(url || plain, "_blank", "noopener"); } catch {} }
  for (const i of list) i.sent = new Date().toISOString();
  save(); renderAll(); help.dataset.keep = "1";
  const box = [];
  if (url) box.push(el("div", { className: "msg ok" }, el("b", { textContent: "The Form opened in a new tab with your plan filled in. Press Submit there." }), el("div", { className: "hint", textContent: "No new tab? " }, el("a", { href: url, target: "_blank", rel: "noopener", textContent: "Open the Form" }), copied ? " (your codes are also copied: paste them into the Form if it's empty)" : "")));
  else box.push(el("div", { className: "msg info" }, el("b", { textContent: copied ? "Your codes are copied." : "Copy your codes below." }), " Open the class SUN Form, paste them into the code question, and press Submit.", plain ? el("div", {}, el("a", { href: plain, target: "_blank", rel: "noopener", textContent: "Open the Form" })) : null));
  box.push(el("div", { className: "codebox", textContent: codes }));
  box.push(el("button", { className: "btn small", type: "button", textContent: "Done", onclick: () => { delete help.dataset.keep; renderPlan(); } }));
  help.replaceChildren(...box);
  if (!copied) { const r = document.createRange(); r.selectNodeContents(help.querySelector(".codebox")); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
  void opened;
}

// ---------- building actions ----------
function stepper(id, max) {
  const inp = el("input", { type: "number", min: "0", step: "1", id, value: 0, inputMode: "numeric" });
  const wrap = el("span", { className: "step" }, el("button", { type: "button", textContent: "−", tabIndex: -1, onclick: () => { inp.value = Math.max(0, n(inp.value) - 1); inp.dispatchEvent(new Event("input", { bubbles: true })); } }), inp,
    el("button", { type: "button", textContent: "+", tabIndex: -1, onclick: () => { inp.value = n(inp.value) + 1; inp.dispatchEvent(new Event("input", { bubbles: true })); } }));
  inp.addEventListener("input", () => wrap.classList.toggle("has", n(inp.value) > 0));
  return wrap;
}
const amounts = (prefix, keys = TRADABLE) => { const o = {}; for (const k of keys) { const v = n($(prefix + k)?.value); if (v) o[k] = v; } return o; };
const clearAmounts = (prefix, keys = TRADABLE) => { for (const k of keys) { const i = $(prefix + k); if (i) { i.value = 0; i.dispatchEvent(new Event("input", { bubbles: true })); } } };

// Trade pane
const ui = { tab: "TRD", to: "", dirWith: new Set(), eng: "E", by: 1, res: 0, mapBy: "plain", mapSel: "" };
for (const k of TRADABLE) $("trdRows").append(el("tr", {}, el("td", {}, chip(k)), el("td", { className: "c" }, stepper("trdGive" + k), el("div", { className: "have", id: "trdHave" + k })), el("td", { className: "c" }, stepper("trdGet" + k), el("div", { className: "have", id: "trdTheirs" + k }))));
for (const k of TRADABLE) $("dirRows").append(el("tr", {}, el("td", {}, chip(k)), el("td", {}, stepper("dirGive" + k)), el("td", { className: "have", id: "dirHave" + k })));
for (const k of TRADABLE) $("ofrRows").append(el("tr", {}, el("td", {}, chip(k)), el("td", {}, stepper("ofrGive" + k)), el("td", { className: "have", id: "ofrHave" + k })));
function countryGrid(box, isOn, onPick, skip) {
  box.replaceChildren(...roster().filter((c) => c !== skip).map((c) => {
    const x = countryNow(c);
    const b = el("button", { type: "button", className: x?.crisis ? "crisis" : "" }, C.flagEl(c), el("span", {}, nameOf(c), el("small", { textContent: playerOf(c) + (x?.crisis ? " · crisis" : "") })));
    b.setAttribute("aria-pressed", isOn(c)); b.onclick = () => onPick(c); return b;
  }));
}
function renderTrade() {
  const to = ui.to && ui.to !== st.country && cfg().countries[ui.to] ? ui.to : "";
  $("trdPickWrap").hidden = !!to; $("trdForm").hidden = !to;
  $("trdPartner").replaceChildren(...(to ? [el("span", { textContent: "Trading with" }), C.flagEl(to), el("span", { textContent: nameOf(to) }), el("span", { className: "hint", textContent: playerOf(to) }), el("button", { className: "btn small", type: "button", textContent: "Change", onclick: () => { ui.to = ""; renderTrade(); refresh(); } })] : [el("span", { textContent: "Who are you trading with?" })]));
  if (!to) countryGrid($("trdPick"), () => false, (c) => { ui.to = c; renderTrade(); refresh(); }, st.country);
  const p = project(), them = countryNow(to);
  for (const k of TRADABLE) { $("trdHave" + k).textContent = p ? "you'll have " + p.afterTrades[k] : ""; $("trdTheirs" + k).textContent = them ? "they have " + them.hold[k] : ""; }
}

// Upgrade pane
function renderUpgrade() {
  const p = project(); if (!p) return;
  $("upgMax").textContent = settings.maxLevelsPerTurn;
  $("upgEng").replaceChildren(...Object.keys(ENGINES).map((k) => {
    const b = el("button", { type: "button", style: "background:var(--r-" + k + ")" }, el("b", { textContent: LABEL[k] }), el("span", { className: "lvl", textContent: "Lv " + p.l[k] }), el("small", { textContent: "paid in " + ENGINES[k].map((x) => LABEL[x]).join(" + ") }));
    b.setAttribute("aria-pressed", ui.eng === k); b.onclick = () => { ui.eng = k; autoPay = true; renderUpgrade(); refresh(); }; return b;
  }));
  const k = ui.eng, from = p.l[k], left = settings.maxLevelsPerTurn - raisedThisTurn();
  const opts = [1, 2].filter((d) => d <= Math.max(0, left) && from + d <= settings.maxLevel).concat([-1, -2].filter((d) => from + d >= 1)); // Dec 11: lowering gives back 75%
  if (!opts.includes(ui.by)) ui.by = opts[0] || 0;
  $("upgBy").replaceChildren(...(opts.length ? opts.map((d) => { const b = el("button", { type: "button", textContent: (d > 0 ? "+" + d : "−" + -d) + " → Lv " + (from + d), title: d < 0 ? "Lower this engine and get back 75% of what those levels cost" : "" }); b.setAttribute("aria-pressed", ui.by === d); b.onclick = () => { ui.by = d; autoPay = true; renderUpgrade(); refresh(); }; return b; }) : [el("span", { className: "hint", style: "padding:6px 10px", textContent: left <= 0 ? "No levels left this turn" : "Already at the top level" })]));
  const to = from + ui.by, cost = upgCost(from, to), [a, bb] = ENGINES[k];
  $("upgRows").hidden = ui.by < 0;
  if (ui.by < 0) { const back = downBack(k, from, to); $("upgCost").replaceChildren(el("span", {}, "You get back ", el("b", { textContent: words(back) }), el("span", { className: "hint", textContent: " (75% of " + [...Array(-ui.by)].map((_, i) => (from - i) + "²").join(" + ") + " = " + upgCost(to, from) + "; the dais splits it the way you paid for this engine, half and half if it has no record)" }))); return; }
  $("upgCost").replaceChildren(ui.by ? el("span", {}, "Cost ", el("b", { textContent: cost }), el("span", { className: "hint", textContent: " (" + [...Array(ui.by)].map((_, i) => (from + i + 1) + "²").join(" + ") + ")" })) : "");
  if ($("upgRows").dataset.eng !== k) {
    $("upgRows").dataset.eng = k; $("upgRows").replaceChildren();
    for (const i of [a, bb]) $("upgRows").append(el("tr", {}, el("td", {}, "Pay in ", chip(i)), el("td", {}, stepper("upg" + i)), el("td", { className: "have", id: "upgHave" + i })));
    autoPay = true;
  }
  for (const i of [a, bb]) $("upgHave" + i).textContent = "you'll have " + p.afterMaint[i];
  if (autoPay && ui.by) { // suggest a split the player can afford, at least 1 of each
    const ha = Math.max(0, p.h[a]), hb = Math.max(0, p.h[bb]);
    let pa = Math.max(1, Math.min(ha, Math.ceil(cost / 2))), pb = cost - pa;
    if (pb > hb) { pb = Math.max(1, hb); pa = cost - pb; }
    $("upg" + a).value = Math.max(0, pa); $("upg" + bb).value = Math.max(0, pb);
    for (const i of [a, bb]) $("upg" + i).dispatchEvent(new Event("input"));
    autoPay = false;
  }
}
let autoPay = true;
function upgCost(from, to) { let c = 0; for (let l = from + 1; l <= to; l++) c += l * l; return c; }
// Lowering an engine: 75% of the levels' cost, rounded down; shown half and half (the dais uses the mix you paid).
function downBack(k, from, to) { const t = Math.floor(upgCost(to, from) * 0.75), [a, b] = ENGINES[k]; return { [a]: Math.ceil(t / 2), [b]: t - Math.ceil(t / 2) }; }

// Attack order (Dec 11): a directive that names a battalion and a province. It goes in the directive text, so it
// works over the Form too, and the dais lines the fight up on its map from it.
const milNow = () => board()?.mil || { o: {}, u: [] };
const unitsNow = () => SunMap.units(milNow());
const provOwner = (id) => milNow().o?.[id] || String(id).split("-")[0];
const provLabel = (id) => { const p = SunMap.prov(id); return p ? (p.name || id) + " (" + id + ")" : id; };
const ATK_RE = /^\[ATTACK ([A-Z]{3}-\d+) from ([A-Z]{3}-\d+) with (\d+)(?: (inf|tank|air|ship|sub))?\]\s*/;
const UNIT_LBL = (t) => (SunEngine.MIL?.units?.[t]?.label || SunMap.UNIT_LABEL?.[t] || "Infantry");
function renderAttackOrder() {
  if (typeof SUN_PROVINCES === "undefined" || !$("dirMap")) { $("atkOrder").hidden = true; return; }
  const mine = unitsNow().filter((u) => u.c === st.country), o = ui.atk || (ui.atk = {});
  $("atkOrderHint").textContent = !mine.length ? "You have no battalions on the map yet. The dais places them from your Military." : !o.from ? "Click the province where your battalion stands." : !o.to ? "Now click the province you want to take." : "Ready. Press Use this order to put it in your directive.";
  if (!$("atkOrder").open) return;
  SunMap.draw($("dirMap"), { codes: roster(), mine: st.country, nameOf, label: (c) => c, provinces: true, mil: milNow(), selProv: o.from, targetProv: o.to,
    unitCls: (u) => u.c === st.country ? "" : "foe",
    onUnit: (u) => { if (u.c === st.country) { o.from = u.prov; o.type = u.type; o.to = null; renderAttackOrder(); } },
    onProv: (p, own) => { if (own === st.country && mine.some((u) => u.prov === p.id)) { o.from = p.id; o.type = null; o.to = null; } else if (o.from && own !== st.country) o.to = p.id; renderAttackOrder(); } });
  const here = o.from ? mine.filter((x) => x.prov === o.from) : [], u = here.find((x) => x.type === o.type) || here[0], D = n($("dirGiveD")?.value);
  const pickType = here.length > 1 ? [el("span", { className: "hint", textContent: "With: " }), ...here.map((x) => { const b = el("button", { className: "btn", type: "button", textContent: UNIT_LBL(x.type) + " " + x.n, onclick: () => { o.type = x.type; renderAttackOrder(); } }); b.setAttribute("aria-pressed", x === u); return b; })] : [];
  $("atkOrderRow").replaceChildren(...pickType, ...(u && o.to ? [el("span", { textContent: "Attack " + provLabel(o.to) + " (" + nameOf(provOwner(o.to)) + ") from " + provLabel(o.from) + " with " + Math.min(u.n, D || u.n) + " " + UNIT_LBL(u.type).toLowerCase() + "." }),
    el("button", { className: "btn primary", type: "button", textContent: "Use this order", onclick: () => {
      const k = Math.min(u.n, D || u.n), say = $("dirSay").value.replace(ATK_RE, "");
      $("dirSay").value = "[ATTACK " + o.to + " from " + o.from + " with " + k + (u.type && u.type !== "inf" ? " " + u.type : "") + "] " + (say || "Military action against " + provLabel(o.to) + ".");
      const i = $("dirGiveD"); if (i && !n(i.value)) { i.value = k; i.dispatchEvent(new Event("input", { bubbles: true })); }
      refresh(); toast("Attack order added to your directive. Commit the Military you send."); } }),
    el("button", { className: "btn", type: "button", textContent: "Clear", onclick: () => { ui.atk = {}; $("dirSay").value = $("dirSay").value.replace(ATK_RE, ""); renderAttackOrder(); refresh(); } })] : []));
}
function renderDirective() {
  renderAttackOrder();
  countryGrid($("dirPick"), (c) => ui.dirWith.has(c), (c) => { ui.dirWith.has(c) ? ui.dirWith.delete(c) : ui.dirWith.add(c); renderDirective(); refresh(); }, st.country);
  const p = project(); for (const k of TRADABLE) $("dirHave" + k).textContent = p ? "you'll have " + p.afterMaint[k] : "";
}
function renderOffering() {
  const rs = board()?.resolutions || [];
  if (rs.length && !rs.some((r) => r.n === ui.res)) ui.res = rs[0].n;
  $("ofrRes").replaceChildren(...rs.map((r) => { const b = el("button", { type: "button", textContent: r.n + (r.title ? ": " + r.title : "") }); b.setAttribute("aria-pressed", ui.res === r.n); b.onclick = () => { ui.res = r.n; renderOffering(); refresh(); }; return b; }));
  $("ofrNone").replaceChildren(...(rs.length ? [] : [el("span", { textContent: "None listed in your turn code. Number: " }), el("input", { type: "number", min: "1", value: ui.res || "", style: "width:4em;padding:3px 5px;border:1px solid var(--line);border-radius:6px", oninput: (e) => { ui.res = n(e.target.value); refresh(); } })]));
  const p = project(); for (const k of TRADABLE) $("ofrHave" + k).textContent = p ? "you'll have " + p.afterMaint[k] : "";
}

// ---------- checks for the action being built ----------
// The checks every action needs before anything else. Any message here means nothing can be added.
function gate() {
  const c = st.country, b = board();
  if (!c) return [["bad", "Pick your country first."]];
  if (!b) return [["bad", "Load this turn's code from Teams first (Ctrl+V anywhere)."]];
  if (!b.countries[c]) return [["bad", "This turn code doesn't include " + nameOf(c) + ". Check your class and country."]];
  if (b.phase === "OVER") return [["bad", "The game is over."]];
  if (b.phase === "SETUP") return [["bad", "The game hasn't started. Wait for the turn 1 code."]];
  return [];
}
const overMsgs = (msgs, o, pool, label) => { for (const [k, v] of Object.entries(o)) if (v > (pool[k] ?? 0)) msgs.push(["bad", "You'll only have " + Math.max(0, pool[k] ?? 0) + " " + LABEL[k] + (label || "") + "."]); };
// One trade from my side: I give `give` to `to` and get `get`. Used for the Trade tab and for incoming requests.
function tradeChecks(to, give, get, p) {
  const msgs = [];
  if (phase() === "SPEND") msgs.push(["bad", "Trading is over for this turn."]);
  if (!to) msgs.push(["bad", "Pick who you're trading with."]);
  if (!Object.keys(give).length && !Object.keys(get).length) msgs.push(["bad", "Enter what you give and what you get."]);
  for (const k of TRADABLE) if (give[k] && get[k]) msgs.push(["bad", LABEL[k] + " is on both sides."]);
  overMsgs(msgs, give, p.afterTrades, " after your other trades");
  const theirs = countryNow(to)?.hold || {};
  for (const [k, v] of Object.entries(get)) if (v > (theirs[k] || 0)) msgs.push(["warn", nameOf(to) + " only has " + (theirs[k] || 0) + " " + LABEL[k] + "."]);
  if (to && !Object.keys(get).length) msgs.push(["warn", "You get nothing back. That's a gift."]);
  return msgs;
}
const tradeBody = (d) => `to=${d.to};give=${fmt(d.give)};get=${fmt(d.get)}`;
const tradeSummary = (d) => "Give " + nameOf(d.to) + " " + words(d.give) + " · get " + words(d.get);
function build() {
  const c = st.country, b = board(), msgs = [], p = project();
  if (ui.tab === "WLD") return { none: true };
  const g = gate(); if (g.length) return { msgs: g };
  const kind = ui.tab;
  const over = (o, pool, label) => overMsgs(msgs, o, pool, label);
  let body, summary, d;
  if (kind === "TRD") {
    const to = ui.to, give = amounts("trdGive"), get = amounts("trdGet");
    msgs.push(...tradeChecks(to, give, get, p));
    d = { to, give, get }; body = tradeBody(d); summary = tradeSummary(d);
    const mirror = el("div", { textContent: "Trading with " + nameOf(c) + " · give " + words(get) + " · get " + words(give) });
    $("trdMirror").replaceChildren(...(!to ? [] : liveUp() ? [el("b", { textContent: "This sends a trade request to " + playerOf(to) + " (" + nameOf(to) + ")." }), el("div", { textContent: "They press Accept on their Planner. If it doesn't show up for them, they add it by hand:" }), mirror]
      : [el("b", { textContent: "Tell " + playerOf(to) + " (" + nameOf(to) + ") to add:" }), mirror]));
  } else if (kind === "UPG" && ui.by < 0) { // lowering an engine
    const k = ui.eng, from = p.l[k], to = from + ui.by, back = downBack(k, from, to);
    body = `eng=${k};from=${from};to=${to};pay=`; d = { eng: k, from, to, pay: {}, back };
    summary = LABEL[k] + " engine Lv " + from + " → " + to + " (lowered) · get back about " + words(back);
    msgs.push(["warn", "Lowering an engine makes less " + LABEL[k] + " every turn from now on. You get back 75% of what those levels cost."]);
    if (KIND_PHASE.UPG !== b.phase) msgs.push(["info", "The dais applies this in Spending, after maintenance."]);
  } else if (kind === "UPG") {
    const k = ui.eng, from = p.l[k], to = from + ui.by, cost = upgCost(from, to), [a, bb] = ENGINES[k];
    const pa = n($("upg" + a)?.value), pb = n($("upg" + bb)?.value);
    if (!ui.by) msgs.push(["bad", raisedThisTurn() >= settings.maxLevelsPerTurn ? "You've used all " + settings.maxLevelsPerTurn + " levels for this turn." : LABEL[k] + " is at the top level."]);
    else {
      if (pa + pb !== cost) msgs.push(["bad", "Your payment adds up to " + (pa + pb) + ". It needs to be " + cost + "."]);
      if (!pa || !pb) msgs.push(["bad", "Pay at least 1 " + LABEL[a] + " and 1 " + LABEL[bb] + "."]);
    }
    over({ [a]: pa, [b === null ? "" : bb]: pb }, p.h);
    body = `eng=${k};from=${from};to=${to};pay=${a}${pa},${bb}${pb}`; d = { eng: k, from, to, pay: { [a]: pa, [bb]: pb } };
    summary = LABEL[k] + " engine Lv " + from + " → " + to + " · pay " + words(d.pay);
    if (KIND_PHASE.UPG !== b.phase) msgs.push(["info", "The dais applies upgrades in Spending, after maintenance."]);
  } else if (kind === "DIR") {
    const say = $("dirSay").value.trim(), withC = [...ui.dirWith].filter((x) => x !== c), give = amounts("dirGive");
    if (thisTurn().some((it) => it.kind === "DIR" && status(it) !== "bad")) msgs.push(["bad", "You already have a directive this turn. Only one per turn."]);
    if (!say) msgs.push(["bad", "Describe what you want to do."]);
    if (!Object.keys(give).length) msgs.push(["warn", "You aren't committing any resources."]);
    over(give, p.h);
    const enc = encodeURIComponent(say).replace(/%20/g, "+");
    body = `with=${withC.join(",")};give=${fmt(give)};say=${enc}`; d = { with: withC, give, say };
    summary = (withC.length ? "With " + withC.map(nameOf).join(", ") + ": " : "") + "“" + (say.length > 80 ? say.slice(0, 78) + "…" : say) + "” · commit " + words(give);
    if (withC.length) msgs.push(["info", "Each partner adds this directive on their own Planner too, with what they commit."]);
  } else if (kind === "OFR") {
    const res = ui.res, give = amounts("ofrGive");
    if (!res) msgs.push(["bad", "No resolution is open to offer to."]);
    if (!Object.keys(give).length) msgs.push(["bad", "Enter what you're offering."]);
    over(give, p.h);
    body = `res=${res};give=${fmt(give)}`; d = { res, give };
    summary = "Offer " + words(give) + " to Resolution " + res;
  }
  return { msgs, kind, body, summary, d };
}
function refresh() {
  const r = build();
  $("actionArea").hidden = !!r.none;
  if (r.none) return r;
  $("checks").replaceChildren(...r.msgs.map(([k, t]) => el("div", { className: "msg " + k, textContent: (k === "bad" ? "✗ " : k === "warn" ? "⚠ " : "") + t })));
  $("addBtn").disabled = r.msgs.some(([k]) => k === "bad");
  $("addBtn").textContent = r.kind === "TRD" && ui.to && liveUp() ? "Send trade request to " + nameOf(ui.to) : "Add to my plan";
  $("addHint").textContent = $("addBtn").disabled ? "" : r.summary;
  return r;
}
$("addBtn").onclick = () => {
  const r = refresh(); if ($("addBtn").disabled) return;
  const id = C.newId();
  const it = { id, kind: r.kind, turn: turn(), period: st.period, c: st.country, body: r.body, summary: r.summary, d: r.d, sent: null };
  st.plan.push(it);
  const asked = r.kind === "TRD" && liveUp() && requestTrade(it);
  save();
  if (r.kind === "TRD") { clearAmounts("trdGive"); clearAmounts("trdGet"); ui.to = ""; }
  if (r.kind === "DIR") { clearAmounts("dirGive"); $("dirSay").value = ""; ui.dirWith.clear(); }
  if (r.kind === "OFR") clearAmounts("ofrGive");
  if (r.kind === "UPG") autoPay = true;
  delete $("sendHelp").dataset.keep;
  renderAll(); toast(asked ? "Trade request sent to " + nameOf(it.d.to) + ". Your half went to the dais too." : "Added to your plan. Press Send when you're ready.");
};
document.querySelector("main").addEventListener("input", (e) => { if (e.target.closest("#pane-UPG")) autoPay = false; refresh(); if (e.target.closest("#pane-TRD")) {} });

$("atkOrder").addEventListener("toggle", renderAttackOrder);
// ---------- world ----------
const MAP_BY = [["plain", "Map"], ["status", "Status"], ...TRADABLE.map((k) => [k, LABEL[k].split(" ")[0]])];
function renderWorld() {
  $("mapBy").replaceChildren(...MAP_BY.map(([v, t]) => { const b = el("button", { type: "button", textContent: t }); b.setAttribute("aria-pressed", ui.mapBy === v); b.onclick = () => { ui.mapBy = v; renderWorld(); }; return b; }));
  const codes = roster(), by = ui.mapBy;
  const max = by === "status" ? 0 : Math.max(1, ...codes.map((c) => countryNow(c)?.hold[by] || 0));
  const partners = new Set(thisTurn().filter((i) => i.kind === "TRD").map((i) => i.d.to));
  const fill = by === "plain" ? null : (c) => { const x = countryNow(c); if (by !== "status") return SunMap.scale(x?.hold[by] || 0, max); if (c === st.country) return "#ffd23f"; if (x?.crisis) return "#ff8f7a"; if (partners.has(c)) return "#4fd1c5"; return SunMap.LAND; };
  SunMap.draw($("map"), { codes, fill, mine: st.country, selected: ui.mapSel, edits: st.map || null, nameOf, label: (c) => c, title: (c) => nameOf(c) + " · " + playerOf(c) + (countryNow(c)?.crisis ? "\nIn crisis" : ""), onPick: (c) => { ui.mapSel = c; renderWorld(); }, provinces: true, mil: milNow(), unitCls: (u) => u.c === st.country ? "" : "foe" });
  $("mapLegend").replaceChildren(...(by === "plain" ? [el("span", { textContent: "Scroll to zoom, drag to move. Your country has a gold border. Striped = held by another country. Markers come from the dais." })] : by === "status" ? [["#ffd23f", "You"], ["#4fd1c5", "Trading with you"], ["#ff8f7a", "In crisis"], [SunMap.LAND, "Other delegations"]].map(([col, t]) => el("span", {}, el("i", { style: "background:" + col }), t)) : [el("span", {}, el("i", { style: "background:" + SunMap.scale(0, max) }), "0"), el("span", {}, el("i", { style: "background:" + SunMap.scale(max, max) }), max + " " + LABEL[by])]));
  const s = ui.mapSel, x = s && countryNow(s);
  $("mapInfo").replaceChildren(...(x ?  [el("div", { className: "row" }, C.flagEl(s), el("div", {}, el("b", { textContent: nameOf(s) }), el("div", { className: "hint", textContent: playerOf(s) }))),
    ...(x.crisis ? [el("div", { className: "tag bad", textContent: "In crisis through turn " + x.crisis })] : []),
    el("table", { className: "tbl infotbl" }, ...ALL.map((k) => el("tr", {}, el("td", {}, chip(k)), el("td", { className: "n num", textContent: x.hold[k] }), el("td", { className: "hint", textContent: ENGINES[k] ? "Lv " + x.lvl[k] : "" })))),
    ...milLines(s),
    s !== st.country ? el("button", { className: "btn primary", style: "margin-top:10px;width:100%", type: "button", textContent: "Trade with " + nameOf(s), onclick: () => { ui.to = s; showTab("TRD"); } }) : el("p", { className: "hint", textContent: "That's you." })]
    : [el("p", { className: "hint", textContent: "Click a country on the map to see its resources." })]));
  const t = $("worldTbl");
  // One column per resource, the number sitting in a tinted cell under its colored header; engine levels the same way.
  t.replaceChildren(el("thead", {}, el("tr", {}, el("th", { className: "cn", textContent: "Country" }), ...ALL.map((k) => el("th", { className: "rcol" }, chip(k, LABEL[k].split(" ")[0]))), ...Object.keys(ENGINES).map((k) => el("th", { className: "rcol lv" }, chip(k, "Lv"))))));
  const body = el("tbody");
  for (const c of codes) { const y = countryNow(c); body.append(el("tr", { className: (c === st.country ? "mine " : "") + (y.crisis ? "crisis" : "") }, el("td", { className: "cn" }, C.flagEl(c), " " + nameOf(c) + (y.crisis ? " ⚠" : "")), ...ALL.map((k) => el("td", { className: "rcol", style: "--t:var(--r-" + k + ")" }, el("span", { textContent: y.hold[k] }))), ...Object.keys(ENGINES).map((k) => el("td", { className: "rcol lv", style: "--t:var(--r-" + k + ")" }, el("span", { textContent: y.lvl[k] }))))); }
  t.append(body);
}

function milLines(c) {
  if (typeof SUN_PROVINCES === "undefined") return [];
  const provs = SUN_PROVINCES.provinces, held = provs.filter((p) => provOwner(p.id) === c), lost = provs.filter((p) => p.c === c && provOwner(p.id) !== c);
  const us = unitsNow().filter((u) => u.c === c), on = us.reduce((t, u) => t + u.n, 0);
  const byType = {}; for (const u of us) { const k = UNIT_LBL(u.type).toLowerCase(); byType[k] = (byType[k] || 0) + u.n; }
  return [el("div", { className: "hint", style: "margin-top:8px", textContent: held.length + " province(s) held" + (lost.length ? ", " + lost.length + " lost to others" : "") + " · " + (us.length ? on + " Military on the map: " + Object.entries(byType).map(([k, v]) => k + " " + v).join(", ") : "no battalions on the map") })];
}
// ---------- tabs ----------
const TABS = [["TRD", "Trade"], ["UPG", "Upgrade"], ["DIR", "Directive"], ["OFR", "Offering"], ["WLD", "World map"]];
function showTab(id) {
  ui.tab = id;
  for (const [t] of TABS) $("pane-" + t).hidden = t !== id;
  [...$("tabs").children].forEach((b, i) => b.setAttribute("aria-selected", TABS[i][0] === id));
  renderPane(); refresh();
}
for (const [id, label] of TABS) $("tabs").append(el("button", { role: "tab", type: "button", textContent: label, onclick: () => showTab(id) }));
function renderPane() { ({ TRD: renderTrade, UPG: renderUpgrade, DIR: renderDirective, OFR: renderOffering, WLD: renderWorld })[ui.tab](); }

// ---------- country picker ----------
let picking = false;
function openPick() { picking = true; $("roomIn").value = roomFmt(st.room); renderPick(); $("pickBox").hidden = false; if (!st.room) $("roomIn").focus(); }
// The Dais code: letters and digits (the dash is only for reading). Connecting to a new code forgets the old dais.
const roomNorm = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const roomFmt = (r) => { r = roomNorm(r); return r.length === 8 ? r.slice(0, 4) + "-" + r.slice(4) : r; };
function setRoom(v) {
  const r = roomNorm(v);
  if (r && (r.length < 4 || r.length > 32)) { $("roomNote").textContent = "That doesn't look like a Dais code. It looks like abcd-efgh."; return false; }
  if (r !== (st.room || "")) { st.room = r || null; st.daisId = null; st.daisInfo = null; liveState.other = null; save(); if (st.room) liveStart(); else { SunNet.stop(); liveState.status = []; } }
  else if (r && !SunNet.room) liveStart();
  renderPick(); renderAll();
  return true;
}
function renderPick() {
  const box = $("roomIn").closest(".roomask"), up = liveUp();
  box.classList.toggle("ok", !!(st.room && up));
  if (st.room && roomNorm($("roomIn").value) === st.room) $("roomNote").textContent = st.daisId && up ? "Connected to dais " + roomFmt(st.room) + (st.daisInfo?.period ? " · " + st.daisInfo.period : "") + " ✓" : up ? "Connected. Waiting for the dais…" : "Connecting to " + roomFmt(st.room) + "…";
  else if (!$("roomIn").value) $("roomNote").textContent = "It's on the board. No live link at school? Leave it empty and paste the code from Teams.";
  $("period").replaceChildren(...Object.keys(DEFAULTS).map((p) => { const b = el("button", { type: "button", textContent: p === "P2" ? "Period 2" : p === "P3" ? "Period 3" : p }); b.setAttribute("aria-pressed", st.period === p); b.onclick = () => { if (p === st.period) return; st.period = p; if (!cfg().countries[st.country]) st.country = ""; save(); renderPick(); renderAll(); }; return b; }));
  countryGrid($("countryPick"), (c) => c === st.country, (c) => { if (!setRoom($("roomIn").value)) return; if (c !== st.country) { st.country = c; ui.to = ""; ui.dirWith.clear(); save(); } $("pickBox").hidden = true; picking = false; renderAll(); });
  $("pickCancel").hidden = !st.country;
}
$("pickCancel").onclick = () => { $("pickBox").hidden = true; picking = false; };
$("roomGo").onclick = () => { if (setRoom($("roomIn").value) && st.country && st.room) { $("pickBox").hidden = true; picking = false; toast("Connecting to dais " + roomFmt(st.room) + "…"); } };
$("roomIn").addEventListener("keydown", (e) => { if (e.key === "Enter") $("roomGo").click(); });
$("roomIn").addEventListener("input", () => { if (roomNorm($("roomIn").value) !== st.room) $("roomNote").textContent = "Press Connect (or click your country)."; });

// ---------- bits ----------
let toastT;
function toast(text, bad) { document.querySelector(".toast")?.remove(); const t = el("div", { className: "toast" + (bad ? " bad" : ""), textContent: text, role: "status" }); document.body.append(t); clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 4200); }
function crisisPopup(until) {
  const box = el("div", { className: "overlay", role: "alertdialog" }, el("div", { className: "box", style: "max-width:440px;text-align:center;border:4px solid var(--bad)" },
    el("div", { style: "font-size:40px", textContent: "⚠" }), el("h2", { style: "color:var(--bad)", textContent: nameOf(st.country) + " is in crisis" }),
    el("p", { textContent: "You lost half your tokens, and your engines make half as much through turn " + until + ". Manpower and Land use still refill. Ask the dais what caused it." }),
    el("button", { className: "btn primary", type: "button", textContent: "OK", onclick: () => box.remove() })));
  document.body.append(box);
}
function renderAll() { renderTop(); renderMe(); renderHold(); renderPlan(); renderPane(); refresh(); renderLive(); renderSay(); renderReqs(); }
let holdT; function renderHoldSoon() { clearTimeout(holdT); holdT = setTimeout(() => { renderTop(); renderPlan(); renderPane(); refresh(); }, 250); }


// ---------- codes, QR, own records ----------
const pinOf = () => (board()?.pins ? st.pins[st.period + ":" + st.country] || "" : "");
function codeOf(it) {
  if (!it.body) return it.code; // made by an older version of the Planner
  it.code = C.makeSlip({ kind: it.kind, period: it.period, turn: it.turn, c: it.c, id: it.id, body: it.body, pin: pinOf() });
  return it.code;
}
function qrSvg(text) { try { const q = qrcode(0, "M"); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); } catch (e) { return "<p class='hint'>Too long for a QR code.</p>"; } }
$("editMine").onchange = () => {
  if ($("editMine").checked) { const x = countryNow2(st.country); st.mine = x ? { hold: { ...x.hold }, lvl: { ...x.lvl } } : null; }
  else st.mine = null;
  save(); renderAll();
};

// ---------- live link ----------
// The student types the Dais code (or a pasted turn code carries it). New numbers arrive the moment the dais changes
// them, and Send goes straight to the dais. The first dais heard in the room is the one (st.daisId); state from any
// other dais id is ignored until the student types a code again or pastes a turn code from Teams.
var liveState = { status: [], helloT: null, retryT: null, other: null }; // var: renderTop can run before this line
function liveStart() {
  if (!st.room) return;
  SunNet.start({ room: st.room, onMessage: liveMsg, onStatus: (x) => { const wasUp = liveState.status.some((y) => y.state === "up"); liveState.status = x; renderLive(); renderTop(); refresh(); if (!wasUp && x.some((y) => y.state === "up")) hello(); } });
  clearInterval(liveState.helloT); liveState.helloT = setInterval(() => { if (!board() || Date.now() - (liveState.lastState || 0) > 60000) hello(); }, 30000);
  clearInterval(liveState.retryT); liveState.retryT = setInterval(retryLive, 10000);
  clearInterval(liveState.reqT); liveState.reqT = setInterval(resendReqs, 20000);
}
function hello() { netSend({ t: "hello", c: st.country, p: st.period, to: st.daisId || undefined }); resendReqs(); }
// Is this message from our dais? Locks on to the first one that speaks.
function fromMyDais(m) {
  const id = m.dais && typeof m.dais.id === "string" ? m.dais.id.slice(0, 24) : null;
  if (st.daisId) {
    if (id === st.daisId) { liveState.other = null; return true; }
    if (m.t === "state") { const was = liveState.other; liveState.other = { at: Date.now(), period: String(m.dais?.period || "").slice(0, 8) }; if (!was) renderLive(); }
    return false;
  }
  if (id && m.t === "state") { st.daisId = id; save(); } // a dais from before Dec 11 sends no id: take it as it is
  return true;
}
function liveMsg(m) {
  if ((m.t === "state" || m.t === "got" || m.t === "nope" || m.t === "say") && !fromMyDais(m)) return;
  if (m.t === "state" && typeof m.code === "string") {
    liveState.lastState = Date.now();
    if (m.dais && typeof m.dais === "object") st.daisInfo = { id: st.daisId, period: String(m.dais.period || "").slice(0, 8), room: st.room };
    if (m.map !== undefined) { st.map = m.map; }
    if (m.say) gotSay(m.say);
    loadCode(m.code, { live: true });
    if (ui.tab === "WLD") renderWorld();
  } else if (m.t === "got" && Array.isArray(m.ids)) {
    let hit = false; for (const it of st.plan) if (m.ids.includes(it.id) && !it.got) { it.got = true; hit = true; }
    if (hit) { save(); renderPlan(); }
  } else if (m.t === "say" && m.say) gotSay(m.say);
  else if (m.t === "nope" && Array.isArray(m.items)) gotNope(m.items);
  else if (m.t === "treq") gotReq(m);
  else if (m.t === "tans") gotAns(m);
  else if (m.t === "tcan") gotCancel(m);
}
// The dais says a code I sent can't go in as it is (wrong turn, phase over, not enough resources...).
function gotNope(items) {
  const hit = [];
  for (const x of items.slice(0, 24)) {
    if (!x || typeof x.id !== "string" || typeof x.why !== "string") continue;
    const it = st.plan.find((i) => i.id === x.id && i.c === st.country);
    if (!it || it.nope?.why === x.why) continue;
    it.nope = { why: x.why.slice(0, 200), at: new Date().toISOString() }; hit.push(it);
  }
  if (!hit.length) return;
  save(); renderPlan();
  toast("The dais couldn't apply " + (hit.length > 1 ? hit.length + " of your actions" : KIND_NAME[hit[0].kind].toLowerCase()) + ": " + hit[0].nope.why, true);
}
function sendLive(list) {
  const codes = list.map((i) => codeOf(i)).join(" ");
  return netSend({ t: "act", c: st.country, codes, to: st.daisId || undefined }) > 0;
}
const liveUp = () => !!(st.room && SunNet.upCount());
function markSentLive(list) { for (const i of list) { i.sent = new Date().toISOString(); i.via = "live"; i.tries = 1; } }

// ---------- trade requests (live link only) ----------
// With the live link up, a trade goes out as a request: my own half goes to the dais right away, and the partner's
// Planner shows it with Accept and Decline. Accept adds the mirrored trade to their plan and sends it to the dais,
// so the dais has both halves. Anyone with the class key could send a fake request, but accepting only makes the
// receiver's own half: the trade completes only if the real requester's (PIN-signed) code reaches the dais too.
// SunNet stamps its own `from` (the sender's link id) on every message, so the countries travel as c (sender) and to.
const reqMsg = (it) => ({ t: "treq", id: it.id, c: it.c, to: it.d.to, period: it.period, turn: it.turn, give: it.d.give, get: it.d.get });
function requestTrade(it) {
  if (!it.sent && sendLive([it])) markSentLive([it]);
  it.req = { at: new Date().toISOString() };
  return netSend(reqMsg(it)) > 0;
}
function resendReqs() {
  if (!SunNet.upCount()) return;
  for (const it of thisTurn()) if (it.kind === "TRD" && it.req && !it.ans && pending(it)) netSend(reqMsg(it));
}
const amountsOk = (o) => o && typeof o === "object" && !Array.isArray(o) && Object.entries(o).every(([k, v]) => TRADABLE.includes(k) && Number.isInteger(v) && v > 0);
const answer = (r) => netSend({ t: "tans", id: r.id, ok: r.ans === "ok", c: r.to, to: r.c });
function gotReq(m) {
  if (typeof m.id !== "string" || !/^[A-Z0-9]{4,12}$/.test(m.id) || !st.country || m.c === st.country || m.to !== st.country) return;
  if (m.period !== st.period || !cfg().countries[m.c] || !Number.isInteger(m.turn) || m.turn < turn()) return;
  if (!amountsOk(m.give) || !amountsOk(m.get)) return;
  const had = st.treqs.find((r) => r.id === m.id);
  if (had) { if (had.ans && had.c === m.c) answer(had); return; } // they missed my answer: say it again
  st.treqs.push({ id: m.id, c: m.c, to: m.to, period: m.period, turn: m.turn, give: { ...m.give }, get: { ...m.get }, at: new Date().toISOString() });
  save(); renderReqs();
  if (m.turn === turn()) toast(nameOf(m.c) + " sent you a trade request.");
}
function gotAns(m) {
  if (m.to !== st.country || typeof m.id !== "string") return;
  const it = st.plan.find((x) => x.id === m.id && x.kind === "TRD" && x.c === st.country && x.d.to === m.c);
  if (!it || it.ans) return;
  it.ans = { ok: !!m.ok, at: new Date().toISOString() }; save(); renderPlan();
  toast(nameOf(m.c) + (m.ok ? " accepted your trade ✓" : " declined your trade."), !m.ok);
}
// The other country withdrew a request it sent me.
function gotCancel(m) {
  if (typeof m.id !== "string" || m.to !== st.country) return;
  const r = st.treqs.find((x) => x.id === m.id && x.c === m.c);
  if (!r || r.cancelled) return;
  r.cancelled = true; save(); renderReqs();
  const mine = st.plan.find((x) => x.fromReq === r.id && x.turn === turn());
  toast(nameOf(m.c) + " withdrew its trade request." + (mine ? " You had accepted it: remove your half from your plan if the trade is off." : ""), true);
}
const openReqs = () => (board() ? st.treqs.filter((r) => !r.ans && !r.cancelled && r.to === st.country && r.period === st.period && r.turn === turn()) : []);
// The request from my side: I give what they get, and get what they give.
const reqMine = (r) => ({ to: r.c, give: { ...r.get }, get: { ...r.give } });
function reqChecks(r) { const g = gate(); return g.length ? g : tradeChecks(r.c, reqMine(r).give, reqMine(r).get, project()); }
function renderReqs() {
  const list = openReqs(), box = $("treqBox");
  box.hidden = !list.length;
  if (!list.length) { box.replaceChildren(); return; }
  const p = project();
  box.replaceChildren(el("section", { className: "card treqs" },
    el("h2", {}, "Incoming trade requests ", el("span", { className: "hint", textContent: "Only accept trades you agreed on out loud." })),
    ...list.map((r) => {
      const d = reqMine(r), msgs = reqChecks(r), bad = msgs.some(([k]) => k === "bad");
      const after = p ? { ...p.afterTrades } : null;
      if (after) { for (const [k, v] of Object.entries(d.give)) after[k] -= v; for (const [k, v] of Object.entries(d.get)) after[k] += v; }
      const keys = TRADABLE.filter((k) => d.give[k] || d.get[k]);
      return el("div", { className: "treq" },
        C.flagEl(r.c),
        el("div", { className: "grow" },
          el("div", {}, el("b", { textContent: nameOf(r.c) }), el("span", { className: "hint", textContent: " " + playerOf(r.c) + " wants to trade" })),
          el("div", { className: "terms" }, "They give ", el("b", { textContent: words(d.get) }), " · You give ", el("b", { textContent: words(d.give) })),
          after ? el("div", { className: "hint", textContent: "After this trade you'll have " + keys.map((k) => after[k] + " " + LABEL[k]).join(", ") + "." }) : null,
          ...msgs.filter(([k]) => k !== "info").map(([k, t]) => el("div", { className: "msg " + k, textContent: (k === "bad" ? "✗ " : "⚠ ") + t }))),
        el("div", { className: "acts" },
          el("button", { className: "btn go", type: "button", textContent: "Accept", disabled: bad, onclick: () => acceptReq(r) }),
          el("button", { className: "btn", type: "button", textContent: "Decline", onclick: () => declineReq(r) })));
    })));
}
function acceptReq(r) {
  if (reqChecks(r).some(([k]) => k === "bad")) { renderReqs(); toast("You can't do this trade right now.", true); return; }
  const d = reqMine(r);
  const it = { id: C.newId(), kind: "TRD", turn: r.turn, period: r.period, c: st.country, body: tradeBody(d), summary: tradeSummary(d), d, sent: null, fromReq: r.id };
  st.plan.push(it);
  const sent = liveUp() && sendLive([it]);
  if (sent) markSentLive([it]);
  r.ans = "ok"; answer(r); save(); delete $("sendHelp").dataset.keep; renderAll();
  toast(sent ? "Accepted. Your half of the trade went to the dais ✓" : "Accepted and added to your plan. Press Send to the dais.");
}
function declineReq(r) { r.ans = "no"; answer(r); save(); renderReqs(); toast("Declined. " + nameOf(r.c) + " will see that."); }
function retryLive() {
  if (!SunNet.upCount()) return;
  const waiting = thisTurn().filter((i) => i.via === "live" && !i.got && status(i) === "sent" && (i.tries || 0) < 12);
  if (!waiting.length) return;
  for (const i of waiting) i.tries = (i.tries || 0) + 1;
  sendLive(waiting); save();
}
function renderLive() {
  const s = liveState.status, up = s.filter((x) => x.state === "up").length, chip = $("liveChip");
  const locked = !!(st.room && up && st.daisId), dname = () => "dais " + roomFmt(st.room) + (st.daisInfo?.period ? " · " + st.daisInfo.period : "");
  chip.className = "livechip " + (!st.room ? "" : locked ? "on" : up ? "part" : "off");
  chip.replaceChildren(el("i"), ...(!st.room ? [document.createTextNode("Enter Dais code")] : locked ? [document.createTextNode("Connected to "), el("b", { textContent: dname() })] : [document.createTextNode(up ? "Waiting for dais " : "Connecting to "), el("b", { textContent: roomFmt(st.room) }), document.createTextNode(up ? "" : "…")]));
  chip.title = !st.room ? "Not connected. Type the Dais code, or paste the turn code from Teams." : s.map((x) => x.name + ": " + x.state).join("\n");
  if (!$("pickBox").hidden) renderPick();
  const card = $("liveCard"); card.hidden = !liveState.open;
  if (!liveState.open) return;
  const key = el("input", { value: roomFmt(st.room), placeholder: "abcd-efgh", className: "roomin", style: "font-size:16px;width:9em" });
  const other = liveState.other && Date.now() - liveState.other.at < 120000;
  $("liveBody").replaceChildren(
    el("p", { className: locked ? "msg ok" : "hint", textContent: !st.room ? "Not connected. Type the Dais code from the board. (Or paste the turn code from Teams: it connects by itself.)" : locked ? "Connected to " + dname() + ". New numbers arrive by themselves, and Send goes straight to the dais." : up ? "Connected. Waiting to hear from dais " + roomFmt(st.room) + "…" : "Trying to connect… If it doesn't, everything still works through Teams and the Form." }),
    other ? el("p", { className: "msg warn", textContent: "Another dais" + (liveState.other.period ? " (" + liveState.other.period + ")" : "") + " is using this code. This Planner stays with the one it found first. If your teacher made a new code, type it again." }) : null,
    el("div", { className: "row" }, key, el("button", { className: "btn small", type: "button", textContent: "Connect", onclick: () => { setRoom(key.value); } })),
    ...s.map((x) => el("div", { className: "hint" }, el("span", { className: "tag " + (x.state === "up" ? "ok" : x.state === "down" ? "bad" : "info"), textContent: x.state === "up" ? "on" : x.state }), " " + x.name)),
    el("p", { className: "hint", id: "myDevice" }, "This laptop is ", el("b", { className: "num", textContent: "device " + DEV }), " on the dais."),
    bugBox());
}
// ---------- report a problem ----------
// Goes to the dais's Notes with what this Planner sees. With no live link it is copied, to paste in Teams.
function bugDiag() {
  const b = board(), s = liveState.status;
  return [st.country || "no country", st.period, b ? "turn " + b.turn + " " + phase() : "no numbers yet", "device " + DEV,
    "dais " + (st.daisId ? "found" : "not found"), "links " + (s.filter((x) => x.state === "up").map((x) => x.name).join("/") || "none"),
    thisTurn().length + " actions this turn"].join(", ");
}
let bugEl = null; // made once, so a link status redraw doesn't wipe what the student is typing
function bugBox() {
  if (bugEl) return bugEl;
  const txt = el("textarea", { id: "bugIn", rows: 2, placeholder: "What went wrong?", style: "width:100%;margin-top:4px" });
  const send = el("button", { className: "btn small", type: "button", id: "bugSend", textContent: "Report a problem", onclick: async () => {
    const text = txt.value.trim(); if (!text) { txt.focus(); toast("Write what went wrong first.", true); return; }
    const msg = { t: "bug", c: st.country, text: text.slice(0, 600), diag: bugDiag(), to: st.daisId || undefined };
    if (SunNet.upCount() && netSend(msg) > 0) { txt.value = ""; toast("Sent to the dais ✓"); return; }
    const all = "Problem report from " + (nameOf(st.country) || "a Planner") + ": " + text + " (" + msg.diag + ")";
    try { await navigator.clipboard.writeText(all); toast("No live link, so it was copied. Paste it to your teacher in Teams."); } catch { toast("No live link. Tell your teacher in Teams: " + text, true); }
  } });
  return (bugEl = el("details", { className: "bug", style: "margin-top:8px" }, el("summary", { className: "hint", textContent: "Something not working?" }), txt, send));
}
$("liveChip").onclick = () => { liveState.open = !liveState.open; renderLive(); if (liveState.open) $("liveCard").scrollIntoView({ behavior: "smooth", block: "nearest" }); };
// Announcements from the dais: each one pops up once on this laptop (remembered by its time stamp), however many
// times it comes back with the turn's numbers.
function gotSay(m) {
  if (typeof m !== "object" || typeof m.text !== "string" || !m.text.trim() || !Number.isFinite(m.at)) return;
  st.saySeen = Array.isArray(st.saySeen) ? st.saySeen : [];
  if (st.saySeen.includes(m.at) || st.sayHidden === m.at) return;
  st.saySeen = [...st.saySeen, m.at].slice(-30); save();
  document.querySelector(".saypop")?.remove();
  const box = el("div", { className: "saypop", role: "alert" }, el("span", { textContent: "📣" }), el("span", { className: "grow", textContent: m.text.slice(0, 400) }),
    el("button", { className: "btn small", type: "button", textContent: "OK", onclick: () => box.remove() }));
  document.body.append(box);
}
function renderSay() { $("say").hidden = true; }

// ---------- planner file (JSON download / upload) ----------
$("saveFile").onclick = () => {
  const a = el("a", { href: URL.createObjectURL(new Blob([JSON.stringify(C.plannerFile(saved()), null, 1)], { type: "application/json" })), download: "sun-planner-" + st.period + "-" + (st.country || "none") + "-turn" + turn() + ".json" });
  document.body.append(a); a.click(); a.remove();
};
$("loadFile").onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try {
    const s = C.readPlannerFile(await f.text());
    if (!confirm("Load " + f.name + "?\n\n" + (nameOf(s.country) || "No country") + ", " + s.period + (s.board ? ", turn " + s.board.turn : "") + ", " + s.plan.length + " planned action(s).\n\nThis replaces the plan on this page.")) return;
    st = s; settle(); save(); renderAll(); if (st.room) liveStart();
    toast("Planner file loaded ✓");
  } catch (err) { toast(err.message, true); }
};

// guide
(function () {
  const g = $("guide"), KEYG = "sun-planner-guide-seen-v3";
  const open = () => { g.hidden = false; $("guideClose").focus(); }, close = () => { g.hidden = true; store.setItem(KEYG, "1"); if (!st.country || (!st.room && !board())) openPick(); };
  $("guideBtn").onclick = open; $("guideClose").onclick = close;
  g.addEventListener("click", (e) => { if (e.target === g) close(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { if (!g.hidden) close(); else if (!$("pickBox").hidden && st.country) $("pickBox").hidden = true; } });
  showTab("TRD"); renderAll(); if (st.room) liveStart();
  // First thing: the Dais code and the country (Dec 11). The guide is under ? Help.
  if (!st.country || (!st.room && !board())) openPick();
  noSaveBanner("This page can't save in this browser window, so reloading it forgets your plan. That's OK: the dais has the real numbers. Type the Dais code again after a reload.");
})();
