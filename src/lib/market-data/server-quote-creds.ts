import type { DhanCredentials } from "@/lib/brokers/dhan/client";
import { loadDhanQuoteCreds } from "@/lib/market-data/dhan-quote-creds";
import type { KiteCreds } from "@/lib/market-data/resolve-live-quote";
import { getAdminFirestore, isFirebaseAdminConfigured } from "@/lib/firebase-admin";
import { listServerKiteTokens } from "@/lib/zerodha/server-token-store";

export interface ServerQuoteCreds {
  dhan: DhanCredentials | null;
  kite: KiteCreds | null;
}

/** Dhan first, then a stored Zerodha token. Yahoo is never an execution credential. */
export async function loadServerQuoteCreds(userId: string): Promise<ServerQuoteCreds> {
  const dhan = await loadDhanQuoteCreds(userId);
  if (!userId || !isFirebaseAdminConfigured()) return { dhan, kite: null };
  try {
    const tokens = await listServerKiteTokens(getAdminFirestore(), userId);
    const token = tokens.find((t) => t.apiKey && t.accessToken);
    return {
      dhan,
      kite: token ? { apiKey: token.apiKey, accessToken: token.accessToken } : null,
    };
  } catch {
    return { dhan, kite: null };
  }
}
