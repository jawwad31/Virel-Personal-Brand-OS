import type { ReactNode } from "react";
import { FileText } from "lucide-react";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { EffectiveClientRole } from "@/lib/access/roles";

import { BusinessContextForm } from "./business-context-form";
import { getClientBusinessContext } from "./queries";

export async function BusinessContextSection({
  clientId,
  role,
  visualReferencesSlot,
  profileDocsSlot,
}: {
  clientId: string;
  role: EffectiveClientRole;
  visualReferencesSlot?: ReactNode;
  profileDocsSlot?: ReactNode;
}) {
  const result = await getClientBusinessContext(clientId);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <FileText aria-hidden="true" className="h-5 w-5 text-link" />
          <CardTitle>Business &amp; Profile Setup</CardTitle>
        </div>
        <CardDescription>
          Configure your personal brand, company positioning, ideal client,
          offer, visual design system, and strategy documents that power
          Calendar, Planning, Drafting, and Graphic Briefs.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {result.ok ? (
          <BusinessContextForm
            clientId={clientId}
            role={role}
            context={result.context}
            visualReferencesSlot={visualReferencesSlot}
            profileDocsSlot={profileDocsSlot}
          />
        ) : (
          <p className="text-small text-danger-strong">
            We could not load business context. Please try again.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
