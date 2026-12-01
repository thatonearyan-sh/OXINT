import { analyzeResultsIntelligence, buildMarkdownDossier } from "./intel.ts";
import type { NormalizedQueryResult } from "./types.ts";

function escapeCsvCell(value: string): string {
  const safe = value.replace(/\r?\n/g, " ");
  if (/[",]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/** Flatten normalized query results into RFC-4180 CSV text with UTF-8 BOM for Excel compatibility. */
export function resultsToCsv(results: NormalizedQueryResult[], includeBom: boolean = false): string {
  const dynamicColumns = new Set<string>();

  for (const qRes of results) {
    for (const db of qRes.databases) {
      for (const rec of db.records) {
        for (const col of Object.keys(rec)) {
          dynamicColumns.add(col);
        }
      }
    }
  }

  const sortedCols = Array.from(dynamicColumns).sort();
  const headers = ["Query", "Database", ...sortedCols];
  const lines = [headers.map(escapeCsvCell).join(",")];

  for (const qRes of results) {
    for (const db of qRes.databases) {
      for (const rec of db.records) {
        const row = [
          qRes.query,
          db.database,
          ...sortedCols.map((col) => rec[col] ?? ""),
        ];
        lines.push(row.map(escapeCsvCell).join(","));
      }
    }
  }

  const body = lines.join("\n") + "\n";
  return includeBom ? `\uFEFF${body}` : body;
}

/** Extract clean login:password pairs per source/site as plain text lines. */
export function resultsToCredsTxt(results: NormalizedQueryResult[]): string {
  const intel = analyzeResultsIntelligence(results);
  if (intel.credentialPairs.length === 0) return "";
  return intel.credentialPairs
    .map((p) => `${p.site}\t${p.login}:${p.password}\t[${p.database}]`)
    .join("\n") + "\n";
}

export { buildMarkdownDossier };
