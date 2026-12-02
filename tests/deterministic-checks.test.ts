import { describe, expect, it } from "vitest";

import { runDeterministicPostChecks } from "@/lib/ai/playbooks/deterministic-checks";

import { planFixture, sourceFixture } from "./fixtures/generation-inputs";

function codes(finalPost: string, overrides: Record<string, unknown> = {}) {
  return runDeterministicPostChecks({
    finalPost,
    cta: "Comment YES, follow me, and DM me for the link?",
    plan: planFixture,
    approvedProof: ["The review found 12% duplicate routing."],
    selectedSource: sourceFixture("founder_experience"),
    phrasesToAvoid: ["game-changing"],
    bannedTopics: ["crypto"],
    ...overrides,
  }).map((issue) => issue.code);
}

describe("deterministic post checks", () => {
  it("finds scaffolding, banned language, invented numbers, and stacked CTAs", () => {
    const result = codes(
      'Buyer pain: Crypto routing became "perfect overnight" and improved 47%. Game-changing.',
    );
    expect(result).toContain("internal_scaffolding");
    expect(result).toContain("banned_phrase");
    expect(result).toContain("banned_topic");
    expect(result).toContain("unsupported_numeric_claim");
    expect(result).toContain("unsupported_quote");
    expect(result).toContain("excessive_cta");
  });

  it("allows numbers and quotes present in approved evidence", () => {
    const result = runDeterministicPostChecks({
      finalPost: 'The review found 12% duplicate routing and documented "fix routing first".',
      cta: "Check routing first.",
      plan: planFixture,
      approvedProof: ['The review found 12% duplicate routing and said "fix routing first".'],
      selectedSource: sourceFixture("founder_experience"),
      phrasesToAvoid: [],
      bannedTopics: [],
    });
    expect(result.map((issue) => issue.code)).not.toContain(
      "unsupported_numeric_claim",
    );
    expect(result.map((issue) => issue.code)).not.toContain("unsupported_quote");
  });

  it("allows ColdIQ dialogue hooks while still flagging non-dialogue unsupported quotes", () => {
    const dialogue = runDeterministicPostChecks({
      finalPost:
        'Founder: "There are too many sales tools."\nMe: "Fix your routing before adding volume."',
      cta: "P.S: Which part of routing breaks first for your team?",
      plan: planFixture,
      approvedProof: [],
      selectedSource: sourceFixture("founder_experience"),
      phrasesToAvoid: [],
      bannedTopics: [],
    }).map((issue) => issue.code);
    expect(dialogue).not.toContain("unsupported_quote");

    const fakeAttribution = runDeterministicPostChecks({
      finalPost: 'Our VP said "we doubled our pipeline in three days flat" on the call.',
      cta: "",
      plan: planFixture,
      approvedProof: [],
      selectedSource: sourceFixture("founder_experience"),
      phrasesToAvoid: [],
      bannedTopics: [],
    }).map((issue) => issue.code);
    expect(fakeAttribution).toContain("unsupported_quote");
  });

  it("allows ColdIQ first-person opinions on research/trend sources but blocks fabricated client experiments", () => {
    const trendPlan = { ...planFixture, sourceMode: "trend_card" as const };
    function drift(finalPost: string) {
      return runDeterministicPostChecks({
        finalPost,
        cta: "",
        plan: trendPlan,
        approvedProof: [],
        selectedSource: sourceFixture("trend_card"),
        phrasesToAvoid: [],
        bannedTopics: [],
      }).map((issue) => issue.code);
    }

    for (const allowed of [
      "I think buying committees are changing how deals move.",
      "Here's how I'd approach a wider buying committee.",
      "We have entered a new era of buying committees.",
    ]) {
      expect(drift(allowed)).not.toContain("source_mode_drift");
    }

    for (const blocked of [
      "We tested this approach last month and saw instant lift.",
      "I've seen this with clients across our agency.",
      "In my experience with clients, this breaks every quarter.",
      "We built this workflow for enterprise teams.",
    ]) {
      expect(drift(blocked)).toContain("source_mode_drift");
    }
  });

  it("does not treat ordered-list markers or ColdIQ emoji section headers as numeric claims", () => {
    const result = runDeterministicPostChecks({
      finalPost: "1️⃣ Fix routing.\n2️⃣ Check qualification.\n1. Verify handoff.",
      cta: "",
      plan: {
        ...planFixture,
        execution: { ...planFixture.execution, ctaType: "none" },
      },
      approvedProof: [],
      selectedSource: sourceFixture("founder_experience"),
      phrasesToAvoid: [],
      bannedTopics: [],
    });
    expect(result.map((issue) => issue.code)).not.toContain(
      "unsupported_numeric_claim",
    );
    expect(result.map((issue) => issue.code)).not.toContain("excessive_cta");
  });

  it("allows an ICP descriptor number from the saved primary ICP", () => {
    const result = runDeterministicPostChecks({
      finalPost: "If you run a $500k-$10M ARR team, routing matters.",
      cta: "",
      plan: planFixture,
      approvedProof: [],
      selectedSource: sourceFixture("founder_experience"),
      phrasesToAvoid: [],
      bannedTopics: [],
      primaryIcp: "VP Sales at a $500k-$10M ARR B2B SaaS company",
    }).map((issue) => issue.code);
    expect(result).not.toContain("unsupported_numeric_claim");
  });

  it("still flags an unsupported performance number even with an ICP range saved", () => {
    const result = runDeterministicPostChecks({
      finalPost: "We improved close rates by 47% this quarter.",
      cta: "",
      plan: planFixture,
      approvedProof: [],
      selectedSource: sourceFixture("founder_experience"),
      phrasesToAvoid: [],
      bannedTopics: [],
      primaryIcp: "VP Sales at a $500k-$10M ARR B2B SaaS company",
    }).map((issue) => issue.code);
    expect(result).toContain("unsupported_numeric_claim");
  });

  it("never lets the plan's own targetIcp authorize a number the user did not save", () => {
    const selfAuthorizingPlan = {
      ...planFixture,
      strategy: {
        ...planFixture.strategy,
        targetIcp: "teams that grew revenue 340% last year",
      },
    };
    const result = runDeterministicPostChecks({
      finalPost: "Our clients grew revenue 340% last year.",
      cta: "",
      plan: selfAuthorizingPlan,
      approvedProof: [],
      selectedSource: sourceFixture("founder_experience"),
      phrasesToAvoid: [],
      bannedTopics: [],
      primaryIcp: "VP Sales at a 50-200 person B2B SaaS company",
    }).map((issue) => issue.code);
    expect(result).toContain("unsupported_numeric_claim");
  });

  it("allows ColdIQ P.S. and comment-gate closers while flagging heavily stacked asks", () => {
    const psAsk = runDeterministicPostChecks({
      finalPost: "P.S: What tool would you add? Drop it in the comments.",
      cta: "P.S: What tool would you add? Drop it in the comments.",
      plan: {
        ...planFixture,
        execution: { ...planFixture.execution, ctaType: "ps_question" },
      },
      approvedProof: [],
      selectedSource: sourceFixture("founder_experience"),
      phrasesToAvoid: [],
      bannedTopics: [],
    }).map((issue) => issue.code);
    expect(psAsk).not.toContain("excessive_cta");

    const stackedAsk = runDeterministicPostChecks({
      finalPost: "Save this, share it, follow me, and DM me your stack?",
      cta: "Save this, share it, follow me, and DM me your stack?",
      plan: planFixture,
      approvedProof: [],
      selectedSource: sourceFixture("founder_experience"),
      phrasesToAvoid: [],
      bannedTopics: [],
    }).map((issue) => issue.code);
    expect(stackedAsk).toContain("excessive_cta");
  });

  it("requires an approved resource, exact pairing, and the saved keyword", () => {
    const resourceId = "66666666-6666-4666-8666-666666666666";
    const resourcePlan = {
      ...planFixture,
      execution: {
        ...planFixture.execution,
        contentArchetype: "resource_post" as const,
        postStructure: "comment_gated_lead_magnet" as const,
        ctaType: "comment_gate" as const,
        resourceId,
      },
    };
    const base = {
      finalPost: 'Use this checklist to inspect routing. Comment "ROUTING" and make sure we are connected so I can DM it to you.',
      cta: 'Comment "ROUTING" and make sure we are connected so I can DM it to you.',
      plan: resourcePlan,
      approvedProof: [],
      selectedSource: sourceFixture("founder_experience"),
      phrasesToAvoid: [],
      bannedTopics: [],
    };

    const valid = runDeterministicPostChecks({
      ...base,
      selectedResource: { id: resourceId, keyword: "ROUTING" },
    }).map((issue) => issue.code);
    expect(valid).not.toContain("invalid_resource_post");
    expect(valid).not.toContain("excessive_cta");

    expect(
      runDeterministicPostChecks({
        ...base,
        selectedResource: { id: resourceId, keyword: "CHECKLIST" },
      }).map((issue) => issue.code),
    ).toContain("invalid_resource_post");
  });
});
