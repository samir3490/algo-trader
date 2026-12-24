import { KiteConnect } from "kiteconnect";
import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import {
  type LiveHoldingLike,
  type LivePositionLike,
} from "@/lib/live-trading/capital-limits";
import { listServerKiteTokens } from "@/lib/zerodha/server-token-store";
import { todayDateKeyIST } from "@/lib/portfolio/compute-portfolio";
import {
  resolveActiveLiveBrokerMode,
  resolveLiveBrokerList,
} from "@/lib/brokers/resolve-active";
import { loadServerDhanToken } from "@/lib/brokers/dhan/token-store";
import {
  dhanGetHoldings,
  dhanGetPositions,
  dhanListExecutedOrderIds,
} from "@/lib/brokers/dhan/client";
import type { BrokerId } from "@/lib/brokers/types";
import { holdingSellableQty } from "@/lib/live-trading/broker-lots";
import {
  loadLiveOrdersAdmin,
  measureBrokerAlgoExposure,
  persistBrokerAlgoExposure,
  reconstructAlgoLots,
} from "@/lib/live-trading/broker-algo-book";

export interface LiveBook {
  ok: boolean;
  message?: string;
  /** Active live broker for this load (default zerodha). */
  broker?: BrokerId;
  /** Broker positions (for order qty / display). */
  positions: LivePositionLike[];
  holdings: LiveHoldingLike[];
  /** Algo-only open symbols (independent of paper + non-algo holdings). */
  openSymbols: Set<string>;
  openCount: number;
  /** Algo-only deployed ₹ (independent of full broker book). */
  deployed: number;
  tradesToday: number;
  buyNotionalToday: number;
  kiteUserId?: string;
  apiKey?: string;
  accessToken?: string;
  kite?: InstanceType<typeof KiteConnect>;
  /** Present when broker === "dhan". */
  dhanClientId?: string;
  dhanAccessToken?: string;
}

function readAlgoQuota(data: Record<string, unknown> | undefined): {
  openSymbols: Set<string>;
  deployed: number;
  tradesToday: number;
  buyNotionalToday: number;
} {
  const dateIST = todayDateKeyIST();
  const sameDay = data?.algoStatsDateIST === dateIST;
  const openSymbols = new Set<string>(
    (Array.isArray(data?.algoOpenSymbols) ? data!.algoOpenSymbols : [])
      .map((s) => String(s).toUpperCase())
      .filter(Boolean)
  );
  return {
    openSymbols,
    deployed: Math.max(0, Number(data?.algoDeployedCapital ?? 0) || 0),
    tradesToday: sameDay ? Number(data?.algoTradesToday ?? 0) || 0 : 0,
    buyNotionalToday: sameDay
      ? Number(data?.algoBuyNotionalToday ?? 0) || 0
      : 0,
  };
}

async function syncBrokerAlgoBook(
  db: Firestore,
  appUserId: string,
  broker: BrokerId,
  positions: LivePositionLike[],
  holdings: LiveHoldingLike[],
  fallback: ReturnType<typeof readAlgoQuota>
): Promise<ReturnType<typeof readAlgoQuota>> {
  try {
    const orders = await loadLiveOrdersAdmin(db, appUserId);
    let dhanOrderIds: Set<string> | undefined;
    const dhanToken = await loadServerDhanToken(db, appUserId);
    if (dhanToken) {
      const history = await dhanListExecutedOrderIds(dhanToken);
      if (!history.ok) {
        throw new Error(history.message || "Dhan trade history could not be read");
      }
      dhanOrderIds = new Set(history.ids);
    }
    const exposure = measureBrokerAlgoExposure(
      reconstructAlgoLots(orders, broker, dhanOrderIds),
      positions,
      holdings
    );
    await persistBrokerAlgoExposure(db, appUserId, broker, exposure);
    return {
      ...fallback,
      openSymbols: exposure.openSymbols,
      deployed: exposure.deployed,
    };
  } catch {
    const snap = await db.doc(`users/${appUserId}/data/liveTrading`).get();
    const data = (snap.exists ? snap.data() : {}) as Record<string, unknown>;
    const suffix = broker === "dhan" ? "Dhan" : "Zerodha";
    const symbols = data[`algoOpenSymbols${suffix}`];
    const deployed = data[`algoDeployedCapital${suffix}`];
    if (!Array.isArray(symbols) && deployed == null) return fallback;
    const openSymbols = new Set(
      (Array.isArray(symbols) ? symbols : [])
        .map((symbol) => String(symbol).toUpperCase())
        .filter(Boolean)
    );
    return {
      ...fallback,
      openSymbols,
      deployed: Math.max(0, Number(deployed ?? 0) || 0),
    };
  }
}

async function loadZerodhaLiveBook(
  db: Firestore,
  appUserId: string
): Promise<LiveBook> {
  const tokens = await listServerKiteTokens(db, appUserId);
  const token = tokens[0];
  if (!token) {
    return {
      ok: false,
      broker: "zerodha",
      message: "No server Kite token — reconnect Zerodha in Settings",
      positions: [],
      holdings: [],
      openSymbols: new Set(),
      openCount: 0,
      deployed: 0,
      tradesToday: 0,
      buyNotionalToday: 0,
    };
  }

  const kite = new KiteConnect({ api_key: token.apiKey });
  kite.setAccessToken(token.accessToken);

  const positions: LivePositionLike[] = [];
  const holdings: LiveHoldingLike[] = [];

  try {
    const posResp = await kite.getPositions();
    const net = (posResp as { net?: any[] })?.net ?? [];
    for (const p of net) {
      const qty = Number(p.quantity ?? 0);
      if (qty <= 0) continue;
      positions.push({
        symbol: String(p.tradingsymbol || p.symbol || "").toUpperCase(),
        qty,
        avgPrice: Number(p.average_price ?? p.avg_price ?? 0),
      });
    }
  } catch {
    /* holdings still useful */
  }

  try {
    const list = await kite.getHoldings();
    const rows = Array.isArray(list) ? list : [];
    for (const h of rows) {
      const row = h as Record<string, unknown>;
      const qty = holdingSellableQty(row);
      if (qty <= 0) continue;
      holdings.push({
        symbol: String(row.tradingsymbol || row.symbol || "").toUpperCase(),
        qty,
        quantity: qty,
        avgPrice: Number(row.average_price ?? 0),
      });
    }
  } catch {
    /* ignore */
  }

  const quotaSnap = await db.doc(`users/${appUserId}/data/liveTrading`).get();
  const quota = await syncBrokerAlgoBook(
    db,
    appUserId,
    "zerodha",
    positions,
    holdings,
    readAlgoQuota(
      quotaSnap.exists ? (quotaSnap.data() as Record<string, unknown>) : undefined
    )
  );

  return {
    ok: true,
    broker: "zerodha",
    positions,
    holdings,
    openSymbols: quota.openSymbols,
    openCount: quota.openSymbols.size,
    deployed: quota.deployed,
    tradesToday: quota.tradesToday,
    buyNotionalToday: quota.buyNotionalToday,
    kiteUserId: token.kiteUserId,
    apiKey: token.apiKey,
    accessToken: token.accessToken,
    kite,
  };
}

async function loadDhanLiveBook(
  db: Firestore,
  appUserId: string
): Promise<LiveBook> {
  const token = await loadServerDhanToken(db, appUserId);
  if (!token) {
    return {
      ok: false,
      broker: "dhan",
      message: "No Dhan token — save Client ID + access token in Settings",
      positions: [],
      holdings: [],
      openSymbols: new Set(),
      openCount: 0,
      deployed: 0,
      tradesToday: 0,
      buyNotionalToday: 0,
    };
  }

  const positions: LivePositionLike[] = [];
  const holdings: LiveHoldingLike[] = [];
  let bookReadError = "";

  try {
    for (const p of await dhanGetPositions(token)) {
      if (p.qty <= 0) continue;
      positions.push({ symbol: p.symbol, qty: p.qty, avgPrice: p.avgPrice });
    }
  } catch (e) {
    bookReadError =
      e instanceof Error ? e.message : "Dhan positions could not be read";
  }

  try {
    for (const h of await dhanGetHoldings(token)) {
      if (h.qty <= 0) continue;
      holdings.push({
        symbol: h.symbol,
        qty: h.qty,
        quantity: h.qty,
        avgPrice: h.avgPrice,
      });
    }
  } catch (e) {
    bookReadError =
      bookReadError ||
      (e instanceof Error ? e.message : "Dhan holdings could not be read");
  }

  if (bookReadError) {
    return {
      ok: false,
      broker: "dhan",
      message: bookReadError,
      positions: [],
      holdings: [],
      openSymbols: new Set(),
      openCount: 0,
      deployed: 0,
      tradesToday: 0,
      buyNotionalToday: 0,
    };
  }

  const quotaSnap = await db.doc(`users/${appUserId}/data/liveTrading`).get();
  const quota = await syncBrokerAlgoBook(
    db,
    appUserId,
    "dhan",
    positions,
    holdings,
    readAlgoQuota(
      quotaSnap.exists ? (quotaSnap.data() as Record<string, unknown>) : undefined
    )
  );

  return {
    ok: true,
    broker: "dhan",
    positions,
    holdings,
    openSymbols: quota.openSymbols,
    openCount: quota.openSymbols.size,
    deployed: quota.deployed,
    tradesToday: quota.tradesToday,
    buyNotionalToday: quota.buyNotionalToday,
    dhanClientId: token.clientId,
    dhanAccessToken: token.accessToken,
  };
}

/** Load a specific broker session + algo-only live quotas (not paper). */
export async function loadLiveBookForBroker(
  db: Firestore,
  appUserId: string,
  broker: BrokerId
): Promise<LiveBook> {
  if (broker === "dhan") {
    return loadDhanLiveBook(db, appUserId);
  }
  return loadZerodhaLiveBook(db, appUserId);
}

/**
 * Load active broker session for UI / single-broker paths.
 * When mode is "both", returns Zerodha book if connected, else Dhan.
 */
export async function loadLiveBook(
  db: Firestore,
  appUserId: string
): Promise<LiveBook> {
  const mode = await resolveActiveLiveBrokerMode(db, appUserId);
  if (mode === "both") {
    const list = await resolveLiveBrokerList(db, appUserId);
    let lastFail: LiveBook | null = null;
    for (const broker of list) {
      const book = await loadLiveBookForBroker(db, appUserId, broker);
      if (book.ok) return book;
      lastFail = book;
    }
    return (
      lastFail ?? {
        ok: false,
        message: "No live broker connected (Zerodha or Dhan)",
        positions: [],
        holdings: [],
        openSymbols: new Set(),
        openCount: 0,
        deployed: 0,
        tradesToday: 0,
        buyNotionalToday: 0,
      }
    );
  }
  return loadLiveBookForBroker(db, appUserId, mode);
}

/**
 * Positions/holdings stand-ins so capital gates use algo-only deployed ₹,
 * not the full broker portfolio (paper and live stay independent).
 */
export function algoCapitalBook(deployed: number): {
  positions: LivePositionLike[];
  holdings: LiveHoldingLike[];
} {
  if (deployed <= 0) return { positions: [], holdings: [] };
  return {
    positions: [{ qty: 1, avgPrice: deployed }],
    holdings: [],
  };
}

/** Persist live algo trade counters separately from paper. */
export async function recordLiveAlgoFill(
  db: Firestore,
  appUserId: string,
  fill: {
    orderId?: string;
    side: "BUY" | "SELL";
    symbol: string;
    qty: number;
    price: number;
    kiteUserId?: string;
    broker?: BrokerId;
  }
): Promise<void> {
  const dateIST = todayDateKeyIST();
  const ref = db.doc(`users/${appUserId}/data/liveTrading`);
  const snap = await ref.get();
  const prev = (snap.exists ? snap.data() : {}) as Record<string, unknown>;
  const quota = readAlgoQuota(prev);
  const notional = Math.round(fill.qty * fill.price * 100) / 100;

  const openSymbols = new Set(quota.openSymbols);
  const sym = fill.symbol.toUpperCase();
  let deployed = quota.deployed;

  const broker = fill.broker === "dhan" ? "dhan" : "zerodha";
  const suffix = broker === "dhan" ? "Dhan" : "Zerodha";
  const brokerSymbols = new Set<string>(
    (Array.isArray(prev[`algoOpenSymbols${suffix}`])
      ? (prev[`algoOpenSymbols${suffix}`] as unknown[])
      : [...quota.openSymbols]
    )
      .map((symbol) => String(symbol).toUpperCase())
      .filter(Boolean)
  );
  let brokerDeployed = Math.max(
    0,
    Number(prev[`algoDeployedCapital${suffix}`] ?? quota.deployed) || 0
  );

  if (fill.side === "BUY") {
    openSymbols.add(sym);
    deployed += notional;
    brokerSymbols.add(sym);
    brokerDeployed += notional;
  } else {
    openSymbols.delete(sym);
    deployed = Math.max(0, deployed - notional);
    brokerSymbols.delete(sym);
    brokerDeployed = Math.max(0, brokerDeployed - notional);
  }

  await ref.set(
    {
      lastAlgoOrderAt: FieldValue.serverTimestamp(),
      lastAlgoOrder: {
        orderId: fill.orderId,
        side: fill.side,
        symbol: sym,
        qty: fill.qty,
        price: fill.price,
        kiteUserId: fill.kiteUserId,
      },
      algoStatsDateIST: dateIST,
      algoTradesToday: quota.tradesToday + 1,
      algoBuyNotionalToday:
        fill.side === "BUY"
          ? quota.buyNotionalToday + notional
          : quota.buyNotionalToday,
      algoSellNotionalToday:
        fill.side === "SELL"
          ? Number(prev.algoSellNotionalToday ?? 0) + notional
          : Number(prev.algoSellNotionalToday ?? 0) || 0,
      algoOpenSymbols: [...openSymbols],
      algoOpenCount: openSymbols.size,
      algoDeployedCapital: Math.round(deployed * 100) / 100,
      [`algoOpenSymbols${suffix}`]: [...brokerSymbols],
      [`algoOpenCount${suffix}`]: brokerSymbols.size,
      [`algoDeployedCapital${suffix}`]: Math.round(brokerDeployed * 100) / 100,
    },
    { merge: true }
  );
}
