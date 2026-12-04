import { CheckoutPageView, type CheckoutKind } from "@/components/CheckoutPageView";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { sanitizeOffers } from "@/lib/offers";
import { buildPageMetadata } from "@/lib/seo";
import { getSharedPageBootstrap } from "@/lib/server-page-props";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const hasOrderToken = Boolean(params.orderId || params.claimToken);
  return buildPageMetadata({
    title: "OxaPay Crypto Checkout — Plans, Passes, Top-Ups & Unlimited API",
    description:
      "Upgrade your OXINT account or get access through OxaPay. Review payment options, order details and recovery information at checkout.",
    path: "/checkout",
    noIndex: hasOrderToken,
  });
}

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [boot, params] = await Promise.all([getSharedPageBootstrap(), searchParams]);
  const rawKind = typeof params.kind === "string" ? params.kind : "package";
  const validKind: CheckoutKind =
    rawKind === "pass" ||
    rawKind === "topup" ||
    rawKind === "api_unlimited" ||
    rawKind === "custom_offers" ||
    rawKind === "voucher"
      ? rawKind
      : "package";
  const plan = typeof params.plan === "string" ? params.plan : undefined;
  const amount = typeof params.amount === "string" ? Number(params.amount) : undefined;
  const rawOffers = typeof params.offers === "string" ? params.offers.split(",") : [];

  return (
    <div style={{ minBlockSize: "100dvh", display: "flex", flexDirection: "column" }}>
      <SiteHeader session={boot.session} authRequired={boot.authRequired} />
      <main className="field-interior" style={{ flex: 1 }}>
        <CheckoutPageView
          oxapayReady={boot.oxapayReady}
          turnstileSiteKey={boot.turnstileSiteKey}
          authenticated={boot.session.authenticated}
          role={boot.session.role}
          clientId={boot.session.clientId}
          userFullName={boot.session.fullName}
          userEmail={boot.session.email}
          existingOffers={boot.session.allowedOffers}
          initialKind={validKind}
          initialPlanId={plan}
          initialAmountUsd={Number.isFinite(amount) ? amount : undefined}
          initialOffers={sanitizeOffers(rawOffers)}
        />
      </main>
      <SiteFooter />
    </div>
  );
}
