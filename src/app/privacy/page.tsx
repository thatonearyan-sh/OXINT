import Link from "next/link";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { buildPageMetadata, CONTACT } from "@/lib/seo";
import { getSharedPageBootstrap } from "@/lib/server-page-props";

export const dynamic = "force-dynamic";

export const metadata = buildPageMetadata({
  title: "Privacy Notice & Account Data Handling",
  description:
    "How OXINT handles encrypted passcode digests, cross-device search history and saved bookmarks, rate-limit logs, and deletion requests.",
  path: "/privacy",
});

export default async function PrivacyPage() {
  const boot = await getSharedPageBootstrap();

  return (
    <div style={{ minBlockSize: "100dvh", display: "flex", flexDirection: "column" }}>
      <SiteHeader session={boot.session} authRequired={boot.authRequired} />
      <main className="paper-scope" style={{ flex: 1, padding: "2.25rem max(1rem, 3%) 4rem" }}>
        <article className="ivory-card" style={{ maxInlineSize: "840px", marginInline: "auto", padding: "1.75rem", display: "grid", gap: "1rem" }}>
          <h1 style={{ margin: 0, fontSize: "1.85rem", fontWeight: 500 }}>Privacy Notice</h1>
          <p style={{ margin: 0, color: "var(--slate-muted)", fontSize: "0.9rem", lineHeight: 1.65 }}>
            Registration collects your Full Name, Email address, generated Client ID, and cryptographic HMAC-SHA256 digests of passcodes and API secrets. Raw passcodes and API keys are never persisted in plaintext after issuance.
          </p>
          <p style={{ margin: 0, color: "var(--slate-muted)", fontSize: "0.9rem", lineHeight: 1.65 }}>
            <strong>Account Sync &amp; Abuse Protection:</strong> Signed-in searches, tool lookups, bookmarks, and balance/quota records sync to your account across allowed devices, alongside hashed network identifiers used strictly for rate limiting and automated abuse verification.
          </p>
          <p style={{ margin: 0, color: "var(--slate-muted)", fontSize: "0.9rem", lineHeight: 1.65 }}>
            <strong>Transactional Emails &amp; Privacy Requests:</strong> Payment receipts, passcode backups, and API alerts are sent solely to your registered address. For deletion requests or legal data inquiries email{" "}
            <a href={`mailto:${CONTACT.legal}`} style={{ color: "var(--pine)", fontWeight: 600 }}>{CONTACT.legal}</a> or{" "}
            <a href={`mailto:${CONTACT.support}`} style={{ color: "var(--pine)", fontWeight: 600 }}>{CONTACT.support}</a>.
          </p>
          <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
            <Link href="/" className="paper-btn" style={{ textDecoration: "none" }}>
              Return Home
            </Link>
            <Link href="/faq" className="paper-btn" style={{ textDecoration: "none" }}>
              Read FAQ
            </Link>
          </div>
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}
