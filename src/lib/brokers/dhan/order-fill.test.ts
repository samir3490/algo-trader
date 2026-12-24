import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dhanListRows, dhanOrderRow, readDhanOrderFill } from "./order-fill";

describe("readDhanOrderFill", () => {
  it("does not treat a newly accepted Dhan order as filled", () => {
    const fill = readDhanOrderFill({
      orderId: "112111182198",
      orderStatus: "PENDING",
    });
    assert.equal(fill.state, "pending");
    assert.equal(fill.filledQty, 0);
  });

  it("records the traded quantity and average price", () => {
    const fill = readDhanOrderFill({
      orderStatus: "TRADED",
      quantity: 2,
      filledQty: 2,
      averageTradedPrice: 1440.5,
    });
    assert.equal(fill.state, "filled");
    assert.equal(fill.filledQty, 2);
    assert.equal(fill.avgPrice, 1440.5);
  });

  it("keeps a partial fill at the quantity that actually traded", () => {
    const fill = readDhanOrderFill({
      orderStatus: "PART_TRADED",
      quantity: 6,
      filledQty: 2,
      averageTradedPrice: 1330,
    });
    assert.equal(fill.state, "filled");
    assert.equal(fill.filledQty, 2);
  });

  it("rejects a cancelled or rejected order", () => {
    assert.equal(
      readDhanOrderFill({ orderStatus: "REJECTED", filledQty: 0 }).state,
      "rejected"
    );
    assert.equal(
      readDhanOrderFill({
        orderStatus: "CANCELLED",
        omsErrorDescription: "Insufficient funds",
      }).message,
      "Insufficient funds"
    );
  });
});

describe("dhanOrderRow", () => {
  it("unwraps a nested order payload", () => {
    const row = dhanOrderRow({
      data: { orderStatus: "TRADED", filledQty: 2 },
    });
    assert.equal(row?.orderStatus, "TRADED");
    assert.equal(row?.filledQty, 2);
  });

  it("unwraps the array Dhan returns for one order", () => {
    const row = dhanOrderRow([
      { orderStatus: "PENDING", filledQty: 0 },
    ]);
    assert.equal(row?.orderStatus, "PENDING");
  });
});

describe("dhanListRows", () => {
  it("keeps an empty holdings list", () => {
    assert.deepEqual(dhanListRows([], "holdings"), []);
  });

  it("does not treat a blank or failed read as an empty book", () => {
    assert.throws(() => dhanListRows(null, "holdings"));
    assert.throws(() =>
      dhanListRows({ errorMessage: "Invalid token" }, "holdings")
    );
  });
});
