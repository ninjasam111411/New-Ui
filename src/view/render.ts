/**
 * Framework-free renderer. Takes an untrusted view (from a tool result or the
 * console editor) and paints it. Every string reaches the DOM through
 * `textContent`, so a view can never inject markup.
 */
import { BLOCK_TYPES } from "./constants";
import type { ActionItem, Block, FormField, View } from "./spec";

/*
 * Only type imports from `spec.ts`: a runtime import would pull its zod schema
 * (~450 kB) into the widget and console bundles. `constants.ts` carries the
 * block list instead, and `assertNever` makes a missed case a compile error.
 */
const KNOWN: ReadonlySet<string> = new Set(BLOCK_TYPES);

export type RenderHandlers = {
  onAction?: (item: ActionItem) => void | Promise<void>;
  onSubmit?: (formId: string, values: Record<string, string>, summary: string) => void | Promise<void>;
};

const HEX = /^#[0-9a-fA-F]{6}$/;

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function str(value: unknown, max = 2000): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function asView(value: unknown): View | undefined {
  if (!isRecord(value)) return undefined;
  const blocks = Array.isArray(value.blocks) ? value.blocks : undefined;
  if (!blocks || blocks.length === 0) return undefined;
  return {
    ...(str(value.eyebrow) ? { eyebrow: str(value.eyebrow) } : {}),
    ...(str(value.title) ? { title: str(value.title) } : {}),
    ...(str(value.subtitle) ? { subtitle: str(value.subtitle) } : {}),
    ...(typeof value.accent === "string" && HEX.test(value.accent) ? { accent: value.accent } : {}),
    ...(value.mode === "light" || value.mode === "dark" ? { mode: value.mode } : {}),
    ...(str(value.footnote) ? { footnote: str(value.footnote) } : {}),
    blocks: blocks.filter(isRecord) as Block[],
  };
}

export type ChatTurn = { role: "user" | "model"; text: string };

/**
 * The conversation bubbles. Shared with the widget's outbox, which shows turns
 * the user sent from the card before the model's next view echoes them.
 */
export function renderThread(turns: readonly ChatTurn[], title?: string): HTMLElement {
  const wrap = el("div", "cv-block cv-thread");
  if (title) wrap.append(el("h3", "cv-block-title", title));
  for (const turn of turns) {
    const text = turn.text.trim();
    if (!text) continue;
    const mine = turn.role === "user";
    const row = el("div", `cv-turn ${mine ? "cv-turn-user" : "cv-turn-model"}`);
    row.append(
      el("span", "cv-turn-label", mine ? "You" : "AI"),
      el("p", "cv-turn-text", text),
    );
    wrap.append(row);
  }
  return wrap;
}

export function renderEmpty(root: HTMLElement, message = "Waiting for a view from the model…"): void {
  root.replaceChildren();
  const wrap = el("div", "cv cv-empty");
  wrap.append(
    el("div", "cv-empty-mark", "◍"),
    el("p", "cv-empty-text", message),
  );
  root.append(wrap);
}

/** Compile-time exhaustiveness: passing a handled-but-unlisted type fails here. */
function assertNever(value: never): undefined {
  void value;
  return undefined;
}

function renderBlock(block: Block, handlers: RenderHandlers): HTMLElement | undefined {
  switch (block.type) {
    case "chat": {
      const messages = Array.isArray(block.messages) ? block.messages : [];
      const turns: ChatTurn[] = messages
        .map((message): ChatTurn => ({
          role: message?.role === "user" ? "user" : "model",
          text: str(message?.text, 1200),
        }))
        .filter((turn) => turn.text.trim().length > 0);
      const wrap = renderThread(turns, str(block.title));
      if (wrap.childElementCount === 0) {
        wrap.append(el("p", "cv-empty-text", "This conversation arrived empty."));
      }
      return wrap;
    }
    case "heading": {
      const wrap = el("div", "cv-block cv-heading");
      if (block.eyebrow) wrap.append(el("p", "cv-eyebrow", block.eyebrow));
      wrap.append(el("h2", "cv-heading-text", block.text));
      return wrap;
    }
    case "text": {
      const wrap = el("div", "cv-block cv-text");
      wrap.append(el("p", "cv-text-body", block.text));
      return wrap;
    }
    case "stats": {
      const wrap = el("div", "cv-block cv-stats");
      const items = Array.isArray(block.items) ? block.items : [];
      for (const item of items) {
        const tile = el("div", "cv-stat");
        tile.append(
          el("p", "cv-stat-value", str(item?.value)),
          el("p", "cv-stat-label", str(item?.label)),
        );
        const hint = str(item?.hint);
        if (hint) tile.append(el("p", "cv-stat-hint", hint));
        wrap.append(tile);
      }
      return wrap;
    }
    case "card": {
      const wrap = el("div", "cv-block cv-card");
      const head = el("div", "cv-card-head");
      const title = str(block.title);
      if (title) head.append(el("h3", "cv-card-title", title));
      const badge = str(block.badge);
      if (badge) head.append(el("span", "cv-badge", badge));
      if (head.childElementCount > 0) wrap.append(head);
      const body = str(block.body);
      if (body) wrap.append(el("p", "cv-card-body", body));
      const points = Array.isArray(block.points) ? block.points : [];
      if (points.length > 0) {
        const list = el("ul", "cv-list");
        for (const point of points) list.append(el("li", undefined, str(point)));
        wrap.append(list);
      }
      return wrap;
    }
    case "table": {
      const wrap = el("div", "cv-block cv-table-wrap");
      const title = str(block.title);
      if (title) wrap.append(el("h3", "cv-block-title", title));
      const columns = Array.isArray(block.columns) ? block.columns : [];
      const rows = Array.isArray(block.rows) ? block.rows : [];
      if (columns.length === 0) {
        wrap.append(el("p", "cv-empty-text", "This table arrived without columns."));
        return wrap;
      }
      const table = el("table", "cv-table");
      const thead = el("thead");
      const headRow = el("tr");
      for (const column of columns) {
        const cell = el("th", undefined, str(column));
        cell.scope = "col";
        headRow.append(cell);
      }
      thead.append(headRow);
      const tbody = el("tbody");
      for (const row of rows) {
        const cells = Array.isArray(row) ? row : [];
        const tr = el("tr");
        for (let i = 0; i < columns.length; i++) tr.append(el("td", undefined, str(cells[i])));
        tbody.append(tr);
      }
      table.append(thead, tbody);
      wrap.append(table);
      return wrap;
    }
    case "chart": {
      const wrap = el("div", "cv-block cv-chart");
      const title = str(block.title);
      if (title) wrap.append(el("h3", "cv-block-title", title));
      const series = (Array.isArray(block.series) ? block.series : [])
        .map((point) => ({ label: str(point?.label), value: num(point?.value) ?? 0 }))
        .slice(0, 12);
      const max = Math.max(...series.map((point) => Math.abs(point.value)), 1);
      const unit = str(block.unit, 12);
      const bars = el("div", "cv-bars");
      for (const point of series) {
        const row = el("div", "cv-bar-row");
        const track = el("div", "cv-bar-track");
        const fill = el("i", "cv-bar-fill");
        fill.style.width = `${Math.max(2, Math.round((Math.abs(point.value) / max) * 100))}%`;
        track.append(fill);
        row.append(
          el("span", "cv-bar-label", point.label),
          track,
          el("span", "cv-bar-value", `${point.value}${unit}`),
        );
        bars.append(row);
      }
      wrap.append(bars);
      return wrap;
    }
    case "actions": {
      const wrap = el("div", "cv-block cv-actions");
      const title = str(block.title);
      if (title) wrap.append(el("h3", "cv-block-title", title));
      const row = el("div", "cv-action-row");
      const items = (Array.isArray(block.items) ? block.items : []).filter(
        (item) => str(item?.id, 40) && str(item?.label, 40),
      );
      // Models often omit `style`. Without one, the block would be a wall of
      // primary buttons, so the first action leads and the rest step back.
      const styled = items.some((item) => item?.style === "primary" || item?.style === "ghost");
      for (const [index, item] of items.entries()) {
        const id = str(item?.id, 40);
        const label = str(item?.label, 40);
        const primary = item?.style === "primary" || (!styled && index === 0);
        const button = el("button", `cv-button ${primary ? "cv-button-primary" : "cv-button-ghost"}`, label);
        button.type = "button";
        button.dataset.actionId = id;
        button.addEventListener("click", async () => {
          if (button.disabled) return;
          button.disabled = true;
          button.dataset.state = "pending";
          try {
            await handlers.onAction?.({
              id,
              label,
              ...(item.style ? { style: item.style } : {}),
              ...(str(item.prompt) ? { prompt: str(item.prompt) } : {}),
            });
            button.dataset.state = "done";
            button.textContent = "Sent";
          } catch {
            button.dataset.state = "error";
            button.textContent = "Failed";
          } finally {
            window.setTimeout(() => {
              button.disabled = false;
              delete button.dataset.state;
              button.textContent = label;
            }, 1400);
          }
        });
        row.append(button);
      }
      wrap.append(row);
      return wrap;
    }
    case "form": {
      const wrap = el("form", "cv-block cv-form");
      const fields = Array.isArray(block.fields) ? block.fields : [];
      const title = str(block.title);
      if (title) wrap.append(el("h3", "cv-block-title", title));
      const description = str(block.description);
      if (description) wrap.append(el("p", "cv-form-description", description));

      const inputs: Array<{ field: FormField; input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement }> = [];
      for (const field of fields) {
        const name = str(field?.name, 40);
        if (!name) continue;
        const label = el("label", "cv-field");
        label.append(el("span", "cv-field-label", str(field.label, 60) || name));
        let input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
        if (field.type === "textarea") {
          input = el("textarea", "cv-input");
          input.rows = 3;
        } else if (field.type === "select") {
          input = el("select", "cv-input");
          for (const option of Array.isArray(field.options) ? field.options : []) {
            const opt = el("option", undefined, str(option, 40));
            opt.value = str(option, 40);
            input.append(opt);
          }
        } else {
          input = el("input", "cv-input");
          input.type = field.type === "number" ? "number" : "text";
        }
        input.name = name;
        const placeholder = str(field.placeholder, 80);
        if (placeholder && "placeholder" in input) input.placeholder = placeholder;
        const value = str(field.value, 120);
        if (value) input.value = value;
        if (field.required) input.required = true;
        label.append(input);
        wrap.append(label);
        inputs.push({ field, input });
      }

      const submit = el("button", "cv-button cv-button-primary", str(block.submitLabel, 40) || "Send");
      // A host may sandbox the frame without allow-forms. A plain button plus
      // explicit validation works there; a native submit would not fire.
      submit.type = "button";
      wrap.append(submit);

      const submitForm = async (): Promise<void> => {
        if (submit.disabled) return;
        if (!wrap.reportValidity()) return;
        const formId = str(block.id, 40) || "form";
        const values: Record<string, string> = {};
        for (const { field, input } of inputs) {
          const name = str(field.name, 40);
          if (name) values[name] = input.value.slice(0, 400);
        }
        const summary = `Submitted "${str(block.title, 80) || formId}": ${Object.entries(values)
          .map(([key, value]) => `${key} = ${value || "(empty)"}`)
          .join(", ")}`;
        submit.disabled = true;
        const original = submit.textContent;
        submit.textContent = "Sending…";
        try {
          await handlers.onSubmit?.(formId, values, summary);
          submit.textContent = "Sent";
        } catch {
          submit.textContent = "Failed";
        } finally {
          window.setTimeout(() => {
            submit.disabled = false;
            submit.textContent = original;
          }, 1400);
        }
      };

      submit.addEventListener("click", () => {
        void submitForm();
      });
      wrap.addEventListener("submit", (event) => {
        event.preventDefault();
        void submitForm();
      });
      wrap.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || event.isComposing) return;
        if (event.target instanceof HTMLTextAreaElement) return;
        event.preventDefault();
        void submitForm();
      });
      return wrap;
    }
    default:
      return assertNever(block);
  }
}

export function renderView(root: HTMLElement, value: unknown, handlers: RenderHandlers = {}): View | undefined {
  const view = asView(value);
  if (!view) {
    renderEmpty(root, "This view arrived empty. Ask the model to draw it again.");
    return undefined;
  }

  const sheet = el("div", "cv");
  if (view.accent) sheet.style.setProperty("--cv-accent", view.accent);

  const head = el("header", "cv-head");
  if (view.eyebrow) head.append(el("p", "cv-eyebrow", view.eyebrow));
  if (view.title) head.append(el("h1", "cv-title", view.title));
  if (view.subtitle) head.append(el("p", "cv-subtitle", view.subtitle));
  if (head.childElementCount > 0) sheet.append(head);

  const blocks = el("div", "cv-blocks");
  // A chat view reads as one surface: no inner padding beyond the card's own.
  if (view.blocks.length === 1 && view.blocks[0]?.type === "chat") blocks.classList.add("cv-blocks-chat");
  for (const block of view.blocks) {
    if (!isRecord(block) || typeof block.type !== "string") continue;
    if (!KNOWN.has(block.type)) continue;
    const node = renderBlock(block, handlers);
    if (node) blocks.append(node);
  }
  sheet.append(blocks);

  if (view.footnote) sheet.append(el("p", "cv-footnote", view.footnote));

  root.replaceChildren(sheet);
  return view;
}
