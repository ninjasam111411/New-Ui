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

Runs on macOS, Linux and Windows. Needs Node 20 or newer.

**Terminal (recommended).** In the folder you unpacked (type `cd`, a space, then drag the
folder into Terminal):

```bash
bash setup.sh
```

It installs, builds, starts the server and prints the URL. No execute permission, no sudo, and
it finds Node from Homebrew, nvm, Volta, asdf or fnm. If double-clicking did nothing for you,
this is the fix.

Still zipped? Use the file you actually downloaded:

```bash
# canvas-mcp.zip
cd ~/Downloads && unzip -o canvas-mcp.zip -d canvas-mcp && cd canvas-mcp && bash setup.sh

# New-Ui-main.zip, from GitHub → Code → Download ZIP
cd ~/Downloads && unzip -o New-Ui-main.zip && cd New-Ui-main && bash setup.sh
```

The folder you want contains `setup.sh` and `setup.mjs`. An older zip without `setup.sh`? Run
`node setup.mjs` inside it, or download the current zip.

**macOS says “setup-macos.command” Not Opened — Apple could not verify it?** That is Gatekeeper
vetting double-clicks only; Terminal runs the same script without asking. Open Terminal, type
`bash` and a space, drag `setup.sh` from the folder into the window (or type `cd`, a space, then
drag the folder in and run `bash setup.sh`). If macOS asks whether Terminal may access Downloads,
Desktop or Documents, choose **Allow**.

`bash setup.sh` also clears the download flag from both scripts, so the next double-click works.
**Move to Trash** only removes the launcher; the folder keeps working. [SETUP.md](SETUP.md) has
the `xattr` and Privacy & Security routes.

**One command, nothing to unpack:** Terminal can fetch the current copy and run setup in one go.
That download carries no quarantine flag, and `~/canvas` avoids the Downloads permission prompt.

```bash
mkdir -p ~/canvas && curl -fsSL https://codeload.github.com/ninjasam111411/New-Ui/zip/refs/heads/main -o ~/canvas/canvas.zip && unzip -q -o ~/canvas/canvas.zip -d ~/canvas && bash ~/canvas/New-Ui-main/setup.sh
```

Or double-click the file for your computer (macOS 15+ needs its download flag cleared first —
`bash setup.sh` above does that):

| Your computer | Double-click | Or type |
| --- | --- | --- |
| macOS | `setup-macos.command` | `bash setup.sh` |
| Windows | `setup-windows.cmd` | `node setup.mjs` |
| Any terminal | — | `node setup.mjs` |

One file does the work — `setup.mjs` — with two install paths inside it: macOS/Linux runs
`npm`, Windows runs `npm.cmd` through `cmd.exe`. `node setup.mjs` asks which one to use when it
has a terminal; `setup.sh` pins macOS/Linux and `setup-windows.cmd` pins Windows. Both end with
the server running on <http://localhost:3000> unless you move the port with `--port` or pass
`--no-dev`.

Flags: `--macos` / `--windows` force a path, `--port 3001` moves the port, `--skip-install`
reuses `node_modules`, `--no-dev` installs and builds without starting. Full walkthrough in [SETUP.md](SETUP.md).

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
| `npm run setup` | Same as `node setup.mjs`: install, build, start |
| `npm run dev` | Build, then serve on port 3000 (`0.0.0.0` on macOS/Linux, localhost on Windows) |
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
