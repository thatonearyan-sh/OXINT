import { after, NextRequest, NextResponse } from "next/server";
import { resolveSessionFromRequest } from "@/lib/access-control";
import {
  deleteApiKeyRecord,
  listApiKeysForOwner,
  mintApiKey,
  updateApiKeyRecord,
} from "@/lib/api-keys";
import { ApiError, invalid, jsonObject, publicFailure } from "@/lib/api-http";
import { parsePolicy } from "@/lib/api-policy";
import { webhookTarget } from "@/lib/api-webhooks";
import { sendApiKeyAlertEmail } from "@/lib/email";
import { ALL_OFFER_IDS, API_RATE_LIMIT_WINDOWS, METERED_API_KEY_FEE_USD, sanitizeOffers, type OfferId } from "@/lib/offers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handleGET(req: NextRequest) {
  const ctx = await resolveSessionFromRequest(req);
  if (!ctx.authenticated) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const allRequested = req.nextUrl.searchParams.get("all") === "1" && ctx.role === "root";
  const ownerId = allRequested ? undefined : ctx.keyId || (ctx.role === "root" ? "root" : "global");
  const keys = await listApiKeysForOwner(ownerId);

  return NextResponse.json(
    {
      ok: true,
      feeUsd: METERED_API_KEY_FEE_USD,
      freeApiKeySlots: ctx.freeApiKeySlots ?? 0,
      rateLimits: API_RATE_LIMIT_WINDOWS,
      keys,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

async function handlePOST(req: NextRequest) {
  const ctx = await resolveSessionFromRequest(req);
  if (!ctx.authenticated) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let body: {
    name?: string;
    allowedOffers?: unknown;
    keyType?: "metered" | "unlimited";
    targetOwnerKeyId?: string;
    durationDays?: number;
  };
  try {
    body = await jsonObject(req);
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON." }, { status: 400 });
  }

  const requestedOffers: OfferId[] = sanitizeOffers(body.allowedOffers);
  if (requestedOffers.length === 0) {
    return NextResponse.json({ ok: false, error: "Select at least one service checkbox." }, { status: 400 });
  }

  // Only root Vault can mint complimentary Unlimited API keys directly without checkout
  const isRoot = ctx.role === "root";
  const wantsUnlimited = body.keyType === "unlimited" && isRoot;

  let allowedOffers = requestedOffers;
  if (ctx.role === "key") {
    const accountSet = new Set(ctx.allowedOffers);
    allowedOffers = requestedOffers.filter((id) => accountSet.has(id));
    if (allowedOffers.length === 0) {
      return NextResponse.json(
        { ok: false, error: "Selected services are not unlocked on your account plan yet." },
        { status: 403 }
      );
    }
  }

  const ownerKeyId = isRoot && body.targetOwnerKeyId ? body.targetOwnerKeyId : ctx.keyId || (isRoot ? "root" : "global");
  const clientId = ctx.clientId || (isRoot ? "ROOT" : "GLOBAL");

  try {
    const expiresAt =
      wantsUnlimited && typeof body.durationDays === "number" && body.durationDays > 0
        ? new Date(Date.now() + body.durationDays * 86_400_000)
        : null;

    const result = await mintApiKey({
      ownerKeyId,
      clientId,
      name: typeof body.name === "string" && body.name.trim() ? body.name : "OXINT API Key",
      keyType: wantsUnlimited ? "unlimited" : "metered",
      allowedOffers: allowedOffers.length > 0 ? allowedOffers : [...ALL_OFFER_IDS],
      expiresAt,
      chargeAccountFee: ctx.role === "key",
    });

    if (ctx.email) {
      after(() =>
        sendApiKeyAlertEmail({
          to: ctx.email!,
          clientId,
          keyName: result.apiKey.name,
          keyPreview: result.apiKey.keyPreview,
          keyType: result.apiKey.keyType,
          scopes: result.apiKey.allowedOffers,
          action: "created",
        })
      );
    }

    return NextResponse.json(
      {
        ok: true,
        apiKey: result.apiKey,
        secret: result.secret,
        feePaidUsd: result.feePaidUsd,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not mint API key.";
    const status = /costs \$1\.00/i.test(message) ? 402 : 400;
    throw new ApiError(status === 402 ? 402 : 503, status === 402 ? "INSUFFICIENT_CREDITS" : "KEY_CREATION_FAILED", status === 402 ? "Add funds to cover the API key creation fee." : "Could not create API key.");
  }
}

async function handlePATCH(req: NextRequest) {
  const ctx = await resolveSessionFromRequest(req);
  if (!ctx.authenticated) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let body: {
    apiKeyId?: string;
    name?: string;
    active?: boolean;
    allowedOffers?: unknown;
    rotateSecret?: boolean;
    expiresAt?: string | null;
    webhookUrl?: unknown;
    rotateWebhookSecret?: unknown;
  };
  try {
    body = await jsonObject(req);
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON." }, { status: 400 });
  }

  if (typeof body.apiKeyId !== "string" || !body.apiKeyId) {
    return NextResponse.json({ ok: false, error: "apiKeyId required." }, { status: 400 });
  }

  const policy = parsePolicy(body);
  if (body.rotateWebhookSecret !== undefined && typeof body.rotateWebhookSecret !== "boolean") invalid("Invalid secret rotation option.");
  if (body.rotateSecret !== undefined && typeof body.rotateSecret !== "boolean") invalid("Invalid secret rotation option.");
  if (body.expiresAt && !Number.isFinite(Date.parse(body.expiresAt))) invalid("Invalid expiry date.");
  if (body.allowedOffers !== undefined && !Array.isArray(body.allowedOffers)) invalid("Choose a list of services.");
  let nextOffers: OfferId[] | undefined;
  if (Array.isArray(body.allowedOffers)) {
    nextOffers = sanitizeOffers(body.allowedOffers);
    if (ctx.role === "key") {
      const accountSet = new Set(ctx.allowedOffers);
      if (nextOffers.some(id => !accountSet.has(id))) throw new ApiError(403, "FORBIDDEN_ACCOUNT_SCOPE", "Select services unlocked on your account.");
    }
    if (body.allowedOffers.some(id => !nextOffers!.includes(id))) invalid("Unknown service scope.");
    if (nextOffers.length === 0) {
      return NextResponse.json({ ok: false, error: "Select at least one valid unlocked service." }, { status: 400 });
    }
  }

  try {
    const updated = await updateApiKeyRecord({
      apiKeyId: body.apiKeyId,
      policy,
      ...(body.webhookUrl !== undefined ? { webhookUrl: body.webhookUrl === null ? null : (await webhookTarget(body.webhookUrl)).url.href } : {}),
      rotateWebhookSecret: body.rotateWebhookSecret === true,
      ...(ctx.role !== "root" ? { ownerKeyId: ctx.keyId || "global" } : {}),
      ...(typeof body.name === "string" ? { name: body.name } : {}),
      ...(typeof body.active === "boolean" ? { active: body.active } : {}),
      ...(nextOffers ? { allowedOffers: nextOffers } : {}),
      ...(body.rotateSecret ? { rotateSecret: true } : {}),
      ...(ctx.role === "root" && body.expiresAt !== undefined
        ? { expiresAt: body.expiresAt ? new Date(body.expiresAt) : null }
        : {}),
    });

    if (body.rotateSecret && ctx.email && updated?.apiKey) {
      after(() =>
        sendApiKeyAlertEmail({
          to: ctx.email!,
          clientId: updated.apiKey.clientId,
          keyName: updated.apiKey.name,
          keyPreview: updated.apiKey.keyPreview,
          keyType: updated.apiKey.keyType,
          scopes: updated.apiKey.allowedOffers,
          action: "rotated",
        })
      );
    }

    return NextResponse.json({ ok: true, ...updated }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    throw err;
  }
}

async function handleDELETE(req: NextRequest) {
  const ctx = await resolveSessionFromRequest(req);
  if (!ctx.authenticated) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let body: { apiKeyId?: string };
  try {
    body = await jsonObject(req);
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON." }, { status: 400 });
  }

  if (typeof body.apiKeyId !== "string" || !body.apiKeyId) {
    return NextResponse.json({ ok: false, error: "apiKeyId required." }, { status: 400 });
  }

  const deleted = await deleteApiKeyRecord(
    body.apiKeyId,
    ctx.role !== "root" ? ctx.keyId || "global" : undefined
  );
  if (!deleted) {
    return NextResponse.json({ ok: false, error: "API key not found." }, { status: 404 });
  }
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

function privateRoute(handle: (req: NextRequest) => Promise<Response>) {
  return async (req: NextRequest) => {
    try {
      const response = await handle(req);
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    } catch (err) {
      const failure = publicFailure(err);
      return Response.json(failure.body, { status: failure.status, headers: { "Cache-Control": "private, no-store" } });
    }
  };
}

export const GET = privateRoute(handleGET);
export const POST = privateRoute(handlePOST);
export const PATCH = privateRoute(handlePATCH);
export const DELETE = privateRoute(handleDELETE);
