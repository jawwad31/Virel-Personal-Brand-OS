import "server-only";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getCurrentUserAccessForClient } from "@/lib/access/client-access";
import { canRoleDraftPosts, canRoleReviewPosts } from "@/lib/access/roles";
import { writeAuditLog } from "@/lib/audit/log";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServerUser } from "@/lib/supabase/session";
import type { AllocationBucket } from "@/lib/ai/playbooks/taxonomies";

const uuidSchema = z.string().uuid();
const dateStringSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export type RecommendedCalendarSlot = {
  kind: "existing_slot" | "open_date";
  slotId: string | null;
  calendarId: string | null;
  month: string; // YYYY-MM
  scheduledDate: string | null; // YYYY-MM-DD
  slotIndex: number | null;
  bucket: string;
  status: string;
  score: number;
  reason: string;
};

export type PostCalendarLinkState = {
  alreadyScheduled: {
    slotId: string;
    calendarId: string;
    month: string;
    scheduledDate: string | null;
    slotIndex: number;
    bucket: string;
  } | null;
  recommendations: RecommendedCalendarSlot[];
};

type CalendarRow = {
  id: string;
  month: string; // YYYY-MM-01
};

type SlotRow = {
  id: string;
  calendar_id: string;
  slot_index: number;
  bucket: string;
  status: string;
  post_id: string | null;
  source_id: string | null;
  scheduled_date: string | null;
};

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function monthKeyFromMonthDate(monthDate: string): string {
  return monthDate.slice(0, 7);
}

function formatShortDay(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(dt);
}

function dayDiff(a: string, b: string): number {
  const ta = Date.parse(`${a}T00:00:00Z`);
  const tb = Date.parse(`${b}T00:00:00Z`);
  return Math.round((tb - ta) / 86_400_000);
}

function nextOpenWeekdays(takenDates: Set<string>, count: number): string[] {
  const out: string[] = [];
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  // Start from tomorrow so we suggest actionable upcoming slots.
  start.setUTCDate(start.getUTCDate() + 1);

  for (let i = 0; i < 45 && out.length < count; i++) {
    const dt = new Date(start.getTime() + i * 86_400_000);
    const dow = dt.getUTCDay();
    if (dow === 0 || dow === 6) continue; // Skip weekends
    const iso = dt.toISOString().slice(0, 10);
    if (!takenDates.has(iso)) {
      out.push(iso);
    }
  }
  return out;
}

export async function getPostCalendarRecommendations(
  clientId: string,
  postId: string,
): Promise<
  | { ok: true; data: PostCalendarLinkState }
  | { ok: false; code: "AUTH_REQUIRED" | "FORBIDDEN" | "NOT_FOUND" | "VALIDATION_ERROR"; message: string }
> {
  const { user } = await getServerUser();
  if (!user) return { ok: false, code: "AUTH_REQUIRED", message: "You must be signed in." };
  if (!uuidSchema.safeParse(clientId).success || !uuidSchema.safeParse(postId).success) {
    return { ok: false, code: "VALIDATION_ERROR", message: "Invalid request." };
  }
  const access = await getCurrentUserAccessForClient(user.id, clientId);
  if (!access) {
    return { ok: false, code: "FORBIDDEN", message: "No access to this workspace." };
  }

  const admin = createAdminClient();
  const { data: post } = await admin
    .from("posts")
    .select("id, allocation_bucket, funnel_stage, content_pillar")
    .eq("id", postId)
    .eq("client_id", clientId)
    .is("deleted_at", null)
    .maybeSingle<{
      id: string;
      allocation_bucket: string | null;
      funnel_stage: string | null;
      content_pillar: string | null;
    }>();

  if (!post) {
    return { ok: false, code: "NOT_FOUND", message: "Post not found." };
  }

  // Check if already attached to a calendar slot.
  const { data: existingLink } = await admin
    .from("calendar_slots")
    .select("id, calendar_id, slot_index, bucket, scheduled_date")
    .eq("client_id", clientId)
    .eq("post_id", postId)
    .maybeSingle<{
      id: string;
      calendar_id: string;
      slot_index: number;
      bucket: string;
      scheduled_date: string | null;
    }>();

  if (existingLink) {
    const { data: cal } = await admin
      .from("calendars")
      .select("id, month")
      .eq("id", existingLink.calendar_id)
      .maybeSingle<CalendarRow>();

    return {
      ok: true,
      data: {
        alreadyScheduled: {
          slotId: existingLink.id,
          calendarId: existingLink.calendar_id,
          month: cal ? monthKeyFromMonthDate(cal.month) : todayIsoDate().slice(0, 7),
          scheduledDate: existingLink.scheduled_date,
          slotIndex: existingLink.slot_index,
          bucket: existingLink.bucket,
        },
        recommendations: [],
      },
    };
  }

  const today = todayIsoDate();
  const currentMonthStart = `${today.slice(0, 7)}-01`;

  const { data: calendars } = await admin
    .from("calendars")
    .select("id, month")
    .eq("client_id", clientId)
    .gte("month", currentMonthStart)
    .order("month", { ascending: true })
    .limit(3)
    .returns<CalendarRow[]>();

  const calendarList = calendars ?? [];
  const monthByCalId = new Map(calendarList.map((c) => [c.id, monthKeyFromMonthDate(c.month)]));
  const calIdByMonth = new Map(calendarList.map((c) => [monthKeyFromMonthDate(c.month), c.id]));

  let slots: SlotRow[] = [];
  if (calendarList.length > 0) {
    const { data: slotRows } = await admin
      .from("calendar_slots")
      .select("id, calendar_id, slot_index, bucket, status, post_id, source_id, scheduled_date")
      .eq("client_id", clientId)
      .in(
        "calendar_id",
        calendarList.map((c) => c.id),
      )
      .order("scheduled_date", { ascending: true, nullsFirst: false })
      .order("slot_index", { ascending: true })
      .returns<SlotRow[]>();
    slots = slotRows ?? [];
  }

  const takenDates = new Set<string>(
    slots.map((s) => s.scheduled_date).filter((d): d is string => Boolean(d)),
  );
  const filledBucketDates = slots
    .filter((s) => s.post_id && s.scheduled_date && post.allocation_bucket && s.bucket === post.allocation_bucket)
    .map((s) => s.scheduled_date!);

  const postBucket = post.allocation_bucket ?? "experience";
  const recommendations: RecommendedCalendarSlot[] = [];

  for (const slot of slots) {
    if (slot.post_id) continue;
    if (slot.status === "drafting" || slot.status === "queued") continue;
    if (slot.scheduled_date && slot.scheduled_date < today) continue;

    let score = 50;
    const reasons: string[] = [];

    if (slot.bucket === postBucket) {
      score += 35;
      reasons.push(`Matches ${postBucket} bucket`);
    } else {
      reasons.push(`Open ${slot.bucket} slot`);
    }

    if (!slot.source_id && (slot.status === "placeholder" || slot.status === "planned")) {
      score += 20;
      reasons.push("Unassigned");
    }

    if (slot.scheduled_date) {
      const daysAhead = dayDiff(today, slot.scheduled_date);
      if (daysAhead >= 1 && daysAhead <= 14) {
        score += Math.max(5, 20 - daysAhead);
      }
      const tooCloseSameBucket = filledBucketDates.some(
        (d) => Math.abs(dayDiff(d, slot.scheduled_date!)) <= 1,
      );
      if (!tooCloseSameBucket) {
        score += 10;
        reasons.push("Good spacing");
      }
    }

    recommendations.push({
      kind: "existing_slot",
      slotId: slot.id,
      calendarId: slot.calendar_id,
      month: monthByCalId.get(slot.calendar_id) ?? today.slice(0, 7),
      scheduledDate: slot.scheduled_date,
      slotIndex: slot.slot_index,
      bucket: slot.bucket,
      status: slot.status,
      score,
      reason: reasons.join(" · "),
    });
  }

  recommendations.sort((a, b) => b.score - a.score);
  const topRecommendations = recommendations.slice(0, 5);

  // If fewer than 3 empty calendar slots exist, also suggest clean open weekdays.
  if (topRecommendations.length < 3) {
    const openDays = nextOpenWeekdays(takenDates, 4 - topRecommendations.length);
    for (const isoDate of openDays) {
      const month = isoDate.slice(0, 7);
      topRecommendations.push({
        kind: "open_date",
        slotId: null,
        calendarId: calIdByMonth.get(month) ?? null,
        month,
        scheduledDate: isoDate,
        slotIndex: null,
        bucket: postBucket,
        status: "open",
        score: 40,
        reason: `Open weekday (${formatShortDay(isoDate)}) · Adds new ${postBucket} slot`,
      });
    }
  }

  return {
    ok: true,
    data: {
      alreadyScheduled: null,
      recommendations: topRecommendations,
    },
  };
}

export async function addPostToCalendarSlot(
  clientId: string,
  postId: string,
  input: { slotId?: string | null; scheduledDate?: string | null },
): Promise<
  | { ok: true; data: { slotId: string; month: string; scheduledDate: string | null } }
  | { ok: false; code: "AUTH_REQUIRED" | "FORBIDDEN" | "NOT_FOUND" | "VALIDATION_ERROR" | "CONFLICT" | "INTERNAL_ERROR"; message: string }
> {
  const { user } = await getServerUser();
  if (!user) return { ok: false, code: "AUTH_REQUIRED", message: "You must be signed in." };
  if (!uuidSchema.safeParse(clientId).success || !uuidSchema.safeParse(postId).success) {
    return { ok: false, code: "VALIDATION_ERROR", message: "Invalid request." };
  }
  const access = await getCurrentUserAccessForClient(user.id, clientId);
  if (!access || (!canRoleDraftPosts(access.role, access.permissions) && !canRoleReviewPosts(access.role, access.permissions))) {
    return { ok: false, code: "FORBIDDEN", message: "You do not have permission to schedule posts." };
  }

  const admin = createAdminClient();
  const { data: post } = await admin
    .from("posts")
    .select("id, allocation_bucket, content_idea_id")
    .eq("id", postId)
    .eq("client_id", clientId)
    .is("deleted_at", null)
    .maybeSingle<{ id: string; allocation_bucket: string | null; content_idea_id: string | null }>();

  if (!post) {
    return { ok: false, code: "NOT_FOUND", message: "Post not found." };
  }

  // Prevent double-scheduling the same post.
  const { data: alreadyLinked } = await admin
    .from("calendar_slots")
    .select("id")
    .eq("client_id", clientId)
    .eq("post_id", postId)
    .maybeSingle<{ id: string }>();

  if (alreadyLinked) {
    return { ok: false, code: "CONFLICT", message: "This post is already scheduled on your calendar." };
  }

  const bucket: AllocationBucket =
    post.allocation_bucket === "asset" ||
    post.allocation_bucket === "evergreen" ||
    post.allocation_bucket === "news"
      ? post.allocation_bucket
      : "experience";

  // Case 1: Attach to an existing empty slot.
  if (input.slotId) {
    if (!uuidSchema.safeParse(input.slotId).success) {
      return { ok: false, code: "VALIDATION_ERROR", message: "Invalid slot id." };
    }
    const { data: slot } = await admin
      .from("calendar_slots")
      .select("id, calendar_id, post_id, scheduled_date")
      .eq("id", input.slotId)
      .eq("client_id", clientId)
      .maybeSingle<{ id: string; calendar_id: string; post_id: string | null; scheduled_date: string | null }>();

    if (!slot) {
      return { ok: false, code: "NOT_FOUND", message: "Calendar slot not found." };
    }
    if (slot.post_id) {
      return { ok: false, code: "CONFLICT", message: "That slot already has a post." };
    }

    const nextDate =
      input.scheduledDate && dateStringSchema.safeParse(input.scheduledDate).success
        ? input.scheduledDate
        : slot.scheduled_date;

    const { error: updateError } = await admin
      .from("calendar_slots")
      .update({
        post_id: post.id,
        status: "drafted",
        ...(nextDate ? { scheduled_date: nextDate } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", slot.id)
      .eq("client_id", clientId);

    if (updateError) {
      console.error("[addPostToCalendarSlot] slot update failed", {
        slotId: slot.id,
        code: updateError.code,
        message: updateError.message,
      });
      return { ok: false, code: "INTERNAL_ERROR", message: "Could not assign this post to the calendar slot." };
    }

    const { data: cal } = await admin
      .from("calendars")
      .select("month")
      .eq("id", slot.calendar_id)
      .maybeSingle<{ month: string }>();

    const month = cal ? monthKeyFromMonthDate(cal.month) : todayIsoDate().slice(0, 7);

    await writeAuditLog({
      clientId,
      userId: user.id,
      action: "post_added_to_calendar",
      entityType: "calendar_slot",
      entityId: slot.id,
      metadata: { postId: post.id, scheduledDate: nextDate, mode: "existing_slot" },
    });

    revalidatePath(`/client/${clientId}/posts/${postId}/review`);
    revalidatePath(`/client/${clientId}/calendar`);

    return { ok: true, data: { slotId: slot.id, month, scheduledDate: nextDate } };
  }

  // Case 2: Create a new slot on a specific open date.
  const dateStr = input.scheduledDate?.trim() ?? "";
  if (!dateStringSchema.safeParse(dateStr).success) {
    return { ok: false, code: "VALIDATION_ERROR", message: "Choose a valid slot or date (YYYY-MM-DD)." };
  }

  const month = dateStr.slice(0, 7);
  const monthDate = `${month}-01`;

  let { data: cal } = await admin
    .from("calendars")
    .select("id, month")
    .eq("client_id", clientId)
    .eq("month", monthDate)
    .maybeSingle<CalendarRow>();

  if (!cal) {
    const { data: createdCal, error: calError } = await admin
      .from("calendars")
      .insert({
        client_id: clientId,
        month: monthDate,
        timezone: "UTC",
        post_count: 12,
        share_experience: 40,
        share_asset: 20,
        share_evergreen: 30,
        share_news: 10,
        news_cap_percent: 25,
      })
      .select("id, month")
      .single<CalendarRow>();

    if (calError || !createdCal) {
      console.error("[addPostToCalendarSlot] calendar create failed", calError);
      return { ok: false, code: "INTERNAL_ERROR", message: "Could not initialize the calendar month." };
    }
    cal = createdCal;
  }

  const { data: maxSlot } = await admin
    .from("calendar_slots")
    .select("slot_index")
    .eq("calendar_id", cal.id)
    .order("slot_index", { ascending: false })
    .limit(1)
    .maybeSingle<{ slot_index: number }>();

  const nextIndex = (maxSlot?.slot_index ?? 0) + 1;

  const { data: insertedSlot, error: insertError } = await admin
    .from("calendar_slots")
    .insert({
      calendar_id: cal.id,
      client_id: clientId,
      slot_index: nextIndex,
      bucket,
      requested_bucket: bucket,
      status: "drafted",
      post_id: post.id,
      scheduled_date: dateStr,
    })
    .select("id")
    .single<{ id: string }>();

  if (insertError || !insertedSlot) {
    console.error("[addPostToCalendarSlot] slot insert failed", insertError);
    return { ok: false, code: "INTERNAL_ERROR", message: "Could not add this post to the calendar." };
  }

  await writeAuditLog({
    clientId,
    userId: user.id,
    action: "post_added_to_calendar",
    entityType: "calendar_slot",
    entityId: insertedSlot.id,
    metadata: { postId: post.id, scheduledDate: dateStr, mode: "open_date" },
  });

  revalidatePath(`/client/${clientId}/posts/${postId}/review`);
  revalidatePath(`/client/${clientId}/calendar`);

  return { ok: true, data: { slotId: insertedSlot.id, month, scheduledDate: dateStr } };
}
