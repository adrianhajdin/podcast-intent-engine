# 0003. Core recommendation pipeline

**Date**: 2026-07-07
**Status**: Accepted

## Summary
This decision specifies how the five pipeline stages that ADR 0001 named (fetch, transcript, embed, retrieve, rank) actually work at their thinnest honest depth, wired end to end as one tracer bullet. A user's free-text query pulls candidate episodes from a small curated show registry, gets a transcript per candidate, embeds naive fixed-size chunks, retrieves the closest passages by brute-force cosine, and hands a shortlist to one streamed Claude Sonnet 5 call that ranks them and writes the reasons. Building this proves whether the match quality is real before any stage is thickened.

## Context
> ⚠️ Premise note: embedding a whole business-podcast transcript as naive fixed-size chunks and matching them to a taste-and-context query is a coarse retrieval signal. It can easily surface an episode that is topically adjacent (same guest, same buzzword) but wrong for the person's actual situation. That is exactly what this tracer bullet exists to test. If match quality is weak after this slice ships, the fix is retrieval and reasoning quality in Slices 2 to 4 (semantic chunking, wider catalog, sharper ranking), not adding more shows or more code here. This feature succeeds even if the first real answers are mediocre, as long as it proves the plumbing and gives a honest baseline to improve against.

This feature also depends on an unverified assumption: that Taddy actually serves usable transcripts for whichever shows the engineer confirms in the registry. That is checked live against the Taddy API as the first build task, not assumed from documentation. Shows with no Taddy transcript coverage are out of scope for this slice; audio transcription for those episodes is explicitly deferred to Slice 2 (Feature 5).

The five stages have real work to do per query and each one can fail or be slow in its own way: Taddy can be slow or empty for a show, a single episode's transcript fetch can time out without meaning the whole query should fail, Voyage's embedding call is a single vendor round trip whose failure has no good per-item degrade, and the final Claude call is the one place adaptive reasoning has to turn a short list of passages into three to five specific, individually justified picks. None of this is designed yet; ADR 0001 explicitly punted per-vendor timeouts and partial-failure behavior to this build, and recorded the spend and abuse guard as a separate, later, launch-blocking decision.

## Requirements
**User stories**:
- As a business or professional listener, I want to describe my taste and current context in one box and get back a short list of specific episodes, each with a believable written reason it fits, so I can pick something to listen to right now without browsing.
- As the engineer running this pipeline in development, I want a clear error when a whole stage fails or no candidates survive, so I never show the user a silently broken or half-written result.

**Acceptance criteria** (IDed, independently checkable):
- **AC-1**: A real free-text query returns 3 to 5 specific episodes (episodes, not shows), each with a written per-episode reason grounded in the user's stated taste and context, from a live end-to-end run through all five stages, rendered on screen as results land.
- **AC-2**: Candidates are pulled only from a seeded curated show registry via Taddy. The registry is an in-code readonly const of 2 to 3 curated business or professional shows (a named constant, not inlined magic strings). _(Candidate sourcing amended by [ADR 0006](0006-intent-driven-candidate-discovery.md): the primary path is now intent-driven full-catalog search; the curated registry is retained as the thin-query fallback.)_
- **AC-3**: For each candidate, a transcript is fetched from Taddy (falling back to the episode description when Taddy has no transcript for that episode) and split into naive fixed-size chunks; each chunk and the query are embedded with `voyage-4-lite`; the closest chunks to the query are retrieved by brute-force cosine over normalized vectors and mapped back to their episodes to form the shortlist.
- **AC-4**: The ranking stage is exactly one Claude Sonnet 5 call using `output_config.format` (schema-constrained JSON) with streaming, producing the ranked episodes with reasons that render as they land. Each recommendation is validated before it is emitted as a `result`: its `episodeId` must belong to the shortlist handed to the call, so a hallucinated or unknown episode is never rendered, and a successful run yields 3 to 5 validated recommendations.
- **AC-5**: Every vendor call is wrapped in a timeout. A candidate whose transcript fetch fails or times out is dropped and the query continues on the rest. If a whole-stage vendor (Voyage or Claude) fails, or the candidate set is empty after fetch and transcript, the stream ends with a clear `error` event (no silent half-written result). For the ranking stage specifically, a failure or timeout before any valid recommendation has streamed ends the stream with `error`; if the call fails after one or more validated recommendations have already streamed, those are real (each was checked against the shortlist), so the stream ends with `done` and the count-in-range check in AC-4 still applies to what landed.
- **AC-6**: An empty or whitespace-only query is rejected at the route boundary with a clear message (already enforced in `app/api/recommend/route.ts`; keep it true).
- **AC-7**: Model ids stay constants in `lib/config/models.ts`; the show registry and every pipeline tuning constant (candidate counts, chunk size, K, N, timeouts, effort) are named constants, not inlined; all secrets are read via `getServerEnv()` at request time, never at module top level, and `lib/config/env.ts` is never imported into client code.

## Options considered
### Option 1: Naive-chunk in-memory tracer bullet (recommended)
Fixed-size chunks with light overlap, brute-force cosine retrieval, bounded-parallel per-candidate transcript fetch with per-candidate degrade, and one streamed Claude ranking call. Every stage is the thinnest version that still does real work end to end, exactly as answered in the staged design conversation.
**Pros**:
- Proves the actual product premise (content-grounded matching) with real vendor calls, not a mock.
- Every piece is boring and already decided by ADR 0001; nothing new to operate.
**Cons**:
- Naive fixed-size chunking is a genuinely coarse retrieval signal and may surface topically-adjacent but contextually-wrong episodes until Slice 2/3 sharpen it.

### Option 2: Whole-transcript or summary-only embedding (thinner)
Embed one vector per episode (either the full transcript truncated to a token cap, or just the Taddy-provided description/summary), skip chunk-level retrieval entirely, and rank directly over episode-level vectors.
**Pros**:
- Simpler to build: no chunking, no passage-to-episode dedupe step, fewer embedding calls per episode.
- Cheaper and faster per query (one embed call per episode instead of one per chunk).
**Cons**:
- A single vector for an hour-long transcript is mushy: it averages away the specific segment that actually matches the user's stated context, which abandons the whole content-match premise the product is built on. Rejected for exactly that reason.

### Option 3: Semantic chunking, audio transcription, and a persistent embedding cache now (heavier, deferred)
Do the Slice 2 and beyond work now: semantic (not fixed-size) chunking, audio transcription for episodes with no Taddy transcript, and a persistent transcript/embedding cache so repeat queries do not redo vendor work.
**Pros**:
- Higher retrieval quality from day one; no wasted spend on repeat queries once cached.
**Cons**:
- Premature for a tracer bullet: it invests in retrieval and cost optimization before the underlying premise (does content matching even produce good recommendations) has been proven with a real query. This is explicitly Slice 2 and later work, not Slice 1.

## Decision
**Chosen option**: Option 1: Naive-chunk in-memory tracer bullet
Build every one of the five stages at the thinnest depth that still performs real vendor work, wired end to end behind the existing `POST /api/recommend` streamed route, with the seven tuning decisions below fixed as named constants.
**Implementation skills**: `claude-api` (`.claude/skills/claude-api/`) · `nextjs-app-router-patterns` (`.claude/skills/nextjs-app-router-patterns/`)

## Rationale
Option 2 was rejected because it abandons the product's actual premise (the match reasoning has to come from real passage-level content, not a mushy whole-episode average), and Option 3 was rejected because it pays retrieval-quality and cost-optimization costs before the tracer bullet has proven the premise is even sound, which is exactly the kind of premature investment the Build approach exists to avoid. Option 1 is the only one that is both a real end-to-end proof and matches every RECOMMEND pick already reasoned through below.

For the RECOMMEND items:
- **Candidate sourcing volume**: latest 8 episodes per show, capped at 20 total candidates before embedding (three shows can produce up to 24; the cap trims the tail). This is small enough to comfortably fit the 800s window even with per-candidate transcript fetches, and large enough that retrieval has more than a token handful of episodes to actually choose among. Runner-up: latest 5 per show / cap 12, rejected as too thin to give retrieval real choice.
- **Chunking parameters**: ~900 tokens per chunk with a 100-token overlap, capped at 12 chunks per episode. The overlap keeps a passage from being cut mid-idea at a chunk boundary; the per-episode cap bounds embedding cost and latency on a long episode without dropping the episode entirely. Runner-up: no overlap, rejected because naive boundaries would sometimes split the exact passage that matters.
- **Retrieval shortlist sizing**: rank every episode by its single best passage score, take the top N=6 episodes, then attach each one's own top passages (capped, so an episode with one strong hit and an episode with several both hand Claude a balanced slice of context rather than one episode crowding the prompt). `RETRIEVAL_K=15` bounds how many top passages are examined when picking episodes. N=6 is small enough for one clean call and large enough that ranking is a real choice, not a formality. Runner-up: global top-K passages then dedupe to episodes, rejected because it gives Claude lopsided context (one episode contributing five passages, another one).
- **Transcript thin-depth fallback**: when a candidate has no Taddy transcript at all (distinct from a fetch failure or timeout), fall back to the episode description or summary as the embed text rather than dropping the candidate. With only 2 to 3 curated shows, dropping every transcript-less episode risks starving the candidate pool; a description is a weaker but still real signal. Runner-up: drop the candidate, rejected because it shrinks an already-small pool without gaining anything a timeout drop already covers.
- **Ranking call detail**: `output_config.format` with a JSON schema whose top-level shape is an array of items `{ rank: integer, episodeId: string, showName: string, episodeTitle: string, reason: string }`, mapped onto `Recommendation` after the call returns; streaming enabled so cards render as they land; `effort: "medium"`. Medium is the documented favorable balance of quality and latency for a per-query, user-facing hot path, and this is exactly the call this slice needs to prove first (do the *reasons* read as real), not the call to over-invest reasoning depth in before that is proven. Runner-up: `effort: "high"` (the model default), kept as the first lever to pull in Slice 3/4 if `medium` reasoning proves too shallow.
- **Per-vendor timeout budgets**: Taddy candidate fetch 8s, Taddy per-candidate transcript fetch 10s, Voyage batch embed call 15s, Claude ranking call 60s (generous because it is a single streamed call carrying the actual reasoning work). Summed with the bounded-parallel transcript stage below, this comfortably clears the 800s Fluid Compute window with wide margin left for slow real-world vendor responses.
- **Concurrency**: bounded parallelism across candidates for the transcript-fetch stage only, capped at 4 concurrent requests. This is the one stage that is naturally per-candidate and slow (up to 20 Taddy calls); bounding at 4 cuts wall-clock materially versus sequential without hammering Taddy. The embed stage is a single batched Voyage call across every chunk from every surviving candidate, so there is nothing to parallelize there; retrieval is synchronous in-memory math; the ranking stage is exactly one call by design (AC-4).

## Feature design
**Data model sketch**:
There is no persistent domain data (ADR 0001: the MVP is stateless, no accounts, no listening history). The only "data" is the in-code curated show registry and the ephemeral shapes each stage produces for the life of one request.

```ts
// lib/config/shows.ts
interface CuratedShow {
  readonly id: string;          // stable internal id
  readonly taddyUuid: string;   // Taddy podcast identifier, verified live (Build task 1)
  readonly displayName: string;
}
const CURATED_SHOWS: readonly CuratedShow[] = [
  { id: "lennys-podcast", taddyUuid: "<verify>", displayName: "Lenny's Podcast" },
  { id: "my-first-million", taddyUuid: "<verify>", displayName: "My First Million" },
  { id: "acquired", taddyUuid: "<verify>", displayName: "Acquired" },
] as const;
```

Ephemeral per-request shapes (ADR 0001's `PipelineStage` order):
```ts
interface Candidate { episodeId: string; showId: string; showName: string; episodeTitle: string; publishedAt: string; }
interface TranscriptChunk { episodeId: string; chunkIndex: number; text: string; }
interface EmbeddedChunk extends TranscriptChunk { vector: readonly number[]; }
interface RetrievedPassage { chunk: EmbeddedChunk; score: number; }
interface ShortlistedEpisode { episodeId: string; showName: string; episodeTitle: string; bestScore: number; passages: readonly RetrievedPassage[]; }
```
`ShortlistedEpisode` is the input handed to the Claude ranking call; `Recommendation` (already in `lib/pipeline/types.ts`) is the output.

**State transitions**: none. Stateless single request; the stage progression below is the pipeline stage order (`PipelineStage`), not an entity state machine. A mid-stream kill has no resume path (ADR 0001); the client must re-run the full query.

**API surface**:
| Endpoint | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| /api/recommend | POST | `query: string` (required) | NDJSON stream of `PipelineEvent` (`progress` \| `result` \| `error` \| `done`) | public (guard deferred, see Follow-up) | 400 empty query at the route boundary; `error` event on empty candidates or a whole-stage vendor failure |

No new endpoint is added; this ADR designs the internal stage functions `runPipeline` (`lib/pipeline/index.ts`) calls, one file per stage under `lib/pipeline/stages/`:

| Stage function | Input | Output | Events emitted | Timeout |
|---|---|---|---|---|
| `fetchCandidates` | query, `CURATED_SHOWS` | `Candidate[]` (capped at `MAX_CANDIDATES`) | `progress` started/done for `fetch-candidates` | `TADDY_FETCH_TIMEOUT_MS` |
| `fetchTranscripts` | `Candidate[]` | `TranscriptChunk[]` per surviving candidate (dropped candidates logged, not fatal) | `progress` started/done for `transcript` | `TADDY_TRANSCRIPT_TIMEOUT_MS` per candidate, bounded-parallel at `TRANSCRIPT_FETCH_CONCURRENCY` |
| `embedChunksAndQuery` | all surviving `TranscriptChunk[]`, query text | `EmbeddedChunk[]`, query vector | `progress` started/done for `embed` | `VOYAGE_EMBED_TIMEOUT_MS` (single batched call) |
| `retrieveShortlist` | `EmbeddedChunk[]`, query vector | `ShortlistedEpisode[]` (top `SHORTLIST_N`) | `progress` started/done for `retrieve` | none (in-memory, synchronous) |
| `rankShortlist` | `ShortlistedEpisode[]`, query text | streamed `Recommendation`s | `progress` started for `rank`; one `result` event per recommendation once it has fully streamed and its `episodeId` is confirmed in the shortlist; `progress` done for `rank` | `CLAUDE_RANK_TIMEOUT_MS` |

**Key invariants**:
- Results are episodes, not shows; a `Recommendation.episodeId` always identifies a specific episode.
- On success the client sees 3 to 5 `result` events before `done`.
- Model ids and every tuning constant come from `lib/config/`, never inlined at the call site.
- Secrets are read only via `getServerEnv()`, only at request time, only inside a stage function; `lib/config/env.ts` is never imported into a client component.
- A single candidate's transcript failure or timeout never aborts the query; it only shrinks the candidate pool for that run.
- Retrieval always runs over L2-normalized vectors so cosine similarity reduces to a dot product.
- Every `Recommendation` emitted from the rank stage has an `episodeId` that belongs to the shortlist passed into the call; an item the model returns with an unknown or hallucinated `episodeId` is dropped, never emitted as a `result`.
- The stream ends with exactly one terminal event: `error` on any whole-stage vendor failure or an empty candidate set (with no `result` already emitted), otherwise `done`. Because rank-stage recommendations are validated before they stream, any `result` the client received is a real one even if the call later fails.

**Security model**:
Public, auth-less, read-only endpoint; no change from ADR 0001. The spend and abuse guard (rate limit, concurrency cap, per-query vendor-cost ceiling, kill switch) is explicitly not designed here and is a recorded launch blocker (see Follow-up). Server-only secrets are read via `getServerEnv()` inside stage functions, never at module top level. The privacy fact that query text leaves to three third-party vendors is unchanged context from ADR 0001, not a gate on this design.

**Configuration required**:
No new environment variables; the four vendor keys already exist in `getServerEnv()` (`ANTHROPIC_API_KEY`, `VOYAGE_API_KEY`, `TADDY_API_KEY`, `TADDY_USER_ID`). New tuning constants, all named (not inlined):
- `lib/config/shows.ts`: `CURATED_SHOWS` (the registry).
- `lib/config/pipeline.ts`: `CANDIDATES_PER_SHOW = 8`, `MAX_CANDIDATES = 20`, `CHUNK_SIZE_TOKENS = 900`, `CHUNK_OVERLAP_TOKENS = 100`, `MAX_CHUNKS_PER_EPISODE = 12`, `RETRIEVAL_K = 15`, `SHORTLIST_N = 6`, `TRANSCRIPT_FETCH_CONCURRENCY = 4`, `TADDY_FETCH_TIMEOUT_MS = 8000`, `TADDY_TRANSCRIPT_TIMEOUT_MS = 10000`, `VOYAGE_EMBED_TIMEOUT_MS = 15000`, `CLAUDE_RANK_TIMEOUT_MS = 60000`, `RANKING_EFFORT = "medium"`.

**Critical test scenarios** (each maps to an AC):
- Happy path: a real query over the curated shows returns 3 to 5 episodes with written reasons, streamed as they land, verifies AC-1, AC-4.
- Failure case: one candidate's transcript fetch times out and is dropped, the query still returns a full result set from the remaining candidates, verifies AC-5.
- Failure case: the Voyage embed call fails (or the candidate set is empty after fetch and transcript), the stream ends with a clear `error` event and no partial `result` events, verifies AC-5.
- Boundary: an empty or whitespace-only query is rejected with a 400 at the route, before the pipeline runs, verifies AC-6.
- Fallback case: a candidate with no Taddy transcript at all still contributes an embed passage built from its description, verifies AC-3.
- Validation case: the ranking call returns an item whose `episodeId` is not in the shortlist (a hallucination); it is dropped and never reaches the UI, and the run still lands 3 to 5 valid recommendations, verifies AC-4.

## Build plan
1. Seed the curated show registry (`lib/config/shows.ts`) with the three proposed shows and verify each `taddyUuid` and its transcript availability against the live Taddy API; correct or replace any show that has no usable transcript coverage. Satisfies **AC-2**, **AC-7**.
2. Add `lib/config/pipeline.ts` with every tuning constant named in Configuration required, and extend `lib/config/models.ts` usage (no new file needed there; `REASONING_MODEL` and `EMBEDDING_MODEL` already exist). Satisfies **AC-7**.
3. Implement `fetchCandidates` against Taddy (latest N per show, capped total, per-call timeout) and wire it into `runPipeline` in place of the current skipped stage, emitting real `progress` events. Satisfies **AC-1**, **AC-2**, **AC-5**.
4. Implement `fetchTranscripts` with bounded-parallel per-candidate fetch, per-candidate timeout and drop-on-failure, and the description fallback for candidates with no transcript at all. Satisfies **AC-1**, **AC-3**, **AC-5**.
5. Implement naive fixed-size chunking (size, overlap, per-episode cap from `lib/config/pipeline.ts`) and `embedChunksAndQuery` as one batched Voyage call over every surviving chunk plus the query, with a whole-stage timeout that fails the query on error. Satisfies **AC-1**, **AC-3**, **AC-5**.
6. Implement `retrieveShortlist`: brute-force cosine similarity over normalized vectors, top-K passage retrieval, dedupe to distinct episodes, shortlist of N episodes. Satisfies **AC-1**, **AC-3**.
7. Implement `rankShortlist`: one Claude Sonnet 5 call via `output_config.format` with the ranking JSON schema, streaming enabled, `effort` from `lib/config/pipeline.ts`, mapping the schema output onto `Recommendation`. As each item finishes streaming, validate its `episodeId` against the shortlist (drop hallucinated or unknown ids) and only then emit it as a `result`; guard that a successful run lands 3 to 5 valid recommendations. Satisfies **AC-1**, **AC-4**, **AC-7**.
8. Wire a whole-query `error` event when the candidate set is empty after fetch and transcript, or when Voyage or Claude fail outright; confirm the existing empty-query 400 in `app/api/recommend/route.ts` still holds. Satisfies **AC-5**, **AC-6**.
9. Replace the sample data in `app/query/page.tsx` and wire `IntentInput` (from ADR 0002) to submit to `/api/recommend`, consume the NDJSON stream, and render `ResultCard`s as `result` events land. Satisfies **AC-1**.
10. Run `pnpm build`, `pnpm typecheck`, `pnpm lint`, and a live end-to-end query against the real vendors to confirm the happy path and both failure scenarios in Critical test scenarios. Satisfies **AC-1** through **AC-7**.

## Consequences
**Positive**:
- Proves or disproves the product's core premise (content-grounded matching produces believable per-episode reasons) with a real query, not a mock, before any further investment.
- Every stage is the thinnest version that still does honest vendor work, keeping this slice small and shippable.
- Per-candidate degrade means one slow or broken transcript never fails the whole query.

**Negative / tradeoffs**:
- Every query pays the full paid pipeline (Taddy, Voyage, Claude) in sequence with no cache; latency and vendor cost are paid in full on every request.
- The endpoint is public, auth-less, and unguarded until the deferred spend and abuse guard ships; this is a known, tracked launch blocker, not an oversight.
- Naive fixed-size chunking is a coarse retrieval signal; it may surface topically-adjacent but contextually-wrong episodes until Slices 2 and 3 sharpen chunking and retrieval.
- The whole feature depends on Taddy actually serving transcripts for the chosen shows; if verification in Build task 1 fails for a show, the registry has to change before anything else can be built.
- A mid-stream kill (deploy, platform eviction, client disconnect) has no resume path; a failed query is a total redo at full vendor cost.
- The description fallback for transcript-less episodes is a weaker embed signal than a real transcript, so those specific episodes may rank less reliably than ones with full transcripts.

**Neutral**:
- The `effort: "medium"` pick for the ranking call is a starting point, not a permanent one; Slice 3 or 4 may raise it once retrieval quality stops being the bottleneck.
- Bounded parallelism at 4 concurrent transcript fetches is a first guess tuned for the 800s window; it can be raised or lowered once real Taddy latency is observed.

## Follow-up
- [ ] Verify the exact Taddy show handles and their transcript availability for the chosen registry during the build (Build-plan task 1).
- [ ] LAUNCH BLOCKER: design the spend and abuse guard (rate limit, concurrency cap, per-query vendor-cost ceiling, kill switch) in its own ADR before the public endpoint ships; it is not needed in development but blocks launch.
- [ ] Slice 2 (Feature 5, Transcript coverage & quality) replaces naive fixed-size chunking with semantic chunking and adds audio transcription for episodes Taddy has no transcript for, removing the description-only fallback this ADR relies on.
- [ ] Revisit `RANKING_EFFORT` once real queries show whether `medium` reasoning depth produces convincing reasons; raise toward `high` or `xhigh` if not.
- [ ] A transcript and embedding cache stays deferred until per-query cost and latency, measured against this live pipeline, prove it is needed.
