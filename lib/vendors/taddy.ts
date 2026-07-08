/**
 * Taddy GraphQL client for podcast metadata and transcripts (ADR 0003).
 *
 * Taddy is a single POST endpoint; every query goes to https://api.taddy.org
 * with the user id and api key as headers. Keys are read via getServerEnv() at
 * call time (never at module load), so a fresh clone still builds without a
 * .env. Each call is bounded by an AbortSignal so a slow Taddy tears its own
 * socket down rather than hanging the request.
 */

import { getServerEnv } from "@/lib/config/env";
import type { TranscriptSegment } from "@/lib/pipeline/types";
import { timeoutSignal } from "@/lib/pipeline/util";

const TADDY_ENDPOINT = "https://api.taddy.org";

interface TaddyEpisode {
  readonly uuid: string;
  readonly name: string | null;
  readonly description: string | null;
  readonly datePublished: number | null; // Unix epoch seconds
  readonly duration: number | null; // seconds
  readonly imageUrl: string | null;
  readonly audioUrl: string | null; // episode audio; threads to the ADR 0005 deep link
}

interface TaddySeries {
  readonly uuid: string;
  readonly name: string | null;
  readonly imageUrl: string | null;
  readonly episodes: readonly TaddyEpisode[] | null;
}

/**
 * Low-level GraphQL POST. Throws on a network/timeout failure or a GraphQL
 * `errors` payload so a stage can decide whether that failure is per-candidate
 * (drop it) or whole-stage (fail the query). `signal` bounds the socket.
 */
async function taddyQuery<T>(
  query: string,
  variables: Record<string, unknown>,
  timeoutMs: number,
): Promise<T> {
  const env = getServerEnv();
  const response = await fetch(TADDY_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-USER-ID": env.taddyUserId,
      "X-API-KEY": env.taddyApiKey,
    },
    body: JSON.stringify({ query, variables }),
    signal: timeoutSignal(timeoutMs),
  });
  // Parse the body even on a non-2xx status: Taddy returns GraphQL errors (for
  // example a paid-tier transcript restriction) with a 400, and the real message
  // lives in `errors`, not the status. Surfacing it lets callers distinguish a
  // deterministic "not available" from a transient failure.
  let body: {
    data?: T;
    errors?: readonly { message: string; code?: string }[];
  } | null = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (body?.errors && body.errors.length > 0) {
    // Include the error code (e.g. INVALID_QUERY_OR_SYNTAX) so a caller can tell
    // a deterministic access denial apart from a malformed-query bug; without it,
    // a query error that merely mentions the word "transcript" reads as a plan
    // restriction and gets silently swallowed.
    const { message, code } = body.errors[0];
    throw new Error(
      `Taddy GraphQL error: ${message}${code ? ` [${code}]` : ""}`,
    );
  }
  if (!response.ok) {
    throw new Error(`Taddy request failed: ${response.status}`);
  }
  if (!body?.data) {
    throw new Error("Taddy returned no data.");
  }
  return body.data;
}

/**
 * Resolve a show by name to its uuid (Build task 1 verification helper). Returns
 * the most popular match Taddy has, or null when nothing matches.
 */
export async function findSeriesByName(
  name: string,
  timeoutMs: number,
): Promise<{ uuid: string; name: string | null } | null> {
  const data = await taddyQuery<{ getPodcastSeries: TaddySeries | null }>(
    `query FindSeries($name: String!) {
      getPodcastSeries(name: $name) { uuid name }
    }`,
    { name },
    timeoutMs,
  );
  const series = data.getPodcastSeries;
  return series ? { uuid: series.uuid, name: series.name } : null;
}

/** Latest episodes for a series uuid, capped at Taddy's per-request max of 25. */
export async function fetchLatestEpisodes(
  seriesUuid: string,
  limit: number,
  timeoutMs: number,
): Promise<{
  seriesImageUrl: string | null;
  episodes: readonly TaddyEpisode[];
}> {
  const perPage = Math.min(Math.max(1, limit), 25);
  const data = await taddyQuery<{ getPodcastSeries: TaddySeries | null }>(
    `query LatestEpisodes($uuid: ID!, $limit: Int!) {
      getPodcastSeries(uuid: $uuid) {
        uuid
        imageUrl
        episodes(sortOrder: LATEST, page: 1, limitPerPage: $limit) {
          uuid
          name
          description
          datePublished
          duration
          imageUrl
          audioUrl
        }
      }
    }`,
    { uuid: seriesUuid, limit: perPage },
    timeoutMs,
  );
  const series = data.getPodcastSeries;
  if (!series) {
    throw new Error(`Taddy has no series for uuid ${seriesUuid}.`);
  }
  return {
    seriesImageUrl: series.imageUrl,
    episodes: series.episodes ?? [],
  };
}

/**
 * One episode hit from Taddy's full-catalog `search` (ADR 0006). Carries its own
 * display metadata (audio, image, duration) plus its series provenance
 * (`podcastSeries`), so a discovered candidate keeps everything the curated path
 * supplies without a second lookup. Any field Taddy omits comes back null.
 */
export interface TaddySearchEpisodeHit {
  readonly uuid: string;
  readonly name: string | null;
  readonly description: string | null;
  readonly datePublished: number | null; // Unix epoch seconds
  readonly duration: number | null; // seconds
  readonly imageUrl: string | null;
  readonly audioUrl: string | null;
  readonly podcastSeries: {
    readonly uuid: string;
    readonly name: string | null;
    readonly imageUrl: string | null;
  } | null;
}

/**
 * Full-catalog episode search by topical phrase (ADR 0006 amendment, AC-3). The
 * original ADR passed `filterForHasTranscript: true`, betting it kept discovery
 * inside content-matchable episodes; a live diagnosis found that filter leaky
 * (roughly 90% of its hits have no readable transcript on our Pro tier), so it
 * bought nothing and is dropped. Discovery now returns hits regardless of
 * transcript state; a hit with no readable transcript degrades to its description
 * downstream. Sorted by POPULARITY (biases toward well-known shows, since this is
 * the un-curated path) and matched by MOST_TERMS (recall over exactness, since
 * the phrases are LLM-paraphrased, not verbatim user search terms). The enum
 * arguments are ADR-fixed, so they are inlined in the query; only the phrase and
 * page size are variables. Bounded by its own timeout so one slow phrase can be
 * dropped by the caller without stalling the query.
 */
export async function searchEpisodes(
  phrase: string,
  limitPerPage: number,
  timeoutMs: number,
): Promise<{ episodes: readonly TaddySearchEpisodeHit[] }> {
  const perPage = Math.min(Math.max(1, limitPerPage), 25);
  const data = await taddyQuery<{
    search: { podcastEpisodes: readonly TaddySearchEpisodeHit[] | null } | null;
  }>(
    `query SearchEpisodes($term: String!, $limit: Int!) {
      search(
        term: $term
        filterForTypes: [PODCASTEPISODE]
        sortBy: POPULARITY
        matchBy: MOST_TERMS
        page: 1
        limitPerPage: $limit
      ) {
        searchId
        podcastEpisodes {
          uuid
          name
          description
          datePublished
          duration
          imageUrl
          audioUrl
          podcastSeries {
            uuid
            name
            imageUrl
          }
        }
      }
    }`,
    { term: phrase, limit: perPage },
    timeoutMs,
  );
  return { episodes: data.search?.podcastEpisodes ?? [] };
}

/**
 * Taddy's per-episode transcription lifecycle (`taddyTranscribeStatus`). A cold
 * episode is NOT_TRANSCRIBING; a warm-up request moves it to PROCESSING, then
 * COMPLETED once Taddy finishes, or FAILED if Taddy could not transcribe it.
 */
type TaddyTranscribeStatus =
  | "COMPLETED"
  | "PROCESSING"
  | "NOT_TRANSCRIBING"
  | "FAILED";

/**
 * Three-state result of reading one episode's transcript (ADR 0004). Only
 * COMPLETED carries text; the caller falls back to the description for every
 * other state and, for NOT_TRANSCRIBING only, fires a warm-up request. `text`
 * may still be empty on COMPLETED (Taddy reports done but returns nothing usable),
 * so the caller checks it before treating the transcript as embeddable.
 */
export type EpisodeTranscriptResult =
  | {
      readonly status: "COMPLETED";
      readonly text: string;
      readonly segments: readonly TranscriptSegment[];
    }
  | { readonly status: "PROCESSING" | "NOT_TRANSCRIBING" | "FAILED" };

interface TaddyTranscriptItem {
  readonly id: string;
  readonly text: string | null;
  readonly speaker: string | null;
  readonly startTimecode: number | null; // milliseconds (see msToSeconds)
  readonly endTimecode: number | null; // milliseconds (see msToSeconds)
}

/**
 * Taddy returns segment timecodes in milliseconds, but `TranscriptSegment` (and
 * everything downstream: the ADR 0005 bounds check against `durationSeconds`,
 * the human-readable label, the `#t=<seconds>` audio fragment) is in whole
 * seconds. Normalize here at the vendor boundary so the rest of the pipeline
 * only ever sees seconds. Verified live: last segment endTimecode 4,195,800 ms
 * against a 4196 s episode duration. Null stays null (Taddy omitted the bound).
 */
function msToSeconds(ms: number | null): number | null {
  if (ms === null || !Number.isFinite(ms)) return null;
  return Math.round(ms / 1000);
}

/**
 * Read one episode's transcript state (ADR 0004). Returns Taddy's current
 * `taddyTranscribeStatus` and, when COMPLETED, the joined text plus timecoded
 * segments. Reads with `useOnDemandCreditsIfNeeded: false`: this is a status
 * read on the live query's hot path and must never trigger (and block on) a
 * blocking on-demand transcription. No on-demand transcription is fired anywhere
 * now (ADR 0006 amendment retired the warm-up path). Throws only on a transient
 * fetch failure (network, timeout) so the caller drops that one candidate; a
 * deterministic access error (free tier, no Pro) is reported as FAILED so the
 * caller falls back to the description.
 */
export async function fetchEpisodeTranscript(
  episodeUuid: string,
  timeoutMs: number,
): Promise<EpisodeTranscriptResult> {
  let data: {
    getPodcastEpisode: {
      taddyTranscribeStatus: TaddyTranscribeStatus | null;
      transcript: readonly string[] | null;
      transcriptWithSpeakersAndTimecodes: readonly TaddyTranscriptItem[] | null;
    } | null;
  };
  try {
    data = await taddyQuery(
      `query Transcript($uuid: ID!) {
        getPodcastEpisode(uuid: $uuid) {
          uuid
          taddyTranscribeStatus
          transcript
          transcriptWithSpeakersAndTimecodes(style: PARAGRAPH, useOnDemandCreditsIfNeeded: false) {
            id
            text
            speaker
            startTimecode
            endTimecode
          }
        }
      }`,
      { uuid: episodeUuid },
      timeoutMs,
    );
  } catch (err) {
    // Transcript access is a paid Taddy tier; on a free plan the field itself
    // errors. That is a deterministic "not available for this account", not a
    // transient failure, so report FAILED: the caller falls back to the
    // description and, because only NOT_TRANSCRIBING fires a warm-up, never
    // requests transcription on the free tier (the code path stays inert until
    // the account moves to Pro). Any other error (network, timeout) propagates
    // so the caller drops the candidate.
    if (isTranscriptUnavailable(err)) return { status: "FAILED" };
    throw err;
  }

  const episode = data.getPodcastEpisode;
  const status = episode?.taddyTranscribeStatus ?? "NOT_TRANSCRIBING";
  if (status !== "COMPLETED") {
    return { status };
  }

  const items = episode?.transcriptWithSpeakersAndTimecodes ?? [];
  const segments: TranscriptSegment[] = items
    .map((item) => ({
      text: (item.text ?? "").trim(),
      startTimecode: msToSeconds(item.startTimecode),
      endTimecode: msToSeconds(item.endTimecode),
    }))
    .filter((segment) => segment.text.length > 0);

  // Prefer the timecoded items' text; fall back to the plain `transcript`
  // paragraphs when Taddy has a transcript but no timecodes (e.g. some
  // publisher-provided transcripts).
  const text =
    segments.length > 0
      ? segments
          .map((segment) => segment.text)
          .join("\n")
          .trim()
      : (episode?.transcript ?? []).join("\n").trim();

  return { status: "COMPLETED", text, segments };
}

/**
 * True when Taddy rejected the transcript field for plan/access reasons (free
 * tier), which the caller degrades to FAILED. A malformed-query error
 * (INVALID_QUERY_OR_SYNTAX) is explicitly NOT that: it is a bug that must
 * propagate and drop the candidate, not be masked as a plan restriction. This
 * matters because the field is literally named `transcript`, so a bare
 * "transcript" substring match would swallow almost any query error on this call.
 */
function isTranscriptUnavailable(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const message = err.message.toLowerCase();
  if (message.includes("invalid_query_or_syntax")) return false;
  return (
    message.includes("pro or business") ||
    message.includes("only available") ||
    message.includes("not allowed") ||
    message.includes("permission")
  );
}

export type { TaddyEpisode };
