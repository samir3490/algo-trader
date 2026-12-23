/** Supported live brokers. Zerodha remains the default — Dhan is additive. */
export type BrokerId = "zerodha" | "dhan";

/** Which broker(s) receive live algo orders. */
export type LiveBrokerMode = BrokerId | "both";

export const DEFAULT_LIVE_BROKER: BrokerId = "zerodha";
export const DEFAULT_LIVE_BROKER_MODE: LiveBrokerMode = "zerodha";

export function parseBrokerId(raw: unknown): BrokerId {
  const v = String(raw || "")
    .trim()
    .toLowerCase();
  if (v === "dhan") return "dhan";
  return "zerodha";
}

/** Parse settings.activeLiveBroker including dual "both". */
export function parseLiveBrokerMode(raw: unknown): LiveBrokerMode {
  const v = String(raw || "")
    .trim()
    .toLowerCase();
  if (v === "both" || v === "all" || v === "zerodha+dhan" || v === "dhan+zerodha") {
    return "both";
  }
  if (v === "dhan") return "dhan";
  return "zerodha";
}

export function liveBrokerModeToList(mode: LiveBrokerMode): BrokerId[] {
  if (mode === "both") return ["zerodha", "dhan"];
  return [mode];
}

export interface BrokerLotLike {
  symbol: string;
  exchange: string;
  qty: number;
  avgPrice: number;
  ltp: number;
  product: string;
  source: "position" | "holding";
  /** Broker instrument id, when the portfolio API already returned it. */
  securityId?: string;
  exchangeSegment?: string;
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
