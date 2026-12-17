import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { scorePrivateMarketItem } from "./scorecard";
import type { PrivateMarketItem } from "./types";

const base: PrivateMarketItem = {
  id: "t1",
  name: "Test Co",
  kind: "ipo",
  sourceUrl: "https://example.com",
  sourceName: "test",
  fetchedAt: new Date().toISOString(),
};

describe("scorePrivateMarketItem", () => {
  it("marks hot IPOs Strong when subscription and GMP are high", () => {
    const r = scorePrivateMarketItem({
      ...base,
      subscriptionTimes: 8,
      gmp: 80,
      segment: "EQ",
      status: "Active",
    });
    assert.equal(r.label, "Strong");
    assert.ok(r.score >= 70);
  });

  it("marks undersubscribed IPOs Weak", () => {
    const r = scorePrivateMarketItem({
      ...base,
      subscriptionTimes: 0.3,
      gmp: -20,
      segment: "SME",
    });
    assert.equal(r.label, "Weak");
    assert.ok(r.score < 45);
  });

  it("scores unlisted with price as Watch/Strong band", () => {
    const r = scorePrivateMarketItem({
      ...base,
      kind: "unlisted",
      priceHigh: 100,
      sector: "Fintech",
      stage: "SEBI approved",
    });
    assert.ok(r.score >= 45);
  });
});
