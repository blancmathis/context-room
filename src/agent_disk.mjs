// One file of an agent on this Mac, read and replaced without surprise: shared by the switches of the skills
// (skill_switch.mjs) and by the text of the global files (agent_files.mjs). An error never quotes the file.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";

/** The code of a file that is no longer the one that was read. */
export const CHANGED = "agent_file_changed";
const MAX_BYTES = 4 * 1024 * 1024;
const STALE_MS = 60_000;
const LEFTOVER = /^\..+\.context-room-\d+-[0-9a-f]{12}\.tmp$/;

export const refuse = (message, code, statusCode = 409) => Object.assign(new Error(message), { statusCode, code, expose: true });
export const fingerprint = (bytes) => createHash("sha256").update(bytes).digest("hex");
/** The path as the disk itself writes it: two spellings of one name (case, old letters) give the same answer. */
export const real = (file) => { try { return fs.realpathSync.native(file); } catch { return path.resolve(file); } };
export const within = (root, file) => file === root || file.startsWith(root + path.sep);
export const tilde = (file) => within(os.homedir(), file) ? "~" + file.slice(os.homedir().length) : file;

/** A stop between the two steps of a new file leaves our own second name beside it: that name goes. */
function alone(file, handle) {
  const folder = path.dirname(file), { dev, ino } = fs.fstatSync(handle);
  for (const name of fs.readdirSync(folder)) if (LEFTOVER.test(name)) try { const own = fs.lstatSync(path.join(folder, name)); if (own.dev === dev && own.ino === ino) fs.unlinkSync(path.join(folder, name)); } catch { /* gone already */ }
  return fs.fstatSync(handle).nlink === 1;
}

/** A file as it is on the disk: { name, target, exists, hash, text, problem }. Nothing is created. */
export function readFile(file, { root = "", max = MAX_BYTES } = {}) {
  const own = { name: tilde(file), target: file, exists: false, hash: "", text: "", problem: "" };
  const bad = (problem) => ({ ...own, problem: own.name + " " + problem });
  let link;
  try { link = fs.lstatSync(file); } catch (error) {
    if (error.code !== "ENOENT") return bad("cannot be read.");
    // The folder can be missing too: the nearest one that exists tells where the file would be made.
    let folder = path.dirname(file), missing = [path.basename(file)];
    while (!fs.existsSync(folder) && path.dirname(folder) !== folder) { missing.unshift(path.basename(folder)); folder = path.dirname(folder); }
    own.target = path.join(real(folder), ...missing);
    return root && !within(real(root), own.target) ? bad("is outside the project.") : own;
  }
  try { own.target = fs.realpathSync.native(file); } catch { return bad("is a link to a file that is missing."); }
  if (root && !within(real(root), own.target)) return bad("is outside the project.");
  let handle;
  try {
    handle = fs.openSync(own.target, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const stats = fs.fstatSync(handle);
    if (!stats.isFile()) return bad("is not a file.");
    if (stats.nlink > 1 && !alone(own.target, handle)) return bad("has more than one hard link.");
    if (stats.size > max) return bad("is too large.");
    const bytes = fs.readFileSync(handle);
    Object.assign(own, { exists: true, link: link.isSymbolicLink(), stats, bytes, hash: fingerprint(bytes) });
    try { own.text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); } catch { return bad("is not UTF-8 text."); }
    return own;
  } catch { return bad("cannot be read."); } finally { if (handle !== undefined) fs.closeSync(handle); }
}

// ---------- Writing ----------
export const reason = (error) => error.expose ? error.message : ["EACCES", "EPERM", "EROFS"].includes(error.code) ? "it is read only" : error.code === "ENOSPC" ? "the disk is full" : "it could not be written";

/** On a Mac, only cp takes the access list and the extended attributes along. */
function copyWhole(from, to) {
  if (process.platform === "darwin") try { return void execFileSync("/bin/cp", ["-p", from, to], { stdio: "ignore", timeout: 5000 }); } catch { fs.rmSync(to, { force: true }); }
  fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
}

/** All or nothing: a new file beside the old one takes its place in one step. The file keeps its rights, a link stays a link. */
function replaceFile(file, text, { rename = fs.renameSync } = {}) {
  const folder = path.dirname(file.target), temp = path.join(folder, "." + path.basename(file.target) + ".context-room-" + process.pid + "-" + randomBytes(6).toString("hex") + ".tmp");
  if (file.exists) fs.accessSync(file.target, fs.constants.W_OK); else fs.mkdirSync(folder, { recursive: true });
  for (const name of fs.readdirSync(folder)) {
    // What a Hub stopped in the middle of a change left behind.
    if (LEFTOVER.test(name)) try { if (Date.now() - fs.lstatSync(path.join(folder, name)).mtimeMs > STALE_MS) fs.unlinkSync(path.join(folder, name)); } catch { /* another time */ }
  }
  try {
    // A copy of the file first: its access list and its extended attributes come along.
    if (file.exists) copyWhole(file.target, temp);
    const handle = fs.openSync(temp, file.exists ? "r+" : "wx", 0o600);
    try {
      if (file.exists) fs.ftruncateSync(handle);
      fs.writeFileSync(handle, text);
      if (file.exists) {
        const made = fs.fstatSync(handle);
        if (made.uid !== file.stats.uid) throw Object.assign(new Error("owner"), { code: "EPERM" });
        if (made.gid !== file.stats.gid) try { fs.fchownSync(handle, made.uid, file.stats.gid); } catch { /* a group this person is not in */ }
        fs.fchmodSync(handle, file.stats.mode & 0o777);
      }
      fs.fsyncSync(handle);
    } finally { fs.closeSync(handle); }
    if (file.exists) {
      if (fs.realpathSync.native(file.target) !== file.target || fingerprint(fs.readFileSync(file.target)) !== file.hash) throw refuse("it changed on the disk", CHANGED);
      rename(temp, file.target);
    } else {
      // Never over a file that appeared meanwhile.
      try { fs.linkSync(temp, file.target); } catch (error) { throw error.code === "EEXIST" ? refuse("it changed on the disk", CHANGED) : error; }
      try { fs.unlinkSync(temp); } catch { /* a reader removed it */ }
    }
  } catch (error) { try { fs.unlinkSync(temp); } catch { /* moved already */ } throw error; }
  try { const own = fs.openSync(folder, "r"); try { fs.fsyncSync(own); } finally { fs.closeSync(own); } } catch { /* the change is made */ }
}

/** A copy of a settings file, that can hold keys: in a private folder of the Hub, never in a project. */
export function keepPrivateCopy(folder, name, bytes) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-") + "-" + randomBytes(2).toString("hex"), file = path.join(folder, stamp, name.replace(/^~/, "home").replace(/^\/+/, "absolute/"));
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, bytes, { flag: "wx", mode: 0o600 });
  return file;
}

/** What this Hub wrote last in each file: the copy of the original is already made. */
const written = new Map();
/** backup(name, bytes) keeps a copy of a file before Context Room changes it for the first time. */
export function keepAndReplace(file, text, { backup, rename } = {}) {
  if (file.exists && written.get(file.target) !== file.hash) backup(file.name, file.bytes);
  replaceFile(file, text, { rename });
  written.set(file.target, fingerprint(text));
}
