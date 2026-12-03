import { NextResponse } from "next/server";
import { z } from "zod";
import { mcpCorsHeaders, registerOAuthClient } from "@/lib/mcp/oauth";
import { enforceRateLimit } from "@/lib/rate-limit/server";

const registerSchema = z.object({
  client_name: z.string().trim().max(120).optional(),
  redirect_uris: z.array(z.string().trim().url()).min(1).max(10),
});

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: mcpCorsHeaders() });
}

export async function POST(request: Request) {
  const limited = await enforceRateLimit(request, {
    action: "mcp_oauth_register",
    limit: 20,
  });
  if (limited) return limited;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "invalid_client_metadata", error_description: "Invalid JSON body." },
      { status: 400, headers: mcpCorsHeaders() },
    );
  }

  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "invalid_client_metadata",
        error_description: "Provide at least one valid HTTPS redirect_uri.",
      },
      { status: 400, headers: mcpCorsHeaders() },
    );
  }

  const result = await registerOAuthClient({
    clientName: parsed.data.client_name ?? "MCP Client",
    redirectUris: parsed.data.redirect_uris,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: "invalid_redirect_uri", error_description: result.message },
      { status: 400, headers: mcpCorsHeaders() },
    );
  }

  return NextResponse.json(
    {
      client_id: result.clientId,
      client_name: result.clientName,
      redirect_uris: result.redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    { status: 201, headers: mcpCorsHeaders() },
  );
}
