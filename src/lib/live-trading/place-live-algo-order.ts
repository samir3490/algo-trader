import type { Firestore } from "firebase-admin/firestore";
import {
  evaluateLiveBuyLimits,
  qtyForLiveNotional,
  resolveLiveOrderNotional,
  type LiveCapitalSettings,
  type LiveHoldingLike,
  type LivePositionLike,
} from "@/lib/live-trading/capital-limits";
import {
  algoCapitalBook,
  loadLiveBookForBroker,
  recordLiveAlgoFill,
  type LiveBook,
} from "@/lib/live-trading/live-book";
import { buildLiveOrderRecord } from "@/lib/live-trading/live-order-record";
import { persistPaperOrderAdmin } from "@/lib/portfolio/paper-order-record-server";
import { isLiveTradingEnabled } from "@/lib/core/config";
import { sendOrderEmail } from "@/lib/email";
import {
  extractProxyOrderId,
  isZerodhaProxyConfigured,
  placeOrderViaZerodhaProxy,
} from "@/lib/zerodha/place-order-proxy";
import {
  findSellLot,
  lotsFromKiteHoldings,
  lotsFromKitePositions,
  type BrokerLot,
} from "@/lib/live-trading/broker-lots";
import {
  dhanAwaitOrderFill,
  dhanGetHoldings,
  dhanGetPositions,
  dhanListOrders,
  dhanPlaceMarketOrder,
} from "@/lib/brokers/dhan/client";
import { resolveLiveBrokerList } from "@/lib/brokers/resolve-active";
import type { BrokerId } from "@/lib/brokers/types";

export interface LiveAlgoOrderResult {
  ok: boolean;
  skipped?: boolean;
  orderId?: string;
  message?: string;
  qty?: number;
  /** Per-broker outcomes when Active live broker = Both. */
  brokerResults?: Array<{
    broker: BrokerId;
    ok: boolean;
    skipped?: boolean;
    orderId?: string;
    message?: string;
    qty?: number;
  }>;
}

async function resolveZerodhaSellLot(
  kite: NonNullable<LiveBook["kite"]>,
  symbol: string,
  product?: string
): Promise<BrokerLot | null> {
  const lots: BrokerLot[] = [];
  try {
    lots.push(...lotsFromKitePositions(await kite.getPositions()));
  } catch {
    /* holdings may still work */
  }
  try {
    lots.push(...lotsFromKiteHoldings(await kite.getHoldings()));
  } catch {
    /* ignore */
  }
  return findSellLot(lots, symbol, product);
}

async function resolveDhanSellLot(
  clientId: string,
  accessToken: string,
  symbol: string,
  product?: string
): Promise<{ lot: BrokerLot | null; readFailed: boolean; message?: string }> {
  const creds = { clientId, accessToken };
  const lots: BrokerLot[] = [];
  let positionsFailed = false;
  let holdingsFailed = false;
  let message = "";
  try {
    lots.push(...(await dhanGetPositions(creds)));
  } catch (e) {
    positionsFailed = true;
    message = e instanceof Error ? e.message : "Dhan positions failed";
  }
  try {
    lots.push(...(await dhanGetHoldings(creds)));
  } catch (e) {
    holdingsFailed = true;
    message = e instanceof Error ? e.message : "Dhan holdings failed";
  }
  const lot = findSellLot(lots, symbol, product);
  // A CNC buy from the previous session sits in holdings. If that read failed,
  // an empty lot is not proof that there is nothing to sell.
  if (!lot && (positionsFailed || holdingsFailed)) {
    return {
      lot: null,
      readFailed: true,
      message: message || "Dhan holdings and positions could not be read",
    };
  }
  return { lot, readFailed: false };
}

type PlaceInput = {
  side: "BUY" | "SELL";
  symbol: string;
  exchange?: string;
  price: number;
  product?: string;
  settings: LiveCapitalSettings & {
    liveAutoTradingEnabled?: boolean;
    liveRuleEnforceCapitalLimits?: boolean;
    liveMaxPositions?: number;
  };
  qty?: number;
  positions?: { qty?: number; avgPrice?: number; average_price?: number }[];
  holdings?: {
    qty?: number;
    quantity?: number;
    avgPrice?: number;
    average_price?: number;
    invested?: number;
  }[];
  strategyName?: string;
  reason?: string;
};

async function placeOnOneBroker(
  db: Firestore,
  appUserId: string,
  broker: BrokerId,
  input: PlaceInput,
  options: { updateCapital: boolean; enforceCapital: boolean }
): Promise<LiveAlgoOrderResult & { broker: BrokerId }> {
  const book = await loadLiveBookForBroker(db, appUserId, broker);
  if (!book.ok) {
    return {
      broker,
      ok: false,
      skipped: true,
      message: book.message || `Could not load ${broker} session`,
    };
  }
  if (broker === "zerodha" && !book.kite) {
    return {
      broker,
      ok: false,
      skipped: true,
      message: book.message || "Could not load Zerodha session",
    };
  }
  if (broker === "dhan" && (!book.dhanClientId || !book.dhanAccessToken)) {
    return {
      broker,
      ok: false,
      skipped: true,
      message: book.message || "Could not load Dhan session",
    };
  }

  const kite = book.kite;
  let price = Math.max(0, input.price);
  const product = input.product || "CNC";
  const notional = resolveLiveOrderNotional(input.settings);
  const capitalBook =
    input.positions != null || input.holdings != null
      ? {
          positions: (input.positions ?? []).map((p) => ({
            qty: Number(p.qty) || 0,
            avgPrice: Number(p.avgPrice ?? p.average_price) || 0,
          })),
          holdings: (input.holdings ?? []).map((h) => ({
            qty: Number(h.qty ?? h.quantity) || 0,
            quantity: Number(h.quantity ?? h.qty) || 0,
            avgPrice: Number(h.avgPrice ?? h.average_price) || 0,
            invested: h.invested,
          })),
        }
      : algoCapitalBook(book.deployed);
  const positions: LivePositionLike[] = capitalBook.positions;
  const holdings: LiveHoldingLike[] = capitalBook.holdings;

  let qty = input.qty != null && input.qty > 0 ? Math.floor(input.qty) : 0;
  let sellEntryPrice = 0;

  if (input.side === "BUY") {
    const symbol = input.symbol.trim().toUpperCase();
    if (book.openSymbols.has(symbol)) {
      return {
        broker,
        ok: false,
        skipped: true,
        message: `Already holding ${symbol} on ${broker}`,
      };
    }
    const maxPositions = Math.floor(Number(input.settings.liveMaxPositions) || 0);
    if (maxPositions > 0 && book.openCount >= maxPositions) {
      return {
        broker,
        ok: false,
        skipped: true,
        message: `Max positions (${maxPositions}) reached on ${broker}`,
      };
    }
    if (qty <= 0) {
      qty = qtyForLiveNotional(notional, price);
    }
  } else {
    const dhanLot =
      broker === "dhan"
        ? await resolveDhanSellLot(
            book.dhanClientId!,
            book.dhanAccessToken!,
            input.symbol,
            product
          )
        : null;
    if (dhanLot?.readFailed) {
      return {
        broker,
        ok: false,
        message: dhanLot.message || "Dhan holdings and positions could not be read",
      };
    }
    const lot =
      broker === "dhan"
        ? dhanLot?.lot ?? null
        : await resolveZerodhaSellLot(kite!, input.symbol, product);
    if (lot) {
      sellEntryPrice = lot.avgPrice > 0 ? lot.avgPrice : 0;
      if (qty <= 0) qty = lot.qty;
    }
    if (qty <= 0) {
      return {
        broker,
        ok: false,
        skipped: true,
        message: `No ${broker} position/holding to sell for ${input.symbol.toUpperCase()}`,
      };
    }
  }

  if (qty <= 0 || (input.side === "BUY" && price <= 0)) {
    return { broker, ok: false, message: "Invalid live qty/price" };
  }

  let sellNetPnl =
    input.side === "SELL" && sellEntryPrice > 0 && price > 0
      ? Math.round((price - sellEntryPrice) * qty * 100) / 100
      : undefined;

  if (broker === "dhan" && input.side === "BUY") {
    try {
      const openOrders = await dhanListOrders({
        clientId: book.dhanClientId!,
        accessToken: book.dhanAccessToken!,
      });
      const pendingBuy = openOrders.find(
        (order) =>
          order.symbol === input.symbol.trim().toUpperCase() &&
          order.side === "BUY" &&
          /PENDING|TRANSIT|PART_TRADED/.test(order.status) &&
          order.filledQty <= 0
      );
      if (pendingBuy) {
        return {
          broker,
          ok: false,
          skipped: true,
          message: `Dhan buy for ${input.symbol.toUpperCase()} is still ${pendingBuy.status}`,
        };
      }
    } catch {
      /* order book unread — placement can still proceed */
    }
  }

  if (
    options.enforceCapital &&
    input.side === "BUY" &&
    input.settings.liveRuleEnforceCapitalLimits !== false
  ) {
    const gate = evaluateLiveBuyLimits({
      side: "BUY",
      qty,
      price,
      settings: input.settings,
      positions,
      holdings,
    });
    if (!gate.ok) {
      return { broker, ok: false, skipped: true, message: gate.error };
    }
    if (gate.remainingCapital < qty * price) {
      qty = qtyForLiveNotional(Math.min(notional, gate.remainingCapital), price);
      if (qty <= 0) {
        return {
          broker,
          ok: false,
          skipped: true,
          message: gate.error || "No live capital left",
        };
      }
    }
  }

  const strategyTag = (input.strategyName || "Algo")
    .replace(/[^a-zA-Z0-9 _-]/g, "")
    .trim()
    .slice(0, 20);

  try {
    let orderId: string | undefined;

    if (broker === "dhan") {
      const dhanResult = await dhanPlaceMarketOrder(
        {
          clientId: book.dhanClientId!,
          accessToken: book.dhanAccessToken!,
        },
        {
          side: input.side,
          symbol: input.symbol,
          exchange: input.exchange || "NSE",
          qty,
          product,
          orderType: "MARKET",
          reason: input.reason,
        }
      );
      if (!dhanResult.ok) {
        return {
          broker,
          ok: false,
          message: dhanResult.message || "Dhan order failed",
        };
      }
      orderId = dhanResult.orderId;
      if (!orderId) {
        return {
          broker,
          ok: false,
          message: "Dhan order placed but no order_id returned",
        };
      }
      // Place Order returns PENDING. A trade is saved only after Dhan fills it.
      const fill = await dhanAwaitOrderFill(
        {
          clientId: book.dhanClientId!,
          accessToken: book.dhanAccessToken!,
        },
        orderId
      );
      if (fill.state !== "filled") {
        try {
          await persistPaperOrderAdmin(
            db,
            appUserId,
            buildLiveOrderRecord({
              orderId,
              symbol: input.symbol,
              exchange: input.exchange || "NSE",
              side: input.side,
              qty,
              price,
              product,
              status: fill.state === "rejected" ? "REJECTED" : "PENDING",
              strategyName:
                input.strategyName ||
                `Live algo · Dhan`,
              reason: fill.message,
              broker: "dhan",
            })
          );
        } catch (persistErr) {
          console.error(
            "Live order history persist failed:",
            formatKiteError(persistErr)
          );
        }
        return {
          broker,
          ok: false,
          orderId,
          message: fill.message,
        };
      }
      qty = fill.filledQty;
      if (fill.avgPrice > 0) price = fill.avgPrice;
      if (input.side === "SELL" && sellEntryPrice > 0 && price > 0) {
        sellNetPnl = Math.round((price - sellEntryPrice) * qty * 100) / 100;
      }
    } else {
      const orderParams = {
        tradingsymbol: input.symbol.toUpperCase(),
        exchange: input.exchange || "NSE",
        transaction_type: input.side,
        order_type: "MARKET",
        quantity: qty,
        product,
        validity: "DAY",
        market_protection: -1,
        ...(strategyTag ? { tag: strategyTag } : {}),
      };
      if (isZerodhaProxyConfigured() && book.apiKey && book.accessToken) {
        const proxyResult = await placeOrderViaZerodhaProxy(
          book.apiKey,
          book.accessToken,
          orderParams
        );
        orderId = extractProxyOrderId(proxyResult);
      } else {
        const result = await kite!.placeOrder("regular", orderParams as any);
        orderId = result.order_id;
      }
    }

    if (!orderId) {
      return {
        broker,
        ok: false,
        message: "Live order placed but no order_id returned",
      };
    }

    if (options.updateCapital) {
      await recordLiveAlgoFill(db, appUserId, {
        orderId,
        side: input.side,
        symbol: input.symbol,
        qty,
        price,
        kiteUserId: book.kiteUserId || book.dhanClientId,
        broker,
      });
    }

    const brokerLabel = broker === "dhan" ? "Dhan" : "Zerodha";
    try {
      await persistPaperOrderAdmin(
        db,
        appUserId,
        buildLiveOrderRecord({
          orderId,
          symbol: input.symbol,
          exchange: input.exchange || "NSE",
          side: input.side,
          qty,
          price,
          product,
          strategyName: input.strategyName || `Live algo · ${brokerLabel}`,
          reason:
            input.reason ||
            `Algo live ${input.side} · ${brokerLabel}`,
          entryPrice: sellEntryPrice > 0 ? sellEntryPrice : undefined,
          netPnl: sellNetPnl,
          broker,
        })
      );
    } catch (persistErr) {
      console.error(
        "Live order history persist failed:",
        formatKiteError(persistErr)
      );
    }

    try {
      await sendOrderEmail({
        mode: "LIVE",
        symbol: input.symbol.toUpperCase(),
        exchange: input.exchange || "NSE",
        side: input.side,
        quantity: qty,
        price,
        orderType: "MARKET",
        product,
        orderId,
        status: `LIVE ${input.side} EXECUTED · ${brokerLabel}`,
        accountId: book.kiteUserId || book.dhanClientId,
        strategyName: input.strategyName,
        reason: input.reason || `Algo live ${input.side} · ${brokerLabel}`,
      });
    } catch (emailErr) {
      console.error("Live order email failed:", formatKiteError(emailErr));
    }

    return { broker, ok: true, orderId, qty };
  } catch (e) {
    return { broker, ok: false, message: formatKiteError(e) };
  }
}

/**
 * Place a live MARKET order on the configured broker(s).
 * Active live broker = Both → mirrors the same signal to Zerodha and Dhan.
 * Paper trading is untouched.
 */
export async function placeLiveAlgoOrder(
  db: Firestore,
  appUserId: string,
  input: PlaceInput
): Promise<LiveAlgoOrderResult> {
  if (!isLiveTradingEnabled()) {
    return { ok: false, skipped: true, message: "ENABLE_LIVE_TRADING is off" };
  }
  if (input.settings.liveAutoTradingEnabled !== true) {
    return {
      ok: false,
      skipped: true,
      message: "Live auto trading switch is off",
    };
  }

  const brokers = await resolveLiveBrokerList(db, appUserId);
  const brokerResults: NonNullable<LiveAlgoOrderResult["brokerResults"]> = [];

  for (const broker of brokers) {
    const result = await placeOnOneBroker(db, appUserId, broker, input, {
      // Each broker has its own ₹ cap, open symbols, and fill counter.
      updateCapital: true,
      enforceCapital: true,
    });
    brokerResults.push({
      broker: result.broker,
      ok: result.ok,
      skipped: result.skipped,
      orderId: result.orderId,
      message: result.message,
      qty: result.qty,
    });
  }

  const okResults = brokerResults.filter((r) => r.ok);
  if (okResults.length === 0) {
    const first = brokerResults[0];
    return {
      ok: false,
      skipped: brokerResults.every((r) => r.skipped),
      message:
        brokerResults.map((r) => `${r.broker}: ${r.message || "failed"}`).join(" · ") ||
        "Live order failed on all brokers",
      brokerResults,
      ...(first?.skipped ? { skipped: true } : {}),
    };
  }

  return {
    ok: true,
    orderId: okResults.map((r) => r.orderId).filter(Boolean).join(","),
    qty: okResults[0]?.qty,
    message:
      okResults.length > 1
        ? `Filled on ${okResults.map((r) => r.broker).join(" + ")}`
        : undefined,
    brokerResults,
  };
}

function formatKiteError(e: unknown): string {
  if (e instanceof Error) return e.message || e.name;
  if (typeof e === "string") return e;
  if (e && typeof e === "object") {
    const o = e as Record<string, unknown>;
    const parts = [
      o.message,
      o.error_type,
      o.status,
      o.error_code,
      o.error,
    ]
      .filter((v) => v != null && String(v).trim() !== "")
      .map((v) => String(v));
    if (parts.length) return parts.join(" · ").slice(0, 240);
    try {
      return JSON.stringify(e).slice(0, 240);
    } catch {
      /* ignore */
    }
  }
  return String(e);
}
