import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { scanLockIsFree } from "./scan-lock";

describe("scanLockIsFree", () => {
  it("blocks a second scan while the lease is still held", () => {
    assert.equal(scanLockIsFree(1_000, 999), false);
    assert.equal(scanLockIsFree(1_000, 1_000), true);
    assert.equal(scanLockIsFree(0, 1_000), true);
  });
});
