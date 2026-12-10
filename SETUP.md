# Set up Canvas

Canvas is an MCP server that gives the conversation a surface. The card is a chat: the model calls
`render_ui` with the transcript plus any blocks the answer needs, the host paints it in the
conversation, and buttons, forms and the chat bar send messages back to the model.

Everything below runs from the Canvas folder — the one you unpacked, or `~/canvas/New-Ui-main` if
you used the one-line install in [README's Quick start](README.md#quick-start).

---

## 1. Requirements

- **Node 20 or newer** — `node -v` to check.
- **npm** (ships with Node).
- Optional: a Cloudflare account if you want to deploy, and an AI client that supports MCP.

No API keys, no database, no accounts. Works on macOS, Linux and Windows.

---

## 2. Get it running (one file)

The fastest route needs no folder at all: [README's Quick start](README.md#quick-start) has one
line that fetches the current copy into `~/canvas` and runs it. If the folder is already on your
Mac, this is the path that always works: get into the folder first, type `cd` and a space, drag the
folder from Finder into the Terminal window, press Return. Then:

```bash
bash setup.sh
```

Still zipped? Use the name of the file you downloaded:

```bash
# canvas-mcp.zip, the download from this project
cd ~/Downloads && unzip -o canvas-mcp.zip -d canvas-mcp && cd canvas-mcp && bash setup.sh

# New-Ui-main.zip, from GitHub → Code → Download ZIP
cd ~/Downloads && unzip -o New-Ui-main.zip && cd New-Ui-main && bash setup.sh
```

The folder you want is the one that contains `setup.sh` and `setup.mjs`. If you downloaded an
older zip before `setup.sh` existed, run `node setup.mjs` in that folder or grab the current zip.

`bash setup.sh` needs no execute permission, no sudo and no tooling beyond Node, and it finds
Node from Homebrew, nvm, Volta, asdf or fnm. If double-clicking did nothing, this is the fix.

Double-clicking is optional. A freshly downloaded `.command` is refused until its download flag is
cleared: macOS 15 and later say **Not Opened**, earlier versions say the developer cannot be
verified. Either way `bash setup.sh` clears it (see [macOS notes](#macos-notes)).

| Your computer | Double-click |
| --- | --- |
| macOS | `setup-macos.command` |
| Windows | `setup-windows.cmd` |

All of them run the same `setup.mjs`. It installs, builds, then starts the server — one step, no
second command.

**Two install paths, one file.** `setup.mjs` holds both:

- **macOS / Linux** — runs `npm install`, builds, then starts the server with `node scripts/dev.mjs`.
- **Windows** — runs `npm.cmd install` through `cmd.exe` (Node 20.12+ refuses to spawn `.cmd`
  files directly), builds, then starts the same `scripts/dev.mjs` with `npm.cmd`.

`node setup.mjs` lists both paths and asks which to use when it has a terminal; press Enter for
the detected one. Without a terminal (CI, a scheduled run) it detects the platform. `setup.sh`
pins macOS/Linux and `setup-windows.cmd` pins Windows, so neither asks. Force one with
`node setup.mjs --windows` or `--macos`; add `--no-dev` to install and build without starting,
`--skip-install` to reuse an existing `node_modules`, or `--port 3001` to move the port.

First run takes 1–3 minutes (mostly `npm install`); after that, about 10 seconds.

Then open **http://localhost:3000**. You should see one chat panel. It asks you to connect Claude
and shows the MCP address with a live state. **Connect in Claude** opens the Add custom connector
dialog with the name and address filled in: **Customize → Connectors → Add → Custom → Web**.
Choose **No sign-in**, then turn the connector on in a chat and ask **“Open Canvas.”** The card
appears with its own chat bar.

The panel checks `initialize` and `tools/list` when it loads. **live · 3 tools** means the MCP
server answers. The UI is the `ui://canvas/view.html` resource. The chat under the button is a
preview; the live card is the same one inside Claude.

### Updating

Every start asks GitHub for the current version and prints it, so the zip is a one-time download:

```
◍  Canvas — an MCP App server

   system software   v1.1.0
   update check      ✓ up to date
```

With a newer release it adds one line and one question:

```
   update check      1.1.1 available

   Update to 1.1.1 now?  [y] yes  [n] not now  [a] always
```

`y` updates and starts the server, `n` starts what you have and asks again next time, and `a`
updates now and on every start afterwards. `a` writes `.canvas-config.json` in the Canvas folder;
`node setup.mjs --auto-update off` puts the question back.

| Command | Does |
| --- | --- |
| `node setup.mjs --check` | print the version and whether a newer one exists |
| `node setup.mjs --update` | update and rebuild, then stop |
| `node setup.mjs --auto-update on` / `off` | update on every start and every 5 minutes, or ask first |
| `node setup.mjs --version` | print just the version |
| `node setup.mjs --no-update-check` | skip the check for this run |

An update is the zip GitHub builds for a browser download, unpacked over the folder you installed
in. `node_modules`, `.canvas-config.json` and files you added stay; shipped files are replaced, and
any of those you edited is copied into `.canvas-backups/<version>-<time>/` first, so change the
look in a release and your version survives; `npm install` runs only when the dependencies changed.
Then the build runs and setup restarts itself, so the version that starts is the new one. Nothing
lands in Downloads, so there is no download flag and no Gatekeeper dialog.

While the server runs it keeps checking: every 5 minutes it asks for the newest commit on the
tracked branch, and a different one replaces the files, rebuilds and restarts the server in place.
That covers a fix that keeps the same version number. A git checkout is left alone (`git pull`
there), and `node setup.mjs --auto-update off` stops the automatic install — the startup check
still reports a new version and asks. In one run,
`CANVAS_WATCH=0` skips it and `CANVAS_WATCH_INTERVAL_MS` changes the wait between checks.

The chat panel shows the running version in its footer. That page can report a version but not
install one: a browser cannot rebuild the server, so the install stays in Terminal, where your
files are.

If the new version fails to install or build, Canvas restores the files it replaced, runs the
previous version again, and skips that release until a newer one is out. Stop a running server
with Ctrl+C before `node setup.mjs --update`,
because it replaces files the server is reading. The question at startup comes before the server
starts, so answering it there is safe.

### Windows notes

- Install Node 20 first: `winget install OpenJS.NodeJS.LTS`, or https://nodejs.org. The
  `.canvas-node` download is macOS and Linux only.
- `setup-windows.cmd` and `setup.mjs --windows` are the paths that use `cmd.exe`; plain
  `node setup.mjs` on Windows does the same automatically. `--macos` on Windows is refused with a
  message rather than failing later.
- `npm run dev` binds to **localhost only** on Windows, so the firewall does not prompt. Run
  `node node_modules\wrangler\bin\wrangler.js dev --ip 0.0.0.0 --port 3000` if another device
  must reach it.
- If install fails with `EPERM`, close editors, terminals and antivirus scans that hold the
  folder, then run it again.

### macOS notes

The dialog **“setup-macos.command” Not Opened — Apple could not verify … is free of
malware** is not a code error and not the wrong file. It is Gatekeeper refusing an unsigned script
that arrived in a browser download, before a single line of Canvas runs. Click **Done**: **Move to
Trash** only deletes the launcher, which is the entry point, not the installer. Three ways past it,
easiest first:

1. Start it from Terminal. Terminal is not a downloaded file, so what it runs is not assessed and
   this dialog never appears. Type `bash` and a space, drag `setup.sh` from the folder into the
   Terminal window, press Return. (Or type `cd`, a space, drag the folder in, press Return, then
   `bash setup.sh`.) If macOS asks whether Terminal may access Downloads, Desktop or Documents,
   choose **Allow**; denying it gives `Operation not permitted`.

2. Clear the download flag, then double-click as usual. This finds the launcher wherever you
   unzipped it, including a second copy of the folder:

   ```bash
   cd ~/Downloads
   f=$(find . -maxdepth 4 -name setup-macos.command -print -quit)
   [ -n "$f" ] && xattr -d com.apple.quarantine "$f" && echo "cleared — double-click it now"
   ```

   Change `~/Downloads` if the folder is somewhere else. It answers `cleared` when it worked and
   `No such xattr` when the launcher was already clear, in both cases double-click it. Nothing at
   all means `find` never saw the folder, so check the path.

3. Click-only, macOS 15 and later: after the dialog has appeared, open **System Settings → Privacy
   & Security**, scroll to **Security**, click **Open Anyway**, then confirm with Touch ID or your
   password. That button lives for about an hour after the blocked attempt, so open Settings right
   away; if it is gone, open the launcher again to make a fresh one. Control-click → **Open**
   stopped bypassing this in macOS 15 (Apple removed it in Sequoia; Sonoma and earlier still have
   it). Some Macs do not list a script in that pane at all, so fall back to option 1 or 2 there.

Apple drops the dialog only for software signed and notarized with a paid Apple Developer account,
which this project does not have, and the flag belongs to each download — so it is one step per
copy, not one per Mac. `bash setup.sh` clears the flag from both `setup.sh` and
`setup-macos.command` itself, so after one Terminal run the double-click opens normally. No
execute permission is needed either, and `node setup.mjs` does the same thing. A zip from before
this change has no `setup.sh` (older zips still carry `setup-macos.command`): run `node setup.mjs`
in that folder, or download the current zip.

**One command can do all of it.** The line in [README's Quick start](README.md#quick-start) fetches
the current `main` into `~/canvas/New-Ui-main` and runs `setup.sh`, which runs `setup.mjs`. That
copy never gets the download flag, and `~/canvas` is outside the folders macOS guards, so there is
no approval, no manual unzip and no drag. Stop a running server with Ctrl+C before re-running
the line to update; flags go at its end (`... setup.sh --port 3001`), and `rm -rf ~/canvas` removes
it.

### The three URLs

| URL | What it is |
| --- | --- |
| `/` | Chat panel: connect Claude, then preview the card |
| `/mcp` | The MCP endpoint. `POST` only (streamable HTTP, stateless) |
| `/health` | JSON liveness check |

`GET /mcp` returns **405** on purpose: there is no session and no server-sent stream to subscribe to.

---

## 3. Connect an AI client

### Claude Code (works with localhost, text only)

```bash
claude mcp add --transport http canvas http://localhost:3000/mcp
claude
```

Inside the session, `/mcp` lists the server. Ask:

> Use render_ui to show a four-block status card for a launch that is 86% ready.

Claude Code calls the tool and prints the text summary. It does not render the iframe.

### Claude web and Claude desktop (renders the UI)

Claude fetches your server from Anthropic's network, so the URL has to be public HTTPS.
`localhost` will not work here — deploy first (section 4), then:

1. Open **Customize → Connectors** (older builds: **Settings → Connectors**), then **Add → Custom → Web**.
2. Name: `Canvas`. URL: `https://<your-deployment>/mcp`.
3. Authentication: **No sign-in**.
4. In a chat, enable the connector and ask for a dashboard.

Claude reads `_meta.ui.resourceUri` from the tool, fetches the resource and renders it inline.

### VS Code / Copilot

This repo ships `.vscode/mcp.json` pointing at localhost. Open the folder, then run
**MCP: List Servers** from the Command Palette and start `canvas`. Copilot chat can then call the
tools; VS Code builds with MCP Apps support render the widget inline, older ones show the summary.

### ChatGPT

Settings → **Apps & Connectors** → developer mode → create an app with the endpoint URL. ChatGPT
accepts MCP servers as custom apps. Where the build renders MCP Apps, the same widget is reused
as-is; where it does not, the tools still work and return the text summary. Custom apps depend on
your plan.

### MCP Inspector (raw protocol, no AI)

```bash
npx @modelcontextprotocol/inspector
```

Choose transport **Streamable HTTP**, URL `http://localhost:3000/mcp`, connect, then run
`tools/list` and `resources/read`.

### Plain curl

```bash
curl -sS http://localhost:3000/mcp \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

The `Accept` header is required by the Streamable HTTP transport. Without it the endpoint
answers **406**, which is the spec working as intended, not a broken server.

---

## 4. Deploy (needed for Claude web and ChatGPT)

The Worker is already configured with static assets.

### Cloudflare, with your own account

```bash
npx wrangler login     # once
npm run deploy         # build, then wrangler deploy
```

Wrangler prints the public URL, for example `https://canvas-mcp.<your-subdomain>.workers.dev`.
Your MCP endpoint is that URL plus `/mcp`. Put it in the connector dialog.

A deploy publishes the build as it is at that moment. The installed copy updates itself; the
Worker does not. After an update, run `npm run deploy` again to publish the new version.

### Freebuff Sites

The repo includes `deploy.json`, the Sites manifest. From Freebuff, ask the agent to deploy this
project to a preview environment and it will use `dist/worker.js` plus the `public/` folder.

After deploying, open `https://<deployment>/health` to confirm it is live, then add the connector.

---

## 5. What is in the box

```
src/
  index.ts              Worker: /mcp, /health, static fallback
  mcp/server.ts         MCP server: three tools + the ui:// resource
  view/spec.ts          Zod schema — the contract the model fills
  view/constants.ts     Block limit and block names, importable without zod
  view/summarize.ts     One-line text fallback for hosts without UI support
  view/samples.ts       Example views + the describe_blocks cheat sheet
  view/render.ts        Framework-free renderer (shared by widget and console)
  view/canvas.css       The design of the UI itself
  widget/template.html  The iframe shell (styles and script get inlined)
  widget/main.ts        View behaviour: handlers, actions, forms, status line
  widget/bridge.ts      View-side MCP Apps bridge: the messages the UI needs
  console/main.ts       Console page behaviour
  console/console.css   Console page styles
scripts/build.mjs       Bundles the widget into the Worker and the console into public/
public/                 Static assets served at /
1-READ-ME-FIRST.txt     One page on what to run, for macOS and Windows
setup.mjs               The setup script: both install paths, build, start
setup.sh                Terminal launcher: finds Node, then runs setup.mjs
setup-macos.command     macOS double-click wrapper for setup.sh
setup-windows.cmd       Windows double-click wrapper for setup.mjs
scripts/dev.mjs         Dev launcher: platform bind address and port
scripts/stop-child.mjs  One shutdown path: kills the whole process tree on Windows
scripts/update.mjs      Version check, download and the in-place update
.canvas-config.json     Your update preference (created when you choose one)
.canvas-backups/        Copies of files an update replaced (created when needed)
```

`npm run build` does five things: bundles the widget, inlines it into its HTML shell, emits
`src/generated/widget-html.ts`, bundles the console into `public/`, and bundles the Worker to
`dist/worker.js`.

---

## 6. Make it yours

**Change the look.** Edit `src/view/canvas.css`. The `.cv` block holds every colour token. Rebuild
to see it in the console and in the widget.

**Change the vocabulary.** Add a block in five files:

1. `src/view/spec.ts` — the zod object, then add it to `BlockSchema`.
2. `src/view/constants.ts` — add its name to `BLOCK_TYPES`; the typecheck reports it if you forget.
3. `src/view/render.ts` — one `case` in `renderBlock`; a missing case fails the typecheck.
4. `src/view/canvas.css` — its styles.
5. `src/view/samples.ts` — a line in `BLOCK_CHEATSHEET` so the model knows it exists.

**Change what the model is told.** The tool descriptions and the server `instructions` live in
`src/mcp/server.ts`. That copy is the single biggest lever on how well the UI gets used.

**Give clicks a real effect.** `canvas_event` in `src/mcp/server.ts` currently echoes. Replace the
body with your write: a D1 insert, a fetch to your API, a job trigger. The widget already calls it
for actions without a `prompt`.

**Persist views.** Today state lives in the tool result, so the server keeps nothing. If you want a
dashboard that survives the conversation, add D1 to `wrangler.jsonc`, read and write a row keyed by
a session id, and have `render_ui` merge into it.

---

## 7. Security

The endpoint ships without authentication so you can connect a client in one step. Anyone with the
URL can call the tools. Before sharing it widely, put a token in front:

```ts
// src/index.ts, before app.post("/mcp", ...)
app.use("/mcp", async (c, next) => {
  if (c.req.method === "OPTIONS") return next();
  const expected = `Bearer ${c.env.CANVAS_TOKEN}`;
  if (c.req.header("authorization") !== expected) return c.json({ error: "unauthorized" }, 401);
  return next();
});
```

Add `CANVAS_TOKEN` to `Env`, then `npx wrangler secret put CANVAS_TOKEN`. In Claude, keep the
connector at **No sign-in** and add an `Authorization: Bearer <token>` request header.

---

## 8. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Console says **offline** | Worker not running | `npm run dev` and keep it open |
| `GET /mcp` → 405 | Expected: stateless endpoint, no stream | Use `POST` with a JSON-RPC body |
| Claude connector fails to connect | `localhost` is not reachable from Claude | Deploy, then use the public HTTPS URL |
| Claude connects but shows only text | Host build without MCP Apps support | Try Claude web/desktop, VS Code or ChatGPT |
| Widget renders "no host" | The HTML was opened directly in a browser | It only works inside an MCP App host |
| Widget is blank in Claude | Tool result had no `view` | Ask again; check `tools/call` output with curl |
| `npm run dev` port busy | Something else owns 3000 | `node setup.mjs --port 3001`, or stop the other process |
| `zsh: command not found: node` | Node is not on this Terminal's PATH, or not installed | `bash setup.sh`: it finds Node, or downloads a private copy into `.canvas-node` with no admin password. A folder installed before this change stops with **Node.js was not found**: run the one-line install in [README's Quick start](README.md#quick-start) |
| Update check prints **could not reach GitHub** | No network, a proxy, or GitHub is down | Canvas starts normally; `node setup.mjs --update` once you are back online |
| **Update failed** | The download host had not caught up with the push | Nothing was changed; run `node setup.mjs --update` again in a minute |
| Windows: `spawn npm ENOENT` | `npm.cmd` run without a shell | Use `setup-windows.cmd` or `node setup.mjs --windows` |
| macOS: **“setup-macos.command” Not Opened — Apple could not verify …** | Gatekeeper refusing an unsigned script from a download — the file is the right one | `bash setup.sh` in that folder (Terminal is never vetted this way), or clear the flag and double-click, or **Open Anyway** ([macOS notes](#macos-notes)) |
| macOS: `Operation not permitted` in Terminal | Terminal is not allowed to read that folder | System Settings → Privacy & Security → Files and Folders → Terminal → enable Downloads, Desktop or Documents, then retry |
| macOS: double-click does nothing, or a flash and close | No execute permission, or Node missing from Finder's PATH | `bash setup.sh` in Terminal; it prints the real error and stays open |
| Build fails on `tsc` | Stale generated file | `npm run build` again; it regenerates `src/generated/` |

Turn on Worker logs while debugging:

```bash
npx wrangler tail
```

---

## 9. Protocol notes

- Transport: **Streamable HTTP**, stateless, `enableJsonResponse` so responses are plain JSON.
- UI resource: `ui://canvas/view.html`, MIME `text/html;profile=mcp-app`, ~23 kB of self-contained
  HTML with no external requests, so the sandbox needs no CSP allowlist. The View talks to the host
  through `src/widget/bridge.ts`, a small implementation of the messages the view needs, rather than
  a 400 kB client bundle.
- Tool link: `_meta.ui.resourceUri` on `render_ui`, mirrored to the deprecated `_meta["ui/resourceUri"]`
  by `registerAppTool` for older hosts.
- `canvas_event` sets `_meta.ui.visibility: ["app"]`, so the model does not see it as a tool.
- Spec: MCP Apps, SEP-1865 — https://github.com/modelcontextprotocol/ext-apps
