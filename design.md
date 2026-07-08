# Design system

The visual language for the Podcast Intent Engine. Governed by [ADR 0002](docs/adr/0002-design-system-ui-foundation.md). The product's value is a written reason an episode fits you, so the system carries hierarchy and calm without competing with that reasoning prose. It reads as a calm publication: warm paper, near-black ink, one ochre accent.

Tokens are defined in [app/globals.css](app/globals.css) as CSS custom properties on `:root`, overridden under `prefers-color-scheme: dark`, and exposed to Tailwind v4 through a single `@theme inline` block. Components read only the generated Tailwind utilities (`bg-paper`, `text-ink`, `border-border`, `outline-focus`), never raw hex. Dark mode is system-driven; there is no manual toggle.

## Type

Three faces, loaded via `next/font/google` in [app/layout.tsx](app/layout.tsx):

- **Fraunces** (`font-serif`, `--font-fraunces`): display headings only, h1 to h3. Warm, editorial character at large sizes.
- **Geist Sans** (`font-sans`, `--font-geist-sans`): body and UI. The default body font.
- **Geist Mono** (`font-mono`, `--font-geist-mono`): the timestamp pointer and inline code.

Scale: a 1.2 modular ratio. Each size ships its paired line-height, so `text-display` already sets leading.

| Token | Size / line-height | Face | Use |
| --- | --- | --- | --- |
| `text-display` | 2.75rem / 1.15 | serif | h1, page hero |
| `text-h2` | 2.25rem / 1.2 | serif | section headings |
| `text-h3` | 1.5rem / 1.3 | serif | episode title in a card |
| `text-body-lg` | 1.125rem / 1.7 | sans | intro paragraphs, reasoning prose |
| `text-body` | 1rem / 1.6 | sans | default body |
| `text-small` | 0.875rem / 1.5 | sans | meta, labels |
| `text-micro` | 0.75rem / 1.4 | sans/mono | timestamp, uppercase eyebrow labels (tracked wide) |

**Reading measure:** reasoning prose is constrained to `max-w-[38rem]` (roughly 62 to 65 characters at the body-large size), the comfortable reading width.

## Color

Semantic names, both themes. Raw values live under distinct property names (`--paper`, `--ink`, ...) and map to Tailwind color tokens (`--color-paper`, ...) via `@theme inline`, so a single utility follows the light/dark override. Contrast ratios are against the paired surface; all meet WCAG AA (4.5:1 body text, 3:1 large text and UI/focus).

| Token | Light | Dark | Role |
| --- | --- | --- | --- |
| `paper` | `#FAF6EF` | `#1B1712` | page background |
| `ink` | `#241F17` (~14.8:1) | `#F1EAE0` (~14.2:1) | primary text |
| `ink-muted` | `#6B6154` (~4.6:1) | `#B3A896` (~5.4:1) | secondary text, meta |
| `border` | `#E4DCCB` | `#37312A` | hairlines, card and input borders |
| `card` | `#FFFFFF` | `#241F17` | card surface |
| `accent` | `#C97A1A` (~3.1:1) | `#E2A356` (~7.9:1) | decorative large fills and borders only |
| `accent-text` | `#8A5613` (~5.1:1) | `#E2A356` | accent small text and links |
| `accent-foreground` | `#FFFBF3` | `#241708` | text on an accent-filled surface |

**Accent discipline:** `accent` (`#C97A1A`) sits at ~3.1:1 in light, right on the 3:1 floor, so it is for large decorative fills and borders only, never small text. For accent-colored text or links, use `accent-text`, which clears the 4.5:1 body bar. In dark both collapse to one AA-safe value.

## Focus

One shared treatment on every interactive element: a 2px solid `outline-focus` outline with a 2px offset (`focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus`). The focus color is the single most safety-critical color, so `focus` maps to the darker high-margin ochre (`accent-text`, ~5.1:1 in light) rather than the bright decorative `accent`, keeping a comfortable buffer above the 3:1 UI floor.

## Spacing

Built on Tailwind v4's default 4px scale (unchanged). Two semantic layout gaps on top:

- `content-gap` (`--spacing-content-gap`, 1.5rem): stack rhythm inside a card or section. Utilities like `gap-content-gap`.
- `section-gap` (`--spacing-section-gap`, 4rem): between major page sections. `gap-section-gap`.

Everything else uses default Tailwind spacing utilities directly.

## Radius

No pills. Modest, editorial:

- `rounded-sm` (`--radius-sm`, 0.5rem): inputs, small controls, buttons.
- `rounded-md` (`--radius-md`, 0.75rem): cards.
- `rounded-lg` (`--radius-lg`, 1rem): the hero textarea container.

## Layout primitives

- **`Container`** ([components/ui/container.tsx](components/ui/container.tsx)): the page reading column, `mx-auto w-full max-w-2xl px-6`. Every page uses it; there is no shared header or footer yet (deferred to Feature 8). Each page keeps its own `<main id="main-content">` landmark.
- **`Button`** ([components/ui/button.tsx](components/ui/button.tsx)): `primary` (ink-filled) and `secondary` (outline) variants at `rounded-sm`. `buttonVariants(variant)` exports the class string so a `next/link` can wear the same styling without nesting `<a>` inside `<button>`; interactive submits use the `<Button>` element.

## Carrier components

The two components that carry the product. Both are built to take real data in Feature 4; here they render representative sample data on `/query`.

### IntentInput

[components/intent-input.tsx](components/intent-input.tsx). The hero intent control and the only `"use client"` island in the foundation. A labelled multi-line textarea plus 3 to 4 tappable example prompts that fill the textarea on selection. Self-contained: it owns its own value and takes no callback prop (server-serializable props only). Submit enables once there is non-whitespace input.

States: **empty** (placeholder), **typing** (submit enabled) are wired now. **Submitting** (controls disabled, pending indicator) and **error** (inline message, textarea re-enabled) are defined visually and wired to `/api/recommend` in Feature 4, inside this component.

### ResultCard

[components/result-card.tsx](components/result-card.tsx). A Server Component rendering one matched episode as an `<article>` with an `<h3>` episode title. It shows the show title, episode title, the "why this fits you" reasoning at the reading measure (the hero content), cover art via `next/image` with a graceful placeholder (a flat bordered block with a muted waveform mark) when `coverImageUrl` is null, and an episode date and duration. An optional timestamp pointer slot stays hidden until Feature 7 fills it. The presentation view type is `EpisodeRecommendation`; Feature 4 maps the real pipeline type onto it.

## Invariants

- Every color pairing meets WCAG AA in both light and dark.
- Every interactive element has a visible `focus-visible` ring and is keyboard operable.
- Components read color, spacing, radius, and font only through the semantic tokens, never hardcoded hex.
- `ResultCard` is a Server Component; `IntentInput` is the only client component in this feature.
- Reasoning prose is constrained to `max-w-[38rem]`.
