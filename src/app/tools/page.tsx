import Link from "next/link";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { ToolsHubView } from "@/components/ToolsHubView";
import { buildPageMetadata, SEO_TOOL_PAGES } from "@/lib/seo";
import { getSharedPageBootstrap } from "@/lib/server-page-props";

export const dynamic = "force-dynamic";

export const metadata = buildPageMetadata({
  title: "Intelligence & Verification Tools — PAN, IFSC, Pincode, IP, DNS, Address",
  description:
    "Run instant PAN Card structure decoding, RBI IFSC/MICR lookup, India Post pincode verification, IP geolocation/ASN lookup, Domain DNS/RDAP inspection, and synthetic address generation.",
  path: "/tools",
  keywords: ["OSINT tools", "PAN decoder", "IFSC lookup", "India pincode directory", "DNS RDAP tool", "IP ASN checker"],
});

export default async function ToolsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [boot, params] = await Promise.all([getSharedPageBootstrap(), searchParams]);
  const initialTool = typeof params.tool === "string" ? params.tool : undefined;

  return (
    <div style={{ minBlockSize: "100dvh", display: "flex", flexDirection: "column" }}>
      <SiteHeader session={boot.session} authRequired={boot.authRequired} />
      <main className="paper-scope field-interior" style={{ flex: 1 }}>
        <ToolsHubView
          authenticated={boot.session.authenticated}
          authRequired={boot.authRequired}
          role={boot.session.role}
          allowedOffers={boot.session.allowedOffers}
          initialTool={initialTool}
        />

        {(!boot.authRequired || boot.session.authenticated) && (
          <section style={{ padding: "0 max(1rem, 3%) 3rem" }}>
            <div className="ivory-card" style={{ maxInlineSize: "1260px", marginInline: "auto", padding: "1.35rem 1.6rem", display: "grid", gap: "0.75rem" }}>
              <h2 style={{ margin: 0, fontSize: "1.2rem", fontWeight: 500 }}>Dedicated Tool Pages &amp; Guides</h2>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 220px), 1fr))", gap: "0.65rem" }}>
                {SEO_TOOL_PAGES.map((tool) => (
                  <Link
                    key={tool.slug}
                    href={`/tools/${tool.slug}`}
                    style={{
                      padding: "0.75rem 0.9rem",
                      borderRadius: "0.6rem",
                      border: "1px solid var(--border-paper)",
                      backgroundColor: "var(--paper)",
                      textDecoration: "none",
                      color: "inherit",
                      display: "grid",
                      gap: "0.25rem",
                    }}
                  >
                    <strong style={{ fontSize: "0.9rem", color: "var(--slate)" }}>{tool.h1}</strong>
                    <span style={{ fontSize: "0.76rem", color: "var(--slate-muted)" }}>{tool.badge} →</span>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
