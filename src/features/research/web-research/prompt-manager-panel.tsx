"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  Edit3,
  Layers,
  PauseCircle,
  Play,
  PlayCircle,
  Plus,
  Sparkles,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import {
  COLLECTOR_CATEGORY_TIERS,
  type CollectorCategoryTier,
  type ResearchPromptRecord,
} from "./contracts";

async function postResearch(clientId: string, action: string, input: unknown) {
  const response = await fetch(`/api/client/${clientId}/web-research`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, input }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) {
    throw new Error(result?.error?.message ?? "Could not complete this prompt action.");
  }
  return result.data;
}

export function PromptManagerPanel({
  clientId,
  initialPrompts,
  canManage,
  tableUnavailable = false,
}: {
  clientId: string;
  initialPrompts: ResearchPromptRecord[];
  canManage: boolean;
  tableUnavailable?: boolean;
}) {
  const router = useRouter();
  const [prompts, setPrompts] = useState<ResearchPromptRecord[]>(initialPrompts);
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [promptKey, setPromptKey] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [lookbackDays, setLookbackDays] = useState(7);
  const [useProfileContext, setUseProfileContext] = useState(false);
  const [categories, setCategories] = useState<CollectorCategoryTier[]>(["A", "B", "C"]);
  const [enabled, setEnabled] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const enabledCount = prompts.filter((p) => p.enabled).length;

  function openNew() {
    setEditingId("new");
    setPromptKey("");
    setTitle("");
    setBody("");
    setLookbackDays(7);
    setUseProfileContext(false);
    setCategories(["A", "B", "C"]);
    setEnabled(true);
    setError(null);
    setNotice(null);
  }

  function openEdit(item: ResearchPromptRecord) {
    setEditingId(item.id);
    setPromptKey(item.promptKey);
    setTitle(item.title);
    setBody(item.body);
    setLookbackDays(item.lookbackDays);
    setUseProfileContext(item.useProfileContext);
    setCategories(item.collectorCategories);
    setEnabled(item.enabled);
    setError(null);
    setNotice(null);
  }

  function toggleCategory(cat: CollectorCategoryTier) {
    setCategories((prev) => {
      const next = prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat];
      return next.length > 0 ? next : prev;
    });
  }

  async function handleSavePrompt(e: React.FormEvent) {
    e.preventDefault();
    setBusy("save");
    setError(null);
    setNotice(null);
    try {
      const data = (await postResearch(clientId, "save_prompt", {
        ...(editingId && editingId !== "new" ? { id: editingId } : {}),
        promptKey: promptKey.trim().toLowerCase(),
        title: title.trim(),
        body: body.trim(),
        lookbackDays,
        useProfileContext,
        collectorCategories: categories,
        enabled,
      })) as { prompt: ResearchPromptRecord };

      setPrompts((prev) => {
        const exists = prev.some((p) => p.id === data.prompt.id);
        return exists
          ? prev.map((p) => (p.id === data.prompt.id ? data.prompt : p))
          : [...prev, data.prompt];
      });
      setEditingId(null);
      setNotice(`Saved "${data.prompt.title}" (v${data.prompt.revision}).`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save prompt.");
    } finally {
      setBusy(null);
    }
  }

  async function handleLoadPresets() {
    setBusy("presets");
    setError(null);
    setNotice(null);
    try {
      const data = (await postResearch(clientId, "seed_grokbot_presets", {})) as {
        created: number;
        skipped: number;
      };
      setNotice(
        data.created > 0
          ? `Loaded ${data.created} Grokbot research prompt${data.created === 1 ? "" : "s"}${data.skipped ? ` (${data.skipped} already present)` : ""}.`
          : "All 4 Grokbot research prompts are already loaded.",
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load Grokbot presets.");
    } finally {
      setBusy(null);
    }
  }

  async function handleToggle(item: ResearchPromptRecord) {
    setBusy(`toggle:${item.id}`);
    setError(null);
    setNotice(null);
    try {
      await postResearch(clientId, "update_prompt_state", {
        promptId: item.id,
        mode: "toggle",
        enabled: !item.enabled,
      });
      setPrompts((prev) =>
        prev.map((p) => (p.id === item.id ? { ...p, enabled: !p.enabled } : p)),
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update prompt.");
    } finally {
      setBusy(null);
    }
  }

  async function handleArchive(item: ResearchPromptRecord) {
    if (!confirm(`Archive research prompt "${item.title}"?`)) return;
    setBusy(`archive:${item.id}`);
    setError(null);
    setNotice(null);
    try {
      await postResearch(clientId, "update_prompt_state", {
        promptId: item.id,
        mode: "archive",
      });
      setPrompts((prev) => prev.filter((p) => p.id !== item.id));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not archive prompt.");
    } finally {
      setBusy(null);
    }
  }

  async function handleRun(mode: "single" | "consolidated", promptId?: string) {
    setBusy(mode === "consolidated" ? "run_all" : `run:${promptId}`);
    setError(null);
    setNotice(null);
    try {
      const data = (await postResearch(clientId, "run_prompts", {
        mode,
        ...(promptId ? { promptId } : {}),
        requestKey: crypto.randomUUID(),
      })) as { id: string; outcome: string };
      setNotice(
        mode === "consolidated"
          ? `Consolidated briefing finished (${data.outcome}).`
          : `Prompt run finished (${data.outcome}).`,
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Research run failed.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Layers aria-hidden="true" className="h-4 w-4 text-link" />
            <CardTitle>Research Prompts & Three-Lens Scope</CardTitle>
          </div>
          {canManage && !tableUnavailable ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!!busy}
                onClick={handleLoadPresets}
              >
                <Sparkles className="mr-1.5 h-3.5 w-3.5" />
                {busy === "presets" ? "Loading…" : "Load 4 Grokbot prompts"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!!busy}
                onClick={openNew}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                New prompt
              </Button>
              <Button
                type="button"
                size="sm"
                variant="brand"
                disabled={!!busy || enabledCount === 0}
                onClick={() => handleRun("consolidated")}
              >
                <Play className="mr-1.5 h-3.5 w-3.5" />
                {busy === "run_all"
                  ? "Running consolidated…"
                  : `Run consolidated (${enabledCount})`}
              </Button>
            </div>
          ) : null}
        </div>
        <p className="text-small text-muted-foreground">
          Manage multiple independently editable, versioned research prompts. Every run applies
          all three lenses — <strong>Change</strong>, <strong>Implementation</strong>, and{" "}
          <strong>Strategic</strong> intelligence — and suppresses previously rejected findings.
        </p>
      </CardHeader>

      <CardContent className="space-y-4">
        {tableUnavailable ? (
          <div className="flex items-start gap-2 rounded-control border border-amber-200 bg-amber-50/70 p-3 text-small text-amber-900">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-medium">Multi-prompt research migration pending</p>
              <p className="mt-0.5 text-caption text-amber-800">
                Apply <code>20261203020000_grokbot_research_core.sql</code> in Supabase SQL
                Editor to unlock multiple named prompts and append-only opportunity feedback.
                Single-prompt research below continues to work normally.
              </p>
            </div>
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-small text-danger-strong">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p role="status" className="flex items-center gap-1.5 text-small text-emerald-700">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {notice}
          </p>
        ) : null}

        {editingId ? (
          <form
            onSubmit={handleSavePrompt}
            className="space-y-3 rounded-control border border-border-grey bg-soft-white p-4"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-small font-medium" htmlFor="rp-title">
                  Prompt title
                </label>
                <Input
                  id="rp-title"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (editingId === "new" && !promptKey) {
                      setPromptKey(
                        e.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, "-")
                          .replace(/^-|-$/g, "")
                          .slice(0, 60),
                      );
                    }
                  }}
                  placeholder="e.g. Performance Marketing & Advertising"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-small font-medium" htmlFor="rp-key">
                  Prompt key (slug)
                </label>
                <Input
                  id="rp-key"
                  value={promptKey}
                  onChange={(e) => setPromptKey(e.target.value)}
                  placeholder="perf-marketing-advertising"
                  required
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-small font-medium" htmlFor="rp-body">
                Prompt instructions
              </label>
              <Textarea
                id="rp-body"
                rows={8}
                maxLength={12000}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                required
              />
            </div>

            <div className="flex flex-wrap items-center gap-4 text-small">
              <label className="flex items-center gap-2">
                Lookback
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={lookbackDays}
                  onChange={(e) => setLookbackDays(Number(e.target.value))}
                  className="h-[34px] w-16 rounded-control border border-border-grey bg-white px-2"
                />
                days
              </label>
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground">Curated tiers:</span>
                {COLLECTOR_CATEGORY_TIERS.map((tier) => (
                  <label key={tier} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={categories.includes(tier)}
                      onChange={() => toggleCategory(tier)}
                    />
                    Cat {tier}
                  </label>
                ))}
              </div>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={useProfileContext}
                  onChange={(e) => setUseProfileContext(e.target.checked)}
                />
                Use profile context
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
                Enabled
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" variant="brand" disabled={!!busy}>
                {busy === "save" ? "Saving…" : "Save prompt"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={!!busy}
                onClick={() => setEditingId(null)}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : null}

        {prompts.length > 0 ? (
          <div className="grid gap-3 md:grid-cols-2">
            {prompts.map((item) => (
              <div
                key={item.id}
                className={`flex flex-col justify-between gap-3 rounded-control border border-border-grey p-3.5 ${!item.enabled ? "opacity-70" : ""}`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-body font-medium">{item.title}</p>
                      <p className="text-caption text-muted-foreground">
                        <code>{item.promptKey}</code> · v{item.revision} · {item.lookbackDays}d
                        lookback · Cat {item.collectorCategories.join("/")}
                      </p>
                    </div>
                    <Badge variant={item.enabled ? "success" : "outline"}>
                      {item.enabled ? "Enabled" : "Disabled"}
                    </Badge>
                  </div>
                  <p className="line-clamp-3 text-caption text-muted-foreground">
                    {item.body}
                  </p>
                </div>

                {canManage ? (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!!busy}
                      onClick={() => handleRun("single", item.id)}
                    >
                      <Play className="mr-1 h-3.5 w-3.5" />
                      {busy === `run:${item.id}` ? "Running…" : "Run"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={!!busy}
                      onClick={() => openEdit(item)}
                    >
                      <Edit3 className="mr-1 h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={!!busy}
                      onClick={() => handleToggle(item)}
                    >
                      {item.enabled ? (
                        <PauseCircle className="mr-1 h-3.5 w-3.5" />
                      ) : (
                        <PlayCircle className="mr-1 h-3.5 w-3.5" />
                      )}
                      {item.enabled ? "Disable" : "Enable"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={!!busy}
                      onClick={() => handleArchive(item)}
                    >
                      <Archive className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : !tableUnavailable ? (
          <p className="text-small text-muted-foreground">
            No named prompts saved yet. Click <strong>Load 4 Grokbot prompts</strong> to seed
            Performance Marketing, GoHighLevel, Local Marketing, and Applied AI, or create a
            custom prompt.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
