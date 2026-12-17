import type { Firestore } from "firebase-admin/firestore";
import { fetchNseIpoItems } from "@/lib/private-markets/fetch-nse-ipos";
import { fetchUnlistedZoneItems } from "@/lib/private-markets/fetch-unlistedzone";
import { fetchInc42IpoNews } from "@/lib/private-markets/fetch-inc42";
import {
  loadPrivateMarketsSnapshot,
  savePrivateMarketsSnapshot,
} from "@/lib/private-markets/store";
import type {
  PrivateMarketItem,
  PrivateMarketsSnapshot,
} from "@/lib/private-markets/types";

/**
 * Daily refresh of public IPO / unlisted / news snapshots.
 * Preserves existing LVX rows (synced separately via MCP).
 */
export async function refreshPublicPrivateMarkets(
  db: Firestore
): Promise<PrivateMarketsSnapshot> {
  const errors: string[] = [];
  const buckets: PrivateMarketItem[][] = [];
  const sources: string[] = [];

  try {
    const ipos = await fetchNseIpoItems();
    buckets.push(ipos);
    sources.push("NSE");
  } catch (e) {
    errors.push(
      `NSE: ${e instanceof Error ? e.message : "fetch failed"}`
    );
  }

  try {
    const unlisted = await fetchUnlistedZoneItems();
    buckets.push(unlisted);
    sources.push("UnlistedZone");
  } catch (e) {
    errors.push(
      `UnlistedZone: ${e instanceof Error ? e.message : "fetch failed"}`
    );
  }

  try {
    const news = await fetchInc42IpoNews();
    buckets.push(news);
    sources.push("INC42");
  } catch (e) {
    errors.push(
      `INC42: ${e instanceof Error ? e.message : "fetch failed"}`
    );
  }

  const existing = await loadPrivateMarketsSnapshot(db);
  const lvxKeep = (existing?.items || []).filter((i) => i.kind === "lvx");
  if (lvxKeep.length) sources.push("LVX");

  const fresh = buckets.flat();
  if (fresh.length === 0 && existing?.items?.length) {
    return {
      ...existing,
      errors: [
        ...(errors.length ? errors : []),
        "Refresh failed — kept previous snapshot",
      ],
    };
  }

  const snapshot: PrivateMarketsSnapshot = {
    fetchedAt: new Date().toISOString(),
    sources: Array.from(new Set(sources)),
    items: [...fresh, ...lvxKeep],
    errors: errors.length ? errors : undefined,
  };
  await savePrivateMarketsSnapshot(db, snapshot);
  return snapshot;
}
