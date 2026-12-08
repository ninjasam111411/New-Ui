# Canvas

An MCP server that gives AI clients an interactive UI instead of a wall of text. Connect it to
Claude, ChatGPT, VS Code or anything that speaks MCP: the model calls `render_ui`, the host paints
the view inside the conversation, and the buttons and forms talk back to the model. Hosts that
implement MCP Apps render it inline; text-only clients get the summary.

- **One endpoint** — `POST /mcp`, Streamable HTTP, stateless, JSON responses.
- **One resource** — `ui://canvas/view.html`, ~23 kB of self-contained HTML, no external requests, no
  CSP allowlist.
- **Three tools** — `render_ui`, `describe_blocks`, and `canvas_event` (hidden from the model, called
  by the UI).
- **Zero configuration** — no keys, no database, no accounts.

## Quick start

Node 20 or newer. From the folder you unpacked:

```bash
npm run setup
npm run dev
```

Open <http://localhost:3000> for the console, live preview and connect instructions.
Full walkthrough in [SETUP.md](SETUP.md).

## Connect

```bash
claude mcp add --transport http canvas http://localhost:3000/mcp
```

For Claude web, Claude desktop and ChatGPT, deploy first — those clients fetch the server over the
public internet — then add a custom connector with the deployed `/mcp` URL and **No sign-in**.
VS Code picks up `.vscode/mcp.json`.

## The view spec

A view is a title, an optional accent colour and up to twelve blocks:

```json
{
  "eyebrow": "Q4 planning",
  "title": "Launch readiness",
  "accent": "#d7ff3e",
  "blocks": [
    { "type": "stats", "items": [{ "label": "Readiness", "value": "86%", "hint": "up 12 pts" }] },
    { "type": "chart", "title": "Test pass rate", "unit": "%",
      "series": [{ "label": "Wk 1", "value": 41 }, { "label": "Wk 4", "value": 86 }] },
    { "type": "actions", "items": [
      { "id": "unblock", "label": "Draft the pricing copy", "prompt": "Draft the pricing copy." }
    ] }
  ]
}
```

Blocks: `heading`, `text`, `stats`, `card`, `table`, `chart`, `actions`, `form`.
`describe_blocks` hands the model the same cheatsheet at runtime.

## Scripts

| Command | Does |
| --- | --- |
| `npm run setup` | Install and build, then print next steps |
| `npm run dev` | Build and serve on `0.0.0.0:3000` |
| `npm run build` | Bundle widget, Worker and console; typecheck |
| `npm run typecheck` | Generate the widget module, then `tsc --noEmit` |
| `npm run deploy` | Build, then `wrangler deploy` to your Cloudflare account |

## Deploy

```bash
npx wrangler login
npm run deploy
```

`deploy.json` is the Freebuff Sites manifest for the same build.

## Built on

- [MCP Apps](https://github.com/modelcontextprotocol/ext-apps) (SEP-1865) — the `ui://` resource and
  the postMessage bridge.
- [`@modelcontextprotocol/sdk`](https://github.com/modelcontextprotocol/typescript-sdk) 1.32 and
  [`@modelcontextprotocol/ext-apps`](https://github.com/modelcontextprotocol/ext-apps) 1.7.
- Hono on Cloudflare Workers.

## Security

The endpoint is open by default so you can connect in one step. Before sharing the URL, add the
bearer-token gate in [SETUP.md § 7](SETUP.md#7-security).
