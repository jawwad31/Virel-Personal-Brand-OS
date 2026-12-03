import { describe, expect, it } from "vitest";

import {
  detectImageMimeType,
  fallbackStyleProfile,
  type VisualStyleCardPromptItem,
} from "@/features/visual-references/schemas";
import { buildContentPrompt } from "@/features/posts/agents/content-agent";

import { planFixture, sourceFixture } from "./fixtures/generation-inputs";

describe("Visual Reference Library schemas & prompt injection", () => {
  it("detects PNG, JPEG, and WebP magic bytes and rejects non-images", () => {
    const png = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const jpeg = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    ]);
    const webp = Buffer.from("RIFF1234WEBP", "ascii");
    const svgText = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>");

    expect(detectImageMimeType(png)).toBe("image/png");
    expect(detectImageMimeType(jpeg)).toBe("image/jpeg");
    expect(detectImageMimeType(webp)).toBe("image/webp");
    expect(detectImageMimeType(svgText)).toBeNull();
    expect(detectImageMimeType(Buffer.from([0x89, 0x50]))).toBeNull();
  });

  it("injects active visual reference style cards into Content Agent Step 7 prompt", async () => {
    const plan = planFixture;

    const card: VisualStyleCardPromptItem = {
      id: "00000000-0000-4000-8000-000000000001",
      title: "Editorial Warm Split Diagram",
      layoutArchetype: "split_comparison",
      ownerNote: "Warm off-white editorial texture with hand-drawn ink arrows.",
      styleProfile: fallbackStyleProfile(
        "Warm off-white editorial texture with hand-drawn ink arrows.",
      ).styleProfile,
    };

    const prompt = await buildContentPrompt({
      businessContext: {
        industry: "B2B SaaS",
        businessDescription: "Outbound systems consultancy",
        primaryIcp: "B2B Founders",
        mainOffer: "Pipeline Architecture",
        approvedProof: [],
        bannedTopics: [],
        founderVoiceSample: null,
        founderVoiceExamples: [],
        phrasesToUse: [],
        phrasesToAvoid: [],
        visualDesignSystem: {
          primaryColor: "#1A1A1E",
          secondaryColor: "#4B5563",
          accentColor: "#F5A623",
          neutralBackground: "#FAF9F6",
          colorPalette: "Base #FAF9F6, ink #1A1A1E, accent #F5A623",
          backgroundTheme: "Warm matte editorial canvas",
          typography: "Inter bold headline + JetBrains Mono labels",
          visualAesthetic: "Tactile editorial metaphors",
          avoidVisuals: "Boxy bullet cards",
        },
      },
      idea: {
        id: "00000000-0000-4000-8000-000000000002",
        sourceType: "founder_experience",
        angle: "Why outbound sequences fail after step 2",
        buyerPain: "Low reply rates",
        commercialRelevance: "Direct fit for pipeline audit",
        founderDirection: null,
        editNote: null,
        generationPlan: plan,
      },
      sourceContext: sourceFixture("founder_experience"),
      visualReferences: [card],
    });

    expect(prompt.system).toContain("VISUAL REFERENCE LIBRARY ACTIVE");
    expect(prompt.system).toContain("BRAND VISUAL DESIGN SYSTEM ACTIVE");
    expect(prompt.user).toContain("visual_reference_library");
    expect(prompt.user).toContain("visual_design_system");
    expect(prompt.user).toContain("#F5A623");
    expect(prompt.user).toContain("Editorial Warm Split Diagram");
    expect(prompt.user.indexOf("personal_brand_profile")).toBeLessThan(
      prompt.user.indexOf("business_context"),
    );
  });
});
