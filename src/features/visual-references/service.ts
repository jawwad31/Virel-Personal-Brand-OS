import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  canAccessClient,
  canManageClientSetup,
} from "@/lib/access/client-access";
import { writeAuditLog } from "@/lib/audit/log";
import { createAdminClient } from "@/lib/supabase/admin";
import { isMissingTableError } from "@/lib/supabase/schema-errors";
import { createClient } from "@/lib/supabase/server";
import { getServerUser } from "@/lib/supabase/session";

import {
  createVisualReferenceMetaSchema,
  detectImageMimeType,
  fallbackStyleProfile,
  LAYOUT_ARCHETYPES,
  VISUAL_REFERENCE_MAX_BYTES,
  visualStyleProfileSchema,
  type LayoutArchetype,
  type VisualReferenceMimeType,
  type VisualReferenceRecord,
  type VisualStyleCardPromptItem,
} from "./schemas";
import { analyzeVisualReferenceImage } from "./vision-analyzer";

const STORAGE_BUCKET = "visual-references";
const uuidSchema = z.string().uuid();

type VisualReferenceRow = {
  id: string;
  client_id: string;
  title: string;
  filename: string;
  mime_type: VisualReferenceMimeType;
  file_size_bytes: number;
  storage_path: string | null;
  owner_note: string | null;
  layout_archetype: LayoutArchetype;
  style_profile_json: unknown;
  active: boolean;
  created_at: string;
};

export type VisualReferenceListResult =
  | { ok: true; references: VisualReferenceRecord[]; tableUnavailable?: boolean }
  | { ok: false; code: string; message: string };

export type VisualReferenceMutationResult<T = Record<string, never>> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string };

function extensionForMime(mime: VisualReferenceMimeType): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return "jpg";
}

function parseStyleProfile(raw: unknown, ownerNote: string | null) {
  const parsed = visualStyleProfileSchema.safeParse(raw);
  return parsed.success
    ? parsed.data
    : fallbackStyleProfile(ownerNote ?? "").styleProfile;
}

function parseArchetype(raw: string): LayoutArchetype {
  return (LAYOUT_ARCHETYPES as readonly string[]).includes(raw)
    ? (raw as LayoutArchetype)
    : "editorial_illustration";
}

export async function listVisualReferences(
  clientId: string,
): Promise<VisualReferenceListResult> {
  const { user } = await getServerUser();
  if (!user) {
    return { ok: false, code: "AUTH_REQUIRED", message: "You must be signed in." };
  }
  if (!uuidSchema.safeParse(clientId).success) {
    return { ok: false, code: "VALIDATION_ERROR", message: "Invalid workspace." };
  }
  if (!(await canAccessClient(user.id, clientId))) {
    return { ok: false, code: "FORBIDDEN", message: "You do not have access to this workspace." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("visual_references")
    .select(
      "id, client_id, title, filename, mime_type, file_size_bytes, storage_path, owner_note, layout_archetype, style_profile_json, active, created_at",
    )
    .eq("client_id", clientId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .returns<VisualReferenceRow[]>();

  if (error) {
    if (isMissingTableError(error)) {
      return { ok: true, references: [], tableUnavailable: true };
    }
    return {
      ok: false,
      code: "DATABASE_ERROR",
      message: "Could not load visual references.",
    };
  }

  const admin = createAdminClient();
  const references: VisualReferenceRecord[] = await Promise.all(
    (data ?? []).map(async (row) => {
      let previewUrl: string | null = null;
      if (row.storage_path) {
        const signed = await admin.storage
          .from(STORAGE_BUCKET)
          .createSignedUrl(row.storage_path, 60 * 30);
        if (!signed.error && signed.data?.signedUrl) {
          previewUrl = signed.data.signedUrl;
        }
      }
      return {
        id: row.id,
        clientId: row.client_id,
        title: row.title,
        filename: row.filename,
        mimeType: row.mime_type,
        fileSizeBytes: row.file_size_bytes,
        storagePath: row.storage_path,
        previewUrl,
        ownerNote: row.owner_note,
        layoutArchetype: parseArchetype(row.layout_archetype),
        styleProfile: parseStyleProfile(row.style_profile_json, row.owner_note),
        active: row.active,
        createdAt: row.created_at,
      };
    }),
  );

  return { ok: true, references };
}

/**
 * Loads active extracted Visual Style Cards for Step 7 Graphic Design Brief
 * prompt generation. Degrades cleanly to [] if migration is not yet applied.
 */
export async function getActiveVisualReferenceStyles(
  admin: ReturnType<typeof createAdminClient>,
  clientId: string,
): Promise<VisualStyleCardPromptItem[]> {
  const { data, error } = await admin
    .from("visual_references")
    .select("id, title, owner_note, layout_archetype, style_profile_json")
    .eq("client_id", clientId)
    .eq("active", true)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(12)
    .returns<
      Array<{
        id: string;
        title: string;
        owner_note: string | null;
        layout_archetype: string;
        style_profile_json: unknown;
      }>
    >();

  if (error || !data) return [];

  return data.map((row) => ({
    id: row.id,
    title: row.title,
    layoutArchetype: parseArchetype(row.layout_archetype),
    ownerNote: row.owner_note,
    styleProfile: parseStyleProfile(row.style_profile_json, row.owner_note),
  }));
}

export async function createVisualReference(
  clientId: string,
  input: {
    title: string;
    ownerNote: string;
    filename: string;
    bytes: Buffer;
  },
): Promise<VisualReferenceMutationResult<{ id: string; analyzedByVision: boolean }>> {
  const { user } = await getServerUser();
  if (!user) {
    return { ok: false, code: "AUTH_REQUIRED", message: "You must be signed in." };
  }
  if (!uuidSchema.safeParse(clientId).success) {
    return { ok: false, code: "VALIDATION_ERROR", message: "Invalid workspace." };
  }
  if (!(await canManageClientSetup(user.id, clientId))) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "Only Account Admins can upload visual references.",
    };
  }

  const parsedMeta = createVisualReferenceMetaSchema.safeParse({
    title: input.title,
    ownerNote: input.ownerNote,
  });
  if (!parsedMeta.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      message: parsedMeta.error.issues[0]?.message ?? "Check the title and note.",
    };
  }

  if (input.bytes.length === 0 || input.bytes.length > VISUAL_REFERENCE_MAX_BYTES) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      message: "Image must be non-empty and 10 MB or smaller.",
    };
  }

  const detectedMime = detectImageMimeType(input.bytes);
  if (!detectedMime) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      message: "Upload a valid PNG, JPEG, or WebP image.",
    };
  }

  const id = randomUUID();
  const safeFilename = input.filename.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 180) || `reference.${extensionForMime(detectedMime)}`;
  const storagePath = `${clientId}/${id}.${extensionForMime(detectedMime)}`;
  const contentHash = createHash("sha256").update(input.bytes).digest("hex");

  const admin = createAdminClient();
  let storedPath: string | null = null;
  const uploadResult = await admin.storage
    .from(STORAGE_BUCKET)
    .upload(storagePath, input.bytes, {
      contentType: detectedMime,
      upsert: false,
    });
  if (!uploadResult.error) {
    storedPath = storagePath;
  }

  const analysis = await analyzeVisualReferenceImage({
    clientId,
    userId: user.id,
    bytes: input.bytes,
    mimeType: detectedMime,
    title: parsedMeta.data.title,
    ownerNote: parsedMeta.data.ownerNote,
  });

  const supabase = await createClient();
  const { data: inserted, error } = await supabase
    .from("visual_references")
    .insert({
      id,
      client_id: clientId,
      title: parsedMeta.data.title,
      filename: safeFilename,
      mime_type: detectedMime,
      file_size_bytes: input.bytes.length,
      content_hash: contentHash,
      storage_path: storedPath,
      owner_note: parsedMeta.data.ownerNote || null,
      layout_archetype: analysis.layoutArchetype,
      style_profile_json: analysis.styleProfile,
      active: true,
      created_by_user_id: user.id,
    })
    .select("id")
    .maybeSingle<{ id: string }>();

  if (error || !inserted) {
    if (storedPath) {
      await admin.storage.from(STORAGE_BUCKET).remove([storedPath]);
    }
    return {
      ok: false,
      code: isMissingTableError(error) ? "MIGRATION_REQUIRED" : "DATABASE_ERROR",
      message: isMissingTableError(error)
        ? "Apply the Visual Reference Library migration in Supabase before uploading."
        : "Could not save visual reference. Please try again.",
    };
  }

  await writeAuditLog({
    clientId,
    userId: user.id,
    action: "visual_reference_created",
    entityType: "visual_reference",
    entityId: inserted.id,
    metadata: {
      mime_type: detectedMime,
      file_size_bytes: input.bytes.length,
      layout_archetype: analysis.layoutArchetype,
      analyzed_by_vision: analysis.analyzedByVision,
    },
  });

  revalidatePath(`/client/${clientId}/settings`);
  return {
    ok: true,
    data: { id: inserted.id, analyzedByVision: analysis.analyzedByVision },
  };
}

export async function updateVisualReferenceState(
  clientId: string,
  referenceId: string,
  action: "toggle" | "archive",
  active?: boolean,
): Promise<VisualReferenceMutationResult> {
  const { user } = await getServerUser();
  if (!user) {
    return { ok: false, code: "AUTH_REQUIRED", message: "You must be signed in." };
  }
  if (!uuidSchema.safeParse(clientId).success || !uuidSchema.safeParse(referenceId).success) {
    return { ok: false, code: "VALIDATION_ERROR", message: "Invalid request." };
  }
  if (!(await canManageClientSetup(user.id, clientId))) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "Only Account Admins can manage visual references.",
    };
  }

  const supabase = await createClient();
  const patch =
    action === "archive"
      ? { deleted_at: new Date().toISOString(), active: false }
      : { active: Boolean(active) };

  const { data: updated, error } = await supabase
    .from("visual_references")
    .update(patch)
    .eq("id", referenceId)
    .eq("client_id", clientId)
    .is("deleted_at", null)
    .select("id, storage_path")
    .maybeSingle<{ id: string; storage_path: string | null }>();

  if (error || !updated) {
    return { ok: false, code: "NOT_FOUND", message: "Visual reference not found." };
  }

  if (action === "archive" && updated.storage_path) {
    const admin = createAdminClient();
    await admin.storage.from(STORAGE_BUCKET).remove([updated.storage_path]);
  }

  await writeAuditLog({
    clientId,
    userId: user.id,
    action: action === "archive" ? "visual_reference_archived" : "visual_reference_updated",
    entityType: "visual_reference",
    entityId: referenceId,
    metadata: { action, active: patch.active },
  });

  revalidatePath(`/client/${clientId}/settings`);
  return { ok: true, data: {} };
}
