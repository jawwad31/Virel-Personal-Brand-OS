import { describe, expect, it } from "vitest";

import {
  OPPORTUNITY_ACTIONS,
  researchPromptInputSchema,
  type ResearchPromptRecord,
} from "@/features/research/web-research/contracts";
import { GROKBOT_PROMPT_PRESETS } from "@/features/research/web-research/grokbot-presets";
import {
  actionToStatus,
  buildConsolidatedPromptBody,
} from "@/features/research/web-research/prompts-service";

describe("Grokbot Research Core presets, consolidation, and actions", () => {
  it("validates all 4 Grokbot rev3 research prompt presets", () => {
    expect(GROKBOT_PROMPT_PRESETS).toHaveLength(4);
    const keys = new Set<string>();
    for (const preset of GROKBOT_PROMPT_PRESETS) {
      const parsed = researchPromptInputSchema.safeParse(preset);
      expect(parsed.success).toBe(true);
      keys.add(preset.promptKey);
    }
    expect([...keys]).toEqual([
      "perf-marketing-advertising",
      "ghl-agency-fulfillment",
      "local-marketing-acquisition",
      "applied-ai-automation",
    ]);
  });

  it("consolidates multiple enabled prompts within the 12k char budget", () => {
    const records: ResearchPromptRecord[] = GROKBOT_PROMPT_PRESETS.map(
      (preset, index) => ({
        id: `00000000-0000-4000-8000-00000000000${index + 1}`,
        clientId: "00000000-0000-4000-8000-000000000099",
        promptKey: preset.promptKey,
        title: preset.title,
        body: preset.body,
        lookbackDays: index === 2 ? 14 : preset.lookbackDays,
        useProfileContext: index === 1,
        collectorCategories: preset.collectorCategories,
        enabled: true,
        revision: 1,
        updatedAt: "2026-12-03T00:00:00Z",
      }),
    );

    const consolidated = buildConsolidatedPromptBody(records);
    expect(consolidated.body.length).toBeLessThanOrEqual(12_000);
    expect(consolidated.body).toContain("CONSOLIDATED MULTI-PROMPT BRIEFING");
    expect(consolidated.body).toContain("perf-marketing-advertising");
    expect(consolidated.body).toContain("applied-ai-automation");
    expect(consolidated.lookbackDays).toBe(14);
    expect(consolidated.useProfileContext).toBe(true);
  });

  it("maps all 6 interactive opportunity actions to persistent statuses", () => {
    expect(OPPORTUNITY_ACTIONS).toHaveLength(6);
    expect(actionToStatus("relevant")).toBe("relevant");
    expect(actionToStatus("reject")).toBe("rejected");
    expect(actionToStatus("save")).toBe("saved");
    expect(actionToStatus("investigate")).toBe("investigate");
    expect(actionToStatus("calendar_candidate")).toBe("calendar_candidate");
    expect(actionToStatus("produce_now")).toBe("produce_now");
  });
});
