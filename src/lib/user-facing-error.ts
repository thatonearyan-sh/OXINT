/** Keep implementation details out of the interface without changing API responses. */
export function userFacingError(message: unknown, fallback: string, status?: number): string {
  if (typeof message !== "string" || !message.trim()) return fallback;
  const text = message.trim();
  if (/mongo(?:db)?|database|db connection|transaction support/i.test(text)) {
    return "This service is temporarily unavailable. Please try again later.";
  }
  if (/upstream|backend|frontend|stack trace|exception|environment variable|not configured|configuration|econn|enotfound|fetch failed|internal error|unexpected error|invalid json|json body|claimtoken|sessionid|apikeyid|keyid|voucherid/i.test(text)) {
    return fallback;
  }
  // Internal/provider errors can contain arbitrary technical details. Validation,
  // pricing, access and rate-limit messages (normally 4xx) remain actionable.
  if (status && status >= 500) return fallback;
  return text;
}
