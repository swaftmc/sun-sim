// SUN Dais: the teacher's hub. All rules live in engine.js; this file is the screen around it.
let batching = false;
const { LABEL, ENGINES, ALL, TRADABLE, PHASE_LABEL, VETO } = SunEngine;
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.flat().filter((k) => k != null && k !== false)); return e; };
const SETTING_INFO = {
  turns: ["Number of turns", "Note 97"], maxLevel: ["Highest engine level", "Note 27"], maxLevelsPerTurn: ["Levels per turn, all engines", "Notes 106–107"],
  ghgLimit: ["Greenhouse gas loss point", "Note A7"], ghgRemovedPerTurn: ["Removed by the carbon cycle each turn", "Notes 90–91"],
  ghgStart: ["Greenhouse gas at the start", "GAP: not stated"], ghgFloorZero: ["Total can't go below 0", "Tillotson, Dec 9"],
  ghgRemoveAt: ["Phase when the carbon cycle removes gas", "Maintenance: Tillotson, Dec 9"],
  startEmpty: ["Countries start with no tradable tokens (no windfall)", "Off: Tillotson, Dec 10 opens with the weighting app's starting numbers"], skipTurn1Production: ["No production in turn 1", "Off: Tillotson, Dec 9 starts with a production round"],
  crisisCycles: ["Turns a crisis lasts after the turn it starts (then the country pulls out on its own)", "Tillotson, Dec 10"],
  crisisHalvesWL: ["Crisis also hits Manpower and Land use", "Off: Tillotson, Dec 9 (they refill fully every turn)"],
  landRule: ["Spending all Land use 2 turns in a row causes a crisis", "Notes 54–55, Tillotson Dec 9"],
  demography: ["Demography: populations change each turn; population policies (Demographics tab)", "Dec 11 rule addition"],
  autoMaint: ["Automatic maintenance: Food, goods, Food, goods…; if the one due runs out, crisis (what was drawn is kept)", "Note A8, Tillotson Dec 9"],
  startTroops: ["Start with an army base in each capital and infantry from population (bases needed to mobilize)", "Dec 11 (parent). Older games: Map → Troops → Place starting troops"],
};

// ---------- storage ----------
// Local mode: the game lives in this browser (sun-dais.html opened as a file).
// Online mode: served by the SUN director Worker (Wu's Cloudflare app). The game lives in a Durable Object,
// every change is re-checked there with the same engine, and other laptops' changes arrive by polling.
let period = safeLocal.getItem("sun-dais-period") || "P2";
let game, engine, view, server = null;
const key = () => "sun-dais-" + period;
// A new class game starts where the class is: turn 1 already played, now in Spending (upgrades and directives).
// Setup → Turn and phase can move it anywhere.
// A new game starts before turn 1, so turn 1's production round runs (a game already under way: Open game file). Dec 11: starting at turn 1 Spending skipped that income and left zeros.
function freshGame() { const config = JSON.parse(JSON.stringify(DEFAULTS[period])); config.settings = { ...(config.settings || {}), startTroops: true }; return { config, events: [], seq: 0 }; }
// Dec 11: a game with no actions yet gets the new map military (starting troops and bases). Games already under way keep
// their settings, so their replay doesn't change; the dais can add the starting troops with a button.
function milNewGame(g) { if (!g.events.length && g.config.settings?.startTroops === undefined) g.config.settings = { ...(g.config.settings || {}), startTroops: true }; }
function load() {
  game = JSON.parse(safeLocal.getItem(key()) || "null") || freshGame();
  game.config.period = period; milNewGame(game);
  engine = SunEngine.create(game.config);
}
function adopt(g, rev) { game = g; period = g.config.period || period; engine = SunEngine.create(game.config); if (server) server.rev = rev; }
function setSync(kind, text) { const b = $("sync"); b.hidden = !server; b.className = kind === "ok" ? "" : kind; b.textContent = text; }
async function api(path, body) {
  const res = await fetch("api/" + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "x-desk-token": server?.token || "" }, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
  if (res.status === 401) { const e = Error("Password required."); e.auth = true; throw e; }
  return res.json();
}
// Sends one change to the server, in order. Network trouble: keeps retrying. Rejected (another laptop acted first,
// or the server's check failed): takes the server's game and drops this laptop's later unsent changes.
function send(body) {
  if (!server) { safeLocal.setItem(key(), JSON.stringify(game)); return; }
  const epoch = server.epoch; server.pending++; setSync("warn", "Saving…");
  server.queue = server.queue.then(async () => {
    if (epoch !== server.epoch) return;
    for (;;) {
      try {
        const r = await api("op", { ...body, rev: server.rev });
        if (r.ok) { server.rev = r.rev; break; }
        server.epoch++; adopt(r.game, r.rev); render(); showPending();
        verdict("bad", "Not saved: " + r.error + " The dais now shows the saved game. Check it and scan again if needed.");
        break;
      } catch (e) {
        if (e.auth) { await needLogin(); continue; }
        setSync("bad", "Offline · retrying"); await new Promise((ok) => setTimeout(ok, 3000));
      }
    }
  }).finally(() => { server.pending--; if (!server.pending) setSync("ok", "Saved online"); });
}
const save = () => send({ op: "replace", game });
const nextId = () => "a" + (++game.seq);
function commit(ev) {
  ev.id = nextId(); ev.time = new Date().toISOString();
  try { engine.check(game.events, ev); } catch (e) { game.seq--; throw e; }
  game.events.push(ev); send({ op: "commit", ev }); if (!batching) render();
  return ev;
}
function voidEvent(ev) { ev.voided = new Date().toISOString(); send({ op: "void", id: ev.id, time: ev.voided }); render(); }
let loginWait = null;
function needLogin() {
  if (loginWait) return loginWait;
  $("loginBox").hidden = false; $("loginPw").focus();
  return loginWait = new Promise((done) => {
    $("loginForm").onsubmit = async (e) => {
      e.preventDefault();
      try {
        const r = await fetch("api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: $("loginPw").value }) }).then((x) => x.json());
        if (!r.token) throw Error(r.error || "Wrong password.");
        server.token = r.token; safeSession.setItem("sun-desk-token", r.token);
        $("loginBox").hidden = true; $("loginPw").value = ""; $("loginNote").textContent = ""; loginWait = null; done();
      } catch (err) { $("loginNote").textContent = err.message; }
    };
  });
}
async function poll() {
  if (!server || server.pending || loginWait) return;
  try {
    const r = await api("game?rev=" + server.rev);
    if (r.game && !server.pending) { adopt(r.game, r.rev); render(); showPending(); }
    setSync("ok", "Saved online");
  } catch (e) { if (e.auth) needLogin(); else setSync("bad", "Offline"); }
}
async function boot() {
  if (location.protocol.startsWith("http") && !window.__OFFLINE__) {
    server = { token: safeSession.getItem("sun-desk-token") || "", rev: 0, queue: Promise.resolve(), pending: 0, epoch: 0 };
    for (;;) {
      try { const r = await api("game"); if (r.game) { adopt(r.game, r.rev); break; } server = null; break; }
      catch (e) { if (e.auth) { await needLogin(); continue; } server = null; break; }
    }
  }
  if (!server) load();
  else {
    $("periodSel").hidden = true; $("serverBox").hidden = false;
    $("storeHint").textContent = "This class's game is saved online. Press Save game file at the end of every class anyway.";
    setSync("ok", "Saved online"); setInterval(poll, 3000);
  }
  render(); showTab("inbox"); showPending(); liveSync();
  setInterval(() => { renderMode(); renderLive(); }, 5000); // the backup panel turns on 20 s after no relay answers
}
// Country picker: a grid of buttons instead of a native drop-down (those vanish in some viewers).
function makePick(id) {
  const host = $(id); let val = "";
  const btn = el("button", { type: "button", className: "light" }), grid = el("div", { className: "pickgrid", hidden: true });
  host.append(btn, grid);
  Object.defineProperty(host, "value", { get: () => val, set: (v) => { val = v || ""; btn.textContent = (val ? cname(val) : "Choose a country") + " ▾"; } });
  btn.onclick = () => {
    grid.hidden = !grid.hidden;
    if (!grid.hidden) grid.replaceChildren(...sorted().map((c) => el("button", { type: "button", className: c === val ? "on" : "", textContent: cname(c), onclick: () => { host.value = c; grid.hidden = true; host.dispatchEvent(new Event("input")); } })));
  };
  document.addEventListener("click", (e) => { if (!host.contains(e.target)) grid.hidden = true; });
}
const cname = (c) => game.config.countries[c]?.name || c;
const sorted = () => Object.keys(game.config.countries).sort((a, b) => cname(a).localeCompare(cname(b)));
const amt = (o) => SunEngine.amountsText(o || {});
const chip = (k, text) => el("span", { className: "rc r-" + k, textContent: text || LABEL[k] });
for (const id of ["atkA", "atkD", "adjC", "oppC", "noteC"]) makePick(id);
$("noteC").value = "";
// ---------- small helpers ----------
function verdict(kind, text) { toast(text, kind === "bad"); }
function clearScan() {}
function showPending() {}

function describe(ev) {
  const s = ev.slip;
  switch (ev.type) {
    case "trade": return `${cname(s.c)} gives ${amt(s.give)} to ${cname(s.to)} and gets ${amt(s.get)}`;
    case "maint": return `${cname(s.c)} pays maintenance: ${amt(s.pay)}`;
    case "upgrade": return `${cname(s.c)} raises ${LABEL[s.eng]} from ${s.from} to ${s.to}, paying ${amt(s.pay)}`;
    case "offer": return `${cname(s.c)} pledges ${amt(s.give)} to Resolution ${s.res}`;
    case "directive": return `${cname(s.c)} directive${s.with.length ? " with " + s.with.map(cname).join(", ") : ""}, committing ${amt(s.give)}`;
  }
}
const SLIP_TYPE = { TRD: "trade", MNT: "maint", UPG: "upgrade", OFR: "offer", DIR: "directive" };
// ---------- tabs ----------
const TABS = [["inbox", "Inbox"], ["board", "Map & military"], ["status", "Turn status"], ["dir", "Directives"], ["res", "Resolutions"], ["log", "Log"], ["notes", "Notes"], ["demog", "Demographics"], ["setup", "Setup"]];
let tab = "inbox";
function showTab(id) { tab = id; for (const [t] of TABS) $("p-" + t).hidden = t !== id; [...$("tabs").children].forEach((b, i) => b.setAttribute("aria-selected", TABS[i][0] === id)); if (id === "board") renderMap(view.state); }
for (const [id, label] of TABS) $("tabs").append(el("button", { type: "button", role: "tab", textContent: label, onclick: () => showTab(id) }));

// ---------- next phase ----------
function nextPhase() {
  const st = view.state;
  const nx = SunEngine.PHASES[SunEngine.PHASES.indexOf(st.phase) + 1];
  const nextLabel = st.phase === "SPEND" || st.phase === "SETUP" ? (st.turn >= engine.settings.turns && st.phase === "SPEND" ? "end the game" : "start turn " + (st.turn + 1) + " (news and income)") : nx === "MAINT" && engine.settings.autoMaint ? "draw maintenance automatically and move to Spending" : "move to " + PHASE_LABEL[nx];
  let warn = "";
  if (st.phase === "MAINT") { const unpaid = sorted().filter((c) => st.countries[c].owed > 0 && !st.countries[c].paid && !st.countries[c].maintFailed); if (unpaid.length) warn = "\n\n" + unpaid.length + " countries haven't paid and will go into crisis:\n" + unpaid.map(cname).join(", "); }
  if (st.phase === "TRADE") { const open = Object.keys(st.offers).length; if (open) warn = "\n\n" + open + " trade(s) are still waiting for the partner's matching code. They expire when you move on."; const ready = inboxView().filter((r) => r.status === "ready").length; if (ready) warn += "\n\n" + ready + " code(s) in the inbox are ready but not applied yet."; }
  if (st.phase === "SPEND") { const open = Object.values(st.directives).filter((d) => !d.ruling).length; if (open) warn = "\n\n" + open + " directive(s) still have no ruling. Their resources stay held."; }
  if (!confirm("Ready to " + nextLabel + "?" + warn)) return;
  try { commit({ type: "advance" }); } catch (e) { alert(e.message); return; }
  snapshot("phase change");
  if (autoApply()) { const n = applyReady(); if (n) toast("Moved on, and applied " + n + " code(s) that were waiting for this phase."); }
}
$("next").onclick = nextPhase;

// Back one phase (Tillotson, Dec 10): undoes the last Next phase, including what it did by itself
// (income, maintenance, greenhouse gas), plus any actions recorded since. Inbox codes stay, ready to apply again.
$("back").onclick = () => {
  const live = game.events.filter((e) => !e.voided);
  const i = live.map((e) => e.type).lastIndexOf("advance"); if (i < 0) return;
  const before = engine.replay(live.slice(0, i)).state, now = view.state;
  const after = live.slice(i + 1);
  const where = (s) => s.phase === "SETUP" ? "Setup (before turn 1)" : "turn " + s.turn + ", " + PHASE_LABEL[s.phase];
  let msg = "Go back from " + where(now) + " to " + where(before) + "?\n\nWhatever the move did by itself (income, maintenance, greenhouse gas) is undone too.";
  if (after.length) msg += "\n\nThese " + after.length + " action(s) recorded since will also be undone:\n" + after.slice(0, 12).map((e) => "• " + evText(e)).join("\n") + (after.length > 12 ? "\n• …and " + (after.length - 12) + " more" : "") + "\n\nTheir codes stay in the inbox, so you can apply them again.";
  if (!confirm(msg)) return;
  for (const e of [...after].reverse()) voidEvent(e);
  voidEvent(live[i]);
};

// ---------- turn code ----------
// The engine's code plus what the Planner needs: the Form link, open resolutions, and which codes went through.
function turnCode() {
  const st = view.state, rows = inboxView();
  const thisTurn = new Set(game.events.filter((e) => !e.voided && e.slip && e.slip.turn === st.turn).map((e) => e.slip.id));
  const applied = [], rejected = [];
  for (const id of thisTurn) {
    if (!st.usedSlips[id] || st.offers[id]) continue;
    const ev = game.events.find((e) => !e.voided && e.slip?.id === id);
    if (ev.type === "trade" && !st.matched?.[id]) rejected.push(id); // offer expired with no match
    else applied.push(id);
  }
  for (const r of rows) if (r.slip?.turn === st.turn && ["error", "late", "fake", "bad"].includes(r.status) && r.slip?.id) rejected.push(r.slip.id);
  const mapJson = game.config.map ? JSON.stringify(game.config.map) : "";
  return SunCodes.stateCode(engine.stateCode(st), {
    formLink: game.config.formLink || "", room: liveOn() ? game.config.room : "", dais: liveOn() ? game.config.daisId : "", pins: pinsOn(),
    map: mapJson && mapJson.length < 1500 ? game.config.map : null,
    resolutions: Object.values(st.resolutions).filter((r) => !r.vote).map((r) => ({ n: r.n, title: r.title })),
    applied, open: Object.keys(st.offers), rejected: [...new Set(rejected)],
    mil: (st.units.length || Object.keys(st.provOwner).length || st.bases?.length) ? engine.milOf(st) : null,
    demog: engine.demogOf(st),
  });
}
async function copyTurnCode() {
  const code = turnCode();
  try { await navigator.clipboard.writeText(code); game.lastCopied = code; save(); render(); toast("Turn code copied. Paste it in the class Teams channel."); }
  catch { showTab("board"); $("codeBox").closest("details").open = true; $("codeBox").select(); toast("Copy the highlighted code with Ctrl+C.", true); game.lastCopied = code; save(); }
}
$("codeBtn").onclick = copyTurnCode;

// ---------- render ----------
const STEP = [["SETUP", "Setup"], ["NEWS", "News & income"], ["TRADE", "Trading"], ["SPEND", "Spending"]];
function render() {
  view = engine.replay(game.events);
  const st = view.state, S = engine.settings;
  $("hPeriod").textContent = period; $("hTurn").textContent = st.turn ? st.turn + " / " + S.turns : "–";
  const idx = STEP.filter(([p]) => p !== "SETUP" || st.turn === 0).findIndex(([p]) => p === (st.phase === "MAINT" ? "SPEND" : st.phase));
  $("steps").replaceChildren(...STEP.filter(([p]) => p !== "SETUP" || st.turn === 0).map(([p, label], i) => el("li", { className: i === idx ? "on" : i < idx || st.phase === "OVER" ? "done" : "", textContent: label })));
  $("hGhg").textContent = st.ghg; $("hGhgMax").textContent = S.ghgLimit;
  $("ghgMeter").firstElementChild.style.width = Math.min(100, 100 * st.ghg / S.ghgLimit) + "%"; $("ghgMeter").classList.toggle("hot", st.ghg >= 0.8 * S.ghgLimit);
  $("lostBanner").hidden = !st.lost; $("lostBanner").textContent = "Greenhouse gas reached " + S.ghgLimit + ". Everyone loses (Notes 89, 95, A7).";
  $("next").textContent = st.phase === "OVER" ? "Game over" : st.phase === "SETUP" ? "Start turn 1 ▸" : st.phase === "SPEND" ? (st.turn >= S.turns ? "End game ▸" : "Start turn " + (st.turn + 1) + " ▸") : st.phase === "TRADE" ? "Close trading ▸" : "Open trading ▸";
  $("next").disabled = st.phase === "OVER";
  $("back").disabled = !game.events.some((e) => !e.voided && e.type === "advance");
  const code = turnCode(); $("codeBox").value = code;
  const stale = st.phase !== "SETUP" && game.lastCopied !== code;
  $("codeBtn").classList.toggle("stale", stale); $("codeBtn").textContent = stale ? "● Copy turn code" : "Copied ✓";
  const offers = Object.values(st.offers); $("offersBox").hidden = !offers.length;
  $("offers").replaceChildren(...offers.map((o) => el("div", { className: "row" }, el("span", { className: "grow", textContent: `${cname(o.c)} → ${cname(o.to)}: gives ${amt(o.give)}, wants ${amt(o.get)}` + (offers.some((r) => r.c === o.to && r.to === o.c) ? ` ⚠ ${cname(o.to)} sent a trade with ${cname(o.c)} that doesn't match.` : "") }), el("button", { className: "light", textContent: "Cancel", onclick: () => commit({ type: "cancelOffer", offer: o.id }) }))));
  renderNow(st, stale); renderMode(); renderInbox(st); renderLive(); renderPins(); renderDevices(); renderBoard(st); if (tab === "board") renderMap(st); renderStatus(st); renderDirectives(st); renderResolutions(st); renderLog(); renderNotes(st); renderSetup(st);
  if (typeof renderDemog === "function") renderDemog(st);
  liveSync(); if (liveOn()) liveBroadcast(false);
}

// What to do now, step by step, for the phase we're in.
function renderNow(st, stale) {
  const rows = inboxView(), ready = rows.filter((r) => r.status === "ready").length, waiting = rows.filter((r) => r.status === "waiting").length;
  const sentN = sentBy(st).size, total = Object.keys(st.countries).length;
  const openDir = Object.values(st.directives).filter((d) => !d.ruling).length;
  const B = (text, fn, cls = "btn") => el("button", { type: "button", className: cls, textContent: text, onclick: fn });
  const step = (done, ...k) => el("li", { className: done ? "done" : "" }, ...k);
  let head, steps = [], acts = [];
  const lw = liveWorking();
  const codeStep = lw ? step(true, "Connected Planners get the new numbers by themselves. Copy the turn code to Teams only for anyone who isn't connected.") : step(!stale, "Copy the turn code and paste it in Teams.");
  if (st.phase === "SETUP") {
    head = "Before turn 1";
    steps = [step(lw, "Show the Dais code " + (liveOn() ? roomText() + " " : "") + "on the board: students type it into their Planner."), step(!!game.config.formLink, "Setup → paste the class Form's pre-filled link (the backup, once)."), step(false, "Check the starting numbers and settings in Setup."), step(false, "Press Start turn 1.")];
    acts = [B("Open Setup", () => showTab("setup")), B("Start turn 1 ▸", nextPhase, "btn primary")];
  } else if (st.phase === "NEWS") {
    head = "Turn " + st.turn + " · News and income";
    steps = [step(false, "Read the news for these five years. Income is already in."), codeStep, step(false, "Press Open trading. Students can start planning now.")];
    acts = [B(stale ? "Copy turn code" : "Copy turn code again", copyTurnCode, stale ? "btn go" : "btn"), B("Open trading ▸", nextPhase, "btn primary")];
  } else if (st.phase === "TRADE") {
    head = "Turn " + st.turn + " · Trading";
    steps = [step(false, "Students agree trades and press Send on their Planner (" + sentN + " of " + total + " have sent)."),
      step(false, "Near the cutoff: copy all Form responses in Excel and press Ctrl+V here." + (ready ? " " + ready + " ready to apply." : "")),
      step(false, "Press Close trading: maintenance is drawn and Spending opens." + (waiting ? " " + waiting + " spending code(s) are waiting for it." : ""))];
    acts = [ready ? B("Apply " + ready + " ready", () => { applyReady(); }, "btn go") : B("Paste responses", tryClipboard, "btn"), B("Close trading ▸", nextPhase, "btn primary")];
  } else if (st.phase === "SPEND" || st.phase === "MAINT") {
    head = "Turn " + st.turn + " · Spending";
    steps = [codeStep, step(false, "Paste the Form responses again for late upgrades, directives and offerings." + (ready ? " " + ready + " ready." : "")),
      step(!openDir, "Rule on directives" + (openDir ? " (" + openDir + " open)" : "") + " and record any votes."), step(false, st.turn >= engine.settings.turns ? "Press End game." : "Press Start turn " + (st.turn + 1) + ".")];
    acts = [stale ? B("Copy turn code", copyTurnCode, "btn go") : null, ready ? B("Apply " + ready + " ready", () => { applyReady(); }, "btn go") : null, openDir ? B("Directives (" + openDir + ")", () => showTab("dir")) : null, B((st.turn >= engine.settings.turns ? "End game" : "Start turn " + (st.turn + 1)) + " ▸", nextPhase, "btn primary")].filter(Boolean);
  } else { head = "Game over"; steps = [step(false, "Save the game file in Setup.")]; acts = [B("Copy final turn code", copyTurnCode)]; }
  $("nowText").replaceChildren(el("div", { className: "head", textContent: head }), el("ol", {}, ...steps));
  $("nowActs").replaceChildren(...acts);
}

// ---------- map & numbers ----------
const MAP_BY = [["plain", "Map"], ["status", "Status"], ["sent", "Who has sent"], ...TRADABLE.map((k) => [k, LABEL[k].split(" ")[0]])];
let mapBy = "plain";
function renderMap(st) {
  renderMapTools();
  $("mapBy").replaceChildren(...MAP_BY.map(([v, t]) => el("button", { type: "button", className: mapBy === v ? "on" : "", textContent: t, onclick: () => { mapBy = v; renderMap(view.state); } })));
  if (!root_has_map()) { $("map").replaceChildren(el("p", { className: "hint", textContent: "Map data missing." })); return; }
  const codes = sorted(), sent = sentBy(st), E = mapEdits();
  const max = TRADABLE.includes(mapBy) ? Math.max(1, ...codes.map((c) => st.countries[c].hold[mapBy])) : 0;
  const fill = mapBy === "plain" ? null : (c) => { const x = st.countries[c];
    if (max) return SunMap.scale(x.hold[mapBy], max);
    if (mapBy === "sent") return sent.has(c) ? "#6fd16a" : "#f2d27a";
    return x.crisis ? "#ff8f7a" : x.occupiedBy ? "#d9a2ff" : SunMap.LAND; };
  SunMap.draw($("map"), { codes, fill, edits: E, nameOf: cname, selected: mapMode === "region" ? mapSel : null,
    label: (c) => c, title: (c) => cname(c) + " · " + (game.config.countries[c].player || "") + "\n" + ALL.map((k) => LABEL[k] + " " + st.countries[c].hold[k]).join(", ") + (st.countries[c].crisis ? "\nIn crisis" : ""),
    badge: (c) => mapBy === "sent" && sent.has(c) ? { text: String(sent.get(c)), cls: "ok" } : st.countries[c].crisis && mapBy !== "sent" ? { text: "!", cls: "bad" } : null,
    onPick: (c) => { if (mapMode === "region") { mapSel = c; renderMap(view.state); } else if (mapMode === "view") { mapSel = c; renderMap(view.state); } },
    onMap: mapMode === "marker" ? (x, y) => { const id = "m" + Date.now().toString(36); mapSel = id; mapChange((M) => M.markers.push({ id, x, y, type: markerType })); }
      : mapMode === "area" ? (x, y) => { mapDraft.push([x, y]); renderMap(view.state); } : null,
    onMarker: mapMode === "marker" ? (m) => { mapSel = m.id; markerType = m.type; renderMap(view.state); } : null,
    dragMarkers: mapMode === "marker", onMarkerMove: (m, x, y) => mapChange(() => { m.x = x; m.y = y; }),
    onArea: mapMode === "area" ? (a) => { mapSel = a.id; mapDraft = []; renderMap(view.state); } : null,
    draft: mapMode === "area" ? mapDraft : null,
    provinces: true, mil: { o: st.provOwner, u: st.units, b: st.bases }, mine: null,
    onProv: mapMode === "troops" ? (p, own) => troopProv(p, own) : null, selProv: mapMode === "troops" ? troopSel.prov : null,
    targetProv: mapMode === "troops" ? troopSel.target : null, selUnit: mapMode === "troops" ? troopSel.unit : null,
    onUnit: mapMode === "troops" ? (u) => { troopSel = { unit: u.id }; renderMap(view.state); } : null,
    outposts: engine.mil.rules.outposts, selCity: mapMode === "troops" ? troopSel.city : null, selOutpost: mapMode === "troops" ? troopSel.outpost : null,
    onCity: mapMode === "troops" ? (t) => { troopSel = { city: t.n }; renderMap(view.state); } : null,
    onBase: mapMode === "troops" ? (b, t) => { troopSel = { city: t.n }; renderMap(view.state); } : null,
    onOutpost: mapMode === "troops" ? (o) => { troopSel = { outpost: o.id }; renderMap(view.state); } : null });
  // In area mode, clicks on countries add points too.
  if (mapMode === "area" || mapMode === "marker") $("map").querySelectorAll(".ctry").forEach((g) => g.style.pointerEvents = "none");
  $("mapLegend").replaceChildren(...(max ? [el("span", {}, el("i", { style: "background:" + SunMap.scale(0, max) }), "0"), el("span", {}, el("i", { style: "background:" + SunMap.scale(max, max) }), max + " " + LABEL[mapBy])]
    : mapBy === "sent" ? [["#6fd16a", "Sent this turn (number of codes)"], ["#f2d27a", "Nothing yet"]].map(([c, t]) => el("span", {}, el("i", { style: "background:" + c }), t))
    : mapBy === "status" ? [[SunMap.LAND, "Normal"], ["#ff8f7a", "In crisis"], ["#d9a2ff", "Occupied"]].map(([c, t]) => el("span", {}, el("i", { style: "background:" + c }), t))
    : [el("span", { textContent: "Scroll to zoom, drag to move. Striped = held by another country." })]));
  if (mapMode === "view" && mapSel && st.countries[mapSel]) {
    const c = mapSel, x = st.countries[c];
    $("mapSide").replaceChildren(el("h2", {}, SunCodes.flagEl(c), " " + cname(c)), el("div", { className: "hint", textContent: game.config.countries[c].player || "" }), x.crisis ? el("span", { className: "tag bad", textContent: "Crisis through turn " + x.crisisUntil }) : null,
      el("table", {}, ...ALL.map((k) => el("tr", {}, el("td", {}, chip(k)), el("td", { className: "r", textContent: x.hold[k] }), el("td", { className: "hint", textContent: ENGINES[k] ? "Lv " + x.levels[k] : "" })))),
      el("div", { className: "row" }, el("button", { className: "go", type: "button", textContent: "⚔ Attack " + cname(c), onclick: () => { atkMap = null; atkDir = null; $("atkD").value = c; if ($("atkA").value === c) $("atkA").value = ""; atkFill(); $("atkBox").scrollIntoView({ behavior: "smooth" }); toast("Now pick the attacker in the attack box."); } }),
        el("button", { className: "light", type: "button", textContent: "Troops & attacks", onclick: () => { mapMode = "troops"; mapSel = null; renderMap(view.state); } })));
  } else renderMapSide(st);
}
const root_has_map = () => typeof SUN_MAP !== "undefined";
function renderBoard(st) {
  // Same look as the Planner's world table: each number sits in a cell tinted with its resource's color.
  const eng = Object.keys(ENGINES);
  const head = el("thead", {}, el("tr", {}, el("th", { className: "cn", textContent: "Country" }), ...ALL.map((k) => el("th", { className: "rcol" }, chip(k, LABEL[k].split(" ")[0]))), ...eng.map((k) => el("th", { className: "rcol lv", title: LABEL[k] + " engine level" }, chip(k, "Lv")))));
  const body = el("tbody");
  for (const c of sorted()) {
    const x = st.countries[c];
    body.append(el("tr", { className: x.crisis ? "crisis" : "" }, el("td", { className: "cn" }, SunCodes.flagEl(c), " " + cname(c), x.crisis ? el("span", { className: "tag bad", style: "margin-left:6px", textContent: "crisis to turn " + x.crisisUntil }) : null),
      ...ALL.map((k) => el("td", { className: "rcol", style: "--t:var(--r-" + k + ")" }, el("span", { textContent: x.hold[k] }))),
      ...eng.map((k) => el("td", { className: "rcol lv" }, el("span", { textContent: x.levels[k] })))));
  }
  $("board").replaceChildren(el("table", { id: "boardTbl" }, head, body));
}
$("bigBoard").onchange = () => $("p-board").classList.toggle("proj", $("bigBoard").checked);
function renderStatus(st) {
  const sent = sentBy(st), devs = devicesThisTurn(st);
  const t = el("table", {}, el("tr", {}, ...["Country", "Player", "Sent this turn", "Maintenance owed", "Paid", "Levels raised", "Directive", "Crisis"].map((h) => el("th", { className: "l", textContent: h }))));
  for (const c of sorted()) {
    const x = st.countries[c];
    const paid = x.paid ? el("span", { className: "tag ok", textContent: amt(x.paid) }) : x.maintFailed ? el("span", { className: "tag bad", textContent: "couldn't pay · took " + amt(x.drawn) }) : x.owed ? el("span", { className: "tag warn", textContent: "not yet" }) : "–";
    t.append(el("tr", {}, el("td", { className: "l" }, SunCodes.flagEl(c), " " + cname(c)), el("td", { className: "l", textContent: game.config.countries[c].player || "" }), el("td", { className: "l" }, sent.has(c) ? el("span", { className: "tag ok", textContent: sent.get(c) + " code(s)" }) : el("span", { className: "tag warn", textContent: "nothing yet" }), devs.has(c) ? el("span", { className: "hint", textContent: " · device " + [...devs.get(c)].join(", ") }) : null, devs.get(c)?.size > 1 ? el("span", { className: "tag warn", style: "margin-left:6px", textContent: devs.get(c).size + " devices" }) : null), el("td", { className: "l", textContent: x.owed || "–" }), el("td", { className: "l" }, paid), el("td", { className: "l", textContent: x.raised + " / " + engine.settings.maxLevelsPerTurn }), el("td", { className: "l", textContent: x.directive ? "used" : "–" }), el("td", { className: "l" }, x.crisis ? el("span", { className: "tag bad", textContent: "Crisis through turn " + x.crisisUntil + (Object.keys(x.causes || {}).length ? " (" + Object.keys(x.causes).map((k) => SunEngine.CAUSE_LABEL[k] || k).join(", ") + ")" : "") + (x.occupiedBy ? " · occupied by " + cname(x.occupiedBy) : "") }) : "–", x.crisis ? el("button", { className: "light", textContent: "End crisis", title: "Dais ruling: the cause has stopped", onclick: () => { try { commit({ type: "endCrisis", c }); } catch (e) { alert(e.message); } } }) : null, x.occupiedBy ? el("button", { className: "light", textContent: cname(x.occupiedBy) + " has left", onclick: () => { try { commit({ type: "withdraw", c }); } catch (e) { alert(e.message); } } }) : null)));
  }
  const notes = el("ul", { className: "notes" }, ...st.notes.slice(-15).reverse().map((n) => el("li", { textContent: n })));
  const rows = [];
  for (const c of sorted()) for (const e of st.countries[c].crisisLog) rows.push({ c, ...e });
  rows.sort((a, b) => b.turn - a.turn);
  const clog = el("table", {}, el("tr", {}, ...["Turn", "Country", "What happened"].map((h) => el("th", { className: "l", textContent: h }))),
    ...rows.map((r) => el("tr", { className: r.ended ? "" : "crisis" }, el("td", { className: "l", textContent: r.turn }), el("td", { className: "l", textContent: cname(r.c) }), el("td", { className: "l", textContent: r.ended ? "Out of crisis" : (r.continued ? "Crisis continues: " : "Into crisis: ") + r.why }))));
  $("status").replaceChildren(t, el("h2", { textContent: "Crisis log", style: "margin-top:14px" }), rows.length ? clog : el("p", { className: "hint", textContent: "No crises yet." }), el("h2", { textContent: "Recent events", style: "margin-top:14px" }), notes);
}

// ---------- student emails ----------
// Sender check (Tillotson chose it Dec 10): the Form records each responder's school login. A code for a country
// must come from that country's saved email. Rows from anyone else are held back for the dais to look at.
const EMAIL_RE = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const emails = () => game.config.emails || {};
const formEmailToo = () => game.config.formEmailToo !== false; // R3, default on: Form rows need the student's own email, PIN or not
function emailCheck(line, c) {
  const want = (emails()[c] || "").toLowerCase();
  if (!want) return { ok: true, checked: false };
  const found = [...line.matchAll(EMAIL_RE)].map((m) => m[0].toLowerCase());
  if (!found.length) return { ok: false, why: "this row has no sign-in email. Turn on Record name in that Form." };
  if (found.includes(want)) return { ok: true, checked: true };
  const owner = Object.entries(emails()).find(([, e]) => found.includes(String(e).toLowerCase()));
  return { ok: false, why: "sent from " + found[0] + (owner ? " (" + cname(owner[0]) + "'s student)" : "") + ", but " + cname(c) + "'s student is " + want + "." };
}
function matchCountry(label) {
  const t = label.trim().toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim(); if (!t) return null;
  const C = game.config.countries;
  return Object.keys(C).find((c) => c.toLowerCase() === t) || Object.keys(C).find((c) => (C[c].name || "").toLowerCase() === t) || Object.keys(C).find((c) => (C[c].player || "").toLowerCase() === t) || null;
}
function renderEmails() {
  const E = emails(), missing = sorted().filter((c) => !E[c]);
  $("emailList").replaceChildren(el("table", {}, ...sorted().map((c) => el("tr", {}, el("td", { className: "l", textContent: cname(c) }), el("td", { className: "l", textContent: game.config.countries[c].player || "" }), el("td", { className: "l", textContent: E[c] || "– not set (not checked)" })))));
  $("formEmailToo").checked = formEmailToo();
  $("emailNote").textContent = Object.keys(E).length ? (missing.length ? missing.length + " countries have no email yet, so their rows aren't checked." : "Every country has an email. All Form rows are checked.") : "Optional. With none saved, Form rows are taken as they come.";
}
$("formEmailToo").onchange = () => { game.config.formEmailToo = $("formEmailToo").checked; save(); if (autoApply()) applyReady(); render(); };
$("emailSave").onclick = () => {
  const E = { ...emails() }, bad = [];
  for (const line of $("emailIn").value.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = line.match(EMAIL_RE); if (!m) { if (/[@]/.test(line)) bad.push(line.trim() + " (email not readable)"); continue; } // template lines left blank are skipped
    const rest = line.replace(m[0], "");
    const parts = rest.split(/[,;\t]+/).map((x) => x.trim()).filter(Boolean);
    let c = null;
    for (const part of [rest.replace(/[,;\t]+/g, " "), ...parts]) { c = matchCountry(part); if (c) break; }
    if (!c) { // a roster export like "Oh, Alex" or "Alex Oh (Period 3)": match a student name inside the line, if only one fits
      const words = " " + rest.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ") + " ";
      const hits = Object.keys(game.config.countries).filter((k) => { const pl = (game.config.countries[k].player || "").toLowerCase().trim(); return pl && pl.split(/\s+/).every((w) => words.includes(" " + w + " ")); });
      if (hits.length === 1) c = hits[0];
    }
    if (!c) { bad.push(line.trim() + " (country or student not found)"); continue; }
    E[c] = m[0].toLowerCase();
  }
  game.config.emails = E; save(); renderEmails();
  $("emailIn").value = bad.join("\n");
  if (bad.length) $("emailNote").textContent = "Saved the rest. Check the lines left in the box: " + bad.length + " couldn't be matched.";
};
// Forms workflow (Tillotson, Dec 9): every row with a Player app code becomes the matching action, in order.
// ---------- inbox: every code that came in from the Form ----------
// Codes are kept in the game file (game.inbox), so a sheet pasted early still counts later: a spending code sent
// during Trading waits, and applies in Spending. Each code is applied once; pasting the whole sheet again is safe.
const inbox = () => (game.inbox ||= []);
const autoApply = () => game.config.autoApply !== false;
const pinFor = (c) => (game.config.pins || {})[c] || "";
const PHASE_ORDER = ["SETUP", "NEWS", "TRADE", "MAINT", "SPEND", "OVER"];
let ivCache = { view: null, n: -1, rows: [] };
function emailCheckList(found, c) {
  const want = (emails()[c] || "").toLowerCase();
  if (!want) return { ok: true, checked: false };
  if (!found.length) return { ok: false, why: "this row has no sign-in email. Turn on Record name in the Form." };
  if (found.includes(want)) return { ok: true, checked: true };
  const owner = Object.entries(emails()).find(([, e]) => found.includes(String(e).toLowerCase()));
  return { ok: false, why: "sent from " + found[0] + (owner ? " (" + cname(owner[0]) + "'s student)" : "") + ", but " + cname(c) + "'s student is " + want + "." };
}
function inboxView() {
  if (ivCache.view === view && ivCache.n === inbox().length && ivCache.emails === JSON.stringify(emails()) + JSON.stringify(game.config.pins || 0) + formEmailToo()) return ivCache.rows;
  const st = view.state; let trial = JSON.parse(JSON.stringify(st));
  const rows = inbox().map((x) => {
    const r = { ...x };
    let slip; try { slip = SunEngine.parseSlip(x.code, pinFor); } catch (e) { r.status = "bad"; r.error = e.message; return r; }
    if (!slip) { r.status = "bad"; r.error = "Not a SUN code."; return r; }
    r.slip = slip; r.c = slip.c;
    r.ev = { type: SLIP_TYPE[slip.kind], slip, text: slip.kind === "DIR" ? (slip.say || undefined) : undefined };
    if (game.config.period && slip.period !== game.config.period) { r.status = "other"; return r; }
    if (!game.config.countries[slip.c]) { r.status = "bad"; r.error = "Unknown country " + slip.c + "."; return r; }
    if (st.usedSlips[slip.id]) {
      r.status = slip.kind === "TRD" ? (st.offers[slip.id] ? "partner" : st.matched?.[slip.id] ? "done" : "expired") : "done";
      if (r.status === "expired") r.error = "No matching trade from " + cname(slip.to) + " came in before trading closed.";
      return r;
    }
    const lock = x.live && devHold(slip.c, x.dev || "?");
    if (lock) { r.status = lock; r.error = lock === "held" ? "New device " + (x.dev || "?") + ", waiting for your OK." : "Device " + (x.dev || "?") + " is blocked for " + cname(slip.c) + "."; return r; }
    if (slip.turn < st.turn) { r.status = "old"; return r; }
    if (slip.turn > st.turn) { r.status = "error"; r.error = "Made for turn " + slip.turn + ", but it's turn " + st.turn + "."; return r; }
    const need = PHASE_ORDER.indexOf(SunEngine.SLIP_PHASE[slip.kind]), now = PHASE_ORDER.indexOf(st.phase);
    if (now < need) { r.status = "waiting"; r.error = "Applies in " + PHASE_LABEL[SunEngine.SLIP_PHASE[slip.kind]].split(" (")[0] + "."; return r; }
    if (now > need) { r.status = "late"; r.error = (slip.kind === "TRD" ? "Trading" : PHASE_LABEL[SunEngine.SLIP_PHASE[slip.kind]]) + " is over for this turn."; return r; }
    // R3: a Form row carries the sender's sign-in email, so it must match even when the code is PIN-signed.
    const formRow = !x.live && (x.emails || []).length > 0, bothOn = formEmailToo() && formRow && emails()[slip.c];
    const chk = bothOn ? emailCheckList(x.emails, slip.c) : slip.signed ? { ok: true, checked: true } : x.live && pinsOn() ? { ok: false, why: "sent live without " + cname(slip.c) + "'s PIN." } : emailCheckList(x.emails || [], slip.c);
    if (!chk.ok) { r.status = "fake"; r.error = bothOn ? "Came from someone else's email: " + chk.why : chk.why; return r; }
    r.checked = chk.checked;
    const before = JSON.stringify(trial);
    try { engine.apply(trial, { ...r.ev, id: "trial" }); r.status = "ready"; }
    catch (e) { trial = JSON.parse(before); r.status = "error"; r.error = e.message; }
    return r;
  });
  ivCache = { view, n: inbox().length, emails: JSON.stringify(emails()) + JSON.stringify(game.config.pins || 0) + formEmailToo(), rows };
  return rows;
}
function applyReady() {
  const ready = inboxView().filter((r) => r.status === "ready");
  let n = 0; batching = true;
  try { for (const r of ready) { try { commit({ ...r.ev }); n++; } catch (e) { console.warn("[SUN dais] not applied", r.slip.id, e.message); } } }
  finally { batching = false; render(); }
  if (n) toast("Applied " + n + " code(s)."); return n;
}
$("applyBtn").onclick = applyReady;
$("autoApply").onchange = () => { game.config.autoApply = $("autoApply").checked; save(); if ($("autoApply").checked) applyReady(); render(); };

// Rows of cells (from a paste, an .xlsx or a .csv) into the inbox.
function intake(rows, source, opts = {}) {
  const known = new Set(inbox().map((x) => x.sid)); let added = 0, found = 0;
  for (const row of rows) {
    const cells = row.map((x) => String(x ?? ""));
    const line = cells.join("\t"); const codes = SunCodes.findSlips(line);
    if (!codes.length) continue;
    const mails = [...line.matchAll(EMAIL_RE)].map((m) => m[0].toLowerCase());
    const who = cells.filter((x) => x.trim().length > 2 && !x.includes("SUN1|") && !/@/.test(x) && !/^\s*\d{1,4}[\/.-]\d{1,2}[\/.-]\d{1,4}/.test(x) && !/^\s*[\d.]+\s*$/.test(x)).map((x) => x.trim()).join(" · ");
    for (const code of codes) {
      found++;
      let sid = code; try { sid = SunEngine.parseSlip(code)?.id || code; } catch {}
      if (known.has(sid)) continue; known.add(sid);
      inbox().push({ sid, code, emails: mails, who: opts.live ? "live" : who.slice(0, 80), live: !!opts.live || undefined, dev: opts.live ? opts.dev || "?" : undefined, got: new Date().toISOString() }); added++;
      if (opts.live) noteDevice(code, opts.dev || "?");
    }
  }
  if (opts.live) { if (added) { save(); if (autoApply()) applyReady(); else render(); } return added; }
  if (!found) { toast("No Planner codes found in what you pasted" + (source ? " (" + source + ")" : "") + ".", true); return; }
  save();
  let applied = 0; if (autoApply()) applied = applyReady(); else render();
  toast(added ? added + " new code(s) in the inbox" + (applied ? ", " + applied + " applied" : "") + "." : "Nothing new: all " + found + " code(s) were already in the inbox.");
  showTab("inbox");
}
const editable = (t) => t && (t.closest("input, textarea, [contenteditable=true]") && t.id !== "manualIn");
document.addEventListener("paste", (e) => {
  if (editable(e.target)) return;
  const text = e.clipboardData?.getData("text") || "";
  if (!text.includes("SUN1|")) return;
  e.preventDefault();
  const json = SunCodes.readActionsJson(text); // { "app": "sun-actions", "codes": [...] } pasted as it is
  intake(json ? [[json.join(" ")]] : XlsxLite.readCsv(text), "paste");
});
$("manualAdd").onclick = () => { const t = $("manualIn").value; if (!t.trim()) return; intake(XlsxLite.readCsv(t), "typed"); $("manualIn").value = ""; };
async function tryClipboard() {
  try { const t = await navigator.clipboard.readText(); if (t && t.includes("SUN1|")) { intake(XlsxLite.readCsv(t), "clipboard"); return; } toast("The clipboard has no Planner codes. Copy the Form responses in Excel first.", true); }
  catch { toast("Press Ctrl+V on this page to paste.", false); showTab("inbox"); $("drop").focus(); }
}
$("pasteTry").onclick = tryClipboard;
async function readFile(f) {
  if (/\.json$/i.test(f.name)) { // a game file, or Planner codes saved as JSON
    const text = await f.text(); let o = null; try { o = JSON.parse(text); } catch {}
    if (o && o.app === "sun-actions") { intake([[(o.codes || []).join(" ")]], f.name); return; }
    if (o && (o.app === "sun-dais-game" || (o.config && Array.isArray(o.events)))) { await openGameFile(f, text); return; }
    toast("That .json isn't a SUN game file.", true); return;
  }
  try {
    const rows = /\.xlsx$/i.test(f.name) ? await XlsxLite.readXlsx(await f.arrayBuffer()) : XlsxLite.readCsv(await f.text());
    intake(rows, f.name);
  } catch (e) { toast("Couldn't read " + f.name + ": " + e.message, true); }
}
$("fileIn").onchange = (e) => { const f = e.target.files[0]; if (f) readFile(f); e.target.value = ""; };
for (const ev of ["dragenter", "dragover"]) document.addEventListener(ev, (e) => { e.preventDefault(); $("drop").classList.add("over"); });
for (const ev of ["dragleave", "drop"]) document.addEventListener(ev, (e) => { e.preventDefault(); if (ev === "drop" || e.target === document.documentElement) $("drop").classList.remove("over"); });
document.addEventListener("drop", (e) => { const f = e.dataTransfer?.files?.[0]; if (f) { readFile(f); return; } const t = e.dataTransfer?.getData("text"); if (t && t.includes("SUN1|")) intake(XlsxLite.readCsv(t), "drop"); });

// Countries that sent anything this turn (from the inbox), with how many codes.
function sentBy(st) {
  const m = new Map();
  for (const r of inboxView()) if (r.slip && r.slip.turn === st.turn && r.status !== "other" && !["fake", "held", "blocked"].includes(r.status)) m.set(r.c, (m.get(r.c) || 0) + 1);
  return m;
}
const INBOX_TAG = { ready: ["Ready", "accent"], waiting: ["Waiting for its phase", "info"], done: ["Applied ✓", "ok"], partner: ["Waiting for partner", "warn"], expired: ["Trade expired", "bad"], error: ["Can't apply", "bad"], late: ["Too late", "bad"], fake: ["Wrong sender", "bad"], held: ["New device", "warn"], blocked: ["Blocked device", "bad"], bad: ["Damaged code", "bad"], old: ["Earlier turn", "info"], other: ["Other class", "info"] };
const FILTERS = [["todo", "Needs a look"], ["now", "This turn"], ["all", "Everything"]];
let inboxFilter = "now";
function renderInbox(st) {
  $("autoApply").checked = autoApply();
  const rows = inboxView();
  const count = (s) => rows.filter((r) => r.status === s).length;
  const ready = count("ready");
  $("applyBtn").disabled = !ready; $("applyBtn").textContent = ready ? "Apply " + ready + " ready code" + (ready > 1 ? "s" : "") : "Nothing ready to apply";
  $("applyHint").textContent = count("waiting") ? count("waiting") + " waiting for a later phase" : "";
  const problems = rows.filter((r) => ["error", "late", "fake", "held", "bad", "expired"].includes(r.status) && (!r.slip || r.slip.turn === st.turn));
  $("inboxSum").replaceChildren(...(problems.length ? [el("div", { className: "msg bad", textContent: problems.length + " code(s) can't be applied. Read them out so those players can fix their plan and send again." })] : []));
  $("inboxCount").textContent = rows.length ? rows.filter((r) => r.slip?.turn === st.turn).length + " this turn · " + rows.length + " in all" : "";
  $("inboxFilter").replaceChildren(...FILTERS.map(([v, t]) => el("button", { type: "button", className: inboxFilter === v ? "on" : "", textContent: t, onclick: () => { inboxFilter = v; renderInbox(view.state); } })));
  const shown = rows.map((r, i) => ({ r, i })).filter(({ r }) => inboxFilter === "all" ? true : inboxFilter === "todo" ? ["error", "late", "fake", "held", "bad", "expired", "ready", "partner"].includes(r.status) && (!r.slip || r.slip.turn === st.turn) : (!r.slip || r.slip.turn === st.turn) && r.status !== "other").reverse();
  const devs = devicesThisTurn(st);
  $("inboxRows").replaceChildren(...(shown.length ? shown.map(({ r }) => {
    const [label, cls] = INBOX_TAG[r.status] || [r.status, "info"];
    const actions = [];
    if (r.status === "held") actions.push(el("button", { className: "go", type: "button", textContent: "Approve device", onclick: () => devSet(r.c, r.dev || "?", "ok") }), el("button", { className: "light", type: "button", textContent: "Block", onclick: () => devSet(r.c, r.dev || "?", "block") }));
    if (r.status === "fake") actions.push(el("button", { className: "light", type: "button", textContent: "Apply anyway", onclick: () => { try { commit({ ...r.ev }); } catch (e) { alert(e.message); } } }));
    if (["bad", "error", "late", "old", "other", "expired", "blocked"].includes(r.status)) actions.push(el("button", { className: "light", type: "button", textContent: "Remove", onclick: () => { game.inbox = inbox().filter((x) => x.sid !== r.sid); save(); render(); } }));
    return el("tr", { className: r.status === "done" ? "done" : "" },
      el("td", {}, el("span", { className: "tag " + cls, textContent: label })),
      el("td", {}, r.c ? SunCodes.flagEl(r.c) : "", " ", el("b", { textContent: r.c ? cname(r.c) : "?" }), r.live ? el("span", { className: "hint", textContent: " · device " + (r.dev || "?") }) : null, r.c && r.live && (devs.get(r.c)?.size || 0) > 1 ? el("span", { className: "tag warn", style: "margin-left:6px", textContent: devs.get(r.c).size + " devices" }) : null, el("div", { className: "hint", textContent: r.live ? "live" : r.who || (r.emails || [])[0] || "" })),
      el("td", {}, r.ev ? describe(r.ev) : el("code", { textContent: r.code.slice(0, 60) }), r.slip?.kind === "DIR" && r.slip.say ? el("div", { className: "hint", textContent: "“" + r.slip.say + "”" }) : null, r.error ? el("div", { style: (r.status === "waiting" ? "color:var(--muted)" : "color:var(--bad)") + ";font-size:13px", textContent: r.error }) : null),
      el("td", { className: "r" }, ...actions));
  }) : [el("tr", {}, el("td", { className: "hint", textContent: "Nothing here yet. Paste the Form responses (Ctrl+V) when students have sent their plans." }))]));
  const sent = sentBy(st);
  $("sentGrid").replaceChildren(...sorted().map((c) => el("div", { className: sent.has(c) ? "yes" : "" }, SunCodes.flagEl(c), el("span", { textContent: cname(c) }), el("small", { textContent: sent.has(c) ? "✓ " + sent.get(c) : (game.config.countries[c].player || "") }))));
}

let toastT;
function toast(text, bad) { document.querySelector(".toast")?.remove(); const t = el("div", { className: "toast" + (bad ? " bad" : ""), textContent: text, role: "status" }); document.body.append(t); clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 4500); }

// ---------- class Form link ----------
$("formLinkSave").onclick = () => {
  const v = $("formLinkIn").value.trim();
  if (v && !/^https:\/\//i.test(v)) { $("formLinkNote").textContent = "That doesn't look like a link. It should start with https://"; return; }
  game.config.formLink = v; save(); render();
  $("formLinkNote").textContent = !v ? "Link removed." : SunCodes.formLinkHasCode(v) ? "Saved ✓ Planners will open the Form already filled in." : "Saved. This link has no CODE answer in it, so students will paste their codes into the Form themselves. Use Get pre-filled URL with the answer CODE to save them that step.";
};
$("formLinkTest").onclick = () => {
  const v = $("formLinkIn").value.trim() || game.config.formLink; if (!v) { $("formLinkNote").textContent = "Paste the link first."; return; }
  const u = SunCodes.formUrl(v, "SUN1|TEST|this-is-a-test");
  window.open(u || v, "_blank", "noopener");
  $("formLinkNote").textContent = u ? "A test opened in a new tab. The code question should already say SUN1|TEST|this-is-a-test. Don't submit it." : "Opened the Form. There's no CODE answer in this link, so nothing is filled in.";
};

// ---------- map editor (Map tab) ----------
// The dais can rename regions, mark who holds a region, place markers and draw areas. Edits go to every Planner
// with the next turn code (if they fit) and right away over the live link.
const mapEdits = () => (game.config.map ||= { regions: {}, markers: [], areas: [] });
let mapMode = "view", mapSel = null, mapDraft = [], markerType = "city", mapUndo = [];
function mapChange(fn) {
  mapUndo.push(JSON.stringify(mapEdits())); if (mapUndo.length > 40) mapUndo.shift();
  fn(mapEdits()); game.config.map.ver = (game.config.map.ver || 0) + 1; save(); render();
}
const MAP_MODES = [["view", "View"], ["troops", "Troops & attacks"], ["region", "Edit regions"], ["marker", "Add markers"], ["area", "Draw areas"]];
function renderMapTools() {
  $("mapMode").replaceChildren(...MAP_MODES.map(([v, t]) => el("button", { type: "button", className: mapMode === v ? "on" : "", textContent: t, onclick: () => { mapMode = v; mapSel = null; mapDraft = []; troopSel = {}; renderMap(view.state); } })));
  $("mapUndo").disabled = !mapUndo.length;
}
$("mapUndo").onclick = () => { const prev = mapUndo.pop(); if (!prev) return; game.config.map = JSON.parse(prev); save(); render(); };
function countryButtons(cur, onPick, allowNone) {
  return el("div", { className: "minigrid" }, ...(allowNone ? [el("button", { type: "button", className: !cur ? "on" : "", textContent: "Nobody", onclick: () => onPick("") })] : []),
    ...sorted().map((c) => el("button", { type: "button", className: cur === c ? "on" : "", title: cname(c), onclick: () => onPick(c) }, SunCodes.flagEl(c), " " + c)));
}
// ---------- troops on the map (Dec 11): battalions of five types in provinces, bases in cities, mercenary outposts ----------
// Units are made of Military tokens and come from bases (army: infantry, tanks at level 2; air: aircraft; naval: warships,
// submarines at level 2). Mercenaries are hired at outposts for resources. The numbers live in SunEngine.MIL
// (settings.mil overrides them); rule checks can be overruled by the dais.
let troopSel = {}; // { prov } | { unit } | { unit, target } an attack lined up | { city } | { outpost, hirer }
const provHome = (id) => String(id).split("-")[0];
const provName = (id) => { const p = SunMap.prov(id); return p ? (p.name || id) + " (" + id + ")" : id; };
const freeMil = (st, c) => engine.mil.free(st, c);
const MILR = () => engine.mil.rules;
const unitLabel = (t) => MILR().units[t]?.label || SunMap.UNIT_LABEL[t] || t;
const canPay = (st, c, cost) => Object.entries(cost || {}).every(([k, v]) => st.countries[c].hold[k] >= v);
const SHORT = { G: "goods", E: "energy", T: "tech", F: "food", D: "Military", W: "manpower", L: "land" };
const shortAmt = (o) => Object.entries(o || {}).filter(([, v]) => v).map(([k, v]) => v + " " + SHORT[k]).join(", ") || "free";
const timesAmt = (o, k) => Object.fromEntries(Object.entries(o || {}).map(([a, v]) => [a, v * k]));
const RULE = " (The dais can overrule this.)";
const tryCommit = (ev) => { try { commit(ev); return true; } catch (e) { alert(e.message.replace(RULE, "")); return false; } };
// Rule checks (movement, a base's limit, an outpost's supply, coast) can be overruled: ask, then commit with override.
function tryRule(ev) {
  try { commit(ev); return true; } catch (e) {
    if (!e.message.includes(RULE)) { alert(e.message); return false; }
    if (!confirm(e.message.replace(RULE, "") + "\n\nOverrule the rule and do it anyway (dais ruling)?")) return false;
    const { id, time, ...rest } = ev; return tryCommit({ ...rest, override: true });
  }
}
function troopProv(p, own) {
  const st = view.state, u = troopSel.unit && st.units.find((v) => v.id === troopSel.unit);
  const n = u && troopSel.moveN && troopSel.moveN < u.n ? troopSel.moveN : undefined;
  if (u && own === u.c) { if (tryRule({ type: "move", unit: u.id, to: p.id, n })) troopSel = { unit: u.id }; return; } // move there
  if (u && own !== u.c) {
    const dom = MILR().units[u.type]?.domain || "land", empty = !st.units.some((v) => v.prov === p.id && v.c !== u.c);
    if (empty && dom === "land") { // nobody defends it: march in and occupy
      if (!confirm(cname(u.c) + "'s " + unitLabel(u.type).toLowerCase() + " occupy " + provName(p.id) + " (held by " + cname(own) + ", no troops there)?")) return;
      if (tryRule({ type: "move", unit: u.id, to: p.id, n })) troopSel = { unit: u.id }; return;
    }
    if (empty && dom === "sea" && engine.mil.coastal(p.id)) { // sail into the waters off it (ships don't take land)
      if (!confirm(cname(u.c) + "'s " + unitLabel(u.type).toLowerCase() + " sail to the coast of " + provName(p.id) + "? Ships can't take a province; to clear defenders, record an attack.")) return;
      if (tryRule({ type: "move", unit: u.id, to: p.id, n })) troopSel = { unit: u.id }; return;
    }
    troopSel = { unit: u.id, target: p.id }; renderMap(st); return;
  }
  troopSel = { prov: p.id }; renderMap(st);
}
function lineUpAttack(u, target, all) {
  const st = view.state, own = engine.ownerOf(st, target);
  const us = all ? st.units.filter((v) => v.c === u.c && v.prov === u.prov) : [u];
  atkDir = null; $("atkA").value = u.c; $("atkD").value = own; $("atkN").value = Math.min(st.countries[u.c].hold.D, us.reduce((t, v) => t + v.n, 0));
  $("atkHome").checked = !!SunMap.prov(target)?.cap && provHome(target) === own; atkMap = { units: us.map((v) => v.id), toProv: target };
  showTab("board"); atkFill(); $("atkBox").scrollIntoView({ behavior: "smooth" });
}
// Combat weight of a group of battalions per token (only to pre-fill the attack box; the dais decides, Note 117).
const weightOf = (us) => { const n = us.reduce((t, u) => t + u.n, 0); return n ? us.reduce((t, u) => t + u.n * (MILR().units[u.type]?.weight ?? 1), 0) / n : 1; };
function renderTroopSide(st, box, H) {
  const hint = (t) => el("p", { className: "hint", textContent: t });
  if (typeof SUN_PROVINCES === "undefined") { box.replaceChildren(H("Troops"), hint("Province data is missing from this page.")); return; }
  const u = troopSel.unit && st.units.find((v) => v.id === troopSel.unit);
  const uName = (v) => (v.merc ? "Mercenary " + unitLabel(v.type).toLowerCase() : unitLabel(v.type));
  if (u && troopSel.target) {
    const own = engine.ownerOf(st, troopSel.target), from = SunMap.prov(u.prov), near = engine.mil.canReach(st, u, troopSel.target) || from?.n?.includes(troopSel.target);
    const here = st.units.filter((v) => v.c === u.c && v.prov === u.prov), dom = MILR().units[u.type]?.domain || "land";
    box.replaceChildren(H("Attack " + provName(troopSel.target)), hint(cname(u.c) + "'s " + uName(u).toLowerCase() + " (" + u.n + ") in " + provName(u.prov) + " attack " + cname(own) + "." + (near ? "" : " By the rules they can't reach it from there; that's your call.") + (dom !== "land" ? " Only ground troops take a province: a win by air or sea clears the defenders." : "")),
      hint("Defenders in that province: " + (st.units.filter((v) => v.prov === troopSel.target && v.c === own).map((v) => uName(v).toLowerCase() + " " + v.n).join(", ") || "none on the map") + ". " + cname(own) + " holds " + st.countries[own].hold.D + " Military in all."),
      el("div", { className: "row" }, el("button", { className: "go", type: "button", textContent: "Fight it out in the attack box ▸", onclick: () => lineUpAttack(u, troopSel.target) }),
        here.length > 1 ? el("button", { className: "light", type: "button", textContent: "With all " + here.length + " battalions here", onclick: () => lineUpAttack(u, troopSel.target, true) }) : null,
        el("button", { className: "light", type: "button", textContent: "Cancel", onclick: () => { troopSel = { unit: u.id }; renderMap(st); } })));
    return;
  }
  if (u) {
    const T = MILR().units[u.type] || {}, nIn = el("input", { type: "number", min: 1, max: u.n, value: troopSel.moveN || u.n, style: "width:70px", oninput: () => { troopSel.moveN = Math.max(1, Math.min(u.n, Math.floor(+nIn.value || u.n))); } });
    const how = T.domain === "air" ? "Aircraft fly up to " + T.move + " provinces and land only where " + cname(u.c) + " holds. Click an enemy province to strike it." : T.domain === "sea" ? unitLabel(u.type) + " stay on the coast and sail up to " + T.range + " map units by sea. Click an enemy coastal province to attack it." : unitLabel(u.type) + " move " + (T.move || 1) + " province(s) a turn through " + cname(u.c) + "'s land. Click an empty enemy province to occupy it, a defended one to attack.";
    box.replaceChildren(H(uName(u) + " · " + cname(u.c)), el("p", {}, el("b", { textContent: u.n + " strength" }), " in " + provName(u.prov) + (u.merc ? " · hired, leave after turn " + u.until + " (upkeep each turn)" : "")),
      hint(how), el("label", {}, "Move how many ", nIn),
      el("div", { className: "row" }, el("button", { className: "light", type: "button", textContent: u.merc ? "Dismiss" : "Take off the map", title: u.merc ? "The mercenaries leave" : "The Military stays in holdings", onclick: () => { if (tryCommit({ type: "disband", unit: u.id })) troopSel = {}; } }),
        el("button", { className: "light", type: "button", textContent: "Done", onclick: () => { troopSel = {}; renderMap(st); } })));
    return;
  }
  if (troopSel.city) { renderCitySide(st, box, H, hint); return; }
  if (troopSel.outpost) { renderOutpostSide(st, box, H, hint); return; }
  if (troopSel.prov) {
    const id = troopSel.prov, own = engine.ownerOf(st, id), here = st.units.filter((v) => v.prov === id), free = freeMil(st, own);
    const cities = (SUN_CITIES?.cities || []).filter((t) => t.prov === id);
    const nIn = el("input", { type: "number", min: 1, max: Math.max(1, free), value: Math.min(free, 3) || 1, style: "width:70px" });
    const place = (override) => tryCommit({ type: "deploy", c: own, prov: id, n: Math.floor(+nIn.value || 0), ...(override ? { override: true } : {}) });
    box.replaceChildren(H(provName(id)), el("p", {}, "Held by ", SunCodes.flagEl(own), " " + cname(own) + (own !== provHome(id) ? " (taken from " + cname(provHome(id)) + ")" : "") + (engine.mil.coastal(id) ? " · coast" : " · inland")),
      hint(here.length ? "Here: " + here.map((v) => cname(v.c) + " " + uName(v).toLowerCase() + " " + v.n).join(", ") : "No battalions here."),
      cities.length ? el("div", { className: "row" }, el("span", { className: "hint", textContent: "Cities (bases): " }), ...cities.map((t) => el("button", { className: "light", type: "button", textContent: t.n + basesText(st, t.n), onclick: () => { troopSel = { city: t.n }; renderMap(st); } }))) : hint("No cities here, so no bases."),
      ...(st.milOn ? [el("h3", { textContent: "Place troops without a base" }), hint("Troops come from bases now: click a city. As a dais ruling you can still place infantry here (" + cname(own) + " has " + free + " Military not on the map)."),
        el("div", { className: "row" }, nIn, el("button", { className: "light", type: "button", textContent: "Place (dais ruling)", disabled: free < 1, onclick: () => place(true) }))]
        : [el("h3", { textContent: "Deploy infantry" }), hint(cname(own) + " has " + free + " Military not on the map yet."),
          el("div", { className: "row" }, nIn, el("button", { className: "go", type: "button", textContent: "Deploy", disabled: free < 1, onclick: () => place(false) }),
            el("button", { className: "light", type: "button", textContent: "Fill every province", title: "Spread the rest of " + cname(own) + "'s Military over its provinces", disabled: free < 1, onclick: () => spreadTroops(own) }))]),
      el("h3", { textContent: "Held by (dais ruling)" }), countryButtons(own, (c) => { if (c) tryCommit({ type: "setOwner", prov: id, c }); }, false));
    return;
  }
  const n = st.units.length, taken = Object.keys(st.provOwner).length, nb = st.bases.length, nm = st.units.filter((v) => v.merc).length;
  box.replaceChildren(H("Troops"), hint("Click a city to build or upgrade a base, a base to mobilize troops there, a 💰 outpost to hire mercenaries, a province to see it or rule who holds it. Click a battalion, then a province: its own to move, an enemy one to occupy or attack."),
    hint(n + " battalion(s) on the map" + (nm ? " (" + nm + " hired)" : "") + ", " + nb + " base(s), " + taken + " province(s) taken."),
    ...(st.milOn ? [] : [el("div", { className: "row" },
      el("button", { className: "go", type: "button", textContent: "Place starting troops", title: "An army base in every capital and infantry from population; from then on troops come from bases", onclick: () => { if (confirm("Give every country an army base in its capital and starting infantry from its population (2 + population ÷ 10, up to its Military)? From then on, new troops come from bases.")) tryCommit({ type: "startTroops" }); } }),
      el("button", { className: "light", type: "button", textContent: "Deploy everyone's Military", title: "Spread each country's Military not yet on the map over its provinces, capital first", onclick: () => { batching = true; try { for (const c of sorted()) if (freeMil(view.state, c) > 0) spreadTroops(c); } finally { batching = false; render(); } } }))]),
    milRulesBox());
}
const basesText = (st, city) => { const bs = st.bases.filter((b) => b.city === city); return bs.length ? " · " + bs.map((b) => ({ army: "Army", air: "Air", naval: "Naval" })[b.kind] + " " + b.lv).join(", ") : ""; };
function renderCitySide(st, box, H, hint) {
  const t = engine.mil.city(troopSel.city); if (!t) { troopSel = {}; box.replaceChildren(); return; }
  const own = engine.ownerOf(st, t.prov), x = st.countries[own], R = MILR(), free = freeMil(st, own);
  const rows = [];
  for (const kind of Object.keys(R.bases)) {
    const B = R.bases[kind], b = engine.mil.findBase(st, t.n, kind), next = b ? b.lv + 1 : 1;
    const head = el("div", { className: "row basehead" }, el("b", { textContent: B.label }), el("span", { className: b ? "tag ok" : "hint", textContent: b ? "Level " + b.lv : "none" }));
    rows.push(head);
    if (B.coastal && !b && !engine.mil.coastCity(t)) { head.append(el("span", { className: "hint", textContent: "· not on the coast" })); continue; }
    if (next <= R.maxBaseLevel) {
      const cost = engine.mil.baseCost(kind, next), ok = canPay(st, own, cost);
      head.append(el("button", { className: ok ? "go sm" : "light sm", type: "button", disabled: !ok, title: (ok ? "" : cname(own) + " can't afford it: ") + amt(cost), textContent: b ? "Upgrade to " + next : "Build", onclick: () => tryRule({ type: b ? "upgradeBase" : "buildBase", c: own, city: t.n, kind }) }), el("span", { className: "hint", textContent: shortAmt(cost) }));
    }
    if (!b) continue;
    const used = engine.mil.mobilized(st, b), left = R.mobilizePerLevel * b.lv - used;
    for (const [type, T] of Object.entries(R.units).filter(([, T]) => T.base === kind)) {
      if (b.lv < T.lv) { rows.push(el("p", { className: "hint mobrow", textContent: T.label + ": level " + T.lv + " base needed." })); continue; }
      const per = T.cost || {}, max = Math.max(0, Math.min(left, free, ...Object.entries(per).map(([k, v]) => Math.floor(x.hold[k] / v))));
      const nIn = el("input", { type: "number", min: 1, max: Math.max(1, max), value: Math.max(1, Math.min(3, max)), style: "width:56px" });
      rows.push(el("div", { className: "row mobrow" }, nIn, el("button", { className: "go sm", type: "button", disabled: max < 1, textContent: "Mobilize " + T.label.toLowerCase(), onclick: () => tryRule({ type: "mobilize", c: own, city: t.n, unitType: type, n: Math.floor(+nIn.value || 0) }) }),
        el("span", { className: "hint", textContent: Object.keys(per).length ? "+ " + shortAmt(per) + " each" : "Military only" })));
    }
    rows.push(el("p", { className: "hint mobrow", textContent: "Mobilized here this turn: " + used + " of " + (R.mobilizePerLevel * b.lv) + "." }));
  }
  box.replaceChildren(H(t.n + (t.cap ? " ★" : "")), el("p", {}, provName(t.prov) + " · held by ", SunCodes.flagEl(own), " " + cname(own) + (engine.mil.coastCity(t) ? " · on the coast" : "")),
    hint("Has " + shortAmt({ G: x.hold.G, E: x.hold.E, T: x.hold.T }) + " · " + free + " Military not on the map." + (st.phase !== "SPEND" ? " Bases are built in the Spending phase." : "")),
    ...rows, el("div", { className: "row" }, el("button", { className: "light", type: "button", textContent: "Done", onclick: () => { troopSel = {}; renderMap(st); } })));
}
function renderOutpostSide(st, box, H, hint) {
  const R = MILR(), o = R.outposts.find((q) => q.id === troopSel.outpost); if (!o) { troopSel = {}; box.replaceChildren(); return; }
  const can = sorted().filter((c) => engine.mil.outpostOpen(st, o, c)), c = can.includes(troopSel.hirer) ? troopSel.hirer : can[0];
  const left = R.merc.perTurn - engine.mil.hiredAt(st, o), type = o.tank && troopSel.mercType === "tank" ? "tank" : "inf", per = type === "tank" ? R.merc.tankCost : R.merc.cost;
  const max = c ? Math.max(0, Math.min(left, ...Object.entries(per).map(([k, v]) => Math.floor(st.countries[c].hold[k] / v)))) : 0;
  const nIn = el("input", { type: "number", min: 1, max: Math.max(1, max), value: Math.max(1, Math.min(2, max)), style: "width:56px" });
  box.replaceChildren(H("💰 " + o.name + " outpost"), el("p", {}, provName(o.prov) + " · held by " + cname(engine.ownerOf(st, o.prov))),
    hint(left + " of " + R.merc.perTurn + " for hire this turn. Each costs " + shortAmt(per) + "; upkeep " + shortAmt(R.merc.upkeep) + " per " + R.merc.upkeepPer + " each later turn (unpaid, they leave). They serve " + R.merc.turns + " turns and don't count against Military."),
    o.tank ? el("div", { className: "seg" }, ...[["inf", "Infantry"], ["tank", "Tanks"]].map(([v, l]) => el("button", { type: "button", className: type === v ? "on" : "", textContent: l, onclick: () => { troopSel.mercType = v; renderMap(st); } }))) : null,
    can.length ? el("div", {}, el("p", { className: "hint", textContent: "Who hires (holds " + o.prov + " or a province next to it):" }),
      el("div", { className: "minigrid" }, ...can.map((k) => el("button", { type: "button", className: k === c ? "on" : "", title: cname(k), onclick: () => { troopSel.hirer = k; renderMap(st); } }, SunCodes.flagEl(k), " " + k))))
      : hint("No country holds this province or one next to it, so nobody can hire here."),
    c ? el("div", { className: "row" }, nIn, el("button", { className: "go", type: "button", disabled: max < 1, textContent: "Hire for " + cname(c), onclick: () => tryRule({ type: "hireMerc", c, outpost: o.id, n: Math.floor(+nIn.value || 0), unitType: type }) })) : null,
    el("div", { className: "row" }, el("button", { className: "light", type: "button", textContent: "Done", onclick: () => { troopSel = {}; renderMap(st); } })));
}
// The balance table (SunEngine.MIL) at a glance, and the dais's overrides for this game (settings.mil).
function milRulesBox() {
  const R = MILR(), ta = el("textarea", { rows: 4, style: "width:100%;font:12px ui-monospace,monospace", value: JSON.stringify(game.config.settings?.mil || {}), placeholder: '{ "mobilizePerLevel": 4, "merc": { "turns": 2 } }' });
  const tbl = el("table", { className: "tbl miltbl" }, el("tr", {}, ...["Unit", "Base", "Weight", "Moves", "Cost each"].map((t) => el("th", { textContent: t }))),
    ...Object.entries(R.units).map(([, T]) => el("tr", {}, el("td", { textContent: T.label }), el("td", { textContent: T.base + " " + T.lv }), el("td", { textContent: T.weight }), el("td", { textContent: T.range ? T.range + " by sea" : T.move + " prov." }), el("td", { textContent: Object.keys(T.cost || {}).length ? amt(T.cost) : "–" }))));
  const btbl = el("table", { className: "tbl miltbl" }, el("tr", {}, ...["Base", "Build", "Level 2", "Level 3"].map((t) => el("th", { textContent: t }))),
    ...Object.entries(R.bases).map(([, B]) => el("tr", {}, el("td", { textContent: B.label }), ...[0, 1, 2].map((i) => el("td", { textContent: B.cost[i] ? amt(B.cost[i]) : "–" })))));
  return el("details", { className: "milrules" }, el("summary", { textContent: "Military rules (numbers)" }), tbl, btbl,
    el("p", { className: "hint", textContent: "A base mobilizes " + R.mobilizePerLevel + " × its level a turn. Starting infantry: " + R.start.base + " + population ÷ " + R.start.perPop + " (at least " + R.start.min + ", at most the country's Military). Mercenaries: " + amt(R.merc.cost) + " each (tanks " + amt(R.merc.tankCost) + "), upkeep " + amt(R.merc.upkeep) + " per " + R.merc.upkeepPer + ", " + R.merc.turns + " turns, " + R.merc.perTurn + " per outpost a turn." }),
    el("label", { className: "hint", textContent: "Change numbers for this game (JSON, only what differs):" }), ta,
    el("div", { className: "row" }, el("button", { className: "light", type: "button", textContent: "Save rule changes", onclick: () => {
      let v; try { v = JSON.parse(ta.value || "{}"); if (!v || typeof v !== "object" || Array.isArray(v)) throw Error(); } catch { alert("That isn't valid JSON, like { \"mobilizePerLevel\": 4 }."); return; }
      if (!confirm("Use these numbers for the whole game? Past actions are checked again with them.")) return; setSetting("mil", v); } })));
}
function spreadTroops(c) {
  const st = view.state, mine = SUN_PROVINCES.provinces.filter((p) => engine.ownerOf(st, p.id) === c).sort((a, b) => (b.cap ? 1 : 0) - (a.cap ? 1 : 0));
  let free = freeMil(st, c); if (!mine.length || free < 1) return;
  const k = Math.min(mine.length, Math.max(1, Math.ceil(free / 3))); // battalions of about 3
  batchCommits(mine.slice(0, k).map((p, i) => { const n = Math.floor(free / (k - i)); free -= n; return { type: "deploy", c, prov: p.id, n }; }).filter((e) => e.n > 0));
}
function batchCommits(evs) { const was = batching; batching = true; try { for (const ev of evs) if (!tryCommit(ev)) break; } finally { batching = was; if (!was) render(); } }
function renderMapSide(st) {
  const box = $("mapSide"), E = mapEdits();
  const H = (t) => el("h2", { textContent: t });
  if (mapMode === "troops") { renderTroopSide(st, box, H); return; }
  if (mapMode === "view") {
    box.replaceChildren(H("Map"), el("p", { className: "hint", textContent: "Scroll to zoom and drag to move around. Hover a country to see its numbers. To change the map, pick Edit regions, Add markers or Draw areas above." }),
      el("p", { className: "hint", textContent: (E.markers.length + " marker(s), " + E.areas.length + " area(s), " + Object.keys(E.regions).length + " edited region(s).") }));
    return;
  }
  if (mapMode === "region") {
    const c = mapSel && st.countries[mapSel] ? mapSel : null;
    if (!c) { box.replaceChildren(H("Edit regions"), el("p", { className: "hint", textContent: "Click a country on the map to rename it or to mark who holds it (for example after an occupation)." })); return; }
    const r = E.regions[c] || {};
    const label = el("input", { value: r.label || "", placeholder: c, style: "width:100%" });
    box.replaceChildren(H(cname(c)),
      el("label", {}, el("b", { textContent: "Map label" }), label), el("div", { className: "row" }, el("button", { className: "go", type: "button", textContent: "Save label", onclick: () => mapChange((m) => { (m.regions[c] ||= {}).label = label.value.trim(); if (!label.value.trim()) delete m.regions[c].label; }) })),
      el("h3", { textContent: "Held by" }), el("p", { className: "hint", textContent: "Striped on the map, with \"held by\" under the name. This is only the map: occupation in the rules is recorded on the attack box." }),
      countryButtons(r.holder || "", (h) => mapChange((m) => { (m.regions[c] ||= {}); if (h && h !== c) m.regions[c].holder = h; else delete m.regions[c].holder; }), true),
      el("div", { className: "row" }, el("button", { className: "light", type: "button", textContent: "Reset this region", onclick: () => mapChange((m) => { delete m.regions[c]; }) })));
    return;
  }
  if (mapMode === "marker") {
    const m = E.markers.find((x) => x.id === mapSel);
    const palette = el("div", { className: "minigrid" }, ...Object.entries(SunMap.MARKERS).map(([k, [icon, name]]) => el("button", { type: "button", className: markerType === k ? "on" : "", onclick: () => { markerType = k; if (m) mapChange(() => { m.type = k; }); else renderMapSide(view.state); } }, icon + " " + name)));
    if (!m) { box.replaceChildren(H("Add markers"), el("p", { className: "hint", textContent: "Pick a kind, then click the map to place it. Drag a marker to move it. Click one to change or delete it." }), palette); return; }
    const label = el("input", { value: m.label || "", placeholder: "Label (optional)", style: "width:100%" });
    box.replaceChildren(H("Marker"), palette, el("label", {}, el("b", { textContent: "Label" }), label),
      el("div", { className: "row" }, el("button", { className: "go", type: "button", textContent: "Save label", onclick: () => mapChange(() => { m.label = label.value.trim(); }) }), el("button", { className: "danger", type: "button", textContent: "Delete marker", onclick: () => { mapSel = null; mapChange((M) => { M.markers = M.markers.filter((x) => x !== m); }); } })),
      el("h3", { textContent: "Belongs to" }), countryButtons(m.owner || "", (o) => mapChange(() => { if (o) m.owner = o; else delete m.owner; }), true),
      el("div", { className: "row" }, el("button", { className: "light", type: "button", textContent: "Done", onclick: () => { mapSel = null; renderMap(view.state); } })));
    return;
  }
  if (mapMode === "area") {
    const a = E.areas.find((x) => x.id === mapSel);
    if (a) {
      const label = el("input", { value: a.label || "", placeholder: "Name, e.g. Disputed zone", style: "width:100%" });
      box.replaceChildren(H("Area"), el("label", {}, el("b", { textContent: "Name" }), label),
        el("div", { className: "row" }, el("button", { className: "go", type: "button", textContent: "Save name", onclick: () => mapChange(() => { a.label = label.value.trim(); }) }), el("button", { className: "danger", type: "button", textContent: "Delete area", onclick: () => { mapSel = null; mapChange((M) => { M.areas = M.areas.filter((x) => x !== a); }); } })),
        el("h3", { textContent: "Held by" }), countryButtons(a.owner || "", (o) => mapChange(() => { if (o) a.owner = o; else delete a.owner; }), true),
        el("div", { className: "row" }, el("button", { className: "light", type: "button", textContent: "Done", onclick: () => { mapSel = null; renderMap(view.state); } })));
      return;
    }
    box.replaceChildren(H("Draw areas"), el("p", { className: "hint", textContent: "Click points on the map to outline an area (a disputed zone, a sea lane, a protected forest). Press Finish when you have at least 3 points. Click an existing area to change it." }),
      el("p", {}, el("b", { textContent: mapDraft.length + " point(s)" })),
      el("div", { className: "row" }, el("button", { className: "go", type: "button", textContent: "Finish area", disabled: mapDraft.length < 3, onclick: () => { const id = "a" + Date.now().toString(36); const pts = mapDraft; mapDraft = []; mapSel = id; mapChange((M) => M.areas.push({ id, pts })); } }),
        el("button", { className: "light", type: "button", textContent: "Undo point", disabled: !mapDraft.length, onclick: () => { mapDraft.pop(); renderMap(view.state); } }),
        el("button", { className: "light", type: "button", textContent: "Cancel", disabled: !mapDraft.length, onclick: () => { mapDraft = []; renderMap(view.state); } })));
  }
}

// ---------- live link ----------
// Every Planner that has the class key gets the turn code the moment it changes, and sends its plan straight here.
// The Form and Teams still work alongside it, and are the fallback whenever the live link is down.
// Dec 11: the live link is the main path and is on unless the dais turned it off. Students type the Dais code (the
// room key) into their Planner. Every message from the dais carries its id (game.config.daisId, new with each New code),
// so a Planner that has found this dais ignores any other dais in the same room.
const live = { status: [], lastSent: "", timer: null, beat: null, helloAt: 0, room: null, startedAt: 0, other: null };
const liveOn = () => game.config.live !== false;
const newDaisId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
const roomText = () => game.config.room || "";
const daisInfo = () => ({ id: game.config.daisId, period, room: game.config.room });
function liveStart() {
  let made = false;
  if (!game.config.room) { game.config.room = SunNet.newRoom(); made = true; }
  if (!game.config.daisId) { game.config.daisId = newDaisId(); made = true; }
  if (made) save();
  live.room = game.config.room; live.startedAt = Date.now(); live.other = null;
  SunNet.start({ room: game.config.room, onMessage: liveMsg, onStatus: (s) => { live.status = s; renderLive(); renderMode(); if (s.some((x) => x.state === "up")) liveBroadcast(true); } });
  clearInterval(live.beat); live.beat = setInterval(() => liveBroadcast(true), 20000);
}
function liveStop() { SunNet.stop(); clearInterval(live.beat); live.status = []; live.room = null; renderLive(); renderMode(); }
// Keeps the link on the game shown: started when it should be on, restarted when the game (and its code) changed.
function liveSync() {
  if (liveOn() && (live.room !== game.config.room || !game.config.daisId)) liveStart();
  else if (!liveOn() && live.room) liveStop();
}
const liveUpN = () => live.status.filter((x) => x.state === "up").length;
const liveWorking = () => liveOn() && liveUpN() > 0;
// Backup mode: the link is off, or no relay has answered 20 s after starting.
const backupMode = () => !liveOn() || (!liveUpN() && Date.now() - live.startedAt > 20000);
// Flood guards for the live link: anyone with the class key can send, so the dais caps what it takes in.
// A whole plan sent at once is well under these; the Planner's resends every 10 s are duplicates and cost nothing.
const LIVE_MAX_BYTES = 8192, LIVE_MAX_CODES = 24, LIVE_WINDOW = 60000, LIVE_PER_SENDER = 30, LIVE_PER_COUNTRY = 20;
const liveGuard = { sender: new Map(), country: new Map(), drops: new Map(), t: null };
function overLimit(map, key, max, n = 1) { // sliding window: true (and nothing counted) when n more would pass max
  const now = Date.now(), a = (map.get(key) || []).filter((t) => now - t < LIVE_WINDOW);
  if (a.length + n > max) { map.set(key, a); return true; }
  for (let i = 0; i < n; i++) a.push(now);
  map.set(key, a); if (map.size > 500) map.delete(map.keys().next().value);
  return false;
}
function liveDrop(who, why, n = 1) {
  const k = who + "|" + why, d = liveGuard.drops.get(k) || { who, why, n: 0 };
  d.n += n; d.at = Date.now(); liveGuard.drops.set(k, d);
  if (!liveGuard.t) liveGuard.t = setTimeout(() => { liveGuard.t = null; renderDrops(); }, 1000); // at most one redraw a second
}
const DROP_WHY = { fast: "too many too fast", big: "message too big", many: "too many codes in one message" };
function renderDrops() {
  const now = Date.now();
  for (const [k, d] of liveGuard.drops) if (now - d.at > 10 * 60000) liveGuard.drops.delete(k); // notices fade after 10 minutes
  const list = [...liveGuard.drops.values()].sort((a, b) => b.at - a.at).slice(0, 4);
  const note = () => list.length ? el("div", { className: "msg warn" }, ...list.map((d, i) => [i ? el("br") : null, "Dropped " + d.n + " live message" + (d.n > 1 ? "s" : "") + " from " + d.who + " (" + DROP_WHY[d.why] + ")."]), el("button", { className: "light", type: "button", textContent: "Clear", style: "margin-left:8px", onclick: () => { liveGuard.drops.clear(); renderDrops(); } })) : "";
  $("liveDrops")?.replaceChildren(note()); $("liveDropsSetup")?.replaceChildren(note());
}
function liveMsg(m) {
  if (!m || typeof m !== "object") return;
  if (m.t === "state") { // another dais in this room (a Planner's own messages never say "state")
    if (m.dais?.id !== game.config.daisId) { const was = live.other; live.other = { at: Date.now(), period: String(m.dais?.period || "").slice(0, 8) }; if (!was) renderMode(); }
    return;
  }
  if (typeof m.to === "string" && m.to && m.to !== game.config.daisId) return; // meant for another dais
  const sender = String(m.dev || m.from || "?").slice(0, 40);
  const fromName = () => (typeof m.c === "string" && game.config.countries[m.c] ? cname(m.c) : "an unknown device");
  let size = LIVE_MAX_BYTES + 1; try { size = JSON.stringify(m).length; } catch {}
  if (size > LIVE_MAX_BYTES) return liveDrop(fromName(), "big");
  if (overLimit(liveGuard.sender, sender, LIVE_PER_SENDER)) return liveDrop(fromName(), "fast");
  if (m.t === "act" && typeof m.codes === "string") {
    const codes = SunCodes.findSlips(m.codes);
    if (codes.length > LIVE_MAX_CODES) return liveDrop(fromName(), "many");
    const known = new Set(inbox().map((x) => x.sid)), keep = [], ids = [];
    for (const code of codes) {
      let slip = null; try { slip = SunEngine.parseSlip(code, pinFor); } catch {}
      const sid = slip?.id || code;
      if (!known.has(sid)) { // only new codes count against the country's limit
        const c = slip?.c || m.c || "?";
        if (overLimit(liveGuard.country, c, LIVE_PER_COUNTRY)) { liveDrop(game.config.countries[c] ? cname(c) : "an unknown country", "fast"); continue; }
        known.add(sid); keep.push(code);
      }
      if (slip?.id) ids.push(slip.id); // dropped codes get no receipt, so the Planner sends them again later
    }
    if (keep.length) intake([[keep.join(" ")]], "live", { live: true, quiet: true, dev: devOf(m) });
    if (ids.length) SunNet.send({ t: "got", ids, dais: daisInfo() });
  } else if (m.t === "hello") { if (Date.now() - live.helloAt > 2500) { live.helloAt = Date.now(); liveBroadcast(true); } }
}
function liveBroadcast(force) {
  if (!liveOn() || !SunNet.upCount()) return;
  const code = turnCode();
  if (!force && code === live.lastSent && (game.config.map?.ver || 0) === live.mapVer) return;
  clearTimeout(live.timer);
  live.timer = setTimeout(() => { live.lastSent = code; live.mapVer = game.config.map?.ver || 0; SunNet.send({ t: "state", code: turnCode(), map: game.config.map || null, say: game.say || null, dais: daisInfo() }); }, force ? 0 : 700);
}
function renderLive() {
  const s = live.status, up = s.filter((x) => x.state === "up").length;
  const chip = $("liveChip");
  chip.className = "livechip " + (!liveOn() ? "" : up >= 2 ? "on" : up ? "part" : "off");
  chip.title = liveOn() ? "Students type this Dais code into their Planner" : "Live link off: backup mode (Teams and the Form)";
  chip.replaceChildren(el("i"), ...(liveOn() ? [el("span", { textContent: "Dais code" }), el("b", { className: "daiscode", textContent: roomText() }), el("span", { textContent: up ? up + "/" + s.length + " live" : backupMode() ? "no relay" : "connecting…" })] : [document.createTextNode("Live off · backup mode")]));
  $("liveList").replaceChildren(...SunNet.SERVICES.map((svc) => { const x = s.find((y) => y.key === svc.key) || { state: "off" }; return el("div", { className: "row" }, el("span", { className: "tag " + (x.state === "up" ? "ok" : x.state === "connecting" ? "info" : x.state === "down" ? "bad" : "info"), textContent: x.state === "up" ? "Connected" + (x.mode ? " (" + x.mode + ")" : "") : x.state === "connecting" ? "Connecting…" : x.state === "down" ? "Down, retrying" : "Off" }), el("span", { textContent: svc.name }), x.err && x.state !== "up" ? el("span", { className: "hint", textContent: x.err }) : null); }));
  $("liveToggle").textContent = liveOn() ? "Turn the live link off" : "Turn the live link on";
  $("liveKey").textContent = liveOn() ? roomText() : "off";
}
$("liveToggle").onclick = () => { game.config.live = !liveOn(); save(); liveSync(); render(); };
$("liveChip").onclick = () => { showTab("setup"); $("liveBox").open = true; $("liveBox").scrollIntoView({ behavior: "smooth" }); };
$("liveNewKey").onclick = () => {
  if (!confirm("Make a new Dais code? Every Planner then has to type the new code (or paste the next turn code from Teams) to connect again.")) return;
  game.config.room = SunNet.newRoom(); game.config.daisId = newDaisId(); game.config.live = true; save(); liveSync(); render();
  toast("New Dais code: " + roomText());
};
// The panel under "now": one line while the live link works; the backup steps (Teams + Form) when it can't.
function renderMode() {
  const box = $("modeBox"); if (!box || !game) return;
  const B = (text, fn, cls = "light") => el("button", { type: "button", className: cls, textContent: text, onclick: fn });
  const toForm = () => { showTab("setup"); $("formBox").open = true; $("formBox").scrollIntoView({ behavior: "smooth" }); $("formLinkIn").focus(); };
  const other = live.other && Date.now() - live.other.at < 120000 ? el("div", { className: "msg warn" }, "Another dais" + (live.other.period ? " (" + live.other.period + ")" : "") + " is using this Dais code. Planners stay with the dais they found first. ", B("New code", () => $("liveNewKey").click())) : null;
  if (liveWorking()) {
    box.className = "mode ok";
    box.replaceChildren(el("div", { className: "row" }, el("span", { className: "dot" }), el("span", { className: "grow" }, "Live link working · Dais code ", el("b", { className: "daiscode", textContent: roomText() }), " · Planners get each turn by themselves. The Form is the backup."), game.config.formLink ? null : B("Set the Form link", toForm)), other);
    return;
  }
  if (!backupMode()) { box.className = "mode wait"; box.replaceChildren(el("div", { className: "row" }, el("span", { className: "dot" }), el("span", { className: "grow" }, "Connecting the live link… Dais code ", el("b", { className: "daiscode", textContent: roomText() }))), other); return; }
  const formSet = !!game.config.formLink;
  box.className = "mode backup";
  box.replaceChildren(
    el("div", { className: "row" }, el("b", { className: "grow", textContent: liveOn() ? "Backup mode: the live link can't reach any relay from this network." : "Backup mode: the live link is off." }),
      liveOn() ? B("Try again", () => liveStart()) : B("Turn the live link on", () => $("liveToggle").click())),
    el("ol", {},
      el("li", {}, el("b", { textContent: "Every phase: " }), "press ", el("b", { textContent: "Copy turn code" }), " (top right) and paste it in the class Teams channel. Students copy it there and press ", el("b", { textContent: "Ctrl+V" }), " on their Planner."),
      el("li", {}, el("b", { textContent: "The class Microsoft Form " }), formSet ? el("span", { className: "tag ok", textContent: "link set ✓" }) : el("span", { className: "tag warn", textContent: "not set yet" }), " Students' Send opens it filled in. ",
        formSet ? null : el("span", {}, "Make one Form with one ", el("b", { textContent: "Long answer" }), " question, ", el("b", { textContent: "Planner code" }), " (Only people in my organization, Record name on). Then ", el("b", { textContent: "… → Get pre-filled URL" }), ", type ", el("b", { textContent: "CODE" }), " as the answer, copy the link and paste it in Setup. "),
        B(formSet ? "Check the Form link" : "Set the Form link", toForm)),
      el("li", {}, el("b", { textContent: "Near each cutoff: " }), "open the Form's responses in Excel, press ", el("b", { textContent: "Ctrl+A, Ctrl+C" }), ", come back here and press ", el("b", { textContent: "Ctrl+V" }), " (or drop the .xlsx on the Inbox). ", B("Go to Inbox", () => showTab("inbox")))),
    other);
}
$("sayBtn").onclick = () => { const t = $("sayIn").value.trim(); game.say = t ? { text: t, at: Date.now() } : null; save(); liveBroadcast(true); toast(t ? (SunNet.upCount() ? "Message sent to every Planner." : "Saved. It goes out when the live link connects.") : "Message cleared."); };

// ---------- delegation PINs ----------
// With PINs on, a live code only counts when it was made with that country's PIN (the Form still checks emails).
const pinsOn = () => !!game.config.pins && Object.keys(game.config.pins).length > 0;
function renderPins() {
  const P = game.config.pins || {};
  $("pinToggle").textContent = pinsOn() ? "Turn PINs off" : "Make PINs";
  $("pinList").replaceChildren(...(pinsOn() ? [el("table", {}, ...sorted().map((c) => el("tr", {}, el("td", { textContent: cname(c) }), el("td", { textContent: game.config.countries[c].player || "" }), el("td", {}, el("b", { className: "num", textContent: P[c] || "–" })))))] : []));
}
$("pinToggle").onclick = () => {
  if (pinsOn()) { if (!confirm("Turn PINs off? Live codes will then be accepted from anyone with the class key.")) return; game.config.pins = null; }
  else { const P = {}; for (const c of sorted()) P[c] = String(1000 + (crypto.getRandomValues(new Uint16Array(1))[0] % 9000)); game.config.pins = P; }
  save(); render();
};
// ---------- devices ----------
// Each Planner has its own device ID (4 hex digits, shown on its live card). With the lock on, the first laptop that
// sends live codes for a country is that country's laptop: codes from any other one wait in the inbox for your OK.
// game.config.devices = { ISO: [{ dev, ok, blocked, firstSeen }] }. Older Planners send no ID: they show as device "?".
const devOf = (m) => (typeof m.dev === "string" && /^[0-9a-z]{1,12}$/i.test(m.dev) ? m.dev.toLowerCase() : "?");
const devLock = () => game.config.devLock !== false;
const devList = (c) => ((game.config.devices ||= {})[c] ||= []);
const slipC = (code) => String(code).trim().split("|")[4] || ""; // the country, even when the code doesn't check out
function noteDevice(code, dev) {
  const c = slipC(code);
  if (!game.config.countries[c]) return;
  const L = devList(c); if (L.some((d) => d.dev === dev)) return;
  L.push({ dev, ok: dev !== "?" && !L.some((d) => d.ok), firstSeen: new Date().toISOString() });
}
// null when the code may go on, "held" when it waits for the teacher, "blocked" when the teacher said no.
function devHold(c, dev) {
  const d = (game.config.devices?.[c] || []).find((x) => x.dev === dev);
  if (d?.blocked) return "blocked";
  return devLock() && !d?.ok ? "held" : null;
}
// Live devices each country sent codes from this turn (held ones too: that's the point).
function devicesThisTurn(st) {
  const m = new Map();
  for (const r of inboxView()) if (r.live && r.c && r.slip?.turn === st.turn && r.status !== "other") { if (!m.has(r.c)) m.set(r.c, new Set()); m.get(r.c).add(r.dev || "?"); }
  return m;
}
function devSet(c, dev, how) {
  const L = devList(c); let d = L.find((x) => x.dev === dev);
  if (!d && how !== "remove") { d = { dev, firstSeen: new Date().toISOString() }; L.push(d); }
  if (how === "ok") { d.ok = true; d.blocked = false; }
  if (how === "block") { d.ok = false; d.blocked = true; game.inbox = inbox().filter((x) => !(x.live && (x.dev || "?") === dev && slipC(x.code) === c && !view.state.usedSlips[x.sid])); }
  if (how === "remove") game.config.devices[c] = L.filter((x) => x.dev !== dev);
  if (how === "reset") game.config.devices[c] = [];
  ivCache = { view: null, n: -1, rows: [] }; save();
  if (how === "ok" && autoApply()) applyReady(); else render();
}
function renderDevices() {
  $("devLock").checked = devLock();
  const D = game.config.devices || {}, cs = sorted().filter((c) => D[c]?.length);
  $("devList").replaceChildren(cs.length ? el("table", {}, ...cs.map((c) => el("tr", {}, el("td", { className: "l" }, SunCodes.flagEl(c), " " + cname(c)),
    el("td", { className: "l" }, ...D[c].map((d) => el("span", { style: "margin-right:10px;white-space:nowrap" },
      el("b", { className: "num", textContent: d.dev }), " ", el("span", { className: "tag " + (d.blocked ? "bad" : d.ok ? "ok" : "warn"), textContent: d.blocked ? "blocked" : d.ok ? "approved" : "waiting" }), " ",
      d.ok ? null : el("button", { className: "light", type: "button", textContent: "Approve", onclick: () => devSet(c, d.dev, "ok") }),
      el("button", { className: "light", type: "button", textContent: "Remove", title: "Forget this device. With the lock on, the next laptop that sends for " + cname(c) + " needs your OK.", onclick: () => devSet(c, d.dev, "remove") })))),
    el("td", { className: "r" }, el("button", { className: "light", type: "button", textContent: "Reset", title: "Forget every device for " + cname(c) + ": the next laptop to send becomes its device.", onclick: () => devSet(c, null, "reset") }))))) : el("p", { className: "hint", textContent: "No live codes yet. Each country's first laptop shows up here." }));
}
$("devLock").onchange = () => { game.config.devLock = $("devLock").checked; ivCache = { view: null, n: -1, rows: [] }; save(); if (autoApply()) applyReady(); else render(); };
$("pinPrint").onclick = () => {
  const P = game.config.pins || {}; const w = window.open("", "_blank"); if (!w) { alert("Pop-ups are blocked. Copy the table instead."); return; }
  w.document.write("<title>SUN PINs " + period + "</title><style>body{font:16px system-ui;margin:20px}div{display:inline-block;width:30%;border:1px dashed #999;padding:10px;margin:4px;box-sizing:border-box}b{font-size:22px}</style>" + sorted().map((c) => "<div>" + cname(c) + "<br><small>" + (game.config.countries[c].player || "") + "</small><br>PIN <b>" + (P[c] || "") + "</b></div>").join(""));
  w.document.close(); w.print();
};

function judgePacket(d, st) {
  const lines = ["SUN directive for judging", "Turn " + d.turn + " of " + engine.settings.turns + " (each turn stands for five years)", "Country: " + cname(d.c) + (d.partners.length ? " with " + d.partners.map(cname).join(", ") : ""), "Resources committed: " + Object.entries(d.commit).map(([c, a]) => cname(c) + ": " + amt(a)).join("; "), "Directive: " + (d.text || "(no text)"), "",
    "How to judge (SUN rules, section 9): give a first ruling of success or failure. The dais can overrule it. Consider world events, the country's past actions, and its standing with other countries.",
    "Success: committed resources are removed from the game; the dais decides the outcome. Failure: half the committed resources are returned (round down). Failed military action (an invasion): all committed resources are lost. A joint attack uses every partner's committed Military. Nuclear weapons are not part of the game. A country in crisis pulls out on its own after 2 turns.",
    "", "Current standing (greenhouse gas " + st.ghg + " of " + engine.settings.ghgLimit + "):"];
  for (const c of [d.c, ...d.partners]) { const x = st.countries[c]; lines.push(cname(c) + " — " + ALL.map((k) => LABEL[k] + " " + x.hold[k]).join(", ") + " | engine levels " + Object.keys(ENGINES).map((k) => LABEL[k] + " " + x.levels[k]).join(", ") + (x.crisis ? " | IN CRISIS" : "") + (x.occupiedBy ? " | occupied by " + cname(x.occupiedBy) : "")); }
  const past = Object.values(st.directives).filter((p) => p.id !== d.id && p.ruling && [d.c, ...d.partners].some((c) => p.c === c || p.partners.includes(c))).sort((a, b) => a.turn - b.turn);
  lines.push("", "Past directives:", ...(past.length ? past.map((p) => "Turn " + p.turn + " · " + cname(p.c) + ": " + (p.text || "(no text)") + " → " + (p.ruling === "success" ? "succeeded" : "failed") + (p.outcome ? " (" + p.outcome + ")" : "")) : ["none"]));
  return lines.join("\n");
}
function renderDirectives(st) {
  const list = Object.values(st.directives).sort((a, b) => b.turn - a.turn);
  $("dirList").replaceChildren(...(list.length ? list.map((d) => {
    const box = el("div", { className: "box" }, el("h2", { textContent: "Turn " + d.turn + " · " + cname(d.c) + (d.partners.length ? " + " + d.partners.map(cname).join(", ") : "") }),
      el("div", { textContent: "Committed: " + Object.entries(d.commit).map(([c, a]) => cname(c) + " " + amt(a)).join("; ") + (d.partners.some((p) => !d.commit[p]) ? " (waiting on " + d.partners.filter((p) => !d.commit[p]).map(cname).join(", ") + ")" : "") }),
      d.text ? el("pre", { textContent: d.text }) : null, typeof demogDirButton === "function" ? demogDirButton(d) : null);
    if (d.ruling) box.append(el("div", { className: "verdict " + (d.ruling === "success" ? "ok" : "bad"), textContent: (d.ruling === "success" ? "Succeeded. Committed resources were removed from the game." : d.military ? "Failed (military). All resources lost." : "Failed. Half returned, rounded down.") + (d.outcome ? " Outcome: " + d.outcome : "") }));
    else {
      const outcome = el("input", { placeholder: "What the country gets / what happens", size: 40 });
      const mil = el("input", { type: "checkbox" });
      const ghg = el("input", { type: "number", value: 0, title: "For example −20 for a carbon capture directive" });
      const attackBtn = el("button", { className: "light", textContent: "Record as attack ▸", title: "This directive is an attack: fight it out below with the Military it committed", onclick: () => { atkDir = d.id; $("atkA").value = d.c; $("atkN").value = Object.values(d.commit).reduce((t, a) => t + ((a || {}).D || 0), 0); mapOrder(d); showTab("board"); atkFill(); $("atkBox").scrollIntoView({ behavior: "smooth" }); } });
      box.append(el("div", { className: "row" }, attackBtn, el("button", { className: "light", textContent: "Copy for AI judge", onclick: (ev) => { const text = judgePacket(d, st); navigator.clipboard.writeText(text).then(() => { ev.target.textContent = "Copied ✓"; }, () => { const ta = el("textarea", { rows: 8, readOnly: true, value: text, style: "width:100%" }); ev.target.after(ta); ta.select(); ev.target.textContent = "Press Ctrl+C to copy the highlighted text"; }); } }), el("label", {}, mil, " Military action")),
        el("div", { className: "row" }, outcome),
        el("div", { className: "row" }, el("label", {}, "Greenhouse gas change if it succeeds ", ghg), el("span", { className: "hint", textContent: "e.g. −20 for carbon capture" })),
        el("div", { className: "row" }, el("button", { className: "go", textContent: "Succeeds", onclick: () => commit({ type: "rule", directive: d.id, success: true, outcome: outcome.value, military: mil.checked, ghg: Math.trunc(+ghg.value || 0) }) }), el("button", { className: "danger", textContent: "Fails", onclick: () => commit({ type: "rule", directive: d.id, success: false, outcome: outcome.value, military: mil.checked }) })));
    }
    return box;
  }) : [el("p", { className: "hint", textContent: "No directives yet." })]));
  for (const id of ["atkA", "atkD", "oppC"]) if (!game.config.countries[$(id).value]) $(id).value = sorted()[0];
  atkFill();
}
// A Planner's attack order rides at the start of the directive text: "[ATTACK RUS-2 from USA-1 with 4] …".
function mapOrder(d) {
  const m = /\[ATTACK ([A-Z]{3}-\d+) from ([A-Z]{3}-\d+) with (\d+)(?: (inf|tank|air|ship|sub))?\]/.exec(d.say || d.text || ""); if (!m) return;
  const st = view.state, own = engine.ownerOf(st, m[1]), u = st.units.find((v) => v.c === d.c && v.prov === m[2] && (!m[4] || v.type === m[4])) || st.units.find((v) => v.c === d.c && v.prov === m[2]);
  $("atkD").value = own; $("atkHome").checked = !!SunMap.prov(m[1])?.cap && provHome(m[1]) === own;
  atkMap = { units: u ? [u.id] : [], toProv: m[1] };
}
let atkMap = null; // { units, toProv } when the attack was lined up on the map
let atkDir = null; // directive this attack resolves (Dec 10 fix: no double-counted Military)
let opposers = [], oppSide = "D"; // helpers on either side (Tillotson, Dec 10)
function atkFill() {
  const st = view.state;
  if (atkDir && (!st.directives[atkDir] || st.directives[atkDir].ruling)) atkDir = null;
  const dd = atkDir ? st.directives[atkDir] : null;
  if (dd) $("atkA").value = dd.c;
  if (atkMap && engine.ownerOf(st, atkMap.toProv) !== $("atkD").value) atkMap = null;
  $("atkMapNote").hidden = !atkMap;
  if (atkMap) $("atkMapNote").replaceChildren("On the map: the battalion attacks " + provName(atkMap.toProv) + ". If the attacker wins, it takes that province and survivors move in. ", el("button", { className: "light", type: "button", textContent: "Not a map attack", onclick: () => { atkMap = null; atkFill(); } }));
  $("atkDirNote").hidden = !dd;
  const ddD = dd ? Object.values(dd.commit).reduce((t, a) => t + ((a || {}).D || 0), 0) : 0;
  if (dd) $("atkDirNote").replaceChildren("Resolving " + cname(dd.c) + (dd.partners.length ? " and " + dd.partners.map(cname).join(", ") : "") + "'s special directive: " + ddD + " Military committed in all" + (dd.partners.length ? " (every partner's Military fights; survivors go back in proportion)" : "") + ". ", el("button", { className: "light", type: "button", textContent: "Not a directive attack", onclick: () => { atkDir = null; atkFill(); } }));
  // Province attacks (parent's choice, Dec 11; changes Note 114 for the map): only the defender's battalions
  // standing in that province fight, so beating them takes the province.
  const localUs = atkMap ? st.units.filter((u) => u.prov === atkMap.toProv && u.c === $("atkD").value) : null, local = localUs ? localUs.reduce((t, u) => t + u.n, 0) : null;
  const D = local ?? st.countries[$("atkD").value]?.hold.D ?? 0, A = dd ? ddD : (st.countries[$("atkA").value]?.hold.D ?? 0), n = Math.min(A, Math.max(0, Math.floor(+$("atkN").value || 0)));
  const ratio = Math.max(1, +$("atkRatio").value || 1.5), home = $("atkHome").checked;
  const helpA = opposers.filter((o) => o.side === "A").reduce((t, o) => t + o.pledged, 0), helpD = opposers.filter((o) => o.side === "D").reduce((t, o) => t + o.pledged, 0);
  // Dec 11: on the map, unit types count by their combat weight (tanks, aircraft… hit harder than infantry). Pre-fill only.
  const wA = atkMap ? weightOf(st.units.filter((u) => atkMap.units.includes(u.id))) : 1, wD = localUs ? weightOf(localUs) : 1;
  const At = n * wA + helpA, Dt = D * wD + helpD;
  const wins = Dt > 0 ? At / ratio >= Dt - 1e-9 : At > 0, dl = wins ? Dt : Math.floor(At / ratio + 1e-9);
  const sideLossA = wins ? Math.min(At, Math.ceil(Dt * ratio - 1e-9)) : At;
  const own = At ? Math.min(n, Math.round(sideLossA * n / At)) : 0, ownD = Dt ? Math.min(D, Math.round(dl * D / Dt)) : 0;
  $("atkHint").textContent = (dd ? `Attacker committed ${A} Military` : `Attacker holds ${A} Military`) + (local != null ? `, defender has ${D} in ${atkMap.toProv} (only those troops fight for a province).` : `, defender holds ${D}.`) + (wA !== 1 || wD !== 1 ? ` Unit types weigh in: attacking power ${+(n * wA).toFixed(1)} (×${+wA.toFixed(2)}), defending ${+(D * wD).toFixed(1)} (×${+wD.toFixed(2)}).` : "") + (helpA || helpD ? ` With helpers: attacking side ${+At.toFixed(1)}, defending side ${+Dt.toFixed(1)}. Attacking side loses ${Math.round(sideLossA)} in total and defending side ${Math.round(dl)}; the boxes below show the attacker's and defender's own shares, and each helper's loss is what you entered.` : "") + (wins && home && n - own > 0 ? ` ${n - own} of the attacker's own tokens would be left over and occupy the country.` : "");
  $("atkLA").value = own; $("atkLD").value = ownD; $("atkWin").checked = wins;
  for (const b of $("oppSide").children) b.classList.toggle("on", b.dataset.s === oppSide);
  $("oppList").replaceChildren(...opposers.map((o, i) => el("span", { textContent: cname(o.c) + (o.side === "A" ? " helps attacker" : " helps defender") + ": sends " + o.pledged + ", loses " + o.loss + " ✕", style: "cursor:pointer", onclick: () => { opposers.splice(i, 1); atkFill(); } })));
}
for (const id of ["atkA", "atkD", "atkN", "atkRatio", "atkHome"]) $(id).addEventListener("input", atkFill);
$("atkHome").addEventListener("change", atkFill);
for (const b of $("oppSide").children) b.onclick = () => { oppSide = b.dataset.s; atkFill(); };
$("oppAdd").onclick = () => { const c = $("oppC").value, pledged = Math.max(0, Math.floor(+$("oppP").value || 0)), loss = Math.min(pledged, Math.max(0, Math.floor(+$("oppN").value || 0)));
  if (!c || !pledged) return; if (c === $("atkA").value || c === $("atkD").value) { alert("Pick a third country to help."); return; }
  opposers = opposers.filter((o) => o.c !== c).concat({ c, side: oppSide, pledged, loss }); $("oppP").value = 0; $("oppN").value = 0; atkFill(); };
$("atkApply").onclick = () => { try { commit({ type: "attack", attacker: $("atkA").value, defender: $("atkD").value, committed: +$("atkN").value, attackerLoss: +$("atkLA").value, defenderLoss: +$("atkLD").value, attackerWins: $("atkWin").checked, homeland: $("atkHome").checked, ratio: +$("atkRatio").value, helpers: opposers, directive: atkDir || undefined, ...(atkMap || {}) }); atkDir = null; atkMap = null; troopSel = {}; opposers = []; atkFill(); } catch (e) { alert(e.message); } };

// ---------- resolutions ----------
$("resAdd").onclick = () => { try { commit({ type: "resolution", n: +$("resN").value, title: $("resT").value }); $("resN").value = +$("resN").value + 1; $("resT").value = ""; } catch (e) { alert(e.message); } };
function renderResolutions(st) {
  const list = Object.values(st.resolutions).sort((a, b) => b.n - a.n);
  $("resList").replaceChildren(...list.map((r) => {
    const box = el("div", { className: "box" }, el("h2", { textContent: "Resolution " + r.n + (r.title ? ": " + r.title : "") + " (turn " + r.turn + ")" }),
      el("div", { textContent: "Pledges: " + (r.pledges.map((p) => cname(p.c) + " " + amt(p.give)).join("; ") || "none") }));
    if (r.vote) box.append(el("div", { className: "verdict " + (r.vote.passed ? "ok" : "bad"), textContent: (r.vote.passed ? "Passed" : "Did not pass") + ` · ${r.vote.yes} yes, ${r.vote.no} no` + (r.vote.vetoes.length ? " · vetoed by " + r.vote.vetoes.map(cname).join(", ") : "") + (r.vote.passed ? " · pledges collected" : "") }));
    else {
      const yes = el("input", { type: "number", min: 0, value: 0 }), no = el("input", { type: "number", min: 0, value: 0 });
      const vetoes = VETO.filter((c) => game.config.countries[c]).map((c) => { const b = el("input", { type: "checkbox", value: c }); return el("label", {}, b, " " + cname(c)); });
      box.append(el("div", { className: "row" }, el("label", {}, "Yes ", yes), el("label", {}, "No ", no)), el("div", { className: "row" }, el("span", { className: "hint", textContent: "Veto:" }), ...vetoes),
        el("button", { className: "go", textContent: "Record vote", onclick: () => commit({ type: "vote", n: r.n, yes: +yes.value, no: +no.value, vetoes: vetoes.map((l) => l.firstChild).filter((b) => b.checked).map((b) => b.value) }) }));
    }
    return box;
  }));
}

// ---------- log ----------
function evText(ev) {
  if (ev.slip) return describe(ev);
  switch (ev.type) {
    case "advance": return "Next phase";
    case "rule": return "Ruling: " + (ev.success ? "success" : "fail") + (ev.military ? " (military)" : "") + (ev.ghg ? " · greenhouse gas " + (ev.ghg > 0 ? "+" : "") + ev.ghg : "") + (ev.outcome ? " — " + ev.outcome : "");
    case "deploy": return `${cname(ev.c)} deploys ${ev.n} ${(SunMap.UNIT_LABEL[ev.unitType] || "infantry").toLowerCase()} in ${ev.prov}${ev.override ? " (dais ruling, no base)" : ""}`;
    case "startTroops": return "Starting troops placed (army base in each capital, infantry from population)";
    case "buildBase": return `${cname(ev.c)} builds a ${SunMap.BASE_LABEL[ev.kind].toLowerCase()} in ${ev.city}`;
    case "upgradeBase": return `${cname(ev.c)} upgrades its ${SunMap.BASE_LABEL[ev.kind].toLowerCase()} in ${ev.city}`;
    case "mobilize": return `${cname(ev.c)} mobilizes ${ev.n} ${(SunMap.UNIT_LABEL[ev.unitType] || ev.unitType).toLowerCase()} at ${ev.city}${ev.override ? " (over the base's limit, dais ruling)" : ""}`;
    case "hireMerc": return `${cname(ev.c)} hires ${ev.n} mercenary ${ev.unitType === "tank" ? "tanks" : "infantry"} at ${(engine.mil.rules.outposts.find((o) => o.id === ev.outpost) || {}).name || ev.outpost}`;
    case "move": return `Battalion ${ev.unit} moves to ${ev.to}${ev.n ? " (" + ev.n + ")" : ""}${ev.override ? " (dais ruling)" : ""}`;
    case "disband": return `Battalion ${ev.unit} taken off the map`;
    case "setOwner": return `${ev.prov} is now held by ${cname(ev.c)}`;
    case "attack": return `${cname(ev.attacker)} attacks ${cname(ev.defender)}${ev.toProv ? " at " + ev.toProv : ""}${ev.homeland ? " (homeland)" : ""}: attacker loses ${ev.attackerLoss}, defender loses ${ev.defenderLoss}, ${ev.attackerWins ? "attacker wins" : "defender holds"}${ev.opposers?.length ? "; opposing: " + ev.opposers.map((o) => cname(o.c) + " loses " + o.loss).join(", ") : ""}${ev.helpers?.length ? "; helpers: " + ev.helpers.map((o) => cname(o.c) + (o.side === "A" ? " (attacker side)" : " (defender side)") + " sends " + o.pledged + ", loses " + o.loss).join(", ") : ""}`;
    case "cancelOffer": return "Trade offer " + ev.offer + " cancelled";
    case "resolution": return "Resolution " + ev.n + " opened" + (ev.title ? ": " + ev.title : "");
    case "vote": return "Vote on Resolution " + ev.n + `: ${ev.yes}–${ev.no}` + (ev.vetoes?.length ? ", veto " + ev.vetoes.join(", ") : "");
    case "adjust": return "Correction to " + cname(ev.c) + ": " + Object.entries(ev.delta || {}).map(([k, n]) => (n > 0 ? "+" : "") + n + " " + LABEL[k]).join(", ") + " — " + ev.reason;
    case "crisis": return cname(ev.c) + " put in crisis — " + ev.reason;
    case "withdraw": return "Invading military has left " + cname(ev.c);
    case "policy": return cname(ev.c) + (ev.on ? " adopts " : " ends ") + (SunDemog.POLICY[ev.policy]?.name || ev.policy);
    case "jump": return "Game set to turn " + ev.turn + ", " + PHASE_LABEL[ev.phase];
    default: return ev.type;
  }
}
function renderLog() {
  const broken = Object.fromEntries(view.broken.map((b) => [b.id, b.error]));
  const t = el("table", {}, el("tr", {}, ...["#", "Time", "Action", ""].map((h) => el("th", { className: "l", textContent: h }))));
  for (const ev of [...game.events].reverse()) {
    const undo = ev.voided ? el("span", { className: "hint", textContent: "undone" }) : el("button", { className: "light", textContent: "Undo", onclick: () => { if (confirm("Undo: " + evText(ev) + "?")) voidEvent(ev); } });
    t.append(el("tr", { style: ev.voided ? "opacity:.45" : "" }, el("td", { className: "l", textContent: ev.id }), el("td", { className: "l", textContent: new Date(ev.time).toLocaleTimeString() }), el("td", { className: "l" }, evText(ev), broken[ev.id] ? el("div", { className: "verdict bad", textContent: "No longer applies: " + broken[ev.id] }) : null), el("td", { className: "l" }, undo)));
  }
  $("log").replaceChildren(t);
}

// ---------- setup ----------
function renderSetup(st) {
  for (const b of $("periodSel").children) b.classList.toggle("on", b.dataset.p === period);
  const sum = (id, text, cls) => { $(id).textContent = text; $(id).className = "sum " + (cls || ""); };
  sum("sumGame", period + " · turn " + (st.turn || "–") + ", " + (PHASE_LABEL[st.phase] || st.phase) + " · " + game.events.filter((x) => !x.voided).length + " actions");
  sum("sumForm", game.config.formLink ? "set ✓" : "not set", game.config.formLink ? "ok" : "warn");
  sum("sumLive", liveOn() ? (liveWorking() ? "working" : backupMode() ? "no relay · backup mode" : "connecting") + " · Dais code " + roomText() : "off · backup mode", liveOn() && liveWorking() ? "ok" : "warn");
  const nEmail = Object.keys(emails()).length;
  sum("sumWho", (nEmail ? nEmail + " email(s)" : "emails optional") + " · laptop lock " + (game.config.devLock === false ? "off" : "on") + (pinsOn() ? " · PINs on" : ""));
  if (!game.config.countries[$("adjC").value]) $("adjC").value = sorted()[0];
  if (!$("adjFields").children.length) for (const k of ALL) $("adjFields").append(el("label", {}, chip(k), " ", el("input", { type: "number", id: "adj" + k, value: 0 })));
  renderEmails();
  if (document.activeElement !== $("formLinkIn")) $("formLinkIn").value = game.config.formLink || "";
  $("cfgInfo").textContent = (game.config.app === "sun-country-weighting" ? "Loaded from the weighting app (" + (game.config.exported || "") + ")." : "Using Wu's Manpower and Land use numbers, with every engine at level 1. Unless Setup says otherwise, tradable resources start at 0 and turn 1 begins with production.") + " " + Object.keys(game.config.countries).length + " countries.";
  const locked = st.turn > 0;
  const S = engine.settings;
  $("settings").replaceChildren(...Object.entries(SETTING_INFO).map(([k, [label, src]]) => {
    let input;
    if (typeof S[k] === "boolean") { input = el("input", { type: "checkbox", checked: S[k], disabled: locked }); input.onchange = () => setSetting(k, input.checked); }
    else if (k === "ghgRemoveAt") { input = el("span", { className: "seg" }, ...[["PROD", "News and income"], ["MAINT", "Maintenance"], ["UPGRADE", "Spending"]].map(([v, t]) => el("button", { type: "button", className: S[k] === v ? "on" : "", textContent: t, disabled: locked, onclick: () => setSetting(k, v) }))); }
    else { input = el("input", { type: "number", value: S[k], disabled: locked }); input.onchange = () => setSetting(k, Math.floor(+input.value)); }
    return el("div", { className: "row" }, el("label", {}, input, " " + label), el("span", { className: src.startsWith("GAP") ? "gap" : "hint", textContent: src }));
  }));
}
function setSetting(k, v) { game.config.settings = { ...(game.config.settings || {}), [k]: v }; engine = SunEngine.create(game.config); save(); render(); }
for (const b of $("periodSel").children) b.onclick = () => { if (server) return; period = b.dataset.p; safeLocal.setItem("sun-dais-period", period); load(); clearScan(); render(); };
$("adjApply").onclick = () => {
  const delta = {}; for (const k of ALL) { const n = Math.floor(+$("adj" + k).value || 0); if (n) delta[k] = n; }
  try { commit({ type: "adjust", c: $("adjC").value, delta, reason: $("adjWhy").value.trim() }); for (const k of ALL) $("adj" + k).value = 0; $("adjWhy").value = ""; } catch (e) { alert(e.message); }
};
$("crisisBtn").onclick = () => { const r = prompt("Reason for putting " + cname($("adjC").value) + " in crisis:"); if (r) try { commit({ type: "crisis", c: $("adjC").value, reason: r }); } catch (e) { alert(e.message); } };
$("backup").onclick = () => { const a = el("a", { href: URL.createObjectURL(new Blob([JSON.stringify(SunCodes.gameFile(game), null, 1)], { type: "application/json" })), download: `sun-dais-${period}-turn${view.state.turn}-${new Date().toISOString().slice(0, 16).replace(":", "")}.json` }); document.body.append(a); a.click(); a.remove(); };
$("restore").onchange = async (e) => { const f = e.target.files[0]; if (f) await openGameFile(f); e.target.value = ""; };
$("openGame").onclick = () => $("restore").click();
$("saveGame").onclick = () => $("backup").click();
async function openGameFile(f, text) {
  try {
    const g = SunCodes.readGameFile(text ?? await f.text()); // any version: older files have no app/v/savedAt
    const from = g.config.period || period;
    if (from !== period) {
      if (server) throw Error("That file is for " + from + ", but this site holds " + period + ". Load it on the " + from + " site.");
      if (!confirm("That file is " + from + "'s game. Switch to " + from + " and load it there?")) return;
      period = from; safeLocal.setItem("sun-dais-period", period); load();
    }
    const test = SunEngine.create({ ...g.config, period }).replay(g.events);
    const st = test.state;
    if (!confirm("Load " + f.name + "?\n\n" + period + ", turn " + st.turn + ", " + (SunEngine.PHASE_LABEL[st.phase] || st.phase) + ", " + g.events.filter((x) => !x.voided).length + " actions." + (test.broken.length ? "\n\nWarning: " + test.broken.length + " action(s) in it no longer apply (for example, it was saved by an older version of the app)." : "") + "\n\nThis replaces the " + period + " game shown now.")) return;
    game = g; game.config.period = period; engine = SunEngine.create(game.config); save(); render(); toast("Opened " + f.name + ".");
  } catch (err) { alert(err.message); }
}
$("loadCfg").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    if (view.state.turn > 0) throw Error("The game has started. Start this class over first.");
    const w = JSON.parse(await f.text()); if (!w.countries) throw Error("This isn't a weighting app export.");
    for (const [c, x] of Object.entries(w.countries)) { if (!x.facts || !x.engineLevels) throw Error(c + " is missing facts or engine levels."); }
    game.config = { ...w, settings: { ...(game.config.settings || {}), maxLevel: w.maxLevel || 20 }, period, emails: game.config.emails }; engine = SunEngine.create(game.config); save(); render();
  } catch (err) { alert(err.message); } e.target.value = "";
};
$("resetGame").onclick = () => { if (confirm("Erase every action for " + period + " and start over? Save a game file first if you need one.")) { const f = freshGame(); game.events = f.events; game.seq = 0; game.inbox = []; if (game.config.settings?.startTroops === undefined) { game.config.settings = { ...(game.config.settings || {}), startTroops: true }; engine = SunEngine.create(game.config); } save(); clearScan(); render(); } };
$("jumpBtn").onclick = () => { const t = Math.floor(+$("jumpTurn").value), ph = $("jumpPhase").dataset.v || "SPEND"; if (!confirm("Set the game to turn " + t + ", " + PHASE_LABEL[ph] + "? Nothing is produced or paid by this; use Correction for numbers.")) return; try { commit({ type: "jump", turn: t, phase: ph }); } catch (e) { alert(e.message); } };
for (const b of $("jumpPhase").children) b.onclick = () => { $("jumpPhase").dataset.v = b.dataset.p; for (const x of $("jumpPhase").children) x.classList.toggle("on", x === b); };
$("logout").onclick = async () => { try { await api("logout", {}); } catch {} safeSession.removeItem("sun-desk-token"); server.token = ""; needLogin(); };
$("pwSave").onclick = async () => { try { const r = await api("password", { current: $("pwCur").value, next: $("pwNew").value }); if (!r.token) throw Error(r.error || "Not changed."); server.token = r.token; safeSession.setItem("sun-desk-token", r.token); $("pwNote").textContent = "Password changed. Other laptops must log in again."; $("pwCur").value = $("pwNew").value = ""; } catch (e) { $("pwNote").textContent = e.message; } };
$("logCsv").onclick = async () => {
  const r = await api("log"); const q = (v) => '"' + String(v ?? "").replace(/"/g, '""') + '"';
  const csv = ["time,action,detail", ...(r.log || []).map((x) => [x.time, x.action, JSON.stringify(x.detail || "")].map(q).join(","))].join("\n");
  const a = el("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: "sun-dais-" + period + "-action-log.csv" }); document.body.append(a); a.click(); a.remove();
};

const GUIDE_KEY = "sun-dais-guide-seen";
// Step-by-step guide (Tillotson, Dec 9): opens the first time, and from the button in the top left corner.
(function () {
  const g = document.getElementById("guide"), open = () => { g.hidden = false; g.querySelector(".gclose").focus(); }, close = () => { g.hidden = true; safeLocal.setItem(GUIDE_KEY, "1"); };
  document.getElementById("guideBtn").onclick = open;
  g.querySelectorAll(".gclose").forEach((b) => b.onclick = close);
  g.addEventListener("click", (e) => { if (e.target === g) close(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !g.hidden) close(); });
  if (!safeLocal.getItem(GUIDE_KEY)) open();
  if (!server) noSaveBanner("Warning: this page can't save in this browser window. The game is kept in memory only, so reloading or closing the page loses it. Use Setup → Save game file often, or open sun-dais.html as a file in Chrome or Edge instead.");
})();
boot();


// ---------- history snapshots (Dec 11) ----------
// The log already holds every action from the start; these are the numbers at each phase change, so the game file
// shows the whole game at a glance even without replaying it.
function snapshot(why) {
  const st = engine.replay(game.events).state;
  (game.history ||= []).push({ turn: st.turn, phase: st.phase, ghg: st.ghg, at: new Date().toISOString(), why, code: engine.stateCode(st) });
  save();
}

// ---------- notes (Dec 11): the dais's own notes and AI notes, saved in the game file ----------
var noteFilter = "all"; // var: render() can run before this line
const noteC = () => $("noteC").value || "";
function renderNotes(st) {
  if (!$("noteList")) return;
  const notes = game.notes || [];
  const turns = [...new Set(notes.map((n) => n.turn))].sort((a, b) => b - a);
  $("noteFilter").replaceChildren(...[["all", "All"], ...turns.map((t) => ["t" + t, "Turn " + t])].map(([v, t]) => el("button", { type: "button", className: noteFilter === v ? "on" : "", textContent: t, onclick: () => { noteFilter = v; renderNotes(view.state); } })));
  const show = notes.filter((n) => noteFilter === "all" || "t" + n.turn === noteFilter).slice().reverse();
  $("noteList").replaceChildren(...(show.length ? show.map((n) => {
    const text = el("div", { style: "white-space:pre-wrap", textContent: n.text });
    return el("div", { className: "box", style: "margin:8px 0" },
      el("div", { className: "row" }, el("span", { className: "hint", textContent: "Turn " + n.turn + (n.phase ? ", " + (PHASE_LABEL[n.phase] || n.phase) : "") + " · " + new Date(n.at).toLocaleString() }), n.c ? el("span", {}, SunCodes.flagEl(n.c), " " + cname(n.c)) : null, el("span", { className: "grow" }),
        el("button", { className: "light", type: "button", textContent: "Edit", onclick: () => { const v = prompt("Edit note", n.text); if (v != null && v.trim()) { n.text = v.trim(); n.edited = new Date().toISOString(); save(); renderNotes(view.state); } } }),
        el("button", { className: "light", type: "button", textContent: "Delete", onclick: () => { if (confirm("Delete this note?")) { game.notes = game.notes.filter((x) => x !== n); save(); renderNotes(view.state); } } })),
      text);
  }) : [el("p", { className: "hint", textContent: "No notes yet." })]));
}
$("noteAdd").onclick = () => {
  const text = $("noteIn").value.trim(); if (!text) return;
  const st = view.state;
  (game.notes ||= []).push({ id: "n" + Date.now().toString(36), at: new Date().toISOString(), turn: st.turn, phase: st.phase, c: noteC() || undefined, text });
  $("noteIn").value = ""; $("noteC").value = ""; save(); renderNotes(st); toast("Note added.");
};
