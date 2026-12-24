import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OrderRecord } from "@/lib/firebase";
import {
  measureBrokerAlgoExposure,
  reconstructAlgoLots,
} from "./broker-algo-book";

function order(partial: Partial<OrderRecord> & Pick<OrderRecord, "side" | "symbol" | "qty" | "price" | "broker">): OrderRecord {
  return {
    id: partial.id || `live-${partial.symbol}-${partial.side}-${partial.time || "1"}`,
    time: partial.time || "2026-12-24T04:00:00.000Z",
    exchange: "NSE",
    orderType: "MARKET",
    product: "CNC",
    mode: "LIVE",
    status: "COMPLETE",
    date: "2026-12-24",
    strategyName: partial.broker === "dhan" ? "Live algo · Dhan" : "Live algo · Zerodha",
    ...partial,
  };
}

describe("per-broker algo capital", () => {
  it("keeps Zerodha and Dhan deployed capital separate", () => {
    const orders = [
      order({ side: "BUY", symbol: "AAA", qty: 10, price: 1000, broker: "dhan", time: "2026-12-24T04:00:00.000Z" }),
      order({ side: "BUY", symbol: "BBB", qty: 5, price: 1000, broker: "dhan", time: "2026-12-24T04:01:00.000Z" }),
      order({ side: "BUY", symbol: "AAA", qty: 10, price: 1000, broker: "zerodha", time: "2026-12-24T04:00:00.000Z" }),
    ];
    const zerodha = measureBrokerAlgoExposure(
      reconstructAlgoLots(orders, "zerodha"),
      [],
      [{ symbol: "AAA", qty: 10, avgPrice: 1000 }]
    );
    const dhan = measureBrokerAlgoExposure(
      reconstructAlgoLots(orders, "dhan"),
      [],
      [
        { symbol: "AAA", qty: 10, avgPrice: 1000 },
        { symbol: "BBB", qty: 5, avgPrice: 1000 },
      ]
    );
    assert.equal(zerodha.deployed, 10000);
    assert.equal(zerodha.openCount, 1);
    assert.equal(dhan.deployed, 15000);
    assert.equal(dhan.openCount, 2);
  });

  it("does not count a personal holding that the algo never bought", () => {
    const exposure = measureBrokerAlgoExposure(
      reconstructAlgoLots(
        [order({ side: "BUY", symbol: "AAA", qty: 2, price: 500, broker: "zerodha" })],
        "zerodha"
      ),
      [],
      [
        { symbol: "AAA", qty: 2, avgPrice: 500 },
        { symbol: "PERSONAL", qty: 20, avgPrice: 1000 },
      ]
    );
    assert.equal(exposure.deployed, 1000);
    assert.equal(exposure.openSymbols.has("PERSONAL"), false);
  });
});
