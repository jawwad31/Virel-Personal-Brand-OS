"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CalendarCheck, CalendarPlus, Loader2, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type {
  PostCalendarLinkState,
  RecommendedCalendarSlot,
} from "./calendar-slot-service";

function formatDisplayDate(isoDate: string | null): string {
  if (!isoDate) return "Unscheduled slot";
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(dt);
}

export function AddToCalendarCard({
  clientId,
  postId,
  initialState,
  canSchedule,
}: {
  clientId: string;
  postId: string;
  initialState: PostCalendarLinkState;
  canSchedule: boolean;
}) {
  const router = useRouter();
  const [state, setState] = useState<PostCalendarLinkState>(initialState);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [customDate, setCustomDate] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function assignToSlot(payload: { slotId?: string | null; scheduledDate?: string | null }, key: string) {
    if (busyKey) return;
    setBusyKey(key);
    setError(null);
    try {
      const response = await fetch(`/api/client/${clientId}/posts/${postId}/calendar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await response.json().catch(() => null)) as
        | { ok: true; data: { slotId: string; month: string; scheduledDate: string | null } }
        | { ok: false; error?: { message?: string } }
        | null;

      if (!response.ok || !json || !json.ok) {
        setError(
          json && !json.ok && json.error?.message
            ? json.error.message
            : "Could not add this post to the calendar.",
        );
        return;
      }

      setState({
        alreadyScheduled: {
          slotId: json.data.slotId,
          calendarId: "",
          month: json.data.month,
          scheduledDate: json.data.scheduledDate,
          slotIndex: 0,
          bucket: "",
        },
        recommendations: [],
      });
      router.refresh();
    } catch {
      setError("Network error while adding post to calendar.");
    } finally {
      setBusyKey(null);
    }
  }

  if (state.alreadyScheduled) {
    const sched = state.alreadyScheduled;
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-success/30 bg-success/5 px-4 py-3">
        <div className="flex items-center gap-2.5 text-small">
          <CalendarCheck className="h-4 w-4 shrink-0 text-success-strong" />
          <span className="font-medium text-near-black">
            On your calendar
            {sched.scheduledDate ? ` · ${formatDisplayDate(sched.scheduledDate)}` : ` · ${sched.month}`}
          </span>
        </div>
        <Link
          href={`/client/${clientId}/calendar?month=${encodeURIComponent(sched.month)}`}
          className="text-caption font-medium text-link hover:underline"
        >
          View in Calendar →
        </Link>
      </div>
    );
  }

  if (!canSchedule) return null;

  return (
    <div className="flex flex-col gap-3 rounded-card border border-border-grey bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarPlus aria-hidden="true" className="h-4 w-4 shrink-0 text-link" />
          <h3 className="text-small font-semibold text-near-black">Add to calendar</h3>
        </div>
        <span className="inline-flex items-center gap-1 text-caption text-muted-foreground">
          <Sparkles className="h-3.5 w-3.5 text-link" />
          Recommended empty slots
        </span>
      </div>

      {state.recommendations.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {state.recommendations.map((rec: RecommendedCalendarSlot, index: number) => {
            const key = rec.slotId ?? `open-${rec.scheduledDate ?? index}`;
            const isBusy = busyKey === key;
            return (
              <li
                key={key}
                className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border-grey bg-soft-white px-3 py-2"
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-small font-medium text-near-black">
                      {rec.scheduledDate
                        ? formatDisplayDate(rec.scheduledDate)
                        : `${rec.month} · Slot #${rec.slotIndex ?? index + 1}`}
                    </span>
                    {index === 0 ? <Badge variant="success">Best fit</Badge> : null}
                    <Badge variant="outline">{rec.bucket}</Badge>
                  </div>
                  <p className="text-caption text-muted-foreground">{rec.reason}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={index === 0 ? "brand" : "secondary"}
                  disabled={busyKey !== null}
                  onClick={() =>
                    assignToSlot(
                      rec.slotId
                        ? { slotId: rec.slotId, scheduledDate: rec.scheduledDate }
                        : { scheduledDate: rec.scheduledDate },
                      key,
                    )
                  }
                >
                  {isBusy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                  Add
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-caption text-muted-foreground">
          No empty slots found in upcoming months. Pick any date below to schedule it.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-3">
        <label className="text-caption font-medium text-muted-foreground" htmlFor={`custom-date-${postId}`}>
          Or pick a date:
        </label>
        <input
          id={`custom-date-${postId}`}
          type="date"
          value={customDate}
          onChange={(e) => setCustomDate(e.target.value)}
          className="rounded-control border border-border-grey bg-white px-2.5 py-1 text-caption text-near-black focus:border-link focus:outline-none"
        />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={!customDate || busyKey !== null}
          onClick={() => assignToSlot({ scheduledDate: customDate }, "custom-date")}
        >
          {busyKey === "custom-date" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
          Schedule date
        </Button>
      </div>

      {error ? (
        <p role="alert" className="text-caption text-danger-strong">
          {error}
        </p>
      ) : null}
    </div>
  );
}
