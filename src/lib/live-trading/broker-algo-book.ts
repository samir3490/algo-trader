import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import type { OrderRecord } from "@/lib/firebase";
import {
  liveOrderMatchesBroker,
  type LiveOrderBroker,
} from "@/lib/live-trading/live-order-broker";

export interface AlgoLot {
  qty: number;
  cost: number;
}

export interface BrokerAlgoExposure {
  deployed: number;
  openSymbols: Set<string>;
  openCount: number;
}

export interface BrokerBookQty {
  symbol?: string;
  qty?: number;
  quantity?: number;
}

const CLOSED_STATUS = /REJECT|CANCEL|PENDING|TRANSIT|FAILED/;

function orderTime(order: OrderRecord): number {
  const ms = Date.parse(order.time || order.date || "");
  return Number.isFinite(ms) ? ms : 0;
}

function isFilledLiveOrder(order: OrderRecord): boolean {
  if (String(order.mode || "").toUpperCase() !== "LIVE") return false;
  const status = String(order.status || "COMPLETE").toUpperCase();
  if (CLOSED_STATUS.test(status) && !/COMPLETE|TRADED|FILLED|EXECUTED/.test(status)) {
    return false;
  }
  return (Number(order.qty) || 0) > 0 && (Number(order.price) || 0) > 0;
}

/** FIFO open lots for one broker, from saved LIVE fills only. */
export function reconstructAlgoLots(
  orders: OrderRecord[],
  broker: LiveOrderBroker,
  dhanOrderIds?: ReadonlySet<string>
): Map<string, AlgoLot> {
  const lots = new Map<string, Array<{ qty: number; price: number }>>();
  const sorted = [...orders].filter(isFilledLiveOrder).sort((a, b) => orderTime(a) - orderTime(b));

  for (const order of sorted) {
    if (!liveOrderMatchesBroker(order, broker, dhanOrderIds)) continue;
    const symbol = String(order.symbol || "").trim().toUpperCase();
    if (!symbol) continue;
    const qty = Math.floor(Number(order.qty) || 0);
    const price = Number(order.price) || 0;
    if (qty <= 0 || price <= 0) continue;
    const queue = lots.get(symbol) ?? [];
    if (order.side === "BUY") {
      queue.push({ qty, price });
      lots.set(symbol, queue);
      continue;
    }
    let remaining = qty;
    while (remaining > 0 && queue.length > 0) {
      const head = queue[0];
      const take = Math.min(head.qty, remaining);
      head.qty -= take;
      remaining -= take;
      if (head.qty <= 0) queue.shift();
    }
    lots.set(symbol, queue);
  }

  const open = new Map<string, AlgoLot>();
  for (const [symbol, queue] of lots) {
    let qty = 0;
    let cost = 0;
    for (const lot of queue) {
      qty += lot.qty;
      cost += lot.qty * lot.price;
    }
    if (qty > 0) open.set(symbol, { qty, cost });
  }
  return open;
}

function bookQtyBySymbol(
  positions: BrokerBookQty[],
  holdings: BrokerBookQty[]
): Map<string, { qty: number; cost: number }> {
  const positionQty = new Map<string, number>();
  const holdingQty = new Map<string, number>();
  const add = (target: Map<string, number>, row: BrokerBookQty) => {
    const symbol = String(row.symbol || "").trim().toUpperCase();
    const qty = Math.floor(Number(row.qty ?? row.quantity) || 0);
    if (!symbol || qty <= 0) return;
    target.set(symbol, (target.get(symbol) ?? 0) + qty);
  };
  for (const row of positions) add(positionQty, row);
  for (const row of holdings) add(holdingQty, row);

  const out = new Map<string, { qty: number; cost: number }>();
  const symbols = new Set([...positionQty.keys(), ...holdingQty.keys()]);
  for (const symbol of symbols) {
    // Holdings and positions can both list the same CNC shares. Use the larger
    // quantity so one broker book is not counted twice against the ₹ cap.
    const qty = Math.max(positionQty.get(symbol) ?? 0, holdingQty.get(symbol) ?? 0);
    if (qty > 0) out.set(symbol, { qty, cost: 0 });
  }
  return out;
}

/**
 * Algo exposure on one broker: saved algo lots that are still in that broker book.
 * Personal holdings stay out of the ₹ cap.
 */
export function measureBrokerAlgoExposure(
  lots: Map<string, AlgoLot>,
  positions: Array<BrokerBookQty & { avgPrice?: number; average_price?: number }>,
  holdings: Array<BrokerBookQty & { avgPrice?: number; average_price?: number }>
): BrokerAlgoExposure {
  const book = bookQtyBySymbol(positions, holdings);
  const openSymbols = new Set<string>();
  let deployed = 0;
  for (const [symbol, lot] of lots) {
    const held = book.get(symbol);
    if (!held || held.qty <= 0 || lot.qty <= 0) continue;
    const qty = Math.min(held.qty, lot.qty);
    const avg = lot.cost / lot.qty;
    deployed += qty * avg;
    openSymbols.add(symbol);
  }
  return {
    deployed: Math.round(deployed * 100) / 100,
    openSymbols,
    openCount: openSymbols.size,
  };
}

export async function loadLiveOrdersAdmin(
  db: Firestore,
  userId: string
): Promise<OrderRecord[]> {
  const snap = await db
    .collection(`users/${userId}/orders`)
    .where("mode", "==", "LIVE")
    .get();
  return snap.docs.map((docSnap) => docSnap.data() as OrderRecord);
}

export async function persistBrokerAlgoExposure(
  db: Firestore,
  userId: string,
  broker: LiveOrderBroker,
  exposure: BrokerAlgoExposure
): Promise<void> {
  const suffix = broker === "dhan" ? "Dhan" : "Zerodha";
  await db.doc(`users/${userId}/data/liveTrading`).set(
    {
      [`algoDeployedCapital${suffix}`]: exposure.deployed,
      [`algoOpenSymbols${suffix}`]: [...exposure.openSymbols],
      [`algoOpenCount${suffix}`]: exposure.openCount,
      algoBrokerBooksUpdatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
}
