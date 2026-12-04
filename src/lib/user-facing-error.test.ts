import assert from "node:assert/strict";
import test from "node:test";
import { userFacingError } from "./user-facing-error.ts";

const fallback = "Could not complete the request. Please try again.";
test("hides implementation and provider errors in the interface", () => {
  assert.equal(userFacingError("MongoDB is required to store dynamic passcodes.", fallback, 503), "This service is temporarily unavailable. Please try again later.");
  assert.equal(userFacingError("Unexpected backend error.", fallback, 500), fallback);
  assert.equal(userFacingError("fetch failed", fallback, 502), fallback);
  assert.equal(userFacingError("Unknown provider-specific details", fallback, 500), fallback);
  assert.equal(userFacingError("Invalid JSON body.", fallback, 400), fallback);
  assert.equal(userFacingError(null, fallback), fallback);
});
test("keeps useful validation, rate and billing messages", () => {
  assert.equal(userFacingError("Enter a valid email address.", fallback, 400), "Enter a valid email address.");
  assert.equal(userFacingError("Too many requests. Try again in 15s.", fallback, 429), "Too many requests. Try again in 15s.");
  assert.equal(userFacingError("Insufficient balance for this request.", fallback, 402), "Insufficient balance for this request.");
});
