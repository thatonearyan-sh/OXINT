import { getSharedPageBootstrap } from "@/lib/server-page-props";
import { OxintApp } from "@/components/OxintApp";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const boot = await getSharedPageBootstrap();

  return (
    <OxintApp
      initialAuthRequired={boot.authRequired}
      initialAuthenticated={boot.session.authenticated}
      initialKicked={Boolean(boot.session.kicked)}
      initialRole={boot.session.role}
      initialClientId={boot.session.clientId}
      initialFullName={boot.session.fullName}
      initialEmail={boot.session.email}
      initialAllowedOffers={boot.session.allowedOffers}
      initialCreditsUsd={boot.session.creditsUsd}
      initialDailyFreeRemaining={boot.session.dailyFreeRemaining}
      initialDailyFreeLimit={boot.session.dailyFreeEffectiveLimit}
      initialMaxQueryLimit={boot.session.maxQueryLimit}
      initialMaxBatchSize={boot.session.maxBatchSize}
      initialGlobalFreeDailyLimit={boot.globalFreeDailyLimit}
      initialHasAppKey={boot.hasAppKey}
      initialDefaultKeyMode={boot.defaultKeyMode}
      initialOxapayReady={boot.oxapayReady}
      initialTurnstileSiteKey={boot.turnstileSiteKey}
    />
  );
}
