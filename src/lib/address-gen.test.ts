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

test("expanded location coverage includes all Indian states and UTs and seven countries", async () => {
  const { ADDRESS_COUNTRIES } = await import("./address-gen.ts");
  assert.deepEqual(ADDRESS_COUNTRIES.map(c => c.code), ["IN","US","UK","DE","CA","AU","AE"]);
  const india = ADDRESS_COUNTRIES.find(c => c.code === "IN")!;
  assert.equal(india.states.length, 36);
  assert(india.states.find(s => s.state === "Jharkhand")?.cities.some(c => c.city === "Bokaro Steel City"));
  for (const c of ADDRESS_COUNTRIES) for (const state of c.states) assert(state.cities.length > 0, c.code + ":" + state.state);
  const result = generateSyntheticAddresses({countryCode:"IN", stateName:"Jharkhand", cityName:"Bokaro Steel City",count:1})[0];
  assert.equal(result.city, "Bokaro Steel City");
  assert.equal(result.postalCode, "827013");
});
