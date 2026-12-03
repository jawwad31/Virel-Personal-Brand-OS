"use client";

import { Plus, Rss, Sparkles } from "lucide-react";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Badge } from "@/components/ui/badge";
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

const TIER_GROUPS: Array<{
  tier: "A" | "B" | "C" | null;
  title: string;
  description: string;
}> = [
  {
    tier: "A",
    title: "Category A — Official Platforms",
    description:
      "Changelogs, release notes, developer docs, and official platform blogs (RSS, Atom, and HTML SHA-256 page monitoring).",
  },
  {
    tier: "B",
    title: "Category B — Industry Publications",
    description:
      "Verified trade press and specialist marketing publications.",
  },
  {
    tier: "C",
    title: "Category C — Engineering & Technical",
    description:
      "Engineering and ML blogs covering ad ranking, measurement, and applied systems.",
  },
  {
    tier: null,
    title: "Other / Uncategorized Sources",
    description: "Custom sources without a Category A, B, or C tier assigned.",
  },
];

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

  const activeCount = sources.filter((s) => s.active).length;

  return (
    <div className="flex flex-col gap-5">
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
        <>
          <div className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
            <Badge variant="success">{activeCount} active</Badge>
            <Badge variant="outline">{sources.length} total monitored sources</Badge>
            <span>
              Active sources are automatically checked during Research &amp; Briefings runs
              matching their Category Tier (A / B / C).
            </span>
          </div>

          <div className="flex flex-col gap-6">
            {TIER_GROUPS.map((group) => {
              const items = sources.filter((s) =>
                group.tier === null ? !s.categoryTier : s.categoryTier === group.tier,
              );
              if (items.length === 0) return null;
              const groupActive = items.filter((s) => s.active).length;
              return (
                <section key={group.tier ?? "other"} className="flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border-subtle pb-1.5">
                    <div>
                      <h3 className="text-body font-semibold text-near-black">
                        {group.title}
                      </h3>
                      <p className="text-caption text-muted-foreground">
                        {group.description}
                      </p>
                    </div>
                    <Badge variant="outline">
                      {groupActive} / {items.length} active
                    </Badge>
                  </div>
                  <div className="flex flex-col gap-2">
                    {items.map((source) => (
                      <RssSourceCard
                        key={source.id}
                        clientId={clientId}
                        role={role}
                        source={source}
                      />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        </>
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
