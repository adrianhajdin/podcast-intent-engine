/**
 * Build task 1 (ADR 0003): verify the curated show registry against live Taddy.
 *
 * For each show name, resolves the Taddy series uuid, then checks that the
 * latest episode actually carries a transcript (or at least a description to
 * fall back on). Prints a ready-to-paste CURATED_SHOWS block plus a transcript
 * coverage note so a show with no usable coverage can be replaced.
 *
 * Run:  node --env-file=.env.local scripts/verify-shows.mjs
 * (needs TADDY_API_KEY and TADDY_USER_ID in .env.local)
 */

const ENDPOINT = "https://api.taddy.org";

const SHOWS = [
  { id: "lennys-podcast", name: "Lenny's Podcast" },
  { id: "my-first-million", name: "My First Million" },
  { id: "acquired", name: "Acquired" },
];

const apiKey = process.env.TADDY_API_KEY;
const userId = process.env.TADDY_USER_ID;
if (!apiKey || !userId) {
  console.error("Missing TADDY_API_KEY or TADDY_USER_ID in the environment.");
  process.exit(1);
}

async function taddy(query, variables) {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-USER-ID": userId,
      "X-API-KEY": apiKey,
    },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  if (body.errors) throw new Error(body.errors[0].message);
  return body.data;
}

async function verifyShow({ id, name }) {
  const data = await taddy(
    `query ($name: String!) {
      getPodcastSeries(name: $name) {
        uuid
        name
        episodes(sortOrder: LATEST, page: 1, limitPerPage: 1) {
          uuid
          name
          description
          taddyTranscribeStatus
          transcript
        }
      }
    }`,
    { name },
  );
  const series = data.getPodcastSeries;
  if (!series) return { id, name, uuid: null, coverage: "NO SERIES MATCH" };

  const ep = series.episodes?.[0];
  let coverage = "no episodes";
  if (ep) {
    const hasTranscript =
      Array.isArray(ep.transcript) && ep.transcript.length > 0;
    const hasDescription =
      typeof ep.description === "string" && ep.description.trim().length > 0;
    coverage = hasTranscript
      ? `transcript OK (status ${ep.taddyTranscribeStatus})`
      : hasDescription
        ? `NO transcript, description fallback available (status ${ep.taddyTranscribeStatus})`
        : `NO transcript, NO description (status ${ep.taddyTranscribeStatus})`;
  }
  return { id, name, uuid: series.uuid, matchedName: series.name, coverage };
}

const results = [];
for (const show of SHOWS) {
  try {
    results.push(await verifyShow(show));
  } catch (err) {
    results.push({ ...show, uuid: null, coverage: `ERROR: ${err.message}` });
  }
}

console.log("\n=== Verification ===");
for (const r of results) {
  console.log(`\n${r.id}`);
  console.log(`  requested name : ${r.name}`);
  console.log(`  matched name   : ${r.matchedName ?? "(none)"}`);
  console.log(`  uuid           : ${r.uuid ?? "(unresolved)"}`);
  console.log(`  transcripts    : ${r.coverage}`);
}

console.log("\n=== Paste into lib/config/shows.ts ===\n");
console.log("export const CURATED_SHOWS: readonly CuratedShow[] = [");
for (const r of results) {
  console.log("  {");
  console.log(`    id: ${JSON.stringify(r.id)},`);
  console.log(`    taddyUuid: ${JSON.stringify(r.uuid ?? "UNRESOLVED")},`);
  console.log(`    displayName: ${JSON.stringify(r.matchedName ?? r.name)},`);
  console.log("  },");
}
console.log("] as const;\n");
