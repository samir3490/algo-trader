import type { Firestore } from "firebase-admin/firestore";
import {
  DEFAULT_LIVE_BROKER,
  parseBrokerId,
  type BrokerId,
} from "@/lib/brokers/types";

/** Read which broker should execute live algo orders (default Zerodha). */
export async function resolveActiveLiveBroker(
  db: Firestore,
  appUserId: string
): Promise<BrokerId> {
  try {
    const snap = await db.doc(`users/${appUserId}/data/settings`).get();
    if (!snap.exists) return DEFAULT_LIVE_BROKER;
    const data = snap.data() as { activeLiveBroker?: unknown } | undefined;
    return parseBrokerId(data?.activeLiveBroker);
  } catch {
    return DEFAULT_LIVE_BROKER;
  }
}
