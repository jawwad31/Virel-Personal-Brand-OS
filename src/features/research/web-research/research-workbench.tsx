"use client";

import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  AddToCalendarDialog,
  type CalendarEntryChoice,
} from "@/features/calendar/add-to-calendar-dialog";
import {
  OPPORTUNITY_ACTIONS,
  OPPORTUNITY_ACTION_LABELS,
  OPPORTUNITY_STATUS_LABELS,
  RESEARCH_LENS_LABELS,
  RESEARCH_PROVENANCE_LABELS,
  VERIFICATION_VERDICT_LABELS,
  type BriefingView,
  type Candidate,
  type Evidence,
  type OpportunityAction,
  type OpportunityActionStatus,
  type ResearchSettings,
} from "./contracts";
import { formatUtcDateTime } from "@/lib/format/date";
import { failureReason } from "./failure-reason";

async function send(clientId: string, action: string, input: unknown) {
  const response = await fetch(`/api/client/${clientId}/web-research`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, input }),
  });
  const result = await response.json();
  if (!response.ok || !result.success)
    throw new Error(result.error?.message ?? "Could not complete this action.");
  return result.data;
}
const outcomes: Record<string, string> = {
  running: "Running",
  success: "Briefing ready",
  empty: "No evidence-backed findings",
  partial: "Partial coverage",
  failed: "Research failed",
  not_configured: "Provider setup required",
};
function EvidenceLink({
  source,
  fetchedAt,
}: {
  source: Evidence;
  fetchedAt?: string;
}) {
  return (
    <li className="min-w-0 space-y-1 text-small">
      <a
        href={source.url}
        target="_blank"
        rel="noopener noreferrer"
        className="break-words text-link underline underline-offset-2"
      >
        {source.title}
      </a>
      <p className="break-words text-caption text-muted-foreground">
        {source.sourceKind} source · {new URL(source.url).hostname}
      </p>
      <p className="text-caption text-muted-foreground">
        Published: {source.publishedOn ?? "unknown"} · Announced:{" "}
        {source.announcedOn ?? "unknown"} · Effective:{" "}
        {source.effectiveOn ?? "unknown"}
      </p>
      {fetchedAt ? (
        <p className="text-caption text-muted-foreground">
          Fetched: {formatUtcDateTime(fetchedAt)}
        </p>
      ) : null}
      {source.excerpt ? (
        <details className="text-caption text-muted-foreground">
          <summary className="cursor-pointer">
            Supporting passage (found on the page)
          </summary>
          <p className="whitespace-pre-wrap">{source.excerpt}</p>
        </details>
      ) : null}
      {source.dateEvidence ? (
        <details className="text-caption text-muted-foreground">
          <summary className="cursor-pointer">Reported date evidence</summary>
          <p className="whitespace-pre-wrap">{source.dateEvidence}</p>
        </details>
      ) : null}
    </li>
  );
}

/**
 * Web research. The list shows one saved prompt, the schedule and the briefings;
 * ?briefing=ID opens one briefing on its own page. The tab strip and the imported
 * sources arrive as `tabsSlot` and `sourcesSlot` and render only on the list.
 */
export function ResearchWorkbench({
  clientId,
  settings,
  briefings,
  canManage,
  canCreatePosts,
  createPostsReason,
  canSave,
  saveReason,
  canAddToCalendar,
  addToCalendarReason,
  providerConfigured,
  openBriefingId,
  promptsSlot,
  scheduleSlot,
  sourcesSlot,
  tabsSlot,
}: {
  clientId: string;
  settings: ResearchSettings | null;
  briefings: BriefingView[];
  canManage: boolean;
  /** Create post needs both Manage ideas and Draft posts. */
  canCreatePosts: boolean;
  /** One-line reason shown beside a disabled "Create post" control. */
  createPostsReason?: string | null;
  /** Save to Content Bank needs the research contribution capability. */
  canSave: boolean;
  saveReason?: string | null;
  /** Add to Calendar needs Manage ideas. */
  canAddToCalendar: boolean;
  addToCalendarReason?: string | null;
  providerConfigured: boolean;
  openBriefingId?: string;
  /** Multi-prompt manager slot shown on the research workbench list. */
  promptsSlot?: ReactNode;
  scheduleSlot?: ReactNode;
  /** Imported article links that web research may also read; plain section, not hidden. */
  sourcesSlot?: ReactNode;
  /** The Web research / RSS feeds / Run history tab strip, shown under the header on the list. */
  tabsSlot?: ReactNode;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(settings);
  const [prompt, setPrompt] = useState(settings?.prompt ?? "");
  const [lookbackDays, setLookbackDays] = useState(settings?.lookbackDays ?? 7);
  const [useProfileContext, setUseProfileContext] = useState(
    settings?.useProfileContext ?? false,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Findings saved during this visit; the server list covers the rest after a refresh.
  const [savedNow, setSavedNow] = useState<Record<string, string>>({});
  const [actionStatusNow, setActionStatusNow] = useState<
    Record<string, OpportunityActionStatus>
  >({});
  const [queuedActions, setQueuedActions] = useState<
    Record<string, OpportunityAction>
  >({});
  const [calendarEntry, setCalendarEntry] = useState<CalendarEntryChoice | null>(
    null,
  );
  const runKey = useRef<{ revision: number; key: string } | null>(null);
  const dirty =
    !!saved &&
    (prompt !== saved.prompt ||
      lookbackDays !== saved.lookbackDays ||
      useProfileContext !== saved.useProfileContext);
  const active = briefings.some((b) => b.outcome === "running");
  const openBriefing = openBriefingId
    ? (briefings.find((b) => b.id === openBriefingId) ?? null)
    : null;
  const briefingMissing = !!openBriefingId && !openBriefing;
  async function perform(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setError(null);
    setMessage(null);
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not complete this action. Refresh and try again.",
      );
    } finally {
      setBusy(null);
    }
  }
  async function save() {
    if (!saved) return null;
    const data = await send(clientId, "save", {
      prompt,
      lookbackDays,
      useProfileContext,
      expectedRevision: saved.revision,
    });
    const next = {
      prompt,
      lookbackDays,
      useProfileContext,
      revision: data.revision,
    };
    setSaved(next);
    runKey.current = null;
    return next;
  }
  async function run(revision: number) {
    if (runKey.current?.revision !== revision)
      runKey.current = { revision, key: crypto.randomUUID() };
    const result = await send(clientId, "run", {
      expectedRevision: revision,
      requestKey: runKey.current.key,
    });
    runKey.current = null;
    setMessage(outcomes[result.outcome] ?? "Research saved.");
  }
  // When the Multi-Prompt Manager is active, its Run / Run consolidated controls replace
  // the legacy single-prompt Run button in the page header.
  const runNowAction =
    promptsSlot ? undefined : canManage && saved && !openBriefing ? (
      <Button
        variant="brand"
        disabled={!!busy || active || dirty || !saved.revision}
        onClick={() => perform("run", () => run(saved.revision))}
      >
        {busy === "run" ? "Researching…" : "Run web research"}
      </Button>
    ) : !canManage && !openBriefing ? (
      // Members see the control, disabled: only an account admin may run research.
      <Button variant="brand" disabled>
        Run web research
      </Button>
    ) : undefined;
  return (
    <div className="space-y-6">
      <PageHeader
        {...(openBriefing
          ? {
              breadcrumb: [
                {
                  label: "Research",
                  href: `/client/${clientId}/research?tab=briefings`,
                },
                {
                  label:
                    openBriefing.findings[0]?.title ??
                    outcomes[openBriefing.outcome],
                },
              ],
            }
          : { title: "Research" })}
        description={
          openBriefing
            ? "Review the evidence and save the findings you want. Nothing is used until you choose it."
            : "Run your saved prompts, review what they find, and save what you want to the Content Bank."
        }
        action={runNowAction}
      />
      {!openBriefing ? tabsSlot : null}
      {!openBriefing ? promptsSlot : null}
      {!openBriefing && !promptsSlot && canManage && saved ? (
        <Card>
          <CardHeader>
            <CardTitle>Saved research prompt</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-small text-muted-foreground">
              Choose what to research.{" "}
              {saved.revision
                ? `Saved version ${saved.revision}.`
                : "Save this starter prompt before your first run."}{" "}
              {dirty
                ? "You have unsaved edits."
                : "Your editor matches the saved prompt."}
            </p>
            <label
              htmlFor="web-research-prompt"
              className="block text-small font-medium"
            >
              Research instructions
            </label>
            <Textarea
              id="web-research-prompt"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={9}
              maxLength={12000}
              disabled={!!busy}
            />
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-small">
                Look back
                <input
                  aria-label="Research lookback in days"
                  type="number"
                  min={1}
                  max={30}
                  value={lookbackDays}
                  disabled={!!busy}
                  onChange={(e) => setLookbackDays(Number(e.target.value))}
                  className="h-[38px] w-16 rounded-control border border-border-grey bg-white px-2 py-1"
                />{" "}
                days
              </label>
              <label className="flex items-center gap-2 text-small">
                <input
                  type="checkbox"
                  checked={useProfileContext}
                  disabled={!!busy}
                  onChange={(e) => setUseProfileContext(e.target.checked)}
                />{" "}
                Use profile context
              </label>
            </div>
            <p className="text-caption text-muted-foreground">
              Profile context is optional and starts off. When off, research
              follows your prompt independently. A period specified in your
              prompt takes precedence over the lookback setting.
            </p>
            {!providerConfigured ? (
              <p className="text-small text-warning-strong">
                Web research needs provider setup. You can save settings now.
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={!!busy || (!dirty && saved.revision > 0)}
                onClick={() =>
                  perform("save", async () => {
                    await save();
                    setMessage("Research settings saved.");
                  })
                }
              >
                {busy === "save" ? "Saving…" : "Save prompt"}
              </Button>
              {dirty || !saved.revision ? (
                <Button
                  disabled={!!busy || active}
                  onClick={() =>
                    perform("save_run", async () => {
                      const next = await save();
                      if (next) await run(next.revision);
                    })
                  }
                >
                  {busy === "save_run"
                    ? "Saving and researching…"
                    : "Save and run"}
                </Button>
              ) : null}
              {dirty ? (
                <Button
                  variant="ghost"
                  disabled={!!busy}
                  onClick={() => {
                    setPrompt(saved.prompt);
                    setLookbackDays(saved.lookbackDays);
                    setUseProfileContext(saved.useProfileContext);
                  }}
                >
                  Discard edits
                </Button>
              ) : null}
            </div>
            <p className="text-caption text-muted-foreground">
              Each run is bounded to six search actions and 90 seconds of
              provider time. Coverage may be partial. Running research does not
              create posts.
            </p>
          </CardContent>
        </Card>
      ) : !openBriefing ? (
        <p className="text-small text-muted-foreground">
          You cannot run web research. Account admins manage the private research
          prompt and run it. You can review the saved findings below.
        </p>
      ) : null}
      {!openBriefing ? scheduleSlot : null}
      {error ? (
        <p role="alert" className="text-small text-danger-strong">
          {error}
        </p>
      ) : null}
      {message || busy ? (
        <p role="status" aria-live="polite" className="text-small">
          {busy
            ? "Working… Keep this page open for the result."
            : message}
        </p>
      ) : null}
      {active ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-small">A research run is in progress.</p>
          <Button variant="outline" onClick={() => router.refresh()}>
            Refresh results
          </Button>
        </div>
      ) : null}
      {briefingMissing ? (
        <p role="alert" className="text-small text-danger-strong">
          That briefing is not available. Showing all briefings.
        </p>
      ) : null}
      {openBriefing ? (
        <Card id={`briefing-${openBriefing.id}`}>
          <CardHeader>
            <CardTitle>{outcomes[openBriefing.outcome]}</CardTitle>
            <p className="text-caption text-muted-foreground">
              {formatUtcDateTime(openBriefing.created_at)} · Prompt
              version {openBriefing.revision} ·{" "}
              {openBriefing.candidate_count} candidate sources
            </p>
          </CardHeader>
          <CardContent className="space-y-5">
            {openBriefing.summary &&
            /(?:Channel 3 collector|Lens mix:|Topics searched:)/.test(openBriefing.summary) ? (
              <div className="rounded-control border border-border-subtle bg-soft-white px-4 py-3 text-small text-near-black">
                <p className="text-caption font-semibold text-muted-foreground">
                  Run notes
                </p>
                <p className="mt-1 whitespace-pre-wrap">{openBriefing.summary}</p>
              </div>
            ) : null}
            {openBriefing.outcome === "failed" ? (
              <div className="space-y-1">
                <p className="text-small font-medium text-danger-strong">
                  This run did not complete.
                </p>
                <p className="text-small text-danger-strong">
                  {failureReason(openBriefing.error_code)} Any retained
                  candidate evidence is shown below.
                </p>
              </div>
            ) : null}
            {openBriefing.outcome === "not_configured" ? (
              <p className="text-small text-warning-strong">
                Web research is not configured. This was not an empty successful
                search.
              </p>
            ) : null}
            {openBriefing.coverage_gaps.length ? (
              <div className="rounded-control bg-soft-white p-3">
                <p className="text-small font-medium">
                  Coverage and uncertainty
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-small">
                  {openBriefing.coverage_gaps.map((gap, i) => (
                    <li key={i}>{gap}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {Object.keys(queuedActions).length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-link/30 bg-soft-white px-4 py-3">
                <p className="text-small font-medium">
                  {Object.keys(queuedActions).length} opportunity action
                  {Object.keys(queuedActions).length === 1 ? "" : "s"} queued
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!!busy}
                    onClick={() => setQueuedActions({})}
                  >
                    Clear selection
                  </Button>
                  <Button
                    size="sm"
                    variant="brand"
                    disabled={!!busy}
                    onClick={() =>
                      perform("batch_actions", async () => {
                        const items = Object.entries(queuedActions).map(
                          ([findingId, action]) => ({
                            findingId,
                            action,
                            idempotencyKey: `${findingId}:${action}:${Date.now()}`,
                          }),
                        );
                        const data = (await send(
                          clientId,
                          "opportunity_actions",
                          { items },
                        )) as {
                          processed: Array<{
                            findingId: string;
                            status: OpportunityActionStatus;
                            entryId?: string | null;
                          }>;
                        };
                        for (const p of data.processed) {
                          setActionStatusNow((prev) => ({
                            ...prev,
                            [p.findingId]: p.status,
                          }));
                          if (p.entryId) {
                            setSavedNow((prev) => ({
                              ...prev,
                              [p.findingId]: p.entryId!,
                            }));
                          }
                        }
                        setQueuedActions({});
                        setMessage(
                          `Applied ${data.processed.length} opportunity action${data.processed.length === 1 ? "" : "s"}.`,
                        );
                      })
                    }
                  >
                    {busy === "batch_actions"
                      ? "Applying…"
                      : `Apply ${Object.keys(queuedActions).length} action${Object.keys(queuedActions).length === 1 ? "" : "s"}`}
                  </Button>
                </div>
              </div>
            ) : null}
            {openBriefing.findings.length > 2 ? (
              <nav aria-label="Findings in this briefing" className="rounded-control bg-soft-white px-4 py-3">
                <p className="text-small font-medium">{openBriefing.findings.length} findings</p>
                <ol className="mt-1 list-decimal pl-5 text-small">
                  {openBriefing.findings.map((finding) => (
                    <li key={finding.id}>
                      <a href={`#finding-${finding.id}`} className="inline-block break-words py-1 text-link hover:underline">
                        {finding.title}
                      </a>
                    </li>
                  ))}
                </ol>
              </nav>
            ) : null}
            {openBriefing.findings.map((finding, index) => {
              const effectiveStatus =
                actionStatusNow[finding.id] ?? finding.action_status ?? "pending";
              const refDate = openBriefing.created_at.slice(0, 10).replace(/-/g, "");
              const refId = `F-${refDate}-${String(index + 1).padStart(3, "0")}`;
              return (
              <article
                key={finding.id}
                id={`finding-${finding.id}`}
                className="min-w-0 scroll-mt-20 space-y-3 rounded-control border border-border-grey p-4"
              >
                <div className="flex items-start gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="font-mono text-caption text-muted-foreground">
                      {refId}
                      {finding.promptKey ? ` · ${finding.promptKey}` : ""}
                    </p>
                    <h3 className="min-w-0 break-words text-body font-medium">
                      {finding.title}
                    </h3>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {finding.primaryLens ? (
                        <Badge variant="accent-purple">
                          {RESEARCH_LENS_LABELS[finding.primaryLens]}
                        </Badge>
                      ) : null}
                      {finding.provenance ? (
                        <Badge variant="info">
                          {RESEARCH_PROVENANCE_LABELS[finding.provenance]}
                        </Badge>
                      ) : null}
                      {finding.verificationVerdict ? (
                        <Badge
                          variant={
                            finding.verificationVerdict === "supported"
                              ? "success"
                              : finding.verificationVerdict === "contradicted" ||
                                  finding.verificationVerdict === "unsupported"
                                ? "danger"
                                : "warning"
                          }
                        >
                          {VERIFICATION_VERDICT_LABELS[finding.verificationVerdict]}
                        </Badge>
                      ) : null}
                      <Badge
                        variant={
                          finding.category === "confirmed_change" ? "success" : "neutral"
                        }
                      >
                        {finding.category === "confirmed_change"
                          ? "Confirmed change"
                          : "Trend or analysis"}
                      </Badge>
                      <Badge variant="outline">{finding.confidence} confidence</Badge>
                      <Badge
                        variant={finding.novelty === "follow_up" ? "info" : "outline"}
                      >
                        {finding.novelty === "follow_up"
                          ? "Follow-up with new facts"
                          : finding.novelty === "repeated"
                            ? "Already reported"
                            : "New"}
                      </Badge>
                      {effectiveStatus !== "pending" ? (
                        <Badge
                          variant={
                            effectiveStatus === "rejected"
                              ? "danger"
                              : effectiveStatus === "produce_now" ||
                                  effectiveStatus === "calendar_candidate"
                                ? "accent-orange"
                                : "success"
                          }
                        >
                          {OPPORTUNITY_STATUS_LABELS[effectiveStatus]}
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                </div>
                <p className="whitespace-pre-wrap text-small">
                  <strong>What changed: </strong>
                  {finding.whatChanged}
                </p>
                {finding.previousState ? (
                  <p className="whitespace-pre-wrap text-small">
                    <strong>What was true before: </strong>
                    {finding.previousState}
                  </p>
                ) : null}
                {finding.audience ? (
                  <p className="whitespace-pre-wrap text-small">
                    <strong>Who it affects: </strong>
                    {finding.audience}
                  </p>
                ) : null}
                <p className="whitespace-pre-wrap text-small">
                  <strong>Why it matters: </strong>
                  {finding.whyItMatters}
                </p>
                <p className="whitespace-pre-wrap text-small">
                  <strong>Suggested action (our recommendation): </strong>
                  {finding.agencyAction}
                </p>
                {finding.limitations ? (
                  <p className="whitespace-pre-wrap text-small">
                    <strong>Limits and uncertainty: </strong>
                    {finding.limitations}
                  </p>
                ) : null}
                <p className="whitespace-pre-wrap text-small">
                  <strong>Suggested angle: </strong>
                  {finding.angle}
                </p>
                <div className="space-y-2">
                  <p className="text-caption font-medium text-muted-foreground">
                    Sources and dates
                  </p>
                  <ul className="space-y-3">
                    {finding.sources.map((source) => (
                      <EvidenceLink
                        key={source.url}
                        source={source}
                        fetchedAt={
                          openBriefing.candidates.find((c) => c.url === source.url)
                            ?.fetchedAt
                        }
                      />
                    ))}
                  </ul>
                </div>
                {(() => {
                  const entryId =
                    savedNow[finding.id] ?? finding.content_bank_entry_id;
                  if (entryId) {
                    const choice: CalendarEntryChoice = {
                      sourceId: entryId,
                      sourceType: "founder_experience",
                      title: finding.title,
                      typeLabel: "Trend reaction",
                      reuseLabel: "Reusable",
                    };
                    return (
                      <div
                        role="status"
                        className="space-y-3 rounded-control bg-surface-sunken p-3"
                      >
                        <p className="text-small">
                          Finding {index + 1} is now in Content Bank as a trend
                          reaction. Reusable, unused.
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          {canCreatePosts ? (
                            <Link
                              href={`/client/${clientId}/posts/new?sourceType=founder_experience&sourceId=${encodeURIComponent(entryId)}`}
                              className={buttonVariants({
                                variant: "outline",
                                size: "sm",
                              })}
                            >
                              Create post
                            </Link>
                          ) : (
                            <Button size="sm" variant="outline" disabled>
                              Create post
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!canAddToCalendar}
                            onClick={() => setCalendarEntry(choice)}
                          >
                            Add to Calendar
                          </Button>
                          <Link
                            href={`/client/${clientId}/content-bank`}
                            className="text-small text-link underline"
                          >
                            Open Content Bank
                          </Link>
                        </div>
                        {!canCreatePosts && createPostsReason ? (
                          <p className="text-caption text-muted-foreground">
                            {createPostsReason}
                          </p>
                        ) : null}
                        {!canAddToCalendar && addToCalendarReason ? (
                          <p className="text-caption text-muted-foreground">
                            {addToCalendarReason}
                          </p>
                        ) : null}
                      </div>
                    );
                  }
                  if (finding.approval_status === "archived") return null;
                  return (
                    <div className="space-y-3">
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="brand"
                          disabled={!!busy || !canSave}
                          onClick={() =>
                            perform("save_finding", async () => {
                              const data = await send(
                                clientId,
                                "save_to_content_bank",
                                { findingId: finding.id },
                              );
                              setSavedNow((current) => ({
                                ...current,
                                [finding.id]: data.entryId,
                              }));
                            })
                          }
                        >
                          {busy === "save_finding"
                            ? "Saving…"
                            : "Save to Content Bank"}
                        </Button>
                        {canManage && !finding.content_idea_id ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={!!busy}
                            onClick={() =>
                              perform("review", async () => {
                                await send(clientId, "review", {
                                  findingId: finding.id,
                                  status: "archived",
                                });
                              })
                            }
                          >
                            Archive finding
                          </Button>
                        ) : null}
                      </div>
                      {canSave || canManage ? (
                        <div className="space-y-1.5 border-t border-border-subtle pt-2.5">
                          <p className="text-caption font-medium text-muted-foreground">
                            Opportunity actions apply at once. Shift-click, or use the list, to queue them instead.
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {OPPORTUNITY_ACTIONS.map((action) => {
                              const queued = queuedActions[finding.id] === action;
                              return (
                                <Button
                                  key={action}
                                  type="button"
                                  size="sm"
                                  variant={queued ? "brand" : "outline"}
                                  disabled={!!busy}
                                  onClick={(e) => {
                                    if (e.shiftKey) {
                                      setQueuedActions((prev) => ({
                                        ...prev,
                                        [finding.id]: action,
                                      }));
                                      return;
                                    }
                                    perform(`op:${finding.id}:${action}`, async () => {
                                      const data = (await send(
                                        clientId,
                                        "opportunity_actions",
                                        {
                                          items: [
                                            {
                                              findingId: finding.id,
                                              action,
                                              idempotencyKey: `${finding.id}:${action}:${Date.now()}`,
                                            },
                                          ],
                                        },
                                      )) as {
                                        processed: Array<{
                                          findingId: string;
                                          status: OpportunityActionStatus;
                                          entryId?: string | null;
                                        }>;
                                      };
                                      const item = data.processed[0];
                                      if (item) {
                                        setActionStatusNow((prev) => ({
                                          ...prev,
                                          [finding.id]: item.status,
                                        }));
                                        if (item.entryId) {
                                          setSavedNow((prev) => ({
                                            ...prev,
                                            [finding.id]: item.entryId!,
                                          }));
                                        }
                                        setMessage(
                                          `Recorded "${OPPORTUNITY_ACTION_LABELS[action]}" on finding ${index + 1}.`,
                                        );
                                      }
                                    });
                                  }}
                                >
                                  {OPPORTUNITY_ACTION_LABELS[action]}
                                </Button>
                              );
                            })}
                            <select
                              aria-label={`Queue batch action for finding ${index + 1}`}
                              value={queuedActions[finding.id] ?? ""}
                              onChange={(e) => {
                                const val = e.target.value as OpportunityAction | "";
                                setQueuedActions((prev) => {
                                  const next = { ...prev };
                                  if (!val) delete next[finding.id];
                                  else next[finding.id] = val;
                                  return next;
                                });
                              }}
                              className="h-[38px] rounded-control sm:h-[30px] border border-border-grey bg-white px-2 text-caption"
                            >
                              <option value="">Queue for batch…</option>
                              {OPPORTUNITY_ACTIONS.map((a) => (
                                <option key={a} value={a}>
                                  Batch: {OPPORTUNITY_ACTION_LABELS[a]}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      ) : null}
                      {!canSave && saveReason ? (
                        <p className="text-caption text-muted-foreground">
                          {saveReason}
                        </p>
                      ) : null}
                    </div>
                  );
                })()}
              </article>
              );
            })}
            <details>
              <summary className="cursor-pointer text-small font-medium">
                All discovered candidate sources ({openBriefing.candidates.length})
              </summary>
              <p className="my-2 text-caption text-muted-foreground">
                All URLs returned by this bounded search are retained, including
                candidates that did not become findings. This is not an
                exhaustive inventory of the web.
              </p>
              <ul className="space-y-4">
                {openBriefing.candidates.map((source: Candidate) => (
                  <EvidenceLink
                    key={source.url}
                    source={source}
                    fetchedAt={source.fetchedAt}
                  />
                ))}
              </ul>
            </details>
          </CardContent>
        </Card>
      ) : (
        <>
          {!briefings.length ? (
            <EmptyState
              icon={Search}
              title="No briefings yet"
              description={
                canManage
                  ? "Write a prompt, then run it now or on a schedule."
                  : "An administrator writes the research prompt, then runs it now or on a schedule."
              }
              action={canManage ? (
                <Button
                  type="button"
                  variant="brand"
                  onClick={() => document.getElementById("web-research-prompt")?.focus()}
                >
                  Write a prompt
                </Button>
              ) : undefined}
            />
          ) : (
            <div className="divide-y divide-border-subtle overflow-hidden rounded-card border border-border-subtle bg-white">
              {briefings.map((briefing) => {
                const createdAt = formatUtcDateTime(briefing.created_at);
                return (
                  <div
                    key={briefing.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="break-words text-body font-medium text-near-black">
                        {briefing.findings[0]?.title ??
                          outcomes[briefing.outcome]}
                      </p>
                      <p className="text-caption text-muted-foreground">
                        {createdAt} · {briefing.findings.length}{" "}
                        {briefing.findings.length === 1 ? "finding" : "findings"} · {briefing.candidate_count} sources ·{" "}
                        {outcomes[briefing.outcome]}
                      </p>
                    </div>
                    <Link
                      href={`/client/${clientId}/research?tab=briefings&briefing=${briefing.id}`}
                      aria-label={`Open briefing from ${createdAt}`}
                      className={buttonVariants({ variant: "outline", size: "sm" })}
                    >
                      Open
                    </Link>
                  </div>
                );
              })}
            </div>
          )}
          {sourcesSlot}
        </>
      )}
      <AddToCalendarDialog
        clientId={clientId}
        entry={calendarEntry}
        onClose={() => setCalendarEntry(null)}
      />
    </div>
  );
}
