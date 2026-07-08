/**
 * Recommendation pipeline (ADR 0003, Feature 4).
 *
 * Runs one query through the five stages end to end (fetch, transcript, embed,
 * retrieve, rank), yielding the streamed event protocol in lib/pipeline/types.
 * Each slow pre-LLM stage emits progress started/done; the rank stage emits one
 * result per validated recommendation as it streams.
 *
 * Terminal-event contract (AC-5): the generator yields exactly one terminal
 * event. A whole-stage vendor failure (Voyage or Claude) or an empty set after
 * fetch/transcript ends the stream with `error`. The rank stage is special:
 * a failure before any recommendation streams ends with `error`, but a failure
 * after one or more have streamed still ends with `done`, because each streamed
 * recommendation was validated against the shortlist before it was emitted.
 */

import { embedChunksAndQuery } from "@/lib/pipeline/stages/embed";
import { fetchCandidates } from "@/lib/pipeline/stages/fetch-candidates";
import { fetchTranscripts } from "@/lib/pipeline/stages/fetch-transcripts";
import { rankShortlist } from "@/lib/pipeline/stages/rank";
import { retrieveShortlist } from "@/lib/pipeline/stages/retrieve";
import type {
  Candidate,
  PipelineEvent,
  PipelineInput,
  PipelineStage,
} from "@/lib/pipeline/types";

function progress(
  stage: PipelineStage,
  status: "started" | "done",
  detail?: string,
): PipelineEvent {
  return { type: "progress", stage, status, detail };
}

function messageOf(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export async function* runPipeline(
  input: PipelineInput,
): AsyncGenerator<PipelineEvent> {
  const query = input.query.trim();
  if (query === "") {
    yield { type: "error", message: "Query must not be empty." };
    return;
  }

  try {
    // Stage 1: curated latest-N as the primary transcript-grounded backbone,
    // with intent-driven Taddy search merged on top for breadth (ADR 0006
    // amendment). Only an empty combined pool dead-ends the query.
    yield progress("fetch-candidates", "started");
    const candidates = await fetchCandidates(query);
    yield progress(
      "fetch-candidates",
      "done",
      `${candidates.length} candidates`,
    );
    if (candidates.length === 0) {
      yield {
        type: "error",
        message: "No candidate episodes matched this query.",
      };
      return;
    }
    const candidateById: ReadonlyMap<string, Candidate> = new Map(
      candidates.map((c) => [c.episodeId, c]),
    );

    // Stage 2: a transcript (or description fallback) per surviving candidate.
    yield progress("transcript", "started");
    const transcripts = await fetchTranscripts(candidates);
    yield progress("transcript", "done", `${transcripts.length} with text`);
    if (transcripts.length === 0) {
      yield {
        type: "error",
        message:
          "No transcripts or descriptions were available for any candidate.",
      };
      return;
    }

    // Stage 3: chunk and embed everything in one batched Voyage call.
    yield progress("embed", "started");
    const { embedded, queryVector } = await embedChunksAndQuery(
      transcripts,
      query,
    );
    yield progress("embed", "done", `${embedded.length} passages`);
    if (embedded.length === 0 || queryVector.length === 0) {
      yield {
        type: "error",
        message: "Embedding produced no passages to search.",
      };
      return;
    }

    // Stage 4: brute-force cosine retrieval to a shortlist (in-memory).
    yield progress("retrieve", "started");
    const shortlist = retrieveShortlist(embedded, queryVector, candidateById);
    yield progress("retrieve", "done", `${shortlist.length} episodes`);
    if (shortlist.length === 0) {
      yield {
        type: "error",
        message: "Retrieval produced an empty shortlist.",
      };
      return;
    }

    // Stage 5: one streamed Claude ranking call; emit each validated pick.
    yield progress("rank", "started");
    let count = 0;
    try {
      for await (const recommendation of rankShortlist(
        shortlist,
        query,
        candidateById,
      )) {
        count++;
        yield { type: "result", recommendation };
      }
    } catch (err) {
      if (count === 0) {
        // Failed before any valid recommendation streamed: whole-query error.
        yield {
          type: "error",
          message: messageOf(err, "The ranking step failed."),
        };
        return;
      }
      // Failed after one or more validated recommendations streamed: those are
      // real, so fall through to a clean finish (AC-5).
    }
    yield progress("rank", "done", `${count} recommendations`);

    if (count === 0) {
      yield {
        type: "error",
        message: "The ranking step returned no valid recommendations.",
      };
      return;
    }

    yield { type: "done" };
  } catch (err) {
    // A whole-stage vendor failure (Voyage embed, or an unexpected throw).
    yield {
      type: "error",
      message: messageOf(err, "The recommendation pipeline failed."),
    };
  }
}
