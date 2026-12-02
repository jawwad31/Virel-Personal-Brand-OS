import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { isMissingTableError } from "@/lib/supabase/schema-errors";

import { MAX_ENTRIES_PER_FEED, SAFE_FEED_ERROR } from "./constants";
import { hashNormalizedUrl } from "./content-hash";
import { fetchFeed } from "./feed-fetch";
import { parseFeedEntries } from "./feed-parser";
import {
  extractVisiblePageText,
  hashVisibleText,
  MIN_VISIBLE_PAGE_CHARS,
  summarizePageDiff,
} from "./page-digest";
import { normalizeUrl } from "./url-normalization";

export type CollectSourceInput = {
  id: string;
  clientId: string;
  sourceName: string;
  feedUrl: string;
  recencyDays: number;
  sourceKind?: "rss" | "atom" | "page";
  checkMethod?: "feed_item_ids" | "sha256";
  contentSha256?: string | null;
  lastTextSnapshot?: string | null;
  consecutiveFailures?: number;
};

export type CollectSourceResult = {
  fetched: number;
  inserted: number;
  skippedDuplicate: number;
  skippedInvalid: number;
  skippedStale: number;
  pageChanged?: boolean;
  error: string | null;
};

const UNIQUE_VIOLATION = "23505";
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const SAFE_PAGE_EMPTY_ERROR =
  "Page returned too little visible text to monitor (possibly script-only or blocked).";

function isWithinRecencyWindow(
  publishedAt: string | null,
  recencyDays: number,
  nowMs: number,
): boolean {
  if (!publishedAt) return true;

  const publishedMs = new Date(publishedAt).getTime();
  if (Number.isNaN(publishedMs)) return true;

  return publishedMs >= nowMs - recencyDays * MS_PER_DAY;
}

async function updateSourceRow(
  admin: SupabaseClient,
  source: CollectSourceInput,
  extendedPatch: Record<string, unknown>,
  basePatch: Record<string, unknown>,
) {
  const { error } = await admin
    .from("rss_sources")
    .update(extendedPatch)
    .eq("id", source.id)
    .eq("client_id", source.clientId);

  if (error && (isMissingTableError(error) || error.code === "42703")) {
    await admin
      .from("rss_sources")
      .update(basePatch)
      .eq("id", source.id)
      .eq("client_id", source.clientId);
  }
}

/**
 * Collects one curated source (RSS, Atom, or HTML page monitored by visible-text SHA-256).
 * Never throws — a broken feed, empty JS shell, or timeout increments `consecutive_failures`
 * and records `last_error` on the source row (a failed fetch is NEVER treated as no change).
 */
export async function collectSource(
  admin: SupabaseClient,
  source: CollectSourceInput,
): Promise<CollectSourceResult> {
  const now = new Date().toISOString();
  const nowMs = Date.parse(now);
  const nextFailures = (source.consecutiveFailures ?? 0) + 1;
  const fetchResult = await fetchFeed(source.feedUrl);

  if (!fetchResult.ok) {
    await updateSourceRow(
      admin,
      source,
      {
        last_checked_at: now,
        last_error: fetchResult.error,
        consecutive_failures: nextFailures,
      },
      { last_checked_at: now, last_error: fetchResult.error },
    );

    return {
      fetched: 0,
      inserted: 0,
      skippedDuplicate: 0,
      skippedInvalid: 0,
      skippedStale: 0,
      error: fetchResult.error,
    };
  }

  // Channel 3 HTML page monitoring via visible-text SHA-256 digest
  if (source.sourceKind === "page" || source.checkMethod === "sha256") {
    const visibleText = extractVisiblePageText(fetchResult.body);
    if (visibleText.length < MIN_VISIBLE_PAGE_CHARS) {
      await updateSourceRow(
        admin,
        source,
        {
          last_checked_at: now,
          last_error: SAFE_PAGE_EMPTY_ERROR,
          consecutive_failures: nextFailures,
        },
        { last_checked_at: now, last_error: SAFE_PAGE_EMPTY_ERROR },
      );
      return {
        fetched: 0,
        inserted: 0,
        skippedDuplicate: 0,
        skippedInvalid: 0,
        skippedStale: 0,
        pageChanged: false,
        error: SAFE_PAGE_EMPTY_ERROR,
      };
    }

    const nextSha = hashVisibleText(visibleText);
    const hasBaseline = Boolean(source.contentSha256);
    const changed = hasBaseline && source.contentSha256 !== nextSha;

    let inserted = 0;
    let skippedDuplicate = 0;

    if (changed) {
      const normalizedUrl = normalizeUrl(source.feedUrl) ?? source.feedUrl;
      const diffSummary = summarizePageDiff(
        source.lastTextSnapshot ?? null,
        visibleText,
      );
      const { error: insertError } = await admin.from("market_signal_items").insert({
        client_id: source.clientId,
        rss_source_id: source.id,
        title: `${source.sourceName} updated (${now.slice(0, 10)})`,
        url: normalizedUrl,
        summary: diffSummary,
        published_at: now,
        source_name: source.sourceName,
        content_hash: hashNormalizedUrl(`${normalizedUrl}::${nextSha}`),
      });
      if (insertError) {
        if (insertError.code === UNIQUE_VIOLATION) skippedDuplicate += 1;
      } else {
        inserted += 1;
      }
    }

    await updateSourceRow(
      admin,
      source,
      {
        last_checked_at: now,
        last_success_at: now,
        last_error: null,
        consecutive_failures: 0,
        content_sha256: nextSha,
        last_text_snapshot: visibleText,
        ...(!hasBaseline || changed ? { last_changed_at: now } : {}),
      },
      { last_checked_at: now, last_success_at: now, last_error: null },
    );

    return {
      fetched: 1,
      inserted,
      skippedDuplicate,
      skippedInvalid: 0,
      skippedStale: 0,
      pageChanged: changed,
      error: null,
    };
  }

  let entries;
  try {
    entries = parseFeedEntries(fetchResult.body).slice(0, MAX_ENTRIES_PER_FEED);
  } catch {
    await updateSourceRow(
      admin,
      source,
      {
        last_checked_at: now,
        last_error: SAFE_FEED_ERROR,
        consecutive_failures: nextFailures,
      },
      { last_checked_at: now, last_error: SAFE_FEED_ERROR },
    );

    return {
      fetched: 0,
      inserted: 0,
      skippedDuplicate: 0,
      skippedInvalid: 0,
      skippedStale: 0,
      error: SAFE_FEED_ERROR,
    };
  }

  let inserted = 0;
  let skippedDuplicate = 0;
  let skippedInvalid = 0;
  let skippedStale = 0;

  for (const entry of entries) {
    const normalizedUrl = entry.url ? normalizeUrl(entry.url) : null;

    if (!entry.title || !normalizedUrl) {
      skippedInvalid += 1;
      continue;
    }

    if (!isWithinRecencyWindow(entry.publishedAt, source.recencyDays, nowMs)) {
      skippedStale += 1;
      continue;
    }

    const { error: insertError } = await admin.from("market_signal_items").insert({
      client_id: source.clientId,
      rss_source_id: source.id,
      title: entry.title,
      url: normalizedUrl,
      summary: entry.summary,
      published_at: entry.publishedAt,
      source_name: source.sourceName,
      content_hash: hashNormalizedUrl(normalizedUrl),
    });

    if (insertError) {
      if (insertError.code === UNIQUE_VIOLATION) {
        skippedDuplicate += 1;
      } else {
        skippedInvalid += 1;
      }
      continue;
    }

    inserted += 1;
  }

  await updateSourceRow(
    admin,
    source,
    {
      last_checked_at: now,
      last_success_at: now,
      last_error: null,
      consecutive_failures: 0,
      ...(inserted > 0 ? { last_changed_at: now } : {}),
    },
    { last_checked_at: now, last_success_at: now, last_error: null },
  );

  return {
    fetched: entries.length,
    inserted,
    skippedDuplicate,
    skippedInvalid,
    skippedStale,
    error: null,
  };
}
