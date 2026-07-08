# Roadmap — Podcast Intent Engine

A podcast episode recommender that matches on what a user says about their taste and their current life or business context, not on listening history. It returns specific episodes (not shows) with a clear per-episode reason it fits, ideally pointing to the moment in the episode where the topic comes up. Built for business and professional listeners first. The match reasoning is the product.

**Build approach:** Tracer Bullet — wire the whole pipeline end to end at the thinnest depth first, prove the match quality is real, then thicken one stage at a time.
**Weight profile:** the core recommendation thread and the reasoning-and-timestamps slice are full (they carry the whole product risk); everything else is lean or medium.
**Scope note:** MVP is a stateless single query (no accounts, nothing persisted) over an on-demand pipeline scoped to a curated set of business shows. There are no persistent domain entities, so there is no classic data-model foundation. The only data is a small curated show registry (seeded in Slice 1) and an optional transcript/embedding cache (deferred until query cost proves it is needed).

## At a glance

| # | Feature | Phase | Status |
|---|---------|-------|--------|
| 1 | Stack & architecture | Foundation | in-progress |
| 2 | Coding standards & tooling | Foundation | in-progress |
| 3 | Design system & UI foundation | Foundation | in-progress |
| 4 | Core recommendation thread | Slice 1 | in-progress |
| 5 | Transcript coverage & quality | Slice 2 | in-progress |
| 6 | Retrieval quality & catalog breadth | Slice 3 | in-progress |
| 7 | Match reasoning & timestamps | Slice 4 | in-progress |
| 8 | Landing page & SEO | Slice 5 | in-progress |

## Foundations

### 1. Stack & architecture
Decide the stack and scaffold a runnable project so every later slice builds on real structure. Includes how the pipeline executes (request-time functions vs a longer-running server), since transcription and LLM calls per query are slow and may need background handling. Records light standards preferences (language, framework taste) in the same pass.
**Done when:** the stack is recorded in an ADR and the empty scaffold boots locally and passes build.
ADR 1 · [docs/adr/0001-adopt-nextjs-vercel-typescript-stack.md](../adr/0001-adopt-nextjs-vercel-typescript-stack.md) · code in `app/`, `lib/`
- [x] Design it (ADR): `/architect stack & architecture`
- [x] Build it: `/develop stack & architecture`
  - [x] Scaffold the Next.js 16 (App Router) TypeScript app with pnpm on Node 22
  - [x] Add Tailwind v4 and a minimal app shell (landing route + query route placeholders)
  - [x] Stand up the streamed pipeline function skeleton and wire vendor SDK config (Anthropic, Voyage, Taddy env keys)
  - [x] Boots locally and passes build
- [ ] Test it: `/test stack & architecture`

### 2. Coding standards & tooling
Capture conventions, then install lint, format, and pre-commit enforcement from the real scaffolded project.
**Done when:** root `AGENTS.md` reflects the real stack, and lint/format/pre-commit run clean.
- [ ] Capture conventions + tooling choices: `/audit`
- [x] Install the tooling: `/develop tooling` · Biome 2.5 · config in `biome.json`
- [ ] Check it runs clean: `/test`

### 3. Design system & UI foundation
Visual language, layout primitives, and the two components that carry the product: the single free-text intent input and the result card that renders an episode with its "why this fits you" reasoning (and later a timestamp pointer). Accessible and keyboard-friendly.
**Done when:** `design.md` covers type, color, spacing, and these components, and base components handle focus and keyboard.
ADR 2 · [docs/adr/0002-design-system-ui-foundation.md](../adr/0002-design-system-ui-foundation.md) · code in `app/`, `components/`, `design.md`
- [x] Design it (ADR): `/architect design system & UI foundation`
- [x] Build it: `/develop design system & UI foundation`
  - [x] Define the semantic token layer (color light/dark, type, spacing, radius, focus) and wire the Fraunces serif font
  - [x] Write `design.md` covering type, color, spacing, radius, focus, and the two carrier components
  - [x] Build the shared primitives (Button variants, Container) and refactor the placeholder pages onto them
  - [x] Build the ResultCard server component with sample data, placeholder art, and the timestamp slot
  - [x] Build the IntentInput client island (hero textarea + example prompts) with full keyboard and focus support
- [ ] Test it: `/test design system & UI foundation`

## Slice 1 — Core recommendation thread

### 4. Core recommendation thread · full
The whole pipeline at its thinnest real depth, wired end to end: a user describes their taste and context in one box, the engine pulls candidate episodes from a couple of curated business shows via an external podcast API, gets a transcript or summary for each, embeds them, retrieves the closest to the stated intent in memory, then makes one LLM call that ranks the top few and writes the per-episode "why this fits you." Results render on screen. This is the walking skeleton and the shared pipeline ADR every later slice leans on. Seeds the small curated show registry.
**Done when:** a real query over a couple of curated shows returns 3 to 5 specific episodes, each with a written reason it fits, from a live end-to-end run (API to transcript to embedding to retrieval to LLM to UI).
ADR 3 · [docs/adr/0003-core-recommendation-pipeline.md](../adr/0003-core-recommendation-pipeline.md) · code in `lib/pipeline/`, `lib/vendors/`, `lib/config/`, `app/api/recommend/`, `app/query/`
- [x] Design it (ADR): `/architect core recommendation thread`
- [x] Build it: `/develop core recommendation thread`
  - [x] Seed and verify the curated show UUIDs against live Taddy (Lenny's, My First Million, Acquired all resolved), plus the pipeline tuning constants
  - [x] Implement candidate fetch and per-candidate transcript fetch (bounded-parallel, timeout, drop-on-failure with description fallback)
  - [x] Implement naive chunking plus the single batched Voyage embed, and brute-force cosine retrieval to a 6-episode shortlist
  - [x] Implement the one streamed Claude ranking call with schema output, shortlist validation, and the whole-query error path
  - [x] Wire the query page to stream from `/api/recommend` and render result cards, proven with a live end-to-end run (query to 4 streamed recommendations)
- [ ] Test it: `/test core recommendation thread`

## Slice 2 — Transcripts everywhere

### 5. Transcript coverage & quality
Thicken the transcript stage so candidates without an API-provided transcript still get one (generate from audio), and chunk transcripts so retrieval works on passages, not whole episodes. Removes the Slice 1 dependency on shows that happen to ship transcripts.
**Done when:** an episode with no supplied transcript is transcribed and chunked, and retrieval runs over passages for every candidate.
ADR 4 · [docs/adr/0004-transcript-coverage-and-quality.md](../adr/0004-transcript-coverage-and-quality.md) · code in `lib/vendors/`, `lib/pipeline/stages/`, `lib/config/`
- [x] Design it (ADR): `/architect transcript coverage & quality`
- [x] Build it: `/develop transcript coverage & quality` (fixed a landed query bug: the hot-path read was missing the required `id` on `TranscriptItem`, so every candidate silently fell back to description; proven live, 20/20 candidates now transcript-sourced)
  - [x] Extend the Taddy client: read `taddyTranscribeStatus` + timecoded segments, return the three-state result, and add the on-demand transcription request
  - [x] Add the transcribe-request timeout and per-query request cap to `lib/config/pipeline.ts`
  - [x] Wire the transcript stage to prefer ready transcripts and fire a non-blocking `after()` warm-up (status-gated, capped) with description fallback
  - [x] Capture segment timecodes on `CandidateTranscript` and confirm chunking/retrieval run over passages end to end
  - [x] Move the Taddy account to Pro tier and prove it with a live query (account has transcript access; live query returned real `COMPLETED` transcript text end to end. Cold→warm cycle not observed only because the curated catalog is already fully `COMPLETED`; warm-up query shape validated live)
- [ ] Test it: `/test transcript coverage & quality`

## Slice 3 — Sharper retrieval

### 6. Retrieval quality & catalog breadth
Curated shows are the transcript-and-timestamp primary (they carry readable, free transcripts); intent-driven discovery runs on every query as a breadth widener merged on top, but is not relied on for transcript grounding. This inverts the original open-discovery-primary design after a diagnosis that ~90% of Taddy-searched episodes have no readable transcript on Pro, and it retires ADR 0004's on-demand warm-up (non-viable at 100/month). Supersedes ADR 0003's candidate-sourcing decision (AC-2). See the ADR 0006 amendment.
**Done when:** every query sources curated latest-N first with intent discovery topping up breadth, no on-demand warm-up fires, and the shortlist is dominated by transcript-grounded (timestampable) episodes.
ADR 6 · [docs/adr/0006-intent-driven-candidate-discovery.md](../adr/0006-intent-driven-candidate-discovery.md) · code in `lib/pipeline/stages/`, `lib/vendors/`, `lib/config/`, `lib/pipeline/`
- [x] Design it (ADR): `/architect retrieval quality & catalog breadth`
- [x] Build it: `/develop retrieval quality & catalog breadth` (build delta: Haiku 4.5 rejects the `effort` param live, so the expansion call sends none; the ADR's cheap-Haiku intent is otherwise met. Proven end to end via the live route: a bootstrapped-SaaS query returned 4 grounded recs sourced entirely from shows outside the curated 3)
  - [x] Add `QUERY_EXPANSION_MODEL` and the new pipeline constants (phrase count, results per phrase, min-discovery floor, search + expansion timeouts, expansion max-tokens)
  - [x] Add `searchEpisodes()` to the Taddy client (transcript-filtered episode search with series metadata) and the Haiku query-expansion call (`lib/pipeline/stages/expand-query.ts`)
  - [x] Rewrite `fetchCandidates(query)` to expand, search, merge/dedupe/cap with the curated fallback, and pass the query in from `runPipeline`
  - [x] Prove it: build/typecheck/lint green, plus the before/after shortlist comparison on 5 representative intents (discovery clearly favors on-intent episodes on well-formed topical intents; the metadata-recall ceiling and curated fallback both behaved as ADR 0006 predicts)
- [x] Amend it (ADR 0006 pivot, curated primary): `/develop retrieval quality & catalog breadth` — curated latest-N primary + discovery breadth-only merge (best-effort, never fatal), dropped `filterForHasTranscript`, retired the `after()` warm-up (removed the dead warm-up code + constants). Proven live on 3 representative intents: 12/12 recommendations transcript-grounded with working timestamps, all from curated shows. Note for tuning: curated (3x8=24) fills the 20 cap, so discovery currently contributes to the pool only when a curated show underfills (see report)
- [ ] Test it: `/test retrieval quality & catalog breadth`

## Slice 4 — The core value

### 7. Match reasoning & timestamps · full
Polish the thing the product exists for: sharper, more specific per-episode "why this fits you" tied to the user's stated context, and a pointer to the moment in the episode where the topic is discussed. This is the differentiator, so it gets its own decision and full weight.
**Done when:** each returned episode explains its fit in terms of the user's stated intent and links to a specific timestamp where the relevant discussion happens.
ADR 5 · [docs/adr/0005-match-reasoning-and-timestamps.md](../adr/0005-match-reasoning-and-timestamps.md) · code in `lib/pipeline/`, `lib/vendors/`, `lib/config/`, `components/`
- [x] Design it (ADR): `/architect match reasoning & timestamps`
- [x] Build it: `/develop match reasoning & timestamps` (found and fixed a latent unit bug: Taddy timecodes are milliseconds, but ADR 0004 assumed seconds and never used them; normalized to whole seconds at the vendor boundary. Proven live: 4/4 grounded reasons with in-bounds timestamps and working `#t=` deep links)
  - [x] Extend ephemeral types (passage `startTimecode`, `Candidate.audioUrl` + nullable `durationSeconds`, ranking-schema `groundingPassageIndex`/`moment`, `Recommendation.moment`/`audioUrl`)
  - [x] Source `audioUrl` (confirmed live on Taddy) and nullable duration in `fetchCandidates`; re-derive passage timecodes in chunking
  - [x] Thicken `rankShortlist`: effort `high`, raised `max_tokens`, grounding prompt, passage-index + in-passage quote validation, timestamp lookup with bounds
  - [x] Render the `formatTimecode` deep link on `ResultCard` with honest degrade; set `RANKING_EFFORT`/`MAX_MOMENT_QUOTE_CHARS` in `lib/config/pipeline.ts`
  - [x] Prove it live: grounded reason + working timestamp link on a warm episode (clean degrade proven by code path; the curated catalog is fully warm, so no naturally cold episode was available)
- [ ] Test it: `/test match reasoning & timestamps`

## Slice 5 — Go to market

### 8. Landing page & SEO
A public, shareable page that explains what the tool does and why it is different, with basic SEO so it is findable. The query tool sits behind it. Leans on the design system, no new decision.
**Done when:** a public landing page renders with correct title, meta, and social tags, and links into the query tool.
No ADR (leans on the ADR 0002 design system) · code in `app/page.tsx`, `app/layout.tsx`, `app/robots.ts`, `app/sitemap.ts`, `app/opengraph-image.tsx`, `lib/config/site.ts`
- [x] Build it: `/develop landing page & SEO` (marketing landing surface + full metadata, robots, sitemap, generated OG image; proven live: correct title/meta/OG/Twitter tags, robots.txt, sitemap.xml, and a 200 PNG social card)
- [ ] Test it: `/test landing page & SEO`

## Deferred
Out of scope for the current build pass, kept so the plan stays honest.
- **Transcript & embedding cache** — cache transcripts and embeddings per episode so repeat queries skip re-work; add once query cost proves it is needed · needs a decision
- **Accounts & saved taste profile** — sign in, persist stated taste across sessions, refine over time · needs a decision
- **Recommendation history & sharing** — save and revisit past results, share a recommendation · needs a decision
- **Analytics & error monitoring** — learn what people search for and whether results land, catch runtime errors · needs a decision
- **Monetization** — usage-based or subscription once value is proven · needs a decision · full weight
- **Broaden beyond business** — personal growth, tech, wind-down genres and wider intents · needs a decision
- **Privacy & terms** — a privacy note and terms, since query text leaves to an LLM provider · needs a decision
- **Spend & abuse guard** — rate limit, concurrency cap, per-query vendor-cost ceiling, and a kill switch on the public auth-less endpoint; not needed in development but a hard launch blocker before the endpoint ships · from ADR 0003 · needs a decision

## Legend

**Feature lifecycle** — the roadmap updates as a feature moves; each row is what it shows and who sets it:

| State | Set by | The feature shows |
|---|---|---|
| `planned` · needs a decision | `/roadmap` | one box: `Design it (ADR): /architect <feature>` |
| `in-progress` (designed) | `/architect` at ADR capture | `Design it` ticked; ADR linked; `Build it: /develop <feature>` + 2 to 5 milestones rolled up from the ADR; `Verify it` + `Test it` boxes |
| `in-progress` (building) | `/develop` | milestone sub-boxes tick one by one; code pointer filled |
| `in-progress` (verified) | `/develop` (prove-it-runs step) | `Build it` + milestones ticked; `Verify it` ticked |
| `done` | `/test`, then `/sync` | all boxes ticked; `/sync` captures conventions into `AGENTS.md` |

- **Next step** = the first unticked box (always a command or a tracked milestone).
- **needs a decision** = run `/architect` first; otherwise straight to `/develop` (or `/audit` for standards & tooling). The tag drops once the ADR is captured.
- **Atomic build tasks live in the ADR's `## Build plan`, not here** — the roadmap carries only the milestone rollup.
- **Status** `planned` → `in-progress` → `done`, plus `existing` (pre-workflow) and `dropped` (de-scoped, kept for history).
- **Approach tag** beside a heading overrides the project default for that feature; no tag = inherits Tracer Bullet.
- **Weight tag** `· full` = design review + `/harden` required; `lean`/`medium` get no tag.
- **Pointer line** (`ADR <n> · code in <path>`): the ADR link added by `/architect`, the code path by `/develop`.
