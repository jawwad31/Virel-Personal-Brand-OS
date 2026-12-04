"use client";

import {
  Briefcase,
  Building2,
  FileText,
  Palette,
  Plus,
  Target,
  Trash2,
  User,
  X,
  type LucideIcon,
} from "lucide-react";
import { useActionState, useState, type ReactNode } from "react";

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
  ICP_COMPANY_SIZES,
  ICP_SENIORITY_LEVELS,
  PAIN_POINT_FREQUENCIES,
  PAIN_POINT_URGENCIES,
  type IcpPainPoint,
} from "./schemas";

type SubTabId =
  | "personal_brand"
  | "company"
  | "ideal_client"
  | "offer"
  | "visual_design"
  | "profile_docs";

const SUB_TABS: SegmentedNavigationItem<SubTabId>[] = [
  { id: "personal_brand", label: "Personal Brand", icon: User },
  { id: "company", label: "Company", icon: Building2 },
  { id: "ideal_client", label: "Your Ideal Client", icon: Target },
  { id: "offer", label: "Your Offer", icon: Briefcase },
  { id: "visual_design", label: "Visual & Design System", icon: Palette },
  { id: "profile_docs", label: "Profile Docs", icon: FileText },
];

function splitInitialList(
  raw: string | string[] | null | undefined,
  delimiter: "newline" | "comma" = "newline",
): string[] {
  if (Array.isArray(raw)) {
    const cleaned = raw.map((v) => v.trim()).filter(Boolean);
    return cleaned.length > 0 ? cleaned : [""];
  }
  if (!raw || !raw.trim()) return [""];
  const parts =
    delimiter === "comma"
      ? raw.split(/[,\n]+/)
      : raw.split("\n");
  const cleaned = parts.map((v) => v.trim()).filter(Boolean);
  return cleaned.length > 0 ? cleaned : [""];
}

function RepeatableTextList({
  label,
  helperText,
  name,
  items,
  onChange,
  addLabel,
  placeholder,
  required,
  readOnly,
  maxItems = 15,
  maxLength = 300,
  joinWith = "\n",
}: {
  label: string;
  helperText?: string;
  name: string;
  items: string[];
  onChange: (next: string[]) => void;
  addLabel: string;
  placeholder: string;
  required?: boolean;
  readOnly: boolean;
  maxItems?: number;
  maxLength?: number;
  joinWith?: "\n" | ", ";
}) {
  const serialized = items
    .map((item) => item.trim())
    .filter(Boolean)
    .join(joinWith);

  function updateAt(index: number, value: string) {
    onChange(items.map((item, idx) => (idx === index ? value : item)));
  }

  function removeAt(index: number) {
    if (items.length <= 1) {
      onChange([""]);
      return;
    }
    onChange(items.filter((_, idx) => idx !== index));
  }

  function addRow() {
    if (items.length >= maxItems) return;
    onChange([...items, ""]);
  }

  return (
    <div className="flex flex-col gap-2">
      <input type="hidden" name={name} value={serialized} />
      <div>
        <span className="text-small font-medium text-near-black">
          {label}
          {required ? <span className="ml-1 text-danger-strong">*</span> : null}
        </span>
        {helperText ? (
          <p className="mt-0.5 text-caption text-muted-foreground">
            {helperText}
          </p>
        ) : null}
      </div>

      {readOnly ? (
        serialized ? (
          <ul className="flex flex-col gap-1.5">
            {items
              .map((item) => item.trim())
              .filter(Boolean)
              .map((item, idx) => (
                <li
                  key={idx}
                  className="rounded-control border border-border-grey bg-soft-white px-3.5 py-2 text-body text-near-black"
                >
                  {item}
                </li>
              ))}
          </ul>
        ) : (
          <p className="min-h-10 rounded-control border border-border-grey bg-soft-white px-3.5 py-2 text-body text-muted-foreground">
            Not set
          </p>
        )
      ) : (
        <div className="flex flex-col gap-2">
          {items.map((item, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <Input
                value={item}
                onChange={(e) => updateAt(idx, e.target.value)}
                placeholder={placeholder}
                maxLength={maxLength}
                aria-label={`${label} item ${idx + 1}`}
              />
              <button
                type="button"
                onClick={() => removeAt(idx)}
                aria-label={`Remove ${label} item ${idx + 1}`}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-control border border-border-grey bg-white text-muted-foreground transition-colors hover:border-danger/40 hover:bg-danger/5 hover:text-danger-strong"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ))}

          {items.length < maxItems ? (
            <div>
              <button
                type="button"
                onClick={addRow}
                className="inline-flex items-center gap-1.5 rounded-control border border-dashed border-brand-purple/50 bg-brand-purple/5 px-3.5 py-2 text-small font-medium text-link transition-colors hover:border-brand-purple hover:bg-brand-purple/10"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {addLabel}
              </button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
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

const SELECT_CLASS =
  "h-10 w-full rounded-control border border-border-grey bg-white px-3 text-body text-near-black focus:border-brand-purple focus:outline-none disabled:bg-soft-white disabled:text-muted-foreground";

function ColorRow({
  label,
  name,
  value,
  placeholder,
  fallbackSwatch,
  readOnly,
  onChange,
}: {
  label: string;
  name: string;
  value: string;
  placeholder: string;
  fallbackSwatch: string;
  readOnly: boolean;
  onChange: (next: string) => void;
}) {
  const isHex = /^#[0-9a-fA-F]{6}$/.test(value.trim());
  const swatchValue = isHex ? value.trim() : fallbackSwatch;

  return (
    <div className="grid grid-cols-[auto_150px_1fr] items-center gap-3">
      <label className="relative flex h-10 w-10 cursor-pointer items-center justify-center overflow-hidden rounded-control border border-border-grey bg-soft-white">
        <input
          type="color"
          aria-label={`${label} color picker`}
          disabled={readOnly}
          value={swatchValue}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="h-12 w-12 cursor-pointer border-0 bg-transparent p-0"
        />
      </label>
      <span className="text-small font-medium text-near-black">{label}</span>
      {readOnly ? (
        <p className="min-h-10 rounded-control border border-border-grey bg-soft-white px-3.5 py-2 text-body font-mono text-near-black">
          {value || <span className="text-muted-foreground">Not set</span>}
        </p>
      ) : (
        <Input
          id={name}
          name={name}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          maxLength={40}
          className="font-mono"
        />
      )}
    </div>
  );
}

const EMPTY_PAIN_POINT: IcpPainPoint = {
  problem: "",
  cost: "",
  frequency: "",
  urgency: "",
};

const INITIAL_SAVE_STATE: SaveBusinessContextState = {
  error: null,
  success: null,
};

export function BusinessContextForm({
  clientId,
  role,
  context,
  visualReferencesSlot,
  profileDocsSlot,
}: {
  clientId: string;
  role: EffectiveClientRole;
  context: ClientBusinessContext;
  visualReferencesSlot?: ReactNode;
  profileDocsSlot?: ReactNode;
}) {
  const canEdit = canRoleManageClientSetup(role);
  const readOnly = !canEdit;

  const [activeTab, setActiveTab] = useState<SubTabId>("personal_brand");

  // Controlled state for repeatable multi-item lists, character counters, color pickers, and pain points
  const [contentPillars, setContentPillars] = useState<string[]>(() =>
    splitInitialList(context.contentPillars, "newline"),
  );
  const [personalReadersList, setPersonalReadersList] = useState<string[]>(() =>
    splitInitialList(context.personalReaders, "newline"),
  );
  const [principlesList, setPrinciplesList] = useState<string[]>(() =>
    splitInitialList(context.principles, "newline"),
  );
  const [icpJobTitles, setIcpJobTitles] = useState<string[]>(() =>
    splitInitialList(context.structuredIcp.jobTitle, "comma"),
  );
  const [offerWhatsIncludedList, setOfferWhatsIncludedList] = useState<string[]>(
    () => splitInitialList(context.structuredOffer.whatsIncluded, "newline"),
  );
  const [designAvoidVisualsList, setDesignAvoidVisualsList] = useState<string[]>(
    () => splitInitialList(context.visualDesignSystem.avoidVisuals, "newline"),
  );

  const [icpMindset, setIcpMindset] = useState(context.structuredIcp.mindset);
  const [offerProprietaryProcess, setOfferProprietaryProcess] = useState(
    context.structuredOffer.proprietaryProcess,
  );
  const [painPoints, setPainPoints] = useState<IcpPainPoint[]>(() =>
    context.structuredIcp.painPoints.length > 0
      ? context.structuredIcp.painPoints
      : [{ ...EMPTY_PAIN_POINT }, { ...EMPTY_PAIN_POINT }],
  );

  const [primaryColor, setPrimaryColor] = useState(
    context.visualDesignSystem.primaryColor,
  );
  const [secondaryColor, setSecondaryColor] = useState(
    context.visualDesignSystem.secondaryColor,
  );
  const [accentColor, setAccentColor] = useState(
    context.visualDesignSystem.accentColor,
  );
  const [neutralBackground, setNeutralBackground] = useState(
    context.visualDesignSystem.neutralBackground ||
      context.visualDesignSystem.backgroundTheme,
  );

  const boundAction = saveBusinessContextAction.bind(null, clientId);
  const [state, formAction, isPending] = useActionState(
    boundAction,
    INITIAL_SAVE_STATE,
  );

  function updatePainPoint(
    index: number,
    field: keyof IcpPainPoint,
    value: string,
  ) {
    setPainPoints((prev) =>
      prev.map((item, idx) =>
        idx === index ? { ...item, [field]: value } : item,
      ),
    );
  }

  function addPainPoint() {
    if (painPoints.length >= 10) return;
    setPainPoints((prev) => [...prev, { ...EMPTY_PAIN_POINT }]);
  }

  function removePainPoint(index: number) {
    setPainPoints((prev) => prev.filter((_, idx) => idx !== index));
  }

  const showSaveBar = canEdit && activeTab !== "profile_docs";
  // Only ever says "not saved yet": it never claims the form is saved.
  const [edited, setEdited] = useState(false);

  return (
    <div className="flex flex-col gap-6">
      <SegmentedNavigation
        items={SUB_TABS}
        activeId={activeTab}
        onChange={setActiveTab}
      />

      {state.error ? (
        <p
          role="alert"
          className="rounded-control border border-danger/30 bg-danger/10 px-4 py-3 text-small text-danger-strong"
        >
          {state.error}
        </p>
      ) : null}
      {state.success ? (
        <p
          role="status"
          className="rounded-control border border-success/30 bg-success/10 px-4 py-3 text-small text-success-strong"
        >
          {state.success}
        </p>
      ) : null}

      <form
        action={formAction}
        onInput={() => setEdited(true)}
        onClickCapture={(event) => {
          // Adding or removing a list row changes the setup without an input event.
          if ((event.target as HTMLElement).closest('button[type="button"]')) setEdited(true);
        }}
        onSubmit={() => setEdited(false)}
        className="flex flex-col gap-6 [&_textarea]:max-h-[28rem] [&_textarea]:min-h-24 [&_textarea]:[field-sizing:content]"
      >
        <input
          type="hidden"
          name="icpPainPointsJson"
          value={JSON.stringify(painPoints)}
        />

        {/* 1. PERSONAL BRAND */}
        <section
          className={cn(
            "flex flex-col gap-5",
            activeTab !== "personal_brand" && "hidden",
          )}
        >
          <SectionIntro
            icon={User}
            title="Personal Brand"
            description="Who you are, what you stand for, who reads your content, and the content pillars Virel plans around."
          />

          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="founderName"
                className="text-small font-medium text-near-black"
              >
                Founder / Author name
              </label>
              <Input
                id="founderName"
                name="founderName"
                defaultValue={context.founderName ?? ""}
                readOnly={readOnly}
                maxLength={200}
                placeholder="e.g. Jawad"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="roleAndWork"
                className="text-small font-medium text-near-black"
              >
                Role &amp; real-world work
              </label>
              <Input
                id="roleAndWork"
                name="roleAndWork"
                defaultValue={context.roleAndWork ?? ""}
                readOnly={readOnly}
                maxLength={2_000}
                placeholder="e.g. Founder & Systems Architect building AI marketing operations"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="personalPositioning"
              className="text-small font-medium text-near-black"
            >
              Personal positioning &amp; point of view
            </label>
            <Textarea
              id="personalPositioning"
              name="personalPositioning"
              defaultValue={context.personalPositioning ?? ""}
              readOnly={readOnly}
              rows={3}
              maxLength={2_000}
              placeholder="What makes your perspective distinct? What do you build and believe?"
            />
          </div>

          <RepeatableTextList
            label="Content pillars"
            helperText="Add each content pillar as its own item. Virel plans your monthly clusters and posts around these."
            name="contentPillars"
            items={contentPillars}
            onChange={setContentPillars}
            addLabel="Add pillar"
            placeholder="e.g. AI & Automation Systems"
            readOnly={readOnly}
          />

          <div className="grid gap-6 md:grid-cols-2">
            <RepeatableTextList
              label="Personal readership (peers & practitioners)"
              helperText="Who reads your content beyond direct buyers?"
              name="personalReaders"
              items={personalReadersList}
              onChange={setPersonalReadersList}
              addLabel="Add reader group"
              placeholder="e.g. Digital marketing agency owners"
              readOnly={readOnly}
            />

            <RepeatableTextList
              label="Core operating principles"
              helperText="Beliefs and standards that guide your point of view."
              name="principles"
              items={principlesList}
              onChange={setPrinciplesList}
              addLabel="Add principle"
              placeholder="e.g. Practitioner-first, evidence over hype"
              readOnly={readOnly}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="businessMentions"
              className="text-small font-medium text-near-black"
            >
              How your company should appear in personal-brand posts
            </label>
            <Textarea
              id="businessMentions"
              name="businessMentions"
              defaultValue={context.businessMentions ?? ""}
              readOnly={readOnly}
              rows={2}
              maxLength={2_000}
              placeholder="e.g. Mention Avelune naturally as operating proof when relevant; keep ~85% of posts educational/authority."
            />
          </div>
        </section>

        {/* 2. COMPANY */}
        <section
          className={cn("flex flex-col gap-5", activeTab !== "company" && "hidden")}
        >
          <SectionIntro
            icon={Building2}
            title="Company"
            description="Your core business identity, operating reality, positioning, and messaging."
          />

          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="name"
                className="text-small font-medium text-near-black"
              >
                Business name <span className="text-danger-strong">*</span>
              </label>
              <Input
                id="name"
                name="name"
                required
                defaultValue={context.name}
                readOnly={readOnly}
                maxLength={200}
                placeholder="e.g. Avelune Collective"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="industry"
                className="text-small font-medium text-near-black"
              >
                Industry
              </label>
              <Input
                id="industry"
                name="industry"
                defaultValue={context.industry ?? ""}
                readOnly={readOnly}
                maxLength={200}
                placeholder="e.g. Performance Marketing & White-Label Fulfillment"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="businessDescription"
              className="text-small font-medium text-near-black"
            >
              Give me a complete picture of what you do{" "}
              <span className="text-danger-strong">*</span>
            </label>
            <p className="text-caption text-muted-foreground">
              Include: what you sell, how long you&apos;ve been doing it, current
              revenue, team size, delivery model.
            </p>
            <Textarea
              id="businessDescription"
              name="businessDescription"
              defaultValue={context.businessDescription ?? ""}
              readOnly={readOnly}
              rows={5}
              maxLength={5_000}
              placeholder="Describe what you sell, track record, team size, and delivery model..."
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="businessPositioning"
              className="text-small font-medium text-near-black"
            >
              Business positioning
            </label>
            <Textarea
              id="businessPositioning"
              name="businessPositioning"
              defaultValue={context.businessPositioning ?? ""}
              readOnly={readOnly}
              rows={4}
              maxLength={3_000}
              placeholder="How your company is positioned in the market and why clients pick you over alternatives..."
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="businessMessaging"
              className="text-small font-medium text-near-black"
            >
              Business Messaging
            </label>
            <Textarea
              id="businessMessaging"
              name="businessMessaging"
              defaultValue={context.businessMessaging ?? ""}
              readOnly={readOnly}
              rows={4}
              maxLength={3_000}
              placeholder="Core value propositions, key talking points, and proof-backed messaging pillars..."
            />
          </div>
        </section>

        {/* 3. YOUR IDEAL CLIENT */}
        <section
          className={cn(
            "flex flex-col gap-6",
            activeTab !== "ideal_client" && "hidden",
          )}
        >
          <SectionIntro
            icon={Target}
            title="Your Ideal Client"
            description="Every module output will be tailored to this exact person."
          />

          <div className="flex flex-col gap-4 rounded-card border border-border-grey bg-soft-white/50 p-4">
            <div>
              <h4 className="text-caption font-semibold uppercase tracking-wide text-link">
                ICP Demographics <span className="text-danger-strong">*</span>
              </h4>
              <p className="text-caption text-muted-foreground">
                Break down exactly who your ideal client is.
              </p>
            </div>

            <RepeatableTextList
              label="Job Title"
              helperText="Add each target job title as its own row."
              name="icpJobTitle"
              items={icpJobTitles}
              onChange={setIcpJobTitles}
              addLabel="Add job title"
              placeholder="e.g. Agency Owner"
              required
              readOnly={readOnly}
              joinWith=", "
            />

            <div className="grid gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="icpDepartment"
                  className="text-small font-medium text-near-black"
                >
                  Department
                </label>
                <Input
                  id="icpDepartment"
                  name="icpDepartment"
                  defaultValue={context.structuredIcp.department}
                  readOnly={readOnly}
                  maxLength={200}
                  placeholder="Executive / Leadership"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="icpIndustry"
                  className="text-small font-medium text-near-black"
                >
                  Industry <span className="text-danger-strong">*</span>
                </label>
                <Input
                  id="icpIndustry"
                  name="icpIndustry"
                  defaultValue={context.structuredIcp.industry}
                  readOnly={readOnly}
                  maxLength={300}
                  placeholder="Marketing & Advertising / Digital Marketing Agency"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="icpGeographicMarket"
                  className="text-small font-medium text-near-black"
                >
                  Geographic Market <span className="text-danger-strong">*</span>
                </label>
                <Input
                  id="icpGeographicMarket"
                  name="icpGeographicMarket"
                  defaultValue={context.structuredIcp.geographicMarket}
                  readOnly={readOnly}
                  maxLength={200}
                  placeholder="United States"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="icpSeniorityLevel"
                  className="text-small font-medium text-near-black"
                >
                  Seniority Level <span className="text-danger-strong">*</span>
                </label>
                <select
                  id="icpSeniorityLevel"
                  name="icpSeniorityLevel"
                  disabled={readOnly}
                  defaultValue={context.structuredIcp.seniorityLevel}
                  className={SELECT_CLASS}
                >
                  <option value="">Select seniority level</option>
                  {ICP_SENIORITY_LEVELS.filter(Boolean).map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="icpCompanySize"
                  className="text-small font-medium text-near-black"
                >
                  Company Size
                </label>
                <select
                  id="icpCompanySize"
                  name="icpCompanySize"
                  disabled={readOnly}
                  defaultValue={context.structuredIcp.companySize}
                  className={SELECT_CLASS}
                >
                  <option value="">Select company size</option>
                  {ICP_COMPANY_SIZES.filter(Boolean).map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="icpMindset"
                className="text-caption font-semibold uppercase tracking-wide text-link"
              >
                How do they think? What do they care about?{" "}
                <span className="text-danger-strong">*</span>
              </label>
              <span className="rounded-full border border-success/30 bg-success/10 px-2.5 py-0.5 text-caption text-success-strong">
                {icpMindset.length} characters
              </span>
            </div>
            <p className="text-caption text-muted-foreground">
              What keeps them up at night? What do they value? What are they
              skeptical of?
            </p>
            <Textarea
              id="icpMindset"
              name="icpMindset"
              value={icpMindset}
              onChange={(e) => setIcpMindset(e.target.value)}
              readOnly={readOnly}
              rows={5}
              maxLength={4_000}
              placeholder="Describe how they think, what they value, and what they worry about..."
            />
          </div>

          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-caption font-semibold uppercase tracking-wide text-link">
                  What problems are they dealing with?{" "}
                  <span className="text-danger-strong">*</span>
                </h4>
                <p className="text-caption text-muted-foreground">
                  Add at least 2 pain points. Be specific about impact.
                </p>
              </div>
              {!readOnly ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={painPoints.length >= 10}
                  onClick={addPainPoint}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" /> Add pain point
                </Button>
              ) : null}
            </div>

            <div className="flex flex-col gap-4">
              {painPoints.map((point, index) => (
                <div
                  key={index}
                  className="flex flex-col gap-3 rounded-card border border-border-grey bg-soft-white/50 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-caption font-semibold uppercase tracking-wide text-link">
                      Pain Point {index + 1}
                    </span>
                    {!readOnly && painPoints.length > 1 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => removePainPoint(index)}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />{" "}
                        Remove
                      </Button>
                    ) : null}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-small font-medium text-near-black">
                      What&apos;s the problem?{" "}
                      <span className="text-danger-strong">*</span>
                    </label>
                    <Input
                      value={point.problem}
                      onChange={(e) =>
                        updatePainPoint(index, "problem", e.target.value)
                      }
                      readOnly={readOnly}
                      maxLength={1_000}
                      placeholder="Describe the core operational or business problem..."
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-small font-medium text-near-black">
                      What does this cost them? (money, time, reputation)
                    </label>
                    <Textarea
                      value={point.cost}
                      onChange={(e) =>
                        updatePainPoint(index, "cost", e.target.value)
                      }
                      readOnly={readOnly}
                      rows={3}
                      maxLength={1_500}
                      placeholder="Lost revenue, delayed onboarding, overworked team, churn risk..."
                    />
                  </div>

                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <label className="text-small font-medium text-near-black">
                        How often does this happen?
                      </label>
                      <select
                        disabled={readOnly}
                        value={point.frequency}
                        onChange={(e) =>
                          updatePainPoint(index, "frequency", e.target.value)
                        }
                        className={SELECT_CLASS}
                      >
                        <option value="">Select frequency</option>
                        {PAIN_POINT_FREQUENCIES.filter(Boolean).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label className="text-small font-medium text-near-black">
                        How urgent is this?
                      </label>
                      <select
                        disabled={readOnly}
                        value={point.urgency}
                        onChange={(e) =>
                          updatePainPoint(index, "urgency", e.target.value)
                        }
                        className={SELECT_CLASS}
                      >
                        <option value="">Select urgency</option>
                        {PAIN_POINT_URGENCIES.filter(Boolean).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 4. YOUR OFFER */}
        <section
          className={cn("flex flex-col gap-5", activeTab !== "offer" && "hidden")}
        >
          <SectionIntro
            icon={Briefcase}
            title="Your Offer"
            description="The more specific you are, the more powerful your commercial and authority outputs."
          />

          <div className="flex flex-col gap-4">
            <h4 className="text-caption font-semibold uppercase tracking-wide text-link">
              What exactly are you selling?{" "}
              <span className="text-danger-strong">*</span>
            </h4>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="offerWhatClientGets"
                className="text-small font-medium text-near-black"
              >
                What does the client actually get?{" "}
                <span className="text-danger-strong">*</span>
              </label>
              <Textarea
                id="offerWhatClientGets"
                name="offerWhatClientGets"
                defaultValue={context.structuredOffer.whatClientGets}
                readOnly={readOnly}
                rows={4}
                maxLength={3_000}
                placeholder="Concrete deliverable, outcome, or managed service the client receives..."
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="offerHowDelivered"
                className="text-small font-medium text-near-black"
              >
                How is it delivered? <span className="text-danger-strong">*</span>
              </label>
              <Textarea
                id="offerHowDelivered"
                name="offerHowDelivered"
                defaultValue={context.structuredOffer.howDelivered}
                readOnly={readOnly}
                rows={4}
                maxLength={3_000}
                placeholder="Communication cadence, activation per client account, async vs meetings..."
              />
            </div>

            <RepeatableTextList
              label="What's included?"
              helperText="Add each included service, channel, or deliverable as its own row."
              name="offerWhatsIncluded"
              items={offerWhatsIncludedList}
              onChange={setOfferWhatsIncludedList}
              addLabel="Add deliverable"
              placeholder="e.g. Google Ads Management: search campaigns, keyword strategy, bidding, and reporting"
              readOnly={readOnly}
              maxLength={600}
            />

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="offerGuarantees"
                className="text-small font-medium text-near-black"
              >
                Guarantees or risk reversal
              </label>
              <Textarea
                id="offerGuarantees"
                name="offerGuarantees"
                defaultValue={context.structuredOffer.guarantees}
                readOnly={readOnly}
                rows={3}
                maxLength={2_000}
                placeholder="e.g. 14-Day Free Fulfillment Trial, performance guarantees, flexible terms..."
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="offerPricingStructure"
                className="text-small font-medium text-near-black"
              >
                Pricing structure <span className="text-danger-strong">*</span>
              </label>
              <Textarea
                id="offerPricingStructure"
                name="offerPricingStructure"
                defaultValue={context.structuredOffer.pricingStructure}
                readOnly={readOnly}
                rows={4}
                maxLength={5_000}
                placeholder="Currency, monthly retainers, per-account pricing, setup fees..."
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="offerProprietaryProcess"
                className="text-caption font-semibold uppercase tracking-wide text-link"
              >
                What&apos;s your proprietary process, framework, or system?{" "}
                <span className="text-danger-strong">*</span>
              </label>
              <span className="rounded-full border border-success/30 bg-success/10 px-2.5 py-0.5 text-caption text-success-strong">
                {offerProprietaryProcess.length} characters
              </span>
            </div>
            <p className="text-caption text-muted-foreground">
              Give it a name. Explain how it works. This is what makes you
              different.
            </p>
            <Textarea
              id="offerProprietaryProcess"
              name="offerProprietaryProcess"
              value={offerProprietaryProcess}
              onChange={(e) => setOfferProprietaryProcess(e.target.value)}
              readOnly={readOnly}
              rows={6}
              maxLength={4_000}
              placeholder="Name your framework and break down the steps..."
            />
          </div>
        </section>

        {/* 5. VISUAL & DESIGN SYSTEM */}
        <section
          className={cn(
            "flex flex-col gap-6",
            activeTab !== "visual_design" && "hidden",
          )}
        >
          <SectionIntro
            icon={Palette}
            title="Visual & Design System"
            description="Your brand colors, typography, and visual style injected directly into Step 7 Graphic Design Brief prompts."
          />

          <div className="flex flex-col gap-4 rounded-card border border-border-grey bg-soft-white/50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-caption font-semibold uppercase tracking-wide text-link">
                Brand Colors{" "}
                <span className="font-normal normal-case text-muted-foreground">
                  (Optional)
                </span>
              </h4>
              <span className="text-caption text-muted-foreground">
                Leave blank — AI will design from scratch
              </span>
            </div>

            <div className="flex flex-col gap-3">
              <ColorRow
                label="Primary"
                name="designPrimaryColor"
                value={primaryColor}
                placeholder="#7C3AED"
                fallbackSwatch="#7C3AED"
                readOnly={readOnly}
                onChange={setPrimaryColor}
              />
              <ColorRow
                label="Secondary"
                name="designSecondaryColor"
                value={secondaryColor}
                placeholder="#A78BFA"
                fallbackSwatch="#A78BFA"
                readOnly={readOnly}
                onChange={setSecondaryColor}
              />
              <ColorRow
                label="Accent / CTA"
                name="designAccentColor"
                value={accentColor}
                placeholder="#10B981"
                fallbackSwatch="#10B981"
                readOnly={readOnly}
                onChange={setAccentColor}
              />
              <ColorRow
                label="Neutral / Background"
                name="designNeutralBackground"
                value={neutralBackground}
                placeholder="#0A0A1A"
                fallbackSwatch="#0A0A1A"
                readOnly={readOnly}
                onChange={setNeutralBackground}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="designTypography"
              className="text-caption font-semibold uppercase tracking-wide text-link"
            >
              Typography{" "}
              <span className="font-normal normal-case text-muted-foreground">
                (Optional)
              </span>
            </label>
            <Textarea
              id="designTypography"
              name="designTypography"
              defaultValue={context.visualDesignSystem.typography}
              readOnly={readOnly}
              rows={3}
              maxLength={4_000}
              placeholder="e.g. Headlines: Montserrat Bold, Body: Inter Regular, Labels: JetBrains Mono"
            />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="designVisualAesthetic"
                className="text-small font-medium text-near-black"
              >
                Visual aesthetic / style (Optional)
              </label>
              <Textarea
                id="designVisualAesthetic"
                name="designVisualAesthetic"
                defaultValue={context.visualDesignSystem.visualAesthetic}
                readOnly={readOnly}
                rows={5}
                maxLength={8_000}
                placeholder="e.g. Editorial diagrams, crisp technical schematics, subtle dark matte surfaces, high whitespace."
              />
            </div>

            <RepeatableTextList
              label="Visuals to avoid (Optional)"
              helperText="Add any visual clichés or layouts you want Step 7 Graphic Design Briefs to never suggest."
              name="designAvoidVisuals"
              items={designAvoidVisualsList}
              onChange={setDesignAvoidVisualsList}
              addLabel="Add visual to avoid"
              placeholder="e.g. Generic glowing AI brains"
              readOnly={readOnly}
            />
          </div>
        </section>

        {showSaveBar ? (
          <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-3 border-t border-border-subtle bg-white py-3">
            <p role="status" className="text-small text-muted-foreground">
              {isPending ? "" : edited ? "Unsaved changes" : state.error ? "Not saved. See the message at the top." : ""}
            </p>
            <Button type="submit" variant="brand" disabled={isPending}>
              {isPending ? "Saving…" : "Save setup"}
            </Button>
          </div>
        ) : null}
      </form>

      {/* Embedded Visual Reference Library (kept outside <form> to avoid nested forms) */}
      {activeTab === "visual_design" && visualReferencesSlot ? (
        <div className="border-t border-border-grey pt-6">
          <div className="mb-4">
            <h3 className="text-body font-semibold text-near-black">
              Visual Reference Library
            </h3>
            <p className="mt-0.5 text-small text-muted-foreground">
              Upload graphics whose composition and visual storytelling you want
              Step 7 Graphic Design Brief prompts to emulate alongside your
              Brand Colors and Typography.
            </p>
          </div>
          {visualReferencesSlot}
        </div>
      ) : null}

      {/* 6. PROFILE DOCS (kept outside <form> to avoid nested forms) */}
      {activeTab === "profile_docs" && profileDocsSlot ? (
        <section className="flex flex-col gap-4">
          <SectionIntro
            icon={FileText}
            title="Profile Reference Documents"
            description="Upload your Personal Brand Strategy or long-term strategy briefs. Virel automatically loads Profile Reference documents during Monthly Calendar Generation, Post Planning, and Drafting."
          />
          {profileDocsSlot}
        </section>
      ) : null}
    </div>
  );
}
