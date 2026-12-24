import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { decryptToken, encryptToken } from "@/lib/zerodha/server-token-store";

export interface ZerodhaLoginCredentials {
  userId: string;
  password: string;
  totpSecret: string;
  updatedAt?: string;
}

function credDoc(db: Firestore, appUserId: string) {
  return db.doc(`users/${appUserId}/data/zerodhaLogin`);
}

function indexDoc(db: Firestore, appUserId: string) {
  return db.doc(`zerodha_auto_login/${appUserId}`);
}

export async function saveZerodhaLoginCredentials(
  db: Firestore,
  appUserId: string,
  input: { userId: string; password: string; totpSecret: string }
): Promise<void> {
  const userId = input.userId.trim().toUpperCase();
  await credDoc(db, appUserId).set(
    {
      userId,
      passwordEnc: encryptToken(input.password),
      totpSecretEnc: encryptToken(input.totpSecret.replace(/\s+/g, "")),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
  await indexDoc(db, appUserId).set(
    {
      userId,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
}

export async function loadZerodhaLoginCredentials(
  db: Firestore,
  appUserId: string
): Promise<ZerodhaLoginCredentials | null> {
  const snap = await credDoc(db, appUserId).get();
  if (!snap.exists) return null;
  const data = snap.data() || {};
  const userId = String(data.userId || "").trim().toUpperCase();
  const passwordEnc = String(data.passwordEnc || "");
  const totpSecretEnc = String(data.totpSecretEnc || "");
  if (!userId || !passwordEnc || !totpSecretEnc) return null;
  try {
    return {
      userId,
      password: decryptToken(passwordEnc),
      totpSecret: decryptToken(totpSecretEnc),
      updatedAt: data.updatedAt?.toDate?.()?.toISOString?.(),
    };
  } catch {
    return null;
  }
}

export async function clearZerodhaLoginCredentials(
  db: Firestore,
  appUserId: string
): Promise<void> {
  await credDoc(db, appUserId).delete().catch(() => undefined);
  await indexDoc(db, appUserId).delete().catch(() => undefined);
}

export async function listZerodhaLoginUsers(
  db: Firestore
): Promise<string[]> {
  const indexed = await db.collection("zerodha_auto_login").get();
  if (!indexed.empty) {
    return indexed.docs.map((docSnap) => docSnap.id).filter(Boolean);
  }

  const snap = await db.collectionGroup("data").get();
  const ids: string[] = [];
  for (const docSnap of snap.docs) {
    if (docSnap.id !== "zerodhaLogin") continue;
    const userId = docSnap.ref.parent.parent?.id;
    if (userId) ids.push(userId);
  }
  return ids;
}

export async function findAppUserIdForKiteUser(
  db: Firestore,
  kiteUserId: string,
  hintedAppUserId?: string
): Promise<string | null> {
  const wanted = kiteUserId.trim().toUpperCase();
  const matches = new Set<string>();

  for (const group of ["zerodha_accounts", "zerodha_tokens"]) {
    const snap = await db.collectionGroup(group).get();
    for (const docSnap of snap.docs) {
      const storedId = String(docSnap.data()?.kiteUserId || docSnap.id)
        .trim()
        .toUpperCase();
      if (storedId !== wanted) continue;
      const appUserId = docSnap.ref.parent.parent?.id;
      if (appUserId) matches.add(appUserId);
    }
  }

  if (matches.size === 1) return [...matches][0];
  if (matches.size > 1) {
    throw new Error("More than one app user is linked to this Zerodha ID");
  }

  const hinted = hintedAppUserId?.trim() || "";
  if (!hinted) return null;
  const [accounts, data] = await Promise.all([
    db.collection(`users/${hinted}/zerodha_accounts`).limit(1).get(),
    db.collection(`users/${hinted}/data`).limit(1).get(),
  ]);
  if (accounts.empty && data.empty) return null;
  return hinted;
}
