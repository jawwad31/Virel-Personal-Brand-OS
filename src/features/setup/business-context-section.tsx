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
}: {
  clientId: string;
  role: EffectiveClientRole;
}) {
  const result = await getClientBusinessContext(clientId);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <FileText aria-hidden="true" className="h-5 w-5 text-link" />
          <CardTitle>Personal Brand &amp; Context</CardTitle>
        </div>
        <CardDescription>
          Your personal brand identity, voice, visual design system, and company adjacency
          that Planning, Drafting, Graphic Briefs, and QA draw from.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {result.ok ? (
          <BusinessContextForm
            clientId={clientId}
            role={role}
            context={result.context}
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
