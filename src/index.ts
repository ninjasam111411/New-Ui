/**
 * Cloudflare Worker entry point.
 *
 * - POST /mcp  Streamable HTTP, stateless, JSON responses
 * - GET  /health
 * - everything else is served from the static asset bundle
 */
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { createMcpServer, SERVER_NAME, SERVER_VERSION } from "./mcp/server";

type AssetFetcher = { fetch(request: Request): Promise<Response> };
type Env = { ASSETS: AssetFetcher };

const app = new Hono<{ Bindings: Env }>();

const MCP_CORS = cors({
  origin: "*",
  allowMethods: ["GET", "POST", "DELETE", "OPTIONS"],
  allowHeaders: [
    "Content-Type",
    "Accept",
    "Authorization",
    "Mcp-Session-Id",
    "MCP-Protocol-Version",
    "Last-Event-ID",
  ],
  exposeHeaders: ["Mcp-Session-Id", "MCP-Protocol-Version"],
  maxAge: 86400,
});

/** JSON-RPC error body for methods the stateless endpoint does not serve. */
function methodNotAllowed(): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Method not allowed. This endpoint is stateless: POST JSON-RPC messages to /mcp.",
      },
      id: null,
    }),
    {
      status: 405,
      headers: { "content-type": "application/json", allow: "POST, OPTIONS" },
    },
  );
}

app.use("/mcp", MCP_CORS);

app.get("/favicon.ico", (c) => c.redirect("/favicon.svg"));

app.get("/health", (c) =>
  c.json({
    ok: true,
    name: SERVER_NAME,
    version: SERVER_VERSION,
    transport: "streamable-http",
    endpoint: "/mcp",
    tools: ["render_ui", "describe_blocks", "canvas_event"],
  }),
);

app.post("/mcp", async (c) => {
  const server = createMcpServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(c.req.raw);
});

app.get("/mcp", () => methodNotAllowed());
app.delete("/mcp", () => methodNotAllowed());
app.on(["PUT", "PATCH"], "/mcp", () => methodNotAllowed());

app.onError((error, c) => {
  console.error("canvas: unhandled error", error);
  if (c.req.path === "/mcp") {
    return c.json(
      { jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null },
      500,
    );
  }
  return c.text("Internal error", 500);
});

app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
