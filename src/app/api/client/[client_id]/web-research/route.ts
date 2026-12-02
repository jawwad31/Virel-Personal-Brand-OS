import { z } from "zod";
import {
  apiFailure,
  apiSuccess,
  statusForErrorCode,
} from "@/lib/errors/api-response";
import { enforceRateLimit } from "@/lib/rate-limit/server";
import {
  createResearchPosts,
  reviewWebFinding,
  runNamedResearchPrompts,
  runWebResearch,
  saveFindingToContentBank,
  saveWebResearchSettings,
} from "@/features/research/web-research/service";
import {
  recordOpportunityActions,
  saveResearchPrompt,
  seedGrokbotPromptPresets,
  updateResearchPromptState,
} from "@/features/research/web-research/prompts-service";

export const maxDuration = 300;
export async function POST(
  request: Request,
  { params }: { params: Promise<{ client_id: string }> },
) {
  const { client_id: clientId } = await params;
  const limited = await enforceRateLimit(request, {
    action: "web-research",
    clientId,
    limit: 12,
  });
  if (limited) return limited;
  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > 20_000) throw new Error();
    body = JSON.parse(text);
  } catch {
    return apiFailure(
      "VALIDATION_ERROR",
      "Check the research request and try again.",
    );
  }
  const parsed = z
    .object({
      action: z.enum([
        "save",
        "run",
        "review",
        "create_posts",
        "save_to_content_bank",
        "save_prompt",
        "update_prompt_state",
        "seed_grokbot_presets",
        "run_prompts",
        "opportunity_actions",
      ]),
      input: z.unknown(),
    })
    .strict()
    .safeParse(body);
  if (!parsed.success)
    return apiFailure(
      "VALIDATION_ERROR",
      "Check the research request and try again.",
    );
  const input = parsed.data.input;
  try {
    const result =
      parsed.data.action === "save"
        ? await saveWebResearchSettings(clientId, input)
        : parsed.data.action === "run"
          ? await runWebResearch(clientId, input)
          : parsed.data.action === "review"
            ? await reviewWebFinding(clientId, input)
            : parsed.data.action === "save_to_content_bank"
              ? await saveFindingToContentBank(clientId, input)
              : parsed.data.action === "save_prompt"
                ? await saveResearchPrompt(clientId, input)
                : parsed.data.action === "update_prompt_state"
                  ? await updateResearchPromptState(clientId, input)
                  : parsed.data.action === "seed_grokbot_presets"
                    ? await seedGrokbotPromptPresets(clientId)
                    : parsed.data.action === "run_prompts"
                      ? await runNamedResearchPrompts(clientId, input)
                      : parsed.data.action === "opportunity_actions"
                        ? await recordOpportunityActions(clientId, input)
                        : await createResearchPosts(clientId, input);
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
      "Could not complete this research action. Please try again.",
      500,
    );
  }
}
