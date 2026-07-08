import type { Metadata } from "next";
import Link from "next/link";
import { RecommendationExperience } from "@/components/recommendation-experience";
import { buttonVariants } from "@/components/ui/button";
import { Container } from "@/components/ui/container";

export const metadata: Metadata = {
  title: "Query",
};

/**
 * The four default example prompts (ADR 0002). Recorded decision, kept as a
 * named constant rather than inlined. Passed to the client experience, which
 * owns the live submission and streamed results (ADR 0003, Feature 4).
 */
const EXAMPLE_PROMPTS = [
  "I run a two-person agency and need something for the 40-minute gym window that actually teaches me something about pricing.",
  "Long solo drives, I want conversational interviews with operators who've actually built and sold a company.",
  "Trying to get sharper on negotiation before a big vendor renewal next month, prefer practical over theoretical.",
  "Background listening while I do admin work, something calm that still respects my attention.",
] as const;

/**
 * Query surface (ADR 0003, Feature 4): the IntentInput hero plus the live
 * streamed results, both owned by the RecommendationExperience client island.
 * The streamed endpoint it calls is POST /api/recommend.
 */
export default function QueryPage() {
  return (
    <main id="main-content" className="py-24">
      <Container className="flex flex-col gap-section-gap">
        <section className="flex flex-col gap-content-gap">
          <h1 className="font-serif text-h2 font-semibold tracking-tight text-ink">
            What are you in the mood to learn?
          </h1>
          <RecommendationExperience examplePrompts={EXAMPLE_PROMPTS} />
        </section>

        <div>
          <Link href="/" className={buttonVariants("secondary")}>
            Back home
          </Link>
        </div>
      </Container>
    </main>
  );
}
