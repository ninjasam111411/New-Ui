/**
 * The View: the code that runs inside the host's sandboxed iframe.
 *
 * It receives tool results over the MCP Apps bridge, paints them with the
 * shared renderer, and sends user intent back — as a new user message or as a
 * server tool call.
 *
 * The card is a chat: the model answers with a `chat` block that repeats the
 * thread, so the conversation lives in the card. Turns typed in the bar show
 * right away, and go away once the model's next view echoes them.
 */
import { asView, renderEmpty, renderThread, renderView } from "../view/render";
import type { ActionItem } from "../view/spec";
import { ViewBridge, type HostContext, type ToolResult } from "./bridge";

function need<T extends Element>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Canvas chrome is missing #${id}`);
  return node as unknown as T;
}

const canvas = need<HTMLElement>("canvas");
const outbox = need<HTMLElement>("outbox");
const statusEl = need<HTMLElement>("status");
const hostEl = need<HTMLElement>("host");
const dot = need<HTMLElement>("dot");
const expandBtn = need<HTMLButtonElement>("expand");
const chatInput = need<HTMLInputElement>("chat-input");
const chatSend = need<HTMLButtonElement>("chat-send");
const chatNote = need<HTMLElement>("chat-note");

const bridge = new ViewBridge();

let hostLabel = "the model";
let chatBusy = false;

/** Turns typed in the bar that the model's next view has not echoed yet. */
type PendingTurn = { id: number; text: string };
let pending: PendingTurn[] = [];
let nextPendingId = 1;
let awaiting = false;
let waitTimer = 0;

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

function labelForHost(name: string | undefined): string {
  // "claude-desktop" and "Claude Desktop" both read as Claude.
  const clean = (name ?? "").trim().split(/[\s-]+/)[0] ?? "";
  if (!clean) return "the model";
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function normalize(text: string): string {
  // Models re-quote the user's text with different case and punctuation.
  // Compare letters and digits only, in any script.
  return text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function setNote(text: string, state: "ok" | "error" = "ok"): void {
  chatNote.textContent = text;
  chatNote.hidden = !text;
  chatNote.dataset.state = state;
}

function syncSend(): void {
  chatSend.disabled = chatBusy || chatInput.disabled || chatInput.value.trim().length === 0;
}

/** The turns not yet in a view, plus a waiting row while the reply is on its way. */
function paintOutbox(): void {
  outbox.replaceChildren();
  const turns = pending.map((turn) => ({ role: "user" as const, text: turn.text }));
  if (turns.length > 0) outbox.append(renderThread(turns));
  if (awaiting) {
    outbox.append(
      renderThread([{ role: "model", text: `Waiting for ${hostLabel}…` }]),
    );
  }
  outbox.hidden = outbox.childElementCount === 0;
  for (const thread of outbox.querySelectorAll<HTMLElement>(".cv-thread")) {
    thread.scrollTop = thread.scrollHeight;
  }
}

/** Show a turn at once, so the card feels typed in, not submitted. */
function queueTurn(text: string): PendingTurn {
  const turn: PendingTurn = { id: nextPendingId++, text };
  pending.push(turn);
  awaiting = true;
  paintOutbox();
  return turn;
}

function dropTurn(turn: PendingTurn): void {
  pending = pending.filter((item) => item.id !== turn.id);
  awaiting = false;
  paintOutbox();
}

function settleReply(): void {
  window.clearTimeout(waitTimer);
  awaiting = false;
  paintOutbox();
}

/** Send what the user typed to the model that this host connects to. */
async function sendChat(): Promise<void> {
  const text = chatInput.value.trim();
  if (!text || chatBusy || chatInput.disabled) return;
  const turn = queueTurn(text);
  chatInput.value = "";
  chatBusy = true;
  syncSend();
  setStatus("sending", "pending");
  setNote(`Sending to ${hostLabel}…`);
  try {
    const result = await bridge.sendMessage(text);
    if (result.isError) throw new Error("The host rejected the message");
    setStatus("sent to chat", "ok");
    setNote(`Sent to ${hostLabel}. If it asks, press Send — the reply lands here.`);
    // A host may never send a view back. Stop the waiting row after a while.
    window.clearTimeout(waitTimer);
    waitTimer = window.setTimeout(() => {
      settleReply();
      setNote(`No reply yet. Your message is in the chat.`);
    }, 180000);
  } catch {
    // Take the turn back out and put the text in the box, so nothing is lost.
    dropTurn(turn);
    if (chatInput.value.trim().length === 0) chatInput.value = text;
    chatInput.select();
    setStatus("not sent", "error");
    setNote(`Could not send. Press Send in ${hostLabel}'s message box, or try again.`, "error");
  } finally {
    chatBusy = false;
    syncSend();
  }
}

// A click and Enter, not a form submit: a host may sandbox the frame without
// allow-forms, and then a native submit never fires.
chatSend.addEventListener("click", () => {
  void sendChat();
});

chatInput.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.isComposing) return;
  event.preventDefault();
  void sendChat();
});

chatInput.addEventListener("input", () => {
  setNote("");
  syncSend();
});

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
  const wasAwaiting = awaiting;
  settleReply();
  const parsed = asView(view);
  if (!parsed) {
    renderEmpty(canvas, "The view arrived empty. Ask the model to draw it again.");
    return;
  }

  // The model repeats the thread in a chat block. Drop the local copy of every
  // turn it already shows, so the conversation never appears twice.
  const echoed = new Set<string>();
  for (const block of parsed.blocks) {
    if (block.type !== "chat") continue;
    for (const message of block.messages) {
      if (message.role !== "user") continue;
      const key = normalize(message.text);
      if (key) echoed.add(key);
    }
  }
  if (echoed.size > 0) {
    pending = pending.filter((turn) => {
      const key = normalize(turn.text);
      return !key || !echoed.has(key);
    });
  }
  paintOutbox();

  forcedMode = parsed.mode;
  document.documentElement.dataset.theme = forcedMode ?? hostTheme;
  document.documentElement.style.setProperty("--cv-accent", parsed.accent ?? "#d7ff3e");
  renderView(canvas, parsed, {
    onAction: handleAction,
    onSubmit: handleSubmit,
  });
  // A long thread scrolls; the newest turn is the one to see.
  for (const thread of canvas.querySelectorAll<HTMLElement>(".cv-thread")) {
    thread.scrollTop = thread.scrollHeight;
  }
  setNote("");
  setStatus("live", "ok");
  // The user just spoke here; keep the caret here for the next turn.
  if (wasAwaiting) chatInput.focus();
}

async function handleAction(item: ActionItem): Promise<void> {
  setStatus("sending", "pending");
  if (!item.prompt) {
    try {
      const result = await bridge.callTool("canvas_event", { event: "action", action: item.id });
      if (result.isError) throw new Error(firstText(result) || "Tool call failed");
      setStatus(firstText(result) || "done", "ok");
    } catch (error) {
      setStatus("could not send", "error");
      throw error;
    }
    return;
  }

  const turn = queueTurn(item.prompt);
  try {
    const result = await bridge.sendMessage(item.prompt);
    if (result.isError) throw new Error("The host rejected the message");
    setStatus("sent to chat", "ok");
    return;
  } catch (error) {
    // A host may not let the view post chat messages. Fall back to the server so
    // the click still reaches code that can act on it.
    try {
      await bridge.callTool("canvas_event", {
        event: "prompt",
        action: item.id,
        prompt: item.prompt,
      });
      dropTurn(turn);
      setStatus("sent to server", "ok");
    } catch {
      dropTurn(turn);
      setStatus("could not send", "error");
      throw error;
    }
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
  const turn = queueTurn(summary);
  try {
    await bridge.sendMessage(summary);
    setStatus("sent to chat", "ok");
  } catch {
    dropTurn(turn);
    setStatus("saved on server", "ok");
  }
}

function showResult(result: ToolResult): void {
  if (result.isError) {
    settleReply();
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
  settleReply();
  renderEmpty(canvas, firstText(result) || "No view in this result.");
  setStatus("text only", "ok");
}

// Handlers must be in place before the handshake: hosts send the tool result
// immediately after initialization.
bridge.on("onToolInput", () => setStatus("drawing", "pending"));
bridge.on("onToolResult", showResult);
bridge.on("onToolCancelled", () => {
  settleReply();
  setStatus("cancelled", "error");
});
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
  renderEmpty(canvas, "Say something below. The answer lands in this card.");
  try {
    await bridge.connect();
    applyHostContext(bridge.hostContext);
    if (bridge.hostName) hostEl.textContent = bridge.hostName.toLowerCase();
    hostLabel = labelForHost(bridge.hostName);
    chatInput.placeholder = `Message ${hostLabel}…`;
    chatInput.disabled = false;
    syncSend();
    setStatus("connected", "ok");
  } catch (error) {
    console.error("Canvas could not connect to a host", error);
    chatInput.placeholder = "Chat needs a host";
    chatInput.disabled = true;
    syncSend();
    renderEmpty(
      canvas,
      "This chat lives inside an MCP host. Open it from Claude, ChatGPT or another MCP Apps client.",
    );
    setStatus("no host", "error");
  }
}

void start();
