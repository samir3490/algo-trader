import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { planPaperBuy, markPriceFromOpportunity } from "./paper-buy";
import type { PrivateMarketItem } from "./types";

const base: PrivateMarketItem = {
  id: "ipo:t1",
  name: "Test IPO",
  kind: "ipo",
  sourceUrl: "https://example.com",
  sourceName: "test",
  fetchedAt: new Date().toISOString(),
};

describe("planPaperBuy", () => {
  it("sizes IPO as one lot at issue price", async () => {
    const plan = await planPaperBuy({
      ...base,
      lotSize: 80,
      priceHigh: 100,
      priceLow: 95,
    });
    assert.ok(!("error" in plan));
    if ("error" in plan) return;
    assert.equal(plan.qty, 80);
    assert.equal(plan.buyPrice, 100);
    assert.equal(plan.invested, 8000);
  });

  it("sizes unlisted as 1 × LTP", async () => {
    const plan = await planPaperBuy({
      ...base,
      id: "unlisted:t1",
      kind: "unlisted",
      priceHigh: 250,
      priceLow: 250,
    });
    assert.ok(!("error" in plan));
    if ("error" in plan) return;
    assert.equal(plan.qty, 1);
    assert.equal(plan.buyPrice, 250);
    assert.equal(plan.invested, 250);
  });
});

describe("markPriceFromOpportunity", () => {
  it("marks IPO as issue + GMP", () => {
    const m = markPriceFromOpportunity(
      { ...base, priceHigh: 100, gmp: 40 },
      100
    );
    assert.equal(m.ltp, 140);
    assert.equal(m.markSource, "issue+GMP");
  });
});
