import assert from "node:assert/strict";
import test from "node:test";
import { isValidEmail, normalizeEmail, normalizeReferralCode } from "./access-control.ts";

test("normalizeReferralCode strips unsafe characters, trims, uppercases and truncates to 32 chars", () => {
  assert.equal(normalizeReferralCode(undefined), undefined);
  assert.equal(normalizeReferralCode(null), undefined);
  assert.equal(normalizeReferralCode("   "), undefined);
  assert.equal(normalizeReferralCode("!!!$$$"), undefined);
  assert.equal(normalizeReferralCode("  launch_2026-pro  "), "LAUNCH_2026-PRO");
  assert.equal(normalizeReferralCode("smm?ref=bad<script>"), "SMMREFBADSCRIPT");
  assert.equal(
    normalizeReferralCode("abcdefghijklmnopqrstuvwxyz0123456789extra"),
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ012345"
  );
});

test("normalizeEmail and isValidEmail validate basic formatting", () => {
  assert.equal(normalizeEmail("  User@OXINT.in "), "user@oxint.in");
  assert.equal(isValidEmail("user@oxint.in"), true);
  assert.equal(isValidEmail("bad-email"), false);
  assert.equal(isValidEmail("user@localhost"), false);
});
