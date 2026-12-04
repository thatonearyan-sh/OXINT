import { AccountPortalView } from "@/components/AccountPortalView";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { buildPageMetadata } from "@/lib/seo";
import { getSharedPageBootstrap } from "@/lib/server-page-props";

export const dynamic = "force-dynamic";

export const metadata = buildPageMetadata({
  title: "Account Workspace, Devices & Billing History",
  description:
    "View your active OXINT plan or time pass, remaining wallet balance, logged-in devices, and OxaPay order receipts.",
  path: "/account",
  noIndex: true,
});

export default async function AccountPage() {
  const boot = await getSharedPageBootstrap();

  return (
    <div style={{ minBlockSize: "100dvh", display: "flex", flexDirection: "column" }}>
      <SiteHeader session={boot.session} authRequired={boot.authRequired} />
      <main className="field-interior" style={{ flex: 1 }}>
        <AccountPortalView authenticated={boot.session.authenticated} />
      </main>
      <SiteFooter />
    </div>
  );
}
