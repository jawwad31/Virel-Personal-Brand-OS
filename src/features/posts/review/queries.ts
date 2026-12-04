import "server-only";

import {
  formatRecommendationSchema,
  generatedGraphicRecordSchema,
  graphicDesignBriefSchema,
  hookOptionSchema,
  schedulingSuggestionSchema,
  type FormatRecommendation,
  type GeneratedGraphicRecord,
  type GraphicDesignBrief,
  type HookOption,
  type SchedulingSuggestion,
} from "@/lib/ai/playbooks/contracts";
import {
  signGeneratedGraphics,
  type GeneratedGraphicWithUrl,
} from "./graphic-generation-service";
import {
  CONTENT_GOALS,
  POST_STRUCTURES,
  type ContentGoal,
  type PostStructure,
} from "@/lib/ai/playbooks/taxonomies";
import {
  parseQaWarningCodes,
  type QaWarningCode,
} from "@/lib/ai/playbooks/qa-warnings";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type ReviewPostStatus =
  | "review"
  | "needs_edit"
  | "approved"
  | "published"
  | "rejected";

export type ReviewPostIdea = {
  id: string;
  angle: string;
  sourceType: string;
};

export type ReviewPost = {
  id: string;
  contentIdeaId: string | null;
  finalPost: string;
  hook: string | null;
  body: string | null;
  buyerBeliefShift: string | null;
  proofNotes: string | null;
  riskNotes: string | null;
  ctaIntent: string | null;
  formatRecommendation: FormatRecommendation | null;
  hookOptions?: HookOption[];
  schedulingSuggestion?: SchedulingSuggestion | null;
  graphicDesignBrief?: GraphicDesignBrief | null;
  generatedGraphics?: GeneratedGraphicWithUrl[];
  checklistScore?: number | null;
  contentGoal?: ContentGoal | null;
  postStructure?: PostStructure | null;
  qaWarnings: QaWarningCode[];
  sourceContextUsed: unknown;
  status: ReviewPostStatus;
  allocationBucket?: string | null;
  postType?: string | null;
  funnelStage?: string | null;
  intendedReader?: string | null;
  primaryTakeaway?: string | null;
  contentPillar?: string | null;
  draftVersion?: number;
  approvedDraftVersion?: number | null;
  editNote: string | null;
  approvedAt: string | null;
  publishedAt: string | null;
  createdAt: string;
  /** Who approved the current version, and who last edited it (null for older posts). */
  approvedByName?: string | null;
  lastEditedByName?: string | null;
  linkedinUrl?: string | null;
  idea: ReviewPostIdea | null;
};

type ReviewPostRow = {
  id: string;
  content_idea_id: string | null;
  final_post: string;
  buyer_belief_shift: string | null;
  proof_notes: string | null;
  risk_notes: string | null;
  cta_intent: string | null;
  format_recommendation: unknown;
  qa_result: unknown;
  source_context_used: unknown;
  status: ReviewPostStatus;
  allocation_bucket?: string | null;
  post_type?: string | null;
  funnel_stage?: string | null;
  intended_reader?: string | null;
  primary_takeaway?: string | null;
  content_pillar?: string | null;
  draft_version?: number;
  approved_draft_version?: number | null;
  edit_note: string | null;
  approved_at: string | null;
  published_at: string | null;
  created_at: string;
  approved_by?: string | null;
  last_edited_by?: string | null;
  linkedin_url?: string | null;
};

const POST_COLUMNS =
  "id, content_idea_id, final_post, buyer_belief_shift, proof_notes, risk_notes, cta_intent, format_recommendation, qa_result, source_context_used, status, allocation_bucket, post_type, funnel_stage, intended_reader, primary_takeaway, content_pillar, draft_version, approved_draft_version, edit_note, approved_at, published_at, created_at";
const POST_COLUMNS_WITH_ACTORS = `${POST_COLUMNS}, approved_by, last_edited_by, linkedin_url`;

/** True when the new columns have not been added to this database yet. */
function isMissingColumn(error: { code?: string } | null): boolean {
  return error?.code === "42703" || error?.code === "PGRST204";
}

/** A person's display name for "approved by" lines; only ever asked for ids on this account's posts. */
async function actorNames(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids.filter((id): id is string => typeof id === "string")));
  const names = new Map<string, string>();
  if (unique.length === 0) return names;
  const { data } = await createAdminClient()
    .from("profiles")
    .select("id, name, email")
    .in("id", unique)
    .returns<{ id: string; name: string | null; email: string | null }[]>();
  for (const row of data ?? []) {
    const label = row.name?.trim() || row.email?.split("@")[0] || null;
    if (label) names.set(row.id, label);
  }
  return names;
}

type ContentIdeaRow = {
  id: string;
  angle: string;
  source_type: string;
};

export type ReviewPostsResult =
  | { ok: true; posts: ReviewPost[] }
  | { ok: false };

function parseFormatRecommendation(value: unknown): FormatRecommendation | null {
  const parsed = formatRecommendationSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function warningsFromQaResult(value: unknown): QaWarningCode[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return parseQaWarningCodes((value as Record<string, unknown>).warnings);
}

function parseColdIqArtifacts(qaValue: unknown, sourceValue: unknown): {
  hookOptions: HookOption[];
  schedulingSuggestion: SchedulingSuggestion | null;
  graphicDesignBrief: GraphicDesignBrief | null;
  checklistScore: number | null;
  contentGoal: ContentGoal | null;
  postStructure: PostStructure | null;
} {
  const qaObj =
    qaValue && typeof qaValue === "object" && !Array.isArray(qaValue)
      ? (qaValue as Record<string, unknown>)
      : null;
  const srcObj =
    sourceValue && typeof sourceValue === "object" && !Array.isArray(sourceValue)
      ? (sourceValue as Record<string, unknown>)
      : null;

  const hooksParsed = hookOptionSchema.array().safeParse(qaObj?.hookOptions);
  const schedParsed = schedulingSuggestionSchema.safeParse(qaObj?.schedulingSuggestion);
  const briefParsed = graphicDesignBriefSchema.safeParse(qaObj?.graphicDesignBrief);
  const score =
    typeof qaObj?.checklistScore === "number" &&
    Number.isInteger(qaObj.checklistScore) &&
    qaObj.checklistScore >= 0 &&
    qaObj.checklistScore <= 13
      ? qaObj.checklistScore
      : null;
  const goal =
    typeof srcObj?.content_goal === "string" &&
    (CONTENT_GOALS as readonly string[]).includes(srcObj.content_goal)
      ? (srcObj.content_goal as ContentGoal)
      : null;
  const structure =
    typeof srcObj?.post_structure === "string" &&
    (POST_STRUCTURES as readonly string[]).includes(srcObj.post_structure)
      ? (srcObj.post_structure as PostStructure)
      : null;

  return {
    hookOptions: hooksParsed.success ? hooksParsed.data : [],
    schedulingSuggestion: schedParsed.success ? schedParsed.data : null,
    graphicDesignBrief: briefParsed.success ? briefParsed.data : null,
    checklistScore: score,
    contentGoal: goal,
    postStructure: structure,
  };
}

function splitPost(value: string): { hook: string | null; body: string | null } {
  const parts = value
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length === 0) return { hook: null, body: null };

  return {
    hook: parts[0] ?? null,
    body: parts.slice(1).join("\n\n") || null,
  };
}

/**
 * Active generated posts for one client, newest first. Explicitly scoped by
 * client_id; RLS is the backstop for accepted-client read access.
 */
export async function getReviewPosts(
  clientId: string,
): Promise<ReviewPostsResult> {
  const supabase = await createClient();

  const load = (columns: string) =>
    supabase
      .from("posts")
      .select(columns)
      .eq("client_id", clientId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .returns<ReviewPostRow[]>();
  let { data, error } = await load(POST_COLUMNS_WITH_ACTORS);
  if (isMissingColumn(error)) ({ data, error } = await load(POST_COLUMNS));

  if (error || !data) return { ok: false };

  const ideaIds = Array.from(
    new Set(
      data
        .map((post) => post.content_idea_id)
        .filter((id): id is string => typeof id === "string"),
    ),
  );
  const ideaById = new Map<string, ReviewPostIdea>();

  if (ideaIds.length > 0) {
    const { data: ideas, error: ideasError } = await supabase
      .from("content_ideas")
      .select("id, angle, source_type")
      .eq("client_id", clientId)
      .in("id", ideaIds)
      .returns<ContentIdeaRow[]>();

    if (ideasError) return { ok: false };

    for (const idea of ideas) {
      ideaById.set(idea.id, {
        id: idea.id,
        angle: idea.angle,
        sourceType: idea.source_type,
      });
    }
  }

  return {
    ok: true,
    posts: data.map((row) => {
      const split = splitPost(row.final_post);

      return {
        id: row.id,
        contentIdeaId: row.content_idea_id,
        finalPost: row.final_post,
        hook: split.hook,
        body: split.body,
        buyerBeliefShift: row.buyer_belief_shift,
        proofNotes: row.proof_notes,
        riskNotes: row.risk_notes,
        ctaIntent: row.cta_intent,
        formatRecommendation: parseFormatRecommendation(
          row.format_recommendation,
        ),
        qaWarnings: warningsFromQaResult(row.qa_result),
        sourceContextUsed: row.source_context_used,
        status: row.status,
        allocationBucket: row.allocation_bucket ?? null,
        postType: row.post_type ?? null,
        funnelStage: row.funnel_stage ?? null,
        intendedReader: row.intended_reader ?? null,
        primaryTakeaway: row.primary_takeaway ?? null,
        contentPillar: row.content_pillar ?? null,
        draftVersion: row.draft_version ?? 1,
        approvedDraftVersion: row.approved_draft_version ?? null,
        editNote: row.edit_note,
        approvedAt: row.approved_at,
        publishedAt: row.published_at,
        createdAt: row.created_at,
        linkedinUrl: row.linkedin_url ?? null,
        idea: row.content_idea_id
          ? (ideaById.get(row.content_idea_id) ?? null)
          : null,
      };
    }),
  };
}

export type ReviewPostClient = {
  name: string;
  founderName: string | null;
};

export type ReviewPostResult =
  | { ok: true; post: ReviewPost; client: ReviewPostClient }
  | { ok: false; code: string; message: string };

type ClientIdentityRow = {
  name: string;
  founder_name: string | null;
};

/**
 * Fetch a single post by both client_id and post_id to enforce access scoping
 * and block cross-client access.
 */
async function loadOne(
  supabase: Awaited<ReturnType<typeof createClient>>,
  clientId: string,
  postId: string,
) {
  const query = (columns: string) =>
    supabase
      .from("posts")
      .select(columns)
      .eq("client_id", clientId)
      .eq("id", postId)
      .is("deleted_at", null)
      .maybeSingle<ReviewPostRow>();
  const result = await query(POST_COLUMNS_WITH_ACTORS);
  return isMissingColumn(result.error) ? query(POST_COLUMNS) : result;
}

export async function getReviewPost(
  clientId: string,
  postId: string,
): Promise<ReviewPostResult> {
  const supabase = await createClient();

  const [{ data: row, error }, { data: clientRow }] = await Promise.all([
    loadOne(supabase, clientId, postId),
    supabase
      .from("clients")
      .select("name, founder_name")
      .eq("id", clientId)
      .is("deleted_at", null)
      .maybeSingle<ClientIdentityRow>(),
  ]);

  if (error) {
    return { ok: false, code: "DATABASE_ERROR", message: "Failed to load post." };
  }
  if (!row) {
    return { ok: false, code: "NOT_FOUND", message: "Post not found." };
  }

  const client: ReviewPostClient = {
    name: clientRow?.name ?? "Client Workspace",
    founderName: clientRow?.founder_name ?? null,
  };

  let idea: ReviewPostIdea | null = null;
  if (row.content_idea_id) {
    const { data: ideaRow, error: ideaError } = await supabase
      .from("content_ideas")
      .select("id, angle, source_type")
      .eq("client_id", clientId)
      .eq("id", row.content_idea_id)
      .maybeSingle<ContentIdeaRow>();

    if (!ideaError && ideaRow) {
      idea = {
        id: ideaRow.id,
        angle: ideaRow.angle,
        sourceType: ideaRow.source_type,
      };
    }
  }

  const split = splitPost(row.final_post);
  const names = await actorNames([row.approved_by, row.last_edited_by]);
  const coldiq = parseColdIqArtifacts(row.qa_result, row.source_context_used);
  const qaObj =
    row.qa_result && typeof row.qa_result === "object" && !Array.isArray(row.qa_result)
      ? (row.qa_result as Record<string, unknown>)
      : null;
  const rawGraphics = generatedGraphicRecordSchema.array().safeParse(qaObj?.generatedGraphics);
  const generatedGraphics: GeneratedGraphicWithUrl[] = rawGraphics.success
    ? await signGeneratedGraphics(rawGraphics.data as GeneratedGraphicRecord[])
    : [];

  return {
    ok: true,
    client,
    post: {
      id: row.id,
      contentIdeaId: row.content_idea_id,
      finalPost: row.final_post,
      hook: split.hook,
      body: split.body,
      buyerBeliefShift: row.buyer_belief_shift,
      proofNotes: row.proof_notes,
      riskNotes: row.risk_notes,
      ctaIntent: row.cta_intent,
      formatRecommendation: parseFormatRecommendation(
        row.format_recommendation,
      ),
      ...coldiq,
      generatedGraphics,
      qaWarnings: warningsFromQaResult(row.qa_result),
      sourceContextUsed: row.source_context_used,
      status: row.status,
      allocationBucket: row.allocation_bucket ?? null,
      postType: row.post_type ?? null,
      funnelStage: row.funnel_stage ?? null,
      intendedReader: row.intended_reader ?? null,
      primaryTakeaway: row.primary_takeaway ?? null,
      contentPillar: row.content_pillar ?? null,
      draftVersion: row.draft_version ?? 1,
      approvedDraftVersion: row.approved_draft_version ?? null,
      editNote: row.edit_note,
      approvedAt: row.approved_at,
      publishedAt: row.published_at,
      createdAt: row.created_at,
      approvedByName: row.approved_by ? (names.get(row.approved_by) ?? null) : null,
      lastEditedByName: row.last_edited_by ? (names.get(row.last_edited_by) ?? null) : null,
      linkedinUrl: row.linkedin_url ?? null,
      idea,
    },
  };
}
