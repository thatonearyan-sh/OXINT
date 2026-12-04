import type { Metadata } from "next";
import { BRAND } from "./brand.ts";
import {
  API_RATE_LIMIT_WINDOWS,
  API_UNLIMITED_PLANS,
  PACKAGE_PLANS,
  TIME_PASS_PLANS,
} from "./offers.ts";

export function getSiteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://oxint.in").trim().replace(/\/$/, "");
}

export const CONTACT = {
  support: "support@oxint.in",
  legal: "legal@oxint.in",
  partner: "partner@oxint.in",
  abuse: "abuse@oxint.in",
  billing: "billing@oxint.in",
  telegramLabel: "t.me/thatonearyan",
  telegramUrl: "https://t.me/thatonearyan",
  apiBaseUrl: "https://oxint.vercel.app/api",
  docsUrl: "https://oxint.vercel.app/api-docs",
} as const;

export interface FaqItem {
  category: string;
  question: string;
  answer: string;
}

export const MAIN_FAQS: FaqItem[] = [
  {
    category: "Free Access & Getting Started",
    question: "How does a free OXINT account work?",
    answer:
      "Sign up with your name, email, and human check to get 5 free searches every day. Free accounts work on 1 device at a time with single-target lookups (up to 100 results per query) plus standalone verification tools.",
  },
  {
    category: "Free Access & Getting Started",
    question: "What does upgrading from Free to Paid unlock?",
    answer:
      "Paid Credit Packs ($9, $24, $59) and Time Passes ($14–$69) give you higher daily limits, multi-device logins (2 to 5 devices at once), deeper pulls up to 10,000 rows, Batch 25x multi-target queries, CSV/Markdown/creds.txt exports, and Developer API keys.",
  },
  {
    category: "Pricing & Credits",
    question: "How much does each paid search cost?",
    answer:
      "Standard single searches cost ~$0.0133 ($10.00 gives ~750 standard 100-result lookups). Queries with multiple keywords or higher result limits (500–10,000 rows) cost proportionally more. An exact cost estimate shows before you run credit lookups.",
  },
  {
    category: "Pricing & Credits",
    question: "Which is better: Credit Packs ($9–$59) or Unlimited Passes ($14–$69)?",
    answer:
      "Pick a Credit Pack if you search occasionally and want credits that never expire until used ($9 = $6 wallet + 10/day free, $24 = $18 wallet + 25/day free + Batch/Exports, $59 = $45 wallet + 60/day free). Pick an Unlimited Time Pass ($14–$69) if you search heavily every day and prefer predictable high daily fair-use limits.",
  },
  {
    category: "Pricing & Credits",
    question: "How do top-up bonuses work?",
    answer:
      "Minimum top-up is $5.00. Any top-up from $5.00 to $14.99 adds an instant +$0.50 bonus ($5 gives $5.50). Any top-up of $15.00 or more adds a flat +10% bonus ($15 gives $16.50, $75 gives $82.50).",
  },
  {
    category: "Unlimited Time Passes",
    question: "What is included in Weekly ($14), Monthly ($29), Yearly ($49), and Lifetime ($69) Passes?",
    answer:
      "Weekly ($14 / 7 days): 2 devices, 250 searches/day, 10x Batch. Monthly Pro ($29 / 30 days): 3 devices, 600/day, all 12 modules + 25x Batch + Exports. Yearly Pro ($49 / 365 days): 4 devices, 1,500/day, 10k depth, +$5 wallet credit, and 1 free metered API key slot. Lifetime Pass ($69 once): 5 devices permanently, 2,500/day, 10k depth, +$10 wallet credit, and 2 free metered API key slots.",
  },
  {
    category: "Unlimited Time Passes",
    question: "Can I upgrade my existing Client ID later without losing my passcode?",
    answer:
      "Yes. Sign in with your current passcode before visiting Checkout, or pick Upgrade on Pricing. New credits, higher daily limits, extra device slots, and unlocked Batch/Export scopes merge into your active Client ID while keeping the same passcode.",
  },
  {
    category: "Devices & History",
    question: "How many devices can stay logged in at the same time?",
    answer:
      "Free accounts allow 1 device; Core Recon & Weekly allow 2; Pro & Monthly allow 3; Agency & Yearly allow 4; Lifetime Pass allows 5 simultaneous logins. If you exceed your slot limit, signing in lets you replace the oldest session cleanly.",
  },
  {
    category: "Devices & History",
    question: "Do my search history and saved records sync across devices?",
    answer:
      "Yes. Your recent searches and bookmarked records (including investigator notes) save automatically to your account so opening OXINT on another phone or laptop loads your saved records.",
  },
  {
    category: "Crypto Payments & Recovery",
    question: "Which coins work on Checkout and which has the lowest network fee?",
    answer:
      "Checkout runs through OxaPay and supports USDT (TRC20, BEP20, TON, SOL, Polygon, ERC20), LTC, BTC, SOL, TON, TRX, and ETH. USDT on BEP20, TON, SOL, or TRC20 and LTC usually settle fastest with minimal fees.",
  },
  {
    category: "Crypto Payments & Recovery",
    question: "What happens if my crypto transfer arrives slightly short?",
    answer:
      "OxaPay invoices include a 5% automatic underpayment tolerance so small exchange rounding or minor price ticks still mark your order paid and activate your account.",
  },
  {
    category: "Crypto Payments & Recovery",
    question: "What if I close the checkout tab after paying?",
    answer:
      "After OxaPay confirms your payment, your purchase activates automatically. When email delivery is available, a receipt with your access details is sent to your checkout email. If you need help recovering your order, send your Order ID to support@oxint.in or t.me/thatonearyan.",
  },
  {
    category: "Developer API",
    question: "How do Metered ($1) and Unlimited ($40–$199) API keys work?",
    answer:
      "You can create API keys and choose which services each key can use. Metered keys cost $1 from your wallet (waived on Yearly/Lifetime free slots) and charge per API call from your account balance ($10 = 750 searches, $0.005 per successful unique enrichment item, $0.002 per tool request, at 1×). Unlimited API keys ($40/1M, $75/3M, $129/6M, $199/1Y) deduct zero per-call balance during their active duration.",
  },
  {
    category: "Developer API",
    question: "What are the REST API rate limits and endpoint URLs?",
    answer: `Requests run against ${CONTACT.apiBaseUrl}/v1/... (or /api/v1/...) with 4 simultaneous limits: ${API_RATE_LIMIT_WINDOWS.perSecond} req/sec, ${API_RATE_LIMIT_WINDOWS.perMinute} req/min, ${API_RATE_LIMIT_WINDOWS.perHour} req/hour, and ${API_RATE_LIMIT_WINDOWS.perDay.toLocaleString()} req/24h. Response headers show remaining limits for each window, and GET /v1/account never deducts rate quota.`,
  },
  {
    category: "Tools & Utilities",
    question: "Which verification tools are built in?",
    answer:
      "OXINT includes a PAN Card Decoder, RBI IFSC/MICR/RTGS Bank Checker, India Post Pincode Finder, Public IP Geolocation & ASN lookup, Domain DNS (A/MX/NS/TXT) + RDAP checker, and a Country/State/City Test Address Generator.",
  },
  {
    category: "Support, Legal & Direct Contact",
    question: "How do I reach support, legal notices, or reseller partnerships?",
    answer:
      "For billing or account help email support@oxint.in. For DMCA, takedown, or abuse notices email legal@oxint.in or abuse@oxint.in. For bulk reseller deals or custom limits email partner@oxint.in or message directly on Telegram at t.me/thatonearyan.",
  },
];

export interface SeoToolLandingSpec {
  slug: string;
  toolTab: "pan" | "ifsc" | "pincode" | "ip" | "domain" | "address";
  badge: string;
  title: string;
  h1: string;
  subtitle: string;
  description: string;
  keywords: string[];
  highlights: string[];
  faqs: { question: string; answer: string }[];
}

export const SEO_TOOL_PAGES: SeoToolLandingSpec[] = [
  {
    slug: "pan-decoder",
    toolTab: "pan",
    badge: "PAN Utility",
    title: "PAN Card Number Decoder & 4th-Character Tax Class Checker",
    h1: "PAN Card Decoder & Entity Classifier",
    subtitle: "Validate 10-character Indian PAN numbers, decode holder class (Individual, Company, HUF, Firm, Trust), and inspect tax structure notes.",
    description:
      "Free Indian PAN structure decoder and batch syntax validator. Check 4th-character holder class (P, C, H, F, A, T), fifth surname letter rules, and tax applicability.",
    keywords: ["PAN decoder", "PAN card checker", "4th character of PAN", "Indian PAN validation"],
    highlights: [
      "Supports all 10 official CBDT holder classifications (P, C, H, F, A, T, B, L, J, G)",
      "Batch-validate up to 50 PAN strings in browser or via POST /v1/tools",
      "Jump straight from a decoded PAN into OXINT archive search",
    ],
    faqs: [
      {
        question: "What does the 4th character of an Indian PAN card mean?",
        answer:
          "The 4th letter identifies the holder type: P for Individual, C for Company, H for Hindu Undivided Family (HUF), F for Partnership Firm, A for AOP, T for Trust, B for BOI, L for Local Authority, J for Artificial Juridical Person, and G for Government.",
      },
      {
        question: "Can I validate multiple PANs at once?",
        answer:
          "Yes — switch to Batch mode inside PAN Decoder or send an array of up to 50 strings to POST https://oxint.vercel.app/api/v1/tools.",
      },
    ],
  },
  {
    slug: "ifsc-lookup",
    toolTab: "ifsc",
    badge: "RBI Bank Verification",
    title: "IFSC Code Lookup — RBI Branch, MICR, NEFT & RTGS Checker",
    h1: "Indian Bank IFSC & Branch Lookup",
    subtitle: "Look up any 11-character RBI IFSC code for bank name, branch address, MICR code, city/state, UPI, IMPS, NEFT, and RTGS availability.",
    description:
      "Instant Indian Bank IFSC code lookup from RBI directory data. Check branch address, MICR code, district, contact, and RTGS/NEFT/UPI support.",
    keywords: ["IFSC code lookup", "RBI branch finder", "MICR code checker", "bank IFSC lookup API"],
    highlights: [
      "Look up available bank and branch details",
      "Shows NEFT, RTGS, IMPS, UPI flags and MICR code cleanly",
      "Available via API at POST https://oxint.vercel.app/api/v1/enrich",
    ],
    faqs: [
      {
        question: "How is a valid Indian IFSC code structured?",
        answer:
          "An IFSC code has 11 characters: the first 4 letters identify the bank, the 5th character is always 0, and the final 6 characters identify the exact bank branch.",
      },
    ],
  },
  {
    slug: "pincode-lookup",
    toolTab: "pincode",
    badge: "India Post Directory",
    title: "India Pincode Lookup — Post Offices, District & Delivery Circle",
    h1: "India Post Pincode Finder",
    subtitle: "Look up any 6-digit Indian pincode to inspect sub-post offices, delivery status, taluk, district, division, region, and state.",
    description:
      "Search any 6-digit India Post pincode for branch names, delivery status, division, region, and district mapping.",
    keywords: ["India pincode lookup", "India Post finder", "6 digit postal code directory", "pincode district lookup"],
    highlights: [
      "Lists all Branch Offices (BO) and Sub Offices (SO) under a pincode",
      "Displays delivery status, division, and postal circle",
      "Supports automated lookups via POST https://oxint.vercel.app/api/v1/enrich",
    ],
    faqs: [
      {
        question: "What do the digits in an Indian pincode represent?",
        answer:
          "Digit 1 sets the postal zone (1–8 regions, 9 Army Post), digit 2 is the sub-zone, digit 3 is the sorting district, and the last 3 digits identify the delivery post office.",
      },
    ],
  },
  {
    slug: "ip-lookup",
    toolTab: "ip",
    badge: "IP & Network Tool",
    title: "IP Geolocation, ASN & ISP Lookup Tool",
    h1: "IP Geo, ISP & ASN Lookup",
    subtitle: "Inspect public IPv4/IPv6 addresses for country, city coordinates, timezone, ISP name, Autonomous System Number (ASN), and historic exposure.",
    description:
      "Public IP geolocation and ASN checker. Inspect ISP organization, AS number, timezone, coordinates, and IP breach records.",
    keywords: ["IP geolocation lookup", "ASN lookup tool", "ISP owner IP checker", "IP lookup tool"],
    highlights: [
      "Blocks private RFC1918 and loopback ranges cleanly",
      "Shows ASN, ISP owner, timezone, and city coordinates",
      "Pivot directly into IP breach records from the result card",
    ],
    faqs: [
      {
        question: "Can I run IP lookups via API?",
        answer:
          "Yes — send POST https://oxint.vercel.app/api/v1/enrich with { type: 'ip', value: '8.8.8.8' } up to 3 req/s and 4,500 req/day.",
      },
    ],
  },
  {
    slug: "domain-dns",
    toolTab: "domain",
    badge: "DNS & Registration Tool",
    title: "Domain DNS Records (A, MX, NS, TXT) & RDAP WHOIS Checker",
    h1: "Domain DNS & RDAP Lookup",
    subtitle: "Inspect live authoritative DNS records (A, AAAA, MX, NS, TXT, CNAME) plus RDAP registrar status, creation date, and expiry.",
    description:
      "Free Domain DNS and RDAP WHOIS lookup. Inspect live MX mail hosts, SPF/DMARC TXT records, nameservers, and registrar expiry dates.",
    keywords: ["domain DNS lookup", "RDAP WHOIS checker", "MX SPF TXT inspector", "DNS checker"],
    highlights: [
      "Fetches live A, AAAA, MX, NS, TXT records alongside RDAP registration dates",
      "Spot active mail setups (Google Workspace, Microsoft 365, Zoho) and SPF/DMARC records",
      "Automatable via POST https://oxint.vercel.app/api/v1/enrich { type: 'domain' }",
    ],
    faqs: [
      {
        question: "How is RDAP different from old WHOIS?",
        answer:
          "RDAP returns structured HTTPS JSON directly from domain registries instead of inconsistent plain-text port-43 WHOIS output.",
      },
    ],
  },
  {
    slug: "address-generator",
    toolTab: "address",
    badge: "QA Test Data Tool",
    title: "Synthetic Address Generator — Country, State & City Fixtures",
    h1: "Test Address & Persona Generator",
    subtitle: "Generate region-matched street addresses, postal codes, phone numbers, and test names by Country (IN, US, UK, DE), State, and City.",
    description:
      "Developer QA tool for generating region-accurate test addresses, ZIP/PIN codes, and fixture profiles across India, US, UK, and Germany.",
    keywords: ["Indian test address generator", "US UK address test generator", "QA fixture address generator"],
    highlights: [
      "Clean Country → State → City filter dropdowns with valid postal formatting",
      "One-click Copy JSON or formatted address copy",
      "Scriptable via POST https://oxint.vercel.app/api/v1/tools { action: 'address' }",
    ],
    faqs: [
      {
        question: "Do generated addresses belong to real people?",
        answer:
          "No. Profiles and street details are synthesized fixtures formatted only for software QA and form validation testing.",
      },
    ],
  },
];

export function getSeoToolBySlug(slug: string): SeoToolLandingSpec | null {
  return SEO_TOOL_PAGES.find((t) => t.slug === slug) || null;
}

export function buildPageMetadata(opts: {
  title: string;
  description: string;
  path: string;
  keywords?: string[];
  noIndex?: boolean;
}): Metadata {
  const siteUrl = getSiteUrl();
  const canonicalUrl = opts.path === "/" ? siteUrl : `${siteUrl}${opts.path}`;
  return {
    title: opts.title,
    description: opts.description,
    ...(opts.keywords ? { keywords: opts.keywords } : {}),
    alternates: { canonical: canonicalUrl },
    openGraph: {
      type: "website",
      url: canonicalUrl,
      siteName: BRAND.name,
      title: `${opts.title} | ${BRAND.name}`,
      description: opts.description,
    },
    twitter: {
      card: "summary",
      title: `${opts.title} | ${BRAND.name}`,
      description: opts.description,
    },
    ...(opts.noIndex
      ? { robots: { index: false, follow: false } }
      : { robots: { index: true, follow: true } }),
  };
}

export function buildFaqJsonLd(items: { question: string; answer: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

export function buildSoftwareJsonLd() {
  const siteUrl = getSiteUrl();
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: BRAND.name,
    url: siteUrl,
    applicationCategory: "SecurityApplication",
    operatingSystem: "Web, REST API",
    description:
      "Multi-source lookup workspace with breach correlation, PAN/IFSC/Pincode checks, IP/DNS RDAP lookups, crypto passcodes, and REST API v1.",
    offers: [
      ...PACKAGE_PLANS.map((p) => ({
        "@type": "Offer",
        name: p.name,
        price: String(p.priceUsd),
        priceCurrency: "USD",
        url: `${siteUrl}/checkout?kind=package&plan=${p.id}`,
      })),
      ...TIME_PASS_PLANS.map((p) => ({
        "@type": "Offer",
        name: p.name,
        price: String(p.priceUsd),
        priceCurrency: "USD",
        url: `${siteUrl}/checkout?kind=pass&plan=${p.id}`,
      })),
      ...API_UNLIMITED_PLANS.map((p) => ({
        "@type": "Offer",
        name: p.name,
        price: String(p.priceUsd),
        priceCurrency: "USD",
        url: `${siteUrl}/checkout?kind=api_unlimited&plan=${p.id}`,
      })),
    ],
  };
}
