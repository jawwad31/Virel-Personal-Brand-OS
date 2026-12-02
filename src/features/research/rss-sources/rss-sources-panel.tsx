"use client";

import { Plus, Rss, Sparkles } from "lucide-react";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  canRoleManageResearchSources,
  type EffectiveClientRole,
} from "@/lib/access/roles";

import { importCuratedSourcesAction } from "./actions";
import { RssSourceCard } from "./rss-source-card";
import { RssSourceForm } from "./rss-source-form";
import type { RssSource } from "./queries";

export function RssSourcesPanel({
  clientId,
  role,
  sources,
}: {
  clientId: string;
  role: EffectiveClientRole;
  sources: RssSource[];
}) {
  const router = useRouter();
  const canManage = canRoleManageResearchSources(role);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isImporting, startImport] = useTransition();
  const [importFeedback, setImportFeedback] = useState<{
    error: string | null;
    message: string | null;
  }>({ error: null, message: null });

  function handleImportCurated() {
    setImportFeedback({ error: null, message: null });
    startImport(async () => {
      const res = await importCuratedSourcesAction(clientId);
      setImportFeedback(res);
      if (!res.error) router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {!canManage ? (
        <p className="rounded-control border border-border-grey bg-soft-white px-3 py-2 text-small font-medium text-muted-foreground">
          Account Users cannot manage curated sources.
        </p>
      ) : null}

      {importFeedback.error ? (
        <p role="alert" className="text-small text-danger-strong">
          {importFeedback.error}
        </p>
      ) : null}
      {importFeedback.message ? (
        <p role="status" className="text-small text-success-strong">
          {importFeedback.message}
        </p>
      ) : null}

      {sources.length === 0 ? (
        <EmptyState
          icon={Rss}
          title="No curated sources yet"
          description="Import the 20 verified Category A/B/C platform feeds and changelog pages, or add a custom RSS, Atom, or HTML page source."
        />
      ) : (
        <div className="flex flex-col gap-2">
          {sources.map((source) => (
            <RssSourceCard
              key={source.id}
              clientId={clientId}
              role={role}
              source={source}
            />
          ))}
        </div>
      )}

      {canManage ? (
        isAddOpen ? (
          <RssSourceForm
            clientId={clientId}
            onCancel={() => setIsAddOpen(false)}
            onSaved={() => setIsAddOpen(false)}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => setIsAddOpen(true)}
              className="flex items-center gap-1.5 rounded-control px-1 py-1 text-small font-medium text-link hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-orange/50 focus-visible:ring-offset-2"
            >
              <Plus aria-hidden="true" className="h-4 w-4" />
              Add RSS / page source
            </button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isImporting}
              onClick={handleImportCurated}
            >
              <Sparkles className="mr-1.5 h-3.5 w-3.5" />
              {isImporting
                ? "Importing curated sources…"
                : "Import 20 curated sources (paused)"}
            </Button>
          </div>
        )
      ) : null}
    </div>
  );
}
