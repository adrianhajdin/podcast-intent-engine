<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Podcast Intent Engine

A podcast episode recommender that matches on what a user says about their taste and current life or business context, not on listening history. It returns specific episodes (not shows), each with a written reason it fits. The match reasoning is the product. MVP is a stateless single query over an on-demand pipeline.

## Stack
See [ADR 0001](docs/adr/0001-adopt-nextjs-vercel-typescript-stack.md) for the full decision and rationale.

- **Language:** TypeScript on Node 22 (strict mode). Package manager: pnpm.
- **Framework:** Next.js 16, App Router. React 19, React Server Components with streaming SSR.
- **Styling:** Tailwind CSS v4 (baseline only; the design system is deferred to Feature 3).
- **Pipeline:** a streamed request-time serverless function on Vercel Fluid Compute (`app/api/recommend/route.ts`), streaming newline-delimited JSON events. Stage logic lives in `lib/pipeline/`.
- **Vendors (one key each, read at request time):** Anthropic Claude Sonnet 5 (ranking + reasoning), Voyage `voyage-4-lite` (embeddings), Taddy GraphQL (podcast data + transcripts). Model ids are fixed in `lib/config/models.ts`; keys are read via `getServerEnv()` in `lib/config/env.ts`.
- **Hosting / observability:** Vercel Pro; Sentry (deferred install).

## Commands
- `pnpm dev` — run the dev server
- `pnpm build` — production build (must pass before a slice is done)
- `pnpm start` — serve the production build
- `pnpm lint` — Biome check (`biome check`); `pnpm lint:fix` to autofix, `pnpm format` to format
- `pnpm typecheck` — `tsc --noEmit`

## Build approach
Tracer Bullet: wire the whole pipeline end to end at the thinnest depth first, prove the match quality is real, then thicken one stage at a time. The roadmap header is the source of truth; a feature row may override with an `Approach` tag.

## Rules
Architecture leans functional and immutable, which the scaffold already models. Match the surrounding code.

- **Functional and immutable.** Function components, pure helpers, no classes. Prefer `readonly` and `as const`; do not mutate inputs.
- **Strict types, no `any` at boundaries.** Validate untrusted input at the edge (Route Handlers, vendor responses) and fail closed with a clear message, as `app/api/recommend/route.ts` does. TypeScript `strict` is on; keep it green (`pnpm typecheck`).
- **Server-only secrets.** Anything reading `process.env` (e.g. `lib/config/env.ts`) is server-only and must never be imported into client code. Read and validate env lazily at request time, never at module top level, so `next build` and a fresh clone still boot without secrets.
- **Recorded decisions are constants, not magic strings.** Model ids and other ADR-fixed values live in `lib/config/` as named constants; do not inline them, and do not change them without an ADR.
- **Server Components by default.** Reach for `"use client"` only when a component genuinely needs interactivity or browser APIs.
- **Accessibility is baseline.** Keyboard-navigable, visible `focus-visible` outlines, a skip target (`id="main-content"`), semantic landmarks. See `app/page.tsx`.
- **Path alias.** Import from `@/…` (maps to repo root), not long relative chains.
- **Doc comments explain why.** Non-obvious modules carry a short block comment stating intent and linking the governing ADR/feature, matching the existing files. Skip comments that only restate the code.
- **Plain language, no dashes as punctuation.** In prose and comments, use commas or parentheses instead of em/en dashes or a hyphen-as-pause. Hyphens inside identifiers and package names are fine.

### Framework skill conventions (per ADR 0001)
When writing code in these areas, follow the installed skills:
- **React on Vercel / performance:** `vercel-react-best-practices`
- **App Router patterns (Server Components, streaming, data fetching):** `nextjs-app-router-patterns`
- **Tailwind v4 utilities and config:** `tailwind-4-docs`
- **Claude / Anthropic API usage (models, structured outputs, streaming, effort):** `claude-api`

## Tooling
Foundation tooling is captured here and installed in Feature 2 via `/develop tooling`.

- **Formatter + linter:** Biome (replaces ESLint + Prettier with one fast tool). Installed and in force; ESLint is fully removed (Biome-only). Config in `biome.json`: two-space indent, `next` and `react` recommended lint domains, import organizing on, CSS files excluded from formatting. No lint strictness beyond the baseline recommended rules.
- **Pre-commit:** none. No local commit-time gate by choice.
- **CI:** none for now. Add later when there is more to protect.

### Installed skills / MCPs
- Installed (community skills): `vercel-react-best-practices`, `nextjs-app-router-patterns`, `tailwind-4-docs` (all from ADR 0001), plus `claude-api`.
- MCPs: none installed. A Sentry MCP could pair with the deferred Sentry install; revisit when observability lands.

## Context files
- [lib/AGENTS.md](lib/AGENTS.md) — the recommendation pipeline, vendor clients, and config conventions
