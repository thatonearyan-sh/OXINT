import { cookies } from "next/headers";
import { getGlobalFreeDailyLimit, resolveSessionFromToken, type SessionContext } from "./access-control";
import { isPasscodeRequired, SESSION_COOKIE_NAME } from "./auth";
import { getTurnstileSiteKey } from "./captcha";
import { getOxaPayMerchantKey } from "./oxapay";
import type { KeyMode } from "./types";

export interface SharedBootstrapProps {
  authRequired: boolean;
  session: SessionContext;
  hasAppKey: boolean;
  defaultKeyMode: KeyMode;
  oxapayReady: boolean;
  turnstileSiteKey: string;
  globalFreeDailyLimit: number;
}

export async function getSharedPageBootstrap(): Promise<SharedBootstrapProps> {
  const authRequired = isPasscodeRequired();
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = await resolveSessionFromToken(token);

  const personalConfigured = Boolean((process.env.LEAKOSINT_API_TOKEN || "").trim());
  const appConfigured = Boolean((process.env.LEAKOSINT_APP_TOKEN || "").trim());
  const defaultKeyMode: KeyMode = !personalConfigured && appConfigured ? "app" : "personal";

  return {
    authRequired,
    session,
    hasAppKey: appConfigured,
    defaultKeyMode,
    oxapayReady: Boolean(getOxaPayMerchantKey()),
    turnstileSiteKey: getTurnstileSiteKey(),
    globalFreeDailyLimit: getGlobalFreeDailyLimit(),
  };
}
