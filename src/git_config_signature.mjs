import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// A short fingerprint of everything that decides what `git rev-parse --show-toplevel`, `git remote` and the
// hooks path answer for a folder: the nearest .git entry, the repository (and worktree) config, the user's
// global configs and the system configs, plus the Git environment. Same fingerprint = same answer, so a
// caller may reuse its last answer without running Git again on the Hub's request loop (T-c1 L8).
// Not covered: files pulled in by an [include] of a config. Returns "" when the folder cannot be read.
const SYSTEM_CONFIGS = ["/etc/gitconfig", "/opt/homebrew/etc/gitconfig", "/usr/local/etc/gitconfig"];
const GIT_ENVIRONMENT = ["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_CEILING_DIRECTORIES", "GIT_CONFIG_GLOBAL", "GIT_CONFIG_SYSTEM", "GIT_CONFIG_NOSYSTEM", "GIT_CONFIG_COUNT", "HOME", "XDG_CONFIG_HOME"];

function fileStamp(filePath) {
  try {
    const stats = fs.statSync(filePath, { bigint: true });
    if (filePath === os.devNull && stats.isCharacterDevice()) return `${filePath}:null:${stats.dev}:${stats.ino}`;
    return `${filePath}:${stats.dev}:${stats.ino}:${stats.size}:${stats.mtimeNs}:${stats.ctimeNs}`;
  } catch (error) {
    return error?.code === "ENOENT" || error?.code === "ENOTDIR" ? `${filePath}:-` : null;
  }
}

export function gitConfigSignature(root) {
  const parts = GIT_ENVIRONMENT.map((name) => `${name}=${process.env[name] ?? ""}`);
  if (Number(process.env.GIT_CONFIG_COUNT) > 0) return "";
  const home = process.env.HOME || os.homedir();
  const globals = process.env.GIT_CONFIG_GLOBAL
    ? [process.env.GIT_CONFIG_GLOBAL]
    : [path.join(home, ".gitconfig"), path.join(process.env.XDG_CONFIG_HOME || path.join(home, ".config"), "git", "config")];
  const configs = [...globals, ...(process.env.GIT_CONFIG_SYSTEM ? [process.env.GIT_CONFIG_SYSTEM] : SYSTEM_CONFIGS)];
  let directory = path.resolve(root);
  while (true) {
    const dotGit = path.join(directory, ".git");
    let stats = null;
    try {
      stats = fs.lstatSync(dotGit, { bigint: true });
    } catch (error) {
      if (error?.code !== "ENOENT" && error?.code !== "ENOTDIR") return "";
    }
    if (stats) {
      if (stats.isDirectory()) {
        parts.push(`dir:${dotGit}:${stats.dev}:${stats.ino}`);
        configs.push(path.join(dotGit, "config"), path.join(dotGit, "config.worktree"), path.join(dotGit, "commondir"));
      } else {
        // A linked worktree: ".git" names its private Git folder, which names the shared one.
        let text = "";
        try { text = fs.readFileSync(dotGit, "utf8"); } catch { return ""; }
        parts.push(`file:${dotGit}:${stats.dev}:${stats.ino}:${stats.mtimeNs}:${text}`);
        const gitDirectory = path.resolve(directory, text.replace(/^gitdir:\s*/, "").trim());
        let common = gitDirectory;
        try { common = path.resolve(gitDirectory, fs.readFileSync(path.join(gitDirectory, "commondir"), "utf8").trim()); } catch {}
        configs.push(path.join(gitDirectory, "config.worktree"), path.join(gitDirectory, "commondir"), path.join(common, "config"));
      }
      break;
    }
    const parent = path.dirname(directory);
    if (parent === directory) { parts.push("no-git"); break; }
    directory = parent;
  }
  for (const config of configs) {
    const stamp = fileStamp(config);
    if (stamp === null) return "";
    parts.push(stamp);
  }
  return parts.join("\n");
}
