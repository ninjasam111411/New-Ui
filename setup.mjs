#!/usr/bin/env node
/**
 * Canvas setup — what to run after you unpack the zip.
 *
 *   node setup.mjs            install dependencies, build, print next steps
 *   node setup.mjs --help
 *
 * Flags: --skip-install  --port <n>  --help
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)));
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);

const useColor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const paint = (code) => (text) => (useColor ? `\u001b[${code}m${text}\u001b[0m` : text);
const bold = paint("1");
const dim = paint("2");
const green = paint("32");
const yellow = paint("33");
const red = paint("31");
const cyan = paint("36");

const PORT = 3000;

if (flag("--help") || flag("-h")) {
  console.log(`
${bold("Canvas setup")}

  node setup.mjs                 install dependencies and build
  node setup.mjs --skip-install  build only

After setup:  ${cyan("npm run dev")}   then open ${cyan(`http://localhost:${PORT}`)}
Read ${bold("SETUP.md")} for connecting Claude, ChatGPT, VS Code and deploying.
`);
  process.exit(0);
}

const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const total = flag("--skip-install") ? 2 : 3;
let step = 0;

function heading(text) {
  step += 1;
  console.log(`\n${dim(`[${step}/${total}]`)} ${bold(text)}`);
}

function fail(message, hint) {
  console.error(`\n${red("✗")} ${message}`);
  if (hint) console.error(dim(hint));
  process.exit(1);
}

function run(args) {
  const result = spawnSync(npm, args, {
    cwd: root,
    stdio: "inherit",
    env: process.env,
    // Windows cannot spawn npm.cmd without a shell since Node 20.12 (CVE-2024-27980).
    shell: process.platform === "win32",
  });
  if (result.error) fail(`Could not run npm ${args.join(" ")}`, result.error.message);
  if (result.status !== 0) fail(`npm ${args.join(" ")} exited with ${result.status}`);
}

console.log(`
${bold("◍  Canvas")} ${dim("— an MCP App server")}
${dim("Sets up the server that hands Claude, ChatGPT and VS Code an interactive UI.")}`);

const major = Number(process.versions.node.split(".")[0] ?? 0);
if (!Number.isFinite(major) || major < 20) {
  fail(
    `Node ${process.versions.node} is too old. Canvas needs Node 20 or newer.`,
    "Install a current Node from https://nodejs.org and run this again.",
  );
}
console.log(`${green("✓")} node ${process.versions.node}`);

if (!flag("--skip-install")) {
  heading("Installing dependencies");
  if (existsSync(resolve(root, "node_modules")) && existsSync(resolve(root, "node_modules/@modelcontextprotocol/sdk"))) {
    console.log(dim("node_modules already present — running npm install to keep the lockfile honest"));
  }
  run(["install", "--no-audit", "--no-fund"]);
}

heading("Building the widget, the Worker and the console");
run(["run", "build"]);

heading("Ready");
console.log(`
${green("✓")} Everything compiled. Start the server with:

  ${cyan("npm run dev")}

Then open:

  ${cyan(`http://localhost:${PORT}`)}            console + live preview
  ${cyan(`http://localhost:${PORT}/mcp`)}        MCP endpoint (Streamable HTTP, stateless)
  ${cyan(`http://localhost:${PORT}/health`)}     health check

${bold("Connect a client")}

  Claude Code       ${dim("claude mcp add --transport http canvas " + `http://localhost:${PORT}/mcp`)}
  Claude / ChatGPT  add a custom connector with that URL, authentication ${bold("No sign-in")}
                    ${yellow("(claude.ai fetches over the public internet: deploy first — see SETUP.md)")}
  VS Code           run ${bold("MCP: List Servers")} after the .vscode/mcp.json file in this repo is picked up

Full instructions, deployment and customising: ${bold("SETUP.md")}
`);
