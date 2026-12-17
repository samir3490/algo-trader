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
  it("marks hot IPOs Strong when GMP% and demand are high", () => {
    const r = scorePrivateMarketItem({
      ...base,
      subscriptionTimes: 8,
      gmp: 120,
      gmpPct: 45,
      pe: 22,
      segment: "Mainboard",
      status: "Open",
      fireRating: 4,
    });
    assert.equal(r.label, "Strong");
    assert.ok(r.score >= 70);
    assert.ok(r.reasons.some((x) => /GMP/i.test(x)));
  });

  it("marks weak IPOs when GMP negative and undersubscribed", () => {
    const r = scorePrivateMarketItem({
      ...base,
      subscriptionTimes: 0.3,
      gmp: -20,
      gmpPct: -8,
      pe: 90,
      segment: "SME",
    });
    assert.equal(r.label, "Weak");
    assert.ok(r.score < 45);
  });

  it("uses ROE/P/E for unlisted signals not just price", () => {
    const r = scorePrivateMarketItem({
      ...base,
      kind: "unlisted",
      priceHigh: 100,
      roe: 25,
      pe: 18,
      pb: 2.5,
      pat: 120,
    });
    assert.ok(r.score >= 60);
    assert.ok(r.reasons.some((x) => /ROE/i.test(x)));
    assert.ok(!r.reasons.some((x) => /indicative/i.test(x)));
  });
});
