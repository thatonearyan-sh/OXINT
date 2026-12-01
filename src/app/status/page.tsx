import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { StatusPageView } from "@/components/StatusPageView";
import { buildPageMetadata } from "@/lib/seo";
import { getSharedPageBootstrap } from "@/lib/server-page-props";

export const dynamic = "force-dynamic";

export const metadata = buildPageMetadata({
  title: "System Status, API Latency & Settlement Health",
  description:
    "Live uptime monitor for OXINT search engine, API latency, automated settlement gateway, and api.oxint.in rate windows.",
  path: "/status",
});

export default async function StatusPage() {
  const boot = await getSharedPageBootstrap();

  return (
    <div style={{ minBlockSize: "100dvh", display: "flex", flexDirection: "column" }}>
      <SiteHeader session={boot.session} authRequired={boot.authRequired} />
      <main style={{ flex: 1 }}>
        <StatusPageView initialHealth={null} />
      </main>
      <SiteFooter />
    </div>
  );
}
