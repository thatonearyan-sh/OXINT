# OXINT for Node.js

OXINT API v1 client and account CLI for Node.js 18+. Created by [@thatonearyan](https://t.me/thatonearyan).

Install with `npm install @thatonearyan/oxint`, or install globally with `npm install -g @thatonearyan/oxint`.

The CLI uses an account passcode, not an API key. Run `oxint login`, then `oxint status`, `oxint search "your query"`, `oxint get-key` or `oxint logout`. Run `oxint --help` for help. Login requires a secure system credential store. CLI search uses the account's shared free allowance and will not silently charge paid credits. The account CLI requires a server supporting the upgraded CLI routes.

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

Run `oxint` with no arguments in an interactive terminal to show the menu and check the public package registry for a newer release. If one exists, choose `y` to update or `n` to skip (the default). No login or credentials are sent for the version check. Non-interactive use and `oxint --help` do not check or prompt; `OXINT_NO_UPDATE_CHECK=1` disables the check. The update uses your configured package manager/index, which may differ from the public registry. Versions older than this feature must be upgraded once using their existing Python or npm installer.

Run `oxint` in a terminal for the interactive workspace. Search returns full JSON by default; `--hrs` displays a truncated preview with best-effort field redaction. `--output results.json` saves full JSON to a new file with restrictive permissions where supported without overwriting, and `--interactive` prompts for a query. `--limit 1..100` requires an updated server and is capped by the account. `oxint doctor` runs non-billable diagnostics. `--no-color` or `NO_COLOR` disables colors, terminal hyperlinks and animation; `OXINT_NO_ANIMATION=1` disables just the animation. Daily free usage is the shared free/included allowance; an active time pass may set its own daily fair-use allowance. After free usage is exhausted, approved CLI lookups automatically use the USD wallet.

In a supported terminal (at least 69 columns × 21 rows), the full-screen workspace uses number keys or ↑/↓ to select an item, then Enter to open it. Press 0, q, Ctrl+C or Ctrl+D to exit. An unselected Enter does nothing. Search, account and other actions open in the framed workspace; scroll results with ↑/↓ and press Enter or q to return. Search sends one request after selecting a format. Smaller terminals, `NO_COLOR`, and unsupported terminals use a compact line menu.

The API workspace is also available through `oxint api login`, `api status`, `api health`, `api usage`, `api estimate "query"`, and `api logout`. It stores the API key in the OS credential store. Login verifies the key via a read-only request; logout removes it locally, not on the server. Estimate is free and is not a paid search or a guarantee of final cost. API-key billing and permissions vary. Set `OXINT_API_BASE_URL` for this workspace.

CLI lookup history is encrypted on this device with a key in the OS credential store; losing that key makes it unreadable. New CLI lookups are excluded from website history and the shared search cache, but the service and its upstream provider receive the lookup. Billing and security records may still be retained. Both the CLI and site must support these features.
