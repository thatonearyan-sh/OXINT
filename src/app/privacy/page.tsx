import Link from "next/link";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { buildPageMetadata, CONTACT } from "@/lib/seo";
import { getSharedPageBootstrap } from "@/lib/server-page-props";

export const dynamic = "force-dynamic";

export const metadata = buildPageMetadata({
  title: "Privacy Notice & Account Data Handling",
  description:
    "Learn how OXINT handles account details, saved activity, security information and privacy requests.",
  path: "/privacy",
});

export default async function PrivacyPage() {
  const boot = await getSharedPageBootstrap();

  return (
    <div style={{ minBlockSize: "100dvh", display: "flex", flexDirection: "column" }}>
      <SiteHeader session={boot.session} authRequired={boot.authRequired} />
      <main className="paper-scope field-interior" style={{ flex: 1, padding: "2.25rem max(1rem, 3%) 4rem" }}>
        <article className="ivory-card" style={{ maxInlineSize: "840px", marginInline: "auto", padding: "1.75rem", display: "grid", gap: "1rem" }}>
          <h1 style={{ margin: 0, fontSize: "1.85rem", fontWeight: 500 }}>Privacy Notice</h1>
          <p style={{ margin: 0, color: "var(--slate-muted)", fontSize: "0.9rem", lineHeight: 1.65 }}>
            When you register, we collect your name and email and create a Client ID. We store one-way digests of account passcodes and API keys. Their original values are shown when issued and cannot be retrieved afterward.
          </p>
          <p style={{ margin: 0, color: "var(--slate-muted)", fontSize: "0.9rem", lineHeight: 1.65 }}>
            <strong>Account activity &amp; security:</strong> Your signed-in searches, tool lookups, saved records and account balances are available across your allowed devices. We also use protected network identifiers to limit excessive requests and free-account signups. Signup-limit records are retained for approximately 31 days.
          </p>
          <p style={{ margin: 0, color: "var(--slate-muted)", fontSize: "0.9rem", lineHeight: 1.65 }}>
            <strong>Emails &amp; privacy requests:</strong> We use your email for account messages, recovery links, payment receipts and API alerts. Recovery emails contain a link, not the new passcode. For deletion requests or legal data inquiries email{" "}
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
