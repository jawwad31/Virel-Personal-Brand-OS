import { z } from "zod";

export const CLIENT_CONTEXT_COLUMNS = [
  "name",
  "founder_name",
  "industry",
  "business_description",
  "primary_icp",
  "audience_understanding",
  "pain_points",
  "main_offer",
  "commercial_details",
  "delivery_approach",
  "business_positioning",
  "questions_and_doubts",
  "banned_topics",
  "approved_proof",
  "role_and_work",
  "personal_positioning",
  "personal_readers",
  "content_pillars",
  "principles",
  "voice_guide",
  "founder_voice_sample",
  "founder_voice_examples",
  "phrases_to_use",
  "phrases_to_avoid",
  "boundaries",
  "business_mentions",
  "profile_revision",
] as const;

export type ClientContextColumn = (typeof CLIENT_CONTEXT_COLUMNS)[number];

const singleLine = (max: number) => z.string().trim().max(max);
const multiLine = (max: number) => z.string().trim().max(max);

export const ICP_SENIORITY_LEVELS = [
  "",
  "C-suite",
  "Founder / Owner",
  "VP / SVP",
  "Director",
  "Manager",
  "Individual Contributor",
] as const;

export const ICP_COMPANY_SIZES = [
  "",
  "Solo / Freelancer",
  "1-10 employees",
  "11-50 employees",
  "51-200 employees",
  "201-500 employees",
  "500+ employees",
] as const;

export const PAIN_POINT_FREQUENCIES = [
  "",
  "Daily",
  "Weekly",
  "Monthly",
  "Quarterly",
  "Occasionally",
] as const;

export const PAIN_POINT_URGENCIES = [
  "",
  "High - actively looking for solutions",
  "Medium - aware of it",
  "Low - nice to have",
] as const;

export const icpPainPointSchema = z.object({
  problem: multiLine(1_000).default(""),
  cost: multiLine(1_500).default(""),
  frequency: singleLine(80).default(""),
  urgency: singleLine(120).default(""),
});

export type IcpPainPoint = z.infer<typeof icpPainPointSchema>;

export const structuredIcpSchema = z.object({
  jobTitle: singleLine(300).default(""),
  department: singleLine(200).default(""),
  industry: singleLine(300).default(""),
  geographicMarket: singleLine(200).default(""),
  seniorityLevel: singleLine(100).default(""),
  companySize: singleLine(100).default(""),
  mindset: multiLine(4_000).default(""),
  painPoints: z.array(icpPainPointSchema).max(10).default([]),
});

export type StructuredIcp = z.infer<typeof structuredIcpSchema>;

export const structuredOfferSchema = z.object({
  whatClientGets: multiLine(5_000).default(""),
  howDelivered: multiLine(5_000).default(""),
  whatsIncluded: multiLine(8_000).default(""),
  guarantees: multiLine(4_000).default(""),
  pricingStructure: multiLine(5_000).default(""),
  proprietaryProcess: multiLine(8_000).default(""),
});

export type StructuredOffer = z.infer<typeof structuredOfferSchema>;

export const visualDesignSystemSchema = z.object({
  primaryColor: singleLine(40).default(""),
  secondaryColor: singleLine(40).default(""),
  accentColor: singleLine(40).default(""),
  neutralBackground: singleLine(40).default(""),
  colorPalette: singleLine(1_000).default(""),
  backgroundTheme: singleLine(600).default(""),
  typography: multiLine(4_000).default(""),
  visualAesthetic: multiLine(8_000).default(""),
  avoidVisuals: multiLine(4_000).default(""),
});

export type VisualDesignSystem = z.infer<typeof visualDesignSystemSchema>;

export const founderVoiceExampleSchema = z.object({
  label: z.string().trim().min(1).max(120),
  text: z.string().trim().min(1).max(6_000),
  attributionUrl: z.string().url().max(2_000).nullable(),
});

export type FounderVoiceExample = z.infer<typeof founderVoiceExampleSchema>;

export const businessContextFormSchema = z.object({
  // Personal Brand
  founderName: singleLine(200).default(""),
  roleAndWork: multiLine(2_000).default(""),
  personalPositioning: multiLine(2_000).default(""),
  personalReaders: multiLine(2_000).default(""),
  contentPillars: multiLine(2_000).default(""),
  principles: multiLine(2_000).default(""),
  businessMentions: multiLine(2_000).default(""),

  // Company
  name: singleLine(200).min(1, "Business name is required."),
  industry: singleLine(200).default(""),
  businessDescription: multiLine(8_000).default(""),
  businessPositioning: multiLine(4_000).default(""),
  businessMessaging: multiLine(4_000).default(""),

  // Your Ideal Client (structured ICP)
  icpJobTitle: singleLine(600).default(""),
  icpDepartment: singleLine(200).default(""),
  icpIndustry: singleLine(300).default(""),
  icpGeographicMarket: singleLine(200).default(""),
  icpSeniorityLevel: singleLine(100).default(""),
  icpCompanySize: singleLine(100).default(""),
  icpMindset: multiLine(6_000).default(""),
  icpPainPointsJson: z.string().default("[]"),

  // Your Offer (structured Offer)
  offerWhatClientGets: multiLine(5_000).default(""),
  offerHowDelivered: multiLine(5_000).default(""),
  offerWhatsIncluded: multiLine(8_000).default(""),
  offerGuarantees: multiLine(4_000).default(""),
  offerPricingStructure: multiLine(5_000).default(""),
  offerProprietaryProcess: multiLine(8_000).default(""),

  // Visual & Design System
  designPrimaryColor: singleLine(40).default(""),
  designSecondaryColor: singleLine(40).default(""),
  designAccentColor: singleLine(40).default(""),
  designNeutralBackground: singleLine(40).default(""),
  designTypography: multiLine(4_000).default(""),
  designVisualAesthetic: multiLine(8_000).default(""),
  designAvoidVisuals: multiLine(4_000).default(""),
});

export type BusinessContextFormInput = z.infer<typeof businessContextFormSchema>;

function emptyToNull(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function linesToArray(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export function parsePainPointsJson(raw: string): IcpPainPoint[] {
  try {
    const parsed = JSON.parse(raw);
    const validated = z.array(icpPainPointSchema).max(10).safeParse(parsed);
    if (!validated.success) return [];
    return validated.data.filter(
      (item) => item.problem.trim().length > 0 || item.cost.trim().length > 0,
    );
  } catch {
    return [];
  }
}

function summarizePrimaryIcp(icp: StructuredIcp): string | null {
  const parts = [
    icp.jobTitle ? `Job Title: ${icp.jobTitle}` : "",
    icp.department ? `Department: ${icp.department}` : "",
    icp.industry ? `Industry: ${icp.industry}` : "",
    icp.geographicMarket ? `Market: ${icp.geographicMarket}` : "",
    icp.seniorityLevel ? `Seniority: ${icp.seniorityLevel}` : "",
    icp.companySize ? `Company Size: ${icp.companySize}` : "",
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" | ") : null;
}

function summarizePainPoints(painPoints: IcpPainPoint[]): string | null {
  const formatted = painPoints
    .map((p, idx) => {
      const meta = [p.frequency, p.urgency].filter(Boolean).join(" · ");
      const lines = [
        `${idx + 1}. ${p.problem}`,
        p.cost ? `Cost/Impact: ${p.cost}` : "",
        meta ? `Frequency/Urgency: ${meta}` : "",
      ].filter(Boolean);
      return lines.join("\n");
    })
    .filter(Boolean);
  return formatted.length > 0 ? formatted.join("\n\n") : null;
}

function summarizeCommercialDetails(offer: StructuredOffer): string | null {
  const parts = [
    offer.whatsIncluded ? `What's Included:\n${offer.whatsIncluded}` : "",
    offer.guarantees ? `Guarantees / Risk Reversal:\n${offer.guarantees}` : "",
    offer.pricingStructure ? `Pricing Structure:\n${offer.pricingStructure}` : "",
  ].filter(Boolean);
  return parts.length > 0 ? parts.join("\n\n") : null;
}

function summarizeDeliveryApproach(offer: StructuredOffer): string | null {
  const parts = [
    offer.howDelivered ? `Delivery:\n${offer.howDelivered}` : "",
    offer.proprietaryProcess
      ? `Proprietary Process / Framework:\n${offer.proprietaryProcess}`
      : "",
  ].filter(Boolean);
  return parts.length > 0 ? parts.join("\n\n") : null;
}

function summarizeColorPalette(input: BusinessContextFormInput): string {
  return [
    input.designPrimaryColor ? `Primary: ${input.designPrimaryColor}` : "",
    input.designSecondaryColor ? `Secondary: ${input.designSecondaryColor}` : "",
    input.designAccentColor ? `Accent/CTA: ${input.designAccentColor}` : "",
    input.designNeutralBackground
      ? `Neutral/Background: ${input.designNeutralBackground}`
      : "",
  ]
    .filter(Boolean)
    .join(", ");
}

/**
 * Builds the non-destructive `clients` update payload.
 * Archived columns (`voice_guide`, `founder_voice_sample`, `founder_voice_examples`,
 * `phrases_to_use`, `phrases_to_avoid`, `approved_proof`, `banned_topics`, `boundaries`)
 * are intentionally omitted so existing records are preserved untouched.
 */
export function toClientContextUpdate(
  input: BusinessContextFormInput,
  currentRevision: number = 1,
) {
  const painPoints = parsePainPointsJson(input.icpPainPointsJson);

  const structuredIcp: StructuredIcp = {
    jobTitle: input.icpJobTitle.trim(),
    department: input.icpDepartment.trim(),
    industry: input.icpIndustry.trim(),
    geographicMarket: input.icpGeographicMarket.trim(),
    seniorityLevel: input.icpSeniorityLevel.trim(),
    companySize: input.icpCompanySize.trim(),
    mindset: input.icpMindset.trim(),
    painPoints,
  };

  const structuredOffer: StructuredOffer = {
    whatClientGets: input.offerWhatClientGets.trim(),
    howDelivered: input.offerHowDelivered.trim(),
    whatsIncluded: input.offerWhatsIncluded.trim(),
    guarantees: input.offerGuarantees.trim(),
    pricingStructure: input.offerPricingStructure.trim(),
    proprietaryProcess: input.offerProprietaryProcess.trim(),
  };

  const visualDesignSystem: VisualDesignSystem = {
    primaryColor: input.designPrimaryColor.trim(),
    secondaryColor: input.designSecondaryColor.trim(),
    accentColor: input.designAccentColor.trim(),
    neutralBackground: input.designNeutralBackground.trim(),
    colorPalette: summarizeColorPalette(input),
    backgroundTheme: input.designNeutralBackground.trim(),
    typography: input.designTypography.trim(),
    visualAesthetic: input.designVisualAesthetic.trim(),
    avoidVisuals: input.designAvoidVisuals.trim(),
  };

  return {
    // Company
    name: input.name,
    industry: emptyToNull(input.industry),
    business_description: emptyToNull(input.businessDescription),
    business_positioning: emptyToNull(input.businessPositioning),
    business_messaging: emptyToNull(input.businessMessaging),

    // Personal Brand
    founder_name: emptyToNull(input.founderName),
    role_and_work: emptyToNull(input.roleAndWork),
    personal_positioning: emptyToNull(input.personalPositioning),
    personal_readers: emptyToNull(input.personalReaders),
    content_pillars: linesToArray(input.contentPillars),
    principles: emptyToNull(input.principles),
    business_mentions: emptyToNull(input.businessMentions),

    // Structured ICP & Offer + synced readable summaries for all AI agents
    structured_icp: structuredIcp,
    structured_offer: structuredOffer,
    primary_icp: summarizePrimaryIcp(structuredIcp),
    audience_understanding: emptyToNull(structuredIcp.mindset),
    pain_points: summarizePainPoints(painPoints),
    main_offer: emptyToNull(structuredOffer.whatClientGets),
    delivery_approach: summarizeDeliveryApproach(structuredOffer),
    commercial_details: summarizeCommercialDetails(structuredOffer),

    // Visual & Design System
    visual_design_system: visualDesignSystem,

    profile_revision: currentRevision + 1,
  };
}
