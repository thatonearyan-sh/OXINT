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
