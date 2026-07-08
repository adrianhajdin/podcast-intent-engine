# 0001. Adopt a TypeScript Next.js stack on Vercel for the Podcast Intent Engine

**Date**: 2026-07-07
**Status**: Accepted

## Summary
The Podcast Intent Engine needs one stack that can serve a public SEO landing page and run a slow, multi-step AI pipeline from a single free-text query. We are adopting a single TypeScript Next.js 16 app on Vercel Pro, with a streamed request-time function driving the pipeline. This lets Slice 1 stand up a thin end-to-end tracer bullet (query in, ranked episodes with reasons out) without inventing a database, an auth layer, or a second service. Every layer below is boring, proven, and already backed by a first-class TypeScript SDK.

## Context
> ⚠️ Premise note: this stack leans on Vercel Fluid Compute's long function window to run a genuinely slow pipeline synchronously inside an HTTP request. That is the classic "serverless for long-running work" tradeoff, and it is usually a mistake. Here it is mitigated by three things at once: the response is streamed (note the honest limit, only the final LLM ranking stage streams tokens for free; the slow pre-LLM stages of fetch, transcript, embed, and retrieve emit nothing streamable, so showing progress during them means hand-rolling progress events over the stream, which is real build work, not a free gift from streaming SSR), the window is long enough (~800s) to comfortably fit one query's worth of fetch-embed-rank work, and the MVP is explicitly stateless (single query, no retries to coordinate, no job state to persist). The flip side of that statelessness: if the function is killed mid-stream (a deploy, a platform eviction, a client disconnect) there is no idempotency and no resume, so the user gets a half-written answer and the vendor spend for that query is already burned with nothing to recover from except re-running the whole paid pipeline. The design is also stated as liftable to a background job later without rearchitecting, which is the right escape hatch if per-query latency grows. Given all three, the streamed function is the right day-1 call; a queue or background-job system today would be infrastructure built ahead of a measured need.

The product is a web app that recommends specific podcast episodes, not shows, based on a user's free-text description of their taste and current context. The match reasoning is the product, so the pipeline has real work to do per query: pull candidate episodes from a curated set of business podcasts, get a transcript or summary per episode, embed them, retrieve the passages closest to the stated intent, and make one LLM call that ranks the top few and writes a "why this fits you" reason per episode. Results render on a page.

The MVP is intentionally stateless. There are no accounts, nothing persisted, and no listening history. The only data is a small curated show registry seeded in code. A transcript and embedding cache is a known future need but is explicitly deferred, so there is no classic data-model foundation to design around yet.

There is also a public landing page that needs to rank in search, sitting alongside an interactive query experience that is inherently slow (multiple network calls to third-party APIs plus one LLM call, chained). The team is one engineer working across both surfaces, so a single language across SEO pages, UI, and pipeline logic materially reduces context switching. The product also depends on three external vendors for its core loop: an LLM provider, an embeddings provider, and a podcast metadata/transcript provider, each a point of cost and of failure. Finally, one privacy fact is relevant context, not a compliance gate: the user's free-text query leaves the system to a third-party LLM provider.

## Options considered

### Option 1: Single TypeScript Next.js app on Vercel
One Next.js 16 app owns the landing page, the query UI, and the pipeline, deployed to Vercel with Fluid Compute for the long-running function. **Pros:** one language and one deploy target for a one-person team; App Router gives strong SEO primitives (metadata API, static generation) in the same codebase as the streamed pipeline; every vendor (Anthropic, Voyage, Taddy) ships a first-class TS SDK, so no cross-language glue code. **Cons:** the whole product now depends on Vercel's specific serverless model (Fluid Compute, function duration ceilings) rather than a general-purpose server; a slow pipeline running inside a request/response cycle is inherently more fragile than a worker pulling from a queue.

### Option 2: Split Python pipeline + TypeScript frontend
A TypeScript Next.js app serves the landing page and UI; a separate Python service (e.g. FastAPI) does the embedding, retrieval, and ranking orchestration, called over an internal API. **Pros:** Python has the deepest ecosystem for embeddings/ML tooling and would ease a future move to self-hosted models or heavier retrieval; the pipeline could run on a host without Vercel's duration limits. **Cons:** two languages, two deploy targets, two sets of dependencies and CI for a one-person team building an MVP; an internal network hop is a new failure mode and a new place for the free-text query to leak or get logged; none of the chosen vendors need Python, so the split buys ecosystem depth the product does not yet use.

### Option 3: Astro static site + separate API for the pipeline
The public landing page ships as a static Astro site for maximum SEO simplicity; the query experience is a separate SPA or widget calling a standalone API (any runtime) for the pipeline. **Pros:** Astro produces close to zero JS for the marketing page, which is about as good as SEO/performance gets; clean separation between "content site" and "product." **Cons:** now two build systems and two deploys for what is functionally one small product; the interactive query UI still needs a real app framework bolted on, so the simplicity gain on the landing page is paid back with integration complexity between the two halves; no first-class streaming story shared between the static site and the API.

## Decision
**Chosen option**: Option 1: Single TypeScript Next.js app on Vercel
Build the Podcast Intent Engine as one Next.js 16 (App Router) TypeScript app, deployed to Vercel Pro with Fluid Compute, running the pipeline as a streamed request-time function.
**Implementation skills**: `vercel-react-best-practices` (`.claude/skills/vercel-react-best-practices/`) · `nextjs-app-router-patterns` (`.claude/skills/nextjs-app-router-patterns/`) · `tailwind-4-docs` (`.claude/skills/tailwind-4-docs/`)

## Rationale
A one-person team building a stateless MVP should not carry two languages or two deploy targets; Option 1 keeps the SEO landing page, the query UI, and the pipeline in one codebase, one framework, one hosting bill. Next.js 16's App Router gives the metadata API and static generation the landing page needs for SEO, and Server Actions / Route Handlers give the pipeline a natural home in the same app (per `nextjs-app-router-patterns`), which is why Option 2 and 3's extra service boundary is not worth paying for at this stage.

The pipeline execution model follows directly from the premise note above: a streamed request-time function on Vercel Fluid Compute, whose 800 second function window on Pro plans (basis: https://vercel.com/docs/fluid-compute, "Default / Max duration ... 800s" on Pro) comfortably covers one slow query, with an explicit note that Vercel Workflows is the documented escape hatch if this ever needs to become a true background job. `vercel-react-best-practices` and `nextjs-app-router-patterns` both favor streaming UI over blocking request/response for slow server work, which matches this shape directly.

One alternative was weighed and consciously not taken: the same single TypeScript Next.js app on a long-running container host (Render, Railway, or Fly), which keeps every benefit of Option 1 (one language, one deploy, one codebase, all three TS SDKs, streaming over plain SSE) while removing the Fluid Compute duration ceiling and the "liftable to a background job later" escape hatch entirely, since a persistent process has no per-request time limit. Vercel still wins here for one reason that matters to this specific product: first-class SSG and edge delivery for the public landing page that must rank in search, in the same app and deploy as the pipeline. The trade being accepted, stated plainly, is a hard bet on Vercel's serverless duration model in exchange for that SEO-page polish and zero server operations; if the pipeline ever outgrows the window, the container-host path above is the fallback, not a rewrite.

For the RECOMMEND items:
- **In-memory vector retrieval**: brute-force cosine similarity over normalized vectors in TypeScript. At tens to low hundreds of passages per query (a couple of curated shows' worth of transcript chunks) this is fast enough and has zero new infrastructure to operate. Runner-up / upgrade path: `hnswlib-node` for an approximate-nearest-neighbor index, worth revisiting once a persistent transcript/embedding cache exists and the passage count grows past what brute-force comfortably handles.
- **Repo shape**: single Next.js app, no monorepo. Nothing here is shared across independently deployed packages yet; a monorepo would add tooling (workspaces, build orchestration) with no current payoff.
- **Observability**: Sentry, via the native Vercel Marketplace integration (basis: https://vercel.com/integrations/sentry), for error tracking and tracing on both the Next.js frontend and the pipeline function. Cost: free at MVP volume (free tier covers 5K errors/month and roughly 1M spans/month for tracing before per-span billing kicks in), and it auto-instruments Next.js with no separate logging pipeline to build.
- **Package manager / Node version**: pnpm on Node 22 LTS. Node 20 has reached end of life (Node 22+ is now the supported floor), and pnpm's disk and install-speed advantages cost nothing to adopt on a fresh repo even though npm remains Node's bundled default.
- **LLM call shape**: use `output_config.format` with a JSON schema for the per-episode ranking and reasoning output (basis: https://platform.claude.com/docs/en/build-with-claude/structured-outputs, which documents `output_config.format` for schema-constrained JSON), called with streaming enabled so results can render as they land. Claude Sonnet 5 rejects non-default `temperature`/`top_p`/`top_k` and the old `budget_tokens` thinking config; adaptive thinking is on by default and the `effort` parameter is the supported way to trade off thoroughness against tokens (basis: Anthropic's adaptive thinking and effort docs, https://platform.claude.com/docs/en/build-with-claude/adaptive-thinking and https://platform.claude.com/docs/en/build-with-claude/effort).

## Proposed stack
| Layer | Choice | Reason |
|---|---|---|
| Language | TypeScript / Node | One language across SEO pages, UI, and pipeline; every chosen vendor ships a first-class TS SDK. |
| Framework | Next.js 16 (App Router) | RSC, streaming SSR, metadata API, and Route Handlers cover the landing page and the pipeline in one app. |
| Rendering / UI | React Server Components + streaming SSR | Lets the query page show progress and per-episode reasons as the pipeline function streams them. |
| Styling | Tailwind CSS v4 (baseline; design system deferred to Feature 3) | Fast enough to build the query box, result cards, and landing page now without pre-deciding the design system. |
| Pipeline execution | Streamed request-time serverless function (Vercel Fluid Compute) | Fits one slow stateless query inside an ~800s window with visible progress; liftable to a background job later. |
| LLM (reasoning) | Claude Sonnet 5 (`claude-sonnet-5`) | Near-Opus reasoning at lower latency/cost for a per-query hot path; 1M context; intro pricing through 2026-08-31. |
| Embeddings | Voyage 4-lite (`voyage-4-lite`) | Anthropic's recommended pairing; shares an embedding space with larger Voyage 4 siblings so docs and queries never need re-indexing. |
| Podcast data API | Taddy (GraphQL) | Best transcript coverage of the podcast APIs surveyed, removing the audio-transcription dependency at MVP. |
| In-memory retrieval | Brute-force cosine similarity over normalized vectors (TS) | Plenty fast at tens to low hundreds of passages per query; no persistent index to operate yet. |
| Hosting | Vercel Pro (Fluid Compute) | Only tier with the long function window this pipeline needs, plus first-class Next.js SEO/SSG. |
| Observability | Sentry (Vercel Marketplace integration) | Auto-instruments Next.js for errors and tracing; free at MVP volume. |
| Package manager / runtime | pnpm on Node 22 LTS | Node 20 is end of life; pnpm's install speed and disk savings are free to adopt on a new repo. |

No Primary DB row and no Auth row: the MVP is stateless by design (single query, no accounts, no listening history), so there is no persistent domain data to model and nothing to authenticate a user against. Both are explicitly deferred, not omitted by oversight.

## Consequences
**Positive:**
- One language, one framework, one deploy target; the smallest possible surface for a one-person team to operate.
- Streaming means the user sees progress immediately instead of waiting on a single long request with no feedback.
- No infrastructure (vector DB, ANN index, queue, second service) exists that today's traffic and data volume do not justify.

**Negative / tradeoffs:**
- Hard dependency on Vercel Pro: the Hobby tier's function duration ceiling does not fit this pipeline, so a paid tier is a day-1 requirement, not an optimization.
- Three vendor lock-in points (Anthropic, Voyage, Taddy), each a separate API key, a separate point of cost, and a separate point of failure; every query pays for an LLM call, an embeddings call, and a podcast-data call in sequence.
- Because the MVP is stateless, every query redoes the full fetch-transcript-embed-rank pipeline from scratch; there is no caching until the deferred transcript/embedding cache lands, so latency and vendor cost are paid in full on every request.
- The query endpoint is public, auth-less, and cache-less, and every hit fires three paid vendor calls (Taddy, Voyage, Anthropic) in sequence. With no rate limit, no concurrency cap, and no per-query spend ceiling, a scripted or abusive caller can run up an unbounded bill overnight. A hard spend/abuse guard is a launch prerequisite, not a later optimization (tracked in Follow-up).
- The three vendor calls are sequential with no per-vendor timeout, fallback, or degrade-gracefully path defined here; any one vendor hanging fails the whole query after the user has already waited through the earlier stages. Per-vendor timeouts and an explicit partial-failure behavior need to be designed before the pipeline is trusted in front of users (tracked in Follow-up).
- Streaming a long-running serverless function is more complex to build and to debug than a plain request/response handler, and still ultimately bounded by Fluid Compute's duration ceiling if the pipeline grows slower than expected. A mid-stream kill has no resume path (see the Context premise note), so a failed query is a total redo.
- Adopting Tailwind v4 now pre-commits a small amount of UI direction ahead of the dedicated design-system decision (Feature 3).

**Neutral:**
- pnpm is not the ecosystem default (npm is bundled with Node), so it is one extra install step for anyone else who clones the repo.
- Sentry's free tier is generous at MVP volume but will need a paid plan once error/span volume grows; not a concern yet.

## Follow-up
- [ ] Once `/audit` creates the root AGENTS.md, add the `vercel-react-best-practices`, `nextjs-app-router-patterns`, and `tailwind-4-docs` skill conventions to its `## Rules` section; all three are project-wide (framework, React-on-Vercel, styling).
- [ ] Transcription for episodes lacking a supplied transcript is deferred to Slice 2; AssemblyAI's word-level timestamps are the likely direction since they support the later "why, at 14:32" timestamp feature.
- [ ] The transcript/embedding cache stays deferred until per-query cost and latency prove it is needed (already on the roadmap's Deferred list).
- [ ] Confirm Vercel Pro billing (seat cost plus Fluid Compute usage) before scaffolding, since it is now a hard day-1 dependency rather than an upgrade path.
- [ ] Add a spend and abuse guard before launch: a rate limit plus a concurrency cap plus a per-query vendor-cost ceiling with a kill-switch, because the query endpoint is public and auth-less and every hit fires three paid vendor calls. This likely wants its own small decision when Slice 1 is built.
- [ ] Define per-vendor timeouts and an explicit partial-failure / degrade path for the three sequential vendor calls (Taddy, Voyage, Anthropic), so one hanging vendor does not fail and bill a whole query with no graceful result. Design during the Slice 1 pipeline build.

## References
**Project sources:** Roadmap Feature 1 ("Stack & architecture," Foundation, Tracer Bullet build approach) and its scope note on the per-query pipeline; the three community skills installed for this design (`vercel-react-best-practices`, `nextjs-app-router-patterns`, `tailwind-4-docs`).
**Practices & standards:** Monolith-first for a one-person team; the serverless-for-slow-work tradeoff and its mitigations (streaming, bounded duration, statelessness); brute-force retrieval before an ANN index; observability wired in from day one rather than retrofitted.
**Links** (web verified):
- Next.js 16 release: https://nextjs.org/blog/next-16
- Vercel Fluid Compute duration limits (800s on Pro, 1800s extended beta): https://vercel.com/docs/fluid-compute
- Voyage 4 model family / shared embedding space: https://blog.voyageai.com/2026/01/15/voyage-4/
- Taddy podcast API and episode transcripts: https://taddy.org/developers/podcast-api/episode-transcripts
- Claude Sonnet 5 announcement and intro pricing through 2026-08-31: https://www.anthropic.com/news/claude-sonnet-5
- Claude structured outputs (`output_config.format`): https://platform.claude.com/docs/en/build-with-claude/structured-outputs
- Claude adaptive thinking (default behavior, deprecates `budget_tokens`): https://platform.claude.com/docs/en/build-with-claude/adaptive-thinking
- Claude effort parameter: https://platform.claude.com/docs/en/build-with-claude/effort
- Sentry native Vercel Marketplace integration: https://vercel.com/integrations/sentry
