import type { Firestore } from "firebase-admin/firestore";
import { stripUndefinedDeep } from "@/lib/private-markets/store";
import type {
  PrivateMarketPaperBook,
  PrivateMarketPaperPosition,
} from "@/lib/private-markets/paper-types";

function docPath(userId: string): string {
  return `users/${userId}/data/privateMarketsPaper`;
}

export async function loadPaperBook(
  db: Firestore,
  userId: string
): Promise<PrivateMarketPaperBook> {
  const snap = await db.doc(docPath(userId)).get();
  if (!snap.exists) {
    return { positions: [], updatedAt: new Date().toISOString() };
  }
  const data = snap.data() as PrivateMarketPaperBook;
  return {
    positions: Array.isArray(data.positions) ? data.positions : [],
    updatedAt: data.updatedAt || new Date().toISOString(),
  };
}

export async function savePaperBook(
  db: Firestore,
  userId: string,
  book: PrivateMarketPaperBook
): Promise<void> {
  const payload = stripUndefinedDeep({
    ...book,
    updatedAt: new Date().toISOString(),
  });
  await db.doc(docPath(userId)).set(payload, { merge: true });
}

export async function upsertPaperPosition(
  db: Firestore,
  userId: string,
  position: PrivateMarketPaperPosition
): Promise<PrivateMarketPaperBook> {
  const book = await loadPaperBook(db, userId);
  const without = book.positions.filter(
    (p) => p.opportunityId !== position.opportunityId
  );
  const next: PrivateMarketPaperBook = {
    positions: [...without, position],
    updatedAt: new Date().toISOString(),
  };
  await savePaperBook(db, userId, next);
  return next;
}

export async function removePaperPosition(
  db: Firestore,
  userId: string,
  opportunityId: string
): Promise<PrivateMarketPaperBook> {
  const book = await loadPaperBook(db, userId);
  const next: PrivateMarketPaperBook = {
    positions: book.positions.filter((p) => p.opportunityId !== opportunityId),
    updatedAt: new Date().toISOString(),
  };
  await savePaperBook(db, userId, next);
  return next;
}

export async function clearPaperBook(
  db: Firestore,
  userId: string
): Promise<PrivateMarketPaperBook> {
  const next: PrivateMarketPaperBook = {
    positions: [],
    updatedAt: new Date().toISOString(),
  };
  await savePaperBook(db, userId, next);
  return next;
}
