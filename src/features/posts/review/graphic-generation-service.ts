import "server-only";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getCurrentUserAccessForClient } from "@/lib/access/client-access";
import { canRoleDraftPosts, canRoleReviewPosts } from "@/lib/access/roles";
import {
  generatedGraphicRecordSchema,
  graphicDesignBriefSchema,
  type GeneratedGraphicRecord,
  type GraphicDesignBrief,
  type VisualFormat,
} from "@/lib/ai/playbooks/contracts";
import { writeAuditLog } from "@/lib/audit/log";
import { getLlmConfig, getLlmModel } from "@/lib/llm/config";
import { writeLlmLog } from "@/lib/llm/log";
import { getOpenRouterConfig, requestStructuredCompletion } from "@/lib/openrouter/client";
import { getActiveVisualReferenceStyles } from "@/features/visual-references/service";
import { visualDesignSystemSchema } from "@/features/setup/schemas";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServerUser } from "@/lib/supabase/session";

const OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";
const OPENROUTER_IMAGES_URL = "https://openrouter.ai/api/v1/images/generations";
const STORAGE_BUCKET = "post-graphics";
const IMAGE_TIMEOUT_MS = 110_000;
const uuidSchema = z.string().uuid();

export type GeneratedGraphicWithUrl = GeneratedGraphicRecord & {
  imageUrl: string | null;
};

export function getDefaultImageModel(): string {
  const configured = getLlmModel("image");
  return configured !== "unconfigured" ? configured : "openai/gpt-image-2.6-flare";
}

function prefersImagesEndpoint(model: string): boolean {
  const lower = model.toLowerCase();
  return (
    lower.includes("gpt-image") ||
    lower.includes("flux") ||
    lower.includes("imagen") ||
    lower.includes("dall-e") ||
    lower.includes("ideogram") ||
    lower.includes("recraft") ||
    lower.includes("seedream") ||
    lower.includes("stable-diffusion")
  );
}

function extensionForMime(mimeType: string): string {
  if (mimeType.includes("jpeg") || mimeType.includes("jpg")) return "jpg";
  if (mimeType.includes("webp")) return "webp";
  if (mimeType.includes("gif")) return "gif";
  return "png";
}

function parseDataUrl(url: string): { mimeType: string; bytes: Buffer } | null {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/.exec(url.trim());
  if (!match) return null;
  const mimeType = match[1]!.toLowerCase();
  const base64 = match[2]!.replace(/\s+/g, "");
  return { mimeType, bytes: Buffer.from(base64, "base64") };
}

async function extractImageFromOpenRouterResponse(
  body: Record<string, unknown>,
): Promise<{ mimeType: string; bytes: Buffer } | null> {
  const candidateUrls: string[] = [];

  // Format 0: OpenRouter /api/v1/images/generations (`data: [{ b64_json?, url? }]`)
  if (Array.isArray(body.data)) {
    for (const item of body.data) {
      if (item && typeof item === "object") {
        const rec = item as Record<string, unknown>;
        if (typeof rec.b64_json === "string" && rec.b64_json.trim()) {
          candidateUrls.push(`data:image/png;base64,${rec.b64_json.trim()}`);
        } else if (typeof rec.url === "string" && rec.url.trim()) {
          candidateUrls.push(rec.url.trim());
        }
      }
    }
  }

  const choices = Array.isArray(body.choices) ? body.choices : [];
  const first = choices[0] as Record<string, unknown> | undefined;
  const message = first?.message as Record<string, unknown> | undefined;

  if (message) {
    // Format 1: OpenRouter standard `message.images: [{ type: "image_url", image_url: { url } }]`
    if (Array.isArray(message.images)) {
      for (const img of message.images) {
        if (img && typeof img === "object") {
          const rec = img as Record<string, unknown>;
          const imageUrlObj = rec.image_url as Record<string, unknown> | undefined;
          if (typeof imageUrlObj?.url === "string") candidateUrls.push(imageUrlObj.url);
          else if (typeof rec.url === "string") candidateUrls.push(rec.url);
          else if (typeof rec.b64_json === "string") {
            candidateUrls.push(`data:image/png;base64,${rec.b64_json}`);
          }
        }
      }
    }

    // Format 2: Multipart `message.content` array containing `{ type: "image_url", image_url: { url } }`
    if (Array.isArray(message.content)) {
      for (const part of message.content) {
        if (part && typeof part === "object") {
          const rec = part as Record<string, unknown>;
          const imageUrlObj = rec.image_url as Record<string, unknown> | undefined;
          if (typeof imageUrlObj?.url === "string") candidateUrls.push(imageUrlObj.url);
          else if (typeof rec.url === "string" && rec.type === "image") candidateUrls.push(rec.url);
        }
      }
    }

    // Format 3: String `message.content` containing an inline data URL or markdown image URL
    if (typeof message.content === "string") {
      const dataMatch = /data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+/.exec(message.content);
      if (dataMatch) candidateUrls.push(dataMatch[0]);
      else {
        const mdMatch = /!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/.exec(message.content);
        if (mdMatch?.[1]) candidateUrls.push(mdMatch[1]);
      }
    }
  }

  for (const url of candidateUrls) {
    const parsedData = parseDataUrl(url);
    if (parsedData && parsedData.bytes.length > 0) return parsedData;
    if (url.startsWith("https://")) {
      const remote = await fetch(url);
      if (remote.ok) {
        const contentType = remote.headers.get("content-type") || "image/png";
        const buf = Buffer.from(await remote.arrayBuffer());
        if (buf.length > 0) {
          return {
            mimeType: contentType.split(";")[0]!.trim() || "image/png",
            bytes: buf,
          };
        }
      }
    }
  }

  return null;
}

function appendVisualDirection(prompt: string, brief: GraphicDesignBrief): string {
  return [
    prompt.trim(),
    "",
    "Visual direction breakdown:",
    `- Scene: ${brief.scene}`,
    `- Background: ${brief.background}`,
    `- Typography: ${brief.typography}`,
    `- Palette: ${brief.palette}`,
    `- Elements: ${brief.elements.join("; ")}`,
    `- Dimensions: ${brief.dimensions}`,
  ].join("\n");
}

export async function signGeneratedGraphics(
  records: GeneratedGraphicRecord[],
): Promise<GeneratedGraphicWithUrl[]> {
  if (records.length === 0) return [];
  const admin = createAdminClient();
  return Promise.all(
    records.map(async (record) => {
      const { data } = await admin.storage
        .from(STORAGE_BUCKET)
        .createSignedUrl(record.storagePath, 3600);
      return {
        ...record,
        imageUrl: data?.signedUrl ?? null,
      };
    }),
  );
}

export async function generatePostGraphic(
  clientId: string,
  postId: string,
  input: {
    prompt: string;
    model?: string | null;
    includeVisualDirection?: boolean;
    slideNumber?: number | null;
    visualFormat?: VisualFormat | null;
  },
): Promise<
  | { ok: true; data: { graphic: GeneratedGraphicWithUrl } }
  | {
      ok: false;
      code:
        | "AUTH_REQUIRED"
        | "FORBIDDEN"
        | "NOT_FOUND"
        | "VALIDATION_ERROR"
        | "NOT_CONFIGURED"
        | "INTERNAL_ERROR";
      message: string;
    }
> {
  const { user } = await getServerUser();
  if (!user) return { ok: false, code: "AUTH_REQUIRED", message: "You must be signed in." };
  if (!uuidSchema.safeParse(clientId).success || !uuidSchema.safeParse(postId).success) {
    return { ok: false, code: "VALIDATION_ERROR", message: "Invalid request." };
  }
  const access = await getCurrentUserAccessForClient(user.id, clientId);
  if (
    !access ||
    (!canRoleDraftPosts(access.role, access.permissions) &&
      !canRoleReviewPosts(access.role, access.permissions))
  ) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "You do not have permission to generate graphics for this workspace.",
    };
  }

  const trimmedPrompt = input.prompt.trim();
  if (trimmedPrompt.length < 10 || trimmedPrompt.length > 5000) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      message: "Prompt must be between 10 and 5,000 characters.",
    };
  }

  const imageConfig = getLlmConfig("image");
  const apiKey = imageConfig?.apiKey || process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      code: "NOT_CONFIGURED",
      message: "OpenRouter API key is not configured for image generation.",
    };
  }

  const requestedModel = input.model?.trim();
  const model =
    requestedModel && /^[a-zA-Z0-9._/-]{3,120}$/.test(requestedModel)
      ? requestedModel
      : imageConfig?.model || getDefaultImageModel();

  const admin = createAdminClient();
  const { data: post } = await admin
    .from("posts")
    .select("id, qa_result")
    .eq("id", postId)
    .eq("client_id", clientId)
    .is("deleted_at", null)
    .maybeSingle<{ id: string; qa_result: unknown }>();

  if (!post) {
    return { ok: false, code: "NOT_FOUND", message: "Post not found." };
  }

  const qaObj =
    post.qa_result && typeof post.qa_result === "object"
      ? (post.qa_result as Record<string, unknown>)
      : {};
  const briefParsed = graphicDesignBriefSchema.safeParse(qaObj.graphicDesignBrief);
  const finalPrompt =
    input.includeVisualDirection && briefParsed.success
      ? appendVisualDirection(trimmedPrompt, briefParsed.data)
      : trimmedPrompt;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), IMAGE_TIMEOUT_MS);

  try {
    const headers = {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    };

    const callImagesEndpoint = () =>
      fetch(OPENROUTER_IMAGES_URL, {
        method: "POST",
        signal: controller.signal,
        headers,
        body: JSON.stringify({
          model,
          prompt: finalPrompt,
        }),
      });

    const callChatEndpoint = () =>
      fetch(OPENROUTER_CHAT_URL, {
        method: "POST",
        signal: controller.signal,
        headers,
        body: JSON.stringify({
          model,
          modalities: ["image", "text"],
          messages: [{ role: "user", content: finalPrompt }],
        }),
      });

    const useImagesFirst = prefersImagesEndpoint(model);
    let response = await (useImagesFirst ? callImagesEndpoint() : callChatEndpoint());

    if (!response.ok && response.status === 404) {
      const errPreview = await response.clone().text().catch(() => "");
      if (!useImagesFirst && /\/api\/v1\/images|image generation model/i.test(errPreview)) {
        response = await callImagesEndpoint();
      } else if (useImagesFirst && /chat\/completions/i.test(errPreview)) {
        response = await callChatEndpoint();
      }
    }

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      let providerMessage = "";
      try {
        const parsedErr = JSON.parse(errorText) as { error?: { message?: string } };
        if (typeof parsedErr?.error?.message === "string") {
          providerMessage = parsedErr.error.message.trim();
        }
      } catch {
        // Non-JSON error body
      }
      console.error("[generatePostGraphic] OpenRouter error", {
        status: response.status,
        model,
        body: errorText.slice(0, 400),
      });
      await writeLlmLog({
        clientId,
        userId: user.id,
        provider: "openrouter",
        model,
        feature: "post_graphic_generation",
        status: "error",
        errorType: `http_${response.status}`,
      });
      return {
        ok: false,
        code: "INTERNAL_ERROR",
        message: providerMessage
          ? `Image generation failed (${model}, HTTP ${response.status}): ${providerMessage}`
          : `Image generation failed (${model}, HTTP ${response.status}). Check the model ID or OpenRouter credits.`,
      };
    }

    const body = (await response.json()) as Record<string, unknown>;
    const extracted = await extractImageFromOpenRouterResponse(body);

    if (!extracted) {
      console.error("[generatePostGraphic] No image returned in response", {
        model,
        keys: Object.keys(body),
      });
      await writeLlmLog({
        clientId,
        userId: user.id,
        provider: "openrouter",
        model,
        feature: "post_graphic_generation",
        status: "error",
        errorType: "no_image_in_response",
      });
      return {
        ok: false,
        code: "INTERNAL_ERROR",
        message: `Model "${model}" responded without an image. Verify that this OpenRouter model supports image output.`,
      };
    }

    const id = randomUUID();
    const ext = extensionForMime(extracted.mimeType);
    const storagePath = `${clientId}/${postId}/${id}.${ext}`;

    const upload = await admin.storage.from(STORAGE_BUCKET).upload(storagePath, extracted.bytes, {
      contentType: extracted.mimeType,
      upsert: false,
    });

    if (upload.error) {
      console.error("[generatePostGraphic] Storage upload failed", upload.error);
      return {
        ok: false,
        code: "INTERNAL_ERROR",
        message: "Graphic was generated, but saving to storage failed.",
      };
    }

    const existingList = generatedGraphicRecordSchema
      .array()
      .safeParse(qaObj.generatedGraphics);
    const newRecord: GeneratedGraphicRecord = {
      id,
      prompt: trimmedPrompt,
      model,
      storagePath,
      mimeType: extracted.mimeType,
      slideNumber: input.slideNumber ?? null,
      visualFormat: input.visualFormat ?? briefParsed.data?.visualFormat ?? "single_image",
      createdAt: new Date().toISOString(),
    };

    const nextGraphics = [newRecord, ...(existingList.success ? existingList.data : [])].slice(0, 24);
    const nextQaResult = {
      ...qaObj,
      generatedGraphics: nextGraphics,
    };

    const { error: updateError } = await admin
      .from("posts")
      .update({ qa_result: nextQaResult })
      .eq("id", postId)
      .eq("client_id", clientId);

    if (updateError) {
      console.error("[generatePostGraphic] DB update failed", updateError);
      return {
        ok: false,
        code: "INTERNAL_ERROR",
        message: "Graphic was uploaded, but updating the post record failed.",
      };
    }

    await writeLlmLog({
      clientId,
      userId: user.id,
      provider: "openrouter",
      model,
      feature: "post_graphic_generation",
      status: "success",
    });

    await writeAuditLog({
      clientId,
      userId: user.id,
      action: "post_graphic_generated",
      entityType: "post",
      entityId: postId,
      metadata: { graphicId: id, model, slideNumber: input.slideNumber ?? null },
    });

    const { data: signed } = await admin.storage
      .from(STORAGE_BUCKET)
      .createSignedUrl(storagePath, 3600);

    revalidatePath(`/client/${clientId}/posts/${postId}/review`);

    return {
      ok: true,
      data: {
        graphic: {
          ...newRecord,
          imageUrl: signed?.signedUrl ?? null,
        },
      },
    };
  } catch (err) {
    console.error("[generatePostGraphic] unexpected error", err);
    return {
      ok: false,
      code: "INTERNAL_ERROR",
      message: "Image generation timed out or failed unexpectedly. Please try again.",
    };
  } finally {
    clearTimeout(timer);
  }
}

const GRAPHIC_BRIEF_JSON_SCHEMA = {
  type: "object",
  properties: {
    visualFormat: { type: "string", enum: ["single_image", "carousel", "gif"] },
    formatRationale: { type: "string" },
    visualType: { type: "string" },
    dimensions: { type: "string" },
    scene: { type: "string" },
    background: { type: "string" },
    typography: { type: "string" },
    elements: { type: "array", items: { type: "string" } },
    palette: { type: "string" },
    prompt: { type: "string" },
    carouselSlides: {
      type: "array",
      items: {
        type: "object",
        properties: {
          slideNumber: { type: "integer" },
          slideTitle: { type: "string" },
          prompt: { type: "string" },
        },
        required: ["slideNumber", "slideTitle", "prompt"],
        additionalProperties: false,
      },
    },
  },
  required: [
    "visualFormat",
    "formatRationale",
    "visualType",
    "dimensions",
    "scene",
    "background",
    "typography",
    "elements",
    "palette",
    "prompt",
    "carouselSlides",
  ],
  additionalProperties: false,
} as const;

export async function regeneratePostGraphicBrief(
  clientId: string,
  postId: string,
  targetFormat: VisualFormat,
): Promise<
  | { ok: true; data: { brief: GraphicDesignBrief } }
  | {
      ok: false;
      code:
        | "AUTH_REQUIRED"
        | "FORBIDDEN"
        | "NOT_FOUND"
        | "VALIDATION_ERROR"
        | "NOT_CONFIGURED"
        | "INTERNAL_ERROR";
      message: string;
    }
> {
  const { user } = await getServerUser();
  if (!user) return { ok: false, code: "AUTH_REQUIRED", message: "You must be signed in." };
  if (!uuidSchema.safeParse(clientId).success || !uuidSchema.safeParse(postId).success) {
    return { ok: false, code: "VALIDATION_ERROR", message: "Invalid request." };
  }
  const access = await getCurrentUserAccessForClient(user.id, clientId);
  if (
    !access ||
    (!canRoleDraftPosts(access.role, access.permissions) &&
      !canRoleReviewPosts(access.role, access.permissions))
  ) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "You do not have permission to update graphic prompts for this workspace.",
    };
  }

  const config = getOpenRouterConfig("LLM_CONTENT_MODEL");
  if (!config) {
    return {
      ok: false,
      code: "NOT_CONFIGURED",
      message: "Content LLM is not configured.",
    };
  }

  const admin = createAdminClient();
  const [{ data: post }, { data: clientRow }, visualReferences] = await Promise.all([
    admin
      .from("posts")
      .select("id, final_post, qa_result")
      .eq("id", postId)
      .eq("client_id", clientId)
      .is("deleted_at", null)
      .maybeSingle<{ id: string; final_post: string; qa_result: unknown }>(),
    admin
      .from("clients")
      .select("visual_design_system")
      .eq("id", clientId)
      .is("deleted_at", null)
      .maybeSingle<{ visual_design_system?: unknown }>(),
    getActiveVisualReferenceStyles(admin, clientId),
  ]);

  if (!post) {
    return { ok: false, code: "NOT_FOUND", message: "Post not found." };
  }

  const parsedDesign = visualDesignSystemSchema.safeParse(clientRow?.visual_design_system ?? {});
  const designSystem = parsedDesign.success ? parsedDesign.data : null;

  const formatInstruction =
    targetFormat === "carousel"
      ? "TARGET FORMAT: carousel. You MUST set visualFormat='carousel', dimensions='1080 × 1350 px (4:5 portrait) per slide', and populate carouselSlides with 7 to 10 slides (Slide 1 Cover -> Slides 2..N-1 Core Steps/Insights -> Final Slide Recap/CTA). EVERY slide in carouselSlides MUST have a complete, detailed, standalone, ready-to-paste image generation prompt sharing the exact same visual system, background atmosphere, typography, and brand hex codes. Also put Slide 1 Cover's complete prompt in `prompt`."
      : targetFormat === "gif"
        ? "TARGET FORMAT: gif. You MUST set visualFormat='gif', carouselSlides=[], and write one complete, detailed, ready-to-paste looping animated GIF prompt describing the start state, motion transition, end state, and smooth loop."
        : "TARGET FORMAT: single_image. You MUST set visualFormat='single_image', carouselSlides=[], and write one complete, detailed, ready-to-paste single-image prompt.";

  const systemPrompt = [
    "You are a senior LinkedIn creative director producing a ready-to-paste Graphic Design Brief for an already-written LinkedIn post.",
    formatInstruction,
    visualReferences.length > 0
      ? "VISUAL STYLE PRECEDENCE: Take brand color hex codes, font family names, and no-logo/no-watermark rules from `visual_design_system`, BUT let the best-fitting card in `visual_reference_library` override any 'flat white' or 'minimalist' defaults. Replicate its 3D glossy hero objects, atmospheric vertical gradients, frosted-glass floating callout pills, or dimensional stepped columns in the workspace's brand palette."
      : "Apply the workspace's `visual_design_system` (exact brand hex codes, typography, avoid rules).",
    "HARD RULES: Never use generic heading + bullet-list + footer cards. Never stamp 'HYPOTHETICAL' or 'ILLUSTRATIVE' onto any graphic. Never invent unverified client KPI metrics. Return strict JSON only.",
  ].join("\n\n");

  const completion = await requestStructuredCompletion(
    config,
    [
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: JSON.stringify({
          target_format: targetFormat,
          linkedin_post: post.final_post,
          ...(designSystem ? { visual_design_system: designSystem } : {}),
          ...(visualReferences.length > 0
            ? { visual_reference_library: visualReferences }
            : {}),
        }),
      },
    ],
    graphicDesignBriefSchema,
    GRAPHIC_BRIEF_JSON_SCHEMA,
    "graphic-brief-switch-v1",
    { timeoutMs: 90_000, maxTokens: 6_500, temperature: 0.35 },
    clientId,
    user.id,
    "post_graphic_brief_switch",
  );

  if (!completion.ok) {
    console.error("[regeneratePostGraphicBrief] LLM error", {
      errorType: completion.errorType,
      targetFormat,
    });
    return {
      ok: false,
      code: "INTERNAL_ERROR",
      message: "Could not regenerate the graphic prompt right now. Please try again.",
    };
  }

  const nextBrief: GraphicDesignBrief = {
    ...completion.data,
    visualFormat: targetFormat,
    carouselSlides:
      targetFormat === "carousel" ? completion.data.carouselSlides ?? [] : [],
  };

  const qaObj =
    post.qa_result && typeof post.qa_result === "object" && !Array.isArray(post.qa_result)
      ? (post.qa_result as Record<string, unknown>)
      : {};

  const { error: updateError } = await admin
    .from("posts")
    .update({
      qa_result: {
        ...qaObj,
        graphicDesignBrief: nextBrief,
      },
    })
    .eq("id", postId)
    .eq("client_id", clientId);

  if (updateError) {
    console.error("[regeneratePostGraphicBrief] DB update failed", updateError);
    return {
      ok: false,
      code: "INTERNAL_ERROR",
      message: "Generated the new prompt, but could not save it to the post.",
    };
  }

  await writeAuditLog({
    clientId,
    userId: user.id,
    action: "post_graphic_format_switched",
    entityType: "post",
    entityId: postId,
    metadata: { targetFormat, slideCount: nextBrief.carouselSlides?.length ?? 0 },
  });

  revalidatePath(`/client/${clientId}/posts/${postId}/review`);

  return { ok: true, data: { brief: nextBrief } };
}
