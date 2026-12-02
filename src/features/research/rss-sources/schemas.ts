import { z } from "zod";

export const SOURCE_KINDS = ["rss", "atom", "page"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export const SOURCE_KIND_LABELS: Record<SourceKind, string> = {
  rss: "RSS feed",
  atom: "Atom feed",
  page: "HTML page (SHA-256)",
};

export const SOURCE_CATEGORY_TIERS = ["A", "B", "C"] as const;
export type SourceCategoryTier = (typeof SOURCE_CATEGORY_TIERS)[number];

export const SOURCE_CATEGORY_TIER_LABELS: Record<SourceCategoryTier, string> = {
  A: "Cat A · Official platform",
  B: "Cat B · Industry publication",
  C: "Cat C · Engineering & technical",
};

export const SOURCE_PRIORITIES = ["highest", "standard", "low"] as const;
export type SourcePriority = (typeof SOURCE_PRIORITIES)[number];

export const SOURCE_CHECK_METHODS = ["feed_item_ids", "sha256"] as const;
export type SourceCheckMethod = (typeof SOURCE_CHECK_METHODS)[number];

/**
 * Base content columns this feature reads/writes on rss_sources.
 */
export const RSS_SOURCE_COLUMNS = [
  "source_name",
  "feed_url",
  "category",
  "recency_days",
] as const;

export const RSS_SOURCE_EXTENDED_COLUMNS = [
  ...RSS_SOURCE_COLUMNS,
  "source_kind",
  "category_tier",
  "priority",
  "check_method",
] as const;

export type RssSourceColumn = (typeof RSS_SOURCE_COLUMNS)[number];

const requiredText = (max: number, message: string) =>
  z.string().trim().min(1, message).max(max);
const optionalText = (max: number) => z.string().trim().max(max);

export const rssSourceFormSchema = z.object({
  sourceName: requiredText(200, "Source name is required."),
  feedUrl: requiredText(2000, "Source URL is required.").superRefine((value, ctx) => {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Enter a valid http or https URL.",
      });
      return;
    }

    if (url.protocol !== "http:" && url.protocol !== "https:") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Enter a valid http or https URL.",
      });
    }
  }),
  category: optionalText(100),
  recencyDays: z.coerce
    .number()
    .int("Recency window must be a whole number of days.")
    .min(1, "Recency window must be at least 1 day.")
    .max(365, "Recency window cannot be more than 365 days."),
  sourceKind: z.enum(SOURCE_KINDS).default("rss"),
  categoryTier: z
    .union([z.enum(SOURCE_CATEGORY_TIERS), z.literal("")])
    .default(""),
  priority: z.enum(SOURCE_PRIORITIES).default("standard"),
});

export type RssSourceFormInput = z.infer<typeof rssSourceFormSchema>;

function emptyToNull(value: string): string | null {
  return value.length === 0 ? null : value;
}

/**
 * Maps validated form input to the base rss_sources columns.
 */
export function toRssSourceRow(input: RssSourceFormInput) {
  return {
    source_name: input.sourceName,
    feed_url: input.feedUrl,
    category: emptyToNull(input.category),
    recency_days: input.recencyDays,
  } satisfies Record<RssSourceColumn, unknown>;
}

/**
 * Maps validated form input to the extended Channel 3 curated monitoring columns.
 */
export function toExtendedRssSourceRow(input: RssSourceFormInput) {
  return {
    ...toRssSourceRow(input),
    source_kind: input.sourceKind,
    category_tier: emptyToNull(input.categoryTier),
    priority: input.priority,
    check_method: input.sourceKind === "page" ? "sha256" : "feed_item_ids",
  };
}
