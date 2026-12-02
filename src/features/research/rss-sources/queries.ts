import "server-only";

import { createClient } from "@/lib/supabase/server";

import type {
  SourceCategoryTier,
  SourceCheckMethod,
  SourceKind,
  SourcePriority,
} from "./schemas";

export type RssSource = {
  id: string;
  sourceName: string;
  feedUrl: string;
  category: string | null;
  recencyDays: number;
  sourceKind: SourceKind;
  categoryTier: SourceCategoryTier | null;
  priority: SourcePriority;
  checkMethod: SourceCheckMethod;
  lastChangedAt: string | null;
  consecutiveFailures: number;
  active: boolean;
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
};

type RssSourceRow = {
  id: string;
  source_name: string;
  feed_url: string;
  category: string | null;
  recency_days: number;
  source_kind?: SourceKind | null;
  category_tier?: SourceCategoryTier | null;
  priority?: SourcePriority | null;
  check_method?: SourceCheckMethod | null;
  last_changed_at?: string | null;
  consecutive_failures?: number | null;
  active: boolean;
  last_checked_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
};

export type RssSourcesResult =
  | { ok: true; sources: RssSource[] }
  | { ok: false };

function mapRow(row: RssSourceRow): RssSource {
  return {
    id: row.id,
    sourceName: row.source_name,
    feedUrl: row.feed_url,
    category: row.category,
    recencyDays: row.recency_days,
    sourceKind: row.source_kind ?? "rss",
    categoryTier: row.category_tier ?? null,
    priority: row.priority ?? "standard",
    checkMethod: row.check_method ?? "feed_item_ids",
    lastChangedAt: row.last_changed_at ?? null,
    consecutiveFailures: row.consecutive_failures ?? 0,
    active: row.active,
    lastCheckedAt: row.last_checked_at,
    lastSuccessAt: row.last_success_at,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Active and inactive (but not archived) curated sources for one client, newest first.
 * Degrades cleanly if the Slice 4 Channel 3 migration columns have not been applied yet.
 */
export async function getRssSources(
  clientId: string,
): Promise<RssSourcesResult> {
  const supabase = await createClient();

  const extended = await supabase
    .from("rss_sources")
    .select(
      "id, source_name, feed_url, category, recency_days, source_kind, category_tier, priority, check_method, last_changed_at, consecutive_failures, active, last_checked_at, last_success_at, last_error, created_at, updated_at",
    )
    .eq("client_id", clientId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .returns<RssSourceRow[]>();

  if (!extended.error && extended.data) {
    return { ok: true, sources: extended.data.map(mapRow) };
  }

  const fallback = await supabase
    .from("rss_sources")
    .select(
      "id, source_name, feed_url, category, recency_days, active, last_checked_at, last_success_at, last_error, created_at, updated_at",
    )
    .eq("client_id", clientId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .returns<RssSourceRow[]>();

  if (fallback.error || !fallback.data) return { ok: false };

  return { ok: true, sources: fallback.data.map(mapRow) };
}
