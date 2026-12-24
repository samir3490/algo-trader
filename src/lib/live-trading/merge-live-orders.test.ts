import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  confirmSavedDhanFill,
  dedupeLiveOrders,
  mergeBrokerDayBookWithHistory,
  normalizeBrokerOrderId,
  type MergeableLiveOrder,
} from "./merge-live-orders";

const buy: MergeableLiveOrder = {
  time: "2026-12-23T10:15:00+05:30",
  symbol: "ADANIENT",
  side: "BUY",
  qty: 2,
  price: 2400,
  status: "COMPLETE",
};

describe("normalizeBrokerOrderId", () => {
  it("strips a live- prefix from saved ids", () => {
    assert.equal(normalizeBrokerOrderId("live-250123"), "250123");
    assert.equal(normalizeBrokerOrderId("", "live-250123"), "250123");
    assert.equal(normalizeBrokerOrderId("250123"), "250123");
  });
});

describe("mergeBrokerDayBookWithHistory", () => {
  it("keeps one Zerodha buy when history repeats the same broker order", () => {
    const merged = mergeBrokerDayBookWithHistory({
      brokerBookLoaded: true,
      todayKey: "2026-12-23",
      brokerOrders: [{ ...buy, orderId: "250123", fromHistory: false }],
      historyOrders: [
        { ...buy, orderId: "250123", id: "live-250123", fromHistory: true },
        { ...buy, orderId: "live-250123", id: "copy-2", fromHistory: true },
        { ...buy, id: "live-250123", fromHistory: true },
      ],
    });
    assert.equal(merged.length, 1);
    assert.equal(merged[0].orderId, "250123");
    assert.equal(merged[0].fromHistory, false);
  });

  it("drops today's saved copies when the broker book already loaded", () => {
    const merged = mergeBrokerDayBookWithHistory({
      brokerBookLoaded: true,
      todayKey: "2026-12-23",
      brokerOrders: [{ ...buy, orderId: "kite-1" }],
      historyOrders: [
        {
          ...buy,
          orderId: "saved-without-match",
          time: "2026-12-23T10:16:00+05:30",
          fromHistory: true,
        },
      ],
    });
    assert.equal(merged.length, 1);
    assert.equal(merged[0].orderId, "kite-1");
  });

  it("keeps a prior-day fill that is not on today's broker book", () => {
    const merged = mergeBrokerDayBookWithHistory({
      brokerBookLoaded: true,
      todayKey: "2026-12-23",
      brokerOrders: [{ ...buy, orderId: "kite-1" }],
      historyOrders: [
        {
          ...buy,
          orderId: "old-1",
          time: "2026-12-22T11:00:00+05:30",
          fromHistory: true,
        },
      ],
    });
    assert.equal(merged.length, 2);
  });

  it("does not collapse two real buys that have different broker order ids", () => {
    const merged = dedupeLiveOrders([
      { ...buy, orderId: "a1" },
      { ...buy, orderId: "a2", time: "2026-12-23T11:40:00+05:30" },
    ]);
    assert.equal(merged.length, 2);
  });

  it("shows one buy when the same fill was saved twice with different ids", () => {
    const merged = dedupeLiveOrders([
      {
        ...buy,
        orderId: "kite-1",
        time: "2026-12-22T11:00:04+05:30",
        symbol: "NTPC",
        qty: 31,
        price: 317.25,
      },
      {
        ...buy,
        orderId: "saved-copy",
        time: "2026-12-22T11:00:41+05:30",
        symbol: "NTPC",
        qty: 31,
        price: 317.25,
        fromHistory: true,
      },
    ]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].orderId, "kite-1");
  });
});

describe("confirmSavedDhanFill", () => {
  const traded = new Set(["112111182198"]);

  it("hides a saved Dhan buy that trade history does not confirm", () => {
    const result = confirmSavedDhanFill({
      orderId: "live-999",
      time: "2026-12-23T11:00:00+05:30",
      date: "2026-12-23",
      status: "COMPLETE",
      tradeHistoryOk: true,
      tradedOrderIds: traded,
      lookbackStart: "2026-09-25",
    });
    assert.equal(result.keep, false);
  });

  it("keeps a saved Dhan buy that trade history confirms", () => {
    const result = confirmSavedDhanFill({
      orderId: "112111182198",
      time: "2026-12-23T11:00:00+05:30",
      date: "2026-12-23",
      status: "PENDING",
      tradeHistoryOk: true,
      tradedOrderIds: traded,
      lookbackStart: "2026-09-25",
    });
    assert.equal(result.keep, true);
    assert.equal(result.status, "COMPLETE");
  });

  it("keeps saved history when the trade-history read failed", () => {
    const result = confirmSavedDhanFill({
      orderId: "999",
      date: "2026-12-23",
      status: "COMPLETE",
      tradeHistoryOk: false,
      tradedOrderIds: new Set(),
      lookbackStart: "2026-09-25",
    });
    assert.equal(result.keep, true);
  });
});
