import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { buildPageMetadata } from "@/lib/seo";
import { getSharedPageBootstrap } from "@/lib/server-page-props";
import Link from "next/link";

export const dynamic = "force-dynamic";
export const metadata = buildPageMetadata({ title: "What’s New", description: "A short history of visible improvements to OXINT.", path: "/changelog" });
export default async function ChangelogPage() {
  const boot = await getSharedPageBootstrap();
  return <div style={{ minBlockSize: "100dvh", display: "flex", flexDirection: "column" }}>
    <SiteHeader session={boot.session} authRequired={boot.authRequired} />
    <main className="field-interior" style={{ flex: 1 }}><section className="paper-scope" style={{ padding: "2.4rem max(1rem, 3%) 4rem" }}><div style={{ maxWidth: "880px", margin: "auto", display: "grid", gap: "1.3rem" }}>
      <header><p className="field-eyebrow">FIELD NOTES / RELEASES</p><h1 style={{margin: "0 0 .7rem"}}>What’s new.</h1><p>Visible improvements, in one place.</p></header>
      <article className="ivory-card" style={{padding:"clamp(1.2rem, 3vw, 2rem)",display:"grid",gap:".8rem"}}><span className="font-mono" style={{fontSize:".72rem",fontWeight:700}}>CURRENT RELEASE</span><h2 style={{margin:0}}>More places. Better tools.</h2><ul style={{lineHeight:1.8,margin:0,paddingInlineStart:"1.2rem"}}><li>A full-page account login, email-link recovery and a simpler terminal experience.</li><li>Expanded synthetic address fixtures across seven countries.</li><li>Inspect a public domain’s SSL certificate and expiry.</li><li>Download SDKs, CLI and Postman requests from API docs.</li><li>View a fresh health-check response time on the status page.</li></ul><div style={{display:"flex",gap:".6rem",flexWrap:"wrap"}}><Link className="paper-btn" href="/tools">Explore tools →</Link><Link className="paper-btn" href="/api-docs">Developer docs →</Link></div></article>
      <article className="ivory-card" style={{padding:"clamp(1.2rem, 3vw, 2rem)",display:"grid",gap:".8rem"}}><span className="font-mono" style={{fontSize:".72rem",fontWeight:700}}>EARLIER IMPROVEMENTS</span><h2 style={{margin:0}}>A clearer workspace.</h2><ul style={{lineHeight:1.8,margin:0,paddingInlineStart:"1.2rem"}}><li>A refreshed Field Notes look across OXINT.</li><li>More detailed pricing cards and an updated downloadable API guide.</li><li>One-time copyable credentials when creating or rotating keys in the admin vault.</li></ul></article>
    </div></section></main><SiteFooter />
  </div>;
}
