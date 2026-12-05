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

test("Indian city PIN examples include sourced Bihar matches and fictional phone placeholders", () => {
  for (const [city, pin] of [["Patna", "800001"], ["Bhagalpur", "812001"], ["Munger", "811201"]]) {
    const row = generateSyntheticAddresses({ countryCode: "IN", stateName: "Bihar", cityName: city, count: 1 })[0];
    assert.equal(row.city, city);
    assert.equal(row.postalCode, pin);
    assert.equal(row.phone, "+91 0000000000");
  }
  const random = generateSyntheticAddresses({ countryCode: "IN", stateName: "Bihar", count: 20 });
  assert(random.every(row => /^\d{6}$/.test(row.postalCode)));
});

test("phone fixtures use reserved ranges or explicit invalid placeholders across all countries", () => {
  const patterns: Record<string, RegExp> = {
    IN: /^\+91 0{10}$/, US: /^\+1 202-555-01\d{2}$/, CA: /^\+1 416-555-01\d{2}$/,
    UK: /^\+44 7700 900\d{3}$/, DE: /^\+49 30 23125 \d{3}$/,
    AU: /^\+61 491 570 (006|110|156|157|158|159|313|737)$/, AE: /^\+971 0{9}$/,
  };
  for (const [countryCode, pattern] of Object.entries(patterns)) {
    for (const row of generateSyntheticAddresses({ countryCode, count: 20 })) assert.match(row.phone, pattern);
  }
});
