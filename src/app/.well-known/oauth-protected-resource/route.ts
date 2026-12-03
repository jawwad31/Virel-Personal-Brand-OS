import { NextResponse } from "next/server";
import { getPublicOrigin, MCP_SCOPES, mcpCorsHeaders } from "@/lib/mcp/oauth";

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: mcpCorsHeaders() });
}

export async function GET(request: Request) {
  const origin = getPublicOrigin(request);
  return NextResponse.json(
    {
      resource: `${origin}/api/mcp`,
      authorization_servers: [origin],
      scopes_supported: [...MCP_SCOPES],
      bearer_methods_supported: ["header"],
      resource_name: "Virel MCP Server",
    },
    { headers: mcpCorsHeaders() },
  );
}
