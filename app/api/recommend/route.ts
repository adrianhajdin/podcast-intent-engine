/**
 * POST /api/recommend  the streamed pipeline function.
 *
 * This is the request-time function ADR 0001 decided on: one slow, stateless
 * query runs synchronously inside the request and streams progress back to the
 * client. The response is newline-delimited JSON (one PipelineEvent per line),
 * so the client can render progress and per-episode results as they land rather
 * than waiting on a single long request with no feedback.
 *
 * The runtime and duration config below encodes the ADR's Vercel Fluid Compute
 * decision. Today the pipeline is a skeleton (see lib/pipeline); the real vendor
 * stages land in Slice 1 (Feature 4).
 */

import { runPipeline } from "@/lib/pipeline";
import type { PipelineEvent } from "@/lib/pipeline/types";

// Node runtime: the pipeline will use vendor SDKs and Node APIs (ADR 0001).
export const runtime = "nodejs";
// Always run at request time; a recommendation is never cached or prerendered.
export const dynamic = "force-dynamic";
// Vercel Fluid Compute window (~800s on Pro) to fit one slow query (ADR 0001).
export const maxDuration = 800;

function encodeEvent(encoder: TextEncoder, event: PipelineEvent): Uint8Array {
  return encoder.encode(`${JSON.stringify(event)}\n`);
}

export async function POST(request: Request): Promise<Response> {
  // Validate the input at the boundary; fail closed on anything unexpected.
  let query: unknown;
  try {
    const body = await request.json();
    query = (body as { query?: unknown })?.query;
  } catch {
    return Response.json(
      { error: 'Request body must be JSON of the form { "query": string }.' },
      { status: 400 },
    );
  }

  if (typeof query !== "string" || query.trim() === "") {
    return Response.json(
      { error: "Field 'query' is required and must be a non-empty string." },
      { status: 400 },
    );
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      // The pipeline yields exactly one terminal event (`done` or `error`), so
      // the route forwards events verbatim and only synthesizes a terminal one
      // as a fallback if the generator ends or throws without emitting its own.
      let sawTerminal = false;
      try {
        for await (const event of runPipeline({ query })) {
          if (event.type === "done" || event.type === "error") {
            sawTerminal = true;
          }
          controller.enqueue(encodeEvent(encoder, event));
        }
        if (!sawTerminal) {
          controller.enqueue(encodeEvent(encoder, { type: "done" }));
        }
      } catch (err) {
        if (!sawTerminal) {
          const message =
            err instanceof Error ? err.message : "Unexpected pipeline error.";
          controller.enqueue(encodeEvent(encoder, { type: "error", message }));
        }
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
    },
  });
}
