/**
 * Curated show registry (ADR 0003, AC-2). The only "data" the stateless MVP
 * carries: a small readonly const of 2 to 3 business or professional shows that
 * candidates are pulled from via Taddy.
 *
 * Each `taddyUuid` is verified live against the Taddy API as Build task 1 (see
 * scripts/verify-shows.ts). A show with no usable transcript coverage is
 * replaced before anything downstream is trusted; transcript-less episodes fall
 * back to their description at request time, but a whole show that Taddy cannot
 * resolve does not belong here.
 */

export interface CuratedShow {
  /** Stable internal id (kebab-case), independent of the Taddy identifier. */
  readonly id: string;
  /** Taddy podcast series uuid, verified live in Build task 1. */
  readonly taddyUuid: string;
  /** Human-readable show name shown in results. */
  readonly displayName: string;
}

export const CURATED_SHOWS: readonly CuratedShow[] = [
  {
    id: "lennys-podcast",
    taddyUuid: "b65486a6-7cff-4966-bbea-2bc239e90aa4",
    displayName: "Lenny's Podcast",
  },
  {
    id: "my-first-million",
    taddyUuid: "96f5502f-d49a-4541-b11f-ac937ea8a0a4",
    displayName: "My First Million",
  },
  {
    id: "acquired",
    taddyUuid: "5337c76a-b031-4bc9-aa9f-a23d014413e6",
    displayName: "Acquired",
  },
] as const;
