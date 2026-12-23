export type LiveOrderBroker = "dhan" | "zerodha";

export interface LiveOrderBrokerHint {
  broker?: string;
  strategyName?: string;
  reason?: string;
  status?: string;
  orderId?: string;
  id?: string;
}

function textBlob(order: LiveOrderBrokerHint): string {
  return `${order.strategyName || ""} ${order.reason || ""} ${order.status || ""}`;
}

/**
 * Which broker a saved LIVE fill belongs to.
 * New fills store `broker`. Older fills are matched by text, then by Dhan order ids.
 * Untagged fills that are not Dhan stay on Zerodha, the original live broker.
 */
export function resolveLiveOrderBroker(
  order: LiveOrderBrokerHint,
  dhanOrderIds?: ReadonlySet<string>
): LiveOrderBroker {
  const tagged = String(order.broker || "")
    .trim()
    .toLowerCase();
  if (tagged === "dhan" || tagged === "zerodha") return tagged;

  const blob = textBlob(order);
  if (/\bdhan\b/i.test(blob)) return "dhan";
  if (/\bzerodha\b|\bkite\b/i.test(blob)) return "zerodha";

  const orderId = String(order.orderId || "")
    .trim()
    .replace(/^live-/i, "");
  const docId = String(order.id || "").trim();
  const fromDoc = /^live-/i.test(docId) ? docId.slice(5) : "";
  if (orderId && dhanOrderIds?.has(orderId)) return "dhan";
  if (fromDoc && dhanOrderIds?.has(fromDoc)) return "dhan";
  return "zerodha";
}

export function liveOrderMatchesBroker(
  order: LiveOrderBrokerHint,
  broker: LiveOrderBroker,
  dhanOrderIds?: ReadonlySet<string>
): boolean {
  return resolveLiveOrderBroker(order, dhanOrderIds) === broker;
}
