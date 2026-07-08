/**
 * Public site identity and canonical origin (Feature 8: landing page & SEO).
 *
 * The shareable metadata (title, description, Open Graph, sitemap, robots) and
 * the landing copy all read the product name and pitch from here, so the
 * <head>, the page, and social cards never drift apart.
 *
 * The origin is resolved lazily from env at render time. These are non-secret
 * values (safe to read outside getServerEnv): an explicit NEXT_PUBLIC_SITE_URL
 * wins, then Vercel's system-provided production or deploy host, then localhost
 * for a fresh clone. A clone with no env still builds and boots.
 */

export const SITE_NAME = "Podcast Intent Engine" as const;

export const SITE_TAGLINE =
  "Episodes that fit what you are actually working on." as const;

export const SITE_DESCRIPTION =
  "Describe your taste and what you are working on. Get specific podcast episodes back, not shows, each with a written reason it fits." as const;

const DEV_ORIGIN = "http://localhost:3000";

/** The canonical origin (scheme + host, no trailing slash) for absolute URLs. */
export function getSiteOrigin(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return explicit.replace(/\/+$/, "");

  const vercelProduction = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (vercelProduction) return `https://${vercelProduction}`;

  const vercelDeploy = process.env.VERCEL_URL;
  if (vercelDeploy) return `https://${vercelDeploy}`;

  return DEV_ORIGIN;
}

/** The canonical origin as a URL, for Next's Metadata `metadataBase`. */
export function getSiteUrl(): URL {
  return new URL(getSiteOrigin());
}
