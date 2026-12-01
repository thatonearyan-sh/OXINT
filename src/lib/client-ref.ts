"use client";

const REF_STORAGE_KEY = "oxint_ref_v1";

/** Capture ?ref=... campaign tag into localStorage and return normalized code if present. */
export function captureAndGetReferralCode(): string | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get("ref") || params.get("r");
    if (fromUrl) {
      const clean = fromUrl
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, "")
        .slice(0, 32);
      if (clean) {
        localStorage.setItem(REF_STORAGE_KEY, clean);
        return clean;
      }
    }
    return localStorage.getItem(REF_STORAGE_KEY) || undefined;
  } catch {
    return undefined;
  }
}
