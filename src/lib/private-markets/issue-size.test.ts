import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { toIssueSizeCr } from "./issue-size";

describe("toIssueSizeCr", () => {
  it("keeps values that already look like ₹ crore", () => {
    assert.equal(toIssueSizeCr({ issueSize: 450 }), 450);
    assert.equal(toIssueSizeCr({ issueSizeCr: 320 }), 320);
  });

  it("converts NSE share-count × price into ₹ crore", () => {
    const cr = toIssueSizeCr({
      issueSize: 42_367_648,
      priceHigh: 72,
    });
    assert.ok(cr != null);
    // 42367648 * 72 / 1e7 ≈ 305.05
    assert.ok(Math.abs(cr! - 305.05) < 1);
  });
});
