# Shared conventions (read once per session, applies to every skill)

Every skill in this workflow follows these rules. Each SKILL.md references this file instead of repeating them. Read it the first time a skill runs in a session; do not re-read it on later skill steps in the same session.

## Session discipline (the biggest cost lever)

**One skill run = one session.** All durable state lives in files: the roadmap, the ADRs, `AGENTS.md`, `design.md`, and the code. Nothing lives in the chat. So a fresh session loses nothing and costs a fraction of a long one, because a long session re-reads its whole history on every step.

- **Start gate.** When a skill starts, check the conversation so far. If it already contains a completed skill run (a prior `/architect`, a prior feature's `/develop`, or any other finished workflow step), stop and tell the engineer: "This session already carries a finished run. Run `/clear`, then re-run `<this command>`. Everything I need is on disk; the old chat only costs tokens now." Proceed in the same session only if they explicitly insist.
- **End handoff.** Every skill's closing message names the next command AND tells the engineer to `/clear` first. Example: "Next: `/clear`, then `/develop checkout`."
- **Mid-run guard.** If a single run grows very long (many dozens of steps, or the agent warns the context is filling), pause at the next clean boundary (a build task finished, an ADR section confirmed), write progress to the owned artifact, and tell the engineer to `/clear` and re-run; every skill knows how to resume from its files.

## Model routing (the second lever)

Decisions deserve a premium model. Execution does not, because the ADR already made the hard calls.

| Skill | Tier | Note |
|---|---|---|
| `/roadmap`, `/architect` | Strongest available (Opus tier) | Judgment work. Short sessions anyway. |
| `/develop`, `/test`, `/debug`, `/harden`, `/audit` | Mid tier (Sonnet class) | Execution against a written spec. |
| `/sync` | Mid or small tier | Reads a diff, edits markdown. |

At skill start, state the model you are and, if it mismatches the row above, say so in one line before proceeding: "This is execution work; `/model sonnet` runs it at a fifth of the cost. Continuing on the current model unless you switch." Never block on it. Long-context model variants (1M) are almost never needed here; per-feature runs should stay well under the standard window.

## Context economy

- **Read only what this run needs.** The one roadmap file holding the target feature, the one governing ADR (only its build-spec sections), the nearest `AGENTS.md`. Never the whole `docs/` tree, never other features' rows, never a reference file "just in case."
- **Never re-read what is already in context.** This file, `AGENTS.md`, a template already loaded: read once per session.
- **Reference files are lazy.** Guides, templates, and agent prompts inside a skill folder are read at the step that uses them, not up front.

## Subagents carry the bulk

Anything that reads a lot or writes a long artifact runs in a subagent, because subagent context is disposable and the main session only keeps the summary.

- **Drafting:** long artifacts (an ADR, an audit report, a test plan) are drafted by a subagent that writes the file to disk and returns a short report (path, decision line, key tradeoff, open questions). The main session reviews the file with targeted reads and edits; it never carries the full draft in its own history.
- **Exploration:** large code scans go to a read-only subagent (fast model, `Read`/`Grep`/`Glob`) that returns a compact map.
- **Model:** exploration subagents run a fast model; drafting subagents run a mid-tier model unless the skill says otherwise.

## Questions: batched panels, capability-first

- Use the agent's interactive picker (`AskUserQuestion` on Claude Code); where none exists, present the same options as plain text.
- Batch related questions, up to 4 per call, and run as few rounds as the work allows. Every panel round costs a full-context turn; at 400K of context one question costs more than a whole feature should.
- One dimension per question; 2 to 4 real options; mark your suggested pick with a one-line why; never add your own "Other" (the picker appends one); the engineer chooses.
- Sort every dimension INFER / ASK / RECOMMEND: infer what the repo and `AGENTS.md` already answer, ask only what the engineer alone knows, recommend the small internal calls and record them.

## Artifact brevity

Artifacts are read by agents and humans many times; every extra line is a recurring cost. ADRs target under ~250 lines; roadmap rows a heading, an intent line, a Done-when line, and checkboxes; reports one screen. Cut restated context, filler prose, and anything a linked file already says.

## Output style (plain words, no dashes)

Everything a skill writes (files, reports, chat messages) uses plain, simple language. Keep technical terms that carry real meaning and gloss them fast. Do not use dashes of any kind as punctuation: no em dash, no en dash, no hyphen-as-pause. Short sentences, commas, or parentheses instead. Clear beats clever.

## Portability (any OS, any agent)

Built and tuned for Claude Code, degrades gracefully elsewhere. Use the agent's own file tools (read, write, search) rather than shell-specific commands wherever possible; the `git` commands named in skills are literal and portable. No skill assumes macOS, bash, or a specific editor. Where a capability is missing (no picker, no subagents, no web), each skill names its fallback inline.

## Shared vocabulary

- **The invent-test:** would doing this require inventing something the engineer has not decided? Yes means a decision is owed and `/architect` runs first.
- **Tiers:** just-do-it (trivial, reversible) · lean (small, well understood) · medium (moderate or cross-cutting) · full (high risk, large, or compliance-sensitive). Tier sets how much process a feature gets.
- **Build approaches:** Tracer Bullet (thin end-to-end slices) · Skateboard (thinnest usable whole first) · Facade (UI shell first, prototype-grade) · Journey (one complete user path per phase). Recorded in the roadmap header and root `AGENTS.md`; a feature row may override with an `Approach` tag.
- **Workflow skills** (never treated as community/tool skills): roadmap, audit, architect, develop, test, debug, harden, sync.
- **Artifact bases:** roadmaps in `docs/roadmap/`, ADRs in `docs/adr/` (or `.workflow/` if `docs/` is a published site); monorepos mirror per workspace (`docs/roadmap/<workspace>/`, `docs/adr/<workspace>/`, `_root/` for repo-wide).
