"use client";

import {
  Building2,
  Mic,
  Palette,
  ShieldAlert,
  User,
  type LucideIcon,
} from "lucide-react";
import { useActionState, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  SegmentedNavigation,
  type SegmentedNavigationItem,
} from "@/components/ui/segmented-navigation";
import { Textarea } from "@/components/ui/textarea";
import {
  canRoleManageClientSetup,
  type EffectiveClientRole,
} from "@/lib/access/roles";
import { cn } from "@/lib/utils";

import {
  saveBusinessContextAction,
  type SaveBusinessContextState,
} from "./actions";
import type { ClientBusinessContext } from "./queries";
import {
  businessContextFormSchema,
  type BusinessContextFormInput,
} from "./schemas";

type TabId =
  | "personal_profile"
  | "personal_voice"
  | "visual_design"
  | "company_adjacency"
  | "guardrails";

const TABS: SegmentedNavigationItem<TabId>[] = [
  { id: "personal_profile", label: "Personal Brand", icon: User },
  { id: "personal_voice", label: "Voice & Style", icon: Mic },
  { id: "visual_design", label: "Visual & Design System", icon: Palette },
  { id: "company_adjacency", label: "Company & Offer", icon: Building2 },
  { id: "guardrails", label: "Guardrails & Proof", icon: ShieldAlert },
];

const FIELD_TABS: Record<keyof BusinessContextFormInput, TabId> = {
  founderName: "personal_profile",
  roleAndWork: "personal_profile",
  personalPositioning: "personal_profile",
  personalReaders: "personal_profile",
  contentPillars: "personal_profile",
  principles: "personal_profile",

  voiceGuide: "personal_voice",
  founderVoiceSample: "personal_voice",
  phrasesToUse: "personal_voice",
  phrasesToAvoid: "personal_voice",
  voiceExample1Label: "personal_voice",
  voiceExample1Text: "personal_voice",
  voiceExample1Url: "personal_voice",
  voiceExample2Label: "personal_voice",
  voiceExample2Text: "personal_voice",
  voiceExample2Url: "personal_voice",
  voiceExample3Label: "personal_voice",
  voiceExample3Text: "personal_voice",
  voiceExample3Url: "personal_voice",

  designColorPalette: "visual_design",
  designBackgroundTheme: "visual_design",
  designTypography: "visual_design",
  designVisualAesthetic: "visual_design",
  designAvoidVisuals: "visual_design",

  name: "company_adjacency",
  industry: "company_adjacency",
  businessDescription: "company_adjacency",
  deliveryApproach: "company_adjacency",
  businessPositioning: "company_adjacency",
  primaryIcp: "company_adjacency",
  audienceUnderstanding: "company_adjacency",
  painPoints: "company_adjacency",
  mainOffer: "company_adjacency",
  commercialDetails: "company_adjacency",
  questionsAndDoubts: "company_adjacency",
  businessMentions: "company_adjacency",

  approvedProof: "guardrails",
  bannedTopics: "guardrails",
  boundaries: "guardrails",
};

function toLines(values: string[] | undefined) {
  if (!values || !Array.isArray(values)) return "";
  return values.join("\n");
}

function SectionIntro({
  icon: Icon,
  title,
  description,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
}) {
  return (
    <div className="flex items-start gap-2.5">
      <Icon className="mt-0.5 h-5 w-5 shrink-0 text-link" aria-hidden="true" />
      <div>
        <h3 className="text-body font-semibold text-near-black">{title}</h3>
        <p className="mt-0.5 text-small text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}

function FieldBlock({
  label,
  name,
  value,
  as = "input",
  type = "text",
  rows,
  maxLength,
  required,
  placeholder,
  helperText,
  readOnly,
  error,
}: {
  label: string;
  name: keyof BusinessContextFormInput;
  value: string;
  as?: "input" | "textarea";
  type?: "text" | "url";
  rows?: number;
  maxLength: number;
  required?: boolean;
  placeholder?: string;
  helperText?: string;
  readOnly: boolean;
  error?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={readOnly ? undefined : name} className="text-small font-medium text-near-black">
        {label}
        {required ? <span className="ml-1 text-danger-strong">*</span> : null}
      </label>
      {readOnly ? (
        <p className="min-h-10 whitespace-pre-line break-words rounded-control border border-border-grey bg-soft-white px-3.5 py-2.5 text-body text-near-black">
          {value || <span className="text-muted-foreground">Not set</span>}
        </p>
      ) : as === "textarea" ? (
        <Textarea
          id={name}
          name={name}
          rows={rows}
          defaultValue={value}
          placeholder={placeholder}
          maxLength={maxLength}
          required={required}
          className={cn(error && "border-danger focus-visible:ring-danger/50")}
        />
      ) : (
        <Input
          id={name}
          name={name}
          type={type}
          defaultValue={value}
          placeholder={placeholder}
          maxLength={maxLength}
          required={required}
          className={cn(error && "border-danger focus-visible:ring-danger/50")}
        />
      )}
      {error ? (
        <p className="text-caption text-danger-strong">{error}</p>
      ) : helperText ? (
        <p className="text-caption text-muted-foreground">{helperText}</p>
      ) : null}
    </div>
  );
}

const initialState: SaveBusinessContextState = { error: null, success: null };

export function BusinessContextForm({
  clientId,
  role,
  context,
}: {
  clientId: string;
  role: EffectiveClientRole;
  context: ClientBusinessContext;
}) {
  const [activeTab, setActiveTab] = useState<TabId>("personal_profile");
  const [state, formAction, isPending] = useActionState(
    saveBusinessContextAction.bind(null, clientId),
    initialState,
  );
  const [validationErrors, setValidationErrors] = useState<
    Partial<Record<keyof BusinessContextFormInput, string>>
  >({});
  const isReadOnly = !canRoleManageClientSetup(role);

  useEffect(() => {
    if (!state.success) return;
    const timer = setTimeout(() => setValidationErrors({}), 0);
    return () => clearTimeout(timer);
  }, [state.success]);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    if (isReadOnly) return;
    const formData = new FormData(event.currentTarget);
    const rawData = Object.fromEntries(
      Object.keys(FIELD_TABS).map((field) => [
        field,
        (formData.get(field) as string) || "",
      ]),
    );
    const parsed = businessContextFormSchema.safeParse(rawData);
    if (parsed.success) {
      setValidationErrors({});
      return;
    }

    event.preventDefault();
    const errors: Partial<Record<keyof BusinessContextFormInput, string>> = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0] as keyof BusinessContextFormInput;
      errors[field] ??= issue.message;
    }
    setValidationErrors(errors);
    const firstField = Object.keys(errors)[0] as keyof BusinessContextFormInput;
    if (!firstField) return;
    setActiveTab(FIELD_TABS[firstField]);
    setTimeout(() => document.getElementById(firstField)?.focus(), 50);
  }

  const example = (index: 0 | 1 | 2) => context.founderVoiceExamples[index];

  return (
    <form action={formAction} noValidate onSubmit={handleSubmit} className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center rounded-full bg-surface-container-high px-2.5 py-0.5 text-caption font-semibold text-on-surface">
            Profile Revision #{context.profileRevision}
          </span>
          <span className="text-caption text-muted-foreground">
            Personal-brand-first context (company &amp; offer act as brand adjacency)
          </span>
        </div>
      </div>

      {isReadOnly ? (
        <p className="rounded-control border border-border-grey bg-soft-white px-3 py-2 text-small font-medium text-muted-foreground">
          Account Users can view Settings but cannot edit context profiles.
        </p>
      ) : null}

      <SegmentedNavigation items={TABS} activeId={activeTab} onChange={setActiveTab} />

      {/* Tab 1 (Default): Personal Brand */}
      <div hidden={activeTab !== "personal_profile"} className="flex flex-col gap-4">
        <SectionIntro
          icon={User}
          title="Personal Brand (Primary Identity)"
          description="Who you are, the intellectual territory you own, your audience layers, content pillars, and practitioner principles."
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FieldBlock
            label="Founder / Personal Brand Name"
            name="founderName"
            value={context.founderName ?? ""}
            placeholder="e.g. Jawad"
            maxLength={200}
            readOnly={isReadOnly}
            error={validationErrors.founderName}
          />
          <FieldBlock
            label="Role & Practitioner Background"
            name="roleAndWork"
            value={context.roleAndWork ?? ""}
            placeholder="e.g. Marketing systems practitioner, automation builder, agency operator"
            maxLength={2_000}
            helperText="What you personally build, test, manage, and operate."
            readOnly={isReadOnly}
            error={validationErrors.roleAndWork}
          />
        </div>
        <FieldBlock
          label="Core Positioning & Intellectual Territory"
          name="personalPositioning"
          value={context.personalPositioning ?? ""}
          as="textarea"
          rows={3}
          maxLength={2_000}
          placeholder="e.g. MARKETING × AI × AUTOMATION — Practitioner + Operator + Systems Thinker (tool-agnostic)."
          helperText="The worldview you want to be known for and why peers/operators follow you."
          readOnly={isReadOnly}
          error={validationErrors.personalPositioning}
        />
        <FieldBlock
          label="Audience Architecture (Core / Adjacent / Discovery)"
          name="personalReaders"
          value={context.personalReaders ?? ""}
          as="textarea"
          rows={3}
          maxLength={2_000}
          helperText="Practitioners, peers, founders, and broader discovery readers (broader than just company buyers)."
          readOnly={isReadOnly}
          error={validationErrors.personalReaders}
        />
        <FieldBlock
          label="Content Pillars (one per line)"
          name="contentPillars"
          value={toLines(context.contentPillars)}
          as="textarea"
          rows={5}
          maxLength={2_000}
          placeholder={"Performance Marketing\nCreative Strategy & AI Advertising\nAI & Emerging Technology\nAutomation & Business Systems\nCRM, Customer Journey & AI Agents"}
          helperText="Durable disciplines your personal brand covers. Used across Post Planning and Standalone Creation."
          readOnly={isReadOnly}
          error={validationErrors.contentPillars}
        />
        <FieldBlock
          label="Operating Principles & Core Beliefs"
          name="principles"
          value={context.principles ?? ""}
          as="textarea"
          rows={3}
          maxLength={2_000}
          placeholder="e.g. Principle → Strategy → System → Workflow → Tool. Practitioner-first: what actually happens in practice."
          helperText="Approved beliefs, practitioner worldview, and strong industry points of view."
          readOnly={isReadOnly}
          error={validationErrors.principles}
        />
      </div>

      {/* Tab 2: Voice & Style */}
      <div hidden={activeTab !== "personal_voice"} className="flex flex-col gap-5">
        <SectionIntro
          icon={Mic}
          title="Voice & Writing Style"
          description="Calibrate tone, cadence, phrases, and style-only reference samples."
        />
        <FieldBlock
          label="Voice style guide"
          name="voiceGuide"
          value={context.voiceGuide ?? ""}
          as="textarea"
          rows={4}
          maxLength={4_000}
          helperText="Style preferences, cadence, and formatting guidelines."
          readOnly={isReadOnly}
          error={validationErrors.voiceGuide}
        />
        <FieldBlock
          label="Your writing sample"
          name="founderVoiceSample"
          value={context.founderVoiceSample ?? ""}
          as="textarea"
          rows={4}
          maxLength={4_000}
          helperText="A representative post written in your authentic voice."
          readOnly={isReadOnly}
          error={validationErrors.founderVoiceSample}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FieldBlock
            label="Phrases to use"
            name="phrasesToUse"
            value={toLines(context.phrasesToUse)}
            as="textarea"
            rows={3}
            maxLength={2_000}
            helperText="One per line."
            readOnly={isReadOnly}
            error={validationErrors.phrasesToUse}
          />
          <FieldBlock
            label="Phrases to avoid"
            name="phrasesToAvoid"
            value={toLines(context.phrasesToAvoid)}
            as="textarea"
            rows={3}
            maxLength={2_000}
            helperText="One per line."
            readOnly={isReadOnly}
            error={validationErrors.phrasesToAvoid}
          />
        </div>
        <div className="flex flex-col gap-4">
          <div>
            <h4 className="text-small font-semibold text-near-black">Style-only inspiration examples</h4>
            <p className="mt-1 text-caption text-muted-foreground">
              Up to 3 style inspiration posts. Influences cadence only; never claims or facts.
            </p>
          </div>
          {([1, 2, 3] as const).map((number, index) => (
            <div key={number} className="grid grid-cols-1 gap-3 rounded-control border border-border-grey bg-soft-white p-3">
              <p className="text-caption font-medium uppercase tracking-wide text-muted-foreground">
                Inspiration example {number}
              </p>
              <FieldBlock
                label="Label"
                name={`voiceExample${number}Label`}
                value={example(index as 0 | 1 | 2)?.label ?? ""}
                maxLength={120}
                readOnly={isReadOnly}
                error={validationErrors[`voiceExample${number}Label`]}
              />
              <FieldBlock
                label="Post text"
                name={`voiceExample${number}Text`}
                value={example(index as 0 | 1 | 2)?.text ?? ""}
                as="textarea"
                rows={5}
                maxLength={6_000}
                readOnly={isReadOnly}
                error={validationErrors[`voiceExample${number}Text`]}
              />
              <FieldBlock
                label="Attribution URL (optional)"
                name={`voiceExample${number}Url`}
                value={example(index as 0 | 1 | 2)?.attributionUrl ?? ""}
                type="url"
                maxLength={2_000}
                readOnly={isReadOnly}
                error={validationErrors[`voiceExample${number}Url`]}
              />
            </div>
          ))}
        </div>
      </div>

      {/* Tab 3 (NEW): Visual & Design System */}
      <div hidden={activeTab !== "visual_design"} className="flex flex-col gap-4">
        <SectionIntro
          icon={Palette}
          title="Visual & Design System"
          description="Your brand colors, background theme, typography, and visual rules — injected directly into every Step 7 Graphic Design Brief prompt alongside your Visual Reference Library."
        />
        <FieldBlock
          label="Color palette & hex codes"
          name="designColorPalette"
          value={context.visualDesignSystem.colorPalette}
          as="textarea"
          rows={3}
          maxLength={1_000}
          placeholder="e.g. Base canvas: warm off-white #FAF9F6; Primary ink: deep charcoal #1A1A1E; Primary accent: signal orange #F5A623; Secondary muted slate: #64748B."
          helperText="Exact hex codes and how primary/accent colors should be balanced."
          readOnly={isReadOnly}
          error={validationErrors.designColorPalette}
        />
        <FieldBlock
          label="Background & canvas theme"
          name="designBackgroundTheme"
          value={context.visualDesignSystem.backgroundTheme}
          maxLength={600}
          placeholder="e.g. Warm matte editorial paper / clean off-white canvas with soft studio daylight (or dark obsidian #0B0D12)"
          helperText="Preferred background mood, lighting, and light vs. dark mode."
          readOnly={isReadOnly}
          error={validationErrors.designBackgroundTheme}
        />
        <FieldBlock
          label="Typography & font direction"
          name="designTypography"
          value={context.visualDesignSystem.typography}
          as="textarea"
          rows={2}
          maxLength={800}
          placeholder="e.g. Bold geometric sans-serif headlines (Inter / Sora / Neue Haas Grotesk) + crisp monospace micro-labels (JetBrains Mono)."
          helperText="Font pairing, weight, and label styling."
          readOnly={isReadOnly}
          error={validationErrors.designTypography}
        />
        <FieldBlock
          label="Visual aesthetic & art direction"
          name="designVisualAesthetic"
          value={context.visualDesignSystem.visualAesthetic}
          as="textarea"
          rows={3}
          maxLength={1_500}
          placeholder="e.g. Clean editorial illustrations, tactile physical metaphors, crisp system architecture diagrams, generous negative space, mobile-first legibility."
          helperText="Overall visual personality and illustration/diagram styles you love."
          readOnly={isReadOnly}
          error={validationErrors.designVisualAesthetic}
        />
        <FieldBlock
          label="Visual patterns to avoid"
          name="designAvoidVisuals"
          value={context.visualDesignSystem.avoidVisuals}
          as="textarea"
          rows={2}
          maxLength={1_000}
          placeholder="e.g. Generic heading + text + bulleted pointers + footer box cards, neon AI brain clichés, cheesy stock photos, watermarks, cluttered slides."
          helperText="Hard negative rules appended to every Graphic Design Brief prompt."
          readOnly={isReadOnly}
          error={validationErrors.designAvoidVisuals}
        />
      </div>

      {/* Tab 4: Company & Offer (Adjacency) */}
      <div hidden={activeTab !== "company_adjacency"} className="flex flex-col gap-4">
        <SectionIntro
          icon={Building2}
          title="Company & Offer (Brand Adjacency)"
          description="Operating context for your company (e.g. Avelune Collective). Used as proof, lessons, and natural brand adjacency — not to turn your personal feed into a company sales page."
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FieldBlock
            label="Company / Workspace name"
            name="name"
            value={context.name}
            maxLength={200}
            required
            readOnly={isReadOnly}
            error={validationErrors.name}
          />
          <FieldBlock
            label="Industry"
            name="industry"
            value={context.industry ?? ""}
            maxLength={200}
            readOnly={isReadOnly}
            error={validationErrors.industry}
          />
        </div>
        <FieldBlock
          label="What the company does"
          name="businessDescription"
          value={context.businessDescription ?? ""}
          as="textarea"
          rows={3}
          maxLength={4_000}
          helperText="Concise summary of the business and operating work."
          readOnly={isReadOnly}
          error={validationErrors.businessDescription}
        />
        <FieldBlock
          label="How to mention the company (Brand Adjacency rules)"
          name="businessMentions"
          value={context.businessMentions ?? ""}
          as="textarea"
          rows={3}
          maxLength={2_000}
          placeholder="e.g. Mention Avelune naturally as operating lessons, SOPs, and behind-the-scenes systems — never as constant sales pitches."
          helperText="When and how referencing your company or commercial offer is appropriate."
          readOnly={isReadOnly}
          error={validationErrors.businessMentions}
        />
        <FieldBlock
          label="Core buyer ICP"
          name="primaryIcp"
          value={context.primaryIcp ?? ""}
          as="textarea"
          rows={2}
          maxLength={2_000}
          helperText="Who buys the company's offer (used when drafting Commercial / Lead Gen posts)."
          readOnly={isReadOnly}
          error={validationErrors.primaryIcp}
        />
        <FieldBlock
          label="Main offer & key pain points"
          name="mainOffer"
          value={context.mainOffer ?? ""}
          as="textarea"
          rows={2}
          maxLength={2_000}
          helperText="Core service/product and deliverables."
          readOnly={isReadOnly}
          error={validationErrors.mainOffer}
        />
        <FieldBlock
          label="Buyer pain points"
          name="painPoints"
          value={context.painPoints ?? ""}
          as="textarea"
          rows={2}
          maxLength={2_000}
          readOnly={isReadOnly}
          error={validationErrors.painPoints}
        />

        <details className="rounded-control border border-border-subtle bg-soft-white p-3.5">
          <summary className="cursor-pointer text-small font-medium text-near-black">
            Optional deeper company &amp; commercial details
          </summary>
          <div className="mt-4 flex flex-col gap-4">
            <FieldBlock
              label="Delivery approach"
              name="deliveryApproach"
              value={context.deliveryApproach ?? ""}
              as="textarea"
              rows={2}
              maxLength={2_000}
              readOnly={isReadOnly}
              error={validationErrors.deliveryApproach}
            />
            <FieldBlock
              label="Business positioning"
              name="businessPositioning"
              value={context.businessPositioning ?? ""}
              as="textarea"
              rows={2}
              maxLength={2_000}
              readOnly={isReadOnly}
              error={validationErrors.businessPositioning}
            />
            <FieldBlock
              label="Audience understanding (optional)"
              name="audienceUnderstanding"
              value={context.audienceUnderstanding ?? ""}
              as="textarea"
              rows={2}
              maxLength={2_000}
              readOnly={isReadOnly}
              error={validationErrors.audienceUnderstanding}
            />
            <FieldBlock
              label="Commercial details (optional)"
              name="commercialDetails"
              value={context.commercialDetails ?? ""}
              as="textarea"
              rows={2}
              maxLength={2_000}
              readOnly={isReadOnly}
              error={validationErrors.commercialDetails}
            />
            <FieldBlock
              label="Buyer questions & doubts (optional)"
              name="questionsAndDoubts"
              value={context.questionsAndDoubts ?? ""}
              as="textarea"
              rows={2}
              maxLength={2_000}
              readOnly={isReadOnly}
              error={validationErrors.questionsAndDoubts}
            />
          </div>
        </details>
      </div>

      {/* Tab 5: Guardrails & Proof */}
      <div hidden={activeTab !== "guardrails"} className="flex flex-col gap-4">
        <SectionIntro
          icon={ShieldAlert}
          title="Guardrails, Proof & Boundaries"
          description="Approved factual proof, what the personal brand must never become, and banned subjects."
        />
        <FieldBlock
          label="Approved proof & evidence notes"
          name="approvedProof"
          value={toLines(context.approvedProof)}
          as="textarea"
          rows={5}
          maxLength={4_000}
          helperText="One item per line. Real approved metrics, results, client stories, or factual claims."
          readOnly={isReadOnly}
          error={validationErrors.approvedProof}
        />
        <FieldBlock
          label="What the brand must never become (Personal boundaries)"
          name="boundaries"
          value={context.boundaries ?? ""}
          as="textarea"
          rows={4}
          maxLength={2_000}
          placeholder="e.g. Never become a generic AI news/hype account, single-tool educator, generic marketing tips page, agency-growth guru, or Avelune sales channel."
          helperText="Identity guardrails, confidentiality limits, and sensitive disclosures."
          readOnly={isReadOnly}
          error={validationErrors.boundaries}
        />
        <FieldBlock
          label="Banned topics"
          name="bannedTopics"
          value={toLines(context.bannedTopics)}
          as="textarea"
          rows={3}
          maxLength={2_000}
          helperText="Topics, competitors, or claims the writer and research must avoid. One per line."
          readOnly={isReadOnly}
          error={validationErrors.bannedTopics}
        />
      </div>

      {state.error ? (
        <p role="alert" className="rounded-control bg-danger/10 px-3 py-2 text-small font-medium text-danger-strong">{state.error}</p>
      ) : null}
      {state.success ? (
        <p className="rounded-control bg-success/10 px-3 py-2 text-small font-medium text-success-strong">{state.success}</p>
      ) : null}
      {!isReadOnly ? (
        <Button type="submit" variant="brand" size="lg" disabled={isPending} className="self-start">
          {isPending ? "Saving..." : "Save Brand & Context"}
        </Button>
      ) : null}
    </form>
  );
}
