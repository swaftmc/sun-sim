import { buildCardsPdf, qrMatrix } from "./pdf.js";

// QR as compact SVG path with a 2-module quiet zone.
function qrSvg(payload) {
  const qr = qrMatrix(payload);
  const n = qr.length, quiet = 2;
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (qr[r][c]) d += `M${c + quiet} ${r + quiet}h1v1h-1z`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + quiet * 2} ${n + quiet * 2}" shape-rendering="crispEdges">` +
    `<rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

// Shared Worker routes so each deployment only supplies its own DATA and Desk class.
export function makeWorker(DATA) {
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      const origin = url.origin + "/";
      const cors = {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "content-type, x-desk-token",
      };
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
      const withCors = async (pending) => {
        const res = await pending;
        const h = new Headers(res.headers);
        for (const [k, v] of Object.entries(cors)) h.set(k, v);
        return new Response(await res.text(), { status: res.status, headers: h });
      };

      if (url.pathname === "/api/data") return Response.json(DATA, { headers: cors });

      const desk = env.DESK.get(env.DESK.idFromName("main"));
      const proxy = (path) => withCors(desk.fetch(new URL("https://desk" + path), {
        method: request.method,
        headers: request.headers,
        body: request.method === "GET" ? undefined : request.body,
      }));

      if (url.pathname === "/api/login" && request.method === "POST") return proxy("/login");
      if (url.pathname === "/api/logout" && request.method === "POST") return proxy("/logout");
      if (url.pathname === "/api/password" && request.method === "POST") return proxy("/password");
      if (url.pathname === "/api/log" && request.method === "GET") return proxy("/log");
      if (url.pathname === "/api/state" && request.method === "GET") return proxy("/state");
      if (url.pathname === "/api/command" && request.method === "POST") return proxy("/command");

      const qrMatch = url.pathname.match(/^\/qr\/([A-Z]{3})\.svg$/);
      if (qrMatch && DATA.countries[qrMatch[1]]) {
        return new Response(qrSvg(origin + "?card=" + qrMatch[1]), {
          headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400", ...cors },
        });
      }

      if (url.pathname === "/delegation-cards.pdf") {
        const pdf = buildCardsPdf(DATA, origin);
        return new Response(pdf, {
          headers: {
            "content-type": "application/pdf",
            "content-disposition": 'inline; filename="delegation-cards.pdf"',
            "cache-control": "public, max-age=3600",
          },
        });
      }

      return env.ASSETS.fetch(request);
    },
  };
}
