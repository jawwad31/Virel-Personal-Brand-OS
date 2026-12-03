import "server-only";

import { createClient } from "@/lib/supabase/server";

import {
  CLIENT_CONTEXT_COLUMNS,
  founderVoiceExampleSchema,
  structuredIcpSchema,
  structuredOfferSchema,
  visualDesignSystemSchema,
  type FounderVoiceExample,
  type StructuredIcp,
  type StructuredOffer,
  type VisualDesignSystem,
} from "./schemas";

export type ClientBusinessContext = {
  // Business Profile
  name: string;
  industry: string | null;
  businessDescription: string | null;
  primaryIcp: string | null;
  audienceUnderstanding: string | null;
  painPoints: string | null;
  mainOffer: string | null;
  commercialDetails: string | null;
  deliveryApproach: string | null;
  businessPositioning: string | null;
  businessMessaging: string | null;
  questionsAndDoubts: string | null;
  bannedTopics: string[];
  approvedProof: string[];

  // Structured ICP & Offer
  structuredIcp: StructuredIcp;
  structuredOffer: StructuredOffer;

  // Personal-Brand Profile
  founderName: string | null;
  roleAndWork: string | null;
  personalPositioning: string | null;
  personalReaders: string | null;
  contentPillars: string[];
  principles: string | null;
  voiceGuide: string | null;
  founderVoiceSample: string | null;
  founderVoiceExamples: FounderVoiceExample[];
  phrasesToUse: string[];
  phrasesToAvoid: string[];
  boundaries: string | null;
  businessMentions: string | null;

  // Visual & Design System
  visualDesignSystem: VisualDesignSystem;

  // Metadata
  profileRevision: number;
};

type ClientContextRow = {
  name: string;
  founder_name: string | null;
  industry: string | null;
  business_description: string | null;
  primary_icp: string | null;
  audience_understanding: string | null;
  pain_points: string | null;
  main_offer: string | null;
  commercial_details: string | null;
  delivery_approach: string | null;
  business_positioning: string | null;
  business_messaging?: string | null;
  structured_icp?: unknown;
  structured_offer?: unknown;
  questions_and_doubts: string | null;
  banned_topics: string[] | null;
  approved_proof: string[] | null;

  role_and_work: string | null;
  personal_positioning: string | null;
  core_pov?: string | null;
  personal_readers: string | null;
  content_pillars: string[] | null;
  principles: string | null;
  voice_guide: string | null;
  founder_voice_sample: string | null;
  founder_voice_examples: unknown;
  phrases_to_use: string[] | null;
  phrases_to_avoid: string[] | null;
  boundaries: string | null;
  business_mentions: string | null;
  visual_design_system?: unknown;
  profile_revision: number | null;
};

export type ClientBusinessContextResult =
  | { ok: true; context: ClientBusinessContext }
  | { ok: false };

function parseVoiceExamples(value: unknown): FounderVoiceExample[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((entry) => {
      const parsed = founderVoiceExampleSchema.safeParse(entry);
      return parsed.success ? [parsed.data] : [];
    })
    .slice(0, 3);
}

function parseStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is string => typeof item === "string" && item.trim().length > 0,
  );
}

function parseVisualDesignSystem(value: unknown): VisualDesignSystem {
  const parsed = visualDesignSystemSchema.safeParse(value ?? {});
  return parsed.success
    ? parsed.data
    : {
        primaryColor: "",
        secondaryColor: "",
        accentColor: "",
        neutralBackground: "",
        colorPalette: "",
        backgroundTheme: "",
        typography: "",
        visualAesthetic: "",
        avoidVisuals: "",
      };
}

function parseStructuredIcp(
  value: unknown,
  legacy: {
    primaryIcp: string | null;
    audienceUnderstanding: string | null;
    painPoints: string | null;
  },
): StructuredIcp {
  const parsed = structuredIcpSchema.safeParse(value ?? {});
  const base: StructuredIcp = parsed.success
    ? parsed.data
    : {
        jobTitle: "",
        department: "",
        industry: "",
        geographicMarket: "",
        seniorityLevel: "",
        companySize: "",
        mindset: "",
        painPoints: [],
      };

  // Graceful seed from legacy text columns if structured_icp is still empty
  if (!base.mindset && legacy.audienceUnderstanding) {
    base.mindset = legacy.audienceUnderstanding;
  }
  if (!base.jobTitle && legacy.primaryIcp && !legacy.primaryIcp.includes("Job Title:")) {
    base.jobTitle = legacy.primaryIcp.slice(0, 300);
  }
  if (base.painPoints.length === 0 && legacy.painPoints) {
    base.painPoints = [
      {
        problem: legacy.painPoints.slice(0, 1_000),
        cost: "",
        frequency: "",
        urgency: "",
      },
    ];
  }
  return base;
}

function parseStructuredOffer(
  value: unknown,
  legacy: {
    mainOffer: string | null;
    deliveryApproach: string | null;
    commercialDetails: string | null;
  },
): StructuredOffer {
  const parsed = structuredOfferSchema.safeParse(value ?? {});
  const base: StructuredOffer = parsed.success
    ? parsed.data
    : {
        whatClientGets: "",
        howDelivered: "",
        whatsIncluded: "",
        guarantees: "",
        pricingStructure: "",
        proprietaryProcess: "",
      };

  if (!base.whatClientGets && legacy.mainOffer) {
    base.whatClientGets = legacy.mainOffer;
  }
  if (!base.howDelivered && legacy.deliveryApproach) {
    const deliveryMatch = legacy.deliveryApproach.match(
      /Delivery:\n([\s\S]*?)(?:\n\nProprietary Process \/ Framework:\n|$)/,
    );
    const processMatch = legacy.deliveryApproach.match(
      /Proprietary Process \/ Framework:\n([\s\S]*)$/,
    );
    if (deliveryMatch || processMatch) {
      if (deliveryMatch?.[1]) base.howDelivered = deliveryMatch[1].trim();
      if (!base.proprietaryProcess && processMatch?.[1]) {
        base.proprietaryProcess = processMatch[1].trim();
      }
    } else {
      base.howDelivered = legacy.deliveryApproach;
    }
  }
  if (
    !base.whatsIncluded &&
    !base.guarantees &&
    !base.pricingStructure &&
    legacy.commercialDetails
  ) {
    const incMatch = legacy.commercialDetails.match(
      /What's Included:\n([\s\S]*?)(?:\n\n(?:Guarantees \/ Risk Reversal|Pricing Structure):\n|$)/,
    );
    const guarMatch = legacy.commercialDetails.match(
      /Guarantees \/ Risk Reversal:\n([\s\S]*?)(?:\n\nPricing Structure:\n|$)/,
    );
    const priceMatch = legacy.commercialDetails.match(
      /Pricing Structure:\n([\s\S]*)$/,
    );
    if (incMatch || guarMatch || priceMatch) {
      if (incMatch?.[1]) base.whatsIncluded = incMatch[1].trim();
      if (guarMatch?.[1]) base.guarantees = guarMatch[1].trim();
      if (priceMatch?.[1]) base.pricingStructure = priceMatch[1].trim();
    } else {
      base.whatsIncluded = legacy.commercialDetails;
    }
  }
  return base;
}

export async function getClientBusinessContext(
  clientId: string,
): Promise<ClientBusinessContextResult> {
  const supabase = await createClient();
  const fullColumns = [
    ...new Set([
      ...CLIENT_CONTEXT_COLUMNS,
      "core_pov",
      "visual_design_system",
      "business_messaging",
      "structured_icp",
      "structured_offer",
    ]),
  ].join(", ");

  let res = await supabase
    .from("clients")
    .select(fullColumns)
    .eq("id", clientId)
    .is("deleted_at", null)
    .maybeSingle<ClientContextRow>();

  if (
    res.error &&
    (res.error.code === "42703" || /column/i.test(res.error.message))
  ) {
    const midColumns = [
      ...new Set([...CLIENT_CONTEXT_COLUMNS, "core_pov", "visual_design_system"]),
    ].join(", ");
    res = await supabase
      .from("clients")
      .select(midColumns)
      .eq("id", clientId)
      .is("deleted_at", null)
      .maybeSingle<ClientContextRow>();
  }

  if (
    res.error &&
    (res.error.code === "42703" || /column/i.test(res.error.message))
  ) {
    const baseColumns = [...new Set([...CLIENT_CONTEXT_COLUMNS, "core_pov"])].join(
      ", ",
    );
    res = await supabase
      .from("clients")
      .select(baseColumns)
      .eq("id", clientId)
      .is("deleted_at", null)
      .maybeSingle<ClientContextRow>();
  }

  const { data, error } = res;
  if (error || !data) return { ok: false };

  return {
    ok: true,
    context: {
      name: data.name,
      industry: data.industry,
      businessDescription: data.business_description,
      primaryIcp: data.primary_icp,
      audienceUnderstanding: data.audience_understanding ?? null,
      painPoints: data.pain_points ?? null,
      mainOffer: data.main_offer,
      commercialDetails: data.commercial_details ?? null,
      deliveryApproach: data.delivery_approach ?? null,
      businessPositioning: data.business_positioning ?? null,
      businessMessaging: data.business_messaging ?? null,
      questionsAndDoubts: data.questions_and_doubts ?? null,
      bannedTopics: data.banned_topics ?? [],
      approvedProof: data.approved_proof ?? [],

      structuredIcp: parseStructuredIcp(data.structured_icp, {
        primaryIcp: data.primary_icp,
        audienceUnderstanding: data.audience_understanding ?? null,
        painPoints: data.pain_points ?? null,
      }),
      structuredOffer: parseStructuredOffer(data.structured_offer, {
        mainOffer: data.main_offer,
        deliveryApproach: data.delivery_approach ?? null,
        commercialDetails: data.commercial_details ?? null,
      }),

      founderName: data.founder_name,
      roleAndWork: data.role_and_work ?? null,
      personalPositioning: data.personal_positioning ?? data.core_pov ?? null,
      personalReaders: data.personal_readers ?? null,
      contentPillars: parseStringArray(data.content_pillars),
      principles: data.principles ?? null,
      voiceGuide: data.voice_guide ?? null,
      founderVoiceSample: data.founder_voice_sample,
      founderVoiceExamples: parseVoiceExamples(data.founder_voice_examples),
      phrasesToUse: data.phrases_to_use ?? [],
      phrasesToAvoid: data.phrases_to_avoid ?? [],
      boundaries: data.boundaries ?? null,
      businessMentions: data.business_mentions ?? null,
      visualDesignSystem: parseVisualDesignSystem(data.visual_design_system),

      profileRevision:
        typeof data.profile_revision === "number" ? data.profile_revision : 1,
    },
  };
}
