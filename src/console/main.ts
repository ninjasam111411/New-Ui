/**
 * Console page: one chat panel.
 *
 * The first run asks for the Claude connector, because the live conversation
 * runs there: the card in Claude sends each turn to the model over MCP. Once
 * the visitor says the connector is in, the bar unlocks and the page shows the
 * same card the widget renders — with scripted replies, labelled as a preview.
 */
import { CANVAS_VERSION } from "../generated/version";
import { renderView, type ChatTurn, type RenderHandlers } from "../view/render";
import type { Block, View } from "../view/spec";
import { PRESETS, type PresetKey } from "../view/samples";

function must<T extends Element>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`Missing element: ${selector}`);
  return node;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const isHttp = location.protocol === "http:" || location.protocol === "https:";
const endpointUrl = isHttp ? `${location.origin}/mcp` : "http://localhost:3000/mcp";
// Claude can open its Add custom connector dialog with these values filled in.
const connectUrl =
  "https://claude.ai/customize/connectors?modal=add-custom-connector" +
  `&connectorName=${encodeURIComponent("Canvas")}` +
  `&connectorUrl=${encodeURIComponent(endpointUrl)}`;

const stage = must<HTMLElement>("#stage");
const preview = must<HTMLElement>("#preview");
const chatInput = must<HTMLInputElement>("#demo-chat-input");
const chatSend = must<HTMLButtonElement>("#demo-chat-send");
const chatNote = must<HTMLElement>("#demo-chat-note");
const presetBar = must<HTMLElement>("#presets");
const versionEl = must<HTMLElement>("#version");

/* ------------------------------------------------------------------ store */

const STORE_KEY = "canvas.connected";

function storedConnection(): boolean {
  try {
    return localStorage.getItem(STORE_KEY) === "1";
  } catch {
    // Private mode can block storage; the gate still works for this visit.
    return false;
  }
}

function storeConnection(value: boolean): void {
  try {
    if (value) localStorage.setItem(STORE_KEY, "1");
    else localStorage.removeItem(STORE_KEY);
  } catch {
    // Nothing to do: the in-memory state is enough for this page.
  }
}

let connected = storedConnection();
let preset: PresetKey = "chat";
let mode: "auto" | "dark" | "light" = "dark";
let busy = false;
let lastExtra: Block | undefined;
let replyTimer = 0;
let turnId = 0;

/* ------------------------------------------------------------------ theme */

const lightQuery = window.matchMedia("(prefers-color-scheme: light)");

function applyTheme(): void {
  const resolved = mode === "auto" ? (lightQuery.matches ? "light" : "dark") : mode;
  stage.dataset.theme = resolved;
  preview.dataset.theme = resolved;
}

for (const button of document.querySelectorAll<HTMLButtonElement>("#themes button")) {
  button.addEventListener("click", () => {
    const next = button.dataset.mode;
    mode = next === "light" || next === "dark" ? next : "auto";
    for (const sibling of document.querySelectorAll<HTMLButtonElement>("#themes button")) {
      const active = sibling === button;
      sibling.classList.toggle("is-active", active);
      sibling.setAttribute("aria-pressed", String(active));
    }
    applyTheme();
  });
}

lightQuery.addEventListener("change", () => {
  if (mode === "auto") applyTheme();
});

/* ------------------------------------------------------------------- copy */

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // The clipboard API needs a secure context; fall back for plain http.
  }
  const holder = document.createElement("textarea");
  holder.value = text;
  holder.setAttribute("readonly", "");
  holder.style.position = "fixed";
  holder.style.opacity = "0";
  document.body.append(holder);
  holder.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  holder.remove();
  return ok;
}

function flash(button: HTMLButtonElement, label: string, original: string): void {
  button.textContent = label;
  button.disabled = true;
  window.setTimeout(() => {
    button.textContent = original;
    button.disabled = false;
  }, 1200);
}

/* --------------------------------------------------------------- endpoint */

type EndpointState = "checking" | "live" | "offline" | "static";

let endpointState: EndpointState = isHttp ? "checking" : "static";
let endpointLabel = isHttp ? "checking" : "static preview";
let connectStatus: HTMLElement | undefined;

type JsonRpcResponse = { result?: unknown; error?: { message?: string } };

async function rpc(method: string, params: unknown, id: number): Promise<JsonRpcResponse> {
  const res = await fetch(endpointUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) }),
  });
  const raw = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return JSON.parse(raw) as JsonRpcResponse;
}

function paintEndpointState(): void {
  if (!connectStatus) return;
  connectStatus.textContent = endpointLabel;
  connectStatus.dataset.state = endpointState;
}

async function probeEndpoint(): Promise<void> {
  versionEl.textContent = `v${CANVAS_VERSION}`;
  if (!isHttp) {
    endpointState = "static";
    endpointLabel = "static preview";
    paintEndpointState();
    return;
  }
  try {
    const init = await rpc(
      "initialize",
      {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "canvas-console", version: CANVAS_VERSION },
      },
      1,
    );
    if (init.error) throw new Error(init.error.message ?? "initialize failed");
    const info = (init.result ?? {}) as { serverInfo?: { version?: unknown } };
    if (typeof info.serverInfo?.version === "string") {
      versionEl.textContent = `v${info.serverInfo.version}`;
    }

    const list = await rpc("tools/list", {}, 2);
    if (list.error) throw new Error(list.error.message ?? "tools/list failed");
    const tools = (list.result as { tools?: unknown[] } | undefined)?.tools ?? [];
    endpointState = "live";
    endpointLabel = `live · ${tools.length} tools`;
  } catch {
    endpointState = "offline";
    endpointLabel = "offline";
  }
  paintEndpointState();
}

/* ------------------------------------------------------------ demo thread */

const GREETING =
  "You're set. This page previews the card; in Claude, every message from this bar goes to Claude over MCP. Ask for a chart or a table to see a reply.";

let thread: ChatTurn[] = [{ role: "model", text: GREETING }];

const REPLIES: Array<{ match: RegExp; reply: () => { text: string; extra?: Block } }> = [
  {
    match: /\bclaude\b|mcp|connector|how (does|do)|how it works|connect/i,
    reply: () => ({
      text: "This page is the card; Claude is the AI. In Claude, each turn from this bar goes to Claude over MCP. Claude calls render_ui and the view comes back here.",
    }),
  },
  {
    match: /install|download|setup|zip|password|mac|windows/i,
    reply: () => ({
      text: "For Claude you install nothing. Add the MCP address once as a connector, choose No sign-in, and the card appears in your chat.",
    }),
  },
  {
    match: /price|cost|free|pay/i,
    reply: () => ({
      text: "Canvas is free and open source. No keys, no database, no account.",
    }),
  },
  {
    match: /chart|graph|number|stat|dashboard|metric/i,
    reply: () => ({
      text: "Here is a chart block under the thread. The model sends this whole view in one call.",
      extra: {
        type: "chart",
        title: "This week",
        unit: "%",
        series: [
          { label: "Mon", value: 38 },
          { label: "Tue", value: 52 },
          { label: "Wed", value: 47 },
          { label: "Thu", value: 71 },
          { label: "Fri", value: 86 },
        ],
      },
    }),
  },
  {
    match: /table|compare|rows|list/i,
    reply: () => ({
      text: "A table sits under the thread the same way.",
      extra: {
        type: "table",
        columns: ["Item", "Owner", "Status"],
        rows: [
          ["Pricing copy", "Mira", "In review"],
          ["Refund edge case", "Dev", "Open"],
          ["Tax table", "Sam", "Open"],
        ],
      },
    }),
  },
  {
    match: /who are you|your name/i,
    reply: () => ({
      text: "I am the demo reply on this page. The real answer comes from Claude when this card runs inside Claude.",
    }),
  },
];

function replyFor(text: string): { text: string; extra?: Block } {
  for (const entry of REPLIES) {
    if (entry.match.test(text)) return entry.reply();
  }
  return {
    text: "In Claude that message goes to Claude, and the answer comes back as a view in this card. On this page the reply is scripted; the card is the same.",
  };
}

/* ---------------------------------------------------------------- helpers */

function scrollThread(): void {
  for (const node of stage.querySelectorAll<HTMLElement>(".cv-thread")) {
    node.scrollTop = node.scrollHeight;
  }
}

function addTypingRow(): void {
  const threadEl = stage.querySelector<HTMLElement>(".cv-thread");
  if (!threadEl) return;
  const row = el("div", "cv-turn cv-turn-model");
  const bubble = el("p", "cv-turn-text cv-typing");
  bubble.setAttribute("aria-label", "Typing");
  bubble.append(el("i"), el("i"), el("i"));
  row.append(el("span", "cv-turn-label", "AI"), bubble);
  threadEl.append(row);
  threadEl.scrollTop = threadEl.scrollHeight;
}

function noteWithLink(textBefore: string): void {
  const link = el("a", undefined, "Open Claude ↗");
  link.href = "https://claude.ai/new";
  link.target = "_blank";
  link.rel = "noreferrer";

  const disconnect = el("button", "note-link", "Disconnect");
  disconnect.type = "button";
  disconnect.addEventListener("click", () => {
    connected = false;
    storeConnection(false);
    turnId += 1;
    window.clearTimeout(replyTimer);
    thread = [{ role: "model", text: GREETING }];
    busy = false;
    lastExtra = undefined;
    paintPreset("chat");
    syncControls();
    defaultNote();
    chatInput.value = "";
    stage.querySelector<HTMLButtonElement>(".connect-actions button.cv-button")?.focus();
  });

  chatNote.replaceChildren(
    document.createTextNode(textBefore),
    document.createElement("br"),
    link,
    document.createTextNode(" · "),
    disconnect,
  );
}

function defaultNote(): void {
  if (!connected) {
    chatNote.textContent = "Connect Claude once. After that, this bar is the chat.";
    return;
  }
  noteWithLink("Preview replies here. In Claude, every turn goes to Claude over MCP.");
}

function setNote(text: string): void {
  chatNote.textContent = text;
}

function syncControls(): void {
  chatInput.disabled = !connected;
  chatInput.placeholder = connected ? "Message Claude…" : "Connect Claude to start";
  chatSend.disabled = !connected || busy || chatInput.value.trim().length === 0;
}

/* -------------------------------------------------------------- the card */

function chatView(): View {
  const blocks: Block[] = [{ type: "chat", messages: thread }];
  if (lastExtra) blocks.push(lastExtra);
  return {
    eyebrow: "Preview",
    title: "Chat",
    subtitle: "The same card Claude draws in.",
    accent: "#d7ff3e",
    blocks,
  };
}

const handlers: RenderHandlers = {
  onAction(item) {
    if (!connected) {
      paintPreset("chat");
      return;
    }
    send(item.prompt ?? item.label);
  },
  onSubmit(_formId, _values, summary) {
    if (!connected) {
      paintPreset("chat");
      return;
    }
    send(summary);
  },
};

function paintChat(): void {
  renderView(stage, chatView(), handlers);
  scrollThread();
  if (busy) addTypingRow();
  syncControls();
}

function send(text: string): void {
  const clean = text.trim();
  if (!clean || busy) return;
  if (!connected) {
    paintPreset("chat");
    return;
  }
  if (preset !== "chat") {
    preset = "chat";
    markPreset();
  }
  busy = true;
  lastExtra = undefined;
  thread.push({ role: "user", text: clean });
  paintChat();
  setNote("Typing…");
  const ticket = (turnId += 1);
  window.clearTimeout(replyTimer);
  replyTimer = window.setTimeout(() => {
    if (!connected || ticket !== turnId) return;
    const reply = replyFor(clean);
    thread.push({ role: "model", text: reply.text });
    lastExtra = reply.extra;
    busy = false;
    if (preset === "chat") paintChat();
    else syncControls();
    defaultNote();
    if (preset === "chat") chatInput.focus();
  }, 700);
}

/* ------------------------------------------------------------- connect UI */

function step(number: number, parts: Array<string | HTMLElement>): HTMLLIElement {
  const item = el("li", "connect-step");
  item.append(el("span", "connect-num", String(number)));
  const text = el("p");
  for (const part of parts) {
    if (typeof part === "string") text.append(document.createTextNode(part));
    else text.append(part);
  }
  item.append(text);
  return item;
}

function strong(text: string): HTMLElement {
  return el("strong", undefined, text);
}

function note(parts: Array<string | HTMLElement>): HTMLParagraphElement {
  const element = el("p", "connect-note");
  for (const part of parts) {
    if (typeof part === "string") element.append(document.createTextNode(part));
    else element.append(part);
  }
  return element;
}

function paintConnect(): void {
  connectStatus = undefined;

  const card = el("div", "cv connect");
  const head = el("header", "cv-head");
  head.append(
    el("p", "cv-eyebrow", "Connect"),
    el("h2", "cv-title", "Connect your AI"),
    el("p", "cv-subtitle", "This card is the chat. Claude is the AI."),
  );

  const blocks = el("div", "cv-blocks");

  /* endpoint + live state */
  const endpoint = el("div", "connect-endpoint");
  const endpointHead = el("div", "connect-endpoint-head");
  const status = el("span", "connect-status", endpointLabel);
  status.dataset.state = endpointState;
  connectStatus = status;
  endpointHead.append(el("span", "connect-label", "MCP address"), status);

  const address = el("div", "connect-address");
  address.append(el("code", undefined, endpointUrl));
  const copy = el("button", "connect-copy", "Copy");
  copy.type = "button";
  copy.addEventListener("click", async () => {
    const ok = await copyText(endpointUrl);
    flash(copy, ok ? "Copied" : "Select + copy", "Copy");
  });
  address.append(copy);
  endpoint.append(endpointHead, address);
  blocks.append(endpoint);

  /* the three steps */
  const steps = el("ol", "connect-steps");
  steps.append(
    step(1, ["In Claude, open ", strong("Customize → Connectors"), "."]),
    step(2, [
      "Choose ",
      strong("Add → Custom → Web"),
      ". The dialog opens with ",
      strong("Canvas"),
      " and this address filled in.",
    ]),
    step(3, [
      "Set ",
      strong("No sign-in"),
      ", add it, then open a chat and ask ",
      strong("“Open Canvas.”"),
      " The card appears with this bar. Type in it, and the turn goes to Claude over MCP.",
    ]),
  );
  blocks.append(steps);

  /* actions */
  const actions = el("div", "connect-actions");
  const labels: Record<EndpointState, string> = {
    checking: "Checking the server…",
    live: "I added it — open the preview",
    offline: "Server is not running",
    static: "Open from the Canvas server",
  };
  const unlock = el("button", "cv-button cv-button-ghost", labels[endpointState]);
  unlock.type = "button";
  unlock.disabled = endpointState !== "live";
  unlock.addEventListener("click", () => {
    connected = true;
    storeConnection(true);
    turnId += 1;
    window.clearTimeout(replyTimer);
    thread = [{ role: "model", text: GREETING }];
    paintPreset("chat");
    syncControls();
    defaultNote();
    chatInput.focus();
  });

  const install = el("a", "cv-button cv-button-primary", "Connect in Claude ↗");
  install.href = connectUrl;
  install.target = "_blank";
  install.rel = "noreferrer";

  actions.append(install, unlock);
  blocks.append(actions);

  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const guidance =
    endpointState === "live"
      ? local
        ? "claude.ai cannot reach localhost, so deploy first or use VS Code."
        : "This address is public and ready for Claude."
      : endpointState === "checking"
        ? "Checking that the MCP server answers."
        : endpointState === "static"
          ? "Open this page from the Canvas server to get a working MCP address."
          : "The MCP server did not answer. Start Canvas with node setup.mjs, then reload.";
  blocks.append(
    note([
      "No install and no key. ",
      guidance,
      endpointState === "live" ? " The preview below is a demo; the live chat is the card inside Claude." : "",
    ]),
  );

  card.append(head, blocks);
  stage.replaceChildren(card);
  applyTheme();
  syncControls();
}

/* ---------------------------------------------------------------- presets */

function markPreset(): void {
  for (const button of presetBar.querySelectorAll<HTMLButtonElement>("button")) {
    const active = button.dataset.preset === preset;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  }
}

function paintPreset(key: PresetKey): void {
  preset = key;
  markPreset();
  if (key === "chat") {
    if (connected) paintChat();
    else paintConnect();
    return;
  }
  renderView(stage, PRESETS[key].view, handlers);
  applyTheme();
  syncControls();
}

for (const key of Object.keys(PRESETS) as PresetKey[]) {
  const entry = PRESETS[key];
  const button = el("button", undefined, entry.label);
  button.type = "button";
  button.dataset.preset = key;
  button.setAttribute("aria-pressed", "false");
  button.addEventListener("click", () => paintPreset(key));
  presetBar.append(button);
}

/* ------------------------------------------------------------------- chat */

chatSend.addEventListener("click", () => {
  if (!connected || busy) return;
  const text = chatInput.value;
  chatInput.value = "";
  syncControls();
  send(text);
});

chatInput.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.isComposing) return;
  event.preventDefault();
  if (!connected || busy) return;
  const text = chatInput.value;
  chatInput.value = "";
  syncControls();
  send(text);
});

chatInput.addEventListener("input", () => {
  defaultNote();
  syncControls();
});

/* ------------------------------------------------------------------- boot */

versionEl.textContent = `v${CANVAS_VERSION}`;
paintPreset("chat");
syncControls();
defaultNote();
void probeEndpoint().then(() => {
  if (preset === "chat" && !connected) paintConnect();
});
