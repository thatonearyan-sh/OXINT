import assert from "node:assert/strict";
import test from "node:test";
import {
  analyzeResultsIntelligence,
  buildMarkdownDossier,
  detectInputSignal,
  maskSensitiveValue,
} from "./intel.ts";

test("detectInputSignal identifies email, prefix/domain wildcards, PAN, phone, VIN, IP, composite, and batch", () => {
  assert.equal(detectInputSignal("user@example.com", false).label, "Email Address");
  assert.equal(detectInputSignal("example@", false).label, "Email Prefix (All Domains)");
  assert.equal(detectInputSignal("@gmail.com", false).label, "Domain Email Sweep");
  assert.equal(detectInputSignal("ABCPD1234E", false).label, "Indian PAN ($0 Decode)");
  assert.equal(detectInputSignal("XTA21150053965897", false).label, "Vehicle VIN");
  assert.equal(detectInputSignal("+919876543210", false).label, "International Phone");
  assert.equal(detectInputSignal("86.57.123.68", false).label, "IP Address");
  assert.equal(detectInputSignal("Elon Reeve Musk", false).label, "Multi-Word Phrase");
  assert.equal(detectInputSignal("Petrov 79002206090", false).label, "Composite (AND)");
  assert.equal(detectInputSignal("a@b.com\nc@d.com", true).label, "Batch Sweep (2 targets)");
});

test("analyzeResultsIntelligence aggregates entities, timeline, and password hygiene", () => {
  const intel = analyzeResultsIntelligence([
    {
      query: "example@gmail.com",
      effectiveQuery: "example@gmail.com",
      totalDatabases: 2,
      totalResults: 2,
      upstreamPriceUsd: 0.003,
      billedCostUsd: 0.003,
      searchTimeSec: 0.05,
      cached: false,
      empty: false,
      databases: [
        {
          database: "Breach2023",
          infoLeak: "Occurred in May 2023 exposing emails and plaintext passwords.",
          count: 1,
          records: [{ Email: "example@gmail.com", Password: "secret123", Phone: "79036676647" }],
        },
        {
          database: "Breach2020",
          infoLeak: "Leaked in 2020 with MD5 hashes.",
          count: 1,
          records: [{ Email: "example@gmail.com", "Password(MD5)": "5f4dcc3b5aa765d61d8327deb882cf99", IP: "86.57.123.68" }],
        },
      ],
    },
  ]);

  assert.equal(intel.emails[0]?.value, "example@gmail.com");
  assert.equal(intel.emails[0]?.count, 2);
  assert.equal(intel.plaintextCount, 1);
  assert.equal(intel.hashedCount, 1);
  assert.equal(intel.ips[0]?.value, "86.57.123.68");
  assert.deepEqual(
    intel.timeline.map((t) => t.year),
    ["2020", "2023"]
  );
});

test("analyzeResultsIntelligence extracts profile entities and credential pairs", () => {
  const intel = analyzeResultsIntelligence([
    {
      query: "Petrov Maxim",
      effectiveQuery: '"Petrov Maxim"',
      totalDatabases: 1,
      totalResults: 1,
      upstreamPriceUsd: 0.003,
      billedCostUsd: 0.003,
      searchTimeSec: 0.04,
      cached: false,
      empty: false,
      databases: [
        {
          database: "AutoDB",
          infoLeak: "Leak 2024",
          count: 1,
          records: [
            {
              FullName: "Petrov Maxim Sergeevich",
              DOB: "1995-02-16",
              City: "Moscow",
              Email: "shadow@gmail.com",
              Password: "secret",
              Site: "example.org",
              Telegram: "314159265",
              VIN: "XTA21150053965897",
              Passport: "4510123456",
            },
          ],
        },
      ],
    },
  ]);

  assert.equal(intel.names[0]?.value, "Petrov Maxim Sergeevich");
  assert.equal(intel.dobs[0]?.value, "1995-02-16");
  assert.equal(intel.locations[0]?.value, "Moscow");
  assert.equal(intel.sites[0]?.value, "example.org");
  assert.equal(intel.socials[0]?.value, "314159265");
  assert.equal(intel.vehicles[0]?.value, "XTA21150053965897");
  assert.equal(intel.documents[0]?.value, "4510123456");
  assert.equal(intel.credentialPairs.length, 1);
  assert.equal(intel.credentialPairs[0]?.login, "shadow@gmail.com");
  assert.equal(intel.credentialPairs[0]?.password, "secret");
});

test("maskSensitiveValue redacts emails, passwords, and phones", () => {
  assert.match(maskSensitiveValue("Password", "supersecret"), /^•+$/);
  assert.match(maskSensitiveValue("Email", "aryan@gmail.com"), /^ar•+@gmail\.com$/);
  assert.match(maskSensitiveValue("Phone", "+919876543210"), /^\+91••••10$/);
});

test("buildMarkdownDossier formats clean report", () => {
  const md = buildMarkdownDossier([
    {
      query: "example@gmail.com",
      effectiveQuery: "example@gmail.com",
      totalDatabases: 1,
      totalResults: 1,
      upstreamPriceUsd: 0.003,
      billedCostUsd: 0.003,
      searchTimeSec: 0.04,
      cached: false,
      empty: false,
      databases: [{ database: "TestDB", infoLeak: "Demo leak", count: 1, records: [{ Email: "example@gmail.com" }] }],
    },
  ]);
  assert.match(md, /# OSINT Intelligence Dossier/);
  assert.match(md, /## Target: `example@gmail\.com`/);
  assert.match(md, /### TestDB \(1\)/);
});
