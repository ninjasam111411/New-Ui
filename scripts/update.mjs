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
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";

/** Used only when package.json has no usable `repository` field. */
export const DEFAULT_REPO = "ninjasam111411/New-Ui";
export const DEFAULT_BRANCH = "main";
export const CONFIG_FILE = ".canvas-config.json";

const CHECK_TIMEOUT_MS = 3000;
const DOWNLOAD_TIMEOUT_MS = 60_000;

/** Packaging metadata: replaced, but never worth keeping a copy of. */
const NO_BACKUP = new Set(["package.json", "package-lock.json"]);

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
  const override = process.env.CANVAS_VERSION_URL;
  return {
    repo,
    branch,
    // The API answers from the repository itself; raw.githubusercontent.com is a
    // CDN that can serve the file from before the last push for minutes, which
    // would report "up to date" right when a release lands. The API is tried
    // first and raw is the fallback for a rate-limited or blocked API.
    apiUrl: override ?? `https://api.github.com/repos/${repo}/contents/package.json?ref=${branch}`,
    versionUrl: override ?? `https://raw.githubusercontent.com/${repo}/${branch}/package.json`,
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
  const target = resolve(root, CONFIG_FILE);
  // Write beside the file, then rename: a crash mid-write must not leave a
  // half-written config, which would silently reset every setting in it.
  const temporary = `${target}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  await rename(temporary, target);
  return next;
}

/**
 * Ask GitHub for the current version. Never throws: a machine that is offline
 * (or behind a proxy that eats the request) just gets `error` back and Canvas
 * carries on with what is installed.
 */
/**
 * The newest commit on the tracked branch.
 *
 * `checkForUpdate` compares versions, so a fix that keeps the number the same
 * never arrives. This compares the commit instead, which is the only signal
 * that covers every push. Never throws: offline is just `error` back.
 */
export async function checkForChanges(root, options = {}) {
  const manifest = options.manifest ?? (await readManifest(root));
  const current = String(manifest.version ?? "0.0.0");
  const repo = options.repo ?? repoFromManifest(manifest);
  const branch = options.branch ?? process.env.CANVAS_BRANCH ?? DEFAULT_BRANCH;
  const override = process.env.CANVAS_COMMIT_URL;
  const url = override ?? `https://api.github.com/repos/${repo}/commits/${branch}`;

  try {
    const response = await fetch(fresh(url), {
      cache: "no-store",
      signal: AbortSignal.timeout(options.timeout ?? CHECK_TIMEOUT_MS),
      headers: { accept: "application/vnd.github+json", "user-agent": `canvas/${current}` },
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const answer = JSON.parse(await response.text());
    const sha = typeof answer?.sha === "string" ? answer.sha : "";
    if (!sha) throw new Error("no commit in the answer");
    return { current, sha, error: null };
  } catch (error) {
    return { current, sha: null, error: reason(error) };
  }
}

/**
 * Record the commit the files on disk came from — but only if the branch has
 * not moved since that commit was read. A push in the middle of an update must
 * not be marked as installed: the next check would skip it.
 */
export async function markInstalled(root, sha, options = {}) {
  if (!sha) return false;
  const now = await checkForChanges(root, options);
  if (now.sha !== sha) return false;
  await writeConfig(root, { installedCommit: sha, failedCommit: "" });
  return true;
}

export async function checkForUpdate(root, options = {}) {
  const manifest = options.manifest ?? (await readManifest(root));
  const current = String(manifest.version ?? "0.0.0");
  const urls = endpoints(manifest, options);
  const sources = [
    { url: urls.apiUrl, accept: "application/vnd.github.raw+json" },
    { url: urls.versionUrl, accept: "application/json" },
  ];

  let lastError = null;
  for (const source of sources) {
    try {
      const response = await fetch(fresh(source.url), {
        cache: "no-store",
        signal: AbortSignal.timeout(options.timeout ?? CHECK_TIMEOUT_MS),
        headers: { accept: source.accept, "user-agent": `canvas/${current}` },
      });
      if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
      const remote = JSON.parse(await response.text());
      const latest = typeof remote?.version === "string" ? remote.version : "";
      if (!latest) throw new Error("no version in the remote package.json");

      return {
        current,
        latest,
        zipUrl: urls.zipUrl,
        updateAvailable: compareVersions(latest, current) > 0,
      };
    } catch (error) {
      lastError = error;
    }
  }

  return {
    current,
    latest: null,
    zipUrl: urls.zipUrl,
    updateAvailable: false,
    error: reason(lastError),
  };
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

/** Put every file an update replaced back the way it was. */
export async function restoreBackup(root, backupPath) {
  await cp(backupPath, root, { recursive: true, force: true });
}

/** Keep the newest few backup folders: an update should not fill the disk. */
async function pruneBackups(root, keep) {
  const base = resolve(root, ".canvas-backups");
  try {
    const entries = await readdir(base, { withFileTypes: true });
    const folders = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const info = await stat(join(base, entry.name));
      folders.push({ name: entry.name, time: info.mtimeMs });
    }
    folders.sort((a, b) => b.time - a.time);
    for (const folder of folders.slice(keep)) {
      await rm(join(base, folder.name), { recursive: true, force: true });
    }
  } catch {
    // No backups yet, or one is locked: leaving an extra folder is harmless.
  }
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

    // Only write what actually differs. It keeps the update quick, it means a
    // launcher the running process has open is not rewritten for nothing, and it
    // is how an edited file is noticed before it is replaced.
    const backupRoot = join(root, ".canvas-backups", `${manifest.version ?? "0.0.0"}-${Date.now()}`);
    let filesUpdated = 0;
    let filesBackedUp = 0;
    let filesSaved = 0;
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
          const currentBytes = readFileSync(current);
          if (currentBytes.equals(readFileSync(path))) return false;
          // The released file differs. Keep the copy that is about to be replaced:
          // it is the user's edit, and it is what a rollback puts back.
          const rescued = join(backupRoot, relative(source, path));
          mkdirSync(dirname(rescued), { recursive: true });
          copyFileSync(current, rescued);
          filesSaved += 1;
          if (!NO_BACKUP.has(name)) filesBackedUp += 1;
        } catch {
          // Not there yet, or unreadable: copy it.
        }
        filesUpdated += 1;
        return true;
      },
    });
    if (filesSaved > 0) await pruneBackups(root, 3);

    const after = await readFile(resolve(root, "package.json"), "utf8");

    return {
      version: String(incoming.version ?? latest ?? "0.0.0"),
      filesUpdated,
      filesBackedUp,
      backupDir: filesSaved > 0 ? relative(root, backupRoot) : "",
      backupPath: filesSaved > 0 ? backupRoot : "",
      dependenciesChanged: dependencies(before) !== dependencies(after),
    };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

