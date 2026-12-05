import { paint } from './ui.js';
export function showAccount(result,asJson,section=null){
 if(result.accountDetailsVersion!==1)throw Error('This site does not yet provide full CLI account details. Ask the site operator to update it; oxint status still works.');
 const stringFields=['clientId','fullName','email','planTier','planName','passType','passExpiresAt','accountExpiresAt','resetTimezone'];
 const numericFields=['creditsUsd','dailyFreeUsed','dailyFreeRemaining','dailyFreeEffectiveLimit','maxSessions','maxQueryLimit','maxBatchSize','freeApiKeySlots','activeSessions','apiKeysCount'];
 const d={accountDetailsVersion:1,passActive:result.passActive===true,cliWalletApproved:typeof result.cliWalletApproved==='boolean'?result.cliWalletApproved:null};
 for(const k of stringFields)d[k]=typeof result[k]==='string'?result[k]:null;
 for(const k of numericFields)d[k]=typeof result[k]==='number'&&Number.isFinite(result[k])?result[k]:null;
 d.allowedOffers=Array.isArray(result.allowedOffers)?result.allowedOffers.filter(v=>typeof v==='string'):[];
 d.recentOrders=Array.isArray(result.recentOrders)?result.recentOrders.filter(o=>o&&typeof o==='object'&&!Array.isArray(o)).map(o=>({...Object.fromEntries(['orderType','purchaseKind','planId','status','createdAt'].map(k=>[k,typeof o[k]==='string'?o[k]:null])),amountUsd:typeof o.amountUsd==='number'&&Number.isFinite(o.amountUsd)?o.amountUsd:null})):[];
 d.modules=Array.isArray(result.modules)?result.modules.filter(m=>m&&typeof m==='object'&&!Array.isArray(m)).map(m=>Object.fromEntries(['id','label','category'].map(k=>[k,typeof m[k]==='string'?m[k]:null]))):[];
 if(asJson){console.log(JSON.stringify(d,null,2));return}
 const clean=v=>v==null||v===''?'Not available':String(v).replace(/[\p{C}]/gu,'');
 const row=(k,v)=>console.log(`  ${k.padEnd(22)} ${clean(v)}`);
 if(!section){console.log(paint('ACCOUNT','1;36'));row('Name',d.fullName);row('Client ID',d.clientId);row('Email',d.email)}
 if(!section||['plan','balance'].includes(section)){
  console.log(paint('\nPLAN & WALLET','1;36'));row('Plan',d.planName);
  if(d.passType&&d.passType!=='none'){row('Time pass',`${clean(d.passType)} (${d.passActive?'active':'inactive/expired'})`);row('Pass expires',d.passExpiresAt||(d.passType==='lifetime'?'Never (lifetime)':'Not available'))}else row('Time pass','None');
  row('CLI wallet fallback',d.cliWalletApproved===true?'Approved (oxint wallet-off to revoke)':d.cliWalletApproved===false?'Not approved':'Not available');
  row('Account expires',d.accountExpiresAt||'Not set');row('Account wallet',d.creditsUsd===null?(Object.hasOwn(result,'creditsUsd')&&result.creditsUsd===null?'Unlimited':'Not available'):typeof d.creditsUsd==='number'?`$${d.creditsUsd.toFixed(4)} USD`:'Not available');
 }
 if(!section||section==='balance'){console.log(paint('\nDAILY FREE USAGE','1;36'));row('Remaining',`${clean(d.dailyFreeRemaining)} of ${clean(d.dailyFreeEffectiveLimit)}`);row('Used today',d.dailyFreeUsed);row('Resets','Midnight UTC');if(d.passActive)console.log('  An active time pass may set its own daily fair-use allowance.');console.log('  Lookup uses free allowance first, then the wallet after approval.')}
 if(!section){console.log(paint('\nACCOUNT LIMITS','1;36'));row('Active sessions',d.activeSessions);row('Session limit',d.maxSessions);row('API keys (all statuses)',d.apiKeysCount);row('Max results/query',d.maxQueryLimit);row('Batch size',d.maxBatchSize);row('Free API key slots',d.freeApiKeySlots)}
 if(!section||section==='modules'){console.log(paint('\nENABLED ACCOUNT MODULES','1;36'));if(!d.modules.length)console.log('  None reported');for(const m of d.modules)console.log(`  - ${clean(m.label)} (${clean(m.id)})`)}
 if(!section||section==='orders'){console.log(paint('\nRECENT PURCHASES (up to 5, linked to this account)','1;36'));if(!d.recentOrders.length)console.log('  None reported');for(const o of d.recentOrders)console.log('  - '+[o.createdAt,o.planId||o.purchaseKind,o.status,typeof o.amountUsd==='number'?`$${o.amountUsd.toFixed(2)} USD`:null].map(clean).join(' | '))}
 if(!section)console.log('\nLookup: one query, up to 100 results; free first, then approved wallet. Some API keys share the account wallet.');
}

