# 0004. Transcript coverage and quality

**Date**: 2026-07-08
**Status**: Accepted (warm-up path retired 2026-07-08 by the ADR 0006 amendment, see the Amendment section below)

## Amendment (2026-07-08): on-demand warm-up retired (see ADR 0006)
This ADR's central mechanism, the on-demand transcription warm-up (`requestEpisodeTranscription` fired via `after()`, AC-2, capped by `MAX_TRANSCRIBE_REQUESTS_PER_QUERY = 5` against Pro's 100 transcripts per month), is retired. At 100 on-demand transcripts a month, warming is not a viable way to grow transcript coverage, and ADR 0006's move to open intent discovery would have spent that quota on episodes that may never recur. Decision (recorded in the ADR 0006 amendment): fire warm-ups for zero episodes.

What stays: the status read in `fetchEpisodeTranscript` (`taddyTranscribeStatus`, with `useOnDemandCreditsIfNeeded: false`) still chooses transcript-vs-description per candidate, and the segment-timecode capture (R2) still de-risks Slice 4. What goes: the `after()` warm-up call, the per-query cap, and the reliance on organic warm-up to cover the catalog. Grounding now comes only from transcripts already readable for free (publisher-provided or previously `COMPLETED`), which is why ADR 0006 makes the curated shows (verified to have such coverage) the transcript primary. In terms of this ADR's criteria: AC-2 and the state-table's `NOT_TRANSCRIBING` side effect no longer fire; AC-1 and AC-3 through AC-6 stand. Reviving warm-ups would require Taddy Business (2,000 per month) and is a recorded follow-up, not this MVP's path.

## Summary
The transcript stage today falls back to a short episode description for almost every candidate, because the free Taddy tier errors on the transcript field. This ADR moves the Taddy account to the paid Pro tier and, for an episode Taddy has not transcribed, warms it with a best-effort on-demand transcription that Taddy stores for a later query. Taddy has no fire-and-forget mutation for this: on-demand transcription is triggered by reading the transcript with on-demand credits, and that read blocks while Taddy transcribes (about 10 seconds per hour of audio). So the warm-up is run off the request's hot path via `after()`, never awaited. The live query itself never waits on a transcription: it uses whatever is ready now and degrades to the description otherwise. Chunking and retrieval already exist and simply run over better text once it lands.

## Context
> ⚠️ Premise note: "warm for next time" means the very first query that hits a cold, never-requested episode still gets the description this run, even though it is the one that triggered the warm-up. The benefit lands on a later query, not this one. This is accepted, not a defect: with a small curated catalog reused across queries, warm episodes accumulate fast and most queries after the first few see real transcripts.

Today, `fetchTranscripts` (`lib/pipeline/stages/fetch-transcripts.ts`) calls `fetchEpisodeTranscript` (`lib/vendors/taddy.ts`) per candidate. The free Taddy tier rejects the `transcript` field outright (a deterministic "Pro or Business" GraphQL error), which `isTranscriptUnavailable` already detects and treats as "no transcript", so every candidate falls back to its episode description (ADR 0003 Follow-up called this out explicitly and deferred the fix to this feature). Taddy already exposes `taddyTranscribeStatus` (`NOT_TRANSCRIBING` → `PROCESSING` → `COMPLETED`) on the episode type, unused today. How Taddy actually generates a missing transcript matters here: there is no enqueue-and-return mutation. On a paid plan you request an on-demand transcription by reading the transcript field with on-demand credits enabled (`useOnDemandCreditsIfNeeded: true`), and that read blocks until Taddy finishes transcribing (about 10 seconds per hour of audio) and stores the result. Reading with on-demand credits off returns only what is already ready and never triggers (or blocks on) a paid transcription. Taddy's Pro plan meters this at 100 on-demand transcripts per month (publisher-provided transcripts are free and do not count). Chunking (`lib/pipeline/stages/embed.ts`) is already naive fixed-size overlapping windows and does not change here; it just gets fed real transcript text more often.

The root cause of weak match quality is not the chunking or retrieval math, it is that there is usually no transcript to chunk. Fixing that is this feature's whole job.

This runs inside a request-time streaming serverless function on Vercel Fluid Compute (`app/api/recommend/route.ts`, `maxDuration = 800`), not a long-running server. Any fix has to respect that: it cannot add a background worker, a queue, or a process that outlives one request in the usual sense. The naive approach, an untracked `fetchTranscription(...)` promise that is never awaited, is unsafe here: Vercel can freeze or kill the function's compute as soon as the response is done being written, silently dropping the in-flight request before Taddy receives it.

## Requirements
**User stories**:
- As a listener submitting a query, I want the recommendations to be grounded in what an episode actually says, not a two-sentence blurb, so the written reasons are specific and trustworthy.
- As the engineer running this pipeline, I want an episode Taddy has not transcribed yet to start transcribing automatically, without slowing down or risking the current query, so coverage improves over time without manual work.

**Acceptance criteria**:
- AC-1: When Taddy has a ready transcript (publisher-provided or Taddy-generated `COMPLETED`) for a candidate, the pipeline embeds and retrieves over that transcript, not the episode description.
- AC-2: When Taddy reports no transcript yet (`NOT_TRANSCRIBING`) for a candidate, the pipeline schedules a best-effort on-demand transcription for that episode so it becomes available on a later query. The on-demand call itself blocks while Taddy transcribes, so it is run off the request's hot path via `after()` and never awaited by the live query.
- AC-3: The live query never blocks waiting for a transcription to finish. A candidate whose transcript is still `PROCESSING` falls back to its description for the current run; a candidate with neither transcript nor usable description is dropped (never fails the query).
- AC-4: An on-demand transcription is only ever fired for a `NOT_TRANSCRIBING` episode. It is not fired for an episode Taddy already reports as `PROCESSING` or `COMPLETED`, nor when the transcript field returns a plan or access error (free tier), because status is read before deciding, so repeat queries do not spam Taddy or waste its metered transcript quota.
- AC-5: Retrieval runs over passage chunks for every candidate that has embeddable text, preserving the existing per-candidate degrade rule (one failure only shrinks this run's pool, it never fails the query).
- AC-6: A whole-stage Taddy failure still ends the query with the single terminal `error` event (ADR 0003 contract); a per-candidate transcription-request failure is swallowed and never fails the query.

## Options considered
### Option 1: Fix in place, paid Taddy plus on-demand transcription (chosen)
Move the existing Taddy account to Pro tier (same `TADDY_API_KEY`), read `taddyTranscribeStatus` before deciding, and for a `NOT_TRANSCRIBING` episode trigger an on-demand transcription by reading its transcript with on-demand credits. That read blocks while Taddy transcribes, so it is run off the request's hot path via `after()`, never on the live query's path.
**Pros**: no new vendor, no new key, no audio download or egress, Taddy remains the single durable store and its status field is a free invalidation signal, smallest possible diff against a stage that already exists.
**Cons**: transcription speed and segment-level (not word-level) timestamp granularity are whatever Taddy gives us, no control over that pipeline; the on-demand call blocks for the whole transcription (about 10 seconds per hour of audio), so each warm-up holds `after()` compute for that duration rather than returning instantly; Pro meters on-demand transcripts at 100 per month, a real ceiling the per-query cap has to respect; ongoing ~$75/mo cost regardless of query volume.

### Option 2: Dedicated STT vendor, Deepgram Nova-3
Download episode audio and send it to Deepgram directly, storing the result ourselves.
**Pros**: word-level timestamps, ~$0.26/hr is cheap at low volume, full control of the transcription pipeline and its latency.
**Cons**: a new vendor and a new key to manage; audio egress from wherever the episode is hosted, which this stack does not do today; needs self-built job tracking and a cache (Redis/KV) to know what has been requested and to store results, since Deepgram is not a durable store the way Taddy is. That is real new infrastructure this tracer bullet has explicitly deferred (ADR 0003 Follow-up: "a transcript and embedding cache stays deferred until cost proves it is needed").

### Option 3: Pre-warm the whole catalog offline
A separate scheduled job requests transcription for every candidate episode ahead of any user query, so live queries never see a cold episode.
**Pros**: eliminates the cold-episode-falls-back-to-description case entirely; live queries are never the ones triggering transcription.
**Cons**: needs a scheduler (cron) and a job outside the request-response cycle, which is new infrastructure this MVP does not have yet; wastes transcript quota pre-transcribing episodes that may never be queried; over-engineered for a curated set of 2 to 3 shows where organic warm-up from real queries covers the catalog within a handful of queries.

## Decision
**Chosen option**: Option 1, fix in place with paid Taddy plus on-demand transcription, decoupled from the live query via `after()`.
**Implementation skills**: `nextjs-app-router-patterns` (`.claude/skills/nextjs-app-router-patterns/`)

## Rationale
Option 2 is the right call only if Taddy's segment-level timestamps or transcription quality later prove insufficient for Slice 4 (Match reasoning & timestamps); it is recorded as the runner-up specifically because it swaps in cleanly behind the same stage boundary (`fetchTranscripts` already isolates the vendor call, so replacing `fetchEpisodeTranscript` with a Deepgram-backed equivalent would not touch the stage's degrade logic). It is rejected for now because it pays for a new vendor, audio egress, and self-built job and cache machinery before the paid-Taddy path has even been tried, which is premature for a small curated catalog (basis: ADR 0003's "prove the premise before thickening" build approach, and its explicit deferral of a transcript cache). Option 3 is rejected because a scheduler is new infrastructure this MVP has no other need for yet, and with only 2 to 3 shows recycled across every query, organic warm-up from Option 1 covers the catalog fast without it.

Option 1 wins on every force in Context: it fits the request-time streaming model with tight timeouts (the transcribe request is fired, not awaited), it reuses the vendor and key already in the stack, it needs no new persistence because Taddy's `taddyTranscribeStatus` already answers "has someone requested this" (basis: engineer decision 3, Taddy as durable store), and it captures segment timecodes now (R2) so Slice 4's timestamp work has real data to build on instead of a second migration later.

## Feature design
**Data model sketch** (ephemeral pipeline types, no DB, no migration):

```ts
// lib/pipeline/types.ts
interface TranscriptSegment {
  readonly text: string;
  readonly startTimecode: number | null; // seconds; null if Taddy omits it
  readonly endTimecode: number | null;
}

interface CandidateTranscript {
  readonly candidate: Candidate;
  readonly text: string; // joined text, unchanged shape, still what gets chunked
  readonly source: "transcript" | "description";
  /**
   * Segment-level timecodes captured now as a cheap forward-hook for Slice 4
   * (Match reasoning & timestamps). Present only when source is "transcript"
   * and Taddy returned timecoded items. Chunking stays naive (Slice 3 work);
   * nothing maps a chunk back to a timecode yet.
   */
  readonly segments: readonly TranscriptSegment[] | null;
}
```

`TranscriptChunk` and `EmbeddedChunk` are unchanged; chunking still operates on `CandidateTranscript.text` exactly as it does today.

**State transitions** (per episode, driven by Taddy's `taddyTranscribeStatus`):

| Status this run | This-run behavior | Side effect |
|---|---|---|
| `COMPLETED` | use the transcript text and segments (AC-1) | none |
| `PROCESSING` | fall back to description (AC-3) | none, do not re-request (AC-4) |
| `NOT_TRANSCRIBING` | fall back to description (AC-3) | schedule an on-demand transcription via `after()`, which blocks off the hot path while Taddy transcribes (AC-2), subject to the per-query cap (R3) |
| access error (free tier, transcript field denied) | fall back to description (AC-3) | none, never request (AC-4); the whole path stays inert until the account is on Pro |
| fetch itself throws (network, timeout) | drop the candidate (unchanged) | none |

The access-error row is surfaced by the vendor client as an internal `FAILED` result, not a Taddy-returned status (Taddy has no `FAILED` enum). It exists so the free tier degrades cleanly and fires no warm-ups. A `NOT_TRANSCRIBING` episode whose warm-up is scheduled is transcribed inside the `after()` callback itself (the on-demand read blocks there until Taddy finishes and stores `COMPLETED`). While Taddy's queue holds the episode, a concurrent query reads `PROCESSING` and correctly takes that row, firing nothing; every later query reads `COMPLETED`. This lifecycle lives entirely in Taddy; the pipeline never tracks it itself.

**API surface** (no new HTTP endpoint; internal stage and vendor functions):

| Function | Input | Output | Notes |
|---|---|---|---|
| `fetchEpisodeTranscript` (`lib/vendors/taddy.ts`, extended) | episodeUuid, timeoutMs | `{ status: "COMPLETED"; text: string; segments: TranscriptSegment[] } \| { status: "PROCESSING" \| "NOT_TRANSCRIBING" \| "FAILED" }` | reads `taddyTranscribeStatus` alongside `transcript` (with `useOnDemandCreditsIfNeeded: false` so this hot-path status read never triggers a paid transcription), instead of collapsing everything to `string \| null`. `FAILED` is the internal marker for a plan or access error on the transcript field (free tier), not a Taddy enum |
| `requestEpisodeTranscription` (`lib/vendors/taddy.ts`, new) | episodeUuid, timeoutMs | `void`, throws on failure | reads the transcript with `useOnDemandCreditsIfNeeded: true`, which BLOCKS until Taddy finishes transcribing and stores the result; the returned text is discarded (its value is that Taddy now has it warm). Never awaited by the query; the caller schedules it via `after()` and swallows errors |
| `fetchTranscripts` (`lib/pipeline/stages/fetch-transcripts.ts`, extended) | `Candidate[]` | `CandidateTranscript[]` | adds the request-and-fallback branch and the per-query request cap; degrade rules otherwise unchanged |

**R1, the non-blocking primitive**: use `after()` from `next/server` (confirmed stable in this Next.js version's docs, `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/after.md`), not a bare detached promise. `after()` is Vercel Fluid Compute's supported way to extend a serverless invocation past the point the response finishes streaming (it is backed by the platform's `waitUntil`), so the transcribe request is guaranteed to be sent even after the client has received its `done` event and the function would otherwise be frozen. It is called from inside `fetchTranscripts`, which runs within the same request's async context as the route handler, so no plumbing back up to `route.ts` is needed. Because `after()` callbacks do not extend the client-visible response time, this adds zero latency to the streaming query. This matters more than first assumed: the warm-up is not a quick enqueue, it is a call that blocks for the whole transcription (about 10 seconds per hour of audio). `after()` is exactly the right home for that, since its `waitUntil` backing keeps the invocation alive for the callback up to the route's `maxDuration = 800s`. A bare unawaited promise would be even more dangerous here than for a quick request, because the platform could freeze compute mid-transcription and silently drop the whole warm-up.

**Key invariants**:
- A query never awaits a transcribe request; it is only ever scheduled via `after()` (AC-3).
- The hot-path status read uses `useOnDemandCreditsIfNeeded: false`, so reading a candidate's status can never itself trigger (and block on) a paid on-demand transcription; only the `after()` warm-up reads with credits on (AC-3).
- Status is read before a request is ever fired; a `PROCESSING` or `COMPLETED` episode, and a `FAILED` (free-tier access error), is never requested (AC-4).
- A per-candidate transcribe-request failure is caught and logged inside the `after()` callback, never rethrown into the request's error path (AC-6).
- The whole-stage Taddy failure path (the fetch itself throwing for reasons other than status) is unchanged from ADR 0003: it drops the one candidate, it does not fail the query, and only an empty candidate set after this stage still produces the single terminal `error` event.
- Retrieval still runs over every surviving candidate's chunks regardless of `source` (AC-5); `source` is metadata, not a retrieval filter.

**Security model**: no new surface. `TADDY_API_KEY` and `TADDY_USER_ID` are the same server-only secrets already read via `getServerEnv()` at request time inside `lib/vendors/taddy.ts`; no client code touches them. No user data changes shape or leaves the existing three vendors.

**Configuration required**: no new environment variable, the Taddy account itself moves to the Pro tier (an operational change, not a code change; see Consequences and Follow-up). New named constants in `lib/config/pipeline.ts` (R3):
- `TADDY_TRANSCRIBE_TIMEOUT_MS = 120000`: the timeout budget for one warm-up. Because the on-demand read blocks for the full transcription (about 10 seconds per hour of audio), a short timeout would abort every real episode, so this is sized generously: 120 seconds clears even a very long episode with headroom. It runs inside `after()`, which gets the route's full `maxDuration = 800s` budget and never touches the client-visible response time, so a generous ceiling is safe. (This supersedes the `TADDY_TRANSCRIBE_REQUEST_TIMEOUT_MS = 5000` this ADR first specified, which assumed a fire-and-forget enqueue that does not exist.)
- `MAX_TRANSCRIBE_REQUESTS_PER_QUERY = 5`: bounds how much of Taddy's metered quota (Pro is 100 on-demand transcripts per month) and how much `after()` compute one query can spend warming cold episodes. With up to `MAX_CANDIDATES = 20` candidates per query, capping at 5 lets a query make real warm-up progress on the curated catalog without one unlucky query (many cold episodes at once) burning a large batch of the monthly quota in one shot. The value is deliberately kept at 5: with a curated set of 2 to 3 shows, each unique episode is warmed once and then reads `COMPLETED` for free forever (publisher-provided and already-transcribed reads do not count against the 100), so the catalog fully warms well within a month's quota even though the first few queries can spend it quickly.

**Critical test scenarios**:
- Happy path (AC-1): a candidate with a `COMPLETED` Taddy transcript is embedded and retrieved over its real text, verified by inspecting the chunk source for that episode.
- Warm for next time (AC-2, AC-3): a `NOT_TRANSCRIBING` candidate falls back to its description this run, and a transcribe request is observed going out (mocked Taddy client, or a live check that `taddyTranscribeStatus` flips to `PROCESSING` after the query).
- No double request (AC-4): a `PROCESSING` candidate falls back to its description and no request is fired for it; a second query while still `PROCESSING` also fires nothing.
- Degrade (AC-5, AC-6): one candidate's transcript fetch throws (network/timeout) and is dropped while the rest of the query completes normally; a transcribe-request failure inside `after()` is logged and never surfaces as the query's terminal event; retrieval runs over the union of transcript-sourced and description-sourced chunks in the same run.

## Build plan
1. Extend `fetchEpisodeTranscript` in `lib/vendors/taddy.ts` to query `taddyTranscribeStatus` alongside `transcript` (reading with `useOnDemandCreditsIfNeeded: false` on this hot path), add timecoded segment items to the query, and return the four-state result shape (`COMPLETED`, `PROCESSING`, `NOT_TRANSCRIBING`, and the internal `FAILED` for a free-tier access error) (R2). Satisfies AC-1, AC-4.
2. Add `requestEpisodeTranscription` to `lib/vendors/taddy.ts` for Taddy's on-demand transcription (a transcript read with `useOnDemandCreditsIfNeeded: true` that blocks until Taddy finishes), using `TADDY_TRANSCRIBE_TIMEOUT_MS`. Satisfies AC-2.
3. Add `TADDY_TRANSCRIBE_TIMEOUT_MS` and `MAX_TRANSCRIBE_REQUESTS_PER_QUERY` to `lib/config/pipeline.ts` (R3). Satisfies AC-2, AC-4.
4. Wire `fetchTranscripts` (`lib/pipeline/stages/fetch-transcripts.ts`) to branch on the new status result: `COMPLETED` uses the transcript and segments, `PROCESSING` falls back to description with no request, `NOT_TRANSCRIBING` falls back to description and schedules `requestEpisodeTranscription` via `after()` (R1), gated by a per-query counter capped at `MAX_TRANSCRIBE_REQUESTS_PER_QUERY`; wrap the scheduled call so any failure is caught and logged, never rethrown (AC-6). Satisfies AC-2, AC-3, AC-4, AC-6.
5. Extend `CandidateTranscript` in `lib/pipeline/types.ts` with the `segments` field (R2) and confirm `embedChunksAndQuery` in `lib/pipeline/stages/embed.ts` needs no change, it already chunks `text` regardless of source. Satisfies AC-1, AC-5.
6. Move the Taddy account to the Pro tier (operational, not code) and run a live end-to-end query to confirm a previously-`NOT_TRANSCRIBING` episode fires a request, later reads `PROCESSING`, and eventually `COMPLETED` on a subsequent query, with retrieval and reasons visibly improving. Satisfies AC-1 through AC-6.
7. Run `pnpm build`, `pnpm typecheck`, `pnpm lint` to confirm the stage change stays green. Satisfies AC-1 through AC-6.

## Consequences
**Positive**:
- Match quality improves without a new vendor, a new key, or new persistence infrastructure; Taddy stays the single source of truth.
- The curated catalog self-warms: after a handful of real queries, most candidates have real transcripts instead of descriptions.
- Segment timecodes are captured now at near-zero cost, de-risking Slice 4 instead of requiring a second Taddy client change later.

**Negative / tradeoffs**:
- Ongoing ~$75/mo Taddy Pro cost regardless of query volume, versus Deepgram's pay-per-hour model.
- Taddy's segment-level timestamps are coarser than Deepgram Nova-3's word-level timestamps; if Slice 4 needs finer granularity, Option 2 becomes the right call.
- The very first query that touches a cold episode never benefits from the transcription it just triggered (see Premise note); that query still sees the description.
- Transcription latency and quality are entirely Taddy's queue, outside this pipeline's control; a slow Taddy queue means the catalog warms slower than expected.
- Each on-demand transcription spends one of Pro's 100 monthly transcripts; the per-query cap (R3) bounds but does not eliminate that cost, and a heavy initial warming burst (many distinct cold episodes across the first several queries) can spend the monthly quota fast before the catalog settles into all-`COMPLETED` free reads.
- Because the on-demand read blocks, each scheduled warm-up holds `after()` compute for the full transcription (about 10 seconds per hour of audio), not a quick enqueue. This is safe within the 800s `maxDuration` and off the client's path, but it does mean a query that warms several long episodes keeps compute alive well after the response finishes streaming.

**Neutral**:
- `source: "transcript"` on `CandidateTranscript` no longer distinguishes publisher-provided from Taddy-generated transcripts; both are equally usable text and neither needs a separate code path.
- The per-query request cap (`MAX_TRANSCRIBE_REQUESTS_PER_QUERY = 5`) is a first guess; it can be tuned once real quota spend is observed.

## Follow-up
- [ ] Move the Taddy account to the Pro tier before this ships; the code path is inert without it (falls back exactly as it does today).
- [ ] Revisit Deepgram Nova-3 (Option 2) if Taddy's segment-level timestamps or transcription quality prove insufficient once Slice 4 (Match reasoning & timestamps) builds on `segments`.
- [ ] A transcript and embedding cache stays deferred until per-query cost, measured against this live pipeline, proves it is needed (unchanged from ADR 0003 Follow-up).
- [ ] ~~Watch on-demand transcript spend against Pro's 100 per month once live.~~ Superseded by the 2026-07-08 amendment: warm-ups are retired because 100 per month is not a viable coverage lever. Revive on-demand warming only if the account moves to Taddy Business (2,000 per month) and grounded breadth beyond the curated set becomes a priority.
- [ ] The vendor client surfaces a free-tier access error as an internal `FAILED` result, but Taddy has no `FAILED` status enum. Consider renaming it (e.g. `ACCESS_DENIED`) so the type never implies Taddy returned it; low priority, purely a clarity cleanup.

## References
**Project sources**: ADR 0003 (`docs/adr/0003-core-recommendation-pipeline.md`, the governing pipeline contract this enhances); root `AGENTS.md` (server-only secrets, named config constants); `lib/AGENTS.md` (pipeline stage and vendor conventions); `nextjs-app-router-patterns` skill (`.claude/skills/nextjs-app-router-patterns/`, consulted for the `after()` primitive).

**Practices & standards**: Taddy as the durable transcript store, with `taddyTranscribeStatus` as the invalidation signal (basis: engineer decision 3) instead of adding a cache; Taddy's on-demand transcription is a blocking transcript read (`useOnDemandCreditsIfNeeded: true`), not an async enqueue, so it is decoupled from the request via the serverless `after()`/`waitUntil` primitive rather than an unawaited promise, keeping background work alive past the streamed response (basis: R1, `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/after.md`); strangler / fix-in-place enhancement of an existing stage rather than a parallel new pipeline.

**Links** (web verified):
- Taddy episode transcripts API (the on-demand blocking read, `taddyTranscribeStatus` states, and Pro/Business monthly transcript limits this ADR was reconciled against): https://taddy.org/developers/podcast-api/episode-transcripts
