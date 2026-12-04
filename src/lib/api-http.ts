export class ApiError extends Error {
  status: number;
  code: string;
  fields: Record<string, unknown>;
  headers: Record<string, string>;

  constructor(status: number, code: string, message: string, fields = {}, headers = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.headers = headers;
  }
}

export function invalid(message: string): never {
  throw new ApiError(400, "BAD_REQUEST", message);
}

export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("Provide a JSON object.");
  return value as Record<string, unknown>;
}

export async function jsonObject(req: Request) {
  let body: unknown;
  try { body = await req.json(); } catch { throw new ApiError(400, "BAD_JSON", "Invalid JSON body."); }
  return object(body);
}

export const requestId = () => "req_" + Array.from(crypto.getRandomValues(new Uint8Array(6)), n => n.toString(16).padStart(2, "0")).join("");
export const windowNames = ["Second", "Minute", "Hour", "Day"] as const;
export const rateHeaders = windowNames.flatMap(w => ["X-RateLimit-Limit-" + w, "X-RateLimit-Remaining-" + w]);
export const exposedHeaders = ["X-Request-Id", ...rateHeaders, "Retry-After", "X-Idempotent-Replay", "Server-Timing"];

export function apiResponse(id: string, data: object | null, status = 200, extra: HeadersInit = {}) {
  const headers = new Headers(extra);
  headers.set("X-Request-Id", id);
  headers.set("Cache-Control", "private, no-store");
  headers.set("Vary", "Origin");
  // API keys are explicit bearer credentials. Cookies are never accepted here.
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Access-Control-Expose-Headers", exposedHeaders.join(", "));
  return data === null ? new Response(null, { status, headers }) : Response.json({ ...data, requestId: id }, { status, headers });
}

export function preflight(method: "GET" | "POST") {
  return () => apiResponse(requestId(), null, 204, {
    "Access-Control-Allow-Methods": method + ", OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, X-Api-Key, Content-Type, Idempotency-Key",
    "Access-Control-Max-Age": "600",
  });
}

export function publicFailure(err: unknown) {
  const failure = err instanceof ApiError ? err : new ApiError(500, "INTERNAL_ERROR", "OXINT API could not complete the request.");
  return { status: failure.status, body: { ok: false, code: failure.code, error: failure.message, ...failure.fields }, headers: failure.headers };
}
