import {
  apiFailure,
  apiSuccess,
  statusForErrorCode,
} from "@/lib/errors/api-response";
import { enforceRateLimit } from "@/lib/rate-limit/server";
import {
  toggleVisualReferenceSchema,
  VISUAL_REFERENCE_MAX_BYTES,
} from "@/features/visual-references/schemas";
import {
  createVisualReference,
  listVisualReferences,
  updateVisualReferenceState,
} from "@/features/visual-references/service";

export const maxDuration = 120;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ client_id: string }> },
) {
  const { client_id: clientId } = await params;
  const result = await listVisualReferences(clientId);
  if (!result.ok) {
    return apiFailure(
      result.code,
      result.message,
      statusForErrorCode(result.code),
    );
  }
  return apiSuccess({
    references: result.references,
    tableUnavailable: Boolean(result.tableUnavailable),
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ client_id: string }> },
) {
  const { client_id: clientId } = await params;
  const limited = await enforceRateLimit(request, {
    action: "visual-references",
    clientId,
    limit: 20,
  });
  if (limited) return limited;

  const contentType = request.headers.get("content-type") ?? "";

  try {
    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      const title = String(formData.get("title") ?? "");
      const ownerNote = String(formData.get("ownerNote") ?? "");

      if (!(file instanceof File)) {
        return apiFailure("VALIDATION_ERROR", "Select a PNG, JPEG, or WebP image.");
      }
      if (file.size === 0 || file.size > VISUAL_REFERENCE_MAX_BYTES) {
        return apiFailure(
          "VALIDATION_ERROR",
          "Image must be non-empty and 10 MB or smaller.",
        );
      }

      const bytes = Buffer.from(await file.arrayBuffer());
      const result = await createVisualReference(clientId, {
        title,
        ownerNote,
        filename: file.name || "reference.png",
        bytes,
      });

      return result.ok
        ? apiSuccess(result.data, 201)
        : apiFailure(
            result.code,
            result.message,
            statusForErrorCode(result.code),
          );
    }

    const rawText = await request.text();
    if (rawText.length > 10_000) {
      return apiFailure("VALIDATION_ERROR", "Request payload is too large.");
    }
    const parsed = toggleVisualReferenceSchema.safeParse(JSON.parse(rawText));
    if (!parsed.success) {
      return apiFailure("VALIDATION_ERROR", "Invalid visual reference update.");
    }

    const result = await updateVisualReferenceState(
      clientId,
      parsed.data.referenceId,
      parsed.data.action,
      parsed.data.active,
    );

    return result.ok
      ? apiSuccess(result.data)
      : apiFailure(
          result.code,
          result.message,
          statusForErrorCode(result.code),
        );
  } catch {
    return apiFailure(
      "UNKNOWN_ERROR",
      "Could not process this visual reference request.",
      500,
    );
  }
}
