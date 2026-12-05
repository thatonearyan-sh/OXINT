# Account and checkout operations

The free daily allowance resets at 00:00 UTC and defaults to five units (`FREE_DAILY_SEARCHES`). Free signup limits default to three per network in a rolling 24 hours and ten in a rolling 30 days; tune `FREE_SIGNUP_PER_IP_DAY` and `FREE_SIGNUP_PER_IP_30_DAYS` for shared networks. Users who hit the limit can contact support. IP limits cannot guarantee one human per account. When hosting outside Vercel, configure a trusted proxy which overwrites rather than trusts a client-provided forwarding header.

The root access vault shows free signup and activity figures. Optionally set `FREE_USAGE_ALERT_USD` to a positive daily USD threshold to show an in-vault alert for logged upstream costs on requests that consumed free units. This is best-effort monitoring, not an external notification, authoritative provider invoice or hard spend cap: asynchronous activity may be absent, and a mixed paid/free batch may include paid portions. Set provider-level budget alerts or spending controls where available; account suspension is available in the vault.

Checkout purchases and vouchers require an account. An unlimited API entitlement begins when payment is confirmed; the owner claims it once in API Studio. Only the digest of the resulting key is stored. If a one-time response is lost, the account holder can rotate the existing key in API Studio; the original cannot be recovered. MongoDB transactions require a replica set or sharded cluster.

## Existing order cleanup

The old checkout stored recoverable encrypted order credentials. The application no longer returns or creates those fields. The cleanup script removes only `encryptedPasscode` and `encryptedApiSecret` from order documents; it does not remove orders, account passcode digests or API key digests. **No production migration runs automatically.**

Before deployment, verify the correct database and ensure no pending legacy guest orders or other data need manual handling. With `MONGODB_URI` and `MONGODB_DB` set for the intended database, inspect the dry-run count:

```sh
node scripts/clean-legacy-order-secrets.mjs
```

After reviewing the count and taking any appropriate backup, explicitly apply it with that count:

```sh
node scripts/clean-legacy-order-secrets.mjs --apply --expected-count=NUMBER_FROM_DRY_RUN
```

If the count changed, the script refuses to apply. Rerun the dry run and review. The environment variables must identify the intended database; never paste database credentials into source control or issue reports.
