import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Container } from "@/components/ui/container";
import { SITE_NAME } from "@/lib/config/site";

/**
 * Public landing page (Feature 8). A shareable marketing surface that says what
 * the tool does and why it is different, with the query tool sitting behind it.
 * Leans on the design system (ADR 0002); no new decision. All copy is drawn
 * from the product brief (AGENTS.md, roadmap), never placeholder text.
 *
 * The page composes its own header and footer rather than a global shell, so
 * the query route stays untouched; a shared app shell can come later if more
 * public pages land.
 */

/** The three differentiators, the product's actual pitch (roadmap intent). */
const DIFFERENTIATORS = [
  {
    title: "Matches on intent, not history",
    body: "Most apps recommend from what you have already played. This one listens to what you say you need right now, so a first-time listener gets the same sharp match as a power user.",
  },
  {
    title: "Episodes, not shows",
    body: "You get a specific episode to press play on, not another feed to subscribe to and dig through for the one relevant conversation.",
  },
  {
    title: "The reason is the product",
    body: "Every result comes with a written explanation of why it fits your stated context, pointing to the moment in the episode where the topic comes up.",
  },
] as const;

/** How the pipeline works, in plain terms, as an ordered path. */
const STEPS = [
  {
    title: "Say what you are working on",
    body: "One box, plain language: your taste plus your current life or business context. No sign-up, no listening history.",
  },
  {
    title: "The engine reads, it does not guess",
    body: "It pulls candidate episodes from curated business shows, reads their transcripts, and finds the passages closest to your intent.",
  },
  {
    title: "Get episodes with a reason",
    body: "A handful of specific episodes, each with a written why-this-fits and a link to the moment the topic is discussed.",
  },
] as const;

export default function Home() {
  return (
    <>
      <header className="border-b border-border">
        <Container className="flex items-center justify-between py-4">
          <span className="font-serif text-h3 font-semibold tracking-tight text-ink">
            {SITE_NAME}
          </span>
          <nav aria-label="Primary">
            <Link href="/query" className={buttonVariants("secondary")}>
              Try it
            </Link>
          </nav>
        </Container>
      </header>

      <main id="main-content" className="flex-1">
        {/* Hero */}
        <section className="py-24">
          <Container className="flex flex-col gap-content-gap">
            <p className="font-mono text-micro uppercase tracking-widest text-accent-text">
              {SITE_NAME}
            </p>
            <h1 className="text-balance font-serif text-display font-semibold tracking-tight text-ink">
              Episodes that fit what you are actually working on.
            </h1>
            <p className="max-w-[38rem] text-body-lg text-ink-muted">
              Describe your taste and your current life or business context in
              one box. Get back specific episodes, not shows, each with a
              written reason it fits you and a pointer to the moment it comes
              up.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-4">
              <Link href="/query" className={buttonVariants("primary")}>
                Try a query
              </Link>
              <Link
                href="#how-it-works"
                className={buttonVariants("secondary")}
              >
                How it works
              </Link>
            </div>
          </Container>
        </section>

        {/* Why it is different */}
        <section className="border-t border-border py-20">
          <Container className="flex flex-col gap-section-gap">
            <div className="flex flex-col gap-content-gap">
              <h2 className="font-serif text-h2 font-semibold tracking-tight text-ink">
                Why it is different
              </h2>
              <p className="max-w-[38rem] text-body-lg text-ink-muted">
                Recommendation apps sort a feed you already follow. This one
                starts from a sentence you write, and the match reasoning is the
                whole point.
              </p>
            </div>
            <ul className="flex flex-col gap-section-gap">
              {DIFFERENTIATORS.map((item) => (
                <li key={item.title} className="flex flex-col gap-2">
                  <h3 className="font-serif text-h3 font-semibold text-ink">
                    {item.title}
                  </h3>
                  <p className="max-w-[38rem] text-body-lg text-ink-muted">
                    {item.body}
                  </p>
                </li>
              ))}
            </ul>
          </Container>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="border-t border-border py-20">
          <Container className="flex flex-col gap-section-gap">
            <h2 className="font-serif text-h2 font-semibold tracking-tight text-ink">
              How it works
            </h2>
            <ol className="flex flex-col gap-section-gap">
              {STEPS.map((step, index) => (
                <li key={step.title} className="flex gap-6">
                  <span
                    aria-hidden="true"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-sm border border-accent font-mono text-body-lg text-accent-text"
                  >
                    {index + 1}
                  </span>
                  <div className="flex flex-col gap-2">
                    <h3 className="font-serif text-h3 font-semibold text-ink">
                      {step.title}
                    </h3>
                    <p className="max-w-[38rem] text-body-lg text-ink-muted">
                      {step.body}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </Container>
        </section>

        {/* Closing call to action */}
        <section className="border-t border-border py-24">
          <Container className="flex flex-col items-start gap-content-gap">
            <h2 className="text-balance font-serif text-h2 font-semibold tracking-tight text-ink">
              Ready to find your next listen?
            </h2>
            <p className="max-w-[38rem] text-body-lg text-ink-muted">
              Tell the engine what you are in the mood to learn. It reads the
              transcripts so you do not have to.
            </p>
            <Link href="/query" className={buttonVariants("primary")}>
              Try a query
            </Link>
          </Container>
        </section>
      </main>

      <footer className="border-t border-border py-10">
        <Container className="flex flex-col gap-4 text-small text-ink-muted sm:flex-row sm:items-center sm:justify-between">
          <span className="font-serif text-body font-semibold text-ink">
            {SITE_NAME}
          </span>
          <p>Built for business and professional listeners.</p>
          <nav aria-label="Footer">
            <Link
              href="/query"
              className="rounded-sm text-accent-text underline underline-offset-4 hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              Start a query
            </Link>
          </nav>
        </Container>
      </footer>
    </>
  );
}
