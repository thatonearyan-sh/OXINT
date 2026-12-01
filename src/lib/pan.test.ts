import assert from "node:assert/strict";
import test from "node:test";
import { analyzePan, isLikelyPan } from "./pan.ts";

test("analyzePan decodes valid individual and company PANs", () => {
  const ind = analyzePan("abcpd1234e");
  assert.equal(ind.ok, true);
  assert.equal(ind.analysis?.pan, "ABCPD1234E");
  assert.equal(ind.analysis?.formatted, "ABCPD-1234-E");
  assert.equal(ind.analysis?.holderTypeCode, "P");
  assert.equal(ind.analysis?.holderTypeShort, "Individual");
  assert.equal(ind.analysis?.nameChar, "D");
  assert.equal(ind.analysis?.numericPart, "1234");
  assert.equal(ind.analysis?.checkDigit, "E");
  assert.ok((ind.analysis?.taxNotes.length || 0) > 0);

  const comp = analyzePan("AABCC-4321-Z");
  assert.equal(comp.ok, true);
  assert.equal(comp.analysis?.holderTypeShort, "Company");
});

test("analyzePan rejects invalid lengths, formats, and holder codes", () => {
  assert.equal(analyzePan("").ok, false);
  assert.equal(analyzePan("ABC123").ok, false);
  assert.equal(analyzePan("1234567890").ok, false);
  const badHolder = analyzePan("ABCXD1234E");
  assert.equal(badHolder.ok, false);
  assert.match(badHolder.error || "", /holder type code 'X'/);
});

test("isLikelyPan matches standard 10-char PAN", () => {
  assert.equal(isLikelyPan("ABCPD1234E"), true);
  assert.equal(isLikelyPan("example@gmail.com"), false);
});
