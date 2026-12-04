import {
  addPostToCalendarSlot,
  getPostCalendarRecommendations,
} from "@/features/posts/review/calendar-slot-service";
import {
  apiFailure,
  apiSuccess,
  statusForErrorCode,
} from "@/lib/errors/api-response";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ client_id: string; post_id: string }> },
) {
  const { client_id: clientId, post_id: postId } = await params;
  const result = await getPostCalendarRecommendations(clientId, postId);
  if (!result.ok) {
    return apiFailure(result.code, result.message, statusForErrorCode(result.code));
  }
  return apiSuccess(result.data);
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ client_id: string; post_id: string }> },
) {
  const { client_id: clientId, post_id: postId } = await params;
  const body = (await request.json().catch(() => null)) as {
    slotId?: unknown;
    scheduledDate?: unknown;
  } | null;

  const slotId = typeof body?.slotId === "string" && body.slotId.trim() ? body.slotId.trim() : null;
  const scheduledDate =
    typeof body?.scheduledDate === "string" && body.scheduledDate.trim()
      ? body.scheduledDate.trim()
      : null;

  const result = await addPostToCalendarSlot(clientId, postId, {
    slotId,
    scheduledDate,
  });
  if (!result.ok) {
    return apiFailure(result.code, result.message, statusForErrorCode(result.code));
  }
  return apiSuccess(result.data);
}
