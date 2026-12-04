"use client";

import { useState } from "react";
import { useFieldHeader } from "./useFieldHeader";
import { BrandLockup } from "./BrandLockup";
import Link from "next/link";
import { BRAND } from "@/lib/brand";
import type { OfferId } from "@/lib/offers";
import type { KeyMode } from "@/lib/types";
import {
  ArchiveIcon,
  BookmarkIcon,
  DocumentIcon,
  EyeMaskIcon,
  HistoryIcon,
  LayersIcon,
  LogoutIcon,
  SearchIcon,
} from "./Icons";
import { NavMoreMenu } from "./NavMoreMenu";

export type NavTab = "lookup" | "batch" | "pan" | "history" | "saved" | "vault";

interface NavbarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onResetHome?: () => void;
  keyMode: KeyMode;
  onToggleKeyMode: () => void;
  hasAppKey: boolean;
  allowKeyModeToggle?: boolean;
  allowedOffers?: OfferId[];
  showVaultTab?: boolean;
  clientId?: string;
  creditsUsd?: number | null;
  dailyFreeRemaining?: number | null;
  dailyFreeLimit?: number | null;
  showUpgradeBtn?: boolean;
  showAccountLink?: boolean;
  onOpenUpgrade?: () => void;
  maskPii: boolean;
  onToggleMaskPii: () => void;
  onOpenPalette: () => void;
  authRequired: boolean;
  authenticated: boolean;
  onLogout: () => void;
  historyCount: number;
  savedCount: number;
}

const SEARCH_OFFERS: OfferId[] = ["email", "phone", "identity", "vehicle", "ip_leak", "composite"];
const TOOL_OFFERS: OfferId[] = ["pan_decoder", "bank_post", "ip_leak", "domain_dns", "address_gen"];

export function Navbar({
  activeTab,
  onSelectTab,
  onResetHome,
  keyMode,
  onToggleKeyMode,
  hasAppKey,
  allowKeyModeToggle = true,
  allowedOffers,
  showVaultTab = false,
  clientId,
  creditsUsd = null,
  dailyFreeRemaining = null,
  dailyFreeLimit = null,
  showUpgradeBtn = false,
  showAccountLink = false,
  maskPii,
  onToggleMaskPii,
  onOpenPalette,
  authRequired,
  authenticated,
  onLogout,
  historyCount,
  savedCount,
}: NavbarProps) {
  const header = useFieldHeader();
  const mobileOpen = header.open;
  const setMobileOpen = header.setOpen;
  const [navPending, setNavPending] = useState(false);

  const allowedSet = allowedOffers ? new Set(allowedOffers) : null;
  const canSearch = !allowedSet || SEARCH_OFFERS.some((o) => allowedSet.has(o));
  const canBatch = !allowedSet || allowedSet.has("batch");
  const canTools = !allowedSet || TOOL_OFFERS.some((o) => allowedSet.has(o));

  const navItems: { id: NavTab; label: string; badge?: number; icon: React.ReactNode }[] = [
    ...(canSearch ? [{ id: "lookup" as const, label: "Search", icon: <SearchIcon width={15} height={15} /> }] : []),
    ...(canBatch ? [{ id: "batch" as const, label: "Batch", icon: <LayersIcon width={15} height={15} /> }] : []),
    ...(canTools ? [{ id: "pan" as const, label: "Tools", icon: <DocumentIcon width={15} height={15} /> }] : []),
    {
      id: "history",
      label: "History",
      badge: historyCount > 0 ? historyCount : undefined,
      icon: <HistoryIcon width={15} height={15} />,
    },
    {
      id: "saved",
      label: "Saved",
      badge: savedCount > 0 ? savedCount : undefined,
      icon: <BookmarkIcon width={15} height={15} />,
    },
    ...(showVaultTab
      ? [{ id: "vault" as const, label: "Vault", icon: <ArchiveIcon width={15} height={15} /> }]
      : []),
  ];

  const exploreMoreLinks = [
    { href: "/checkout", label: "Checkout / Top-Up" },
    { href: "/api-access", label: "API Key Studio" },
    { href: "/api-docs", label: "API Docs v1" },
    ...(showAccountLink ? [{ href: "/account", label: "Account & Devices" }] : []),
    { href: "/faq", label: "FAQ & Help" },
    { href: "/status", label: "System Status" },
    { href: "/privacy", label: "Privacy Policy" },
    { href: "/terms", label: "Terms of Use" },
  ];

  const anonMoreLinks = [
    { href: "/api-access", label: "API Key Studio" },
    { href: "/checkout", label: "Checkout / Top-Up" },
    { href: "/status", label: "System Status" },
    { href: "/privacy", label: "Privacy Policy" },
    { href: "/terms", label: "Terms of Use" },
  ];

  const mobilePageLinks = [
    { href: "/pricing", label: showUpgradeBtn ? "Plans & Upgrade" : "Plans & Passes" },
    ...exploreMoreLinks,
  ];

  const select = (tab: NavTab) => {
    onSelectTab(tab);
    setMobileOpen(false);
  };

  const hasWalletStats = creditsUsd !== null || (dailyFreeRemaining !== null && dailyFreeLimit !== null);

  return (
    <header className={`site-header slate-scope${header.hidden ? " header-hidden" : ""}`} onPointerEnter={header.cancelClose} onPointerLeave={header.pointerLeave}>
      {navPending && <div className="route-progress-bar" aria-hidden="true" />}
      <div className="header-inner">
        <button
          type="button"
          className="brand-btn"
          onClick={() => {
            setMobileOpen(false);
            if (onResetHome) onResetHome();
            else select("lookup");
          }}
          aria-label={`${BRAND.name} reset home`}
        >
          <BrandLockup />
        </button>

        {authenticated ? (
          <nav className="nav-links" aria-label="Primary">
            {navItems.filter(item => item.id === "lookup" || item.id === "pan").map((item) => (
              <button
                key={item.id}
                type="button"
                className="nav-tab-btn"
                aria-current={activeTab === item.id ? "page" : undefined}
                onClick={() => select(item.id)}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.badge !== undefined && (
                  <span
                    className="tabular-nums"
                    style={{
                      fontSize: "0.68rem",
                      padding: "0.04rem 0.36rem",
                      borderRadius: "999px",
                      backgroundColor: "rgba(169, 201, 213, 0.22)",
                      color: "#FFFCF5",
                    }}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            ))}

            <Link
              href="/pricing"
              className="nav-tab-btn"
              style={{ textDecoration: "none" }}
              onClick={() => setNavPending(true)}
            >
              <span>Plans</span>
            </Link>

            <Link href="/api-access" className="nav-tab-btn" onClick={() => setNavPending(true)}>API</Link>
            <NavMoreMenu
              items={exploreMoreLinks}
              ariaLabel="Platform pages"
              onNavigate={() => setNavPending(true)}
            />
          </nav>
        ) : (
          <nav className="nav-links" aria-label="Explore">
            <Link href="/pricing" className="nav-tab-btn" style={{ textDecoration: "none" }} onClick={() => setNavPending(true)}>
              <span>Plans</span>
            </Link>
            <Link href="/tools" prefetch={false} className="nav-tab-btn" style={{ textDecoration: "none" }} onClick={() => setNavPending(true)}>
              <span>Tools</span>
            </Link>
            <Link href="/api-docs" className="nav-tab-btn" style={{ textDecoration: "none" }} onClick={() => setNavPending(true)}>
              <span>API Docs</span>
            </Link>
            <Link href="/faq" className="nav-tab-btn" style={{ textDecoration: "none" }} onClick={() => setNavPending(true)}>
              <span>FAQ</span>
            </Link>
            <NavMoreMenu
              items={anonMoreLinks}
              ariaLabel="More pages"
              onNavigate={() => setNavPending(true)}
            />
          </nav>
        )}

        <div className="header-actions">
          {!authenticated && (
            <Link
              href="/checkout"
              prefetch={false}
              className="slate-btn"
              style={{ textDecoration: "none", borderColor: "var(--mist)", color: "var(--mist)" }}
              onClick={() => setNavPending(true)}
            >
              <span>Get Access</span>
            </Link>
          )}

          {authenticated && (
            <>
              <button
                type="button"
                className="slate-btn desktop-only"
                onClick={onOpenPalette}
                aria-label="Open command palette"
                title="Command palette (⌘K)"
              >
                <SearchIcon width={14} height={14} />
                <span className="kbd-badge">⌘K</span>
              </button>

              <button
                type="button"
                className="slate-btn desktop-only"
                aria-pressed={maskPii}
                onClick={onToggleMaskPii}
                title="Mask emails, phones & passwords for safe screen sharing"
              >
                <EyeMaskIcon masked={maskPii} width={15} height={15} />
                <span className="show-lg">{maskPii ? "Masked" : "Mask"}</span>
              </button>

              {(showAccountLink || hasWalletStats) && (
                <Link
                  href={showAccountLink ? "/account" : "/checkout?kind=topup"}
                  prefetch={false}
                  className="slate-btn font-mono tabular-nums"
                  onClick={() => setNavPending(true)}
                  style={{
                    textDecoration: "none",
                    borderColor: "rgba(169, 201, 213, 0.45)",
                    color: "var(--mist)",
                  }}
                  title={[
                    clientId ? `Client ${clientId}` : null,
                    dailyFreeRemaining !== null && dailyFreeLimit !== null
                      ? `Daily Free ${dailyFreeRemaining}/${dailyFreeLimit}`
                      : null,
                    creditsUsd !== null ? `Credits $${creditsUsd.toFixed(2)}` : null,
                    "Manage account, devices & top-ups",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                >
                  {creditsUsd !== null && dailyFreeRemaining !== null && dailyFreeLimit !== null ? (
                    <>
                      <span>${creditsUsd.toFixed(2)}</span>
                      <span className="hide-xs" style={{ opacity: 0.78 }}>
                        · {dailyFreeRemaining}/{dailyFreeLimit}
                      </span>
                    </>
                  ) : creditsUsd !== null ? (
                    <span>${creditsUsd.toFixed(2)}</span>
                  ) : dailyFreeRemaining !== null && dailyFreeLimit !== null ? (
                    <span>
                      Free {dailyFreeRemaining}/{dailyFreeLimit}
                    </span>
                  ) : (
                    <span>Account</span>
                  )}
                </Link>
              )}

              {hasAppKey && allowKeyModeToggle && (
                <button
                  type="button"
                  className="slate-btn desktop-only"
                  onClick={onToggleKeyMode}
                  title="Switch between Personal bot balance key and prepaid App key"
                >
                  <span className="status-dot" />
                  <span>{keyMode === "personal" ? "Main" : "App"}</span>
                </button>
              )}

              {authRequired && (
                <button
                  type="button"
                  className="slate-btn desktop-only"
                  onClick={() => {
                    setMobileOpen(false);
                    onLogout();
                  }}
                  aria-label="Log out"
                  title="Log out"
                >
                  <LogoutIcon width={15} height={15} />
                  <span>Logout</span>
                </button>
              )}
            </>
          )}

          <button
            type="button"
            className="slate-btn mobile-menu-toggle"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav-drawer"
            onPointerEnter={header.pointerOpen}
            onClick={header.toggle}
          >
            <span className="field-menu-lines" aria-hidden="true"><i /><i /></span>
          </button>
        </div>
      </div>

      <div className="mobile-drawer-collapse" data-open={mobileOpen ? "true" : "false"} aria-hidden={!mobileOpen}>
        <nav id="mobile-nav-drawer" className="mobile-drawer" aria-label="Mobile Navigation">
          {authenticated ? (
            <>
              {(clientId || hasWalletStats) && (
                <div
                  className="font-mono"
                  style={{
                    padding: "0.45rem 0.78rem",
                    fontSize: "0.74rem",
                    color: "var(--mist)",
                    borderBlockEnd: "1px solid var(--border-slate)",
                  }}
                >
                  {[
                    clientId || null,
                    dailyFreeRemaining !== null && dailyFreeLimit !== null
                      ? `Free ${dailyFreeRemaining}/${dailyFreeLimit}`
                      : null,
                    creditsUsd !== null ? `$${creditsUsd.toFixed(2)}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              )}

              <div className="mobile-drawer-section">Workspace</div>
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="nav-tab-btn"
                  style={{ justifyContent: "space-between", inlineSize: "100%" }}
                  aria-current={activeTab === item.id ? "page" : undefined}
                  onClick={() => select(item.id)}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                  {item.badge !== undefined && <span>{item.badge}</span>}
                </button>
              ))}

              <div className="mobile-drawer-section">Pages &amp; Account</div>
              {mobilePageLinks.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={false}
                  className="nav-tab-btn"
                  style={{ justifyContent: "space-between", inlineSize: "100%", textDecoration: "none" }}
                  onClick={() => setMobileOpen(false)}
                >
                  <span>{item.label}</span>
                </Link>
              ))}

              <div className="mobile-drawer-section">Controls</div>
              <button
                type="button"
                className="nav-tab-btn"
                style={{ justifyContent: "space-between", inlineSize: "100%" }}
                onClick={onToggleMaskPii}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
                  <EyeMaskIcon masked={maskPii} width={15} height={15} />
                  <span>{maskPii ? "PII Masked (Tap to Reveal)" : "Mask Sensitive PII"}</span>
                </span>
              </button>

              {hasAppKey && allowKeyModeToggle && (
                <button
                  type="button"
                  className="nav-tab-btn"
                  style={{ justifyContent: "space-between", inlineSize: "100%" }}
                  onClick={onToggleKeyMode}
                >
                  <span>Switch Key Mode (Current: {keyMode === "personal" ? "Main" : "App"})</span>
                </button>
              )}

              <button
                type="button"
                className="nav-tab-btn"
                style={{ justifyContent: "space-between", inlineSize: "100%" }}
                onClick={() => {
                  setMobileOpen(false);
                  onOpenPalette();
                }}
              >
                <span>Open Command Palette</span>
                <span className="kbd-badge">⌘K</span>
              </button>

              {authRequired && (
                <button
                  type="button"
                  className="nav-tab-btn"
                  style={{ justifyContent: "space-between", inlineSize: "100%", color: "#fca5a5" }}
                  onClick={() => {
                    setMobileOpen(false);
                    onLogout();
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
                    <LogoutIcon width={15} height={15} />
                    <span>Logout</span>
                  </span>
                </button>
              )}
            </>
          ) : (
            <>
              <Link href="/pricing" className="nav-tab-btn" style={{ inlineSize: "100%", textDecoration: "none" }} onClick={() => setMobileOpen(false)}>
                <span>Plans &amp; Passes</span>
              </Link>
              <Link href="/checkout" className="nav-tab-btn" style={{ inlineSize: "100%", textDecoration: "none" }} onClick={() => setMobileOpen(false)}>
                <span>Get Access / Checkout</span>
              </Link>
              <Link href="/tools" className="nav-tab-btn" style={{ inlineSize: "100%", textDecoration: "none" }} onClick={() => setMobileOpen(false)}>
                <span>Tools</span>
              </Link>
              <Link href="/api-docs" className="nav-tab-btn" style={{ inlineSize: "100%", textDecoration: "none" }} onClick={() => setMobileOpen(false)}>
                <span>API Docs</span>
              </Link>
              <Link href="/faq" className="nav-tab-btn" style={{ inlineSize: "100%", textDecoration: "none" }} onClick={() => setMobileOpen(false)}>
                <span>FAQ</span>
              </Link>
              <Link href="/status" className="nav-tab-btn" style={{ inlineSize: "100%", textDecoration: "none" }} onClick={() => setMobileOpen(false)}>
                <span>System Status</span>
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
