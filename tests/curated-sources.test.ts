import { describe, expect, it } from "vitest";

import {
  extractVisiblePageText,
  hashVisibleText,
  summarizePageDiff,
} from "@/features/research/rss-collector/page-digest";
import { CURATED_SOURCE_PRESETS } from "@/features/research/rss-sources/curated-presets";
import { rssSourceFormSchema } from "@/features/research/rss-sources/schemas";

describe("Curated Source Monitoring (Channel 3)", () => {
  it("extracts deterministic visible text, detects SHA-256 changes, and summarizes added lines", () => {
    const htmlV1 = `
      <html>
        <head><style>.hide{display:none}</style><script>const x = 1;</script></head>
        <body>
          <h1>Release Notes</h1>
          <p>October 1: Updated Conversions API attribution window defaults.</p>
          <p>September 15: New event match quality diagnostics rolled out.</p>
        </body>
      </html>
    `;
    const htmlV1SameVisible = `
      <html>
        <head><script>const y = 999;</script></head>
        <body>
          <h1>Release Notes</h1>
          <p>October 1: Updated Conversions API attribution window defaults.</p>
          <p>September 15: New event match quality diagnostics rolled out.</p>
        </body>
      </html>
    `;
    const htmlV2 = `
      <html>
        <body>
          <h1>Release Notes</h1>
          <p>October 8: Advantage+ Shopping campaigns now support incremental conversion lift testing.</p>
          <p>October 1: Updated Conversions API attribution window defaults.</p>
          <p>September 15: New event match quality diagnostics rolled out.</p>
        </body>
      </html>
    `;

    const text1 = extractVisiblePageText(htmlV1);
    const text1Same = extractVisiblePageText(htmlV1SameVisible);
    const text2 = extractVisiblePageText(htmlV2);

    expect(text1).not.toContain("display:none");
    expect(text1).not.toContain("const x");
    expect(hashVisibleText(text1)).toBe(hashVisibleText(text1Same));
    expect(hashVisibleText(text1)).not.toBe(hashVisibleText(text2));

    const diff = summarizePageDiff(text1, text2);
    expect(diff).toContain("Advantage+ Shopping campaigns");
    expect(diff).not.toContain("September 15");
  });

  it("validates all 20 curated Channel 3 presets across Categories A, B, and C", () => {
    expect(CURATED_SOURCE_PRESETS).toHaveLength(20);
    const tiers = { A: 0, B: 0, C: 0 };
    const kinds = { rss: 0, atom: 0, page: 0 };

    for (const preset of CURATED_SOURCE_PRESETS) {
      const parsed = rssSourceFormSchema.safeParse({
        sourceName: preset.sourceName,
        feedUrl: preset.feedUrl,
        category: preset.category,
        recencyDays: preset.recencyDays,
        sourceKind: preset.sourceKind,
        categoryTier: preset.categoryTier,
        priority: preset.priority,
      });
      expect(parsed.success).toBe(true);
      tiers[preset.categoryTier]++;
      kinds[preset.sourceKind]++;
    }

    expect(tiers).toEqual({ A: 16, B: 2, C: 2 });
    expect(kinds.page).toBeGreaterThanOrEqual(8);
  });
});
