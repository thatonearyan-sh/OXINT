import type { MetadataRoute } from "next";
import { getSiteUrl, SEO_TOOL_PAGES } from "@/lib/seo";

export default function sitemap(): MetadataRoute.Sitemap {
  const siteUrl = getSiteUrl();
  const now = new Date();

  const corePages: MetadataRoute.Sitemap = [
    { url: siteUrl, lastModified: now, changeFrequency: "daily", priority: 1.0 },
    { url: `${siteUrl}/pricing`, lastModified: now, changeFrequency: "daily", priority: 0.95 },
    { url: `${siteUrl}/faq`, lastModified: now, changeFrequency: "weekly", priority: 0.95 },
    { url: `${siteUrl}/tools`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${siteUrl}/api-access`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${siteUrl}/api-docs`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${siteUrl}/changelog`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: `${siteUrl}/status`, lastModified: now, changeFrequency: "daily", priority: 0.75 },
    { url: `${siteUrl}/checkout`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${siteUrl}/terms`, lastModified: now, changeFrequency: "monthly", priority: 0.45 },
    { url: `${siteUrl}/privacy`, lastModified: now, changeFrequency: "monthly", priority: 0.45 },
  ];

  const toolPages: MetadataRoute.Sitemap = SEO_TOOL_PAGES.map((tool) => ({
    url: `${siteUrl}/tools/${tool.slug}`,
    lastModified: now,
    changeFrequency: "weekly",
    priority: 0.85,
  }));

  return [...corePages, ...toolPages];
}
