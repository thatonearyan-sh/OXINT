import { createHash, scrypt } from 'node:crypto';
import { formatQuery } from './query.ts';

/** Stable across session-secret rotation; never stores the target itself. */
export async function cliLookupLockId(ownerId: string, query: string): Promise<string> {
  const salt = createHash('sha256').update('oxint-cli-lock-v1\0').update(ownerId).digest();
  const key = await new Promise<Buffer>((resolve, reject) => {
    scrypt(formatQuery(query, 'smart'), salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, derived) =>
      error ? reject(error) : resolve(derived as Buffer));
  });
  return key.toString('hex');
}
