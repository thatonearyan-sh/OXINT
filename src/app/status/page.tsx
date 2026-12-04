import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { StatusPageView } from "@/components/StatusPageView";
import { buildPageMetadata } from "@/lib/seo";
import { getSharedPageBootstrap } from "@/lib/server-page-props";

export const dynamic = "force-dynamic";

export const metadata = buildPageMetadata({
  title: "Service Status",
  description:
    "Check available OXINT service information and find support if you need help.",
  path: "/status",
});

export default async function StatusPage() {
  const boot = await getSharedPageBootstrap();

  return (
    <div style={{ minBlockSize: "100dvh", display: "flex", flexDirection: "column" }}>
      <SiteHeader session={boot.session} authRequired={boot.authRequired} />
      <main className="field-interior" style={{ flex: 1 }}>
        <StatusPageView initialHealth={null} />
      </main>
      <SiteFooter />
    </div>
  );
}
