// The text of one agent file of this Mac that no project holds: a global CLAUDE.md, AGENTS.md or rule, a command, and the
// text files of a global skill. Only a path the inventory names is opened, and only an existing file: nothing is created,
// moved or deleted here. A file of a skill is looked for in the real folder of that skill and never outside it. Settings,
// keys and hidden files never pass. A plugin and what comes with an agent are read only.
// Writing is a person's gesture, with the fingerprint of the text it started from. An error never quotes a file.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CHANGED, fingerprint, keepAndReplace, readFile, real, reason, refuse, within } from "./agent_disk.mjs";
import { claudeHome, createContextInventoryReaders, expandProviderPath } from "./context_inventory.mjs";

const AGENTS = ["claude-code", "codex", "opencode"];
const MAX_BYTES = 750_000, MAX_FILES = 2_000, MAX_DEPTH = 8, MAX_PATH = 4_096;
const SETTINGS = /^(?:settings(?:\.[\w-]+)?\.json|config\.(?:toml|json|ya?ml|ini)|opencode\.jsonc?|\.?mcp\.json|hooks\.json|managed-settings\.json)$/i;
const KEY = /\.(?:pem|key|p8|p12|pfx|jks|keystore|kdbx|asc|gpg)$/i;
/** A data file named after what it keeps: password.txt, api-key.txt, cookies.json, service-account.json. A guide in Markdown stays open. */
const SECRET_NAME = /(?:^|[-_.])(?:passwords?|passwd|secrets?|credentials?|tokens?|cookies?|api[-_]?keys?|private[-_]?keys?|service[-_]?accounts?)(?:[-_.][\w.-]*)?\.(?:txt|json|ya?ml|toml|ini|cfg|conf|csv)$/i;

const missing = () => refuse("This file is not in the list of agent files.", "agent_file_not_found", 404);
const closed = () => refuse("Context Room does not open this file here: it is hidden, or it can hold settings or keys.", "agent_file_closed", 403);

/** A name that never passes, in any part of a path inside a skill. */
const isClosed = (rel, blocked) => blocked(rel) || rel.split("/").some((part) => part.startsWith(".")) || SETTINGS.test(path.basename(rel)) || SECRET_NAME.test(path.basename(rel)) || KEY.test(rel);
const slashes = (file) => file.split(path.sep).join("/");

/** The file a path names: { file, readOnly, skill } — skill = the real folder of the skill, for a file of one. */
function find(root, asked, { readers, blocked }) {
  if (typeof asked !== "string" || !/^(?:~\/|\/)/.test(asked) || asked.length > MAX_PATH || asked.includes("\0") || path.posix.normalize(asked) !== asked || asked.endsWith("/")) throw missing();
  const home = real(os.homedir()), wanted = asked[0] === "~" ? path.join(home, asked.slice(2)) : asked;
  const places = AGENTS.flatMap((agent) => readers.listProviderSkillFolders(root, root, agent)).filter((place) => place.scope === "device");
  const fixed = places.filter((place) => place.plugin || place.readOnly || path.basename(place.absolutePath) === ".system").map((place) => place.absolutePath);
  // A plugin that is turned off is a plugin still: a skill can be a link to it.
  const plugins = [path.join(claudeHome(), "plugins"), expandProviderPath("~/.codex/plugins", "codex")].map(real);
  const readOnly = (file) => [...fixed, ...plugins].some((folder) => within(folder, file)) || /\/\.(?:claude|codex)[^/]*\/plugins\//.test(file) || file.split(path.sep).includes(".system");
  /** An instruction, a rule or a command: one Markdown file; a link to it is followed, and stays a link. */
  const single = (file) => {
    const target = real(file), name = path.basename(target);
    if (!/\.(?:md|markdown)$/i.test(name) || isClosed(name, blocked)) throw closed();
    return { file, readOnly: readOnly(wanted) || readOnly(target), skill: "" };
  };
  for (const place of places) {
    if (!within(place.absolutePath, wanted) || wanted === place.absolutePath) continue;
    const [name, ...rest] = path.relative(place.absolutePath, wanted).split(path.sep), rel = rest.join("/");
    if (place.commands) {
      if (!rel && place.skills.some((skill) => skill + ".md" === name)) return single(wanted);
      continue;
    }
    if (!rel || !place.skills.includes(name)) continue;
    if (isClosed(rel, blocked)) throw closed();
    const skill = real(path.join(place.absolutePath, name)), target = real(wanted);
    // A skill that is a link to the home folder, or to the folder that holds the skills, would open all of it.
    if (within(skill, home) || within(skill, place.absolutePath)) throw closed();
    if (!fs.existsSync(wanted)) throw missing();
    if (!within(skill, target)) throw refuse("This file is a link that leaves its skill.", "agent_file_outside", 403);
    if (isClosed(slashes(path.relative(skill, target)), blocked)) throw closed();
    return { file: wanted, readOnly: readOnly(wanted) || readOnly(target), skill, main: rel === "SKILL.md" };
  }
  for (const agent of AGENTS) {
    const listed = readers.listProviderInstructions(root, root, agent, readers.readProviderRuntime(agent, root) || {});
    const found = listed.find(({ startupContext: own }) => own.source === "global" && (own.displayPath === asked || own.absolutePath === wanted));
    if (found) return single(found.startupContext.absolutePath);
  }
  throw missing();
}

/** The files of a skill, as paths in it: no hidden, closed or outside file; a link to a folder is not followed. */
function filesOf(skill, blocked) {
  const found = [];
  let seen = 0;
  const walk = (folder, rel, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1); } catch { return; }
    for (const entry of entries) {
      if ((seen += 1) > MAX_FILES) return;
      const own = rel + entry.name, file = path.join(folder, entry.name);
      if (entry.isDirectory()) { if (!entry.name.startsWith(".") && entry.name !== "node_modules" && depth < MAX_DEPTH) walk(file, own + "/", depth + 1); continue; }
      if (isClosed(own, blocked)) continue;
      if (entry.isSymbolicLink()) {
        const target = real(file);
        try { if (!within(skill, target) || isClosed(slashes(path.relative(skill, target)), blocked) || !fs.statSync(target).isFile()) continue; } catch { continue; }
      } else if (!entry.isFile()) continue;
      found.push(own);
    }
  };
  walk(skill, "", 0);
  return found;
}

function open(place) {
  const own = readFile(place.file, { root: place.skill, max: MAX_BYTES });
  if (!own.exists && !own.problem) throw missing();
  if (own.problem || own.text.includes("\0")) throw refuse(own.problem || own.name + " is not a text file.", "agent_file_unreadable", /too large/.test(own.problem) ? 413 : 422);
  return own;
}
const answer = (asked, stats, hash) => ({ path: asked, exists: true, contentHash: hash, updatedAt: stats.mtime.toISOString(), bytes: stats.size });

/** { path, exists, content, contentHash, updatedAt, bytes, readOnly }; the SKILL.md of a skill also brings files, the names beside it. */
export function readAgentFile(root, asked, { readers = createContextInventoryReaders(), blocked }) {
  const place = find(root, asked, { readers, blocked }), own = open(place);
  return { ...answer(asked, own.stats, own.hash), content: own.text, readOnly: place.readOnly, ...(place.main ? { files: filesOf(place.skill, blocked) } : {}) };
}

/**
 * One gesture: { path, content, expectedContentHash }. check(path, content) throws when the text cannot be kept.
 * backup(name, bytes) keeps a copy of the file before Context Room changes it for the first time.
 */
export function saveAgentFile(root, body, { readers = createContextInventoryReaders(), blocked, check, backup, rename }) {
  const { path: asked, content, expectedContentHash } = body && typeof body === "object" ? body : {};
  if (typeof content !== "string" || typeof expectedContentHash !== "string" || !expectedContentHash) throw refuse("path, content and expectedContentHash are required", "agent_file_invalid", 400);
  const place = find(root, asked, { readers, blocked });
  if (place.readOnly) throw refuse("This file comes from a plugin or with the agent. It is read only here.", "agent_file_read_only", 403);
  if (Buffer.byteLength(content) > MAX_BYTES) throw refuse("This text is too large. Nothing was written.", "agent_file_too_large", 413);
  if (content.includes("\0") || Buffer.from(content).toString() !== content) throw refuse("This is not a text. Nothing was written.", "agent_file_invalid", 400);
  const own = open(place), stale = () => refuse("The file changed on the disk. Nothing was written.", "file_revision_conflict");
  if (own.hash !== expectedContentHash) throw stale();
  if (content !== own.text) {
    try { check(asked, content); } catch { throw refuse("This text has conflict marks, or is not valid JSON. Nothing was written.", "agent_file_invalid", 400); }
    try { keepAndReplace(own, content, { backup, rename }); } catch (error) {
      throw error.code === CHANGED ? stale() : refuse("The file was not changed: " + reason(error) + ".", "agent_file_not_written");
    }
  }
  return answer(asked, fs.statSync(own.target), fingerprint(content));
}
