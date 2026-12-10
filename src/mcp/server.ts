/**
 * MCP server factory.
 *
 * Stateless by design: the Worker builds one of these per request. All three
 * tools are registered here, plus the `ui://` resource the host renders.
 */
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { MAX_BLOCKS } from "../view/constants";
import { BLOCK_CHEATSHEET, CHAT_VIEW, SAMPLE_VIEW } from "../view/samples";
import { BLOCK_TYPES } from "../view/constants";
import { ViewSchema } from "../view/spec";
import { summarizeView } from "../view/summarize";
import { CANVAS_VERSION } from "../generated/version";
import { WIDGET_HTML } from "../generated/widget-html";

export const SERVER_NAME = "canvas";
export const SERVER_VERSION = CANVAS_VERSION;
export const UI_URI = "ui://canvas/view.html";

const INSTRUCTIONS = `Canvas is a chat that you can draw in. The card holds the conversation, and the user
types in the bar under it.

A message from the card is a normal user turn. Answer it with render_ui and put a chat block
first: copy the recent turns into it, oldest first — the user's message (role "user"), then
your answer (role "model"). Add blocks under it when the answer needs numbers, a table, a
chart, a form or buttons. A view with one chat block is a complete reply to a short question.

Use render_ui for anything easier to scan than to read: a status, a comparison, a dashboard,
a form, or a next action. The view renders inline, and its buttons and forms send messages
back to you.

Rules of thumb:
- Call render_ui once per answer with a complete view; ${MAX_BLOCKS} blocks at most.
- Repeat up to about 24 recent messages in the chat block. The card scrolls the thread, so
  the user can read back without leaving it.
- Prefer the chat block first, then stats, a table or chart, then actions.
- Put real values in strings — preformat numbers and currency yourself.
- Put any next step in an actions block, and put the sentence you want the user to send in its "prompt".
- Keep your message text short (one or two sentences). The card is where the answer lives.
- Always include a short text summary in your message too, for clients that cannot render UI.

Call describe_blocks first if you are unsure of the view vocabulary.`;

export function createMcpServer(): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: INSTRUCTIONS },
  );

  registerAppTool(
    server,
    "render_ui",
    {
      title: "Render a UI",
      description:
        `Draw the reply into the card. Pass a complete view: a title plus 1-${MAX_BLOCKS} blocks (chat, heading, text, stats, card, table, chart, actions, form). For a message the user typed in the card, start with a chat block that repeats the whole thread, then any other blocks. Use this instead of long markdown when the user needs to scan numbers, compare rows, fill a form, or send a follow-up.`,
      inputSchema: { view: ViewSchema },
      annotations: { readOnlyHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: UI_URI } },
    },
    async ({ view }) => ({
      content: [{ type: "text", text: summarizeView(view) || "View rendered." }],
      structuredContent: { view },
    }),
  );

  server.registerTool(
    "describe_blocks",
    {
      title: "Describe the view vocabulary",
      description:
        "Return the Canvas view spec: block types, field names, limits and a full example. Call this when you are unsure how to shape a render_ui call.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => ({
      content: [{ type: "text", text: BLOCK_CHEATSHEET }],
      structuredContent: {
        blockTypes: BLOCK_TYPES,
        maxBlocks: MAX_BLOCKS,
        chatExample: CHAT_VIEW,
        example: SAMPLE_VIEW,
      },
    }),
  );

  registerAppTool(
    server,
    "canvas_event",
    {
      title: "Receive a UI event",
      description:
        "Internal endpoint the Canvas UI calls when the user clicks an action or submits a form. The model never calls this; replace the body with your real work (write to a database, call an API, trigger a job).",
      inputSchema: {
        event: z
          .enum(["action", "submit", "prompt"])
          .describe("What the user did. 'prompt' means the host could not carry a chat message."),
        action: z.string().max(40).optional().describe("Action id from an actions block."),
        prompt: z.string().max(400).optional().describe("Text the action wanted to send to the model."),
        form: z.string().max(40).optional().describe("Form id from a form block."),
        values: z
          .record(z.string().max(40), z.string().max(400))
          .optional()
          .describe("Submitted field values, keyed by field name."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: UI_URI, visibility: ["app"] } },
    },
    async ({ event, action, form, values, prompt }) => {
      if (event === "prompt") {
        return {
          content: [{ type: "text", text: `Prompt from "${action ?? "action"}" received` }],
          structuredContent: { ok: true, event, action, prompt },
        };
      }
      if (event === "submit") {
        const pairs = Object.entries(values ?? {}).map(([key, value]) => `${key}: ${value}`);
        const text = pairs.length > 0 ? `Received ${form ?? "form"} — ${pairs.join(", ")}` : `Received ${form ?? "form"}`;
        return { content: [{ type: "text", text }], structuredContent: { ok: true, event, form, values } };
      }
      return {
        content: [{ type: "text", text: `Action "${action ?? "unknown"}" received` }],
        structuredContent: { ok: true, event, action },
      };
    },
  );

  registerAppResource(
    server,
    "Canvas view",
    UI_URI,
    {
      title: "Canvas view",
      description: "Self-contained HTML that renders a Canvas view inside an MCP Apps host.",
    },
    async () => ({
      contents: [
        {
          uri: UI_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: WIDGET_HTML,
          _meta: {
            ui: {
              // The document is fully self-contained: no external scripts, styles or requests.
              csp: { connectDomains: [], resourceDomains: [] },
              // The HTML draws its own surface, so a host frame would double it.
              prefersBorder: false,
            },
          },
        },
      ],
    }),
  );

  return server;
}
