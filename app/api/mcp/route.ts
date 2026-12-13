import { NextRequest, NextResponse } from "next/server";
import { verifyOperatorAccess } from "@/lib/agent-auth";
import {
  handleMcpJsonRpc,
  MCP_PROTOCOL_VERSION,
  type JsonRpcRequest,
} from "@/packages/mcp-server/protocol";

export const dynamic = "force-dynamic";

/**
 * MCP 2026-07-28 Streamable HTTP Transport endpoint for remote AI agents.
 */
export async function POST(request: NextRequest) {
  const auth = verifyOperatorAccess(request);
  if (!auth.authorized) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32001, message: "Unauthorized operator MCP request" },
      },
      { status: 401 },
    );
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (
    !payload ||
    typeof payload !== "object" ||
    Array.isArray(payload) ||
    typeof (payload as Record<string, unknown>).method !== "string"
  ) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid JSON-RPC Request" } },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const response = await handleMcpJsonRpc(payload as JsonRpcRequest);
    return NextResponse.json(response, {
      headers: {
        "Cache-Control": "no-store",
        "MCP-Protocol-Version": MCP_PROTOCOL_VERSION,
      },
    });
  } catch {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32603, message: "Internal MCP error" } },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
