import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import { collectSource } from "./collect-source";

export type CollectForClientSummary = {
  sourcesProcessed: number;
  totalFetched: number;
  totalNew: number;
  changedPages: number;
  skippedDuplicate: number;
  skippedInvalid: number;
  skippedStale: number;
  skippedError: number;
  skippedSources: number;
  loadError: boolean;
  errors: { sourceId: string; sourceName: string; message: string }[];
};

/**
 * Collects every active, non-archived curated source for one client (optionally
 * scoped to specific Channel 3 Category Tiers A/B/C). Uses the service-role client,
 * scoped to one client_id throughout.
 */
export async function collectForClient(
  clientId: string,
  options: {
    maxSources?: number;
    categoryTiers?: Array<"A" | "B" | "C">;
    beforeSource?: () => Promise<void>;
  } = {},
): Promise<CollectForClientSummary> {
  const admin = createAdminClient();

  const summary: CollectForClientSummary = {
    sourcesProcessed: 0,
    totalFetched: 0,
    totalNew: 0,
    changedPages: 0,
    skippedDuplicate: 0,
    skippedInvalid: 0,
    skippedStale: 0,
    skippedError: 0,
    skippedSources: 0,
    loadError: false,
    errors: [],
  };

  let query = admin
    .from("rss_sources")
    .select(
      "id, client_id, source_name, feed_url, recency_days, source_kind, category_tier, check_method, content_sha256, last_text_snapshot, consecutive_failures",
      { count: "exact" },
    )
    .eq("client_id", clientId)
    .eq("active", true)
    .is("deleted_at", null);
  if (options.categoryTiers && options.categoryTiers.length > 0) {
    query = query.in("category_tier", options.categoryTiers);
  }
  if (options.maxSources) query = query.order("id").limit(options.maxSources);
  const extendedRes = await query;

  type SourceRow = {
    id: string;
    client_id: string;
    source_name: string;
    feed_url: string;
    recency_days: number;
    source_kind?: "rss" | "atom" | "page";
    check_method?: "feed_item_ids" | "sha256";
    content_sha256?: string | null;
    last_text_snapshot?: string | null;
    consecutive_failures?: number;
  };

  let sources: SourceRow[] | null = extendedRes.data as SourceRow[] | null;
  let error = extendedRes.error;
  let count = extendedRes.count;

  if (error && (error.code === "42703" || /column/i.test(error.message))) {
    let fallbackQuery = admin
      .from("rss_sources")
      .select("id, client_id, source_name, feed_url, recency_days", {
        count: "exact",
      })
      .eq("client_id", clientId)
      .eq("active", true)
      .is("deleted_at", null);
    if (options.maxSources) {
      fallbackQuery = fallbackQuery.order("id").limit(options.maxSources);
    }
    const fallbackRes = await fallbackQuery;
    sources = fallbackRes.data as SourceRow[] | null;
    error = fallbackRes.error;
    count = fallbackRes.count;
  }

  if (error || !sources) {
    summary.loadError = true;
    return summary;
  }
  summary.skippedSources = Math.max(
    0,
    (count ?? sources.length) - sources.length,
  );

  for (const source of sources) {
    await options.beforeSource?.();
    const result = await collectSource(admin, {
      id: source.id,
      clientId: source.client_id,
      sourceName: source.source_name,
      feedUrl: source.feed_url,
      recencyDays: source.recency_days,
      sourceKind: source.source_kind ?? "rss",
      checkMethod: source.check_method ?? "feed_item_ids",
      contentSha256: source.content_sha256 ?? null,
      lastTextSnapshot: source.last_text_snapshot ?? null,
      consecutiveFailures: source.consecutive_failures ?? 0,
    });

    summary.sourcesProcessed += 1;
    summary.totalFetched += result.fetched;
    summary.totalNew += result.inserted;
    if (result.pageChanged) summary.changedPages += 1;
    summary.skippedDuplicate += result.skippedDuplicate;
    summary.skippedInvalid += result.skippedInvalid;
    summary.skippedStale += result.skippedStale;

    if (result.error) {
      summary.skippedError += 1;
      summary.errors.push({
        sourceId: source.id,
        sourceName: source.source_name,
        message: result.error,
      });
    }
  }

  return summary;
}
