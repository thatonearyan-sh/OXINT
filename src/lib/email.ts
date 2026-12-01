import { BRAND } from "./brand.ts";
import { CONTACT, getSiteUrl } from "./seo.ts";

export function hasResendConfigured(): boolean {
  return Boolean((process.env.RESEND_API_KEY || "").trim());
}

export function getFromEmail(): string {
  const configured = (process.env.RESEND_FROM_EMAIL || "").trim();
  if (!configured) return `${BRAND.name} <noreply@oxint.in>`;
  return configured.includes("<") ? configured : `${BRAND.name} <${configured}>`;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderEmailShell(params: {
  eyebrow: string;
  heading: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaHref?: string;
}): string {
  const siteUrl = getSiteUrl();
  const ctaBlock =
    params.ctaLabel && params.ctaHref
      ? `<p style="margin:24px 0 8px;">
          <a href="${escapeHtml(params.ctaHref)}" style="display:inline-block;background:#2E443D;color:#FFFCF5;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:600;font-size:14px;">
            ${escapeHtml(params.ctaLabel)}
          </a>
        </p>`
      : "";

  return `<!doctype html>
<html lang="en">
<body style="margin:0;padding:24px 12px;background:#F5F1E8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#233440;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#FFFCF5;border:1px solid #DFD9CC;border-radius:14px;overflow:hidden;">
    <tr>
      <td style="background:#233440;padding:20px 26px;color:#FFFCF5;">
        <div style="font-family:monospace;font-size:11px;letter-spacing:0.1em;text-transform:uppercase;color:#A9C9D5;">
          ${escapeHtml(params.eyebrow)}
        </div>
        <h1 style="margin:6px 0 0;font-size:22px;font-weight:500;color:#FFFCF5;">
          ${escapeHtml(params.heading)}
        </h1>
      </td>
    </tr>
    <tr>
      <td style="padding:24px 26px;font-size:14px;line-height:1.6;color:#233440;">
        ${params.bodyHtml}
        ${ctaBlock}
      </td>
    </tr>
    <tr>
      <td style="padding:16px 26px;background:#F5F1E8;border-top:1px solid #DFD9CC;font-size:12px;color:#52616B;">
        <div>Support: <a href="mailto:${CONTACT.support}" style="color:#2E443D;">${CONTACT.support}</a> · Direct Chat: <a href="${CONTACT.telegramUrl}" style="color:#2E443D;">${CONTACT.telegramLabel}</a></div>
        <div style="margin-top:4px;"><a href="${escapeHtml(siteUrl)}" style="color:#52616B;">${escapeHtml(siteUrl)}</a> · Legal: ${CONTACT.legal}</div>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function sendResendEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
}): Promise<{ ok: boolean; id?: string; skipped?: boolean; error?: string }> {
  const apiKey = (process.env.RESEND_API_KEY || "").trim();
  if (!apiKey || !params.to || !params.to.includes("@")) {
    return { ok: false, skipped: true };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: getFromEmail(),
        to: [params.to.trim()],
        reply_to: params.replyTo || CONTACT.support,
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
      signal: AbortSignal.timeout(8_000),
    });

    const json = (await res.json()) as { id?: string; message?: string };
    if (!res.ok) {
      return { ok: false, error: json.message || `Resend HTTP ${res.status}` };
    }
    return { ok: true, id: json.id };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Email send failed" };
  }
}

export async function sendWelcomeRegistrationEmail(params: {
  to: string;
  fullName: string;
  clientId: string;
  passcode: string;
  dailyFreeLimit: number;
}) {
  const siteUrl = getSiteUrl();
  const safeName = escapeHtml(params.fullName || "Investigator");
  const safeCid = escapeHtml(params.clientId);
  const safeCode = escapeHtml(params.passcode);

  const html = renderEmailShell({
    eyebrow: "OXINT ACCOUNT READY",
    heading: `Welcome to ${BRAND.name}`,
    ctaLabel: "Open Search Workspace",
    ctaHref: siteUrl,
    bodyHtml: `
      <p style="margin:0 0 14px;">Hi ${safeName}, your free ${BRAND.name} Explorer workspace is active with <strong>${params.dailyFreeLimit} daily searches</strong> across core lookup modules and verification tools.</p>
      <div style="background:#F5F1E8;border:1px solid #DFD9CC;border-radius:10px;padding:14px 16px;font-family:monospace;font-size:13px;">
        <div><strong>Client ID:</strong> ${safeCid}</div>
        <div style="margin-top:6px;"><strong>Passcode:</strong> ${safeCode}</div>
      </div>
      <p style="margin:14px 0 0;color:#52616B;font-size:13px;">Keep this passcode safe — you can unlock higher daily limits, 25x Batch, Exports, Time Passes ($14–$69), or Developer API keys anytime using your same account.</p>
    `,
  });

  const text = [
    `Welcome to ${BRAND.name}, ${params.fullName}`,
    `Client ID: ${params.clientId}`,
    `Passcode: ${params.passcode}`,
    `Daily Free Allowance: ${params.dailyFreeLimit} lookups/day`,
    `Workspace: ${siteUrl}`,
    `Support: ${CONTACT.support} | ${CONTACT.telegramLabel}`,
  ].join("\n");

  return sendResendEmail({
    to: params.to,
    subject: `Your OXINT Access Passcode (${params.clientId})`,
    html,
    text,
  });
}

export async function sendOrderReceiptEmail(params: {
  to: string;
  fullName?: string;
  orderId: string;
  purchaseKind: string;
  planId?: string;
  amountUsd: number;
  creditedUsd?: number;
  clientId?: string;
  passcode?: string | null;
  apiKeySecret?: string | null;
}) {
  const siteUrl = getSiteUrl();
  const safeOrder = escapeHtml(params.orderId);
  const safeName = escapeHtml(params.fullName || "Client");
  const planTitle = escapeHtml(params.planId || params.purchaseKind);

  const credBlocks: string[] = [];
  if (params.clientId) {
    credBlocks.push(`<div><strong>Client ID:</strong> ${escapeHtml(params.clientId)}</div>`);
  }
  if (params.passcode) {
    credBlocks.push(`<div style="margin-top:6px;"><strong>Passcode:</strong> ${escapeHtml(params.passcode)}</div>`);
  }
  if (params.apiKeySecret) {
    credBlocks.push(`<div style="margin-top:6px;word-break:break-all;"><strong>API Key:</strong> ${escapeHtml(params.apiKeySecret)}</div>`);
  }

  const html = renderEmailShell({
    eyebrow: "OXAPAY PAYMENT SETTLED",
    heading: `Order ${safeOrder} Confirmed`,
    ctaLabel: "Sign In to Workspace",
    ctaHref: siteUrl,
    bodyHtml: `
      <p style="margin:0 0 14px;">Hi ${safeName}, your crypto payment of <strong>$${params.amountUsd.toFixed(2)} USD</strong> (${planTitle}) has been verified and provisioned on your account.</p>
      <div style="background:#F5F1E8;border:1px solid #DFD9CC;border-radius:10px;padding:14px 16px;font-family:monospace;font-size:13px;">
        <div><strong>Order ID:</strong> ${safeOrder}</div>
        <div style="margin-top:4px;"><strong>Amount Paid:</strong> $${params.amountUsd.toFixed(2)} USD</div>
        ${params.creditedUsd ? `<div style="margin-top:4px;"><strong>Wallet Credited:</strong> $${params.creditedUsd.toFixed(2)} USD</div>` : ""}
        ${credBlocks.length > 0 ? `<hr style="border:none;border-top:1px solid #DFD9CC;margin:10px 0;">${credBlocks.join("")}` : ""}
      </div>
      <p style="margin:14px 0 0;color:#52616B;font-size:13px;">Need help? Reply to this email (${CONTACT.support}) or reach us directly on Telegram at ${CONTACT.telegramLabel}.</p>
    `,
  });

  const text = [
    `OXINT Order ${params.orderId} Confirmed`,
    `Plan: ${params.planId || params.purchaseKind}`,
    `Paid: $${params.amountUsd.toFixed(2)} USD`,
    params.creditedUsd ? `Wallet Credited: $${params.creditedUsd.toFixed(2)} USD` : "",
    params.clientId ? `Client ID: ${params.clientId}` : "",
    params.passcode ? `Passcode: ${params.passcode}` : "",
    params.apiKeySecret ? `API Key: ${params.apiKeySecret}` : "",
    `Open Workspace: ${siteUrl}`,
    `Support: ${CONTACT.support} | ${CONTACT.telegramLabel}`,
  ]
    .filter(Boolean)
    .join("\n");

  return sendResendEmail({
    to: params.to,
    subject: `OXINT Receipt & Credentials — Order ${params.orderId}`,
    html,
    text,
  });
}

export async function sendApiKeyAlertEmail(params: {
  to: string;
  clientId: string;
  keyName: string;
  keyPreview: string;
  keyType: "metered" | "unlimited";
  scopes: string[];
  action: "created" | "rotated";
}) {
  const docsUrl = CONTACT.docsUrl;
  const html = renderEmailShell({
    eyebrow: "DEVELOPER API SECURITY NOTICE",
    heading: params.action === "rotated" ? "API Key Secret Rotated" : "New Developer API Key Minted",
    ctaLabel: "Open API Docs",
    ctaHref: docsUrl,
    bodyHtml: `
      <p style="margin:0 0 14px;">A ${escapeHtml(params.keyType)} API key was ${params.action === "rotated" ? "rotated" : "minted"} for account <strong>${escapeHtml(params.clientId)}</strong>.</p>
      <div style="background:#F5F1E8;border:1px solid #DFD9CC;border-radius:10px;padding:14px 16px;font-family:monospace;font-size:13px;">
        <div><strong>Key Name:</strong> ${escapeHtml(params.keyName)}</div>
        <div style="margin-top:4px;"><strong>Key Preview:</strong> ${escapeHtml(params.keyPreview)}</div>
        <div style="margin-top:4px;"><strong>Scopes:</strong> ${escapeHtml(params.scopes.join(", "))}</div>
        <div style="margin-top:4px;"><strong>Endpoint:</strong> ${CONTACT.apiBaseUrl}/v1/search</div>
      </div>
    `,
  });

  const text = [
    `OXINT API Key ${params.action === "rotated" ? "Rotated" : "Minted"} (${params.clientId})`,
    `Key: ${params.keyName} (${params.keyPreview})`,
    `Mode: ${params.keyType}`,
    `Scopes: ${params.scopes.join(", ")}`,
    `API Endpoint: ${CONTACT.apiBaseUrl}/v1/search`,
  ].join("\n");

  return sendResendEmail({
    to: params.to,
    subject: `OXINT API Key ${params.action === "rotated" ? "Rotated" : "Created"} (${params.keyName})`,
    html,
    text,
  });
}
