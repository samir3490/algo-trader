import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseNseEquityCsv, getNseEqSymbols } from "./nse-equity-list";

describe("NSE EQ list", () => {
  it("keeps only the EQ series from the NSE equity file", () => {
    const rows = parseNseEquityCsv(
      [
        "SYMBOL,NAME OF COMPANY, SERIES, DATE OF LISTING, PAID UP VALUE, MARKET LOT, ISIN NUMBER, FACE VALUE",
        "RELIANCE,Reliance Industries Limited,EQ,29-NOV-1995,10,1,INE002A01018,10",
        "SOMETHING,Trade for trade Limited,BE,01-JAN-2000,10,1,INE000000000,10",
      ].join("\n")
    );
    assert.deepEqual(
      rows.filter((row) => row.series === "EQ").map((row) => row.symbol),
      ["RELIANCE"]
    );
  });

  it("ships a mainboard EQ fallback larger than the old Top 100 list", () => {
    assert.ok(getNseEqSymbols().length > 2000);
    assert.ok(getNseEqSymbols().includes("RELIANCE"));
  });
});
