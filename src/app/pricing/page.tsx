import Link from "next/link";
import { PricingCatalogView } from "@/components/PricingCatalogView";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { SmoothFaqAccordion } from "@/components/SmoothFaqAccordion";
import { buildFaqJsonLd, buildPageMetadata, MAIN_FAQS } from "@/lib/seo";
import { getSharedPageBootstrap } from "@/lib/server-page-props";

export const dynamic = "force-dynamic";

export const metadata = buildPageMetadata({
  title: "Pricing, Unlimited Passes ($14–$69), Top-Up Bonuses & API Plans",
  description:
    "Explore transparent OXINT pricing: $10 = 750 metered searches, Core/Pro/Agency credit packs ($9–$59), Weekly–Lifetime passes ($14–$69), +10% top-up bonus, and Unlimited REST API keys.",
  path: "/pricing",
  keywords: [
    "OXINT pricing",
    "OSINT API pricing",
    "Lifetime OSINT pass",
    "OxaPay crypto plans",
    "750 searches $10",
  ],
});

export default async function PricingPage() {
  const boot = await getSharedPageBootstrap();
  const pricingFaqs = MAIN_FAQS.filter((f) =>
    f.category.includes("Pricing") || f.category.includes("Pass") || f.category.includes("Crypto")
  );
  const faqJsonLd = buildFaqJsonLd(pricingFaqs);

  return (
    <div style={{ minBlockSize: "100dvh", display: "flex", flexDirection: "column" }}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />
      <SiteHeader session={boot.session} authRequired={boot.authRequired} />
      <main className="field-interior" style={{ flex: 1 }}>
        <PricingCatalogView
          freeDailyLimit={boot.globalFreeDailyLimit}
          authenticated={boot.session.authenticated && boot.session.role === "key"}
          existingOffers={boot.session.allowedOffers}
        />

        <section className="paper-scope" style={{ padding: "0 max(1rem, 3%) 3.5rem" }}>
          <div className="ivory-card" style={{ maxInlineSize: "1260px", marginInline: "auto", padding: "1.45rem 1.65rem", display: "grid", gap: "0.85rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
              <h2 style={{ margin: 0, fontSize: "1.3rem", fontWeight: 500 }}>Billing &amp; Plans FAQ</h2>
              <Link href="/faq" className="paper-btn" style={{ textDecoration: "none", fontSize: "0.78rem" }}>
                View Full FAQ →
              </Link>
            </div>
            <SmoothFaqAccordion
              items={pricingFaqs.map((f) => ({ question: f.question, answer: f.answer }))}
              defaultOpenIndex={0}
              compact
            />
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
