# Canvas

An MCP server that gives the conversation a surface. The card is a chat: you type in it, the model
answers in it, and it draws the stats, tables, forms and buttons under the words. Connect it to
Claude, ChatGPT, VS Code or anything that speaks MCP. The model calls `render_ui` with a chat
transcript plus whatever blocks fit the answer. Hosts that implement MCP Apps render it inline;
text-only clients get the summary.

- **One endpoint** — `POST /mcp`, Streamable HTTP, stateless, JSON responses.
- **One resource** — `ui://canvas/view.html`, ~23 kB of self-contained HTML, no external requests, no
  CSP allowlist.
- **Three tools** — `render_ui`, `describe_blocks`, and `canvas_event` (hidden from the model, called
  by the UI).
- **Zero configuration** — no keys, no database, no accounts.

## Quick start

Runs on macOS, Linux and Windows. Needs Node 20 or newer.

**One command (macOS and Linux).** No clicking, no manual unzip, no approval — Terminal fetches
the current copy, then `setup.sh` installs, builds and starts the server. macOS's "Not Opened"
dialog does not appear: Terminal's own downloads carry no quarantine flag, and `~/canvas` is
outside the folders macOS guards.

```bash
mkdir -p ~/canvas && curl -fsSL https://codeload.github.com/ninjasam111411/New-Ui/zip/refs/heads/main -o ~/canvas/canvas.zip && unzip -q -o ~/canvas/canvas.zip -d ~/canvas && bash ~/canvas/New-Ui-main/setup.sh
```

It installs to `~/canvas/New-Ui-main`. That is the last download: from then on Canvas updates
itself (see [Updates](#updates)). Flags go at the end (`... setup.sh --port 3001`), and
`rm -rf ~/canvas` removes the install.

**Already unzipped, or prefer your own folder?** In that folder (type `cd`, a space, then drag the
folder into Terminal):

```bash
bash setup.sh
```

It finds Node from Homebrew, nvm, Volta, asdf or fnm, and needs no execute permission and no sudo.
The folder's first file, `1-READ-ME-FIRST.txt`, says the same thing on one page.

**macOS says "setup-macos.command" Not Opened?** Right file, wrong door: macOS refuses an unsigned
script that arrived in a browser download, before any of Canvas runs. Run `bash setup.sh` in that
folder instead. Terminal never shows that dialog, and the run clears the flag, so the double-click
works afterwards — the one exception is a read-only folder, which keeps using `bash setup.sh`.
[SETUP.md](SETUP.md#macos-notes) has the click-only route and the zip commands.

**Windows:** double-click `setup-windows.cmd`, or run `node setup.mjs` in the folder.

Install and serve are one file, `setup.mjs`, with `npm` on macOS/Linux and `npm.cmd` on Windows;
`setup.sh` and `setup-windows.cmd` only pin the path. The server starts on
<http://localhost:3000> unless you pass `--port` or `--no-dev`. Flags: `--macos` / `--windows`,
`--port 3001`, `--skip-install`, `--no-dev`, plus the [update flags](#updates); full walkthrough in
[SETUP.md](SETUP.md).

## Updates

Canvas asks GitHub for the current version every time it starts and prints what it found, so the
zip is a one-time download:

```
◍  Canvas — an MCP App server

   system software   v1.1.0
   update check      ✓ up to date
```

When a newer release exists it adds one line and one question, one keypress each:

```
   update check      1.1.1 available

   Update to 1.1.1 now?  [y] yes  [n] not now  [a] always
```

- **y** updates now, then starts the server.
- **n** starts the server on the version you have; the question returns next time.
- **a** updates now and on every start after it, without asking again.

While the server runs it also checks the branch every 5 minutes and compares the newest commit,
so a fix that keeps the same version number still arrives. A change updates the files in place,
rebuilds and restarts the server by itself — no zip, no second install. A git checkout is left
alone (`git pull` there), and `node setup.mjs --auto-update off` stops the automatic install — the
startup check still reports a new version and asks.

An update happens inside the folder you already installed: it replaces the files a release ships,
keeps `node_modules` and files you added, copies any shipped file you edited into
`.canvas-backups/` before replacing it, reinstalls only when the dependencies changed, and
rebuilds. The console, the endpoint and the port stay the same.

| Command | Does |
| --- | --- |
| `node setup.mjs --check` | print the version and whether a newer one exists |
| `node setup.mjs --update` | update and rebuild, then stop (start it as usual) |
| `node setup.mjs --auto-update on` / `off` | update on every start and every 5 minutes, or ask first |
| `node setup.mjs --version` | print just the version |
| `node setup.mjs --no-update-check` | skip the check for this run |

**Terminal says `zsh: command not found: node`?** Run `bash setup.sh` instead. It looks in Homebrew,
nvm, Volta, asdf, fnm and mise first. If none has Node 20, it downloads Node 22 LTS into
`.canvas-node` (about 50 MB, once): no admin password, nothing installed system-wide, and the next
run reuses that copy. A folder installed before this change stops with **Node.js was not found** —
run the one-line install above to refresh it.

The chat panel shows the running version in its footer. Updates still install in Terminal: a
browser cannot rebuild the server.

If a new version does not install or build, Canvas puts the previous one back, keeps starting on
it, and skips that release until a newer one is out. Stop a running server with Ctrl+C before
`node setup.mjs --update`: it replaces files the server is reading. The question at startup comes
before the server starts, so answering it there is safe.

## Connect

To see the card, connect a host that renders MCP Apps:

- **Claude web and Claude desktop** fetch the server from the public internet, so `localhost` fails
  there. [Deploy](#deploy) first, then add a custom connector with the deployed `/mcp` URL and
  **No sign-in**.
- **VS Code** picks up `.vscode/mcp.json` and uses localhost directly; a current build renders the
  card, older ones show the summary.
- **ChatGPT** takes the deployed server as a custom app (Settings → Apps & Connectors, developer
  mode); custom apps depend on your plan.

The page at `/` is the same flow in one panel. It gives the connector steps, shows whether `/mcp`
answers, then opens a preview of the card. The live chat runs in Claude: a web page cannot sign in
to your Claude account, and the card in Claude is the same UI. The **Open Claude** link in the
panel goes there.

**Claude Code** connects to localhost but is text only: it calls the tools and prints the summary,
not the card.

```bash
claude mcp add --transport http canvas http://localhost:3000/mcp
```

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

Blocks: `chat`, `heading`, `text`, `stats`, `card`, `table`, `chart`, `actions`, `form`.
`describe_blocks` hands the model the same cheatsheet at runtime.

A card is a conversation. The chat bar under it sends a user message, and the model answers with
the next `render_ui` call: a `chat` block that repeats the thread, then any blocks the answer
needs. The widget shows the new turn as you type it, and removes it once the model's view echoes
it, so the thread appears once. In Claude the text lands in the message box with a consent banner:
the user presses Send to allow it. Hosts that accept `ui/message` directly skip that press.

## Scripts

| Command | Does |
| --- | --- |
| `npm run setup` | Same as `node setup.mjs`: install, build, start |
| `npm run update` | Update to the newest version, then rebuild |
| `npm run check-update` | Print the version and whether a newer one exists |
| `npm run dev` | Build, then serve on port 3000 (`0.0.0.0` on macOS/Linux, localhost on Windows) |
| `npm run build` | Bundle widget, Worker and console; typecheck |
| `npm run typecheck` | Generate the widget module, then `tsc --noEmit` |
| `npm run deploy` | Build, then `wrangler deploy` to your Cloudflare account |

## Deploy

```bash
npx wrangler login
npm run deploy
```

`deploy.json` is the Freebuff Sites manifest for the same build. A deploy is a copy made at that
moment: after an update, run `npm run deploy` again to publish the new version.

## Built on

- [MCP Apps](https://github.com/modelcontextprotocol/ext-apps) (SEP-1865) — the `ui://` resource and
  the postMessage bridge.
- [`@modelcontextprotocol/sdk`](https://github.com/modelcontextprotocol/typescript-sdk) 1.32 and
  [`@modelcontextprotocol/ext-apps`](https://github.com/modelcontextprotocol/ext-apps) 1.7.
- Hono on Cloudflare Workers.

## Security

The endpoint is open by default so you can connect in one step. Before sharing the URL, add the
bearer-token gate in [SETUP.md § 7](SETUP.md#7-security).
