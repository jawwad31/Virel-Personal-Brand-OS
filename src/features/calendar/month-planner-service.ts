import "server-only";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { canAccessClient, canManageIdeas } from "@/lib/access/client-access";
import { writeAuditLog } from "@/lib/audit/log";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getServerUser } from "@/lib/supabase/session";
import { loadProfileReferenceContext } from "@/features/documents/retrieval-service";
import {
  addableMonths,
  dateInMonth,
  daysInMonth,
  todayInTimezone,
} from "./dates";
import {
  getCalendarDefaults,
  getCalendarForMonth,
  getCalendarSlots,
  getCandidateInventory,
} from "./queries";
import {
  runMonthPlannerAgent,
  type MonthPlannerBrandContext,
  type MonthPlannerInventoryItem,
} from "./month-planner-agent";
import {
  approveMonthPlanInputSchema,
  previewMonthPlanInputSchema,
  type CalendarCadence,
  type MonthPlanApproveResult,
  type MonthPlanPreviewResult,
  type ProposedMonthSlot,
} from "./month-planner-schemas";
import {
  computeSlotFingerprint,
  signMonthPlanPreview,
  verifyMonthPlanPreview,
} from "./month-planner-token";

export type MonthPlanServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string };

const AUTH_REQUIRED = {
  ok: false as const,
  code: "AUTH_REQUIRED",
  message: "You must be signed in to continue.",
};

const FORBIDDEN = {
  ok: false as const,
  code: "FORBIDDEN",
  message:
    "You need the Manage ideas capability to generate a monthly calendar plan.",
};

const INVALID_INPUT = {
  ok: false as const,
  code: "VALIDATION_ERROR",
  message: "Invalid monthly calendar request.",
};

/**
 * Pure helper to compute eligible calendar dates in `monthKey` matching the chosen cadence,
 * never scheduling in the past (`< today`), and optionally skipping dates that already have posts.
 */
export function computeTargetDates(params: {
  monthKey: string;
  today: string;
  cadence: CalendarCadence;
  occupiedDates?: Set<string>;
  skipOccupiedDates?: boolean;
}): string[] {
  const totalDays = daysInMonth(params.monthKey);
  const [year, month] = params.monthKey.split("-").map(Number);
  const occupied = params.occupiedDates ?? new Set<string>();
  const skipOccupied = params.skipOccupiedDates ?? true;

  const dates: string[] = [];
  for (let day = 1; day <= totalDays; day += 1) {
    const date = dateInMonth(params.monthKey, day);
    if (date < params.today) continue;
    if (skipOccupied && occupied.has(date)) continue;

    // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
    const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    if (params.cadence === "weekdays" && (dow === 0 || dow === 6)) continue;
    if (params.cadence === "three_per_week" && dow !== 1 && dow !== 3 && dow !== 5) {
      continue;
    }

    dates.push(date);
  }
  return dates;
}

async function authorizePlanner(clientId: string): Promise<
  | { ok: true; userId: string; clientId: string }
  | { ok: false; error: { ok: false; code: string; message: string } }
> {
  const { user } = await getServerUser();
  if (!user) return { ok: false, error: AUTH_REQUIRED };

  const parsedId = z.string().uuid().safeParse(clientId);
  if (!parsedId.success) return { ok: false, error: INVALID_INPUT };

  if (!(await canAccessClient(user.id, parsedId.data))) {
    return {
      ok: false,
      error: { ok: false, code: "FORBIDDEN", message: "You do not have access to this account." },
    };
  }
  if (!(await canManageIdeas(user.id, parsedId.data))) {
    return { ok: false, error: FORBIDDEN };
  }

  return { ok: true, userId: user.id, clientId: parsedId.data };
}

type ClientBrandRow = {
  founder_name: string | null;
  role_and_work: string | null;
  personal_positioning: string | null;
  personal_readers: string | null;
  content_pillars: unknown;
  principles: string | null;
  business_mentions: string | null;
  industry: string | null;
  business_description: string | null;
  business_positioning?: string | null;
  business_messaging?: string | null;
  primary_icp: string | null;
  pain_points?: string | null;
  main_offer: string | null;
  banned_topics: unknown;
};

async function loadBrandContext(
  clientId: string,
): Promise<MonthPlannerBrandContext | null> {
  const admin = createAdminClient();
  const baseSelect =
    "founder_name, role_and_work, personal_positioning, personal_readers, content_pillars, principles, business_mentions, industry, business_description, business_positioning, primary_icp, pain_points, main_offer, banned_topics";
  let res = await admin
    .from("clients")
    .select(`${baseSelect}, business_messaging`)
    .eq("id", clientId)
    .is("deleted_at", null)
    .maybeSingle<ClientBrandRow>();

  if (res.error && (res.error.code === "42703" || /column/i.test(res.error.message))) {
    res = await admin
      .from("clients")
      .select(baseSelect)
      .eq("id", clientId)
      .is("deleted_at", null)
      .maybeSingle<ClientBrandRow>();
  }

  const { data, error } = res;
  if (error || !data) return null;

  return {
    founderName: data.founder_name,
    roleAndWork: data.role_and_work,
    personalPositioning: data.personal_positioning,
    personalReaders: data.personal_readers,
    contentPillars: data.content_pillars,
    principles: data.principles,
    businessMentions: data.business_mentions,
    industry: data.industry,
    businessDescription: data.business_description,
    businessPositioning: data.business_positioning ?? null,
    businessMessaging: data.business_messaging ?? null,
    primaryIcp: data.primary_icp,
    painPoints: data.pain_points ?? null,
    mainOffer: data.main_offer,
    bannedTopics: data.banned_topics,
  };
}

export async function previewMonthPlan(
  clientId: string,
  rawInput: unknown,
): Promise<MonthPlanServiceResult<MonthPlanPreviewResult>> {
  const gate = await authorizePlanner(clientId);
  if (!gate.ok) return gate.error;

  const parsed = previewMonthPlanInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ...INVALID_INPUT,
      message: parsed.error.issues[0]?.message ?? INVALID_INPUT.message,
    };
  }

  const { userId, clientId: verifiedClientId } = gate;
  const { monthKey, cadence, commercialPercent, monthlyFocus, skipOccupiedDates } =
    parsed.data;

  const defaults = await getCalendarDefaults(verifiedClientId);
  const today = todayInTimezone(defaults?.settings.timezone);
  const allowedMonths = addableMonths(today);
  if (!allowedMonths.includes(monthKey)) {
    return {
      ok: false,
      code: "DATE_OUT_OF_RANGE",
      message: "You can generate a monthly plan for the current month or next month.",
    };
  }

  const calendar = await getCalendarForMonth(verifiedClientId, monthKey);
  const existingSlots = calendar
    ? await getCalendarSlots(verifiedClientId, calendar.id)
    : [];

  const occupiedDates = new Set(
    existingSlots
      .map((slot) => slot.scheduledDate)
      .filter((date): date is string => Boolean(date)),
  );

  const targetDates = computeTargetDates({
    monthKey,
    today,
    cadence,
    occupiedDates,
    skipOccupiedDates,
  });

  if (targetDates.length === 0) {
    return {
      ok: false,
      code: "NO_AVAILABLE_DATES",
      message:
        "No open dates left in this month for the chosen cadence. Try next month or uncheck skipping occupied dates.",
    };
  }

  const admin = createAdminClient();
  const [brandContext, profileReferences, candidateInventory] = await Promise.all([
    loadBrandContext(verifiedClientId),
    loadProfileReferenceContext(admin, verifiedClientId, {
      query: monthlyFocus || "personal brand positioning pillars audience content strategy",
      maxExcerpts: 10,
      maxTotalChars: 9_000,
    }),
    getCandidateInventory(verifiedClientId, existingSlots, new Set()),
  ]);

  if (!brandContext) {
    return {
      ok: false,
      code: "NOT_FOUND",
      message: "Could not load Brand & Context for this workspace.",
    };
  }

  // Exclude entries already sitting in this month's calendar
  const alreadyInMonth = new Set(
    existingSlots
      .map((slot) => slot.sourceId)
      .filter((id): id is string => Boolean(id)),
  );

  const inventory: MonthPlannerInventoryItem[] = [
    ...candidateInventory.experience,
    ...candidateInventory.asset,
  ]
    .filter((entry) => !alreadyInMonth.has(entry.id) && !entry.inPlan)
    .slice(0, 40)
    .map((entry) => ({
      id: entry.id,
      sourceType: entry.sourceType,
      title: entry.title,
      summary: entry.summary,
      category: entry.category,
      allowReuse: entry.allowReuse,
      usageCount: entry.usageCount,
    }));

  const existingTitles = existingSlots
    .map((slot) => slot.sourceTitle)
    .filter((title): title is string => Boolean(title));

  const agentResult = await runMonthPlannerAgent({
    clientId: verifiedClientId,
    userId,
    monthKey,
    targetDates,
    cadence,
    commercialPercent,
    monthlyFocus,
    brandContext,
    profileReferences,
    inventory,
    existingTitles,
  });

  if (!agentResult.ok) {
    return {
      ok: false,
      code: agentResult.reason === "not_configured" ? "NOT_CONFIGURED" : "AGENT_ERROR",
      message:
        agentResult.reason === "not_configured"
          ? "AI planning is not configured for this environment."
          : "Could not generate the monthly plan. Please try again.",
    };
  }

  const previewId = randomUUID();
  const previewToken = signMonthPlanPreview({
    clientId: verifiedClientId,
    monthKey,
    previewId,
    slots: agentResult.slots,
  });

  return {
    ok: true,
    data: {
      previewId,
      previewToken,
      monthKey,
      targetDateCount: targetDates.length,
      slots: agentResult.slots,
      strategySummary: agentResult.strategySummary,
    },
  };
}

function slotMarker(previewId: string, slot: ProposedMonthSlot): string {
  return `[month-plan:${previewId}:${slot.date}:${computeSlotFingerprint(slot).slice(0, 12)}]`;
}

function buildPillarBriefNotes(previewId: string, slot: ProposedMonthSlot): string {
  return [
    slotMarker(previewId, slot),
    `[AI Monthly Calendar Brief]`,
    `Cluster: ${slot.cluster}`,
    `Pillar: ${slot.pillar}`,
    `Funnel Stage: ${slot.funnelStage} | Depth: ${slot.depthLevel} | Format: ${slot.suggestedFormat}`,
    `Intended Reader: ${slot.intendedReader}`,
    `Primary Takeaway: ${slot.primaryTakeaway}`,
    `Angle: ${slot.angle}`,
    `Note: Pillar-led strategy brief. Teach from practitioner frameworks, real mechanics, and earned perspective—do not invent unverified metrics or client stories.`,
  ].join("\n");
}

type AddRpcResult = {
  ok?: boolean;
  code?: string;
  slot_id?: string;
  calendar_id?: string;
};

export async function approveMonthPlan(
  clientId: string,
  rawInput: unknown,
): Promise<MonthPlanServiceResult<MonthPlanApproveResult>> {
  const gate = await authorizePlanner(clientId);
  if (!gate.ok) return gate.error;

  const parsed = approveMonthPlanInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ...INVALID_INPUT,
      message: parsed.error.issues[0]?.message ?? INVALID_INPUT.message,
    };
  }

  const { userId, clientId: verifiedClientId } = gate;
  const { monthKey, previewId, previewToken, slots } = parsed.data;

  const verified = verifyMonthPlanPreview({
    clientId: verifiedClientId,
    monthKey,
    previewId,
    previewToken,
    slots,
  });
  if (!verified.ok) {
    return {
      ok: false,
      code: verified.reason === "expired" ? "PREVIEW_EXPIRED" : "PREVIEW_MISMATCH",
      message:
        verified.reason === "expired"
          ? "This monthly plan preview expired. Generate a fresh preview before approving."
          : "This approval does not match the reviewed preview. Generate a fresh preview before approving.",
    };
  }

  const defaults = await getCalendarDefaults(verifiedClientId);
  const today = todayInTimezone(defaults?.settings.timezone);
  const allowedMonths = addableMonths(today);
  if (!allowedMonths.includes(monthKey)) {
    return {
      ok: false,
      code: "DATE_OUT_OF_RANGE",
      message: "You can only fill the current month or next month.",
    };
  }

  const supabase = await createClient();

  // Load existing slots in this month and any pillar-led briefs already created
  // under this previewId so retries after a network timeout are strictly idempotent.
  const existingCalendar = await getCalendarForMonth(verifiedClientId, monthKey);
  const existingSlots = existingCalendar
    ? await getCalendarSlots(verifiedClientId, existingCalendar.id)
    : [];
  const committedSourceIds = new Set(
    existingSlots
      .map((slot) => slot.sourceId)
      .filter((id): id is string => Boolean(id)),
  );

  const { data: existingBriefs } = await supabase
    .from("founder_experiences")
    .select("id, raw_notes")
    .eq("client_id", verifiedClientId)
    .is("deleted_at", null)
    .like("raw_notes", `%[month-plan:${previewId}:%`)
    .returns<Array<{ id: string; raw_notes: string | null }>>();

  const briefIdByMarker = new Map<string, string>();
  for (const row of existingBriefs ?? []) {
    const firstLine = row.raw_notes?.split("\n")[0]?.trim();
    if (firstLine?.startsWith(`[month-plan:${previewId}:`)) {
      briefIdByMarker.set(firstLine, row.id);
    }
  }

  let addedCount = 0;
  let alreadyCommittedCount = 0;
  let skippedCount = 0;
  const errors: string[] = [];

  for (const slot of slots) {
    if (!slot.date.startsWith(monthKey) || slot.date < today) {
      skippedCount += 1;
      continue;
    }

    let sourceId: string | null = slot.sourceId;
    let sourceType: "founder_experience" | "content_resource" =
      slot.sourceType ?? "founder_experience";

    if (slot.sourceKind === "content_bank" && sourceId) {
      if (committedSourceIds.has(sourceId)) {
        alreadyCommittedCount += 1;
        continue;
      }
    } else {
      const marker = slotMarker(previewId, slot);
      const existingBriefId = briefIdByMarker.get(marker);
      if (existingBriefId) {
        if (committedSourceIds.has(existingBriefId)) {
          alreadyCommittedCount += 1;
          continue;
        }
        sourceId = existingBriefId;
        sourceType = "founder_experience";
      } else {
        const { data: created, error: createError } = await supabase
          .from("founder_experiences")
          .insert({
            client_id: verifiedClientId,
            category: "observation",
            entry_type: "work_log",
            title: slot.title,
            what_happened: slot.angle,
            takeaway: slot.primaryTakeaway,
            why_it_matters: slot.rationale,
            raw_notes: buildPillarBriefNotes(previewId, slot),
            readiness: "ready",
            allow_reuse: false,
          })
          .select("id")
          .maybeSingle<{ id: string }>();

        if (createError || !created) {
          skippedCount += 1;
          errors.push(`Could not create brief for ${slot.date}: ${slot.title}`);
          continue;
        }
        sourceId = created.id;
        sourceType = "founder_experience";
        briefIdByMarker.set(marker, created.id);
      }
    }

    const { data: rpcData, error: rpcError } = await supabase.rpc(
      "add_calendar_entry",
      {
        p_client_id: verifiedClientId,
        p_source_id: sourceId,
        p_source_type: sourceType,
        p_date: slot.date,
        p_allow_same_day: true,
      },
    );

    const result = rpcData as AddRpcResult | null;
    if (rpcError || !result?.ok || !result.slot_id) {
      if (result?.code === "SOURCE_UNAVAILABLE" && committedSourceIds.has(sourceId)) {
        alreadyCommittedCount += 1;
        continue;
      }
      skippedCount += 1;
      errors.push(`Skipped ${slot.date} (${slot.title}): ${result?.code ?? "unavailable"}`);
      continue;
    }

    committedSourceIds.add(sourceId);

    // Pre-populate draft_brief via admin (bypasses guard_calendar_draft_slot trigger)
    // so CalendarDraftingPanel inherits the exact strategy metadata.
    const admin = createAdminClient();
    await admin
      .from("calendar_slots")
      .update({
        draft_brief: {
          topic: `${slot.title} — ${slot.angle}`.slice(0, 500),
          contentGoal: slot.contentGoal,
          postType: slot.postType,
          funnelStage: slot.funnelStage,
          contentPillar: slot.pillar.slice(0, 500),
          intendedReader: slot.intendedReader.slice(0, 500),
          primaryTakeaway: slot.primaryTakeaway.slice(0, 700),
        },
      })
      .eq("id", result.slot_id)
      .eq("client_id", verifiedClientId);

    addedCount += 1;
  }

  await writeAuditLog({
    clientId: verifiedClientId,
    userId,
    action: "calendar_month_plan_generated",
    entityType: "content_calendar",
    metadata: {
      preview_id: previewId,
      month: monthKey,
      requested: slots.length,
      added: addedCount,
      already_committed: alreadyCommittedCount,
      skipped: skippedCount,
    },
  });

  revalidatePath(`/client/${verifiedClientId}/calendar`);
  revalidatePath(`/client/${verifiedClientId}/content-bank`);

  return {
    ok: true,
    data: {
      previewId,
      monthKey,
      addedCount,
      alreadyCommittedCount,
      skippedCount,
      errors,
    },
  };
}
