import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import type { CorporateActionEvent } from "@/lib/corporate-actions/types";

type StoreDoc = {
  events?: Record<string, CorporateActionEvent>;
  updatedAt?: unknown;
};

function eventKey(e: Pick<CorporateActionEvent, "symbol" | "effectiveDateIST" | "ratio">): string {
  return `${e.symbol.trim().toUpperCase()}_${e.effectiveDateIST}_${e.ratio}`;
}

export async function loadCorporateActionEvents(
  db: Firestore,
  userId: string
): Promise<CorporateActionEvent[]> {
  const snap = await db.doc(`users/${userId}/data/corporateActions`).get();
  if (!snap.exists) return [];
  const data = snap.data() as StoreDoc;
  const events = data.events ?? {};
  return Object.values(events).filter(
    (e) => e && typeof e.symbol === "string" && Number(e.ratio) > 1
  );
}

/** Upsert events; does not clear applied* flags already true unless new event says so. */
export async function saveCorporateActionEvents(
  db: Firestore,
  userId: string,
  events: CorporateActionEvent[]
): Promise<void> {
  if (!events.length) return;
  const snap = await db.doc(`users/${userId}/data/corporateActions`).get();
  const existing = (snap.exists ? (snap.data() as StoreDoc).events : {}) ?? {};
  const next: Record<string, CorporateActionEvent> = { ...existing };

  for (const e of events) {
    const key = eventKey(e);
    const prev = next[key];
    next[key] = {
      ...prev,
      ...e,
      symbol: e.symbol.trim().toUpperCase(),
      exchange: (e.exchange || "NSE").trim().toUpperCase(),
      appliedPaper: Boolean(prev?.appliedPaper || e.appliedPaper),
      appliedLive: Boolean(prev?.appliedLive || e.appliedLive),
    };
  }

  await db.doc(`users/${userId}/data/corporateActions`).set(
    {
      events: next,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
}

export async function markCorporateActionsApplied(
  db: Firestore,
  userId: string,
  events: CorporateActionEvent[],
  side: "paper" | "live"
): Promise<void> {
  if (!events.length) return;
  const marked = events.map((e) => ({
    ...e,
    ...(side === "paper" ? { appliedPaper: true } : { appliedLive: true }),
  }));
  await saveCorporateActionEvents(db, userId, marked);
}
