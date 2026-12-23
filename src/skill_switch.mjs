// Turn one skill on or off for one agent, in the agent's own settings: everywhere on this Mac, or in one project.
// Claude Code: "skillOverrides" (settings.json of every Claude Code folder that shares the same skills folder; a
// project's .claude/settings.local.json). Codex: [[skills.config]] of config.toml, for every project only: Codex 0.179
// does not obey such a rule in a project's own config. OpenCode: closed, no switch that works was found (1.18).
// A person's gesture only. One entry changes, as text; the result is parsed again and must differ by that entry alone.
// An error never quotes a settings file: these files can hold keys.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { parseTree } from "jsonc-parser";
import { claudeHome, claudeSettingsFiles, codexSkillRule, createContextInventoryReaders, expandProviderPath } from "./context_inventory.mjs";
import { sourceNames } from "./context_tools.mjs";
import { listContextProviderProfiles } from "./provider_profiles.mjs";
import { CHANGED, keepAndReplace, readFile, real, reason, refuse, tilde } from "./agent_disk.mjs";
import { parseToml } from "./toml_strict.mjs";

const AGENTS = ["claude-code", "codex", "opencode"];
const CLOSED = {
  codex: "Codex has one switch for each skill, for every project. It does not obey a switch kept in one project.",
  opencode: "OpenCode skills cannot be switched here yet. Change them in the settings of OpenCode.",
};

const isTable = (value) => Boolean(value && typeof value === "object" && !Array.isArray(value));

// ---------- Reading ----------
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

/** A folder Claude Code really uses, not a copy someone keeps beside it. The usual one keeps its account file outside. */
const isAccount = (folder) => path.basename(folder) === ".claude" || ["settings.json", ".claude.json"].some((name) => fs.lstatSync(path.join(folder, name), { throwIfNoEntry: false }));
/** The Claude Code folders of this Mac that read the same skills folder; the one in use first. */
function claudeFolders() {
  const main = claudeHome(), found = [main], skills = path.join(main, "skills"), shared = fs.existsSync(skills) ? real(skills) : "";
  let names = [];
  try { names = fs.readdirSync(os.homedir()).filter((name) => name.startsWith(".claude")).sort(); } catch { /* the main folder alone */ }
  for (const name of shared ? names : []) {
    const folder = path.join(os.homedir(), name), own = path.join(folder, "skills");
    if (!found.some((other) => real(other) === real(folder)) && fs.existsSync(own) && real(own) === shared && isAccount(folder)) found.push(folder);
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
/** One entry of "skillOverrides" set, or removed (state ""): the only bytes that change; a new one is written as its neighbour is. */
function withEntry(before, name, state) {
  const eol = before.includes("\r\n") ? "\r\n" : "\n", end = (node) => node.offset + node.length, cut = (from, to, text) => before.slice(0, from) + text + before.slice(to);
  // JSON keeps the last of two entries with the same name.
  const of = (object, key) => object.children.findLast((entry) => entry.children[0].value === key);
  const lead = (node) => { const space = before.slice(0, node.offset).match(/\s*$/)[0], line = space.lastIndexOf("\n"); return line < 0 ? space : eol + space.slice(line + 1); };
  const colon = (entry) => before.slice(end(entry.children[0]), entry.children[1].offset);
  const list = (entry, sign) => { const line = lead(entry), text = JSON.stringify(name) + sign + JSON.stringify(state); return line.startsWith(eol) ? "{" + line + line.slice(eol.length) + text + line + "}" : "{ " + text + " }"; };
  const top = parseTree(before), owner = of(top, "skillOverrides"), all = owner?.children[1], old = all && of(all, name), last = (all || top).children.at(-1);
  if (old && state) return cut(old.children[1].offset, end(old), JSON.stringify(state));
  if (old) {
    const at = all.children.indexOf(old);
    if (all.children.length === 1) return cut(all.offset, end(all), "{}");
    return at ? cut(end(all.children[at - 1]), end(old), "") : cut(old.offset, all.children[1].offset, "");
  }
  if (!last) return all ? cut(all.offset, end(all), list(owner, colon(owner))) : cut(top.offset, end(top), JSON.stringify({ skillOverrides: { [name]: state } }, null, 2).replaceAll("\n", eol));
  return cut(end(last), end(last), "," + lead(last) + (all ? JSON.stringify(name) + colon(last) + JSON.stringify(state) : '"skillOverrides"' + colon(last) + list(last, colon(last))));
}
/** state "" removes the entry. */
function changedJson(file, name, state) {
  if (entryOf(file, name) === (state || undefined)) return file.text;
  const expected = file.exists ? JSON.parse(file.text) : {};
  if (state) expected.skillOverrides = { ...expected.skillOverrides, [name]: state }; else delete expected.skillOverrides[name];
  const text = withEntry(file.exists ? file.text : "{}\n", name, state);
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
      keepAndReplace(file, text, { backup, rename });
      changed.push(file.name);
    } catch (error) {
      // The folder in use comes first: when it stays as it was, the others do too.
      if (file === level.files[0]) throw refuse(file.name + " was not changed: " + reason(error) + ". Nothing was written.", error.code === CHANGED ? "skill_settings_changed" : "skill_settings_not_written");
      failed.push({ folder: path.posix.dirname(file.name), error: reason(error) });
    }
  }
  return { state, changed, failed };
}
