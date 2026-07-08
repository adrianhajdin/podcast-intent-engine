/**
 * Pipeline tuning constants, fixed by ADR 0003 ("Core recommendation pipeline").
 *
 * Every candidate count, chunk size, retrieval width, timeout, concurrency
 * bound, and ranking effort the pipeline uses lives here as a named constant.
 * ADR 0003 (Rationale) reasons through each value; the runner-up for each is
 * recorded there. Do not inline these at a call site and do not change a value
 * without an ADR: they are recorded decisions, not implementation details.
 */

/** Latest episodes pulled per curated show before the total cap. */
export const CANDIDATES_PER_SHOW = 8 as const;
/** Hard cap on total candidates across all shows before embedding. */
export const MAX_CANDIDATES = 20 as const;

/**
 * Intent-driven candidate discovery (ADR 0006). The fetch-candidates stage
 * expands the user's intent into a few short search phrases (Haiku), searches
 * Taddy's whole catalog per phrase, then merges, dedupes, and caps at
 * MAX_CANDIDATES. These are first guesses to tune once real traffic is observed
 * (ADR 0006 Follow-up); ADR 0006 Rationale reasons through each value.
 */
/** Short topical phrases the intent is expanded into, one Taddy search each. */
export const SEARCH_QUERIES_PER_INTENT = 4 as const;
/** Hits requested per phrase (Taddy's per-page max is 25); merged then capped. */
export const SEARCH_RESULTS_PER_QUERY = 15 as const;
/** Output-token ceiling for the query-expansion call; a few short phrases is tiny. */
export const QUERY_EXPANSION_MAX_TOKENS = 512 as const;

/** Naive fixed-size chunk length, in tokens (approximate; see chunking impl). */
export const CHUNK_SIZE_TOKENS = 900 as const;
/** Overlap between consecutive chunks so a passage is not cut mid-idea. */
export const CHUNK_OVERLAP_TOKENS = 100 as const;
/** Per-episode cap on chunks so one long episode cannot dominate embed cost. */
export const MAX_CHUNKS_PER_EPISODE = 12 as const;
/**
 * Chars-per-token estimate for naive chunking. ADR 0003 sizes chunks in tokens
 * but this tracer bullet ships no tokenizer, so chunk length is approximated in
 * characters at this ratio (~4 chars/token is the common English rule of thumb).
 * A real tokenizer is Slice 2 work when semantic chunking lands.
 */
export const CHARS_PER_TOKEN_ESTIMATE = 4 as const;

/** How many top passages are examined when choosing shortlist episodes. */
export const RETRIEVAL_K = 15 as const;
/** Number of distinct episodes handed to the ranking call. */
export const SHORTLIST_N = 6 as const;
/**
 * Per-episode cap on passages attached to a shortlisted episode. ADR 0003 says
 * "attach each one's own top passages (capped)" for a balanced prompt but names
 * no value; 3 keeps one many-hit episode from crowding out the others while
 * still giving the ranking call more than a single passage to reason over.
 */
export const MAX_PASSAGES_PER_EPISODE = 3 as const;

/** Bounded parallelism for the per-candidate transcript fetch stage only. */
export const TRANSCRIPT_FETCH_CONCURRENCY = 4 as const;

/**
 * ADR 0004's on-demand transcription warm-up is retired (ADR 0006 amendment,
 * AC-9): at Pro's 100 transcripts a month, warming is not a viable way to grow
 * coverage, so `TADDY_TRANSCRIBE_TIMEOUT_MS` and `MAX_TRANSCRIBE_REQUESTS_PER_QUERY`
 * are gone with the code that used them. Curated shows supply grounding through
 * their existing free transcripts. Reviving warm-ups would need Taddy Business
 * (2,000 a month) and is a recorded follow-up, not this MVP's path.
 */

/** Per-vendor timeout budgets (ms). Summed, they clear the 800s window wide. */
export const TADDY_FETCH_TIMEOUT_MS = 8000 as const;
export const TADDY_TRANSCRIPT_TIMEOUT_MS = 10000 as const;
export const VOYAGE_EMBED_TIMEOUT_MS = 15000 as const;
export const CLAUDE_RANK_TIMEOUT_MS = 60000 as const;

/**
 * Discovery-stage timeouts (ADR 0006). The expansion call is a small, fast Haiku
 * request; each phrase search is one Taddy POST. Both are bounded so a single
 * slow phrase (dropped) or a slow expansion never stalls the 800s window. The
 * SEARCH_QUERIES_PER_INTENT phrase searches run in parallel, so the stage cost
 * is the expansion timeout plus one search timeout, not their sum.
 */
export const QUERY_EXPANSION_TIMEOUT_MS = 10000 as const;
export const TADDY_SEARCH_TIMEOUT_MS = 8000 as const;

/**
 * Ranking-call reasoning effort. ADR 0005 pulls the lever ADR 0003 flagged:
 * `high` buys the deeper, more situational reasoning the "why this fits you" is
 * the product for. It costs more latency and Anthropic spend per query (ADR 0005
 * Consequences); a follow-up watches it against the 800s Fluid Compute window.
 */
export const RANKING_EFFORT = "high" as const;

/**
 * Output-token ceiling for the ranking call (ADR 0005). Raised from the previous
 * inline 8000 because effort `high` plus the longer grounded reasons and the
 * per-item `moment` quote spend more tokens; sized so the stream does not
 * truncate below ADR 0003's 3-recommendation floor (AC-7).
 */
export const RANKING_MAX_TOKENS = 16000 as const;

/**
 * Cap (chars) on a `moment` quote (ADR 0005). Roughly a sentence, so the model
 * cannot satisfy "verbatim" by quoting most of a passage; a longer quote is
 * dropped rather than shown.
 */
export const MAX_MOMENT_QUOTE_CHARS = 160 as const;
