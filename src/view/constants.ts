/**
 * Values shared by the schema, the renderer and the tool copy.
 *
 * Nothing here imports zod: the widget and console bundles include this module.
 */
export const MAX_BLOCKS = 12;

export const BLOCK_TYPES = [
  "heading",
  "text",
  "stats",
  "card",
  "table",
  "chart",
  "actions",
  "form",
] as const;
