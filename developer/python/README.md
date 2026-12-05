# OXINT Python SDK

A Python client for the OXINT API v1. Requires Python 3.9 or later.

Created by [@thatonearyan](https://t.me/thatonearyan).

```sh
pip install oxint
```

```python
import os
from oxint import Oxint

client = Oxint(os.environ['OXINT_API_KEY'])
print(client.account())
print(client.enrich({'type': 'ssl', 'value': 'example.org'}))
print(client.tools({'action': 'address', 'country': 'IN', 'count': 1}))
```

The default API base is `https://oxint.vercel.app/api/v1`; specify `base_url` if your OXINT deployment uses a different URL. The SSL and expanded address features require an OXINT server version that supports them.

Available methods: `account`, `health`, `usage`, `estimate`, `search`, `enrich`, and `tools`. Billable calls accept an optional idempotency key. The SDK does not automatically retry. Keep your API key secret. Live search, enrichment and tool calls may incur charges; check your key's pricing and limits before sending requests. Synthetic addresses are testing fixtures, not verified delivery addresses.

[OXINT API documentation](https://oxint.vercel.app/api-docs)

Successful SDK responses include `oxintAttribution: "https://t.me/thatonearyan"` as a separate top-level field. Original API fields are not changed; if the API already returns that field, its value is preserved. This attribution is added by the SDK, not the API server.

## Command line

After installation run `oxint login` to open the OXINT sign-in page and paste your account passcode in the terminal. `oxint status` shows your account allowance, `oxint search "your query"` uses a shared free lookup, `oxint get-key` opens API-key plans and `oxint logout` signs out. Use `oxint --help` or `oxint search --help` for help. The CLI requires an available secure operating-system credential store; it does not silently save sessions in plain text. Account login is separate from developer API keys. The account CLI requires an OXINT server version supporting the CLI routes.

For a different deployment, `OXINT_SITE_URL` selects the CLI website origin, and `OXINT_API_BASE_URL` sets the SDK API base URL. Use HTTPS except for local tests.

The login prompt displays the passcode as you paste it; keep your screen and terminal recordings private. Typing it at the prompt does not put it in shell command history.

If login reports a TLS certificate problem, update the package, check your proxy or VPN, and ensure Python trusts your network's CA. Certificate verification stays enabled; do not disable it. `OXINT_SITE_URL` must match the site where the account was created. A running website does not guarantee its CLI routes are up to date.

Update a globally installed CLI with `oxint update` and check its version with `oxint --version`. For an older CLI that doesn't have `update` yet, use your original installer to upgrade once.

## Account details and command guide

`oxint account` displays your own plan, time-pass status and expiry, account wallet, UTC daily free allowance, account limits and enabled modules. `oxint account --json` returns the same allowlisted fields as JSON; treat that output as private. `oxint status` remains the short allowance summary. API-key limits and billing modes vary; some keys share the account wallet. The full account view requires the updated OXINT server; `status` remains compatible with older servers.

Run `oxint --help` for the complete account-CLI guide, product overview and API boundaries, or `oxint help search` / `oxint search --help` for command-specific examples. Account CLI lookups use the daily free allowance first, then the USD wallet after one-time account approval shared across devices. `oxint wallet-off` revokes approval. Lookup displays the charge and balance after success. Tools, multiline lookup and encrypted local History are available in the workspace; exports are available on the website or API. API calls may be billable, including cached results; check the live API documentation before use. Query arguments and result files may contain personal data.

Run `oxint` with no arguments in an interactive terminal to show the workspace; after signing in, it checks the public package registry for a newer release. If one exists, choose `y` to update or `n` to skip (the default). No login or credentials are sent for the version check. Non-interactive use and `oxint --help` do not check or prompt; `OXINT_NO_UPDATE_CHECK=1` disables the check. The update uses your configured package manager/index, which may differ from the public registry. Versions older than this feature must be upgraded once using their existing Python or npm installer.

### Interactive workspace & output

Run `oxint` in a terminal for the interactive workspace. JSON remains the default for `oxint search "query"`; use `--hrs` for a human-readable preview that truncates records and applies best-effort field redaction; review it before sharing. `--output results.json` saves the full JSON to a new file with restrictive permissions where supported without overwriting. `--interactive` prompts for a query. `--limit 1..100` requires a server supporting CLI search options; the server and account can impose a lower limit. `oxint doctor` runs non-billable connectivity and session checks. `--no-color` or `NO_COLOR` disables colors, terminal hyperlinks and animation; `OXINT_NO_ANIMATION=1` disables just the animation. The displayed daily free usage is the shared free/included allowance; an active time pass may set its own daily fair-use allowance. After free usage is exhausted, approved CLI lookups automatically use the USD wallet.

The CLI also offers `oxint api login`, `api status`, `api health`, `api usage`, `api estimate "query"`, and `api logout`. This optional API workspace stores a separate API key in the OS credential store; login verifies it via a read-only request. Logout removes only the local key, not the server key. The estimate is not a paid search and is not a guarantee of final cost. Paid API searches and tools are not exposed through these CLI commands. Set `OXINT_API_BASE_URL` to select the API deployment.

In a supported terminal (at least 69 columns × 23 rows), the full-screen workspace uses number keys or ↑/↓ to select an item, then Enter to open it. Press 0, q, Ctrl+C or Ctrl+D to exit. An unselected Enter does nothing. Search, account and other actions open in the framed workspace; scroll results with ↑/↓ and press Enter or q to return. Lookup sends one request per distinct nonempty line, in order, and stops after a failure. Its output preference can be changed in Settings. Smaller terminals, `NO_COLOR`, and unsupported terminals use a compact line menu.

CLI lookup history is encrypted on this device with a key in the OS credential store; losing that key makes it unreadable. New CLI lookups are excluded from website history and the shared search cache, but the service and its upstream provider receive the lookup. Billing and security records may still be retained. Both the CLI and site must support these features.

### Workspace and safe recovery

The signed-out workspace shows Sign in. Once signed in, Settings contains account, usage, diagnostics and the default display format. In the full-screen Lookup editor, Enter submits; Ctrl-J adds a line, and Shift-Enter works in terminals that send a supported key sequence. Multiple distinct lines are processed as individual lookups in order, up to the account batch limit and 25 targets. Remaining free units are used before wallet funds; processing stops after a failure. JSON remains the default for direct command-line searches regardless of the workspace preference.

Address generation uses the deployed site's actual supported country, state and city catalog. Type in the filter to narrow the selectable list; Any remains available. The default quantity is three. Addresses are synthetic testing fixtures, not verified delivery addresses.

The upgraded CLI requires the upgraded site. Its protected lookup route uses a per-account/query operation lock and a short-lived encrypted server receipt so the same pending lookup can be recovered without another charge. Receipts are deleted when acknowledged or expire after 24 hours; an unresolved lock can remain after an uncertain failure or receipt expiry and may require support. A changed target is a different lookup. The legacy CLI lookup route remains free-only; update both CLI and site to use wallet-backed lookups. History remains encrypted locally and CLI lookups are excluded from website history and the shared result cache.

**Deployment note:** Protected CLI lookups require a MongoDB replica set, sharded cluster or transaction-capable managed deployment; standalone MongoDB fails closed before lookup. Deploy the website update before upgrading the CLI. Versions through 1.2.5 can use only the remaining free allowance against the upgraded site; upgrade the CLI for approved wallet use. If a lookup outcome is unknown, do not manually delete its lock or repeat a changed target without reconciling the possible charge. Receipts may become unrecoverable after encryption-secret rotation or expiry; contact the site operator.

Generated phone values are masked and cannot be dialed. Indian postal-area and PIN pairs use attributed GeoNames data where available; missing information remains blank rather than being invented.
