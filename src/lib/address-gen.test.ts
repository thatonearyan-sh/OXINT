import assert from 'node:assert/strict';
import test from 'node:test';
import { ADDRESS_COUNTRIES, generateSyntheticAddresses } from './address-gen.ts';
import indiaLocalities from '../data/india-localities.ts';

test('city selections use matched postal areas, PINs and masked phones', () => {
 for(const [state,city,code] of [['Bihar','Patna','BR'],['Maharashtra','Mumbai','MH']]) {
  const pairs=indiaLocalities[code][city.toLowerCase()]; assert(pairs?.length);
  for(const row of generateSyntheticAddresses({countryCode:'IN',stateName:state,cityName:city,count:20})) {
   assert.equal(row.state,state);assert.equal(row.city,city);assert.equal(row.phone,'+91 98XX XXX XXX');
   assert(pairs.some(([area,pin])=>area===row.locality&&pin===row.postalCode));assert(!row.streetAddress.includes('Test locality'));
  }
 }
});

test('never fabricate unsupported locality/PIN pairings', () => {
 const bokaro=generateSyntheticAddresses({countryCode:'IN',stateName:'Jharkhand',cityName:'Bokaro Steel City',count:1})[0];
 assert.equal(bokaro.city,'Bokaro Steel City');assert.equal(bokaro.locality,'');assert.equal(bokaro.postalCode,'827013');assert(!bokaro.streetAddress.includes('Test locality'));
 for(const [countryCode,stateName,cityName] of [['US','California','San Francisco'],['UK','England','London']]) {
  const row=generateSyntheticAddresses({countryCode,stateName,cityName,count:1})[0];assert(row.locality);assert.equal(row.postalCode,'');
 }
});

test('every country produces masked non-dialable phones and no test-locality fallback', () => {
 assert.deepEqual(ADDRESS_COUNTRIES.map(c=>c.code),['IN','US','UK','DE','CA','AU','AE']);
 assert.equal(ADDRESS_COUNTRIES.find(c=>c.code==='IN')?.states.length,36);
 for(const country of ADDRESS_COUNTRIES) for(const row of generateSyntheticAddresses({countryCode:country.code,count:20})){
  assert.match(row.phone,/X/);assert(!row.streetAddress.includes('Test locality'));assert.notEqual(row.locality,'Test locality');
 }
});
