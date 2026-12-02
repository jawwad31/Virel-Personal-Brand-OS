"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { canManageResearchSources } from "@/lib/access/client-access";
import { writeAuditLog } from "@/lib/audit/log";
import { createClient } from "@/lib/supabase/server";
import { getServerUser } from "@/lib/supabase/session";

import {
  RSS_SOURCE_COLUMNS,
  rssSourceFormSchema,
  toExtendedRssSourceRow,
  toRssSourceRow,
} from "./schemas";
import { CURATED_SOURCE_PRESETS } from "./curated-presets";

export type RssSourceFormState = {
  error: string | null;
  success: string | null;
};

export type ToggleRssSourceState = {
  error: string | null;
};

export type ArchiveRssSourceState = {
  error: string | null;
};

const SAVE_ERROR_COPY =
  "Could not save this RSS source. Check the fields and try again.";
const TOGGLE_ERROR_COPY = "Could not update this RSS source. Try again.";
const ARCHIVE_ERROR_COPY = "Could not archive this RSS source. Try again.";
const RSS_FORBIDDEN_COPY =
  "You do not have permission to manage RSS sources for this Client Workspace.";

const uuidSchema = z.string().uuid();

type RssSourceColumnValues = Record<string, unknown>;

/**
 * Explicit application-level role gate — the primary check, not RLS.
 * RLS's workspace-admin RSS source policies are the backstop.
 */
async function verifyResearchSourceManager(
  clientId: string,
): Promise<{ ok: true; userId: string } | { ok: false }> {
  const { user } = await getServerUser();
  if (!user) return { ok: false };

  const canManage = await canManageResearchSources(user.id, clientId);
  if (!canManage) return { ok: false };

  return { ok: true, userId: user.id };
}

function parseRssSourceForm(formData: FormData) {
  return rssSourceFormSchema.safeParse({
    sourceName: formData.get("sourceName"),
    feedUrl: formData.get("feedUrl"),
    category: formData.get("category") ?? "",
    recencyDays: formData.get("recencyDays") ?? "30",
    sourceKind: formData.get("sourceKind") ?? "rss",
    categoryTier: formData.get("categoryTier") ?? "",
    priority: formData.get("priority") ?? "standard",
  });
}

export async function createRssSourceAction(
  clientId: string,
  _prevState: RssSourceFormState,
  formData: FormData,
): Promise<RssSourceFormState> {
  const clientIdResult = uuidSchema.safeParse(clientId);
  if (!clientIdResult.success) {
    return { error: SAVE_ERROR_COPY, success: null };
  }

  const parsed = parseRssSourceForm(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? SAVE_ERROR_COPY, success: null };
  }

  const auth = await verifyResearchSourceManager(clientIdResult.data);
  if (!auth.ok) {
    return { error: RSS_FORBIDDEN_COPY, success: null };
  }

  const supabase = await createClient();

  // New sources default to paused (active = false) until deliberately activated.
  let insertRes = await supabase
    .from("rss_sources")
    .insert({
      client_id: clientIdResult.data,
      active: false,
      ...toExtendedRssSourceRow(parsed.data),
    })
    .select("id")
    .single();

  if (insertRes.error && (insertRes.error.code === "42703" || /column/i.test(insertRes.error.message))) {
    insertRes = await supabase
      .from("rss_sources")
      .insert({
        client_id: clientIdResult.data,
        active: false,
        ...toRssSourceRow(parsed.data),
      })
      .select("id")
      .single();
  }

  const { data, error } = insertRes;
  if (error || !data) {
    return { error: SAVE_ERROR_COPY, success: null };
  }

  await writeAuditLog({
    clientId: clientIdResult.data,
    userId: auth.userId,
    action: "rss_source_created",
    entityType: "rss_source",
    entityId: data.id,
    metadata: {
      source_name_present: true,
      source_kind: parsed.data.sourceKind,
      category_tier: parsed.data.categoryTier || null,
      active: false,
    },
  });

  revalidatePath(`/client/${clientIdResult.data}/research`);

  return { error: null, success: "Source added (paused — click Activate when ready)." };
}

export async function importCuratedSourcesAction(
  clientId: string,
): Promise<{ error: string | null; message: string | null }> {
  const clientIdResult = uuidSchema.safeParse(clientId);
  if (!clientIdResult.success) {
    return { error: SAVE_ERROR_COPY, message: null };
  }
  const auth = await verifyResearchSourceManager(clientIdResult.data);
  if (!auth.ok) {
    return { error: RSS_FORBIDDEN_COPY, message: null };
  }

  const supabase = await createClient();
  const { data: existing, error: existingErr } = await supabase
    .from("rss_sources")
    .select("feed_url")
    .eq("client_id", clientIdResult.data)
    .is("deleted_at", null)
    .returns<Array<{ feed_url: string }>>();

  if (existingErr) {
    return { error: "Could not check existing sources.", message: null };
  }

  const existingUrls = new Set(
    (existing ?? []).map((r) => r.feed_url.trim().toLowerCase()),
  );
  const toInsert = CURATED_SOURCE_PRESETS.filter(
    (p) => !existingUrls.has(p.feedUrl.trim().toLowerCase()),
  );

  if (toInsert.length > 0) {
    let insertErr = (
      await supabase.from("rss_sources").insert(
        toInsert.map((p) => ({
          client_id: clientIdResult.data,
          source_name: p.sourceName,
          feed_url: p.feedUrl,
          category: p.category,
          recency_days: p.recencyDays,
          source_kind: p.sourceKind,
          category_tier: p.categoryTier,
          priority: p.priority,
          check_method: p.checkMethod,
          active: false,
        })),
      )
    ).error;

    if (insertErr && (insertErr.code === "42703" || /column/i.test(insertErr.message))) {
      insertErr = (
        await supabase.from("rss_sources").insert(
          toInsert.map((p) => ({
            client_id: clientIdResult.data,
            source_name: p.sourceName,
            feed_url: p.feedUrl,
            category: p.category,
            recency_days: p.recencyDays,
            active: false,
          })),
        )
      ).error;
    }

    if (insertErr) {
      return { error: "Could not import curated sources.", message: null };
    }
  }

  await writeAuditLog({
    clientId: clientIdResult.data,
    userId: auth.userId,
    action: "rss_curated_presets_imported",
    entityType: "client",
    entityId: clientIdResult.data,
    metadata: {
      created: toInsert.length,
      skipped: CURATED_SOURCE_PRESETS.length - toInsert.length,
    },
  });

  revalidatePath(`/client/${clientIdResult.data}/research`);
  return {
    error: null,
    message:
      toInsert.length > 0
        ? `Imported ${toInsert.length} curated source${toInsert.length === 1 ? "" : "s"} as paused (${CURATED_SOURCE_PRESETS.length - toInsert.length} already present). Activate the ones you want to monitor.`
        : "All 20 curated sources are already in your workspace.",
  };
}

export async function updateRssSourceAction(
  clientId: string,
  sourceId: string,
  _prevState: RssSourceFormState,
  formData: FormData,
): Promise<RssSourceFormState> {
  const clientIdResult = uuidSchema.safeParse(clientId);
  const sourceIdResult = uuidSchema.safeParse(sourceId);
  if (!clientIdResult.success || !sourceIdResult.success) {
    return { error: SAVE_ERROR_COPY, success: null };
  }

  const parsed = parseRssSourceForm(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? SAVE_ERROR_COPY, success: null };
  }

  const auth = await verifyResearchSourceManager(clientIdResult.data);
  if (!auth.ok) {
    return { error: RSS_FORBIDDEN_COPY, success: null };
  }

  const supabase = await createClient();
  const columns = RSS_SOURCE_COLUMNS.join(", ");

  const { data: before, error: fetchError } = await supabase
    .from("rss_sources")
    .select(columns)
    .eq("id", sourceIdResult.data)
    .eq("client_id", clientIdResult.data)
    .is("deleted_at", null)
    .maybeSingle<RssSourceColumnValues>();

  if (fetchError || !before) {
    return { error: SAVE_ERROR_COPY, success: null };
  }

  const update = toExtendedRssSourceRow(parsed.data);

  let updateRes = await supabase
    .from("rss_sources")
    .update(update)
    .eq("id", sourceIdResult.data)
    .eq("client_id", clientIdResult.data)
    .is("deleted_at", null)
    .select(columns)
    .maybeSingle<RssSourceColumnValues>();

  if (updateRes.error && (updateRes.error.code === "42703" || /column/i.test(updateRes.error.message))) {
    updateRes = await supabase
      .from("rss_sources")
      .update(toRssSourceRow(parsed.data))
      .eq("id", sourceIdResult.data)
      .eq("client_id", clientIdResult.data)
      .is("deleted_at", null)
      .select(columns)
      .maybeSingle<RssSourceColumnValues>();
  }

  const { data: after, error: updateError } = updateRes;

  if (updateError || !after) {
    return { error: SAVE_ERROR_COPY, success: null };
  }

  const changedFields = RSS_SOURCE_COLUMNS.filter(
    (column) => JSON.stringify(before[column]) !== JSON.stringify(after[column]),
  );

  if (changedFields.length > 0) {
    await writeAuditLog({
      clientId: clientIdResult.data,
      userId: auth.userId,
      action: "rss_source_updated",
      entityType: "rss_source",
      entityId: sourceIdResult.data,
      metadata: {
        changed_fields: changedFields,
        changed_count: changedFields.length,
      },
    });
  }

  revalidatePath(`/client/${clientIdResult.data}/research`);

  return { error: null, success: "RSS source updated." };
}

export async function toggleRssSourceActiveAction(
  clientId: string,
  sourceId: string,
  _prevState: ToggleRssSourceState,
  _formData: FormData,
): Promise<ToggleRssSourceState> {
  void _prevState;
  void _formData;
  const clientIdResult = uuidSchema.safeParse(clientId);
  const sourceIdResult = uuidSchema.safeParse(sourceId);
  if (!clientIdResult.success || !sourceIdResult.success) {
    return { error: TOGGLE_ERROR_COPY };
  }

  const auth = await verifyResearchSourceManager(clientIdResult.data);
  if (!auth.ok) {
    return { error: RSS_FORBIDDEN_COPY };
  }

  const supabase = await createClient();

  const { data: before, error: fetchError } = await supabase
    .from("rss_sources")
    .select("active")
    .eq("id", sourceIdResult.data)
    .eq("client_id", clientIdResult.data)
    .is("deleted_at", null)
    .maybeSingle<{ active: boolean }>();

  if (fetchError || !before) {
    return { error: TOGGLE_ERROR_COPY };
  }

  const nextActive = !before.active;

  const { data, error } = await supabase
    .from("rss_sources")
    .update({ active: nextActive })
    .eq("id", sourceIdResult.data)
    .eq("client_id", clientIdResult.data)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error || !data) {
    return { error: TOGGLE_ERROR_COPY };
  }

  await writeAuditLog({
    clientId: clientIdResult.data,
    userId: auth.userId,
    action: "rss_source_toggled",
    entityType: "rss_source",
    entityId: sourceIdResult.data,
    metadata: { active: nextActive },
  });

  revalidatePath(`/client/${clientIdResult.data}/research`);

  return { error: null };
}

export async function archiveRssSourceAction(
  clientId: string,
  sourceId: string,
  _prevState: ArchiveRssSourceState,
  _formData: FormData,
): Promise<ArchiveRssSourceState> {
  void _prevState;
  void _formData;
  const clientIdResult = uuidSchema.safeParse(clientId);
  const sourceIdResult = uuidSchema.safeParse(sourceId);
  if (!clientIdResult.success || !sourceIdResult.success) {
    return { error: ARCHIVE_ERROR_COPY };
  }

  const auth = await verifyResearchSourceManager(clientIdResult.data);
  if (!auth.ok) {
    return { error: RSS_FORBIDDEN_COPY };
  }

  const supabase = await createClient();

  const { data, error } = await supabase
    .from("rss_sources")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", sourceIdResult.data)
    .eq("client_id", clientIdResult.data)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error || !data) {
    return { error: ARCHIVE_ERROR_COPY };
  }

  await writeAuditLog({
    clientId: clientIdResult.data,
    userId: auth.userId,
    action: "rss_source_deleted",
    entityType: "rss_source",
    entityId: sourceIdResult.data,
  });

  revalidatePath(`/client/${clientIdResult.data}/research`);

  return { error: null };
}
