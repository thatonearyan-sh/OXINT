import assert from "node:assert/strict";
import test from "node:test";
import { resultsToCsv } from "./export.ts";
import {
  calculateQueryCostUsd,
  clampLimit,
  countEffectiveWords,
  estimateQuery,
  estimateRetailQueryCostUsd,
  formatQuery,
  parseBatchInput,
  RETAIL_COST_MULTIPLIER,
  toRetailCostUsd,
  wordCountToComplexity,
} from "./query.ts";

test("clampLimit enforces [100, 10000]", () => {
  assert.equal(clampLimit(undefined), 100);
  assert.equal(clampLimit(10), 100);
  assert.equal(clampLimit(500), 500);
  assert.equal(clampLimit(99999), 10000);
});

test("formatQuery handles phones, IPs, names, and preserves composite AND queries", () => {
  assert.equal(formatQuery("+91 98765-43210", "smart"), "+919876543210");
  assert.equal(formatQuery("86.57.123.68", "smart"), "86.57.123.68");
  assert.equal(formatQuery("Elon Reeve Musk", "smart"), '"Elon Reeve Musk"');
  assert.equal(formatQuery("Elon Reeve Musk", "raw"), "Elon Reeve Musk");
  assert.equal(formatQuery("example@gmail.com", "smart"), "example@gmail.com");
  // Composite AND queries must NOT be wrapped into literal quoted strings
  assert.equal(formatQuery("Petrov 79002206090", "smart"), "Petrov 79002206090");
  assert.equal(formatQuery("Maxim Sergeevich 127.0.0.1", "smart"), "Maxim Sergeevich 127.0.0.1");
  assert.equal(formatQuery("Petrov Maxim Sergeevich 02/16/1995", "smart"), "Petrov Maxim Sergeevich 02/16/1995");
  assert.equal(formatQuery("ShadowPlayer228 16.08.1994", "smart"), "ShadowPlayer228 16.08.1994");
});

test("complexity and pricing match verified LeakOSINT math", () => {
  assert.equal(countEffectiveWords('"Elon Reeve Musk"'), 1);
  assert.equal(countEffectiveWords("Elon Reeve Musk"), 3);
  assert.equal(wordCountToComplexity(1), 1);
  assert.equal(wordCountToComplexity(3), 16);
  assert.equal(calculateQueryCostUsd(100, 1), 0.003);
  assert.equal(calculateQueryCostUsd(100, 16), 0.009);

  const est = estimateQuery("Elon Reeve Musk", 100, "smart");
  assert.equal(est.estimatedCostUsd, 0.003);
  assert.equal(est.potentialSavingsUsd, 0.006);

  assert.equal(RETAIL_COST_MULTIPLIER, 40 / 9);
  assert.equal(toRetailCostUsd(0.003), 0.013333);
  assert.equal(estimateRetailQueryCostUsd("example@gmail.com", 100, "smart"), 0.013333);
  assert.ok(Math.abs(toRetailCostUsd(0.003) * 750 - 10) < 0.001);
});

test("parseBatchInput deduplicates and caps at 25", () => {
  const input = Array.from({ length: 30 }, (_, i) => `user${i}@example.com`);
  input.push("user0@example.com", "  ");
  assert.equal(parseBatchInput(input).length, 25);
});

test("resultsToCsv escapes quotes and commas cleanly", () => {
  const csv = resultsToCsv([
    {
      query: "example@gmail.com",
      effectiveQuery: "example@gmail.com",
      totalDatabases: 1,
      totalResults: 1,
      upstreamPriceUsd: 0.003,
      billedCostUsd: 0.003,
      searchTimeSec: 0.05,
      cached: false,
      empty: false,
      databases: [
        {
          database: "Demo, DB",
          infoLeak: "info",
          count: 1,
          records: [{ Email: "example@gmail.com", Note: 'hi "user"' }],
        },
      ],
    },
  ]);
  assert.match(csv, /^Query,Database,Email,Note/);
  assert.match(csv, /"Demo, DB"/);
  assert.match(csv, /"hi ""user"""/);
});
