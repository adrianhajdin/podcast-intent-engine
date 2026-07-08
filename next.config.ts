import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Episode/show cover art comes from Taddy, whose URLs point at arbitrary
  // podcast CDNs (megaphone.imgix.net, substackcdn.com, and one per host as the
  // curated catalog grows). next/image blocks any remote host not allowlisted
  // here, so a fixed host list would break at runtime the moment a show ships
  // art from a new CDN. These URLs are server-sourced from Taddy, never user
  // input, so we allow any HTTPS host rather than chase an unbounded allowlist.
  images: {
    remotePatterns: [{ protocol: "https", hostname: "**" }],
  },
};

export default nextConfig;
