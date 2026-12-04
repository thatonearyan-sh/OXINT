import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { SmoothFaqAccordion } from "@/components/SmoothFaqAccordion";
import { ToolsHubView } from "@/components/ToolsHubView";
import { buildFaqJsonLd, buildPageMetadata, getSeoToolBySlug, SEO_TOOL_PAGES } from "@/lib/seo";
import { getSharedPageBootstrap } from "@/lib/server-page-props";

export const dynamic = "force-dynamic";

export function generateStaticParams() {
  return SEO_TOOL_PAGES.map((tool) => ({ slug: tool.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const spec = getSeoToolBySlug(slug);
  if (!spec) {
    return buildPageMetadata({
      title: "Tool Not Found",
      description: "Lookup and verification tools on OXINT.",
      path: `/tools/${slug}`,
    });
  }
  return buildPageMetadata({
    title: spec.title,
    description: spec.description,
    path: `/tools/${spec.slug}`,
    keywords: spec.keywords,
  });
}

export default async function ToolLandingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const spec = getSeoToolBySlug(slug);
  if (!spec) notFound();

  const boot = await getSharedPageBootstrap();
  const faqJsonLd = buildFaqJsonLd(spec.faqs);

  return (
    <div style={{ minBlockSize: "100dvh", display: "flex", flexDirection: "column" }}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />
      <SiteHeader session={boot.session} authRequired={boot.authRequired} />
      <main className="paper-scope field-interior" style={{ flex: 1 }}>
        {/* Indexable SEO Tool Intro Header */}
        <section style={{ padding: "2rem max(1rem, 3%) 0.5rem" }}>
          <div className="ivory-card" style={{ maxInlineSize: "1260px", marginInline: "auto", padding: "1.5rem 1.7rem", display: "grid", gap: "0.75rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
              <span className="font-mono" style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--pine)", textTransform: "uppercase" }}>
                {spec.badge}
              </span>
              <Link href="/tools" className="paper-btn" style={{ textDecoration: "none", fontSize: "0.76rem", padding: "0.26rem 0.65rem" }}>
                All 6 Tools Hub
              </Link>
            </div>
            <h1 style={{ margin: 0, fontSize: "clamp(1.55rem, 3vw, 2.2rem)", fontWeight: 500 }}>
              {spec.h1}
            </h1>
            <p style={{ margin: 0, color: "var(--slate-muted)", fontSize: "0.94rem", lineHeight: 1.55, maxInlineSize: "74ch" }}>
              {spec.subtitle}
            </p>
            <ul style={{ margin: 0, paddingInlineStart: "1.2rem", display: "grid", gap: "0.25rem", fontSize: "0.86rem", color: "var(--slate)" }}>
              {spec.highlights.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          </div>
        </section>

        {/* Interactive Tool Workspace */}
        <ToolsHubView
          authenticated={boot.session.authenticated}
          authRequired={boot.authRequired}
          role={boot.session.role}
          allowedOffers={boot.session.allowedOffers}
          initialTool={spec.toolTab}
        />

        {/* Tool-Specific Crawlable FAQ */}
        <section style={{ padding: "0 max(1rem, 3%) 3rem" }}>
          <div className="ivory-card" style={{ maxInlineSize: "1260px", marginInline: "auto", padding: "1.35rem 1.65rem", display: "grid", gap: "0.8rem" }}>
            <h2 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 500 }}>Frequently Asked Questions — {spec.h1}</h2>
            <SmoothFaqAccordion
              items={spec.faqs.map((f) => ({ question: f.question, answer: f.answer }))}
              defaultOpenIndex={0}
              compact
            />
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", paddingTop: "0.35rem" }}>
              {SEO_TOOL_PAGES.filter((t) => t.slug !== spec.slug).map((other) => (
                <Link key={other.slug} href={`/tools/${other.slug}`} className="entity-chip" style={{ textDecoration: "none", fontSize: "0.75rem" }}>
                  {other.h1} →
                </Link>
              ))}
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
