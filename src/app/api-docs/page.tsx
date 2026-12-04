import Link from "next/link";
import { ApiDocsView } from "@/components/ApiDocsView";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { SmoothFaqAccordion } from "@/components/SmoothFaqAccordion";
import { buildFaqJsonLd, buildPageMetadata, MAIN_FAQS } from "@/lib/seo";
import { getSharedPageBootstrap } from "@/lib/server-page-props";

export const dynamic = "force-dynamic";

export const metadata = buildPageMetadata({
  title: "REST API v1 Documentation — Endpoints, Rate Limits & SDK Snippets",
  description:
    "Complete OXINT REST API v1 documentation at oxint.vercel.app/api/v1. Authenticate ox_live_ keys, inspect 3/s · 120/m · 600/h · 4,500/24h limits, and integrate cURL, Python, Node.js, Go or PHP.",
  path: "/api-docs",
  keywords: ["OXINT API docs", "api.oxint.in", "OSINT REST API documentation", "breach search API"],
});

export default async function ApiDocsPage() {
  const boot = await getSharedPageBootstrap();
  const apiFaqs = MAIN_FAQS.filter((f) => f.category.includes("API"));
  const faqJsonLd = buildFaqJsonLd(apiFaqs);

  return (
    <div style={{ minBlockSize: "100dvh", display: "flex", flexDirection: "column" }}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />
      <SiteHeader session={boot.session} authRequired={boot.authRequired} />
      <main className="field-interior" style={{ flex: 1 }}>
        <ApiDocsView />

        <section className="paper-scope" style={{ padding: "0 max(1rem, 3%) 3.5rem" }}>
          <div className="ivory-card" style={{ maxInlineSize: "1200px", marginInline: "auto", padding: "1.4rem", display: "grid", gap: "0.75rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
              <h2 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 500 }}>Developer API FAQ</h2>
              <Link href="/faq" className="paper-btn" style={{ textDecoration: "none", fontSize: "0.78rem" }}>
                Full FAQ →
              </Link>
            </div>
            <SmoothFaqAccordion
              items={apiFaqs.map((f) => ({ question: f.question, answer: f.answer }))}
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
