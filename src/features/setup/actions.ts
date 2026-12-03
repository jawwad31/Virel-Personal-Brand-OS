"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { canManageClientSetup } from "@/lib/access/client-access";
import { writeAuditLog } from "@/lib/audit/log";
import { createClient } from "@/lib/supabase/server";
import { getServerUser } from "@/lib/supabase/session";

import {
  businessContextFormSchema,
  CLIENT_CONTEXT_COLUMNS,
  toClientContextUpdate,
} from "./schemas";

export type SaveBusinessContextState = {
  error: string | null;
  success: string | null;
};

const SAVE_ERROR_COPY =
  "Could not save context profile. Check the fields and try again.";
const SETUP_FORBIDDEN_COPY =
  "You do not have permission to edit Settings for this Client Workspace.";

const uuidSchema = z.string().uuid();

type ContextColumnValues = Record<string, unknown>;

export async function saveBusinessContextAction(
  clientId: string,
  _prevState: SaveBusinessContextState,
  formData: FormData,
): Promise<SaveBusinessContextState> {
  const clientIdResult = uuidSchema.safeParse(clientId);
  if (!clientIdResult.success) {
    return { error: SAVE_ERROR_COPY, success: null };
  }

  const { user } = await getServerUser();
  if (!user) {
    return { error: SAVE_ERROR_COPY, success: null };
  }

  const parsed = businessContextFormSchema.safeParse({
    // Personal Brand
    founderName: formData.get("founderName") ?? "",
    roleAndWork: formData.get("roleAndWork") ?? "",
    personalPositioning: formData.get("personalPositioning") ?? "",
    personalReaders: formData.get("personalReaders") ?? "",
    contentPillars: formData.get("contentPillars") ?? "",
    principles: formData.get("principles") ?? "",
    businessMentions: formData.get("businessMentions") ?? "",

    // Company
    name: formData.get("name"),
    industry: formData.get("industry") ?? "",
    businessDescription: formData.get("businessDescription") ?? "",
    businessPositioning: formData.get("businessPositioning") ?? "",
    businessMessaging: formData.get("businessMessaging") ?? "",

    // Your Ideal Client
    icpJobTitle: formData.get("icpJobTitle") ?? "",
    icpDepartment: formData.get("icpDepartment") ?? "",
    icpIndustry: formData.get("icpIndustry") ?? "",
    icpGeographicMarket: formData.get("icpGeographicMarket") ?? "",
    icpSeniorityLevel: formData.get("icpSeniorityLevel") ?? "",
    icpCompanySize: formData.get("icpCompanySize") ?? "",
    icpMindset: formData.get("icpMindset") ?? "",
    icpPainPointsJson: formData.get("icpPainPointsJson") ?? "[]",

    // Your Offer
    offerWhatClientGets: formData.get("offerWhatClientGets") ?? "",
    offerHowDelivered: formData.get("offerHowDelivered") ?? "",
    offerWhatsIncluded: formData.get("offerWhatsIncluded") ?? "",
    offerGuarantees: formData.get("offerGuarantees") ?? "",
    offerPricingStructure: formData.get("offerPricingStructure") ?? "",
    offerProprietaryProcess: formData.get("offerProprietaryProcess") ?? "",

    // Visual & Design System
    designPrimaryColor: formData.get("designPrimaryColor") ?? "",
    designSecondaryColor: formData.get("designSecondaryColor") ?? "",
    designAccentColor: formData.get("designAccentColor") ?? "",
    designNeutralBackground: formData.get("designNeutralBackground") ?? "",
    designTypography: formData.get("designTypography") ?? "",
    designVisualAesthetic: formData.get("designVisualAesthetic") ?? "",
    designAvoidVisuals: formData.get("designAvoidVisuals") ?? "",
  });

  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const field = firstIssue?.path?.join(".");
    const detail = firstIssue?.message
      ? `${field ? `${field}: ` : ""}${firstIssue.message}`
      : SAVE_ERROR_COPY;
    return { error: `Could not save: ${detail}`, success: null };
  }

  const canManage = await canManageClientSetup(user.id, clientIdResult.data);
  if (!canManage) {
    return { error: SETUP_FORBIDDEN_COPY, success: null };
  }

  const supabase = await createClient();
  const columns = CLIENT_CONTEXT_COLUMNS.join(", ");

  const { data: before, error: fetchError } = await supabase
    .from("clients")
    .select(columns)
    .eq("id", clientIdResult.data)
    .is("deleted_at", null)
    .maybeSingle<ContextColumnValues>();

  if (fetchError || !before) {
    return { error: SAVE_ERROR_COPY, success: null };
  }

  const currentRevision =
    typeof before.profile_revision === "number" ? before.profile_revision : 1;
  const update = toClientContextUpdate(parsed.data, currentRevision);

  let updateRes = await supabase
    .from("clients")
    .update(update)
    .eq("id", clientIdResult.data)
    .is("deleted_at", null)
    .select(columns)
    .maybeSingle<ContextColumnValues>();

  // Graceful fallback if 20261203050000_structured_profile_context.sql has not been applied yet
  if (
    updateRes.error &&
    (updateRes.error.code === "42703" || /column/i.test(updateRes.error.message))
  ) {
    const {
      business_messaging: _m,
      structured_icp: _icp,
      structured_offer: _offer,
      ...withoutStructured
    } = update;
    void _m;
    void _icp;
    void _offer;

    updateRes = await supabase
      .from("clients")
      .update(withoutStructured)
      .eq("id", clientIdResult.data)
      .is("deleted_at", null)
      .select(columns)
      .maybeSingle<ContextColumnValues>();

    if (
      updateRes.error &&
      (updateRes.error.code === "42703" || /column/i.test(updateRes.error.message))
    ) {
      const { visual_design_system: _v, ...baseUpdate } = withoutStructured;
      void _v;
      updateRes = await supabase
        .from("clients")
        .update(baseUpdate)
        .eq("id", clientIdResult.data)
        .is("deleted_at", null)
        .select(columns)
        .maybeSingle<ContextColumnValues>();
    }
  }

  const { data: after, error: updateError } = updateRes;

  if (updateError || !after) {
    return { error: SAVE_ERROR_COPY, success: null };
  }

  const changedFields = CLIENT_CONTEXT_COLUMNS.filter(
    (column) => JSON.stringify(before[column]) !== JSON.stringify(after[column]),
  );

  if (changedFields.length > 0) {
    await writeAuditLog({
      clientId: clientIdResult.data,
      userId: user.id,
      action: "client_settings_updated",
      entityType: "client",
      entityId: clientIdResult.data,
      metadata: {
        changed_fields: changedFields,
        changed_count: changedFields.length,
        profile_revision: update.profile_revision,
      },
    });
  }

  revalidatePath(`/client/${clientIdResult.data}/settings`);

  return { error: null, success: "Business & profile setup saved successfully." };
}
