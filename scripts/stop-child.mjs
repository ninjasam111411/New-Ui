/**
 * Stops a child process and everything it started.
 *
 * On Windows a child is usually cmd.exe or npm.cmd, so killing just that pid
 * leaves wrangler and workerd running and holding the port. taskkill /T walks
 * the tree.
 */
import { spawnSync } from "node:child_process";

export function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === "win32" && child.pid) {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    return;
  }
  child.kill();
}
