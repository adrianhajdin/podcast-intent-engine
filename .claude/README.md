# Blueprint

**The agentic engineering workflow that ships real products. You architect, the agent builds.**

Eight [Agent Skills](https://agentskills.io) that take a vague idea to shipped, tested, documented code, with every decision on disk and every token accounted for. Built and used daily at [JavaScript Mastery](https://jsmastery.com) to ship production apps.

```
idea ──▶ /roadmap ──▶ /architect ──▶ /develop ──▶ /test ──▶ /harden ──▶ /sync
          plan          decide         build        lock      stress      record
                                          │
                              /debug (root-cause, anytime) · /audit (teach it your codebase)
```

```bash
npx skills@latest add JavaScript-Mastery-Pro/blueprint -a claude-code
```

---

## Why this exists

Coding agents are great at writing code and terrible at three things:

1. **They make decisions silently.** Ask for "a home page" and the agent quietly invents your design system, your data model, and your auth approach, mid-file, without asking. You find out three features later.
2. **They forget everything.** Every session starts from zero. The plan, the decisions, the conventions: gone, unless they live somewhere on disk.
3. **They burn money re-reading their own chat.** A long agent session re-reads its entire history on every step. We measured it: one mono-session on a premium model re-read 254 million tokens of stale conversation while building four features. The same work in fresh, per-feature sessions costs a fraction.

Blueprint fixes all three the same way: **one skill per phase, one artifact per skill, all state in files.** The roadmap is a file. Every decision is an ADR. Conventions live in `AGENTS.md`. The chat is disposable; the repo is the memory. Any session, any teammate, any agent picks up exactly where the last one stopped.

## The core loop

**`/roadmap`** turns an idea into a coarse, living plan: features ordered and weighted, foundations first, each with an intent and a one-line "done when." Run it bare after shipping and it reconciles the plan against reality.

**`/architect`** is the heart of the workflow. One decision per run. It interviews you like a Staff engineer (one dimension per question, real options, a recommended pick, you choose), then a subagent writes a complete build-spec ADR: requirements with IDed acceptance criteria, the data model, the API surface, the security rules, an ordered build plan. Nothing load-bearing is left for the build to invent.

**`/develop`** builds exactly what the ADR decided, and refuses to build what nothing decided. Its first step is a gate: *would building this require inventing something you haven't decided?* If yes, it routes you back to `/architect` instead of guessing. Then it builds, proves the result actually runs (a real request against a running app, not just a green compile), and advances the roadmap.

**`/test`**, **`/harden`**, **`/debug`** lock the work in: a test suite scoped to what actually changed, a production stress-test (concurrency, malicious input, partial failure) before merge, and a disciplined one-hypothesis-at-a-time root-cause loop when something breaks.

**`/audit`** and **`/sync`** keep the agent's picture of your project true: audit bootstraps `AGENTS.md` context files from your real codebase, sync updates them after every change ships.

## Engineered to be cheap to run

This is the part no other skills collection does. We built the same production app twice: once freestyle, once with this workflow, and profiled every token of both builds. The undisciplined run cost ~7x more, and almost none of the overhead was thinking. It was waste: one endless session re-reading its own history, premium models doing grunt work, giant documents drafted in the main chat. So the discipline is now built into the skills themselves:

- **Fresh session per run.** Every skill starts by checking whether the session already carries a finished run, and tells you to `/clear` if so. Nothing is lost, because nothing lives in the chat. Every skill ends by naming the next command, `/clear` first.
- **Model routing.** Decisions get the strongest model (`/roadmap`, `/architect`). Execution gets the mid tier (`/develop`, `/test`, `/debug`, `/harden`). Each skill states the mismatch in one line if you're paying Opus prices for Sonnet work.
- **Subagents carry the bulk.** ADRs, audits, and test suites are drafted by subagents that write to disk and return a ten-line summary. The long document never sits in your session's history, so you never pay to re-read it.
- **Context economy.** Skills read the one roadmap file and the one ADR a task needs, build-spec sections only, never the whole `docs/` tree. The skill files themselves are lean dispatchers (~1 to 4K tokens each) that load their reference guides lazily.

On a flat-rate plan the same discipline buys you rate-limit headroom and faster turns instead of dollars. Either way you feel it.

## Quick start

**A brand-new product**
```
/roadmap a movie recommendation app with taste profiles from Letterboxd imports
```
Answers a few batched questions, writes `docs/roadmap/roadmap.md` with foundations first. Then follow the boxes: `/architect` the stack, `/develop` the scaffold, `/audit`, and slice by slice from there. Every skill's closing message tells you the next command.

**An existing codebase**
```
/audit                      → reads the repo, writes AGENTS.md context files
/roadmap <the next slice>   → plans on top of what's already there
```

**One feature, start to finish**
```
/architect checkout: guest checkout with Stripe
/clear
/develop checkout
/clear
/test checkout
```

## The skills

| Skill | Job | Owns |
|---|---|---|
| `/roadmap` | Idea → ordered, weighted feature plan; replan after shipping | `docs/roadmap/` |
| `/audit` | Teach the agent your real codebase and conventions | `AGENTS.md` files |
| `/architect` | One decision → a complete build-spec ADR, via a staged interview | `docs/adr/` |
| `/develop` | Build to the ADR; gate on undecided things; prove it runs | app code |
| `/test` | Test what changed, the right kind of test per file | test files |
| `/debug` | Reproduce → localize → one hypothesis at a time → fix the root | the fix |
| `/harden` | Pre-merge stress test: edge cases, concurrency, security | `docs/hardening/` |
| `/sync` | After shipping, make the docs tell the truth again | `AGENTS.md`, statuses |

One shared `skills/conventions.md` carries the rules every skill follows (session discipline, model routing, subagent and question patterns), read once per session.

## How it compares

- [`mattpocock/skills`](https://github.com/mattpocock/skills) is a set of sharp, à-la-carte primitives: grab `/tdd` or `/grill-me` on their own. Brilliant, and deliberately not a methodology. Blueprint is the opposite bet: a connected pipeline where each phase writes the artifact the next phase reads. Use his for individual motions; use this to ship a product end to end. They coexist fine.
- [`obra/superpowers`](https://github.com/obra/superpowers) is the comprehensive catalog. Blueprint is eight skills on purpose: the smallest set that covers idea to shipped.
- Spec-driven tools like GitHub's spec-kit share the philosophy (decide before you build). Blueprint adds the other half: the living roadmap, the codebase context files, the post-ship reconciliation, and the cost discipline.

## Principles

1. **Decisions are made by you, recorded in ADRs, and gated on.** The agent recommends; you choose; `/develop` refuses to invent.
2. **State lives in files, never in chat.** Sessions are disposable; the repo remembers.
3. **Coarse plans, complete specs.** The roadmap stays scannable; the ADR is exhaustive where it matters.
4. **Foundations first.** Stack, data model, and design system before feature one, whatever build approach you pick.
5. **Every token accounted for.** Fresh sessions, routed models, lazy reads, subagent drafting.

## From the course

Blueprint is the workflow taught in JavaScript Mastery's agentic engineering course, where we build a full production app with it on camera, including the cost profiling that shaped these rules. The repo is free and MIT, complete and usable on its own. The course teaches the judgment: what to decide, how to challenge the agent's recommendations, and how to run this on a real team. [jsmastery.com](https://jsmastery.com)

## License

MIT.
