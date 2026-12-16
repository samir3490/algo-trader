import type { Firestore } from "firebase-admin/firestore";
import { dhanRenewAccessToken } from "@/lib/brokers/dhan/client";
import {
  loadServerDhanToken,
  saveServerDhanToken,
} from "@/lib/brokers/dhan/token-store";

export interface DhanRenewResult {
  userId: string;
  ok: boolean;
  skipped?: boolean;
  message?: string;
}

/**
 * Renew stored Dhan access tokens for all users that have one saved.
 * Safe to run every strategy cron — extends token before the 24h SEBI expiry
 * so daily browser paste is not required (unlike typical Kite login).
 */
export async function renewAllDhanAccessTokens(
  db: Firestore
): Promise<{ renewed: number; failed: number; results: DhanRenewResult[] }> {
  const snap = await db.collectionGroup("data").get();
  const results: DhanRenewResult[] = [];
  let renewed = 0;
  let failed = 0;

  for (const docSnap of snap.docs) {
    if (docSnap.id !== "dhanToken") continue;
    const userId = docSnap.ref.parent.parent?.id;
    if (!userId) continue;

    const stored = await loadServerDhanToken(db, userId);
    if (!stored) {
      results.push({
        userId,
        ok: false,
        skipped: true,
        message: "No decryptable Dhan token",
      });
      continue;
    }

    const renewedToken = await dhanRenewAccessToken({
      clientId: stored.clientId,
      accessToken: stored.accessToken,
    });

    if (!renewedToken.ok || !renewedToken.accessToken) {
      failed += 1;
      results.push({
        userId,
        ok: false,
        message: renewedToken.message || "Renew failed",
      });
      continue;
    }

    await saveServerDhanToken(db, userId, {
      clientId: stored.clientId,
      accessToken: renewedToken.accessToken,
    });
    renewed += 1;
    results.push({ userId, ok: true, message: "Renewed" });
  }

  return { renewed, failed, results };
}
