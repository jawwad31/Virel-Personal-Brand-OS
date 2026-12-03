import "server-only";

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  CLIENT_PERMISSIONS,
  type ClientPermission,
  type ClientRole,
} from "@/lib/access/roles";

export const MCP_SERVER_NAME = "Virel MCP Server";
export const MCP_SERVER_VERSION = "1.0.0";
export const MCP_SCOPES = ["virel:read", "virel:write"] as const;

const CODE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const ACCESS_TOKEN_TTL_SEC = 24 * 60 * 60; // 24 hours
const REFRESH_TOKEN_TTL_SEC = 30 * 24 * 60 * 60; // 30 days

export function randomToken(byteLength = 32): string {
  return randomBytes(byteLength).toString("base64url");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/**
 * Verifies PKCE S256 challenge: BASE64URL(SHA256(code_verifier)) === code_challenge.
 */
export function verifyPkceS256(codeVerifier: string, codeChallenge: string): boolean {
  if (!codeVerifier || !codeChallenge) return false;
  const computed = createHash("sha256")
    .update(codeVerifier, "utf8")
    .digest("base64url");
  const a = Buffer.from(computed, "utf8");
  const b = Buffer.from(codeChallenge, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Resolves the public HTTPS origin dynamically from incoming headers (works seamlessly
 * on custom domains like https://virel.avelunecollective.com, workers.dev, and localhost).
 */
export function getPublicOrigin(request: Request): string {
  const url = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || request.headers.get("host") || url.host;
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto = forwardedProto || url.protocol.replace(":", "") || "https";
  return `${proto}://${host}`;
}

export function mcpCorsHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Session-Id",
    "Access-Control-Expose-Headers": "Mcp-Session-Id, WWW-Authenticate",
  };
}

export function isAllowedRedirectUri(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    if (parsed.protocol === "https:") return true;
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function registerOAuthClient(input: {
  clientName: string;
  redirectUris: string[];
}): Promise<
  | { ok: true; clientId: string; clientName: string; redirectUris: string[] }
  | { ok: false; message: string }
> {
  const cleanUris = input.redirectUris.filter(isAllowedRedirectUri);
  if (cleanUris.length === 0) {
    return { ok: false, message: "At least one valid HTTPS redirect_uri is required." };
  }

  const clientId = `virel_mcp_${randomToken(18)}`;
  const clientName = input.clientName.trim().slice(0, 120) || "MCP Client";
  const admin = createAdminClient();

  const { error } = await admin.from("mcp_oauth_clients").insert({
    client_id: clientId,
    client_name: clientName,
    redirect_uris: cleanUris,
    grant_types: ["authorization_code", "refresh_token"],
  });

  if (error) {
    return { ok: false, message: "Could not register OAuth client." };
  }

  return { ok: true, clientId, clientName, redirectUris: cleanUris };
}

export async function getOAuthClient(oauthClientId: string): Promise<{
  clientId: string;
  clientName: string;
  redirectUris: string[];
} | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("mcp_oauth_clients")
    .select("client_id, client_name, redirect_uris")
    .eq("client_id", oauthClientId)
    .maybeSingle<{
      client_id: string;
      client_name: string;
      redirect_uris: unknown;
    }>();

  if (error || !data) return null;
  const redirectUris = Array.isArray(data.redirect_uris)
    ? data.redirect_uris.filter((u): u is string => typeof u === "string")
    : [];

  return {
    clientId: data.client_id,
    clientName: data.client_name,
    redirectUris,
  };
}

export async function createAuthorizationCode(input: {
  oauthClientId: string;
  userId: string;
  workspaceClientId: string;
  redirectUri: string;
  codeChallenge: string;
  scope: string;
}): Promise<{ ok: true; code: string } | { ok: false; message: string }> {
  const code = randomToken(32);
  const codeHash = sha256Hex(code);
  const expiresAt = new Date(Date.now() + CODE_TTL_MS).toISOString();

  const admin = createAdminClient();
  const { error } = await admin.from("mcp_oauth_codes").insert({
    code_hash: codeHash,
    oauth_client_id: input.oauthClientId,
    user_id: input.userId,
    workspace_client_id: input.workspaceClientId,
    redirect_uri: input.redirectUri,
    code_challenge: input.codeChallenge,
    code_challenge_method: "S256",
    scope: input.scope || "virel:read virel:write",
    expires_at: expiresAt,
  });

  if (error) {
    return { ok: false, message: "Could not create authorization code." };
  }
  return { ok: true, code };
}

export type IssuedTokenPair = {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
};

export async function exchangeCodeForTokens(input: {
  code: string;
  oauthClientId: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<{ ok: true; tokens: IssuedTokenPair } | { ok: false; error: string; description: string }> {
  const admin = createAdminClient();
  const codeHash = sha256Hex(input.code);

  const { data: row, error } = await admin
    .from("mcp_oauth_codes")
    .select(
      "code_hash, oauth_client_id, user_id, workspace_client_id, redirect_uri, code_challenge, code_challenge_method, scope, expires_at, used_at",
    )
    .eq("code_hash", codeHash)
    .maybeSingle<{
      code_hash: string;
      oauth_client_id: string;
      user_id: string;
      workspace_client_id: string;
      redirect_uri: string;
      code_challenge: string;
      code_challenge_method: string;
      scope: string;
      expires_at: string;
      used_at: string | null;
    }>();

  if (error || !row) {
    return { ok: false, error: "invalid_grant", description: "Invalid authorization code." };
  }
  if (row.used_at) {
    return { ok: false, error: "invalid_grant", description: "Authorization code was already used." };
  }
  if (new Date(row.expires_at).getTime() < Date.now()) {
    return { ok: false, error: "invalid_grant", description: "Authorization code has expired." };
  }
  if (row.oauth_client_id !== input.oauthClientId || row.redirect_uri !== input.redirectUri) {
    return { ok: false, error: "invalid_grant", description: "Client or redirect_uri mismatch." };
  }
  if (!verifyPkceS256(input.codeVerifier, row.code_challenge)) {
    return { ok: false, error: "invalid_grant", description: "PKCE code_verifier verification failed." };
  }

  // Mark code as used atomically
  const { data: marked, error: markErr } = await admin
    .from("mcp_oauth_codes")
    .update({ used_at: new Date().toISOString() })
    .eq("code_hash", codeHash)
    .is("used_at", null)
    .select("code_hash")
    .maybeSingle<{ code_hash: string }>();

  if (markErr || !marked) {
    return { ok: false, error: "invalid_grant", description: "Authorization code already consumed." };
  }

  const accessToken = `virel_at_${randomToken(36)}`;
  const refreshToken = `virel_rt_${randomToken(36)}`;
  const now = Date.now();

  const { error: insertErr } = await admin.from("mcp_oauth_tokens").insert({
    token_hash: sha256Hex(accessToken),
    refresh_token_hash: sha256Hex(refreshToken),
    oauth_client_id: row.oauth_client_id,
    user_id: row.user_id,
    workspace_client_id: row.workspace_client_id,
    scope: row.scope,
    expires_at: new Date(now + ACCESS_TOKEN_TTL_SEC * 1000).toISOString(),
    refresh_expires_at: new Date(now + REFRESH_TOKEN_TTL_SEC * 1000).toISOString(),
  });

  if (insertErr) {
    return { ok: false, error: "server_error", description: "Could not issue tokens." };
  }

  return {
    ok: true,
    tokens: {
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: ACCESS_TOKEN_TTL_SEC,
      refresh_token: refreshToken,
      scope: row.scope,
    },
  };
}

export async function refreshAccessToken(input: {
  refreshToken: string;
  oauthClientId?: string;
}): Promise<{ ok: true; tokens: IssuedTokenPair } | { ok: false; error: string; description: string }> {
  const admin = createAdminClient();
  const refreshHash = sha256Hex(input.refreshToken);

  const { data: row, error } = await admin
    .from("mcp_oauth_tokens")
    .select(
      "id, oauth_client_id, user_id, workspace_client_id, scope, refresh_expires_at, revoked_at",
    )
    .eq("refresh_token_hash", refreshHash)
    .maybeSingle<{
      id: string;
      oauth_client_id: string;
      user_id: string;
      workspace_client_id: string;
      scope: string;
      refresh_expires_at: string;
      revoked_at: string | null;
    }>();

  if (error || !row || row.revoked_at) {
    return { ok: false, error: "invalid_grant", description: "Invalid or revoked refresh token." };
  }
  if (input.oauthClientId && row.oauth_client_id !== input.oauthClientId) {
    return { ok: false, error: "invalid_grant", description: "Client mismatch." };
  }
  if (new Date(row.refresh_expires_at).getTime() < Date.now()) {
    return { ok: false, error: "invalid_grant", description: "Refresh token expired." };
  }

  // Rotate token pair
  const nextAccess = `virel_at_${randomToken(36)}`;
  const nextRefresh = `virel_rt_${randomToken(36)}`;
  const now = Date.now();

  const { error: updateErr } = await admin
    .from("mcp_oauth_tokens")
    .update({
      token_hash: sha256Hex(nextAccess),
      refresh_token_hash: sha256Hex(nextRefresh),
      expires_at: new Date(now + ACCESS_TOKEN_TTL_SEC * 1000).toISOString(),
      refresh_expires_at: new Date(now + REFRESH_TOKEN_TTL_SEC * 1000).toISOString(),
      last_used_at: new Date(now).toISOString(),
    })
    .eq("id", row.id)
    .is("revoked_at", null);

  if (updateErr) {
    return { ok: false, error: "server_error", description: "Could not refresh token." };
  }

  return {
    ok: true,
    tokens: {
      access_token: nextAccess,
      token_type: "Bearer",
      expires_in: ACCESS_TOKEN_TTL_SEC,
      refresh_token: nextRefresh,
      scope: row.scope,
    },
  };
}

export type VerifiedMcpContext = {
  tokenId: string;
  userId: string;
  clientId: string; // Virel workspace ID (clients.id)
  role: ClientRole;
  permissions: ClientPermission[];
  scopes: string[];
  origin: string;
};

/**
 * Authenticates an incoming `Authorization: Bearer <token>` header, checks expiry & revocation,
 * and re-verifies live `client_access` membership + `must_change_password` status on every request.
 */
export async function verifyBearerToken(
  request: Request,
): Promise<VerifiedMcpContext | null> {
  const authHeader = request.headers.get("authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const rawToken = match?.[1]?.trim();
  if (!rawToken) return null;

  const admin = createAdminClient();
  const tokenHash = sha256Hex(rawToken);

  const { data: row, error } = await admin
    .from("mcp_oauth_tokens")
    .select("id, user_id, workspace_client_id, scope, expires_at, revoked_at")
    .eq("token_hash", tokenHash)
    .maybeSingle<{
      id: string;
      user_id: string;
      workspace_client_id: string;
      scope: string;
      expires_at: string;
      revoked_at: string | null;
    }>();

  if (error || !row || row.revoked_at) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) return null;

  // Re-verify live workspace membership & forced password-change gate
  const [{ data: access }, { data: profile }] = await Promise.all([
    admin
      .from("client_access")
      .select("role, permissions")
      .eq("client_id", row.workspace_client_id)
      .eq("user_id", row.user_id)
      .eq("invitation_status", "accepted")
      .maybeSingle<{ role: ClientRole; permissions: unknown }>(),
    admin
      .from("profiles")
      .select("must_change_password")
      .eq("id", row.user_id)
      .maybeSingle<{ must_change_password: boolean }>(),
  ]);

  if (!access || profile?.must_change_password) return null;

  const allowedSet = new Set<string>(CLIENT_PERMISSIONS);
  const permissions = Array.isArray(access.permissions)
    ? access.permissions.filter(
        (p): p is ClientPermission => typeof p === "string" && allowedSet.has(p),
      )
    : [];

  // Fire-and-forget last_used_at update
  void admin
    .from("mcp_oauth_tokens")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", row.id);

  return {
    tokenId: row.id,
    userId: row.user_id,
    clientId: row.workspace_client_id,
    role: access.role,
    permissions,
    scopes: row.scope.split(/\s+/).filter(Boolean),
    origin: getPublicOrigin(request),
  };
}
