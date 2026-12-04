import { BrandMark } from "./Icons";

/** Existing OXINT mark, retained until a new identity is approved. */
export function BrandLockup({ tone = "paper" }: { tone?: "paper" | "slate" }) {
  return <span className="brand-lockup"><BrandMark tone={tone} size={28} /><span className="brand-lockup-name">OXINT</span></span>;
}
