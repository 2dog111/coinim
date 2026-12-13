import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

function isDirectLoopbackRequest(request: NextRequest): boolean {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded && forwarded.trim().length > 0) {
    return false;
  }
  const hostHeader = (request.headers.get("host") ?? "").toLowerCase();
  const hostname = hostHeader.startsWith("[")
    ? hostHeader.slice(0, hostHeader.indexOf("]") + 1)
    : hostHeader.split(":")[0];
  return LOOPBACK_HOSTS.has(hostname);
}

/**
 * Fail-closed operator authentication gate for private AI-Agent, Ledger & MCP endpoints.
 * - When OPTIFLOW_OPERATOR_KEY is configured, requires Bearer token or x-optiflow-key
 *   using constant-time comparison.
 * - When OPTIFLOW_OPERATOR_KEY is NOT configured, fails CLOSED (401) for all external/proxied
 *   requests and permits ONLY direct localhost/127.0.0.1 requests without X-Forwarded-For.
 */
export function verifyOperatorAccess(request: NextRequest): {
  authorized: boolean;
  mode: "key_verified" | "local_dev_open" | "unauthorized";
} {
  const configuredKey = process.env.OPTIFLOW_OPERATOR_KEY?.trim();
  if (!configuredKey) {
    if (isDirectLoopbackRequest(request)) {
      return { authorized: true, mode: "local_dev_open" };
    }
    return { authorized: false, mode: "unauthorized" };
  }

  const authHeader = request.headers.get("authorization") ?? "";
  const bearer = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const headerKey = request.headers.get("x-optiflow-key")?.trim() ?? "";
  const supplied = bearer || headerKey;

  if (!supplied) {
    return { authorized: false, mode: "unauthorized" };
  }

  const a = Buffer.from(supplied);
  const b = Buffer.from(configuredKey);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { authorized: false, mode: "unauthorized" };
  }

  return { authorized: true, mode: "key_verified" };
}
