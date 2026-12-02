---
name: aixelerate-content-os
description: Route Virel LinkedIn Content OS work across Research, ColdIQ Idea Planning, ColdIQ 7-Step Post Drafting, and ColdIQ Editorial QA.
---

# Virel Content OS

This is a compact developer router. The production application does not inject this file into model prompts. Runtime prompts load the selected stage skill and its allowlisted resources through `src/lib/ai/playbooks/manifest.ts`.

## Stage Routing

| Intent | Stage | Path |
|---|---|---|
| Classify collected RSS articles or synthesize research | Research | `{SKILL_BASE}/.agents/skills/research/SKILL.md` |
| Plan LinkedIn post ideas (ColdIQ Goal + Pillar + Templates A–E) | Planning | `{SKILL_BASE}/.agents/skills/planning/SKILL.md` |
| Draft LinkedIn post (ColdIQ 7-step flow + Graphic Design Brief Prompt) | Content | `{SKILL_BASE}/.agents/skills/content/SKILL.md` |
| Editorial QA (ColdIQ 13-item Pre-Publish Checklist + craft audit) | Review | `{SKILL_BASE}/.agents/skills/review/SKILL.md` |

## Shared Resources

- ColdIQ Playbooks: `{SKILL_BASE}/resources/coldiq/`
- ColdIQ Passive References (not injected at runtime): `{SKILL_BASE}/resources/coldiq/reference/`
- Business Context Guide: `{SKILL_BASE}/resources/context/business-context.md`
- Research Methods: `{SKILL_BASE}/resources/research/`
