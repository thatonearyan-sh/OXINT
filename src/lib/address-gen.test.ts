import assert from "node:assert/strict";
import test from "node:test";
import { generateSyntheticAddresses } from "./address-gen.ts";

test("generateSyntheticAddresses respects country, state, and city filters and formats postal codes", () => {
  const rows = generateSyntheticAddresses({
    countryCode: "IN",
    stateName: "Maharashtra",
    cityName: "Mumbai",
    count: 3,
  });
  assert.equal(rows.length, 3);
  for (const r of rows) {
    assert.equal(r.countryCode, "IN");
    assert.equal(r.state, "Maharashtra");
    assert.equal(r.city, "Mumbai");
    assert.match(r.postalCode, /^4000\d{2}$/);
    assert.match(r.phone, /^\+91 \d{10}$/);
  }
});

test("generateSyntheticAddresses produces valid US and UK city/postal structures", () => {
  const us = generateSyntheticAddresses({ countryCode: "US", stateName: "California", cityName: "San Francisco", count: 1 })[0];
  assert.equal(us.stateCode, "CA");
  assert.match(us.postalCode, /^941\d{2}$/);

  const uk = generateSyntheticAddresses({ countryCode: "UK", stateName: "England", cityName: "London", count: 1 })[0];
  assert.equal(uk.city, "London");
  assert.match(uk.postalCode, /^SW1A \d[A-Z]{2}$/);
});
