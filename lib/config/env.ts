/**
 * Server-side environment access for the three pipeline vendors.
 *
 * The Podcast Intent Engine's core loop depends on three external providers,
 * each behind its own key (ADR 0001):
 *   - Anthropic (Claude Sonnet 5)  reasoning and ranking
 *   - Voyage AI (voyage-4-lite)    embeddings
 *   - Taddy (GraphQL)              podcast metadata and transcripts
 *
 * Validation is lazy on purpose. Reading a missing key here would throw at
 * import time and break `next build` and `next dev` on a fresh clone that has
 * no `.env` yet. Instead, `getServerEnv()` validates only when the pipeline
 * actually runs, so the app boots and builds without secrets but fails loudly
 * the moment a query needs a key that is not set.
 *
 * This module must never be imported into client code; it reads process.env.
 */

export interface ServerEnv {
  /** Anthropic API key for Claude Sonnet 5 (ranking and per-episode reasoning). */
  anthropicApiKey: string;
  /** Voyage AI API key for voyage-4-lite embeddings. */
  voyageApiKey: string;
  /** Taddy GraphQL API key (sent as the X-API-KEY header). */
  taddyApiKey: string;
  /** Taddy numeric user id (sent as the X-USER-ID header). */
  taddyUserId: string;
}

/** The env var name for each field, so a missing-key error can name the fix. */
const ENV_KEYS = {
  anthropicApiKey: "ANTHROPIC_API_KEY",
  voyageApiKey: "VOYAGE_API_KEY",
  taddyApiKey: "TADDY_API_KEY",
  taddyUserId: "TADDY_USER_ID",
} as const satisfies Record<keyof ServerEnv, string>;

/**
 * Read and validate every required server secret. Throws a single, clear error
 * listing all missing vars so a misconfigured deploy fails fast and obviously.
 * Call this at request time (inside a Route Handler or a pipeline stage), never
 * at module top level.
 */
export function getServerEnv(): ServerEnv {
  const missing: string[] = [];
  const read = (field: keyof ServerEnv): string => {
    const name = ENV_KEYS[field];
    const value = process.env[name];
    if (!value || value.trim() === "") {
      missing.push(name);
      return "";
    }
    return value;
  };

  const env: ServerEnv = {
    anthropicApiKey: read("anthropicApiKey"),
    voyageApiKey: read("voyageApiKey"),
    taddyApiKey: read("taddyApiKey"),
    taddyUserId: read("taddyUserId"),
  };

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(", ")}. ` +
        `Copy .env.example to .env.local and fill in the vendor keys.`,
    );
  }

  return env;
}
