/**
 * Voyage embeddings client (ADR 0003). No first-party Node SDK exists, so this
 * is a direct fetch to the REST endpoint, which is the documented norm.
 *
 * ADR 0003 fixes exactly one batched embed call per query, so this takes every
 * text (the query plus every surviving chunk) in a single request. input_type
 * is deliberately omitted: asymmetric query/document typing is a retrieval-
 * quality lever left to Slice 3, and one symmetric call is what the ADR's single
 * VOYAGE_EMBED_TIMEOUT_MS budget describes. Keys are read at call time.
 */

import { getServerEnv } from "@/lib/config/env";
import { EMBEDDING_MODEL } from "@/lib/config/models";
import { timeoutSignal } from "@/lib/pipeline/util";

const VOYAGE_ENDPOINT = "https://api.voyageai.com/v1/embeddings";

interface VoyageResponse {
  readonly data: readonly { readonly embedding: readonly number[] }[];
}

/**
 * Embed a batch of texts in one call, returning vectors in input order. Throws
 * on any failure (this is a whole-stage vendor with no per-item degrade, so its
 * failure fails the query, per ADR 0003 AC-5).
 */
export async function embedTexts(
  texts: readonly string[],
  timeoutMs: number,
): Promise<readonly (readonly number[])[]> {
  if (texts.length === 0) {
    return [];
  }
  const env = getServerEnv();
  const response = await fetch(VOYAGE_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.voyageApiKey}`,
    },
    body: JSON.stringify({
      input: texts,
      model: EMBEDDING_MODEL,
      truncation: true,
    }),
    signal: timeoutSignal(timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`Voyage request failed: ${response.status}`);
  }
  const body = (await response.json()) as VoyageResponse;
  if (!body.data || body.data.length !== texts.length) {
    throw new Error(
      `Voyage returned ${body.data?.length ?? 0} vectors for ${texts.length} inputs.`,
    );
  }
  return body.data.map((item) => item.embedding);
}
