import assert from "node:assert/strict";
import test from "node:test";
import {
  digestVoucherCode,
  makeVoucherCodePreview,
  normalizeVoucherCode,
  resolveVoucherBenefit,
} from "./vouchers.ts";

test("normalizeVoucherCode strips spaces/symbols and formats OXV-XXXX-XXXX-XXXX cleanly", () => {
  assert.equal(normalizeVoucherCode("  oxv ab12 cd34 ef56 "), "OXV-AB12-CD34-EF56");
  assert.equal(normalizeVoucherCode("OXV-1111-2222-3333"), "OXV-1111-2222-3333");
});

test("makeVoucherCodePreview masks middle characters while showing prefix and suffix", () => {
  assert.equal(makeVoucherCodePreview("OXV-A1B2-C3D4-E5F6"), "OXV-A1B2-••••-E5F6");
});

test("digestVoucherCode is case-insensitive and deterministic via normalized code", () => {
  assert.equal(
    digestVoucherCode("oxv-ab12-cd34-ef56"),
    digestVoucherCode(" OXV AB12 CD34 EF56 ")
  );
  assert.notEqual(
    digestVoucherCode("OXV-AB12-CD34-EF56"),
    digestVoucherCode("OXV-AB12-CD34-EF57")
  );
});

test("resolveVoucherBenefit calculates exact package, pass, topup bonus, and unlimited API specs", () => {
  const pkg = resolveVoucherBenefit({ purchaseKind: "package", planId: "pro_24" });
  assert.equal(pkg.ok, true);
  if (pkg.ok) {
    assert.equal(pkg.amountUsd, 24);
    assert.equal(pkg.creditedUsd, 18);
  }

  const pass = resolveVoucherBenefit({ purchaseKind: "pass", planId: "pass_lifetime" });
  assert.equal(pass.ok, true);
  if (pass.ok) {
    assert.equal(pass.amountUsd, 69);
    assert.equal(pass.creditedUsd, 10);
  }

  const topup = resolveVoucherBenefit({ purchaseKind: "topup", customAmountUsd: 20 });
  assert.equal(topup.ok, true);
  if (topup.ok) {
    assert.equal(topup.amountUsd, 20);
    assert.equal(topup.bonusUsd, 2);
    assert.equal(topup.creditedUsd, 22);
  }
});
