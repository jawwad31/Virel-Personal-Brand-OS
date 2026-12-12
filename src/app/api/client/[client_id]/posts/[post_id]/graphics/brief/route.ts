import { regeneratePostGraphicBrief } from "@/features/posts/review/graphic-generation-service";
import { VISUAL_FORMATS, type VisualFormat } from "@/lib/ai/playbooks/contracts";
import {
  apiFailure,
  apiSuccess,
  statusForErrorCode,
} from "@/lib/errors/api-response";
import {
  enforceRateLimit,
  RATE_LIMIT_WINDOW_MS,
} from "@/lib/rate-limit/server";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ client_id: string; post_id: string }> },
) {
  const { client_id: clientId, post_id: postId } = await params;
  const rateLimited = await enforceRateLimit(request, {
    action: "switch-graphic-format",
    clientId,
    limit: 10,
    windowMs: RATE_LIMIT_WINDOW_MS,
  });
  if (rateLimited) return rateLimited;

  const body = (await request.json().catch(() => null)) as {
    targetFormat?: unknown;
  } | null;

  const targetFormat =
    typeof body?.targetFormat === "string" &&
    (VISUAL_FORMATS as readonly string[]).includes(body.targetFormat)
      ? (body.targetFormat as VisualFormat)
      : null;

  if (!targetFormat) {
    return apiFailure(
      "VALIDATION_ERROR",
      "Choose single_image, carousel, or gif.",
      400,
    );
  }

  const result = await regeneratePostGraphicBrief(clientId, postId, targetFormat);
  if (!result.ok) {
    return apiFailure(result.code, result.message, statusForErrorCode(result.code));
  }

  return apiSuccess(result.data);
}
