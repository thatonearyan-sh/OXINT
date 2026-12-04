import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { BRAND } from "@/lib/brand";
import { buildSoftwareJsonLd, getSiteUrl } from "@/lib/seo";
import "./globals.css";
import "./field-notes.css";

const siteUrl = getSiteUrl();
const googleVerification = (process.env.GOOGLE_SITE_VERIFICATION || "").trim();

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: `${BRAND.name} — Breach Search, Verification Tools & REST API`,
    template: `%s | ${BRAND.name}`,
  },
  description:
    "Search breach indexes, phone numbers, emails, and user IDs alongside PAN/IFSC/Pincode verification, IP/DNS RDAP tools, and REST API v1.",
  keywords: [
    "OXINT",
    "OSINT search",
    "breach correlation",
    "PAN card decoder",
    "IFSC code lookup",
    "India pincode finder",
    "IP ASN lookup",
    "RDAP DNS lookup",
    "developer OSINT API",
  ],
  alternates: {
    canonical: siteUrl,
  },
  ...(googleVerification ? { verification: { google: googleVerification } } : {}),
  openGraph: {
    type: "website",
    url: siteUrl,
    siteName: BRAND.name,
    title: `${BRAND.name} — Intelligence Search, Tools & Developer API`,
    description: BRAND.tagline,
  },
  twitter: {
    card: "summary",
    title: BRAND.name,
    description: BRAND.tagline,
  },
  robots: {
    index: true,
    follow: true,
  },
  icons: {
    icon: "/assets/brand/ocean-tool-favicon.svg",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#233440",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const softwareJsonLd = buildSoftwareJsonLd();

  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,400&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap"
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(softwareJsonLd) }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
