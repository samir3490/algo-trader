import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  liveBrokerModeToList,
  parseBrokerId,
  parseLiveBrokerMode,
} from "./types";

describe("live broker mode", () => {
  it("parses zerodha / dhan / both", () => {
    assert.equal(parseBrokerId("dhan"), "dhan");
    assert.equal(parseBrokerId("other"), "zerodha");
    assert.equal(parseLiveBrokerMode("both"), "both");
    assert.equal(parseLiveBrokerMode("zerodha+dhan"), "both");
    assert.equal(parseLiveBrokerMode("dhan"), "dhan");
    assert.deepEqual(liveBrokerModeToList("both"), ["zerodha", "dhan"]);
    assert.deepEqual(liveBrokerModeToList("zerodha"), ["zerodha"]);
  });
});
