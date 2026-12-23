import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  resetDhanScripMasterCacheForTests,
  resolveDhanSecurityId,
} from "./instruments";

const SAMPLE_CSV = [
  "SEM_EXM_EXCH_ID,SEM_SEGMENT,SEM_SMST_SECURITY_ID,SEM_INSTRUMENT_NAME,SEM_TRADING_SYMBOL",
  "NSE,E,2885,EQUITY,RELIANCE",
  "NSE,E,11536,EQUITY,TCS",
].join("\n");

describe("Dhan scrip master cache", () => {
  const originalFetch = globalThis.fetch;
  let fetchCount = 0;

  beforeEach(() => {
    resetDhanScripMasterCacheForTests();
    fetchCount = 0;
    globalThis.fetch = (async () => {
      fetchCount += 1;
      await new Promise((resolve) => setTimeout(resolve, 30));
      return new Response(SAMPLE_CSV, {
        status: 200,
        headers: { "Content-Type": "text/csv" },
      });
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("downloads the scrip master once when many symbols resolve together", async () => {
    const symbols = ["RELIANCE", "TCS", "RELIANCE", "TCS", "RELIANCE"];
    const rows = await Promise.all(
      symbols.map((symbol) => resolveDhanSecurityId(symbol, "NSE"))
    );
    assert.equal(fetchCount, 1);
    assert.equal(rows[0]?.securityId, "2885");
    assert.equal(rows[1]?.securityId, "11536");
  });
});
