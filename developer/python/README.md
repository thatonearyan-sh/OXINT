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

`oxint account` displays your own plan, time-pass status and expiry, account wallet, UTC daily allowance, account limits and enabled modules. `oxint account --json` returns the same allowlisted fields as JSON; treat that output as private. `oxint status` remains the short allowance summary. API-key limits and billing modes vary; some keys share the account wallet. The full account view requires the updated OXINT server; `status` remains compatible with older servers.

Run `oxint --help` for the complete account-CLI guide, product overview and API boundaries, or `oxint help search` / `oxint search --help` for command-specific examples. Account CLI searches use the daily allowance only (one query, at most 100 results); they do not fall back to your wallet. Batch searches, local analyzers, enrichment and exports are available through the website or API where supported, not as account-CLI subcommands. API calls may be billable, including cached results; check the live API documentation before use. Query arguments and result files may contain personal data.

Run `oxint` with no arguments in an interactive terminal to show the guide and check the public package registry for a newer release. If one exists, choose `y` to update or `n` to skip (the default). No login or credentials are sent for the version check. Non-interactive use and `oxint --help` do not check or prompt; `OXINT_NO_UPDATE_CHECK=1` disables the check. The update uses your configured package manager/index, which may differ from the public registry. Versions older than this feature must be upgraded once using their existing Python or npm installer.
