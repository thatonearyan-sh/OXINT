"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { OfferId } from "@/lib/offers";

import { PanAnalyzerView } from "./PanAnalyzerView";

interface ToolsHubViewProps {
  authenticated: boolean;
  authRequired: boolean;
  role: "anon" | "root" | "std" | "key";
  allowedOffers: OfferId[];
  initialTool?: string;
}

export function ToolsHubView({
  authenticated,
  authRequired,
  role,
  allowedOffers,
  initialTool,
}: ToolsHubViewProps) {
  const router = useRouter();
  const isLocked = authRequired && !authenticated;
  const returnTo = initialTool ? `/tools?tool=${encodeURIComponent(initialTool)}` : "/tools";
  const signInHref = `/?next=${encodeURIComponent(returnTo)}`;
  const signupHref = `/?signup=1&next=${encodeURIComponent(returnTo)}`;
  const tools = [
    ["PAN decoder", "Check PAN format and holder class in single or batch mode.", "pan"],
    ["IFSC lookup", "Find bank, branch and MICR details from an IFSC.", "ifsc"], ["Pincode lookup", "Find post offices and postal circles by Indian PIN.", "pincode"],
    ["IP lookup", "Explore approximate IP location, ISP and network.", "ip"], ["Domain DNS", "Inspect DNS records and available registration details.", "domain"],
    ["SSL certificate", "Check a public domain’s certificate and expiry.", "ssl"],
    ["Address generator", "Create synthetic addresses for development and testing.", "address"]
  ] as const;

  return (
    <section className="paper-scope" style={{ padding: "2rem max(1rem, 3%) 4rem" }}>
      <div style={{ maxInlineSize: "1260px", marginInline: "auto", display: "grid", gap: "1.5rem" }}>
        {isLocked ? (
          <div className="field-tools-page">
            <div className="field-tools-masthead">
              <div><p className="field-eyebrow">03 / The field kit</p><h1>Look closer.</h1><p>Tools for identifiers, networks and test data.</p><div className="field-inline-actions"><Link href={signInHref} className="pine-submit-btn">Sign in →</Link><Link href={signupHref} className="paper-btn">Create account</Link><Link href="/pricing" className="paper-btn">Plans</Link></div></div>
              <img src="/assets/field-notes/wayfinding.webp" alt="Illustrated signpost overlooking a network of islands" />
            </div>
            <div className="field-tools-grid">{tools.map(([name,desc,id],index) => <Link key={id} className="field-tool" href={`/?next=${encodeURIComponent(`/tools?tool=${id}`)}`}><span>FIELD TOOL / {String(index+1).padStart(2,"0")}</span><h2>{name}</h2><p>{desc}</p><b aria-hidden="true">↗</b></Link>)}</div>
            <p className="field-tool-note">Sign in to use the tools. Access depends on your plan. Format checks do not verify ownership or identity.</p>
          </div>
        ) : (
          <PanAnalyzerView
            initialTool={initialTool}
            allowedOffers={role === "key" ? allowedOffers : undefined}
            onCrossCheckArchive={(targetQuery, preferredMode) => {
              const mode = preferredMode ?? "smart";
              router.push(`/?q=${encodeURIComponent(targetQuery)}&mode=${encodeURIComponent(mode)}&tab=lookup`);
            }}
          />
        )}
      </div>
    </section>
  );
}
