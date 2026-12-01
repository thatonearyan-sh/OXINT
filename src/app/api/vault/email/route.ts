import { NextRequest, NextResponse } from "next/server";
import { resolveSessionFromRequest, rotateAccessKeyPasscode, type AccessKeyDoc } from "@/lib/access-control";
import { hasResendConfigured, sendResendEmail } from "@/lib/email";
import { getMongoDb } from "@/lib/mongo";
import { CONTACT, getSiteUrl } from "@/lib/seo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const ctx = await resolveSessionFromRequest(req);
  if (!ctx.authenticated || ctx.role !== "root") {
    return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });
  }

  if (!hasResendConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Email delivery service is not configured yet." },
      { status: 503 }
    );
  }

  let body: { keyId?: string; rotatePasscode?: boolean; customNote?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON." }, { status: 400 });
  }

  if (!body.keyId) {
    return NextResponse.json({ ok: false, error: "keyId required." }, { status: 400 });
  }

  const db = await getMongoDb();
  if (!db) {
    return NextResponse.json({ ok: false, error: "Database unavailable." }, { status: 503 });
  }

  const doc = await db.collection<AccessKeyDoc>("access_keys").findOne({ _id: body.keyId });
  if (!doc) {
    return NextResponse.json({ ok: false, error: "Account not found." }, { status: 404 });
  }

  const to = (doc.email || doc.buyerEmail || "").trim();
  if (!to || !to.includes("@")) {
    return NextResponse.json({ ok: false, error: "This client has no valid email on file." }, { status: 400 });
  }

  let rotatedCode: string | null = null;
  if (body.rotatePasscode) {
    const res = await rotateAccessKeyPasscode(doc._id);
    rotatedCode = res.passcode;
  }

  const siteUrl = getSiteUrl();
  const balText = doc.creditsUsd === null ? "Unlimited" : `$${doc.creditsUsd.toFixed(4)} USD`;
  const note = typeof body.customNote === "string" ? body.customNote.trim() : "";

  const outcome = await sendResendEmail({
    to,
    subject: `OXINT Account Summary (${doc.clientId || doc.label})`,
    html: `<div style="font-family:sans-serif;max-width:560px;padding:20px;background:#FFFCF5;border:1px solid #DFD9CC;border-radius:12px;color:#233440;">
      <h2 style="margin:0 0 12px;">OXINT Account Update</h2>
      <p><strong>Client ID:</strong> ${doc.clientId || "—"}<br/>
      <strong>Plan / Pass:</strong> ${doc.planTier || "custom"} (${doc.passType || "none"})<br/>
      <strong>Balance:</strong> ${balText}</p>
      ${rotatedCode ? `<p style="padding:10px;background:#F5F1E8;border-radius:8px;"><strong>New Passcode:</strong> <code>${rotatedCode}</code></p>` : ""}
      ${note ? `<p>${note.replace(/</g, "&lt;")}</p>` : ""}
      <p><a href="${siteUrl}" style="color:#2E443D;font-weight:700;">Open OXINT Workspace →</a></p>
      <p style="font-size:12px;color:#52616B;">Support: ${CONTACT.support} · ${CONTACT.telegramLabel}</p>
    </div>`,
    text: [
      `OXINT Account Update (${doc.clientId || doc.label})`,
      `Plan: ${doc.planTier || "custom"} (${doc.passType || "none"})`,
      `Balance: ${balText}`,
      rotatedCode ? `New Passcode: ${rotatedCode}` : "",
      note,
      `Workspace: ${siteUrl}`,
      `Support: ${CONTACT.support} | ${CONTACT.telegramLabel}`,
    ]
      .filter(Boolean)
      .join("\n"),
  });

  if (!outcome.ok) {
    return NextResponse.json({ ok: false, error: outcome.error || "Email send failed." }, { status: 502 });
  }

  return NextResponse.json(
    { ok: true, id: outcome.id, ...(rotatedCode ? { passcode: rotatedCode } : {}) },
    { headers: { "Cache-Control": "no-store" } }
  );
}
