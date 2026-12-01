import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { exchangeToDhanSegment } from "./instruments";
import { parseBrokerId, DEFAULT_LIVE_BROKER } from "@/lib/brokers/types";

describe("broker id", () => {
  it("defaults to zerodha", () => {
    assert.equal(DEFAULT_LIVE_BROKER, "zerodha");
    assert.equal(parseBrokerId(undefined), "zerodha");
    assert.equal(parseBrokerId("DHAN"), "dhan");
  });
});

describe("dhan exchange segment", () => {
  it("maps NSE/BSE equity", () => {
    assert.equal(exchangeToDhanSegment("NSE"), "NSE_EQ");
    assert.equal(exchangeToDhanSegment("BSE"), "BSE_EQ");
    assert.equal(exchangeToDhanSegment(undefined), "NSE_EQ");
  });
});
