import { redraftPostFromReview } from "@/features/posts/generate/service";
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
    action: "redraft-post",
    clientId,
    limit: 5,
    windowMs: RATE_LIMIT_WINDOW_MS,
  });
  if (rateLimited) return rateLimited;

  let editNote: string | undefined;
  try {
    const body = (await request.json().catch(() => null)) as { editNote?: unknown } | null;
    if (body && typeof body.editNote === "string" && body.editNote.trim()) {
      editNote = body.editNote.trim();
    }
  } catch {
    // Empty body is valid when redrafting from an existing saved edit_note.
  }

  const result = await redraftPostFromReview(clientId, postId, editNote);
  if (!result.ok) {
    return apiFailure(
      result.code,
      result.message,
      statusForErrorCode(result.code),
    );
  }

  return apiSuccess(result.data);
}
