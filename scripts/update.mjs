/**
 * Canvas updates.
 *
 * One source of truth: `package.json`. Its `version` is what Canvas reports and
 * its `repository` is where it looks for a newer one, so nothing here needs a
 * git checkout or a release tag.
 *
 * An update is the same zip GitHub builds for a browser download: unpack it,
 * copy the files over the install in place, and rebuild. `node_modules`, the
 * `.canvas-config.json` settings and any file the release does not ship are
 * left alone.
 */
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";

/** Used only when package.json has no usable `repository` field. */
export const DEFAULT_REPO = "ninjasam111411/New-Ui";
export const DEFAULT_BRANCH = "main";
export const CONFIG_FILE = ".canvas-config.json";

const CHECK_TIMEOUT_MS = 3000;
const DOWNLOAD_TIMEOUT_MS = 60_000;

/** Files an update must never overwrite: installed deps, git data, your settings. */
const KEEP = new Set([
  "node_modules",
  ".git",
  ".wrangler",
  ".canvas-config.json",
  "canvas-mcp.zip",
  ".ziptest",
  "artifacts",
  ".DS_Store",
]);

export async function readManifest(root) {
  return JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
}

/** `owner/name` from the repository field, or the built-in default. */
export function repoFromManifest(manifest) {
  const field = manifest?.repository;
  const url = typeof field === "string" ? field : typeof field?.url === "string" ? field.url : "";
  const clean = url.replace(/\.git$/i, "").replace(/\/+$/, "");
  const match = /github\.com[/:]([^/\s]+)\/([^/\s]+)$/.exec(clean);
  return match ? `${match[1]}/${match[2]}` : DEFAULT_REPO;
}

/**
 * -1, 0 or 1. Missing parts count as zero, so "1.2" equals "1.2.0", and a
 * suffix like "-beta" is ignored: the version, not the build, is what matters.
 */
export function compareVersions(a, b) {
  const parse = (value) =>
    String(value ?? "")
      .replace(/^v/i, "")
      .split(/[-+]/)[0]
      .split(".")
      .map((part) => {
        const number = Number.parseInt(part, 10);
        return Number.isFinite(number) ? number : 0;
      });
  const left = parse(a);
  const right = parse(b);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const one = left[index] ?? 0;
    const other = right[index] ?? 0;
    if (one !== other) return one > other ? 1 : -1;
  }
  return 0;
}

function endpoints(manifest, options = {}) {
  const repo = options.repo ?? repoFromManifest(manifest);
  const branch = options.branch ?? process.env.CANVAS_BRANCH ?? DEFAULT_BRANCH;
  return {
    repo,
    branch,
    versionUrl:
      process.env.CANVAS_VERSION_URL ??
      `https://raw.githubusercontent.com/${repo}/${branch}/package.json`,
    zipUrl:
      options.zipUrl ??
      process.env.CANVAS_ZIP_URL ??
      `https://codeload.github.com/${repo}/zip/refs/heads/${branch}`,
  };
}

/** A cache buster, so a CDN cannot answer with yesterday's version. */
function fresh(url) {
  return `${url}${url.includes("?") ? "&" : "?"}t=${Date.now()}`;
}

function reason(error) {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") return "timed out";
    // Node reports every network failure as `fetch failed`, which means nothing to a reader.
    if (/fetch failed|network|ENOTFOUND|ECONNREFUSED|EAI_AGAIN|ENETUNREACH/i.test(error.message)) {
      return "no connection";
    }
    return error.message;
  }
  return String(error);
}

export async function readConfig(root) {
  try {
    const parsed = JSON.parse(await readFile(resolve(root, CONFIG_FILE), "utf8"));
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export async function writeConfig(root, patch) {
  const next = { ...(await readConfig(root)), ...patch };
  await writeFile(resolve(root, CONFIG_FILE), `${JSON.stringify(next, null, 2)}\n`, "utf8");
  return next;
}

/**
 * Ask GitHub for the current version. Never throws: a machine that is offline
 * (or behind a proxy that eats the request) just gets `error` back and Canvas
 * carries on with what is installed.
 */
export async function checkForUpdate(root, options = {}) {
  const manifest = options.manifest ?? (await readManifest(root));
  const current = String(manifest.version ?? "0.0.0");
  const urls = endpoints(manifest, options);

  try {
    const response = await fetch(fresh(urls.versionUrl), {
      cache: "no-store",
      signal: AbortSignal.timeout(options.timeout ?? CHECK_TIMEOUT_MS),
      headers: { accept: "application/json", "user-agent": `canvas/${current}` },
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const remote = JSON.parse(await response.text());
    const latest = typeof remote?.version === "string" ? remote.version : "";
    if (!latest) throw new Error("no version in the remote package.json");

    return {
      ...urls,
      current,
      latest,
      updateAvailable: compareVersions(latest, current) > 0,
    };
  } catch (error) {
    return { ...urls, current, latest: null, updateAvailable: false, error: reason(error) };
  }
}

function extract(zipPath, destination) {
  const quote = (value) => value.replace(/'/g, "''").replace(/"/g, '\\"');
  const attempts = [];

  if (process.platform === "win32") {
    const command = `Expand-Archive -LiteralPath '${quote(zipPath)}' -DestinationPath '${quote(
      destination,
    )}' -Force`;
    attempts.push(["powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command]]);
    attempts.push(["pwsh", ["-NoProfile", "-NonInteractive", "-Command", command]]);
  } else {
    attempts.push(["unzip", ["-q", "-o", zipPath, "-d", destination]]);
    if (process.platform === "darwin") attempts.push(["ditto", ["-x", "-k", zipPath, destination]]);
  }

  for (const [command, args] of attempts) {
    const result = spawnSync(command, args, { stdio: "pipe", encoding: "utf8" });
    if (!result.error && result.status === 0) return;
  }

  throw new Error(
    process.platform === "win32"
      ? "could not unzip the download (PowerShell Expand-Archive failed)"
      : "could not unzip the download (needs the `unzip` command)",
  );
}

async function onlyFolder(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const folders = entries.filter((entry) => entry.isDirectory());
  if (folders.length !== 1) throw new Error("the download did not look like a Canvas folder");
  return join(directory, folders[0].name);
}

function dependencies(text) {
  try {
    const parsed = JSON.parse(text);
    return JSON.stringify({
      dependencies: parsed.dependencies ?? {},
      devDependencies: parsed.devDependencies ?? {},
      engines: parsed.engines ?? {},
    });
  } catch {
    return text;
  }
}

/**
 * Download `latest` and copy it over `root`.
 *
 * `latest` comes from checkForUpdate, so the zip is verified against the same
 * version the check reported: if GitHub serves an older archive (its download
 * host lags a push by a few seconds), nothing is written.
 */
export async function applyUpdate(root, options = {}) {
  const log = options.log ?? (() => {});
  const manifest = await readManifest(root);
  const urls = endpoints(manifest, { zipUrl: options.zipUrl, repo: options.repo });
  const latest = options.latest ?? "";

  const work = await mkdtemp(join(tmpdir(), "canvas-update-"));
  try {
    log("downloading the update");
    const response = await fetch(fresh(urls.zipUrl), {
      cache: "no-store",
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      headers: { "user-agent": `canvas/${manifest.version ?? "0"}` },
    });
    if (!response.ok) throw new Error(`download failed (GitHub answered ${response.status})`);

    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 1024) throw new Error("the download was empty");
    const zipPath = join(work, "canvas.zip");
    await writeFile(zipPath, bytes);
    log(`downloaded ${(bytes.length / 1024 / 1024).toFixed(1)} MB`);

    log("unpacking");
    const unpacked = join(work, "files");
    await mkdir(unpacked, { recursive: true });
    extract(zipPath, unpacked);
    const source = await onlyFolder(unpacked);
    if (!existsSync(join(source, "setup.mjs"))) {
      throw new Error("the download was not a Canvas release (no setup.mjs)");
    }

    const incoming = await readManifest(source);
    if (latest && incoming.version !== latest) {
      throw new Error(
        `GitHub served ${incoming.version} instead of ${latest}; nothing was changed, try again in a minute`,
      );
    }

    const before = await readFile(resolve(root, "package.json"), "utf8");
    log("replacing files (node_modules and your settings are kept)");

    // Only write what actually differs. It keeps the update quick, and it means
    // a launcher or config the running process has open is not rewritten for
    // nothing.
    let filesUpdated = 0;
    await cp(source, root, {
      recursive: true,
      force: true,
      errorOnExist: false,
      filter: (path) => {
        const name = basename(path);
        if (KEEP.has(name) || name.endsWith(".log")) return false;
        let isFolder = false;
        try {
          isFolder = statSync(path).isDirectory();
        } catch {
          isFolder = false;
        }
        if (isFolder) return true;
        try {
          const current = join(root, relative(source, path));
          if (readFileSync(current).equals(readFileSync(path))) return false;
        } catch {
          // Not there yet, or unreadable: copy it.
        }
        filesUpdated += 1;
        return true;
      },
    });
    const after = await readFile(resolve(root, "package.json"), "utf8");

    return {
      previousVersion: String(manifest.version ?? "0.0.0"),
      version: String(incoming.version ?? latest ?? "0.0.0"),
      bytes: bytes.length,
      filesUpdated,
      dependenciesChanged: dependencies(before) !== dependencies(after),
    };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

export { reason as describeError };
