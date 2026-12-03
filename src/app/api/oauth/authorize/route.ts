import { NextResponse } from "next/server";
import { z } from "zod";
import { canAccessClient } from "@/lib/access/client-access";
import { writeAuditLog } from "@/lib/audit/log";
import {
  createAuthorizationCode,
  getOAuthClient,
} from "@/lib/mcp/oauth";
import { createClient } from "@/lib/supabase/server";
import { getServerUser } from "@/lib/supabase/session";

const signInBodySchema = z.object({
  action: z.literal("signin"),
  email: z.string().trim().email(),
  password: z.string().min(1).max(200),
});

const authorizeBodySchema = z.object({
  decision: z.enum(["allow", "deny"]),
  oauthClientId: z.string().min(1).max(200),
  workspaceClientId: z.string().uuid().optional(),
  redirectUri: z.string().url().max(2_000),
  codeChallenge: z.string().min(20).max(256),
  scope: z.string().max(200).default("virel:read virel:write"),
  state: z.string().max(500).optional(),
});

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);

  const signInParsed = signInBodySchema.safeParse(body);
  if (signInParsed.success) {
    const supabase = await createClient();
    const { error } = await supabase.auth.signInWithPassword({
      email: signInParsed.data.email,
      password: signInParsed.data.password,
    });
    if (error) {
      return NextResponse.json(
        { ok: false, message: "Invalid email or password." },
        { status: 401 },
      );
    }
    return NextResponse.json({ ok: true });
  }

  const { user } = await getServerUser();
  if (!user) {
    return NextResponse.json(
      { ok: false, message: "Sign in to Virel before authorizing." },
      { status: 401 },
    );
  }

  const parsed = authorizeBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: "Invalid OAuth authorization request." },
      { status: 400 },
    );
  }

  const {
    decision,
    oauthClientId,
    workspaceClientId,
    redirectUri,
    codeChallenge,
    scope,
    state,
  } = parsed.data;

  const oauthClient = await getOAuthClient(oauthClientId);
  if (!oauthClient || !oauthClient.redirectUris.includes(redirectUri)) {
    return NextResponse.json(
      { ok: false, message: "Unknown OAuth client or redirect_uri." },
      { status: 400 },
    );
  }

  const callbackUrl = new URL(redirectUri);

  if (decision === "deny") {
    callbackUrl.searchParams.set("error", "access_denied");
    callbackUrl.searchParams.set("error_description", "User denied authorization.");
    if (state) callbackUrl.searchParams.set("state", state);
    return NextResponse.json({ ok: true, redirectUrl: callbackUrl.toString() });
  }

  if (!workspaceClientId || !(await canAccessClient(user.id, workspaceClientId))) {
    return NextResponse.json(
      { ok: false, message: "Select a workspace you have access to." },
      { status: 403 },
    );
  }

  const codeResult = await createAuthorizationCode({
    oauthClientId,
    userId: user.id,
    workspaceClientId,
    redirectUri,
    codeChallenge,
    scope,
  });

  if (!codeResult.ok) {
    return NextResponse.json(
      { ok: false, message: codeResult.message },
      { status: 500 },
    );
  }

  await writeAuditLog({
    clientId: workspaceClientId,
    userId: user.id,
    action: "mcp_oauth_authorized",
    entityType: "client",
    entityId: workspaceClientId,
    metadata: {
      oauth_client_id: oauthClientId,
      oauth_client_name: oauthClient.clientName,
      scope,
    },
  });

  callbackUrl.searchParams.set("code", codeResult.code);
  if (state) callbackUrl.searchParams.set("state", state);

  return NextResponse.json({ ok: true, redirectUrl: callbackUrl.toString() });
}
