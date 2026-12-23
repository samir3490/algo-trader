import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sectorMapCoverage } from "./sector-map";

describe("sector-map", () => {
  it("maps the Top 100 and most of the NSE EQ list", () => {
    const { mapped, total } = sectorMapCoverage();
    assert.ok(total > 2000);
    assert.ok(
      mapped > 1000,
      `Only ${mapped}/${total} NSE EQ symbols have a sector`
    );
  });
});
