# OXINT developer toolkit

Created by [@thatonearyan](https://t.me/thatonearyan).

This toolkit talks to the real OXINT API v1. **Search, tools and enrichment can incur charges.** Do not use real personal information as test data without appropriate permission. Set your key as `OXINT_API_KEY` in your environment; do not commit it or paste it into scripts. Set `OXINT_API_BASE_URL` for SDK calls and `OXINT_SITE_URL` for the CLI if your deployment uses another address.

## Node.js SDK and CLI

Requires Node 18+. Install with `npm install @thatonearyan/oxint`, or use `npm install -g @thatonearyan/oxint` for the CLI. You can also install from `node/` locally. `oxint login` opens the website; paste your account passcode to sign in. Use `oxint status`, `oxint search "your query"`, `oxint get-key`, `oxint logout` and `oxint --help`. An available secure OS credential store is required. Search uses the shared free account allowance and never falls back silently to paid credits. Account CLI commands require the upgraded OXINT server.

```js
import { Oxint } from '@thatonearyan/oxint';
const client = new Oxint({ apiKey: process.env.OXINT_API_KEY });
console.log(await client.account());
console.log(await client.enrich({ type: 'ssl', value: 'example.org' }));
```

## Python SDK

Requires Python 3.9+. Install the current PyPI SDK with `python -m pip install oxint`. The bundled 1.1 source adds the account CLI described above and can be installed with `python -m pip install ./python`.

```python
import os
from oxint import Oxint
client = Oxint(os.environ['OXINT_API_KEY'])
print(client.account())
print(client.tools({'action': 'address', 'country': 'IN', 'state': 'Jharkhand', 'count': 1}))
print(client.enrich({'type': 'ssl', 'value': 'example.org'}))
```

## PHP SDK

Requires PHP 8+, cURL and JSON. Use Composer's local path repository or include `php/src/OxintException.php` and `php/src/Client.php` in your project. Package publication is separate.

```php
<?php
require 'php/src/OxintException.php';
require 'php/src/Client.php';
$client = new \Oxint\Client(getenv('OXINT_API_KEY'));
print_r($client->account());
print_r($client->enrich(['type' => 'ssl', 'value' => 'example.org']));
```

Each client implements `account`, `health`, `usage`, `estimate`, `search`, `enrich`, and `tools`. For POST endpoints pass the documented API JSON object. Search, enrich and tools accept an optional idempotency key; reuse one only for retries of the same operation and payload. The clients do not automatically retry billable operations.

## Postman

Import `postman/OXINT.postman_collection.json`. Set `baseUrl` and `apiKey` as collection variables; use a Postman secret variable for your key and do not share or export the value. The examples use live requests. Select the endpoint you want and press Send; the collection does not send requests on import.

## Pricing and limits

At the standard 1× rate, `/enrich` is $0.005 per successful unique item (including cache hits), and `/tools` is $0.002 per request, up to 20 synthetic addresses. Key-specific multipliers apply; unlimited keys are subject to their own access and limits. Failed enrich items are not charged. Full batch reservations can be needed before execution. See the API documentation for billing, idempotency and rate limits. Dataset-derived addresses are synthetic fixtures, not verified delivery addresses.

## Attribution

Successful Python, Node.js and PHP SDK responses include a separate top-level `oxintAttribution` field containing `https://t.me/thatonearyan`. The Node CLI prints this field too. Existing fields are not modified; if the server already supplies `oxintAttribution`, its value is preserved. This field is added by the SDKs, not by the API or Postman.
