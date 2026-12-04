import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ListError } from "@/components/ui/list-error";
import { PageHeader } from "@/components/ui/page-header";
import { ContentBankPanel } from "@/features/content-bank/content-bank-panel";
import { getContentBankEntries } from "@/features/content-bank/queries";
import { getServerUser } from "@/lib/supabase/session";
import { getCurrentUserAccessForClient } from "@/lib/access/client-access";

export const metadata: Metadata = { title: "Content Bank" };

export default async function ContentBankPage({
  params,
}: {
  params: Promise<{ client_id: string }>;
}) {
  const { client_id: clientId } = await params;
  const { user } = await getServerUser();

  if (!user) {
    redirect("/login");
  }

  const access = await getCurrentUserAccessForClient(user.id, clientId);
  if (!access) {
    redirect("/clients");
  }

  const result = await getContentBankEntries(clientId);

  if (!result.ok) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Content Bank" />
        <ListError />
      </div>
    );
  }

  return (
    <ContentBankPanel
      clientId={clientId}
      role={access.role}
      permissions={access.permissions}
      entries={result.entries}
    />
  );
}
