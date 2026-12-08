#!/usr/bin/env node
/**
 * Dev launcher, shared by `npm run dev` and the setup script.
 *
 * Wrangler's bind address differs by platform: macOS and Linux can listen on
 * 0.0.0.0 so a phone or a container can reach it, while Windows keeps the
 * default localhost bind because the Windows firewall prompts on every new
 * address. PORT overrides the port on both.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stopChild } from "./stop-child.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const isWindows = process.platform === "win32";
const port = String(Number(process.env.PORT) || 3000);

const wrangler = resolve(root, "node_modules", "wrangler", "bin", "wrangler.js");
if (!existsSync(wrangler)) {
  console.error("✗ wrangler is not installed. Run `node setup.mjs` first.");
  process.exit(1);
}

const args = [
  wrangler,
  "dev",
  "--port",
  port,
  ...(isWindows ? [] : ["--ip", "0.0.0.0"]),
];

const child = spawn(process.execPath, args, { cwd: root, stdio: "inherit", env: process.env });

const stop = () => stopChild(child);
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
child.on("error", (error) => {
  console.error(`✗ Could not start wrangler: ${error.message}`);
  process.exit(1);
});
