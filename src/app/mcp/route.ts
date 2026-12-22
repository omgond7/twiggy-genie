import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { isAppError } from "@/lib/errors";
import { createTwiggyMcpServer } from "@/lib/mcp/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handleMcpRequest(req: Request): Promise<Response> {
  let authUser;
  try {
    const auth = await authenticateRequest(req, { bearerOnly: true });
    authUser = auth.user;
  } catch (err) {
    const status = isAppError(err) ? err.status : 401;
    const message =
      isAppError(err) ? err.message : "Unauthorized. Provide Authorization: Bearer <token>.";
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        error: { code: -32001, message },
        id: null,
      },
      {
        status,
        headers: {
          "WWW-Authenticate": 'Bearer realm="twiggy-mcp"',
          "Access-Control-Allow-Origin": "*",
        },
      },
    );
  }

  // Stateless Streamable HTTP transport: works cleanly on Vercel serverless
  // and with MCP Inspector, Claude Desktop (mcp-remote), Cursor, and HTTP test harnesses.
  const server = createTwiggyMcpServer(authUser);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    const response = await transport.handleRequest(req);
    // Add CORS headers so browser-based MCP Inspector works out of the box
    const headers = new Headers(response.headers);
    headers.set("Access-Control-Allow-Origin", "*");
    headers.set(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, Accept, mcp-session-id, mcp-protocol-version, last-event-id",
    );
    headers.set("Access-Control-Expose-Headers", "mcp-session-id, mcp-protocol-version");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } catch (err) {
    console.error("[mcp-route-error]", err);
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : "Internal MCP server error.",
        },
        id: null,
      },
      { status: 500 },
    );
  } finally {
    await server.close().catch(() => {});
  }
}

export async function POST(req: Request) {
  return handleMcpRequest(req);
}

export async function GET(req: Request) {
  return handleMcpRequest(req);
}

export async function DELETE(req: Request) {
  return handleMcpRequest(req);
}

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Access-Control-Allow-Headers":
        "Content-Type, Authorization, Accept, mcp-session-id, mcp-protocol-version, last-event-id",
      "Access-Control-Expose-Headers": "mcp-session-id, mcp-protocol-version",
    },
  });
}
