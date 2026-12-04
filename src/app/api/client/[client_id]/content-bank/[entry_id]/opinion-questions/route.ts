import { z } from "zod";

import {
  canAccessClient,
  canContributeResearch,
  canManageFounderExperiences,
} from "@/lib/access/client-access";
import { apiFailure, apiSuccess } from "@/lib/errors/api-response";
import {
  getOpenRouterConfig,
  requestStructuredCompletion,
} from "@/lib/openrouter/client";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServerUser } from "@/lib/supabase/session";

const uuidSchema = z.string().uuid();

const questionsResponseSchema = z.object({
  questions: z.array(z.string().trim().min(5).max(260)).min(2).max(4),
});

const QUESTIONS_JSON_SCHEMA = {
  type: "object",
  properties: {
    questions: {
      type: "array",
      items: { type: "string" },
      minItems: 3,
      maxItems: 3,
    },
  },
  required: ["questions"],
  additionalProperties: false,
} as const;

function fallbackQuestions(title: string): string[] {
  return [
    `What have you actually seen happen in real accounts or workflows related to "${title.slice(0, 90)}"?`,
    "What is the one thing most marketers or agencies will get wrong about this?",
    "If an operator reads this today, what is the first concrete check or change you would recommend?",
  ];
}

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ client_id: string; entry_id: string }> },
) {
  const { client_id: rawClientId, entry_id: rawEntryId } = await params;
  const clientId = uuidSchema.safeParse(rawClientId);
  const entryId = uuidSchema.safeParse(rawEntryId);
  if (!clientId.success || !entryId.success) {
    return apiFailure("VALIDATION_ERROR", "Invalid workspace or entry ID.", 400);
  }

  const { user } = await getServerUser();
  if (!user) return apiFailure("AUTH_REQUIRED", "You must be signed in.", 401);

  const [hasAccess, canResearch, canExp] = await Promise.all([
    canAccessClient(user.id, clientId.data),
    canContributeResearch(user.id, clientId.data),
    canManageFounderExperiences(user.id, clientId.data),
  ]);
  if (!hasAccess || (!canResearch && !canExp)) {
    return apiFailure("FORBIDDEN", "You lack permission to update this entry.", 403);
  }

  const admin = createAdminClient();
  const [{ data: entry }, { data: client }] = await Promise.all([
    admin
      .from("founder_experiences")
      .select("id, title, takeaway, raw_notes, what_happened, why_it_matters")
      .eq("id", entryId.data)
      .eq("client_id", clientId.data)
      .is("deleted_at", null)
      .maybeSingle<{
        id: string;
        title: string;
        takeaway: string | null;
        raw_notes: string | null;
        what_happened: string | null;
        why_it_matters: string | null;
      }>(),
    admin
      .from("clients")
      .select("founder_name, personal_positioning, content_pillars")
      .eq("id", clientId.data)
      .is("deleted_at", null)
      .maybeSingle<{
        founder_name: string | null;
        personal_positioning: string | null;
        content_pillars: unknown;
      }>(),
  ]);

  if (!entry) {
    return apiFailure("NOT_FOUND", "Content Bank entry not found.", 404);
  }

  const config =
    getOpenRouterConfig("LLM_REVIEW_MODEL") ??
    getOpenRouterConfig("LLM_PLANNING_MODEL");

  if (!config) {
    return apiSuccess({
      questions: fallbackQuestions(entry.title),
      generatedBy: "fallback",
    });
  }

  const result = await requestStructuredCompletion(
    config,
    [
      {
        role: "system",
        content: [
          "You are a sharp LinkedIn editorial interviewer helping a founder add their authentic practitioner opinion to an AI Research item.",
          "Generate exactly 3 concise, concrete questions (1 sentence each, max 25 words) tailored specifically to this research item.",
          "Question 1 should draw out real-world experience or what they have seen happen in practice.",
          "Question 2 should draw out their sharpest contrarian or differentiated take (what others miss).",
          "Question 3 should draw out one practical operator action or rule of thumb.",
          "Return strict JSON only.",
        ].join("\n"),
      },
      {
        role: "user",
        content: JSON.stringify({
          founder_positioning: client?.personal_positioning ?? null,
          content_pillars: client?.content_pillars ?? [],
          research_item: {
            title: entry.title,
            takeaway: entry.takeaway,
            why_it_matters: entry.why_it_matters,
            summary: (entry.raw_notes ?? entry.what_happened ?? "").slice(0, 2500),
          },
        }),
      },
    ],
    questionsResponseSchema,
    QUESTIONS_JSON_SCHEMA,
    "ai-research-opinion-questions-v1",
    { timeoutMs: 25_000, maxTokens: 600, temperature: 0.35 },
    clientId.data,
    user.id,
    "ai_research_opinion_questions",
  );

  if (!result.ok || result.data.questions.length === 0) {
    return apiSuccess({
      questions: fallbackQuestions(entry.title),
      generatedBy: "fallback",
    });
  }

  return apiSuccess({
    questions: result.data.questions.slice(0, 3),
    generatedBy: "ai",
  });
}
