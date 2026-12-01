import assert from "node:assert/strict";
import test from "node:test";
import {
  API_RATE_LIMIT_WINDOWS,
  API_UNLIMITED_PLANS,
  classifyRequiredOffers,
  computeTopupBonus,
  creditsToApproxSearches,
  getApiUnlimitedPlan,
  getPackagePlan,
  getTimePassPlan,
  METERED_API_KEY_FEE_USD,
  MIN_STANDALONE_TOPUP_USD,
  PACKAGE_PLANS,
  TIME_PASS_PLANS,
} from "./offers.ts";

test("package plans match confirmed pricing, credits, daily quotas and devices", () => {
  assert.equal(PACKAGE_PLANS.length, 3);
  const core = getPackagePlan("core_9");
  assert.ok(core);
  assert.equal(core.priceUsd, 9);
  assert.equal(core.includedCreditsUsd, 6);
  assert.equal(core.dailyFreeLimit, 10);
  assert.equal(core.maxSessions, 2);
  assert.equal(core.offers.includes("batch"), false);
  assert.equal(core.offers.includes("exports"), false);

  const pro = getPackagePlan("pro_24");
  assert.ok(pro);
  assert.equal(pro.priceUsd, 24);
  assert.equal(pro.includedCreditsUsd, 18);
  assert.equal(pro.dailyFreeLimit, 25);
  assert.equal(pro.maxSessions, 3);
  assert.equal(pro.offers.includes("batch"), true);
  assert.equal(pro.offers.includes("exports"), true);

  const agency = getPackagePlan("agency_59");
  assert.ok(agency);
  assert.equal(agency.priceUsd, 59);
  assert.equal(agency.includedCreditsUsd, 45);
  assert.equal(agency.dailyFreeLimit, 60);
  assert.equal(agency.maxSessions, 4);
  assert.equal(agency.maxQueryLimit, 10000);
});

test("time passes match $14/$29/$49/$69 ladder and device + bonus specs", () => {
  assert.equal(TIME_PASS_PLANS.length, 4);
  const weekly = getTimePassPlan("pass_weekly");
  const monthly = getTimePassPlan("pass_monthly");
  const yearly = getTimePassPlan("pass_yearly");
  const lifetime = getTimePassPlan("pass_lifetime");
  assert.ok(weekly && monthly && yearly && lifetime);

  assert.deepEqual(
    [weekly.priceUsd, monthly.priceUsd, yearly.priceUsd, lifetime.priceUsd],
    [14, 29, 49, 69]
  );
  assert.deepEqual(
    [weekly.maxSessions, monthly.maxSessions, yearly.maxSessions, lifetime.maxSessions],
    [2, 3, 4, 5]
  );
  assert.equal(weekly.maxBatchSize, 10);
  assert.equal(weekly.offers.includes("exports"), false);
  assert.equal(monthly.offers.includes("exports"), true);
  assert.equal(yearly.bonusCreditsUsd, 5);
  assert.equal(yearly.freeApiKeySlots, 1);
  assert.equal(lifetime.durationDays, null);
  assert.equal(lifetime.bonusCreditsUsd, 10);
  assert.equal(lifetime.freeApiKeySlots, 2);
});

test("API unlimited plans, creation fee and 4-window rate limits match spec", () => {
  assert.equal(METERED_API_KEY_FEE_USD, 1);
  assert.equal(MIN_STANDALONE_TOPUP_USD, 5);
  assert.equal(API_UNLIMITED_PLANS.length, 4);
  assert.equal(getApiUnlimitedPlan("api_1m")?.priceUsd, 40);
  assert.equal(getApiUnlimitedPlan("api_3m")?.priceUsd, 75);
  assert.equal(getApiUnlimitedPlan("api_6m")?.priceUsd, 129);
  assert.equal(getApiUnlimitedPlan("api_1y")?.priceUsd, 199);

  assert.deepEqual(API_RATE_LIMIT_WINDOWS, {
    perSecond: 3,
    perMinute: 120,
    perHour: 600,
    perDay: 4500,
  });
});

test("progressive bonus topup curve awards $0 <$5, +$0.50 $5-$14.99, and +10% on $15+", () => {
  assert.deepEqual(computeTopupBonus(4.99), {
    depositUsd: 4.99,
    bonusUsd: 0,
    totalCreditedUsd: 4.99,
    bonusLabel: "No bonus under $5",
  });
  assert.deepEqual(computeTopupBonus(5), {
    depositUsd: 5,
    bonusUsd: 0.5,
    totalCreditedUsd: 5.5,
    bonusLabel: "+$0.50 bonus",
  });
  assert.deepEqual(computeTopupBonus(14.99), {
    depositUsd: 14.99,
    bonusUsd: 0.5,
    totalCreditedUsd: 15.49,
    bonusLabel: "+$0.50 bonus",
  });
  assert.deepEqual(computeTopupBonus(15), {
    depositUsd: 15,
    bonusUsd: 1.5,
    totalCreditedUsd: 16.5,
    bonusLabel: "+10% bonus",
  });
  assert.deepEqual(computeTopupBonus(75), {
    depositUsd: 75,
    bonusUsd: 7.5,
    totalCreditedUsd: 82.5,
    bonusLabel: "+10% bonus",
  });
});

test("creditsToApproxSearches scales $10 = 750 searches", () => {
  assert.equal(creditsToApproxSearches(0), 0);
  assert.equal(creditsToApproxSearches(10), 750);
  assert.equal(creditsToApproxSearches(6), 450);
  assert.equal(creditsToApproxSearches(18), 1350);
  assert.equal(creditsToApproxSearches(45), 3375);
});

test("classifyRequiredOffers detects single and batch scopes cleanly", () => {
  assert.deepEqual(classifyRequiredOffers("test@example.com"), ["email"]);
  assert.deepEqual(classifyRequiredOffers("+919876543210"), ["phone"]);
  assert.deepEqual(classifyRequiredOffers("8.8.8.8"), ["ip_leak"]);
  assert.deepEqual(classifyRequiredOffers(["test@example.com", "8.8.8.8"]), [
    "batch",
    "email",
    "ip_leak",
  ]);
});
