import { describe, expect, it } from "vitest";

import {
  ALLOWED_PLAYBOOK_FILES,
  PLAYBOOK_MANIFEST,
} from "@/lib/ai/playbooks/manifest";
import {
  loadContentPlaybook,
  loadPlanningPlaybook,
  loadReviewPlaybook,
  resolvePlaybookPath,
  validatePlaybookManifest,
} from "@/lib/ai/playbooks/loader";
import { planFixture } from "./fixtures/generation-inputs";

describe("production playbook manifest", () => {
  it("loads every explicitly allowlisted Markdown file", async () => {
    await expect(validatePlaybookManifest()).resolves.toBeUndefined();
    expect(ALLOWED_PLAYBOOK_FILES.length).toBeGreaterThanOrEqual(15);
    expect(ALLOWED_PLAYBOOK_FILES.every((file) => file.endsWith(".md"))).toBe(true);
  });

  it("keeps the root developer router and passive CSV references out of production prompts", () => {
    expect(ALLOWED_PLAYBOOK_FILES).not.toContain("SKILL.md");
    expect(
      ALLOWED_PLAYBOOK_FILES.some((file) => file.includes("posts-reference.csv")),
    ).toBe(false);
  });

  it("rejects paths outside the allowlist", () => {
    expect(() => resolvePlaybookPath("../AGENTS.md")).toThrow(/not allowlisted/);
  });

  it("composes ColdIQ stage-specific resources", async () => {
    const planning = await loadPlanningPlaybook();
    const content = await loadContentPlaybook(planFixture);
    const review = await loadReviewPlaybook(planFixture);

    expect(planning).toContain("ColdIQ LinkedIn Writing Guide");
    expect(planning).toContain("post-structure-templates.md#selection");
    expect(planning).toContain("comment_gated_lead_magnet");
    expect(content).toContain("#mistake_lesson");
    expect(content).not.toContain("#bab");
    expect(content).toContain("Ready-to-Paste Image Generation Prompts");
    expect(review).toContain("13-Item Pre-Publish Checklist");
    expect(review).not.toContain("Article Classification");
    expect(PLAYBOOK_MANIFEST.content).toContain(
      "resources/coldiq/coldiq-writing-guide.md",
    );
  });
});
