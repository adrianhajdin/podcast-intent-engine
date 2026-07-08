"use client";

/**
 * The live query experience (ADR 0003, Feature 4). Owns the whole interaction:
 * it renders the IntentInput hero, posts the query to POST /api/recommend,
 * consumes the newline-delimited JSON stream, narrates the slow pre-LLM stages
 * from `progress` events, and renders a ResultCard per `recommendation` as each
 * `result` lands. A terminal `error` shows a clear message; `done` ends the run.
 *
 * This is the only client island the feature adds. It maps the streamed
 * pipeline `Recommendation` onto the presentation-layer `EpisodeRecommendation`
 * (ADR 0002) so ResultCard renders unchanged.
 */

import { useCallback, useRef, useState } from "react";
import { IntentInput } from "@/components/intent-input";
import {
  type EpisodeRecommendation,
  ResultCard,
} from "@/components/result-card";
import type { PipelineEvent, Recommendation } from "@/lib/pipeline/types";

type RunStatus = "idle" | "streaming" | "done" | "error";

const STAGE_LABELS: Record<string, string> = {
  "fetch-candidates": "Finding candidate episodes",
  transcript: "Reading transcripts",
  embed: "Embedding passages",
  retrieve: "Matching to your intent",
  rank: "Writing your recommendations",
};

/** Map the streamed pipeline type onto the ResultCard presentation type. */
function toEpisodeRecommendation(rec: Recommendation): EpisodeRecommendation {
  // The deep link renders only when BOTH a validated timestamp and an audio URL
  // are present (ADR 0005, AC-6); otherwise the card degrades to no pointer row.
  const timestampPointer =
    rec.timestampSeconds !== undefined && rec.audioUrl
      ? {
          seconds: rec.timestampSeconds,
          label: rec.moment ?? "",
          audioUrl: rec.audioUrl,
        }
      : null;

  return {
    episodeTitle: rec.episodeTitle,
    showTitle: rec.showName,
    coverImageUrl: rec.coverImageUrl,
    publishedAt: rec.publishedAt,
    durationMinutes: Math.max(0, Math.round(rec.durationSeconds / 60)),
    reasoning: rec.reason,
    timestampPointer,
  };
}

type ExperienceProps = {
  readonly examplePrompts: readonly string[];
};

export function RecommendationExperience({ examplePrompts }: ExperienceProps) {
  const [status, setStatus] = useState<RunStatus>("idle");
  const [progressLabel, setProgressLabel] = useState<string | null>(null);
  const [results, setResults] = useState<readonly EpisodeRecommendation[]>([]);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const run = useCallback(async (query: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setStatus("streaming");
    setProgressLabel(STAGE_LABELS["fetch-candidates"]);
    setResults([]);
    setError(null);

    try {
      const response = await fetch("/api/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query }),
      });

      if (!response.ok || !response.body) {
        const detail = await response.json().catch(() => null);
        throw new Error(
          detail?.error ?? `Request failed with status ${response.status}.`,
        );
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      const handle = (event: PipelineEvent) => {
        switch (event.type) {
          case "progress":
            if (event.status === "started") {
              setProgressLabel(STAGE_LABELS[event.stage] ?? event.stage);
            }
            break;
          case "result":
            setResults((prev) => [
              ...prev,
              toEpisodeRecommendation(event.recommendation),
            ]);
            break;
          case "error":
            setError(event.message);
            setStatus("error");
            break;
          case "done":
            setStatus("done");
            break;
        }
      };

      // Consume the NDJSON stream line by line, buffering partial lines.
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline = buffer.indexOf("\n");
        while (newline !== -1) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          if (line) handle(JSON.parse(line) as PipelineEvent);
          newline = buffer.indexOf("\n");
        }
      }
      const tail = buffer.trim();
      if (tail) handle(JSON.parse(tail) as PipelineEvent);

      // If the stream ended without an explicit terminal, settle sensibly.
      setStatus((prev) => (prev === "streaming" ? "done" : prev));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong. Try again.",
      );
      setStatus("error");
    } finally {
      setProgressLabel(null);
      inFlight.current = false;
    }
  }, []);

  const isSubmitting = status === "streaming";

  return (
    <div className="flex flex-col gap-section-gap">
      <IntentInput
        examplePrompts={examplePrompts}
        onSubmit={run}
        isSubmitting={isSubmitting}
      />

      <div aria-live="polite" className="flex flex-col gap-content-gap">
        {isSubmitting && progressLabel ? (
          <p className="font-mono text-micro uppercase tracking-widest text-ink-muted">
            {progressLabel}...
          </p>
        ) : null}

        {status === "error" && error ? (
          <p
            role="alert"
            className="rounded-md border border-border bg-card p-4 text-small text-ink"
          >
            {error}
          </p>
        ) : null}

        {results.length > 0 ? (
          <section
            className="flex flex-col gap-content-gap"
            aria-label="Recommended episodes"
          >
            {results.map((recommendation) => (
              <ResultCard
                key={`${recommendation.showTitle}-${recommendation.episodeTitle}`}
                recommendation={recommendation}
              />
            ))}
          </section>
        ) : null}

        {status === "done" && results.length === 0 && !error ? (
          <p className="text-small text-ink-muted">
            No matching episodes came back. Try describing your taste and
            context in more detail.
          </p>
        ) : null}
      </div>
    </div>
  );
}
