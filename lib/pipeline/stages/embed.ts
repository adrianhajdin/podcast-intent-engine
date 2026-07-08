/**
 * Stage 3: naive fixed-size chunking plus one batched Voyage embed (ADR 0003).
 *
 * Every surviving candidate's text is split into fixed-size overlapping chunks
 * (capped per episode), then the query and every chunk are embedded in a single
 * Voyage call. Voyage is a whole-stage vendor with no per-item degrade, so its
 * failure or timeout fails the whole query (AC-5); the orchestrator turns a
 * thrown error here into the terminal error event.
 */

import {
  CHARS_PER_TOKEN_ESTIMATE,
  CHUNK_OVERLAP_TOKENS,
  CHUNK_SIZE_TOKENS,
  MAX_CHUNKS_PER_EPISODE,
  VOYAGE_EMBED_TIMEOUT_MS,
} from "@/lib/config/pipeline";
import type {
  CandidateTranscript,
  EmbeddedChunk,
  TranscriptChunk,
} from "@/lib/pipeline/types";
import { embedTexts } from "@/lib/vendors/voyage";

const CHUNK_SIZE_CHARS = CHUNK_SIZE_TOKENS * CHARS_PER_TOKEN_ESTIMATE;
const CHUNK_OVERLAP_CHARS = CHUNK_OVERLAP_TOKENS * CHARS_PER_TOKEN_ESTIMATE;
const CHUNK_STEP_CHARS = CHUNK_SIZE_CHARS - CHUNK_OVERLAP_CHARS;

const normalizeWhitespace = (text: string): string =>
  text.replace(/\s+/g, " ").trim();

/**
 * Where each segment begins in the normalized string, plus its start timecode
 * (ADR 0005). Ascending by offset so the covering segment for a position is the
 * last mark whose offset is at or before it.
 */
interface SegmentMark {
  readonly offset: number;
  readonly startTimecode: number | null;
}

/**
 * Rebuild the same normalized string chunking works over, but from the timecoded
 * segments, tracking where each segment starts in that normalized space (ADR
 * 0005). The join lives upstream in taddy.ts and `chunkText` normalizes
 * whitespace, so raw char offsets into the joined text do not line up; the map
 * has to be re-derived here. Returns the rebuilt string plus the segment marks.
 * When there are no segments (description fallback, or a transcript with none),
 * returns no marks and the plainly normalized text so every chunk gets a null
 * timecode.
 */
function normalizeWithMarks(transcript: CandidateTranscript): {
  clean: string;
  marks: readonly SegmentMark[];
} {
  const segments = transcript.segments;
  if (!segments || segments.length === 0) {
    return { clean: normalizeWhitespace(transcript.text), marks: [] };
  }
  let clean = "";
  const marks: SegmentMark[] = [];
  for (const segment of segments) {
    const norm = normalizeWhitespace(segment.text);
    if (norm.length === 0) continue;
    if (clean.length > 0) clean += " ";
    marks.push({ offset: clean.length, startTimecode: segment.startTimecode });
    clean += norm;
  }
  return { clean, marks };
}

/** Start timecode of the segment covering `position`, or null if none maps. */
function timecodeAt(
  marks: readonly SegmentMark[],
  position: number,
): number | null {
  let covering: number | null = null;
  for (const mark of marks) {
    if (mark.offset > position) break;
    covering = mark.startTimecode;
  }
  return covering;
}

/** Split one episode's text into overlapping fixed-size chunks, capped. */
function chunkText(transcript: CandidateTranscript): TranscriptChunk[] {
  const episodeId = transcript.candidate.episodeId;
  const chunks: TranscriptChunk[] = [];
  const { clean, marks } = normalizeWithMarks(transcript);
  for (
    let start = 0;
    start < clean.length && chunks.length < MAX_CHUNKS_PER_EPISODE;
    start += CHUNK_STEP_CHARS
  ) {
    const slice = clean.slice(start, start + CHUNK_SIZE_CHARS).trim();
    if (slice.length > 0) {
      chunks.push({
        episodeId,
        chunkIndex: chunks.length,
        text: slice,
        // The covering segment for the chunk's first char (ADR 0005); the chunk
        // window steps by whole chars, so `start` indexes the same normalized
        // string the marks were built over.
        startTimecode: timecodeAt(marks, start),
      });
    }
    if (start + CHUNK_SIZE_CHARS >= clean.length) break;
  }
  return chunks;
}

export interface EmbedResult {
  readonly embedded: readonly EmbeddedChunk[];
  readonly queryVector: readonly number[];
}

export async function embedChunksAndQuery(
  transcripts: readonly CandidateTranscript[],
  query: string,
): Promise<EmbedResult> {
  const chunks = transcripts.flatMap((t) => chunkText(t));
  if (chunks.length === 0) {
    return { embedded: [], queryVector: [] };
  }

  // One batched call: the query is input[0], chunks follow in order (AC-3).
  const inputs = [query, ...chunks.map((c) => c.text)];
  const vectors = await embedTexts(inputs, VOYAGE_EMBED_TIMEOUT_MS);

  const queryVector = vectors[0];
  const embedded = chunks.map<EmbeddedChunk>((chunk, i) => ({
    ...chunk,
    vector: vectors[i + 1],
  }));
  return { embedded, queryVector };
}
