import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

import { displayNotes } from "@/features/content-bank/schemas";
import { StandalonePostForm } from "@/features/posts/generate/standalone-post-form";

describe("Create post source choice", () => {
  it("offers a Content Bank entry as a source when entries can be chosen here", () => {
    const html = renderToStaticMarkup(
      createElement(StandalonePostForm, {
        clientId: "client-1",
        documents: [],
        documentsUnavailable: false,
        canUpload: false,
        initialContentBankSource: null,
        initialSourceError: null,
        draftBlockedReason: null,
        contentBankOptions: Promise.resolve([]),
      }),
    );
    expect(html).toContain('<option value="content_bank">Content Bank entry</option>');
  });
});

describe("notes shown on screen", () => {
  it("hides only the month planner's leading tracking line", () => {
    expect(displayNotes("[month-plan:abc:2026-12-04:0123456789ab]\nWhat happened")).toBe("What happened");
    expect(displayNotes("A note about [month-plan:abc] inside the text")).toBe("A note about [month-plan:abc] inside the text");
    expect(displayNotes(null)).toBeNull();
  });
});
