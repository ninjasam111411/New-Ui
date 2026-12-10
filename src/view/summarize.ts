/**
 * One-line summary used as the tool's text content for hosts without UI support.
 *
 * Lives apart from `spec.ts` so it can be imported without pulling zod in.
 */
import type { View } from "./spec";

export function summarizeView(view: View): string {
  const parts: string[] = [];
  if (view.title) parts.push(view.title);
  for (const block of view.blocks) {
    switch (block.type) {
      case "chat": {
        const last = block.messages[block.messages.length - 1];
        if (last) parts.push(`${last.role === "user" ? "User" : "Reply"}: ${last.text}`);
        break;
      }
      case "heading":
        parts.push(block.text);
        break;
      case "text":
        parts.push(block.text);
        break;
      case "stats":
        parts.push(block.items.map((s) => `${s.label}: ${s.value}`).join(", "));
        break;
      case "card":
        parts.push([block.title, block.body].filter(Boolean).join(" — "));
        break;
      case "table":
        parts.push(
          `${block.title ?? "Table"} (${block.rows.length} rows): ${block.columns.join(" | ")}`,
        );
        break;
      case "chart":
        parts.push(
          `${block.title ?? "Chart"}: ${block.series.map((p) => `${p.label} ${p.value}${block.unit ?? ""}`).join(", ")}`,
        );
        break;
      case "actions":
        parts.push(`Actions: ${block.items.map((a) => a.label).join(", ")}`);
        break;
      case "form":
        parts.push(`Form "${block.title ?? block.id}": ${block.fields.map((f) => f.label).join(", ")}`);
        break;
    }
  }
  const text = parts.filter((part) => part.trim().length > 0).join(". ");
  return text.length > 900 ? `${text.slice(0, 897)}...` : text;
}
