import type {
  BrokerLotLike,
  BrokerPlaceOrderInput,
  BrokerPlaceOrderResult,
} from "@/lib/brokers/types";
import {
  exchangeToDhanSegment,
  resolveDhanSecurityId,
} from "@/lib/brokers/dhan/instruments";
import {
  isDhanProxyConfigured,
  placeOrderViaDhanProxy,
} from "@/lib/brokers/dhan/place-order-proxy";
import {
  dhanListRows,
  dhanOrderRow,
  readDhanOrderFill,
  type DhanOrderFill,
} from "@/lib/brokers/dhan/order-fill";

export const DHAN_TRADE_LOOKBACK_DAYS = 90;

const DHAN_API_BASE = "https://api.dhan.co/v2";

export interface DhanCredentials {
  clientId: string;
  accessToken: string;
}

function headers(creds: DhanCredentials): Record<string, string> {
  return {
    "Content-Type": "application/json",
    Accept: "application/json",
    "access-token": creds.accessToken,
    "dhanClientId": creds.clientId,
  };
}

async function dhanFetch<T>(
  creds: DhanCredentials,
  path: string,
  init?: RequestInit
): Promise<{ ok: boolean; status: number; data: T | null; raw: string }> {
  const res = await fetch(`${DHAN_API_BASE}${path}`, {
    ...init,
    headers: {
      ...headers(creds),
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });
  const raw = await res.text();
  let data: T | null = null;
  try {
    data = raw ? (JSON.parse(raw) as T) : null;
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data, raw };
}

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function productFromDhan(p: unknown): string {
  const s = String(p || "CNC").toUpperCase();
  if (s.includes("INTRADAY") || s === "MIS" || s === "INTRA") return "MIS";
  if (s.includes("MARGIN") || s === "NRML") return "NRML";
  return "CNC";
}

function symbolFromRow(row: Record<string, unknown>): string {
  return String(
    row.tradingSymbol || row.symbol || row.securityId || ""
  )
    .trim()
    .toUpperCase();
}

/**
 * Dhan holdings qty: prefer settled+T1 (dpQty+t1Qty), then totalQty.
 * availableQty alone can under-count (collateral / hold) and make
 * invested ≈ one share × avg ≈ the LTP column when LTP was faked from avg.
 */
export function dhanHoldingQty(h: Record<string, unknown>): number {
  const dp = Math.floor(num(h.dpQty));
  const t1 = Math.floor(num(h.t1Qty));
  const fromParts = dp + t1;
  if (fromParts > 0) return fromParts;
  const total = Math.floor(num(h.totalQty));
  if (total > 0) return total;
  return Math.floor(num(h.availableQty ?? h.quantity ?? h.qty));
}

export function dhanHoldingAvgPrice(h: Record<string, unknown>): number {
  return num(h.avgCostPrice ?? h.averagePrice ?? h.avgPrice ?? h.costPrice);
}

/** Dhan portfolio APIs usually omit LTP — return 0 so callers can enrich. */
export function dhanRowLtp(row: Record<string, unknown>): number {
  return num(row.lastTradedPrice ?? row.ltp ?? row.lastPrice);
}

export function dhanPositionAvgPrice(p: Record<string, unknown>): number {
  return num(p.buyAvg ?? p.costPrice ?? p.averagePrice ?? p.avgPrice);
}

export async function dhanGetProfile(
  creds: DhanCredentials
): Promise<{ ok: boolean; message?: string; clientId?: string }> {
  // Lightweight auth check — fund limits requires a valid token.
  const res = await dhanFetch<Record<string, unknown>>(creds, "/fundlimit");
  if (!res.ok) {
    return {
      ok: false,
      message:
        (res.data as { errorMessage?: string } | null)?.errorMessage ||
        `Dhan auth failed (HTTP ${res.status})`,
    };
  }
  return { ok: true, clientId: creds.clientId };
}

export interface DhanFundLimits {
  available: number;
  used: number;
  net: number;
  openingBalance: number;
  withdrawable: number;
}

/** Cash / margin snapshot from GET /fundlimit. */
export async function dhanGetFundLimits(
  creds: DhanCredentials
): Promise<{ ok: boolean; funds?: DhanFundLimits; message?: string }> {
  const res = await dhanFetch<Record<string, unknown>>(creds, "/fundlimit");
  if (!res.ok || !res.data) {
    return {
      ok: false,
      message:
        (res.data as { errorMessage?: string } | null)?.errorMessage ||
        `Dhan fundlimit failed (HTTP ${res.status})`,
    };
  }
  const row = res.data;
  const available = num(
    row.availabelBalance ?? row.availableBalance ?? row.withdrawableBalance
  );
  const used = num(row.utilizedAmount);
  const openingBalance = num(row.sodLimit) || available + used;
  const withdrawable = num(row.withdrawableBalance) || available;
  return {
    ok: true,
    funds: {
      available,
      used,
      net: available,
      openingBalance,
      withdrawable,
    },
  };
}

export interface DhanOrderRow {
  orderId: string;
  time: string;
  symbol: string;
  exchange: string;
  orderType: string;
  side: string;
  qty: number;
  filledQty: number;
  price: number;
  status: string;
  product: string;
  tag?: string;
}

/** Day order book from GET /orders (best-effort field mapping). */
export async function dhanListOrders(
  creds: DhanCredentials
): Promise<DhanOrderRow[]> {
  const res = await dhanFetch<unknown>(creds, "/orders");
  if (!res.ok) {
    const message =
      (res.data as { errorMessage?: string } | null)?.errorMessage ||
      `Dhan orders failed (HTTP ${res.status})`;
    throw new Error(message);
  }
  const list = dhanListRows(res.data, "orders");
  const out: DhanOrderRow[] = [];
  for (const row of list) {
    const o = row as Record<string, unknown>;
    const symbol = symbolFromRow(o);
    if (!symbol) continue;
    const side = String(o.transactionType || o.transaction_type || "")
      .toUpperCase()
      .includes("SELL")
      ? "SELL"
      : "BUY";
    const status = String(o.orderStatus || o.status || "")
      .trim()
      .toUpperCase();
    const filledQty = Math.floor(
      num(o.filledQty ?? o.filled_quantity ?? o.tradedQty)
    );
    const qty = Math.floor(num(o.quantity ?? o.qty)) || filledQty;
    const traded = /TRADED|COMPLETE|FILLED|EXECUTED/.test(status);
    out.push({
      orderId: String(o.orderId || o.order_id || ""),
      time: String(
        o.createTime ||
          o.updateTime ||
          o.exchangeTime ||
          o.order_timestamp ||
          ""
      ),
      symbol,
      exchange: String(o.exchangeSegment || o.exchange || "NSE_EQ").includes(
        "BSE"
      )
        ? "BSE"
        : "NSE",
      orderType: String(o.orderType || o.order_type || "MARKET").toUpperCase(),
      side,
      qty,
      // A pending order has filledQty 0. Do not copy the requested quantity
      // into the fill, or Trades will show a buy that never reached the book.
      filledQty: filledQty > 0 ? filledQty : traded ? qty : 0,
      price: num(o.averageTradedPrice ?? o.price ?? o.averagePrice),
      status: status || "PENDING",
      product: productFromDhan(o.productType ?? o.product),
      tag: o.correlationId ? String(o.correlationId) : undefined,
    });
  }
  return out;
}

function istDateKey(date: Date): string {
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function tradeRows(data: unknown): Record<string, unknown>[] {
  return dhanListRows(data, "trade history");
}

/**
 * Order ids from Dhan trade history so older fills can be kept off the Zerodha list.
 * Day order book alone only covers today.
 */
export interface DhanTradeHistoryIds {
  ok: boolean;
  complete: boolean;
  ids: string[];
  message?: string;
}

export async function dhanListTradeOrderIds(
  creds: DhanCredentials,
  lookbackDays = DHAN_TRADE_LOOKBACK_DAYS
): Promise<string[]> {
  const history = await dhanListExecutedOrderIds(creds, lookbackDays);
  return history.ids;
}

/** Executed Dhan trade ids. A failed page is not treated as an empty history. */
export async function dhanListExecutedOrderIds(
  creds: DhanCredentials,
  lookbackDays = DHAN_TRADE_LOOKBACK_DAYS
): Promise<DhanTradeHistoryIds> {
  const to = new Date();
  const from = new Date(to.getTime() - Math.max(1, lookbackDays) * 24 * 60 * 60 * 1000);
  const fromKey = istDateKey(from);
  const toKey = istDateKey(to);
  const ids = new Set<string>();
  let sawFailure = false;
  let reachedEnd = false;
  let lastPageHadRows = false;

  // Pages are independent. Fetch a few at a time so a long history
  // does not wait on twelve sequential round trips.
  for (let page = 0; page < 12; page += 3) {
    const batch = [page, page + 1, page + 2].filter((n) => n < 12);
    const results = await Promise.all(
      batch.map((n) =>
        dhanFetch<unknown>(creds, `/trades/${fromKey}/${toKey}/${n}`)
      )
    );
    let stop = false;
    for (let i = 0; i < results.length; i++) {
      const res = results[i];
      if (!res.ok) {
        sawFailure = true;
        stop = true;
        break;
      }
      let rows: Record<string, unknown>[] = [];
      try {
        rows = tradeRows(res.data);
      } catch {
        sawFailure = true;
        stop = true;
        break;
      }
      lastPageHadRows = rows.length > 0;
      if (rows.length === 0) {
        reachedEnd = true;
        stop = true;
        break;
      }
      for (const row of rows) {
        const id = String(row.orderId || row.order_id || "").trim();
        if (id) ids.add(id);
      }
      if (batch[i] === 11) lastPageHadRows = rows.length > 0;
    }
    if (stop) break;
  }

  if (sawFailure && ids.size === 0) {
    return {
      ok: false,
      complete: false,
      ids: [],
      message: "Dhan trade history could not be read",
    };
  }

  return {
    ok: !sawFailure,
    complete: !sawFailure && (reachedEnd || !lastPageHadRows),
    ids: [...ids],
    message: sawFailure ? "Dhan trade history was only partly read" : undefined,
  };
}

export async function dhanGetHoldings(
  creds: DhanCredentials
): Promise<BrokerLotLike[]> {
  const res = await dhanFetch<unknown>(creds, "/holdings");
  if (!res.ok) {
    const message =
      (res.data as { errorMessage?: string } | null)?.errorMessage ||
      `Dhan holdings failed (HTTP ${res.status})`;
    throw new Error(message);
  }
  const list = dhanListRows(res.data, "holdings");
  const out: BrokerLotLike[] = [];
  for (const row of list) {
    const h = row as Record<string, unknown>;
    const symbol = symbolFromRow(h);
    const qty = dhanHoldingQty(h);
    if (!symbol || qty <= 0) continue;
    const avgPrice = dhanHoldingAvgPrice(h);
    const exchangeSegment = String(h.exchangeSegment || h.exchange || "NSE_EQ");
    out.push({
      symbol,
      exchange: exchangeSegment.toUpperCase().includes("BSE") ? "BSE" : "NSE",
      qty,
      avgPrice,
      // Do not synthesize LTP from avg — that made Invested/LTP look identical.
      ltp: dhanRowLtp(h),
      product: "CNC",
      source: "holding",
      securityId: String(h.securityId || h.security_id || "").trim() || undefined,
      exchangeSegment: exchangeSegment.toUpperCase().includes("BSE")
        ? "BSE_EQ"
        : "NSE_EQ",
    });
  }
  return out;
}

export async function dhanGetPositions(
  creds: DhanCredentials
): Promise<BrokerLotLike[]> {
  const res = await dhanFetch<unknown>(creds, "/positions");
  if (!res.ok) {
    const message =
      (res.data as { errorMessage?: string } | null)?.errorMessage ||
      `Dhan positions failed (HTTP ${res.status})`;
    throw new Error(message);
  }
  const list = dhanListRows(res.data, "positions");
  const out: BrokerLotLike[] = [];
  for (const row of list) {
    const p = row as Record<string, unknown>;
    const symbol = symbolFromRow(p);
    const qty = Math.floor(num(p.netQty ?? p.quantity ?? p.qty));
    if (!symbol || qty === 0) continue;
    if (qty < 0) continue; // short — algo path is long-only today
    const exchangeSegment = String(p.exchangeSegment || "NSE_EQ");
    out.push({
      symbol,
      exchange: exchangeSegment.toUpperCase().includes("BSE") ? "BSE" : "NSE",
      qty,
      avgPrice: dhanPositionAvgPrice(p),
      ltp: dhanRowLtp(p),
      product: productFromDhan(p.productType ?? p.product),
      source: "position",
      securityId: String(p.securityId || p.security_id || "").trim() || undefined,
      exchangeSegment: exchangeSegment.toUpperCase().includes("BSE")
        ? "BSE_EQ"
        : "NSE_EQ",
    });
  }
  return out;
}

export async function dhanPlaceMarketOrder(
  creds: DhanCredentials,
  input: BrokerPlaceOrderInput
): Promise<BrokerPlaceOrderResult> {
  const resolved = await resolveDhanSecurityId(input.symbol, input.exchange);
  if (!resolved) {
    return {
      ok: false,
      broker: "dhan",
      message: `Dhan: no securityId for ${input.symbol} (${input.exchange || "NSE"})`,
    };
  }

  const product = (input.product || "CNC").toUpperCase();
  const productType =
    product === "MIS" || product === "INTRADAY"
      ? "INTRADAY"
      : product === "NRML"
        ? "MARGIN"
        : "CNC";

  const body = {
    dhanClientId: creds.clientId,
    transactionType: input.side,
    exchangeSegment:
      resolved.exchangeSegment || exchangeToDhanSegment(input.exchange),
    productType,
    orderType: input.orderType === "LIMIT" ? "LIMIT" : "MARKET",
    validity: "DAY",
    securityId: resolved.securityId,
    quantity: Math.floor(input.qty),
    ...(input.orderType === "LIMIT" && input.price
      ? { price: input.price }
      : { price: 0 }),
  };

  // From Vercel, orders must exit Contabo's whitelisted static IP.
  if (isDhanProxyConfigured()) {
    const proxied = await placeOrderViaDhanProxy({
      clientId: creds.clientId,
      accessToken: creds.accessToken,
      order: body,
    });
    if (!proxied.ok) {
      return {
        ok: false,
        broker: "dhan",
        message: proxied.message || "Dhan proxy order failed",
      };
    }
    const proxyBody = proxied.data as { data?: unknown } | null;
    const placed = readDhanOrderFill(
      dhanOrderRow(proxyBody?.data ?? proxyBody)
    );
    if (placed.state === "rejected") {
      return {
        ok: false,
        broker: "dhan",
        orderId: proxied.orderId,
        message: placed.message,
      };
    }
    return {
      ok: true,
      broker: "dhan",
      orderId: proxied.orderId,
      message: proxied.orderId
        ? `Dhan order ${proxied.orderId}`
        : "Dhan order placed",
    };
  }

  const res = await dhanFetch<Record<string, unknown>>(creds, "/orders", {
    method: "POST",
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const msg =
      (res.data as { errorMessage?: string; remarks?: string } | null)
        ?.errorMessage ||
      (res.data as { remarks?: string } | null)?.remarks ||
      res.raw.slice(0, 200) ||
      `Dhan order failed (HTTP ${res.status})`;
    return { ok: false, broker: "dhan", message: msg };
  }

  const orderId = String(
    (res.data as { orderId?: string; data?: { orderId?: string } } | null)
      ?.orderId ||
      (res.data as { data?: { orderId?: string } } | null)?.data?.orderId ||
      ""
  );
  const placed = readDhanOrderFill(dhanOrderRow(res.data));
  if (placed.state === "rejected") {
    return {
      ok: false,
      broker: "dhan",
      orderId: orderId || undefined,
      message: placed.message,
    };
  }

  return {
    ok: true,
    broker: "dhan",
    orderId: orderId || undefined,
    message: orderId ? `Dhan order ${orderId}` : "Dhan order placed",
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Read one Dhan order. GET order status does not place or change an order. */
export async function dhanGetOrder(
  creds: DhanCredentials,
  orderId: string
): Promise<Record<string, unknown> | null> {
  const id = orderId.trim();
  if (!id) return null;
  const res = await dhanFetch<unknown>(creds, `/orders/${encodeURIComponent(id)}`);
  if (!res.ok) return null;
  return dhanOrderRow(res.data);
}

/**
 * Wait until Dhan reports a fill or a rejection.
 * Place Order only means the order was accepted, usually as PENDING.
 */
export async function dhanAwaitOrderFill(
  creds: DhanCredentials,
  orderId: string
): Promise<DhanOrderFill> {
  const waits = [0, 400, 800, 1200, 1600, 2000, 2500, 3000];
  let last = readDhanOrderFill(null);
  for (const wait of waits) {
    if (wait > 0) await sleep(wait);
    const row = await dhanGetOrder(creds, orderId);
    if (!row) continue;
    last = readDhanOrderFill(row);
    if (last.state !== "pending") return last;
  }
  return last;
}

export type DhanLiveQuote = {
  ltp: number;
  close: number;
  changePercent: number;
  open: number;
  high: number;
  low: number;
};

function symbolExchangeKey(symbol: string, exchange?: string): string {
  return `${symbol.trim().toUpperCase()}:${(exchange || "NSE").trim().toUpperCase()}`;
}

/**
 * Parse Dhan `/marketfeed/ohlc` (or `/ltp`) payload into SYMBOL:EXCHANGE → quote.
 * `idToKey` maps `SEGMENT:securityId` → `SYMBOL:EXCHANGE`.
 */
export function parseDhanMarketfeedQuotes(
  payload: unknown,
  idToKey: Map<string, string>
): Map<string, DhanLiveQuote> {
  const out = new Map<string, DhanLiveQuote>();
  const root = payload as {
    data?: Record<string, Record<string, Record<string, unknown>>>;
  } | null;
  const data = root?.data;
  if (!data || typeof data !== "object") return out;

  for (const [segment, byId] of Object.entries(data)) {
    if (!byId || typeof byId !== "object") continue;
    for (const [securityId, row] of Object.entries(byId)) {
      const key =
        idToKey.get(`${segment}:${securityId}`) ||
        idToKey.get(`${segment}:${Number(securityId)}`);
      if (!key || !row || typeof row !== "object") continue;
      const ltp = num(row.last_price ?? row.lastPrice ?? row.ltp);
      if (ltp <= 0) continue;
      const ohlc = (row.ohlc as Record<string, unknown> | undefined) || undefined;
      const close = num(ohlc?.close ?? row.close) || ltp;
      const open = num(ohlc?.open) || ltp;
      const high = num(ohlc?.high) || ltp;
      const low = num(ohlc?.low) || ltp;
      const changePercent =
        close > 0 ? ((ltp - close) / close) * 100 : 0;
      out.set(key, { ltp, close, changePercent, open, high, low });
    }
  }
  return out;
}

/**
 * Live OHLC+LTP for symbols via Dhan access token (`POST /v2/marketfeed/ohlc`).
 * Missing instruments are omitted — callers should fall back to Yahoo.
 */
export async function dhanGetQuotesForSymbols(
  creds: DhanCredentials,
  instruments: Array<{ symbol: string; exchange?: string }>
): Promise<Map<string, DhanLiveQuote>> {
  const unique = new Map<string, { symbol: string; exchange: string }>();
  for (const item of instruments) {
    const symbol = String(item.symbol || "")
      .trim()
      .toUpperCase();
    if (!symbol) continue;
    const exchange = (item.exchange || "NSE").trim().toUpperCase();
    unique.set(symbolExchangeKey(symbol, exchange), { symbol, exchange });
  }
  if (unique.size === 0) return new Map();

  const body: Record<string, number[]> = {};
  const idToKey = new Map<string, string>();

  // Resolve one symbol first so the scrip master is cached, then look up the rest.
  const instrumentsToResolve = [...unique.values()];
  if (instrumentsToResolve.length > 0) {
    await resolveDhanSecurityId(
      instrumentsToResolve[0].symbol,
      instrumentsToResolve[0].exchange
    );
  }
  for (const { symbol, exchange } of instrumentsToResolve) {
    const resolved = await resolveDhanSecurityId(symbol, exchange);
    if (!resolved) continue;
    const idNum = Number(resolved.securityId);
    if (!Number.isFinite(idNum) || idNum <= 0) continue;
    const seg = resolved.exchangeSegment || exchangeToDhanSegment(exchange);
    if (!body[seg]) body[seg] = [];
    if (!body[seg].includes(idNum)) body[seg].push(idNum);
    const symKey = symbolExchangeKey(symbol, exchange);
    idToKey.set(`${seg}:${idNum}`, symKey);
    idToKey.set(`${seg}:${String(idNum)}`, symKey);
  }

  if (Object.keys(body).length === 0) return new Map();
  return dhanMarketfeedQuotes(creds, body, idToKey);
}

/**
 * Quote instruments that already include a Dhan security id.
 * Holdings and positions return that id, so Live Trading can skip the 29 MB scrip master.
 */
export async function dhanGetQuotesForSecurityIds(
  creds: DhanCredentials,
  instruments: Array<{
    symbol: string;
    exchange?: string;
    securityId?: string;
    exchangeSegment?: string;
  }>
): Promise<Map<string, DhanLiveQuote>> {
  const body: Record<string, number[]> = {};
  const idToKey = new Map<string, string>();

  for (const item of instruments) {
    const symbol = String(item.symbol || "")
      .trim()
      .toUpperCase();
    const idNum = Number(item.securityId);
    if (!symbol || !Number.isFinite(idNum) || idNum <= 0) continue;
    const exchange = (item.exchange || "NSE").trim().toUpperCase();
    const seg =
      item.exchangeSegment ||
      (exchange === "BSE" ? "BSE_EQ" : "NSE_EQ");
    if (!body[seg]) body[seg] = [];
    if (!body[seg].includes(idNum)) body[seg].push(idNum);
    const symKey = symbolExchangeKey(symbol, exchange);
    idToKey.set(`${seg}:${idNum}`, symKey);
    idToKey.set(`${seg}:${String(idNum)}`, symKey);
  }

  if (Object.keys(body).length === 0) return new Map();
  return dhanMarketfeedQuotes(creds, body, idToKey);
}

async function dhanMarketfeedQuotes(
  creds: DhanCredentials,
  body: Record<string, number[]>,
  idToKey: Map<string, string>
): Promise<Map<string, DhanLiveQuote>> {
  const res = await dhanFetch<unknown>(creds, "/marketfeed/ohlc", {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    // LTP-only fallback if OHLC endpoint rejects the payload.
    const ltpRes = await dhanFetch<unknown>(creds, "/marketfeed/ltp", {
      method: "POST",
      body: JSON.stringify(body),
    });
    if (!ltpRes.ok) return new Map();
    return parseDhanMarketfeedQuotes(ltpRes.data, idToKey);
  }
  return parseDhanMarketfeedQuotes(res.data, idToKey);
}

/**
 * Extend a still-valid Dhan Web access token by ~24h (invalidates the old one).
 * Must be called before expiry — typically every 12h from cron.
 * @see https://api.dhan.co/v2/RenewToken
 */
export async function dhanRenewAccessToken(
  creds: DhanCredentials
): Promise<{ ok: boolean; accessToken?: string; message?: string }> {
  const res = await dhanFetch<Record<string, unknown>>(creds, "/RenewToken", {
    method: "GET",
  });
  if (!res.ok) {
    const msg =
      (res.data as { errorMessage?: string } | null)?.errorMessage ||
      res.raw.slice(0, 200) ||
      `Dhan RenewToken failed (HTTP ${res.status})`;
    return { ok: false, message: msg };
  }
  const token = String(
    (res.data as { token?: string; accessToken?: string } | null)?.token ||
      (res.data as { accessToken?: string } | null)?.accessToken ||
      ""
  ).trim();
  if (!token) {
    return {
      ok: false,
      message: "Dhan RenewToken returned no token field",
    };
  }
  return { ok: true, accessToken: token };
}
