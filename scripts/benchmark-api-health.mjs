#!/usr/bin/env node
// Safe, free authenticated health benchmark. Never prints the API key or response body.
// OXINT_API_KEY=... node scripts/benchmark-api-health.mjs https://your-host/api/v1 10
const base = (process.argv[2] || 'http://localhost:3000/api/v1').replace(/\/$/, '');
const count = Math.max(1, Math.min(30, Number(process.argv[3] || 10)));
if (!Number.isInteger(count) || !process.env.OXINT_API_KEY) {
  console.error('Set OXINT_API_KEY and supply an optional API base URL and request count (1–30).');
  process.exit(1);
}
const samples = [];
for (let i = 0; i < count; i++) {
  const start = performance.now();
  try {
    const response = await fetch(`${base}/health`, { headers: { authorization: `Bearer ${process.env.OXINT_API_KEY}` }, redirect: 'manual', signal: AbortSignal.timeout(30000) });
    const firstByte = performance.now() - start;
    await response.arrayBuffer();
    const full = performance.now() - start;
    const timing = response.headers.get('server-timing');
    const match = timing?.match(/(?:^|,)\s*total;dur=([\d.]+)/);
    const server = match ? Number(match[1]) : null;
    samples.push(full);
    console.log(JSON.stringify({sample:i+1,status:response.status,firstByteMs:+firstByte.toFixed(1),fullMs:+full.toFixed(1),handlerMs:server,serverTiming:timing,vercelId:response.headers.get('x-vercel-id')}));
  } catch (error) { console.log(JSON.stringify({sample:i+1,error:error.name})); }
  if (i + 1 < count) await new Promise(resolve => setTimeout(resolve, 1000));
}
samples.sort((a,b)=>a-b);
if (samples.length) console.log(JSON.stringify({responsesReceived:samples.length,medianFullMs:+samples[Math.floor((samples.length-1)/2)].toFixed(1),p95FullMs:+samples[Math.ceil(samples.length*.95)-1].toFixed(1)}));
