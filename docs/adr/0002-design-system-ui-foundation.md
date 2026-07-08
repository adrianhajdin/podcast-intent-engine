# 0002. Design system and UI foundation

**Date**: 2026-07-07
**Status**: Accepted

## Summary

This decision establishes the product's visual language (type, color, spacing, radius, focus) and its two carrier components: the hero intent textarea and the episode result card. It is a foundation feature, built before real data exists, so it works from the known product contract and renders representative sample data. Building it now means Slice 1 (Feature 4) wires real data into components that already look and behave right, instead of both being figured out at once.

## Context

> ⚠️ Premise note: a design system built ahead of the product's real data shape and states carries some risk of speccing components that do not survive contact with real content. That risk is small here because the two carrier components are derived directly from the known product contract (episode, show, reasoning text, timestamp, cover art, meta) and this ADR requires both to render representative sample data now, not just static mockups.

The product currently has a scaffold and nothing else. `app/page.tsx` and `app/query/page.tsx` use ad-hoc Tailwind classes (a pill primary button, an outline secondary button, `max-w-2xl` centered content) duplicated across both files. `app/globals.css` defines exactly two tokens, `--background` and `--foreground`, with a `prefers-color-scheme: dark` override, exposed to Tailwind v4 through `@theme inline`. `app/layout.tsx` wires Geist Sans and Geist Mono via `next/font/google`. ADR 0001 adopted this stack and explicitly deferred the design system to this feature.

The product's whole value is a written reason an episode fits a specific person's stated taste and context. That reasoning prose is what a user reads and judges the product by, so the visual system has to carry hierarchy and calm without competing with that text. Accessibility (keyboard operation, visible focus, semantic structure) and both light and dark rendering are baseline expectations, not later polish. This feature has to produce both the token layer the rest of the app builds on and the two components that will carry real data in Feature 4, plus a human readable `design.md` other slices can reference without re-deriving these decisions.

## Requirements

**User stories**
- As a visitor, I see a calm, readable page with a clear input for describing my taste and context, and I can operate it fully by keyboard.
- As a visitor, I can read a sample result card that shows me exactly what a matched episode and its reasoning will look like, in both light and dark system themes.

**Acceptance criteria**
- AC-1: A semantic design token system (color, type, spacing, radius, focus) is defined as CSS custom properties in `app/globals.css`, exposed to Tailwind v4 via `@theme inline`, covering both light and dark values.
- AC-2: `design.md` exists at the repo root or `docs/` and documents the type scale, color tokens (both themes), spacing scale, radius scale, focus treatment, and the two carrier components.
- AC-3: The intent input renders as a hero multi-line textarea with 3 to 4 tappable example prompts; selecting one fills the textarea; the control is keyboard operable and has a visible focus ring and an associated label.
- AC-4: The result card renders episode title, show title, reasoning prose at the defined reading measure, cover art with a graceful placeholder when missing, episode date and duration, and an optional timestamp pointer slot that renders hidden or empty until Feature 7 fills it.
- AC-5: The result card uses correct semantic landmarks and heading structure (article, heading level for episode title).
- AC-6: All token color pairings (text on background, accent on paper, focus ring on both surfaces) meet WCAG AA: 4.5:1 for body text, 3:1 for large text and UI/focus indicators, verified in both light and dark.
- AC-7: Every interactive element (textarea, example prompt buttons, primary/secondary Button) is reachable and operable by keyboard alone, with a visible `focus-visible` outline.
- AC-8: `pnpm build`, `pnpm typecheck`, and `pnpm lint` all pass with the new components and tokens in place.

## Options considered

**Option 1: A lean token layer plus hand-rolled components (RECOMMENDED)**
Extend the existing `app/globals.css` custom-property and `@theme inline` pattern with a fuller semantic token set, and hand-build the Button, Container, IntentInput, and ResultCard directly in Tailwind classes reading those tokens. No new dependency.
Con: every accessibility detail (focus trapping is not needed here, but roving behavior, ARIA labeling, contrast) is owned by hand, with no upstream library to inherit fixes from.

**Option 2: Adopt a headless component library (Radix, React Aria, or shadcn)**
Use Radix primitives or shadcn-generated components as the base for Button and the textarea, layering the visual tokens on top.
Con: the engineer already decided against a component library dependency for two simple components; this adds a dependency and an abstraction layer to learn and keep updated, for a card and a textarea that do not need it. It does give tested accessibility behavior for free, which is the real benefit foregone.

**Option 3: A dedicated design-token pipeline or build step**
Introduce a token authoring format (e.g. Style Dictionary or a JSON token source) that compiles to CSS custom properties, or move styling into CSS-in-JS.
Con: over-engineered for one app, one engineer, and a token set that fits comfortably in one `@theme inline` block; adds a build step and a new tool to `pnpm build` for no proportional benefit.

## Decision

**Chosen option**: Option 1: a lean token layer (CSS custom properties via Tailwind v4 `@theme`) plus hand-rolled components.

**Implementation skills**: `tailwind-4-docs` (`.agents/skills/tailwind-4-docs/`), `nextjs-app-router-patterns` (`.agents/skills/nextjs-app-router-patterns/`), `vercel-react-best-practices` (`.agents/skills/vercel-react-best-practices/`)

Concrete calls:

- **Serif display face**: Fraunces, loaded via `next/font/google` as `--font-fraunces`, used for headings only (h1 to h3). Runner-up was Newsreader; Fraunces has more warmth and editorial character at large display sizes, which fits the calm-publication direction better.
- **Body and UI sans**: keep Geist Sans, already wired as `--font-geist-sans`. Runner-up Inter. Geist Sans is clean, neutral, and already in the scaffold; switching gains nothing.
- **Monospace**: keep Geist Mono as `--font-geist-mono`, used for the timestamp pointer (e.g. `12:34`) and any inline code. Runner-up the system `ui-monospace` stack.
- **Type scale**: a 1.2 ratio modular scale.
  - Display (h1): 2.75rem / 1.15 (serif)
  - h2: 2.25rem / 1.2 (serif)
  - h3: 1.5rem / 1.3 (serif)
  - Body large (intro paragraphs, reasoning prose): 1.125rem / 1.7 (sans)
  - Body: 1rem / 1.6 (sans)
  - Small (meta, labels): 0.875rem / 1.5 (sans)
  - Micro (timestamp, uppercase eyebrow labels): 0.75rem / 1.4 (sans, tracked wide)
- **Spacing scale**: build on Tailwind v4's default 4px base (no override). Add semantic tokens for the recurring layout gaps: `--space-content-gap: 1.5rem` (stack rhythm inside a card or section), `--space-section-gap: 4rem` (between major page sections). Everything else uses default Tailwind spacing utilities directly.
- **Radius scale**: move off pill-everything. Define `--radius-sm: 0.5rem` (inputs, small controls), `--radius-md: 0.75rem` (cards), `--radius-lg: 1rem` (hero textarea container). The existing primary button pill (`rounded-full`) is replaced with `--radius-sm` for a modest, editorial feel; pill shape is dropped entirely, including from the secondary/outline button.
- **Color tokens** (semantic names, both themes; approximate contrast ratios noted against their paired surface):
  - Light: `--color-paper: #FAF6EF` (background), `--color-ink: #241F17` (foreground, ~14.8:1 on paper), `--color-ink-muted: #6B6154` (secondary text, ~4.6:1 on paper), `--color-border: #E4DCCB`, `--color-card: #FFFFFF` (card surface), `--color-accent: #C97A1A` (ochre, decorative large fills and borders only, ~3.1:1 on paper), `--color-accent-text: #8A5613` (darker ochre for small accent text/links, ~5.1:1 on paper, meets the 4.5:1 body-text bar), `--color-accent-foreground: #FFFBF3` (text on accent-filled surfaces).
  - Dark: `--color-paper: #1B1712` (background), `--color-ink: #F1EAE0` (foreground, ~14.2:1 on paper), `--color-ink-muted: #B3A896` (secondary text, ~5.4:1 on paper), `--color-border: #37312A`, `--color-card: #241F17` (card surface), `--color-accent: #E2A356` (lighter ochre for dark, ~7.9:1 on paper, safe as both fill and small text), `--color-accent-text: #E2A356` (same value; already AA-safe for text in dark), `--color-accent-foreground: #241708` (text on accent-filled surfaces).
  - Focus ring: `--color-focus` maps to `--color-accent-text` in light (~5.1:1 on paper) and `--color-accent` in dark (~7.9:1). The focus indicator is the single most safety-critical color, so it uses the darker, high-margin ochre rather than the bright decorative `--color-accent`, which at ~3.1:1 in light sits right on the 3:1 floor with no buffer.
- **Theming mechanism**: keep the existing pattern exactly. All tokens as CSS custom properties on `:root` in `app/globals.css`, a `prefers-color-scheme: dark` block overriding the same property names, exposed to Tailwind v4 through one extended `@theme inline` block (e.g. `--color-paper`, `--color-ink`, `--color-accent`, etc. mapped to `var(--color-paper)` and so on). Components reference only the Tailwind utility classes generated from these (`bg-paper`, `text-ink`, `border-border`, `text-accent-text`), never raw hex.
- **Focus ring**: one shared token, a 2px solid `--color-focus` outline (the high-margin ochre above, not the decorative bright accent) with a 2px offset, matching the existing `focus-visible:outline-2 focus-visible:outline-offset-2` pattern already in `app/page.tsx`, now pointed at `focus-visible:outline-focus` everywhere instead of `outline-foreground`.
- **Reading measure**: the reasoning prose block gets `max-w-[38rem]` (roughly 62 to 65 characters at the body-large size), the standard comfortable reading measure.
- **Layout and shell**: a shared `Container` primitive (`mx-auto w-full max-w-2xl px-6`, matching the existing pages) is added now and used by all pages. A shared header and footer are deferred to Feature 8 (landing page); this foundation stage keeps each page's own `<main id="main-content">` and does not add a persistent header/nav, since there is no navigation need yet and adding one now risks it being wrong once the real landing page is designed.
- **Component inventory**: net new: `Button` (primary and secondary variants, replacing the duplicated pill/outline classes in `app/page.tsx` and `app/query/page.tsx`), `Container`, `IntentInput` (client component), `ResultCard` (server component). Refactored: `app/page.tsx` and `app/query/page.tsx` adopt `Button` and `Container` in place of their inline classes.
- **Example prompts** (ship as the intent input's defaults): "I run a two-person agency and need something for the 40-minute gym window that actually teaches me something about pricing." / "Long solo drives, I want conversational interviews with operators who've actually built and sold a company." / "Trying to get sharper on negotiation before a big vendor renewal next month, prefer practical over theoretical." / "Background listening while I do admin work, something calm that still respects my attention."
- **Asset strategy**: cover art uses `next/image` with a remote-pattern allowlist added to `next.config` when the Taddy host is known (Feature 4; not yet, since the host is not confirmed at this stage). At this foundation stage, `ResultCard` renders a sample image or, when `coverImageUrl` is undefined, a graceful placeholder (a flat `bg-card` block with a muted icon), which is also the missing-art fallback going forward. Icons are inline SVG, no icon library, consistent with the minimal-dependency, hand-rolled choice.

## Rationale

Option 1 fits the actual constraints: one engineer, two components, a reasoning-first product where restraint matters more than componentry. The existing `app/globals.css` pattern already works and is idiomatic Tailwind v4 (`@theme inline` over custom properties), so extending it rather than replacing it keeps the codebase's one styling convention instead of introducing a second one. Server Components by default and a single `"use client"` island (the intent input) match AGENTS.md and keep the client bundle minimal, which a headless library would not change much but a heavier token pipeline would work against by adding a build step ahead of any real complexity.

The clearest tradeoff is accessibility ownership. Option 2 would have given roving focus, ARIA wiring, and cross-browser quirks handled by a maintained library; hand-rolling the textarea and card means the two components have to be built and tested for keyboard and screen-reader behavior directly, with no upstream to inherit fixes from later. Given the small surface (a textarea and a handful of buttons and links, no modal, no combobox, no listbox), that ownership cost is acceptable and matches the engineer's explicit choice to keep dependencies minimal.

## Feature design

**Data model sketch** (presentation-layer view types only; the real pipeline types live in `lib/pipeline/types.ts` and are mapped onto these in Feature 4):

```ts
/** View type consumed by ResultCard. Presentation shape only, not the pipeline's internal type. */
type EpisodeRecommendation = {
  readonly episodeTitle: string;
  readonly showTitle: string;
  readonly coverImageUrl: string | null; // absent art falls back to placeholder
  readonly publishedAt: string; // ISO date, formatted at render time
  readonly durationMinutes: number;
  readonly reasoning: string; // the "why this fits you" prose, the hero content
  readonly timestampPointer: { readonly label: string; readonly seconds: number } | null; // filled by Feature 7, null until then
};

/** Props for the intent input client component. */
type IntentInputProps = {
  readonly examplePrompts: readonly string[]; // 3 to 4, defined in this ADR
  readonly placeholder?: string;
};
```

**State transitions**: the intent input has four visual states: empty (placeholder visible), typing (value present, submit enabled), submitting (textarea and examples disabled, a pending indicator), and error (inline message, textarea re-enabled). The result area has its own idle, loading, results, empty-results, and error states, each with a defined but not-yet-wired visual. Wiring these to the real `/api/recommend` stream is Feature 4; this feature only defines what each state looks like.

`IntentInput` is a self-contained client island: it owns its own textarea value and example-fill behavior internally and takes no callback prop from its Server Component parent (a Server Component cannot pass an arbitrary client function across the boundary). Submission (posting to `/api/recommend` and consuming the stream) is added inside the component in Feature 4, so its prop contract stays server-serializable (plain data only).

**API surface**: this feature adds no HTTP endpoints. Component and module surface instead:

| Export | File |
| --- | --- |
| `Button` | `components/ui/button.tsx` |
| `Container` | `components/ui/container.tsx` |
| `IntentInput` | `components/intent-input.tsx` |
| `ResultCard` | `components/result-card.tsx` |
| design tokens | `app/globals.css` |
| written spec | `design.md` |

**Key invariants**:
- Every color pairing used by a component meets WCAG AA (4.5:1 body text, 3:1 large text and UI/focus) in both light and dark.
- Every interactive element has a visible `focus-visible` ring and is reachable and operable by keyboard alone.
- Components read color, spacing, radius, and font only through the semantic Tailwind tokens defined in `app/globals.css`, never hardcoded hex or ad-hoc values.
- `ResultCard` is a Server Component; `IntentInput` is the only `"use client"` component in this feature.
- The reasoning prose is constrained to the defined reading measure (`max-w-[38rem]`).

**Security model**: presentation layer only, no auth, no persistence. User-entered intent text is held in local component state and is not persisted by this feature. Any text or URL that will later arrive from the Taddy API or Claude's reasoning output is treated as untrusted: React's default escaping covers text rendering, and `next/image` requires an explicit remote-pattern allowlist before any external image host is used.

**Configuration required**: none for this feature. `next.config` needs a remote image pattern allowlist for the Taddy cover-art host once Feature 4 introduces real URLs; no new secrets or environment variables are needed now.

**Critical test scenarios**:
- Happy path (AC-3, AC-4): the intent input renders with its example prompts, clicking one fills the textarea, and a sample `ResultCard` renders episode title, show title, reasoning, cover art or placeholder, date, and duration.
- Failure and edge case (AC-4): empty-results and error states render with clear, accessible messaging; a card with `coverImageUrl: null` renders the placeholder without layout shift; a long reasoning string wraps correctly within the reading measure without overflowing the card.
- Accessibility (AC-6, AC-7): full keyboard traversal reaches every interactive element in a sensible order with a visible focus ring at each stop, and a contrast check confirms AA in both light and dark for text, accent text, and focus indicators.

## Build plan

1. Define the token layer in `app/globals.css` (paper, ink, ink-muted, border, card, accent, accent-text, accent-foreground for both themes; type, spacing, radius, focus tokens) and wire Fraunces in `app/layout.tsx` alongside the existing Geist fonts. (AC-1)
2. Write `design.md` documenting the type scale, color tokens for both themes, spacing scale, radius scale, focus treatment, and the two carrier components. (AC-2)
3. Build the shared primitives, `Button` (primary and secondary variants) and `Container`, and refactor `app/page.tsx` and `app/query/page.tsx` to use them in place of their duplicated inline classes. (AC-1, AC-7, AC-8)
4. Build `ResultCard` as a Server Component rendering sample `EpisodeRecommendation` data, including the placeholder fallback and the hidden timestamp slot. (AC-4, AC-5, AC-6)
5. Build `IntentInput` as a client component: hero textarea, the four example prompts that fill it on selection, full keyboard and focus support. (AC-3, AC-6, AC-7)
6. Verify: run `pnpm build`, `pnpm typecheck`, `pnpm lint`, and do a manual light/dark and full keyboard pass across both components. (AC-6, AC-7, AC-8)

## Consequences

**Positive**
- The rest of the app has one consistent, named token system to build on instead of ad-hoc classes, satisfying the AGENTS.md rule that recorded decisions are named constants.
- Feature 4 can wire real data straight into `ResultCard` and `IntentInput` without redesigning them.
- No new dependencies added; the bundle stays minimal and RSC-by-default is preserved (one client island).

**Negative and tradeoffs**
- Hand-rolled components mean the team owns every accessibility detail directly (labeling, focus order, contrast) with no upstream library to inherit fixes from if something is missed.
- System-only dark mode (no manual toggle) means a user whose OS theme does not match their preference cannot override it within the app.
- A bespoke token system is one more thing to keep consistent as the app grows; nothing enforces that a future component uses the tokens instead of a stray hex value beyond code review.
- The sample data in `ResultCard` is representative but not real; its shape can still drift once Feature 4 maps actual Taddy and Claude output onto `EpisodeRecommendation`.

**Neutral**
- The primary button changes shape from a full pill to a modest radius; this is a visible but low-risk change since only two placeholder pages currently use it.
- No shared header or footer is introduced yet; each page keeps its own `<main>` landmark until Feature 8.

## Follow-up

- [ ] Add the Taddy remote image host to `next.config`'s image remote patterns when Feature 4 lands.
- [ ] Revisit a manual light/dark toggle if user feedback asks for one.
- [ ] Confirm the reasoning prose reading measure (`max-w-[38rem]`) against real generated text once Feature 4 and Feature 7 produce actual reasoning strings and timestamp pointers.
