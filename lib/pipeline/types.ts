/**
 * Shared types for the recommendation pipeline and its streamed event protocol.
 *
 * ADR 0001 notes an honest streaming limit: only the final LLM ranking stage
 * emits tokens for free. The slow pre-LLM stages (fetch, transcript, embed,
 * retrieve) produce nothing streamable on their own, so the pipeline hand-rolls
 * explicit progress events over the stream to show the user something is
 * happening. `PipelineEvent` is that protocol.
 */

/** The ordered stages of one query, in the order they run (ADR 0001). */
export type PipelineStage =
  | "fetch-candidates" // pull candidate episodes from curated shows (Taddy)
  | "transcript" // get a transcript or summary per candidate
  | "embed" // embed passages and the query (Voyage)
  | "retrieve" // in-memory cosine similarity, closest passages to intent
  | "rank"; // one LLM call ranks the top few and writes the reasons (Claude)

/** One recommended episode with the reason it fits the stated intent. */
export interface Recommendation {
  /** Stable id of the episode (from the podcast data provider). */
  episodeId: string;
  /** Show the episode belongs to. */
  showName: string;
  /** Episode title. */
  episodeTitle: string;
  /** The per-episode "why this fits you", grounded in the user's stated intent. */
  reason: string;
  /**
   * Display metadata carried through from the candidate (not produced by the
   * ranking model). ADR 0003 maps the Claude schema onto Recommendation after
   * the call and enriches it with these, so the presentation-layer ResultCard
   * (ADR 0002) renders without changing its contract.
   */
  publishedAt: string; // ISO date from the podcast provider
  durationSeconds: number; // episode length; the UI formats to minutes
  coverImageUrl: string | null; // show/episode art, null falls back to placeholder
  /**
   * The moment fields (ADR 0005). All optional and additive: a recommendation
   * with no timecoded grounding still validates and still renders, so ADR 0003's
   * 3-to-5 guarantee is untouched.
   *
   * `timestampSeconds` is looked up from the grounding passage's own
   * `startTimecode`, never a value the ranking model supplies; `moment` is a
   * short verbatim quote validated to be contained in that passage; `audioUrl`
   * is threaded from the Candidate. The deep link renders only when both a
   * timestamp and an audioUrl are present.
   */
  timestampSeconds?: number;
  moment?: string;
  audioUrl?: string;
}

/**
 * Ephemeral per-request shapes, in the order the stages produce them (ADR 0003).
 * None of this is persisted; each lives only for the life of one query.
 */

/** A candidate episode pulled from a curated show before transcript/embed. */
export interface Candidate {
  readonly episodeId: string;
  readonly showId: string;
  readonly showName: string;
  readonly episodeTitle: string;
  readonly publishedAt: string;
  /**
   * Episode length in seconds, or null when Taddy omits it (ADR 0005). Null
   * means "unknown", kept distinct from a real zero so the timestamp bounds
   * check (AC-6) only runs when the duration is genuinely known.
   */
  readonly durationSeconds: number | null;
  readonly coverImageUrl: string | null;
  /** Episode audio URL from Taddy (ADR 0005); null when Taddy omits it. Threads to the deep link. */
  readonly audioUrl: string | null;
  /** Episode description; the embed-text fallback when no transcript exists. */
  readonly description: string | null;
}

/**
 * One timecoded segment of a Taddy transcript (ADR 0004). Timecodes are whole
 * seconds; Taddy returns them as integers and may omit either bound, hence null.
 */
export interface TranscriptSegment {
  readonly text: string;
  readonly startTimecode: number | null;
  readonly endTimecode: number | null;
}

/**
 * A candidate that survived the transcript stage, with the text that will be
 * chunked and embedded. `source` records whether it is a real transcript or the
 * description fallback (ADR 0003), so a weaker signal can be traced later.
 */
export interface CandidateTranscript {
  readonly candidate: Candidate;
  readonly text: string;
  readonly source: "transcript" | "description";
  /**
   * Segment-level timecodes, captured now as a cheap forward-hook for Slice 4
   * (Match reasoning & timestamps; ADR 0004). Present only when `source` is
   * "transcript" and Taddy returned timecoded items; null otherwise. Chunking
   * stays naive (ADR 0003); nothing maps a chunk back to a timecode yet.
   */
  readonly segments: readonly TranscriptSegment[] | null;
}

/** One naive fixed-size chunk of a candidate's transcript (or description). */
export interface TranscriptChunk {
  readonly episodeId: string;
  readonly chunkIndex: number;
  readonly text: string;
  /**
   * Start timecode (whole seconds) of the transcript segment covering this
   * chunk's first character (ADR 0005), or null when the candidate is
   * description-sourced or its covering segment carries no timecode. Flows
   * through EmbeddedChunk and RetrievedPassage unchanged; the rank stage looks
   * the emitted timestamp up from here, never trusting a model-supplied number.
   */
  readonly startTimecode: number | null;
}

/** A transcript chunk with its Voyage embedding, L2-normalized at retrieval. */
export interface EmbeddedChunk extends TranscriptChunk {
  readonly vector: readonly number[];
}

/** A retrieved passage with its cosine similarity to the query. */
export interface RetrievedPassage {
  readonly chunk: EmbeddedChunk;
  readonly score: number;
}

/** One shortlisted episode with its best passages, handed to the ranking call. */
export interface ShortlistedEpisode {
  readonly episodeId: string;
  readonly showName: string;
  readonly episodeTitle: string;
  readonly bestScore: number;
  readonly passages: readonly RetrievedPassage[];
}

/**
 * A single event on the streamed response. Progress events narrate the slow
 * pre-LLM stages; result events carry finished recommendations as they land;
 * error ends the stream with a reason; done marks a clean finish.
 */
export type PipelineEvent =
  | {
      type: "progress";
      stage: PipelineStage;
      status: "started" | "done" | "skipped";
      detail?: string;
    }
  | { type: "result"; recommendation: Recommendation }
  | { type: "error"; message: string }
  | { type: "done" };

/** The single free-text intent a user submits (taste plus current context). */
export interface PipelineInput {
  /** The raw free-text query describing taste and current life or business context. */
  query: string;
}
