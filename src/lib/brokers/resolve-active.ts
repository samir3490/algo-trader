import type { Firestore } from "firebase-admin/firestore";
import {
  DEFAULT_LIVE_BROKER,
  DEFAULT_LIVE_BROKER_MODE,
  liveBrokerModeToList,
  parseBrokerId,
  parseLiveBrokerMode,
  type BrokerId,
  type LiveBrokerMode,
} from "@/lib/brokers/types";

/** Read which broker mode should execute live algo orders (default Zerodha). */
export async function resolveActiveLiveBrokerMode(
  db: Firestore,
  appUserId: string
): Promise<LiveBrokerMode> {
  try {
    const snap = await db.doc(`users/${appUserId}/data/settings`).get();
    if (!snap.exists) return DEFAULT_LIVE_BROKER_MODE;
    const data = snap.data() as { activeLiveBroker?: unknown } | undefined;
    return parseLiveBrokerMode(data?.activeLiveBroker);
  } catch {
    return DEFAULT_LIVE_BROKER_MODE;
  }
}

/**
 * Brokers that should receive this live algo order.
 * "both" → Zerodha then Dhan (each needs its own session).
 */
export async function resolveLiveBrokerList(
  db: Firestore,
  appUserId: string
): Promise<BrokerId[]> {
  const mode = await resolveActiveLiveBrokerMode(db, appUserId);
  return liveBrokerModeToList(mode);
}

/** @deprecated Prefer resolveActiveLiveBrokerMode / resolveLiveBrokerList. */
export async function resolveActiveLiveBroker(
  db: Firestore,
  appUserId: string
): Promise<BrokerId> {
  const mode = await resolveActiveLiveBrokerMode(db, appUserId);
  if (mode === "both") return DEFAULT_LIVE_BROKER;
  return parseBrokerId(mode);
}
