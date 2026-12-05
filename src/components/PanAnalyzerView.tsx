"use client";

import { userFacingError } from "@/lib/user-facing-error";

import { useEffect, useMemo, useRef, useState } from "react";
import { ADDRESS_COUNTRIES, generateSyntheticAddresses, type GeneratedAddress } from "@/lib/address-gen";
import { analyzeGstin, analyzeUpi, analyzeVehicleRc } from "@/lib/india-tools";
import type { OfferId } from "@/lib/offers";
import { analyzePan, AY_REFERENCE_ITEMS, HOLDER_TYPES, type PanParseOutcome } from "@/lib/pan";
import { CleanSelect } from "./CleanSelect";
import { ChevronDownIcon, CloseIcon, CopyIcon, DocumentIcon, GlobeIcon, LayersIcon, LocationIcon, PivotIcon, SearchIcon } from "./Icons";

export type ToolboxTab = "pan" | "gstin" | "upi" | "rc" | "ifsc" | "pincode" | "ip" | "domain" | "ssl" | "ssl" | "address";

// Future utility toggles: keep implementations intact and toggle visibility here.
export const ENABLED_TOOLS: Record<ToolboxTab, boolean> = {
  pan: true,
  ifsc: true,
  pincode: true,
  ip: true,
  domain: true,
  ssl: true,
  address: true,
  gstin: false,
  upi: false,
  rc: false,
};

function offerRequiredForTool(tab: ToolboxTab): OfferId | null {
  if (tab === "pan") return "pan_decoder";
  if (tab === "ifsc" || tab === "pincode") return "bank_post";
  if (tab === "ip") return "ip_leak";
  if (tab === "domain" || tab === "ssl") return "domain_dns";
  if (tab === "address") return "address_gen";
  return null;
}

interface PanAnalyzerViewProps {
  initialPan?: string;
  initialTool?: string;
  allowedOffers?: OfferId[];
  onCrossCheckArchive: (query: string, mode?: "smart" | "exact" | "raw") => void;
}

const TOOL_TABS: { id: ToolboxTab; label: string; offline: boolean; placeholder: string; samples: { label: string; value: string }[] }[] = [
  {
    id: "pan",
    label: "PAN",
    offline: true,
    placeholder: "ABCPD1234E",
    samples: [
      { label: "Individual (P)", value: "ABCPD1234E" },
      { label: "Company (C)", value: "AABCC4321Z" },
      { label: "HUF (H)", value: "AAAHA5566B" },
      { label: "Firm (F)", value: "AAAFF7711M" },
      { label: "Trust (T)", value: "AAATT9988K" },
    ],
  },
  {
    id: "gstin",
    label: "GSTIN",
    offline: true,
    placeholder: "27AABCU9603R1ZM",
    samples: [
      { label: "Maharashtra (27)", value: "27AABCU9603R1ZM" },
      { label: "Delhi (07)", value: "07AAACB5343E1Z8" },
      { label: "Karnataka (29)", value: "29AAACG0569P1Z9" },
    ],
  },
  {
    id: "upi",
    label: "UPI",
    offline: true,
    placeholder: "9876543210@ybl",
    samples: [
      { label: "PhonePe Mobile", value: "9876543210@ybl" },
      { label: "GPay Axis", value: "aryan.sharma@okaxis" },
      { label: "Paytm", value: "store@paytm" },
      { label: "BHIM NPCI", value: "user@upi" },
    ],
  },
  {
    id: "rc",
    label: "Vehicle RC",
    offline: true,
    placeholder: "MH01AB1234 or 22BH1234AB",
    samples: [
      { label: "Mumbai South", value: "MH01E1234" },
      { label: "Delhi Rohini", value: "DL08CAB9901" },
      { label: "BH Series", value: "22BH1234AB" },
      { label: "Bengaluru", value: "KA01MR4455" },
    ],
  },
  {
    id: "ifsc",
    label: "IFSC",
    offline: false,
    placeholder: "SBIN0001234",
    samples: [
      { label: "SBI", value: "SBIN0000691" },
      { label: "HDFC", value: "HDFC0000001" },
      { label: "ICICI", value: "ICIC0000002" },
    ],
  },
  {
    id: "pincode",
    label: "Pincode",
    offline: false,
    placeholder: "110001",
    samples: [
      { label: "New Delhi", value: "110001" },
      { label: "Mumbai", value: "400001" },
      { label: "Bengaluru", value: "560001" },
    ],
  },
  {
    id: "ip",
    label: "IP Geo",
    offline: false,
    placeholder: "8.8.8.8",
    samples: [
      { label: "Google DNS", value: "8.8.8.8" },
      { label: "Cloudflare", value: "1.1.1.1" },
    ],
  },
  {
    id: "domain",
    label: "Domain DNS",
    offline: false,
    placeholder: "cloudflare.com",
    samples: [
      { label: "cloudflare.com", value: "cloudflare.com" },
      { label: "vercel.com", value: "vercel.com" },
    ],
  },
  { id: "ssl", label: "SSL certificate", offline: false, placeholder: "example.org", samples: [{ label: "example.org", value: "example.org" }] },
  {
    id: "address",
    label: "Address Gen",
    offline: true,
    placeholder: "",
    samples: [],
  },
];

export function PanAnalyzerView({
  initialPan = "ABCPD1234E",
  initialTool,
  allowedOffers,
  onCrossCheckArchive,
}: PanAnalyzerViewProps) {
  const validInitialTool =
    initialTool &&
    initialTool in ENABLED_TOOLS &&
    ENABLED_TOOLS[initialTool as ToolboxTab]
      ? (initialTool as ToolboxTab)
      : "pan";
  const [tool, setTool] = useState<ToolboxTab>(validInitialTool);
  const [batchMode, setBatchMode] = useState(false);

  const [panInput, setPanInput] = useState(initialPan);
  const [batchText, setBatchText] = useState("ABCPD1234E\nAABCC4321Z\nINVALID123");

  const [gstInput, setGstInput] = useState("27AABCU9603R1ZM");
  const [upiInput, setUpiInput] = useState("9876543210@ybl");
  const [rcInput, setRcInput] = useState("MH01E1234");
  const [ifscInput, setIfscInput] = useState("SBIN0000691");
  const [pinInput, setPinInput] = useState("110001");
  const [ipInput, setIpInput] = useState("8.8.8.8");
  const [domainInput, setDomainInput] = useState("cloudflare.com");

  // Country -> State -> City synthetic address generator state
  const [addrCountry, setAddrCountry] = useState("IN");
  const [addrState, setAddrState] = useState("Maharashtra");
  const [addrCity, setAddrCity] = useState("Mumbai");
  const [addrCount, setAddrCount] = useState(1);
  const [addrStateFilter, setAddrStateFilter] = useState("");
  const [addrCityFilter, setAddrCityFilter] = useState("");
  const [generatedAddresses, setGeneratedAddresses] = useState<GeneratedAddress[]>([]);
  useEffect(() => {
    setGeneratedAddresses(generateSyntheticAddresses({ countryCode: "IN", stateName: "Maharashtra", cityName: "Mumbai", count: 1 }));
  }, []);

  const [enrichLoading, setEnrichLoading] = useState(false);
  const [enrichError, setEnrichError] = useState<string | null>(null);
  const [enrichCacheHit, setEnrichCacheHit] = useState(false);
  const [enrichResult, setEnrichResult] = useState<Record<string, unknown> | null>(null);

  const [copied, setCopied] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const workbenchRef = useRef<HTMLDivElement | null>(null);
  const prevInitialPanRef = useRef(initialPan);

  const allowedKey = allowedOffers ? allowedOffers.join(",") : "__all__";
  const visibleToolTabs = useMemo(() => {
    const allowedSet = allowedKey === "__all__" ? null : new Set(allowedKey.split(","));
    return TOOL_TABS.filter((t) => {
      if (!ENABLED_TOOLS[t.id]) return false;
      if (!allowedSet) return true;
      const req = offerRequiredForTool(t.id);
      return req ? allowedSet.has(req) : true;
    });
  }, [allowedKey]);

  const activeTool: ToolboxTab =
    visibleToolTabs.find((t) => t.id === tool)?.id || visibleToolTabs[0]?.id || "pan";

  useEffect(() => {
    setPanInput(initialPan);
    if (prevInitialPanRef.current !== initialPan) {
      prevInitialPanRef.current = initialPan;
      if (visibleToolTabs.some((t) => t.id === "pan")) {
        setTool("pan");
      }
      setBatchMode(false);
    }
  }, [initialPan, visibleToolTabs]);

  const currentCountrySpec = useMemo(
    () => ADDRESS_COUNTRIES.find((c) => c.code === addrCountry) || ADDRESS_COUNTRIES[0],
    [addrCountry]
  );
  const currentStateSpec = useMemo(
    () => currentCountrySpec.states.find((s) => s.state === addrState) || currentCountrySpec.states[0],
    [currentCountrySpec, addrState]
  );

  const singleOutcome: PanParseOutcome = useMemo(() => analyzePan(panInput), [panInput]);
  const gstOutcome = useMemo(() => analyzeGstin(gstInput), [gstInput]);
  const upiOutcome = useMemo(() => analyzeUpi(upiInput), [upiInput]);
  const rcOutcome = useMemo(() => analyzeVehicleRc(rcInput), [rcInput]);

  const batchOutcomes: PanParseOutcome[] = useMemo(() => {
    const lines = batchText
      .split(/[\r\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 50);
    return lines.map((line) => analyzePan(line));
  }, [batchText]);

  const currentTabMeta = visibleToolTabs.find((t) => t.id === activeTool) || visibleToolTabs[0] || TOOL_TABS[0];

  const liveValue =
    activeTool === "pan"
      ? panInput
      : activeTool === "gstin"
        ? gstInput
        : activeTool === "upi"
          ? upiInput
          : activeTool === "rc"
            ? rcInput
            : activeTool === "ifsc"
              ? ifscInput
              : activeTool === "pincode"
                ? pinInput
                : activeTool === "ip"
                  ? ipInput
                  : domainInput;

  function setLiveValue(val: string) {
    if (activeTool === "pan") setPanInput(val.toUpperCase());
    else if (activeTool === "gstin") setGstInput(val.toUpperCase());
    else if (activeTool === "upi") setUpiInput(val.toLowerCase());
    else if (activeTool === "rc") setRcInput(val.toUpperCase());
    else if (activeTool === "ifsc") setIfscInput(val.toUpperCase());
    else if (activeTool === "pincode") setPinInput(val.replace(/\D/g, "").slice(0, 6));
    else if (activeTool === "ip") setIpInput(val.trim());
    else setDomainInput(val.trim());
  }

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied((p) => (p === key ? null : p)), 1300);
    } catch {
      // Ignore
    }
  }

  function downloadAddresses(format: "csv" | "json") {
    const fields: (keyof GeneratedAddress)[] = ["fullName", "streetAddress", "locality", "city", "state", "stateCode", "postalCode", "country", "countryCode", "phone", "dob"];
    const csvCell = (value: string) => `"${value.replace(/"/g, '""')}"`;
    const content = format === "json" ? JSON.stringify(generatedAddresses, null, 2) : [fields.join(","), ...generatedAddresses.map(a => fields.map(key => csvCell(a[key])).join(","))].join("\n");
    const url = URL.createObjectURL(new Blob([content], { type: format === "json" ? "application/json" : "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = `oxint-test-addresses.${format}`;
    document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function runNetworkEnrich(kind: "ifsc" | "pincode" | "ip" | "domain" | "ssl", value: string) {
    const clean = value.trim();
    if (!clean) return;
    setEnrichLoading(true);
    setEnrichError(null);
    setEnrichResult(null);
    try {
      const res = await fetch("/api/enrich", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: kind, value: clean }),
      });
      const text = await res.text();
      let data: { ok?: boolean; error?: string; cached?: boolean; result?: Record<string, unknown> } = {};
      try {
        data = JSON.parse(text);
      } catch {
        data = {};
      }
      if (!res.ok || !data.ok || !data.result) {
        setEnrichError(userFacingError(data.error, "Could not complete the lookup. Please try again.", res.status));
        return;
      }
      setEnrichCacheHit(Boolean(data.cached));
      setEnrichResult(data.result);
    } catch {
      setEnrichError("Could not complete the lookup. Check your connection and try again.");
    } finally {
      setEnrichLoading(false);
    }
  }

  function handleToolSelect(nextTool: ToolboxTab) {
    setTool(nextTool);
    setEnrichError(null);
    setEnrichResult(null);
    if (nextTool !== "pan") setBatchMode(false);
    if (typeof window !== "undefined" && window.innerWidth < 768 && workbenchRef.current) {
      requestAnimationFrame(() => {
        const rect = workbenchRef.current?.getBoundingClientRect();
        if (rect && rect.top > window.innerHeight * 0.65) {
          workbenchRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      });
    }
  }

  const analysis = singleOutcome.analysis;

  return (
    <section className="paper-scope" style={{ display: "grid", gap: "1.4rem" }}>
      {/* Header + Tool Selector */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.75rem",
        }}
      >
        <div style={{ display: "flex", alignItems: "baseline", gap: "0.65rem", flexWrap: "wrap" }}>
          <h2 style={{ margin: 0, fontSize: "clamp(1.45rem, 2.8vw, 1.85rem)", fontWeight: 500 }}>
            Tools
          </h2>
          <span className="font-mono" style={{ fontSize: "0.76rem", color: "var(--pine)", fontWeight: 600 }}>
            {currentTabMeta.offline ? "Offline ($0)" : "Lookup"}
          </span>
        </div>

        {activeTool === "pan" && (
          <div className="paper-tab-bar" role="tablist" aria-label="PAN mode" style={{ paddingBottom: 0 }}>
            <button
              type="button"
              role="tab"
              aria-selected={!batchMode}
              className="paper-tab-btn"
              onClick={() => setBatchMode(false)}
            >
              <DocumentIcon width={14} height={14} />
              <span>Single</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={batchMode}
              className="paper-tab-btn"
              onClick={() => setBatchMode(true)}
            >
              <LayersIcon width={14} height={14} />
              <span>Batch (50)</span>
            </button>
          </div>
        )}
      </div>

      {/* Visible All-Tools Selector Grid (Zero hidden horizontal scrolling) */}
      <div className="tools-selector-grid" role="tablist" aria-label="Toolbox utilities">
        {visibleToolTabs.map((t) => {
          const selected = activeTool === t.id;
          const metaMap: Record<ToolboxTab, { subtitle: string; icon: React.ReactNode }> = {
            pan: { subtitle: "Read the format and holder class; check single or batch entries.", icon: <DocumentIcon width={16} height={16} /> },
            ifsc: { subtitle: "Look up a bank branch, address and MICR from an IFSC.", icon: <GlobeIcon width={16} height={16} /> },
            pincode: { subtitle: "Find post offices, district and postal circle for an Indian PIN.", icon: <LocationIcon width={16} height={16} /> },
            ip: { subtitle: "Explore approximate location, network, ISP and ASN for an IP.", icon: <PivotIcon width={16} height={16} /> },
            domain: { subtitle: "Inspect DNS records and available domain registration details.", icon: <GlobeIcon width={16} height={16} /> },
            ssl: { subtitle: "Inspect a public domain certificate and its expiry.", icon: <GlobeIcon width={16} height={16} /> },
            address: { subtitle: "Generate synthetic addresses for development and testing.", icon: <LayersIcon width={16} height={16} /> },
            gstin: { subtitle: "State & PAN check", icon: <DocumentIcon width={16} height={16} /> },
            upi: { subtitle: "PSP & handle lookup", icon: <GlobeIcon width={16} height={16} /> },
            rc: { subtitle: "RTO & BH registration", icon: <LayersIcon width={16} height={16} /> },
          };
          const meta = metaMap[t.id];
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={selected}
              className="ivory-card tool-selector-card"
              onClick={() => handleToolSelect(t.id)}
            >
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0.3rem", minWidth: 0 }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", minWidth: 0, color: selected ? "var(--pine)" : "var(--slate)" }}>
                  {meta.icon}
                  <strong style={{ fontSize: "0.85rem", minWidth: 0 }}>{t.label}</strong>
                </span>
                <span
                  className="font-mono"
                  style={{
                    fontSize: "0.6rem",
                    fontWeight: 700,
                    padding: "0.08rem 0.36rem",
                    borderRadius: "999px",
                    backgroundColor: selected ? "var(--pine)" : "rgba(46, 68, 61, 0.1)",
                    color: selected ? "var(--ivory)" : "var(--pine)",
                    flexShrink: 0,
                  }}
                >
                  {t.offline ? "Offline" : "Live"}
                </span>
              </div>
              <span style={{ fontSize: "0.72rem", color: "var(--slate-muted)", lineHeight: 1.35, textAlign: "left" }}>
                {meta.subtitle}
              </span>
            </button>
          );
        })}
      </div>

      <div id="tool-workbench" ref={workbenchRef} style={{ display: "grid", gap: "1.25rem" }}><div className="tool-workbench-heading"><span>YOUR WORKBENCH / {currentTabMeta.offline ? "OFFLINE" : "REGISTRY LOOKUP"}</span><h3>{currentTabMeta.label}</h3><p>Choose a sample or enter your own details below.</p></div>
      {/* Shared Single-Tool Input Card (except PAN batch & Address Gen) */}
      {activeTool !== "address" && !(activeTool === "pan" && batchMode) && (
        <div className="ivory-card" style={{ padding: "1.25rem 1.4rem" }}>
          <div className="chip-row" style={{ marginBlockEnd: "0.9rem" }}>
            {currentTabMeta.samples.map((s) => (
              <button
                key={s.value}
                type="button"
                className="chip-btn"
                aria-pressed={liveValue.trim().toUpperCase() === s.value.toUpperCase()}
                onClick={() => {
                  setLiveValue(s.value);
                  inputRef.current?.focus();
                  if (!currentTabMeta.offline) {
                    void runNetworkEnrich(activeTool as "ifsc" | "pincode" | "ip" | "domain" | "ssl", s.value);
                  }
                }}
              >
                <span>{s.label}</span>
              </button>
            ))}
          </div>

          <form
            className="search-input-wrap is-single"
            onSubmit={(e) => {
              e.preventDefault();
              if (!currentTabMeta.offline) {
                void runNetworkEnrich(activeTool as "ifsc" | "pincode" | "ip" | "domain" | "ssl", liveValue);
              }
            }}
          >
            <div className="input-slot">
              <input
                ref={inputRef}
                type="text"
                className={`ivory-input font-mono ${liveValue ? "has-clear" : ""}`}
                placeholder={currentTabMeta.placeholder}
                aria-label={`${currentTabMeta.label} input`}
                value={liveValue}
                onChange={(e) => setLiveValue(e.target.value)}
                style={{ fontSize: "1rem", letterSpacing: "0.04em" }}
              />
              {liveValue && (
                <span className="input-actions">
                  <button
                    type="button"
                    className="input-icon-btn"
                    aria-label="Clear input"
                    onClick={() => {
                      setLiveValue("");
                      inputRef.current?.focus();
                    }}
                  >
                    <CloseIcon width={15} height={15} />
                  </button>
                </span>
              )}
            </div>

            {!currentTabMeta.offline ? (
              <button type="submit" className="pine-submit-btn" disabled={enrichLoading}>
                <GlobeIcon width={16} height={16} />
                <span>{enrichLoading ? "Fetching..." : "Lookup"}</span>
              </button>
            ) : activeTool === "pan" && analysis ? (
              <button
                type="button"
                className="pine-submit-btn"
                onClick={() => onCrossCheckArchive(analysis.pan)}
              >
                <SearchIcon width={16} height={16} />
                <span>Search Leaks</span>
              </button>
            ) : activeTool === "gstin" && gstOutcome.ok ? (
              <button
                type="button"
                className="pine-submit-btn"
                onClick={() => onCrossCheckArchive(gstOutcome.pan)}
              >
                <SearchIcon width={16} height={16} />
                <span>Search Embedded PAN</span>
              </button>
            ) : activeTool === "upi" && upiOutcome.ok && upiOutcome.mobileCandidate ? (
              <button
                type="button"
                className="pine-submit-btn"
                onClick={() => onCrossCheckArchive(upiOutcome.mobileCandidate!)}
              >
                <SearchIcon width={16} height={16} />
                <span>Search Mobile Leaks</span>
              </button>
            ) : activeTool === "rc" && rcOutcome.ok ? (
              <button
                type="button"
                className="pine-submit-btn"
                onClick={() => onCrossCheckArchive(rcOutcome.raw)}
              >
                <SearchIcon width={16} height={16} />
                <span>Search Plate Leaks</span>
              </button>
            ) : null}
          </form>
        </div>
      )}

      {/* ──────────── PAN VIEW ──────────── */}
      {activeTool === "pan" && (!batchMode ? (
        !singleOutcome.ok || !analysis ? (
          <div className="ivory-card" role="alert" style={{ padding: "1.35rem", borderColor: "var(--slate)" }}>
            <strong style={{ display: "block", fontSize: "0.98rem", marginBlockEnd: "0.25rem" }}>Invalid PAN</strong>
            <p style={{ margin: 0, color: "var(--slate-muted)", fontSize: "0.88rem" }}>{singleOutcome.error}</p>
          </div>
        ) : (
          <>
            <div
              className="slate-scope"
              style={{
                backgroundColor: "var(--slate)",
                color: "var(--ivory)",
                borderRadius: "0.95rem",
                padding: "clamp(1.25rem, 3.2vw, 1.85rem)",
                border: "1px solid var(--border-slate)",
                boxShadow: "var(--shadow-hero)",
              }}
            >
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", marginBlockEnd: "1.15rem" }}>
                <div className="font-serif" style={{ fontSize: "1.5rem", fontWeight: 500 }}>
                  {analysis.holderTypeFull}
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
                  <button type="button" className="slate-btn" onClick={() => void copyText("pan-raw", analysis.pan)}>
                    <CopyIcon width={14} height={14} />
                    <span>{copied === "pan-raw" ? "Copied ✓" : analysis.formatted}</span>
                  </button>
                  <button type="button" className="slate-btn" onClick={() => void copyText("pan-json", JSON.stringify(analysis, null, 2))}>
                    <span>{copied === "pan-json" ? "Copied ✓" : "JSON"}</span>
                  </button>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 140px), 1fr))", gap: "0.75rem" }}>
                {[
                  { seg: analysis.alphaSeries, pos: "1–3", title: "Series", highlight: false },
                  { seg: analysis.holderTypeCode, pos: "4", title: analysis.holderTypeShort, highlight: true },
                  { seg: analysis.nameChar, pos: "5", title: analysis.holderTypeCode === "P" ? "Surname initial" : "Entity initial", highlight: false },
                  { seg: analysis.numericPart, pos: "6–9", title: "Sequence", highlight: false },
                  { seg: analysis.checkDigit, pos: "10", title: "Check", highlight: false },
                ].map((item) => (
                  <div
                    key={item.pos}
                    style={{
                      padding: "0.9rem 1rem",
                      borderRadius: "0.65rem",
                      backgroundColor: item.highlight ? "rgba(169, 201, 213, 0.16)" : "rgba(255, 252, 245, 0.06)",
                      border: item.highlight ? "1px solid var(--mist)" : "1px solid rgba(255, 252, 245, 0.16)",
                    }}
                  >
                    <div className="font-mono" style={{ fontSize: "0.68rem", color: "var(--mist)", textTransform: "uppercase" }}>
                      {item.pos}
                    </div>
                    <div className="font-mono" style={{ fontSize: "1.45rem", fontWeight: 700, letterSpacing: "0.1em", marginBlock: "0.2rem" }}>
                      {item.seg}
                    </div>
                    <div style={{ fontSize: "0.78rem", color: "rgba(255, 252, 245, 0.82)" }}>{item.title}</div>
                  </div>
                ))}
              </div>
            </div>

            <details className="ivory-card" style={{ padding: "1.1rem 1.35rem" }}>
              <summary className="faq-summary" style={{ fontSize: "0.9rem", fontWeight: 600, color: "var(--pine)" }}>
                <span>Tax &amp; Holder Reference ({analysis.holderTypeShort})</span>
                <ChevronDownIcon width={15} height={15} className="faq-chevron" />
              </summary>
              <div className="intel-bento" style={{ marginBlockStart: "1rem", marginBlockEnd: 0 }}>
                <div>
                  <h3 style={{ margin: "0 0 0.6rem", fontSize: "1.1rem", fontWeight: 500 }}>Tax Notes</h3>
                  <ul style={{ margin: 0, paddingInlineStart: "1.15rem", display: "grid", gap: "0.4rem", fontSize: "0.85rem", color: "var(--slate-muted)" }}>
                    {analysis.taxNotes.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 style={{ margin: "0 0 0.6rem", fontSize: "1.1rem", fontWeight: 500 }}>AY Reference</h3>
                  <div style={{ display: "grid", gap: "0.4rem", fontSize: "0.82rem" }}>
                    {AY_REFERENCE_ITEMS.map((row) => (
                      <div key={row.label} style={{ display: "flex", justifyContent: "space-between", gap: "0.65rem", paddingBlockEnd: "0.3rem", borderBlockEnd: "1px solid rgba(222, 221, 212, 0.65)" }}>
                        <span style={{ color: "var(--slate-muted)", fontWeight: 600 }}>{row.label}</span>
                        <span style={{ textAlign: "right", fontWeight: 600 }}>{row.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </details>

            <details className="ivory-card" style={{ padding: "1.1rem 1.35rem" }}>
              <summary className="faq-summary" style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--pine)" }}>
                <span>4th Character Codes</span>
                <ChevronDownIcon width={15} height={15} className="faq-chevron" />
              </summary>
              <div className="entity-chip-wrap" style={{ marginBlockStart: "0.85rem" }}>
                {Object.values(HOLDER_TYPES).map((h) => (
                  <span key={h.code} className="entity-chip">
                    <strong style={{ color: "var(--pine)" }}>{h.code}</strong>
                    <span>{h.full}</span>
                  </span>
                ))}
              </div>
            </details>
          </>
        )
      ) : (
        <div className="ivory-card" style={{ padding: "1.25rem 1.4rem", display: "grid", gap: "1.1rem" }}>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBlockEnd: "0.5rem" }}>
              <label htmlFor="batch-pan-textarea" style={{ fontSize: "0.84rem", fontWeight: 700 }}>PAN list (max 50)</label>
              {batchText && (
                <button type="button" className="paper-btn" style={{ padding: "0.22rem 0.55rem", fontSize: "0.74rem" }} onClick={() => setBatchText("")}>
                  <CloseIcon width={12} height={12} />
                  <span>Clear</span>
                </button>
              )}
            </div>
            <textarea
              id="batch-pan-textarea"
              rows={4}
              className="ivory-textarea font-mono"
              value={batchText}
              onChange={(e) => setBatchText(e.target.value.toUpperCase())}
              placeholder={"ABCPD1234E\nAABCC4321Z"}
            />
          </div>

          <div className="table-scroll" role="region" aria-label="Batch PAN results" tabIndex={0}>
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Input</th><th>Status</th><th>Formatted</th><th>Category</th><th>Initial</th><th>Seq</th><th>Leaks</th>
                </tr>
              </thead>
              <tbody>
                {batchOutcomes.map((item, idx) => (
                  <tr key={`${item.input}-${idx}`}>
                    <td className="font-mono" style={{ fontWeight: 600 }}>{item.input}</td>
                    <td>
                      <span style={{ fontSize: "0.74rem", fontWeight: 700, padding: "0.15rem 0.5rem", borderRadius: "999px", backgroundColor: item.ok ? "rgba(46, 68, 61, 0.14)" : "rgba(35, 52, 64, 0.12)", color: item.ok ? "var(--pine)" : "var(--slate)" }}>
                        {item.ok ? "Valid" : "Invalid"}
                      </span>
                    </td>
                    <td className="font-mono">{item.analysis?.formatted || "—"}</td>
                    <td>{item.analysis ? `${item.analysis.holderTypeCode} — ${item.analysis.holderTypeShort}` : item.error}</td>
                    <td className="font-mono">{item.analysis?.nameChar || "—"}</td>
                    <td className="font-mono">{item.analysis?.numericPart || "—"}</td>
                    <td>
                      {item.analysis ? (
                        <button type="button" className="entity-action-btn" title={`Search ${item.analysis.pan}`} onClick={() => onCrossCheckArchive(item.analysis!.pan)}>
                          <PivotIcon width={14} height={14} />
                        </button>
                      ) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      {/* ──────────── GSTIN VIEW ──────────── */}
      {activeTool === "gstin" && (!gstOutcome.ok ? (
        <div className="ivory-card" role="alert" style={{ padding: "1.25rem", borderColor: "var(--slate)" }}>
          <strong>Invalid GSTIN</strong>
          <p style={{ margin: "0.3rem 0 0", fontSize: "0.88rem", color: "var(--slate-muted)" }}>{gstOutcome.error}</p>
        </div>
      ) : (
        <div className="slate-scope" style={{ backgroundColor: "var(--slate)", color: "var(--ivory)", borderRadius: "0.95rem", padding: "1.4rem", border: "1px solid var(--border-slate)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem", marginBlockEnd: "1rem" }}>
            <div>
              <div className="font-mono" style={{ fontSize: "0.7rem", color: "var(--mist)", textTransform: "uppercase" }}>
                {gstOutcome.checksumValid ? "Checksum Valid" : `Checksum Mismatch (expected ${gstOutcome.expectedCheck})`}
              </div>
              <div className="font-serif" style={{ fontSize: "1.45rem", fontWeight: 500 }}>
                {gstOutcome.stateName} ({gstOutcome.stateCode})
              </div>
            </div>
            <div style={{ display: "flex", gap: "0.45rem" }}>
              <button
                type="button"
                className="slate-btn"
                onClick={() => {
                  setPanInput(gstOutcome.pan);
                  setTool("pan");
                }}
              >
                Decode Embedded PAN
              </button>
              <button type="button" className="slate-btn" onClick={() => void copyText("gst-raw", gstOutcome.gstin)}>
                <CopyIcon width={14} height={14} />
                <span>{copied === "gst-raw" ? "Copied ✓" : gstOutcome.formatted}</span>
              </button>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))", gap: "0.7rem" }}>
            {[
              { k: "State (1–2)", v: `${gstOutcome.stateCode} — ${gstOutcome.stateName}` },
              { k: "Embedded PAN (3–12)", v: gstOutcome.pan },
              { k: "Holder Type", v: gstOutcome.panAnalysis?.holderTypeFull || "—" },
              { k: "Registrations (13th)", v: gstOutcome.entityCode },
              { k: "Check Digit (15th)", v: `${gstOutcome.actualCheck} (${gstOutcome.checksumValid ? "Valid" : `Expected ${gstOutcome.expectedCheck}`})` },
            ].map((cell) => (
              <div key={cell.k} style={{ padding: "0.75rem", borderRadius: "0.55rem", backgroundColor: "rgba(255, 252, 245, 0.06)", border: "1px solid rgba(255, 252, 245, 0.14)" }}>
                <div className="font-mono" style={{ fontSize: "0.66rem", color: "var(--mist)", textTransform: "uppercase" }}>{cell.k}</div>
                <div className="font-mono" style={{ fontSize: "0.86rem", fontWeight: 600, marginBlockStart: "0.18rem" }}>{cell.v}</div>
              </div>
            ))}
          </div>
        </div>
      ))}

      {/* ──────────── UPI VIEW ──────────── */}
      {activeTool === "upi" && (!upiOutcome.ok ? (
        <div className="ivory-card" role="alert" style={{ padding: "1.25rem", borderColor: "var(--slate)" }}>
          <strong>Invalid UPI ID</strong>
          <p style={{ margin: "0.3rem 0 0", fontSize: "0.88rem", color: "var(--slate-muted)" }}>{upiOutcome.error}</p>
        </div>
      ) : (
        <div className="ivory-card" style={{ padding: "1.35rem", display: "grid", gap: "1rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.6rem" }}>
            <div>
              <div className="font-mono" style={{ fontSize: "0.72rem", color: "var(--pine)", fontWeight: 700, textTransform: "uppercase" }}>
                @{upiOutcome.handle}
              </div>
              <h3 style={{ margin: "0.1rem 0 0", fontSize: "1.35rem", fontWeight: 500 }}>
                {upiOutcome.psp ? `${upiOutcome.psp.app} · ${upiOutcome.psp.bank}` : "Unknown PSP Handle"}
              </h3>
            </div>
            <div style={{ display: "flex", gap: "0.45rem" }}>
              <button type="button" className="paper-btn" onClick={() => void copyText("upi-id", upiOutcome.upiId)}>
                <CopyIcon width={14} height={14} />
                <span>{copied === "upi-id" ? "Copied ✓" : "Copy VPA"}</span>
              </button>
              <button type="button" className="paper-btn" onClick={() => onCrossCheckArchive(upiOutcome.upiId)}>
                Search VPA in Leaks
              </button>
            </div>
          </div>

          <div className="record-fields-grid">
            <div className="field-pill">
              <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--slate-subtle)", textTransform: "uppercase" }}>Username Pattern</span>
              <span className="font-mono" style={{ fontSize: "0.84rem" }}>{upiOutcome.usernamePattern}</span>
            </div>
            <div className="field-pill">
              <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--slate-subtle)", textTransform: "uppercase" }}>Bank Classification</span>
              <span className="font-mono" style={{ fontSize: "0.84rem" }}>{upiOutcome.psp?.bankType || "Unlisted PSP"}</span>
            </div>
            {upiOutcome.mobileCandidate && (
              <div className="field-pill">
                <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--slate-subtle)", textTransform: "uppercase" }}>Extracted Mobile</span>
                <span className="font-mono" style={{ fontSize: "0.84rem", color: "var(--pine)", fontWeight: 700 }}>
                  {upiOutcome.mobileCandidate}
                </span>
              </div>
            )}
          </div>
        </div>
      ))}

      {/* ──────────── VEHICLE RC VIEW ──────────── */}
      {activeTool === "rc" && (!rcOutcome.ok ? (
        <div className="ivory-card" role="alert" style={{ padding: "1.25rem", borderColor: "var(--slate)" }}>
          <strong>Unrecognized Registration Format</strong>
          <p style={{ margin: "0.3rem 0 0", fontSize: "0.88rem", color: "var(--slate-muted)" }}>{rcOutcome.error}</p>
        </div>
      ) : (
        <div className="ivory-card" style={{ padding: "1.35rem", display: "grid", gap: "1rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.6rem" }}>
            <div>
              <div className="font-mono" style={{ fontSize: "0.72rem", color: "var(--pine)", fontWeight: 700 }}>
                {rcOutcome.type === "bh_series" ? "BHARAT (BH) SERIES" : `${rcOutcome.rtoCode} • ${rcOutcome.stateName.toUpperCase()}`}
              </div>
              <h3 className="font-mono" style={{ margin: "0.15rem 0 0", fontSize: "1.4rem", fontWeight: 700 }}>
                {rcOutcome.formatted}
              </h3>
            </div>
            <button type="button" className="paper-btn" onClick={() => void copyText("rc-raw", rcOutcome.raw)}>
              <CopyIcon width={14} height={14} />
              <span>{copied === "rc-raw" ? "Copied ✓" : rcOutcome.raw}</span>
            </button>
          </div>

          <div className="record-fields-grid">
            {rcOutcome.type === "bh_series" ? (
              <>
                <div className="field-pill">
                  <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--slate-subtle)", textTransform: "uppercase" }}>Registration Year</span>
                  <span className="font-mono">{rcOutcome.fullYear}</span>
                </div>
                <div className="field-pill">
                  <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--slate-subtle)", textTransform: "uppercase" }}>Sequence</span>
                  <span className="font-mono">{rcOutcome.number}-{rcOutcome.series}</span>
                </div>
              </>
            ) : (
              <>
                <div className="field-pill">
                  <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--slate-subtle)", textTransform: "uppercase" }}>State</span>
                  <span className="font-mono">{rcOutcome.stateCode} — {rcOutcome.stateName}</span>
                </div>
                <div className="field-pill">
                  <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--slate-subtle)", textTransform: "uppercase" }}>RTO Office</span>
                  <span className="font-mono">{rcOutcome.rtoOffice || `RTO ${rcOutcome.rtoCode}`}</span>
                </div>
                {rcOutcome.rtoContact && (
                  <div className="field-pill">
                    <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--slate-subtle)", textTransform: "uppercase" }}>RTO Contact</span>
                    <span className="font-mono">{rcOutcome.rtoContact}</span>
                  </div>
                )}
                <div className="field-pill">
                  <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--slate-subtle)", textTransform: "uppercase" }}>Category Hint</span>
                  <span className="font-mono">
                    {rcOutcome.categoryHints.length > 0 ? rcOutcome.categoryHints.join(", ") : `Standard (${rcOutcome.series})`}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>
      ))}

      {/* ──────────── LIVE CACHED REGISTRY TOOLS (IFSC / PINCODE / IP / DOMAIN) ──────────── */}
      {!currentTabMeta.offline && (
        <>
          {enrichError && (
            <div className="ivory-card" role="alert" style={{ padding: "1.1rem", borderColor: "var(--slate)" }}>
              <strong>Lookup Error</strong>
              <p style={{ margin: "0.25rem 0 0", fontSize: "0.86rem", color: "var(--slate-muted)" }}>{enrichError}</p>
            </div>
          )}

          {enrichResult && (
            <div className="ivory-card" style={{ padding: "1.35rem", display: "grid", gap: "1rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.6rem" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
                  <h3 className="font-mono" style={{ margin: 0, fontSize: "1.15rem", fontWeight: 700 }}>
                    {liveValue}
                  </h3>
                  <span style={{ fontSize: "0.72rem", fontWeight: 700, padding: "0.15rem 0.55rem", borderRadius: "999px", backgroundColor: "var(--paper)", border: "1px solid var(--border-paper)", color: "var(--pine)" }}>
                    {enrichCacheHit ? "Previous result · $0" : "Lookup result"}
                  </span>
                </div>
                <div style={{ display: "flex", gap: "0.45rem" }}>
                  <button type="button" className="paper-btn" onClick={() => void copyText("enrich-json", JSON.stringify(enrichResult, null, 2))}>
                    <CopyIcon width={14} height={14} />
                    <span>{copied === "enrich-json" ? "Copied ✓" : "Copy JSON"}</span>
                  </button>
                  {activeTool === "ip" && (
                    <button type="button" className="pine-submit-btn" onClick={() => onCrossCheckArchive(String(enrichResult.ip || liveValue))}>
                      Search IP in Leaks
                    </button>
                  )}
                  {activeTool === "domain" && (
                    <button type="button" className="pine-submit-btn" onClick={() => onCrossCheckArchive(`@${String(enrichResult.domain || liveValue)}`, "raw")}>
                      Search @{String(enrichResult.domain || liveValue)}
                    </button>
                  )}
                </div>
              </div>

              {activeTool === "pincode" && Array.isArray(enrichResult.offices) ? (
                <div style={{ display: "grid", gap: "0.85rem" }}>
                  <div className="record-fields-grid">
                    {[
                      ["Zone", enrichResult.zone],
                      ["District", enrichResult.district],
                      ["State", enrichResult.state],
                      ["Circle", enrichResult.circle],
                      ["STD Code", enrichResult.stdCode],
                    ].map(([k, v]) => (
                      <div key={String(k)} className="field-pill">
                        <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--slate-subtle)", textTransform: "uppercase" }}>{String(k)}</span>
                        <span className="font-mono" style={{ fontSize: "0.84rem" }}>{String(v || "—")}</span>
                      </div>
                    ))}
                  </div>
                  <div className="table-scroll">
                    <table className="ledger-table">
                      <thead>
                        <tr><th>Post Office</th><th>Branch Type</th><th>Delivery</th><th>Division</th></tr>
                      </thead>
                      <tbody>
                        {(enrichResult.offices as Record<string, string>[]).map((po, idx) => (
                          <tr key={`${po.name}-${idx}`}>
                            <td style={{ fontWeight: 600 }}>{po.name}</td>
                            <td>{po.branchType}</td>
                            <td>{po.deliveryStatus}</td>
                            <td>{po.division}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : activeTool === "domain" ? (
                <div className="record-fields-grid">
                  {[
                    ["Registrar", enrichResult.registrar],
                    ["Created", enrichResult.created],
                    ["Expires", enrichResult.expires],
                    ["A Records", ((enrichResult.dns as Record<string, string[]>)?.A || []).join(", ") || "—"],
                    ["MX Records", ((enrichResult.dns as Record<string, string[]>)?.MX || []).join(", ") || "—"],
                    ["NS Records", ((enrichResult.dns as Record<string, string[]>)?.NS || []).join(", ") || "—"],
                    ["TXT Records", ((enrichResult.dns as Record<string, string[]>)?.TXT || []).join(" | ") || "—"],
                  ].map(([k, v]) => (
                    <div key={String(k)} className="field-pill">
                      <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--slate-subtle)", textTransform: "uppercase" }}>{String(k)}</span>
                      <span className="font-mono" style={{ fontSize: "0.81rem", overflowWrap: "anywhere" }}>{String(v)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="record-fields-grid">
                  {Object.entries(enrichResult).map(([k, v]) => (
                    <div key={k} className="field-pill">
                      <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--slate-subtle)", textTransform: "uppercase" }}>{k.replace(/([a-z])([A-Z])/g, "$1 $2")}</span>
                      <span className="font-mono" style={{ fontSize: "0.82rem", overflowWrap: "anywhere" }}>
                        {Array.isArray(v) ? v.join(", ") : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v ?? "—")}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* ──────────── COUNTRY -> STATE -> CITY RANDOM ADDRESS GENERATOR ──────────── */}
      {activeTool === "address" && (
        <div className="address-workbench" style={{ display: "grid", gap: "1rem" }}>
          <div className="ivory-card" style={{ padding: "1.25rem 1.4rem", display: "grid", gap: "1rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.65rem", alignItems: "center" }}>
                <CleanSelect
                  id="addr-country"
                  label="Country"
                  value={addrCountry}
                  options={ADDRESS_COUNTRIES.map((c) => ({ value: c.code, label: `${c.name} (${c.code})` }))}
                  onChange={(nextCountry) => {
                    setAddrCountry(nextCountry);
                    setAddrStateFilter(""); setAddrCityFilter("");
                    const cObj = ADDRESS_COUNTRIES.find((c) => c.code === nextCountry) || ADDRESS_COUNTRIES[0];
                    const firstState = cObj.states[0];
                    const firstCity = firstState.cities.find((city) => Boolean(city.postalPrefix)) || firstState.cities[0];
                    setAddrState(firstState.state);
                    setAddrCity(firstCity.city);
                    setGeneratedAddresses(
                      generateSyntheticAddresses({
                        countryCode: nextCountry,
                        stateName: firstState.state,
                        cityName: firstCity.city,
                        count: addrCount,
                      })
                    );
                  }}
                />
                <label style={{fontSize:"0.75rem",fontWeight:700}}>Find state / region<input className="ivory-input" type="search" value={addrStateFilter} onChange={e => setAddrStateFilter(e.target.value)} placeholder="Filter regions" /></label>
                <CleanSelect
                  id="addr-state"
                  label="State"
                  value={currentStateSpec.state}
                  options={currentCountrySpec.states.filter((s) => !addrStateFilter || s.state.toLowerCase().includes(addrStateFilter.toLowerCase()) || s.state === currentStateSpec.state).map((s) => ({ value: s.state, label: s.state }))}
                  onChange={(nextState) => {
                    setAddrState(nextState);
                    setAddrCityFilter("");
                    const sObj = currentCountrySpec.states.find((s) => s.state === nextState) || currentCountrySpec.states[0];
                    const firstCity = sObj.cities.find((city) => Boolean(city.postalPrefix)) || sObj.cities[0];
                    setAddrCity(firstCity.city);
                    setGeneratedAddresses(
                      generateSyntheticAddresses({
                        countryCode: addrCountry,
                        stateName: nextState,
                        cityName: firstCity.city,
                        count: addrCount,
                      })
                    );
                  }}
                />
                <label style={{fontSize:"0.75rem",fontWeight:700}}>Find city<input className="ivory-input" type="search" value={addrCityFilter} onChange={e => setAddrCityFilter(e.target.value)} placeholder="Filter cities" /></label>
                <CleanSelect
                  id="addr-city"
                  label="City"
                  value={currentStateSpec.cities.find((c) => c.city === addrCity)?.city || currentStateSpec.cities[0].city}
                  options={currentStateSpec.cities.filter((c) => !addrCityFilter || c.city.toLowerCase().includes(addrCityFilter.toLowerCase()) || c.city === addrCity).map((c) => ({ value: c.city, label: c.city }))}
                  onChange={(nextCity) => {
                    setAddrCity(nextCity);
                    setGeneratedAddresses(
                      generateSyntheticAddresses({
                        countryCode: addrCountry,
                        stateName: currentStateSpec.state,
                        cityName: nextCity,
                        count: addrCount,
                      })
                    );
                  }}
                />
                <CleanSelect
                  id="addr-count"
                  label="Count"
                  value={addrCount}
                  options={[
                    { value: 1, label: "1" },
                    { value: 5, label: "5" },
                    { value: 10, label: "10" },
                    { value: 20, label: "20" },
                  ]}
                  onChange={(n) => setAddrCount(n)}
                />
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
                <button type="button" className="paper-btn" onClick={() => downloadAddresses("csv")}>Download CSV</button>
                <button type="button" className="paper-btn" onClick={() => downloadAddresses("json")}>Download JSON</button>
                <button
                  type="button"
                  className="paper-btn"
                  onClick={() => void copyText("addr-all-json", JSON.stringify(generatedAddresses, null, 2))}
                >
                  <CopyIcon width={14} height={14} />
                  <span>{copied === "addr-all-json" ? "Copied ✓" : "Copy JSON"}</span>
                </button>
                <button
                  type="button"
                  className="pine-submit-btn"
                  onClick={() =>
                    setGeneratedAddresses(
                      generateSyntheticAddresses({
                        countryCode: addrCountry,
                        stateName: currentStateSpec.state,
                        cityName: currentStateSpec.cities.find((c) => c.city === addrCity)?.city || currentStateSpec.cities[0].city,
                        count: addrCount,
                      })
                    )
                  }
                >
                  Generate
                </button>
              </div>
            </div>
          </div>

          <div style={{ display: "grid", gap: "0.9rem" }}>
            {generatedAddresses.map((addr, idx) => (
              <article key={`${addr.postalCode}-${idx}`} className="ivory-card" style={{ padding: "1.15rem 1.3rem", display: "grid", gap: "0.8rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
                  <strong style={{ fontSize: "1.05rem", color: "var(--slate)" }}>
                    {addr.fullName}
                  </strong>
                  <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                    {addr.countryCode === "IN" && addr.postalCode && visibleToolTabs.some((t) => t.id === "pincode") && (
                      <button
                        type="button"
                        className="paper-btn"
                        style={{ padding: "0.24rem 0.6rem", fontSize: "0.74rem" }}
                        onClick={() => {
                          setPinInput(addr.postalCode);
                          setTool("pincode");
                          void runNetworkEnrich("pincode", addr.postalCode);
                        }}
                      >
                        Check PIN {addr.postalCode}
                      </button>
                    )}
                    <button
                      type="button"
                      className="paper-btn"
                      style={{ padding: "0.24rem 0.6rem", fontSize: "0.74rem" }}
                      onClick={() =>
                        void copyText(
                          `addr-one-${idx}`,
                          `${addr.fullName}\n${addr.streetAddress}\n${addr.city}, ${addr.state} ${addr.postalCode}\n${addr.country}\n${addr.phone}`
                        )
                      }
                    >
                      <CopyIcon width={13} height={13} />
                      <span>{copied === `addr-one-${idx}` ? "Copied ✓" : "Copy Address"}</span>
                    </button>
                  </div>
                </div>

                <div className="record-fields-grid">
                  {[
                    ["Street", addr.streetAddress],
                    ["Locality", addr.locality],
                    ["City", addr.city],
                    ["State", `${addr.state} (${addr.stateCode})`],
                    ["Postal / ZIP / PIN", addr.postalCode || "Not provided"],
                    ["Country", addr.country],
                    ["Phone", addr.phone],
                    ["DOB", addr.dob],
                  ].map(([k, v]) => (
                    <div key={k} className="field-pill">
                      <span style={{ fontSize: "0.68rem", fontWeight: 700, textTransform: "uppercase", color: "var(--slate-subtle)" }}>{k.replace(/([a-z])([A-Z])/g, "$1 $2")}</span>
                      <span className="font-mono" style={{ fontSize: "0.82rem" }}>{v}</span>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>

          <p style={{ margin: 0, fontSize: "0.76rem", color: "var(--slate-subtle)" }}>
            Synthetic details for testing only; not verified for delivery. PINs and postal codes are approximate or may be unavailable. Phone values are fictional examples; India and UAE use invalid placeholders. Location data: Wikidata / mindstellar (CC0) and <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>).
          </p>
        </div>
      )}
      </div>
    </section>
  );
}
