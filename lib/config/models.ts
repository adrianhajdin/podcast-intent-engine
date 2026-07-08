/**
 * Vendor model identifiers, fixed by ADR 0001 ("Proposed stack").
 *
 * Kept as named constants so every pipeline stage references one source of
 * truth instead of scattering magic strings. Do not change these without an
 * ADR: the model choice is a recorded decision, not an implementation detail.
 */

/**
 * Claude Sonnet 5: near-Opus reasoning at lower latency and cost for the
 * per-query ranking and "why this fits you" reasoning stage (ADR 0001).
 * Note (ADR): Sonnet 5 rejects non-default temperature/top_p/top_k and the old
 * budget_tokens config; adaptive thinking is on by default and the `effort`
 * parameter is the supported thoroughness/cost lever.
 */
export const REASONING_MODEL = "claude-sonnet-5" as const;

/**
 * Voyage 4-lite: Anthropic's recommended embeddings pairing. Shares an
 * embedding space with the larger Voyage 4 siblings, so documents and queries
 * never need re-indexing if the model is upgraded later (ADR 0001).
 */
export const EMBEDDING_MODEL = "voyage-4-lite" as const;

/**
 * Claude Haiku 4.5: the fastest, cheapest tier, used only to expand a user's
 * free-text intent into a few short Taddy search phrases (ADR 0006). Keyword
 * extraction from prose is a simple task, so the smallest, cheapest model is the
 * right cost point; the deeper ranking reasoning stays on Sonnet 5. (Haiku 4.5
 * rejects the `effort` parameter, so the expansion call sends none; see
 * lib/pipeline/stages/expand-query.ts.)
 */
export const QUERY_EXPANSION_MODEL = "claude-haiku-4-5-20251001" as const;
