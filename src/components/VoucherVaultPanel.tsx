"use client";

import { userFacingError } from "@/lib/user-facing-error";

import { useCallback, useEffect, useState } from "react";
import { API_UNLIMITED_PLANS, PACKAGE_PLANS, TIME_PASS_PLANS } from "@/lib/offers";
import type { PurchaseKind } from "@/lib/oxapay";
import { CopyIcon } from "./Icons";

interface VoucherRow {
  _id: string;
  codePreview: string;
  purchaseKind: PurchaseKind;
  planId?: string;
  amountUsd: number;
  creditedUsd: number;
  benefitLabel: string;
  note?: string;
  status: "active" | "redeemed" | "revoked" | "expired" | "redeeming";
  redeemedByClientId?: string;
  redeemedOrderId?: string;
  redeemedAt?: string;
  expiresAt?: string | null;
  createdAt: string;
}

export function VoucherVaultPanel({ onNotify }: { onNotify?: (msg: string) => void }) {
  const [vouchers, setVouchers] = useState<VoucherRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [kind, setKind] = useState<PurchaseKind>("pass");
  const [planId, setPlanId] = useState("pass_monthly");
  const [amountInput, setAmountInput] = useState("15");
  const [note, setNote] = useState("");
  const [validDays, setValidDays] = useState("30");
  const [minting, setMinting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mintedResult, setMintedResult] = useState<{ code: string; benefitLabel: string } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const loadVouchers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/vault/vouchers", { cache: "no-store" });
      const data = (await res.json()) as { ok?: boolean; vouchers?: VoucherRow[] };
      if (res.ok && data.ok) {
        setVouchers(data.vouchers || []);
      }
    } catch {
      // ignore transient reload error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadVouchers();
  }, [loadVouchers]);

  async function handleMint(e: React.FormEvent) {
    e.preventDefault();
    setMinting(true);
    setErrorMsg(null);
    setMintedResult(null);
    try {
      const res = await fetch("/api/vault/vouchers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          purchaseKind: kind,
          planId: kind === "topup" ? undefined : planId,
          customAmountUsd: kind === "topup" ? Number(amountInput) || 10 : undefined,
          note: note.trim() || undefined,
          validDays: Number(validDays) > 0 ? Number(validDays) : undefined,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; code?: string; voucher?: VoucherRow };
      if (!res.ok || !data.ok || !data.code || !data.voucher) {
        setErrorMsg(userFacingError(data.error, "Could not mint voucher.", res.status));
        return;
      }
      setMintedResult({ code: data.code, benefitLabel: data.voucher.benefitLabel });
      setNote("");
      onNotify?.(`Voucher minted: ${data.code}`);
      await loadVouchers();
    } catch {
      setErrorMsg("Network error minting voucher.");
    } finally {
      setMinting(false);
    }
  }

  async function handleRevoke(voucherId: string) {
    try {
      const res = await fetch("/api/vault/vouchers", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voucherId }),
      });
      if (res.ok) {
        onNotify?.("Voucher revoked");
        await loadVouchers();
      }
    } catch {
      // ignore
    }
  }

  return (
    <div className="ivory-card" style={{ padding: "1.2rem 1.35rem", display: "grid", gap: "0.95rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.6rem" }}>
        <div>
          <h3 style={{ margin: 0, fontSize: "1.12rem", fontWeight: 500 }}>
            INR &amp; Gift Voucher Generator (<code>OXV-••••</code>)
          </h3>
          <p style={{ margin: "0.2rem 0 0", fontSize: "0.78rem", color: "var(--slate-muted)" }}>
            Mint hashed single-use redemption codes for UPI/INR sales, founder previews, or reseller drops.
          </p>
        </div>
        <button type="button" className="paper-btn" style={{ fontSize: "0.74rem" }} disabled={loading} onClick={() => void loadVouchers()}>
          {loading ? "Loading..." : `Refresh (${vouchers.length})`}
        </button>
      </div>

      {mintedResult && (
        <div
          className="slate-scope"
          style={{
            backgroundColor: "var(--slate)",
            color: "var(--ivory)",
            padding: "0.95rem 1.1rem",
            borderRadius: "0.7rem",
            border: "1px solid var(--mist)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.65rem",
          }}
        >
          <div>
            <div className="font-mono" style={{ fontSize: "0.68rem", color: "var(--mist)" }}>
              SINGLE-USE VOUCHER MINTED · {mintedResult.benefitLabel}
            </div>
            <strong className="font-mono" style={{ fontSize: "1.15rem", letterSpacing: "0.04em" }}>
              {mintedResult.code}
            </strong>
          </div>
          <button
            type="button"
            className="slate-btn"
            onClick={() => {
              const site = typeof window !== "undefined" ? window.location.origin : "https://oxint.vercel.app";
              navigator.clipboard?.writeText(
                `OXINT Voucher (${mintedResult.benefitLabel}): ${mintedResult.code}\nRedeem: ${site}/checkout?kind=voucher`
              );
              setCopiedCode(true);
              setTimeout(() => setCopiedCode(false), 1400);
            }}
          >
            <CopyIcon width={13} height={13} />
            <span>{copiedCode ? "Copied Message ✓" : "Copy Client Message"}</span>
          </button>
        </div>
      )}

      <form
        onSubmit={handleMint}
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 165px), 1fr))",
          gap: "0.65rem",
          alignItems: "end",
        }}
      >
        <div>
          <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, marginBlockEnd: "0.24rem" }}>
            Benefit Type
          </label>
          <select
            aria-label="Benefit type"
            className="ivory-input"
            value={kind}
            onChange={(e) => {
              const next = e.target.value as PurchaseKind;
              setKind(next);
              if (next === "package") setPlanId("core_9");
              else if (next === "pass") setPlanId("pass_monthly");
              else if (next === "api_unlimited") setPlanId("api_1m");
            }}
          >
            <option value="pass">Unlimited Time Pass</option>
            <option value="package">Credit Package</option>
            <option value="topup">Wallet USD Top-Up</option>
            <option value="api_unlimited">Unlimited API Key</option>
          </select>
        </div>

        {kind === "topup" ? (
          <div>
            <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, marginBlockEnd: "0.24rem" }}>
              Amount (USD)
            </label>
            <input
              type="number"
              min={1}
              max={2000}
              step="1"
              className="ivory-input font-mono"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
            />
          </div>
        ) : (
          <div>
            <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, marginBlockEnd: "0.24rem" }}>
              Plan Tier
            </label>
            <select aria-label="Plan tier" className="ivory-input" value={planId} onChange={(e) => setPlanId(e.target.value)}>
              {kind === "pass" &&
                TIME_PASS_PLANS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (${p.priceUsd})
                  </option>
                ))}
              {kind === "package" &&
                PACKAGE_PLANS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (${p.priceUsd})
                  </option>
                ))}
              {kind === "api_unlimited" &&
                API_UNLIMITED_PLANS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (${p.priceUsd})
                  </option>
                ))}
            </select>
          </div>
        )}

        <div>
          <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, marginBlockEnd: "0.24rem" }}>
            Valid Days (optional)
          </label>
          <input
            type="number"
            min={0}
            className="ivory-input font-mono"
            placeholder="0 = never"
            value={validDays}
            onChange={(e) => setValidDays(e.target.value)}
          />
        </div>

        <div>
          <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, marginBlockEnd: "0.24rem" }}>
            Buyer / UPI Note
          </label>
          <input
            type="text"
            className="ivory-input"
            placeholder="e.g. UPI ₹2,400 - @user"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        <button type="submit" className="pine-submit-btn" disabled={minting}>
          {minting ? "Minting..." : "Mint Voucher"}
        </button>
      </form>

      {errorMsg && (
        <p style={{ margin: 0, fontSize: "0.8rem", fontWeight: 600 }}>{errorMsg}</p>
      )}

      {vouchers.length > 0 && (
        <div className="table-scroll" style={{ maxBlockSize: "250px" }}>
          <table className="ledger-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Benefit</th>
                <th>Status</th>
                <th>Note</th>
                <th>Redeemed By</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {vouchers.map((v) => (
                <tr key={v._id}>
                  <td className="font-mono" style={{ fontWeight: 700 }}>{v.codePreview}</td>
                  <td>{v.benefitLabel}</td>
                  <td
                    className="font-mono"
                    style={{
                      fontWeight: 700,
                      color: v.status === "active" ? "var(--pine)" : "var(--slate-muted)",
                    }}
                  >
                    {v.status.toUpperCase()}
                  </td>
                  <td style={{ fontSize: "0.76rem", color: "var(--slate-muted)" }}>{v.note || "—"}</td>
                  <td className="font-mono">{v.redeemedByClientId || "—"}</td>
                  <td>
                    {v.status === "active" ? (
                      <button
                        type="button"
                        className="paper-btn"
                        style={{ fontSize: "0.7rem", padding: "0.18rem 0.45rem" }}
                        onClick={() => void handleRevoke(v._id)}
                      >
                        Revoke
                      </button>
                    ) : (
                      <span className="font-mono" style={{ fontSize: "0.7rem", color: "var(--slate-muted)" }}>
                        {v.redeemedOrderId || "Closed"}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
