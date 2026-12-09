/**
 * View-side bridge for the MCP Apps protocol.
 *
 * The view needs a small slice of it: `ui/initialize`, `tools/call`, `ui/message`
 * and `ui/request-display-mode` as requests; `initialized` and `size-changed`
 * as notifications out; tool input, result and cancellation, host context and
 * host log as notifications in; and `ping` and `ui/resource-teardown` as host
 * requests.
 *
 * Implementing those directly keeps the shipped resource about 23 kB instead of
 * pulling the full SDK client into the iframe.
 */

import { CANVAS_VERSION } from "../generated/version";

const PROTOCOL_VERSION = "2026-01-26";

type Id = number | string;

type JsonRpcMessage = {
  jsonrpc?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
  result?: unknown;
  error?: { code?: number; message?: string } | undefined;
};

export type HostContext = {
  theme?: "light" | "dark";
  displayMode?: "inline" | "fullscreen" | "pip";
  availableDisplayModes?: string[];
  containerDimensions?: { width?: number; height?: number; maxWidth?: number; maxHeight?: number };
  locale?: string;
  platform?: string;
};

export type ToolResult = {
  content?: unknown[];
  structuredContent?: unknown;
  isError?: boolean;
};

export type BridgeHandlers = {
  onToolInput?: (args: Record<string, unknown> | undefined) => void;
  onToolResult?: (result: ToolResult) => void;
  onToolCancelled?: () => void;
  onHostContext?: (context: HostContext) => void;
  onTeardown?: () => void;
};

type Pending = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export class ViewBridge {
  private nextId = 1;
  private readonly pending = new Map<Id, Pending>();
  private handlers: BridgeHandlers = {};
  private connected = false;
  private stopWatching: (() => void) | undefined;

  hostContext: HostContext | undefined;
  hostName: string | undefined;

  on<Key extends keyof BridgeHandlers>(key: Key, handler: BridgeHandlers[Key]): void {
    this.handlers[key] = handler;
  }

  async connect(): Promise<void> {
    window.addEventListener("message", this.handleMessage);
    try {
      const result = await this.request(
        "ui/initialize",
        {
          appInfo: { name: "Canvas", version: CANVAS_VERSION },
          appCapabilities: {},
          protocolVersion: PROTOCOL_VERSION,
        },
        12000,
      );
      if (isRecord(result)) {
        this.hostContext = isRecord(result.hostContext) ? (result.hostContext as HostContext) : {};
        const hostInfo = result.hostInfo;
        if (isRecord(hostInfo) && typeof hostInfo.name === "string") this.hostName = hostInfo.name;
      }
      this.connected = true;
      this.post({ jsonrpc: "2.0", method: "ui/notifications/initialized" });
      this.stopWatching = this.watchSize();
    } catch (error) {
      window.removeEventListener("message", this.handleMessage);
      throw error;
    }
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    return (await this.request("tools/call", { name, arguments: args })) as ToolResult;
  }

  async sendMessage(text: string): Promise<{ isError?: boolean }> {
    // A host may ask the user's permission first, so allow a long wait.
    return (await this.request(
      "ui/message",
      { role: "user", content: [{ type: "text", text }] },
      120000,
    )) as { isError?: boolean };
  }

  async requestDisplayMode(mode: "inline" | "fullscreen" | "pip"): Promise<{ mode?: string }> {
    return (await this.request("ui/request-display-mode", { mode }, 8000)) as { mode?: string };
  }

  close(): void {
    window.removeEventListener("message", this.handleMessage);
    this.stopWatching?.();
    this.stopWatching = undefined;
    for (const [, pending] of this.pending) {
      window.clearTimeout(pending.timer);
      pending.reject(new Error("Bridge closed"));
    }
    this.pending.clear();
    this.connected = false;
  }

  private request(method: string, params: unknown, timeoutMs = 30000): Promise<unknown> {
    if (!this.connected && method !== "ui/initialize") {
      return Promise.reject(new Error("Not connected to a host"));
    }
    const id = this.nextId++;
    return new Promise<unknown>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`The host did not answer ${method} in time`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.post({ jsonrpc: "2.0", id, method, params });
      } catch (error) {
        this.pending.delete(id);
        window.clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private post(message: JsonRpcMessage): void {
    // The spec sends to the parent with a wildcard origin; the host validates the
    // message source, and the view validates the parent on the way back.
    window.parent.postMessage(message, "*");
  }

  private readonly handleMessage = (event: MessageEvent): void => {
    if (event.source !== window.parent) return;
    const data: unknown = event.data;
    if (!isRecord(data) || data.jsonrpc !== "2.0") return;

    const method = typeof data.method === "string" ? data.method : undefined;
    const id = typeof data.id === "number" || typeof data.id === "string" ? data.id : undefined;

    if (method && id === undefined) {
      this.handleNotification(method, data.params);
      return;
    }
    if (method && id !== undefined) {
      this.handleHostRequest(method, id);
      return;
    }
    if (id !== undefined) {
      const pending = this.pending.get(id);
      if (!pending) return;
      this.pending.delete(id);
      window.clearTimeout(pending.timer);
      const error = isRecord(data.error) ? data.error : undefined;
      if (error) {
        pending.reject(new Error(typeof error.message === "string" ? error.message : "Host error"));
      } else {
        pending.resolve(data.result);
      }
    }
  };

  private handleNotification(method: string, params: unknown): void {
    const value = isRecord(params) ? params : {};
    switch (method) {
      case "ui/notifications/tool-input":
        this.handlers.onToolInput?.(
          isRecord(value.arguments) ? (value.arguments as Record<string, unknown>) : undefined,
        );
        break;
      case "ui/notifications/tool-result":
        this.handlers.onToolResult?.(value as ToolResult);
        break;
      case "ui/notifications/tool-cancelled":
        this.handlers.onToolCancelled?.();
        break;
      case "ui/notifications/host-context-changed":
        this.hostContext = { ...this.hostContext, ...(value as HostContext) };
        this.handlers.onHostContext?.(this.hostContext);
        break;
      case "notifications/message":
        // Host log relay: nothing to render.
        break;
      default:
        break;
    }
  }

  private handleHostRequest(method: string, id: Id): void {
    switch (method) {
      case "ping":
        this.post({ jsonrpc: "2.0", id, result: {} });
        break;
      case "ui/resource-teardown":
        this.handlers.onTeardown?.();
        this.post({ jsonrpc: "2.0", id, result: {} });
        this.close();
        break;
      default:
        this.post({
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Unsupported method: ${method}` },
        });
        break;
    }
  }

  private watchSize(): () => void {
    let frame = 0;
    let lastWidth = 0;
    let lastHeight = 0;

    const send = (): void => {
      frame = 0;
      const root = document.documentElement;
      const previous = root.style.height;
      root.style.height = "max-content";
      const height = Math.ceil(root.getBoundingClientRect().height);
      root.style.height = previous;
      const width = Math.ceil(window.innerWidth);
      if (width === lastWidth && height === lastHeight) return;
      lastWidth = width;
      lastHeight = height;
      this.post({
        jsonrpc: "2.0",
        method: "ui/notifications/size-changed",
        params: { width, height },
      });
    };

    const schedule = (): void => {
      if (frame) return;
      frame = window.requestAnimationFrame(send);
    };

    const observer = new ResizeObserver(schedule);
    observer.observe(document.documentElement);
    if (document.body) observer.observe(document.body);
    schedule();

    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }
}
