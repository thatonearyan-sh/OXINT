# OXINT developer toolkit

Created by [@thatonearyan](https://t.me/thatonearyan).

This toolkit talks to the real OXINT API v1. **Search, tools and enrichment can incur charges.** Do not use real personal information as test data without appropriate permission. Set your key as `OXINT_API_KEY` in your environment; do not commit it or paste it into scripts. Set `OXINT_API_BASE_URL` for SDK calls and `OXINT_SITE_URL` for the CLI if your deployment uses another address.

## Node.js SDK and CLI

Requires Node 18+. Install with `npm install @thatonearyan/oxint`, or use `npm install -g @thatonearyan/oxint` for the CLI. You can also install from `node/` locally. `oxint login` opens the website; paste your account passcode to sign in. Use `oxint status`, `oxint search "your query"`, `oxint get-key`, `oxint logout` and `oxint --help`. An available secure OS credential store is required. Lookup uses the shared free allowance, then the USD wallet after one-time account approval. Account CLI commands require the upgraded OXINT server.

```js
import { Oxint } from '@thatonearyan/oxint';
const client = new Oxint({ apiKey: process.env.OXINT_API_KEY });
console.log(await client.account());
console.log(await client.enrich({ type: 'ssl', value: 'example.org' }));
```

## Python SDK

Requires Python 3.9+. Install the SDK and account CLI with `python -m pip install oxint`. You can also install the bundled source with `python -m pip install ./python`.

```python
import os
from oxint import Oxint
client = Oxint(os.environ['OXINT_API_KEY'])
print(client.account())
print(client.tools({'action': 'address', 'country': 'IN', 'state': 'Jharkhand', 'count': 1}))
print(client.enrich({'type': 'ssl', 'value': 'example.org'}))
```

## PHP SDK

Requires PHP 8+, cURL and JSON. Install with `composer require oxint/oxint`, or include the bundled PHP source directly.

```php
<?php
require 'vendor/autoload.php';
$client = new \Oxint\Client(getenv('OXINT_API_KEY'));
print_r($client->account());
print_r($client->enrich(['type' => 'ssl', 'value' => 'example.org']));
```

Each client implements `account`, `health`, `usage`, `estimate`, `search`, `enrich`, and `tools`. For POST endpoints pass the documented API JSON object. Search, enrich and tools accept an optional idempotency key; reuse one only for retries of the same operation and payload. The clients do not automatically retry billable operations.

## Postman

Import `postman/OXINT.postman_collection.json`. Set `baseUrl` and `apiKey` as collection variables; use a Postman secret variable for your key and do not share or export the value. The examples use live requests. Select the endpoint you want and press Send; the collection does not send requests on import.

## Pricing and limits

At the standard 1× rate, `/enrich` is $0.005 per successful unique item (including cache hits), and `/tools` is $0.002 per request, up to 20 synthetic addresses. Key-specific multipliers apply; unlimited keys are subject to their own access and limits. Failed enrich items are not charged. Full batch reservations can be needed before execution. See the API documentation for billing, idempotency and rate limits. Dataset-derived addresses are synthetic fixtures, not verified delivery addresses. Indian PINs include GeoNames data (CC BY 4.0, https://www.geonames.org/); they may be approximate or unavailable. Phone values are fictional examples; India and UAE use deliberately invalid placeholders.

## Attribution

Successful Python, Node.js and PHP SDK responses include a separate top-level `oxintAttribution` field containing `https://t.me/thatonearyan`. The Node CLI prints this field too. Existing fields are not modified; if the server already supplies `oxintAttribution`, its value is preserved. This field is added by the SDKs, not by the API or Postman.

### Diagnosing API latency

The repository script `scripts/benchmark-api-health.mjs` makes free authenticated health requests (at most 30, one second apart). Supply the API key through `OXINT_API_KEY` and a trusted API base URL; it prints status, time to first byte, full response time, handler `Server-Timing`, and Vercel routing ID but not the key or response body. Example: `OXINT_API_KEY=... node scripts/benchmark-api-health.mjs https://your-host/api/v1 10`. Only point it at a server you trust with the key. Server `total` starts inside the handler, not at the browser: routing, connection, cold starts, and transfer can contribute to the difference. Compare cold and warm samples from the affected client/network and inspect platform and database metrics before changing regions. Search and enrichment may be billable even on cache hits; this script does not call them.

Phone fixture references: [NANPA 555](https://www.nanpa.com/numbering/555-line-numbers), [Ofcom drama numbers](https://www.ofcom.org.uk/phones-and-broadband/phone-numbers/numbers-for-drama), [ACMA creative-work numbers](https://www.acma.gov.au/phone-numbers-use-tv-shows-films-and-creative-works), and [Bundesnetzagentur drama numbers](https://www.bundesnetzagentur.de/DE/Fachthemen/Telekommunikation/Nummerierung/DramaNumbers/artikel.html). All generated phone values are masked and are not dialable. Postal-area/PIN pairs are based on attributed GeoNames data where available; otherwise an unsupported locality/PIN pairing is left blank. Random city selection favors locations with a known postal code; explicitly selected cities without one remain blank.

Update the Python CLI or a global npm CLI with `oxint update`. Check the installed version with `oxint --version`. An older CLI must first be upgraded with its original installer; local npm project installations should use `npm update @thatonearyan/oxint` in the project.

The Python and Node account CLIs support `oxint account` (plan, pass, account wallet, UTC quota, limits and enabled modules) and `oxint account --json`. These require the updated site; `oxint status` remains the brief, backwards-compatible summary. `oxint --help` lists commands, examples and product/API boundaries; `oxint help search` provides specific usage. Account lookup uses free allowance first and then the wallet after one-time account approval; `oxint wallet-off` revokes that approval. API keys have separate permissions and billing modes; some share the account wallet. API calls may charge, including cached results. Never share account JSON, session tokens or passcodes.

Run `oxint` with no arguments in an interactive terminal to show the workspace; after signing in, it checks the public package registry for a newer release. If one exists, choose `y` to update or `n` to skip (the default). No login or credentials are sent for the version check. Non-interactive use and `oxint --help` do not check or prompt; `OXINT_NO_UPDATE_CHECK=1` disables the check. The update uses your configured package manager/index, which may differ from the public registry. Versions older than this feature must be upgraded once using their existing Python or npm installer.

Interactive terminal: run `oxint` for the workspace menu. `oxint search "query"` keeps full JSON as the default; add `--hrs` for a truncated human preview with best-effort field redaction, `--interactive` to prompt for a query, `--limit 1..100` for a smaller limit (updated site required), or `--output new-file.json` to save full JSON without overwriting. `oxint doctor` makes no paid searches. `--no-color` and `NO_COLOR` disable colors, hyperlinks and animation; `OXINT_NO_ANIMATION=1` disables just the animation. Displayed daily free usage is the free/included allowance, and an active time pass may set its own daily fair-use allowance; paid website/API use remains subject to the user's plan and wallet.

In a supported terminal (at least 69 columns × 23 rows), the full-screen workspace uses number keys or ↑/↓ to select an item, then Enter to open it. Press 0, q, Ctrl+C or Ctrl+D to exit. An unselected Enter does nothing. Search, account and other actions open in the framed workspace; scroll results with ↑/↓ and press Enter or q to return. Lookup sends one request per distinct nonempty line, in order, and stops after a failure. Its output preference can be changed in Settings. Smaller terminals, `NO_COLOR`, and unsupported terminals use a compact line menu.

CLI lookup history is encrypted on this device with a key in the OS credential store; losing that key makes it unreadable. New CLI lookups are excluded from website history and the shared search cache, but the service and its upstream provider receive the lookup. Billing and security records may still be retained. Both the CLI and site must support these features.

### Workspace and safe recovery

The signed-out workspace shows Sign in. Once signed in, Settings contains account, usage, diagnostics and the default display format. In the full-screen Lookup editor, Enter submits; Ctrl-J adds a line, and Shift-Enter works in terminals that send a supported key sequence. Multiple distinct lines are processed as individual lookups in order, up to the account batch limit and 25 targets. Remaining free units are used before wallet funds; processing stops after a failure. JSON remains the default for direct command-line searches regardless of the workspace preference.

Address generation uses the deployed site's actual supported country, state and city catalog. Type in the filter to narrow the selectable list; Any remains available. The default quantity is three. Addresses are synthetic testing fixtures, not verified delivery addresses.

The upgraded CLI requires the upgraded site. Its protected lookup route uses a per-account/query operation lock and a short-lived encrypted server receipt so the same pending lookup can be recovered without another charge. Receipts are deleted when acknowledged or expire after 24 hours; an unresolved lock can remain after an uncertain failure or receipt expiry and may require support. A changed target is a different lookup. The legacy CLI lookup route remains free-only; update both CLI and site to use wallet-backed lookups. History remains encrypted locally and CLI lookups are excluded from website history and the shared result cache.

**Deployment note:** Protected CLI lookups require a MongoDB replica set, sharded cluster or transaction-capable managed deployment; standalone MongoDB fails closed before lookup. Deploy the website update before upgrading the CLI. Versions through 1.2.5 can use only the remaining free allowance against the upgraded site; upgrade the CLI for approved wallet use. If a lookup outcome is unknown, do not manually delete its lock or repeat a changed target without reconciling the possible charge. Receipts may become unrecoverable after encryption-secret rotation or expiry; contact the site operator.
