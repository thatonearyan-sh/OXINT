import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import {
  decryptOrderPasscode,
  encryptOrderPasscode,
  verifyOxaPayHmac,
  verifyOxaPayPaidAmount,
} from "./oxapay.ts";

test("verifyOxaPayHmac verifies HMAC-SHA512 webhook signatures timing-safely", () => {
  const secret = "test-merchant-key-123";
  const body = JSON.stringify({ trackId: "999", orderId: "OX123", status: "Paid" });
  const sig = crypto.createHmac("sha512", secret).update(body, "utf8").digest("hex");

  assert.equal(verifyOxaPayHmac(body, sig, secret), true);
  assert.equal(verifyOxaPayHmac(body, sig.toUpperCase(), secret), true);
  assert.equal(verifyOxaPayHmac(body, "deadbeef", secret), false);
  assert.equal(verifyOxaPayHmac(body + " ", sig, secret), false);
});

test("encryptOrderPasscode and decryptOrderPasscode round-trip cleanly", () => {
  const raw = "OX-1A2B-3C4D-5E6F";
  const cipher = encryptOrderPasscode(raw);
  assert.notEqual(cipher, raw);
  assert.equal(decryptOrderPasscode(cipher), raw);
  assert.equal(decryptOrderPasscode("invalid.cipher"), null);
});

test("verifyOxaPayPaidAmount enforces 5% coverage floor cleanly", () => {
  assert.equal(verifyOxaPayPaidAmount(10, 10), true);
  assert.equal(verifyOxaPayPaidAmount(10, 10.5), true);
  assert.equal(verifyOxaPayPaidAmount(10, 9.5), true);
  assert.equal(verifyOxaPayPaidAmount(10, 9.4), false);
  assert.equal(verifyOxaPayPaidAmount(10, 0), false);
  assert.equal(verifyOxaPayPaidAmount(10, "NaN"), false);
});
