import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerUser } from "@/lib/supabase/session";
import { enforceRateLimit } from "@/lib/rate-limit/server";
import { monthPlanRouteRequestSchema } from "@/features/calendar/month-planner-schemas";
import {
  approveMonthPlan,
  previewMonthPlan,
} from "@/features/calendar/month-planner-service";

export const maxDuration = 120;

const paramsSchema = z.object({
  client_id: z.string().uuid(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ client_id: string }> },
) {
  const { user } = await getServerUser();
  if (!user) {
    return NextResponse.json(
      { ok: false, code: "AUTH_REQUIRED", message: "You must be signed in to continue." },
      { status: 401 },
    );
  }

  const params = paramsSchema.safeParse(await context.params);
  if (!params.success) {
    return NextResponse.json(
      { ok: false, code: "VALIDATION_ERROR", message: "Invalid workspace ID." },
      { status: 400 },
    );
  }

  const rateLimited = await enforceRateLimit(request, {
    action: "calendar_month_plan",
    clientId: params.data.client_id,
    limit: 10,
  });
  if (rateLimited) return rateLimited;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, code: "VALIDATION_ERROR", message: "Invalid JSON body." },
      { status: 400 },
    );
  }

  const parsed = monthPlanRouteRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        code: "VALIDATION_ERROR",
        message: parsed.error.issues[0]?.message ?? "Invalid request payload.",
      },
      { status: 400 },
    );
  }

  const result =
    parsed.data.action === "preview"
      ? await previewMonthPlan(params.data.client_id, parsed.data)
      : await approveMonthPlan(params.data.client_id, parsed.data);

  if (!result.ok) {
    const status =
      result.code === "AUTH_REQUIRED"
        ? 401
        : result.code === "FORBIDDEN"
          ? 403
          : result.code === "VALIDATION_ERROR" ||
              result.code === "DATE_OUT_OF_RANGE" ||
              result.code === "NO_AVAILABLE_DATES" ||
              result.code === "PREVIEW_MISMATCH" ||
              result.code === "PREVIEW_EXPIRED"
            ? 400
            : 500;
    return NextResponse.json(result, { status });
  }

  return NextResponse.json(result);
}
