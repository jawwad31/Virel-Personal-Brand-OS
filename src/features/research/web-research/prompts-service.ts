import "server-only";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  canAccessClient,
  canContributeResearch,
  canRunResearchAgent,
} from "@/lib/access/client-access";
import { writeAuditLog } from "@/lib/audit/log";
import { createAdminClient } from "@/lib/supabase/admin";
import { isMissingTableError } from "@/lib/supabase/schema-errors";
import { createClient } from "@/lib/supabase/server";
import { getServerUser } from "@/lib/supabase/session";

import {
  COLLECTOR_CATEGORY_TIERS,
  opportunityActionsBatchSchema,
  researchPromptInputSchema,
  type CollectorCategoryTier,
  type Finding,
  type OpportunityAction,
  type OpportunityActionStatus,
  type ResearchPromptRecord,
} from "./contracts";
import { GROKBOT_PROMPT_PRESETS } from "./grokbot-presets";
import { saveFindingToContentBank } from "./service";

const uuidSchema = z.string().uuid();

type PromptRow = {
  id: string;
  client_id: string;
  prompt_key: string;
  title: string;
  body: string;
  lookback_days: number;
  use_profile_context: boolean;
  collector_categories: string[] | null;
  enabled: boolean;
  revision: number;
  updated_at: string;
};

export type PromptListResult =
  | { ok: true; prompts: ResearchPromptRecord[]; tableUnavailable?: boolean }
  | { ok: false; code: string; message: string };

export type PromptMutationResult<T = Record<string, never>> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string };

function normalizeCategories(raw: string[] | null | undefined): CollectorCategoryTier[] {
  const allowed = new Set<string>(COLLECTOR_CATEGORY_TIERS);
  const filtered = (raw ?? []).filter((c): c is CollectorCategoryTier => allowed.has(c));
  return filtered.length > 0 ? filtered : ["A", "B", "C"];
}

function mapPromptRow(row: PromptRow): ResearchPromptRecord {
  return {
    id: row.id,
    clientId: row.client_id,
    promptKey: row.prompt_key,
    title: row.title,
    body: row.body,
    lookbackDays: row.lookback_days,
    useProfileContext: row.use_profile_context,
    collectorCategories: normalizeCategories(row.collector_categories),
    enabled: row.enabled,
    revision: row.revision,
    updatedAt: row.updated_at,
  };
}

export function actionToStatus(action: OpportunityAction): OpportunityActionStatus {
  switch (action) {
    case "relevant":
      return "relevant";
    case "reject":
      return "rejected";
    case "save":
      return "saved";
    case "investigate":
      return "investigate";
    case "calendar_candidate":
      return "calendar_candidate";
    case "produce_now":
      return "produce_now";
  }
}

export async function listResearchPrompts(
  clientId: string,
): Promise<PromptListResult> {
  const { user } = await getServerUser();
  if (!user) return { ok: false, code: "AUTH_REQUIRED", message: "You must be signed in." };
  if (!uuidSchema.safeParse(clientId).success) {
    return { ok: false, code: "VALIDATION_ERROR", message: "Invalid workspace." };
  }
  if (!(await canAccessClient(user.id, clientId))) {
    return { ok: false, code: "FORBIDDEN", message: "You do not have access to this workspace." };
  }

  const db = await createClient();
  const { data, error } = await db
    .from("research_prompts")
    .select(
      "id, client_id, prompt_key, title, body, lookback_days, use_profile_context, collector_categories, enabled, revision, updated_at",
    )
    .eq("client_id", clientId)
    .is("deleted_at", null)
    .order("created_at", { ascending: true })
    .returns<PromptRow[]>();

  if (error) {
    if (isMissingTableError(error)) {
      return { ok: true, prompts: [], tableUnavailable: true };
    }
    return { ok: false, code: "DATABASE_ERROR", message: "Could not load research prompts." };
  }

  return { ok: true, prompts: (data ?? []).map(mapPromptRow) };
}

export async function saveResearchPrompt(
  clientId: string,
  input: unknown,
): Promise<PromptMutationResult<{ prompt: ResearchPromptRecord }>> {
  const parsed = researchPromptInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      message: parsed.error.issues[0]?.message ?? "Check the research prompt fields.",
    };
  }
  const { user } = await getServerUser();
  if (!user || !uuidSchema.safeParse(clientId).success) {
    return { ok: false, code: "FORBIDDEN", message: "Permission denied." };
  }
  if (!(await canRunResearchAgent(user.id, clientId))) {
    return { ok: false, code: "FORBIDDEN", message: "Only Account Admins can manage research prompts." };
  }

  const db = await createClient();
  const v = parsed.data;

  if (v.id) {
    const existing = await db
      .from("research_prompts")
      .select("id, revision")
      .eq("id", v.id)
      .eq("client_id", clientId)
      .is("deleted_at", null)
      .maybeSingle<{ id: string; revision: number }>();

    if (existing.error) {
      if (isMissingTableError(existing.error)) {
        return {
          ok: false,
          code: "MIGRATION_REQUIRED",
          message: "Apply the Grokbot Research Core migration in Supabase first.",
        };
      }
      return { ok: false, code: "DATABASE_ERROR", message: "Could not load prompt." };
    }
    if (!existing.data) {
      return { ok: false, code: "NOT_FOUND", message: "Research prompt not found." };
    }

    const { data: updated, error } = await db
      .from("research_prompts")
      .update({
        prompt_key: v.promptKey,
        title: v.title,
        body: v.body,
        lookback_days: v.lookbackDays,
        use_profile_context: v.useProfileContext,
        collector_categories: v.collectorCategories,
        enabled: v.enabled,
        revision: existing.data.revision + 1,
      })
      .eq("id", v.id)
      .eq("client_id", clientId)
      .is("deleted_at", null)
      .select(
        "id, client_id, prompt_key, title, body, lookback_days, use_profile_context, collector_categories, enabled, revision, updated_at",
      )
      .single<PromptRow>();

    if (error || !updated) {
      return {
        ok: false,
        code: error?.code === "23505" ? "VALIDATION_ERROR" : "DATABASE_ERROR",
        message:
          error?.code === "23505"
            ? "Another prompt already uses that key."
            : "Could not update research prompt.",
      };
    }

    await writeAuditLog({
      clientId,
      userId: user.id,
      action: "research_prompt_updated",
      entityType: "research_prompt",
      entityId: updated.id,
      metadata: { prompt_key: updated.prompt_key, revision: updated.revision, enabled: updated.enabled },
    });
    revalidatePath(`/client/${clientId}/research`);
    return { ok: true, data: { prompt: mapPromptRow(updated) } };
  }

  const { data: created, error } = await db
    .from("research_prompts")
    .insert({
      client_id: clientId,
      prompt_key: v.promptKey,
      title: v.title,
      body: v.body,
      lookback_days: v.lookbackDays,
      use_profile_context: v.useProfileContext,
      collector_categories: v.collectorCategories,
      enabled: v.enabled,
      revision: 1,
      created_by_user_id: user.id,
    })
    .select(
      "id, client_id, prompt_key, title, body, lookback_days, use_profile_context, collector_categories, enabled, revision, updated_at",
    )
    .single<PromptRow>();

  if (error || !created) {
    if (isMissingTableError(error)) {
      return {
        ok: false,
        code: "MIGRATION_REQUIRED",
        message: "Apply the Grokbot Research Core migration in Supabase first.",
      };
    }
    return {
      ok: false,
      code: error?.code === "23505" ? "VALIDATION_ERROR" : "DATABASE_ERROR",
      message:
        error?.code === "23505"
          ? "A prompt with that key already exists."
          : "Could not create research prompt.",
    };
  }

  await writeAuditLog({
    clientId,
    userId: user.id,
    action: "research_prompt_created",
    entityType: "research_prompt",
    entityId: created.id,
    metadata: { prompt_key: created.prompt_key, enabled: created.enabled },
  });
  revalidatePath(`/client/${clientId}/research`);
  return { ok: true, data: { prompt: mapPromptRow(created) } };
}

export async function updateResearchPromptState(
  clientId: string,
  input: unknown,
): Promise<PromptMutationResult> {
  const parsed = z
    .object({
      promptId: z.string().uuid(),
      mode: z.enum(["toggle", "archive"]),
      enabled: z.boolean().optional(),
    })
    .strict()
    .safeParse(input);
  if (!parsed.success) {
    return { ok: false, code: "VALIDATION_ERROR", message: "Invalid prompt action." };
  }

  const { user } = await getServerUser();
  if (!user || !uuidSchema.safeParse(clientId).success) {
    return { ok: false, code: "FORBIDDEN", message: "Permission denied." };
  }
  if (!(await canRunResearchAgent(user.id, clientId))) {
    return { ok: false, code: "FORBIDDEN", message: "Only Account Admins can manage research prompts." };
  }

  const db = await createClient();
  const patch =
    parsed.data.mode === "archive"
      ? { deleted_at: new Date().toISOString(), enabled: false }
      : { enabled: Boolean(parsed.data.enabled) };

  const { data, error } = await db
    .from("research_prompts")
    .update(patch)
    .eq("id", parsed.data.promptId)
    .eq("client_id", clientId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle<{ id: string }>();

  if (error || !data) {
    return { ok: false, code: "NOT_FOUND", message: "Research prompt not found." };
  }

  await writeAuditLog({
    clientId,
    userId: user.id,
    action:
      parsed.data.mode === "archive"
        ? "research_prompt_archived"
        : "research_prompt_toggled",
    entityType: "research_prompt",
    entityId: parsed.data.promptId,
    metadata: { mode: parsed.data.mode, enabled: patch.enabled },
  });
  revalidatePath(`/client/${clientId}/research`);
  return { ok: true, data: {} };
}

export async function seedGrokbotPromptPresets(
  clientId: string,
): Promise<PromptMutationResult<{ created: number; skipped: number }>> {
  const { user } = await getServerUser();
  if (!user || !uuidSchema.safeParse(clientId).success) {
    return { ok: false, code: "FORBIDDEN", message: "Permission denied." };
  }
  if (!(await canRunResearchAgent(user.id, clientId))) {
    return { ok: false, code: "FORBIDDEN", message: "Only Account Admins can load research prompt presets." };
  }

  const db = await createClient();
  const existing = await db
    .from("research_prompts")
    .select("prompt_key")
    .eq("client_id", clientId)
    .is("deleted_at", null)
    .returns<Array<{ prompt_key: string }>>();

  if (existing.error) {
    if (isMissingTableError(existing.error)) {
      return {
        ok: false,
        code: "MIGRATION_REQUIRED",
        message: "Apply the Grokbot Research Core migration in Supabase first.",
      };
    }
    return { ok: false, code: "DATABASE_ERROR", message: "Could not check existing prompts." };
  }

  const existingKeys = new Set((existing.data ?? []).map((r) => r.prompt_key));
  const toInsert = GROKBOT_PROMPT_PRESETS.filter((p) => !existingKeys.has(p.promptKey));

  if (toInsert.length > 0) {
    const { error: insertError } = await db.from("research_prompts").insert(
      toInsert.map((p) => ({
        client_id: clientId,
        prompt_key: p.promptKey,
        title: p.title,
        body: p.body,
        lookback_days: p.lookbackDays,
        use_profile_context: p.useProfileContext,
        collector_categories: p.collectorCategories,
        enabled: true,
        revision: 1,
        created_by_user_id: user.id,
      })),
    );
    if (insertError) {
      return { ok: false, code: "DATABASE_ERROR", message: "Could not load Grokbot presets." };
    }
  }

  await writeAuditLog({
    clientId,
    userId: user.id,
    action: "research_presets_loaded",
    entityType: "client",
    entityId: clientId,
    metadata: {
      created: toInsert.length,
      skipped: GROKBOT_PROMPT_PRESETS.length - toInsert.length,
    },
  });
  revalidatePath(`/client/${clientId}/research`);
  return {
    ok: true,
    data: {
      created: toInsert.length,
      skipped: GROKBOT_PROMPT_PRESETS.length - toInsert.length,
    },
  };
}

/**
 * Builds a single consolidated research prompt string from all enabled prompts
 * while preserving each prompt's scope and instructing cross-prompt deduplication.
 */
export function buildConsolidatedPromptBody(prompts: ResearchPromptRecord[]): {
  body: string;
  lookbackDays: number;
  useProfileContext: boolean;
} {
  const lookbackDays = Math.max(
    1,
    Math.min(30, Math.max(...prompts.map((p) => p.lookbackDays))),
  );
  const useProfileContext = prompts.some((p) => p.useProfileContext);
  const header = `CONSOLIDATED MULTI-PROMPT BRIEFING (${prompts.length} active research prompts)\nDeduplicate across all prompts below: if multiple prompts or sources cover the same development, produce ONE finding and tag its primaryLens (change, implementation, or strategic).\n`;
  const perPromptBudget = Math.max(
    600,
    Math.floor((11_500 - header.length) / Math.max(1, prompts.length)),
  );
  const sections = prompts.map(
    (p, idx) =>
      `--- PROMPT ${idx + 1}: ${p.title} (${p.promptKey}, lookback ${p.lookbackDays}d) ---\n${p.body.slice(0, perPromptBudget)}`,
  );
  return {
    body: `${header}\n${sections.join("\n\n")}`.slice(0, 12_000),
    lookbackDays,
    useProfileContext,
  };
}

/**
 * Loads recent Channel 3 curated source items (RSS/Atom entries + changed HTML pages)
 * filtered by the prompt's Category Tiers (A/B/C) so every prompt run merges Channel 3
 * discoveries directly into the unified briefing with true Collector provenance.
 */
export async function loadCuratedChannel3Leads(
  admin: ReturnType<typeof createAdminClient>,
  clientId: string,
  categoryTiers: CollectorCategoryTier[],
  lookbackDays: number,
): Promise<
  Array<{
    id: string;
    url: string;
    title: string;
    text: string;
    contentHash: string;
    fetchedAt: string;
    kind: "rss";
    feedUrl?: string;
    feedPublishedAt?: string | null;
  }>
> {
  if (typeof admin?.from !== "function") return [];

  let sourceQuery = admin
    .from("rss_sources")
    .select("id, feed_url")
    .eq("client_id", clientId)
    .eq("active", true)
    .is("deleted_at", null);
  if (categoryTiers.length > 0) {
    sourceQuery = sourceQuery.in("category_tier", categoryTiers);
  }
  const { data: activeSources, error: srcErr } = await sourceQuery.returns<
    Array<{ id: string; feed_url: string }>
  >();
  if (srcErr || !activeSources?.length) return [];

  const feedUrlById = new Map(activeSources.map((s) => [s.id, s.feed_url]));
  const since = new Date(
    Date.now() - Math.max(1, Math.min(30, lookbackDays)) * 86_400_000,
  ).toISOString();

  const { data: items, error: itemErr } = await admin
    .from("market_signal_items")
    .select("id, rss_source_id, title, url, summary, content_hash, published_at, created_at")
    .eq("client_id", clientId)
    .in("rss_source_id", activeSources.map((s) => s.id))
    .is("deleted_at", null)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(20)
    .returns<
      Array<{
        id: string;
        rss_source_id: string | null;
        title: string;
        url: string;
        summary: string | null;
        content_hash: string;
        published_at: string | null;
        created_at: string;
      }>
    >();

  if (itemErr || !items?.length) return [];

  return items.map((item) => ({
    id: item.id,
    url: item.url,
    title: item.title,
    text: (item.summary ?? item.title).slice(0, 4_000),
    contentHash: item.content_hash,
    fetchedAt: item.created_at,
    kind: "rss" as const,
    feedUrl: item.rss_source_id ? feedUrlById.get(item.rss_source_id) : undefined,
    feedPublishedAt: item.published_at,
  }));
}

export async function getMonitoredHosts(
  admin: ReturnType<typeof createAdminClient>,
  clientId: string,
): Promise<string[]> {
  if (typeof admin?.from !== "function") return [];
  const { data, error } = await admin
    .from("rss_sources")
    .select("url")
    .eq("client_id", clientId)
    .eq("active", true)
    .is("deleted_at", null)
    .returns<Array<{ url: string }>>();

  if (error || !data) return [];
  const hosts = new Set<string>();
  for (const row of data) {
    try {
      hosts.add(new URL(row.url).hostname.toLowerCase().replace(/^www\./, ""));
    } catch {
      /* ignore malformed */
    }
  }
  return [...hosts];
}

export async function getRejectedDevelopments(
  admin: ReturnType<typeof createAdminClient>,
  clientId: string,
): Promise<Array<{ developmentKey: string; title?: string; fingerprint?: string }>> {
  if (typeof admin?.from !== "function") return [];
  const { data, error } = await admin
    .from("research_findings")
    .select("payload, fingerprint")
    .eq("client_id", clientId)
    .eq("action_status", "rejected")
    .order("created_at", { ascending: false })
    .limit(80)
    .returns<Array<{ payload: unknown; fingerprint: string }>>();

  if (error || !data) return [];
  return data.flatMap((row) => {
    if (!row.payload || typeof row.payload !== "object") return [];
    const payload = row.payload as Record<string, unknown>;
    const key = typeof payload.developmentKey === "string" ? payload.developmentKey : "";
    if (!key) return [];
    return [
      {
        developmentKey: key,
        title: typeof payload.title === "string" ? payload.title : undefined,
        fingerprint: row.fingerprint,
      },
    ];
  });
}

/**
 * Mirrors Lens, Provenance, Verification Verdict, and Prompt Key from newly saved
 * findings onto the additive indexed columns of `research_findings`.
 * Degrades cleanly if the Slice 3 migration hasn't been applied yet.
 */
export async function syncFindingMetadata(
  admin: ReturnType<typeof createAdminClient>,
  clientId: string,
  briefingId: string,
  findings: Array<Finding & { fingerprint: string }>,
): Promise<void> {
  if (!findings.length || typeof admin?.from !== "function") return;
  for (const finding of findings) {
    const { error } = await admin
      .from("research_findings")
      .update({
        prompt_key: finding.promptKey ?? null,
        primary_lens: finding.primaryLens ?? null,
        secondary_lenses: finding.secondaryLenses ?? [],
        provenance: finding.provenance ?? null,
        verification_verdict: finding.verificationVerdict ?? null,
      })
      .eq("client_id", clientId)
      .eq("briefing_id", briefingId)
      .eq("fingerprint", finding.fingerprint);
    if (error && isMissingTableError(error)) return;
  }
}

export async function recordOpportunityActions(
  clientId: string,
  input: unknown,
): Promise<
  PromptMutationResult<{
    processed: Array<{
      findingId: string;
      action: OpportunityAction;
      status: OpportunityActionStatus;
      entryId?: string | null;
    }>;
  }>
> {
  const parsed = opportunityActionsBatchSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, code: "VALIDATION_ERROR", message: "Invalid finding action request." };
  }

  const { user } = await getServerUser();
  if (!user || !uuidSchema.safeParse(clientId).success) {
    return { ok: false, code: "FORBIDDEN", message: "Permission denied." };
  }
  const canManage = await canRunResearchAgent(user.id, clientId);
  const canContribute = await canContributeResearch(user.id, clientId);
  if (!canManage && !canContribute) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "You need research access to record actions on findings.",
    };
  }

  const db = await createClient();
  const admin = createAdminClient();
  const processed: Array<{
    findingId: string;
    action: OpportunityAction;
    status: OpportunityActionStatus;
    entryId?: string | null;
  }> = [];

  for (const item of parsed.data.items) {
    // Verify finding belongs to this workspace
    const { data: findingRow } = await db
      .from("research_findings")
      .select("id")
      .eq("id", item.findingId)
      .eq("client_id", clientId)
      .maybeSingle<{ id: string }>();

    if (!findingRow) continue;

    const status = actionToStatus(item.action);

    // 1. Append feedback event (idempotent when idempotencyKey supplied; degrades safely if migration pending)
    const feedbackInsert = await db.from("research_finding_feedback").insert({
      client_id: clientId,
      finding_id: item.findingId,
      action: item.action,
      note: item.note ?? null,
      actor_user_id: user.id,
      idempotency_key: item.idempotencyKey ?? null,
    });
    if (
      feedbackInsert.error &&
      !isMissingTableError(feedbackInsert.error) &&
      feedbackInsert.error.code !== "23505"
    ) {
      return {
        ok: false,
        code: "DATABASE_ERROR",
        message: "Could not record finding feedback.",
      };
    }

    // 2. Sync finding action_status (and approval_status where appropriate)
    const approvalPatch =
      item.action === "reject"
        ? "archived"
        : item.action === "relevant" ||
            item.action === "save" ||
            item.action === "calendar_candidate" ||
            item.action === "produce_now"
          ? "approved"
          : undefined;

    await admin
      .from("research_findings")
      .update({
        action_status: status,
        ...(approvalPatch ? { approval_status: approvalPatch } : {}),
      })
      .eq("id", item.findingId)
      .eq("client_id", clientId);

    // 3. When saving or promoting for Calendar / Production, ensure a Content Bank trend reaction exists
    let entryId: string | null = null;
    if (
      item.action === "save" ||
      item.action === "calendar_candidate" ||
      item.action === "produce_now"
    ) {
      const saved = await saveFindingToContentBank(clientId, {
        findingId: item.findingId,
      });
      if (saved.ok) entryId = saved.data.entryId;
    }

    await writeAuditLog({
      clientId,
      userId: user.id,
      action: `research_finding_action_${item.action}`,
      entityType: "research_finding",
      entityId: item.findingId,
      metadata: { action: item.action, status, has_entry: Boolean(entryId) },
    });

    processed.push({ findingId: item.findingId, action: item.action, status, entryId });
  }

  revalidatePath(`/client/${clientId}/research`);
  return { ok: true, data: { processed } };
}
