/**
 * Values shared by the schema, the renderer and the tool copy.
 *
 * Nothing here imports zod: the widget and console bundles include this module.
 *
 * A name missing from `BLOCK_TYPES` cannot be caught at compile time from here
 * (the schema builds its union from zod objects). What is checked: the renderer
 * is exhaustive over `Block["type"]`, so a new variant without a `case` fails
 * `npm run typecheck`. `BLOCK_TYPES` then only feeds the non-UI text list.
 */
export const MAX_BLOCKS = 12;

export const BLOCK_TYPES = [
  "chat",
  "heading",
  "text",
  "stats",
  "card",
  "table",
  "chart",
  "actions",
  "form",
] as const;
