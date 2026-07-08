import type { MetadataRoute } from "next";
import { getSiteOrigin } from "@/lib/config/site";

/**
 * sitemap.xml (Feature 8). The MVP has two public routes: the landing page and
 * the query tool. Both are static, so no lastModified is asserted (a fabricated
 * date would just mislead crawlers).
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = getSiteOrigin();
  return [
    {
      url: `${origin}/`,
      changeFrequency: "monthly",
      priority: 1,
    },
    {
      url: `${origin}/query`,
      changeFrequency: "monthly",
      priority: 0.8,
    },
  ];
}
