import { NextResponse } from "next/server";
import {
  getPublicOrigin,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  mcpCorsHeaders,
  verifyBearerToken,
} from "@/lib/mcp/oauth";
import { ALL_VIREL_MCP_TOOLS, invokeMcpTool } from "@/lib/mcp/tools";
import { enforceRateLimit } from "@/lib/rate-limit/server";

export const maxDuration = 120;

const SUPPORTED_PROTOCOL_VERSION = "2025-03-26";

type JsonRpcRequest = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
};

function unauthorizedResponse(request: Request) {
  const origin = getPublicOrigin(request);
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      error: {
        code: -32001,
        message: "Authentication required. Connect via OAuth 2.1.",
      },
      id: null,
    },
    {
      status: 401,
      headers: {
        ...mcpCorsHeaders(),
        "WWW-Authenticate": `Bearer realm="virel-mcp", resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
      },
    },
  );
}

function jsonRpcSuccess(id: string | number | null | undefined, result: unknown) {
  return NextResponse.json(
    { jsonrpc: "2.0", id: id ?? null, result },
    { headers: mcpCorsHeaders() },
  );
}

function jsonRpcError(
  id: string | number | null | undefined,
  code: number,
  message: string,
  status = 200,
) {
  return NextResponse.json(
    { jsonrpc: "2.0", id: id ?? null, error: { code, message } },
    { status, headers: mcpCorsHeaders() },
  );
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: mcpCorsHeaders() });
}

export async function GET(request: Request) {
  const ctx = await verifyBearerToken(request);
  if (!ctx) return unauthorizedResponse(request);

  return NextResponse.json(
    {
      name: MCP_SERVER_NAME,
      version: MCP_SERVER_VERSION,
      status: "ok",
      toolsCount: ALL_VIREL_MCP_TOOLS.length,
    },
    { headers: mcpCorsHeaders() },
  );
}

export async function POST(request: Request) {
  const ctx = await verifyBearerToken(request);
  if (!ctx) return unauthorizedResponse(request);

  const limited = await enforceRateLimit(request, {
    action: "virel_mcp",
    clientId: ctx.clientId,
    limit: 120,
  });
  if (limited) return limited;

  let body: JsonRpcRequest;
  try {
    body = (await request.json()) as JsonRpcRequest;
  } catch {
    return jsonRpcError(null, -32700, "Parse error: invalid JSON.", 400);
  }

  const method = body?.method;
  const id = body?.id;

  if (!method || typeof method !== "string") {
    return jsonRpcError(id, -32600, "Invalid Request: missing method.", 400);
  }

  // Notifications (no id) return 202 Accepted
  if (method.startsWith("notifications/")) {
    return new NextResponse(null, { status: 202, headers: mcpCorsHeaders() });
  }

  if (method === "initialize") {
    const requestedVersion =
      typeof body.params?.protocolVersion === "string"
        ? body.params.protocolVersion
        : SUPPORTED_PROTOCOL_VERSION;
    return jsonRpcSuccess(id, {
      protocolVersion: requestedVersion,
      capabilities: {
        tools: { listChanged: false },
      },
      serverInfo: {
        name: MCP_SERVER_NAME,
        version: MCP_SERVER_VERSION,
      },
      instructions:
        "You are connected to Virel MCP Server for the user's personal-brand LinkedIn OS. Call list_workspaces to see all workspaces/subaccounts the user has access to, and pass workspaceId on any tool call to target a specific workspace. Always show the user any generated post copy or monthly calendar preview before calling review_post_decision(approved) or commit_month_plan.",
    });
  }

  if (method === "ping") {
    return jsonRpcSuccess(id, {});
  }

  if (method === "tools/list") {
    return jsonRpcSuccess(id, {
      tools: ALL_VIREL_MCP_TOOLS.map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
      })),
    });
  }

  if (method === "tools/call") {
    const toolName =
      typeof body.params?.name === "string" ? body.params.name : "";
    if (!toolName) {
      return jsonRpcError(id, -32602, "Invalid params: missing tool name.");
    }
    const result = await invokeMcpTool(ctx, toolName, body.params?.arguments);
    return jsonRpcSuccess(id, result);
  }

  return jsonRpcError(id, -32601, `Method not found: ${method}`);
}
