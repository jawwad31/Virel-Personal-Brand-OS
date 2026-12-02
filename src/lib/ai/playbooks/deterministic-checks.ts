import {
  generationPlanV2Schema,
  type GenerationPlanV2,
} from "./contracts";

export const INTERNAL_SCAFFOLDING_PATTERNS = [
  "the buyer belief shift",
  "buyer belief shift",
  "belief shift:",
  "buyer pain:",
  "commercial relevance:",
  "content pillar:",
  "angle boundary:",
  "source context:",
  "proof notes:",
  "target icp:",
  "linked content idea",
  "generation plan",
] as const;

export type DeterministicCheckCode =
  | "internal_scaffolding"
  | "banned_phrase"
  | "banned_topic"
  | "unsupported_numeric_claim"
  | "unsupported_quote"
  | "excessive_cta"
  | "invalid_taxonomy"
  | "source_mode_drift"
  | "invalid_resource_post";

export type DeterministicCheckIssue = {
  code: DeterministicCheckCode;
  detail: string;
};

function stringsFromUnknown(value: unknown): string[] {
  if (typeof value === "string") return value.trim() ? [value.trim()] : [];
  if (Array.isArray(value)) return value.flatMap(stringsFromUnknown);
  if (value && typeof value === "object") {
    return Object.values(value as Record<string, unknown>).flatMap(stringsFromUnknown);
  }
  return [];
}

function normalizedTerms(value: unknown): string[] {
  return stringsFromUnknown(value)
    .map((entry) => entry.toLowerCase().trim())
    .filter((entry) => entry.length >= 3);
}

function numericTokens(value: string): Set<string> {
  // Strip plain list markers ("1. ") and emoji section markers ("1️⃣").
  const withoutListMarkers = value
    .replace(/^\s*\d+[.)]\s+/gm, "")
    .replace(/[0-9]\uFE0F?\u20E3/g, "");
  const matches =
    withoutListMarkers.match(
      /(?:[$£€]\s*)?\d[\d,.]*(?:\s?(?:%|x|k|m|b))?/gi,
    ) ?? [];
  return new Set(
    matches.map((token) => token.toLowerCase().replace(/[\s,]/g, "")),
  );
}

/**
 * ColdIQ Dialogue Hooks use illustrative lines such as:
 *   Founder: "There are too many sales tools."
 *   Me: "Start with these 5."
 * Strip dialogue lines before checking verbatim evidence quotes so ColdIQ
 * dialogue hooks are allowed while attributed non-dialogue quotes remain checked.
 */
const DIALOGUE_LINE_PATTERN =
  /^\s*[A-Za-z][A-Za-z0-9\s/&-]{0,28}:\s*["“”][^"“”\n]+["“”]\s*$/;

function stripDialogueLines(value: string): string {
  return value
    .split(/\r?\n/)
    .filter((line) => !DIALOGUE_LINE_PATTERN.test(line))
    .join("\n");
}

function quotedClaims(value: string): string[] {
  const nonDialogueText = stripDialogueLines(value);
  return [...nonDialogueText.matchAll(/["“”]([^"“”]{8,})["“”]/g)]
    .map((match) => match[1]?.trim())
    .filter((entry): entry is string => Boolean(entry));
}

/**
 * Counts distinct primary CTA asks while allowing ColdIQ closing patterns:
 * - A single P.S. question ("P.S: What tool would you add?")
 * - A comment gate with a connection note ("Comment STACK and make sure we're connected so I can DM it")
 * Flags true CTA stacking (3+ distinct asks, or non-empty CTA when ctaType is "none").
 */
function hasStackedCtas(cta: string, ctaType: GenerationPlanV2["execution"]["ctaType"]): boolean {
  const trimmed = cta.trim();
  if (!trimmed) return false;
  if (ctaType === "none") return true;

  const questionCount = (trimmed.match(/\?/g) ?? []).length;
  if (questionCount > 2) return true;

  // For comment_gate, "comment X ... DM it to you" is one unified delivery ask.
  const textToScan =
    ctaType === "comment_gate"
      ? trimmed.replace(/\b(?:so i can|i'll|i will)\s+(?:dm|message|send)\b/gi, "")
      : trimmed;

  const imperativeMatches =
    textToScan.match(
      /\b(comment|follow|subscribe|download|book|dm|message|reply|share|save|bookmark|repost)\b/gi,
    ) ?? [];
  const distinctImperatives = new Set(
    imperativeMatches.map((match) => match.toLowerCase()),
  );

  // Allow up to 2 complementary actions (e.g. "Save this... Repost if..." or "P.S: ...? Drop a comment").
  return questionCount + distinctImperatives.size > 2;
}

const FABRICATED_EXPERIMENT_CLAIM =
  /\b(?:(?:we|i)(?:(?:'|’)ve|\s+have)?\s+(?:tested|ran|run|built|shipped|helped\s+\d+|seen\s+this\s+with\s+clients)|in\s+(?:my|our)\s+experience\s+with\s+clients)\b/i;

export function runDeterministicPostChecks(input: {
  finalPost: string;
  cta: string;
  plan: GenerationPlanV2;
  approvedProof: unknown;
  selectedSource: unknown;
  phrasesToAvoid: unknown;
  bannedTopics: unknown;
  selectedResource?: unknown;
  /**
   * User-authored ICP text from business context. Numbers here (ARR bands,
   * headcount ranges) are descriptors, not performance claims. Only the saved
   * value is trusted — never the plan's LLM-written targetIcp, which would let
   * the model authorize its own numbers.
   */
  primaryIcp?: string | null;
}): DeterministicCheckIssue[] {
  const issues: DeterministicCheckIssue[] = [];
  const lowerPost = input.finalPost.toLowerCase();

  for (const pattern of INTERNAL_SCAFFOLDING_PATTERNS) {
    if (lowerPost.includes(pattern)) {
      issues.push({
        code: "internal_scaffolding",
        detail: `Internal planning label found: ${pattern}`,
      });
    }
  }

  for (const phrase of normalizedTerms(input.phrasesToAvoid)) {
    if (lowerPost.includes(phrase)) {
      issues.push({ code: "banned_phrase", detail: `Avoided phrase found: ${phrase}` });
    }
  }

  for (const topic of normalizedTerms(input.bannedTopics)) {
    if (lowerPost.includes(topic)) {
      issues.push({ code: "banned_topic", detail: `Banned topic found: ${topic}` });
    }
  }

  const evidenceText = stringsFromUnknown({
    approvedProof: input.approvedProof,
    selectedSource: input.selectedSource,
  }).join(" ");
  const allowedNumbers = numericTokens(
    `${evidenceText} ${input.primaryIcp ?? ""}`,
  );

  for (const token of numericTokens(input.finalPost)) {
    if (!allowedNumbers.has(token)) {
      issues.push({
        code: "unsupported_numeric_claim",
        detail: `Numeric claim is not present in approved evidence: ${token}`,
      });
    }
  }

  const lowerEvidence = evidenceText.toLowerCase();
  for (const quote of quotedClaims(input.finalPost)) {
    if (!lowerEvidence.includes(quote.toLowerCase())) {
      issues.push({
        code: "unsupported_quote",
        detail: "Quoted language is not present in approved evidence.",
      });
    }
  }

  if (hasStackedCtas(input.cta, input.plan.execution.ctaType)) {
    issues.push({
      code: "excessive_cta",
      detail: "The closing contains stacked unrelated asks or conflicts with CTA type none.",
    });
  }

  if (!generationPlanV2Schema.safeParse(input.plan).success) {
    issues.push({
      code: "invalid_taxonomy",
      detail: "The generation plan contains an invalid taxonomy value.",
    });
  }

  // Tuned for ColdIQ first-person voice: allow first-person opinions/framing
  // ("I think", "Here's my take", "I'd test") on non-experience sources, while
  // still blocking fabricated lived client experiments or personal test claims.
  if (
    (input.plan.sourceMode === "trend_card" ||
      input.plan.sourceMode === "research_brief" ||
      input.plan.sourceMode === "profile_led") &&
    FABRICATED_EXPERIMENT_CLAIM.test(input.finalPost)
  ) {
    issues.push({
      code: "source_mode_drift",
      detail:
        "This source mode allows first-person POV, but cannot fabricate lived client experiments or tests.",
    });
  }

  const selectedResource =
    input.selectedResource &&
    typeof input.selectedResource === "object" &&
    !Array.isArray(input.selectedResource)
      ? (input.selectedResource as Record<string, unknown>)
      : null;
  const resourceId =
    typeof selectedResource?.id === "string" ? selectedResource.id : null;
  const keyword =
    typeof selectedResource?.keyword === "string"
      ? selectedResource.keyword.trim()
      : "";
  const isCommentGate = input.plan.execution.ctaType === "comment_gate";
  const isTemplateD =
    input.plan.execution.postStructure === "comment_gated_lead_magnet";
  const isResourcePost =
    input.plan.execution.contentArchetype === "resource_post";
  const needsResource = isCommentGate || isTemplateD || isResourcePost;
  const resourcePairingIsValid = !needsResource
    ? input.plan.execution.resourceId === null
    : isCommentGate &&
      Boolean(input.plan.execution.resourceId) &&
      resourceId === input.plan.execution.resourceId &&
      keyword.length > 0 &&
      input.cta.toLowerCase().includes(keyword.toLowerCase());

  if (!resourcePairingIsValid) {
    issues.push({
      code: "invalid_resource_post",
      detail:
        "Resource-post, comment-gate, selected-resource, and keyword requirements do not match.",
    });
  }

  return issues;
}
