import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { stripUndefinedDeep } from "./store";

describe("stripUndefinedDeep", () => {
  it("removes undefined nested fields for Firestore", () => {
    const out = stripUndefinedDeep({
      items: [
        { name: "A", subscriptionTimes: undefined, price: 10 },
        { name: "B", subscriptionTimes: 2.1 },
      ],
      errors: undefined,
    });
    assert.deepEqual(out, {
      items: [{ name: "A", price: 10 }, { name: "B", subscriptionTimes: 2.1 }],
    });
  });
});
