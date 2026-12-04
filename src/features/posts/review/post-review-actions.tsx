"use client";

import Link from "next/link";
import { CheckCircle2, Loader2, RefreshCw, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useBackgroundTasks } from "@/components/shared/background-tasks-provider";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cannotReason } from "@/lib/access/permission-copy";

import type { ReviewPostStatus } from "./queries";
import { EDIT_NOTE_MAX_LENGTH } from "./schemas";

const GENERIC_ERROR_COPY = "Could not update this post. Nothing was changed. Please try again.";
const CONNECTION_ERROR_COPY =
  "The connection was interrupted, so the result is unknown. Reload the post to see its current state before trying again.";

type ActionName = "approve" | "redraft" | "reject";
type NoteAction = "redraft" | "reject";

type RequestState =
  | { status: "idle" }
  | { status: "pending"; action: ActionName }
  | { status: "error"; message: string; stale?: boolean }
  | { status: "success"; message: string };

const IDLE: RequestState = { status: "idle" };

function statusMessage(action: ActionName, version: number): string {
  if (action === "approve") return `Version ${version} approved.`;
  if (action === "redraft") return `New version (v${version + 1}) generated and ready for review.`;
  return "Post rejected. Its entry is available again.";
}

const NOTE_COPY: Record<NoteAction, { label: string; placeholder: string; submit: string; pending: string }> = {
  redraft: {
    label: "What needs to be changed?",
    placeholder: "Tell the writer what to change or tighten in this draft (e.g., sharper hook, add CRM angle, shorter ending)...",
    submit: "Regenerate post",
    pending: "Regenerating...",
  },
  reject: {
    label: "Why is this rejected?",
    placeholder: "One line on why this post will not be used.",
    submit: "Reject post",
    pending: "Rejecting...",
  },
};

/**
 * Streamlined reviewer decision bar:
 * - Approve: approves the exact version being read.
 * - Regenerate: asks what needs to change and immediately rewrites the current draft
 *   into a new version (runs in the persistent background task dock so you can navigate away).
 * - Edit: manual inline text edit.
 * - Reject: rejects the post with a short note.
 */
export function PostReviewActions({
  clientId,
  postId,
  status,
  version,
  canReview,
  canRedraft: hasRedraftPermission,
  notesHref,
}: {
  clientId: string;
  postId: string;
  status: ReviewPostStatus;
  version: number;
  canReview: boolean;
  canRedraft: boolean;
  /** Anchor of the proof and risk notes, when the post has them. */
  notesHref?: string;
}) {
  const router = useRouter();
  const { startTask } = useBackgroundTasks();
  const [noteAction, setNoteAction] = useState<NoteAction | null>(null);
  const [note, setNote] = useState("");
  const [state, setState] = useState<RequestState>(IDLE);
  const isPending = state.status === "pending";
  const canApprove = canReview && (status === "review" || status === "needs_edit");
  const canRegenerate =
    hasRedraftPermission && (status === "review" || status === "needs_edit" || status === "approved");
  const canReject = canReview && (status === "review" || status === "needs_edit");
  const canEdit = canReview && status !== "published" && status !== "rejected";
  const editStatusOpen = status !== "published" && status !== "rejected";
  const reviewReason = !canReview
    ? cannotReason("approve posts", ["posts_review"])
    : status === "rejected"
      ? "This post was rejected, so there is no decision to make."
      : null;
  const regenerateReason =
    !hasRedraftPermission && status !== "published" && status !== "rejected"
      ? cannotReason("regenerate posts", ["posts_draft"])
      : null;

  async function submit(action: ActionName, body?: Record<string, unknown>) {
    setState({ status: "pending", action });
    try {
      const response = await fetch(`/api/client/${clientId}/posts/${postId}/${action}`, {
        method: "POST",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const payload = await response.json();

      if (!payload.success) {
        setState({
          status: "error",
          message: typeof payload?.error?.message === "string" ? payload.error.message : GENERIC_ERROR_COPY,
          stale: payload?.error?.code === "STALE_VERSION",
        });
        return;
      }

      setState({ status: "success", message: statusMessage(action, version) });
      setNote("");
      setNoteAction(null);
      router.refresh();
    } catch {
      setState({ status: "error", message: CONNECTION_ERROR_COPY, stale: true });
    }
  }

  function submitRegenerateInBackground(editNote: string) {
    setNote("");
    setNoteAction(null);
    setState({
      status: "success",
      message: "Regenerating in the background — you can navigate to other screens while this finishes.",
    });

    startTask({
      id: `regenerate-post-${postId}`,
      title: `Regenerating post (v${version} → v${version + 1})`,
      detail: "Sending current draft + your changes to Writer & QA…",
      href: `/client/${clientId}/posts/${postId}/review`,
      hrefLabel: "Open updated post",
      run: async ({ update }) => {
        const response = await fetch(`/api/client/${clientId}/posts/${postId}/redraft`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ editNote }),
        });
        const payload = (await response.json().catch(() => null)) as
          | { success?: boolean; error?: { message?: string } }
          | null;

        if (!response.ok || !payload?.success) {
          throw new Error(
            payload?.error?.message ?? "Could not regenerate this post. Please try again.",
          );
        }

        update({ progress: 100 });
        return {
          detail: `Version ${version + 1} is ready for review.`,
          href: `/client/${clientId}/posts/${postId}/review`,
          hrefLabel: "Review new version",
        };
      },
    });
  }

  function submitNote() {
    if (!noteAction) return;
    const trimmed = note.trim();
    if (trimmed.length === 0) {
      setState({ status: "error", message: "Add a short note first." });
      return;
    }
    if (noteAction === "redraft") {
      submitRegenerateInBackground(trimmed);
      return;
    }
    void submit("reject", { note: trimmed });
  }

  return (
    <div className="sticky bottom-0 z-20 -mx-4 flex max-h-[55vh] flex-col gap-3 overflow-y-auto rounded-none border-x-0 border-b-0 border-t border-border-grey bg-white p-4 shadow-md sm:bottom-3 sm:mx-0 sm:rounded-card sm:border">
      {noteAction ? (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={`review-note-${postId}`}
              className="text-small font-medium text-near-black"
            >
              {NOTE_COPY[noteAction].label}
            </label>
            <span className="font-mono text-caption text-muted-foreground">
              {note.length}/{EDIT_NOTE_MAX_LENGTH}
            </span>
          </div>
          <Textarea
            id={`review-note-${postId}`}
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
              if (state.status !== "idle") setState(IDLE);
            }}
            maxLength={EDIT_NOTE_MAX_LENGTH}
            rows={2}
            disabled={isPending}
            placeholder={NOTE_COPY[noteAction].placeholder}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant={noteAction === "reject" ? "destructive" : "brand"}
              disabled={isPending}
              onClick={submitNote}
            >
              {isPending ? (
                <>
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                  {NOTE_COPY[noteAction].pending}
                </>
              ) : (
                NOTE_COPY[noteAction].submit
              )}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={isPending}
              onClick={() => {
                setNoteAction(null);
                setNote("");
                setState(IDLE);
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      {state.status === "error" || state.status === "success" ? (
        <div className="flex flex-wrap items-center gap-3">
          <p
            role={state.status === "error" ? "alert" : "status"}
            className={state.status === "error" ? "text-small text-danger-strong" : "text-small text-success-strong"}
          >
            {state.message}
          </p>
          {state.status === "error" && state.stale ? (
            <Button type="button" size="sm" variant="outline" onClick={() => router.refresh()}>
              Reload post
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
        <Button
          type="button"
          variant="brand"
          size="sm"
          disabled={!canApprove || isPending}
          onClick={() => void submit("approve", { version })}
          className="col-span-2 w-full sm:col-auto sm:w-auto"
        >
          {state.status === "pending" && state.action === "approve" ? (
            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
          ) : (
            <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
          )}
          {state.status === "pending" && state.action === "approve" ? "Approving..." : "Approve"}
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!canRegenerate || isPending}
          onClick={() => {
            setNoteAction("redraft");
            setState(IDLE);
          }}
          className="w-full sm:w-auto"
        >
          <RefreshCw aria-hidden="true" className="h-4 w-4" />
          Regenerate
        </Button>

        {editStatusOpen ? (
          canEdit ? (
            <Link
              href={`/client/${clientId}/posts/${postId}/edit`}
              className="inline-flex h-[38px] w-full items-center justify-center rounded-control border border-border-grey bg-white px-4 text-small font-medium text-near-black hover:bg-soft-white sm:w-auto"
            >
              Edit
            </Link>
          ) : (
            <span
              aria-disabled="true"
              className="inline-flex h-[38px] w-full items-center justify-center rounded-control border border-border-grey bg-white px-4 text-small font-medium text-near-black opacity-45 sm:w-auto"
            >
              Edit
            </span>
          )
        ) : null}

        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!canReject || isPending}
          onClick={() => {
            setNoteAction("reject");
            setState(IDLE);
          }}
          className="w-full text-danger-strong hover:bg-danger/10 hover:text-danger-strong sm:w-auto"
        >
          <XCircle aria-hidden="true" className="h-4 w-4" />
          Reject
        </Button>
      </div>

      {reviewReason ? <p className="text-small text-muted-foreground">{reviewReason}</p> : null}
      {regenerateReason ? <p className="text-small text-muted-foreground">{regenerateReason}</p> : null}

      {canReview || notesHref ? (
        <p className="text-caption text-muted-foreground">
          {canReview ? `Reviewing version ${version}. Regenerate revises this draft into v${version + 1} in the background.` : ""}
          {notesHref ? (
            <>
              {" "}
              <a href={notesHref} className="text-link underline">
                Check risk and proof notes
              </a>
            </>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
