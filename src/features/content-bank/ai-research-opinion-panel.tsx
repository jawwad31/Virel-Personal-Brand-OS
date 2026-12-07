"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckCircle2, Loader2, MessageSquarePlus, Sparkles, Trash2 } from "lucide-react";

import { useBackgroundTasks } from "@/components/shared/background-tasks-provider";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export function AiResearchOpinionActions({
  clientId,
  entryId,
  title,
  readiness,
  hasOpinion,
  onDelete,
  deleting = false,
}: {
  clientId: string;
  entryId: string;
  title: string;
  readiness: string;
  hasOpinion: boolean;
  onDelete?: () => void;
  deleting?: boolean;
}) {
  const router = useRouter();
  const { startTask } = useBackgroundTasks();
  const [open, setOpen] = useState(false);
  const [loadingQuestions, setLoadingQuestions] = useState(false);
  const [questions, setQuestions] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [additionalNote, setAdditionalNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function openOpinionFlow() {
    setError(null);
    setOpen(true);
    if (questions.length > 0) return;

    setLoadingQuestions(true);
    try {
      const res = await fetch(
        `/api/client/${clientId}/content-bank/${entryId}/opinion-questions`,
        { method: "POST" },
      );
      const payload = (await res.json().catch(() => null)) as
        | { success?: boolean; data?: { questions?: string[] }; error?: { message?: string } }
        | null;
      if (!res.ok || !payload?.success || !Array.isArray(payload.data?.questions)) {
        setQuestions([
          `What have you seen happen in practice with "${title.slice(0, 80)}"?`,
          "What will most marketers or agencies get wrong here?",
          "What is the first concrete check or action an operator should take?",
        ]);
      } else {
        setQuestions(payload.data.questions);
      }
    } catch {
      setQuestions([
        `What have you seen happen in practice with "${title.slice(0, 80)}"?`,
        "What will most marketers or agencies get wrong here?",
        "What is the first concrete check or action an operator should take?",
      ]);
    } finally {
      setLoadingQuestions(false);
    }
  }

  function submitWithOpinion() {
    const qa = questions.map((q, idx) => ({
      question: q,
      answer: (answers[idx] ?? "").trim(),
    }));
    const hasAnyAnswer =
      qa.some((item) => item.answer.length > 0) || additionalNote.trim().length > 0;
    if (!hasAnyAnswer) {
      setError("Answer at least one question, or click 'Approve without opinion'.");
      return;
    }

    setError(null);
    setSaving(true);
    setOpen(false);

    startTask({
      id: `ai-research-opinion-${entryId}`,
      title: "Saving your opinion",
      detail: `Adding founder POV to "${title.slice(0, 42)}"…`,
      run: async () => {
        try {
          const res = await fetch(
            `/api/client/${clientId}/content-bank/${entryId}/opinion`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                mode: "with_opinion",
                qa,
                additionalNote: additionalNote.trim() || undefined,
              }),
            },
          );
          const payload = (await res.json().catch(() => null)) as
            | { success?: boolean; error?: { message?: string } }
            | null;
          if (!res.ok || !payload?.success) {
            throw new Error(payload?.error?.message ?? "Could not save your opinion.");
          }
          router.refresh();
          return { detail: "Opinion saved and entry marked Ready." };
        } finally {
          setSaving(false);
        }
      },
    });
  }

  function approveWithoutOpinion() {
    setError(null);
    setSaving(true);
    setOpen(false);

    startTask({
      id: `ai-research-approve-${entryId}`,
      title: "Approving AI Research",
      detail: `Marking "${title.slice(0, 42)}" ready…`,
      run: async () => {
        try {
          const res = await fetch(
            `/api/client/${clientId}/content-bank/${entryId}/opinion`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ mode: "approve_without_opinion" }),
            },
          );
          const payload = (await res.json().catch(() => null)) as
            | { success?: boolean; error?: { message?: string } }
            | null;
          if (!res.ok || !payload?.success) {
            throw new Error(payload?.error?.message ?? "Could not approve this entry.");
          }
          router.refresh();
          return { detail: "Approved and ready for posts & calendar." };
        } finally {
          setSaving(false);
        }
      },
    });
  }

  return (
    <div className="col-span-full flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant={hasOpinion ? "outline" : "brand"}
          disabled={saving}
          onClick={() => void openOpinionFlow()}
        >
          <MessageSquarePlus aria-hidden="true" className="h-4 w-4" />
          {hasOpinion ? "Update my opinion" : "Add my opinion"}
        </Button>

        {readiness === "draft" ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={saving || deleting}
            onClick={approveWithoutOpinion}
          >
            <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
            Approve without opinion
          </Button>
        ) : null}

        {onDelete ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={saving || deleting}
            onClick={onDelete}
            className="border-danger/30 text-danger-strong hover:bg-danger/10"
          >
            {deleting ? (
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
            ) : (
              <Trash2 aria-hidden="true" className="h-4 w-4" />
            )}
            Delete
          </Button>
        ) : null}
      </div>

      {open ? (
        <div className="flex flex-col gap-4 rounded-card border border-brand-purple/25 bg-soft-white p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles aria-hidden="true" className="h-4 w-4 text-link" />
              <p className="text-small font-semibold text-near-black">
                Add your founder opinion
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-caption text-muted-foreground hover:text-near-black"
            >
              Close
            </button>
          </div>

          {loadingQuestions ? (
            <div className="flex items-center gap-2 py-3 text-small text-muted-foreground">
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin text-brand-purple" />
              <span>Generating tailored questions for this research item…</span>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-3">
                {questions.map((question, idx) => (
                  <div key={idx} className="flex flex-col gap-1.5">
                    <label
                      htmlFor={`opinion-q-${entryId}-${idx}`}
                      className="text-small font-medium text-near-black"
                    >
                      Question {idx + 1}: {question}
                    </label>
                    <Textarea
                      id={`opinion-q-${entryId}-${idx}`}
                      rows={2}
                      value={answers[idx] ?? ""}
                      onChange={(e) => {
                        setAnswers((prev) => ({ ...prev, [idx]: e.target.value }));
                        if (error) setError(null);
                      }}
                      placeholder={`Answer ${idx + 1} (optional — even 1-2 sharp sentences works)`}
                      className="bg-white"
                    />
                  </div>
                ))}

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor={`opinion-extra-${entryId}`}
                    className="text-small font-medium text-near-black"
                  >
                    Additional take (optional)
                  </label>
                  <Textarea
                    id={`opinion-extra-${entryId}`}
                    rows={2}
                    value={additionalNote}
                    onChange={(e) => {
                      setAdditionalNote(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Any extra angle, story, or opinion you want woven into the post..."
                    className="bg-white"
                  />
                </div>
              </div>

              {error ? (
                <p role="alert" className="text-small text-danger-strong">
                  {error}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="brand"
                  disabled={saving}
                  onClick={submitWithOpinion}
                >
                  {saving ? (
                    <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
                  )}
                  Save opinion &amp; approve
                </Button>
                {readiness === "draft" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={saving}
                    onClick={approveWithoutOpinion}
                  >
                    Approve without opinion
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={saving}
                  onClick={() => setOpen(false)}
                >
                  Cancel
                </Button>
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
