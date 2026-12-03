import { describe, expect, it } from "vitest";
import { computeTargetDates } from "@/features/calendar/month-planner-service";
import { buildMonthPlannerPrompt } from "@/features/calendar/month-planner-agent";
import {
  signMonthPlanPreview,
  verifyMonthPlanPreview,
} from "@/features/calendar/month-planner-token";
import type { ProposedMonthSlot } from "@/features/calendar/month-planner-schemas";
import { loadProfileReferenceContext } from "@/features/documents/retrieval-service";

describe("monthly calendar planner", () => {
  it("computes weekday, daily, and 3x/week target dates while skipping past and occupied dates", () => {
    const occupied = new Set(["2026-12-07"]);

    const weekdays = computeTargetDates({
      monthKey: "2026-12",
      today: "2026-12-07",
      cadence: "weekdays",
      occupiedDates: occupied,
      skipOccupiedDates: true,
    });
    expect(weekdays[0]).toBe("2026-12-08");
    expect(weekdays).not.toContain("2026-12-07");
    // Dec 12 and Dec 13, 2026 are Saturday and Sunday
    expect(weekdays).not.toContain("2026-12-12");
    expect(weekdays).not.toContain("2026-12-13");

    const threePerWeek = computeTargetDates({
      monthKey: "2026-12",
      today: "2026-12-01",
      cadence: "three_per_week",
      skipOccupiedDates: false,
    });
    // 2026-12-01 is Tuesday; 2026-12-02 is Wednesday
    expect(threePerWeek[0]).toBe("2026-12-02");
    expect(threePerWeek).not.toContain("2026-12-01");

    const daily = computeTargetDates({
      monthKey: "2026-12",
      today: "2026-12-28",
      cadence: "daily",
      skipOccupiedDates: false,
    });
    expect(daily).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"]);
  });

  it("builds a monthly planner prompt with Personal Brand OS, profile reference docs, and inventory", async () => {
    const prompt = await buildMonthPlannerPrompt({
      monthKey: "2026-12",
      targetDates: ["2026-12-07", "2026-12-08", "2026-12-09"],
      cadence: "weekdays",
      commercialPercent: 15,
      monthlyFocus: "AI qualification agents and Meta Andromeda",
      brandContext: {
        founderName: "Jawad",
        roleAndWork: "Founder building marketing & AI systems",
        personalPositioning: "Practitioner-first systems builder",
        personalReaders: "Marketers, agency owners, and growth operators",
        contentPillars: ["AI & Automation Systems", "Paid Acquisition"],
        principles: "Real work creates content.",
        businessMentions: "Mention Avelune naturally when relevant",
        industry: "Performance Marketing & AI",
        businessDescription: "Growth systems agency",
        primaryIcp: "B2B and DTC founders",
        mainOffer: "AI marketing systems",
        bannedTopics: ["Generic motivational quotes"],
      },
      profileReferences: [
        {
          documentId: "11111111-1111-4111-8111-111111111111",
          filename: "Personal Brand Strategy.md",
          sectionTitle: "Core Positioning",
          excerpt: "Position as a practitioner building real marketing systems.",
        },
      ],
      inventory: [
        {
          id: "22222222-2222-4222-8222-222222222222",
          sourceType: "founder_experience",
          title: "CRM speed-to-lead audit",
          summary: "Lead routing lag costs more than CPL",
          category: "observation",
          allowReuse: false,
          usageCount: 0,
        },
      ],
      existingTitles: ["Existing slot"],
    });

    expect(prompt.system).toContain("Content Calendar Design");
    expect(prompt.system).toContain("PROFILE REFERENCE DOCUMENTS");
    expect(prompt.system).toContain("saved form values take precedence");
    expect(prompt.system).toContain("CONTENT BANK FIRST");
    expect(prompt.system).toContain("NEVER fabricate client case studies");

    const parsedUser = JSON.parse(prompt.user) as Record<string, unknown>;
    expect(parsedUser.target_dates).toEqual(["2026-12-07", "2026-12-08", "2026-12-09"]);
    expect(parsedUser.profile_reference_excerpts).toHaveLength(1);
    expect(parsedUser.content_bank_inventory).toHaveLength(1);
  });

  it("gracefully degrades loadProfileReferenceContext on minimal stubs", async () => {
    const empty = await loadProfileReferenceContext(
      {} as Parameters<typeof loadProfileReferenceContext>[0],
      "11111111-1111-4111-8111-111111111111",
    );
    expect(empty).toEqual([]);
  });

  it("binds approval strictly to the signed preview and rejects tampered, cross-workspace, or expired tokens", () => {
    const clientId = "11111111-1111-4111-8111-111111111111";
    const previewId = "33333333-3333-4333-8333-333333333333";
    const baseTime = 1_700_000_000_000;

    const slotA: ProposedMonthSlot = {
      date: "2026-12-08",
      title: "Why CRM latency kills paid acquisition ROI",
      angle: "Cutting CPL does not fix a 45-minute speed-to-lead bottleneck.",
      pillar: "AI & Automation Systems",
      cluster: "Speed-to-Lead Architecture",
      depthLevel: "practitioner",
      funnelStage: "Depth",
      contentGoal: "thought_leadership",
      postType: "framework",
      intendedReader: "Performance marketers and agency operators",
      primaryTakeaway: "Measure CRM routing lag before blaming ad creative.",
      suggestedFormat: "Text + workflow diagram",
      sourceKind: "pillar_led",
      sourceId: null,
      sourceType: null,
      rationale: "Anchors the weekly cluster with concrete systems mechanics.",
    };
    const slotB: ProposedMonthSlot = {
      ...slotA,
      date: "2026-12-10",
      title: "Human handoff rules for AI qualification agents",
    };

    const token = signMonthPlanPreview({
      clientId,
      monthKey: "2026-12",
      previewId,
      slots: [slotA, slotB],
      nowMs: baseTime,
    });

    // Exact match passes
    expect(
      verifyMonthPlanPreview({
        clientId,
        monthKey: "2026-12",
        previewId,
        previewToken: token,
        slots: [slotA, slotB],
        nowMs: baseTime + 60_000,
      }),
    ).toEqual({ ok: true });

    // Removing an unwanted slot (subset) passes
    expect(
      verifyMonthPlanPreview({
        clientId,
        monthKey: "2026-12",
        previewId,
        previewToken: token,
        slots: [slotA],
        nowMs: baseTime + 60_000,
      }),
    ).toEqual({ ok: true });

    // Tampered slot fails
    expect(
      verifyMonthPlanPreview({
        clientId,
        monthKey: "2026-12",
        previewId,
        previewToken: token,
        slots: [{ ...slotA, title: "Injected unpreviewed post" }],
        nowMs: baseTime + 60_000,
      }),
    ).toEqual({ ok: false, reason: "slot_mismatch" });

    // Duplicate slot in same payload fails
    expect(
      verifyMonthPlanPreview({
        clientId,
        monthKey: "2026-12",
        previewId,
        previewToken: token,
        slots: [slotA, slotA],
        nowMs: baseTime + 60_000,
      }),
    ).toEqual({ ok: false, reason: "slot_mismatch" });

    // Cross-workspace token reuse fails
    expect(
      verifyMonthPlanPreview({
        clientId: "99999999-9999-4999-8999-999999999999",
        monthKey: "2026-12",
        previewId,
        previewToken: token,
        slots: [slotA],
        nowMs: baseTime + 60_000,
      }),
    ).toEqual({ ok: false, reason: "invalid_token" });

    // Expired token fails
    expect(
      verifyMonthPlanPreview({
        clientId,
        monthKey: "2026-12",
        previewId,
        previewToken: token,
        slots: [slotA],
        nowMs: baseTime + 3 * 60 * 60 * 1000,
      }),
    ).toEqual({ ok: false, reason: "expired" });
  });
});
