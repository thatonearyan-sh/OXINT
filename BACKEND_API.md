# OSINT Platform Backend API Reference

All upstream and database keys live strictly in deployment environment variables (never committed to git).
Place frontend images/SVGs in `public/assets/` and replace `src/app/page.tsx`.

## Endpoints

### 1. `GET /api/health`
Returns service health, whether passcode auth is enabled, active cache backend (`memory-lru` or `upstash-redis`), and configured key types.

### 2. `GET / POST / DELETE /api/auth`
- `GET`: `{ ok: true, authRequired: boolean, authenticated: boolean }`
- `POST`: `{ passcode: string }` → sets signed `HttpOnly` session cookie `osint_session` (7 days). Also supports `Authorization: Bearer <passcode>` for scripts.
- `DELETE`: clears session cookie.

### 3. `POST /api/estimate` (Free — 0 upstream calls)
Body: `{ query: string | string[], limit?: number, mode?: "smart" | "exact" | "raw" }`
Returns exact complexity, estimated USD cost, and how much `"smart"`/`"exact"` auto-quoting saves.

### 4. `POST /api/search`
Body:
```json
{
  "query": "example@gmail.com",
  "limit": 100,
  "lang": "en",
  "mode": "smart",
  "keyMode": "personal",
  "bypassCache": false
}
```
- `query` accepts either a single string or up to `25` strings (`string[]`).
- Handles response caching automatically (12h TTL; batch requests check cache per item and only send misses upstream).
- Normalizes both single and batch upstream formats into `results: NormalizedQueryResult[]`.

### 5. `POST /api/export`
Body: `{ format: "csv" | "json", results: NormalizedQueryResult[], filename?: string }`
Returns downloadable `.csv` or `.json` file attachment.

## Developer REST API v1 deployment

The active base is `https://oxint.vercel.app/api/v1`. The dedicated base is `https://api.oxint.in/v1` when its DNS is configured. The downloadable contract is at `/api/v1/openapi.json`. The playground detects the deployment origin. An optional build-time `NEXT_PUBLIC_API_BASE_URL` selects a recognized server. SDK examples accept `OXINT_API_BASE`.

Use a transaction-capable MongoDB replica set or sharded deployment with permissions to create indexes and collections. Wallet debits, UTC-month spend reservations and retry claims commit together. Settlement atomically commits the final charge, refund, replay receipt and webhook outbox entry. Configure the existing stable `SESSION_SECRET` and key digest configuration consistently across instances. Preserve existing signing material when deploying so historical orders, sessions and API keys remain readable. Restrict direct access behind an ingress that overwrites client IP forwarding headers before enabling IP restrictions.

Set a high-entropy `CRON_SECRET` in the production environment. The bundled Hobby-compatible cron invokes `GET /api/jobs/api-maintenance` daily at 00:00 UTC. For minute-level delivery and refund recovery, configure an external scheduler to call `https://oxint.vercel.app/api/jobs/api-maintenance` every minute with `Authorization: Bearer <CRON_SECRET>`. Keep this secret in the scheduler's secret store. The worker reclaims expired reservations and leases queued events. Daily-only scheduling can delay delivery and unattended refunds until the next sweep. An identical retry also recovers an expired reservation. Grant outbound DNS and HTTPS access for delivery. The worker verifies addresses at dispatch, pins the connection and never follows redirects. Key Studio shows the latest delivery state and attempt count.

The native unit suite runs with `npm test`. After building, run the isolated database and HTTP integration suite against a disposable loopback replica set with `OXINT_TEST_MONGO_URI='mongodb://127.0.0.1:47179/?replicaSet=oxintqa' node --experimental-strip-types --test tests/api-v1.integration.mjs`. It creates its own temporary database and local web server. Set `OXINT_TEST_CHROMIUM` to a Chromium executable to include the authenticated 375px browser test. External lookup and webhook fixtures use cached or synthetic responses.
