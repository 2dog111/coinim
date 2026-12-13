import readline from "node:readline";
import { handleMcpJsonRpc, type JsonRpcRequest } from "./protocol";

/**
 * Local stdio MCP Server (Specification 2026-07-28) for Claude Desktop / Antigravity / Cursor.
 * Run with: npx tsx packages/mcp-server/stdio.ts
 */
const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const req = JSON.parse(trimmed) as JsonRpcRequest;
    const response = await handleMcpJsonRpc(req);
    process.stdout.write(`${JSON.stringify(response)}\n`);
  } catch (err) {
    process.stdout.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32700,
          message: err instanceof Error ? err.message : "Invalid JSON-RPC payload",
        },
      })}\n`,
    );
  }
});
