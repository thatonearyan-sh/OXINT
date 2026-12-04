export const deploymentApi = "https://oxint.vercel.app/api/v1";
export const dedicatedApi = "https://api.oxint.in/v1";
export const siteApi = "https://oxint.in/api/v1";

export function apiServers(origin: string, configured?: string) {
  let current = deploymentApi;
  let preferCurrent = true;
  try {
    const url = new URL(origin);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    const preview = url.protocol === "https:" && url.hostname.endsWith(".vercel.app");
    if (url.origin === origin && ((local && /^https?:$/.test(url.protocol)) || preview)) current = url.origin + "/api/v1";
    if (["https://oxint.in", "https://docs.oxint.in", "https://api.oxint.in"].includes(origin)) preferCurrent = false;
  } catch { /* Use the fixed deployment for unsupported origins. */ }
  const choices = [...new Set([current, dedicatedApi, deploymentApi, ...(configured === siteApi ? [siteApi] : [])])];
  const preferred = configured && choices.includes(configured) ? configured : preferCurrent ? current : dedicatedApi;
  return { choices, preferred };
}
