import { ImageResponse } from "next/og";
import { SITE_NAME, SITE_TAGLINE } from "@/lib/config/site";

/**
 * Generated social card (Feature 8). Rendered at build time by next/og's
 * ImageResponse, which runs outside Tailwind, so the design tokens are inlined
 * as raw values here (mirroring app/globals.css / design.md, ADR 0002): warm
 * paper, near-black ink, one ochre accent. This is the only place raw hex is
 * legitimate, since utilities are not available in a satori render.
 */
export const alt = `${SITE_NAME} — ${SITE_TAGLINE}`;

export const size = { width: 1200, height: 630 };

export const contentType = "image/png";

const PAPER = "#FAF6EF";
const INK = "#241F17";
const INK_MUTED = "#6B6154";
const ACCENT_TEXT = "#8A5613";

export default function OpengraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: PAPER,
        padding: "80px",
      }}
    >
      <div
        style={{
          fontSize: 26,
          letterSpacing: 6,
          textTransform: "uppercase",
          color: ACCENT_TEXT,
        }}
      >
        {SITE_NAME}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
        <div
          style={{
            fontSize: 76,
            fontWeight: 600,
            lineHeight: 1.1,
            color: INK,
            maxWidth: 900,
          }}
        >
          {SITE_TAGLINE}
        </div>
        <div style={{ fontSize: 30, color: INK_MUTED, maxWidth: 860 }}>
          Specific episodes, not shows, each with a written reason it fits.
        </div>
      </div>
      <div style={{ height: 10, width: 160, backgroundColor: ACCENT_TEXT }} />
    </div>,
    size,
  );
}
