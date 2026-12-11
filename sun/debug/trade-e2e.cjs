// Debug harness (Dec 11): one Dais and several Planners in one browser, wired together by an in-memory live link,
// to check that a trade only happens when both countries agree. Run from the repo root:
//   node sun/tools/build.mjs && NODE_PATH=$(npm root -g) node sun/debug/trade-e2e.cjs
const { chromium } = require("playwright");
const path = require("path");
const DIST = "file://" + path.resolve(__dirname, "../dist") + "/";
let fails = 0; const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };

(async () => {
  const b = await chromium.launch(); const errs = [];
  const open = async (file, tag) => {
    const p = await b.newPage({ viewport: { width: 1300, height: 900 } });
    p.on("pageerror", (e) => errs.push(tag + ": " + e.message)); p.on("dialog", (d) => d.accept());
    await p.goto(DIST + file); await p.waitForTimeout(300);
    // the in-memory live link: every message goes into __out, and the harness hands it to every other page
    await p.evaluate((tag) => { window.__out = []; SunNet.send = (m) => { __out.push(JSON.parse(JSON.stringify({ ...m, mid: Math.random().toString(36).slice(2), from: tag }))); return 1; }; SunNet.upCount = () => 1; }, tag);
    p.tag = tag; return p;
  };
  const dais = await open("sun-dais.html", "dais");
  await dais.evaluate(() => { document.querySelectorAll(".gclose").forEach((x) => x.click()); game.config.live = true; game.config.autoApply = true; save(); liveSync(); });
  await dais.evaluate(() => { commit({ type: "advance" }); commit({ type: "advance" }); }); // turn 1: News → Trading
  console.log("dais:", await dais.evaluate(() => view.state.turn + " " + view.state.phase));
  const room = await dais.evaluate(() => game.config.room);

  const planners = {};
  for (const c of ["USA", "MEX", "BRA", "CHN", "JPN", "DEU"]) {
    const p = await open("sun-planner.html", c);
    await p.evaluate(() => { const g = $("guideClose"); if (g && g.offsetParent) g.click(); });
    await p.evaluate(([c, room]) => { st.country = c; st.room = room.toLowerCase().replace(/[^a-z0-9]/g, ""); st.daisId = null; $("pickBox").hidden = true; save(); }, [c, room]);
    planners[c] = p;
  }
  const pages = [dais, ...Object.values(planners)];
  const pump = async (rounds = 4) => { // deliver everything everyone sent, a few times over (answers make more messages)
    for (let i = 0; i < rounds; i++) {
      const sent = []; for (const p of pages) for (const m of await p.evaluate(() => __out.splice(0))) sent.push([p.tag, m]);
      if (!sent.length) break;
      for (const p of pages) { const mine = sent.filter(([t]) => t !== p.tag).map(([, m]) => m); if (mine.length) await p.evaluate((ms) => { for (const m of ms) try { liveMsg(m); } catch (e) { console.error(e); } }, mine); }
      await dais.waitForTimeout(150);
    }
  };
  for (const p of Object.values(planners)) await p.evaluate(() => hello()); // each Planner says hello when it connects
  await dais.evaluate(() => liveBroadcast(true)); await pump();
  console.log("     dais device lock:", await dais.evaluate(() => devLock() ? "on" : "off"), "· laptops known:", await dais.evaluate(() => Object.entries(game.config.devices || {}).map(([c, L]) => c + " " + L.length).join(", ")));
  for (const [c, p] of Object.entries(planners)) ok(await p.evaluate(() => !!board() && phase() === "TRADE"), c + " Planner has the turn from the dais (Trading)");

  const hold = (c) => dais.evaluate((c) => ({ ...view.state.countries[c].hold }), c);
  const request = (from, to, give, get) => planners[from].evaluate(([to, give, get]) => { const d = { to, give, get }; const it = { id: C.newId(), kind: "TRD", turn: turn(), period: st.period, c: st.country, body: tradeBody(d), summary: tradeSummary(d), d, sent: null }; st.plan.push(it); requestTrade(it); save(); renderPlan(); return it.id; }, [to, give, get]);
  const reqOf = (c, id) => planners[c].evaluate((id) => { const r = st.treqs.find((x) => x.id === id); return r ? { ans: r.ans || null } : null; }, id);
  const statusOf = (c, id) => planners[c].evaluate((id) => { const it = st.plan.find((x) => x.id === id); return it ? status(it) + (it.ans ? "/" + (it.ans.ok ? "accepted" : "declined") : "") : "gone"; }, id);
  const diff = (a, b) => Object.fromEntries(Object.keys(a).filter((k) => a[k] !== b[k]).map((k) => [k, b[k] - a[k]]));

  // 1) Both agree: USA gives 2 Food for 2 goods from MEX
  let u0 = await hold("USA"), m0 = await hold("MEX");
  const t1 = await request("USA", "MEX", { F: 2 }, { G: 2 }); await pump();
  ok((await reqOf("MEX", t1))?.ans === null, "1. MEX sees USA's request and hasn't answered");
  ok(JSON.stringify(await hold("USA")) === JSON.stringify(u0) && JSON.stringify(await hold("MEX")) === JSON.stringify(m0), "1. nothing moves while only USA has agreed");
  await planners.MEX.evaluate((id) => acceptReq(st.treqs.find((x) => x.id === id)), t1); await pump();
  await dais.evaluate(() => liveBroadcast(true)); await pump();
  const du = diff(u0, await hold("USA")), dm = diff(m0, await hold("MEX"));
  ok(du.F === -2 && du.G === 2 && dm.F === 2 && dm.G === -2 && Object.keys(du).length === 2 && Object.keys(dm).length === 2, "1. after MEX accepts: USA −2 Food +2 goods, MEX +2 Food −2 goods " + JSON.stringify({ du, dm }));
  ok((await statusOf("USA", t1)) === "done/accepted", "1. USA Planner shows the trade done and accepted (" + await statusOf("USA", t1) + ")");

  // 2) Decline: USA asks BRA, BRA says no
  u0 = await hold("USA"); let b0 = await hold("BRA");
  const t2 = await request("USA", "BRA", { E: 1 }, { F: 1 }); await pump();
  await planners.BRA.evaluate((id) => declineReq(st.treqs.find((x) => x.id === id)), t2); await pump();
  await dais.evaluate(() => liveBroadcast(true)); await pump();
  ok((await statusOf("USA", t2)).endsWith("declined"), "2. USA sees BRA declined (" + await statusOf("USA", t2) + ")");
  ok(JSON.stringify(await hold("USA")) === JSON.stringify(u0) && JSON.stringify(await hold("BRA")) === JSON.stringify(b0), "2. a declined trade moves nothing");

  // 3) Different terms: USA asks CHN for 1 goods for 1 Food; CHN sends its own trade with other numbers
  u0 = await hold("USA"); let c0 = await hold("CHN");
  await request("USA", "CHN", { F: 1 }, { G: 1 });
  await planners.CHN.evaluate(() => { const d = { to: "USA", give: { G: 3 }, get: { F: 1 } }; const it = { id: C.newId(), kind: "TRD", turn: turn(), period: st.period, c: st.country, body: tradeBody(d), summary: tradeSummary(d), d, sent: null }; st.plan.push(it); sendLive([it]); markSentLive([it]); save(); });
  await pump(); await dais.evaluate(() => liveBroadcast(true)); await pump();
  ok(JSON.stringify(await hold("USA")) === JSON.stringify(u0) && JSON.stringify(await hold("CHN")) === JSON.stringify(c0), "3. halves that don't match move nothing");

  // 4) One-sided: JPN sends a trade to DEU, DEU never answers
  let j0 = await hold("JPN"), d0 = await hold("DEU");
  const t4 = await request("JPN", "DEU", { T: 1 }, { G: 1 }); await pump();
  ok(JSON.stringify(await hold("JPN")) === JSON.stringify(j0) && JSON.stringify(await hold("DEU")) === JSON.stringify(d0), "4. one side alone moves nothing");
  ok((await dais.evaluate(() => Object.keys(view.state.offers).length)) >= 2, "4. the dais holds the lone halves as open offers (" + await dais.evaluate(() => Object.keys(view.state.offers).length) + ")");

  // 5) Someone else pretends to be DEU from another laptop and sends DEU's matching half
  const fake = await open("sun-planner.html", "fake"); await fake.evaluate(() => { const g = $("guideClose"); if (g && g.offsetParent) g.click(); });
  await fake.evaluate(([room]) => { st.country = "DEU"; st.room = room.toLowerCase().replace(/[^a-z0-9]/g, ""); $("pickBox").hidden = true; }, [room]);
  pages.push(fake); await fake.evaluate(() => hello()); await dais.evaluate(() => liveBroadcast(true)); await pump();
  await fake.evaluate((id) => { const d = { to: "JPN", give: { G: 1 }, get: { T: 1 } }; const it = { id: C.newId(), kind: "TRD", turn: turn(), period: st.period, c: "DEU", body: tradeBody(d), summary: tradeSummary(d), d, sent: null }; st.plan.push(it); sendLive([it]); }, t4);
  await pump(); await dais.evaluate(() => liveBroadcast(true)); await pump();
  ok(JSON.stringify(await hold("JPN")) === JSON.stringify(j0) && JSON.stringify(await hold("DEU")) === JSON.stringify(d0), "5. a second laptop sending as DEU is held for the dais to approve; nothing moves");
  console.log("     DEU laptops at the dais:", await dais.evaluate(() => JSON.stringify((game.config.devices.DEU || []).map((d) => ({ dev: d.dev, ok: !!d.ok })))));

  // 6) Trading ends: open offers expire and nothing moves
  await dais.evaluate(() => commit({ type: "advance" })); // Trading → maintenance (automatic) → Spending
  const notes = await dais.evaluate(() => view.state.notes.filter((t) => /expired/.test(t)).length);
  ok(notes >= 2, "6. lone offers expire when Trading ends (" + notes + " expiry notes)");
  await dais.evaluate(() => liveBroadcast(true)); await pump();
  ok((await statusOf("JPN", t4)) === "bad", "6. JPN's Planner shows its one-sided trade as not applied (" + await statusOf("JPN", t4) + ")");

  console.log("page errors:", errs.length ? errs : "none");
  console.log(fails ? fails + " failed" : "all passed"); await b.close(); process.exit(fails ? 1 : 0);
})();
