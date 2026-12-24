import type { OrderRecord, PaperTrade } from "@/lib/firebase";
import { getLiveOrders, getOrders } from "@/lib/firebase";
import { attachLiveSellPnl } from "@/lib/portfolio/trade-period";
import {
  inferLiveStrategyName,
  liveOrdersToPaperTrades,
} from "@/lib/live-trading/live-order-record";
import { assumeIstIfNaive } from "@/lib/utils";
import {
  liveOrderMatchesBroker,
  type LiveOrderBroker,
} from "@/lib/live-trading/live-order-broker";
import {
  confirmSavedDhanFill,
  mergeBrokerDayBookWithHistory,
  normalizeBrokerOrderId,
} from "@/lib/live-trading/merge-live-orders";

/** Kite IST timestamps often omit offset — pin +05:30. */
function normalizeKiteTimestamp(raw: string): string {
  return assumeIstIfNaive(String(raw || "").trim());
}

export function isLiveOrderRecord(o: {
  mode?: string;
  id?: string;
  status?: string;
}): boolean {
  const mode = String(o.mode || "").trim().toUpperCase();
  if (mode === "LIVE") return true;
  if (mode === "PAPER") return false;
  if (o.id?.startsWith("live-")) return true;
  const status = String(o.status || "").toUpperCase();
  if (status.includes("LIVE")) return true;
  return false;
}

export interface LiveBrokerSnapshot {
  connected: boolean;
  accountIds: string[];
  available: number;
  dayPnl: number;
  holdingsPnl: number;
  openPositions: number;
  holdingsCount: number;
}

export interface LiveFillsBundle {
  /** Closed/open live fills as PaperTrade rows (FIFO netPnl attached). */
  trades: PaperTrade[];
  firestoreLiveCount: number;
  kiteOrderCount: number;
  broker: LiveBrokerSnapshot;
}

type RawLiveRow = {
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
  product?: string;
  entryPrice?: number;
  netPnl?: number;
  fromHistory?: boolean;
};

function netPositions(raw: unknown): any[] {
  if (!raw || typeof raw !== "object") return [];
  const p = raw as { net?: unknown; day?: unknown };
  if (Array.isArray(p.net)) return p.net;
  if (Array.isArray(raw)) return raw as any[];
  return [];
}

function holdingsList(raw: unknown): any[] {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === "object" && Array.isArray((raw as { holdings?: unknown }).holdings)) {
    return (raw as { holdings: any[] }).holdings;
  }
  return [];
}

async function authHeaders(
  getIdToken?: () => Promise<string | null>
): Promise<HeadersInit> {
  if (!getIdToken) return {};
  try {
    const token = await getIdToken();
    if (token) return { Authorization: `Bearer ${token}` };
  } catch {
    /* ignore */
  }
  return {};
}

function historyForBroker(
  orders: OrderRecord[],
  broker: LiveOrderBroker,
  dhanOrderIds: ReadonlySet<string>
): OrderRecord[] {
  return orders.filter((order) =>
    liveOrderMatchesBroker(
      {
        ...order,
        orderId: normalizeBrokerOrderId(order.orderId, order.id) || order.orderId,
      },
      broker,
      dhanOrderIds
    )
  );
}

function strategyMap(orders: OrderRecord[]): Map<string, string> {
  const strategyBySymbol = new Map<string, string>();
  for (const order of [...orders].sort((a, b) =>
    String(b.time || b.date || "").localeCompare(String(a.time || a.date || ""))
  )) {
    const sym = String(order.symbol || "").toUpperCase();
    const name = inferLiveStrategyName(order.strategyName, order.reason);
    if (sym && name && name !== "Manual" && !strategyBySymbol.has(sym)) {
      strategyBySymbol.set(sym, name);
    }
  }
  return strategyBySymbol;
}

function orderIndex(orders: OrderRecord[]): Map<string, OrderRecord> {
  return new Map(
    orders
      .map((order) => [normalizeBrokerOrderId(order.orderId, order.id), order] as const)
      .filter(([orderId]) => Boolean(orderId))
  );
}

function mapHistoryRows(
  orders: OrderRecord[],
  dhanConfirm?: {
    tradeHistoryOk: boolean;
    tradedOrderIds: ReadonlySet<string>;
  }
): RawLiveRow[] {
  const rows: RawLiveRow[] = [];
  for (const order of orders) {
    const confirmed = dhanConfirm
      ? confirmSavedDhanFill({
          orderId: order.orderId,
          id: order.id,
          time: order.time,
          date: order.date,
          status: order.status,
          tradeHistoryOk: dhanConfirm.tradeHistoryOk,
          tradedOrderIds: dhanConfirm.tradedOrderIds,
        })
      : { keep: true, status: order.status || "COMPLETE" };
    if (!confirmed.keep) continue;
    rows.push({
      orderId: normalizeBrokerOrderId(order.orderId, order.id),
      id: order.id,
      time: normalizeKiteTimestamp(order.time || order.date || ""),
      date: order.date,
      symbol: order.symbol,
      exchange: order.exchange || "NSE",
      side: order.side,
      qty: order.qty,
      price: order.price,
      status: confirmed.status || order.status || "COMPLETE",
      strategyName: inferLiveStrategyName(order.strategyName, order.reason),
      reason: order.reason,
      product: order.product || "CNC",
      entryPrice:
        typeof order.entryPrice === "number" ? order.entryPrice : undefined,
      netPnl: typeof order.netPnl === "number" ? order.netPnl : undefined,
      fromHistory: true,
    });
  }
  return rows;
}

function filledOrderQty(order: {
  filled_quantity?: unknown;
  quantity?: unknown;
  status?: unknown;
}): number {
  const filled = Number(order.filled_quantity) || 0;
  if (filled > 0) return filled;
  const status = String(order.status || "").toUpperCase();
  if (/TRADED|COMPLETE|FILLED|EXECUTED/.test(status)) {
    return Number(order.quantity) || 0;
  }
  return 0;
}

/**
 * Load LIVE fills the same way Live Trading does:
 * each broker's day book plus that broker's saved history, without mixing them.
 */
export async function loadLiveFillsClient(
  maxFirestore = 1000,
  options?: { getIdToken?: () => Promise<string | null> }
): Promise<LiveFillsBundle> {
  const headers = await authHeaders(options?.getIdToken);
  const [liveFsRaw, accountsRes, dhanIdsRes, dhanBookRes] = await Promise.all([
    getLiveOrders(maxFirestore).catch(async () => {
      const all = await getOrders(maxFirestore).catch(() => [] as OrderRecord[]);
      return all.filter(isLiveOrderRecord);
    }),
    fetch("/api/zerodha/accounts", { headers }).catch(() => null),
    fetch("/api/dhan/order-ids", { headers }).catch(() => null),
    fetch("/api/dhan/book", { headers }).catch(() => null),
  ]);

  const liveFs = liveFsRaw.filter(isLiveOrderRecord);
  const dhanOrderIds = new Set<string>();
  const tradedOrderIds = new Set<string>();
  let tradeHistoryOk = false;
  if (dhanIdsRes?.ok) {
    const dhanIdsBody = await dhanIdsRes.json().catch(() => ({ orderIds: [] }));
    for (const id of dhanIdsBody.orderIds || []) {
      const orderId = String(id || "").trim();
      if (orderId) dhanOrderIds.add(orderId);
    }
    for (const id of dhanIdsBody.tradedOrderIds || []) {
      const orderId = String(id || "").trim();
      if (orderId) tradedOrderIds.add(orderId);
    }
    tradeHistoryOk = dhanIdsBody.tradeHistoryOk === true;
  }
  const dhanBook = dhanBookRes?.ok
    ? await dhanBookRes.json().catch(() => ({ connected: false, orders: [] }))
    : { connected: false, orders: [] };
  const dhanBookLoaded = Boolean(
    dhanBookRes?.ok &&
      dhanBook.connected &&
      !String(dhanBook.ordersError || "").trim()
  );
  for (const order of dhanBook.orders || []) {
    const orderId = String(order.order_id || "").trim();
    if (orderId) dhanOrderIds.add(orderId);
  }

  const zerodhaHistory = historyForBroker(liveFs, "zerodha", dhanOrderIds);
  const dhanHistory = historyForBroker(liveFs, "dhan", dhanOrderIds);
  const zerodhaByOrderId = orderIndex(zerodhaHistory);
  const dhanByOrderId = orderIndex(dhanHistory);
  const zerodhaStrategyBySymbol = strategyMap(zerodhaHistory);
  const dhanStrategyBySymbol = strategyMap(dhanHistory);

  const accountsJson = accountsRes
    ? await accountsRes.json().catch(() => ({}))
    : {};
  const accounts = (
    (accountsJson.accounts || []) as Array<{
      kiteUserId?: string;
      connected?: boolean;
    }>
  ).filter((a) => a.kiteUserId && a.connected !== false);

  const kiteRows: RawLiveRow[] = [];
  const dhanRows: RawLiveRow[] = [];
  let zerodhaBookLoaded = false;
  let available = 0;
  let dayPnl = 0;
  let holdingsPnl = 0;
  let openPositions = 0;
  let holdingsCount = 0;
  const accountIds: string[] = [];

  await Promise.all(
    accounts.map(async (account) => {
      const id = String(account.kiteUserId);
      accountIds.push(id);
      const q = `accountId=${encodeURIComponent(id)}`;
      const [ordersRes, marginsRes, positionsRes, holdingsRes] =
        await Promise.all([
          fetch(`/api/zerodha/orders?${q}`, { headers }).catch(() => null),
          fetch(`/api/zerodha/margins?${q}`, { headers }).catch(() => null),
          fetch(`/api/zerodha/positions?${q}`, { headers }).catch(() => null),
          fetch(`/api/zerodha/holdings?${q}`, { headers }).catch(() => null),
        ]);

      if (ordersRes?.ok) {
        zerodhaBookLoaded = true;
        const data = await ordersRes.json().catch(() => ({}));
        for (const o of data.orders || []) {
          const orderId = normalizeBrokerOrderId(String(o.order_id || ""));
          const fs = orderId ? zerodhaByOrderId.get(orderId) : undefined;
          const tag = String(o.tag || "").trim();
          const symbol = String(o.tradingsymbol || "").toUpperCase();
          const kitePx = Number(o.average_price || o.price) || 0;
          const fsPx = Number(fs?.price) || 0;
          kiteRows.push({
            orderId,
            time: normalizeKiteTimestamp(
              String(o.order_timestamp || o.exchange_timestamp || "")
            ),
            symbol,
            exchange: o.exchange || fs?.exchange || "NSE",
            side: o.transaction_type,
            qty: Number(o.filled_quantity || o.quantity) || 0,
            price: kitePx > 0 ? kitePx : fsPx,
            status: o.status,
            strategyName: inferLiveStrategyName(
              fs?.strategyName ||
                (tag && tag.toLowerCase() !== "manual" ? tag : undefined) ||
                zerodhaStrategyBySymbol.get(symbol),
              fs?.reason
            ),
            reason: fs?.reason,
            product: o.product || fs?.product || "CNC",
            entryPrice:
              typeof fs?.entryPrice === "number" ? fs.entryPrice : undefined,
            netPnl: typeof fs?.netPnl === "number" ? fs.netPnl : undefined,
            fromHistory: false,
          });
        }
      }

      if (marginsRes?.ok) {
        const margins = await marginsRes.json().catch(() => ({}));
        available +=
          Number(
            margins.available?.cash ?? margins.available?.live_balance ?? 0
          ) || 0;
      }

      if (positionsRes?.ok) {
        const positionsJson = await positionsRes.json().catch(() => ({}));
        const net = netPositions(positionsJson.positions ?? positionsJson);
        for (const p of net) {
          dayPnl += Number(p.pnl || 0);
          if (Number(p.quantity || p.qty || 0) !== 0) openPositions += 1;
        }
      }

      if (holdingsRes?.ok) {
        const holdingsJson = await holdingsRes.json().catch(() => ({}));
        const list = holdingsList(holdingsJson.holdings ?? holdingsJson);
        holdingsCount += list.length;
        for (const h of list) holdingsPnl += Number(h.pnl || 0);
      }
    })
  );

  if (dhanBookLoaded) {
    for (const o of dhanBook.orders || []) {
      const orderId = normalizeBrokerOrderId(String(o.order_id || ""));
      const fs = orderId ? dhanByOrderId.get(orderId) : undefined;
      const symbol = String(o.tradingsymbol || "").toUpperCase();
      const dhanPx = Number(o.average_price || o.price) || 0;
      const fsPx = Number(fs?.price) || 0;
      dhanRows.push({
        orderId,
        time: normalizeKiteTimestamp(
          String(o.order_timestamp || o.exchange_timestamp || "")
        ),
        symbol,
        exchange: o.exchange || fs?.exchange || "NSE",
        side: o.transaction_type,
        qty: filledOrderQty(o),
        price: dhanPx > 0 ? dhanPx : fsPx,
        status: o.status,
        strategyName: inferLiveStrategyName(
          fs?.strategyName || dhanStrategyBySymbol.get(symbol),
          fs?.reason
        ),
        reason: fs?.reason,
        product: o.product || fs?.product || "CNC",
        entryPrice:
          typeof fs?.entryPrice === "number" ? fs.entryPrice : undefined,
        netPnl: typeof fs?.netPnl === "number" ? fs.netPnl : undefined,
        fromHistory: false,
      });
    }
  }

  const merged = [
    ...mergeBrokerDayBookWithHistory({
      brokerOrders: kiteRows,
      historyOrders: mapHistoryRows(zerodhaHistory),
      brokerBookLoaded: zerodhaBookLoaded,
    }),
    ...mergeBrokerDayBookWithHistory({
      brokerOrders: dhanRows,
      historyOrders: mapHistoryRows(dhanHistory, {
        tradeHistoryOk,
        tradedOrderIds,
      }),
      brokerBookLoaded: dhanBookLoaded,
    }),
  ];
  const trades = attachLiveSellPnl(liveOrdersToPaperTrades(merged));

  return {
    trades,
    firestoreLiveCount: liveFs.length,
    kiteOrderCount: kiteRows.length + dhanRows.length,
    broker: {
      connected: accountIds.length > 0,
      accountIds,
      available,
      dayPnl,
      holdingsPnl,
      openPositions,
      holdingsCount,
    },
  };
}
