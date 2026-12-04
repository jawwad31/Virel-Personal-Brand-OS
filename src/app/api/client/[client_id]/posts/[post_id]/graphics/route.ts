import { generatePostGraphic } from "@/features/posts/review/graphic-generation-service";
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
    action: "generate-post-graphic",
    clientId,
    limit: 10,
    windowMs: RATE_LIMIT_WINDOW_MS,
  });
  if (rateLimited) return rateLimited;

  const body = (await request.json().catch(() => null)) as {
    prompt?: unknown;
    model?: unknown;
    includeVisualDirection?: unknown;
    slideNumber?: unknown;
    visualFormat?: unknown;
  } | null;

  const prompt = typeof body?.prompt === "string" ? body.prompt : "";
  const model = typeof body?.model === "string" ? body.model : null;
  const includeVisualDirection = body?.includeVisualDirection === true;
  const slideNumber =
    typeof body?.slideNumber === "number" &&
    Number.isInteger(body.slideNumber) &&
    body.slideNumber >= 1 &&
    body.slideNumber <= 12
      ? body.slideNumber
      : null;
  const visualFormat =
    typeof body?.visualFormat === "string" &&
    (VISUAL_FORMATS as readonly string[]).includes(body.visualFormat)
      ? (body.visualFormat as VisualFormat)
      : null;

  const result = await generatePostGraphic(clientId, postId, {
    prompt,
    model,
    includeVisualDirection,
    slideNumber,
    visualFormat,
  });

  if (!result.ok) {
    return apiFailure(result.code, result.message, statusForErrorCode(result.code));
  }

  return apiSuccess(result.data);
}
