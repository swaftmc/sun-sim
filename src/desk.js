import { exchangeEngine } from "./engine.js";

// Builds the Durable Object class for one deployment's data set.
export function makeDesk(DATA) {
  return class Desk {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.engine = exchangeEngine(DATA);
    const fresh = this.engine.initial();
    this.ready = state.storage.get("state").then((s) => (s && s.version === fresh.version ? s : fresh));
    this.auth = state.storage.get("auth").then(async (a) => {
      if (a) return a;
      const created = { hash: await this.hash("12345") };
      await state.storage.put("auth", created);
      return created;
    });
  }

  async hash(text) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  async snapshot() {
    const stored = await this.ready;
    this.ready = Promise.resolve(stored);
    return stored;
  }

  async persist(next) {
    this.ready = Promise.resolve(next);
    await this.state.storage.put("state", next);
    return next;
  }

  async tokenFor(request) { return request.headers.get("x-desk-token") || ""; }

  async authorized(request) {
    const token = await this.tokenFor(request);
    if (!token) return false;
    const sessions = (await this.state.storage.get("sessions")) || {};
    return Object.hasOwn(sessions, token);
  }

  async startSession() {
    const sessions = (await this.state.storage.get("sessions")) || {};
    const token = crypto.randomUUID();
    sessions[token] = Date.now();
    const keys = Object.keys(sessions).sort((a, b) => sessions[b] - sessions[a]).slice(0, 40);
    await this.state.storage.put("sessions", Object.fromEntries(keys.map((k) => [k, sessions[k]])));
    return token;
  }

  async appendLog(entry) {
    const log = (await this.state.storage.get("log")) || [];
    log.push({ time: new Date().toISOString(), ...entry });
    if (log.length > 5000) log.splice(0, log.length - 5000);
    await this.state.storage.put("log", log);
  }

  async fetch(request) {
    const url = new URL(request.url);
    const json = (body, status = 200) => Response.json(body, { status });

    if (request.method === "POST" && url.pathname === "/login") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "Invalid login." }, 400); }
      const auth = await this.auth;
      if ((await this.hash(body.password)) !== auth.hash) return json({ error: "Wrong password." }, 401);
      const token = await this.startSession();
      await this.appendLog({ action: "login" });
      return json({ token });
    }

    if (!(await this.authorized(request))) return json({ error: "Password required." }, 401);

    if (request.method === "POST" && url.pathname === "/logout") {
      const token = await this.tokenFor(request), sessions = (await this.state.storage.get("sessions")) || {};
      delete sessions[token];
      await this.state.storage.put("sessions", sessions);
      await this.appendLog({ action: "logout" });
      return json({ ok: true });
    }

    if (request.method === "POST" && url.pathname === "/password") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "Invalid password change." }, 400); }
      const auth = await this.auth;
      if ((await this.hash(body.current)) !== auth.hash) return json({ error: "Current password is wrong." }, 400);
      if (typeof body.next !== "string" || body.next.length < 1) return json({ error: "Enter a new password." }, 400);
      const saved = { hash: await this.hash(body.next) };
      await this.state.storage.put("auth", saved);
      this.auth = Promise.resolve(saved);
      await this.state.storage.put("sessions", {});
      const token = await this.startSession();
      await this.appendLog({ action: "password" });
      return json({ token });
    }

    if (request.method === "GET" && url.pathname === "/log") {
      return json({ log: (await this.state.storage.get("log")) || [] });
    }

    if (request.method === "GET" && url.pathname === "/state") {
      return Response.json(await this.snapshot());
    }

    if (request.method === "POST" && url.pathname === "/command") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "Invalid command." }, 400); }
      if (body.type === "reset") {
        const fresh = this.engine.initial();
        await this.persist(fresh);
        await this.appendLog({ action: "reset" });
        return json({ state: fresh, event: { type: "reset" } });
      }
      const current = await this.snapshot();
      try {
        const event = this.engine.decide(current, body, new Date().toISOString());
        this.engine.apply(current, event);
        await this.persist(current);
        const detail = event.type === "trade" ? { moves: event.moves }
          : event.type === "adjust" ? { changes: event.changes }
          : event.type === "upgrade" ? { c: event.c, engine: event.engine, level: event.level, costs: event.costs, spends: event.spends }
          : event.type === "undo" ? { kind: event.kind || "trade", id: event.id }
          : event.type === "new" ? { production: event.production }
          : {};
        await this.appendLog({ action: event.type, round: event.round, eventTime: event.time, detail });
        return json({ state: current, event });
      } catch (err) {
        await this.appendLog({ action: "rejected", round: body.round, detail: { type: body.type, error: err.message } });
        return json({ error: err.message, state: current }, 409);
      }
    }

    return json({ error: "Not found." }, 404);
  }
  };
}
