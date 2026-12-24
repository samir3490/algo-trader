type BookFetcher = (url: string) => Promise<Response>;

export interface DhanBookPayload {
  connected?: boolean;
  funds?: {
    available?: number;
    used?: number;
    net?: number;
    openingBalance?: number;
  };
  holdings?: unknown[];
  positions?: { net?: unknown[] };
  orders?: unknown[];
  holdingsError?: string;
  positionsError?: string;
  ordersError?: string;
}

const BOOK_TTL_MS = 4000;

let inflight: Promise<DhanBookPayload | null> | null = null;
let cached: { at: number; data: DhanBookPayload } | null = null;

/** Drop the shared Dhan book so the next read sees a fill or cancel. */
export function invalidateSharedDhanBook(): void {
  cached = null;
}

/**
 * One in-flight `/api/dhan/book` call shared by funds, holdings, positions, and orders.
 * Live Trading used to request the same book four times on every visit.
 */
export async function fetchSharedDhanBook(
  fetcher: BookFetcher,
  options?: { fresh?: boolean }
): Promise<DhanBookPayload | null> {
  if (!options?.fresh && cached && Date.now() - cached.at < BOOK_TTL_MS) {
    return cached.data;
  }
  if (inflight) return inflight;

  inflight = (async () => {
    const res = await fetcher("/api/dhan/book");
    if (!res.ok) return null;
    const data = (await res.json()) as DhanBookPayload;
    cached = { at: Date.now(), data };
    return data;
  })();

  try {
    return await inflight;
  } finally {
    inflight = null;
  }
}

export function dhanBookPositionsError(book: {
  positionsError?: string;
}): string {
  return String(book.positionsError || "").trim();
}

export function dhanBookHoldingsError(book: { holdingsError?: string }): string {
  return String(book.holdingsError || "").trim();
}

const DHAN_IDS_KEY = "live-dhan-order-ids";

export function readCachedDhanOrderIds(): string[] | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(DHAN_IDS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    return parsed.map((id) => String(id || "").trim()).filter(Boolean);
  } catch {
    return null;
  }
}

export function writeCachedDhanOrderIds(ids: string[]): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(DHAN_IDS_KEY, JSON.stringify(ids));
  } catch {
    /* private mode */
  }
}
