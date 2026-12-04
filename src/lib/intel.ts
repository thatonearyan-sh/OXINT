import { isLikelyPan } from "./pan.ts";
import type { NormalizedQueryResult, QueryMode } from "./types.ts";

export interface ExtractedEntity {
  value: string;
  count: number;
  category:
    | "email"
    | "phone"
    | "ip"
    | "password"
    | "hash"
    | "username"
    | "name"
    | "location"
    | "dob"
    | "site"
    | "social"
    | "vehicle"
    | "document";
  databases: string[];
}

export interface CredentialPair {
  database: string;
  site: string;
  login: string;
  password: string;
  isHashed: boolean;
}

export interface TimelinePoint {
  year: string;
  databases: number;
  records: number;
}

export interface IntelligenceSummary {
  emails: ExtractedEntity[];
  phones: ExtractedEntity[];
  ips: ExtractedEntity[];
  passwords: ExtractedEntity[];
  hashes: ExtractedEntity[];
  usernames: ExtractedEntity[];
  names: ExtractedEntity[];
  locations: ExtractedEntity[];
  dobs: ExtractedEntity[];
  sites: ExtractedEntity[];
  socials: ExtractedEntity[];
  vehicles: ExtractedEntity[];
  documents: ExtractedEntity[];
  credentialPairs: CredentialPair[];
  timeline: TimelinePoint[];
  plaintextCount: number;
  hashedCount: number;
}

const HASH_FIELD_RE = /hash|md5|sha|bcrypt|salt/i;
const PASS_FIELD_RE = /^password$|^pass$|password\(/i;
const EMAIL_FIELD_RE = /email|mail/i;
const PHONE_FIELD_RE = /phone|mobile|telephone|\btel\b/i;
const IP_FIELD_RE = /^ip$|ipaddress|lastip|regip/i;
const SOCIAL_FIELD_RE = /^(?:vk|vkontakte|telegram|tg|instagram|ig|facebook|fb|twitter|discord|skype|ok|linkedin)/i;
const USER_FIELD_RE = /login|nick|username|^user$|userid|account/i;
const NAME_FIELD_RE = /fullname|firstname|lastname|^name$|company|fio/i;
const LOCATION_FIELD_RE = /address|city|country|region|state|zip|postcode|street|location|district|addr/i;
const DOB_FIELD_RE = /dob|bday|birth|birthday/i;
const SITE_FIELD_RE = /^(?:site|url|link|leaksite|domain|host|origin|app)$/i;
const VEHICLE_FIELD_RE = /vin|car|auto|plate|vehicle|gosnomer|sts|pts/i;
const DOC_FIELD_RE = /passport|snils|inn|ssn|aadhaar|aadhar|^pan$|license|doc|tax|gst|iban|card/i;
const YEAR_RE = /\b(20(?:0[8-9]|1[0-9]|2[0-6]))\b/g;
const PURE_ALPHA_WORD_RE = /^\p{L}[\p{L}'-]*$/u;
const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/i;

export type DetectedSignal = {
  label: string;
  suggestedMode: QueryMode;
  hint: string;
};

/** Detect likely OSINT signal type from raw user input in real time. */
export function detectInputSignal(raw: string, isBatch: boolean): DetectedSignal {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      label: isBatch ? "Batch (25+ Queue)" : "Auto",
      suggestedMode: isBatch ? "raw" : "smart",
      hint: isBatch ? "UTF-8 list, one per line" : "Mail, user@, @domain, phone, name, VIN, ID, IP, PAN, or composite AND",
    };
  }
  if (isBatch) {
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
    return {
      label: `Batch Sweep (${lines.length} targets)`,
      suggestedMode: "raw",
      hint: lines.length > 25 ? `Queued in ${Math.ceil(lines.length / 25)} chunks of 25` : "",
    };
  }
  if (trimmed.includes("\n")) {
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
    return {
      label: `Multi-Line OR (${lines.length})`,
      suggestedMode: "raw",
      hint: "All lines execute together",
    };
  }
  if (/^[^\s@]+@$/.test(trimmed)) {
    return { label: "Email Prefix (All Domains)", suggestedMode: "raw", hint: "Searches handle across every domain" };
  }
  if (/^@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return { label: "Domain Email Sweep", suggestedMode: "raw", hint: "All exposed emails for this domain" };
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return { label: "Email Address", suggestedMode: "smart", hint: "" };
  }
  if (isLikelyPan(trimmed)) {
    return { label: "Indian PAN ($0 Decode)", suggestedMode: "smart", hint: "Decode offline free or search leaks" };
  }
  if (VIN_RE.test(trimmed) && /[A-Z]/i.test(trimmed) && /\d/.test(trimmed)) {
    return { label: "Vehicle VIN", suggestedMode: "smart", hint: "" };
  }
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(trimmed) || (/^[0-9a-f:]{6,}$/i.test(trimmed) && trimmed.includes(":"))) {
    return { label: "IP Address", suggestedMode: "raw", hint: "" };
  }
  if (/^\+?[\d\s().-]{7,20}$/.test(trimmed)) {
    return {
      label: trimmed.startsWith("+") ? "International Phone" : "Phone / Account ID",
      suggestedMode: "smart",
      hint: trimmed.startsWith("+") ? "" : "Numbers also match TG/VK/IG/FB IDs",
    };
  }
  if (/\s+/.test(trimmed) && !trimmed.startsWith('"')) {
    const parts = trimmed.replace(/\s+/g, " ").split(" ");
    const isPureName = parts.length >= 2 && parts.length <= 3 && parts.every((p) => PURE_ALPHA_WORD_RE.test(p));
    if (isPureName) {
      return {
        label: "Multi-Word Phrase",
        suggestedMode: "smart",
        hint: "Exact name match",
      };
    }
    return {
      label: "Composite (AND)",
      suggestedMode: "smart",
      hint: "Matches all tokens together",
    };
  }
  return { label: "Keyword / Handle", suggestedMode: "smart", hint: "" };
}

function addEntity(
  map: Map<string, { count: number; category: ExtractedEntity["category"]; dbs: Set<string> }>,
  category: ExtractedEntity["category"],
  val: string,
  db: string
) {
  const clean = val.trim();
  if (!clean || clean === "." || clean === "NA" || clean === "-") return;
  const key = `${category}::${clean}`;
  const cur = map.get(key) || { count: 0, category, dbs: new Set<string>() };
  cur.count += 1;
  cur.dbs.add(db);
  map.set(key, cur);
}

/** Extract correlated entities, profile attributes, credential pairs, password stats, and timeline. */
export function analyzeResultsIntelligence(results: NormalizedQueryResult[]): IntelligenceSummary {
  const entityMap = new Map<string, { count: number; category: ExtractedEntity["category"]; dbs: Set<string> }>();
  const yearMap = new Map<string, { dbs: Set<string>; records: number }>();
  const credentialPairs: CredentialPair[] = [];
  const credSeen = new Set<string>();
  let plaintextCount = 0;
  let hashedCount = 0;

  for (const qRes of results) {
    for (const db of qRes.databases) {
      const matches = Array.from(db.infoLeak.matchAll(YEAR_RE)).map((m) => m[1]);
      const year = matches.length > 0 ? matches[0] : "Undated";
      const yBucket = yearMap.get(year) || { dbs: new Set<string>(), records: 0 };
      yBucket.dbs.add(db.database);
      yBucket.records += db.records.length;
      yearMap.set(year, yBucket);

      for (const rec of db.records) {
        let rowLogin = "";
        let rowPass = "";
        let rowPassHashed = false;
        let rowSite = "";

        for (const [field, rawVal] of Object.entries(rec)) {
          const val = rawVal.trim();
          if (!val) continue;

          if (PASS_FIELD_RE.test(field)) {
            const isHashed =
              HASH_FIELD_RE.test(field) ||
              /^\$2[aby]\$/.test(val) ||
              /^[0-9a-f]{32}$/i.test(val) ||
              /^[0-9a-f]{40}$/i.test(val) ||
              /^[0-9a-f]{64}$/i.test(val);
            if (!rowPass) {
              rowPass = val;
              rowPassHashed = isHashed;
            }
            if (isHashed) {
              hashedCount += 1;
              addEntity(entityMap, "hash", val, db.database);
            } else {
              plaintextCount += 1;
              addEntity(entityMap, "password", val, db.database);
            }
          } else if (HASH_FIELD_RE.test(field)) {
            if (!rowPass) {
              rowPass = val;
              rowPassHashed = true;
            }
            hashedCount += 1;
            addEntity(entityMap, "hash", val, db.database);
          } else if (EMAIL_FIELD_RE.test(field) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
            const lower = val.toLowerCase();
            if (!rowLogin) rowLogin = lower;
            addEntity(entityMap, "email", lower, db.database);
          } else if (PHONE_FIELD_RE.test(field)) {
            if (!rowLogin) rowLogin = val;
            addEntity(entityMap, "phone", val, db.database);
          } else if (IP_FIELD_RE.test(field)) {
            addEntity(entityMap, "ip", val, db.database);
          } else if (SOCIAL_FIELD_RE.test(field)) {
            addEntity(entityMap, "social", val, db.database);
          } else if (VEHICLE_FIELD_RE.test(field)) {
            addEntity(entityMap, "vehicle", val, db.database);
          } else if (DOC_FIELD_RE.test(field)) {
            addEntity(entityMap, "document", val, db.database);
          } else if (SITE_FIELD_RE.test(field)) {
            if (!rowSite) rowSite = val;
            addEntity(entityMap, "site", val, db.database);
          } else if (DOB_FIELD_RE.test(field)) {
            addEntity(entityMap, "dob", val, db.database);
          } else if (LOCATION_FIELD_RE.test(field)) {
            addEntity(entityMap, "location", val, db.database);
          } else if (USER_FIELD_RE.test(field)) {
            if (!rowLogin) rowLogin = val;
            addEntity(entityMap, "username", val, db.database);
          } else if (NAME_FIELD_RE.test(field)) {
            addEntity(entityMap, "name", val, db.database);
          }
        }

        if (rowPass && (rowLogin || rowSite)) {
          const site = rowSite || db.database;
          const login = rowLogin || "—";
          const cKey = `${db.database}::${site}::${login}::${rowPass}`;
          if (!credSeen.has(cKey)) {
            credSeen.add(cKey);
            credentialPairs.push({
              database: db.database,
              site,
              login,
              password: rowPass,
              isHashed: rowPassHashed,
            });
          }
        }
      }
    }
  }

  const byCat = (cat: ExtractedEntity["category"]): ExtractedEntity[] =>
    Array.from(entityMap.entries())
      .filter(([, v]) => v.category === cat)
      .map(([k, v]) => ({
        value: k.slice(cat.length + 2),
        count: v.count,
        category: cat,
        databases: Array.from(v.dbs),
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 100);

  const timeline: TimelinePoint[] = Array.from(yearMap.entries())
    .map(([year, v]) => ({ year, databases: v.dbs.size, records: v.records }))
    .sort((a, b) => {
      if (a.year === "Undated") return 1;
      if (b.year === "Undated") return -1;
      return a.year.localeCompare(b.year);
    });

  return {
    emails: byCat("email"),
    phones: byCat("phone"),
    ips: byCat("ip"),
    passwords: byCat("password"),
    hashes: byCat("hash"),
    usernames: byCat("username"),
    names: byCat("name"),
    locations: byCat("location"),
    dobs: byCat("dob"),
    sites: byCat("site"),
    socials: byCat("social"),
    vehicles: byCat("vehicle"),
    documents: byCat("document"),
    credentialPairs: credentialPairs.slice(0, 250),
    timeline,
    plaintextCount,
    hashedCount,
  };
}

/** Redact sensitive PII values when Privacy Mode is enabled. */
export function maskSensitiveValue(field: string, value: string): string {
  const clean = value.trim();
  if (!clean) return clean;
  if (PASS_FIELD_RE.test(field) || HASH_FIELD_RE.test(field)) {
    return "•".repeat(Math.min(12, Math.max(6, clean.length)));
  }
  if (clean.includes("@")) {
    const [local, domain] = clean.split("@");
    const vis = local.slice(0, 2);
    return `${vis}${"•".repeat(Math.max(3, local.length - 2))}@${domain}`;
  }
  if (/^\+?\d{6,}$/.test(clean.replace(/[\s()-]/g, ""))) {
    return `${clean.slice(0, 3)}••••${clean.slice(-2)}`;
  }
  if (clean.length > 6) {
    return `${clean.slice(0, 2)}••••${clean.slice(-2)}`;
  }
  return "••••";
}

/** Check if a field value makes a useful OSINT pivot target. */
export function isPivotableField(field: string, value: string): boolean {
  const clean = value.trim();
  if (clean.length < 4 || clean === "NA" || /^(?:true|false|null|none|unknown|male|female|yes|no)$/i.test(clean)) {
    return false;
  }
  if (HASH_FIELD_RE.test(field)) return false;
  return (
    EMAIL_FIELD_RE.test(field) ||
    PHONE_FIELD_RE.test(field) ||
    IP_FIELD_RE.test(field) ||
    USER_FIELD_RE.test(field) ||
    NAME_FIELD_RE.test(field) ||
    SOCIAL_FIELD_RE.test(field) ||
    VEHICLE_FIELD_RE.test(field) ||
    DOC_FIELD_RE.test(field) ||
    PASS_FIELD_RE.test(field) ||
    /pan/i.test(field) ||
    isLikelyPan(clean) ||
    (VIN_RE.test(clean) && /[A-Z]/i.test(clean) && /\d/.test(clean)) ||
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)
  );
}

/** Generate a clean Markdown intelligence dossier report for export or clipboard. */
export function buildMarkdownDossier(results: NormalizedQueryResult[]): string {
  const lines: string[] = [
    `# OSINT Intelligence Dossier`,
    `Generated: ${new Date().toISOString()}`,
    "",
  ];
  for (const res of results) {
    lines.push(`## Target: \`${res.query}\``);
    lines.push(
      `- **Databases:** ${res.totalDatabases} | **Records:** ${res.totalResults} | **Latency:** ${res.searchTimeSec}s | **Cost:** $${res.billedCostUsd.toFixed(4)}`
    );
    lines.push("");
    for (const db of res.databases) {
      lines.push(`### ${db.database} (${db.records.length})`);
      if (db.infoLeak) lines.push(`> ${db.infoLeak}`);
      lines.push("");
      db.records.forEach((rec, i) => {
        const pairs = Object.entries(rec)
          .map(([k, v]) => `**${k}:** \`${v}\``)
          .join(" • ");
        lines.push(`${i + 1}. ${pairs}`);
      });
      lines.push("");
    }
  }
  return lines.join("\n");
}
