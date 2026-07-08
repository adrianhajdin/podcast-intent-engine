# lib/: recommendation pipeline, vendors, and config

The recommendation pipeline runs one stateless query through five stages (fetch, transcript, embed, retrieve, rank) to produce 3 to 5 specific episode recommendations with written reasons. Governed by [ADR 0003](../docs/adr/0003-core-recommendation-pipeline.md).

## Pipeline structure

The five stages (in order) are:
1. **fetch-candidates** — pull latest episodes from the curated shows via Taddy GraphQL
2. **transcript** — fetch transcript or description for each candidate (bounded-parallel, per-candidate timeout)
3. **embed** — chunk transcripts, embed chunks plus the query in one batched Voyage call
4. **retrieve** — brute-force cosine similarity over L2-normalized vectors to form a shortlist of 6 episodes
5. **rank** — one streamed Claude Sonnet 5 call with schema output, ranks and writes per-episode reasons

`runPipeline()` in `lib/pipeline/index.ts` orchestrates the stages, emitting a streamed `PipelineEvent` protocol. Each slow pre-LLM stage (1-4) emits `progress` events (started/done); the rank stage emits one `result` event per validated recommendation as it streams, then a terminal `done` or `error`.

Terminal-event contract: exactly one terminal event. A whole-stage vendor failure (Taddy fetch, Voyage embed, or Claude rank failure before any result) or empty set after fetch/transcript ends with `error`. The rank stage is special: if a failure happens after one or more valid recommendations have streamed, the stream ends with `done` (those results were validated before they were emitted, so they are real).

## Per-stage ephemeral types

All types in `lib/pipeline/types.ts`:
- **Candidate** — episode pulled from Taddy, carries metadata and description fallback
- **CandidateTranscript** — candidate with fetched text (transcript or description) and source tag
- **TranscriptChunk** — naive fixed-size chunk of a transcript (or description)
- **EmbeddedChunk** — chunk with its Voyage embedding vector (L2-normalized at retrieval)
- **RetrievedPassage** — chunk with its cosine similarity to the query
- **ShortlistedEpisode** — one of the 6 episodes handed to the ranking call, with its top passages
- **Recommendation** — final output: episodeId, showName, episodeTitle, reason, plus display metadata (publishedAt, durationSeconds, coverImageUrl, optional timestampSeconds)

## Vendor clients

Every vendor (Anthropic, Voyage, Taddy) reads its API key via `getServerEnv()` at request time, never at module top level, so a fresh clone still boots without secrets.

### Taddy (`lib/vendors/taddy.ts`)

GraphQL client for podcast metadata and transcripts. Two key capabilities:
- `fetchLatestEpisodes(seriesUuid, limit, timeoutMs)` — returns metadata for the N latest episodes of a show
- `fetchEpisodeTranscript(episodeUuid, timeoutMs)` — returns transcript text, or `null` if unavailable

Key fact: transcript field requires Taddy Pro/Business tier. On a free plan, it returns a deterministic "permission denied" error (distinguishable from a network failure), which triggers the description fallback. This means every candidate with no Taddy transcript falls back to its episode description for embed text (ADR 0003 Follow-up). A whole show with no Taddy coverage is verified at build time (scripts/verify-shows.mjs) and replaced in the registry.

Every Taddy call is bounded by an AbortSignal via `timeoutSignal(ms)` so a slow API tears its own socket down.

### Voyage (`lib/vendors/voyage.ts`)

Embeddings client to `https://api.voyageai.com/v1/embeddings`. Takes a batch of texts and returns vectors in input order.

Single call per query: the embed stage collects every chunk from every surviving candidate plus the query text, calls `embedTexts()` once with all of them, and gets back a batch of vectors. This is the only vendor call that is inherently batchable per-query; fetch is per-candidate, rank is per-query but single-call-only by design.

Key fact: `input_type` is deliberately omitted (asymmetric query vs document embedding is a retrieval-quality lever deferred to Slice 3; ADR 0003 names symmetric embedding in the MVP).

### Claude Sonnet 5 (`lib/pipeline/stages/rank.ts`)

Single streamed call per query, using `output_config.format` with a JSON schema. The client is part of the rank stage, not a separate vendor file, since it is the only place Claude is called.

Effort is `"medium"` (from `lib/config/pipeline.ts`); the first lever to pull in later slices if reasoning depth proves too shallow.

## Timeouts and concurrency

Two small helpers in `lib/pipeline/util.ts`:

### `withTimeout(promise, ms, label)` and `timeoutSignal(ms)`

Every vendor call is bounded. Use `timeoutSignal()` for fetch-based APIs (Taddy, Voyage) so the socket tears down on timeout; use `withTimeout()` for work an AbortSignal cannot reach (consuming a streamed response).

### `boundedMap(items, concurrency, fn)`

Bounded parallelism for the transcript-fetch stage only: at most 4 concurrent Taddy calls per query. This cuts wall-clock time materially versus sequential, while respecting Taddy rate limits. Preserves input order in the result.

The embed stage is a single batched Voyage call (nothing to parallelize). Retrieval is synchronous in-memory math. Ranking is one call by design.

## Config

### `lib/config/models.ts`

Model ids (recorded ADR decisions, not magic strings):
- `REASONING_MODEL = "claude-sonnet-5"` — for ranking and reasoning
- `EMBEDDING_MODEL = "voyage-4-lite"` — for embeddings

### `lib/config/pipeline.ts`

Every tuning constant (ADR 0003 Rationale justifies each; runner-up for each recorded there):
- Candidate sourcing: `CANDIDATES_PER_SHOW = 8`, `MAX_CANDIDATES = 20`
- Chunking: `CHUNK_SIZE_TOKENS = 900`, `CHUNK_OVERLAP_TOKENS = 100`, `MAX_CHUNKS_PER_EPISODE = 12`, `CHARS_PER_TOKEN_ESTIMATE = 4`
- Retrieval: `RETRIEVAL_K = 15` (passages examined), `SHORTLIST_N = 6` (episodes handed to rank), `MAX_PASSAGES_PER_EPISODE = 3` (per-episode passages in the prompt)
- Concurrency: `TRANSCRIPT_FETCH_CONCURRENCY = 4`
- Timeouts (ms): `TADDY_FETCH_TIMEOUT_MS = 8000`, `TADDY_TRANSCRIPT_TIMEOUT_MS = 10000`, `VOYAGE_EMBED_TIMEOUT_MS = 15000`, `CLAUDE_RANK_TIMEOUT_MS = 60000`
- Ranking: `RANKING_EFFORT = "medium"`

Do not inline these at a call site; they are recorded decisions, not implementation details.

### `lib/config/shows.ts`

Curated show registry (`CURATED_SHOWS`): readonly const of 2 to 3 shows with id, taddyUuid (verified live), and displayName. The only "data" the stateless MVP carries. Each `taddyUuid` is verified at build time against the live Taddy API (scripts/verify-shows.mjs) to confirm the show exists and has usable transcript coverage.

### `lib/config/env.ts`

`getServerEnv()` reads and validates four env vars (ANTHROPIC_API_KEY, VOYAGE_API_KEY, TADDY_API_KEY, TADDY_USER_ID) at request time. Throws a single clear error listing all missing vars so a misconfigured deploy fails fast. Never import this module into client code.

---

_Drafted by /sync from the introducing change, worth a quick human pass._
