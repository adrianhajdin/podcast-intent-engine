import Image from "next/image";

/**
 * ResultCard (ADR 0002): the carrier component for a single matched episode.
 * Server Component by default. Renders the "why this fits you" reasoning as the
 * hero content at the defined reading measure, with a graceful placeholder when
 * cover art is missing and a timestamp slot that stays empty until Feature 7.
 *
 * `EpisodeRecommendation` is the presentation-layer view type only; Feature 4
 * maps the real pipeline type in lib/pipeline onto this shape.
 */
export type EpisodeRecommendation = {
  readonly episodeTitle: string;
  readonly showTitle: string;
  readonly coverImageUrl: string | null; // absent art falls back to the placeholder
  readonly publishedAt: string; // ISO date, formatted at render time
  readonly durationMinutes: number;
  readonly reasoning: string; // the "why this fits you" prose, the hero content
  /**
   * Pointer to the moment the reason is grounded in (ADR 0005). Non-null only
   * when both a validated timestamp and an episode audio URL are present, so the
   * card can always render it as a working deep link; null degrades to no row.
   * `label` is the verbatim moment quote (may be empty when none survived).
   */
  readonly timestampPointer: {
    readonly label: string;
    readonly seconds: number;
    readonly audioUrl: string;
  } | null;
};

const dateFormat = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
});

function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}

/** Human-readable timecode (ADR 0005): mm:ss under an hour, h:mm:ss at or above. */
function formatTimecode(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  const ss = s.toString().padStart(2, "0");
  if (h > 0) return `${h}:${m.toString().padStart(2, "0")}:${ss}`;
  return `${m}:${ss}`;
}

/** Muted inline waveform mark for the missing-cover placeholder (no icon library). */
function CoverPlaceholder() {
  return (
    <div
      className="flex size-20 shrink-0 items-center justify-center rounded-sm border border-border bg-paper text-ink-muted"
      aria-hidden="true"
    >
      <svg
        width="28"
        height="28"
        viewBox="0 0 24 24"
        fill="none"
        role="presentation"
      >
        <title>Podcast cover placeholder</title>
        <g stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <line x1="5" y1="10" x2="5" y2="14" />
          <line x1="9.5" y1="7" x2="9.5" y2="17" />
          <line x1="14" y1="4" x2="14" y2="20" />
          <line x1="18.5" y1="9" x2="18.5" y2="15" />
        </g>
      </svg>
    </div>
  );
}

type ResultCardProps = {
  readonly recommendation: EpisodeRecommendation;
};

export function ResultCard({ recommendation }: ResultCardProps) {
  const {
    episodeTitle,
    showTitle,
    coverImageUrl,
    publishedAt,
    durationMinutes,
    reasoning,
    timestampPointer,
  } = recommendation;

  return (
    <article className="flex flex-col gap-content-gap rounded-md border border-border bg-card p-6">
      <header className="flex items-start gap-4">
        {coverImageUrl ? (
          <Image
            src={coverImageUrl}
            alt={`Cover art for ${showTitle}`}
            width={80}
            height={80}
            className="size-20 shrink-0 rounded-sm object-cover"
          />
        ) : (
          <CoverPlaceholder />
        )}
        <div className="flex flex-col gap-1">
          <p className="text-small text-ink-muted">{showTitle}</p>
          <h3 className="font-serif text-h3 font-semibold text-ink text-balance">
            {episodeTitle}
          </h3>
          <p className="text-small text-ink-muted">
            {dateFormat.format(new Date(publishedAt))} ·{" "}
            {formatDuration(durationMinutes)}
          </p>
        </div>
      </header>

      <p className="max-w-[38rem] text-body-lg text-ink">{reasoning}</p>

      {timestampPointer ? (
        <a
          href={`${timestampPointer.audioUrl}#t=${Math.floor(timestampPointer.seconds)}`}
          className="inline-flex w-fit items-baseline gap-1 font-mono text-micro tracking-wide text-accent-text underline decoration-dotted underline-offset-4 transition-colors hover:decoration-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <span aria-hidden="true">▸ </span>
          <span>
            {formatTimecode(timestampPointer.seconds)}
            {timestampPointer.label ? ` · ${timestampPointer.label}` : ""}
          </span>
        </a>
      ) : null}
    </article>
  );
}
