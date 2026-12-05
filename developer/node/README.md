# OXINT for Node.js

OXINT API v1 client and account CLI for Node.js 18+. Created by [@thatonearyan](https://t.me/thatonearyan).

Install with `npm install @thatonearyan/oxint`, or install globally with `npm install -g @thatonearyan/oxint`.

The CLI uses an account passcode, not an API key. Run `oxint login`, then `oxint status`, `oxint search "your query"`, `oxint get-key` or `oxint logout`. Run `oxint --help` for help. Login requires a secure system credential store. CLI lookup uses the shared free allowance first, then the account wallet only after one-time approval. The account CLI requires a server supporting the upgraded CLI routes.

For programmatic API access, obtain an API key from [OXINT API access](https://oxint.vercel.app/api-access). Live API requests can incur charges.

```js
import { Oxint } from '@thatonearyan/oxint';
const client = new Oxint({ apiKey: process.env.OXINT_API_KEY });
console.log(await client.account());
```

SDK methods include account, health, usage, estimate, search, enrich and tools. Billable methods support optional idempotency keys. Successful SDK responses include a separate `oxintAttribution` field; existing response fields are preserved. `OXINT_API_BASE_URL` selects the SDK API base and `OXINT_SITE_URL` selects the CLI site origin. Use HTTPS except for localhost testing.

The login prompt displays the passcode as you paste it; keep your screen and terminal recordings private. Typing it at the prompt does not put it in shell command history.

Update a globally installed CLI with `oxint update` and check its version with `oxint --version`. For an older CLI that doesn't have `update` yet, use your original installer to upgrade once.

`oxint account` displays your own plan, time-pass status and expiry, account wallet, UTC allowance, account limits and enabled modules; `oxint account --json` returns private, allowlisted details as JSON. Full details require the updated site. `oxint status` remains the short summary. API-key billing modes vary; some keys share the account wallet. Run `oxint --help` for the full guide or `oxint help search` for command-specific examples. CLI lookups use the daily free allowance first, then the USD wallet after one-time account approval shared across devices. `oxint wallet-off` revokes approval. Tools and encrypted local History are available in the workspace. API requests can be billable, including cached results.

Run `oxint` with no arguments in an interactive terminal to show the workspace; after signing in, it checks the public package registry for a newer release. If one exists, choose `y` to update or `n` to skip (the default). No login or credentials are sent for the version check. Non-interactive use and `oxint --help` do not check or prompt; `OXINT_NO_UPDATE_CHECK=1` disables the check. The update uses your configured package manager/index, which may differ from the public registry. Versions older than this feature must be upgraded once using their existing Python or npm installer.

Run `oxint` in a terminal for the interactive workspace. Search returns full JSON by default; `--hrs` displays a truncated preview with best-effort field redaction. `--output results.json` saves full JSON to a new file with restrictive permissions where supported without overwriting, and `--interactive` prompts for a query. `--limit 1..100` requires an updated server and is capped by the account. `oxint doctor` runs non-billable diagnostics. `--no-color` or `NO_COLOR` disables colors, terminal hyperlinks and animation; `OXINT_NO_ANIMATION=1` disables just the animation. Daily free usage is the shared free/included allowance; an active time pass may set its own daily fair-use allowance. After free usage is exhausted, approved CLI lookups automatically use the USD wallet.

In a supported terminal (at least 69 columns × 23 rows), the full-screen workspace uses number keys or ↑/↓ to select an item, then Enter to open it. Press 0, q, Ctrl+C or Ctrl+D to exit. An unselected Enter does nothing. Search, account and other actions open in the framed workspace; scroll results with ↑/↓ and press Enter or q to return. Lookup sends one request per distinct nonempty line, in order, and stops after a failure. Its output preference can be changed in Settings. Smaller terminals, `NO_COLOR`, and unsupported terminals use a compact line menu.

The API workspace is also available through `oxint api login`, `api status`, `api health`, `api usage`, `api estimate "query"`, and `api logout`. It stores the API key in the OS credential store. Login verifies the key via a read-only request; logout removes it locally, not on the server. Estimate is free and is not a paid search or a guarantee of final cost. API-key billing and permissions vary. Set `OXINT_API_BASE_URL` for this workspace.

CLI lookup history is encrypted on this device with a key in the OS credential store; losing that key makes it unreadable. New CLI lookups are excluded from website history and the shared search cache, but the service and its upstream provider receive the lookup. Billing and security records may still be retained. Both the CLI and site must support these features.

### Workspace and safe recovery

The signed-out workspace shows Sign in. Once signed in, Settings contains account, usage, diagnostics and the default display format. In the full-screen Lookup editor, Enter submits; Ctrl-J adds a line, and Shift-Enter works in terminals that send a supported key sequence. Multiple distinct lines are processed as individual lookups in order, up to the account batch limit and 25 targets. Remaining free units are used before wallet funds; processing stops after a failure. JSON remains the default for direct command-line searches regardless of the workspace preference.

Address generation uses the deployed site's actual supported country, state and city catalog. Type in the filter to narrow the selectable list; Any remains available. The default quantity is three. Addresses are synthetic testing fixtures, not verified delivery addresses.

The upgraded CLI requires the upgraded site. Its protected lookup route uses a per-account/query operation lock and a short-lived encrypted server receipt so the same pending lookup can be recovered without another charge. Receipts are deleted when acknowledged or expire after 24 hours; an unresolved lock can remain after an uncertain failure or receipt expiry and may require support. A changed target is a different lookup. The legacy CLI lookup route remains free-only; update both CLI and site to use wallet-backed lookups. History remains encrypted locally and CLI lookups are excluded from website history and the shared result cache.

**Deployment note:** Protected CLI lookups require a MongoDB replica set, sharded cluster or transaction-capable managed deployment; standalone MongoDB fails closed before lookup. Deploy the website update before upgrading the CLI. Versions through 1.2.5 can use only the remaining free allowance against the upgraded site; upgrade the CLI for approved wallet use. If a lookup outcome is unknown, do not manually delete its lock or repeat a changed target without reconciling the possible charge. Receipts may become unrecoverable after encryption-secret rotation or expiry; contact the site operator.

Generated phone values are masked and cannot be dialed. Indian postal-area and PIN pairs use attributed GeoNames data where available; missing information remains blank rather than being invented.
