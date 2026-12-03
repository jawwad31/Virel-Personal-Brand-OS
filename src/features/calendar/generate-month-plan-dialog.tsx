"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Dialog } from "@base-ui/react/dialog";
import { Loader2, Sparkles, Trash2, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatLongDate } from "./dates";
import type {
  CalendarCadence,
  MonthPlanApproveResult,
  MonthPlanPreviewResult,
  ProposedMonthSlot,
} from "./month-planner-schemas";

const CADENCE_OPTIONS: Array<{
  value: CalendarCadence;
  label: string;
  helper: string;
}> = [
  {
    value: "weekdays",
    label: "Weekdays (Mon–Fri)",
    helper: "~20–22 primary posts/month",
  },
  {
    value: "daily",
    label: "Daily (Every day)",
    helper: "~28–31 primary posts/month",
  },
  {
    value: "three_per_week",
    label: "3x / week (Mon/Wed/Fri)",
    helper: "~12–13 primary posts/month",
  },
];

const DEPTH_BADGE_LABELS: Record<ProposedMonthSlot["depthLevel"], string> = {
  accessible: "L1 Accessible",
  practitioner: "L2 Practitioner",
  advanced: "L3 Advanced",
};

export function GenerateMonthPlanDialog({
  clientId,
  monthKey,
  monthLabel,
  open,
  onClose,
  onApproved,
}: {
  clientId: string;
  monthKey: string;
  monthLabel: string;
  open: boolean;
  onClose: () => void;
  onApproved: (result: MonthPlanApproveResult) => void;
}) {
  const router = useRouter();
  const [cadence, setCadence] = useState<CalendarCadence>("weekdays");
  const [commercialPercent, setCommercialPercent] = useState(15);
  const [monthlyFocus, setMonthlyFocus] = useState("");
  const [skipOccupiedDates, setSkipOccupiedDates] = useState(true);

  const [generating, setGenerating] = useState(false);
  const [approving, setApproving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<MonthPlanPreviewResult | null>(null);
  const [slots, setSlots] = useState<ProposedMonthSlot[]>([]);

  const stats = useMemo(() => {
    const funnel = { Discovery: 0, Depth: 0, Authority: 0, Commercial: 0 };
    const depth = { accessible: 0, practitioner: 0, advanced: 0 };
    let contentBank = 0;
    let pillarLed = 0;

    for (const slot of slots) {
      funnel[slot.funnelStage] += 1;
      depth[slot.depthLevel] += 1;
      if (slot.sourceKind === "content_bank") contentBank += 1;
      else pillarLed += 1;
    }
    return { funnel, depth, contentBank, pillarLed };
  }, [slots]);

  function resetAndClose() {
    if (generating || approving) return;
    setError(null);
    onClose();
  }

  async function handleGeneratePreview() {
    setGenerating(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/client/${clientId}/calendar/generate-plan`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "preview",
            monthKey,
            cadence,
            commercialPercent,
            monthlyFocus: monthlyFocus.trim() || undefined,
            skipOccupiedDates,
          }),
        },
      );
      const data = (await response.json()) as
        | { ok: true; data: MonthPlanPreviewResult }
        | { ok: false; message?: string };

      if (!response.ok || !data.ok) {
        setError(
          (!data.ok && data.message) ||
            "Could not generate the monthly plan. Please try again.",
        );
        return;
      }

      setPreview(data.data);
      setSlots(data.data.slots);
    } catch {
      setError("Network error while generating the monthly plan.");
    } finally {
      setGenerating(false);
    }
  }

  async function handleApprove() {
    if (!preview || slots.length === 0) return;
    if (!preview.previewId || !preview.previewToken) {
      setError(
        "This preview was generated before the latest update. Click 'Back to settings' and generate a fresh preview to approve it.",
      );
      return;
    }
    setApproving(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/client/${clientId}/calendar/generate-plan`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "approve",
            monthKey,
            previewId: preview.previewId,
            previewToken: preview.previewToken,
            slots,
          }),
        },
      );
      const data = (await response.json()) as
        | { ok: true; data: MonthPlanApproveResult }
        | { ok: false; message?: string };

      if (!response.ok || !data.ok) {
        setError(
          (!data.ok && data.message) ||
            "Could not save the approved plan to the calendar.",
        );
        return;
      }

      setPreview(null);
      setSlots([]);
      onApproved(data.data);
      onClose();
      router.refresh();
    } catch {
      setError("Network error while saving the approved calendar plan.");
    } finally {
      setApproving(false);
    }
  }

  function removeProposedSlot(date: string, index: number) {
    setSlots((prev) =>
      prev.filter((item, idx) => !(item.date === date && idx === index)),
    );
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) resetAndClose();
      }}
      modal
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-near-black/40" />
        <Dialog.Popup
          aria-label={`Generate ${monthLabel} plan`}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100vh-2rem)] w-[calc(100%-2rem)] max-w-4xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-dialog border border-border-grey bg-white shadow-2xl focus:outline-none"
        >
          <div className="flex items-start justify-between gap-4 border-b border-border-grey px-6 py-4">
            <div>
              <p className="text-caption font-medium text-brand-purple">
                Personal Brand OS · Monthly Strategist
              </p>
              <h2 className="font-heading text-body-lg font-semibold text-near-black">
                Generate {monthLabel} calendar plan
              </h2>
              <p className="mt-0.5 text-small text-muted-foreground">
                Uses your Brand &amp; Context, Profile Reference strategy docs,
                and eligible Content Bank items to architect a clustered,
                multi-depth month. You review and approve before anything is
                added.
              </p>
            </div>
            <Dialog.Close
              disabled={generating || approving}
              className="inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-soft-white"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          <div className="flex-1 overflow-y-auto px-6 py-5">
            {error ? (
              <div className="mb-4 rounded-control border border-danger/30 bg-danger/10 px-4 py-3 text-small text-danger-strong">
                {error}
              </div>
            ) : null}

            {!preview ? (
              <div className="flex flex-col gap-5">
                <div className="flex flex-col gap-2">
                  <span className="text-small font-medium text-near-black">
                    Publishing cadence
                  </span>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {CADENCE_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setCadence(opt.value)}
                        className={cn(
                          "flex flex-col rounded-control border p-3 text-left transition-colors",
                          cadence === opt.value
                            ? "border-brand-purple bg-brand-purple/5"
                            : "border-border-grey bg-white hover:bg-soft-white",
                        )}
                      >
                        <span className="text-small font-medium text-near-black">
                          {opt.label}
                        </span>
                        <span className="text-caption text-muted-foreground">
                          {opt.helper}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-small font-medium text-near-black">
                      Commercial mix ({commercialPercent}% Commercial /{" "}
                      {100 - commercialPercent}% Authority &amp; Education)
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={40}
                      step={5}
                      value={commercialPercent}
                      onChange={(e) =>
                        setCommercialPercent(Number(e.target.value))
                      }
                      className="accent-brand-purple"
                    />
                    <span className="text-caption text-muted-foreground">
                      Default 15% keeps the feed authority-first and avoids
                      attaching a sales pitch to every educational post.
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 rounded-control border border-border-grey bg-soft-white p-3">
                    <input
                      type="checkbox"
                      checked={skipOccupiedDates}
                      onChange={(e) => setSkipOccupiedDates(e.target.checked)}
                      className="mt-1 h-4 w-4 accent-brand-purple"
                    />
                    <span className="text-small text-near-black">
                      Skip dates that already have a post
                      <span className="block text-caption text-muted-foreground">
                        You can still add unlimited reactive or research posts
                        on any day later.
                      </span>
                    </span>
                  </label>
                </div>

                <label className="flex flex-col gap-1.5">
                  <span className="text-small font-medium text-near-black">
                    Monthly focus or themes (optional)
                  </span>
                  <textarea
                    rows={3}
                    value={monthlyFocus}
                    onChange={(e) => setMonthlyFocus(e.target.value)}
                    placeholder="e.g. Emphasize AI qualification agents, Meta Andromeda creative testing, and agency operating systems…"
                    className="w-full rounded-control border border-border-grey bg-white px-3 py-2 text-small text-near-black placeholder:text-muted-foreground focus:border-brand-purple focus:outline-none"
                  />
                </label>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                <div className="rounded-control border border-brand-purple/25 bg-brand-purple/5 p-4">
                  <p className="text-small font-medium text-near-black">
                    Monthly strategy summary
                  </p>
                  <p className="mt-1 text-small text-muted-foreground">
                    {preview.strategySummary}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2 text-caption">
                    <Badge variant="neutral">{slots.length} posts</Badge>
                    <Badge variant="outline">
                      Discovery {stats.funnel.Discovery} · Depth{" "}
                      {stats.funnel.Depth} · Authority {stats.funnel.Authority}{" "}
                      · Commercial {stats.funnel.Commercial}
                    </Badge>
                    <Badge variant="outline">
                      L1 {stats.depth.accessible} · L2 {stats.depth.practitioner}{" "}
                      · L3 {stats.depth.advanced}
                    </Badge>
                    <Badge variant="outline">
                      Content Bank {stats.contentBank} · Pillar-led{" "}
                      {stats.pillarLed}
                    </Badge>
                  </div>
                </div>

                {slots.length === 0 ? (
                  <p className="py-6 text-center text-small text-muted-foreground">
                    All proposed slots were removed. Regenerate to build a fresh
                    plan.
                  </p>
                ) : (
                  <ul className="flex flex-col gap-2.5">
                    {slots.map((slot, index) => (
                      <li
                        key={`${slot.date}-${index}`}
                        className="flex flex-col gap-2 rounded-control border border-border-grey bg-white p-3.5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5 text-caption">
                              <span className="font-semibold text-near-black">
                                {formatLongDate(slot.date)}
                              </span>
                              <Badge variant="neutral">{slot.funnelStage}</Badge>
                              <Badge variant="outline">
                                {DEPTH_BADGE_LABELS[slot.depthLevel]}
                              </Badge>
                              <Badge variant="outline">{slot.pillar}</Badge>
                              <Badge
                                variant={
                                  slot.sourceKind === "content_bank"
                                    ? "success"
                                    : "outline"
                                }
                              >
                                {slot.sourceKind === "content_bank"
                                  ? "Content Bank"
                                  : "Pillar-led brief"}
                              </Badge>
                            </div>
                            <h3 className="mt-1 text-small font-semibold text-near-black">
                              {slot.title}
                            </h3>
                            <p className="mt-0.5 text-small text-muted-foreground">
                              {slot.angle}
                            </p>
                            <p className="mt-1 text-caption text-muted-foreground">
                              <span className="font-medium text-near-black">
                                Cluster:
                              </span>{" "}
                              {slot.cluster} ·{" "}
                              <span className="font-medium text-near-black">
                                Format:
                              </span>{" "}
                              {slot.suggestedFormat} ·{" "}
                              <span className="font-medium text-near-black">
                                Takeaway:
                              </span>{" "}
                              {slot.primaryTakeaway}
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={approving}
                            onClick={() => removeProposedSlot(slot.date, index)}
                            aria-label={`Remove ${slot.title}`}
                          >
                            <Trash2 className="h-4 w-4 text-muted-foreground" />
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-grey bg-soft-white px-6 py-3.5">
            {!preview ? (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={generating}
                  onClick={resetAndClose}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="brand"
                  size="sm"
                  disabled={generating}
                  onClick={handleGeneratePreview}
                >
                  {generating ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Planning {monthLabel}…
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      Generate preview
                    </>
                  )}
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={approving}
                  onClick={() => {
                    setPreview(null);
                    setSlots([]);
                    setError(null);
                  }}
                >
                  Back to settings
                </Button>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={approving}
                    onClick={resetAndClose}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="brand"
                    size="sm"
                    disabled={approving || slots.length === 0}
                    onClick={handleApprove}
                  >
                    {approving ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Filling calendar…
                      </>
                    ) : (
                      `Approve & fill ${slots.length} ${slots.length === 1 ? "slot" : "slots"}`
                    )}
                  </Button>
                </div>
              </>
            )}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
