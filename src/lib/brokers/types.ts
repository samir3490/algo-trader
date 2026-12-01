/** Supported live brokers. Zerodha remains the default — Dhan is additive. */
export type BrokerId = "zerodha" | "dhan";

export const DEFAULT_LIVE_BROKER: BrokerId = "zerodha";

export function parseBrokerId(raw: unknown): BrokerId {
  const v = String(raw || "")
    .trim()
    .toLowerCase();
  if (v === "dhan") return "dhan";
  return "zerodha";
}

export interface BrokerLotLike {
  symbol: string;
  exchange: string;
  qty: number;
  avgPrice: number;
  ltp: number;
  product: string;
  source: "position" | "holding";
}

export interface BrokerPlaceOrderInput {
  side: "BUY" | "SELL";
  symbol: string;
  exchange?: string;
  qty: number;
  product?: string;
  orderType?: "MARKET" | "LIMIT";
  price?: number;
  /** Optional human reason for audit. */
  reason?: string;
}

export interface BrokerPlaceOrderResult {
  ok: boolean;
  orderId?: string;
  message?: string;
  broker: BrokerId;
}

export interface BrokerSessionInfo {
  broker: BrokerId;
  connected: boolean;
  accountId?: string;
  displayName?: string;
  message?: string;
}
