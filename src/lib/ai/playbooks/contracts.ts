import { z } from "zod";

import {
  ALLOCATION_BUCKETS,
  ANGLE_TYPES,
  BODY_FRAMEWORKS,
  CONTENT_ARCHETYPES,
  CONTENT_GOAL_TO_FUNNEL_STAGE,
  CONTENT_GOALS,
  CTA_TYPES,
  ENGAGEMENT_TIERS,
  FUNNEL_STAGES,
  HOOK_TYPES,
  POST_STRUCTURE_TO_POST_TYPE,
  POST_STRUCTURES,
  POST_TYPES,
  RECOMMENDED_FORMATS,
  SOURCE_MODES,
  type BodyFramework,
  type CtaType,
  type HookType,
} from "./taxonomies";

export const GENERATION_PLAN_VERSION = 3 as const;

const boundedString = (max: number) => z.string().trim().min(1).max(max);

export const hookOptionSchema = z.object({
  hook: boundedString(400),
  formula: z.enum(HOOK_TYPES),
  charCount: z.number().int().min(1).max(500),
});

export type HookOption = z.infer<typeof hookOptionSchema>;

export const schedulingSuggestionSchema = z.object({
  bestWindow: boundedString(240),
  goldenHourPlan: z.array(boundedString(300)).min(1).max(8),
});

export type SchedulingSuggestion = z.infer<typeof schedulingSuggestionSchema>;

export const VISUAL_FORMATS = ["single_image", "carousel", "gif"] as const;
export type VisualFormat = (typeof VISUAL_FORMATS)[number];

export const carouselSlidePromptSchema = z.object({
  slideNumber: z.number().int().min(1).max(12),
  slideTitle: boundedString(160),
  prompt: boundedString(3500),
});

export type CarouselSlidePrompt = z.infer<typeof carouselSlidePromptSchema>;

export const graphicDesignBriefSchema = z.object({
  visualFormat: z.enum(VISUAL_FORMATS).optional(),
  formatRationale: boundedString(400).optional(),
  visualType: boundedString(120),
  dimensions: boundedString(120),
  scene: boundedString(1000),
  background: boundedString(600),
  typography: boundedString(600),
  elements: z.array(boundedString(400)).min(1).max(10),
  palette: boundedString(400),
  prompt: boundedString(3500),
  carouselSlides: z.array(carouselSlidePromptSchema).max(12).optional(),
});

export type GraphicDesignBrief = z.infer<typeof graphicDesignBriefSchema>;

export const generatedGraphicRecordSchema = z.object({
  id: z.string().uuid(),
  prompt: z.string(),
  model: z.string(),
  storagePath: z.string(),
  mimeType: z.string().default("image/png"),
  slideNumber: z.number().int().min(1).max(12).nullable().optional(),
  visualFormat: z.enum(VISUAL_FORMATS).optional(),
  createdAt: z.string(),
});

export type GeneratedGraphicRecord = z.infer<typeof generatedGraphicRecordSchema>;

export const generationPlanV2Schema = z
  .object({
    sourceMode: z.enum(SOURCE_MODES),
    strategy: z.object({
      contentGoal: z.enum(CONTENT_GOALS).default("thought_leadership"),
      engagementTier: z.enum(ENGAGEMENT_TIERS).default("B"),
      contentPillar: z.string().trim().max(500).optional(),
      targetIcp: boundedString(500),
      currentBelief: z.string().trim().max(700).default(""),
      desiredBelief: z.string().trim().max(700).default(""),
      coreArgument: boundedString(900),
      primarySourceAnchor: boundedString(900),
      proofToUse: z.array(boundedString(700)).max(12),
      angleType: z.enum(ANGLE_TYPES).default("operator_pov"),
      riskNotes: z.array(boundedString(700)).max(12),
      readiness: z.enum(["ready", "blocked"]),
    }),
    execution: z.object({
      contentArchetype: z.enum(CONTENT_ARCHETYPES).default("framework_post"),
      postStructure: z.enum(POST_STRUCTURES),
      bodyFramework: z.enum(BODY_FRAMEWORKS),
      hookType: z.enum(HOOK_TYPES),
      ctaType: z.enum(CTA_TYPES),
      argumentOutline: z.array(boundedString(700)).min(2).max(10),
      resourceId: z.string().uuid().nullable(),
    }),
    safety: z.object({
      allowedClaims: z.array(boundedString(700)).max(12),
      claimBoundaries: z.array(boundedString(700)).max(12),
    }),
    editorial: z
      .object({
        allocationBucket: z.enum(ALLOCATION_BUCKETS).default("experience"),
        postType: z.enum(POST_TYPES).default("framework"),
        funnelStage: z.enum(FUNNEL_STAGES).default("Depth"),
        contentGoal: z.enum(CONTENT_GOALS).optional(),
        intendedReader: boundedString(500).optional(),
        primaryTakeaway: boundedString(700).optional(),
        contentPillar: boundedString(500).optional(),
      })
      .optional(),
  })
  .superRefine((plan, context) => {
    const isCommentGate = plan.execution.ctaType === "comment_gate";
    const isTemplateD = plan.execution.postStructure === "comment_gated_lead_magnet";
    const isResourcePost = plan.execution.contentArchetype === "resource_post";
    const hasResource = plan.execution.resourceId !== null;

    if (isCommentGate && !hasResource) {
      context.addIssue({
        code: "custom",
        path: ["execution"],
        message: "comment_gate requires an approved Content Resource (resourceId).",
      });
    }
    if (isTemplateD && !isCommentGate) {
      context.addIssue({
        code: "custom",
        path: ["execution"],
        message: "comment_gated_lead_magnet (Template D) must use comment_gate CTA.",
      });
    }
    if (isResourcePost && (!isCommentGate || !hasResource)) {
      context.addIssue({
        code: "custom",
        path: ["execution"],
        message:
          "resource_post requires comment_gate and a selected approved resourceId.",
      });
    }
    if (hasResource && !isCommentGate) {
      context.addIssue({
        code: "custom",
        path: ["execution"],
        message: "resourceId can only be selected when using comment_gate.",
      });
    }
  });

export type GenerationPlanV2 = z.infer<typeof generationPlanV2Schema>;

export const strategyOverridesSchema = z
  .object({
    contentGoal: z.enum(CONTENT_GOALS).optional(),
    angleType: z.enum(ANGLE_TYPES).optional(),
    postStructure: z.enum(POST_STRUCTURES).optional(),
    ctaType: z.enum(CTA_TYPES).optional(),
    resourceId: z.string().uuid().optional(),
    postType: z.enum(POST_TYPES).optional(),
    funnelStage: z.enum(FUNNEL_STAGES).optional(),
    intendedReader: boundedString(500).optional(),
    primaryTakeaway: boundedString(700).optional(),
    contentPillar: boundedString(500).optional(),
  })
  .strict();

export type StrategyOverrides = z.infer<typeof strategyOverridesSchema>;

export const qaVerdicts = ["pass", "revised", "blocked"] as const;

export const formatRecommendationSchema = z
  .object({
    primaryFormat: z.enum(RECOMMENDED_FORMATS),
    alternativeFormats: z.array(z.enum(RECOMMENDED_FORMATS)).max(2),
    rationale: boundedString(900),
    adaptationNotes: z.array(boundedString(700)).max(8),
  })
  .superRefine((recommendation, context) => {
    const alternatives = recommendation.alternativeFormats;
    if (new Set(alternatives).size !== alternatives.length) {
      context.addIssue({
        code: "custom",
        path: ["alternativeFormats"],
        message: "Alternative formats must be unique.",
      });
    }
    if (alternatives.includes(recommendation.primaryFormat)) {
      context.addIssue({
        code: "custom",
        path: ["alternativeFormats"],
        message: "Alternative formats must exclude the primary format.",
      });
    }
  });

export type FormatRecommendation = z.infer<typeof formatRecommendationSchema>;

export const qaResultSchema = z.object({
  verdict: z.enum(qaVerdicts),
  finalPost: z.string().trim().min(1).max(12_000).nullable(),
  finalCta: z.string().trim().max(700),
  proofNotes: boundedString(1800),
  riskNotes: boundedString(1800),
  checks: z.object({
    hookStrength: z.enum(["pass", "fail"]),
    storytelling: z.enum(["pass", "fail"]),
    originality: z.enum(["pass", "fail"]),
    voiceAndFormatting: z.enum(["pass", "fail"]),
    ctaFit: z.enum(["pass", "fail"]),
    readability: z.enum(["pass", "fail"]),
    linkedinNative: z.enum(["pass", "fail"]),
    checklistPass: z.enum(["pass", "fail"]),
  }),
  checklistScore: z.number().int().min(0).max(13).optional(),
  issues: z.array(boundedString(700)).max(20),
  revisionsMade: z.array(boundedString(700)).max(20),
  formatRecommendation: formatRecommendationSchema.nullable(),
});

export type QaResult = z.infer<typeof qaResultSchema>;

export function applyStrategyOverrides(
  plan: GenerationPlanV2,
  overrides: StrategyOverrides,
): GenerationPlanV2 {
  const execution = { ...plan.execution };
  if (overrides.postStructure) {
    execution.postStructure = overrides.postStructure;
    if (overrides.postStructure === "comment_gated_lead_magnet") {
      execution.ctaType = "comment_gate";
      execution.contentArchetype = "resource_post";
    }
  }
  if (overrides.ctaType) {
    execution.ctaType = overrides.ctaType;
    if (overrides.ctaType !== "comment_gate") {
      execution.resourceId = null;
      if (execution.contentArchetype === "resource_post") {
        execution.contentArchetype = "framework_post";
      }
      if (execution.postStructure === "comment_gated_lead_magnet") {
        execution.postStructure = "listicle";
      }
    }
  }
  if (overrides.resourceId) {
    execution.resourceId = overrides.resourceId;
  }

  if (execution.ctaType === "comment_gate" || execution.resourceId) {
    execution.contentArchetype = "resource_post";
    execution.ctaType = "comment_gate";
    if (!execution.resourceId) {
      throw new Error("Comment-gated posts require a selected approved resource.");
    }
  } else if (execution.contentArchetype === "resource_post") {
    throw new Error("Resource posts require a selected resource and comment gate.");
  }

  const contentGoal =
    overrides.contentGoal ?? plan.strategy.contentGoal ?? "thought_leadership";
  const mappedPostType =
    overrides.postType ??
    POST_STRUCTURE_TO_POST_TYPE[execution.postStructure] ??
    "framework";
  const mappedFunnelStage =
    overrides.funnelStage ?? CONTENT_GOAL_TO_FUNNEL_STAGE[contentGoal];

  const editorial = plan.editorial
    ? { ...plan.editorial }
    : {
        allocationBucket: "experience" as const,
        postType: mappedPostType,
        funnelStage: mappedFunnelStage,
        contentGoal,
        intendedReader: overrides.intendedReader,
        primaryTakeaway: overrides.primaryTakeaway,
        contentPillar: overrides.contentPillar ?? plan.strategy.contentPillar,
      };

  if (overrides.postType) editorial.postType = overrides.postType;
  if (overrides.funnelStage) editorial.funnelStage = overrides.funnelStage;
  if (overrides.contentGoal) {
    editorial.contentGoal = overrides.contentGoal;
    if (!overrides.funnelStage) {
      editorial.funnelStage = CONTENT_GOAL_TO_FUNNEL_STAGE[overrides.contentGoal];
    }
  }
  if (overrides.intendedReader) editorial.intendedReader = overrides.intendedReader;
  if (overrides.primaryTakeaway) editorial.primaryTakeaway = overrides.primaryTakeaway;
  if (overrides.contentPillar) editorial.contentPillar = overrides.contentPillar;

  return generationPlanV2Schema.parse({
    ...plan,
    strategy: {
      ...plan.strategy,
      contentGoal,
      contentPillar: overrides.contentPillar ?? plan.strategy.contentPillar,
      angleType: overrides.angleType ?? plan.strategy.angleType,
    },
    execution,
    editorial,
  });
}

const LEGACY_HOOK_MAP: Record<string, HookType> = {
  declarative_pov: "controversial_take",
  diagnostic: "curiosity_gap",
  belief_crack: "myth_buster",
  stakes: "direct_address",
};

const LEGACY_FRAMEWORK_MAP: Record<string, BodyFramework> = {
  contrarian_reframe: "contrarian_take",
};

const LEGACY_CTA_MAP: Record<string, CtaType> = {
  diagnostic_close: "save_prompt",
  pov_close: "none",
  specific_question: "comment_prompt",
  utility_close: "save_prompt",
  open_door: "dm_prompt",
};

export function adaptGenerationPlan(rawPlan: unknown): GenerationPlanV2 | null {
  if (!rawPlan || typeof rawPlan !== "object") return null;
  const p = rawPlan as Record<string, unknown>;
  const rawExecution =
    p.execution && typeof p.execution === "object"
      ? (p.execution as Record<string, unknown>)
      : null;
  const rawStrategy =
    p.strategy && typeof p.strategy === "object"
      ? (p.strategy as Record<string, unknown>)
      : null;

  const normalizedExecution = rawExecution
    ? {
        ...rawExecution,
        hookType:
          typeof rawExecution.hookType === "string" &&
          rawExecution.hookType in LEGACY_HOOK_MAP
            ? LEGACY_HOOK_MAP[rawExecution.hookType]
            : rawExecution.hookType,
        bodyFramework:
          typeof rawExecution.bodyFramework === "string" &&
          rawExecution.bodyFramework in LEGACY_FRAMEWORK_MAP
            ? LEGACY_FRAMEWORK_MAP[rawExecution.bodyFramework]
            : rawExecution.bodyFramework,
        ctaType:
          typeof rawExecution.ctaType === "string" &&
          rawExecution.ctaType in LEGACY_CTA_MAP
            ? LEGACY_CTA_MAP[rawExecution.ctaType]
            : rawExecution.ctaType,
      }
    : rawExecution;

  const normalizedStrategy = rawStrategy
    ? {
        contentGoal: "thought_leadership",
        engagementTier: "B",
        ...rawStrategy,
      }
    : rawStrategy;

  const withEditorial = {
    ...p,
    strategy: normalizedStrategy,
    execution: normalizedExecution,
    editorial: p.editorial ?? {
      allocationBucket: "experience",
      postType: "framework",
      funnelStage: "Depth",
    },
  };
  const parsed = generationPlanV2Schema.safeParse(withEditorial);
  if (parsed.success) return parsed.data;

  const fallback = generationPlanV2Schema.safeParse(rawPlan);
  if (fallback.success) return fallback.data;

  return null;
}

export function isCompatibleGenerationPlan(
  value: unknown,
  sourceMode: string,
  version: number | null,
): value is GenerationPlanV2 {
  const parsed = generationPlanV2Schema.safeParse(value);
  return (
    version === GENERATION_PLAN_VERSION &&
    parsed.success &&
    parsed.data.sourceMode === sourceMode
  );
}

export const GENERATION_PLAN_JSON_SCHEMA = {
  type: "object",
  properties: {
    sourceMode: { type: "string", enum: [...SOURCE_MODES] },
    strategy: {
      type: "object",
      properties: {
        contentGoal: { type: "string", enum: [...CONTENT_GOALS] },
        engagementTier: { type: "string", enum: [...ENGAGEMENT_TIERS] },
        contentPillar: { type: "string" },
        targetIcp: { type: "string" },
        currentBelief: { type: "string" },
        desiredBelief: { type: "string" },
        coreArgument: { type: "string" },
        primarySourceAnchor: { type: "string" },
        proofToUse: { type: "array", items: { type: "string" } },
        angleType: { type: "string", enum: [...ANGLE_TYPES] },
        riskNotes: { type: "array", items: { type: "string" } },
        readiness: { type: "string", enum: ["ready", "blocked"] },
      },
      required: [
        "contentGoal",
        "engagementTier",
        "contentPillar",
        "targetIcp",
        "currentBelief",
        "desiredBelief",
        "coreArgument",
        "primarySourceAnchor",
        "proofToUse",
        "angleType",
        "riskNotes",
        "readiness",
      ],
      additionalProperties: false,
    },
    execution: {
      type: "object",
      properties: {
        contentArchetype: { type: "string", enum: [...CONTENT_ARCHETYPES] },
        postStructure: { type: "string", enum: [...POST_STRUCTURES] },
        bodyFramework: { type: "string", enum: [...BODY_FRAMEWORKS] },
        hookType: { type: "string", enum: [...HOOK_TYPES] },
        ctaType: { type: "string", enum: [...CTA_TYPES] },
        argumentOutline: { type: "array", items: { type: "string" } },
        resourceId: { type: ["string", "null"] },
      },
      required: [
        "contentArchetype",
        "postStructure",
        "bodyFramework",
        "hookType",
        "ctaType",
        "argumentOutline",
        "resourceId",
      ],
      additionalProperties: false,
    },
    safety: {
      type: "object",
      properties: {
        allowedClaims: { type: "array", items: { type: "string" } },
        claimBoundaries: { type: "array", items: { type: "string" } },
      },
      required: ["allowedClaims", "claimBoundaries"],
      additionalProperties: false,
    },
  },
  required: ["sourceMode", "strategy", "execution", "safety"],
  additionalProperties: false,
} as const;
