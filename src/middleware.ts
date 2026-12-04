import { NextRequest, NextResponse } from "next/server";

import { endpoints, type ApiEndpoint } from "./lib/api-catalog";
import { apiResponse, requestId } from "./lib/api-http";

export function middleware(req: NextRequest) {
  const host = (req.headers.get("host") || "").toLowerCase().split(":")[0];
  const { pathname, search, searchParams } = req.nextUrl;

  const v1 = pathname.match(/^\/api\/v1(?:\/(.*))?$/) ?? (host === "api.oxint.in" ? pathname.match(/^\/v1(?:\/(.*))?$/) : null);
  if (v1) {
    const key = v1[1] as ApiEndpoint;
    if (!Object.hasOwn(endpoints, key)) return apiResponse(requestId(), { ok: false, code: "NOT_FOUND", error: "Unknown OXINT API endpoint." }, 404);
    const method = endpoints[key].method;
    if (req.method !== method && req.method !== "OPTIONS") {
      return apiResponse(requestId(), { ok: false, code: "METHOD_NOT_ALLOWED", error: "Unsupported request method." }, 405, { Allow: method + ", OPTIONS" });
    }
  }

  // Canonicalize www.oxint.in -> https://oxint.in
  if (host === "www.oxint.in") {
    return NextResponse.redirect(new URL(`https://oxint.in${pathname}${search}`), 301);
  }

  // Dedicated Developer REST API subdomain: api.oxint.in/v1/* -> /api/v1/*
  if (host === "api.oxint.in") {
    if (pathname === "/") {
      const res = NextResponse.json({
        ok: true,
        service: "OXINT Developer REST API v1",
        docs: "https://docs.oxint.in",
        dashboard: "https://oxint.in/api-access",
        openapi: "https://api.oxint.in/v1/openapi.json",
        fallback: "https://oxint.vercel.app/api/v1",
        endpoints: Object.fromEntries(Object.entries(endpoints).map(([path, entry]) => [path, entry.method + " https://api.oxint.in/v1/" + path])),
        support: "support@oxint.in",
      });
      res.headers.set("X-Robots-Tag", "noindex, nofollow");
      return res;
    }

    if (pathname.startsWith("/v1/")) {
      const targetUrl = new URL(`/api${pathname}${search}`, req.url);
      const res = NextResponse.rewrite(targetUrl);
      res.headers.set("X-Robots-Tag", "noindex, nofollow");
      return res;
    }

    const res = NextResponse.next();
    res.headers.set("X-Robots-Tag", "noindex, nofollow");
    return res;
  }

  // Dedicated Documentation subdomain: docs.oxint.in -> /api-docs
  if (host === "docs.oxint.in" && !pathname.startsWith("/api")) {
    const rewritePath = pathname === "/" ? "/api-docs" : `/api-docs${pathname === "/api-docs" ? "" : pathname}`;
    return NextResponse.rewrite(new URL(`${rewritePath}${search}`, req.url));
  }

  // Dedicated Status subdomain: status.oxint.in -> /status
  if (host === "status.oxint.in" && !pathname.startsWith("/api")) {
    return NextResponse.rewrite(new URL(`/status${search}`, req.url));
  }

  // Prevent search engines from indexing internal API endpoints or private dynamic order claim URLs
  // and prevent browser bfcache from caching auth-sensitive dynamic workspace pages across login/logout
  const res = NextResponse.next();
  if (
    pathname.startsWith("/api/") ||
    (pathname === "/checkout" && (searchParams.has("orderId") || searchParams.has("claimToken")))
  ) {
    res.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  if (
    pathname === "/" ||
    pathname.startsWith("/account") ||
    pathname.startsWith("/api-access") ||
    pathname.startsWith("/checkout") ||
    pathname.startsWith("/tools")
  ) {
    res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.headers.set("Pragma", "no-cache");
  }
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|assets/).*)"],
};
