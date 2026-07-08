/**
 * Query expansion: turn a user's free-text intent into a few short topical
 * search phrases for Taddy's episode search (ADR 0006, AC-2).
 *
 * The input is prose (taste plus current life or business context), not a search
 * box query, so it cannot be passed to Taddy's `term` verbatim. A cheap Claude
 * Haiku call with low effort rewrites it into SEARCH_QUERIES_PER_INTENT short,
 * keyword-shaped phrases the search engine can actually match. Output is
 * schema-constrained to an array of strings (never trusted free-form), and the
 * whole call is bounded by a timeout; a failure throws so the fetch-candidates
 * stage can decide it is fatal (no phrases means no discovery) per the ADR 0003
 * terminal-error contract.
 *
 * Haiku 4.5 API notes (per the claude-api skill, corrected against the live API):
 * this model rejects the `effort` parameter outright (verified: a 400
 * "This model does not support the effort parameter"), so none is sent. Haiku is
 * already the cheapest, fastest tier, which is the cost point the ADR wanted;
 * effort was simply the lever this model does not expose. Structured output still
 * uses output_config.format with a json_schema.
 */

import Anthropic from "@anthropic-ai/sdk";
import { getServerEnv } from "@/lib/config/env";
import { QUERY_EXPANSION_MODEL } from "@/lib/config/models";
import {
  QUERY_EXPANSION_MAX_TOKENS,
  QUERY_EXPANSION_TIMEOUT_MS,
  SEARCH_QUERIES_PER_INTENT,
} from "@/lib/config/pipeline";

/** Structured-output schema: a flat array of short phrase strings (ADR 0006). */
const EXPANSION_SCHEMA = {
  type: "array",
  items: { type: "string" },
} as const;

const SYSTEM_PROMPT = `You turn a podcast listener's free-text message into search phrases for a podcast episode search engine.

The message describes their taste and their current life or business context in prose, not as a search query. Read what they actually said (the implied topics, the domain jargon, the situation they are in) and produce exactly ${SEARCH_QUERIES_PER_INTENT} short topical search phrases that would surface episodes matching that intent.

Rules:
- Each phrase is 2 to 5 words, keyword-shaped, the kind of thing that matches an episode title or description. Not a sentence, not a question.
- Cover different angles of what they said rather than repeating one idea ${SEARCH_QUERIES_PER_INTENT} ways.
- No punctuation, no quotes, no numbering. Just the phrase text.

Return exactly ${SEARCH_QUERIES_PER_INTENT} phrases.`;

/**
 * Expand one intent into short search phrases. Returns at most
 * SEARCH_QUERIES_PER_INTENT non-empty, trimmed phrases. Throws on a vendor or
 * timeout failure, or when the call yields no usable phrase at all.
 */
export async function expandQueryToPhrases(
  query: string,
): Promise<readonly string[]> {
  const env = getServerEnv();
  const client = new Anthropic({ apiKey: env.anthropicApiKey });

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    QUERY_EXPANSION_TIMEOUT_MS,
  );

  try {
    const message = await client.messages.create(
      {
        model: QUERY_EXPANSION_MODEL,
        max_tokens: QUERY_EXPANSION_MAX_TOKENS,
        output_config: {
          format: { type: "json_schema", schema: EXPANSION_SCHEMA },
        },
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: query }],
      },
      { signal: controller.signal },
    );

    const text = message.content
      .filter((block): block is Anthropic.TextBlock => block.type === "text")
      .map((block) => block.text)
      .join("");

    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) {
      throw new Error("Query expansion did not return an array of phrases.");
    }

    const phrases = parsed
      .filter((p): p is string => typeof p === "string")
      .map((p) => p.trim())
      .filter((p) => p.length > 0)
      .slice(0, SEARCH_QUERIES_PER_INTENT);

    if (phrases.length === 0) {
      throw new Error("Query expansion returned no usable search phrases.");
    }
    return phrases;
  } finally {
    clearTimeout(timer);
  }
}
