// Dry-run by default. Review the printed counts before using --apply --expected-count=N.
// This removes only legacy recoverable order credential fields, not orders or digests.
import { MongoClient } from 'mongodb';
const uri = process.env.MONGODB_URI;
const name = process.env.MONGODB_DB;
if (!uri || !name) throw Error('Set MONGODB_URI and MONGODB_DB explicitly.');
const apply = process.argv.includes('--apply');
const expected = process.argv.find(x => x.startsWith('--expected-count='));
if (apply && (!expected || !/^\d+$/.test(expected.split('=')[1]))) throw Error('For --apply supply --expected-count=N from a fresh dry run.');
const client = new MongoClient(uri);
try {
 await client.connect();
 const orders = client.db(name).collection('orders');
 const filter = {$or:[{encryptedPasscode:{$exists:true}},{encryptedApiSecret:{$exists:true}}]};
 const count = await orders.countDocuments(filter);
 console.log(`Database ${name}: ${count} order(s) contain legacy encrypted credentials.`);
 if (apply) {
  if (count !== Number(expected.split('=')[1])) throw Error('Count changed; run a fresh dry run and review before retrying.');
  const result = await orders.updateMany(filter,{$unset:{encryptedPasscode:'',encryptedApiSecret:''}});
  console.log(`Removed legacy credential fields from ${result.modifiedCount} order(s).`);
 } else console.log('Dry run: no data changed.');
} finally {await client.close();}
