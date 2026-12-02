export const SOURCE_MODES = [
  "founder_experience",
  "trend_card",
  "trend_reaction",
  "content_resource",
  "profile_led",
  "custom_upload",
  "research_brief",
] as const;

export const ALLOCATION_BUCKETS = [
  "experience",
  "asset",
  "evergreen",
  "news",
] as const;

export const CONTENT_GOALS = [
  "audience_growth",
  "lead_gen",
  "thought_leadership",
  "employer_brand",
] as const;

export const ENGAGEMENT_TIERS = ["S", "A", "B", "C"] as const;

export const FUNNEL_STAGES = [
  "Discovery",
  "Depth",
  "Authority",
  "Commercial",
] as const;

export const POST_TYPES = [
  "framework",
  "case_study",
  "contrarian_take",
  "how_to",
  "teardown",
  "listicle",
  "story",
  "lead_magnet_offer",
] as const;

export const ANGLE_TYPES = [
  "diagnostic",
  "myth_correction",
  "framework",
  "checklist",
  "process_breakdown",
  "before_after",
  "mistake_lesson",
  "objection_handling",
  "cost_of_inaction",
  "decision_criteria",
  "comparison",
  "case_example",
  "trend_take",
  "operator_pov",
  "faq_answer",
] as const;

export const CONTENT_ARCHETYPES = [
  "narrative_insight",
  "framework_post",
  "behind_the_build",
  "contrarian_take",
  "data_backed_observation",
  "resource_post",
] as const;

/** ColdIQ 5 Post Structure Templates (A–E). */
export const POST_STRUCTURES = [
  "comprehensive_breakdown",
  "listicle",
  "case_study_before_after",
  "comment_gated_lead_magnet",
  "conversational_story",
] as const;

/** ColdIQ 5 core + 2 reference Body Frameworks. */
export const BODY_FRAMEWORKS = [
  "aida",
  "pas",
  "bab",
  "mistake_lesson",
  "contrarian_take",
  "one_thing",
  "listicle_with_depth",
] as const;

/** ColdIQ 8 Hook Formulas. */
export const HOOK_TYPES = [
  "specific_result",
  "myth_buster",
  "listicle_tease",
  "before_after",
  "curiosity_gap",
  "social_proof",
  "direct_address",
  "controversial_take",
] as const;

/** ColdIQ Goal-matched CTAs & Closing Patterns. */
export const CTA_TYPES = [
  "save_prompt",
  "comment_prompt",
  "follow_prompt",
  "dm_prompt",
  "link_in_comments",
  "comment_gate",
  "ps_question",
  "continuation_tease",
  "none",
] as const;

export const RESOURCE_TYPES = [
  "guide",
  "template",
  "checklist",
  "framework",
  "report",
  "worksheet",
  "tool",
  "other",
] as const;

export const RECOMMENDED_FORMATS = [
  "text",
  "carousel",
  "video",
  "poll",
  "newsletter",
] as const;

export const CREDIBILITY_BASES = [
  "founder_experience",
  "approved_proof",
  "positioning",
  "market_signal",
  "combined",
] as const;

export const CREDIBILITY_STRENGTHS = [
  "strong",
  "moderate",
  "limited",
] as const;

export type SourceMode = (typeof SOURCE_MODES)[number];
export type AllocationBucket = (typeof ALLOCATION_BUCKETS)[number];
export type ContentGoal = (typeof CONTENT_GOALS)[number];
export type EngagementTier = (typeof ENGAGEMENT_TIERS)[number];
export type FunnelStage = (typeof FUNNEL_STAGES)[number];
export type PostType = (typeof POST_TYPES)[number];
export type AngleType = (typeof ANGLE_TYPES)[number];
export type ContentArchetype = (typeof CONTENT_ARCHETYPES)[number];
export type PostStructure = (typeof POST_STRUCTURES)[number];
export type BodyFramework = (typeof BODY_FRAMEWORKS)[number];
export type HookType = (typeof HOOK_TYPES)[number];
export type CtaType = (typeof CTA_TYPES)[number];
export type ResourceType = (typeof RESOURCE_TYPES)[number];
export type RecommendedFormat = (typeof RECOMMENDED_FORMATS)[number];
export type CredibilityBasis = (typeof CREDIBILITY_BASES)[number];
export type CredibilityStrength = (typeof CREDIBILITY_STRENGTHS)[number];

/** Maps ColdIQ Content Goal to the legacy DB funnel_stage check constraint. */
export const CONTENT_GOAL_TO_FUNNEL_STAGE: Record<ContentGoal, FunnelStage> = {
  audience_growth: "Discovery",
  employer_brand: "Depth",
  thought_leadership: "Authority",
  lead_gen: "Commercial",
};

export const FUNNEL_STAGE_TO_CONTENT_GOAL: Record<FunnelStage, ContentGoal> = {
  Discovery: "audience_growth",
  Depth: "employer_brand",
  Authority: "thought_leadership",
  Commercial: "lead_gen",
};

/** Maps ColdIQ Templates A–E to the legacy DB post_type check constraint. */
export const POST_STRUCTURE_TO_POST_TYPE: Record<PostStructure, PostType> = {
  comprehensive_breakdown: "framework",
  listicle: "listicle",
  case_study_before_after: "case_study",
  comment_gated_lead_magnet: "lead_magnet_offer",
  conversational_story: "story",
};

export const CONTENT_GOAL_LABELS: Record<ContentGoal, string> = {
  audience_growth: "Audience Growth",
  lead_gen: "Lead Gen",
  thought_leadership: "Thought Leadership",
  employer_brand: "Employer Brand",
};

export const POST_STRUCTURE_LABELS: Record<PostStructure, string> = {
  comprehensive_breakdown: "Template A — Comprehensive Breakdown",
  listicle: "Template B — Listicle Framework",
  case_study_before_after: "Template C — Case Study / Before-After",
  comment_gated_lead_magnet: "Template D — Comment-Gated Lead Magnet",
  conversational_story: "Template E — Conversational Story",
};
