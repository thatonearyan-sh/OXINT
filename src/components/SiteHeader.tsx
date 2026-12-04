"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BrandLockup } from "./BrandLockup";
import { useFieldHeader } from "./useFieldHeader";
import type { SessionContext } from "@/lib/access-control";
import { LogoutIcon } from "./Icons";
import { NavMoreMenu } from "./NavMoreMenu";

interface SiteHeaderProps {
  session?: SessionContext;
  authRequired?: boolean;
}

export function SiteHeader({ session, authRequired = true }: SiteHeaderProps) {
  const pathname = usePathname();
  const header = useFieldHeader();
  const mobileOpen = header.open;
  const setMobileOpen = header.setOpen;
  const [loggingOut, setLoggingOut] = useState(false);
  const [navPending, setNavPending] = useState(false);
  const authenticated = Boolean(session?.authenticated);

  useEffect(() => {
    setNavPending(false);
  }, [pathname]);

  useEffect(() => {
    function onPageShow(e: PageTransitionEvent) {
      if (e.persisted) {
        window.location.reload();
      }
    }
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  const primaryLinks = [
    { href: "/", label: "Search", prefetch: false },
    { href: "/tools", label: "Tools", prefetch: false },
    { href: "/pricing", label: "Plans", prefetch: true },
    { href: "/api-access", label: "API", prefetch: false },
  ];

  const secondaryLinks = [
    { href: "/api-docs", label: "API Docs v1", prefetch: true },
    { href: "/checkout", label: "Checkout / Top-Up", prefetch: false },
    { href: "/faq", label: "FAQ & Help", prefetch: true },
    { href: "/status", label: "System Status", prefetch: true },
    { href: "/privacy", label: "Privacy Policy", prefetch: true },
    { href: "/terms", label: "Terms of Use", prefetch: true },
  ];

  const secondaryActive = secondaryLinks.some((item) => pathname?.startsWith(item.href));
  const signInHref = pathname && pathname !== "/" ? `/?next=${encodeURIComponent(pathname)}` : "/";

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    setMobileOpen(false);
    try {
      sessionStorage.removeItem("oxint_session_state_v1");
    } catch {
      // Ignore storage errors
    }
    try {
      await fetch("/api/auth", {
        method: "DELETE",
        credentials: "same-origin",
        cache: "no-store",
      });
    } catch {
      // Proceed cleanly even if offline
    }
    window.location.replace("/");
  }

  function resetStoredHomeTab() {
    try {
      const raw = sessionStorage.getItem("oxint_session_state_v1");
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        parsed.activeTab = "lookup";
        parsed.isBatch = false;
        sessionStorage.setItem("oxint_session_state_v1", JSON.stringify(parsed));
      }
    } catch {
      // Ignore storage errors
    }
  }

  return (
    <header className={`site-header slate-scope${header.hidden ? " header-hidden" : ""}`} onPointerEnter={header.cancelClose} onPointerLeave={header.pointerLeave}>
      {navPending && <div className="route-progress-bar" aria-hidden="true" />}
      <div className="header-inner">
        <Link
          href="/"
          prefetch={false}
          className="brand-btn"
          style={{ textDecoration: "none" }}
          onClick={() => {
            resetStoredHomeTab();
            if (pathname !== "/") setNavPending(true);
            else window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        >
          <BrandLockup />
        </Link>

        <nav className="nav-links" aria-label="Primary pages">
          {primaryLinks.map((item) => {
            const active = pathname === item.href || (item.href !== "/" && pathname?.startsWith(item.href));
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={item.prefetch}
                className="nav-tab-btn"
                aria-current={active ? "page" : undefined}
                style={{ textDecoration: "none" }}
                onClick={() => {
                  if (item.href === "/") resetStoredHomeTab();
                  if (pathname !== item.href) setNavPending(true);
                }}
              >
                <span>{item.label}</span>
              </Link>
            );
          })}

          <NavMoreMenu
            items={secondaryLinks}
            activePath={pathname}
            ariaLabel="More pages"
            isActive={secondaryActive}
            onNavigate={() => setNavPending(true)}
          />
        </nav>

        <div className="header-actions">
          {authenticated && (
            <Link
              href="/account"
              prefetch={false}
              className="slate-btn font-mono tabular-nums"
              style={{
                textDecoration: "none",
                borderColor: "rgba(169, 201, 213, 0.45)",
                color: "var(--mist)",
              }}
              title="Account, active devices & order history"
            >
              {session?.role === "key" && session.creditsUsd !== null ? (
                <>
                  <span>${session.creditsUsd.toFixed(2)}</span>
                  {session.dailyFreeRemaining !== null && session.dailyFreeEffectiveLimit !== null && (
                    <span className="hide-xs" style={{ opacity: 0.78 }}>
                      · {session.dailyFreeRemaining}/{session.dailyFreeEffectiveLimit}
                    </span>
                  )}
                </>
              ) : (
                <span>Account</span>
              )}
            </Link>
          )}

          {authenticated && authRequired ? (
            <button
              type="button"
              className="slate-btn desktop-only"
              disabled={loggingOut}
              onClick={() => void handleLogout()}
            >
              <LogoutIcon width={15} height={15} />
              <span>{loggingOut ? "..." : "Logout"}</span>
            </button>
          ) : !authenticated ? (
            <Link
              href={signInHref}
              prefetch={false}
              className="slate-btn"
              style={{ textDecoration: "none", borderColor: "var(--mist)", color: "var(--mist)" }}
            >
              Sign In
            </Link>
          ) : null}

          <button
            type="button"
            className="slate-btn mobile-menu-toggle"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            aria-controls="site-mobile-drawer"
            onPointerEnter={header.pointerOpen}
            onClick={header.toggle}
          >
            <span className="field-menu-lines" aria-hidden="true"><i /><i /></span>
          </button>
        </div>
      </div>

      <div className="mobile-drawer-collapse" data-open={mobileOpen ? "true" : "false"} aria-hidden={!mobileOpen}>
        <nav id="site-mobile-drawer" className="mobile-drawer" aria-label="Mobile pages">
          {[...primaryLinks, ...secondaryLinks].map((item) => (
            <Link
              key={item.href}
              href={item.href}
              prefetch={item.prefetch}
              tabIndex={mobileOpen ? 0 : -1}
              className="nav-tab-btn"
              style={{ justifyContent: "space-between", inlineSize: "100%", textDecoration: "none" }}
              aria-current={pathname === item.href ? "page" : undefined}
              onClick={() => {
                if (item.href === "/") resetStoredHomeTab();
                setMobileOpen(false);
                if (pathname !== item.href) setNavPending(true);
              }}
            >
              <span>{item.label}</span>
            </Link>
          ))}
          {authenticated && (
            <Link
              href="/account"
              prefetch={false}
              tabIndex={mobileOpen ? 0 : -1}
              className="nav-tab-btn"
              style={{ justifyContent: "space-between", inlineSize: "100%", textDecoration: "none" }}
              aria-current={pathname === "/account" ? "page" : undefined}
              onClick={() => {
                setMobileOpen(false);
                if (pathname !== "/account") setNavPending(true);
              }}
            >
              <span>Account &amp; Devices</span>
            </Link>
          )}
          {authenticated && authRequired && (
            <button
              type="button"
              tabIndex={mobileOpen ? 0 : -1}
              className="nav-tab-btn"
              disabled={loggingOut}
              style={{ justifyContent: "space-between", inlineSize: "100%", color: "#fca5a5" }}
              onClick={() => void handleLogout()}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
                <LogoutIcon width={15} height={15} />
                <span>{loggingOut ? "Signing out..." : "Logout"}</span>
              </span>
            </button>
          )}
        </nav>
      </div>
    </header>
  );
}
