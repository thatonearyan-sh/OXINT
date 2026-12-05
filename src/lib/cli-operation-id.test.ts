import test from 'node:test';
import assert from 'node:assert/strict';
import { cliLookupLockId } from './cli-operation-id.ts';

test('CLI lookup lock is deterministic, account separated, and contains no target', async () => {
  const target='fixture@example.org';
  const a=await cliLookupLockId('account-a',target);
  assert.match(a,/^[a-f0-9]{64}$/);
  assert.equal(a,await cliLookupLockId('account-a',target));
  assert.notEqual(a,await cliLookupLockId('account-b',target));
  assert.notEqual(a,await cliLookupLockId('account-a','other@example.org'));
  assert(!a.includes(target));
});

test('CLI lock covers equivalent targets normalized by the upstream', async () => {
  assert.equal(await cliLookupLockId('account-a', '+91 98765 43210'), await cliLookupLockId('account-a', '+919876543210'));
  assert.equal(await cliLookupLockId('account-a', 'Alice   Smith'), await cliLookupLockId('account-a', 'Alice Smith'));
});
