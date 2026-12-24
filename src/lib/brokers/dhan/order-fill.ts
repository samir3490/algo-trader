/**
 * Dhan accepts an order before the exchange fills it.
 * Place Order returns PENDING. Only TRADED / PART_TRADED with a filled
 * quantity is a real buy or sell.
 */

export type DhanFillState = "filled" | "pending" | "rejected";

export interface DhanOrderFill {
  state: DhanFillState;
  status: string;
  filledQty: number;
  avgPrice: number;
  message: string;
}

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function statusOf(row: Record<string, unknown>): string {
  return String(row.orderStatus || row.status || "")
    .trim()
    .toUpperCase();
}

/** Read fill state from a Dhan order row or place-order response. */
export function readDhanOrderFill(
  row: Record<string, unknown> | null | undefined
): DhanOrderFill {
  if (!row) {
    return {
      state: "pending",
      status: "",
      filledQty: 0,
      avgPrice: 0,
      message: "Dhan order status is not available yet",
    };
  }

  const status = statusOf(row);
  const filledQty = Math.floor(
    num(row.filledQty ?? row.filled_quantity ?? row.tradedQty ?? row.tradedQuantity)
  );
  const avgPrice = num(
    row.averageTradedPrice ?? row.tradedPrice ?? row.averagePrice ?? row.price
  );
  const rejectText = String(
    row.omsErrorDescription || row.errorMessage || row.remarks || ""
  ).trim();

  if (/REJECT|CANCEL|EXPIRED/.test(status)) {
    return {
      state: "rejected",
      status: status || "REJECTED",
      filledQty: 0,
      avgPrice: 0,
      message: rejectText || `Dhan order ${status || "REJECTED"}`,
    };
  }

  // A positive filled quantity is a real trade even if the status label lags.
  if (filledQty > 0) {
    return {
      state: "filled",
      status: status || "TRADED",
      filledQty,
      avgPrice,
      message: `Dhan filled ${filledQty}`,
    };
  }

  if (/TRADED|COMPLETE|FILLED|EXECUTED/.test(status) && filledQty <= 0) {
    const qty = Math.floor(num(row.quantity ?? row.qty));
    if (qty > 0) {
      return {
        state: "filled",
        status,
        filledQty: qty,
        avgPrice,
        message: `Dhan filled ${qty}`,
      };
    }
  }

  return {
    state: "pending",
    status: status || "PENDING",
    filledQty: 0,
    avgPrice: 0,
    message: `Dhan order ${status || "PENDING"} — not filled yet`,
  };
}

export function dhanOrderRow(
  data: unknown
): Record<string, unknown> | null {
  if (!data || typeof data !== "object") return null;
  if (Array.isArray(data)) {
    const first = data[0];
    return first && typeof first === "object"
      ? (first as Record<string, unknown>)
      : null;
  }
  const nested = (data as { data?: unknown }).data;
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    return nested as Record<string, unknown>;
  }
  return data as Record<string, unknown>;
}

/**
 * Dhan list endpoints return an array. An empty body or an error object
 * is a failed read, not an empty book.
 */
export function dhanListRows(
  data: unknown,
  label: string
): Record<string, unknown>[] {
  if (Array.isArray(data)) return data as Record<string, unknown>[];
  if (data && typeof data === "object") {
    const nested = (data as { data?: unknown }).data;
    if (Array.isArray(nested)) return nested as Record<string, unknown>[];
    const message = String(
      (data as { errorMessage?: string; remarks?: string }).errorMessage ||
        (data as { remarks?: string }).remarks ||
        ""
    ).trim();
    if (message) throw new Error(message);
  }
  throw new Error(`Dhan ${label} returned an unreadable response`);
}
