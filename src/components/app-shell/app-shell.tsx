import type { ReactNode } from "react";

import type { ClientPermission, EffectiveClientRole } from "@/lib/access/roles";

import { AppSidebar } from "./app-sidebar";
import { MobileClientNav } from "./mobile-client-nav";

export function AppShell({
  clientId,
  clientName,
  role,
  permissions,
  postsNeedingYou,
  children,
}: {
  clientId: string;
  clientName: string;
  role: EffectiveClientRole;
  permissions: ClientPermission[];
  postsNeedingYou: number;
  children: ReactNode;
}) {
  // Standalone Research tab is hidden while research is triaged in Content Bank -> AI Research.
  const showResearch = false;
  void role;
  void permissions;

  return (
    <div className="lg:flex lg:min-h-screen">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-control focus:border focus:border-border-default focus:bg-white focus:px-3 focus:py-2 focus:text-small focus:font-medium focus:text-near-black"
      >
        Skip to content
      </a>
      <MobileClientNav
        clientId={clientId}
        clientName={clientName}
        showResearch={showResearch}
        postsNeedingYou={postsNeedingYou}
      />
      <AppSidebar
        clientId={clientId}
        clientName={clientName}
        showResearch={showResearch}
        postsNeedingYou={postsNeedingYou}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <main
          id="main-content"
          tabIndex={-1}
          data-client-shell
          className="group/shell w-full flex-1 overflow-x-clip bg-background p-4 sm:p-6 lg:px-8 lg:pb-6 lg:pt-0 focus:shadow-none"
        >
          <div className="mx-auto w-full max-w-[1280px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
