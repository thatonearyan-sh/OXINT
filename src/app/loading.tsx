import { BRAND } from "@/lib/brand";
import { BrandMark } from "@/components/Icons";

export default function Loading() {
  return (
    <div style={{ minBlockSize: "100dvh", display: "flex", flexDirection: "column" }}>
      <header className="site-header slate-scope">
        <div className="route-progress-bar" aria-hidden="true" />
        <div className="header-inner">
          <div className="brand-btn" style={{ cursor: "default" }}>
            <BrandMark tone="slate" size={28} />
            <span className="brand-title">{BRAND.name}</span>
          </div>
          <div className="skeleton-bar" style={{ inlineSize: "110px", blockSize: "28px", opacity: 0.2 }} />
        </div>
      </header>
      <main className="paper-scope" style={{ flex: 1, padding: "2rem max(1rem, 4%)" }}>
        <div style={{ maxInlineSize: "960px", marginInline: "auto", display: "grid", gap: "1rem" }}>
          <div className="skeleton-bar" style={{ blockSize: "34px", inlineSize: "48%" }} />
          <div className="ivory-card" style={{ padding: "1.4rem", display: "grid", gap: "0.85rem" }}>
            <div className="skeleton-bar" style={{ blockSize: "22px", inlineSize: "65%" }} />
            <div className="skeleton-bar" style={{ blockSize: "44px", inlineSize: "100%" }} />
            <div className="skeleton-bar" style={{ blockSize: "18px", inlineSize: "42%" }} />
          </div>
        </div>
      </main>
    </div>
  );
}
