import { redirect } from "next/navigation";
import { getLlmConfig } from "@/lib/llm/config";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ListError } from "@/components/ui/list-error";
import { PageHeader } from "@/components/ui/page-header";
import { getRecentResearchRuns } from "@/features/research/research-runs/queries";
import { ResearchRunsPanel } from "@/features/research/research-runs/research-runs-panel";
import { RunRssFeedsButton } from "@/features/research/run-research-agent/run-rss-feeds-button";
import { getRssSources } from "@/features/research/rss-sources/queries";
import { RssSourcesPanel } from "@/features/research/rss-sources/rss-sources-panel";
import { canRoleRunResearchAgent } from "@/lib/access/roles";
import { getServerUser } from "@/lib/supabase/session";
import { getCurrentUserAccessForClient } from "@/lib/access/client-access";
import {
  parseResearchTab,
  ResearchTabs,
} from "@/features/research/research-tabs";
import {
  getResearchSettings,
  getWebBriefings,
} from "@/features/research/web-research/queries";
import { listResearchPrompts } from "@/features/research/web-research/prompts-service";
import { PromptManagerPanel } from "@/features/research/web-research/prompt-manager-panel";
import { ResearchWorkbench } from "@/features/research/web-research/research-workbench";
import { getAutomationView } from "@/features/research/automation/service";
import { AutomationPanel } from "@/features/research/automation/automation-panel";
import {
  canContributeResearch,
  canDraftPosts,
  canManageIdeas,
} from "@/lib/access/client-access";
import { cannotReason } from "@/lib/access/permission-copy";

const PAGE_DESCRIPTION: Record<"briefings" | "rss" | "runs", string> = {
  briefings:
    "Unified research inbox: runs Channel 3 curated monitoring (Tiers A/B/C) + Channel 1 live web research, and delivers deduplicated 8-part findings for your review.",
  rss: "Channel 3 Curated Source Inventory grouped by Category A (Official Platforms), Category B (Industry Publications), and Category C (Engineering & Technical). Active sources automatically feed into Research & Briefings.",
  runs: "History of manual and scheduled research runs.",
};

export default async function ResearchPage({
  params,
  searchParams,
}: {
  params: Promise<{ client_id: string }>;
  searchParams: Promise<{
    tab?: string;
    briefing?: string;
  }>;
}) {
  const { client_id: clientId } = await params;
  const { tab: tabParam, briefing: briefingParam } = await searchParams;
  const activeTab = parseResearchTab(tabParam);
  const { user } = await getServerUser();

  if (!user) {
    redirect("/login");
  }

  const access = await getCurrentUserAccessForClient(user.id, clientId);
  const role = access?.role ?? null;
  const onCurated = activeTab === "rss";
  const sourcesResult = role ? await getRssSources(clientId) : null;
  const runsResult =
    role && activeTab === "runs" ? await getRecentResearchRuns(clientId) : null;
  const canManage = !!role && canRoleRunResearchAgent(role);
  const webResult =
    activeTab === "briefings" && role
      ? await Promise.allSettled([
          canManage ? getResearchSettings(clientId) : Promise.resolve(null),
          getWebBriefings(clientId, briefingParam),
          Promise.all([
            canDraftPosts(user.id, clientId),
            canManageIdeas(user.id, clientId),
            canContributeResearch(user.id, clientId),
          ]),
          getAutomationView(clientId, canManage),
          listResearchPrompts(clientId),
        ])
      : null;

  const activeCuratedCount = sourcesResult?.ok
    ? sourcesResult.sources.filter((s) => s.active).length
    : undefined;

  const tabsStrip = (
    <ResearchTabs
      clientId={clientId}
      activeTab={activeTab}
      counts={{
        rss: activeCuratedCount,
      }}
    />
  );

  const briefingsInWorkbench =
    activeTab === "briefings" &&
    webResult !== null &&
    webResult[0].status === "fulfilled" &&
    webResult[1].status === "fulfilled" &&
    webResult[2].status === "fulfilled";
  const automation = webResult?.[3] ?? null;
  const automationView =
    automation?.status === "fulfilled" ? automation.value : null;
  const scheduleSlot = automationView ? (
    <AutomationPanel
      key={`${clientId}:${automationView.schedule.version}:${automationView.versions[0]?.id ?? "none"}:${automationView.sources.map((s) => s.enabled).join()}`}
      clientId={clientId}
      view={automationView}
      part="schedule"
    />
  ) : automation?.status === "rejected" ? (
    <p role="alert" className="text-small text-danger-strong">
      Research automation could not be loaded. An administrator must check its
      deployment setup.
    </p>
  ) : null;
  const promptsRes = webResult?.[4] ?? null;
  const promptsSlot =
    promptsRes?.status === "fulfilled" && promptsRes.value.ok ? (
      <PromptManagerPanel
        clientId={clientId}
        initialPrompts={promptsRes.value.prompts}
        canManage={canManage}
        tableUnavailable={promptsRes.value.tableUnavailable}
      />
    ) : null;
  const sourcesSlot = automationView?.canManage ? (
    <AutomationPanel
      key={`sources:${clientId}:${automationView.schedule.version}:${automationView.versions[0]?.id ?? "none"}`}
      clientId={clientId}
      view={automationView}
      part="sources"
    />
  ) : null;

  return (
    <div className="flex flex-col gap-6">
      {briefingsInWorkbench ? null : (
        <PageHeader
          title="Research"
          description={PAGE_DESCRIPTION[activeTab]}
          action={
            onCurated && role ? (
              <RunRssFeedsButton
                clientId={clientId}
                canRun={canManage}
                disabledReason={
                  canManage
                    ? null
                    : "Only Account Admins can run curated source checks."
                }
              />
            ) : undefined
          }
        />
      )}

      {briefingsInWorkbench ? null : tabsStrip}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {activeTab === "briefings" && webResult ? (
          <div className="lg:col-span-2">
            {webResult[0].status === "fulfilled" &&
            webResult[1].status === "fulfilled" &&
            webResult[2].status === "fulfilled" ? (
              <ResearchWorkbench
                key={`${clientId}:${webResult[0].value?.revision ?? "member"}`}
                clientId={clientId}
                settings={webResult[0].value}
                briefings={webResult[1].value}
                canManage={canManage}
                canCreatePosts={webResult[2].value[0] && webResult[2].value[1]}
                createPostsReason={cannotReason("create posts", [
                  ...(webResult[2].value[1] ? [] : ["ideas_manage" as const]),
                  ...(webResult[2].value[0] ? [] : ["posts_draft" as const]),
                ])}
                canSave={webResult[2].value[2]}
                saveReason={cannotReason("save findings to the Content Bank", [
                  "research_contribute" as const,
                ])}
                canAddToCalendar={webResult[2].value[1]}
                addToCalendarReason={cannotReason(
                  "add entries to the calendar",
                  ["ideas_manage" as const],
                )}
                providerConfigured={!!getLlmConfig("webResearch")}
                openBriefingId={briefingParam}
                promptsSlot={promptsSlot}
                scheduleSlot={scheduleSlot}
                sourcesSlot={sourcesSlot}
                tabsSlot={tabsStrip}
              />
            ) : (
              <ListError />
            )}
          </div>
        ) : null}

        {onCurated ? (
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Curated Source Monitoring (Channel 3 — Tiers A / B / C)</CardTitle>
              <CardDescription>
                Manage your official platform changelogs, industry publications, and engineering
                sources. Active sources are checked automatically during every Research &amp;
                Briefings run and merged into your unified briefings with true Collector provenance.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {role && sourcesResult ? (
                sourcesResult.ok ? (
                  <RssSourcesPanel
                    clientId={clientId}
                    role={role}
                    sources={sourcesResult.sources}
                  />
                ) : (
                  <ListError />
                )
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        {activeTab === "runs" ? (
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Research runs</CardTitle>
              <CardDescription>
                History of manual and scheduled research runs.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {role && runsResult ? (
                runsResult.ok ? (
                  <ResearchRunsPanel runs={runsResult.runs} />
                ) : (
                  <ListError />
                )
              ) : null}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
