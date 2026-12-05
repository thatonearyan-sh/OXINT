export class OxintError extends Error {
  constructor(message, status = null, code = null, requestId = null) { super(message); this.name = "OxintError"; Object.assign(this, { status, code, requestId }); }
}
export class Oxint {
  constructor({ apiKey, baseUrl = process.env.OXINT_API_BASE_URL || "https://oxint.vercel.app/api/v1", timeoutMs = 65000 }) {
    if (!apiKey || typeof apiKey !== "string") throw new Error("An API key is required");
    const url = new URL(baseUrl);
    if (url.username || url.password || url.search || url.hash || !(url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) throw new Error("Use an HTTPS API base URL (HTTP is allowed for local tests)");
    this._apiKey = apiKey; this.baseUrl = baseUrl.replace(/\/+$/, ""); this.timeoutMs = timeoutMs;
  }
  async request(endpoint, { body, params, idempotencyKey } = {}) {
    const url = this.baseUrl + "/" + endpoint + (params ? "?" + new URLSearchParams(params).toString() : "");
    let res;
    try { res = await fetch(url, { method: body === undefined ? "GET" : "POST", redirect: "error", signal: AbortSignal.timeout(this.timeoutMs),
      headers: { Authorization: "Bearer " + this._apiKey, Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); }
    catch { throw new OxintError("Could not reach OXINT"); }
    let data; try { data = await res.json(); } catch { throw new OxintError("Could not read an OXINT response", res.status); }
    if (!res.ok) throw new OxintError(data.error || "OXINT request failed", res.status, data.code, data.requestId);
    if (data && typeof data === "object" && !Array.isArray(data) && !("oxintAttribution" in data)) data.oxintAttribution = "https://t.me/thatonearyan";
    return data;
  }
  account() { return this.request("account"); }
  health() { return this.request("health"); }
  usage({ limit = 25, cursor } = {}) { return this.request("usage", { params: { limit: String(limit), ...(cursor ? { cursor } : {}) } }); }
  estimate(payload) { return this.request("estimate", { body: payload }); }
  search(payload, idempotencyKey) { return this.request("search", { body: payload, idempotencyKey }); }
  enrich(payload, idempotencyKey) { return this.request("enrich", { body: payload, idempotencyKey }); }
  tools(payload, idempotencyKey) { return this.request("tools", { body: payload, idempotencyKey }); }
}
