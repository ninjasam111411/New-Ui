#!/usr/bin/env node
/**
 * Dev launcher, shared by `npm run dev` and the setup script.
 *
 * Two jobs:
 *
 *   1. Start wrangler with the right bind address for the platform.
 *   2. Keep the files current. Every few minutes it asks GitHub for the newest
 *      commit on the tracked branch. When that differs from the commit this
 *      copy came from, it replaces the files, rebuilds and restarts the server
 *      by itself: no new zip, no second install, no version bump needed.
 *
 * Turning it off: `node setup.mjs --auto-update off`, or CANVAS_WATCH=0 for one
 * run. A git checkout is never overwritten — `git pull` is the update there.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stopChild } from "./stop-child.mjs";
import {
  applyUpdate,
  checkForChanges,
  markInstalled,
  readConfig,
  readManifest,
  restoreBackup,
  writeConfig,
} from "./update.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const isWindows = process.platform === "win32";
const port = String(Number(process.env.PORT) || 3000);
const interval = Math.max(30_000, Number(process.env.CANVAS_WATCH_INTERVAL_MS) || 5 * 60_000);

const wrangler = resolve(root, "node_modules", "wrangler", "bin", "wrangler.js");
if (!existsSync(wrangler)) {
  console.error("✗ wrangler is not installed. Run `node setup.mjs` first.");
  process.exit(1);
}

const args = [wrangler, "dev", "--port", port, ...(isWindows ? [] : ["--ip", "0.0.0.0"])];

const checkout = existsSync(resolve(root, ".git"));
const config = await readConfig(root);
let watching = !checkout && config.autoUpdate !== false && process.env.CANVAS_WATCH !== "0";

const note = (line) => console.log(`canvas: ${line}`);
const every = interval < 60_000 ? `${Math.round(interval / 1000)}s` : `${Math.round(interval / 60_000)} min`;

let child = null;
let busy = false;
let ending = false;

function startServer() {
  child = spawn(process.execPath, args, { cwd: root, stdio: "inherit", env: process.env });
  child.on("exit", (code, signal) => {
    if (ending) return;
    process.exit(code ?? (signal ? 1 : 0));
  });
  child.on("error", (error) => {
    console.error(`✗ Could not start wrangler: ${error.message}`);
    process.exit(1);
  });
}

/** Stop the server and wait until the port is free again. */
function stopServer() {
  return new Promise((done) => {
    const running = child;
    child = null;
    if (!running || running.exitCode !== null) return done();

    ending = true;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      ending = false;
      done();
    };
    running.once("exit", finish);
    stopChild(running);
    // A server that ignores the signal must not hold the port forever.
    setTimeout(() => {
      if (!finished && running.exitCode === null) {
        try {
          running.kill("SIGKILL");
        } catch {
          // Already gone.
        }
      }
      finish();
    }, 10_000);
  });
}

function runNpm(arguments_) {
  const result = isWindows
    ? spawnSync(["npm.cmd", ...arguments_].join(" "), {
        cwd: root,
        stdio: "inherit",
        env: process.env,
        shell: true,
      })
    : spawnSync("npm", arguments_, { cwd: root, stdio: "inherit", env: process.env });
  if (result.error) {
    note(`could not run npm ${arguments_.join(" ")}: ${result.error.message}`);
    return 1;
  }
  return result.status ?? 1;
}

/**
 * One check. Downloads only when the branch moved, and restarts only when the
 * files really changed, so a quiet branch costs one small request.
 */
async function cycle() {
  if (!watching || busy) return;
  busy = true;
  let running = child !== null;
  try {
    const settings = await readConfig(root);
    if (settings.autoUpdate === false) {
      // `node setup.mjs --auto-update off` while the server runs.
      watching = false;
      note("auto-update was turned off — restart the server to turn it back on");
      return;
    }

    const manifest = await readManifest(root);
    const state = await checkForChanges(root, { manifest });
    if (state.error) {
      note(`update check skipped (${state.error})`);
      return;
    }

    if (settings.installedCommit === state.sha) return;
    if (settings.failedCommit === state.sha) return;
    // No recorded commit (an install from before this feature): apply the
    // branch once, then record what was applied. Guessing that an old copy is
    // current is how a fix gets lost.

    note(`new files on GitHub (${state.sha.slice(0, 7)}) — updating in place`);
    await stopServer();
    running = false;

    let applied = null;
    let wrote = false;
    try {
      applied = await applyUpdate(root, { log: (line) => note(line) });
      wrote = true;
      if (applied.dependenciesChanged) {
        note("dependencies changed — running npm install");
        if (runNpm(["install", "--no-audit", "--no-fund"]) !== 0) {
          throw new Error("npm install failed");
        }
      }
      note("building");
      if (runNpm(["run", "build"]) !== 0) throw new Error("the new files did not build");

      const recorded = await markInstalled(root, state.sha, { manifest });
      note(`updated to ${applied.version} — ${applied.filesUpdated} file(s) replaced`);
      if (!recorded) note("the branch moved during the update — the next check picks it up");
    } catch (error) {
      note(`update stopped: ${error instanceof Error ? error.message : String(error)}`);
      if (applied?.backupPath) {
        try {
          await restoreBackup(root, applied.backupPath);
          if (runNpm(["run", "build"]) === 0) note("the previous files are back and build again");
        } catch (restoreError) {
          note(`could not restore the previous files: ${restoreError instanceof Error ? restoreError.message : restoreError}`);
        }
      }
      if (wrote) {
        await writeConfig(root, { failedCommit: state.sha });
        note(`staying on ${manifest.version} — this commit is skipped until a newer one lands`);
      } else {
        note("nothing was changed — the next check tries again");
      }
    }
  } catch (error) {
    note(`update check failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    if (!running) startServer();
    busy = false;
  }
}

startServer();

if (watching) {
  console.log(`canvas: auto-update on — checks the branch every ${every}, updates the files and restarts`);
  console.log(`canvas: turn it off with  node setup.mjs --auto-update off`);
  setTimeout(cycle, 10_000);
  setInterval(cycle, interval);
} else if (checkout) {
  console.log("canvas: auto-update off — this is a git checkout, update it with `git pull`");
} else {
  console.log("canvas: auto-update off — `node setup.mjs --auto-update on` turns it on");
}

const stop = () => {
  ending = true;
  if (!child) return process.exit(0);
  const done = () => process.exit(0);
  child.once("exit", done);
  stopChild(child);
  // Never hang on a server that ignores the signal.
  setTimeout(done, 3000);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
