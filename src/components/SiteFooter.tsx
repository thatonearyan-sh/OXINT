import Link from "next/link";
import { BRAND } from "@/lib/brand";
import { CONTACT } from "@/lib/seo";
import { FooterColumnDrawer } from "./FooterColumnDrawer";
import { BrandMark } from "./Icons";
import { MobileBottomNav } from "./MobileBottomNav";
import type { NavTab } from "./Navbar";

interface SiteFooterProps {
  extraLeftSlot?: React.ReactNode;
  activeHomeTab?: NavTab;
  onHomeTabSelect?: (tab: NavTab) => void;
  onHomeReset?: () => void;
}

export function SiteFooter({
  extraLeftSlot,
  activeHomeTab,
  onHomeTabSelect,
  onHomeReset,
}: SiteFooterProps) {
  return (
    <>
      <footer
        className="site-footer-root slate-scope"
        style={{
          backgroundColor: "var(--slate)",
          color: "rgba(255, 252, 245, 0.8)",
          padding: "clamp(1.65rem, 4vw, 2.4rem) max(1rem, 3%) 1.45rem",
          borderBlockStart: "1px solid var(--border-slate)",
        }}
      >
        <div
          style={{
            maxInlineSize: "1320px",
            marginInline: "auto",
            display: "grid",
            gap: "1.4rem",
          }}
        >
          <div className="footer-grid">
            <div style={{ display: "grid", gap: "0.6rem" }}>
              <Link
                href="/"
                prefetch={false}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.55rem",
                  color: "var(--ivory)",
                  textDecoration: "none",
                  width: "fit-content",
                }}
              >
                <BrandMark tone="slate" size={26} />
                <strong style={{ fontFamily: "var(--font-serif)", fontSize: "1.25rem", fontWeight: 500 }}>
                  {BRAND.name}
                </strong>
              </Link>
              <p style={{ margin: 0, fontSize: "0.8rem", lineHeight: 1.5, color: "rgba(255,252,245,0.7)", maxInlineSize: "34ch" }}>
                Phone, email, identity, and verification lookups alongside PAN, IFSC, Pincode, DNS, and REST APIs.
              </p>
              <span
                className="font-mono"
                style={{
                  fontSize: "0.7rem",
                  color: "var(--mist)",
                  padding: "0.22rem 0.58rem",
                  borderRadius: "999px",
                  border: "1px solid rgba(169, 201, 213, 0.28)",
                  justifySelf: "start",
                }}
              >
                Instant Crypto · API v1 Live
              </span>
            </div>

            <FooterColumnDrawer title="Platform">
              <Link href="/" prefetch={false} style={{ color: "var(--mist)", textDecoration: "none" }}>Search Console</Link>
              <Link href="/tools" prefetch={false} style={{ color: "rgba(255,252,245,0.8)", textDecoration: "none" }}>All Tools Hub</Link>
              <Link href="/pricing" style={{ color: "rgba(255,252,245,0.8)", textDecoration: "none" }}>Plans &amp; Passes</Link>
              <Link href="/checkout" prefetch={false} style={{ color: "rgba(255,252,245,0.8)", textDecoration: "none" }}>Crypto Checkout</Link>
              <Link href="/account" prefetch={false} style={{ color: "rgba(255,252,245,0.8)", textDecoration: "none" }}>Account &amp; Devices</Link>
              <Link href="/faq" style={{ color: "rgba(255,252,245,0.8)", textDecoration: "none" }}>Help &amp; FAQ</Link>
            </FooterColumnDrawer>

            <FooterColumnDrawer title="Developers & Tools">
              <Link href="/api-access" prefetch={false} style={{ color: "var(--mist)", textDecoration: "none" }}>API Key Studio</Link>
              <Link href="/api-docs" style={{ color: "rgba(255,252,245,0.8)", textDecoration: "none" }}>API Docs (api.oxint.in)</Link>
              <Link href="/tools/pan-decoder" style={{ color: "rgba(255,252,245,0.8)", textDecoration: "none" }}>PAN Card Decoder</Link>
              <Link href="/tools/ifsc-lookup" style={{ color: "rgba(255,252,245,0.8)", textDecoration: "none" }}>IFSC &amp; Pincode</Link>
              <Link href="/tools/domain-dns" style={{ color: "rgba(255,252,245,0.8)", textDecoration: "none" }}>DNS, RDAP &amp; IP Geo</Link>
            </FooterColumnDrawer>

            <FooterColumnDrawer title="Support & Policy">
              <a href={`mailto:${CONTACT.support}`} style={{ color: "var(--mist)", textDecoration: "none" }}>{CONTACT.support}</a>
              <a href={`mailto:${CONTACT.partner}`} style={{ color: "rgba(255,252,245,0.8)", textDecoration: "none" }}>{CONTACT.partner}</a>
              <a href={`mailto:${CONTACT.legal}`} style={{ color: "rgba(255,252,245,0.8)", textDecoration: "none" }}>{CONTACT.legal}</a>
              <Link href="/terms" style={{ color: "rgba(255,252,245,0.8)", textDecoration: "none" }}>Terms of Use</Link>
              <Link href="/privacy" style={{ color: "rgba(255,252,245,0.8)", textDecoration: "none" }}>Privacy Notice</Link>
              <Link href="/status" style={{ color: "rgba(255,252,245,0.8)", textDecoration: "none" }}>Service Status</Link>
            </FooterColumnDrawer>
          </div>

          <div className="footer-bottom">
            <div style={{ display: "flex", gap: "0.75rem", alignItems: "center", flexWrap: "wrap" }}>
              <span>© {new Date().getFullYear()} {BRAND.name} · oxint.in</span>
              <a
                href={CONTACT.telegramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="slate-btn font-mono"
                style={{
                  color: "var(--mist)",
                  textDecoration: "none",
                  padding: "0.22rem 0.62rem",
                  minBlockSize: "28px",
                  fontSize: "0.74rem",
                  borderRadius: "999px",
                  borderColor: "rgba(169, 201, 213, 0.35)",
                }}
              >
                {CONTACT.telegramLabel}
              </a>
              {extraLeftSlot}
            </div>
            <span className="font-mono" style={{ color: "var(--mist)", fontSize: "0.73rem" }}>
              $10 = 750 lookups · Instant Crypto Settlement
            </span>
          </div>
        </div>
      </footer>

      <MobileBottomNav
        activeHomeTab={activeHomeTab}
        onHomeTabSelect={onHomeTabSelect}
        onHomeReset={onHomeReset}
      />
    </>
  );
}
