// SUN live link. Sends small JSON messages between the Dais and every Planner through public relays that the
// school network lets through (tested Dec 2026): EMQX MQTT, Nostr (nos.lol), a WebTorrent tracker, PubNub and ntfy.sh.
// Every message goes out on every relay that is connected, and the receiver drops duplicates, so any one relay
// getting through is enough. Adapters come from sun-network-test.html.
//
// SunNet.start({ room, me, onMessage(msg), onStatus(list) })   SunNet.send(obj)   SunNet.stop()   SunNet.status()
// Messages are public to anyone who knows the room key, so the game checks every action (PINs, the engine's rules).
(function (root) {
"use strict";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const enc = new TextEncoder(), dec = new TextDecoder();
function rid(n = 8) { return Array.from(crypto.getRandomValues(new Uint8Array(n)), b => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join(""); }
function log(...a) { try { console.log("[SUN net]", ...a); } catch (e) {} }
/* ============ SHA-256 (pure JS, so it works even without crypto.subtle) ============ */
const SHA_K = (() => { const k = [], isP = n => { for (let i = 2; i * i <= n; i++) if (n % i === 0) return false; return true; };
  for (let n = 2; k.length < 64; n++) if (isP(n)) k.push((Math.cbrt(n) % 1) * 4294967296 | 0); return k; })();
const SHA_H = (() => { const h = [], isP = n => { for (let i = 2; i * i <= n; i++) if (n % i === 0) return false; return true; };
  for (let n = 2; h.length < 8; n++) if (isP(n)) h.push((Math.sqrt(n) % 1) * 4294967296 | 0); return h; })();
function sha256(msg) {
  const l = msg.length, bl = ((l + 9 + 63) >> 6) << 6, b = new Uint8Array(bl); b.set(msg); b[l] = 0x80;
  const dv = new DataView(b.buffer); dv.setUint32(bl - 4, (l * 8) >>> 0); dv.setUint32(bl - 8, Math.floor(l * 8 / 4294967296));
  const H = SHA_H.slice(), W = new Int32Array(64), ror = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < bl; o += 64) {
    for (let i = 0; i < 16; i++) W[i] = dv.getInt32(o + i * 4);
    for (let i = 16; i < 64; i++) { const a = W[i - 15], c = W[i - 2]; W[i] = (W[i - 16] + (ror(a, 7) ^ ror(a, 18) ^ (a >>> 3)) + W[i - 7] + (ror(c, 17) ^ ror(c, 19) ^ (c >>> 10))) | 0; }
    let [a, bb, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + SHA_K[i] + W[i]) | 0;
      const t2 = ((ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + bb) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }
  const out = new Uint8Array(32), odv = new DataView(out.buffer); H.forEach((x, i) => odv.setInt32(i * 4, x)); return out;
}
const hex = u => Array.from(u, b => b.toString(16).padStart(2, "0")).join("");
const unhex = s => new Uint8Array(s.match(/../g).map(h => parseInt(h, 16)));
const concat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
const latin1 = u => String.fromCharCode.apply(null, Array.from(u));

/* ============ Schnorr signatures (BIP-340), needed to post on Nostr relays ============ */
const SP = 2n ** 256n - 2n ** 32n - 977n, SN = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141n;
const SG = [0x79BE667EF9DCBBAC55A06295CE870B07029BFCDB2DCE28D959F2815B16F81798n, 0x483ADA7726A3C4655DA4FBFC0E1108A8FD17B448A68554199C47D08FFB10D4B8n];
const md = (a, m = SP) => { const r = a % m; return r >= 0n ? r : r + m; };
function minv(a, m = SP) { let [r0, r1] = [md(a, m), m], [s0, s1] = [1n, 0n]; while (r1 !== 0n) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [s0, s1] = [s1, s0 - q * s1]; } return md(s0, m); }
function padd(A, B) {
  if (!A) return B; if (!B) return A;
  let l;
  if (A[0] === B[0]) { if (md(A[1] + B[1]) === 0n) return null; l = md(3n * A[0] * A[0] * minv(2n * A[1])); }
  else l = md((B[1] - A[1]) * minv(B[0] - A[0]));
  const x = md(l * l - A[0] - B[0]); return [x, md(l * (A[0] - x) - A[1])];
}
function pmul(k, Pt = SG) { let R = null; while (k > 0n) { if (k & 1n) R = padd(R, Pt); Pt = padd(Pt, Pt); k >>= 1n; } return R; }
const b2i = u => BigInt("0x" + (hex(u) || "0")), i2b = n => unhex(n.toString(16).padStart(64, "0"));
function tagged(tag, ...parts) { const t = sha256(enc.encode(tag)); return sha256(concat(t, t, ...parts)); }
function schnorrKey() { let d; do { d = md(b2i(crypto.getRandomValues(new Uint8Array(32))), SN); } while (d === 0n); const P = pmul(d); return { d, px: i2b(P[0]), even: P[1] % 2n === 0n }; }
function schnorrSign(msg, key, aux) {
  const d = key.even ? key.d : SN - key.d;
  const t = i2b(d).map((x, i) => x ^ tagged("BIP0340/aux", aux)[i]);
  const k0 = md(b2i(tagged("BIP0340/nonce", t, key.px, msg)), SN); if (k0 === 0n) throw new Error("bad nonce");
  const R = pmul(k0), k = R[1] % 2n === 0n ? k0 : SN - k0;
  const e = md(b2i(tagged("BIP0340/challenge", i2b(R[0]), key.px, msg)), SN);
  return concat(i2b(R[0]), i2b(md(k + e * d, SN)));
}

/* ============ Adapters: open(room, onMsg, onDown) -> Promise<{ send(obj), close() }> ============
   Copied from sun-network-test.html, with a game topic and an onDown callback when the connection drops. */
const PREFIX = "sunsim-game";

function mqttAdapter(url) {
  return { open(room, onMsg, onDown) {
    return new Promise((resolve, reject) => {
      const topic = PREFIX + "/" + room;
      const str = s => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
      const pkt = (h, body) => { const len = []; let x = body.length; do { let d = x % 128; x = Math.floor(x / 128); if (x > 0) d |= 128; len.push(d); } while (x > 0); return new Uint8Array([h, ...len, ...body]); };
      let ws; try { ws = new WebSocket(url, ["mqtt"]); } catch (e) { return reject(e); }
      ws.binaryType = "arraybuffer";
      let buf = new Uint8Array(0), ping = null, ready = false;
      const api = {
        send(obj) { if (ws.readyState !== 1) throw new Error("connection closed"); ws.send(pkt(0x30, [...str(topic), ...enc.encode(JSON.stringify(obj))])); },
        close() { clearInterval(ping); if (ws.readyState === 1) { try { ws.send(new Uint8Array([0xE0, 0])); } catch (e) {} } try { ws.close(); } catch (e) {} },
      };
      ws.onopen = () => ws.send(pkt(0x10, [...str("MQTT"), 4, 2, 0, 60, ...str("sun" + rid(12))]));
      ws.onerror = () => { if (!ready) reject(new Error("could not open connection (blocked or unreachable)")); };
      ws.onclose = e => { clearInterval(ping); if (!ready) reject(new Error("connection closed, code " + e.code)); else onDown("closed"); };
      ws.onmessage = ev => {
        const d = new Uint8Array(ev.data); buf = concat(buf, d);
        while (buf.length >= 2) {
          let mul = 1, len = 0, i = 1, b;
          do { if (i >= buf.length) return; b = buf[i++]; len += (b & 127) * mul; mul *= 128; } while (b & 128);
          if (buf.length < i + len) return;
          const hdr = buf[0], body = buf.slice(i, i + len); buf = buf.slice(i + len);
          const type = hdr >> 4;
          if (type === 2) { if (body[1] !== 0) return reject(new Error("broker refused, code " + body[1])); ws.send(pkt(0x82, [0, 1, ...str(topic), 0])); }
          else if (type === 9) { ready = true; ping = setInterval(() => { if (ws.readyState === 1) ws.send(new Uint8Array([0xC0, 0])); }, 30000); resolve(api); }
          else if (type === 3) {
            let off = 2 + ((body[0] << 8) | body[1]); if ((hdr >> 1) & 3) off += 2;
            try { onMsg(JSON.parse(dec.decode(body.slice(off)))); } catch (e) {}
          }
        }
      };
    });
  } };
}

function nostrAdapter(url) {
  const KIND = 25050; // "ephemeral" kind: relays pass it on live and don't store it
  return { open(room, onMsg, onDown) {
    return new Promise((resolve, reject) => {
      const tag = PREFIX + "-" + room, sub = rid(10);
      let key; try { key = schnorrKey(); } catch (e) { return reject(e); }
      const pub = hex(key.px);
      let ws; try { ws = new WebSocket(url); } catch (e) { return reject(e); }
      let ready = false;
      const api = {
        send(obj) {
          if (ws.readyState !== 1) throw new Error("connection closed");
          const ev = { pubkey: pub, created_at: Math.floor(Date.now() / 1000), kind: KIND, tags: [["t", tag]], content: JSON.stringify(obj) };
          const id = sha256(enc.encode(JSON.stringify([0, ev.pubkey, ev.created_at, ev.kind, ev.tags, ev.content])));
          ev.id = hex(id); ev.sig = hex(schnorrSign(id, key, crypto.getRandomValues(new Uint8Array(32))));
          ws.send(JSON.stringify(["EVENT", ev]));
        },
        close() { try { if (ws.readyState === 1) ws.send(JSON.stringify(["CLOSE", sub])); ws.close(); } catch (e) {} },
      };
      const go = () => { if (!ready) { ready = true; resolve(api); } };
      ws.onopen = () => { ws.send(JSON.stringify(["REQ", sub, { kinds: [KIND], "#t": [tag], since: Math.floor(Date.now() / 1000) - 30 }])); setTimeout(go, 3000); };
      ws.onerror = () => { if (!ready) reject(new Error("could not open connection (blocked or unreachable)")); };
      ws.onclose = e => { if (!ready) reject(new Error("connection closed, code " + e.code)); else onDown("closed"); };
      ws.onmessage = ev => {
        let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
        if (m[0] === "EOSE" && m[1] === sub) go();
        else if (m[0] === "EVENT" && m[1] === sub && m[2]) { try { onMsg(JSON.parse(m[2].content)); } catch (e) {} }
        else if (m[0] === "OK" && m[2] === false) log(url, "relay rejected post:", m[3]);
      };
    });
  } };
}

function trackerAdapter(url) {
  // WebTorrent trackers pass "offers" between browsers in the same swarm; the message rides inside the offer.
  // Each offer reaches one random browser in the swarm, so we send many to reach the whole class.
  return { open(room, onMsg, onDown) {
    return new Promise((resolve, reject) => {
      const info = latin1(sha256(enc.encode(PREFIX + ":" + room)).slice(0, 20));
      const peer = latin1(enc.encode("-SN0002-" + rid(12)));
      let ws; try { ws = new WebSocket(url); } catch (e) { return reject(e); }
      let ready = false, keep = null;
      const ann = extra => { if (ws.readyState === 1) ws.send(JSON.stringify(Object.assign({ action: "announce", info_hash: info, peer_id: peer, numwant: 0, uploaded: 0, downloaded: 0, left: 1 }, extra))); };
      const api = {
        send(obj) {
          if (ws.readyState !== 1) throw new Error("connection closed");
          const sdp = "SUNSIM:" + JSON.stringify(obj);
          // Keep each announce under about 16 KB (trackers hang up on big ones): fewer copies of a big message.
          const offers = Array.from({ length: Math.max(3, Math.min(12, Math.floor(16000 / sdp.length))) }, () => ({ offer: { type: "offer", sdp }, offer_id: latin1(crypto.getRandomValues(new Uint8Array(20))) }));
          ann({ numwant: offers.length, offers });
        },
        close() { clearInterval(keep); try { ann({ event: "stopped", offers: [] }); ws.close(); } catch (e) {} },
        small: true, // a tracker drops the connection on big announces, so it carries only one-piece messages
      };
      ws.onopen = () => ann({ event: "started", offers: [] });
      ws.onerror = () => { if (!ready) reject(new Error("could not open connection (blocked or unreachable)")); };
      ws.onclose = e => { clearInterval(keep); if (!ready) reject(new Error("connection closed, code " + e.code)); else onDown("closed"); };
      ws.onmessage = ev => {
        let d; try { d = JSON.parse(ev.data); } catch (e) { return; }
        if (d["failure reason"]) { if (!ready) reject(new Error("tracker said: " + d["failure reason"])); return; }
        if (d.offer && typeof d.offer.sdp === "string" && d.offer.sdp.startsWith("SUNSIM:")) { try { onMsg(JSON.parse(d.offer.sdp.slice(7))); } catch (e) {} return; }
        if (!ready && (d.interval !== undefined || d.complete !== undefined)) { ready = true; keep = setInterval(() => { try { ann({ offers: [] }); } catch (e) {} }, 30000); resolve(api); }
      };
    });
  } };
}

function ntfyAdapter() {
  // Live WebSocket first; if that's blocked, plain HTTP polling every 2.5 seconds.
  return { open(room, onMsg, onDown) {
    const topic = PREFIX + "-" + room;
    const post = obj => fetch("https://ntfy.sh/" + topic, { method: "POST", body: JSON.stringify(obj) }).then(r => { if (!r.ok) throw new Error("publish HTTP " + r.status); });
    const viaWs = () => new Promise((resolve, reject) => {
      let ws; try { ws = new WebSocket("wss://ntfy.sh/" + topic + "/ws"); } catch (e) { return reject(e); }
      let ready = false;
      ws.onerror = () => { if (!ready) reject(new Error("blocked")); };
      ws.onclose = e => { if (!ready) reject(new Error("closed " + e.code)); else onDown("closed"); };
      ws.onmessage = ev => {
        let d; try { d = JSON.parse(ev.data); } catch (e) { return; }
        if (d.event === "open" && !ready) { ready = true; resolve({ send: post, close() { try { ws.close(); } catch (e) {} }, mode: "live" }); }
        else if (d.event === "message") { try { onMsg(JSON.parse(d.message)); } catch (e) {} }
      };
      setTimeout(() => { if (!ready) { try { ws.close(); } catch (e) {} reject(new Error("timed out")); } }, 8000);
    });
    const viaPoll = async () => {
      const seen = new Set(); let since = String(Math.floor(Date.now() / 1000) - 5), stop = false, fails = 0;
      const poll = async () => {
        const r = await fetch("https://ntfy.sh/" + topic + "/json?poll=1&since=" + since, { cache: "no-store" });
        if (!r.ok) throw new Error("HTTP " + r.status);
        for (const line of (await r.text()).split("\n")) {
          if (!line.trim()) continue; let d; try { d = JSON.parse(line); } catch (e) { continue; }
          if (d.event === "message" && !seen.has(d.id)) { seen.add(d.id); since = d.id; try { onMsg(JSON.parse(d.message)); } catch (e) {} }
        }
      };
      await poll();
      (async () => { while (!stop) { await sleep(2500); if (stop) break; try { await poll(); fails = 0; } catch (e) { if (++fails > 5) { stop = true; onDown("polling failed"); } } } })();
      return { send: post, close() { stop = true; }, mode: "polling" };
    };
    return viaWs().catch(() => viaPoll());
  } };
}

function pubnubAdapter() {
  // PubNub's public "demo" keys, plain HTTP long-polling.
  return { async open(room, onMsg, onDown) {
    const ch = PREFIX + "-" + room, uuid = "sun" + rid(10), base = "https://ps.pndsn.com";
    const ctl = new AbortController(); let stop = false, fails = 0;
    const sub = async (tt, tr) => {
      const r = await fetch(base + "/v2/subscribe/demo/" + ch + "/0?uuid=" + uuid + "&tt=" + tt + (tr ? "&tr=" + tr : ""), { signal: ctl.signal, cache: "no-store" });
      if (!r.ok) throw new Error("HTTP " + r.status); return r.json();
    };
    let r = await sub("0"); let tt = r.t.t, tr = r.t.r;
    (async () => {
      while (!stop) {
        try { r = await sub(tt, tr); tt = r.t.t; tr = r.t.r; fails = 0; for (const m of (r.m || [])) { try { onMsg(m.d); } catch (e) {} } }
        catch (e) { if (stop) break; if (++fails > 6) { stop = true; onDown("lost"); break; } await sleep(2000); }
      }
    })();
    return {
      send(obj) { return fetch(base + "/publish/demo/demo/0/" + ch + "/0/" + encodeURIComponent(JSON.stringify(obj)) + "?uuid=" + uuid, { cache: "no-store" }).then(r => { if (!r.ok) throw new Error("publish HTTP " + r.status); }); },
      close() { stop = true; ctl.abort(); },
    };
  } };
}

// The five services that passed the two-laptop test. backup: only used to send when fewer than 2 others are up
// (ntfy.sh limits how much one school network can post).
const SERVICES = [
  { key: "mqtt", name: "EMQX (MQTT)", make: () => mqttAdapter("wss://broker.emqx.io:8084/mqtt") },
  { key: "nostr", name: "Nostr (nos.lol)", make: () => nostrAdapter("wss://nos.lol") },
  { key: "mqtt2", name: "HiveMQ (MQTT)", make: () => mqttAdapter("wss://broker.hivemq.com:8884/mqtt") }, // spares from the network test page,
  { key: "nostr2", name: "Nostr (damus)", make: () => nostrAdapter("wss://relay.damus.io") },              // in case one of the five is down
  { key: "pubnub", name: "PubNub", make: () => pubnubAdapter() },
  { key: "tracker", name: "WebTorrent tracker", make: () => trackerAdapter("wss://tracker.webtorrent.dev") },
  { key: "ntfy", name: "ntfy.sh", backup: true, make: () => ntfyAdapter() },
];

/* ============ the multiplexer ============ */
const CHUNK = 2600; // ntfy.sh caps a message at 4 KB; PubNub sends it in a URL
const MAX_PARTS = 24, MAX_OPEN = 32; // biggest chunked message we put back together (about 60 KB: the dais's state with a big map), and how many at once
const me = rid(10);
let room = null, onMessage = () => {}, onStatus = () => {}, running = false;
const links = new Map(); // key -> { svc, state: "connecting" | "up" | "down", api, err, tries }
const seen = new Set(), seenOrder = [], parts = new Map();
function markSeen(id) { seen.add(id); seenOrder.push(id); if (seenOrder.length > 3000) seen.delete(seenOrder.shift()); }
function status() { return SERVICES.map((s) => { const l = links.get(s.key); return { key: s.key, name: s.name, state: l ? l.state : "off", err: l?.err || "", mode: l?.api?.mode || "" }; }); }
const upCount = () => [...links.values()].filter((l) => l.state === "up").length;
function emitStatus() { try { onStatus(status()); } catch (e) {} }

function receive(m) {
  if (!m || typeof m !== "object" || m.from === me) return;
  if (m.t === "chunk") {
    if (seen.has(m.mid)) return;
    // Caps, so a flood of chunk pieces can't fill memory: a few pieces per message, a bounded number of messages
    // being put together at once, and every piece the right shape.
    if (!Number.isInteger(m.n) || m.n < 2 || m.n > MAX_PARTS || !Number.isInteger(m.k) || m.k < 0 || m.k >= m.n || typeof m.d !== "string" || m.d.length > CHUNK) return;
    let p = parts.get(m.mid);
    if (!p) {
      if (parts.size >= MAX_OPEN) parts.delete(parts.keys().next().value); // forget the oldest half-built message
      p = { n: m.n, got: new Array(m.n), have: 0, at: Date.now() }; parts.set(m.mid, p);
    }
    if (p.n !== m.n) return;
    if (p.got[m.k] === undefined) { p.got[m.k] = m.d; p.have++; }
    if (p.have === p.n) { parts.delete(m.mid); markSeen(m.mid); try { onMessage(JSON.parse(p.got.join(""))); } catch (e) { log("bad chunked message", e); } }
    for (const [k, v] of parts) if (Date.now() - v.at > 120000) parts.delete(k);
    return;
  }
  if (!m.mid || seen.has(m.mid)) return;
  markSeen(m.mid);
  try { onMessage(m); } catch (e) { log("handler error", e); }
}

async function connect(svc) {
  const prev = links.get(svc.key);
  const l = { svc, state: "connecting", api: null, err: "", tries: (prev?.tries || 0) };
  links.set(svc.key, l); emitStatus();
  const myRoom = room;
  try {
    const mine = () => links.get(svc.key) === l; // a late close from an old connection must not touch the new one
    const opening = svc.make().open(room, receive, (why) => { if (mine()) down(svc, why, myRoom); });
    let late = false;
    opening.then((api) => { if (late) { try { api.close(); } catch (e) {} } }, () => {}); // opened after we gave up: close it
    const api = await Promise.race([opening, sleep(15000).then(() => { late = true; throw new Error("timed out"); })]);
    if (!running || myRoom !== room || !mine()) { try { api.close(); } catch (e) {} return; }
    Object.assign(l, { api, state: "up", err: "", upAt: Date.now() }); emitStatus(); // tries are kept until it stays up a minute
    setTimeout(() => { if (links.get(svc.key) === l && l.state === "up") l.tries = 0; }, 60000);
  } catch (e) { down(svc, e.message, myRoom); }
}
function down(svc, why, myRoom) {
  if (!running || myRoom !== room) return;
  const l = links.get(svc.key); if (!l || l.state === "down") return; // already handled (close and error can both report it)
  try { l.api?.close(); } catch (e) {}
  l.state = "down"; l.err = why || "lost"; l.api = null; l.tries++; emitStatus();
  const wait = Math.min(120000, 5000 * 2 ** Math.min(5, l.tries - 1)); // 5 s, 10 s, 20 s … up to 2 minutes
  setTimeout(() => { if (running && myRoom === room && links.get(svc.key) === l) connect(svc); }, wait);
}

function send(obj) {
  if (!running) return 0;
  const m = { ...obj, mid: obj.mid || rid(12), from: me, at: Date.now() };
  markSeen(m.mid);
  const text = JSON.stringify(m);
  const msgs = text.length <= CHUNK ? [m] : Array.from({ length: Math.ceil(text.length / CHUNK) }, (_, k, a) => ({ t: "chunk", mid: m.mid, from: me, k, n: Math.ceil(text.length / CHUNK), d: text.slice(k * CHUNK, (k + 1) * CHUNK) }));
  const ups = [...links.values()].filter((l) => l.state === "up");
  const primaries = ups.filter((l) => !l.svc.backup).length;
  let paths = 0;
  for (const l of ups) {
    if (l.svc.backup && primaries >= 2) continue;
    if (l.api.small && msgs.length > 1) continue;
    try { for (const x of msgs) { const p = l.api.send(x); if (p && p.catch) p.catch((e) => log(l.svc.name, "send failed", e.message)); } paths++; }
    catch (e) { down(l.svc, e.message, room); }
  }
  return paths;
}

function start(opts) {
  stop();
  room = String(opts.room || "").toLowerCase().replace(/[^a-z0-9]/g, ""); if (!room) return;
  onMessage = opts.onMessage || (() => {}); onStatus = opts.onStatus || (() => {});
  running = true;
  for (const s of SERVICES) if (!opts.only || opts.only.includes(s.key)) connect(s);
}
function stop() {
  running = false;
  for (const l of links.values()) { try { l.api?.close(); } catch (e) {} }
  links.clear(); emitStatus();
}
root.SunNet = { start, stop, send, status, upCount, me, get room() { return room; }, SERVICES, newRoom: () => rid(4) + "-" + rid(4) };
})(typeof globalThis !== "undefined" ? globalThis : this);
