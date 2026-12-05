import test from 'node:test';
import assert from 'node:assert/strict';
import { signupNetwork } from './signup-protection.ts';
test('signup networks group IPv6 privacy addresses and mapped IPv4',()=>{
 assert.equal(signupNetwork('192.0.2.10'),'192.0.2.10');
 assert.equal(signupNetwork('::ffff:192.0.2.10'),'192.0.2.10');
 assert.equal(signupNetwork('2001:db8:1234:abcd::1'),signupNetwork('2001:0db8:1234:abcd:eeff::2'));
 assert.notEqual(signupNetwork('2001:db8:1234:abce::1'),signupNetwork('2001:db8:1234:abcd::1'));
 assert.equal(signupNetwork('not-an-ip'),'unknown');
});
