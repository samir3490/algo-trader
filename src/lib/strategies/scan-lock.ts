import { getAdminFirestore, isFirebaseAdminConfigured } from "@/lib/firebase-admin";

const LOCK_MS = 6 * 60 * 1000;

export function scanLockIsFree(lockedUntil: number, now: number): boolean {
  return !(lockedUntil > now);
}

/** Returns false when another scan still holds the lease. */
export async function acquireStrategyScanLock(now = Date.now()): Promise<boolean> {
  if (!isFirebaseAdminConfigured()) return true;
  const db = getAdminFirestore();
  const ref = db.doc("system/strategyScanLock");
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const until = Number(snap.data()?.lockedUntil ?? 0);
    if (!scanLockIsFree(until, now)) return false;
    tx.set(ref, { lockedUntil: now + LOCK_MS, updatedAt: new Date(now).toISOString() });
    return true;
  });
}

export async function releaseStrategyScanLock(): Promise<void> {
  if (!isFirebaseAdminConfigured()) return;
  const db = getAdminFirestore();
  await db.doc("system/strategyScanLock").set(
    { lockedUntil: 0, updatedAt: new Date().toISOString() },
    { merge: true }
  );
}
