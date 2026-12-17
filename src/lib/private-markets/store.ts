import type { Firestore } from "firebase-admin/firestore";
import type {
  PrivateMarketItem,
  PrivateMarketsSnapshot,
} from "@/lib/private-markets/types";

const DOC = "system/privateMarkets";

export async function loadPrivateMarketsSnapshot(
  db: Firestore
): Promise<PrivateMarketsSnapshot | null> {
  const snap = await db.doc(DOC).get();
  if (!snap.exists) return null;
  const data = snap.data() as PrivateMarketsSnapshot;
  if (!data?.items || !Array.isArray(data.items)) return null;
  return data;
}

export async function savePrivateMarketsSnapshot(
  db: Firestore,
  snapshot: PrivateMarketsSnapshot
): Promise<void> {
  await db.doc(DOC).set(
    {
      ...snapshot,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
}

/** Merge LVX deals into existing snapshot (preserve IPO/unlisted/news). */
export async function upsertLvxItems(
  db: Firestore,
  lvxItems: PrivateMarketItem[]
): Promise<PrivateMarketsSnapshot> {
  const existing = (await loadPrivateMarketsSnapshot(db)) || {
    fetchedAt: new Date().toISOString(),
    sources: [],
    items: [],
  };
  const others = existing.items.filter((i) => i.kind !== "lvx");
  const now = new Date().toISOString();
  const normalized = lvxItems.map((i) => ({
    ...i,
    kind: "lvx" as const,
    fetchedAt: i.fetchedAt || now,
    sourceName: i.sourceName || "LVX",
    sourceUrl: i.sourceUrl || "https://app.lvxventures.com/",
  }));
  const next: PrivateMarketsSnapshot = {
    fetchedAt: existing.fetchedAt,
    sources: Array.from(
      new Set([...(existing.sources || []), "LVX"])
    ),
    items: [...others, ...normalized],
    errors: existing.errors,
  };
  await savePrivateMarketsSnapshot(db, {
    ...next,
    // Touch LVX sync time in sources note via fetchedAt for lvx rows only
  });
  return next;
}
