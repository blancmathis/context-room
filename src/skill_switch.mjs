// Turn one skill on or off for one agent, in the agent's own settings: everywhere on this Mac, or in one project.
// Claude Code: "skillOverrides" (settings.json of every Claude Code folder that shares the same skills folder; a
// project's .claude/settings.local.json). Codex: [[skills.config]] of config.toml, for every project only: Codex 0.179
// does not obey such a rule in a project's own config. OpenCode: closed, no switch that works was found (1.18).
// A person's gesture only. One entry changes, as text; the result is parsed again and must differ by that entry alone.
// An error never quotes a settings file: these files can hold keys.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { applyEdits, modify } from "jsonc-parser";
import { claudeHome, claudeSettingsFiles, codexSkillRule, createContextInventoryReaders, expandProviderPath } from "./context_inventory.mjs";
import { sourceNames } from "./context_tools.mjs";
import { listContextProviderProfiles } from "./provider_profiles.mjs";
import { parseToml } from "./toml_strict.mjs";

const AGENTS = ["claude-code", "codex", "opencode"];
const MAX_BYTES = 4 * 1024 * 1024;
const STALE_MS = 60_000;
const LEFTOVER = /^\.(?:settings\.json|settings\.local\.json|config\.toml)\.context-room-\d+-[0-9a-f]+\.tmp$/;
const CLOSED = {
  codex: "Codex has one switch for each skill, for every project. It does not obey a switch kept in one project.",
  opencode: "OpenCode has no switch that Context Room could prove. Change it in the settings of OpenCode.",
};

const refuse = (message, code, statusCode = 409) => Object.assign(new Error(message), { statusCode, code, expose: true });
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const real = (file) => { try { return fs.realpathSync(file); } catch { return path.resolve(file); } };
const within = (root, file) => file === root || file.startsWith(root + path.sep);
const isTable = (value) => Boolean(value && typeof value === "object" && !Array.isArray(value));
const tilde = (file) => within(os.homedir(), file) ? "~" + file.slice(os.homedir().length) : file;

// ---------- Reading ----------
/** A settings file as it is on the disk: { name, target, exists, hash, text, problem }. Nothing is created. */
function readFile(file, { root = "" } = {}) {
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
  try { own.target = fs.realpathSync(file); } catch { return bad("is a link to a file that is missing."); }
  if (root && !within(real(root), own.target)) return bad("is outside the project.");
  let handle;
  try {
    handle = fs.openSync(own.target, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const stats = fs.fstatSync(handle);
    if (!stats.isFile()) return bad("is not a file.");
    if (stats.nlink > 1) return bad("has more than one hard link.");
    if (stats.size > MAX_BYTES) return bad("is too large.");
    const bytes = fs.readFileSync(handle);
    Object.assign(own, { exists: true, link: link.isSymbolicLink(), stats, bytes, hash: sha(bytes) });
    try { own.text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); } catch { return bad("is not UTF-8 text."); }
    return own;
  } catch { return bad("cannot be read."); } finally { if (handle !== undefined) fs.closeSync(handle); }
}
function readJson(file, options) {
  const own = readFile(file, options);
  own.value = {};
  if (own.problem || !own.exists) return own;
  try { own.value = JSON.parse(own.text); } catch { return { ...own, value: {}, problem: own.name + " is not valid JSON." }; }
  if (!isTable(own.value)) return { ...own, value: {}, problem: own.name + " is not a JSON object." };
  if (own.value.skillOverrides !== undefined && !isTable(own.value.skillOverrides)) return { ...own, value: {}, problem: own.name + " has a skillOverrides that is not an object." };
  return own;
}
const codexRules = (value) => Array.isArray(value.skills?.config) ? value.skills.config : [];
function readCodex() {
  const own = readFile(expandProviderPath("~/.codex/config.toml", "codex"));
  own.value = {};
  if (own.problem || !own.exists) return own;
  try { own.value = parseToml(own.text).value; } catch (error) { return { ...own, value: {}, problem: own.name + " is not valid TOML" + (error.code === "toml_invalid" ? " (" + error.message + ")." : ".") }; }
  // Codex refuses its whole config when a rule has no "enabled".
  if (codexRules(own.value).some((rule) => !isTable(rule) || typeof rule.enabled !== "boolean")) return { ...own, value: {}, problem: own.name + " has a skill rule without enabled = true or false." };
  return own;
}

/** The Claude Code folders of this Mac that read the same skills folder; the one in use first. */
function claudeFolders() {
  const main = claudeHome(), found = [main], skills = path.join(main, "skills"), shared = fs.existsSync(skills) ? real(skills) : "";
  let names = [];
  try { names = fs.readdirSync(os.homedir()).filter((name) => name.startsWith(".claude")).sort(); } catch { /* the main folder alone */ }
  for (const name of shared ? names : []) {
    const folder = path.join(os.homedir(), name), own = path.join(folder, "skills");
    if (!found.some((other) => real(other) === real(folder)) && fs.existsSync(own) && real(own) === shared) found.push(folder);
  }
  return found;
}
const entryOf = (file, name) => isTable(file.value.skillOverrides) && Object.hasOwn(file.value.skillOverrides, name) ? file.value.skillOverrides[name] : undefined;
/** The word on screen for an entry; absent = on. Claude Code also knows "name-only" and "user-invocable-only": shown, never changed. */
const stateOf = (entry) => entry === undefined ? "on" : typeof entry === "string" ? entry.slice(0, 40) : "unknown";
const plain = (state) => state === "on" || state === "off";

const SCOPES = { global: (item) => item.scope === "device", project: () => true };
/**
 * What one agent has at one level: { closed, problem, folders, files, skills }. closed: no switch at this level.
 * problem: a settings file that stops every switch of the level. files: what the switch writes, with the fingerprint a
 * gesture must send back. skills: { folder, name, source, state, own, closed, states }, own = an entry at this very
 * level, states = one per Claude Code folder when they differ, source = as skillAndMcpLevels writes it.
 */
function readLevel(root, agent, scope, readers) {
  const shown = sourceNames(root);
  const level = { closed: agent === "opencode" || (agent === "codex" && scope === "project") ? CLOSED[agent] : "", problem: "", folders: [], files: [], skills: [] };
  let look = () => ({ state: "on" }), layers = [];
  if (agent === "claude-code") {
    const homes = claudeFolders().map((folder) => ({ name: tilde(folder), file: readJson(path.join(folder, "settings.json")) }));
    const [, shared, local, managed] = claudeSettingsFiles(root), policy = readJson(managed);
    const everywhere = homes.map((home) => home.file).filter((file, i, all) => all.findIndex((other) => other.target === file.target) === i);
    const project = scope === "project" ? [readJson(shared, { root }), readJson(local, { root })] : [];
    level.folders = homes.map((home) => home.name);
    level.files = scope === "project" ? [project[1]] : everywhere;
    layers = [...everywhere, ...project];
    look = (name) => {
      const forced = entryOf(policy, name);
      if (forced !== undefined) return { state: stateOf(forced), closed: "This is set by your organization." };
      const below = everywhere.map((file) => stateOf(entryOf(file, name))), [team, mine] = project.map((file) => entryOf(file, name));
      const lower = team === undefined ? below : [stateOf(team)], differ = lower.some((state) => state !== lower[0]);
      const state = mine === undefined ? lower[0] : stateOf(mine), odd = [...lower, state].find((one) => !plain(one));
      return { state, lower, own: mine !== undefined, ...(differ && mine === undefined ? { states: homes.map((home) => stateOf(entryOf(home.file, name))) } : {}),
        closed: odd ? "It is set to “" + odd + "” in the settings of Claude Code. Context Room keeps it as it is." : "" };
    };
  }
  if (agent === "codex") {
    const config = readCodex();
    layers = [config];
    level.files = scope === "global" ? [config] : [];
    look = (name, file) => ({ state: codexSkillRule(codexRules(config.value), name, file)?.enabled === false ? "off" : "on" });
  }
  level.problem = layers.find((file) => file.problem)?.problem || "";
  for (const place of readers.listProviderSkillFolders(root, root, agent).filter(SCOPES[scope])) {
    for (const name of place.skills) {
      const file = path.join(place.absolutePath, name, "SKILL.md"), found = place.commands ? { state: "on" } : look(name, file);
      const fixed = place.plugin ? "This skill comes from a plugin. Turn off the plugin to turn it off." : place.commands ? "This is a command. It has no switch."
        : /\/\.system$/.test(place.absolutePath) ? "This skill comes with Codex." : "";
      const own = place.commands ? path.join(place.absolutePath, name + ".md") : file;
      level.skills.push({ folder: shown(place.absolutePath), name, file, source: shown(own), key: (place.scope === "device") + real(own), own: false, ...found, closed: fixed || found.closed || "" });
    }
  }
  return level;
}

/** Every switch of a project, for the screen: { agents: { <agent>: { global, project } } }. */
export function skillSwitches(root, { readers = createContextInventoryReaders() } = {}) {
  // A file that several folders lead to has one row in the lists, under the first path found.
  const first = new Map(), levels = AGENTS.map((agent) => [agent, readLevel(root, agent, "global", readers), readLevel(root, agent, "project", readers)]);
  for (const { id } of listContextProviderProfiles()) for (const skill of levels.find(([agent]) => agent === id)?.[2].skills || []) if (!first.has(skill.key)) first.set(skill.key, skill.source);
  const open = ({ files, skills, ...level }) => ({ ...level, files: Object.fromEntries(files.map((file) => [file.name, file.hash])), skills: skills.map(({ file, lower, key, ...skill }) => ({ ...skill, source: first.get(key) || skill.source })) });
  return { agents: Object.fromEntries(levels.map(([agent, global, project]) => [agent, { global: open(global), project: open(project) }])) };
}

// ---------- The text of one change ----------
const UNSAFE = (file) => refuse(file.name + " cannot be changed safely. Nothing was written.", "skill_settings_unsafe");
/** state "" removes the entry. */
function changedJson(file, name, state) {
  if (entryOf(file, name) === (state || undefined)) return file.text;
  const expected = file.exists ? JSON.parse(file.text) : {}, before = file.exists ? file.text : "{}\n";
  if (state) expected.skillOverrides = { ...expected.skillOverrides, [name]: state }; else delete expected.skillOverrides[name];
  const indent = before.match(/\n([ \t]+)\S/)?.[1] || "  ", eol = before.includes("\r\n") ? "\r\n" : "\n";
  // A list written on one line stays on one line; else the new entry takes the indent of the file.
  const formattingOptions = /"skillOverrides"\s*:\s*\{[^\n{}]*\S[^\n{}]*\}/.test(before) ? undefined : { insertSpaces: indent[0] !== "\t", tabSize: indent[0] === "\t" ? 1 : indent.length, eol };
  const text = applyEdits(before, modify(before, ["skillOverrides", name], state || undefined, { formattingOptions }));
  let after;
  try { after = JSON.parse(text); } catch { throw UNSAFE(file); }
  if (!isDeepStrictEqual(after, expected)) throw UNSAFE(file);
  return text;
}
function changedToml(file, name, skillFile, on) {
  const before = parseToml(file.text), rules = codexRules(before.value), rule = codexSkillRule(rules, name, skillFile);
  if ((rule ? rule.enabled : true) === on) return file.text;
  let text;
  if (rule?.path) {
    // Its rule is there already: one word changes. An inline list has no block of its own, so it is not touched.
    const blocks = before.blocks.filter((block) => block.array && block.path.join("\n") === "skills\nconfig");
    const place = blocks.length === rules.length && blocks[rules.indexOf(rule)].entries.find((entry) => entry.path.join("\n") === "enabled");
    if (!place) throw UNSAFE(file);
    text = file.text.slice(0, place.start) + on + file.text.slice(place.end);
    rule.enabled = on;
  } else {
    const eol = file.text.includes("\r\n") ? "\r\n" : "\n", gap = !file.text ? "" : /\n$/.test(file.text) ? eol : eol + eol;
    text = file.text + gap + ["[[skills.config]]", "path = " + JSON.stringify(skillFile), "enabled = " + on, ""].join(eol);
    const added = Object.assign(Object.create(null), { path: skillFile, enabled: on });
    if (rules.length) rules.push(added); else (before.value.skills ||= Object.create(null)).config = [added];
  }
  let after;
  try { after = parseToml(text).value; } catch { throw UNSAFE(file); }
  if (!isDeepStrictEqual(after, before.value)) throw UNSAFE(file);
  return text;
}

// ---------- Writing ----------
const reason = (error) => error.expose ? error.message : ["EACCES", "EPERM", "EROFS"].includes(error.code) ? "it is read only" : error.code === "ENOSPC" ? "the disk is full" : "it could not be written";
/** All or nothing: a new file beside the old one takes its place in one step. The file keeps its rights, a link stays a link. */
function replaceFile(file, text, { rename = fs.renameSync } = {}) {
  const folder = path.dirname(file.target), temp = path.join(folder, "." + path.basename(file.target) + ".context-room-" + process.pid + "-" + randomBytes(6).toString("hex") + ".tmp");
  if (file.exists) fs.accessSync(file.target, fs.constants.W_OK); else fs.mkdirSync(folder, { recursive: true });
  for (const name of fs.readdirSync(folder)) {
    // What a Hub stopped in the middle of a change left behind.
    if (LEFTOVER.test(name)) try { if (Date.now() - fs.lstatSync(path.join(folder, name)).mtimeMs > STALE_MS) fs.unlinkSync(path.join(folder, name)); } catch { /* another time */ }
  }
  const handle = fs.openSync(temp, "wx", 0o600);
  try {
    try {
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
      if (fs.realpathSync(file.target) !== file.target || sha(fs.readFileSync(file.target)) !== file.hash) throw refuse("it changed on the disk", "skill_settings_changed");
      rename(temp, file.target);
    } else {
      // Never over a file that appeared meanwhile.
      try { fs.linkSync(temp, file.target); } catch (error) { throw error.code === "EEXIST" ? refuse("it changed on the disk", "skill_settings_changed") : error; }
      fs.unlinkSync(temp);
    }
  } catch (error) { try { fs.unlinkSync(temp); } catch { /* moved already */ } throw error; }
  try { const own = fs.openSync(folder, "r"); try { fs.fsyncSync(own); } finally { fs.closeSync(own); } } catch { /* the change is made */ }
}

/** What this Hub wrote last in each file: the copy of the original is already made. */
const written = new Map();
/**
 * One gesture: { agent, scope, folder, skill, state: "on" | "off", expected: { <file>: <fingerprint> } }.
 * backup(name, bytes) keeps a copy of a file before Context Room changes it for the first time.
 * Resolves { state, changed, failed: [{ folder, error }] }; throws when nothing was written.
 */
export function switchSkill(root, body, { backup, readers = createContextInventoryReaders(), rename } = {}) {
  const { agent, scope, folder, skill: name, state, expected } = isTable(body) ? body : {};
  if (!AGENTS.includes(agent) || !Object.hasOwn(SCOPES, scope || "") || typeof folder !== "string" || typeof name !== "string" || !plain(state) || !isTable(expected)) throw refuse("agent, scope, folder, skill, state and expected are required", "skill_switch_invalid", 400);
  const level = readLevel(root, agent, scope, readers);
  if (level.closed) throw refuse(level.closed, "skill_switch_closed");
  const skill = level.skills.find((item) => item.folder === folder && item.name === name);
  if (!skill) throw refuse("This skill is not in the list of this agent any more.", "skill_not_found", 404);
  const names = Object.keys(expected);
  if (names.length !== level.files.length || level.files.some((file) => !Object.hasOwn(expected, file.name) || expected[file.name] !== file.hash)) throw refuse("The settings changed on the disk. Nothing was written.", "skill_settings_changed");
  if (level.problem) throw refuse(level.problem + " Nothing was written.", "skill_settings_unreadable");
  if (skill.closed) throw refuse(skill.closed, "skill_switch_closed");
  // An entry is kept only when it says something: "on" is the rule, unless a lower level turns the skill off.
  const entry = (scope === "project" ? skill.lower.every((one) => one === state) : state === "on") ? "" : state;
  const plan = level.files.map((file) => ({ file, text: agent === "codex" ? changedToml(file, name, skill.file, state === "on") : changedJson(file, name, entry) })).filter(({ file, text }) => text !== file.text);
  const changed = [], failed = [];
  for (const { file, text } of plan) {
    try {
      if (file.exists && written.get(file.target) !== file.hash) backup(file.name, file.bytes);
      replaceFile(file, text, { rename });
      written.set(file.target, sha(text));
      changed.push(file.name);
    } catch (error) {
      // The folder in use comes first: when it stays as it was, the others do too.
      if (file === level.files[0]) throw refuse(file.name + " was not changed: " + reason(error) + ". Nothing was written.", error.code === "skill_settings_changed" ? error.code : "skill_settings_not_written");
      failed.push({ folder: path.posix.dirname(file.name), error: reason(error) });
    }
  }
  return { state, changed, failed };
}
