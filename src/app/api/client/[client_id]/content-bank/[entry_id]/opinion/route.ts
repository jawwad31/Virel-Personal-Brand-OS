import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  canAccessClient,
  canContributeResearch,
  canManageFounderExperiences,
} from "@/lib/access/client-access";
import { writeAuditLog } from "@/lib/audit/log";
import { apiFailure, apiSuccess } from "@/lib/errors/api-response";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServerUser } from "@/lib/supabase/session";

const uuidSchema = z.string().uuid();

const opinionRequestSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("approve_without_opinion"),
  }),
  z.object({
    mode: z.literal("with_opinion"),
    qa: z
      .array(
        z.object({
          question: z.string().trim().min(1).max(300),
          answer: z.string().trim().max(2000),
        }),
      )
      .max(5),
    additionalNote: z.string().trim().max(2000).optional(),
  }),
]);

const OPINION_MARKER = "\n\n## Founder Opinion (Q&A)\n";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ client_id: string; entry_id: string }> },
) {
  const { client_id: rawClientId, entry_id: rawEntryId } = await params;
  const clientId = uuidSchema.safeParse(rawClientId);
  const entryId = uuidSchema.safeParse(rawEntryId);
  if (!clientId.success || !entryId.success) {
    return apiFailure("VALIDATION_ERROR", "Invalid workspace or entry ID.", 400);
  }

  const { user } = await getServerUser();
  if (!user) return apiFailure("AUTH_REQUIRED", "You must be signed in.", 401);

  const [hasAccess, canResearch, canExp] = await Promise.all([
    canAccessClient(user.id, clientId.data),
    canContributeResearch(user.id, clientId.data),
    canManageFounderExperiences(user.id, clientId.data),
  ]);
  if (!hasAccess || (!canResearch && !canExp)) {
    return apiFailure("FORBIDDEN", "You lack permission to update this entry.", 403);
  }

  const body = await request.json().catch(() => null);
  const parsed = opinionRequestSchema.safeParse(body);
  if (!parsed.success) {
    return apiFailure("VALIDATION_ERROR", "Please provide a valid opinion or approval action.", 400);
  }

  const admin = createAdminClient();
  const { data: entry } = await admin
    .from("founder_experiences")
    .select("id, title, raw_notes, what_was_learned, readiness")
    .eq("id", entryId.data)
    .eq("client_id", clientId.data)
    .is("deleted_at", null)
    .maybeSingle<{
      id: string;
      title: string;
      raw_notes: string | null;
      what_was_learned: string | null;
      readiness: string;
    }>();

  if (!entry) {
    return apiFailure("NOT_FOUND", "Content Bank entry not found.", 404);
  }

  if (parsed.data.mode === "approve_without_opinion") {
    const { error } = await admin
      .from("founder_experiences")
      .update({ readiness: "ready" })
      .eq("id", entry.id)
      .eq("client_id", clientId.data);

    if (error) {
      return apiFailure("UNKNOWN_ERROR", "Could not approve this entry.", 500);
    }

    await writeAuditLog({
      clientId: clientId.data,
      userId: user.id,
      action: "ai_research_approved_without_opinion",
      entityType: "founder_experience",
      entityId: entry.id,
      metadata: { title: entry.title },
    });

    revalidatePath(`/client/${clientId.data}/content-bank`);
    return apiSuccess({ id: entry.id, readiness: "ready", mode: "approve_without_opinion" });
  }

  const answered = parsed.data.qa.filter((item) => item.answer.trim().length > 0);
  const extra = parsed.data.additionalNote?.trim() ?? "";
  if (answered.length === 0 && !extra) {
    return apiFailure(
      "VALIDATION_ERROR",
      "Answer at least one question (or click 'Approve without opinion').",
      400,
    );
  }

  const opinionBlocks = answered.map(
    (item, idx) => `Q${idx + 1}: ${item.question}\nA${idx + 1}: ${item.answer.trim()}`,
  );
  if (extra) {
    opinionBlocks.push(`Additional Founder Take:\n${extra}`);
  }
  const formattedOpinion = opinionBlocks.join("\n\n");

  const existingRaw = entry.raw_notes ?? "";
  const baseRaw = existingRaw.includes(OPINION_MARKER)
    ? existingRaw.slice(0, existingRaw.indexOf(OPINION_MARKER)).trimEnd()
    : existingRaw.trimEnd();
  const nextRawNotes = `${baseRaw}${OPINION_MARKER}${formattedOpinion}`.slice(0, 30_000);

  const { error } = await admin
    .from("founder_experiences")
    .update({
      what_was_learned: formattedOpinion.slice(0, 4_000),
      raw_notes: nextRawNotes,
      readiness: "ready",
    })
    .eq("id", entry.id)
    .eq("client_id", clientId.data);

  if (error) {
    return apiFailure("UNKNOWN_ERROR", "Could not save your opinion.", 500);
  }

  await writeAuditLog({
    clientId: clientId.data,
    userId: user.id,
    action: "ai_research_opinion_saved",
    entityType: "founder_experience",
    entityId: entry.id,
    metadata: { answered_count: answered.length, has_additional: Boolean(extra) },
  });

  revalidatePath(`/client/${clientId.data}/content-bank`);
  return apiSuccess({
    id: entry.id,
    readiness: "ready",
    mode: "with_opinion",
    answeredCount: answered.length,
  });
}
