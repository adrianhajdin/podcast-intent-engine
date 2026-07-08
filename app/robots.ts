import type { MetadataRoute } from "next";
import { getSiteOrigin } from "@/lib/config/site";

/**
 * robots.txt (Feature 8). Public pages are crawlable; the pipeline endpoint is
 * not a page and has nothing to index, so it is disallowed. Points crawlers at
 * the sitemap for discovery.
 */
export default function robots(): MetadataRoute.Robots {
  const origin = getSiteOrigin();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: "/api/",
    },
    sitemap: `${origin}/sitemap.xml`,
    host: origin,
  };
}
