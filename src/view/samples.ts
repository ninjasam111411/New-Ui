/**
 * Plain-data examples. Imported by the console page (which must stay free of
 * zod) and by `describe_blocks` on the server.
 */
import { MAX_BLOCKS } from "./constants";
import type { View } from "./spec";

/** The default view the console previews and the model is shown. */
export const SAMPLE_VIEW: View = {
  eyebrow: "Q4 planning",
  title: "Launch readiness",
  subtitle: "Payments v2 · reviewed 8 Dec",
  accent: "#d7ff3e",
  blocks: [
    {
      type: "stats",
      items: [
        { label: "Readiness", value: "86%", hint: "up 12 pts" },
        { label: "Open blockers", value: "3", hint: "2 assigned" },
        { label: "Days to launch", value: "11" },
      ],
    },
    {
      type: "text",
      text: "Two of the three blockers are waiting on the pricing copy. Everything else is green.",
    },
    {
      type: "chart",
      title: "Test pass rate",
      unit: "%",
      series: [
        { label: "Wk 1", value: 41 },
        { label: "Wk 2", value: 58 },
        { label: "Wk 3", value: 72 },
        { label: "Wk 4", value: 86 },
      ],
    },
    {
      type: "table",
      title: "Blockers",
      columns: ["Item", "Owner", "Status"],
      rows: [
        ["Pricing copy", "Mira", "In review"],
        ["Refund edge case", "Dev", "Open"],
        ["Tax table", "Sam", "Open"],
      ],
    },
    {
      type: "actions",
      items: [
        {
          id: "unblock",
          label: "Draft the pricing copy",
          style: "primary",
          prompt: "Draft the pricing copy that is blocking launch.",
        },
        { id: "details", label: "Show the full plan", style: "ghost" },
      ],
    },
  ],
  footnote: "Canvas draws this from one tool call.",
};

export const REPORT_VIEW: View = {
  eyebrow: "Last 14 days",
  title: "Support queue",
  subtitle: "All channels",
  accent: "#8fd6ff",
  blocks: [
    {
      type: "stats",
      items: [
        { label: "Open", value: "48", hint: "−18%" },
        { label: "First reply", value: "21m", hint: "target 30m" },
        { label: "CSAT", value: "4.6", hint: "/ 5" },
      ],
    },
    {
      type: "chart",
      title: "Tickets opened",
      series: [
        { label: "Mon", value: 18 },
        { label: "Tue", value: 26 },
        { label: "Wed", value: 21 },
        { label: "Thu", value: 31 },
        { label: "Fri", value: 24 },
        { label: "Sat", value: 9 },
        { label: "Sun", value: 7 },
      ],
    },
    {
      type: "table",
      columns: ["Queue", "Open", "Owner"],
      rows: [
        ["Billing", "19", "Rae"],
        ["Onboarding", "16", "Ivo"],
        ["Bug reports", "13", "Unassigned"],
      ],
    },
    {
      type: "card",
      title: "What changed",
      badge: "note",
      points: ["Billing replies are 9m faster since the macro refresh."],
    },
  ],
};

export const FORM_VIEW: View = {
  eyebrow: "Intake",
  title: "Start a project",
  subtitle: "Three fields, then the model takes over.",
  accent: "#ffb38a",
  blocks: [
    {
      type: "form",
      id: "intake",
      title: "Project brief",
      description: "Answer here; your reply is handed back to the model as a message.",
      submitLabel: "Send brief",
      fields: [
        { name: "goal", label: "Goal", placeholder: "Ship a pricing page by Friday", required: true },
        { name: "budget", label: "Budget", type: "number", placeholder: "5000" },
        {
          name: "timeline",
          label: "Timeline",
          type: "select",
          options: ["This week", "This month", "This quarter"],
        },
        { name: "notes", label: "Context", type: "textarea", placeholder: "Anything else worth knowing" },
      ],
    },
    {
      type: "actions",
      items: [
        { id: "skip", label: "Decide for me", style: "ghost", prompt: "Pick sensible answers and fill the brief for me." },
      ],
    },
  ],
};

export const CHAT_OPENING: Array<{ role: "user" | "model"; text: string }> = [
  { role: "user", text: "What can you do in here?" },
  {
    role: "model",
    text: "Talk to me. I answer in this thread, and I can draw stats, tables, charts, forms and buttons under it.",
  },
];

export const CHAT_VIEW: View = {
  eyebrow: "Canvas",
  title: "Chat",
  subtitle: "A conversation the model draws.",
  accent: "#d7ff3e",
  blocks: [{ type: "chat", messages: CHAT_OPENING }],
};

export const PRESETS = {
  chat: { label: "Chat", view: CHAT_VIEW },
  launch: { label: "Launch", view: SAMPLE_VIEW },
  report: { label: "Report", view: REPORT_VIEW },
  form: { label: "Form", view: FORM_VIEW },
} as const;

export type PresetKey = keyof typeof PRESETS;

/** Compact description of the vocabulary, returned by the `describe_blocks` tool. */
export const BLOCK_CHEATSHEET = `Canvas view spec

render_ui({ view }) draws a card inside the chat.

Top level
  eyebrow?   small uppercase label
  title?     card title
  subtitle?  one supporting line
  accent?    6-digit hex, e.g. "#d7ff3e"
  mode?      "light" | "dark" (omit to follow the host)
  footnote?  small trailing line
  blocks     1..${MAX_BLOCKS} blocks, top to bottom

Blocks (each is { type, ... })
  chat     { title?, messages: [{ role: "user" | "model", text }] }  the conversation, oldest first
  heading  { text, eyebrow? }
  text     { text }                            one short paragraph
  stats    { items: [{ label, value, hint? }] }  1-4 tiles, values preformatted
  card     { title?, body?, badge?, points? }    points is up to 6 short strings
  table    { title?, columns: string[], rows: string[][] }  max 5 columns, 20 rows
  chart    { title?, unit?, series: [{ label, value: number }] }  max 12 bars
  actions  { title?, items: [{ id, label, style?, prompt? }] }  1-4 buttons
  form     { id, title?, description?, submitLabel?, fields: [{ name, label, type?, placeholder?, options?, required?, value? }] }

Behaviour
  - This is a chat. The user types in the card's bar; the card holds the conversation.
  - Reply to a card message with render_ui: put a chat block first, copy the recent turns into it
    (their message with role "user", then yours with role "model"), then add any other blocks.
    Keep the last 24 messages or so; the card scrolls a long thread.
  - A view with one chat block is a complete reply for short answers.

Chat example
  { "eyebrow": "Canvas", "title": "Chat", "blocks": [
    { "type": "chat", "messages": [
      { "role": "user", "text": "What changed this week?" },
      { "role": "model", "text": "Three things. The first is the pricing copy." }
    ] }] }
  - actions[].prompt sends that text to you as the next user message.
  - actions[] without prompt calls canvas_event and shows the server reply.
  - A submitted form is sent back to you as a user message with the values.
  - Put the single most useful number in a stats block first. Keep it scannable.
  - No markdown inside strings; the renderer is plain text.`;
