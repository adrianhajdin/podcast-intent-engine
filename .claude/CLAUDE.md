# Project: Blueprint (agentic engineering workflow skills)

Eight Agent Skills forming a phase-based engineering workflow. Source of truth for distribution via `npx skills`.

## Layout
- `skills/<name>/SKILL.md`: lean dispatcher per skill (target under ~2.5K tokens; architect/roadmap may run larger).
- `skills/<name>/*.md`: lazy reference files (guides, templates, subagent prompts), read at the step that uses them.
- `skills/conventions.md`: shared rules (session discipline, model routing, subagents, panels, output style). Every SKILL.md points here instead of repeating them.

## The eight skills
roadmap · audit · architect · develop · test · debug · harden · sync. Cut from V1 (may return later): verify (folded into develop's prove-it-runs step), review, document, status.

## Rules for editing this repo
- New shared rules go in `conventions.md`, never duplicated into SKILL.mds.
- A SKILL.md is orchestration only; expertise lives in the lazy reference files.
- Never reference a cut skill; run `grep -rn "/verify\|/review\|/document\|/status" skills/` before committing.
- Descriptions in frontmatter are routing surface (loaded into every session): keep them sharp and under ~60 words.
- No dashes as punctuation anywhere a skill writes output (see conventions).

## Tiers
just-do-it (trivial) · lean (small) · medium (moderate/cross-cutting) · full (high risk or compliance). Tier sets how much process a feature gets.
