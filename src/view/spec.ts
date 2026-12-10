/**
 * The view spec — the shape of the UI the model draws.
 *
 * This is the single source of truth: it becomes the JSON Schema advertised in
 * `tools/list`, the TypeScript types the renderer consumes, and the example
 * shipped to the console page.
 */
import { z } from "zod";
import { MAX_BLOCKS } from "./constants";

const hex = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Use a 6-digit hex colour like #d7ff3e")
  .describe("Six-digit hex accent colour, for example #d7ff3e.");

const Stat = z.object({
  label: z.string().min(1).max(40).describe("Short label under the number."),
  value: z.string().min(1).max(24).describe("The number itself, already formatted."),
  hint: z.string().max(60).optional().describe("Optional comparison or caption."),
});

const Heading = z.object({
  type: z.literal("heading"),
  text: z.string().min(1).max(120),
  eyebrow: z.string().max(60).optional().describe("Small uppercase label above the heading."),
});

const Text = z.object({
  type: z.literal("text"),
  text: z.string().min(1).max(1200).describe("One short paragraph. Line breaks are kept."),
});

const Stats = z.object({
  type: z.literal("stats"),
  items: z.array(Stat).min(1).max(4),
});

const Card = z.object({
  type: z.literal("card"),
  title: z.string().max(80).optional(),
  body: z.string().max(600).optional(),
  badge: z.string().max(24).optional(),
  points: z.array(z.string().max(160)).max(6).optional(),
});

const Table = z.object({
  type: z.literal("table"),
  title: z.string().max(80).optional(),
  columns: z.array(z.string().max(40)).min(1).max(5),
  rows: z
    .array(z.array(z.string().max(160)).min(1).max(5))
    .min(1)
    .max(20)
    .describe("Each row needs one cell per column, in order."),
});

const Chart = z.object({
  type: z.literal("chart"),
  title: z.string().max(80).optional(),
  unit: z.string().max(12).optional().describe("Suffix for values, for example % or ms."),
  series: z
    .array(z.object({ label: z.string().min(1).max(24), value: z.number() }))
    .min(1)
    .max(12),
});

const Action = z.object({
  id: z.string().min(1).max(40).describe("Stable id, echoed back when clicked."),
  label: z.string().min(1).max(40),
  style: z.enum(["primary", "ghost"]).optional(),
  prompt: z
    .string()
    .max(400)
    .optional()
    .describe("If set, clicking sends this as the next user message to the model instead of only calling the server."),
});

const Actions = z.object({
  type: z.literal("actions"),
  title: z.string().max(80).optional(),
  items: z.array(Action).min(1).max(4),
});

const Field = z.object({
  name: z.string().min(1).max(40).describe("Key used in the submitted values."),
  label: z.string().min(1).max(60),
  type: z.enum(["text", "number", "textarea", "select"]).optional(),
  placeholder: z.string().max(80).optional(),
  options: z.array(z.string().max(40)).max(8).optional().describe("Required when type is select."),
  required: z.boolean().optional(),
  value: z.string().max(120).optional().describe("Prefilled value."),
});

const ChatMessage = z.object({
  role: z
    .enum(["user", "model", "assistant"])
    .describe("Who said it: 'user' for the person, 'model' for you. 'assistant' also works."),
  text: z.string().min(1).max(1200).describe("What was said. Line breaks are kept."),
});

const Chat = z.object({
  type: z.literal("chat"),
  title: z.string().max(80).optional(),
  messages: z
    .array(ChatMessage)
    .min(1)
    .max(30)
    .describe("The conversation, oldest first. Repeat the earlier turns so the card shows the thread."),
});

const Form = z.object({
  type: z.literal("form"),
  id: z.string().min(1).max(40),
  title: z.string().max(80).optional(),
  description: z.string().max(240).optional(),
  submitLabel: z.string().max(40).optional(),
  fields: z.array(Field).min(1).max(6),
});

export const BlockSchema = z.discriminatedUnion("type", [
  Chat,
  Heading,
  Text,
  Stats,
  Card,
  Table,
  Chart,
  Actions,
  Form,
]);

export const ViewSchema = z.object({
  title: z.string().max(80).optional().describe("Card title rendered inside the UI."),
  subtitle: z.string().max(160).optional(),
  eyebrow: z.string().max(40).optional().describe("Small uppercase label above the title."),
  accent: hex.optional(),
  mode: z
    .enum(["light", "dark"])
    .optional()
    .describe("Force a colour mode. Omit to follow the host application."),
  blocks: z
    .array(BlockSchema)
    .min(1)
    .max(MAX_BLOCKS)
    .describe(`The UI itself, top to bottom. At most ${MAX_BLOCKS} blocks.`),
  footnote: z.string().max(160).optional(),
});

export type View = z.infer<typeof ViewSchema>;
export type Block = z.infer<typeof BlockSchema>;
export type BlockType = Block["type"];
export type ActionItem = z.infer<typeof Action>;
export type FormField = z.infer<typeof Field>;

