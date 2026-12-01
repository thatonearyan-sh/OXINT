import Link from "next/link";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { buildPageMetadata, CONTACT } from "@/lib/seo";
import { getSharedPageBootstrap } from "@/lib/server-page-props";

export const dynamic = "force-dynamic";

export const metadata = buildPageMetadata({
  title: "Terms of Service, Crypto Settlement & API Policy",
  description:
    "OXINT authorized usage policy, OxaPay crypto payment settlement terms, API rate-limit compliance, and legal/abuse contacts at oxint.in.",
  path: "/terms",
});

export default async function TermsPage() {
  const boot = await getSharedPageBootstrap();

  return (
    <div style={{ minBlockSize: "100dvh", display: "flex", flexDirection: "column" }}>
      <SiteHeader session={boot.session} authRequired={boot.authRequired} />
      <main className="paper-scope" style={{ flex: 1, padding: "2.25rem max(1rem, 3%) 4rem" }}>
        <article className="ivory-card" style={{ maxInlineSize: "840px", marginInline: "auto", padding: "1.75rem", display: "grid", gap: "1rem" }}>
          <h1 style={{ margin: 0, fontSize: "1.85rem", fontWeight: 500 }}>Terms of Service</h1>
          <p style={{ margin: 0, color: "var(--slate-muted)", fontSize: "0.9rem", lineHeight: 1.65 }}>
            OXINT ({`https://oxint.in`}) provides breach correlation, metadata lookups, verification tools (PAN structure, RBI IFSC, India Post pincode, IP geo, Domain RDAP), and Developer REST API access strictly for authorized security research, fraud detection, cyber risk auditing, and compliance workflows.
          </p>
          <p style={{ margin: 0, color: "var(--slate-muted)", fontSize: "0.9rem", lineHeight: 1.65 }}>
            Account passcodes and <code className="font-mono">ox_live_</code> API keys are bound to plan device limits and distributed rate limits (3 req/s, 120 req/min, 600 req/hr, 4,500 req/24h on API tiers). Sharing credentials beyond plan limits triggers automated session rotation.
          </p>
          <p style={{ margin: 0, color: "var(--slate-muted)", fontSize: "0.9rem", lineHeight: 1.65 }}>
            <strong>Payments &amp; Delivery:</strong> Cryptocurrency orders settle via OxaPay with a 5% automatic underpayment tolerance and provision account credits, passes, or keys immediately upon on-chain confirmation. Due to immediate digital credential and credit provisioning, completed on-chain checkouts are final; duplicate-payment or billing technical errors are handled via{" "}
            <a href={`mailto:${CONTACT.support}`} style={{ color: "var(--pine)", fontWeight: 600 }}>{CONTACT.support}</a> or{" "}
            <a href={CONTACT.telegramUrl} target="_blank" rel="noopener noreferrer" style={{ color: "var(--pine)", fontWeight: 600 }}>{CONTACT.telegramLabel}</a>.
          </p>
          <p style={{ margin: 0, color: "var(--slate-muted)", fontSize: "0.9rem", lineHeight: 1.65 }}>
            <strong>Legal, DMCA &amp; Partnerships:</strong> Direct takedown/compliance notices to{" "}
            <a href={`mailto:${CONTACT.legal}`} style={{ color: "var(--pine)", fontWeight: 600 }}>{CONTACT.legal}</a> or{" "}
            <a href={`mailto:${CONTACT.abuse}`} style={{ color: "var(--pine)", fontWeight: 600 }}>{CONTACT.abuse}</a>, and reseller partnerships to{" "}
            <a href={`mailto:${CONTACT.partner}`} style={{ color: "var(--pine)", fontWeight: 600 }}>{CONTACT.partner}</a>.
          </p>
          <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
            <Link href="/pricing" className="paper-btn" style={{ textDecoration: "none" }}>
              Back to Plans &amp; Pricing
            </Link>
            <Link href="/faq" className="paper-btn" style={{ textDecoration: "none" }}>
              Read Detailed FAQ
            </Link>
          </div>
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}
