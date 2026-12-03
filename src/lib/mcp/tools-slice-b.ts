import "server-only";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeContentHash } from "@/features/documents/retrieval-service";
import {
  COLLECTOR_CATEGORY_TIERS,
  researchBudget,
  storedFindingSchema,
  type CollectorCategoryTier,
  type ResearchSettings,
} from "@/features/research/web-research/contracts";

const FINDING_FEEDBACK_ACTIONS = [
  "relevant",
  "reject",
  "save",
  "investigate",
  "calendar_candidate",
  "produce_now",
] as const;
import {
  actionToStatus,
  buildConsolidatedPromptBody,
  getMonitoredHosts,
  getRejectedDevelopments,
  loadCuratedChannel3Leads,
  syncFindingMetadata,
} from "@/features/research/web-research/prompts-service";
import { researchWeb } from "@/features/research/web-research/pipeline/run";
import {
  RSS_COLLECT_LOCK_KEY,
  withResearchRunGuard,
} from "@/features/research/research-runs/run-guard";
import { collectForClient } from "@/features/research/rss-collector/collect-for-client";
import { automationEnabled } from "@/features/research/automation/contracts";
import { loadResearchSources } from "@/features/research/automation/executor";
import type { ClientPermission } from "@/lib/access/roles";
import type { VerifiedMcpContext } from "./oauth";
import type { McpToolDefinition } from "./tools";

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

export const VIREL_MCP_SLICE_B_TOOLS: McpToolDefinition[] = [
  // =========================================================================
  // MULTI-WORKSPACE DISCOVERY (1 tool)
  // =========================================================================
  {
    name: "list_workspaces",
    description:
      "List ALL Virel workspaces / subaccounts you have access to. Pass any returned workspace id as `workspaceId` on any other tool to switch workspaces seamlessly without reconnecting.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: async (ctx) => {
      const admin = createAdminClient();
      const { data: rows, error } = await admin
        .from("client_access")
        .select("client_id, role, clients(id, name, founder_name, industry, deleted_at)")
        .eq("user_id", ctx.userId)
        .eq("invitation_status", "accepted");

      if (error) throw new Error("Could not list workspaces.");

      const workspaces = (rows ?? [])
        .map((row) => {
          const client = Array.isArray(row.clients) ? row.clients[0] : row.clients;
          if (!client || client.deleted_at) return null;
          return {
            id: String(client.id),
            name: String(client.name),
            founderName: client.founder_name ?? null,
            industry: client.industry ?? null,
            role: String(row.role),
            isDefault: String(client.id) === ctx.clientId,
          };
        })
        .filter(Boolean);

      return {
        defaultWorkspaceId: ctx.clientId,
        count: workspaces.length,
        workspaces,
      };
    },
  },

  // =========================================================================
  // BRAND SETUP EDIT & PROFILE DOC UPLOAD (2 tools)
  // =========================================================================
  {
    name: "update_brand_and_profile_setup",
    description:
      "Update fields in Personal Brand, Company, Ideal Client, Offer, or Visual & Design System for the target workspace (Admin only).",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: { type: "string", description: "Optional workspace UUID override" },
        founderName: { type: "string" },
        roleAndWork: { type: "string" },
        personalPositioning: { type: "string" },
        personalReaders: { type: "string" },
        contentPillars: { type: "array", items: { type: "string" } },
        principles: { type: "string" },
        businessMentions: { type: "string" },
        industry: { type: "string" },
        businessDescription: { type: "string" },
        businessPositioning: { type: "string" },
        businessMessaging: { type: "string" },
        primaryIcp: { type: "string" },
        audienceUnderstanding: { type: "string" },
        painPoints: { type: "string" },
        mainOffer: { type: "string" },
        deliveryApproach: { type: "string" },
        commercialDetails: { type: "string" },
      },
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      ensureWriteScope(ctx);
      if (!isAdmin(ctx)) {
        throw new Error("Only Account Admins can update Brand & Profile setup.");
      }

      const patch: Record<string, unknown> = {};
      const strFields: Array<[string, string]> = [
        ["founderName", "founder_name"],
        ["roleAndWork", "role_and_work"],
        ["personalPositioning", "personal_positioning"],
        ["personalReaders", "personal_readers"],
        ["principles", "principles"],
        ["businessMentions", "business_mentions"],
        ["industry", "industry"],
        ["businessDescription", "business_description"],
        ["businessPositioning", "business_positioning"],
        ["businessMessaging", "business_messaging"],
        ["primaryIcp", "primary_icp"],
        ["audienceUnderstanding", "audience_understanding"],
        ["painPoints", "pain_points"],
        ["mainOffer", "main_offer"],
        ["deliveryApproach", "delivery_approach"],
        ["commercialDetails", "commercial_details"],
      ];
      for (const [argKey, col] of strFields) {
        if (typeof args[argKey] === "string") {
          patch[col] = args[argKey].trim() || null;
        }
      }
      if (Array.isArray(args.contentPillars)) {
        patch.content_pillars = args.contentPillars
          .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
          .map((v) => v.trim());
      }

      if (Object.keys(patch).length === 0) {
        throw new Error("Provide at least one field to update.");
      }

      const admin = createAdminClient();
      const { data: current } = await admin
        .from("clients")
        .select("profile_revision")
        .eq("id", ctx.clientId)
        .maybeSingle<{ profile_revision: number | null }>();

      patch.profile_revision = (current?.profile_revision ?? 1) + 1;

      const { error } = await admin
        .from("clients")
        .update(patch)
        .eq("id", ctx.clientId)
        .is("deleted_at", null);

      if (error) throw new Error("Could not update Brand & Profile setup.");
      return {
        updated: true,
        updatedFields: Object.keys(patch),
        profileRevision: patch.profile_revision,
      };
    },
  },
  {
    name: "upload_profile_doc",
    description:
      "Upload or add a new Markdown Brand & Strategy reference document into Settings -> Profile Docs (Admin only).",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: { type: "string", description: "Optional workspace UUID override" },
        filename: { type: "string", description: "Filename ending in .md or .txt" },
        contentText: { type: "string", description: "Full Markdown or plain-text document content" },
      },
      required: ["filename", "contentText"],
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      ensureWriteScope(ctx);
      if (!isAdmin(ctx)) {
        throw new Error("Only Account Admins can upload Profile Reference docs.");
      }
      const filename = z.string().trim().min(1).max(200).parse(args.filename);
      const contentText = z.string().trim().min(10).max(200_000).parse(args.contentText);
      const finalFilename =
        filename.endsWith(".md") || filename.endsWith(".txt") ? filename : `${filename}.md`;

      const admin = createAdminClient();
      const { data, error } = await admin
        .from("client_documents")
        .insert({
          client_id: ctx.clientId,
          filename: finalFilename,
          file_size_bytes: Buffer.byteLength(contentText, "utf8"),
          mime_type: finalFilename.endsWith(".txt") ? "text/plain" : "text/markdown",
          content_text: contentText,
          content_hash: computeContentHash(contentText),
          purpose: "profile_reference",
          status: "ready",
          version: 1,
        })
        .select("id, filename, purpose, status")
        .maybeSingle();

      if (error || !data) throw new Error("Could not upload profile document.");
      return { uploaded: data };
    },
  },

  // =========================================================================
  // RESEARCH & CURATED INTELLIGENCE (6 tools)
  // =========================================================================
  {
    name: "list_research_prompts",
    description: "List the workspace's saved research prompts (enabled status, key, title, and lookback).",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: { type: "string", description: "Optional workspace UUID override" },
      },
      additionalProperties: false,
    },
    execute: async (ctx) => {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("research_prompts")
        .select(
          "id, prompt_key, title, enabled, lookback_days, use_profile_context, collector_categories, revision, updated_at",
        )
        .eq("client_id", ctx.clientId)
        .is("deleted_at", null)
        .order("created_at", { ascending: true });

      if (error) throw new Error("Could not list research prompts.");
      return { prompts: data ?? [] };
    },
  },
  {
    name: "run_research_prompt",
    description:
      "Trigger Virel's native Web Research + Channel 3 Curated Monitoring pipeline (either one prompt by ID or all enabled prompts as a Consolidated Briefing).",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: { type: "string", description: "Optional workspace UUID override" },
        promptId: {
          type: "string",
          description: "Optional specific research prompt UUID (omit to run all enabled prompts as a Consolidated Briefing)",
        },
      },
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      ensureWriteScope(ctx);
      if (!isAdmin(ctx)) {
        throw new Error("Only Account Admins can run research prompts.");
      }

      const promptId =
        typeof args.promptId === "string" && args.promptId.trim()
          ? z.string().uuid().parse(args.promptId.trim())
          : null;

      const admin = createAdminClient();
      const { data: promptRows, error: promptErr } = await admin
        .from("research_prompts")
        .select(
          "id, client_id, prompt_key, title, body, lookback_days, use_profile_context, collector_categories, enabled, revision, updated_at",
        )
        .eq("client_id", ctx.clientId)
        .is("deleted_at", null)
        .order("created_at", { ascending: true });

      if (promptErr || !promptRows) {
        throw new Error("Could not load research prompts.");
      }

      const allowedTiers = new Set<string>(COLLECTOR_CATEGORY_TIERS);
      const normalizeTiers = (raw: string[] | null | undefined): CollectorCategoryTier[] => {
        const filtered = (raw ?? []).filter((c): c is CollectorCategoryTier => allowedTiers.has(c));
        return filtered.length > 0 ? filtered : ["A", "B", "C"];
      };

      const prompts = promptRows.map((row) => ({
        id: String(row.id),
        clientId: String(row.client_id),
        promptKey: String(row.prompt_key),
        title: String(row.title),
        body: String(row.body),
        lookbackDays: Number(row.lookback_days ?? 7),
        useProfileContext: Boolean(row.use_profile_context),
        collectorCategories: normalizeTiers(row.collector_categories as string[] | null),
        enabled: Boolean(row.enabled),
        revision: Number(row.revision ?? 1),
        updatedAt: String(row.updated_at),
      }));

      let runPromptBody: string;
      let runLookbackDays: number;
      let runUseProfile: boolean;
      let promptKey: string;
      let categoryTiers: CollectorCategoryTier[];

      if (promptId) {
        const selected = prompts.find((p) => p.id === promptId);
        if (!selected) throw new Error("Selected research prompt was not found.");
        runPromptBody = selected.body;
        runLookbackDays = selected.lookbackDays;
        runUseProfile = selected.useProfileContext;
        promptKey = selected.promptKey;
        categoryTiers = selected.collectorCategories;
      } else {
        const enabled = prompts.filter((p) => p.enabled);
        if (enabled.length === 0) {
          throw new Error("Enable at least one research prompt before running a consolidated briefing.");
        }
        const consolidated = buildConsolidatedPromptBody(enabled);
        runPromptBody = consolidated.body;
        runLookbackDays = consolidated.lookbackDays;
        runUseProfile = consolidated.useProfileContext;
        promptKey = "consolidated";
        categoryTiers = [...new Set(enabled.flatMap((p) => p.collectorCategories))];
      }

      // Bump research_settings + snapshot prompt version via admin (since MCP uses OAuth Bearer token, not browser cookies)
      const { data: settingRow } = await admin
        .from("research_settings")
        .select("revision")
        .eq("client_id", ctx.clientId)
        .maybeSingle<{ revision: number }>();

      const nextRevision = (settingRow?.revision ?? 0) + 1;
      await admin.from("research_settings").upsert(
        { client_id: ctx.clientId, revision: nextRevision },
        { onConflict: "client_id" },
      );
      await admin.from("research_prompt_versions").insert({
        client_id: ctx.clientId,
        revision: nextRevision,
        prompt: runPromptBody.slice(0, 12000),
        lookback_days: Math.min(Math.max(runLookbackDays, 1), 30),
        use_profile_context: runUseProfile,
        created_by: ctx.userId,
      });

      const { data: prevRows } = await admin
        .from("research_findings")
        .select("id, payload, fingerprint")
        .eq("client_id", ctx.clientId)
        .neq("approval_status", "archived")
        .gte("created_at", new Date(Date.now() - 30 * 86400000).toISOString())
        .order("created_at", { ascending: false })
        .limit(60);

      const previous = (prevRows ?? []).flatMap((f) => {
        const p = storedFindingSchema.safeParse(f.payload);
        return p.success ? [{ ...p.data, id: String(f.id), fingerprint: String(f.fingerprint) }] : [];
      });

      const profileSnapshot = runUseProfile
        ? (
            await admin
              .from("clients")
              .select("name, industry, personal_positioning, business_positioning, primary_icp, content_pillars")
              .eq("id", ctx.clientId)
              .maybeSingle()
          ).data
        : null;

      const guarded = await withResearchRunGuard(
        ctx.clientId,
        RSS_COLLECT_LOCK_KEY,
        "manual",
        async (runId) => {
          const { data: briefing, error: bErr } = await admin
            .from("research_briefings")
            .insert({
              client_id: ctx.clientId,
              run_id: runId,
              request_key: randomUUID(),
              created_by: ctx.userId,
              revision: nextRevision,
              outcome: "running",
            })
            .select("id")
            .single<{ id: string }>();

          if (bErr || !briefing) throw new Error("Could not initialize research briefing.");

          await admin.from("research_run_inputs").insert({
            client_id: ctx.clientId,
            briefing_id: briefing.id,
            profile_snapshot: profileSnapshot,
            budget: researchBudget(),
          });

          const settings: ResearchSettings = {
            revision: nextRevision,
            prompt: runPromptBody,
            lookbackDays: runLookbackDays,
            useProfileContext: runUseProfile,
          };

          let collectorNote = "";
          const collected = await collectForClient(ctx.clientId, {
            categoryTiers,
            maxSources: 25,
          });
          if (!collected.loadError) {
            collectorNote = `Channel 3 collector (Cat ${categoryTiers.join("/")}): ${collected.sourcesProcessed} curated sources checked, ${collected.totalNew} new items, ${collected.changedPages} changed pages${collected.skippedError ? `, ${collected.skippedError} source errors` : ""}.`;
          }
          const curatedLeads = await loadCuratedChannel3Leads(
            admin,
            ctx.clientId,
            categoryTiers,
            settings.lookbackDays,
          );

          const [context, monitoredHosts, rejectedDevelopments] = await Promise.all([
            automationEnabled()
              ? loadResearchSources(admin, ctx.clientId, ctx.userId, briefing.id)
              : Promise.resolve({ sources: [], omitted: 0 }),
            getMonitoredHosts(admin, ctx.clientId),
            getRejectedDevelopments(admin, ctx.clientId),
          ]);

          const seenUrls = new Set(curatedLeads.map((l) => l.url));
          const sources = [
            ...curatedLeads,
            ...context.sources.filter((s) => !seenUrls.has(s.url)),
          ];

          const result = await researchWeb({
            clientId: ctx.clientId,
            userId: ctx.userId,
            settings,
            profile: profileSnapshot,
            previous,
            promptKey,
            monitoredHosts,
            rejectedDevelopments,
            sources,
          });

          if (collectorNote) {
            result.summary = `${collectorNote} ${result.summary}`.trim().slice(0, 2000);
          }

          const { data: finished, error: finishErr } = await admin.rpc("finish_web_research", {
            p_client_id: ctx.clientId,
            p_briefing_id: briefing.id,
            p_actor: ctx.userId,
            p_result: result,
          });
          if (finishErr || !finished?.ok) {
            throw new Error("Could not save research briefing results.");
          }

          await syncFindingMetadata(admin, ctx.clientId, briefing.id, result.findings);
          if (promptKey) {
            await admin
              .from("research_findings")
              .update({ prompt_key: promptKey })
              .eq("client_id", ctx.clientId)
              .eq("briefing_id", briefing.id)
              .is("prompt_key", null);
          }

          return { id: briefing.id, ...result };
        },
        (result) => ({
          sourcesProcessed: result.candidates.length,
          totalFetched: result.candidates.length,
          totalNew: result.findings.filter((f) => f.novelty !== "repeated").length,
          skippedDuplicate: result.findings.filter((f) => f.novelty === "repeated").length,
          skippedInvalid: 0,
          skippedError: result.outcome === "failed" ? 1 : 0,
          errorCount: result.coverageGaps.length,
          signalsCreated: result.findings.length,
        }),
        ctx.userId,
        "web_research",
        (result) => result.outcome === "failed" || result.outcome === "not_configured",
      );

      if (!guarded.ok) throw new Error("Research run could not complete.");
      if (guarded.status === "locked") {
        throw new Error("Research is already running for this workspace. Try again shortly.");
      }

      return {
        briefingId: guarded.result.id,
        outcome: guarded.result.outcome,
        promptKey,
        findingsCount: guarded.result.findings.length,
        summary: guarded.result.summary,
      };
    },
  },
  {
    name: "list_research_briefings",
    description: "List recent research briefings saved in Virel with dates, outcome, and summaries.",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: { type: "string", description: "Optional workspace UUID override" },
        limit: { type: "integer", minimum: 1, maximum: 20, default: 10 },
      },
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      const limit = typeof args.limit === "number" ? Math.min(Math.max(args.limit, 1), 20) : 10;
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("research_briefings")
        .select("id, outcome, summary, candidate_count, coverage_gaps, created_at, finished_at")
        .eq("client_id", ctx.clientId)
        .order("created_at", { ascending: false })
        .limit(limit);

      if (error) throw new Error("Could not list research briefings.");
      return { briefings: data ?? [] };
    },
  },
  {
    name: "get_research_briefing",
    description:
      "Read a full research briefing including every verified finding, research lens, provenance, verification verdict, sources, and content angles.",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: { type: "string", description: "Optional workspace UUID override" },
        briefingId: { type: "string", description: "Optional briefing UUID (omit to load the latest briefing)" },
      },
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      const admin = createAdminClient();
      let briefingId = typeof args.briefingId === "string" ? z.string().uuid().parse(args.briefingId) : null;

      if (!briefingId) {
        const { data: latest } = await admin
          .from("research_briefings")
          .select("id")
          .eq("client_id", ctx.clientId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle<{ id: string }>();
        briefingId = latest?.id ?? null;
      }
      if (!briefingId) return { briefing: null, findings: [] };

      const [{ data: briefing }, { data: findings }] = await Promise.all([
        admin
          .from("research_briefings")
          .select("id, outcome, summary, candidate_count, coverage_gaps, created_at, finished_at")
          .eq("id", briefingId)
          .eq("client_id", ctx.clientId)
          .maybeSingle(),
        admin
          .from("research_findings")
          .select(
            "id, approval_status, action_status, prompt_key, primary_lens, secondary_lenses, provenance, verification_verdict, payload, created_at",
          )
          .eq("briefing_id", briefingId)
          .eq("client_id", ctx.clientId)
          .order("created_at", { ascending: true }),
      ]);

      return { briefing: briefing ?? null, findings: findings ?? [] };
    },
  },
  {
    name: "triage_research_finding",
    description:
      "Record a triage decision on a research finding: relevant, reject (suppresses future duplicates), save, investigate, calendar_candidate, or produce_now.",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: { type: "string", description: "Optional workspace UUID override" },
        findingId: { type: "string" },
        action: { type: "string", enum: [...FINDING_FEEDBACK_ACTIONS] },
        note: { type: "string" },
      },
      required: ["findingId", "action"],
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      ensureWriteScope(ctx);
      if (!isAdmin(ctx) && !hasPermission(ctx, "research_contribute")) {
        throw new Error("You lack permission to triage research findings.");
      }
      const findingId = z.string().uuid().parse(args.findingId);
      const action = z.enum(FINDING_FEEDBACK_ACTIONS).parse(args.action);
      const note = typeof args.note === "string" ? args.note.trim().slice(0, 1000) : null;

      const admin = createAdminClient();
      const { data: finding } = await admin
        .from("research_findings")
        .select("id")
        .eq("id", findingId)
        .eq("client_id", ctx.clientId)
        .maybeSingle<{ id: string }>();

      if (!finding) throw new Error("Research finding not found.");

      const nextActionStatus = actionToStatus(action);
      const nextApprovalStatus =
        action === "reject"
          ? "archived"
          : action === "relevant" || action === "save" || action === "calendar_candidate" || action === "produce_now"
            ? "approved"
            : undefined;

      const patch: Record<string, unknown> = { action_status: nextActionStatus };
      if (nextApprovalStatus) patch.approval_status = nextApprovalStatus;

      await admin
        .from("research_findings")
        .update(patch)
        .eq("id", findingId)
        .eq("client_id", ctx.clientId);

      await admin.from("research_finding_feedback").insert({
        client_id: ctx.clientId,
        finding_id: findingId,
        action,
        note,
        actor_user_id: ctx.userId,
      });

      return {
        findingId,
        action,
        actionStatus: nextActionStatus,
        approvalStatus: nextApprovalStatus ?? "unchanged",
      };
    },
  },
  {
    name: "list_curated_sources",
    description: "List the workspace's Tier A/B/C curated monitored sources (status, priority, last checked, failure count).",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: { type: "string", description: "Optional workspace UUID override" },
      },
      additionalProperties: false,
    },
    execute: async (ctx) => {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("rss_sources")
        .select(
          "id, source_name, feed_url, source_kind, category_tier, priority, check_method, active, last_checked_at, last_changed_at, consecutive_failures",
        )
        .eq("client_id", ctx.clientId)
        .is("deleted_at", null)
        .order("category_tier", { ascending: true });

      if (error) throw new Error("Could not list curated sources.");
      return { sources: data ?? [] };
    },
  },

  // =========================================================================
  // VISUAL REFERENCES & NEWSLETTERS (3 tools)
  // =========================================================================
  {
    name: "list_visual_references",
    description: "List the workspace's Visual Reference Library cards and their extracted style JSONs used for Step 7 Graphic Design Briefs.",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: { type: "string", description: "Optional workspace UUID override" },
      },
      additionalProperties: false,
    },
    execute: async (ctx) => {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("visual_references")
        .select("id, title, layout_archetype, owner_note, style_profile_json, active, created_at")
        .eq("client_id", ctx.clientId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false });

      if (error) throw new Error("Could not list visual references.");
      return { references: data ?? [] };
    },
  },
  {
    name: "toggle_visual_reference",
    description: "Activate or pause a Visual Reference style card from guiding future Step 7 Graphic Design Briefs (Admin only).",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: { type: "string", description: "Optional workspace UUID override" },
        referenceId: { type: "string" },
        active: { type: "boolean" },
      },
      required: ["referenceId", "active"],
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      ensureWriteScope(ctx);
      if (!isAdmin(ctx)) {
        throw new Error("Only Account Admins can manage visual references.");
      }
      const referenceId = z.string().uuid().parse(args.referenceId);
      const active = z.boolean().parse(args.active);

      const admin = createAdminClient();
      const { data, error } = await admin
        .from("visual_references")
        .update({ active })
        .eq("id", referenceId)
        .eq("client_id", ctx.clientId)
        .is("deleted_at", null)
        .select("id, title, active")
        .maybeSingle();

      if (error || !data) throw new Error("Visual reference not found.");
      return data;
    },
  },
  {
    name: "list_newsletters",
    description: "List newsletter editions in the workspace with status, revision, subject/title, and publication info.",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: { type: "string", description: "Optional workspace UUID override" },
        limit: { type: "integer", minimum: 1, maximum: 30, default: 15 },
      },
      additionalProperties: false,
    },
    execute: async (ctx, args) => {
      const limit = typeof args.limit === "number" ? Math.min(Math.max(args.limit, 1), 30) : 15;
      const admin = createAdminClient();
      const { data: editions, error } = await admin
        .from("newsletter_editions")
        .select("id, status, revision, published_on, publication_url, created_at")
        .eq("client_id", ctx.clientId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(limit);

      if (error) throw new Error("Could not list newsletters.");
      const ids = (editions ?? []).map((e) => e.id);
      const { data: versions } = ids.length
        ? await admin
            .from("newsletter_versions")
            .select("edition_id, revision, payload")
            .eq("client_id", ctx.clientId)
            .in("edition_id", ids)
        : { data: [] };

      const versionMap = new Map<string, Record<string, unknown>>();
      for (const v of versions ?? []) {
        versionMap.set(`${v.edition_id}:${v.revision}`, (v.payload ?? {}) as Record<string, unknown>);
      }

      return {
        newsletters: (editions ?? []).map((ed) => {
          const payload = versionMap.get(`${ed.id}:${ed.revision}`) ?? {};
          return {
            id: ed.id,
            title:
              (typeof payload.title === "string" && payload.title) ||
              (typeof payload.subject === "string" && payload.subject) ||
              "Untitled Newsletter",
            status: ed.status,
            revision: ed.revision,
            publishedOn: ed.published_on ?? null,
            publicationUrl: ed.publication_url ?? null,
            createdAt: ed.created_at,
          };
        }),
      };
    },
  },
];
