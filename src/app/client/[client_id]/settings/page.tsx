import { redirect } from "next/navigation";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ListError } from "@/components/ui/list-error";
import { PageHeader } from "@/components/ui/page-header";
import { AccountTeamManagement } from "@/features/access-management/team-management";
import { AccountUserProvisionForm } from "@/features/access-management/user-provision-form";
import {
  InviteMemberButton,
  InviteMemberPanel,
  InviteMemberScope,
} from "@/features/access-management/invite-member";
import { getAccountTeam } from "@/features/access-management/queries";
import { SettingsTabs, type SettingsTab } from "@/features/setup/settings-tabs";
import { BusinessContextSection } from "@/features/setup/business-context-section";
import { OperationalLogsPanel } from "@/features/setup/operational-logs-panel";
import { getOperationalLogs } from "@/features/setup/operational-logs-queries";
import { DocumentManager } from "@/features/documents/document-manager";
import { listClientDocuments } from "@/features/documents/service";
import { VisualReferenceLibrary } from "@/features/visual-references/visual-reference-library";
import { listVisualReferences } from "@/features/visual-references/service";
import {
  canRoleManageClientUsers,
  canRoleViewOperationalLogs,
} from "@/lib/access/roles";
import { getCurrentUserRoleForClient } from "@/lib/access/client-access";
import { getServerUser } from "@/lib/supabase/session";

export default async function SetupPage({
  params,
  searchParams,
}: {
  params: Promise<{ client_id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { client_id: clientId } = await params;
  const { tab } = await searchParams;
  const { user } = await getServerUser();

  if (!user) {
    redirect("/login");
  }

  const role = await getCurrentUserRoleForClient(user.id, clientId);
  const description =
    "Manage your business & profile setup, team access, and activity logs.";

  return (
    <InviteMemberScope>
      {role ? (
        <SettingsTabs
          title="Settings"
          description={description}
          initialTab={typeof tab === "string" ? tab : undefined}
          tabs={[
            {
              id: "business",
              label: "Business & Profile setup",
              content: (
                <BusinessContextSection
                  clientId={clientId}
                  role={role}
                  visualReferencesSlot={
                    <VisualReferencesSection clientId={clientId} role={role} />
                  }
                  profileDocsSlot={
                    <DocumentsSection clientId={clientId} role={role} />
                  }
                />
              ),
            },
            ...(canRoleManageClientUsers(role)
              ? [
                  {
                    id: "team" as const,
                    label: "Team Access",
                    action: <InviteMemberButton />,
                    content: (
                      <div className="flex flex-col gap-6">
                        <p className="max-w-3xl text-small text-muted-foreground">
                          Create users with immediate access, choose Account User
                          permissions, and manage passwords. No email is sent.
                        </p>
                        <InviteMemberPanel>
                          <AccountUserProvisionForm clientId={clientId} />
                        </InviteMemberPanel>
                        <TeamAccessList clientId={clientId} />
                      </div>
                    ),
                  },
                ]
              : []),
            ...(canRoleViewOperationalLogs(role)
              ? [
                  {
                    id: "logs" as const,
                    label: "Activity and AI Logs",
                    content: <OperationalLogsSection clientId={clientId} />,
                  },
                ]
              : []),
          ] satisfies SettingsTab[]}
        />
      ) : (
        <PageHeader title="Settings" description={description} />
      )}
    </InviteMemberScope>
  );
}

async function DocumentsSection({
  clientId,
  role,
}: {
  clientId: string;
  role: NonNullable<Awaited<ReturnType<typeof getCurrentUserRoleForClient>>>;
}) {
  const docs = await listClientDocuments(clientId);
  return (
    <DocumentManager
      clientId={clientId}
      role={role}
      documents={docs}
      profileReferenceOnly
    />
  );
}

async function VisualReferencesSection({
  clientId,
  role,
}: {
  clientId: string;
  role: NonNullable<Awaited<ReturnType<typeof getCurrentUserRoleForClient>>>;
}) {
  const result = await listVisualReferences(clientId);
  if (!result.ok) {
    return <ListError />;
  }
  return (
    <VisualReferenceLibrary
      clientId={clientId}
      role={role}
      initialReferences={result.references}
      tableUnavailable={result.tableUnavailable}
    />
  );
}

async function TeamAccessList({ clientId }: { clientId: string }) {
  const result = await getAccountTeam(clientId);

  if (!result.ok) {
    return <ListError />;
  }

  return <AccountTeamManagement clientId={clientId} members={result.members} />;
}

async function OperationalLogsSection({ clientId }: { clientId: string }) {
  const result = await getOperationalLogs(clientId);

  if (!result.ok) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Activity &amp; AI Logs</CardTitle>
          <CardDescription>
            Owner-only operational view of recent client activity and safe AI
            usage metadata.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ListError />
        </CardContent>
      </Card>
    );
  }

  return (
    <OperationalLogsPanel
      auditLogs={result.auditLogs}
      llmLogs={result.llmLogs}
    />
  );
}
