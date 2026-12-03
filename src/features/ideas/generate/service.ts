import "server-only";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { canAccessClient, canManageIdeas } from "@/lib/access/client-access";
import {
  runPlanningAgent,
  type GeneratedPlanningIdea,
  type PlanningBusinessContext,
  type PlanningMode,
  type PlanningResource,
  type PlanningSourceContext,
} from "@/features/ideas/agents/planning-agent";
import { writeAuditLog } from "@/lib/audit/log";
import { GENERATION_PLAN_VERSION } from "@/lib/ai/playbooks/contracts";
import {
  buildSelectedSourceHashValue,
  computeGenerationPlanInputHash,
} from "@/lib/ai/playbooks/plan-hash";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getServerUser } from "@/lib/supabase/session";
import {
  buildStrategyCompatibility,
  type StrategyCompatibility,
} from "@/lib/ai/playbooks/strategy-compatibility";

import { generateIdeasRequestSchema } from "./schemas";
import { loadProfileReferenceContext } from "@/features/documents/retrieval-service";

export type ServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string };

export type GeneratedIdeaRecord = {
  id: string;
  angle: string;
};

export type GenerateIdeasData = {
  mode: PlanningMode;
  sourceId: string;
  ideasCreated: number;
  ideas: GeneratedIdeaRecord[];
};

type AdminClient = ReturnType<typeof createAdminClient>;

type ClientContextRow = {
  industry: string | null;
  business_description: string | null;
  primary_icp: string | null;
  audience_understanding?: string | null;
  pain_points?: string | null;
  main_offer: string | null;
  commercial_details?: string | null;
  delivery_approach?: string | null;
  business_positioning?: string | null;
  business_messaging?: string | null;
  questions_and_doubts?: string | null;
  approved_proof: unknown;
  banned_topics: unknown;

  founder_name?: string | null;
  role_and_work?: string | null;
  personal_positioning?: string | null;
  personal_readers?: string | null;
  content_pillars?: unknown;
  principles?: string | null;
  profile_revision?: number | null;
};

type PlanningResourceRow = {
  id: string;
  title: string;
  resource_type: string;
  description: string | null;
  problem_solved: string | null;
  target_use_case: string | null;
  keyword: string;
};

type FounderExperienceRow = {
  id: string;
  title: string;
  what_happened: string | null;
  what_was_learned: string | null;
  what_changed: string | null;
  why_it_matters: string | null;
  entry_type: "work_log" | "trend_reaction";
  reaction_type: string | null;
  source_trend_card_id: string | null;
};

type TrendCardRow = {
  id: string;
  title: string;
  shift: string | null;
  why_it_matters: string | null;
  relevance_to_icp: string | null;
  content_angle: string | null;
  source_item_ids_json: unknown;
  confidence_score: number | null;
  founder_take: string | null;
  approved_for_ideas: boolean;
  week_of: string | null;
};

type SourceArticleRow = {
  id: string;
  title: string;
  summary: string | null;
  url: string;
  source_name: string | null;
  published_at: string | null;
};

type SourceLoadResult =
  | {
      ok: true;
      sourceContext: PlanningSourceContext;
      sourceIdsForIdea: string[];
      sourceTitle: string;
    }
  | { ok: false; failure: ServiceResult<never> };

const uuidSchema = z.string().uuid();

const AUTH_REQUIRED = {
  ok: false as const,
  code: "AUTH_REQUIRED",
  message: "You must be signed in to continue.",
};

const INVALID_INPUT = {
  ok: false as const,
  code: "VALIDATION_ERROR",
  message: "This idea source is not available.",
};

const NO_ACCESS = {
  ok: false as const,
  code: "FORBIDDEN",
  message: "You do not have access to this client.",
};

const WORKFLOW_FORBIDDEN = {
  ok: false as const,
  code: "FORBIDDEN",
  message: "You do not have permission to generate ideas for this Client Workspace.",
};

const SOURCE_NOT_AVAILABLE = {
  ok: false as const,
  code: "NOT_FOUND",
  message: "This idea source is not available.",
};

const TREND_CARD_NOT_APPROVED = {
  ok: false as const,
  code: "VALIDATION_ERROR",
  message: "This TrendCard must be approved for ideas first.",
};

const PLANNING_NOT_CONFIGURED = {
  ok: false as const,
  code: "UNKNOWN_ERROR",
  message: "AI planning is not configured.",
};

const GENERIC_FAILURE = {
  ok: false as const,
  code: "UNKNOWN_ERROR",
  message: "Could not generate ideas. Please try again.",
};

function sourceIdsFromJson(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (entry): entry is string => uuidSchema.safeParse(entry).success,
  );
}

function normalizeAngle(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

async function getBusinessContext(
  admin: AdminClient,
  clientId: string,
): Promise<PlanningBusinessContext | null> {
  const baseSelect =
    "industry, business_description, primary_icp, main_offer, approved_proof, banned_topics, audience_understanding, pain_points, commercial_details, delivery_approach, business_positioning, questions_and_doubts, founder_name, role_and_work, personal_positioning, personal_readers, content_pillars, principles, profile_revision";
  let res = await admin
    .from("clients")
    .select(`${baseSelect}, business_messaging`)
    .eq("id", clientId)
    .is("deleted_at", null)
    .maybeSingle<ClientContextRow>();

  if (res.error && (res.error.code === "42703" || /column/i.test(res.error.message))) {
    res = await admin
      .from("clients")
      .select(baseSelect)
      .eq("id", clientId)
      .is("deleted_at", null)
      .maybeSingle<ClientContextRow>();
  }

  const { data, error } = res;
  if (error || !data) return null;

  return {
    industry: data.industry,
    businessDescription: data.business_description,
    primaryIcp: data.primary_icp,
    audienceUnderstanding: data.audience_understanding ?? null,
    painPoints: data.pain_points ?? null,
    mainOffer: data.main_offer,
    commercialDetails: data.commercial_details ?? null,
    deliveryApproach: data.delivery_approach ?? null,
    businessPositioning: data.business_positioning ?? null,
    businessMessaging: data.business_messaging ?? null,
    questionsAndDoubts: data.questions_and_doubts ?? null,
    approvedProof: data.approved_proof,
    bannedTopics: data.banned_topics,

    founderName: data.founder_name ?? null,
    roleAndWork: data.role_and_work ?? null,
    personalPositioning: data.personal_positioning ?? null,
    personalReaders: data.personal_readers ?? null,
    contentPillars: data.content_pillars ?? [],
    principles: data.principles ?? null,
    profileRevision: typeof data.profile_revision === "number" ? data.profile_revision : 1,
  };
}

async function getApprovedPlanningResources(
  admin: AdminClient,
  clientId: string,
): Promise<PlanningResource[]> {
  const { data, error } = await admin
    .from("content_resources")
    .select(
      "id, title, resource_type, description, problem_solved, target_use_case, keyword",
    )
    .eq("client_id", clientId)
    .eq("active", true)
    .eq("comment_gate_approved", true)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .returns<PlanningResourceRow[]>();

  if (error || !data) return [];
  return data.map((row) => ({
    id: row.id,
    title: row.title,
    type: row.resource_type,
    description: row.description,
    problemSolved: row.problem_solved,
    targetUseCase: row.target_use_case,
    keyword: row.keyword,
  }));
}

async function isCommentGateEligible(
  admin: AdminClient,
  clientId: string,
): Promise<boolean> {
  // ColdIQ methodology places no 1-in-5 recent-post cap on comment-gated posts.
  void admin;
  void clientId;
  return true;
}

function containsMeaningfulValue(value: unknown): boolean {
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.some(containsMeaningfulValue);
  if (value && typeof value === "object") {
    return Object.values(value as Record<string, unknown>).some(
      containsMeaningfulValue,
    );
  }
  return false;
}

function textFromUnknown(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(textFromUnknown).join(" ");
  if (value && typeof value === "object") {
    return Object.values(value as Record<string, unknown>)
      .map(textFromUnknown)
      .join(" ");
  }
  return "";
}

function sourceField(
  context: PlanningSourceContext,
  field: string,
): unknown {
  return context.source[field];
}

function buildCompatibilityForSource(input: {
  businessContext: PlanningBusinessContext;
  sourceContext: PlanningSourceContext;
  resources: PlanningResource[];
  commentGateEligible: boolean;
}): StrategyCompatibility {
  const sourceText = textFromUnknown(input.sourceContext.source).toLowerCase();
  const approvedEvidenceText = textFromUnknown(
    input.businessContext.approvedProof,
  ).toLowerCase();
  const hasChangedState = containsMeaningfulValue(
    sourceField(input.sourceContext, "what_changed"),
  );
  const hasStartingState = containsMeaningfulValue(
    sourceField(input.sourceContext, "what_happened"),
  );

  return buildStrategyCompatibility({
    sourceMode: input.sourceContext.mode,
    hasDocumentedBeforeAfter:
      (hasStartingState && hasChangedState) ||
      (/\bbefore\b/.test(approvedEvidenceText) &&
        /\bafter\b/.test(approvedEvidenceText)),
    hasDocumentedResult:
      hasChangedState ||
      /(?:\d|%|\b(?:result|reduced|increased|improved|grew|saved|won|generated|cut|doubled)\b)/.test(
        approvedEvidenceText,
      ),
    hasDocumentedMistake:
      input.sourceContext.mode !== "trend_card" &&
      /\b(mistake|failed|failure|wrong|learned|lesson|broke|broken)\b/.test(
        sourceText,
      ),
    approvedResourceIds: input.resources.map((resource) => resource.id),
    commentGateEligible: input.commentGateEligible,
  });
}

async function getRecentIdeaAngles(
  admin: AdminClient,
  clientId: string,
): Promise<string[]> {
  const { data, error } = await admin
    .from("content_ideas")
    .select("angle")
    .eq("client_id", clientId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(50)
    .returns<Array<{ angle: string }>>();

  if (error || !data) return [];

  return data.map((row) => row.angle);
}

async function getSourceArticles(
  admin: AdminClient,
  clientId: string,
  sourceItemIds: string[],
): Promise<Array<Record<string, unknown>>> {
  if (sourceItemIds.length === 0) return [];

  const { data, error } = await admin
    .from("market_signal_items")
    .select("id, title, summary, url, source_name, published_at")
    .eq("client_id", clientId)
    .in("id", sourceItemIds)
    .is("deleted_at", null)
    .returns<SourceArticleRow[]>();

  if (error || !data) return [];

  return data.map((row) => ({
    id: row.id,
    title: row.title,
    summary: row.summary ? row.summary.slice(0, 700) : null,
    url: row.url,
    source_name: row.source_name,
    published_at: row.published_at,
  }));
}

async function getTrendCard(
  admin: AdminClient,
  clientId: string,
  trendCardId: string,
): Promise<TrendCardRow | null> {
  const { data, error } = await admin
    .from("trend_cards")
    .select(
      "id, title, shift, why_it_matters, relevance_to_icp, content_angle, source_item_ids_json, confidence_score, founder_take, approved_for_ideas, week_of",
    )
    .eq("id", trendCardId)
    .eq("client_id", clientId)
    .is("deleted_at", null)
    .maybeSingle<TrendCardRow>();

  if (error || !data) return null;
  return data;
}

async function loadFounderExperienceSource(
  admin: AdminClient,
  clientId: string,
  sourceId: string,
): Promise<SourceLoadResult> {
  const { data, error } = await admin
    .from("founder_experiences")
    .select(
      "id, title, what_happened, what_was_learned, what_changed, why_it_matters, entry_type, reaction_type, source_trend_card_id",
    )
    .eq("id", sourceId)
    .eq("client_id", clientId)
    .is("deleted_at", null)
    .maybeSingle<FounderExperienceRow>();

  if (error || !data || data.entry_type === "trend_reaction") {
    return { ok: false, failure: SOURCE_NOT_AVAILABLE };
  }

  return {
    ok: true,
    sourceIdsForIdea: [data.id],
    sourceTitle: data.title,
    sourceContext: {
      mode: "founder_experience",
      sourceId: data.id,
      sourceTitle: data.title,
      source: {
        id: data.id,
        title: data.title,
        what_happened: data.what_happened,
        what_was_learned: data.what_was_learned,
        what_changed: data.what_changed,
        why_it_matters: data.why_it_matters,
      },
      sourceArticles: [],
    },
  };
}

async function loadTrendCardSource(
  admin: AdminClient,
  clientId: string,
  sourceId: string,
): Promise<SourceLoadResult> {
  const card = await getTrendCard(admin, clientId, sourceId);
  if (!card) return { ok: false, failure: SOURCE_NOT_AVAILABLE };
  if (!card.approved_for_ideas) {
    return { ok: false, failure: TREND_CARD_NOT_APPROVED };
  }

  const sourceItemIds = sourceIdsFromJson(card.source_item_ids_json);
  const sourceArticles = await getSourceArticles(admin, clientId, sourceItemIds);

  return {
    ok: true,
    sourceIdsForIdea: [card.id],
    sourceTitle: card.title,
    sourceContext: {
      mode: "trend_card",
      sourceId: card.id,
      sourceTitle: card.title,
      source: {
        id: card.id,
        title: card.title,
        shift: card.shift,
        why_it_matters: card.why_it_matters,
        relevance_to_icp: card.relevance_to_icp,
        content_angle: card.content_angle,
        confidence_score: card.confidence_score,
        founder_take: card.founder_take,
        approved_for_ideas: card.approved_for_ideas,
        week_of: card.week_of,
      },
      sourceArticles,
    },
  };
}

async function loadTrendReactionSource(
  admin: AdminClient,
  clientId: string,
  sourceId: string,
): Promise<SourceLoadResult> {
  const { data: reaction, error } = await admin
    .from("founder_experiences")
    .select(
      "id, title, what_happened, what_was_learned, what_changed, why_it_matters, entry_type, reaction_type, source_trend_card_id",
    )
    .eq("id", sourceId)
    .eq("client_id", clientId)
    .eq("entry_type", "trend_reaction")
    .is("deleted_at", null)
    .maybeSingle<FounderExperienceRow>();

  if (error || !reaction || !reaction.source_trend_card_id) {
    return { ok: false, failure: SOURCE_NOT_AVAILABLE };
  }

  const card = await getTrendCard(admin, clientId, reaction.source_trend_card_id);
  if (!card) return { ok: false, failure: SOURCE_NOT_AVAILABLE };
  if (!card.approved_for_ideas) {
    return { ok: false, failure: TREND_CARD_NOT_APPROVED };
  }

  const sourceItemIds = sourceIdsFromJson(card.source_item_ids_json);
  const sourceArticles = await getSourceArticles(admin, clientId, sourceItemIds);

  return {
    ok: true,
    sourceIdsForIdea: [reaction.id, card.id],
    sourceTitle: reaction.title,
    sourceContext: {
      mode: "trend_reaction",
      sourceId: reaction.id,
      sourceTitle: reaction.title,
      linkedTrendCardId: card.id,
      linkedTrendCardTitle: card.title,
      source: {
        id: reaction.id,
        title: reaction.title,
        reaction_type: reaction.reaction_type,
        founder_take: reaction.what_was_learned,
        proof_or_example: reaction.what_happened,
        what_changed: reaction.what_changed,
        why_it_matters: reaction.why_it_matters,
      },
      linkedTrendCard: {
        id: card.id,
        title: card.title,
        shift: card.shift,
        why_it_matters: card.why_it_matters,
        relevance_to_icp: card.relevance_to_icp,
        content_angle: card.content_angle,
        confidence_score: card.confidence_score,
        founder_take: card.founder_take,
        approved_for_ideas: card.approved_for_ideas,
        week_of: card.week_of,
      },
      sourceArticles,
    },
  };
}

async function loadSource(
  admin: AdminClient,
  clientId: string,
  mode: PlanningMode,
  sourceId: string,
): Promise<SourceLoadResult> {
  if (mode === "founder_experience") {
    return loadFounderExperienceSource(admin, clientId, sourceId);
  }

  if (mode === "trend_card") {
    return loadTrendCardSource(admin, clientId, sourceId);
  }

  return loadTrendReactionSource(admin, clientId, sourceId);
}

function toInsertRows(input: {
  clientId: string;
  mode: PlanningMode;
  businessContext: PlanningBusinessContext;
  sourceContext: PlanningSourceContext;
  sourceIdsForIdea: string[];
  sourceTitle: string;
  ideas: GeneratedPlanningIdea[];
  existingAngles: string[];
  resources: PlanningResource[];
  commentGateEligible: boolean;
}) {
  const seenAngles = new Set(input.existingAngles.map(normalizeAngle));

  return input.ideas.flatMap((idea) => {
    const normalizedAngle = normalizeAngle(idea.angle);
    if (seenAngles.has(normalizedAngle)) return [];

    seenAngles.add(normalizedAngle);

    // source_context stores only real source metadata (mode, ids, title).
    // The planner no longer writes a free-text paraphrase here — that
    // duplicated plan.strategy.primarySourceAnchor / proofToUse.
    const storedSourceContext = {
      mode: input.mode,
      source_ids: input.sourceIdsForIdea,
      source_title: input.sourceTitle,
    };
    const ideaMetadata = {
      angle: idea.angle,
      buyerPain: idea.buyerPain,
      commercialRelevance: idea.commercialRelevance,
      sourceContext: storedSourceContext,
    };
    const strategyOverrides = {};
    const resourceId = idea.generationPlan.execution.resourceId;

    return [
      {
        client_id: input.clientId,
        source_type: input.mode,
        source_ids_json: input.sourceIdsForIdea,
        angle: idea.angle,
        buyer_pain: idea.buyerPain,
        commercial_relevance: idea.commercialRelevance,
        belief_shift: null,
        content_pillar: null,
        angle_boundary: null,
        source_context: storedSourceContext,
        proof_notes: null,
        founder_direction: null,
        generation_plan: idea.generationPlan,
        generation_plan_version: GENERATION_PLAN_VERSION,
        generation_plan_input_hash: computeGenerationPlanInputHash({
          businessContext: input.businessContext,
          selectedSource: buildSelectedSourceHashValue({
            sourceMode: input.mode,
            sourceIds: input.sourceIdsForIdea,
            sourceTitle: input.sourceTitle,
            source: input.sourceContext.source,
            linkedTrendCard: input.sourceContext.linkedTrendCard ?? null,
            sourceArticles: input.sourceContext.sourceArticles,
          }),
          idea: ideaMetadata,
          founderDirection: null,
          strategyOverrides,
          resourceState: input.resources,
          commentGateEligible: input.commentGateEligible,
        }),
        strategy_overrides: strategyOverrides,
        selected_resource_id: resourceId,
        status: "ready",
      },
    ];
  });
}

export async function generateContentIdeas(
  clientId: string,
  input: unknown,
): Promise<ServiceResult<GenerateIdeasData>> {
  const { user } = await getServerUser();
  if (!user) return AUTH_REQUIRED;

  const clientIdResult = uuidSchema.safeParse(clientId);
  if (!clientIdResult.success) return INVALID_INPUT;

  const parsed = generateIdeasRequestSchema.safeParse(input);
  if (!parsed.success) return INVALID_INPUT;

  const hasAccess = await canAccessClient(user.id, clientIdResult.data);
  if (!hasAccess) return NO_ACCESS;

  const canMutate = await canManageIdeas(user.id, clientIdResult.data);
  if (!canMutate) return WORKFLOW_FORBIDDEN;

  const admin = createAdminClient();
  const businessContext = await getBusinessContext(admin, clientIdResult.data);
  if (!businessContext) return NO_ACCESS;

  const source = await loadSource(
    admin,
    clientIdResult.data,
    parsed.data.mode,
    parsed.data.sourceId,
  );
  if (!source.ok) return source.failure;

  const [recentAngles, resources, commentGateEligible, profileReferences] = await Promise.all([
    getRecentIdeaAngles(admin, clientIdResult.data),
    getApprovedPlanningResources(admin, clientIdResult.data),
    isCommentGateEligible(admin, clientIdResult.data),
    loadProfileReferenceContext(admin, clientIdResult.data, {
      query: source.sourceTitle,
      maxExcerpts: 6,
      maxTotalChars: 5_500,
    }),
  ]);
  const compatibility = buildCompatibilityForSource({
    businessContext,
    sourceContext: source.sourceContext,
    resources,
    commentGateEligible,
  });
  const planningResult = await runPlanningAgent({
    clientId: clientIdResult.data,
    userId: user.id,
    businessContext,
    sourceContext: source.sourceContext,
    recentAngles,
    compatibility,
    resources,
    profileReferences,
  });

  if (!planningResult.ok) {
    return planningResult.reason === "not_configured"
      ? PLANNING_NOT_CONFIGURED
      : GENERIC_FAILURE;
  }

  const rows = toInsertRows({
    clientId: clientIdResult.data,
    mode: parsed.data.mode,
    businessContext,
    sourceContext: source.sourceContext,
    sourceIdsForIdea: source.sourceIdsForIdea,
    sourceTitle: source.sourceTitle,
    ideas: planningResult.ideas,
    existingAngles: recentAngles,
    resources,
    commentGateEligible,
  });

  if (rows.length === 0) {
    await writeAuditLog({
      clientId: clientIdResult.data,
      userId: user.id,
      action: "content_ideas_generated",
      entityType: "content_idea",
      metadata: {
        mode: parsed.data.mode,
        source_id: parsed.data.sourceId,
        ideas_created: 0,
      },
    });

    return {
      ok: true,
      data: {
        mode: parsed.data.mode,
        sourceId: parsed.data.sourceId,
        ideasCreated: 0,
        ideas: [],
      },
    };
  }

  const supabase = await createClient();
  const { data: inserted, error: insertError } = await supabase
    .from("content_ideas")
    .insert(rows)
    .select("id, angle")
    .returns<GeneratedIdeaRecord[]>();

  if (insertError || !inserted) return GENERIC_FAILURE;

  await writeAuditLog({
    clientId: clientIdResult.data,
    userId: user.id,
    action: "content_ideas_generated",
    entityType: "content_idea",
    entityId: inserted[0]?.id,
    metadata: {
      mode: parsed.data.mode,
      source_id: parsed.data.sourceId,
      ideas_created: inserted.length,
    },
  });

  revalidatePath(`/client/${clientIdResult.data}/ideas`);

  return {
    ok: true,
    data: {
      mode: parsed.data.mode,
      sourceId: parsed.data.sourceId,
      ideasCreated: inserted.length,
      ideas: inserted,
    },
  };
}
