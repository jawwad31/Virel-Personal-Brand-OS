import { NextResponse } from "next/server";
import {
  exchangeCodeForTokens,
  mcpCorsHeaders,
  refreshAccessToken,
} from "@/lib/mcp/oauth";
import { enforceRateLimit } from "@/lib/rate-limit/server";

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: mcpCorsHeaders() });
}

async function parseTokenBody(request: Request): Promise<Record<string, string>> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const json = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(json).map(([k, v]) => [k, typeof v === "string" ? v : ""]),
    );
  }
  const text = await request.text();
  const params = new URLSearchParams(text);
  const out: Record<string, string> = {};
  for (const [k, v] of params.entries()) out[k] = v;
  return out;
}

export async function POST(request: Request) {
  const limited = await enforceRateLimit(request, {
    action: "mcp_oauth_token",
    limit: 60,
  });
  if (limited) return limited;

  const body = await parseTokenBody(request);
  const grantType = body.grant_type;

  if (grantType === "authorization_code") {
    const code = body.code ?? "";
    const clientId = body.client_id ?? "";
    const redirectUri = body.redirect_uri ?? "";
    const codeVerifier = body.code_verifier ?? "";

    if (!code || !clientId || !redirectUri || !codeVerifier) {
      return NextResponse.json(
        {
          error: "invalid_request",
          error_description: "code, client_id, redirect_uri, and code_verifier are required.",
        },
        { status: 400, headers: mcpCorsHeaders() },
      );
    }

    const exchanged = await exchangeCodeForTokens({
      code,
      oauthClientId: clientId,
      redirectUri,
      codeVerifier,
    });

    if (!exchanged.ok) {
      return NextResponse.json(
        { error: exchanged.error, error_description: exchanged.description },
        { status: 400, headers: mcpCorsHeaders() },
      );
    }

    return NextResponse.json(exchanged.tokens, {
      headers: { ...mcpCorsHeaders(), "Cache-Control": "no-store" },
    });
  }

  if (grantType === "refresh_token") {
    const refreshToken = body.refresh_token ?? "";
    if (!refreshToken) {
      return NextResponse.json(
        { error: "invalid_request", error_description: "refresh_token is required." },
        { status: 400, headers: mcpCorsHeaders() },
      );
    }

    const refreshed = await refreshAccessToken({
      refreshToken,
      oauthClientId: body.client_id || undefined,
    });

    if (!refreshed.ok) {
      return NextResponse.json(
        { error: refreshed.error, error_description: refreshed.description },
        { status: 400, headers: mcpCorsHeaders() },
      );
    }

    return NextResponse.json(refreshed.tokens, {
      headers: { ...mcpCorsHeaders(), "Cache-Control": "no-store" },
    });
  }

  return NextResponse.json(
    {
      error: "unsupported_grant_type",
      error_description: "Supported grant types: authorization_code, refresh_token.",
    },
    { status: 400, headers: mcpCorsHeaders() },
  );
}
