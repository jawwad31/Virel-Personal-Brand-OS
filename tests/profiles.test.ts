import { describe, expect, it } from "vitest";

import {
  businessContextFormSchema,
  toClientContextUpdate,
} from "@/features/setup/schemas";
import { canRoleManageClientSetup } from "@/lib/access/roles";
import { buildContentPrompt } from "@/features/posts/agents/content-agent";
import { buildPlanningPrompt } from "@/features/ideas/agents/planning-agent";
import { buildStrategyCompatibility } from "@/lib/ai/playbooks/strategy-compatibility";
import { planFixture } from "./fixtures/generation-inputs";

describe("Two Context Profiles (P01)", () => {
  it("validates minimal valid business and personal profile input", () => {
    const parsed = businessContextFormSchema.safeParse({
      name: "Acme Corp",
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    const update = toClientContextUpdate(parsed.data, 1);
    expect(update.name).toBe("Acme Corp");
    expect(update.profile_revision).toBe(2);
    expect(update.personal_positioning).toBeNull();
    expect(update.personal_readers).toBeNull();
  });

  it("validates and maps complete structured business, ICP, offer, personal brand, and design system input", () => {
    const input = {
      name: "Avelune Collective",
      industry: "Digital Marketing Fulfillment",
      businessDescription: "Managed white-label paid media, creative, and AI automation for agencies.",
      businessPositioning: "Reliable white-label operating partner for growth agencies",
      businessMessaging: "Scale client fulfillment without payroll risk or hiring overhead.",

      icpJobTitle: "Founder, CEO, Agency Owner",
      icpDepartment: "Executive / Leadership",
      icpIndustry: "Marketing & Advertising / Digital Marketing Agency",
      icpGeographicMarket: "United States",
      icpSeniorityLevel: "C-suite",
      icpCompanySize: "1-10 employees",
      icpMindset: "Growth-oriented agency owners who want reliable fulfillment without managing contractors.",
      icpPainPointsJson: JSON.stringify([
        {
          problem: "Agency can acquire more clients than its current team can fulfill.",
          cost: "Lost revenue, delayed onboarding, overworked team.",
          frequency: "Daily",
          urgency: "High - actively looking for solutions",
        },
        {
          problem: "Growth requires repeatedly hiring and replacing specialists.",
          cost: "Recruiting expenses, payroll risk, management overhead.",
          frequency: "Weekly",
          urgency: "High - actively looking for solutions",
        },
      ]),

      offerWhatClientGets: "Dedicated white-label paid media, creative, and AI fulfillment pod.",
      offerHowDelivered: "Async daily execution with one monthly agency-partner strategy call.",
      offerWhatsIncluded: "Meta Ads, Google Ads, Paid Ad Creative Production, CRM automation.",
      offerGuarantees: "14-Day Free Fulfillment Trial on one active client account.",
      offerPricingStructure: "Fixed per-account monthly retainer in USD.",
      offerProprietaryProcess: "1. Sell -> 2. Activate -> 3. Fulfill -> 4. Scale.",

      founderName: "Alex Rivera",
      roleAndWork: "Founder & Technical Lead",
      personalPositioning: "Engineering leadership and pragmatic AI systems",
      personalReaders: "Software architects, engineering leaders, technical founders",
      contentPillars: "AI Engineering\nArchitecture Decisions\nTeam Culture",
      principles: "Proof over hype\nCode in production over slides",
      businessMentions: "Mention Avelune only in bottom-of-funnel posts",

      designPrimaryColor: "#7C3AED",
      designSecondaryColor: "#A78BFA",
      designAccentColor: "#10B981",
      designNeutralBackground: "#0A0A1A",
      designTypography: "Headlines: Montserrat Bold, Body: Inter Regular",
      designVisualAesthetic: "Clean dark editorial schematics",
      designAvoidVisuals: "Generic glowing AI brains",
    };

    const parsed = businessContextFormSchema.safeParse(input);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    const update = toClientContextUpdate(parsed.data, 5);
    expect(update.name).toBe("Avelune Collective");
    expect(update.profile_revision).toBe(6);
    expect(update.business_messaging).toContain("without payroll risk");
    expect(update.structured_icp.jobTitle).toBe("Founder, CEO, Agency Owner");
    expect(update.structured_icp.painPoints).toHaveLength(2);
    expect(update.primary_icp).toContain("Job Title: Founder, CEO, Agency Owner");
    expect(update.pain_points).toContain("Daily");
    expect(update.structured_offer.guarantees).toContain("14-Day Free Fulfillment Trial");
    expect(update.main_offer).toContain("Dedicated white-label");
    expect(update.visual_design_system.primaryColor).toBe("#7C3AED");
    expect(update.visual_design_system.colorPalette).toContain("Primary: #7C3AED");
    expect(update.role_and_work).toBe("Founder & Technical Lead");
    expect(update.personal_positioning).toBe("Engineering leadership and pragmatic AI systems");
    expect(update.personal_readers).toBe("Software architects, engineering leaders, technical founders");
    expect(update.content_pillars).toEqual([
      "AI Engineering",
      "Architecture Decisions",
      "Team Culture",
    ]);
    // Archived Voice & Guardrails columns are intentionally omitted (non-destructive)
    expect("banned_topics" in update).toBe(false);
    expect("approved_proof" in update).toBe(false);
    expect("founder_voice_sample" in update).toBe(false);
  });

  it("enforces scoped admin editing and denies Account Users", () => {
    expect(canRoleManageClientSetup("client_admin")).toBe(true);
    expect(canRoleManageClientSetup("client_user")).toBe(false);
  });

  it("serializes both context profiles into planning agent user prompt", async () => {
    const prompt = await buildPlanningPrompt({
      businessContext: {
        industry: "B2B SaaS",
        businessDescription: "Software for agencies",
        primaryIcp: "Agency Owners",
        audienceUnderstanding: "Struggle with retention",
        painPoints: "High churn",
        mainOffer: "Agency OS",
        approvedProof: ["Grew MRR by 40%"],
        bannedTopics: ["Cold email spam"],
        founderName: "Jane Doe",
        roleAndWork: "CEO & Founder",
        personalPositioning: "Agency scaling expert",
        personalReaders: "Agency owners and operators",
        contentPillars: ["Agency Operations", "Client Retention"],
        principles: "Retain before acquiring",
        profileRevision: 3,
      },
      sourceContext: {
        mode: "founder_experience",
        sourceId: "123e4567-e89b-12d3-a456-426614174000",
        sourceTitle: "Client retention win",
        source: { what_happened: "Fixed onboarding churn" },
        sourceArticles: [],
      },
      recentAngles: [],
      compatibility: buildStrategyCompatibility({
        sourceMode: "founder_experience",
        hasDocumentedBeforeAfter: false,
        hasDocumentedResult: false,
        hasDocumentedMistake: false,
        approvedResourceIds: [],
        commentGateEligible: false,
      }),
      resources: [],
    });

    const parsedUser = JSON.parse(prompt.user);
    expect(parsedUser.business_context.industry).toBe("B2B SaaS");
    expect(parsedUser.business_context.personal_brand_profile.founder_name).toBe("Jane Doe");
    expect(parsedUser.business_context.personal_brand_profile.personal_readers).toBe("Agency owners and operators");
    expect(parsedUser.business_context.profile_revision).toBe(3);
  });

  it("serializes both profiles into content agent prompt and instructs on personal readership", async () => {
    const plan = planFixture;
    const prompt = await buildContentPrompt({
      businessContext: {
        industry: "AI Development",
        businessDescription: "Developer tooling",
        primaryIcp: "VP of Engineering",
        mainOffer: "Agent Platform",
        approvedProof: ["100k daily queries"],
        bannedTopics: [],
        founderVoiceSample: "I believe build systems should be invisible.",
        founderVoiceExamples: [],
        phrasesToUse: [],
        phrasesToAvoid: [],
        founderName: "David Kim",
        roleAndWork: "CTO",
        personalPositioning: "Developer infrastructure thought leader",
        personalReaders: "Staff engineers, principal engineers, engineering managers",
        profileRevision: 4,
      },
      idea: {
        id: "123e4567-e89b-12d3-a456-426614174001",
        sourceType: "founder_experience",
        angle: "Why CI pipelines fail at scale",
        buyerPain: "Slow feedback loops",
        commercialRelevance: "Platform accelerates CI",
        founderDirection: null,
        editNote: null,
        generationPlan: plan,
      },
      sourceContext: {
        sourceType: "founder_experience",
        sourceIds: ["123e4567-e89b-12d3-a456-426614174002"],
        sourceTitle: "Pipeline refactor",
        source: {},
        sourceArticles: [],
      },
    });

    expect(prompt.system).toContain("Write for the intended readership");
    expect(prompt.system).toContain("personal_readers");

    const parsedUser = JSON.parse(prompt.user);
    expect(parsedUser.business_context.industry).toBe("AI Development");
    expect(parsedUser.personal_brand_profile.founder_name).toBe("David Kim");
    expect(parsedUser.personal_brand_profile.personal_readers).toBe(
      "Staff engineers, principal engineers, engineering managers",
    );
    expect(parsedUser.profile_revision).toBe(4);
  });
});
