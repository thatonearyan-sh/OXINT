"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { NavTab } from "./Navbar";
import { ArrowLeftIcon, DocumentIcon, HomeIcon, LayersIcon, UserIcon } from "./Icons";

interface MobileBottomNavProps {
  activeHomeTab?: NavTab;
  onHomeTabSelect?: (tab: NavTab) => void;
  onHomeReset?: () => void;
}

export function MobileBottomNav({
  activeHomeTab,
  onHomeTabSelect,
  onHomeReset,
}: MobileBottomNavProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [navPending, setNavPending] = useState(false);

  useEffect(() => {
    setNavPending(false);
  }, [pathname]);

  function handleBack() {
    if (pathname === "/" && activeHomeTab && activeHomeTab !== "lookup" && onHomeTabSelect) {
      onHomeTabSelect("lookup");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (typeof window !== "undefined" && window.history.length > 1) {
      window.history.back();
      return;
    }
    setNavPending(true);
    router.push("/");
  }

  function handleHomeClick(e: React.MouseEvent) {
    if (pathname === "/" && onHomeReset) {
      e.preventDefault();
      onHomeReset();
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (pathname !== "/") {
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
      setNavPending(true);
    }
  }

  const isHomeActive = pathname === "/" && (!activeHomeTab || activeHomeTab === "lookup");
  const isToolsActive = pathname.startsWith("/tools") || (pathname === "/" && activeHomeTab === "pan");
  const isPlansActive =
    pathname.startsWith("/pricing") || pathname.startsWith("/api-access") || pathname.startsWith("/checkout");
  const isAccountActive = pathname.startsWith("/account");

  return (
    <>
      {navPending && <div className="route-progress-bar" aria-hidden="true" />}
      <nav className="mobile-bottom-nav slate-scope" aria-label="Phone quick navigation">
        <button
          type="button"
          className="bottom-nav-btn"
          onClick={handleBack}
          aria-label="Go back"
        >
          <ArrowLeftIcon width={18} height={18} />
          <span>Back</span>
        </button>

        <Link
          href="/"
          prefetch={false}
          className="bottom-nav-btn"
          aria-current={isHomeActive ? "page" : undefined}
          onClick={handleHomeClick}
        >
          <HomeIcon width={18} height={18} />
          <span>Home</span>
        </Link>

        <Link
          href="/tools"
          prefetch={false}
          className="bottom-nav-btn"
          aria-current={isToolsActive ? "page" : undefined}
          onClick={() => {
            if (!pathname.startsWith("/tools")) setNavPending(true);
          }}
        >
          <DocumentIcon width={18} height={18} />
          <span>Tools</span>
        </Link>

        <Link
          href="/pricing"
          className="bottom-nav-btn"
          aria-current={isPlansActive ? "page" : undefined}
          onClick={() => {
            if (!pathname.startsWith("/pricing")) setNavPending(true);
          }}
        >
          <LayersIcon width={18} height={18} />
          <span>Plans</span>
        </Link>

        <Link
          href="/account"
          prefetch={false}
          className="bottom-nav-btn"
          aria-current={isAccountActive ? "page" : undefined}
          onClick={() => {
            if (!pathname.startsWith("/account")) setNavPending(true);
          }}
        >
          <UserIcon width={18} height={18} />
          <span>Account</span>
        </Link>
      </nav>
    </>
  );
}
