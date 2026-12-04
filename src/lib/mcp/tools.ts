import "server-only";

import { randomUUID } from "node:crypto";
import { z } from "zod";

import { writeAuditLog } from "@/lib/audit/log";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  CLIENT_PERMISSIONS,
  type ClientPermission,
  type ClientRole,
} from "@/lib/access/roles";
import type { VerifiedMcpContext } from "./oauth";
import { VIREL_MCP_SLICE_B_TOOLS } from "./tools-slice-b";

import {
  CONTENT_BANK_CATEGORIES,
  CONTENT_BANK_READINESS,
} from "@/features/content-bank/schemas";
import { computeTargetDates } from "@/features/calendar/month-planner-service";
import { runMonthPlannerAgent } from "@/features/calendar/month-planner-agent";
import {
  CALENDAR_CADENCES,
  proposedMonthSlotSchema,
  type ProposedMonthSlot,
} from "@/features/calendar/month-planner-schemas";
import {
  computeSlotFingerprint,
  signMonthPlanPreview,
  verifyMonthPlanPreview,
} from "@/features/calendar/month-planner-token";
import { addableMonths, todayInTimezone } from "@/features/calendar/dates";
import { monthKeyToDate } from "@/features/calendar/months";
import { loadProfileReferenceContext } from "@/features/documents/retrieval-service";
import {
  buildFinalPost,
  runContentAgent,
  type ContentAgentSourceContext,
} from "@/features/posts/agents/content-agent";
import { runReviewAgent } from "@/features/posts/agents/review-agent";
import { replanContentIdea } from "@/features/ideas/agents/planning-agent";
import {
  getApprovedPlanningResources,
  getBusinessContext,
} from "@/features/posts/generate/service";
import { getActiveVisualReferenceStyles } from "@/features/visual-references/service";
import {
  GENERATION_PLAN_VERSION,
  type GenerationPlanV2,
} from "@/lib/ai/playbooks/contracts";
import { runDeterministicPostChecks } from "@/lib/ai/playbooks/deterministic-checks";
import { buildStrategyCompatibility } from "@/lib/ai/playbooks/strategy-compatibility";

export type McpToolDefinition = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (
    ctx: VerifiedMcpContext,
    args: Record<string, unknown>,
  ) => Promise<unknown>;
};

function hasPermission(
  ctx: VerifiedMcpContext,
  permission: ClientPermission,
): boolean {
  return ctx.role === "client_admin" || ctx.permissions.includes(permission);
}

function isAdmin(ctx: VerifiedMcpContext): boolean {
  return ctx.role === "client_admin";
}

function ensureWriteScope(ctx: VerifiedMcpContext) {
  if (!ctx.scopes.includes("virel:write") && ctx.scopes.length > 0) {
    throw new Error("This OAuth token does not have virel:write permission.");
  }
}

async function getAccountToday(
  admin: ReturnType<typeof createAdminClient>,
  clientId: string,
): Promise<string> {
  const { data } = await admin
    .from("calendar_defaults")
    .select("timezone")
    .eq("client_id", clientId)
    .maybeSingle<{ timezone: string | null }>();
  return todayInTimezone(data?.timezone);
}

async function getOrCreateMonthCalendar(
  admin: ReturnType<typeof createAdminClient>,
  clientId: string,
  userId: string,
  monthKey: string,
): Promise<{ id: string; plan_revision: number }> {
  const monthDate = monthKeyToDate(monthKey);
  const { data: existing } = await admin
    .from("content_calendars")
    .select("id, plan_revision")
    .eq("client_id", clientId)
    .eq("month", monthDate)
    .maybeSingle<{ id: string; plan_revision: number }>();
  if (existing) return existing;

  const { data: created, error } = await admin
    .from("content_calendars")
    .insert({
      client_id: clientId,
      month: monthDate,
      timezone: "UTC",
      post_count: 60,
      share_experience: 100,
      share_asset: 0,
      share_evergreen: 0,
      share_news: 0,
      news_cap_percent: 0,
      created_by: userId,
      updated_by: userId,
    })
    .select("id, plan_revision")
    .maybeSingle<{ id: string; plan_revision: number }>();

  if (error || !created) {
    const { data: retry } = await admin
      .from("content_calendars")
      .select("id, plan_revision")
      .eq("client_id", clientId)
      .eq("month", monthDate)
      .maybeSingle<{ id: string; plan_revision: number }>();
    if (retry) return retry;
    throw new Error("Could not initialize month calendar.");
  }
  return created;
}

async function reserveSlotViaAdmin(params: {
  admin: ReturnType<typeof createAdminClient>;
  clientId: string;
  userId: string;
  monthKey: string;
  date: string;
  sourceId: string;
  sourceType: "founder_experience" | "content_resource";
  draftBrief?: Record<string, unknown>;
}): Promise<{ slotId: string; calendarId: string }> {
  const { admin, clientId, userId, monthKey, date, sourceId, sourceType } = params;
  const cal = await getOrCreateMonthCalendar(admin, clientId, userId, monthKey);
  const bucket = sourceType === "content_resource" ? "asset" : "experience";

  const { data: maxSlot } = await admin
    .from("calendar_slots")
    .select("slot_index")
    .eq("calendar_id", cal.id)
    .eq("client_id", clientId)
    .neq("status", "cancelled")
    .order("slot_index", { ascending: false })
    .limit(1)
    .maybeSingle<{ slot_index: number }>();

  const nextIndex = (maxSlot?.slot_index ?? 0) + 1;
  const nextRevision = (cal.plan_revision ?? 0) + 1;

  const { data: usage, error: usageErr } = await admin
    .from("source_usage")
    .insert({
      client_id: clientId,
      source_id: sourceId,
      source_type: sourceType,
      channel: "calendar_slot",
      status: "reserved",
    })
    .select("id")
    .maybeSingle<{ id: string }>();

  if (usageErr || !usage) {
    throw new Error("Could not reserve Content Bank entry.");
  }

  const { data: slot, error: slotErr } = await admin
    .from("calendar_slots")
    .insert({
      client_id: clientId,
      calendar_id: cal.id,
      slot_index: nextIndex,
      bucket,
      requested_bucket: bucket,
      status: "reserved",
      source_id: sourceId,
      source_type: sourceType,
      source_usage_id: usage.id,
      plan_revision: nextRevision,
      scheduled_date: date,
      ...(params.draftBrief ? { draft_brief: params.draftBrief } : {}),
    })
    .select("id")
    .maybeSingle<{ id: string }>();

  if (slotErr || !slot) {
    await admin.from("source_usage").delete().eq("id", usage.id);
    throw new Error("Could not create calendar slot.");
  }

  await admin
    .from("content_calendars")
    .update({ plan_revision: nextRevision, planned_at: new Date().toISOString(), updated_by: userId })
    .eq("id", cal.id)
    .eq("client_id", clientId);

  return { slotId: slot.id, calendarId: cal.id };
}

export const VIREL_MCP_TOOLS: McpToolDefinition[] = [
  // =========================================================================
  // DEPARTMENT 1: WORKSPACE, BRAND & PROFILE SETUP (4 tools)
  // =========================================================================
  {
    name: "get_workspace_overview",
    description:
      "Get a high-level overview of the connected Virel workspace: workspace name, Content Bank counts, pending posts needing review, current month calendar slot counts, and latest research briefing date.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: async (ctx) => {
      const admin = createAdminClient();
      const today = await getAccountToday(admin, ctx.clientId);
      const currentMonth = today.slice(0, 7);

      const [clientRes, expCount, resCount, postsRes, calRes, briefRes] =
        await Promise.all([
          admin
            .from("clients")
            .select("id, name, founder_name, industry")
            .eq("id", ctx.clientId)
            .is("deleted_at", null)
            .maybeSingle(),
          admin
            .from("founder_experiences")
            .select("id", { count: "exact", head: true })
            .eq("client_id", ctx.clientId)
            .is("deleted_at", null)
            .neq("readiness", "archived"),
          admin
            .from("content_resources")
            .select("id", { count: "exact", head: true })
            .eq("client_id", ctx.clientId)
            .is("deleted_at", null)
            .eq("active", true),
          admin
            .from("posts")
            .select("status")
            .eq("client_id", ctx.clientId)
            .is("deleted_at", null),
          admin
            .from("calendar_slots")
            .select("status")
            .eq("client_id", ctx.clientId)
            .gte("scheduled_date", `${currentMonth}-01`)
            .neq("status", "cancelled"),
          admin
            .from("research_briefings")
            .select("id, created_at, summary")
            .eq("client_id", ctx.clientId)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle(),
        ]);

      const postCounts: Record<string, number> = {};
      for (const p of postsRes.data ?? []) {
        postCounts[p.status] = (postCounts[p.status] ?? 0) + 1;
      }

      return {
        workspace: clientRes.data,
        today,
        currentMonth,
        contentBank: {
          activeExperiencesAndEvidence: expCount.count ?? 0,
          activeLeadMagnets: resCount.count ?? 0,
        },
        postsByStatus: postCounts,
        upcomingCalendarSlots: (calRes.data ?? []).length,
        latestResearchBriefing: briefRes.data ?? null,
        appBaseUrl: `${ctx.origin}/client/${ctx.clientId}`,
      };
    },
  },
  {
    name: "get_brand_and_profile_setup",
    description:
      "Read the workspace's Personal Brand, Company, Your Ideal Client (ICP + Pain Points), Your Offer, and Visual & Design System setup.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: async (ctx) => {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("clients")
        .select(
          "name, founder_name, role_and_work, personal_positioning, personal_readers, content_pillars, principles, business_mentions, industry, business_description, business_positioning, business_messaging, primary_icp, audience_understanding, pain_points, main_offer, delivery_approach, commercial_details, structured_icp, structured_offer, visual_design_system",
        )
        .eq("id", ctx.clientId)
        .is("deleted_at", null)
        .maybeSingle();

      if (error || !data) throw new Error("Could not load Brand & Profile setup.");
      return data;
    },
  },
  {
    name: "list_profile_docs",
    description:
      "List uploaded Brand & Strategy reference documents (e.g. Personal Brand Strategy.md, Avelune Brief.md) stored in Settings -> Profile Docs.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: async (ctx) => {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("client_documents")
        .select("id, filename, purpose, status, version, updated_at")
        .eq("client_id", ctx.clientId)
        .eq("purpose", "profile_reference")
        .is("deleted_at", null)
        .order("updated_at", { ascending: false });

      if (error) throw new Error("Could not list Profile Docs.");
      return { documents: data ?? [] };
    },
  },
  {
    name: "get_profile_doc",
    description: "Read the full Markdown text of a specific Profile Reference document by ID.",
    inputSchema: {
      type: "object",
      properties: {
        documentId: { type: "string", description: "UUID of the profile document" },
      },
      required: ["documentId"],
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      const documentId = z.string().uuid().parse(args.documentId);
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("client_documents")
        .select("id, filename, purpose, status, content_text, updated_at")
        .eq("id", documentId)
        .eq("client_id", ctx.clientId)
        .is("deleted_at", null)
        .maybeSingle();

      if (error || !data) throw new Error("Profile document not found.");
      return data;
    },
  },

  // =========================================================================
  // DEPARTMENT 2: CONTENT BANK (5 tools)
  // =========================================================================
  {
    name: "search_content_bank",
    description:
      "Search and filter Content Bank entries (experiences, observations, experiments, case studies, private evidence, and lead magnets / reader downloads).",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Optional keyword search across title/notes/takeaway" },
        category: {
          type: "string",
          enum: [...CONTENT_BANK_CATEGORIES],
          description: "Optional category filter",
        },
        readiness: {
          type: "string",
          enum: [...CONTENT_BANK_READINESS],
          description: "Optional readiness filter (defaults to ready & draft)",
        },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 25 },
      },
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      const queryText = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
      const category = typeof args.category === "string" ? args.category : null;
      const readiness = typeof args.readiness === "string" ? args.readiness : null;
      const limit = typeof args.limit === "number" ? Math.min(Math.max(args.limit, 1), 50) : 25;

      const admin = createAdminClient();
      const [expRes, resRes] = await Promise.all([
        category === "lead_magnet"
          ? Promise.resolve({ data: [] })
          : admin
              .from("founder_experiences")
              .select("id, title, category, entry_type, takeaway, raw_notes, readiness, allow_reuse, updated_at")
              .eq("client_id", ctx.clientId)
              .is("deleted_at", null)
              .order("updated_at", { ascending: false })
              .limit(100),
        category && category !== "lead_magnet"
          ? Promise.resolve({ data: [] })
          : admin
              .from("content_resources")
              .select("id, title, category, resource_type, description, problem_solved, keyword, delivery_url, readiness, allow_reuse, active, comment_gate_approved, updated_at")
              .eq("client_id", ctx.clientId)
              .is("deleted_at", null)
              .order("updated_at", { ascending: false })
              .limit(100),
      ]);

      const combined = [
        ...(expRes.data ?? []).map((e) => ({
          id: e.id,
          sourceType: "founder_experience" as const,
          title: e.title,
          category: e.category ?? "observation",
          takeaway: e.takeaway,
          preview: (e.raw_notes ?? "").slice(0, 240),
          readiness: e.readiness ?? "ready",
          allowReuse: Boolean(e.allow_reuse),
          updatedAt: e.updated_at,
        })),
        ...(resRes.data ?? []).map((r) => ({
          id: r.id,
          sourceType: "content_resource" as const,
          title: r.title,
          category: "lead_magnet",
          takeaway: r.problem_solved ?? r.description,
          keyword: r.keyword,
          deliveryUrl: r.delivery_url,
          commentGateApproved: Boolean(r.comment_gate_approved),
          readiness: r.readiness ?? "ready",
          allowReuse: Boolean(r.allow_reuse),
          updatedAt: r.updated_at,
        })),
      ]
        .filter((item) => {
          if (readiness) {
            if (item.readiness !== readiness) return false;
          } else if (item.readiness === "archived") {
            return false;
          }
          if (category && item.category !== category) return false;
          if (queryText) {
            const hay = `${item.title} ${item.takeaway ?? ""} ${"preview" in item ? item.preview : ""}`.toLowerCase();
            if (!hay.includes(queryText)) return false;
          }
          return true;
        })
        .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
        .slice(0, limit);

      return { count: combined.length, entries: combined };
    },
  },
  {
    name: "get_content_bank_entry",
    description: "Read the full details and usage history of one Content Bank entry.",
    inputSchema: {
      type: "object",
      properties: {
        entryId: { type: "string" },
        sourceType: { type: "string", enum: ["founder_experience", "content_resource"] },
      },
      required: ["entryId", "sourceType"],
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      const entryId = z.string().uuid().parse(args.entryId);
      const sourceType = z.enum(["founder_experience", "content_resource"]).parse(args.sourceType);
      const admin = createAdminClient();
      const table = sourceType === "content_resource" ? "content_resources" : "founder_experiences";

      const [{ data: entry }, { data: usage }] = await Promise.all([
        admin
          .from(table)
          .select("*")
          .eq("id", entryId)
          .eq("client_id", ctx.clientId)
          .is("deleted_at", null)
          .maybeSingle(),
        admin
          .from("source_usage")
          .select("id, channel, status, post_id, angle, takeaway, created_at")
          .eq("client_id", ctx.clientId)
          .eq("source_id", entryId)
          .order("created_at", { ascending: false })
          .limit(20),
      ]);

      if (!entry) throw new Error("Content Bank entry not found.");
      return { sourceType, entry, usageHistory: usage ?? [] };
    },
  },
  {
    name: "create_content_bank_entry",
    description:
      "Save a new entry to Content Bank (e.g. a ChatGPT-researched topic brief, founder experience, observation, case study, private evidence doc, or lead magnet).",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string", enum: [...CONTENT_BANK_CATEGORIES] },
        title: { type: "string", description: "Short clear title" },
        rawNotes: { type: "string", description: "Full notes, research summary, or document text" },
        takeaway: { type: "string", description: "Primary takeaway or core thesis" },
        whatHappened: { type: "string", description: "Concrete facts, proof, or what happened" },
        whatWasLearned: { type: "string", description: "Practitioner interpretation or lesson" },
        whyItMatters: { type: "string", description: "Why the target audience should care" },
        allowReuse: { type: "boolean", default: false, description: "Allow using this entry across multiple posts/calendar slots" },
        readiness: { type: "string", enum: ["draft", "ready"], default: "ready" },
        // Lead magnet fields (only when category === 'lead_magnet')
        resourceType: { type: "string", enum: ["guide", "template", "checklist", "framework", "report"] },
        keyword: { type: "string" },
        deliveryUrl: { type: "string" },
        deliveryInstructions: { type: "string" },
        commentGateApproved: { type: "boolean" },
        entryType: {
          type: "string",
          enum: ["work_log", "ai_research"],
          description:
            "Use 'ai_research' when pushing Grokbot or ChatGPT research opportunities so they appear in Content Bank -> AI Research awaiting founder opinion or approval.",
        },
        sourceUrl: { type: "string", description: "Primary source URL for AI Research items" },
        sourceSummary: { type: "string", description: "Concise verified summary of the source" },
        centralArgument: { type: "string", description: "One sharp, defensible thesis statement" },
        strategicRationale: { type: "string", description: "Pillar/funnel rationale and why it matters now" },
        practicalValue: { type: "string", description: "Concrete operator checks or actions" },
      },
      required: ["category", "title"],
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      ensureWriteScope(ctx);
      const category = z.enum(CONTENT_BANK_CATEGORIES).parse(args.category);
      const title = z.string().trim().min(1).max(200).parse(args.title);
      const isResource = category === "lead_magnet";
      const isAiResearch = args.entryType === "ai_research";

      if (isResource && !isAdmin(ctx)) {
        throw new Error("Only Account Admins can create Lead Magnet resources.");
      }
      if (!isResource && !hasPermission(ctx, "founder_experience_manage") && !hasPermission(ctx, "research_contribute")) {
        throw new Error("You lack permission to create Content Bank entries.");
      }

      const admin = createAdminClient();
      // AI Research pushed from Grokbot/ChatGPT defaults to 'draft' so Jawad can triage (Add Opinion or Approve) in Virel.
      const readiness =
        args.readiness === "ready"
          ? "ready"
          : args.readiness === "draft"
            ? "draft"
            : isAiResearch
              ? "draft"
              : "ready";
      const allowReuse = Boolean(args.allowReuse);

      const structuredParts = [
        typeof args.sourceUrl === "string" && args.sourceUrl.trim()
          ? `Source URL: ${args.sourceUrl.trim()}`
          : null,
        typeof args.sourceSummary === "string" && args.sourceSummary.trim()
          ? `## Source Summary\n${args.sourceSummary.trim()}`
          : null,
        typeof args.centralArgument === "string" && args.centralArgument.trim()
          ? `## Central Argument\n${args.centralArgument.trim()}`
          : null,
        typeof args.strategicRationale === "string" && args.strategicRationale.trim()
          ? `## Strategic Rationale\n${args.strategicRationale.trim()}`
          : null,
        typeof args.practicalValue === "string" && args.practicalValue.trim()
          ? `## Practical Value\n${args.practicalValue.trim()}`
          : null,
      ].filter(Boolean);

      const combinedNotes = [
        ...structuredParts,
        typeof args.rawNotes === "string" && args.rawNotes.trim() ? args.rawNotes.trim() : null,
      ]
        .filter(Boolean)
        .join("\n\n")
        .slice(0, 30_000);
      const rawNotes = combinedNotes || null;

      if (isResource) {
        const keyword = typeof args.keyword === "string" && args.keyword.trim() ? args.keyword.trim() : "GUIDE";
        const { data: inserted, error } = await admin
          .from("content_resources")
          .insert({
            client_id: ctx.clientId,
            created_by_user_id: ctx.userId,
            category: "lead_magnet",
            title,
            resource_type: typeof args.resourceType === "string" ? args.resourceType : "guide",
            description: typeof args.takeaway === "string" ? args.takeaway.trim() : null,
            problem_solved: typeof args.whyItMatters === "string" ? args.whyItMatters.trim() : null,
            keyword,
            delivery_url: typeof args.deliveryUrl === "string" ? args.deliveryUrl.trim() : "",
            delivery_instructions: typeof args.deliveryInstructions === "string" ? args.deliveryInstructions.trim() : null,
            raw_notes: rawNotes,
            readiness,
            allow_reuse: allowReuse,
            active: true,
            comment_gate_approved: Boolean(args.commentGateApproved),
          })
          .select("id, title")
          .maybeSingle();

        if (error || !inserted) throw new Error("Could not save lead magnet to Content Bank.");
        return { id: inserted.id, sourceType: "content_resource", title: inserted.title };
      }

      const whatHappened =
        (typeof args.whatHappened === "string" && args.whatHappened.trim()) ||
        (typeof args.sourceSummary === "string" && args.sourceSummary.trim()) ||
        rawNotes ||
        title;
      const takeaway =
        (typeof args.takeaway === "string" && args.takeaway.trim()) ||
        (typeof args.centralArgument === "string" && args.centralArgument.trim()) ||
        null;
      const whyItMatters =
        (typeof args.whyItMatters === "string" && args.whyItMatters.trim()) ||
        (typeof args.strategicRationale === "string" && args.strategicRationale.trim()) ||
        null;

      const { data: inserted, error } = await admin
        .from("founder_experiences")
        .insert({
          client_id: ctx.clientId,
          category,
          entry_type: isAiResearch ? "trend_reaction" : "work_log",
          ...(isAiResearch ? { reaction_type: "observation" } : {}),
          title,
          what_happened: whatHappened.slice(0, 4_000),
          what_was_learned: typeof args.whatWasLearned === "string" ? args.whatWasLearned.trim().slice(0, 4_000) : null,
          why_it_matters: whyItMatters ? whyItMatters.slice(0, 4_000) : null,
          takeaway: takeaway ? takeaway.slice(0, 2_000) : null,
          raw_notes: rawNotes,
          readiness,
          allow_reuse: allowReuse,
        })
        .select("id, title, entry_type, readiness")
        .maybeSingle();

      if (error || !inserted) throw new Error("Could not save entry to Content Bank.");
      return {
        id: inserted.id,
        sourceType: "founder_experience",
        entryType: isAiResearch ? "ai_research" : "work_log",
        readiness: inserted.readiness,
        title: inserted.title,
      };
    },
  },
  {
    name: "update_content_bank_entry",
    description: "Update title, notes, takeaway, readiness, or allowReuse on an existing Content Bank entry.",
    inputSchema: {
      type: "object",
      properties: {
        entryId: { type: "string" },
        sourceType: { type: "string", enum: ["founder_experience", "content_resource"] },
        title: { type: "string" },
        rawNotes: { type: "string" },
        takeaway: { type: "string" },
        allowReuse: { type: "boolean" },
        readiness: { type: "string", enum: ["draft", "ready", "archived"] },
      },
      required: ["entryId", "sourceType"],
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      ensureWriteScope(ctx);
      const entryId = z.string().uuid().parse(args.entryId);
      const sourceType = z.enum(["founder_experience", "content_resource"]).parse(args.sourceType);

      if (sourceType === "content_resource" && !isAdmin(ctx)) {
        throw new Error("Only Account Admins can update Lead Magnet resources.");
      }
      if (sourceType === "founder_experience" && !hasPermission(ctx, "founder_experience_manage")) {
        throw new Error("You lack permission to edit Content Bank entries.");
      }

      const patch: Record<string, unknown> = {};
      if (typeof args.title === "string" && args.title.trim()) patch.title = args.title.trim().slice(0, 200);
      if (typeof args.rawNotes === "string") patch.raw_notes = args.rawNotes.trim().slice(0, 30_000);
      if (typeof args.allowReuse === "boolean") patch.allow_reuse = args.allowReuse;
      if (typeof args.readiness === "string") patch.readiness = args.readiness;
      if (typeof args.takeaway === "string") {
        if (sourceType === "content_resource") patch.description = args.takeaway.trim().slice(0, 2_000);
        else patch.takeaway = args.takeaway.trim().slice(0, 2_000);
      }

      if (Object.keys(patch).length === 0) throw new Error("Provide at least one field to update.");

      const admin = createAdminClient();
      const table = sourceType === "content_resource" ? "content_resources" : "founder_experiences";
      const { data, error } = await admin
        .from(table)
        .update(patch)
        .eq("id", entryId)
        .eq("client_id", ctx.clientId)
        .is("deleted_at", null)
        .select("id, title, readiness, allow_reuse")
        .maybeSingle();

      if (error || !data) throw new Error("Could not update Content Bank entry.");
      return { updated: data };
    },
  },
  {
    name: "archive_content_bank_entry",
    description: "Safely archive a Content Bank entry (never hard-deletes).",
    inputSchema: {
      type: "object",
      properties: {
        entryId: { type: "string" },
        sourceType: { type: "string", enum: ["founder_experience", "content_resource"] },
      },
      required: ["entryId", "sourceType"],
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      ensureWriteScope(ctx);
      const entryId = z.string().uuid().parse(args.entryId);
      const sourceType = z.enum(["founder_experience", "content_resource"]).parse(args.sourceType);
      const admin = createAdminClient();
      const table = sourceType === "content_resource" ? "content_resources" : "founder_experiences";
      const patch =
        sourceType === "content_resource"
          ? { readiness: "archived", active: false }
          : { readiness: "archived" };

      const { data, error } = await admin
        .from(table)
        .update(patch)
        .eq("id", entryId)
        .eq("client_id", ctx.clientId)
        .is("deleted_at", null)
        .select("id, title")
        .maybeSingle();

      if (error || !data) throw new Error("Content Bank entry not found.");
      return { archived: true, id: data.id, title: data.title };
    },
  },

  // =========================================================================
  // DEPARTMENT 3: MONTHLY CALENDAR & SCHEDULING (6 tools)
  // =========================================================================
  {
    name: "get_month_calendar",
    description: "Read all scheduled, reserved, drafted, and published slots for a given month (YYYY-MM).",
    inputSchema: {
      type: "object",
      properties: {
        monthKey: { type: "string", description: "Month in YYYY-MM format (defaults to current month)" },
      },
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      const admin = createAdminClient();
      const today = await getAccountToday(admin, ctx.clientId);
      const monthKey =
        typeof args.monthKey === "string" && /^\d{4}-\d{2}$/.test(args.monthKey)
          ? args.monthKey
          : today.slice(0, 7);

      const { data: cal } = await admin
        .from("content_calendars")
        .select("id, month, plan_revision")
        .eq("client_id", ctx.clientId)
        .eq("month", monthKeyToDate(monthKey))
        .maybeSingle<{ id: string; month: string; plan_revision: number }>();

      if (!cal) {
        return { monthKey, today, slots: [] };
      }

      const { data: slots } = await admin
        .from("calendar_slots")
        .select("id, scheduled_date, status, bucket, source_id, source_type, post_id, draft_brief")
        .eq("client_id", ctx.clientId)
        .eq("calendar_id", cal.id)
        .neq("status", "cancelled")
        .order("scheduled_date", { ascending: true });

      return {
        monthKey,
        today,
        calendarId: cal.id,
        planRevision: cal.plan_revision,
        slots: slots ?? [],
      };
    },
  },
  {
    name: "preview_month_plan",
    description:
      "Run Virel's AI Monthly Calendar Strategist to generate a preview plan for a month (YYYY-MM). Returns a signed previewId and previewToken that must be shown to the user before calling commit_month_plan.",
    inputSchema: {
      type: "object",
      properties: {
        monthKey: { type: "string", description: "Target month in YYYY-MM (current or next month)" },
        cadence: { type: "string", enum: [...CALENDAR_CADENCES], default: "weekdays" },
        commercialPercent: { type: "integer", minimum: 0, maximum: 40, default: 15 },
        monthlyFocus: { type: "string", description: "Optional themes to emphasize this month" },
        skipOccupiedDates: { type: "boolean", default: true },
      },
      required: ["monthKey"],
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      if (!hasPermission(ctx, "ideas_manage")) {
        throw new Error("You need Manage ideas permission to plan the calendar.");
      }
      const monthKey = z.string().regex(/^\d{4}-\d{2}$/).parse(args.monthKey);
      const cadence = z.enum(CALENDAR_CADENCES).default("weekdays").parse(args.cadence);
      const commercialPercent = z.number().int().min(0).max(40).default(15).parse(args.commercialPercent ?? 15);
      const monthlyFocus = typeof args.monthlyFocus === "string" ? args.monthlyFocus.trim() : undefined;
      const skipOccupiedDates = args.skipOccupiedDates !== false;

      const admin = createAdminClient();
      const today = await getAccountToday(admin, ctx.clientId);
      if (!addableMonths(today).includes(monthKey)) {
        throw new Error("You can only plan the current month or next month.");
      }

      const { data: cal } = await admin
        .from("content_calendars")
        .select("id")
        .eq("client_id", ctx.clientId)
        .eq("month", monthKeyToDate(monthKey))
        .maybeSingle<{ id: string }>();

      const { data: existingSlots } = cal
        ? await admin
            .from("calendar_slots")
            .select("scheduled_date, source_id")
            .eq("client_id", ctx.clientId)
            .eq("calendar_id", cal.id)
            .neq("status", "cancelled")
        : { data: [] };

      const occupiedDates = new Set(
        (existingSlots ?? [])
          .map((s) => s.scheduled_date)
          .filter((d): d is string => Boolean(d)),
      );
      const targetDates = computeTargetDates({
        monthKey,
        today,
        cadence,
        occupiedDates,
        skipOccupiedDates,
      });
      if (targetDates.length === 0) {
        throw new Error("No open dates left in this month for the chosen cadence.");
      }

      const [clientRes, profileReferences, expRes, resRes] = await Promise.all([
        admin
          .from("clients")
          .select("founder_name, role_and_work, personal_positioning, personal_readers, content_pillars, principles, business_mentions, industry, business_description, business_positioning, business_messaging, primary_icp, pain_points, main_offer, banned_topics")
          .eq("id", ctx.clientId)
          .is("deleted_at", null)
          .maybeSingle(),
        loadProfileReferenceContext(admin, ctx.clientId, {
          query: monthlyFocus || "personal brand positioning pillars audience content strategy",
          maxExcerpts: 10,
          maxTotalChars: 9_000,
        }),
        admin
          .from("founder_experiences")
          .select("id, title, takeaway, category, allow_reuse")
          .eq("client_id", ctx.clientId)
          .eq("readiness", "ready")
          .is("deleted_at", null)
          .limit(30),
        admin
          .from("content_resources")
          .select("id, title, problem_solved, allow_reuse")
          .eq("client_id", ctx.clientId)
          .eq("readiness", "ready")
          .eq("active", true)
          .is("deleted_at", null)
          .limit(15),
      ]);

      const c = clientRes.data;
      if (!c) throw new Error("Could not load Brand & Context.");

      const alreadyUsed = new Set(
        (existingSlots ?? []).map((s) => s.source_id).filter((id): id is string => Boolean(id)),
      );
      const inventory = [
        ...(expRes.data ?? [])
          .filter((e) => !alreadyUsed.has(e.id))
          .map((e) => ({
            id: e.id,
            sourceType: "founder_experience" as const,
            title: e.title,
            summary: e.takeaway,
            category: e.category ?? "observation",
            allowReuse: Boolean(e.allow_reuse),
            usageCount: 0,
          })),
        ...(resRes.data ?? [])
          .filter((r) => !alreadyUsed.has(r.id))
          .map((r) => ({
            id: r.id,
            sourceType: "content_resource" as const,
            title: r.title,
            summary: r.problem_solved,
            category: "lead_magnet",
            allowReuse: Boolean(r.allow_reuse),
            usageCount: 0,
          })),
      ];

      const agentResult = await runMonthPlannerAgent({
        clientId: ctx.clientId,
        userId: ctx.userId,
        monthKey,
        targetDates,
        cadence,
        commercialPercent,
        monthlyFocus,
        brandContext: {
          founderName: c.founder_name,
          roleAndWork: c.role_and_work,
          personalPositioning: c.personal_positioning,
          personalReaders: c.personal_readers,
          contentPillars: c.content_pillars,
          principles: c.principles,
          businessMentions: c.business_mentions,
          industry: c.industry,
          businessDescription: c.business_description,
          businessPositioning: c.business_positioning,
          businessMessaging: c.business_messaging,
          primaryIcp: c.primary_icp,
          painPoints: c.pain_points,
          mainOffer: c.main_offer,
          bannedTopics: c.banned_topics,
        },
        profileReferences,
        inventory,
        existingTitles: [],
      });

      if (!agentResult.ok) {
        throw new Error("Could not generate monthly plan preview.");
      }

      const previewId = randomUUID();
      const previewToken = signMonthPlanPreview({
        clientId: ctx.clientId,
        monthKey,
        previewId,
        slots: agentResult.slots,
      });

      return {
        previewId,
        previewToken,
        monthKey,
        strategySummary: agentResult.strategySummary,
        slotCount: agentResult.slots.length,
        slots: agentResult.slots,
        note: "Present this preview to the user and only call commit_month_plan once they explicitly confirm.",
      };
    },
  },
  {
    name: "commit_month_plan",
    description:
      "Commit a previously reviewed monthly calendar preview into the calendar. Requires exact previewId, previewToken, slots from preview_month_plan, and confirm=true. Safe to retry (idempotent).",
    inputSchema: {
      type: "object",
      properties: {
        monthKey: { type: "string" },
        previewId: { type: "string" },
        previewToken: { type: "string" },
        slots: { type: "array", items: { type: "object" } },
        confirm: { type: "boolean", description: "Must be true after explicit user approval" },
      },
      required: ["monthKey", "previewId", "previewToken", "slots", "confirm"],
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      ensureWriteScope(ctx);
      if (!hasPermission(ctx, "ideas_manage")) {
        throw new Error("You need Manage ideas permission to commit the calendar.");
      }
      if (args.confirm !== true) {
        throw new Error("Explicit user confirmation (confirm: true) is required before committing.");
      }
      const monthKey = z.string().regex(/^\d{4}-\d{2}$/).parse(args.monthKey);
      const previewId = z.string().uuid().parse(args.previewId);
      const previewToken = z.string().min(20).parse(args.previewToken);
      const slots = z.array(proposedMonthSlotSchema).min(1).max(31).parse(args.slots);

      const verified = verifyMonthPlanPreview({
        clientId: ctx.clientId,
        monthKey,
        previewId,
        previewToken,
        slots,
      });
      if (!verified.ok) {
        throw new Error(`Preview verification failed (${verified.reason}). Generate a fresh preview.`);
      }

      const admin = createAdminClient();
      const cal = await getOrCreateMonthCalendar(admin, ctx.clientId, ctx.userId, monthKey);
      const { data: existingSlots } = await admin
        .from("calendar_slots")
        .select("source_id")
        .eq("client_id", ctx.clientId)
        .eq("calendar_id", cal.id)
        .neq("status", "cancelled");

      const committedSourceIds = new Set(
        (existingSlots ?? []).map((s) => s.source_id).filter((id): id is string => Boolean(id)),
      );

      const { data: existingBriefs } = await admin
        .from("founder_experiences")
        .select("id, raw_notes")
        .eq("client_id", ctx.clientId)
        .is("deleted_at", null)
        .like("raw_notes", `%[month-plan:${previewId}:%`);

      const briefIdByMarker = new Map<string, string>();
      for (const row of existingBriefs ?? []) {
        const firstLine = (row.raw_notes ?? "").split("\n")[0]?.trim();
        if (firstLine?.startsWith(`[month-plan:${previewId}:`)) {
          briefIdByMarker.set(firstLine, row.id);
        }
      }

      let addedCount = 0;
      let alreadyCommittedCount = 0;

      for (const slot of slots as ProposedMonthSlot[]) {
        let sourceId = slot.sourceId;
        let sourceType: "founder_experience" | "content_resource" =
          slot.sourceType ?? "founder_experience";

        if (slot.sourceKind === "content_bank" && sourceId) {
          if (committedSourceIds.has(sourceId)) {
            alreadyCommittedCount += 1;
            continue;
          }
        } else {
          const marker = `[month-plan:${previewId}:${slot.date}:${computeSlotFingerprint(slot).slice(0, 12)}]`;
          const existingId = briefIdByMarker.get(marker);
          if (existingId) {
            if (committedSourceIds.has(existingId)) {
              alreadyCommittedCount += 1;
              continue;
            }
            sourceId = existingId;
            sourceType = "founder_experience";
          } else {
            const { data: created, error } = await admin
              .from("founder_experiences")
              .insert({
                client_id: ctx.clientId,
                category: "observation",
                entry_type: "work_log",
                title: slot.title,
                what_happened: slot.angle,
                takeaway: slot.primaryTakeaway,
                why_it_matters: slot.rationale,
                raw_notes: `${marker}\n[AI Monthly Calendar Brief]\nCluster: ${slot.cluster}\nPillar: ${slot.pillar}\nFunnel: ${slot.funnelStage} | Depth: ${slot.depthLevel}`,
                readiness: "ready",
                allow_reuse: false,
              })
              .select("id")
              .maybeSingle<{ id: string }>();
            if (error || !created) continue;
            sourceId = created.id;
            sourceType = "founder_experience";
            briefIdByMarker.set(marker, created.id);
          }
        }

        await reserveSlotViaAdmin({
          admin,
          clientId: ctx.clientId,
          userId: ctx.userId,
          monthKey,
          date: slot.date,
          sourceId,
          sourceType,
          draftBrief: {
            topic: `${slot.title} — ${slot.angle}`.slice(0, 500),
            contentGoal: slot.contentGoal,
            postType: slot.postType,
            funnelStage: slot.funnelStage,
            contentPillar: slot.pillar.slice(0, 500),
            intendedReader: slot.intendedReader.slice(0, 500),
            primaryTakeaway: slot.primaryTakeaway.slice(0, 700),
          },
        });
        committedSourceIds.add(sourceId);
        addedCount += 1;
      }

      return {
        monthKey,
        addedCount,
        alreadyCommittedCount,
        calendarUrl: `${ctx.origin}/client/${ctx.clientId}/calendar?month=${monthKey}`,
      };
    },
  },
  {
    name: "add_calendar_entry",
    description: "Schedule a Content Bank entry onto a specific date (YYYY-MM-DD). Supports multiple posts per day.",
    inputSchema: {
      type: "object",
      properties: {
        sourceId: { type: "string" },
        sourceType: { type: "string", enum: ["founder_experience", "content_resource"] },
        date: { type: "string", description: "YYYY-MM-DD (today or later, current or next month)" },
      },
      required: ["sourceId", "sourceType", "date"],
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      ensureWriteScope(ctx);
      if (!hasPermission(ctx, "ideas_manage")) {
        throw new Error("You need Manage ideas permission to add calendar entries.");
      }
      const sourceId = z.string().uuid().parse(args.sourceId);
      const sourceType = z.enum(["founder_experience", "content_resource"]).parse(args.sourceType);
      const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(args.date);

      const admin = createAdminClient();
      const today = await getAccountToday(admin, ctx.clientId);
      const monthKey = date.slice(0, 7);
      if (date < today || !addableMonths(today).includes(monthKey)) {
        throw new Error("Choose today or a future date in the current or next month.");
      }

      const res = await reserveSlotViaAdmin({
        admin,
        clientId: ctx.clientId,
        userId: ctx.userId,
        monthKey,
        date,
        sourceId,
        sourceType,
      });

      return {
        scheduled: true,
        slotId: res.slotId,
        date,
        calendarUrl: `${ctx.origin}/client/${ctx.clientId}/calendar?month=${monthKey}`,
      };
    },
  },
  {
    name: "move_calendar_slots",
    description: "Move one or more reserved (un-drafted) calendar slots to new YYYY-MM-DD dates.",
    inputSchema: {
      type: "object",
      properties: {
        moves: {
          type: "array",
          items: {
            type: "object",
            properties: {
              slotId: { type: "string" },
              date: { type: "string" },
            },
            required: ["slotId", "date"],
          },
          minItems: 1,
          maxItems: 31,
        },
      },
      required: ["moves"],
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      ensureWriteScope(ctx);
      if (!hasPermission(ctx, "ideas_manage")) {
        throw new Error("You need Manage ideas permission to reschedule slots.");
      }
      const moves = z
        .array(z.object({ slotId: z.string().uuid(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }))
        .min(1)
        .max(31)
        .parse(args.moves);

      const admin = createAdminClient();
      let moved = 0;
      for (const move of moves) {
        const { data } = await admin
          .from("calendar_slots")
          .update({ scheduled_date: move.date })
          .eq("id", move.slotId)
          .eq("client_id", ctx.clientId)
          .in("status", ["reserved", "planned"])
          .is("post_id", null)
          .select("id")
          .maybeSingle();
        if (data) moved += 1;
      }
      return { moved };
    },
  },
  {
    name: "cancel_calendar_slots",
    description: "Cancel un-drafted calendar slots and release their Content Bank reservations.",
    inputSchema: {
      type: "object",
      properties: {
        slotIds: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 31 },
      },
      required: ["slotIds"],
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      ensureWriteScope(ctx);
      if (!hasPermission(ctx, "ideas_manage")) {
        throw new Error("You need Manage ideas permission to cancel slots.");
      }
      const slotIds = z.array(z.string().uuid()).min(1).max(31).parse(args.slotIds);
      const admin = createAdminClient();

      const { data: slots } = await admin
        .from("calendar_slots")
        .select("id, source_usage_id")
        .eq("client_id", ctx.clientId)
        .in("id", slotIds)
        .is("post_id", null)
        .neq("status", "cancelled");

      const usageIds = (slots ?? [])
        .map((s) => s.source_usage_id)
        .filter((id): id is string => Boolean(id));

      if ((slots ?? []).length > 0) {
        await admin
          .from("calendar_slots")
          .update({ status: "cancelled" })
          .eq("client_id", ctx.clientId)
          .in("id", (slots ?? []).map((s) => s.id));
      }
      if (usageIds.length > 0) {
        await admin
          .from("source_usage")
          .update({ status: "cancelled" })
          .eq("client_id", ctx.clientId)
          .in("id", usageIds);
      }

      return { cancelled: (slots ?? []).length };
    },
  },

  // =========================================================================
  // DEPARTMENT 4: POSTS — DRAFT, EDIT, QA, APPROVE & PUBLISH (6 tools)
  // =========================================================================
  {
    name: "list_posts",
    description:
      "List LinkedIn posts in Virel, optionally filtered by status (review, needs_edit, approved, rejected, published).",
    inputSchema: {
      type: "object",
      properties: {
        status: {
          type: "string",
          enum: ["review", "draft", "needs_edit", "approved", "rejected", "published"],
          description: "Filter by post status ('draft' is treated as 'review')",
        },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 20 },
      },
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      const limit = typeof args.limit === "number" ? Math.min(Math.max(args.limit, 1), 50) : 20;
      const admin = createAdminClient();
      let q = admin
        .from("posts")
        .select(
          "id, status, draft_version, approved_draft_version, final_post, content_pillar, funnel_stage, post_type, created_at, updated_at",
        )
        .eq("client_id", ctx.clientId)
        .is("deleted_at", null)
        .order("updated_at", { ascending: false })
        .limit(limit);

      if (typeof args.status === "string" && args.status.trim()) {
        const mappedStatus = args.status === "draft" ? "review" : args.status;
        q = q.eq("status", mappedStatus);
      }

      const { data, error } = await q;
      if (error) throw new Error(`Could not list posts (${error.message}).`);

      return {
        posts: (data ?? []).map((p) => ({
          id: p.id,
          status: p.status,
          version: p.draft_version ?? 1,
          approvedVersion: p.approved_draft_version ?? null,
          pillar: p.content_pillar ?? null,
          funnelStage: p.funnel_stage ?? null,
          postType: p.post_type ?? null,
          preview: (p.final_post ?? "").slice(0, 220),
          updatedAt: p.updated_at,
          reviewUrl: `${ctx.origin}/client/${ctx.clientId}/posts/${p.id}/review`,
        })),
      };
    },
  },
  {
    name: "get_post",
    description:
      "Read a full LinkedIn post including copy, 2-3 ColdIQ Hook Options, CTA, Scheduling & Golden Hour plan, Step 7 Graphic Design Brief Prompt, and Senior Editor QA results.",
    inputSchema: {
      type: "object",
      properties: {
        postId: { type: "string" },
      },
      required: ["postId"],
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      const postId = z.string().uuid().parse(args.postId);
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("posts")
        .select(
          "id, status, draft_version, approved_draft_version, final_post, cta_intent, buyer_belief_shift, content_pillar, funnel_stage, post_type, intended_reader, primary_takeaway, proof_notes, risk_notes, edit_note, linkedin_url, published_at, qa_result, format_recommendation, created_at, updated_at",
        )
        .eq("id", postId)
        .eq("client_id", ctx.clientId)
        .is("deleted_at", null)
        .maybeSingle();

      if (error || !data) throw new Error("Post not found.");
      return {
        ...data,
        reviewUrl: `${ctx.origin}/client/${ctx.clientId}/posts/${data.id}/review`,
      };
    },
  },
  {
    name: "create_and_draft_post",
    description:
      "Run Virel's full LinkedIn pipeline (Planner -> ColdIQ 7-Step Writer -> Senior Editor QA -> Step 7 Graphic Design Brief) using either an existing Content Bank entry (sourceId) OR a fresh topic/research brief you just researched in ChatGPT (topic + researchBrief). Returns the complete drafted post, hooks, graphic prompt, QA result, and review URL.",
    inputSchema: {
      type: "object",
      properties: {
        sourceId: { type: "string", description: "Optional UUID of an existing Content Bank entry" },
        sourceType: { type: "string", enum: ["founder_experience", "content_resource"], default: "founder_experience" },
        topic: { type: "string", description: "Post topic or thesis angle" },
        researchBrief: { type: "string", description: "Researched facts, context, or angle notes (when drafting from ChatGPT research)" },
        takeaway: { type: "string", description: "Primary takeaway for the reader" },
        founderDirection: { type: "string", description: "Optional tone, emphasis, or structural instructions" },
        contentPillar: { type: "string", description: "Optional Content Pillar override" },
        scheduleDate: { type: "string", description: "Optional YYYY-MM-DD date to also place this entry on the calendar" },
      },
      required: ["topic"],
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      ensureWriteScope(ctx);
      if (!hasPermission(ctx, "ideas_manage") || !hasPermission(ctx, "posts_draft")) {
        throw new Error("You need Manage ideas and Draft posts permissions to draft a post.");
      }

      const topic = z.string().trim().min(3).max(500).parse(args.topic);
      const researchBrief = typeof args.researchBrief === "string" ? args.researchBrief.trim() : "";
      const takeaway = typeof args.takeaway === "string" ? args.takeaway.trim() : "";
      const founderDirection = typeof args.founderDirection === "string" ? args.founderDirection.trim() : null;
      const contentPillar = typeof args.contentPillar === "string" ? args.contentPillar.trim() : null;

      const admin = createAdminClient();
      const businessContext = await getBusinessContext(admin, ctx.clientId);
      if (!businessContext) throw new Error("Could not load Brand & Context.");

      let sourceId = typeof args.sourceId === "string" ? z.string().uuid().parse(args.sourceId) : null;
      let sourceType: "founder_experience" | "content_resource" =
        args.sourceType === "content_resource" ? "content_resource" : "founder_experience";

      // If no Content Bank sourceId was provided, save the ChatGPT research brief into Content Bank first
      if (!sourceId) {
        const { data: created, error: createErr } = await admin
          .from("founder_experiences")
          .insert({
            client_id: ctx.clientId,
            category: researchBrief ? "observation" : "process",
            entry_type: "work_log",
            title: topic.slice(0, 200),
            what_happened: (researchBrief || topic).slice(0, 4_000),
            takeaway: (takeaway || topic).slice(0, 2_000),
            raw_notes: researchBrief ? `[ChatGPT Research Brief]\n${researchBrief}`.slice(0, 30_000) : null,
            readiness: "ready",
            allow_reuse: false,
          })
          .select("id")
          .maybeSingle<{ id: string }>();

        if (createErr || !created) {
          throw new Error("Could not save research brief into Content Bank.");
        }
        sourceId = created.id;
        sourceType = "founder_experience";
      }

      // Load the selected source record
      const table = sourceType === "content_resource" ? "content_resources" : "founder_experiences";
      const { data: sourceRow } = await admin
        .from(table)
        .select("*")
        .eq("id", sourceId)
        .eq("client_id", ctx.clientId)
        .is("deleted_at", null)
        .maybeSingle();

      if (!sourceRow) throw new Error("Selected Content Bank source was not found.");

      const [resources, visualReferences, profileReferences] = await Promise.all([
        getApprovedPlanningResources(admin, ctx.clientId),
        getActiveVisualReferenceStyles(admin, ctx.clientId),
        loadProfileReferenceContext(admin, ctx.clientId, {
          query: `${topic} ${contentPillar ?? ""}`,
          maxExcerpts: 6,
          maxTotalChars: 5_500,
        }),
      ]);

      const sourceContext: ContentAgentSourceContext = {
        sourceType,
        sourceIds: [sourceId],
        sourceTitle: String(sourceRow.title ?? topic),
        source: sourceRow as Record<string, unknown>,
        sourceArticles: [],
        selectedResource: sourceType === "content_resource" ? (sourceRow as Record<string, unknown>) : null,
      };

      const compatibility = buildStrategyCompatibility({
        sourceMode: sourceType,
        hasDocumentedBeforeAfter: Boolean(sourceRow.what_happened && sourceRow.what_changed),
        hasDocumentedResult: Boolean(sourceRow.what_changed),
        hasDocumentedMistake: /\b(mistake|failed|failure|wrong|learned|lesson|broke)\b/i.test(
          JSON.stringify(sourceRow),
        ),
        approvedResourceIds: resources.map((r) => r.id),
        commentGateEligible: resources.length > 0,
      });

      const replanResult = await replanContentIdea({
        clientId: ctx.clientId,
        userId: ctx.userId,
        businessContext: {
          industry: businessContext.industry,
          businessDescription: businessContext.businessDescription,
          primaryIcp: businessContext.primaryIcp,
          audienceUnderstanding: businessContext.audienceUnderstanding,
          painPoints: businessContext.painPoints,
          mainOffer: businessContext.mainOffer,
          commercialDetails: businessContext.commercialDetails,
          deliveryApproach: businessContext.deliveryApproach,
          businessPositioning: businessContext.businessPositioning,
          businessMessaging: businessContext.businessMessaging,
          questionsAndDoubts: businessContext.questionsAndDoubts,
          approvedProof: businessContext.approvedProof,
          bannedTopics: businessContext.bannedTopics,
          founderName: businessContext.founderName,
          roleAndWork: businessContext.roleAndWork,
          personalPositioning: businessContext.personalPositioning,
          personalReaders: businessContext.personalReaders,
          contentPillars: businessContext.contentPillars,
          principles: businessContext.principles,
          profileRevision: businessContext.profileRevision,
        },
        sourceContext: {
          mode: sourceType,
          sourceId,
          sourceTitle: String(sourceRow.title ?? topic),
          source: sourceRow as Record<string, unknown>,
          sourceArticles: [],
        },
        idea: {
          angle: topic,
          buyerPain: null,
          commercialRelevance: null,
          beliefShift: null,
          contentPillar,
          angleBoundary: null,
          sourceContext: null,
          proofNotes: null,
          founderDirection,
        },
        strategyOverrides: contentPillar ? { contentPillar } : {},
        compatibility,
        resources,
        profileReferences,
      });

      if (!replanResult.ok) {
        throw new Error("Planning agent could not generate a strategy plan for this topic.");
      }

      const generationPlan: GenerationPlanV2 = replanResult.generationPlan;

      // Create the operational content_idea record
      const { data: ideaRow, error: ideaErr } = await admin
        .from("content_ideas")
        .insert({
          client_id: ctx.clientId,
          source_type: sourceType,
          source_ids_json: [sourceId],
          angle: topic,
          content_pillar: contentPillar ?? generationPlan.strategy.contentPillar ?? null,
          founder_direction: founderDirection,
          generation_plan: generationPlan,
          generation_plan_version: GENERATION_PLAN_VERSION,
          status: "used",
        })
        .select("id")
        .maybeSingle<{ id: string }>();

      if (ideaErr || !ideaRow) throw new Error("Could not save content idea.");

      const ideaCtx = {
        id: ideaRow.id,
        sourceType,
        angle: topic,
        buyerPain: null,
        commercialRelevance: null,
        founderDirection,
        editNote: null,
        generationPlan,
      };

      const draftResult = await runContentAgent({
        clientId: ctx.clientId,
        userId: ctx.userId,
        businessContext,
        idea: ideaCtx,
        sourceContext,
        visualReferences,
        profileReferences,
      });

      if (!draftResult.ok) throw new Error("Content Agent could not draft this post.");

      const deterministicIssues = runDeterministicPostChecks({
        finalPost: buildFinalPost(draftResult.draft),
        cta: draftResult.draft.cta,
        plan: generationPlan,
        approvedProof: businessContext.approvedProof,
        selectedSource: sourceContext,
        phrasesToAvoid: businessContext.phrasesToAvoid,
        bannedTopics: businessContext.bannedTopics,
        selectedResource: sourceContext.selectedResource,
        primaryIcp: businessContext.primaryIcp,
      });

      const reviewResult = await runReviewAgent({
        clientId: ctx.clientId,
        userId: ctx.userId,
        businessContext,
        idea: ideaCtx,
        sourceContext,
        plan: generationPlan,
        draft: draftResult.draft,
        deterministicIssues,
      });

      const qa = reviewResult.ok ? reviewResult.qa : null;
      const finalPost = qa?.finalPost || buildFinalPost(draftResult.draft);
      const finalCta = qa?.finalCta || draftResult.draft.cta;

      const qaResultPayload = {
        ...(qa ?? { verdict: "pass", checks: [], proofNotes: draftResult.draft.proofUsed, riskNotes: draftResult.draft.riskNotes }),
        hookOptions: draftResult.draft.hookOptions ?? [],
        schedulingSuggestion: draftResult.draft.schedulingSuggestion ?? null,
        graphicDesignBrief: draftResult.draft.graphicDesignBrief ?? null,
      };

      const { data: postRow, error: postErr } = await admin
        .from("posts")
        .insert({
          client_id: ctx.clientId,
          content_idea_id: ideaRow.id,
          status: "review",
          draft_version: 1,
          final_post: finalPost,
          cta_intent: finalCta,
          buyer_belief_shift: generationPlan.strategy.coreArgument,
          content_pillar: contentPillar ?? generationPlan.strategy.contentPillar ?? null,
          funnel_stage: generationPlan.editorial?.funnelStage ?? "Depth",
          post_type: generationPlan.editorial?.postType ?? "framework",
          intended_reader: generationPlan.editorial?.intendedReader ?? null,
          primary_takeaway: generationPlan.editorial?.primaryTakeaway ?? null,
          proof_notes: qa?.proofNotes ?? draftResult.draft.proofUsed,
          risk_notes: qa?.riskNotes ?? draftResult.draft.riskNotes,
          qa_result: qaResultPayload,
          format_recommendation: qa?.formatRecommendation ?? { primaryFormat: "text", alternativeFormats: [], rationale: "", adaptationNotes: [] },
        })
        .select("id")
        .maybeSingle<{ id: string }>();

      if (postErr || !postRow) throw new Error("Could not save drafted post.");

      // Optionally schedule on the calendar if scheduleDate was requested
      let scheduledSlotId: string | null = null;
      if (typeof args.scheduleDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.scheduleDate)) {
        const monthKey = args.scheduleDate.slice(0, 7);
        const slot = await reserveSlotViaAdmin({
          admin,
          clientId: ctx.clientId,
          userId: ctx.userId,
          monthKey,
          date: args.scheduleDate,
          sourceId,
          sourceType,
        });
        scheduledSlotId = slot.slotId;
        await admin
          .from("calendar_slots")
          .update({ post_id: postRow.id, status: "drafted" })
          .eq("id", slot.slotId);
      }

      return {
        postId: postRow.id,
        sourceId,
        status: "review",
        finalPost,
        cta: finalCta,
        hookOptions: draftResult.draft.hookOptions ?? [],
        schedulingSuggestion: draftResult.draft.schedulingSuggestion ?? null,
        graphicDesignBrief: draftResult.draft.graphicDesignBrief ?? null,
        qaVerdict: qa?.verdict ?? "drafted",
        scheduledSlotId,
        reviewUrl: `${ctx.origin}/client/${ctx.clientId}/posts/${postRow.id}/review`,
      };
    },
  },
  {
    name: "edit_post_copy",
    description:
      "Directly edit a post's copy or CTA. Automatically increments draft_version and resets prior approval (per Virel's approval safety invariant).",
    inputSchema: {
      type: "object",
      properties: {
        postId: { type: "string" },
        finalPost: { type: "string", description: "Updated full post copy" },
        ctaIntent: { type: "string", description: "Optional updated CTA line" },
      },
      required: ["postId", "finalPost"],
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      ensureWriteScope(ctx);
      if (!hasPermission(ctx, "posts_draft")) {
        throw new Error("You need Draft posts permission to edit posts.");
      }
      const postId = z.string().uuid().parse(args.postId);
      const finalPost = z.string().trim().min(10).max(12_000).parse(args.finalPost);
      const ctaIntent = typeof args.ctaIntent === "string" ? args.ctaIntent.trim().slice(0, 700) : undefined;

      const admin = createAdminClient();
      const { data: existing } = await admin
        .from("posts")
        .select("id, draft_version, cta_intent")
        .eq("id", postId)
        .eq("client_id", ctx.clientId)
        .is("deleted_at", null)
        .maybeSingle<{ id: string; draft_version: number; cta_intent: string | null }>();

      if (!existing) throw new Error("Post not found.");
      const nextVersion = (existing.draft_version ?? 1) + 1;

      const { error } = await admin
        .from("posts")
        .update({
          final_post: finalPost,
          cta_intent: ctaIntent ?? existing.cta_intent,
          draft_version: nextVersion,
          status: "review",
          approved_at: null,
          approved_by: null,
          approved_draft_version: null,
          last_edited_by: ctx.userId,
        })
        .eq("id", postId)
        .eq("client_id", ctx.clientId);

      if (error) throw new Error("Could not update post copy.");

      return {
        postId,
        version: nextVersion,
        status: "review",
        reviewUrl: `${ctx.origin}/client/${ctx.clientId}/posts/${postId}/review`,
      };
    },
  },
  {
    name: "review_post_decision",
    description:
      "Approve, request edits on, or reject a post. Approving requires confirm=true after showing the exact final post text to the user.",
    inputSchema: {
      type: "object",
      properties: {
        postId: { type: "string" },
        decision: { type: "string", enum: ["approved", "needs_edit", "rejected"] },
        note: { type: "string", description: "Required for needs_edit or rejected" },
        confirm: { type: "boolean", description: "Must be true when decision is approved" },
      },
      required: ["postId", "decision"],
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      ensureWriteScope(ctx);
      if (!isAdmin(ctx) && !hasPermission(ctx, "posts_review")) {
        throw new Error("You do not have permission to review/approve posts.");
      }
      const postId = z.string().uuid().parse(args.postId);
      const decision = z.enum(["approved", "needs_edit", "rejected"]).parse(args.decision);
      const note = typeof args.note === "string" ? args.note.trim().slice(0, 1_000) : null;

      if (decision === "approved" && args.confirm !== true) {
        throw new Error("Show the final post to the user and pass confirm: true to approve.");
      }

      const admin = createAdminClient();
      const { data: post } = await admin
        .from("posts")
        .select("id, draft_version")
        .eq("id", postId)
        .eq("client_id", ctx.clientId)
        .is("deleted_at", null)
        .maybeSingle<{ id: string; draft_version: number }>();

      if (!post) throw new Error("Post not found.");

      const patch =
        decision === "approved"
          ? {
              status: "approved",
              approved_at: new Date().toISOString(),
              approved_by: ctx.userId,
              approved_draft_version: post.draft_version ?? 1,
            }
          : {
              status: decision,
              edit_note: note,
            };

      const { error } = await admin
        .from("posts")
        .update(patch)
        .eq("id", postId)
        .eq("client_id", ctx.clientId);

      if (error) throw new Error("Could not save review decision.");
      return {
        postId,
        status: decision,
        version: post.draft_version ?? 1,
        reviewUrl: `${ctx.origin}/client/${ctx.clientId}/posts/${postId}/review`,
      };
    },
  },
  {
    name: "mark_post_published",
    description: "Mark an approved post as manually published on LinkedIn (optionally saving the LinkedIn URL).",
    inputSchema: {
      type: "object",
      properties: {
        postId: { type: "string" },
        publishedUrl: { type: "string", description: "Optional LinkedIn post URL" },
      },
      required: ["postId"],
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      ensureWriteScope(ctx);
      if (!isAdmin(ctx) && !hasPermission(ctx, "posts_publish")) {
        throw new Error("You do not have permission to mark posts as published.");
      }
      const postId = z.string().uuid().parse(args.postId);
      const linkedinUrl =
        typeof args.publishedUrl === "string" && args.publishedUrl.trim()
          ? args.publishedUrl.trim().slice(0, 2_000)
          : null;

      const admin = createAdminClient();
      const { data, error } = await admin
        .from("posts")
        .update({
          status: "published",
          published_at: new Date().toISOString(),
          ...(linkedinUrl ? { linkedin_url: linkedinUrl } : {}),
        })
        .eq("id", postId)
        .eq("client_id", ctx.clientId)
        .is("deleted_at", null)
        .select("id, status, published_at, linkedin_url")
        .maybeSingle();

      if (error || !data) throw new Error("Could not mark post as published.");
      return data;
    },
  },
  ...VIREL_MCP_SLICE_B_TOOLS,
];

function withWorkspaceParam(tool: McpToolDefinition): McpToolDefinition {
  if (tool.name === "list_workspaces") return tool;
  const props =
    (tool.inputSchema.properties as Record<string, unknown> | undefined) ?? {};
  if ("workspaceId" in props) return tool;
  return {
    ...tool,
    inputSchema: {
      ...tool.inputSchema,
      properties: {
        workspaceId: {
          type: "string",
          description:
            "Optional Virel workspace UUID to target a different subaccount (call list_workspaces to see all available IDs).",
        },
        ...props,
      },
    },
  };
}

export const ALL_VIREL_MCP_TOOLS: McpToolDefinition[] =
  VIREL_MCP_TOOLS.map(withWorkspaceParam);

async function resolveTargetWorkspaceContext(
  ctx: VerifiedMcpContext,
  requestedWorkspaceId: unknown,
): Promise<VerifiedMcpContext> {
  if (
    typeof requestedWorkspaceId !== "string" ||
    !requestedWorkspaceId.trim() ||
    requestedWorkspaceId.trim() === ctx.clientId
  ) {
    return ctx;
  }

  const targetId = z.string().uuid().parse(requestedWorkspaceId.trim());
  const admin = createAdminClient();
  const { data: access } = await admin
    .from("client_access")
    .select("role, permissions")
    .eq("client_id", targetId)
    .eq("user_id", ctx.userId)
    .eq("invitation_status", "accepted")
    .maybeSingle<{ role: ClientRole; permissions: unknown }>();

  if (!access) {
    throw new Error("You do not have access to the requested workspaceId.");
  }

  const allowedSet = new Set<string>(CLIENT_PERMISSIONS);
  const permissions = Array.isArray(access.permissions)
    ? access.permissions.filter(
        (p): p is ClientPermission => typeof p === "string" && allowedSet.has(p),
      )
    : [];

  return {
    ...ctx,
    clientId: targetId,
    role: access.role,
    permissions,
  };
}

export async function invokeMcpTool(
  ctx: VerifiedMcpContext,
  toolName: string,
  rawArgs: unknown,
): Promise<{ isError: boolean; content: Array<{ type: "text"; text: string }> }> {
  const tool = ALL_VIREL_MCP_TOOLS.find((t) => t.name === toolName);
  if (!tool) {
    return {
      isError: true,
      content: [{ type: "text", text: `Unknown tool: ${toolName}` }],
    };
  }

  const args =
    rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs)
      ? (rawArgs as Record<string, unknown>)
      : {};

  try {
    const activeCtx = await resolveTargetWorkspaceContext(ctx, args.workspaceId);
    const result = await tool.execute(activeCtx, args);
    await writeAuditLog({
      clientId: activeCtx.clientId,
      userId: activeCtx.userId,
      action: "mcp_tool_executed",
      entityType: "client",
      entityId: activeCtx.clientId,
      metadata: { tool: toolName, ok: true },
    });
    return {
      isError: false,
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Tool execution failed.";
    await writeAuditLog({
      clientId: ctx.clientId,
      userId: ctx.userId,
      action: "mcp_tool_executed",
      entityType: "client",
      entityId: ctx.clientId,
      metadata: { tool: toolName, ok: false },
    });
    return {
      isError: true,
      content: [{ type: "text", text: `Error: ${message}` }],
    };
  }
}
