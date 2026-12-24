import { parseDateTimeMs } from "@/lib/utils";

/** Same window the Dhan trade-history lookup uses. */
export const DHAN_SAVED_FILL_LOOKBACK_DAYS = 90;

const IST = "Asia/Kolkata";

export type MergeableLiveOrder = {
  orderId?: string;
  id?: string;
  time: string;
  date?: string;
  symbol: string;
  exchange?: string;
  side: string;
  qty: number;
  price: number;
  status?: string;
  strategyName?: string;
  reason?: string;
  fromHistory?: boolean;
};

export function dhanSavedFillLookbackStart(now = new Date()): string {
  const from = new Date(
    now.getTime() - DHAN_SAVED_FILL_LOOKBACK_DAYS * 24 * 60 * 60 * 1000
  );
  return from.toLocaleDateString("en-CA", { timeZone: IST });
}

/**
 * A saved Dhan row counts as a trade only when Dhan trade history has that
 * order id. Rows older than the history window stay visible, because that
 * lookup cannot confirm or deny them.
 */
export function confirmSavedDhanFill(input: {
  orderId?: string;
  id?: string;
  time?: string;
  date?: string;
  status?: string;
  tradeHistoryOk: boolean;
  tradedOrderIds: ReadonlySet<string>;
  lookbackStart?: string;
}): { keep: boolean; status: string } {
  const status = String(input.status || "COMPLETE");
  if (!input.tradeHistoryOk) return { keep: true, status };
  const orderId = normalizeBrokerOrderId(input.orderId, input.id);
  if (!orderId) return { keep: true, status };
  const day = istDateKeyFromTime(input.time, input.date);
  const lookbackStart = input.lookbackStart || dhanSavedFillLookbackStart();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < lookbackStart) {
    return { keep: true, status };
  }
  if (!input.tradedOrderIds.has(orderId)) {
    return { keep: false, status };
  }
  if (/PENDING|TRANSIT|OPEN/.test(status.toUpperCase())) {
    return { keep: true, status: "COMPLETE" };
  }
  return { keep: true, status };
}

/** Broker order id, ignoring a stored `live-` prefix. */
export function normalizeBrokerOrderId(
  orderId?: string,
  id?: string
): string {
  const direct = String(orderId || "").trim();
  if (direct) return direct.replace(/^live-/i, "");
  const docId = String(id || "").trim();
  if (/^live-/i.test(docId)) return docId.slice(5);
  return "";
}

export function istDateKeyFromTime(time?: string, date?: string): string {
  const saved = String(date || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(saved)) return saved;
  const ms = parseDateTimeMs(time || saved);
  if (!(ms > 0)) return saved.slice(0, 10);
  return new Date(ms).toLocaleDateString("en-CA", { timeZone: IST });
}

export function todayIstDateKey(now = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: IST });
}

function filledRank(status?: string): number {
  const value = String(status || "").toUpperCase();
  if (/COMPLETE|TRADED|EXECUTED|FILLED/.test(value)) return 2;
  if (/REJECT|CANCEL/.test(value)) return 0;
  return 1;
}

function preferOrder<T extends MergeableLiveOrder>(a: T, b: T): T {
  const rankDiff = filledRank(b.status) - filledRank(a.status);
  let winner = a;
  let other = b;
  if (rankDiff > 0) {
    winner = b;
    other = a;
  } else if (rankDiff === 0) {
    const aPrice = Number(a.price) > 0 ? 1 : 0;
    const bPrice = Number(b.price) > 0 ? 1 : 0;
    if (bPrice > aPrice) {
      winner = b;
      other = a;
    } else if (bPrice === aPrice && a.fromHistory && !b.fromHistory) {
      winner = b;
      other = a;
    }
  }

  const strategyName =
    winner.strategyName && winner.strategyName !== "Manual"
      ? winner.strategyName
      : other.strategyName || winner.strategyName;
  return {
    ...other,
    ...winner,
    orderId:
      normalizeBrokerOrderId(winner.orderId, winner.id) ||
      normalizeBrokerOrderId(other.orderId, other.id) ||
      winner.orderId ||
      other.orderId,
    price: Number(winner.price) > 0 ? winner.price : other.price,
    strategyName,
    reason: winner.reason || other.reason,
    fromHistory: Boolean(winner.fromHistory && other.fromHistory),
  };
}

function pricesClose(a: number, b: number): boolean {
  if (!(a > 0) || !(b > 0)) return true;
  const tolerance = Math.max(0.5, Math.abs(a) * 0.002);
  return Math.abs(a - b) <= tolerance;
}

function sameUnidentifiedFill(
  a: MergeableLiveOrder,
  b: MergeableLiveOrder
): boolean {
  if (a.symbol.trim().toUpperCase() !== b.symbol.trim().toUpperCase()) {
    return false;
  }
  if (String(a.side).toUpperCase() !== String(b.side).toUpperCase()) {
    return false;
  }
  if (Number(a.qty) !== Number(b.qty)) return false;
  if (
    istDateKeyFromTime(a.time, a.date) !== istDateKeyFromTime(b.time, b.date)
  ) {
    return false;
  }
  if (!pricesClose(Number(a.price) || 0, Number(b.price) || 0)) return false;

  const aMs = parseDateTimeMs(a.time);
  const bMs = parseDateTimeMs(b.time);
  if (aMs > 0 && bMs > 0 && Math.abs(aMs - bMs) > 15 * 60 * 1000) {
    return false;
  }
  return true;
}

/** Keep one row per broker order id. Rows without an id collapse only when they are the same fill. */
export function dedupeLiveOrders<T extends MergeableLiveOrder>(
  orders: T[]
): T[] {
  const byId = new Map<string, T>();
  const unidentified: T[] = [];

  for (const order of orders) {
    const orderId = normalizeBrokerOrderId(order.orderId, order.id);
    const normalized = orderId
      ? ({ ...order, orderId } as T)
      : order;
    if (!orderId) {
      unidentified.push(normalized);
      continue;
    }
    const prev = byId.get(orderId);
    byId.set(orderId, prev ? preferOrder(prev, normalized) : normalized);
  }

  const merged = collapseRepeatedFills([...byId.values()]);
  for (const order of unidentified) {
    const identified = merged.find(
      (existing) =>
        normalizeBrokerOrderId(existing.orderId, existing.id) &&
        sameUnidentifiedFill(existing, order)
    );
    if (identified) continue;
    const duplicate = merged.find(
      (existing) =>
        !normalizeBrokerOrderId(existing.orderId, existing.id) &&
        sameUnidentifiedFill(existing, order)
    );
    if (duplicate) {
      const index = merged.indexOf(duplicate);
      merged[index] = preferOrder(duplicate, order);
      continue;
    }
    merged.push(order);
  }
  return collapseRepeatedFills(merged);
}

/**
 * One broker list can still hold the same fill twice when the saved copies
 * were written with different ids. Same share, side, qty, price, and minute
 * is that repeated fill, not a second order.
 */
function collapseRepeatedFills<T extends MergeableLiveOrder>(orders: T[]): T[] {
  const kept: T[] = [];
  for (const order of orders) {
    const index = kept.findIndex((existing) => sameRepeatedFill(existing, order));
    if (index < 0) {
      kept.push(order);
      continue;
    }
    kept[index] = preferOrder(kept[index], order);
  }
  return kept;
}

function sameRepeatedFill(a: MergeableLiveOrder, b: MergeableLiveOrder): boolean {
  if (!sameUnidentifiedFill(a, b)) return false;
  const aMs = parseDateTimeMs(a.time);
  const bMs = parseDateTimeMs(b.time);
  if (!(aMs > 0) || !(bMs > 0)) return false;
  return Math.abs(aMs - bMs) <= 2 * 60 * 1000;
}

/**
 * Today's broker book is the source of truth for today.
 * Saved history only fills prior days, and never repeats a broker order.
 */
export function mergeBrokerDayBookWithHistory<T extends MergeableLiveOrder>(input: {
  brokerOrders: T[];
  historyOrders: T[];
  brokerBookLoaded: boolean;
  todayKey?: string;
}): T[] {
  const todayKey = input.todayKey || todayIstDateKey();
  const brokerOrders = dedupeLiveOrders(
    input.brokerOrders.map((order) => ({
      ...order,
      orderId:
        normalizeBrokerOrderId(order.orderId, order.id) || order.orderId || "",
      fromHistory: false,
    }))
  );
  const brokerIds = new Set(
    brokerOrders
      .map((order) => normalizeBrokerOrderId(order.orderId, order.id))
      .filter(Boolean)
  );

  const historyOrders = dedupeLiveOrders(input.historyOrders).filter((order) => {
    const orderId = normalizeBrokerOrderId(order.orderId, order.id);
    if (orderId && brokerIds.has(orderId)) return false;
    if (
      input.brokerBookLoaded &&
      istDateKeyFromTime(order.time, order.date) === todayKey
    ) {
      return false;
    }
    if (brokerOrders.some((brokerOrder) => sameUnidentifiedFill(brokerOrder, order))) {
      return false;
    }
    return true;
  });

  return [...brokerOrders, ...historyOrders];
}
