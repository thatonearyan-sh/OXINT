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
