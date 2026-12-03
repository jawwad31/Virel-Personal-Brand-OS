export const PLAYBOOK_STAGES = [
  "research-classification",
  "research-synthesis",
  "planning",
  "content",
  "review",
  "newsletter-plan",
  "newsletter-write",
  "newsletter-qa",
] as const;

export type PlaybookStage = (typeof PLAYBOOK_STAGES)[number];

export const PLAYBOOK_MANIFEST: Record<PlaybookStage, readonly string[]> = {
  "newsletter-plan": [
    ".agents/skills/newsletter-plan/newsletter-planning.skill.md",
    ".agents/skills/Shared/editorial-standards.md",
    ".agents/skills/Shared/newsletter-craft.md",
    ".agents/skills/Shared/app-rules.md",
    "resources/principles/source-proof-safety.md",
  ],
  "newsletter-write": [
    ".agents/skills/newsletter-write/newsletter-writing.skill.md",
    ".agents/skills/Shared/editorial-standards.md",
    ".agents/skills/Shared/newsletter-craft.md",
    ".agents/skills/Shared/app-rules.md",
    "resources/principles/source-proof-safety.md",
  ],
  "newsletter-qa": [
    ".agents/skills/newsletter-qa/newsletter-qa.skill.md",
    ".agents/skills/Shared/editorial-standards.md",
    ".agents/skills/Shared/newsletter-craft.md",
    ".agents/skills/Shared/app-rules.md",
    "resources/principles/source-proof-safety.md",
  ],
  "research-classification": [
    ".agents/skills/research/SKILL.md",
    "resources/context/business-context.md",
    "resources/principles/source-proof-safety.md",
    "resources/research/article-classification.md",
  ],
  "research-synthesis": [
    ".agents/skills/research/SKILL.md",
    "resources/context/business-context.md",
    "resources/principles/source-proof-safety.md",
    "resources/research/trend-card-synthesis.md",
  ],
  planning: [
    ".agents/skills/planning/SKILL.md",
    "resources/context/business-context.md",
    "resources/coldiq/coldiq-writing-guide.md",
    "resources/coldiq/engagement-data-analysis.md",
    "resources/coldiq/formats.md",
  ],
  content: [
    ".agents/skills/content/SKILL.md",
    "resources/coldiq/coldiq-writing-guide.md",
    "resources/coldiq/formats.md",
    "resources/coldiq/scheduling.md",
    "resources/coldiq/graphic-design-briefs.md",
  ],
  review: [
    ".agents/skills/review/SKILL.md",
    "resources/coldiq/coldiq-writing-guide.md",
    "resources/coldiq/formats.md",
    "resources/coldiq/linkedin-algorithm.md",
    "resources/coldiq/engagement-data-analysis.md",
  ],
};

export const SECTIONED_PLAYBOOK_FILES = [
  "resources/coldiq/post-structure-templates.md",
  "resources/coldiq/hooks.md",
  "resources/coldiq/storytelling.md",
  "resources/coldiq/cta.md",
  "resources/editorial/content-operating-system.md",
] as const;

export const ALLOWED_PLAYBOOK_FILES = [
  ...new Set([
    ...Object.values(PLAYBOOK_MANIFEST).flat(),
    ...SECTIONED_PLAYBOOK_FILES,
  ]),
] as const;
