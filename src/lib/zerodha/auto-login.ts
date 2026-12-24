import { KiteConnect } from "kiteconnect";
import { generateTotp } from "@/lib/zerodha/totp";
import {
  getAllCredentials,
  getDefaultCredential,
  type KiteCredential,
} from "@/lib/zerodha/credentials";

const KITE_ORIGIN = "https://kite.zerodha.com";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

export interface ZerodhaAutoLoginResult {
  ok: boolean;
  kiteUserId?: string;
  userName?: string;
  accessToken?: string;
  apiKey?: string;
  message: string;
}

function mergeCookies(existing: string, response: Response): string {
  const jar = new Map<string, string>();
  for (const part of existing.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    jar.set(trimmed.slice(0, eq), trimmed.slice(eq + 1));
  }
  const setCookies =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [];
  for (const line of setCookies) {
    const pair = line.split(";")[0] || "";
    const eq = pair.indexOf("=");
    if (eq <= 0) continue;
    jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1));
  }
  return [...jar.entries()].map(([key, value]) => `${key}=${value}`).join("; ");
}

async function kiteForm(
  path: string,
  body: Record<string, string>,
  cookie: string
): Promise<{ json: Record<string, unknown>; cookie: string; status: number }> {
  const response = await fetch(`${KITE_ORIGIN}${path}`, {
    method: "POST",
    redirect: "manual",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      "User-Agent": USER_AGENT,
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: new URLSearchParams(body),
  });
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return {
    json,
    cookie: mergeCookies(cookie, response),
    status: response.status,
  };
}

function kiteMessage(json: Record<string, unknown>, fallback: string): string {
  const message = json.message;
  return typeof message === "string" && message.trim() ? message.trim() : fallback;
}

async function requestTokenFromConnect(
  apiKey: string,
  cookie: string
): Promise<string> {
  let url = `${KITE_ORIGIN}/connect/login?v=3&api_key=${encodeURIComponent(apiKey)}`;
  let currentCookie = cookie;

  for (let hop = 0; hop < 10; hop++) {
    const response = await fetch(url, {
      method: "GET",
      redirect: "manual",
      headers: {
        Accept: "text/html,application/json",
        "User-Agent": USER_AGENT,
        ...(currentCookie ? { Cookie: currentCookie } : {}),
      },
    });
    currentCookie = mergeCookies(currentCookie, response);
    const location = response.headers.get("location");
    if (!location) {
      const current = new URL(url);
      const token = current.searchParams.get("request_token");
      if (token) return token;
      throw new Error("Kite Connect did not return a request token");
    }
    const next = new URL(location, url);
    const token = next.searchParams.get("request_token");
    if (token) return token;
    if (next.searchParams.get("status") === "error") {
      throw new Error("Kite Connect rejected the login redirect");
    }
    url = next.toString();
  }

  throw new Error("Kite Connect login redirected too many times");
}

async function exchangeRequestToken(
  cred: KiteCredential,
  requestToken: string
): Promise<{ kiteUserId: string; userName: string; accessToken: string }> {
  const kite = new KiteConnect({ api_key: cred.apiKey });
  const session = await kite.generateSession(requestToken, cred.apiSecret);
  const kiteUserId = String(session.user_id || "").trim();
  const accessToken = String(session.access_token || "").trim();
  if (!kiteUserId || !accessToken) {
    throw new Error("Kite session exchange returned no access token");
  }
  return {
    kiteUserId,
    userName: String(session.user_name || kiteUserId),
    accessToken,
  };
}

export async function loginZerodhaWithTotp(input: {
  userId: string;
  password: string;
  totpSecret: string;
}): Promise<ZerodhaAutoLoginResult> {
  const userId = input.userId.trim().toUpperCase();
  const password = input.password;
  const totpSecret = input.totpSecret.replace(/\s+/g, "");
  if (!userId || !password || !totpSecret) {
    return { ok: false, message: "Zerodha user ID, password, and TOTP secret are required" };
  }

  const credentials = getAllCredentials();
  const fallback = getDefaultCredential();
  const apps = credentials.length > 0 ? credentials : fallback ? [fallback] : [];
  if (apps.length === 0) {
    return { ok: false, message: "Kite API key and secret are not configured" };
  }

  try {
    const login = await kiteForm(
      "/api/login",
      { user_id: userId, password },
      ""
    );
    if (login.json.status !== "success") {
      return { ok: false, message: kiteMessage(login.json, "Zerodha password login failed") };
    }
    const loginData = (login.json.data || {}) as Record<string, unknown>;
    const requestId = String(loginData.request_id || "");
    if (!requestId) {
      return { ok: false, message: "Zerodha login did not return a request id" };
    }

    let cookie = login.cookie;
    let twofaOk = false;
    let twofaMessage = "Zerodha TOTP login failed";
    for (const skew of [0, -30_000, 30_000]) {
      const twofa = await kiteForm(
        "/api/twofa",
        {
          user_id: userId,
          request_id: requestId,
          twofa_value: generateTotp(totpSecret, Date.now() + skew),
          twofa_type: "totp",
        },
        cookie
      );
      cookie = twofa.cookie;
      if (twofa.json.status === "success") {
        twofaOk = true;
        break;
      }
      twofaMessage = kiteMessage(twofa.json, twofaMessage);
    }
    if (!twofaOk) return { ok: false, message: twofaMessage };

    let lastError = "Kite Connect session exchange failed";
    for (const cred of apps) {
      try {
        const requestToken = await requestTokenFromConnect(cred.apiKey, cookie);
        const session = await exchangeRequestToken(cred, requestToken);
        if (session.kiteUserId !== userId) {
          return {
            ok: false,
            message: "Zerodha login returned a different user ID than the saved account",
          };
        }
        return {
          ok: true,
          kiteUserId: session.kiteUserId,
          userName: session.userName,
          accessToken: session.accessToken,
          apiKey: cred.apiKey,
          message: "Zerodha session refreshed",
        };
      } catch (error) {
        lastError = error instanceof Error ? error.message : lastError;
      }
    }
    return { ok: false, message: lastError };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Zerodha auto-login failed";
    return { ok: false, message };
  }
}
