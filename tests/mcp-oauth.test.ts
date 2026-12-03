import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  isAllowedRedirectUri,
  MCP_SERVER_NAME,
  sha256Hex,
  verifyPkceS256,
} from "@/lib/mcp/oauth";
import { ALL_VIREL_MCP_TOOLS, VIREL_MCP_TOOLS } from "@/lib/mcp/tools";

describe("Virel MCP Server & OAuth 2.1 PKCE", () => {
  it("verifies PKCE S256 code_verifier against code_challenge", () => {
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const challenge = createHash("sha256").update(verifier, "utf8").digest("base64url");

    expect(verifyPkceS256(verifier, challenge)).toBe(true);
    expect(verifyPkceS256("wrong-verifier", challenge)).toBe(false);
    expect(verifyPkceS256("", challenge)).toBe(false);
  });

  it("hashes tokens deterministically and never returns raw values", () => {
    const raw = "virel_at_secret_sample";
    const hash = sha256Hex(raw);
    expect(hash).toHaveLength(64);
    expect(hash).not.toContain("virel_at");
  });

  it("allows HTTPS and localhost redirect URIs and blocks plain HTTP remote URLs", () => {
    expect(isAllowedRedirectUri("https://chatgpt.com/connector_platform_oauth_redirect")).toBe(true);
    expect(isAllowedRedirectUri("http://localhost:3000/callback")).toBe(true);
    expect(isAllowedRedirectUri("http://evil.example.com/steal")).toBe(false);
    expect(isAllowedRedirectUri("javascript:alert(1)")).toBe(false);
  });

  it("exposes all 33 Virel MCP tools (21 core + 12 Slice B) with multi-workspace switching and valid schemas", () => {
    expect(MCP_SERVER_NAME).toBe("Virel MCP Server");
    expect(VIREL_MCP_TOOLS.length).toBe(33);
    expect(ALL_VIREL_MCP_TOOLS.length).toBe(33);

    const names = ALL_VIREL_MCP_TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);

    expect(names).toContain("list_workspaces");
    expect(names).toContain("get_workspace_overview");
    expect(names).toContain("update_brand_and_profile_setup");
    expect(names).toContain("upload_profile_doc");
    expect(names).toContain("create_content_bank_entry");
    expect(names).toContain("preview_month_plan");
    expect(names).toContain("commit_month_plan");
    expect(names).toContain("list_posts");
    expect(names).toContain("create_and_draft_post");
    expect(names).toContain("review_post_decision");
    expect(names).toContain("list_research_prompts");
    expect(names).toContain("run_research_prompt");
    expect(names).toContain("list_research_briefings");
    expect(names).toContain("get_research_briefing");
    expect(names).toContain("triage_research_finding");
    expect(names).toContain("list_curated_sources");
    expect(names).toContain("list_visual_references");
    expect(names).toContain("toggle_visual_reference");
    expect(names).toContain("list_newsletters");

    for (const tool of ALL_VIREL_MCP_TOOLS) {
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.description.length).toBeGreaterThan(10);
      if (tool.name !== "list_workspaces") {
        const props = (tool.inputSchema.properties ?? {}) as Record<string, unknown>;
        expect(props.workspaceId).toBeDefined();
      }
    }
  });
});
