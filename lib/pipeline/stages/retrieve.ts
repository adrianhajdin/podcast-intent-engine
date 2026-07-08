/**
 * Stage 4: brute-force cosine retrieval to a shortlist (ADR 0003).
 *
 * Score every embedded chunk against the query by cosine similarity (a dot
 * product over L2-normalized vectors), take the top RETRIEVAL_K passages, rank
 * episodes by their single best passage, keep the top SHORTLIST_N, and attach
 * each one's own top passages (capped) so the ranking prompt gets a balanced
 * slice of context rather than one episode crowding it out. Pure in-memory math,
 * no vendor call, no timeout (AC-3).
 */

import {
  MAX_PASSAGES_PER_EPISODE,
  RETRIEVAL_K,
  SHORTLIST_N,
} from "@/lib/config/pipeline";
import type {
  Candidate,
  EmbeddedChunk,
  RetrievedPassage,
  ShortlistedEpisode,
} from "@/lib/pipeline/types";

function normalize(vector: readonly number[]): number[] {
  let sumSquares = 0;
  for (const value of vector) sumSquares += value * value;
  const magnitude = Math.sqrt(sumSquares);
  if (magnitude === 0) return [...vector];
  return vector.map((value) => value / magnitude);
}

function dot(a: readonly number[], b: readonly number[]): number {
  let sum = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) sum += a[i] * b[i];
  return sum;
}

export function retrieveShortlist(
  embedded: readonly EmbeddedChunk[],
  queryVector: readonly number[],
  candidateById: ReadonlyMap<string, Candidate>,
): readonly ShortlistedEpisode[] {
  if (embedded.length === 0 || queryVector.length === 0) return [];

  const normalizedQuery = normalize(queryVector);
  const scored: RetrievedPassage[] = embedded
    .map((chunk) => ({
      chunk,
      score: dot(normalize(chunk.vector), normalizedQuery),
    }))
    .sort((a, b) => b.score - a.score);

  const topPassages = scored.slice(0, RETRIEVAL_K);

  // Group top passages by episode; insertion order is score-descending, so the
  // first passage seen for an episode is its best.
  const byEpisode = new Map<string, RetrievedPassage[]>();
  for (const passage of topPassages) {
    const id = passage.chunk.episodeId;
    const list = byEpisode.get(id);
    if (list) list.push(passage);
    else byEpisode.set(id, [passage]);
  }

  const episodes: ShortlistedEpisode[] = [];
  for (const [episodeId, passages] of byEpisode) {
    const candidate = candidateById.get(episodeId);
    episodes.push({
      episodeId,
      showName: candidate?.showName ?? "Unknown show",
      episodeTitle: candidate?.episodeTitle ?? "Untitled episode",
      bestScore: passages[0].score,
      passages: passages.slice(0, MAX_PASSAGES_PER_EPISODE),
    });
  }

  return episodes
    .sort((a, b) => b.bestScore - a.bestScore)
    .slice(0, SHORTLIST_N);
}
