import crypto from 'node:crypto';
import { isIP } from 'node:net';
import type { Db } from 'mongodb';
import { getSigningSecret } from './auth.ts';


/** Group IPv6 privacy addresses by /64 and map IPv4-mapped addresses back to IPv4. */
export function signupNetwork(ip: string): string {
 const value = ip.trim().toLowerCase();
 if (isIP(value) === 4) return value;
 if (isIP(value) !== 6) return 'unknown';
 const canonical = new URL('http://[' + value + ']').hostname.slice(1, -1);
 const [left, right] = canonical.split('::');
 const a = left ? left.split(':') : [], b = right ? right.split(':') : [];
 const groups = canonical.includes('::') ? [...a, ...Array(8-a.length-b.length).fill('0'), ...b] : a;
 const g = groups.map(x => parseInt(x,16));
 if (g.length !== 8 || g.some(x => !Number.isFinite(x))) return 'unknown';
 if (g.slice(0,5).every(x=>x===0) && g[5]===0xffff) return `${g[6]>>8}.${g[6]&255}.${g[7]>>8}.${g[7]&255}`;
 return 'v6:' + g.slice(0,4).map(x=>x.toString(16).padStart(4,'0')).join(':') + '/64';
}

type Event={id:string,at:Date}; type Counter={_id:string,entries:Event[],expiresAt:Date};
function setting(name:string, fallback:number){const n=Number(process.env[name]);return Number.isInteger(n)&&n>=1&&n<=10000?n:fallback;}
export async function reserveSignup(db:Db, ip:string, email:string) {
 const h=(prefix:string,value:string)=>crypto.createHmac('sha256',getSigningSecret()).update(prefix+value).digest('hex');
 const emailId=h('signup-email:',email), ipId=h('signup-ip:',signupNetwork(ip)), reservation=crypto.randomBytes(16).toString('hex');
 const locks=db.collection<{_id:string;expiresAt?:Date}>('free_signup_emails');
 try { await locks.insertOne({_id:emailId,expiresAt:new Date(Date.now()+15*60_000)}); }
 catch(e){if((e as {code?:number}).code===11000)throw new Error('A free account is already registered with this email. Sign in instead.');throw e;}
 const now=new Date(),day=new Date(+now-24*60*60_000),month=new Date(+now-30*24*60*60_000);
 const entries={$filter:{input:{$ifNull:['$entries',[]]},as:'e',cond:{$gte:['$$e.at',month]}}};
 const recent={$filter:{input:entries,as:'e',cond:{$gte:['$$e.at',day]}}};
 const counters=db.collection<Counter>('free_signup_networks');
 try {
  try { await counters.updateOne({_id:ipId},{$setOnInsert:{entries:[],expiresAt:new Date(+now+31*24*60*60_000)}},{upsert:true}); }
  catch(e){if((e as {code?:number}).code!==11000)throw e;}
  const updated = await counters.findOneAndUpdate({_id:ipId,$expr:{$and:[{$lt:[{$size:entries},setting('FREE_SIGNUP_PER_IP_30_DAYS',10)]},{$lt:[{$size:recent},setting('FREE_SIGNUP_PER_IP_DAY',3)]}]}},[
   {$set:{entries:{$concatArrays:[entries,[{id:reservation,at:now}]]},expiresAt:new Date(+now+31*24*60*60_000)}}
  ],{returnDocument:'after'});
  if(!updated)throw new Error('This network has reached its signup limit. Please try later or contact support.');
 }catch(e){await locks.deleteOne({_id:emailId});if((e as {code?:number}).code===11000)throw new Error('This network has reached its signup limit. Please try later or contact support.');throw e;}
 return {
  async commit(){await locks.updateOne({_id:emailId},{$unset:{expiresAt:''}})},
  async rollback(){await Promise.all([locks.deleteOne({_id:emailId}),counters.updateOne({_id:ipId},{$pull:{entries:{id:reservation}}})]);}
 };
}
