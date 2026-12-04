import { deploymentApi, dedicatedApi, siteApi } from "./api-locations.ts";
import { endpoints, retryContract, type ApiEndpoint } from "./api-catalog.ts";
import { exposedHeaders, rateHeaders } from "./api-http.ts";
import { ALL_OFFER_IDS } from "./offers.ts";

type Schema = Record<string, unknown>;
const str = { type: "string" }, num = { type: "number" }, int = { type: "integer" }, bool = { type: "boolean" };
const nullable = (type: string) => ({ type: [type, "null"] });
const ref = (name: string) => ({ $ref: "#/components/schemas/" + name });
const array = (items: Schema, extra = {}) => ({ type: "array", items, ...extra });
const object = (properties: Record<string, Schema>, required = Object.keys(properties)) => ({ type: "object", properties, required });
const values = (max: number) => ({ oneOf: [{ type: "string", minLength: 1, maxLength: 2048 }, array({ type: "string", minLength: 1, maxLength: 2048 }, { minItems: 1, maxItems: max })] });
const id = { type: "string", pattern: "^req_[0-9a-f]{12}$" };
const ok = (properties: Record<string, Schema>) => object({ ok: { const: true }, requestId: id, ...properties });
const scopes = array({ enum: ALL_OFFER_IDS });
const item = object({ type: { enum: ["ip","domain","ssl","ifsc","pincode"] }, value: str });
const address = object({ action: { const: "address" }, country: { enum: ["IN","US","UK","DE","CA","AU","AE"], default: "IN" }, state: str, city: str, count: { type: "integer", minimum: 1, maximum: 20, default: 3 } }, ["action"]);
const windows = object({ perSecond: { const: 3 }, perMinute: { const: 120 }, perHour: { const: 600 }, perDay: { const: 4500 } });
const generic = { type: "object" };
const result = object({ query: str, effectiveQuery: str, totalDatabases: int, totalResults: int, billedCostUsd: num, searchTimeSec: num, cached: bool, empty: bool,
  databases: array(object({ database: str, infoLeak: str, count: int, records: array({ type: "object", additionalProperties: str }) })) });
const billing = ref("Billing");
const success: Record<ApiEndpoint, Schema> = {
  account: ok({ status: str, statusReason: nullable("string"), apiKey: ref("ApiKey"), account: object({ billingMode: { enum: ["prepaid","unlimited","account_wallet"] }, creditsUsd: nullable("number"), approxSearchesLeft: nullable("integer"), monthlySpendRemainingUsd: nullable("number"), lifetimeSpendRemainingUsd: nullable("number"), totalRequestsRemaining: nullable("integer"), active: bool }), rateLimits: windows }),
  estimate: ok({ count: int, estimatedCostUsd: num, retailCostUsd: num, wouldSucceedWithBalance: bool, requiredOffers: scopes, missingKeyScopes: scopes, missingOwnerScopes: scopes, queryBreakdown: array(object({ query: str, estimatedCostUsd: num, retailCostUsd: num })) }),
  tools: { ...ok({ action: { enum: ["pan","gstin","upi","rc","phone","address"] }, results: array(generic), billing }), properties: { ...ok({ action: str, results: array(generic), billing }).properties, count: int } },
  enrich: { oneOf: [ok({ kind: item.properties.type, value: str, cached: bool, result: generic, billing }),
    ok({ count: int, results: array(object({ ...item.properties, ok: bool, cached: bool, result: nullable("object"), error: str, code: str }, ["type","value","ok","cached","result"])), billing })] },
  search: ok({ count: int, results: array(result), totalTimeSec: num, totalCostUsd: num, cacheHits: int, keyMode: { const: "personal" }, billing, rateLimit: object({ remainingSecond: int, remainingMinute: int, remainingHour: int, remainingDay: int }) }),
  health: ok({ service: str, status: { const: "operational" }, keyStatus: str, billingMode: { enum: ["prepaid","unlimited","account_wallet"] }, creditsUsd: nullable("number"), latencyMs: int, expiresInSeconds: nullable("integer"), remaining: object({ second: int, minute: int, hour: int, day: int }) }),
  usage: ok({ since: str, until: str, nextCursor: nullable("string"), records: array(ref("Usage")), stats: object({ totalCalls: int, totalBilledUsd: num, avgSpendPerCall: num, cacheHitRate: num, topActions: array(object({ endpoint: str, action: str, calls: int })) }) }),
  "openapi.json": object({ openapi: { const: "3.1.0" }, info: generic, paths: generic, components: generic, "x-requestId": id }),
};
const schemas = {
  Error: object({ ok: { const: false }, requestId: id, code: str, error: str }),
  ApiKey: object({ name: str, keyPreview: str, keyType: { enum: ["metered","unlimited"] }, billingMode: { enum: ["prepaid","unlimited","account_wallet"] }, status: str, statusReason: nullable("string"), active: bool, allowedOffers: scopes,
    startsAt: nullable("string"), expiresAt: nullable("string"), slidingDurationDays: nullable("integer"), firstUsedAt: nullable("string"),
    maxQueryLimit: int, maxBatchSize: int, allowCacheBypass: bool, sandboxMode: bool,
    allowedIps: array(str), allowedOrigins: array(str), monthlySpendLimitUsd: nullable("number"), monthlySpentUsd: num, lifetimeSpendLimitUsd: nullable("number"),
    dailyRequestLimit: nullable("integer"), maxTotalRequests: nullable("integer"), webhookConfigured: bool,
    totalRequests: int, totalSpentUsd: num, lastUsedAt: nullable("string"), createdAt: str }),
  Billing: object({ keyType: { enum: ["metered","unlimited"] }, chargedUsd: num, remainingBalanceUsd: nullable("number") }),
  SearchInput: object({ query: values(25), limit: { type: "number", description: "Rounded and clamped to 100–10000.", default: 100 }, mode: { enum: ["smart","exact","raw"] }, lang: str, bypassCache: bool }, ["query"]),
  ToolInput: { oneOf: [...["pan","gstin","upi","rc","phone"].map(action => object({ action: { const: action }, [action]: values(50) })), address] },
  EnrichInput: { oneOf: [object({ ...item.properties, bypassCache: bool }, ["type","value"]), object({ items: array(item, { minItems: 1, maxItems: 10 }), bypassCache: bool }, ["items"])] },
  Usage: object({ requestId: id, endpoint: str, action: str, status: int, durationMs: int, itemCount: int, totalResults: int, cacheHits: int, billedCostUsd: num, queryDisplay: str, createdAt: str, replayed: bool }),
};
const json = (schema: Schema) => ({ "application/json": { schema } });
const headers = Object.fromEntries(exposedHeaders.map(h => [h, { schema: h === "X-Request-Id" ? id : rateHeaders.includes(h) || h === "Retry-After" ? int : str }]));
const errors = { "400": "Invalid JSON, target, policy or request shape.", "401": "Missing, inactive or expired key.", "402": "INSUFFICIENT_CREDITS or MONTHLY_SPEND_LIMIT.", "403": "Key policy, key scope, owner scope or account status denied access.", "409": "Idempotency conflict or operation in progress.", "429": "Rate Guard window exceeded. Read Retry-After.", "500": "Request could not be completed.", "502": "Lookup failed.", "503": "Temporarily unavailable or interrupted operation.", "504": "Lookup timed out." };
function operation(endpoint: ApiEndpoint) {
  const info = endpoints[endpoint];
  const billable = ["search","enrich","tools"].includes(endpoint);
  const input = endpoint === "tools" ? "ToolInput" : endpoint === "enrich" ? "EnrichInput" : "SearchInput";
  const responses = Object.fromEntries(Object.entries(errors).filter(([status]) => billable || !["402","409","429","502","504"].includes(status)).map(([status, description]) => [status, { description, headers, content: json(ref("Error")) }]));
  if (endpoint === "enrich") responses["404"] = { description: "Target not found.", headers, content: json(ref("Error")) };
  const parameters = billable ? [{ in: "header", name: "Idempotency-Key", schema: { type: "string", pattern: "^[A-Za-z0-9._:-]{1,128}$" } }] :
    endpoint === "usage" ? [{ in: "query", name: "limit", schema: { type: "integer", minimum: 1, maximum: 100, default: 25 } }, { in: "query", name: "cursor", schema: str }] : [];
  return { [info.method.toLowerCase()]: { operationId: endpoint.replace(".", "_"), summary: info.summary, description: info.description,
    ...(endpoint === "openapi.json" ? { security: [] } : {}), parameters,
    ...(info.method === "POST" ? { requestBody: { required: true, content: json(ref(input)) } } : {}),
    responses: { "200": { description: "Success", headers, content: json(success[endpoint]) }, ...responses } },
    options: { security: [], responses: { "204": { description: "Unauthenticated CORS preflight with no charge or bucket increment.", headers: { "X-Request-Id": headers["X-Request-Id"] } } } } };
}

export const openapi = {
  openapi: "3.1.0",
  info: { title: "OXINT Developer API", version: "1.0.0", description: retryContract + " Browser clients may use any origin without cookies. Restricted keys require an allowed Origin, or Referer when Origin is absent. Rate windows are 3/second, 120/minute, 600/hour and 4500/day. All JSON business responses include requestId." },
  servers: [{ url: deploymentApi, description: "Active Vercel deployment fallback" }, { url: dedicatedApi }, { url: siteApi }],
  security: [{ bearer: [] }, { apiKey: [] }],
  paths: Object.fromEntries((Object.keys(endpoints) as ApiEndpoint[]).map(key => ["/" + key, operation(key)])),
  components: { securitySchemes: { bearer: { type: "http", scheme: "bearer" }, apiKey: { type: "apiKey", in: "header", name: "x-api-key" } }, schemas },
};
