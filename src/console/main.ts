/**
 * Console page: live preview, spec editor, client instructions and a real
 * handshake against /mcp so anyone can check the server from the same page.
 */
import { renderView } from "../view/render";
import { PRESETS, type PresetKey } from "../view/samples";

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
  } catch {
    health.textContent = "offline";
    health.dataset.state = "error";
  }
}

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

const stage = must<HTMLElement>("#stage");
const spec = must<HTMLTextAreaElement>("#spec");
const specError = must<HTMLElement>("#spec-error");
const presetBar = must<HTMLElement>("#presets");

let preset: PresetKey = "launch";
let mode: "auto" | "dark" | "light" = "dark";

const lightQuery = window.matchMedia("(prefers-color-scheme: light)");

function applyTheme(): void {
  const resolved = mode === "auto" ? (lightQuery.matches ? "light" : "dark") : mode;
  stage.dataset.theme = resolved;
}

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
  for (const button of presetBar.querySelectorAll<HTMLButtonElement>("button")) {
    button.classList.remove("is-active");
  }
});

must<HTMLButtonElement>("#render").addEventListener("click", paint);
must<HTMLButtonElement>("#reset").addEventListener("click", () => {
  preset = "launch";
  markPreset();
  setSpec(PRESETS.launch.view);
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

  // The server answers with JSON (enableJsonResponse). Fall back to the last
  // SSE event only if a fork switches the transport back to streaming.
  if ((res.headers.get("content-type") ?? "").includes("text/event-stream")) {
    const events = raw
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim());
    const last = events[events.length - 1];
    if (!last) throw new Error("Empty event stream");
    return JSON.parse(last) as JsonRpcResponse;
  }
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
        clientInfo: { name: "canvas-console", version: "1.0.0" },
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
setSpec(PRESETS.launch.view);
void checkHealth();
