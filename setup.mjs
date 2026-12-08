#!/usr/bin/env node
/**
 * Canvas setup — the one file you run after unpacking the zip.
 *
 *   node setup.mjs             pick an install path, build, start the server
 *   node setup.mjs --macos     force the macOS / Linux path
 *   node setup.mjs --windows   force the Windows path
 *   node setup.mjs --skip-install   build and run only
 *   node setup.mjs --no-dev         install and build, do not start
 *   node setup.mjs --port 3001      serve on another port
 *   node setup.mjs --help
 *
 * Works as `node setup.mjs` on macOS, Linux and Windows. Double-clicking the
 * matching helper (setup-macos.command, setup-windows.cmd) runs this file.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { stopChild } from "./scripts/stop-child.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)));
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const isWindows = process.platform === "win32";
const isTerminal = Boolean(process.stdout.isTTY);

const useColor = isTerminal && !process.env.NO_COLOR && process.env.TERM !== "dumb";
const paint = (code) => (text) => (useColor ? `\u001b[${code}m${text}\u001b[0m` : text);
const bold = paint("1");
const dim = paint("2");
const green = paint("32");
const red = paint("31");
const cyan = paint("36");

const portArg = argv.find((arg) => arg === "--port" || arg.startsWith("--port="));
if (portArg !== undefined) {
  const raw = portArg.includes("=") ? portArg.slice(portArg.indexOf("=") + 1) : argv[argv.indexOf("--port") + 1];
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    console.error("✗ --port needs a whole number between 1 and 65535.");
    process.exit(1);
  }
  process.env.PORT = String(value);
}
const PORT = Number(process.env.PORT || 3000);

const INSTALL_ARGS = ["install", "--no-audit", "--no-fund"];

const PATHS = {
  macos: {
    name: "macOS / Linux",
    npm: "npm",
    // npm ships as a shell script here; Windows is the only place that needs a shell.
    shell: false,
    install: INSTALL_ARGS,
  },
  windows: {
    name: "Windows",
    npm: "npm.cmd",
    // Node 20.12+ refuses to spawn .cmd files without a shell (CVE-2024-27980).
    shell: true,
    install: INSTALL_ARGS,
  },
};

if (flag("--help") || flag("-h")) {
  console.log(`
${bold("Canvas setup")} ${dim("— one file, two install paths")}

  node setup.mjs                 detect the platform, install, build, start
  node setup.mjs --macos         force the macOS / Linux path
  node setup.mjs --windows       force the Windows path
  node setup.mjs --skip-install  build and start without touching node_modules
  node setup.mjs --no-dev        install and build, then stop
  node setup.mjs --port 3001     serve on another port

Or double-click ${bold("setup-macos.command")} (macOS) / ${bold("setup-windows.cmd")} (Windows).

After setup, ${cyan("npm run dev")} serves http://localhost:${PORT}.
Read ${bold("SETUP.md")} for connecting Claude, ChatGPT, VS Code and deploying.
`);
  process.exit(0);
}

function fail(message, hint) {
  console.error(`\n${red("✗")} ${message}`);
  if (hint) console.error(`  ${dim(hint)}`);
  process.exit(1);
}

console.log(`
${bold("◍  Canvas")} ${dim("— an MCP App server")}
${dim("Sets up the server that hands Claude, ChatGPT and VS Code an interactive UI.")}`);

/* ------------------------------------------------------------ 1. Node */

const major = Number(process.versions.node.split(".")[0] ?? 0);
if (!Number.isFinite(major) || major < 20) {
  const install =
    process.platform === "darwin"
      ? "Install with:  brew install node     (or download from https://nodejs.org)"
      : isWindows
        ? "Install with:  winget install OpenJS.NodeJS.LTS     (or download from https://nodejs.org)"
        : "Get 20+ from https://nodejs.org or with nvm: https://github.com/nvm-sh/nvm";
  fail(`Node ${process.versions.node} is too old. Canvas needs Node 20 or newer.`, install);
}
console.log(`${green("✓")} node ${process.versions.node} on ${process.platform}`);

/* ---------------------------------------------------- 2. Install path */

function detectPath() {
  if (flag("--windows")) return { key: "windows", why: "chosen with --windows" };
  if (flag("--macos")) return { key: "macos", why: "chosen with --macos" };
  if (isWindows) return { key: "windows", why: "this is Windows" };
  return { key: "macos", why: process.platform === "darwin" ? "this is macOS" : "Unix-like system" };
}

let chosen = detectPath();

if (isTerminal && !flag("--windows") && !flag("--macos")) {
  const menu = [
    { key: "macos", label: "macOS / Linux", hint: "npm install, then starts the server" },
    { key: "windows", label: "Windows", hint: "npm.cmd through cmd.exe, then starts the server" },
  ];
  console.log(`\n${bold("Install path")} ${dim("(press 1 or 2, Enter keeps the detected one)")}`);
  menu.forEach((entry, index) => {
    const mark = entry.key === chosen.key ? cyan("→") : " ";
    console.log(`  ${mark} ${index + 1}. ${entry.label.padEnd(14)} ${dim(entry.hint)}`);
  });

  const answer = await awaitQuestion("  Choice: ");
  if (answer === "1") chosen = { key: "macos", why: "chosen now" };
  if (answer === "2") chosen = { key: "windows", why: "chosen now" };
}

if (chosen.key === "macos" && isWindows) {
  fail(
    "The macOS / Linux path runs `npm`, which Windows cannot launch without a shell.",
    "On Windows run setup-windows.cmd, or plain `node setup.mjs`, which detects Windows.",
  );
}
if (chosen.key === "windows" && !isWindows) {
  fail(
    "The Windows path runs npm.cmd through cmd.exe, which only exists on Windows.",
    "On macOS or Linux run `node setup.mjs` (or `node setup.mjs --macos`).",
  );
}

const plan = PATHS[chosen.key];
console.log(
  `${green("✓")} install path: ${bold(plan.name)} ${dim(`(${chosen.why})`)}`,
);

/* ----------------------------------------------------- 3. Run helpers */

function awaitQuestion(prompt) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolveAnswer) => {
    let answered = false;
    const finish = (value) => {
      if (answered) return;
      answered = true;
      rl.close();
      resolveAnswer(value);
    };
    // Closed stdin (Ctrl+D, </dev/null, a launcher without a console) must not hang.
    rl.on("close", () => finish(""));
    rl.question(prompt, (answer) => finish(answer.trim()));
  });
}

function runSync(args, what) {
  // `shell: true` with an args array is deprecated (DEP0190), so a shell gets one command string.
  const result = plan.shell
    ? spawnSync([plan.npm, ...args].join(" "), {
        cwd: root,
        stdio: "inherit",
        env: process.env,
        shell: true,
      })
    : spawnSync(plan.npm, args, { cwd: root, stdio: "inherit", env: process.env });
  if (result.error) fail(`Could not run ${plan.npm} ${args.join(" ")} — ${what}`, result.error.message);
  if (result.status !== 0) {
    fail(
      `${plan.npm} ${args.join(" ")} exited with ${result.status ?? result.signal}.`,
      chosen.key === "windows"
        ? "Close every program holding this folder, then run setup-windows.cmd again."
        : "Check that npm is on your PATH (`npm -v`), then run this again.",
    );
  }
}

const startedAt = Date.now();
const steps = (flag("--skip-install") ? 0 : 1) + 1 + (flag("--no-dev") ? 0 : 1);
let step = 0;
function heading(text) {
  step += 1;
  console.log(`\n${dim(`[${step}/${steps}]`)} ${bold(text)}`);
}

/* -------------------------------------------------- 4. Install + build */

if (!flag("--skip-install")) {
  heading(`Installing dependencies ${dim(`(${plan.name})`)}`);
  const ready =
    existsSync(resolve(root, "node_modules")) &&
    existsSync(resolve(root, "node_modules/@modelcontextprotocol/sdk"));
  if (ready) console.log(dim("node_modules already present — running install to keep the lockfile honest"));
  runSync(plan.install, "install");
}

heading("Building the widget, the Worker and the console");
runSync(["run", "build"], "build");

const seconds = Math.round((Date.now() - startedAt) / 1000);
console.log(`\n${green("✓")} Installed and built in ${seconds}s with the ${bold(plan.name)} path.`);

const urls = `  ${cyan(`http://localhost:${PORT}`)}            console + live preview
  ${cyan(`http://localhost:${PORT}/mcp`)}        MCP endpoint (Streamable HTTP, stateless)
  ${cyan(`http://localhost:${PORT}/health`)}     health check`;

if (flag("--no-dev")) {
  console.log(`\nStart the server with ${cyan("node scripts/dev.mjs")} (or ${cyan("npm run dev")} to rebuild first), then open:\n\n${urls}\n`);
  console.log(`Full instructions, deployment and customising: ${bold("SETUP.md")}\n`);
  process.exit(0);
}

/* -------------------------------------------------------- 5. Serve it */

heading("Starting the server");
console.log(dim(`  node scripts/dev.mjs  ${isWindows ? "(localhost only)" : "(listens on 0.0.0.0)"}`));
console.log(`\nOpen ${cyan(`http://localhost:${PORT}`)} once the first request is served.`);
console.log(dim("Press Ctrl+C to stop. Nothing else to install.\n"));

// Start the dev server directly: setup already built, and `npm run dev` would build again.
const child = spawn(process.execPath, [resolve(root, "scripts", "dev.mjs")], {
  cwd: root,
  stdio: "inherit",
  env: process.env,
});

const stop = () => stopChild(child);
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
child.on("exit", (code) => {
  if (code && code !== 130) {
    console.error(`\n  The server stopped with code ${code}.`);
    console.error(`  If port ${PORT} is busy:   node setup.mjs --port ${PORT + 1}`);
  }
  process.exit(code ?? 0);
});
child.on("error", (error) => {
  fail("The dev server could not start.", error.message);
});

