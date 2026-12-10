/**
 * Console page: live preview, spec editor, client instructions and a real
 * handshake against /mcp so anyone can check the server from the same page.
 */
import { CANVAS_REPO, CANVAS_VERSION } from "../generated/version";
import { renderView } from "../view/render";
import type { View } from "../view/spec";
import { CHAT_OPENING, PRESETS, type PresetKey } from "../view/samples";

function must<T extends Element>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`Missing element: ${selector}`);
  return node;
}

const isHttp = location.protocol === "http:" || location.protocol === "https:";
const endpointUrl = isHttp ? `${location.origin}/mcp` : "http://localhost:3000/mcp";

/* ---------------------------------------------------------------- endpoint */

const endpointEl = must<HTMLElement>("#endpoint");
endpointEl.textContent = endpointUrl;

// Keep the snippets honest on whatever origin this is served from.
for (const code of document.querySelectorAll<HTMLElement>("[id^='code-']")) {
  code.textContent = (code.textContent ?? "").split("http://localhost:3000/mcp").join(endpointUrl);
}

const health = must<HTMLElement>("#health");

async function checkHealth(): Promise<void> {
  if (!isHttp) {
    health.textContent = "static preview";
    health.dataset.state = "idle";
    return;
  }
  try {
    const res = await fetch("/health", { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(String(res.status));
    const data: unknown = await res.json();
    const name =
      typeof data === "object" && data !== null && "name" in data
        ? String((data as { name: unknown }).name)
        : "canvas";
    health.textContent = `${name} live`;
    health.dataset.state = "ok";
    // The server knows the version it was built from; prefer it over the constant.
    if (typeof data === "object" && data !== null && "version" in data) {
      const reported = String((data as { version: unknown }).version);
      if (reported) systemVersion.textContent = `v${reported}`;
    }
  } catch {
    health.textContent = "offline";
    health.dataset.state = "error";
  }
}

/* ------------------------------------------------------- system software */

const systemVersion = must<HTMLElement>("#system-version");
const systemState = must<HTMLElement>("#system-state");
const systemNote = must<HTMLElement>("#system-note");
const systemCheck = must<HTMLButtonElement>("#system-check");
const systemCopy = must<HTMLButtonElement>("#system-copy");

systemVersion.textContent = `v${CANVAS_VERSION}`;

function setSystem(state: "idle" | "pending" | "ok" | "error", label: string): void {
  systemState.dataset.state = state;
  systemState.textContent = label;
}

function inlineCode(text: string): HTMLElement {
  const element = document.createElement("code");
  element.textContent = text;
  return element;
}

/** Mirrors compareVersions in scripts/update.mjs: numeric parts, missing ones count as zero. */
function isNewer(latest: string, current: string): boolean {
  const parts = (value: string): number[] =>
    value
      .replace(/^v/i, "")
      .split(/[-+]/)[0]!
      .split(".")
      .map((part) => Number.parseInt(part, 10) || 0);
  const next = parts(latest);
  const now = parts(current);
  for (let index = 0; index < Math.max(next.length, now.length); index += 1) {
    const one = next[index] ?? 0;
    const other = now[index] ?? 0;
    if (one !== other) return one > other;
  }
  return false;
}

async function checkUpdates(): Promise<void> {
  systemCheck.disabled = true;
  systemCopy.hidden = true;
  setSystem("pending", "checking");
  systemNote.textContent = "Asking GitHub for the current version…";

  if (!isHttp) {
    setSystem("idle", "static preview");
    systemNote.textContent = "Open Canvas from the server to check for updates.";
    systemCheck.disabled = false;
    return;
  }

  try {
    // The API, not raw.githubusercontent.com: the raw CDN can serve the file from
    // before the last push for minutes, which reads as "up to date" just when a
    // release lands.
    const response = await fetch(
      `https://api.github.com/repos/${CANVAS_REPO}/contents/package.json?ref=main&t=${Date.now()}`,
      { cache: "no-store", headers: { accept: "application/vnd.github.raw+json" } },
    );
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const remote: unknown = await response.json();
    const latest =
      typeof remote === "object" && remote !== null && "version" in remote
        ? String((remote as { version: unknown }).version)
        : "";
    if (!latest) throw new Error("no version in the reply");

    if (!isNewer(latest, CANVAS_VERSION)) {
      setSystem("ok", "up to date");
      systemNote.textContent = `Canvas ${CANVAS_VERSION} is the newest version. Future versions install from here — no new zip. An update replaces the files a release ships, keeps node_modules and rebuilds in place.`;
      return;
    }

    setSystem("pending", `${latest} available`);
    systemNote.replaceChildren(
      document.createTextNode(
        `Canvas ${latest} is out. Stop the server with Ctrl+C, then in this folder: `,
      ),
      inlineCode("node setup.mjs --update"),
      document.createTextNode(" — or turn on automatic updates with "),
      inlineCode("node setup.mjs --auto-update on"),
      document.createTextNode("."),
    );
    systemCopy.hidden = false;
  } catch (error) {
    setSystem("idle", "could not check");
    systemNote.replaceChildren(
      document.createTextNode(
        `Could not reach GitHub${error instanceof Error ? ` (${error.message})` : ""}. Update from Terminal with `,
      ),
      inlineCode("node setup.mjs --update"),
      document.createTextNode("."),
    );
  } finally {
    systemCheck.disabled = false;
  }
}

systemCheck.addEventListener("click", () => void checkUpdates());
systemCopy.addEventListener("click", async () => {
  const ok = await copyText("node setup.mjs --update");
  flash(systemCopy, ok ? "Copied" : "Select + copy");
});

/* ------------------------------------------------------------------- copy */

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Clipboard API needs a secure context; fall back for plain http.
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

function flash(button: HTMLButtonElement, label: string): void {
  const original = button.textContent ?? "";
  button.textContent = label;
  button.disabled = true;
  window.setTimeout(() => {
    button.textContent = original;
    button.disabled = false;
  }, 1200);
}

for (const button of document.querySelectorAll<HTMLButtonElement>("[data-copy-target]")) {
  button.addEventListener("click", async () => {
    const target = button.dataset.copyTarget ?? "";
    const source = document.getElementById(target);
    if (!source) return;
    const value =
      source instanceof HTMLTextAreaElement ? source.value : (source.textContent ?? "");
    const ok = await copyText(value.trim());
    flash(button, ok ? "Copied" : "Select + copy");
  });
}

/* ---------------------------------------------------------------- preview */

const preview = must<HTMLElement>("#preview");
const stage = must<HTMLElement>("#stage");
const spec = must<HTMLTextAreaElement>("#spec");
const specError = must<HTMLElement>("#spec-error");
const presetBar = must<HTMLElement>("#presets");

let preset: PresetKey = "chat";
let mode: "auto" | "dark" | "light" = "dark";
/** True while the spec editor holds text the user typed, not a rendered view. */
let specEdited = false;

const lightQuery = window.matchMedia("(prefers-color-scheme: light)");

function applyTheme(): void {
  const resolved = mode === "auto" ? (lightQuery.matches ? "light" : "dark") : mode;
  stage.dataset.theme = resolved;
  preview.dataset.theme = resolved;
}

/* ------------------------------------------------------------- demo chat */

// A working chat in the preview: each message becomes a view whose first block
// is a chat transcript — the same shape the model sends. The replies are
// scripted in this browser; in Claude the text goes to Claude.
const demoInput = must<HTMLInputElement>("#demo-chat-input");
const demoSend = must<HTMLButtonElement>("#demo-chat-send");
const demoNote = must<HTMLElement>("#demo-chat-note");
const demoDefault = demoNote.textContent ?? "";

const demoThread: Array<{ role: "user" | "model"; text: string }> = CHAT_OPENING.map(
  (message) => ({ ...message }),
);
let demoBusy = false;

const DEMO_REPLIES: Array<{ match: RegExp; reply: string }> = [
  {
    match: /\btalk\b|\bchat\b|\bsay\b|message/i,
    reply:
      "Yes. Type in this bar: your turn appears here, and the reply comes back as the next view. In Claude, the first one asks you to press Send.",
  },
  {
    match: /install|setup|download|mac|windows|password/i,
    reply:
      "Unzip, then run setup-macos.command or setup-windows.cmd. One download, no admin password, and it updates itself after that.",
  },
  {
    match: /connect|connector|claude|chatgpt|vscode|host/i,
    reply:
      "In Claude: Settings → Connectors → Add custom connector, paste the /mcp URL, choose No sign-in. The first message from a card asks you to press Send.",
  },
  {
    match: /update|version|newer/i,
    reply:
      "Canvas checks GitHub when it starts. Press Check again above, or run node setup.mjs --update in the server folder.",
  },
];

function demoReply(text: string): string {
  for (const entry of DEMO_REPLIES) {
    if (entry.match.test(text)) return entry.reply;
  }
  return "In Claude that message goes to Claude. The reply comes back as a render_ui call whose chat block repeats the thread — like this demo.";
}

function demoView(): View {
  return {
    eyebrow: "Live demo",
    title: "Chat",
    subtitle: "Scripted replies, the same view the model sends.",
    accent: "#d7ff3e",
    blocks: [{ type: "chat", messages: demoThread }],
  };
}

function paintDemo(): void {
  const view = demoView();
  // Keep the spec panel in step with the chat: it is one render_ui call.
  spec.value = JSON.stringify(view, null, 2);
  specEdited = false;
  clearError();
  renderView(stage, view, {});
  applyTheme();
  preset = "chat";
  markPreset();
}

function syncDemo(): void {
  demoInput.disabled = demoBusy;
  demoSend.disabled = demoBusy || demoInput.value.trim().length === 0;
}

function sendDemo(): void {
  const text = demoInput.value.trim();
  if (!text || demoBusy) return;
  demoBusy = true;
  demoInput.value = "";
  syncDemo();
  const replaced = specEdited;
  demoThread.push({ role: "user", text });
  paintDemo();
  demoNote.textContent = "Typing…";
  window.setTimeout(() => {
    demoThread.push({ role: "model", text: demoReply(text) });
    paintDemo();
    demoBusy = false;
    syncDemo();
    demoNote.textContent = replaced
      ? "Demo reply. The spec panel now shows this view, not your edit."
      : "Demo reply. In Claude, this turn goes to Claude and comes back as a view.";
  }, 650);
}

demoInput.addEventListener("input", () => {
  demoNote.textContent = demoDefault;
  syncDemo();
});

demoInput.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.isComposing) return;
  event.preventDefault();
  sendDemo();
});

demoSend.addEventListener("click", sendDemo);

void syncDemo();

function showError(message: string): void {
  specError.textContent = message;
  specError.hidden = false;
}

function clearError(): void {
  specError.hidden = true;
  specError.textContent = "";
}

function paint(): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(spec.value);
  } catch (error) {
    showError(error instanceof Error ? error.message : "Invalid JSON");
    return;
  }
  clearError();
  try {
    const view = renderView(stage, parsed, {});
    if (!view) {
      showError("A view needs at least one block in `blocks`.");
      return;
    }
  } catch (error) {
    showError(error instanceof Error ? error.message : "This view could not be rendered.");
    return;
  }
  applyTheme();
}

function setSpec(value: unknown): void {
  spec.value = JSON.stringify(value, null, 2);
  specEdited = false;
  paint();
}

function markPreset(): void {
  for (const button of presetBar.querySelectorAll<HTMLButtonElement>("button")) {
    button.classList.toggle("is-active", button.dataset.preset === preset);
  }
}

for (const key of Object.keys(PRESETS) as PresetKey[]) {
  const entry = PRESETS[key];
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = entry.label;
  button.dataset.preset = key;
  button.addEventListener("click", () => {
    preset = key;
    markPreset();
    setSpec(entry.view);
  });
  presetBar.append(button);
}

for (const button of document.querySelectorAll<HTMLButtonElement>("#themes button")) {
  button.addEventListener("click", () => {
    const next = button.dataset.mode;
    mode = next === "light" || next === "dark" ? next : "auto";
    for (const sibling of document.querySelectorAll<HTMLButtonElement>("#themes button")) {
      sibling.classList.toggle("is-active", sibling === button);
    }
    applyTheme();
  });
}

lightQuery.addEventListener("change", () => {
  if (mode === "auto") applyTheme();
});

spec.addEventListener("input", () => {
  specEdited = true;
  for (const button of presetBar.querySelectorAll<HTMLButtonElement>("button")) {
    button.classList.remove("is-active");
  }
});

must<HTMLButtonElement>("#render").addEventListener("click", paint);
must<HTMLButtonElement>("#reset").addEventListener("click", () => {
  preset = "chat";
  markPreset();
  setSpec(PRESETS.chat.view);
});

/* ------------------------------------------------------------------- tabs */

const tabs = document.querySelectorAll<HTMLButtonElement>("[data-tab]");
const panels = document.querySelectorAll<HTMLElement>("[data-panel]");

function selectTab(key: string): void {
  for (const tab of tabs) {
    const on = tab.dataset.tab === key;
    tab.classList.toggle("is-active", on);
    tab.setAttribute("aria-selected", String(on));
  }
  for (const panel of panels) {
    panel.classList.toggle("is-active", panel.dataset.panel === key);
  }
}

for (const tab of tabs) {
  tab.addEventListener("click", () => selectTab(tab.dataset.tab ?? "claude"));
}

/* -------------------------------------------------------------- handshake */

type JsonRpcResponse = { result?: unknown; error?: { message?: string; code?: number } };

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
  if (!res.ok) throw new Error(`HTTP ${res.status} — ${raw.slice(0, 200)}`);
  // The transport runs with `enableJsonResponse`, so every reply is plain JSON.
  return JSON.parse(raw) as JsonRpcResponse;
}

const probeButton = must<HTMLButtonElement>("#probe");
const probeOut = must<HTMLElement>("#probe-out");
const rawNodes: unknown[] = [];

function readServerInfo(result: unknown): { name: string; version: string; protocol: string } {
  if (typeof result !== "object" || result === null) return { name: "?", version: "", protocol: "?" };
  const value = result as {
    serverInfo?: { name?: unknown; version?: unknown };
    protocolVersion?: unknown;
  };
  return {
    name: typeof value.serverInfo?.name === "string" ? value.serverInfo.name : "?",
    version: typeof value.serverInfo?.version === "string" ? value.serverInfo.version : "",
    protocol: typeof value.protocolVersion === "string" ? value.protocolVersion : "?",
  };
}

probeButton.addEventListener("click", async () => {
  probeButton.disabled = true;
  probeOut.hidden = false;
  probeOut.textContent = `calling ${endpointUrl} …`;
  rawNodes.length = 0;
  const lines: string[] = [];
  const started = performance.now();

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
    rawNodes.push(init);
    if (init.error) throw new Error(init.error.message ?? "initialize failed");
    const info = readServerInfo(init.result);
    lines.push(`initialize      → ${info.name} ${info.version} · protocol ${info.protocol}`);

    const list = await rpc("tools/list", {}, 2);
    rawNodes.push(list);
    if (list.error) throw new Error(list.error.message ?? "tools/list failed");
    const tools = (list.result as { tools?: Array<{ name?: string }> } | undefined)?.tools ?? [];
    lines.push(`tools/list      → ${tools.map((tool) => tool.name ?? "?").join(", ") || "none"}`);

    const read = await rpc("resources/read", { uri: "ui://canvas/view.html" }, 3);
    rawNodes.push(read);
    if (read.error) throw new Error(read.error.message ?? "resources/read failed");
    const contents =
      (read.result as { contents?: Array<{ mimeType?: string; text?: string }> } | undefined)?.contents ?? [];
    const first = contents[0];
    const size = ((first?.text?.length ?? 0) / 1024).toFixed(1);
    lines.push(`resources/read  → ${first?.mimeType ?? "?"} · ${size} kB`);
    lines.push(`total           → ${Math.round(performance.now() - started)} ms`);
  } catch (error) {
    lines.push("");
    lines.push(`error           → ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    const raw = JSON.stringify(rawNodes, null, 2);
    lines.push("");
    lines.push("raw responses");
    lines.push(raw.length > 2600 ? `${raw.slice(0, 2600)}\n… truncated` : raw);
    probeOut.textContent = lines.join("\n");
    probeButton.disabled = false;
  }
});

/* ------------------------------------------------------------------- boot */

markPreset();
setSpec(PRESETS.chat.view);
void checkHealth();
void checkUpdates();
