import type { Firestore } from "firebase-admin/firestore";
import type {
  PrivateMarketItem,
  PrivateMarketsSnapshot,
} from "@/lib/private-markets/types";

const DOC = "system/privateMarkets";

/** Firestore rejects `undefined` field values — drop them recursively. */
export function stripUndefinedDeep<T>(value: T): T {
  if (value === undefined || value === null) return value;
  if (Array.isArray(value)) {
    return value.map((v) => stripUndefinedDeep(v)) as T;
  }
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      out[k] = stripUndefinedDeep(v);
    }
    return out as T;
  }
  return value;
}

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
  const payload = stripUndefinedDeep({
    ...snapshot,
    updatedAt: new Date().toISOString(),
  });
  await db.doc(DOC).set(payload, { merge: true });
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
