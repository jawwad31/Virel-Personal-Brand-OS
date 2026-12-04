import type { ReactNode } from "react";

import { Card, CardContent } from "@/components/ui/card";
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
      <CardContent className="pt-4 sm:pt-6">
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
