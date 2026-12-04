import Link from "next/link";
import { CONTACT } from "@/lib/seo";
import { BrandLockup } from "./BrandLockup";
import { MobileBottomNav } from "./MobileBottomNav";
import { FooterColumnDrawer } from "./FooterColumnDrawer";
import type { NavTab } from "./Navbar";

interface SiteFooterProps {
  extraLeftSlot?: React.ReactNode;
  activeHomeTab?: NavTab;
  onHomeTabSelect?: (tab: NavTab) => void;
  onHomeReset?: () => void;
  hideMobileNav?: boolean;
}

export function SiteFooter({ extraLeftSlot, activeHomeTab, onHomeTabSelect, onHomeReset, hideMobileNav = false }: SiteFooterProps) {
  return <>
    <footer className={`site-footer-root premium-footer${hideMobileNav ? " footer-no-mobile-nav" : ""}`}>
      <img className="footer-hand footer-hand-left" src="/assets/field-notes/footer-hand-left.webp" alt="" aria-hidden="true" loading="lazy" />
      <img className="footer-hand footer-hand-right" src="/assets/field-notes/footer-hand-right.webp" alt="" aria-hidden="true" loading="lazy" />
      <div className="premium-footer-inner">
        <div className="premium-footer-top">
          <div className="premium-footer-about">
            <Link href="/" className="premium-footer-logo" aria-label="OXINT home"><BrandLockup tone="slate" /></Link>
            <p>Search records. Check details.<br />Build with the API.</p>
            <span className="premium-footer-kicker">FIELD NOTES / OXINT</span>
          </div>
          <nav className="premium-footer-group" aria-label="Platform links">
            <FooterColumnDrawer title="Platform"><Link href="/">Search console</Link><Link href="/tools">All tools</Link><Link href="/pricing">Plans &amp; passes</Link><Link href="/checkout">Checkout</Link><Link href="/account">Account &amp; devices</Link><Link href="/faq">Help &amp; FAQ</Link></FooterColumnDrawer>
          </nav>
          <nav className="premium-footer-group" aria-label="Developer and tool links">
            <FooterColumnDrawer title="Developers & tools"><Link href="/api-access">API key studio</Link><Link href="/api-docs">API documentation</Link><Link href="/tools/pan-decoder">PAN decoder</Link><Link href="/tools/ifsc-lookup">IFSC lookup</Link><Link href="/tools/pincode-lookup">Pincode lookup</Link><Link href="/tools/domain-dns">DNS &amp; RDAP</Link><Link href="/tools/ip-lookup">IP lookup</Link></FooterColumnDrawer>
          </nav>
          <nav className="premium-footer-group" aria-label="Support and policy links">
            <FooterColumnDrawer title="Support & policy"><a href={`mailto:${CONTACT.support}`}>{CONTACT.support}</a><a href={`mailto:${CONTACT.partner}`}>{CONTACT.partner}</a><a href={`mailto:${CONTACT.legal}`}>{CONTACT.legal}</a><Link href="/terms">Terms of use</Link><Link href="/privacy">Privacy notice</Link><Link href="/status">Service status</Link><Link href="/changelog">What’s new</Link><a href={CONTACT.telegramUrl} target="_blank" rel="noopener noreferrer">Telegram ↗</a></FooterColumnDrawer>
          </nav>

        </div>
        <div className="premium-footer-bottom"><span>© {new Date().getFullYear()} OXINT · oxint.in</span><span>Field Notes · Made for the curious</span>{extraLeftSlot && <div className="premium-footer-utilities slate-scope">{extraLeftSlot}</div>}</div>
      </div>
    </footer>
    {!hideMobileNav && <MobileBottomNav activeHomeTab={activeHomeTab} onHomeTabSelect={onHomeTabSelect} onHomeReset={onHomeReset} />}
  </>;
}
