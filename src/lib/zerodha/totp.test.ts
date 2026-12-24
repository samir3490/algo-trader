import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { generateTotp } from "./totp";

describe("generateTotp", () => {
  it("matches the RFC 6238 SHA-1 test vector", () => {
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    assert.equal(generateTotp(secret, 59_000, 30, 8), "94287082");
    assert.equal(generateTotp(secret, 59_000), "287082");
  });
});
