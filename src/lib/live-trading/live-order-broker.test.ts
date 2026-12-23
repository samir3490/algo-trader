import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  liveOrderBrokerIsTagged,
  liveOrderMatchesBroker,
  resolveLiveOrderBroker,
} from "./live-order-broker";

describe("resolveLiveOrderBroker", () => {
  it("uses the saved broker field", () => {
    assert.equal(
      resolveLiveOrderBroker({
        broker: "dhan",
        strategyName: "EMA Crossover",
        reason: "2 signals",
      }),
      "dhan"
    );
    assert.equal(
      resolveLiveOrderBroker({
        broker: "zerodha",
        reason: "Algo live BUY · Dhan",
      }),
      "zerodha"
    );
  });

  it("treats untagged algo fills with a Dhan order id as Dhan", () => {
    const dhanIds = new Set(["112111182198"]);
    const fill = {
      orderId: "112111182198",
      strategyName: "EMA Crossover",
      reason: "BUY · 2 signals",
      status: "COMPLETE",
    };
    assert.equal(resolveLiveOrderBroker(fill, dhanIds), "dhan");
    assert.equal(liveOrderMatchesBroker(fill, "zerodha", dhanIds), false);
    assert.equal(liveOrderMatchesBroker(fill, "dhan", dhanIds), true);
  });

  it("matches a Dhan fill when only the saved live- id is present", () => {
    const dhanIds = new Set(["112111182198"]);
    const fill = {
      id: "live-112111182198",
      strategyName: "EMA Crossover",
      reason: "BUY · 2 signals",
    };
    assert.equal(resolveLiveOrderBroker(fill, dhanIds), "dhan");
    assert.equal(liveOrderMatchesBroker(fill, "zerodha", dhanIds), false);
  });

  it("keeps untagged fills that are not Dhan on Zerodha", () => {
    const fill = {
      orderId: "250123000123456",
      strategyName: "Manual",
      reason: "Manual BUY",
    };
    assert.equal(resolveLiveOrderBroker(fill, new Set(["112111182198"])), "zerodha");
    assert.equal(liveOrderMatchesBroker(fill, "dhan"), false);
  });

  it("knows a fill is tagged before the Dhan order-id lookup returns", () => {
    assert.equal(liveOrderBrokerIsTagged({ broker: "dhan" }), true);
    assert.equal(
      liveOrderBrokerIsTagged({ reason: "Algo live BUY · Dhan" }),
      true
    );
    assert.equal(
      liveOrderBrokerIsTagged({
        orderId: "250123000123456",
        reason: "Manual BUY",
      }),
      false
    );
  });

  it("reads Dhan from legacy reason text when the broker field is missing", () => {
    assert.equal(
      resolveLiveOrderBroker({
        strategyName: "Live algo · Dhan",
        reason: "Algo live SELL · Dhan",
      }),
      "dhan"
    );
  });
});
