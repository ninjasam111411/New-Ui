/**
 * The View: the code that runs inside the host's sandboxed iframe.
 *
 * It receives tool results over the MCP Apps bridge, paints them with the
 * shared renderer, and sends user intent back — as a new user message or as a
 * server tool call.
 */
import { asView, renderEmpty, renderView } from "../view/render";
import type { ActionItem } from "../view/spec";
import { ViewBridge, type HostContext, type ToolResult } from "./bridge";

function need<T extends Element>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Canvas chrome is missing #${id}`);
  return node as unknown as T;
}

const canvas = need<HTMLElement>("canvas");
const statusEl = need<HTMLElement>("status");
const hostEl = need<HTMLElement>("host");
const dot = need<HTMLElement>("dot");
const expandBtn = need<HTMLButtonElement>("expand");

const bridge = new ViewBridge();

let hostTheme: "light" | "dark" = "dark";
let forcedMode: "light" | "dark" | undefined;

function setStatus(text: string, state: "idle" | "pending" | "error" | "ok" = "idle"): void {
  statusEl.textContent = text;
  dot.dataset.state = state === "ok" ? "idle" : state;
}

function applyHostContext(context: HostContext | undefined): void {
  if (!context) return;
  hostTheme = context.theme === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = forcedMode ?? hostTheme;
  const canExpand =
    Boolean(context.availableDisplayModes?.includes("fullscreen")) &&
    context.displayMode !== "fullscreen";
  expandBtn.hidden = !canExpand;
}

function firstText(result: { content?: unknown[] }): string {
  const blocks = Array.isArray(result.content) ? result.content : [];
  for (const block of blocks) {
    if (typeof block === "object" && block !== null && "text" in block) {
      const text = (block as { text?: unknown }).text;
      if (typeof text === "string" && text.trim()) return text.trim();
    }
  }
  return "";
}

function paint(view: unknown): void {
  const parsed = asView(view);
  if (!parsed) {
    renderEmpty(canvas, "The view arrived empty. Ask the model to draw it again.");
    return;
  }
  forcedMode = parsed.mode;
  document.documentElement.dataset.theme = forcedMode ?? hostTheme;
  renderView(canvas, parsed, {
    onAction: handleAction,
    onSubmit: handleSubmit,
  });
  setStatus("live", "ok");
}

async function handleAction(item: ActionItem): Promise<void> {
  setStatus("sending", "pending");
  try {
    if (item.prompt) {
      const result = await bridge.sendMessage(item.prompt);
      if (result.isError) throw new Error("The host rejected the message");
      setStatus("sent to chat", "ok");
      return;
    }
    const result = await bridge.callTool("canvas_event", { event: "action", action: item.id });
    if (result.isError) throw new Error(firstText(result) || "Tool call failed");
    setStatus(firstText(result) || "done", "ok");
  } catch (error) {
    // A host may not let the view post chat messages. Fall back to the server so
    // the click still reaches code that can act on it.
    if (item.prompt) {
      try {
        await bridge.callTool("canvas_event", {
          event: "prompt",
          action: item.id,
          prompt: item.prompt,
        });
        setStatus("sent to server", "ok");
        return;
      } catch {
        // fall through to the error state
      }
    }
    setStatus("could not send", "error");
    throw error;
  }
}

async function handleSubmit(
  formId: string,
  values: Record<string, string>,
  summary: string,
): Promise<void> {
  setStatus("sending form", "pending");
  try {
    const result = await bridge.callTool("canvas_event", { event: "submit", form: formId, values });
    if (result.isError) throw new Error(firstText(result) || "Tool call failed");
  } catch (error) {
    setStatus("could not send", "error");
    throw error;
  }
  try {
    await bridge.sendMessage(summary);
    setStatus("sent to chat", "ok");
  } catch {
    setStatus("saved on server", "ok");
  }
}

function showResult(result: ToolResult): void {
  if (result.isError) {
    renderEmpty(canvas, firstText(result) || "The tool returned an error.");
    setStatus("tool error", "error");
    return;
  }
  const structured = result.structuredContent as { view?: unknown } | undefined;
  const view = structured?.view ?? structured;
  if (view) {
    paint(view);
    return;
  }
  renderEmpty(canvas, firstText(result) || "No view in this result.");
  setStatus("text only", "ok");
}

// Handlers must be in place before the handshake: hosts send the tool result
// immediately after initialization.
bridge.on("onToolInput", () => setStatus("drawing", "pending"));
bridge.on("onToolResult", showResult);
bridge.on("onToolCancelled", () => setStatus("cancelled", "error"));
bridge.on("onHostContext", applyHostContext);

expandBtn.addEventListener("click", async () => {
  try {
    await bridge.requestDisplayMode("fullscreen");
    expandBtn.hidden = true;
  } catch {
    expandBtn.hidden = true;
  }
});

async function start(): Promise<void> {
  renderEmpty(canvas, "Connecting to the host…");
  try {
    await bridge.connect();
    applyHostContext(bridge.hostContext);
    if (bridge.hostName) hostEl.textContent = bridge.hostName.toLowerCase();
    setStatus("connected", "ok");
  } catch (error) {
    console.error("Canvas could not connect to a host", error);
    renderEmpty(
      canvas,
      "This UI lives inside an MCP host. Open it from Claude, ChatGPT or another MCP Apps client.",
    );
    setStatus("no host", "error");
  }
}

void start();
