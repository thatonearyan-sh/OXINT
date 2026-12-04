import { FaqPageView } from "@/components/FaqPageView";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { buildFaqJsonLd, buildPageMetadata, MAIN_FAQS } from "@/lib/seo";
import { getSharedPageBootstrap } from "@/lib/server-page-props";

export const dynamic = "force-dynamic";

export const metadata = buildPageMetadata({
  title: "FAQ — Pricing, Passes, OxaPay Crypto, Developer API & Tools",
  description:
    "Detailed OXINT FAQ covering daily free quotas (5/day), metered credit rates ($10 = 750 searches), Weekly/Monthly/Yearly/Lifetime passes, REST API limits, OxaPay payments, and recovery.",
  path: "/faq",
  keywords: [
    "OXINT FAQ",
    "OxaPay payment help",
    "OSINT API rate limits",
    "Lifetime pass features",
    "PAN IFSC DNS tool help",
  ],
});

export default async function FaqPage() {
  const boot = await getSharedPageBootstrap();
  const faqJsonLd = buildFaqJsonLd(MAIN_FAQS);

  return (
    <div style={{ minBlockSize: "100dvh", display: "flex", flexDirection: "column" }}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />
      <SiteHeader session={boot.session} authRequired={boot.authRequired} />
      <main className="field-interior" style={{ flex: 1 }}>
        <FaqPageView />
      </main>
      <SiteFooter />
    </div>
  );
}
