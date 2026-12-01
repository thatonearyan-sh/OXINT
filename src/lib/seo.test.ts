import assert from "node:assert/strict";
import test from "node:test";
import {
  buildFaqJsonLd,
  buildPageMetadata,
  buildSoftwareJsonLd,
  CONTACT,
  getSeoToolBySlug,
  MAIN_FAQS,
  SEO_TOOL_PAGES,
} from "./seo.ts";

test("SEO_TOOL_PAGES covers all 6 utilities with unique slugs and FAQs", () => {
  assert.equal(SEO_TOOL_PAGES.length, 6);
  const slugs = new Set(SEO_TOOL_PAGES.map((t) => t.slug));
  assert.equal(slugs.size, 6);
  assert.ok(getSeoToolBySlug("pan-decoder"));
  assert.ok(getSeoToolBySlug("domain-dns"));
  assert.equal(getSeoToolBySlug("missing-tool"), null);
  for (const t of SEO_TOOL_PAGES) {
    assert.ok(t.faqs.length >= 1, `Missing FAQ for ${t.slug}`);
  }
});

test("MAIN_FAQS and JSON-LD builders produce valid Schema.org structures", () => {
  assert.ok(MAIN_FAQS.length >= 12);
  const faqSchema = buildFaqJsonLd(MAIN_FAQS);
  assert.equal(faqSchema["@type"], "FAQPage");
  assert.equal(faqSchema.mainEntity.length, MAIN_FAQS.length);

  const swSchema = buildSoftwareJsonLd();
  assert.equal(swSchema["@type"], "SoftwareApplication");
  assert.ok(swSchema.offers.length >= 10);

  const meta = buildPageMetadata({
    title: "Test Page",
    description: "Desc",
    path: "/faq",
  });
  assert.equal(meta.alternates?.canonical, "https://oxint.in/faq");
  assert.equal(CONTACT.support, "support@oxint.in");
  assert.equal(CONTACT.telegramLabel, "t.me/thatonearyan");
});
