import { Hono } from "hono";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { bearer, userFromToken } from "../auth.js";
import { CommerceError } from "../lib/errors.js";
import { buildMcpServer } from "./server.js";

export const mcp = new Hono();

const rpcError = (code: number, message: string) => ({ jsonrpc: "2.0", error: { code, message }, id: null });

mcp.post("/", async (c) => {
  let user;
  try {
    user = await userFromToken(bearer(c.req.header("authorization")));
  } catch (err) {
    const message = err instanceof CommerceError ? err.message : "Unauthorized";
    return c.json(rpcError(-32001, `${message}. Get a token from POST /api/eval/token or /api/auth/login.`), 401, {
      "WWW-Authenticate": 'Bearer realm="twiggy"',
    });
  }
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  const server = buildMcpServer(user);
  await server.connect(transport);
  const res = await transport.handleRequest(c.req.raw, {
    authInfo: { token: "redacted", clientId: user.id, scopes: [] },
  });
  void server.close();
  return res;
});

mcp.on(["GET", "DELETE"], "/", (c) =>
  c.json(rpcError(-32000, "This MCP server is stateless; use POST"), 405, { Allow: "POST" }),
);
