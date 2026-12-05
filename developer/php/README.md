# OXINT PHP SDK

A PHP 8+ OXINT API client, created by [@thatonearyan](https://t.me/thatonearyan). API keys are separate from account passcodes; get one on the [OXINT API page](https://oxint.vercel.app/api-access). Requests use the live API and can incur charges.

Use `Oxint\Client` with your API key. The SDK supports account, health, usage, estimate, search, enrich and tools. Successful SDK responses have an `oxintAttribution` field unless the API already supplies one. Set `OXINT_API_BASE_URL` to use a different API deployment. Use HTTPS except for local testing.
