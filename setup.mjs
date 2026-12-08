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
 *   node setup.mjs --check          print the version and whether a newer one exists
 *   node setup.mjs --update         install the newest version, rebuild, stop
 *   node setup.mjs --auto-update on|off   update without asking
 *   node setup.mjs --version        print just the version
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
import {
  applyUpdate,
  checkForUpdate,
  CONFIG_FILE,
  readConfig,
  readManifest,
  writeConfig,
} from "./scripts/update.mjs";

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

let VERSION = "0.0.0";
try {
  VERSION = String((await readManifest(root)).version ?? VERSION);
} catch {
  fail("package.json is missing next to setup.mjs.", "Unzip the whole Canvas folder, then run this again.");
}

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

  node setup.mjs --version       print just the version
  node setup.mjs --check         print the version and whether a newer one exists
  node setup.mjs --update        update, rebuild, then stop (start it as usual)
  node setup.mjs --auto-update on|off   update on every start without asking
  node setup.mjs --no-update-check     skip the check for this run

Or double-click ${bold("setup-macos.command")} (macOS) / ${bold("setup-windows.cmd")} (Windows).

After setup, ${cyan("npm run dev")} serves http://localhost:${PORT}.
Updates replace the files a release ships, keep node_modules, and rebuild in place.
Read ${bold("SETUP.md")} for connecting Claude, ChatGPT, VS Code and deploying.
`);
  process.exit(0);
}

/* ----------------------------------------------- 0. Version and updates */

if (flag("--version") || flag("-v")) {
  console.log(`Canvas ${VERSION}`);
  process.exit(0);
}

const autoIndex = argv.findIndex((arg) => arg === "--auto-update" || arg.startsWith("--auto-update="));
if (autoIndex !== -1) {
  const flagValue = argv[autoIndex] ?? "";
  const raw = flagValue.includes("=")
    ? flagValue.slice(flagValue.indexOf("=") + 1)
    : (argv[autoIndex + 1] ?? "");
  const choice = raw.toLowerCase();
  const config = await readConfig(root);

  if (choice === "on" || choice === "off") {
    await writeConfig(root, { autoUpdate: choice === "on" });
    console.log(
      choice === "on"
        ? `${green("✓")} Automatic updates are on: each start installs a newer Canvas without asking.`
        : `${green("✓")} Automatic updates are off: Canvas asks first.`,
    );
    console.log(dim(`  Saved in ${CONFIG_FILE}.`));
    process.exit(0);
  }

  console.log(`\nAutomatic updates are ${config.autoUpdate === true ? bold("on") : bold("off")}.`);
  console.log(`  node setup.mjs --auto-update on    update without asking`);
  console.log(`  node setup.mjs --auto-update off   ask first\n`);
  process.exit(0);
}

if (flag("--check")) {
  const state = await checkForUpdate(root, { timeout: 15_000 });
  if (state.error) {
    console.log(`Canvas ${state.current} — could not check for updates (${state.error})`);
  } else if (state.updateAvailable) {
    console.log(`Canvas ${state.current} → ${state.latest} available`);
    console.log(`Update with:  node setup.mjs --update`);
  } else {
    console.log(`Canvas ${state.current} — up to date`);
  }
  process.exit(0);
}

if (flag("--update")) {
  const state = await checkForUpdate(root, { timeout: 15_000 });
  if (state.error) {
    fail(
      `Could not check for updates: ${state.error}`,
      "Check the connection, then run: node setup.mjs --update",
    );
  }
  if (!state.updateAvailable) {
    console.log(`${green("✓")} Canvas ${state.current} is already the newest version.`);
    process.exit(0);
  }
  console.log(`\n${bold(`Canvas ${state.current} → ${state.latest}`)}`);
  const result = await updateNow(state);
  if (!result) process.exit(1);
  relaunch({
    updatedTo: result.version,
    extra: ["--no-dev"],
    dependenciesChanged: result.dependenciesChanged,
  });
}

function fail(message, hint) {
  console.error(`\n${red("✗")} ${message}`);
  if (hint) console.error(`  ${dim(hint)}`);
  process.exit(1);
}

console.log(`
${bold("◍  Canvas")} ${dim("— an MCP App server")}
${dim("Sets up the server that hands Claude, ChatGPT and VS Code an interactive UI.")}

   ${dim("system software")}   ${bold(`v${VERSION}`)}`);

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
/* ------------------------------------------------ 1b. A newer Canvas? */

const updatesOff = flag("--no-update-check") || process.env.CANVAS_NO_UPDATE_CHECK === "1";
if (updatesOff) {
  console.log(`   ${dim("update check")}      ${dim("skipped for this run")}`);
} else {
  const state = await checkForUpdate(root);
  if (state.error) {
    console.log(`   ${dim("update check")}      ${dim(`could not reach GitHub (${state.error})`)}`);
  } else if (!state.updateAvailable) {
    console.log(`   ${dim("update check")}      ${green("✓")} up to date`);
  } else if (process.env.CANVAS_UPDATED_TO === state.latest) {
    console.log(`   ${dim("update check")}      ${green("✓")} ${state.latest} installed`);
  } else {
    console.log(`   ${dim("update check")}      ${cyan(`${state.latest} available`)}`);
    await offerUpdate(state);
  }
}

console.log(`\n${green("✓")} node ${process.versions.node} on ${process.platform}\n`);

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

/* ------------------------------------------------------- 3b. Updating */

async function updateNow(state) {
  try {
    const result = await applyUpdate(root, {
      latest: state.latest,
      zipUrl: state.zipUrl,
      log: (line) => console.log(`   ${dim(line)}`),
    });
    console.log(
      `\n${green("✓")} Updated to ${bold(result.version)}${dim(
        ` — ${result.filesUpdated} file${result.filesUpdated === 1 ? "" : "s"} updated${
          result.dependenciesChanged ? ", dependencies changed" : ""
        }`,
      )}`,
    );
    return result;
  } catch (error) {
    console.error(`\n${red("✗")} Update failed: ${error instanceof Error ? error.message : String(error)}`);
    console.error(dim(`  Canvas still works on v${state.current}. Try again later, or run the install line again.`));
    return null;
  }
}

async function offerUpdate(state) {
  const config = await readConfig(root);

  if (config.autoUpdate === true) {
    console.log(`   ${dim("updating automatically — turn this off with: node setup.mjs --auto-update off")}`);
    const result = await updateNow(state);
    if (result) relaunch({ updatedTo: result.version, dependenciesChanged: result.dependenciesChanged });
    return;
  }

  if (!isTerminal) {
    console.log(`   ${dim("update with:  node setup.mjs --update")}`);
    return;
  }

  const answer = (
    await awaitQuestion(
      `\n   Update to ${bold(state.latest)} now?  [y] yes  [n] not now  [a] always  `,
    )
  ).toLowerCase();

  if (answer === "a") {
    await writeConfig(root, { autoUpdate: true });
    console.log(
      `   ${green("✓")} Automatic updates are on. Turn them off later with: node setup.mjs --auto-update off`,
    );
  }
  if (answer === "y" || answer === "a") {
    const result = await updateNow(state);
    if (result) relaunch({ updatedTo: result.version, dependenciesChanged: result.dependenciesChanged });
    return;
  }
  console.log(`   ${dim("not now — the same question comes back next time")}`);
}

/**
 * Run setup again with the code that was just written to disk. The version,
 * the flags and the build steps can all change in an update, so nothing older
 * than the new files should finish the job.
 */
function relaunch({ updatedTo, extra = [], dependenciesChanged = false } = {}) {
  // A release that changed the dependencies has to install them, even when the
  // caller asked to skip the install on the way in.
  const args = argv.filter((arg) => arg !== "--update" && !(dependenciesChanged && arg === "--skip-install"));
  for (const item of extra) if (!args.includes(item)) args.push(item);
  if (!dependenciesChanged && !args.includes("--skip-install") && existsSync(resolve(root, "node_modules"))) {
    args.push("--skip-install");
  }

  console.log(dim("\n   starting the new version …"));
  const result = spawnSync(process.execPath, [resolve(root, "setup.mjs"), ...args], {
    cwd: root,
    stdio: "inherit",
    env: updatedTo ? { ...process.env, CANVAS_UPDATED_TO: updatedTo } : process.env,
  });
  if (result.error) {
    fail("Canvas updated, but could not restart itself.", "Run the same command again.");
  }
  process.exit(result.status ?? 0);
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

