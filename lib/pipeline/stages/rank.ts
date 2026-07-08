/**
 * Stage 5: one streamed Claude Sonnet 5 ranking call (ADR 0003).
 *
 * Exactly one call, schema-constrained via output_config.format, streamed so
 * cards render as they land. Each array element is
 * { rank, episodeId, showName, episodeTitle, reason } plus the optional ADR 0005
 * grounding fields { groundingPassageIndex, moment }; as each element finishes
 * streaming it is parsed, its episodeId is validated against the shortlist (a
 * hallucinated or unknown id is dropped, never emitted), enriched with the
 * candidate's display metadata, and yielded as a Recommendation (AC-4). A
 * failure before any valid recommendation streams throws so the orchestrator
 * ends with an error; a failure after one has streamed leaves the
 * already-yielded, already-validated ones intact (AC-5).
 *
 * ADR 0005 thickens this stage: effort runs `high`, and each pick may carry a
 * timestamp and a verbatim `moment` quote. Both are looked up and validated
 * against the exact passages shown to the call (never trusted from the model),
 * mirroring the episodeId check; a failure drops the field, never the pick.
 *
 * Sonnet 5 API notes (per the claude-api skill): adaptive thinking is on by
 * default (no thinking config sent), effort lives inside output_config, and
 * temperature/top_p/budget_tokens are rejected, so none are set.
 */

import Anthropic from "@anthropic-ai/sdk";
import { getServerEnv } from "@/lib/config/env";
import { REASONING_MODEL } from "@/lib/config/models";
import {
  CLAUDE_RANK_TIMEOUT_MS,
  MAX_MOMENT_QUOTE_CHARS,
  RANKING_EFFORT,
  RANKING_MAX_TOKENS,
} from "@/lib/config/pipeline";
import type {
  Candidate,
  Recommendation,
  RetrievedPassage,
  ShortlistedEpisode,
} from "@/lib/pipeline/types";

/**
 * Schema constraining the ranking call output (ADR 0003 AC-4, ADR 0005 AC-2/3).
 * `groundingPassageIndex` and `moment` are optional: a recommendation with no
 * timecoded grounding still validates, so ADR 0003's 3-to-5 guarantee holds.
 */
const RANKING_SCHEMA = {
  type: "array",
  items: {
    type: "object",
    properties: {
      rank: { type: "integer" },
      episodeId: { type: "string" },
      showName: { type: "string" },
      episodeTitle: { type: "string" },
      reason: { type: "string" },
      groundingPassageIndex: { type: "integer" },
      moment: { type: "string" },
    },
    required: ["rank", "episodeId", "showName", "episodeTitle", "reason"],
    additionalProperties: false,
  },
} as const;

const SYSTEM_PROMPT = `You are a podcast recommender. The user describes their taste and their current life or business context in one message. You are given a shortlist of candidate episodes, each with a few numbered passages drawn from its transcript.

Pick the 3 to 5 episodes that best fit the user's stated taste and context, ranked best first. Return between 3 and 5 recommendations, and only recommend episodes from the provided shortlist, using each episode's exact episodeId.

For each pick:
- Write one short paragraph ("reason") that explicitly names what the user actually said about their taste or situation and explains why THIS episode fits THAT, in their terms. Do not write a generic episode summary or generic praise; if your reason would read the same for any listener, it is wrong.
- Ground the reason in one specific passage of that episode. Set "groundingPassageIndex" to that passage's number as shown (the passages are numbered from 0 within each episode).
- Set "moment" to a short verbatim quote (about one sentence, at most ${MAX_MOMENT_QUOTE_CHARS} characters) copied exactly, word for word, from that same grounding passage. Do not paraphrase or invent; the quote must appear literally in the passage text you cited.

If an episode's passages genuinely do not support naming a specific grounding passage, you may omit "groundingPassageIndex" and "moment" for that pick, but still write a situational reason.`;

/** Render the shortlist (episodes plus their 0-based numbered passages) as prompt text. */
function renderShortlist(shortlist: readonly ShortlistedEpisode[]): string {
  return shortlist
    .map((episode) => {
      const passages = episode.passages
        .map((p, i) => `    Passage ${i}: ${p.chunk.text}`)
        .join("\n");
      return [
        `- episodeId: ${episode.episodeId}`,
        `  show: ${episode.showName}`,
        `  title: ${episode.episodeTitle}`,
        `  passages:\n${passages}`,
      ].join("\n");
    })
    .join("\n\n");
}

/** Lowercase and collapse whitespace so the moment substring check is forgiving. */
function normalizeForMatch(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Scan `buf` from `start` for complete top-level JSON objects (the array's
 * elements), respecting strings and escapes. Returns each finished object's
 * text and a cursor just past the last one; a partial trailing object leaves
 * the cursor where it was so the next delta completes it.
 */
function extractObjects(
  buf: string,
  start: number,
): { objects: string[]; nextCursor: number } {
  const objects: string[] = [];
  let depth = 0;
  let objStart = -1;
  let inStr = false;
  let esc = false;
  let cursor = start;
  for (let i = start; i < buf.length; i++) {
    const c = buf[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') {
      inStr = true;
    } else if (c === "{") {
      if (depth === 0) objStart = i;
      depth++;
    } else if (c === "}") {
      depth--;
      if (depth === 0 && objStart >= 0) {
        objects.push(buf.slice(objStart, i + 1));
        cursor = i + 1;
        objStart = -1;
      }
    }
  }
  return { objects, nextCursor: cursor };
}

/**
 * Look up a validated moment quote and timestamp for one recommendation from
 * the exact passages handed to the call (ADR 0005). Every value here is derived
 * from data, never trusted from the model: the timestamp is read from the
 * grounding passage's own `startTimecode`, and the quote is only kept if it is
 * literally contained in that passage. On any failure the field is simply
 * absent (the recommendation is never dropped, AC-5).
 */
function resolveMoment(
  item: Record<string, unknown>,
  candidate: Candidate,
  passages: readonly RetrievedPassage[] | undefined,
): { timestampSeconds?: number; moment?: string } {
  const index = item.groundingPassageIndex;
  // Mirror ADR 0003's episodeId check: an out-of-range or non-integer index is
  // rejected, no timestamp, no best-guess fallback (AC-2).
  if (
    !passages ||
    typeof index !== "number" ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= passages.length
  ) {
    return {};
  }
  const passage = passages[index];
  const result: { timestampSeconds?: number; moment?: string } = {};

  // Moment: a short verbatim quote, validated as a normalized substring of the
  // grounding passage; a quote that is not contained, or too long, is dropped so
  // no fabricated line is ever shown (AC-3).
  const rawMoment = item.moment;
  if (typeof rawMoment === "string") {
    const trimmed = rawMoment.trim();
    const needle = normalizeForMatch(trimmed);
    if (
      trimmed.length > 0 &&
      trimmed.length <= MAX_MOMENT_QUOTE_CHARS &&
      needle.length > 0 &&
      normalizeForMatch(passage.chunk.text).includes(needle)
    ) {
      result.moment = trimmed;
    }
  }

  // Timestamp: read from the passage's own timecode, never model-supplied, and
  // omitted (never substituted) when the covering segment had none (AC-2). When
  // the duration is known, the value must fall within [0, durationSeconds]
  // (AC-6); when it is null (unknown), the bounds check is skipped.
  const timecode = passage.chunk.startTimecode;
  if (timecode !== null && Number.isFinite(timecode) && timecode >= 0) {
    const withinBounds =
      candidate.durationSeconds === null ||
      timecode <= candidate.durationSeconds;
    if (withinBounds) result.timestampSeconds = timecode;
  }

  return result;
}

/** Validate one parsed element and enrich it into a Recommendation, or null. */
function toRecommendation(
  objText: string,
  candidateById: ReadonlyMap<string, Candidate>,
  passagesByEpisode: ReadonlyMap<string, readonly RetrievedPassage[]>,
): Recommendation | null {
  let raw: unknown;
  try {
    raw = JSON.parse(objText);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const item = raw as Record<string, unknown>;
  const episodeId = item.episodeId;
  const reason = item.reason;
  if (typeof episodeId !== "string" || typeof reason !== "string") return null;

  // The episodeId must belong to the shortlist handed to the call (AC-4).
  const candidate = candidateById.get(episodeId);
  if (!candidate) return null;

  const { timestampSeconds, moment } = resolveMoment(
    item,
    candidate,
    passagesByEpisode.get(episodeId),
  );

  return {
    episodeId,
    showName: candidate.showName,
    episodeTitle: candidate.episodeTitle,
    reason,
    publishedAt: candidate.publishedAt,
    // Recommendation's display duration is a plain number; unknown renders as 0
    // (unchanged from the pre-ADR-0005 default), while the null on Candidate is
    // what drives the AC-6 bounds check above.
    durationSeconds: candidate.durationSeconds ?? 0,
    coverImageUrl: candidate.coverImageUrl,
    ...(timestampSeconds !== undefined ? { timestampSeconds } : {}),
    ...(moment !== undefined ? { moment } : {}),
    // Thread the audio URL through whenever Taddy served one; the card decides
    // whether to render a link (only when a timestamp is also present, AC-6).
    ...(candidate.audioUrl !== null ? { audioUrl: candidate.audioUrl } : {}),
  };
}

export async function* rankShortlist(
  shortlist: readonly ShortlistedEpisode[],
  query: string,
  candidateById: ReadonlyMap<string, Candidate>,
): AsyncGenerator<Recommendation> {
  const env = getServerEnv();
  const client = new Anthropic({ apiKey: env.anthropicApiKey });

  // The exact passages shown to the call, keyed by episode, so a returned
  // (episodeId, groundingPassageIndex) locates a passage with no new plumbing
  // through retrieval (ADR 0005): the render-order index is the identity.
  const passagesByEpisode: ReadonlyMap<string, readonly RetrievedPassage[]> =
    new Map(shortlist.map((episode) => [episode.episodeId, episode.passages]));

  const userContent = `The user said:\n"""${query}"""\n\nShortlist of candidate episodes:\n\n${renderShortlist(shortlist)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLAUDE_RANK_TIMEOUT_MS);

  try {
    const stream = client.messages.stream(
      {
        model: REASONING_MODEL,
        max_tokens: RANKING_MAX_TOKENS,
        output_config: {
          effort: RANKING_EFFORT,
          format: { type: "json_schema", schema: RANKING_SCHEMA },
        },
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: userContent }],
      },
      { signal: controller.signal },
    );

    let buffer = "";
    let cursor = 0;
    const emitted = new Set<string>();
    for await (const event of stream) {
      if (
        event.type === "content_block_delta" &&
        event.delta.type === "text_delta"
      ) {
        buffer += event.delta.text;
        const { objects, nextCursor } = extractObjects(buffer, cursor);
        cursor = nextCursor;
        for (const objText of objects) {
          const rec = toRecommendation(
            objText,
            candidateById,
            passagesByEpisode,
          );
          if (rec && !emitted.has(rec.episodeId)) {
            emitted.add(rec.episodeId);
            yield rec;
          }
        }
      }
    }
  } finally {
    clearTimeout(timer);
  }
}
