import childProcess from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { isMainThread, workerData } from "node:worker_threads";

import { isStableGitQuestion } from "./git_answers.mjs";

// T-vitesse. What one read of a project looked at: every file, folder and Git repository, each with the signature it
// had just before it was read. The Hub keeps the answer and gives it again only while every signature still holds, so a
// kept answer is what a new read would give. Only the background workers trace: `traceFileReads()` wraps node:fs and
// node:child_process of the thread that calls it, and costs nothing while no trace is open.
const { lstatSync, statSync, readlinkSync, readdirSync, readFileSync, existsSync } = fs;
const MAX_DIGEST_BYTES = 1024 * 1024;
const MAX_REF_FOLDERS = 400;
// A file written this recently may be written again with the same time stamp.
const RACY_NS = 10_000_000n;
const open = new Set();

const emptyTrace = () => ({ sources: new Map(), written: new Set(), worktrees: new Set(), repositories: new Set(), opaque: false });
const digestOf = (value) => createHash("sha1").update(value).digest("base64");
const listing = (entries) => digestOf(entries.map((entry) => typeof entry === "string" ? entry
  : `${entry.name}\0${entry.isDirectory() ? "d" : entry.isSymbolicLink() ? "l" : "f"}`).sort().join("\n"));

function lookAt(file) {
  let link = "";
  try {
    let stats = lstatSync(file, { bigint: true, throwIfNoEntry: false });
    if (stats?.isSymbolicLink()) {
      link = readlinkSync(file) + "|";
      stats = statSync(file, { bigint: true, throwIfNoEntry: false });
    }
    return { link, stats, error: "" };
  } catch (error) {
    return { link, stats: null, error: error?.code === "ENOTDIR" ? "" : error?.code || "error" };
  }
}

/**
 * kind: "presence" (is it there, and what is it), "content" (a file and its stats), "folder" (the names it holds).
 * `seen`: what one check already looked at, per path.
 */
export function sourceSignature(kind, file, now = 0n, seen = null) {
  let found = seen?.get(file);
  if (!found) seen?.set(file, found = lookAt(file));
  found ||= lookAt(file);
  const { link, stats, error } = found;
  if (error) return link + "!" + error;
  if (!stats) return link + "-";
  const type = stats.isDirectory() ? "d" : stats.isFile() ? "f" : "o";
  if (kind === "presence") return link + type;
  if (file === os.devNull && stats.isCharacterDevice()) return `${link}null:${stats.dev}:${stats.ino}`;
  if (type === "d" && kind !== "folder") return `${link}d:${stats.dev}:${stats.ino}:${stats.mode}`;
  // No stamp can tell it: only its bytes and its rights will.
  if (now && now - stats.ctimeNs < RACY_NS) return `${link}${type}:::${stats.mode}:~::`;
  return `${link}${type}:${stats.dev}:${stats.ino}:${stats.mode}:${stats.size}:${stats.mtimeNs}:${stats.ctimeNs}`;
}

// What the bytes do not tell: a link or not, a file or a folder, and the rights.
const natureOf = (signature) => {
  const parts = signature.split(":");
  return parts.slice(0, -6).join(":") + ":" + parts.at(-4);
};

/** True while a source says what it said. A new stamp on the same bytes or the same names, with the same rights, is no change; it is noted. */
export function sourceHolds(source, seen = null) {
  const [kind, file, signature, digest] = source;
  const current = sourceSignature(kind, file, 0n, seen);
  if (current === signature) return true;
  if (!digest || current === "-" || natureOf(current) !== natureOf(signature)) return false;
  try {
    const now = digest[0] === "c" ? digestOf(readFileSync(file)) : listing(readdirSync(file, { withFileTypes: digest[0] === "t" }));
    if (digest.slice(1) !== now || sourceSignature(kind, file) !== current) return false;
  } catch {
    return false;
  }
  source[2] = current;
  return true;
}

const pathOf = (value) => {
  if (typeof value === "string") return path.resolve(value);
  if (Buffer.isBuffer(value)) return path.resolve(value.toString());
  if (value instanceof URL) try { return fileURLToPath(value); } catch {}
  return "";
};
// Who holds a lock now is no part of an answer.
const isLock = (file) => /\.lock(?:$|\.)/.test(path.basename(file));

function note(kind, file, digest = "") {
  if (!file || isLock(file)) return;
  const key = kind[0] + file;
  for (const trace of open) {
    const known = trace.sources.get(key);
    if (known) { if (digest && !known[3]) known[3] = digest; }
    else trace.sources.set(key, [kind, file, sourceSignature(kind, file, BigInt(Date.now()) * 1_000_000n), digest]);
  }
}

function noteWrite(file) {
  if (!file || isLock(file)) return;
  for (const trace of open) trace.written.add(file).add(path.dirname(file));
}

function gitFolders(cwd) {
  for (let folder = cwd; ; folder = path.dirname(folder)) {
    const dotGit = path.join(folder, ".git");
    note("presence", dotGit);
    const stats = lstatSync(dotGit, { throwIfNoEntry: false });
    if (stats) {
      let own = dotGit;
      if (stats.isFile()) {
        note("content", dotGit);
        own = path.resolve(folder, readFileSync(dotGit, "utf8").match(/^gitdir:\s*(.+)$/m)?.[1]?.trim() || ".git");
      }
      let common = own;
      try { common = path.resolve(own, readFileSync(path.join(own, "commondir"), "utf8").trim()); } catch {}
      return { top: folder, own, common };
    }
    if (path.dirname(folder) === folder) {
      // A bare repository, or no repository at all.
      return existsSync(path.join(cwd, "objects")) && existsSync(path.join(cwd, "HEAD")) ? { top: cwd, own: cwd, common: cwd } : null;
    }
  }
}

// What Git reads beside the work files: its index, its configuration, and what every branch points at.
function noteRepository(cwd) {
  const found = gitFolders(cwd);
  if (!found) return;
  const { top, own, common } = found;
  for (const name of ["HEAD", "index", "config.worktree"]) note("content", path.join(own, name));
  for (const name of ["config", "packed-refs", "shallow", "info/exclude"]) note("content", path.join(common, name));
  for (const file of [path.join(top, ".gitignore"), path.join(top, ".gitattributes"), path.join(os.homedir(), ".gitconfig"), path.join(os.homedir(), ".config/git/config"), path.join(os.homedir(), ".config/git/ignore")]) note("content", file);
  const queue = [path.join(common, "refs"), path.join(common, "reftable"), ...(own === common ? [] : [path.join(own, "refs")])];
  for (let index = 0; index < queue.length; index += 1) {
    if (index >= MAX_REF_FOLDERS) { for (const trace of open) trace.opaque = true; return; }
    note("folder", queue[index]);
    try { for (const entry of readdirSync(queue[index], { withFileTypes: true })) if (entry.isDirectory()) queue.push(path.join(queue[index], entry.name)); } catch {}
  }
}

/** The read that runs now used something its sources do not tell. */
export function neverKeepThisAnswer() { for (const trace of open) trace.opaque = true; }

/** Runs `read` (not a promise) outside the traces: its caller names what the answer depends on. */
export function withoutTrace(read) {
  const held = [...open];
  open.clear();
  try { return read(); } finally { for (const trace of held) open.add(trace); }
}

/** The answer depends on the names this folder holds, and on nothing else of it. */
export function noteFolderNames(file) {
  if (!open.size) return;
  note("folder", file);
  try { note("folder", file, "n" + listing(readdirSync(file))); } catch {}
}

/** The files that tell what Git answers for the repository of `cwd`, signed now. */
export function repositorySources(cwd) {
  const trace = emptyTrace();
  open.add(trace);
  try { noteRepository(path.resolve(cwd)); } finally { open.delete(trace); }
  return trace.opaque ? null : [...trace.sources.values()];
}

function noteCommand(command, args, options) {
  const program = path.basename(String(command));
  if (["ps", "sysctl"].includes(program)) return; // Who holds a lock: no part of an answer.
  if (program !== "git" || !Array.isArray(args)) { for (const trace of open) trace.opaque = true; return; }
  let cwd = path.resolve(options?.cwd ? pathOf(options.cwd) : process.cwd());
  let index = 0;
  for (; index < args.length && String(args[index]).startsWith("-"); index += 1) {
    if (args[index] === "-C") cwd = path.resolve(cwd, String(args[++index]));
    else if (args[index] === "-c") index += 1;
    else if (/^--(?:git-dir|work-tree)/.test(args[index])) for (const trace of open) trace.opaque = true;
  }
  const rest = args.slice(index + 1).map(String);
  const reads = args[index] === "status" || args[index] === "check-ignore" || args[index] === "diff" && !rest.includes("--cached") && !isStableGitQuestion([args[index], ...rest])
    || args[index] === "ls-files" && rest.some((item) => /^(?:-[a-z]*[omdk]|--(?:others|modified|deleted))/.test(item));
  for (const trace of open) {
    if (reads) trace.worktrees.add(cwd);
    if (trace.repositories.has(cwd)) continue;
    trace.repositories.add(cwd);
    noteRepository(cwd);
  }
}

function wrap(target, name, before, after = null) {
  const original = target?.[name];
  if (typeof original !== "function") return;
  const wrapped = function (...args) {
    if (!open.size) return original.apply(this, args);
    before(args);
    const value = original.apply(this, args);
    if (after) after(args, value);
    return value;
  };
  for (const key of Reflect.ownKeys(original)) {
    if (["length", "name", "prototype", "arguments", "caller"].includes(key)) continue;
    const descriptor = Object.getOwnPropertyDescriptor(original, key);
    // util.promisify(execFile) calls this one, not the function itself.
    if (key === promisify.custom) descriptor.value = (...args) => { if (open.size) before(args); return original[key](...args); };
    Object.defineProperty(wrapped, key, descriptor);
  }
  target[name] = wrapped;
}

let wrapped = false;
/** Wraps node:fs and node:child_process of this thread. Call it before any other module is loaded. */
export function traceFileReads() {
  if (wrapped) return;
  wrapped = true;
  const reads = (kind) => (args) => note(kind, pathOf(args[0]));
  const writes = (...places) => (args) => { for (const place of places) noteWrite(pathOf(args[place])); };
  const openFile = (args) => (/^r?s?$/.test(String(args[1] ?? "r")) || args[1] === 0 || typeof args[1] === "number" && !(args[1] & 3) ? note("content", pathOf(args[0])) : noteWrite(pathOf(args[0])));
  const folder = (args, entries) => {
    if (args[1]?.recursive) for (const trace of open) trace.opaque = true;
    else if (Array.isArray(entries) && !Buffer.isBuffer(entries[0])) note("folder", pathOf(args[0]), (typeof entries[0] === "string" || !entries.length && !args[1]?.withFileTypes ? "n" : "t") + listing(entries));
  };
  for (const [holder, suffix] of [[fs, "Sync"], [fs.promises, ""], [fs, ""]]) {
    for (const name of ["exists", "access", "realpath", "readlink"]) wrap(holder, name + suffix, reads("presence"));
    for (const name of ["stat", "lstat"]) wrap(holder, name + suffix, reads("content"));
    wrap(holder, "readFile" + suffix, reads("content"), suffix ? (args, data) => {
      if (typeof args[0] !== "number" && data.length <= MAX_DIGEST_BYTES && (Buffer.isBuffer(data) || /^utf-?8$/i.test(args[1]?.encoding || args[1]))) note("content", pathOf(args[0]), "c" + digestOf(data));
    } : null);
    wrap(holder, "open" + suffix, openFile);
    wrap(holder, "readdir" + suffix, reads("folder"), suffix ? folder : null);
    wrap(holder, "opendir" + suffix, reads("folder"));
    for (const name of ["writeFile", "appendFile", "unlink", "rm", "rmdir", "mkdir", "chmod", "utimes", "truncate"]) wrap(holder, name + suffix, writes(0));
    for (const name of ["rename", "link"]) wrap(holder, name + suffix, writes(0, 1));
    for (const name of ["symlink", "copyFile"]) wrap(holder, name + suffix, writes(1));
  }
  // realpath.native is a function of its own.
  for (const name of ["realpathSync", "realpath"]) wrap(fs[name], "native", reads("presence"));
  const command = (args) => noteCommand(args[0], args[1], Array.isArray(args[1]) ? args[2] : args[1]);
  for (const name of ["execFileSync", "spawnSync", "execFile", "spawn"]) wrap(childProcess, name, command);
  for (const name of ["execSync", "exec", "fork"]) wrap(childProcess, name, () => { for (const trace of open) trace.opaque = true; });
  syncBuiltinESMExports();
}

/**
 * Runs `read` and resolves { value, trace }. trace.sources: [kind, path, signature, digest]; trace.worktrees: folders
 * where Git compared the work files itself; trace.opaque: the read used something that no signature covers.
 */
export async function traceSources(read, { root = "", gitSources = null, opaque = false } = {}) {
  const trace = emptyTrace();
  trace.opaque = !wrapped || opaque;
  // The Hub ran `git status` for this read, just before it: these files were signed before that run.
  if (gitSources) {
    for (const source of gitSources) trace.sources.set(source[0][0] + source[1], source);
    trace.repositories.add(path.resolve(root));
    trace.worktrees.add(path.resolve(root));
  }
  open.add(trace);
  let value;
  try { value = await read(); } finally { open.delete(trace); }
  // What the read wrote itself (a snapshot of a Shared repository, for one) is signed as it left it.
  for (const source of trace.sources.values()) if (trace.written.has(source[1])) source[2] = sourceSignature(source[0], source[1]);
  return { value, trace: { sources: [...trace.sources.values()], worktrees: [...trace.worktrees], opaque: trace.opaque } };
}

// First import of the background worker: node:fs is wrapped before the modules that read with it are loaded.
if (!isMainThread && workerData?.persistent) traceFileReads();
