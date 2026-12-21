import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  analyzePrivateMarketItem,
  collectRedFlags,
  scorePrivateMarketItem,
} from "./scorecard";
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

describe("analyzePrivateMarketItem", () => {
  it("splits IPO listing vs long-term scores", () => {
    const a = analyzePrivateMarketItem({
      ...base,
      gmp: 80,
      gmpPct: 30,
      subscriptionTimes: 4,
      pe: 20,
      segment: "Mainboard",
      status: "Open",
    });
    assert.ok(a.listingGainScore != null);
    assert.ok(a.longTermScore != null);
    assert.ok(a.listingGainScore! >= 50);
    assert.equal(a.redFlags.length, 0);
    assert.ok(["Consider", "Watch"].includes(a.recommendation));
  });

  it("overrides score when red flags fire", () => {
    const flags = collectRedFlags({
      ...base,
      gmp: -10,
      gmpPct: -5,
      subscriptionTimes: 0.4,
    });
    assert.ok(flags.length >= 1);

    const a = analyzePrivateMarketItem({
      ...base,
      gmp: -10,
      gmpPct: -5,
      subscriptionTimes: 0.4,
      pe: 30,
      segment: "Mainboard",
    });
    assert.equal(a.strength.label, "Weak");
    assert.ok(a.strength.score <= 40);
    assert.equal(a.recommendation, "Avoid");
    assert.ok(a.redFlags.length >= 1);
  });

  it("estimates min investment from lot × price when published", () => {
    const a = analyzePrivateMarketItem({
      ...base,
      lotSize: 100,
      priceHigh: 150,
    });
    assert.equal(a.minInvestmentEstimate, 15000);
  });

  it("marks low confidence when fields are sparse", () => {
    const a = analyzePrivateMarketItem({ ...base });
    assert.equal(a.dataConfidence, "Low");
    assert.equal(a.recommendation, "Insufficient data");
  });

  it("flags Polymatech governance and forces Avoid", () => {
    const a = analyzePrivateMarketItem({
      ...base,
      name: "Polymatech Electronics Limited",
      gmp: 50,
      gmpPct: 20,
      subscriptionTimes: 5,
      pe: 20,
      segment: "Mainboard",
      status: "Open",
    });
    assert.ok(a.redFlags.some((f) => /governance/i.test(f)));
    assert.equal(a.recommendation, "Avoid");
    assert.equal(a.strength.label, "Weak");
    assert.ok(a.strength.score <= 40);
  });

  it("flags Onix governance and forces Avoid", () => {
    const a = analyzePrivateMarketItem({
      ...base,
      kind: "unlisted",
      name: "Onix Renewable Limited",
      priceHigh: 42,
      roe: 16,
      pe: 4,
      pb: 0.65,
      pat: 100,
    });
    assert.ok(a.redFlags.some((f) => /Onix/i.test(f) && /governance/i.test(f)));
    assert.equal(a.recommendation, "Avoid");
    assert.equal(a.strength.label, "Weak");
    assert.ok(a.strength.score <= 40);
  });

  it("surfaces soft sales / low OPM / peer lag in Why and demotes Strong", () => {
    // Approximate UnlistedZone Mohan Meakin snapshot
    const a = analyzePrivateMarketItem({
      ...base,
      kind: "unlisted",
      name: "Mohan Meakin Limited",
      priceHigh: 2185,
      roe: 25.07,
      pe: 11.84,
      pb: 2.97,
      pat: 157,
      revenueGrowthPct: 7,
      operatingMarginPct: 8.17,
      peerMarginGapPp: -6.5,
    });
    assert.ok(a.cautionNotes.some((n) => /revenue|OPM|peers/i.test(n)));
    assert.ok(
      a.strength.reasons.some((r) => /Caution|soft|Low OPM|peers/i.test(r))
    );
    assert.notEqual(a.strength.label, "Strong");
    assert.ok(a.strength.score < 70);
  });
});
