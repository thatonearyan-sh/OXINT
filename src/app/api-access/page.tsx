import { ApiPortalView } from "@/components/ApiPortalView";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { buildPageMetadata } from "@/lib/seo";
import { getSharedPageBootstrap } from "@/lib/server-page-props";

export const dynamic = "force-dynamic";

export const metadata = buildPageMetadata({
  title: "Developer API Key Studio — Metered ($1) & Unlimited ($40–$199) Keys",
  description:
    "Create scoped ox_live_ API keys with checkboxes for Search, PAN, IFSC, IP, DNS, and Address generation. Start with $1 metered creation or Unlimited 1M–1Y plans.",
  path: "/api-access",
});

export default async function ApiAccessPage() {
  const boot = await getSharedPageBootstrap();

  return (
    <div style={{ minBlockSize: "100dvh", display: "flex", flexDirection: "column" }}>
      <SiteHeader session={boot.session} authRequired={boot.authRequired} />
      <main style={{ flex: 1 }}>
        <ApiPortalView
          authenticated={boot.session.authenticated}
          role={boot.session.role}
          clientId={boot.session.clientId}
          creditsUsd={boot.session.creditsUsd}
          freeApiKeySlots={boot.session.freeApiKeySlots ?? 0}
          allowedOffers={boot.session.allowedOffers}
        />
      </main>
      <SiteFooter />
    </div>
  );
}
