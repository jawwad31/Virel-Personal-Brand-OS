"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Check, Globe, Loader2, Save, Sparkles } from "lucide-react";

import { useBackgroundTasks } from "@/components/shared/background-tasks-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { HookOption } from "@/lib/ai/playbooks/contracts";
import { formatUtcDate } from "@/lib/format/date";

import type { ReviewPostStatus } from "./queries";
import { PostReviewActions } from "./post-review-actions";
import { PublishHandoff } from "./publish-handoff";

const humanize = (key: string) => {
  const words = key.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0] + parts[parts.length - 1]![0]).toUpperCase();
}

/**
 * Replaces the opening hook (first paragraph / leading block before the first blank line)
 * of `postText` with `newHook`, keeping the rest of the body and CTA untouched.
 */
function replaceOpeningHook(postText: string, newHook: string): string {
  const trimmedHook = newHook.trim();
  if (!trimmedHook) return postText;
  const normalized = postText.replace(/\r\n/g, "\n").trim();
  const splitIndex = normalized.indexOf("\n\n");
  if (splitIndex === -1) {
    const firstNewline = normalized.indexOf("\n");
    if (firstNewline === -1) return trimmedHook;
    return `${trimmedHook}\n${normalized.slice(firstNewline + 1)}`;
  }
  return `${trimmedHook}${normalized.slice(splitIndex)}`;
}

function openingHookOf(postText: string): string {
  const normalized = postText.replace(/\r\n/g, "\n").trim();
  const splitIndex = normalized.indexOf("\n\n");
  return (splitIndex === -1 ? normalized.split("\n")[0] ?? "" : normalized.slice(0, splitIndex)).trim();
}

export function PostReviewWorkspace({
  clientId,
  postId,
  initialFinalPost,
  status,
  version,
  createdAt,
  displayName,
  canReview,
  canRedraft,
  canPublish,
  hookOptions,
  qaBanner,
  belowPreview,
  rightRailAfterHooks,
  editNote,
  linkedinUrl,
  hasNotes,
}: {
  clientId: string;
  postId: string;
  initialFinalPost: string;
  status: ReviewPostStatus;
  version: number;
  createdAt: string;
  displayName: string;
  canReview: boolean;
  canRedraft: boolean;
  canPublish: boolean;
  hookOptions?: HookOption[];
  qaBanner: ReactNode;
  belowPreview: ReactNode;
  rightRailAfterHooks: ReactNode;
  editNote: string | null;
  linkedinUrl: string | null;
  hasNotes: boolean;
}) {
  const router = useRouter();
  const { startTask } = useBackgroundTasks();
  const [draftText, setDraftText] = useState(initialFinalPost);
  const [savedText, setSavedText] = useState(initialFinalPost);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const canInlineEdit = canReview && (status === "review" || status === "needs_edit");
  const isDirty = draftText.trim() !== savedText.trim();
  const currentOpening = openingHookOf(draftText);

  async function saveInlineEdits(nextText?: string) {
    const textToSave = (nextText ?? draftText).trim();
    if (!textToSave || saving) return;
    setSaving(true);
    setSaveMessage(null);
    startTask({
      id: `save-post-${postId}`,
      title: "Saving post edits",
      detail: `Saving version ${version + 1}…`,
      run: async () => {
        try {
          const response = await fetch(`/api/client/${clientId}/posts/${postId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              finalPost: textToSave,
              version,
            }),
          });
          const payload = (await response.json().catch(() => null)) as
            | { success?: boolean; error?: { message?: string } }
            | null;
          if (!response.ok || !payload?.success) {
            const msg = payload?.error?.message ?? "Could not save your edits. Please try again.";
            setSaveMessage({ tone: "error", text: msg });
            throw new Error(msg);
          }
          setSavedText(textToSave);
          setDraftText(textToSave);
          setSaveMessage({ tone: "success", text: `Saved as version ${version + 1}.` });
          router.refresh();
          return { detail: `Saved as version ${version + 1}.` };
        } finally {
          setSaving(false);
        }
      },
    });
  }

  function handleSelectHook(hook: string) {
    if (!canInlineEdit) return;
    const updated = replaceOpeningHook(draftText, hook);
    setDraftText(updated);
    setSaveMessage({
      tone: "success",
      text: "Hook swapped into the preview — click Save edits to lock it in.",
    });
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[13fr_7fr] lg:items-start">
      {/* Left column: Editable Post Preview + Actions + Posting Window & Buyer Belief Shift */}
      <div className="flex min-w-0 flex-col gap-4">
        {qaBanner}

        <div className="rounded-card border border-border-grey bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span
                aria-hidden="true"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-brand text-sm font-semibold text-white"
              >
                {getInitials(displayName)}
              </span>
              <div className="min-w-0">
                <p className="truncate text-small font-semibold text-near-black">
                  {displayName}
                </p>
                <p className="flex items-center gap-1 text-caption text-muted-foreground">
                  {formatUtcDate(createdAt)}
                  <span aria-hidden="true">&middot;</span>
                  <Globe aria-hidden="true" className="h-3 w-3" />
                  <span>{canInlineEdit ? "Editable draft preview" : "Draft preview"}</span>
                </p>
              </div>
            </div>

            {canInlineEdit && isDirty ? (
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={saving}
                  onClick={() => {
                    setDraftText(savedText);
                    setSaveMessage(null);
                  }}
                >
                  Reset
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="brand"
                  disabled={saving}
                  onClick={() => void saveInlineEdits()}
                >
                  {saving ? (
                    <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save aria-hidden="true" className="h-4 w-4" />
                  )}
                  {saving ? "Saving…" : "Save edits"}
                </Button>
              </div>
            ) : null}
          </div>

          {canInlineEdit ? (
            <div className="mt-4 flex flex-col gap-2">
              <Textarea
                aria-label="Post draft"
                value={draftText}
                onChange={(event) => {
                  setDraftText(event.target.value);
                  if (saveMessage) setSaveMessage(null);
                }}
                rows={Math.max(12, Math.min(26, draftText.split("\n").length + 2))}
                className="min-h-[260px] resize-y border-border-subtle bg-white text-body leading-relaxed text-near-black focus:border-brand-purple"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-muted-foreground">
                <span>
                  {isDirty
                    ? "Unsaved edits — click Save edits before approving."
                    : "Edit directly above or click any Hook Option on the right to swap the opening hook."}
                </span>
                <span className="font-mono">{draftText.length.toLocaleString()} chars</span>
              </div>
            </div>
          ) : (
            <div className="mt-4 whitespace-pre-line break-words text-body leading-relaxed text-near-black">
              {draftText}
            </div>
          )}

          {saveMessage ? (
            <p
              role={saveMessage.tone === "error" ? "alert" : "status"}
              className={
                "mt-2 text-small " +
                (saveMessage.tone === "error" ? "text-danger-strong" : "text-success-strong")
              }
            >
              {saveMessage.text}
            </p>
          ) : null}
        </div>

        {/* Review decision: Approve / Regenerate / Reject */}
        {status === "published" || status === "approved" ? null : (
          <PostReviewActions
            clientId={clientId}
            postId={postId}
            status={status}
            version={version}
            canReview={canReview}
            canRedraft={canRedraft}
            notesHref={hasNotes ? "#review-notes" : undefined}
          />
        )}

        {status === "approved" ? (
          <div className="flex min-w-0 flex-col gap-4">
            <PublishHandoff
              clientId={clientId}
              postId={postId}
              text={draftText}
              version={version}
              canPublish={canPublish}
            />
            {canReview ? (
              <p className="text-caption text-muted-foreground">
                Editing withdraws approval of version {version}.{" "}
                <Link href={`/client/${clientId}/posts/${postId}/edit`} className="text-link underline">
                  Edit this post
                </Link>
              </p>
            ) : null}
          </div>
        ) : null}

        {status === "published" && linkedinUrl ? (
          <p className="text-small text-near-black">
            Published on LinkedIn:{" "}
            <a
              href={linkedinUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="break-all text-link underline"
            >
              {linkedinUrl}
            </a>
          </p>
        ) : null}

        {/* Fill the space below the post preview: Posting window + Buyer belief shift */}
        {belowPreview}
      </div>

      {/* Right column: 1. Hook options, 2. Image prompt, 3. Risk notes, 4. Proof notes */}
      <div className="flex min-w-0 flex-col gap-4">
        {editNote ? (
          <div className="rounded-control border border-warning/30 bg-warning/5 px-4 py-3">
            <p className="text-caption font-medium text-warning-strong">Edit note</p>
            <p className="mt-1 whitespace-pre-line break-words text-small text-near-black">
              {editNote}
            </p>
          </div>
        ) : null}

        {hookOptions && hookOptions.length > 0 ? (
          <div className="flex flex-col gap-3 rounded-card border border-border-grey bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles aria-hidden="true" className="h-4 w-4 shrink-0 text-link" />
                <h3 className="text-small font-semibold text-near-black">Hook options</h3>
              </div>
              {canInlineEdit ? (
                <span className="text-caption text-muted-foreground">Click to use</span>
              ) : null}
            </div>
            <ul className="flex flex-col gap-2.5">
              {hookOptions.map((option, index) => {
                const isActive =
                  currentOpening.toLowerCase() === option.hook.trim().toLowerCase();
                return (
                  <li
                    key={index}
                    className={
                      "rounded-control border p-3 transition-colors " +
                      (isActive
                        ? "border-brand-purple/50 bg-brand-purple/5"
                        : "border-border-grey bg-soft-white")
                    }
                  >
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <Badge variant="outline">{humanize(option.formula)}</Badge>
                      <span className="font-mono text-caption text-muted-foreground">
                        {option.charCount} chars
                      </span>
                    </div>
                    <p className="whitespace-pre-line break-words text-small text-near-black">
                      {option.hook}
                    </p>
                    {canInlineEdit ? (
                      <div className="mt-2.5">
                        <Button
                          type="button"
                          size="sm"
                          variant={isActive ? "secondary" : "outline"}
                          disabled={isActive || saving}
                          onClick={() => handleSelectHook(option.hook)}
                        >
                          {isActive ? (
                            <>
                              <Check aria-hidden="true" className="h-3.5 w-3.5" />
                              Active hook
                            </>
                          ) : (
                            "Use this hook"
                          )}
                        </Button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {rightRailAfterHooks}
      </div>
    </div>
  );
}
