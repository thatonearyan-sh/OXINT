import { lookup } from "node:dns/promises";
import { connect } from "node:tls";
import { publicAddress } from "./api-policy.ts";

/** Pin the connection to an address resolved and checked here; never follow redirects. */
export function choosePublicAddress(addresses: { address: string; family: number }[]) {
  if (!addresses.length || addresses.some(item => !publicAddress(item.address))) return null;
  return addresses.find(item => item.family === 4) ?? addresses[0];
}

export async function inspectSsl(domain: string): Promise<Record<string, unknown>> {
  let dnsTimer: ReturnType<typeof setTimeout> | undefined;
  let addresses: { address: string; family: number }[];
  try {
    addresses = await Promise.race([
      lookup(domain, { all: true, verbatim: true }),
      new Promise<never>((_, reject) => { dnsTimer = setTimeout(() => reject(new Error("DNS timeout")), 5000); }),
    ]);
  } finally { if (dnsTimer) clearTimeout(dnsTimer); }
  const address = choosePublicAddress(addresses);
  if (!address) throw new Error("Domain does not resolve exclusively to public addresses");
  return await new Promise((resolve, reject) => {
    const socket = connect({ host: address.address, port: 443, servername: domain, rejectUnauthorized: false });
    const timer = setTimeout(() => { socket.destroy(); reject(new Error("TLS timeout")); }, 7000);
    socket.once("error", error => { clearTimeout(timer); socket.destroy(); reject(error); });
    socket.once("secureConnect", () => {
      try {
        const cert = socket.getPeerCertificate();
        if (!cert || !cert.valid_from || !cert.valid_to) throw new Error("No certificate");
        const from = new Date(cert.valid_from), to = new Date(cert.valid_to);
        if (!Number.isFinite(+from) || !Number.isFinite(+to)) throw new Error("Invalid certificate dates");
        resolve({ domain, checkedAt: new Date().toISOString(), issuer: cert.issuer?.O || cert.issuer?.CN || "Unknown", subject: cert.subject?.CN || domain,
          validFrom: from.toISOString(), validUntil: to.toISOString(), daysRemaining: Math.floor((+to - Date.now()) / 86400000),
          expired: +to < Date.now(), trusted: socket.authorized, coveredNames: (cert.subjectaltname || "").split(", ").filter(x => x.startsWith("DNS:")).map(x => x.slice(4)).slice(0, 50),
          note: "A trusted certificate does not guarantee the site is safe." });
      } catch (error) { reject(error); }
      finally { clearTimeout(timer); socket.destroy(); }
    });
  });
}
