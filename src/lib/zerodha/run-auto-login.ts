import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { loginZerodhaWithTotp } from "@/lib/zerodha/auto-login";
import {
  findAppUserIdForKiteUser,
  listZerodhaLoginUsers,
  loadZerodhaLoginCredentials,
  saveZerodhaLoginCredentials,
  type ZerodhaLoginCredentials,
} from "@/lib/zerodha/login-credentials-store";
import { decodeBase32 } from "@/lib/zerodha/totp";
import { saveServerKiteToken } from "@/lib/zerodha/server-token-store";

export interface ZerodhaAutoLoginRun {
  appUserId: string;
  ok: boolean;
  kiteUserId?: string;
  skipped?: boolean;
  message: string;
}

function envCredentials(): { appUserId: string; creds: ZerodhaLoginCredentials } | null {
  const appUserId = process.env.ZERODHA_APP_USER_ID?.trim() || "";
  const userId = process.env.ZERODHA_USER_ID?.trim() || "";
  const password = process.env.ZERODHA_PASSWORD || "";
  const totpSecret = process.env.ZERODHA_TOTP_SECRET?.trim() || "";
  if (!appUserId || !userId || !password || !totpSecret) return null;
  return {
    appUserId,
    creds: { userId, password, totpSecret },
  };
}

async function persistLogin(
  db: Firestore,
  appUserId: string,
  creds: ZerodhaLoginCredentials
): Promise<ZerodhaAutoLoginRun> {
  const result = await loginZerodhaWithTotp(creds);
  if (!result.ok || !result.kiteUserId || !result.accessToken || !result.apiKey) {
    return {
      appUserId,
      ok: false,
      message: result.message,
    };
  }

  await saveServerKiteToken(db, appUserId, {
    kiteUserId: result.kiteUserId,
    apiKey: result.apiKey,
    accessToken: result.accessToken,
  });

  await db.doc(`users/${appUserId}/zerodha_accounts/${result.kiteUserId}`).set(
    {
      kiteUserId: result.kiteUserId,
      userName: result.userName || result.kiteUserId,
      broker: "zerodha",
      connectedAt: new Date().toISOString(),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return {
    appUserId,
    ok: true,
    kiteUserId: result.kiteUserId,
    message: "Zerodha session refreshed",
  };
}

export async function loginSavedZerodhaUser(
  db: Firestore,
  appUserId: string
): Promise<ZerodhaAutoLoginRun> {
  const stored = await loadZerodhaLoginCredentials(db, appUserId);
  const env = envCredentials();
  const creds = stored || (env?.appUserId === appUserId ? env.creds : null);
  if (!creds) {
    return {
      appUserId,
      ok: false,
      skipped: true,
      message: "No saved Zerodha login credentials",
    };
  }
  return persistLogin(db, appUserId, creds);
}

export async function loginAllZerodhaUsers(
  db: Firestore
): Promise<{ refreshed: number; failed: number; results: ZerodhaAutoLoginRun[] }> {
  const ids = new Set(await listZerodhaLoginUsers(db));
  const env = envCredentials();
  if (env) ids.add(env.appUserId);

  const results: ZerodhaAutoLoginRun[] = [];
  let refreshed = 0;
  let failed = 0;
  for (const appUserId of ids) {
    const result = await loginSavedZerodhaUser(db, appUserId);
    results.push(result);
    if (result.skipped) continue;
    if (result.ok) refreshed += 1;
    else failed += 1;
  }
  return { refreshed, failed, results };
}

/** Save encrypted login details, then refresh the Kite session. Used by the protected cron bootstrap. */
export async function bootstrapZerodhaLogin(
  db: Firestore,
  input: {
    userId: string;
    password: string;
    totpSecret: string;
    appUserId?: string;
  }
): Promise<ZerodhaAutoLoginRun> {
  const userId = input.userId.trim().toUpperCase();
  const password = input.password;
  const totpSecret = input.totpSecret.replace(/\s+/g, "");
  if (!userId || !password || !totpSecret) {
    return {
      appUserId: input.appUserId || "",
      ok: false,
      message: "Zerodha user ID, password, and TOTP secret are required",
    };
  }
  try {
    decodeBase32(totpSecret);
  } catch {
    return {
      appUserId: input.appUserId || "",
      ok: false,
      message: "TOTP secret is not valid",
    };
  }

  const appUserId = await findAppUserIdForKiteUser(db, userId, input.appUserId);
  if (!appUserId) {
    return {
      appUserId: "",
      ok: false,
      message: "No app user is linked to this Zerodha ID",
    };
  }

  await saveZerodhaLoginCredentials(db, appUserId, {
    userId,
    password,
    totpSecret,
  });
  return loginSavedZerodhaUser(db, appUserId);
}
