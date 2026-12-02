import { createHash } from "node:crypto";

export const MIN_VISIBLE_PAGE_CHARS = 100;
export const MAX_TEXT_SNAPSHOT_CHARS = 40_000;

const ENTITY_MAP: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
};

/**
 * Strips scripts, styles, SVGs, comments, and HTML markup to produce deterministic
 * visible text lines suitable for SHA-256 change detection on changelog/release pages.
 */
export function extractVisiblePageText(html: string): string {
  const withoutBlocks = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|iframe|template)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");

  const withBreaks = withoutBlocks.replace(
    /<\/?(?:p|div|li|h[1-6]|br|tr|section|article|header|footer|main|nav)\b[^>]*>/gi,
    "\n",
  );

  const withoutTags = withBreaks.replace(/<[^>]+>/g, " ");
  const decoded = withoutTags.replace(
    /&(?:nbsp|amp|lt|gt|quot|#39|apos);/gi,
    (match) => ENTITY_MAP[match.toLowerCase()] ?? match,
  );

  const lines = decoded
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length >= 2);

  return lines.join("\n").slice(0, MAX_TEXT_SNAPSHOT_CHARS);
}

export function hashVisibleText(visibleText: string): string {
  return createHash("sha256").update(visibleText, "utf8").digest("hex");
}

/**
 * Produces a concise summary of newly added visible text lines between two page
 * snapshots so page-change items carry real signal without storing raw HTML.
 */
export function summarizePageDiff(
  previousText: string | null,
  nextText: string,
  maxChars = 600,
): string {
  const nextLines = nextText
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length >= 8);

  if (!previousText) {
    return nextLines.slice(0, 5).join(" · ").slice(0, maxChars);
  }

  const prevSet = new Set(
    previousText
      .split("\n")
      .map((l) => l.trim().toLowerCase())
      .filter(Boolean),
  );

  const added = nextLines.filter((line) => !prevSet.has(line.toLowerCase()));
  if (added.length === 0) {
    return "Page content updated (structural or phrasing revision detected via SHA-256).";
  }
  return added.slice(0, 6).join(" · ").slice(0, maxChars);
}
