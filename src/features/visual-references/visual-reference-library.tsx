"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Image as ImageIcon,
  PauseCircle,
  PlayCircle,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { EffectiveClientRole } from "@/lib/access/roles";
import { canRoleManageClientSetup } from "@/lib/access/roles";

import {
  LAYOUT_ARCHETYPE_LABELS,
  VISUAL_REFERENCE_MAX_BYTES,
  type VisualReferenceRecord,
} from "./schemas";

interface VisualReferenceLibraryProps {
  clientId: string;
  role: EffectiveClientRole;
  initialReferences: VisualReferenceRecord[];
  tableUnavailable?: boolean;
}

export function VisualReferenceLibrary({
  clientId,
  role,
  initialReferences,
  tableUnavailable = false,
}: VisualReferenceLibraryProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isAdmin = canRoleManageClientSetup(role);

  const [references, setReferences] =
    useState<VisualReferenceRecord[]>(initialReferences);
  const [title, setTitle] = useState("");
  const [ownerNote, setOwnerNote] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function refreshList() {
    const res = await fetch(`/api/client/${clientId}/visual-references`, {
      method: "GET",
      cache: "no-store",
    });
    if (!res.ok) return;
    const json = (await res.json()) as {
      success?: boolean;
      data?: { references?: VisualReferenceRecord[] };
    };
    if (json.success && Array.isArray(json.data?.references)) {
      setReferences(json.data.references);
    }
  }

  async function handleCopyJson(ref: VisualReferenceRecord) {
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(
          {
            title: ref.title,
            layoutArchetype: ref.layoutArchetype,
            ownerNote: ref.ownerNote,
            styleProfile: ref.styleProfile,
          },
          null,
          2,
        ),
      );
      setCopiedId(ref.id);
      setTimeout(() => setCopiedId((prev) => (prev === ref.id ? null : prev)), 2000);
    } catch {
      setError("Could not copy JSON to clipboard.");
    }
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!selectedFile) {
      setError("Choose a PNG, JPEG, or WebP image first.");
      return;
    }
    if (selectedFile.size > VISUAL_REFERENCE_MAX_BYTES) {
      setError("Image must be 10 MB or smaller.");
      return;
    }
    if (!title.trim()) {
      setError("Give this visual reference a short title.");
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      formData.append("title", title.trim());
      formData.append("ownerNote", ownerNote.trim());

      const res = await fetch(`/api/client/${clientId}/visual-references`, {
        method: "POST",
        body: formData,
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: { message?: string };
        data?: { analyzedByVision?: boolean };
      } | null;

      if (!res.ok || !json?.success) {
        setError(json?.error?.message ?? "Could not upload visual reference.");
        return;
      }

      setTitle("");
      setOwnerNote("");
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setNotice(
        json.data?.analyzedByVision
          ? "Reference uploaded and analyzed into a reusable Visual Style Card."
          : "Reference uploaded with a fallback Visual Style Card (vision model unavailable).",
      );
      await refreshList();
      router.refresh();
    } catch {
      setError("Upload failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStateUpdate(
    referenceId: string,
    action: "toggle" | "archive",
    nextActive?: boolean,
  ) {
    if (
      action === "archive" &&
      !confirm("Delete this visual reference? It will be removed from your library and stop guiding future graphic prompts.")
    ) {
      return;
    }

    setBusyId(referenceId);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/client/${clientId}/visual-references`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          referenceId,
          active: nextActive,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.success) {
        setError(json?.error?.message ?? "Could not update visual reference.");
        return;
      }

      if (action === "archive") {
        setReferences((prev) => prev.filter((item) => item.id !== referenceId));
        setNotice("Visual reference deleted.");
      } else {
        setReferences((prev) =>
          prev.map((item) =>
            item.id === referenceId
              ? { ...item, active: Boolean(nextActive) }
              : item,
          ),
        );
      }
      router.refresh();
    } catch {
      setError("Could not update visual reference.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {tableUnavailable ? (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/70 p-4 text-small text-amber-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">Visual Reference Library migration pending</p>
            <p className="mt-1 text-xs text-amber-800">
              Apply <code>20261203010000_visual_reference_library.sql</code> in Supabase SQL
              Editor to enable saving reference graphics. Post drafting continues normally in the
              meantime.
            </p>
          </div>
        </div>
      ) : null}

      {isAdmin ? (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Upload aria-hidden="true" className="h-4 w-4 text-link" />
              <CardTitle className="text-base">Add visual reference</CardTitle>
            </div>
            <p className="text-small text-muted-foreground">
              Upload PNG, JPEG, or WebP graphics you love. Virel extracts their visual craft
              (composition, background, typography, palette, and elements) once so Step 7
              Graphic Design Brief prompts match your aesthetic instead of repeating generic
              heading-and-bullets box cards.
            </p>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleUpload} className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label className="text-small font-medium" htmlFor="visual-ref-title">
                  Reference title
                </label>
                <Input
                  id="visual-ref-title"
                  placeholder="e.g. Clean split-screen before/after diagram"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={200}
                  disabled={submitting || tableUnavailable}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-small font-medium" htmlFor="visual-ref-file">
                  Reference image (PNG, JPEG, or WebP, max 10 MB)
                </label>
                <Input
                  ref={fileInputRef}
                  id="visual-ref-file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={submitting || tableUnavailable}
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    setSelectedFile(file);
                    if (file && !title.trim()) {
                      setTitle(file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "));
                    }
                  }}
                />
              </div>

              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <label className="text-small font-medium" htmlFor="visual-ref-note">
                  What do you like about this graphic? (optional)
                </label>
                <Textarea
                  id="visual-ref-note"
                  rows={2}
                  placeholder="e.g. Warm editorial paper texture, hand-drawn arrows, zero heavy boxes or footers."
                  value={ownerNote}
                  onChange={(e) => setOwnerNote(e.target.value)}
                  maxLength={600}
                  disabled={submitting || tableUnavailable}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
                <span className="text-xs text-muted-foreground">
                  Stored privately in workspace storage. Only extracted style traits are sent to
                  post drafting.
                </span>
                <Button type="submit" disabled={submitting || tableUnavailable}>
                  <Sparkles className="mr-2 h-4 w-4" />
                  {submitting ? "Uploading & analyzing..." : "Upload & analyze style"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {error ? (
        <div className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-small text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {notice ? (
        <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-small text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      ) : null}

      {references.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-2 py-10 text-center">
            <ImageIcon className="h-8 w-8 text-muted-foreground/60" />
            <p className="text-small font-medium">No visual references saved yet</p>
            <p className="max-w-md text-xs text-muted-foreground">
              Upload 3–8 graphics whose layout, typography, and visual metaphor you love. Virel
              will extract reusable Visual Style Cards and use them to write bespoke Step 7
              Graphic Design Brief prompts.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {references.map((ref) => (
            <Card key={ref.id} className={!ref.active ? "opacity-75" : undefined}>
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <CardTitle className="truncate text-base">{ref.title}</CardTitle>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <Badge variant="neutral">
                        {LAYOUT_ARCHETYPE_LABELS[ref.layoutArchetype]}
                      </Badge>
                      <Badge variant={ref.active ? "success" : "outline"}>
                        {ref.active ? "Active in prompts" : "Paused"}
                      </Badge>
                    </div>
                  </div>
                  {isAdmin ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={busyId === ref.id}
                        onClick={() => handleStateUpdate(ref.id, "toggle", !ref.active)}
                        title={ref.active ? "Pause from prompt library" : "Activate in prompt library"}
                      >
                        {ref.active ? (
                          <PauseCircle className="h-4 w-4" />
                        ) : (
                          <PlayCircle className="h-4 w-4" />
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => handleCopyJson(ref)}
                        title="Copy extracted style JSON"
                      >
                        {copiedId === ref.id ? (
                          <Check className="h-4 w-4 text-emerald-600" />
                        ) : (
                          <Copy className="h-4 w-4" />
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={busyId === ref.id}
                        onClick={() => handleStateUpdate(ref.id, "archive")}
                        title="Delete reference"
                        aria-label={`Delete ${ref.title}`}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ) : null}
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {ref.previewUrl ? (
                  <div className="overflow-hidden rounded-md border bg-muted/30">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={ref.previewUrl}
                      alt={ref.title}
                      className="max-h-48 w-full object-contain"
                    />
                  </div>
                ) : null}

                {ref.ownerNote ? (
                  <p className="rounded-md bg-muted/50 px-2.5 py-1.5 text-xs text-foreground">
                    <span className="font-medium">Owner note:</span> {ref.ownerNote}
                  </p>
                ) : null}

                <dl className="grid gap-1.5 text-xs">
                  <div>
                    <dt className="font-medium text-muted-foreground">Composition</dt>
                    <dd className="text-foreground">{ref.styleProfile.composition}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-muted-foreground">Background & palette</dt>
                    <dd className="text-foreground">
                      {ref.styleProfile.background} · {ref.styleProfile.colorPalette}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-medium text-muted-foreground">Typography</dt>
                    <dd className="text-foreground">{ref.styleProfile.typography}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-muted-foreground">Visual elements</dt>
                    <dd className="text-foreground">
                      {ref.styleProfile.visualElements.join(" · ")}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-medium text-muted-foreground">Best for</dt>
                    <dd className="mt-1 flex flex-wrap gap-1">
                      {ref.styleProfile.bestForPostTypes.map((tag) => (
                        <Badge key={tag} variant="outline" className="text-[11px]">
                          {tag}
                        </Badge>
                      ))}
                    </dd>
                  </div>
                </dl>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
