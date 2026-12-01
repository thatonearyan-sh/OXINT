import assert from "node:assert/strict";
import test from "node:test";
import {
  analyzeGstin,
  analyzeUpi,
  analyzeVehicleRc,
  classifyIfscBank,
  cleanDomain,
  computeGstinCheckDigit,
  detectIndianPhoneInfo,
  getDistrictStdCode,
  getPincodeZone,
  getSwiftCode,
  isPublicIpAddress,
  isValidDomain,
  validateIfsc,
  validatePincode,
} from "./india-tools.ts";

test("analyzeGstin validates checksum and extracts embedded PAN and state", () => {
  const check = computeGstinCheckDigit("27AABCU9603R1Z");
  const outcome = analyzeGstin(`27AABCU9603R1Z${check}`);
  assert.equal(outcome.ok, true);
  if (outcome.ok) {
    assert.equal(outcome.stateName, "Maharashtra");
    assert.equal(outcome.pan, "AABCU9603R");
    assert.equal(outcome.checksumValid, true);
    assert.equal(outcome.panAnalysis?.holderTypeCode, "C");
  }
  const bad = analyzeGstin("INVALID");
  assert.equal(bad.ok, false);
});

test("analyzeUpi identifies PSP app, bank, and mobile-number usernames", () => {
  const res = analyzeUpi("9876543210@ybl");
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.psp?.app, "PhonePe");
    assert.equal(res.mobileCandidate, "+919876543210");
  }
  assert.equal(analyzeUpi("missingat").ok, false);
});

test("analyzeVehicleRc decodes standard and BH-series plates", () => {
  const std = analyzeVehicleRc("MH01E1234");
  assert.equal(std.ok, true);
  if (std.ok && std.type === "standard") {
    assert.equal(std.stateName, "Maharashtra");
    assert.equal(std.rtoCode, "MH01");
    assert.match(std.categoryHints[0] ?? "", /Electric/);
  }
  const bh = analyzeVehicleRc("22BH1234AB");
  assert.equal(bh.ok, true);
  if (bh.ok && bh.type === "bh_series") {
    assert.equal(bh.fullYear, "2022");
  }
});

test("detectIndianPhoneInfo detects Indian circle and normalizes E164", () => {
  const info = detectIndianPhoneInfo("9820123456");
  assert.deepEqual(info, { e164: "+919820123456", circle: "Mumbai (Maharashtra)" });
  assert.equal(detectIndianPhoneInfo("+14155550100"), null);
});

test("IFSC, Pincode, Domain, and SSRF IP validators behave safely", () => {
  assert.equal(validateIfsc("SBIN0001234"), true);
  assert.equal(validateIfsc("BADIFSC"), false);
  assert.equal(classifyIfscBank("State Bank of India"), "Public Sector Bank");
  assert.equal(getSwiftCode("HDFC Bank"), "HDFCINBB");

  assert.equal(validatePincode("110001"), true);
  assert.equal(validatePincode("010001"), false);
  assert.match(getPincodeZone("110001"), /Northern/);
  assert.equal(getDistrictStdCode("Gurugram"), "0124");

  assert.equal(cleanDomain("https://www.Example.com/path?x=1"), "example.com");
  assert.equal(isValidDomain("example.com"), true);
  assert.equal(isValidDomain("localhost"), false);

  assert.equal(isPublicIpAddress("8.8.8.8"), true);
  assert.equal(isPublicIpAddress("127.0.0.1"), false);
  assert.equal(isPublicIpAddress("192.168.1.5"), false);
  assert.equal(isPublicIpAddress("169.254.169.254"), false);
});
