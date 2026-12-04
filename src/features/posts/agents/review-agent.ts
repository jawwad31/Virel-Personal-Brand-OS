import "server-only";
import { getLlmModel } from "@/lib/llm/config";

import {
  qaResultSchema,
  type GenerationPlanV2,
  type QaResult,
} from "@/lib/ai/playbooks/contracts";
import type { DeterministicCheckIssue } from "@/lib/ai/playbooks/deterministic-checks";
import { loadReviewPlaybook } from "@/lib/ai/playbooks/loader";
import { writeLlmLog } from "@/lib/llm/log";
import {
  getOpenRouterConfig,
  requestStructuredCompletion,
} from "@/lib/openrouter/client";

import type {
  ContentAgentBusinessContext,
  ContentAgentIdeaContext,
  ContentAgentSourceContext,
  GeneratedPostDraft,
} from "./content-agent";

export const REVIEW_AGENT_FEATURE = "content_review_agent";

const QA_JSON_SCHEMA = {
  type: "object",
  properties: {
    verdict: { type: "string", enum: ["pass", "revised", "blocked"] },
    finalPost: { type: ["string", "null"] },
    finalCta: { type: "string" },
    proofNotes: { type: "string" },
    riskNotes: { type: "string" },
    checks: {
      type: "object",
      properties: {
        hookStrength: { type: "string", enum: ["pass", "fail"] },
        storytelling: { type: "string", enum: ["pass", "fail"] },
        originality: { type: "string", enum: ["pass", "fail"] },
        voiceAndFormatting: { type: "string", enum: ["pass", "fail"] },
        ctaFit: { type: "string", enum: ["pass", "fail"] },
        readability: { type: "string", enum: ["pass", "fail"] },
        linkedinNative: { type: "string", enum: ["pass", "fail"] },
        checklistPass: { type: "string", enum: ["pass", "fail"] },
      },
      required: [
        "hookStrength",
        "storytelling",
        "originality",
        "voiceAndFormatting",
        "ctaFit",
        "readability",
        "linkedinNative",
        "checklistPass",
      ],
      additionalProperties: false,
    },
    checklistScore: { type: "integer" },
    issues: { type: "array", items: { type: "string" } },
    revisionsMade: { type: "array", items: { type: "string" } },
    formatRecommendation: {
      type: ["object", "null"],
      properties: {
        primaryFormat: {
          type: "string",
          enum: ["text", "carousel", "video", "poll", "newsletter"],
        },
        alternativeFormats: {
          type: "array",
          items: {
            type: "string",
            enum: ["text", "carousel", "video", "poll", "newsletter"],
          },
          maxItems: 2,
        },
        rationale: { type: "string" },
        adaptationNotes: { type: "array", items: { type: "string" } },
      },
      required: [
        "primaryFormat",
        "alternativeFormats",
        "rationale",
        "adaptationNotes",
      ],
      additionalProperties: false,
    },
  },
  required: [
    "verdict",
    "finalPost",
    "finalCta",
    "proofNotes",
    "riskNotes",
    "checks",
    "checklistScore",
    "issues",
    "revisionsMade",
    "formatRecommendation",
  ],
  additionalProperties: false,
} as const;

export async function buildReviewPrompt(input: {
  businessContext: ContentAgentBusinessContext;
  idea: ContentAgentIdeaContext;
  sourceContext: ContentAgentSourceContext;
  plan: GenerationPlanV2;
  draft: GeneratedPostDraft;
  deterministicIssues: DeterministicCheckIssue[];
  priorQa?: QaResult;
}): Promise<{ system: string; user: string }> {
  const playbook = await loadReviewPlaybook(input.plan);
  return {
    system: [
      "You are the independent Senior-Editor QA Agent for Virel using the ColdIQ LinkedIn Content methodology.",
      "Follow the ColdIQ playbook and 13-item Pre-Publish Checklist below as binding editorial review criteria.",
      playbook,
      "Your job is EDITORIAL CRAFT ONLY: judge hook strength (<210 chars, scroll-stop power), storytelling & narrative tension, originality, ColdIQ voice & mobile formatting (1-2 sentence paragraphs, rhythm, arrows/dashes/emoji headers where helpful), Goal-matched CTA, and confirm it reads like a sharp LinkedIn post — NOT a newsletter or release note.",
      "Do NOT perform a separate factual research audit; deterministic_findings already enforce numeric, banned-phrase, banned-topic, scaffolding, and resource-keyword guardrails. Resolve every deterministic finding cleanly without fabricating stats or stories.",
      "Score checklistScore from 0 to 13 against the ColdIQ 13-item Pre-Publish Checklist.",
      ...(input.priorQa
        ? [
            "This is a corrective pass. The supplied draft is the version you already reviewed and returned; deterministic_findings apply to this exact draft, not to any earlier version.",
            "Resolve every finding by tightening or revising language already present in this draft. Do not reintroduce an issue that prior_qa already fixed.",
          ]
        : []),
      "For pass or revised, finalPost must contain the complete publishable LinkedIn post.",
      "finalCta must contain only the final CTA/closing ask, or an empty string when CTA type is none.",
      "For blocked, finalPost must be null, finalCta must be empty, and formatRecommendation must be null.",
      "For pass or revised, return one ColdIQ formatRecommendation using ColdIQ format performance guidelines (carousel 2.5-3.5x reach, text-only for stories, native video 30-90s, poll sparingly, newsletter for deep dives, external links in first comment).",
      "EDITORIAL CRAFT RULES TO ENFORCE:",
      "- NEVER add or keep robotic meta-disclaimers inside the post copy (e.g. 'this is a proposed practice, not a proven playbook', 'none of this is a measured result', 'this is not a case study'). Strip any such disclaimer during revision while keeping natural practitioner framing ('Here's the check I'd run').",
      "- NEVER add or keep self-undermining labels like 'illustrative', 'hypothetical', 'illustrative example', or 'for illustration only' in the post copy. Strip them cleanly while keeping the teaching scenario natural and authoritative.",
      "- If reacting to an article or third-party author, credit them ONCE cleanly near the start and remove repetitive name-drops later in the post.",
      "- Remove orphaned downward finger emojis (👇) on standalone Save or Follow CTAs; keep 👇 only when pointing readers into the comments.",
      "Return strict JSON only.",
    ].join("\n\n"),
    user: JSON.stringify({
      business_context: input.businessContext,
      content_idea: input.idea,
      generation_plan: input.plan,
      selected_source: input.sourceContext,
      draft: input.draft,
      deterministic_findings: input.deterministicIssues,
      prior_qa: input.priorQa ?? null,
    }),
  };
}

export async function runReviewAgent(input: {
  clientId: string;
  userId: string;
  businessContext: ContentAgentBusinessContext;
  idea: ContentAgentIdeaContext;
  sourceContext: ContentAgentSourceContext;
  plan: GenerationPlanV2;
  draft: GeneratedPostDraft;
  deterministicIssues: DeterministicCheckIssue[];
  priorQa?: QaResult;
}): Promise<
  | { ok: true; qa: QaResult }
  | { ok: false; reason: "not_configured" | "error" }
> {
  const config = getOpenRouterConfig("LLM_REVIEW_MODEL");

  if (!config) {
    await writeLlmLog({
      clientId: input.clientId,
      userId: input.userId,
      provider: "openrouter",
      model: getLlmModel("review"),
      feature: REVIEW_AGENT_FEATURE,
      status: "error",
      errorType: "not_configured",
    });
    return { ok: false, reason: "not_configured" };
  }

  const prompt = await buildReviewPrompt(input);
  const result = await requestStructuredCompletion(
    config,
    [
      { role: "system", content: prompt.system },
      { role: "user", content: prompt.user },
    ],
    qaResultSchema,
    QA_JSON_SCHEMA,
    "content-review-v3",
    { timeoutMs: 90_000, maxTokens: 6_000, temperature: 0.15 },
    input.clientId,
    input.userId,
    REVIEW_AGENT_FEATURE,
  );

  if (!result.ok) {
    console.error("[review-agent] runReviewAgent LLM error", {
      errorType: result.errorType,
      model: config.model,
    });
    return { ok: false, reason: "error" };
  }
  const qa: QaResult = { ...result.data };

  if (qa.verdict === "blocked") {
    if (qa.finalPost !== null || qa.finalCta !== "" || qa.formatRecommendation !== null) {
      console.warn("[review-agent] normalizing blocked QA payload shape");
      qa.finalPost = null;
      qa.finalCta = "";
      qa.formatRecommendation = null;
    }
    return { ok: true, qa };
  }

  if (!qa.finalPost || !qa.finalPost.trim()) {
    console.warn("[review-agent] non-blocked QA returned empty finalPost; falling back to draft body");
    qa.finalPost = input.draft.body;
  }

  if (!qa.finalPost || !qa.finalPost.trim()) {
    console.error("[review-agent] finalPost and draft body are both empty");
    return { ok: false, reason: "error" };
  }

  if (qa.formatRecommendation === null) {
    console.warn("[review-agent] non-blocked QA returned null formatRecommendation; using text default");
    qa.formatRecommendation = {
      primaryFormat: "text",
      alternativeFormats: [],
      rationale: "Text post fits this draft.",
      adaptationNotes: [],
    };
  }

  if (qa.finalCta.length > 0 && !qa.finalPost.includes(qa.finalCta)) {
    const trimmedCta = qa.finalCta.trim();
    if (trimmedCta.length > 0 && qa.finalPost.includes(trimmedCta)) {
      qa.finalCta = trimmedCta;
    } else {
      console.warn("[review-agent] finalCta did not verbatim-match finalPost; clearing finalCta instead of failing");
      qa.finalCta = "";
    }
  }

  return { ok: true, qa };
}
