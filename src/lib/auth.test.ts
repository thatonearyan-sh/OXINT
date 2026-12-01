import assert from "node:assert/strict";
import test from "node:test";
import {
  computeFreeQuotaState,
  getGlobalFreeDailyLimit,
  getTodayUtcDateKey,
  isValidEmail,
  normalizeClientId,
} from "./access-control.ts";
import {
  createSignedSessionToken,
  digestAccessPasscode,
  verifySignedSessionToken,
} from "./auth.ts";

test("createSignedSessionToken and verifySignedSessionToken enforce integrity and roles", () => {
  const token = createSignedSessionToken({ sid: "sess123", kid: "key_abc", r: "key" });
  const parsed = verifySignedSessionToken(token);
  assert.ok(parsed);
  assert.equal(parsed.sid, "sess123");
  assert.equal(parsed.kid, "key_abc");
  assert.equal(parsed.r, "key");

  // Tamper signature -> rejected
  const tampered = `${token.slice(0, -4)}XXXX`;
  assert.equal(verifySignedSessionToken(tampered), null);
});

test("digestAccessPasscode produces stable hex digests and trims whitespace", () => {
  const a = digestAccessPasscode("  TEST-PASS-123  ");
  const b = digestAccessPasscode("TEST-PASS-123");
  assert.equal(a, b);
  assert.equal(a.length, 64);
});

test("computeFreeQuotaState resets daily usage on new day and respects custom overrides", () => {
  const prevEnv = process.env.FREE_DAILY_SEARCHES;
  process.env.FREE_DAILY_SEARCHES = "7";
  try {
    assert.equal(getGlobalFreeDailyLimit(), 7);
    const today = getTodayUtcDateKey();
    assert.deepEqual(
      computeFreeQuotaState({ dailyFreeLimit: null, dailyFreeUsed: 3, dailyFreeDate: today }),
      { passActive: false, dailyFreeLimit: null, dailyFreeEffectiveLimit: 7, dailyFreeUsed: 3, dailyFreeRemaining: 4 }
    );
    assert.deepEqual(
      computeFreeQuotaState({ dailyFreeLimit: null, dailyFreeUsed: 5, dailyFreeDate: "1999-01-01" }),
      { passActive: false, dailyFreeLimit: null, dailyFreeEffectiveLimit: 7, dailyFreeUsed: 0, dailyFreeRemaining: 7 }
    );
    assert.deepEqual(
      computeFreeQuotaState({ dailyFreeLimit: 12, dailyFreeUsed: 4, dailyFreeDate: today }),
      { passActive: false, dailyFreeLimit: 12, dailyFreeEffectiveLimit: 12, dailyFreeUsed: 4, dailyFreeRemaining: 8 }
    );
    assert.deepEqual(
      computeFreeQuotaState({
        dailyFreeLimit: null,
        dailyFreeUsed: 25,
        dailyFreeDate: today,
        passType: "monthly",
        passExpiresAt: new Date(Date.now() + 86_400_000),
        passDailyLimit: 600,
      }),
      { passActive: true, dailyFreeLimit: null, dailyFreeEffectiveLimit: 600, dailyFreeUsed: 25, dailyFreeRemaining: 575 }
    );
  } finally {
    if (prevEnv === undefined) delete process.env.FREE_DAILY_SEARCHES;
    else process.env.FREE_DAILY_SEARCHES = prevEnv;
  }
  assert.equal(normalizeClientId(" cl-1042 "), "CL-1042");
  assert.equal(isValidEmail("user@example.com"), true);
  assert.equal(isValidEmail("bad-email"), false);
});
