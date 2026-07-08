/**
 * Stage 2: get embeddable text per candidate (ADR 0003; ADR 0006 amendment
 * retired ADR 0004's on-demand warm-up).
 *
 * Bounded-parallel (TRANSCRIPT_FETCH_CONCURRENCY) so up to 20 Taddy calls do not
 * run sequentially, each with its own timeout. Per-candidate degrade rules:
 *   - fetch fails or times out              -> drop the candidate (never fails the query)
 *   - COMPLETED with real text              -> use the transcript (and its segments)
 *   - PROCESSING / FAILED / NOT_TRANSCRIBING -> fall back to the episode description
 *   - no usable text at all                 -> drop the candidate
 * A single drop only shrinks the pool for this run (AC-3, AC-5).
 *
 * No on-demand transcription is fired for any episode (ADR 0006 amendment, AC-9):
 * at Pro's 100 transcripts a month, warming is not a viable way to grow coverage,
 * so the stage only ever reads the status and degrades. The status read stays so
 * curated episodes (already COMPLETED) still get their real transcript text.
 */

import {
  TADDY_TRANSCRIPT_TIMEOUT_MS,
  TRANSCRIPT_FETCH_CONCURRENCY,
} from "@/lib/config/pipeline";
import type { Candidate, CandidateTranscript } from "@/lib/pipeline/types";
import { boundedMap } from "@/lib/pipeline/util";
import { fetchEpisodeTranscript } from "@/lib/vendors/taddy";

export async function fetchTranscripts(
  candidates: readonly Candidate[],
): Promise<readonly CandidateTranscript[]> {
  const results = await boundedMap(
    candidates,
    TRANSCRIPT_FETCH_CONCURRENCY,
    async (candidate): Promise<CandidateTranscript | null> => {
      let result: Awaited<ReturnType<typeof fetchEpisodeTranscript>>;
      try {
        result = await fetchEpisodeTranscript(
          candidate.episodeId,
          TADDY_TRANSCRIPT_TIMEOUT_MS,
        );
      } catch (err) {
        // Fetch failure or timeout: drop the candidate (AC-5, unchanged).
        console.warn(
          `transcript: dropped ${candidate.episodeId}:`,
          err instanceof Error ? err.message : err,
        );
        return null;
      }

      // Ready transcript: embed and retrieve over the real text (AC-1).
      if (result.status === "COMPLETED" && result.text.length > 0) {
        return {
          candidate,
          text: result.text,
          source: "transcript",
          segments: result.segments.length > 0 ? result.segments : null,
        };
      }

      // Any non-COMPLETED status (PROCESSING, FAILED, NOT_TRANSCRIBING, or a
      // COMPLETED-but-empty transcript): fall back to the description for this
      // run. No warm-up is fired (ADR 0006 amendment, AC-9).
      const description = candidate.description?.trim();
      if (description && description.length > 0) {
        return {
          candidate,
          text: description,
          source: "description",
          segments: null,
        };
      }

      // Nothing embeddable: drop it.
      return null;
    },
  );

  return results.filter((r): r is CandidateTranscript => r !== null);
}
