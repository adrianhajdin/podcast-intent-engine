# 0006. Intent-driven candidate discovery

**Date**: 2026-07-08
**Status**: Accepted (amended 2026-07-08, see the Amendment section below)

## Summary
This decision replaces how the pipeline sources candidate episodes. Instead of pulling the latest N episodes from a small curated show registry, the fetch-candidates stage expands the user's free-text intent into short search phrases (via a dedicated Claude Haiku call) and runs those phrases through Taddy's episode search across the whole catalog, so episodes of any age and any show are eligible. This supersedes ADR 0003's candidate-sourcing decision (its AC-2, "candidates pulled only from a seeded 2 to 3 show registry") while the rest of ADR 0003 (transcript, embed, retrieve, rank stages, and the terminal-event contract) stands unchanged. The curated registry is retained, demoted to a fallback safety net for thin or niche queries, so this is a strangler-lite change: the new path is added alongside the old one, nothing is a big-bang replacement, and the old path stays reachable in a single revert.

> Note (2026-07-08): the primary/fallback relationship described in this Summary was inverted by the Amendment below. Read the Amendment first; the Summary, Context, Options, Decision, and Rationale that follow are kept as the historical record of why open discovery was tried, and where they conflict with the Amendment, the Amendment wins.

## Amendment (2026-07-08): curated primary, intent discovery breadth-only
**Status**: Accepted. This revises the primary/fallback relationship the original decision set up, based on a diagnosis that landed after Feature 6 shipped.

**What changed the decision.** The load-bearing bet was `filterForHasTranscript = true` (AC-3): that it keeps discovery inside episodes the pipeline can content-match, which in turn keeps ADR 0004's warm-up quota quiet. Measured against live Taddy traffic, the filter is leaky: roughly 90% of the episodes it returns have no readable transcript on our Pro tier. The flag marks episodes Taddy believes are transcribable or has indexed metadata for, not episodes whose transcript text we can actually read without spending on-demand credits. So open discovery does not deliver transcript-grounded candidates; it delivers mostly description-only episodes, which cannot carry the timestamped match reasoning that is the product's core value (ADR 0005, Slice 4).

**The pivot.** Invert primary and fallback. Curated shows become the transcript-and-timestamp backbone: they carry readable, free transcripts (publisher-provided or already `COMPLETED`), verified at build time by `scripts/verify-shows`. Intent-driven discovery is demoted to a breadth widener that still runs on every query but is not relied on for transcript grounding.

**Revised acceptance criteria** (each supersedes the original of the same id):
- **AC-1 (revised)**: Every query sources the curated latest-N pool first, as the primary, transcript-and-timestamp-carrying backbone. Intent-driven discovery still runs on every query, but only to widen breadth: its hits are merged in to fill the remaining `MAX_CANDIDATES` slots after curated, and curated has priority in the cap.
- **AC-3 (revised)**: `filterForHasTranscript` is dropped from the Taddy search call. The diagnosis proves it does not reliably narrow to readable transcripts, so it bought nothing. Discovery returns hits regardless of transcript state, and a discovered episode with no readable transcript falls back to its description via the existing degrade path (it competes on breadth but cannot carry a timestamp).
- **AC-5 (revised)**: The curated path is no longer a thin-query fallback; it is the always-on primary, and discovery is the additive breadth layer on top. `MIN_DISCOVERY_CANDIDATES` loses its fallback-trigger role. The stream still ends with the ADR 0003 terminal error event only when the combined pool is empty, so keeping at least one live, transcript-covered curated show (via `scripts/verify-shows`) is now the real guard against a dead-ended query.
- **AC-9 (new)**: No on-demand transcription warm-up is fired for any episode (see the ADR 0004 reconciliation below).

**ADR 0004 reconciliation (quota).** ADR 0004's on-demand warm-up path (`requestEpisodeTranscription` fired via `after()`, capped by `MAX_TRANSCRIBE_REQUESTS_PER_QUERY = 5` against Pro's 100 transcripts per month) is retired, not just re-scoped. At 100 on-demand transcripts a month, warming is not a viable way to grow transcript coverage (engineer's call), and open discovery would have spent that small quota on episodes that may never be queried again. So warm-ups fire for zero episodes. The transcript stage still reads `taddyTranscribeStatus` to choose transcript-vs-description per candidate; it just never triggers a paid transcription. Curated shows supply grounding through their existing free transcripts, so retiring warm-ups costs nothing the curated primary relies on. Reviving warm-ups would need Taddy Business (2,000 per month) and is a recorded follow-up, not this MVP's path. This is mirrored by an amendment note in ADR 0004 itself.

**Build delta** (against the already-shipped Feature 6 code):
1. `lib/pipeline/stages/fetch-candidates.ts`: source the curated latest-N pool first, then merge deduped discovery hits to fill up to `MAX_CANDIDATES` with curated priority; curated is no longer gated behind the `MIN_DISCOVERY_CANDIDATES` floor. Drop the floor's fallback-trigger role; the only remaining terminal case is an empty combined pool. Satisfies revised AC-1, AC-5.
2. `lib/vendors/taddy.ts` (`searchEpisodes`): drop `filterForHasTranscript` from the GraphQL search. Satisfies revised AC-3.
3. `lib/pipeline/stages/fetch-transcripts.ts`: stop scheduling `requestEpisodeTranscription` via `after()`. The status read and description fallback stay. `requestEpisodeTranscription`, `TADDY_TRANSCRIBE_TIMEOUT_MS`, and `MAX_TRANSCRIBE_REQUESTS_PER_QUERY` become dead code; remove them (or leave inert with a clear "retired, see ADR 0006 amendment" note if a one-commit revert path is wanted). Satisfies new AC-9.
4. Re-run the AC-8 before/after proof against the new curated-primary shortlist, confirming most shortlisted episodes now carry readable transcripts (and so can be timestamped in Slice 4). Satisfies AC-8.

**Consequence of the pivot.** Reachable breadth on the transcript-grounded path narrows back toward the curated set. Discovery still surfaces off-curated episodes, but on description-only footing, and they will rarely out-rank a transcript-grounded curated match. This is the honest tradeoff: grounded match quality (the product's core value) over open catalog breadth, chosen because the wider catalog is roughly 90% unreadable and warming it is not economically viable at Pro.

## Context
> ⚠️ Premise note: Taddy's episode search matches episode titles and descriptions only, not full transcript content. This makes the pipeline a two-stage funnel: metadata recall (Taddy search) feeding transcript precision (embed, cosine retrieval, Claude rank). A topically relevant episode with a thin or vague description can be missed at the recall stage even though its transcript would match the user's intent well. The mitigation here is multiple LLM-expanded phrases plus MOST_TERMS matching to widen recall, but the honest ceiling is that recall quality is bounded by episode metadata quality, not by anything the ranking stage can fix. This is a conscious, deferred tradeoff, not a surprise to discover later.

Today, `fetchCandidates()` (`lib/pipeline/stages/fetch-candidates.ts`) has no idea what the user asked for. It loops the three-show `CURATED_SHOWS` registry (`lib/config/shows.ts`), calls `fetchLatestEpisodes(seriesUuid, limit, timeoutMs)` per show for `CANDIDATES_PER_SHOW = 8` latest episodes, interleaves the per-show lists round robin, and caps the pool at `MAX_CANDIDATES = 20`. This means every query today sees the same pool of at most 24 episodes regardless of what the person actually said: candidate sourcing is entirely recency-biased and confined to a hand-picked allowlist of three shows. A query about, for example, "raising a seed round as a first-time solo founder" gets the same 20 latest-from-three-shows candidates as a query about "how to run a board meeting", and if the specific episode that would actually match well is six months old or aired on a show outside the registry, it is structurally unreachable no matter how good the downstream embed and rank stages are. The roadmap (Feature 6, Slice 3) names this directly: retrieval quality and catalog breadth are capped by sourcing, not by ranking.

Taddy exposes a `search` query capable of full-catalog episode search (by term, with type and transcript filters, sort and match-style controls, verified live against `https://taddy.org/developers/podcast-api/search`), which the pipeline does not use anywhere today. Using it well is not free, though. Three forces bound the design:

First, the transcript-readiness constraint from ADR 0004: that ADR moved the Taddy account to Pro and built a warm-up path so a cold, never-transcribed episode gets an on-demand transcription request fired off the hot path via `after()`, metered at 100 on-demand transcripts a month. If discovery surfaces episodes with no regard for transcript state, every query could throw a fresh batch of never-seen episodes at the warm-up path, and an open, full-catalog search multiplies how many distinct cold episodes a single query can touch far beyond what the small curated registry ever could. That risks burning the monthly quota fast on episodes that may never be queried again, which is exactly the scenario ADR 0004's per-query cap (`MAX_TRANSCRIBE_REQUESTS_PER_QUERY = 5`) was sized to survive, not to invite.

Second, an intent (free-text taste and life or business context) is not a good search term as-is. Passed to Taddy's `term` argument verbatim, a long, conversational sentence will not match the way a handful of topical keywords would; something has to translate intent into search-shaped phrases, and that something is itself a vendor call with its own latency, failure modes, and cost.

Third, the existing 800s Fluid Compute streamed window (`app/api/recommend/route.ts`, `maxDuration = 800`) already budgets sequential per-vendor timeouts across five stages (ADR 0003 Rationale). Any new vendor call this stage adds, a phrase-expansion call plus multiple search calls, has to fit inside that budget with room to spare, and each one needs its own timeout and its own per-item degrade story so a single slow or failed phrase does not take the whole query down with it.

## Requirements
**User stories**:
- As a listener, I want episodes that actually fit what I said, regardless of how recently they aired or which show they came from, so a great match from eight months ago is not invisible just because it is old.
- As the engineer running this pipeline, I want discovery that cannot blow the Taddy transcript quota and cannot dead-end a thin or niche query with an empty pool, so breadth does not come at the cost of reliability.

**Acceptance criteria** (verbatim, IDed, independently checkable):
- **AC-1**: Candidate sourcing is intent-driven on the primary path: the user's query is expanded into short topical search phrases, and those drive Taddy episode search across the whole catalog. Episodes of any age are eligible (no latest-N-per-curated-show sourcing on the primary path).
- **AC-2**: The intent is turned into search phrases by a dedicated Claude Haiku call with schema-constrained (structured) output. The Haiku model id is a named constant in lib/config/models.ts (not inlined). The phrase count and results-per-phrase are named constants in lib/config/pipeline.ts.
- **AC-3**: Taddy episode search is called with filterForTypes = PODCASTEPISODE and filterForHasTranscript = true, so discovery only surfaces episodes that already have a transcript available. Each search hit carries its series name, series uuid, and cover image so the Candidate keeps its display metadata.
- **AC-4**: Discovered candidates are deduped by episode id across phrases and capped at MAX_CANDIDATES, then handed UNCHANGED to the existing transcript, embed, retrieve, and rank stages. Transcript-content matching stays the ranking signal; those four stages are not modified in kind.
- **AC-5**: When intent-driven discovery yields fewer than MIN_DISCOVERY_CANDIDATES after dedup, the stage falls back to the curated latest-N path (the existing CURATED_SHOWS registry) and merges the results, so a thin or niche query never dead-ends before retrieval. Only a truly empty pool after the fallback ends the stream with the ADR 0003 terminal error event.
- **AC-6**: Every new vendor call (the Haiku expansion call and each Taddy search call) is wrapped in a timeout. A single failed search phrase is dropped and discovery continues on the rest; a whole-stage failure follows the existing ADR 0003 terminal-error contract.
- **AC-7**: Model ids and all new tuning constants (phrase count, results per phrase, min-discovery floor, search timeout) are named constants, not inlined; secrets stay read via getServerEnv() at request time; no new environment variable is required (the same four keys already exist).
- **AC-8** (proof): The new discovery shortlist is compared against the Slice 1 curated-latest-N shortlist on a small fixed set of representative intents and shown to favor on-intent episodes (the roadmap "Done when"), recorded once as build evidence, not a standing eval harness.

## Options considered
### Option 1: Open intent-driven discovery via Taddy search with Haiku expansion (recommended)
Expand the intent into several short phrases with a cheap Claude Haiku call, search Taddy's whole catalog per phrase (transcript-filtered, popularity-sorted), dedupe and cap the results, and fall back to the retained curated latest-N path when discovery is thin.
**Pros**:
- Reaches the entire Taddy catalog, so episode age and show membership stop being structural limits on what can match.
- filterForHasTranscript keeps the pipeline inside episodes it can actually content-match right now, which also keeps ADR 0004's transcription quota quiet.
- Strangler-lite: the curated path is retained as a fallback, so the change is revertible in one commit and nothing is a big-bang cutover.
**Cons**:
- Adds a new Haiku call and up to `SEARCH_QUERIES_PER_INTENT` Taddy search calls per query, more latency and vendor cost on every request, and recall is bounded by episode metadata quality (the Premise note), not by transcript content.

### Option 2: Widened curated allowlist searched topically
Keep a vetted show allowlist (larger than three shows) and post-filter Taddy search hits down to that set, so curation is preserved while adding some topical matching within it.
**Pros**:
- Keeps hand-curated quality control; a bad or irrelevant show can never surface no matter what the search returns.
**Cons**:
- Still structurally caps breadth to whatever shows are on the allowlist, which is exactly the recency-and-catalog-breadth limitation this feature exists to remove, and a query about a niche topic no allowlisted show covers well can still thin out or dead-end. Rejected because the engineer chose open discovery over a wider but still closed set.

### Option 3: Naive keyword extraction instead of an LLM (no Haiku call)
Turn the intent into search terms with simple heuristics (stopword removal, noun-phrase extraction, or a fixed keyword list) instead of a model call.
**Pros**:
- Cheaper and faster: no extra vendor round trip, no extra latency or cost per query.
**Cons**:
- Brittle on the actual input shape here, a paragraph of taste and current life or business context prose, not a search box query; naive extraction reliably misses the nuance an LLM call captures (implied topic, domain jargon, situational framing) and would directly weaken AC-1's on-intent recall. Rejected for recall quality.

## Decision
**Chosen option**: Option 1: Open intent-driven discovery via Taddy search with Haiku query expansion, with the curated latest-N path retained as a fallback.
Build the new discovery path inside the existing fetch-candidates stage boundary, so the streamed event protocol and every downstream stage stay untouched, and keep `CURATED_SHOWS` alive as the safety net for thin queries.
**Implementation skills**: `claude-api` (`.claude/skills/claude-api/`) · `nextjs-app-router-patterns` (`.claude/skills/nextjs-app-router-patterns/`)

## Rationale
Option 2 was rejected because widening the allowlist still leaves candidate sourcing closed and recency-and-catalog-breadth-limited, the exact problem Slice 3 exists to fix; it only makes the ceiling a little higher, not open. Option 3 was rejected because the input is prose, not keywords, and an LLM call is the cheapest reliable way to turn "taste and current life or business context" into phrases that actually search well; the extra vendor call is a small, boundable cost (one Haiku call, low effort, small max_tokens) against a real recall improvement. Option 1 is also the only option that resolves the ADR 0004 tension cleanly: `filterForHasTranscript: true` means discovery only ever surfaces episodes that already read COMPLETED (or have a publisher transcript) on the hot path, so the warm-up path stays quiet instead of getting hammered by a flood of newly discovered cold episodes, which is a real risk under both Option 1 and Option 2 if that filter were dropped.

Resolving the RECOMMEND items:
1. **Query-expansion model and shape**: Claude Haiku 4.5 (`claude-haiku-4-5-20251001`), a new `QUERY_EXPANSION_MODEL` constant in `lib/config/models.ts`, low effort, schema-constrained output as an array of short phrase strings, small max_tokens. Runner-up: reuse Sonnet 5, rejected as overkill (slower, costlier) for plain keyword extraction.
2. **Phrases per intent**: 4 (`SEARCH_QUERIES_PER_INTENT`). Runner-up: 3 (thinner recall) or 6 (more Taddy calls and more downstream transcript reads); 4 balances recall breadth against per-query vendor call count.
3. **Results per phrase**: `limitPerPage` 15 (`SEARCH_RESULTS_PER_QUERY`; Taddy's max is 25). Runner-up: 25 (max recall, heavier transcript-fetch load) or 10 (leaner); 15 gives the merge step real material without ballooning the transcript stage.
4. **Total candidate cap**: keep `MAX_CANDIDATES = 20` unchanged; the retrieval K/N sizing and the 800s window are already tuned around it. Runner-up: raise to 30, rejected as unnecessary added transcript and embed cost with no evidence the current cap is the bottleneck.
5. **Taddy search params**: `sortBy = POPULARITY` (biases toward well-known quality shows in the absence of curation), `matchBy = MOST_TERMS` (recall over exactness, since phrases are LLM-paraphrased, not exact user search terms), `filterForTypes = [PODCASTEPISODE]`, `filterForHasTranscript = true`. Runner-up: `sortBy = EXACTNESS`, rejected as too strict for LLM-expanded phrases that will rarely match a description verbatim.
6. **Merge and dedup**: dedupe by episode uuid across all phrase result sets, then interleave phrases round robin (mirroring the existing `interleave()` helper in `fetch-candidates.ts`) before applying the cap, so the trimmed tail is not dominated by whichever phrase happened to run first.
7. **Fallback trigger**: a named constant `MIN_DISCOVERY_CANDIDATES`, set to 6 to match `SHORTLIST_N`, so retrieval always has a real field of episodes to choose among even on the fallback path. Runner-up: fall back only at exactly zero, rejected as riskier (a 2-candidate discovery result would starve retrieval without ever tripping the fallback).
8. **Candidate provenance for discovered episodes**: showName, showId (the Taddy series uuid on this path), and coverImageUrl come from the `podcastSeries { uuid name imageUrl }` selection on each search hit; audioUrl, duration, and description are sourced the same way the curated path sources them today. The curated internal show id (`CuratedShow.id`) is only meaningful on the fallback path.
9. **Stage boundary and streamed protocol**: keep `PipelineStage` and `PipelineEvent` unchanged. The Haiku expansion call and the Taddy searches run inside the existing fetch-candidates stage, using its existing started/done progress events. Runner-up: a distinct `discover` progress event, rejected for now to avoid touching the streamed protocol and the UI for a stage-internal implementation detail.
10. **Proving AC-8**: a lightweight one-off before/after comparison at build time, roughly 5 representative intents, comparing the Slice 1 curated-latest-N shortlist against the new discovery shortlist, judged by the engineer (or a Claude judge) and recorded once as build evidence. Runner-up: eyeballing a couple of queries, rejected as too weak a basis for the "favors on-intent episodes" claim this AC makes.

## Feature design
**Data model sketch**: Still no persistent data (ADR 0001); everything here is ephemeral, per-request pipeline shapes.

```ts
// lib/vendors/taddy.ts (new)
interface TaddySearchEpisodeHit {
  readonly uuid: string;
  readonly name: string | null;
  readonly description: string | null;
  readonly datePublished: number | null;
  readonly duration: number | null;
  readonly imageUrl: string | null;
  readonly audioUrl: string | null;
  readonly podcastSeries: {
    readonly uuid: string;
    readonly name: string | null;
    readonly imageUrl: string | null;
  } | null;
}

// lib/pipeline/stages/fetch-candidates.ts (new, internal to the stage)
interface ExpandedQuery {
  readonly phrases: readonly string[]; // SEARCH_QUERIES_PER_INTENT short topical phrases
}
```

`Candidate` (`lib/pipeline/types.ts`) is unchanged in shape; on the discovery path its `showId` is populated from the search hit's `podcastSeries.uuid` instead of a `CuratedShow.id`. Every downstream type (`CandidateTranscript`, `TranscriptChunk`, `EmbeddedChunk`, `RetrievedPassage`, `ShortlistedEpisode`, `Recommendation`) is untouched.

**State transitions**: none; the request is still stateless end to end (ADR 0003). Internal flow inside the fetch-candidates stage: expand intent into phrases (Haiku) → search Taddy per phrase (parallel, each with its own timeout, a failed phrase dropped) → merge, dedupe by episode uuid, interleave, cap at `MAX_CANDIDATES` → if the result is below `MIN_DISCOVERY_CANDIDATES`, also run the curated latest-N path and merge it in → return the combined candidate pool to `runPipeline`, which proceeds through transcript, embed, retrieve, rank exactly as today.

**API surface**: no new HTTP endpoint. New and changed internal functions:

| Function | Input | Output | Timeout |
|---|---|---|---|
| `expandQueryToPhrases` (new, `lib/pipeline/stages/fetch-candidates.ts` or a small helper it imports) | query text | `readonly string[]`, length `SEARCH_QUERIES_PER_INTENT` | a new Haiku-call timeout constant |
| `searchEpisodes` (new, `lib/vendors/taddy.ts`) | phrase, limitPerPage, timeoutMs | `{ episodes: readonly TaddySearchEpisodeHit[] }` | `TADDY_SEARCH_TIMEOUT_MS` per call |
| `fetchCandidates` (rewritten, `lib/pipeline/stages/fetch-candidates.ts`) | query text (new parameter) | `readonly Candidate[]` | bounded by the sum of the phrase-expansion timeout and the per-phrase search timeouts, still well inside the 800s window |

`fetchCandidates` now takes the query text, so `runPipeline` (`lib/pipeline/index.ts`) passes `query` into it instead of calling it with no arguments.

**Key invariants**:
- Discovery only ever surfaces episodes where `filterForHasTranscript` is satisfied; the primary path never returns a transcript-less episode.
- Candidates are deduped by episode uuid before the `MAX_CANDIDATES` cap is applied.
- `MAX_CANDIDATES` stays 20; downstream retrieval and ranking sizing is unchanged.
- Below `MIN_DISCOVERY_CANDIDATES` after dedup, the curated latest-N path runs and is merged in; only an empty pool after that fallback produces the ADR 0003 terminal error event.
- A single failed search phrase (timeout or vendor error) is dropped and logged, never fatal to the query; a whole-stage failure (for example every phrase failing, or the Haiku call itself failing) still follows the existing terminal-error contract.
- Every model id and tuning constant is a named constant in `lib/config/`, never inlined at a call site.
- Secrets are read only via `getServerEnv()`, only at request time, exactly as today; no new environment variable is introduced.
- The four unchanged downstream stages (transcript, embed, retrieve, rank) receive `Candidate[]` in the same shape as before and require no code changes in kind.

**Security model**: unchanged from ADR 0003 and ADR 0004: public, auth-less, read-only endpoint; the same four server-only keys read via `getServerEnv()`. The spend and abuse guard remains a separate, deferred launch blocker (ADR 0003 Follow-up). One addition worth naming plainly: the raw query text now also goes to Taddy's search endpoint and to the Haiku expansion call, in addition to the existing embed and rank calls; still the same three vendors, no new data leaves the system.

**Configuration required**: no new environment variable; the same four keys already read by `getServerEnv()` cover Anthropic, Voyage, and Taddy. New named constants:
- `lib/config/models.ts`: `QUERY_EXPANSION_MODEL = "claude-haiku-4-5-20251001"`.
- `lib/config/pipeline.ts`: `SEARCH_QUERIES_PER_INTENT = 4`, `SEARCH_RESULTS_PER_QUERY = 15`, `MIN_DISCOVERY_CANDIDATES = 6`, `TADDY_SEARCH_TIMEOUT_MS`, and a small max-tokens constant for the expansion call (for example `QUERY_EXPANSION_MAX_TOKENS`). `MAX_CANDIDATES` is reused unchanged.

**Critical test scenarios** (each maps to an AC):
- Happy path: a real intent expands into phrases, each phrase returns transcript-filtered search hits, and the merged, deduped, capped pool flows unchanged into transcript, embed, retrieve, rank, producing 3 to 5 on-intent recommendations, verifies AC-1, AC-3, AC-4.
- Thin-query fallback: a niche intent whose discovery yields fewer than `MIN_DISCOVERY_CANDIDATES` after dedup triggers the curated latest-N path, and the merged pool is non-empty and proceeds to retrieval, verifies AC-5.
- A single search phrase fails (timeout or vendor error): that phrase's results are dropped, the remaining phrases still contribute, and the query completes normally, verifies AC-6.
- A whole-stage search failure (every phrase call fails, or the Haiku expansion call itself fails outright): the stream ends with the ADR 0003 terminal `error` event, verifies AC-6.
- Haiku expansion output: the schema-constrained call reliably returns `SEARCH_QUERIES_PER_INTENT` short phrase strings that are then used as real Taddy search terms (not empty or malformed), verifies AC-2.
- Before/after shortlist comparison: on a small fixed set of representative intents, the discovery-driven shortlist is judged to favor on-intent episodes over the Slice 1 curated-latest-N shortlist, recorded once as build evidence, verifies AC-8.

## Build plan
1. Add `QUERY_EXPANSION_MODEL` to `lib/config/models.ts`, and `SEARCH_QUERIES_PER_INTENT`, `SEARCH_RESULTS_PER_QUERY`, `MIN_DISCOVERY_CANDIDATES`, `TADDY_SEARCH_TIMEOUT_MS`, and the expansion max-tokens constant to `lib/config/pipeline.ts`. Satisfies **AC-2**, **AC-7**.
2. Add `searchEpisodes(phrase, limitPerPage, timeoutMs)` to `lib/vendors/taddy.ts`, a GraphQL `search` query with `filterForTypes: [PODCASTEPISODE]`, `filterForHasTranscript: true`, `sortBy: POPULARITY`, `matchBy: MOST_TERMS`, `page: 1`, `limitPerPage: SEARCH_RESULTS_PER_QUERY`, selecting each hit's `podcastSeries { uuid name imageUrl }` alongside the existing episode fields. Satisfies **AC-3**.
3. Add a Haiku query-expansion function (mirroring the existing Claude call pattern in `lib/pipeline/stages/rank.ts`, per the `claude-api` skill): `QUERY_EXPANSION_MODEL`, low effort, schema-constrained output (`{ type: "array", items: { type: "string" } }`), small max_tokens, wrapped in a timeout. Satisfies **AC-2**, **AC-6**.
4. Rewrite `fetchCandidates(query)` in `lib/pipeline/stages/fetch-candidates.ts`: expand the query into phrases, call `searchEpisodes` per phrase in parallel (each phrase's failure caught and dropped, not fatal), merge and dedupe hits by episode uuid, interleave (reusing the existing `interleave()` shape), cap at `MAX_CANDIDATES`, and when the result is below `MIN_DISCOVERY_CANDIDATES`, also run the existing curated latest-N path and merge it in before the final cap. Satisfies **AC-1**, **AC-4**, **AC-5**, **AC-6**.
5. Update `runPipeline` (`lib/pipeline/index.ts`) to call `fetchCandidates(query)` instead of `fetchCandidates()`, no other change to the stage's progress events or the terminal-event contract. Satisfies **AC-1**, **AC-4**.
6. Run `pnpm build`, `pnpm typecheck`, `pnpm lint` to confirm the stage change stays green with the four downstream stages untouched. Satisfies **AC-4**, **AC-7**.
7. Run the AC-8 before/after proof: pick roughly 5 representative intents, capture the Slice 1 curated-latest-N shortlist and the new discovery shortlist for each, and record a short judged comparison as build evidence. Satisfies **AC-8**.

No migration plan needed: this is strangler-lite, the old curated path is retained as the fallback (AC-5), and the change is revertible in a single commit with no live-data migration.

## Consequences
**Positive**:
- Episodes of any age and any show become reachable, directly fixing the recency-and-catalog-breadth limitation Slice 3 targets.
- `filterForHasTranscript` keeps discovery inside episodes the pipeline can already content-match, which also keeps ADR 0004's on-demand transcription warm-up path quiet, avoiding the quota pressure open discovery would otherwise create.
- The curated path is retained as a safety net, so a thin or niche query never dead-ends, and the whole change is revertible in one commit.
- The four downstream stages (transcript, embed, retrieve, rank) require no changes in kind, keeping this a genuinely bounded, single-stage slice.

**Negative / tradeoffs**:
- Recall is bounded by episode title and description quality (the Premise note), not by transcript content; a topically strong but thinly described episode can be missed at the search stage regardless of how well embed and rank would have scored its transcript.
- Reachable breadth on the primary path is narrowed to episodes Taddy already has a transcript for; the un-transcribed long tail is out of reach here, a deliberate, deferred tradeoff.
- Every query now pays one extra Haiku call plus up to `SEARCH_QUERIES_PER_INTENT` Taddy search calls, adding latency and vendor cost on top of the existing per-query cost (ADR 0003 Consequences already notes there is no cache).
- Hand-curated show quality control is gone from the primary path; candidate quality now leans on Taddy's own popularity sort instead of a vetted allowlist.
- `showId` semantics are now dual: a Taddy series uuid on the discovery path, a curated internal id on the fallback path; any code reading `Candidate.showId` needs to treat it as an opaque display-provenance field, not a stable identifier with one meaning.

**Neutral**:
- The new constants (`SEARCH_QUERIES_PER_INTENT`, `SEARCH_RESULTS_PER_QUERY`, `MIN_DISCOVERY_CANDIDATES`, `TADDY_SEARCH_TIMEOUT_MS`) are first guesses to tune once real query traffic is observed.
- The fallback path shares the same dedup and cap logic as discovery, so merging the two pools adds no separate code path to maintain.

## Follow-up
- [ ] Add a one-line "candidate sourcing amended by ADR 0006" note to ADR 0003's AC-2.
- [ ] Tune `SEARCH_QUERIES_PER_INTENT`, `SEARCH_RESULTS_PER_QUERY`, and `MIN_DISCOVERY_CANDIDATES` once real query traffic is observed; watch how often the fallback path actually triggers.
- [ ] Watch Taddy search recall against episode metadata quality; if too many on-intent episodes are missed at the search stage because of thin descriptions, reconsider a widened allowlist (Option 2) or a transcript-content search capability if Taddy ever exposes one.
- [ ] ~~Watch the ADR 0004 on-demand transcription quota under open discovery traffic.~~ Moot after the amendment: warm-ups are retired and `filterForHasTranscript` is dropped, so open discovery spends no transcription quota at all.

## References
**Project sources**: ADR 0003 (`docs/adr/0003-core-recommendation-pipeline.md`, the pipeline contract this amends), ADR 0004 (`docs/adr/0004-transcript-coverage-and-quality.md`, the transcript quota this design protects), root `AGENTS.md`, `lib/AGENTS.md`.

**Practices & standards**: strangler pattern (retain the old candidate-sourcing path as a fallback rather than a big-bang cutover); two-stage recall (metadata search) plus precision (transcript embed and cosine retrieval) retrieval funnel.

**Links** (web verified): Taddy episode search API: https://taddy.org/developers/podcast-api/search
