import assert from "node:assert/strict";
import test from "node:test";
import { digestApiKey, generateApiKeySecret, makeApiKeyPreview } from "./api-keys.ts";

test("generateApiKeySecret mints distinct 48-char ox_live_ keys", () => {
  const a = generateApiKeySecret();
  const b = generateApiKeySecret();
  assert.match(a, /^ox_live_[0-9a-f]{40}$/);
  assert.match(b, /^ox_live_[0-9a-f]{40}$/);
  assert.notEqual(a, b);
});

test("digestApiKey produces consistent sha256 HMAC hex digests", () => {
  process.env.KEY_DIGEST_SALT = "unit-test-salt-oxint";
  const secret = "ox_live_0123456789abcdef0123456789abcdef01234567";
  const d1 = digestApiKey(secret);
  const d2 = digestApiKey(`  ${secret}  `);
  const dOther = digestApiKey(`${secret.slice(0, -1)}8`);
  assert.match(d1, /^[0-9a-f]{64}$/);
  assert.equal(d1, d2);
  assert.notEqual(d1, dOther);
});

test("makeApiKeyPreview masks middle characters while preserving prefix and suffix", () => {
  const secret = "ox_live_11223344556677889900aabbccddeeff00112233";
  assert.equal(makeApiKeyPreview(secret), "ox_live_1122••••2233");
  assert.equal(makeApiKeyPreview("short"), "ox_live_••••");
});
