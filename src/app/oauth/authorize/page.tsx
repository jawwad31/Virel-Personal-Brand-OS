import type { Metadata } from "next";
import Image from "next/image";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServerUser } from "@/lib/supabase/session";
import { getOAuthClient } from "@/lib/mcp/oauth";
import { OAuthConsentClient } from "./consent-client";

function pickParam(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : Array.isArray(value) ? (value[0] ?? "") : "";
}

export const metadata: Metadata = { title: "Authorize access" };

export default async function OAuthAuthorizePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const oauthClientId = pickParam(params.client_id);
  const redirectUri = pickParam(params.redirect_uri);
  const responseType = pickParam(params.response_type);
  const codeChallenge = pickParam(params.code_challenge);
  const codeChallengeMethod = pickParam(params.code_challenge_method) || "S256";
  const scope = pickParam(params.scope) || "virel:read virel:write";
  const state = pickParam(params.state);

  const oauthClient = oauthClientId ? await getOAuthClient(oauthClientId) : null;
  const isValidRequest =
    Boolean(oauthClient) &&
    responseType === "code" &&
    codeChallengeMethod === "S256" &&
    codeChallenge.length >= 20 &&
    Boolean(redirectUri) &&
    Boolean(oauthClient?.redirectUris.includes(redirectUri));

  if (!isValidRequest || !oauthClient) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4">
        <div className="w-full max-w-[460px] rounded-dialog border border-border-subtle bg-white p-8 shadow-md">
          <h1 className="font-heading text-2xl font-semibold text-near-black">
            Virel MCP Server
          </h1>
          <p className="mt-3 text-small text-danger-strong">
            Invalid or incomplete OAuth authorization request. Start the
            connection again from ChatGPT or your MCP client.
          </p>
        </div>
      </main>
    );
  }

  const { user } = await getServerUser();
  let workspaces: Array<{ id: string; name: string; role: string }> = [];

  if (user) {
    const admin = createAdminClient();
    const { data: rows } = await admin
      .from("client_access")
      .select("client_id, role, clients(id, name, deleted_at)")
      .eq("user_id", user.id)
      .eq("invitation_status", "accepted");

    workspaces = (rows ?? [])
      .map((row) => {
        const client = Array.isArray(row.clients) ? row.clients[0] : row.clients;
        if (!client || client.deleted_at) return null;
        return {
          id: String(client.id),
          name: String(client.name),
          role: String(row.role),
        };
      })
      .filter((w): w is { id: string; name: string; role: string } => Boolean(w));
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-8">
      <div className="w-full max-w-[480px] rounded-dialog border border-border-subtle bg-white p-8 shadow-md">
        <div className="mb-6 flex items-center gap-3">
          <Image
            src="/virel-icon.png"
            alt=""
            width={36}
            height={36}
            unoptimized
            className="h-9 w-9 shrink-0 rounded-xl"
          />
          <div>
            <p className="text-caption font-semibold uppercase tracking-wide text-link">
              OAuth 2.1 · PKCE
            </p>
            <h1 className="mt-0.5 font-heading text-2xl font-semibold text-near-black">
              Virel MCP Server
            </h1>
          </div>
        </div>

        <OAuthConsentClient
          signedIn={Boolean(user)}
          userEmail={user?.email ?? null}
          clientName={oauthClient.clientName}
          oauthClientId={oauthClient.clientId}
          redirectUri={redirectUri}
          codeChallenge={codeChallenge}
          scope={scope}
          state={state}
          workspaces={workspaces}
        />
      </div>
    </main>
  );
}
