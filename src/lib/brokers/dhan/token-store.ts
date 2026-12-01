import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import {
  decryptToken,
  encryptToken,
} from "@/lib/zerodha/server-token-store";

export interface StoredDhanToken {
  clientId: string;
  accessToken: string;
  updatedAt?: string;
}

function tokenDoc(db: Firestore, appUserId: string) {
  return db.doc(`users/${appUserId}/data/dhanToken`);
}

/** Persist Dhan access token for cron / server-side live trading. */
export async function saveServerDhanToken(
  db: Firestore,
  appUserId: string,
  input: { clientId: string; accessToken: string }
): Promise<void> {
  await tokenDoc(db, appUserId).set(
    {
      clientId: input.clientId.trim(),
      accessTokenEnc: encryptToken(input.accessToken.trim()),
      broker: "dhan",
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
}

export async function loadServerDhanToken(
  db: Firestore,
  appUserId: string
): Promise<StoredDhanToken | null> {
  const snap = await tokenDoc(db, appUserId).get();
  if (!snap.exists) return null;
  const data = snap.data()!;
  const enc = String(data.accessTokenEnc || data.accessToken || "");
  const clientId = String(data.clientId || "").trim();
  if (!enc || !clientId) return null;
  try {
    return {
      clientId,
      accessToken: decryptToken(enc),
      updatedAt: data.updatedAt?.toDate?.()?.toISOString?.(),
    };
  } catch {
    return null;
  }
}

export async function clearServerDhanToken(
  db: Firestore,
  appUserId: string
): Promise<void> {
  await tokenDoc(db, appUserId).delete().catch(() => undefined);
}
