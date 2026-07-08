/**
 * Stage 1: source candidate episodes, curated primary with an intent-driven
 * breadth widener on top (ADR 0006 amendment, inverting the original ADR 0006).
 *
 * Primary path (backbone): the curated registry's latest-N episodes (ADR 0003).
 * These carry readable, free transcripts (verified at build time by
 * scripts/verify-shows), so they are the transcript-and-timestamp footing the
 * product's core value rests on. They take the MAX_CANDIDATES slots first.
 *
 * Breadth widener: the user's intent is expanded into a few short phrases (Haiku)
 * and searched across Taddy's whole catalog, so off-curated episodes can enter
 * the pool. This runs on every query but only fills the slots curated leaves; a
 * discovered episode with no readable transcript degrades to its description
 * downstream (it competes on breadth but cannot carry a timestamp). Discovery is
 * best-effort and never fatal now: any failure (expansion or every phrase) just
 * yields an empty widening set, and curated still carries the query (AC-1, AC-5).
 *
 * The only terminal case is an empty combined pool, which the orchestrator turns
 * into the ADR 0003 terminal error event; keeping at least one live, transcript-
 * covered curated show is the real guard against a dead-ended query (AC-5).
 */

import {
  CANDIDATES_PER_SHOW,
  MAX_CANDIDATES,
  SEARCH_RESULTS_PER_QUERY,
  TADDY_FETCH_TIMEOUT_MS,
  TADDY_SEARCH_TIMEOUT_MS,
} from "@/lib/config/pipeline";
import { CURATED_SHOWS } from "@/lib/config/shows";
import { expandQueryToPhrases } from "@/lib/pipeline/stages/expand-query";
import type { Candidate } from "@/lib/pipeline/types";
import {
  fetchLatestEpisodes,
  searchEpisodes,
  type TaddySearchEpisodeHit,
} from "@/lib/vendors/taddy";

/** Unix epoch seconds to an ISO date string the UI can format. */
function toIsoDate(epochSeconds: number | null): string {
  if (!epochSeconds || epochSeconds <= 0) return "";
  return new Date(epochSeconds * 1000).toISOString();
}

/**
 * Map one Taddy search hit to a Candidate. On this path `showId` is the Taddy
 * series uuid (an opaque display-provenance field, ADR 0006 Consequences); the
 * episode's own image wins, falling back to the series image.
 */
function hitToCandidate(hit: TaddySearchEpisodeHit): Candidate {
  return {
    episodeId: hit.uuid,
    showId: hit.podcastSeries?.uuid ?? "",
    showName: hit.podcastSeries?.name ?? "Unknown show",
    episodeTitle: hit.name ?? "Untitled episode",
    publishedAt: toIsoDate(hit.datePublished),
    // null means "unknown" (ADR 0005), kept distinct from a real zero so the
    // timestamp bounds check only runs when duration is truly known.
    durationSeconds: hit.duration ?? null,
    coverImageUrl: hit.imageUrl ?? hit.podcastSeries?.imageUrl ?? null,
    audioUrl: hit.audioUrl ?? null,
    description: hit.description,
  };
}

export async function fetchCandidates(
  query: string,
): Promise<readonly Candidate[]> {
  // Curated (primary backbone) and discovery (breadth widener) run in parallel;
  // both are self-contained and never throw, so neither can dead-end the query.
  const [curated, discovered] = await Promise.all([
    fetchCuratedCandidates(),
    discoverCandidates(query),
  ]);

  // Curated first so it takes the cap's slots; discovery only fills whatever
  // remains after curated and the cross-path dedup (AC-1: curated priority).
  const pool = dedupeById([...curated, ...discovered]);
  return pool.slice(0, MAX_CANDIDATES);
}

/**
 * Breadth widener (ADR 0006 amendment): expand the intent into phrases and search
 * Taddy's whole catalog per phrase, so off-curated episodes can enter the pool.
 * Best-effort and never fatal, since curated is the primary backbone now: a
 * failed expansion or a failed phrase is logged and dropped, and the worst case
 * is an empty widening set. Hits are deduped by episode uuid and interleaved so
 * the tail is not dominated by whichever phrase ran first (AC-3, AC-4).
 */
async function discoverCandidates(
  query: string,
): Promise<readonly Candidate[]> {
  let phrases: readonly string[];
  try {
    phrases = await expandQueryToPhrases(query);
  } catch (err) {
    console.warn(
      "fetch-candidates: query expansion failed, discovery skipped:",
      err instanceof Error ? err.message : err,
    );
    return [];
  }

  // One Taddy search per phrase, in parallel, each with its own timeout. A
  // single failed phrase is dropped so the rest still contribute (AC-6).
  const perPhrase = await Promise.all(
    phrases.map(async (phrase) => {
      try {
        const { episodes } = await searchEpisodes(
          phrase,
          SEARCH_RESULTS_PER_QUERY,
          TADDY_SEARCH_TIMEOUT_MS,
        );
        return episodes
          .filter((hit) => hit.uuid && hit.name)
          .map(hitToCandidate);
      } catch (err) {
        console.warn(
          `fetch-candidates: dropped search phrase "${phrase}":`,
          err instanceof Error ? err.message : err,
        );
        return [] as Candidate[];
      }
    }),
  );

  return dedupeById(interleave(perPhrase));
}

/**
 * The ADR 0003 curated path, now the primary transcript-and-timestamp backbone
 * (ADR 0006 amendment): latest CANDIDATES_PER_SHOW episodes per curated show,
 * each show its own Taddy call with its own timeout, a failed show dropped
 * (logged, not fatal). Interleaved so the cap trims evenly across shows.
 */
async function fetchCuratedCandidates(): Promise<readonly Candidate[]> {
  const perShow = await Promise.all(
    CURATED_SHOWS.map(async (show) => {
      try {
        const { seriesImageUrl, episodes } = await fetchLatestEpisodes(
          show.taddyUuid,
          CANDIDATES_PER_SHOW,
          TADDY_FETCH_TIMEOUT_MS,
        );
        return episodes
          .filter((ep) => ep.uuid && ep.name)
          .map<Candidate>((ep) => ({
            episodeId: ep.uuid,
            showId: show.id,
            showName: show.displayName,
            episodeTitle: ep.name ?? "Untitled episode",
            publishedAt: toIsoDate(ep.datePublished),
            durationSeconds: ep.duration ?? null,
            coverImageUrl: ep.imageUrl ?? seriesImageUrl,
            audioUrl: ep.audioUrl ?? null,
            description: ep.description,
          }));
      } catch (err) {
        console.warn(
          `fetch-candidates: dropped show ${show.id}:`,
          err instanceof Error ? err.message : err,
        );
        return [] as Candidate[];
      }
    }),
  );
  return interleave(perShow);
}

/** Round-robin flatten so the MAX_CANDIDATES cap trims evenly across groups. */
function interleave(groups: readonly (readonly Candidate[])[]): Candidate[] {
  const out: Candidate[] = [];
  const maxLen = groups.reduce((m, g) => Math.max(m, g.length), 0);
  for (let i = 0; i < maxLen; i++) {
    for (const group of groups) {
      if (i < group.length) out.push(group[i]);
    }
  }
  return out;
}

/** Dedupe candidates by episode id, preserving first-seen order (AC-4). */
function dedupeById(candidates: readonly Candidate[]): Candidate[] {
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const candidate of candidates) {
    if (seen.has(candidate.episodeId)) continue;
    seen.add(candidate.episodeId);
    out.push(candidate);
  }
  return out;
}
