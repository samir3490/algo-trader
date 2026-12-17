/**
 * Contabo static-IP proxy for Dhan order placement.
 * Vercel calls this; we forward to api.dhan.co so the source IP is Contabo.
 *
 * Env:
 *   PROXY_SECRET  — shared with Vercel DHAN_PROXY_SECRET (or ZERODHA_PROXY_SECRET)
 *   PORT          — default 8788
 */
import http from "node:http";

const PORT = Number(process.env.PORT || 8788);
const PROXY_SECRET = String(process.env.PROXY_SECRET || "").trim();
const DHAN_API = "https://api.dhan.co/v2";

if (!PROXY_SECRET) {
  console.error("PROXY_SECRET is required");
  process.exit(1);
}

function send(res, status, body) {
  const raw = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS, GET",
    "Access-Control-Allow-Headers": "Content-Type, X-Proxy-Secret",
  });
  res.end(raw);
}

async function readJson(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return null;
  return JSON.parse(raw);
}

async function dhanPost(path, creds, body) {
  const res = await fetch(`${DHAN_API}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "access-token": creds.accessToken,
      dhanClientId: creds.clientId,
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text.slice(0, 500) };
  }
  return { status: res.status, ok: res.ok, data };
}

async function dhanGet(path, creds) {
  const res = await fetch(`${DHAN_API}${path}`, {
    method: "GET",
    headers: {
      Accept: "application/json",
      "access-token": creds.accessToken,
      dhanClientId: creds.clientId,
    },
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text.slice(0, 500) };
  }
  return { status: res.status, ok: res.ok, data };
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") {
      send(res, 200, { ok: true });
      return;
    }

    if (req.method === "GET" && (req.url === "/" || req.url === "/health")) {
      const ipRes = await fetch("https://api.ipify.org").catch(() => null);
      const egressIp = ipRes && ipRes.ok ? await ipRes.text() : "unknown";
      send(res, 200, {
        ok: true,
        service: "dhan-proxy",
        egressIp: String(egressIp).trim(),
      });
      return;
    }

    if (req.method !== "POST") {
      send(res, 405, { error: "Only POST allowed" });
      return;
    }

    const secret = String(req.headers["x-proxy-secret"] || "").trim();
    if (!secret || secret !== PROXY_SECRET) {
      send(res, 403, { error: "Unauthorized" });
      return;
    }

    const input = await readJson(req);
    if (!input || typeof input !== "object") {
      send(res, 400, { error: "Invalid JSON body" });
      return;
    }

    const action = String(input.action || "place_order");
    const clientId = String(input.clientId || input.dhanClientId || "").trim();
    const accessToken = String(input.accessToken || input.access_token || "").trim();
    if (!clientId || !accessToken) {
      send(res, 400, { error: "clientId and accessToken are required" });
      return;
    }
    const creds = { clientId, accessToken };

    if (action === "place_order") {
      const orderBody = input.order || input.body || input.params;
      if (!orderBody || typeof orderBody !== "object") {
        send(res, 400, { error: "order body required" });
        return;
      }
      // Ensure client id is present on the payload
      const payload = {
        ...orderBody,
        dhanClientId: orderBody.dhanClientId || clientId,
      };
      const result = await dhanPost("/orders", creds, payload);
      send(res, result.ok ? 200 : result.status || 502, {
        ok: result.ok,
        status: result.status,
        data: result.data,
        orderId:
          result.data?.orderId ||
          result.data?.data?.orderId ||
          undefined,
        message:
          result.data?.errorMessage ||
          result.data?.remarks ||
          (result.ok ? "ok" : "Dhan order failed"),
      });
      return;
    }

    if (action === "get_ip") {
      const result = await dhanGet("/ip/getIP", creds);
      send(res, result.ok ? 200 : result.status || 502, {
        ok: result.ok,
        data: result.data,
      });
      return;
    }

    send(res, 400, { error: `Unknown action: ${action}` });
  } catch (e) {
    send(res, 500, {
      error: e instanceof Error ? e.message : String(e),
    });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`dhan-proxy listening on :${PORT}`);
});
