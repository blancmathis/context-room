import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { listContextHubProjects } from "./context_hub.mjs";
import {
  buildAgentReviewQueue,
  buildDocQaReport,
  buildContextRoomDoctorReport,
  listMemoryFiles,
  listStartupContextFiles,
  listStartupHookFiles,
  listStartupSkillFolders,
  parseDocMetadata,
  readDocReviewState,
  readGitStatusEntries,
  readGlobalReviewLedger,
  readMemoryFile,
  withMemorySettingsScope,
  readMemoryWebappSettings,
} from "./context_room.mjs";
import { claudeInstructionMode, compareProviderVersions, contextProviderProfile } from "./provider_profiles.mjs";
import {
  listSharedProposals,
  readSharedMainRevision,
  readSharedProjectConnection,
  sharedContextStatus,
  sharedInstructionLocationsStatus,
  sharedSkillEffectiveProjection,
} from "./shared_context.mjs";

const PROVIDERS = new Set(["codex", "claude-code", "opencode"]);
const DOCUMENT_EXTENSIONS = new Set([".md", ".mdx", ".html"]);

function sha256(value = "") {
  return createHash("sha256").update(String(value)).digest("hex");
}

function stablePath(value) {
  const resolved = path.resolve(String(value || "."));
  try { return fs.realpathSync(resolved); } catch { return resolved; }
}

function unixPath(value = "") {
  return String(value || "").replaceAll(path.sep, "/").replace(/^\.\//, "");
}

function displayPath(value = "") {
  const absolute = stablePath(value);
  const home = stablePath(os.homedir());
  return absolute === home ? "~" : absolute.startsWith(`${home}${path.sep}`) ? `~/${unixPath(path.relative(home, absolute))}` : absolute;
}

function isWithin(root, candidate) {
  const relative = path.relative(stablePath(root), stablePath(candidate));
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative));
}

function folderChain(root, folder) {
  const resolvedRoot = stablePath(root);
  const resolvedFolder = stablePath(folder || root);
  if (!isWithin(resolvedRoot, resolvedFolder)) throw inventoryError("folder-outside-location", "The selected folder is outside the project location.", { root: resolvedRoot, folder: resolvedFolder });
  const directories = [];
  let current = resolvedFolder;
  while (true) {
    directories.unshift(current);
    if (current === resolvedRoot) break;
    current = path.dirname(current);
  }
  return directories;
}

function expandHome(value = "") {
  const text = String(value || "");
  if (text === "~") return os.homedir();
  if (text.startsWith("~/")) return path.join(os.homedir(), text.slice(2));
  return path.resolve(text);
}

function inventoryError(code, message, details = {}) {
  const error = new Error(message);
  error.code = code;
  error.details = details;
  return error;
}

function resourceIdForFile(absolutePath) {
  return `file://${stablePath(absolutePath)}`;
}

function resourceIdForShared(repository, gitPath) {
  return `git:${String(repository)}#${unixPath(gitPath)}`;
}

function coordinateId(coordinate) {
  return `coordinate:${coordinate.projectId}:${coordinate.locationId || "shared-only"}:${coordinate.provider}:${coordinate.folder}`;
}

function providersForFile(fileName = "", providerHint = "") {
  if (PROVIDERS.has(providerHint)) return [providerHint];
  if (/^AGENTS(?:\.override)?\.md$/i.test(fileName)) return ["codex", "opencode"];
  if (/^CLAUDE(?:\.local)?\.md$/i.test(fileName)) return ["claude-code", "opencode"];
  return ["all"];
}

function providerApplies(providers, selectedProvider) {
  return selectedProvider === "all" || providers.includes("all") || providers.includes(selectedProvider);
}

function reviewIndex(queue = []) {
  const index = new Map();
  for (const item of queue) {
    for (const candidate of [item.path, item.absolutePath, item.startupContext?.absolutePath, item.startupHook?.absolutePath]) {
      if (candidate) index.set(String(candidate), item);
    }
  }
  return index;
}

function currentVerifiedReview({ root, relPath, absolutePath, contentHash, reviewState, globalLedger }) {
  const local = reviewState?.reviews?.[relPath];
  if (local?.status === "verified" && local.contentHash === contentHash) return { ...local, current: true, source: "project-review" };
  for (const item of Object.values(globalLedger?.reviews || {})) {
    if (item?.status !== "verified" || item.contentHash !== contentHash) continue;
    if (item.absolutePath && stablePath(item.absolutePath) === stablePath(absolutePath)) return { ...item, current: true, source: "global-review" };
    if (item.root && item.relPath && stablePath(item.root) === stablePath(root) && unixPath(item.relPath) === relPath) return { ...item, current: true, source: "global-review" };
  }
  return null;
}

function normalizeHealthIssue(issue = {}, resources = []) {
  let resourceId = String(issue.resourceId || "");
  const absolutePath = issue.absolutePath || (issue.path && path.isAbsolute(issue.path) ? issue.path : "");
  if (!resourceId && absolutePath) resourceId = resourceIdForFile(absolutePath);
  if (!resourceId && issue.path) {
    const matches = resources.filter((resource) => resource.locator === issue.path || resource.metadata?.relativePath === issue.path);
    if (matches.length === 1) resourceId = matches[0].id;
  }
  return {
    ...issue,
    ...(resourceId ? { resourceId } : {}),
    scope: issue.scope || "project",
    provider: issue.provider || "all",
    ...(absolutePath ? { absolutePath: stablePath(absolutePath) } : {}),
  };
}

function defaultReadSharedDocuments(main, { projectId }) {
  if (!main?.checkout || !main?.revision || !projectId) return [];
  const prefix = `${main.repositoryConfig.projectsPath}/${projectId}/docs`;
  let names = "";
  try {
    names = execFileSync("git", ["ls-tree", "-r", "--name-only", main.revision, "--", prefix], {
      cwd: main.checkout,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 8 * 1024 * 1024,
    });
  } catch {
    return [];
  }
  return names.split("\n").filter(Boolean).filter((name) => DOCUMENT_EXTENSIONS.has(path.extname(name).toLowerCase())).flatMap((gitPath) => {
    try {
      const content = execFileSync("git", ["show", `${main.revision}:${gitPath}`], {
        cwd: main.checkout,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        maxBuffer: 8 * 1024 * 1024,
      });
      return [{ path: gitPath, content, contentHash: sha256(content), metadata: parseDocMetadata(content, gitPath) }];
    } catch {
      return [];
    }
  });
}

function directSkillNames(folder) {
  let entries = [];
  try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch { return []; }
  return entries.filter((entry) => !entry.name.startsWith(".")).flatMap((entry) => {
    if (entry.isDirectory() || entry.isSymbolicLink()) {
      const manifest = path.join(folder, entry.name, "SKILL.md");
      try { return fs.statSync(manifest).isFile() ? [entry.name] : []; } catch { return []; }
    }
    return [];
  }).sort((left, right) => left.localeCompare(right, "en"));
}

function readJsonFile(absolutePath) {
  try { return { exists: true, value: JSON.parse(fs.readFileSync(absolutePath, "utf8")) }; } catch (error) {
    return { exists: error?.code !== "ENOENT", value: null };
  }
}

function claudeCodeVersion() {
  const directories = [...String(process.env.PATH || "").split(path.delimiter), expandHome("~/.local/bin"), expandHome("~/.claude/local")];
  for (const directory of [...new Set(directories.filter(Boolean))]) {
    let real;
    try {
      const candidate = path.join(directory, "claude");
      if (!fs.statSync(candidate).isFile()) continue;
      real = fs.realpathSync(candidate);
    } catch { continue; }
    if (/^\d+\.\d+\.\d+$/.test(path.basename(real))) return { version: path.basename(real), source: displayPath(real) };
    let current = path.dirname(real);
    for (let depth = 0; depth < 4; depth++, current = path.dirname(current)) {
      const manifest = readJsonFile(path.join(current, "package.json")).value;
      if (manifest?.name === "@anthropic-ai/claude-code" && manifest.version) return { version: String(manifest.version), source: displayPath(path.join(current, "package.json")) };
    }
    return { version: "", source: displayPath(real) };
  }
  return { version: "", source: "" };
}

/** Claude Code reads CLAUDE_CONFIG_DIR in place of ~/.claude. */
export function claudeHome() {
  const configured = process.env.CLAUDE_CONFIG_DIR;
  return configured ? path.resolve(expandHome(configured)) : path.join(os.homedir(), ".claude");
}

export function expandProviderPath(value, provider) {
  const text = String(value || "");
  if (provider === "codex" && (text === "~/.codex" || text.startsWith("~/.codex/"))) return path.join(expandHome(process.env.CODEX_HOME || "~/.codex"), text.slice("~/.codex".length));
  if (provider === "claude-code" && (text === "~/.claude" || text.startsWith("~/.claude/"))) return path.join(claudeHome(), text.slice("~/.claude".length));
  return expandHome(text);
}

/** Claude Code settings layers, lowest to highest precedence. */
export function claudeSettingsFiles(root) {
  const managed = process.platform === "darwin" ? "/Library/Application Support/ClaudeCode/managed-settings.json" : "/etc/claude-code/managed-settings.json";
  return [path.join(claudeHome(), "settings.json"), path.join(root, ".claude", "settings.json"), path.join(root, ".claude", "settings.local.json"), managed];
}

export function claudeInstructionRuntime(root) {
  const options = {};
  const sources = [];
  for (const file of claudeSettingsFiles(root)) {
    // Claude Code reads this setting from the user and managed layers only, under cc-plugin-agents-md@builtin since
    // 2.1.285 (agents-md@builtin before); project and local settings do not change it, even when they do not parse
    // (audit lot 2, item 16).
    if (file !== claudeSettingsFiles(root)[0] && file !== claudeSettingsFiles(root)[3]) continue;
    const parsed = readJsonFile(file);
    if (!parsed.exists) continue;
    if (!parsed.value) return { mode: "", modeSource: displayPath(file), ...claudeCodeVersion() };
    const configured = parsed.value.pluginConfigs?.["cc-plugin-agents-md@builtin"]?.options || parsed.value.pluginConfigs?.["agents-md@builtin"]?.options;
    for (const key of ["instructionFiles", "projectInstructions"]) {
      if (configured && configured[key] !== undefined) {
        options[key] = configured[key];
        sources.push(displayPath(file));
      }
    }
  }
  return { mode: claudeInstructionMode(options), modeSource: sources.at(-1) || "default", ...claudeCodeVersion() };
}

function defaultReadProviderRuntime(provider, root) {
  return provider === "claude-code" ? claudeInstructionRuntime(root) : {};
}

function hasConditionalPaths(absolutePath) {
  try {
    const head = fs.readFileSync(absolutePath, "utf8").slice(0, 4096);
    const frontmatter = head.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    return Boolean(frontmatter && /^paths\s*:/m.test(frontmatter[1]));
  } catch { return false; }
}

/** Markdown files below one folder. A linked folder is followed once (Claude Code follows links in .claude/rules: audit lot 2, item 13). */
export function markdownFilesBelow(directory, seen = new Set()) {
  let real;
  try { real = fs.realpathSync(directory); } catch { return []; }
  if (seen.has(real) || seen.size > 200) return [];
  seen.add(real);
  let entries = [];
  try { entries = fs.readdirSync(directory, { withFileTypes: true }); } catch { return []; }
  return entries.filter((entry) => !entry.name.startsWith(".")).sort((left, right) => left.name.localeCompare(right.name, "en")).flatMap((entry) => {
    const absolutePath = path.join(directory, entry.name);
    let linkedDirectory = false;
    if (entry.isSymbolicLink()) { try { linkedDirectory = fs.statSync(absolutePath).isDirectory(); } catch {} }
    if (entry.isDirectory() || linkedDirectory) return markdownFilesBelow(absolutePath, seen);
    return entry.name.toLowerCase().endsWith(".md") ? [absolutePath] : [];
  });
}

/** Directories above the location root that Claude Code also walks, home excluded (its .claude folder is user scope). */
function ancestorsAboveRoot(root) {
  const home = stablePath(os.homedir());
  const directories = [];
  for (let current = path.dirname(stablePath(root)); current !== path.dirname(current); current = path.dirname(current)) {
    if (current !== home) directories.push(current);
  }
  return directories;
}

// "all" is the union of what each agent loads; shared files are deduplicated by the caller.
const CONCRETE_PROVIDERS = ["codex", "claude-code", "opencode"];

function defaultListProviderInstructions(root, folder, provider, runtime = {}) {
  if (provider === "all") return CONCRETE_PROVIDERS.flatMap((each) => defaultListProviderInstructions(root, folder, each, defaultReadProviderRuntime(each, root) || {}));
  const profile = contextProviderProfile(provider);
  const chain = folderChain(root, folder);
  const globalRoot = provider === "codex"
    ? expandHome(process.env.CODEX_HOME || "~/.codex")
    : provider === "claude-code"
      ? claudeHome()
      : expandHome("~/.config/opencode");
  const discovered = [];
  const add = (absolutePath, source, order, evidence, extra = {}) => {
    try { if (!fs.statSync(absolutePath).isFile()) return false; } catch { return false; }
    discovered.push({
      label: path.basename(absolutePath),
      startupContext: {
        absolutePath: stablePath(absolutePath),
        displayPath: displayPath(absolutePath),
        source,
        provider,
        profileOrder: order,
        activationProven: true,
        evidence,
        ...extra,
      },
    });
    return true;
  };
  for (const [index, fileName] of (profile.instructions?.globalFiles || []).entries()) {
    if (add(path.join(globalRoot, fileName), "global", index, { profile: provider, discovery: "provider-global-instructions" }) && profile.instructions?.onePerDirectory) break;
  }
  let order = discovered.length;
  const managedOnly = provider === "claude-code" && runtime.mode === "managed-only";
  for (const directory of chain) {
    for (const fileName of profile.instructions?.projectFiles || []) {
      const extra = managedOnly ? { inactiveReason: `Claude Code instructionFiles is managed-only (${runtime.modeSource}); project instructions are dropped.` } : {};
      if (add(path.join(directory, fileName), "provider-profile", order++, { profile: provider, discovery: "exact-instruction-chain", directory: stablePath(directory) }, extra) && profile.instructions?.onePerDirectory) break;
    }
  }
  if (provider !== "claude-code") return discovered;
  const rules = profile.instructions.rules;
  for (const [owner, source] of [[expandHome("~"), "global"], ...chain.map((item) => [item, "provider-profile"])]) {
    for (const absolutePath of markdownFilesBelow(source === "global" ? path.join(claudeHome(), "rules") : path.join(owner, rules.project))) {
      const conditional = hasConditionalPaths(absolutePath);
      add(absolutePath, source, order++, { profile: provider, discovery: "claude-rules", directory: stablePath(owner) }, conditional
        ? { activationProven: false, uncertainReason: "Rule has paths frontmatter: Claude Code loads it only when matching files are read." }
        : managedOnly && source !== "global" ? { inactiveReason: `Claude Code instructionFiles is managed-only (${runtime.modeSource}); project rules are dropped.` } : {});
    }
  }
  const fallback = profile.instructions.agentsFallback;
  const blocker = [...ancestorsAboveRoot(root).reverse(), ...chain].flatMap((directory) => fallback.blockedBy.map((fileName) => path.join(directory, fileName)))
    .find((candidate) => { try { return fs.statSync(candidate).isFile(); } catch { return false; } });
  const versionCheck = compareProviderVersions(runtime.version, fallback.since);
  const evidence = { profile: provider, discovery: "claude-agents-md-fallback", mode: runtime.mode || "unknown", modeSource: runtime.modeSource || "", version: runtime.version || "unknown", versionSource: runtime.source || "" };
  const state = !runtime.mode ? { activationProven: false, uncertainReason: `Claude Code settings could not be read (${runtime.modeSource}); AGENTS.md loading is unknown.` }
    : ["claude-md", "managed-only"].includes(runtime.mode) ? { inactiveReason: `Claude Code instructionFiles is ${runtime.mode} (${runtime.modeSource}); AGENTS.md is not loaded.` }
      : runtime.mode === "claude-md-or-agents-md" && blocker ? { inactiveReason: `Claude Code skips AGENTS.md because ${displayPath(blocker)} exists.` }
        : versionCheck === null ? { activationProven: false, uncertainReason: `Claude Code version is unknown; AGENTS.md loads only from ${fallback.since}.` }
          : versionCheck < 0 ? { inactiveReason: `Claude Code ${runtime.version} predates AGENTS.md loading (${fallback.since}).` }
            : {};
  for (const directory of chain) {
    for (const fileName of fallback.files) add(path.join(directory, fileName), "provider-profile", order++, { ...evidence, directory: stablePath(directory) }, state);
  }
  return discovered;
}

function exactProviderSkillLocations(provider, root, folder) {
  const chain = folderChain(root, folder);
  const profile = contextProviderProfile(provider);
  const global = [...(Array.isArray(profile.skills?.global) ? profile.skills.global : [profile.skills?.global].filter(Boolean)), ...(Array.isArray(profile.skills?.admin) ? profile.skills.admin : [profile.skills?.admin].filter(Boolean))].map((item) => expandProviderPath(item, provider));
  const projectLocations = Array.isArray(profile.skills?.project) ? profile.skills.project : [profile.skills?.project].filter(Boolean);
  if (provider === "claude-code") {
    // Skills synced from claude.ai (~/.claude/skills/synced) unless syncClaudeAiSkills is false (audit lot 2, item 15).
    const sync = claudeSettingsFiles(root).map((file) => readJsonFile(file).value?.syncClaudeAiSkills).filter((value) => typeof value === "boolean").at(-1);
    if (sync !== false) global.push(path.join(claudeHome(), "skills", "synced"));
  }
  const project = chain.flatMap((directory) => projectLocations.map((relative) => ({ directory, relative })));
  // A Git worktree without its own .claude/skills: Claude Code (2.1.277+) takes those of the main checkout (item 14).
  if (provider === "claude-code" && !fs.existsSync(path.join(root, ".claude", "skills"))) {
    const main = mainCheckoutOf(root);
    if (main) project.unshift({ directory: main, relative: ".claude/skills", fromMainCheckout: true });
  }
  return { global, project };
}

/** The main checkout of a linked Git worktree (its .git is a file "gitdir: …/.git/worktrees/<name>"); "" otherwise. */
export function mainCheckoutOf(root) {
  try {
    const marker = path.join(root, ".git");
    if (!fs.lstatSync(marker).isFile()) return "";
    const gitdir = path.resolve(root, fs.readFileSync(marker, "utf8").match(/^gitdir:\s*(.+)$/m)?.[1]?.trim() || "");
    const common = path.resolve(gitdir, fs.readFileSync(path.join(gitdir, "commondir"), "utf8").trim());
    if (path.basename(common) !== ".git") return "";
    const main = path.dirname(common);
    return stablePath(main) === stablePath(root) ? "" : main;
  } catch { return ""; }
}

/** Skills of the Claude Code plugins turned on in enabledPlugins (user, project, local, managed): { plugin, folder }. */
function claudePluginSkillFolders(root) {
  const enabled = {};
  for (const file of claudeSettingsFiles(root)) {
    const value = readJsonFile(file).value?.enabledPlugins;
    if (value && typeof value === "object" && !Array.isArray(value)) Object.assign(enabled, value);
  }
  const installed = readJsonFile(path.join(claudeHome(), "plugins", "installed_plugins.json")).value?.plugins || {};
  return Object.entries(enabled).filter(([, on]) => on === true).flatMap(([id]) => {
    const [plugin, marketplace = ""] = String(id).split("@");
    const records = [].concat(installed[id] || []).filter((item) => item && typeof item.installPath === "string");
    let install = records.at(-1)?.installPath || "";
    if (!install && plugin && marketplace) {
      const base = path.join(claudeHome(), "plugins", "cache", marketplace, plugin);
      try {
        const versions = fs.readdirSync(base, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => path.join(base, entry.name));
        install = versions.sort((left, right) => fs.statSync(left).mtimeMs - fs.statSync(right).mtimeMs).at(-1) || "";
      } catch {}
    }
    return install && plugin ? [{ plugin, folder: path.join(expandHome(install), "skills") }] : [];
  });
}

/** Custom commands (.claude/commands/*.md): Claude Code still loads them like skills. */
function commandNames(folder) {
  let entries = [];
  try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch { return []; }
  return entries.filter((entry) => !entry.name.startsWith(".") && entry.name.toLowerCase().endsWith(".md") && (entry.isFile() || entry.isSymbolicLink()))
    .map((entry) => entry.name.slice(0, -3)).sort((left, right) => left.localeCompare(right, "en"));
}

/** TOML basic or literal string, or a bare boolean, of one `key = value` line; undefined when the line is something else. */
function tomlScalar(line, key) {
  const match = String(line).match(new RegExp(`^\\s*${key}\\s*=\\s*(?:"((?:[^"\\\\]|\\\\.)*)"|'([^']*)'|(true|false))\\s*(?:#.*)?$`));
  if (!match) return undefined;
  if (match[3]) return match[3] === "true";
  if (match[2] !== undefined) return match[2];
  try { return JSON.parse(`"${match[1]}"`); } catch { return match[1]; }
}

/** `[[skills.config]]` rules of one Codex config.toml, in file order: `{ path, name, enabled }`. */
export function codexSkillConfigRules(content) {
  const rules = [];
  let rule = null;
  for (const line of String(content || "").split(/\r?\n/)) {
    const header = line.trim();
    if (/^\[/.test(header)) {
      rule = header.replace(/\s+/g, "") === "[[skills.config]]" ? {} : null;
      if (rule) rules.push(rule);
      continue;
    }
    if (!rule) continue;
    for (const key of ["path", "name", "enabled"]) {
      const value = tomlScalar(line, key);
      if (value !== undefined) rule[key] = value;
    }
  }
  return rules;
}

/** The name Codex knows a skill by: `name` at the head of its SKILL.md, else its folder. */
function codexSkillName(folderName, skillFile) {
  try {
    const head = fs.readFileSync(skillFile, "utf8").match(/^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---/)?.[1] || "";
    const [, double, single, plain] = head.match(/^name[ \t]*:[ \t]*(?:"([^"\r\n]*)"|'([^'\r\n]*)'|(.*?)(?:[ \t]#.*)?\r?$)/m) || [];
    return (double ?? single ?? plain ?? "").trim().replace(/\s+/g, " ") || folderName;
  } catch { return folderName; }
}

/** The `[[skills.config]]` rule that decides for one skill: the last one that names its SKILL.md or its name. */
export function codexSkillRule(rules, folderName, skillFile) {
  const own = stablePath(skillFile), name = rules.some((rule) => !rule.path && rule.name) ? codexSkillName(folderName, skillFile) : "";
  return rules.findLast((rule) => rule.path ? stablePath(expandHome(rule.path)) === own : Boolean(rule.name) && rule.name === name) || null;
}

/**
 * Skills a provider turns off without deleting them. Claude Code: `skillOverrides` { name: "off" } in its settings
 * layers (the highest layer wins). Codex: `[[skills.config]]` with `path` (SKILL.md) or `name` and `enabled = false`,
 * user config then project config; the last matching rule wins. Returns `(name, skillFile) => boolean` (true = off).
 */
export function providerSkillSwitch(provider, root) {
  if (provider === "claude-code") {
    const overrides = {};
    for (const file of claudeSettingsFiles(root)) {
      const value = readJsonFile(file).value?.skillOverrides;
      if (value && typeof value === "object" && !Array.isArray(value)) Object.assign(overrides, value);
    }
    return (name) => String(overrides[name] ?? "") === "off";
  }
  if (provider === "codex") {
    const rules = [path.join(expandHome(process.env.CODEX_HOME || "~/.codex"), "config.toml"), path.join(root, ".codex", "config.toml")]
      .flatMap((file) => { try { return codexSkillConfigRules(fs.readFileSync(file, "utf8")); } catch { return []; } })
      .filter((rule) => typeof rule.enabled === "boolean" && (rule.path || rule.name));
    if (!rules.length) return () => false;
    return (name, skillFile) => codexSkillRule(rules, name, skillFile)?.enabled === false;
  }
  return () => false;
}

function defaultListProviderSkillFolders(root, folder, provider) {
  if (provider === "all") return CONCRETE_PROVIDERS.flatMap((each) => defaultListProviderSkillFolders(root, folder, each));
  const locations = exactProviderSkillLocations(provider, root, folder);
  const isOff = providerSkillSwitch(provider, root);
  const candidates = [
    ...locations.global.map((absolutePath, index) => ({ absolutePath, scope: "device", subtree: ".", precedence: index })),
    ...locations.project.map((item, index) => ({
      absolutePath: path.join(item.directory, item.relative),
      scope: item.fromMainCheckout || stablePath(item.directory) === stablePath(root) ? "project" : "subtree",
      subtree: item.fromMainCheckout ? "." : unixPath(path.relative(root, item.directory)) || ".",
      precedence: locations.global.length + index,
      ...(item.fromMainCheckout ? { fromMainCheckout: true } : {}),
    })),
  ];
  if (provider === "claude-code") {
    // Plugin skills (/plugin:name) and custom commands (.claude/commands/*.md) load too (audit lot 2, item 15).
    for (const { plugin, folder: pluginFolder } of claudePluginSkillFolders(root)) candidates.push({ absolutePath: pluginFolder, scope: "device", subtree: ".", precedence: candidates.length, plugin });
    candidates.push({ absolutePath: path.join(claudeHome(), "commands"), scope: "device", subtree: ".", precedence: candidates.length, commands: true });
    for (const directory of folderChain(root, folder)) {
      candidates.push({ absolutePath: path.join(directory, ".claude", "commands"), scope: stablePath(directory) === stablePath(root) ? "project" : "subtree", subtree: unixPath(path.relative(root, directory)) || ".", precedence: candidates.length, commands: true });
    }
  }
  const seen = new Set();
  return candidates.flatMap((candidate) => {
    let absolutePath;
    try {
      if (!fs.statSync(candidate.absolutePath).isDirectory()) return [];
      absolutePath = stablePath(candidate.absolutePath);
      fs.accessSync(absolutePath, fs.constants.R_OK);
    } catch {
      return [];
    }
    if (seen.has(absolutePath)) return [];
    seen.add(absolutePath);
    const skills = candidate.commands ? commandNames(absolutePath) : directSkillNames(absolutePath);
    if (!skills.length) return [];
    const disabledSkills = skills.filter((name) => isOff(name, candidate.commands ? path.join(absolutePath, name + ".md") : path.join(absolutePath, name, "SKILL.md")));
    return [{
      absolutePath,
      displayPath: displayPath(absolutePath),
      ...(disabledSkills.length ? { disabledSkills } : {}),
      folderName: candidate.commands ? ".claude/commands" : candidate.plugin ? `plugin ${candidate.plugin}` : path.basename(path.dirname(absolutePath)) + "/" + path.basename(absolutePath),
      ...(candidate.plugin ? { plugin: candidate.plugin } : {}),
      ...(candidate.commands ? { commands: true } : {}),
      ...(candidate.fromMainCheckout ? { fromMainCheckout: true } : {}),
      skills,
      providers: [provider],
      source: "provider-profile",
      scope: candidate.scope,
      subtree: candidate.subtree,
      precedence: candidate.precedence,
      activationProven: true,
      evidence: { profile: provider, discovery: candidate.fromMainCheckout ? "worktree-main-checkout-skills" : candidate.plugin ? "enabled-plugin-skills" : candidate.commands ? "custom-commands" : "exact-skill-location" },
      readOnly: Boolean(candidate.plugin || candidate.fromMainCheckout),
    }];
  });
}

function objectHasConfiguredHooks(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value) && Object.values(value).some((item) => Array.isArray(item) ? item.length > 0 : Boolean(item)));
}

function defaultListProviderHookSources(root, _folder, provider) {
  if (provider === "all") return CONCRETE_PROVIDERS.flatMap((each) => defaultListProviderHookSources(root, _folder, each));
  const profile = contextProviderProfile(provider);
  const seen = new Set();
  const results = [];
  const configuredSources = Array.isArray(profile.hooks) ? profile.hooks : (profile.hooks?.sources || []);
  for (const configuredSource of configuredSources) {
    const [configuredPath, virtualSource = ""] = String(configuredSource).split(":", 2);
    const absolutePath = configuredPath.startsWith("~") ? expandProviderPath(configuredPath, provider) : path.join(root, configuredPath);
    let stats;
    try { stats = fs.statSync(absolutePath); } catch { continue; }
    if (virtualSource) {
      if (!stats.isFile()) continue;
      const candidate = stablePath(absolutePath);
      if (seen.has(candidate)) continue;
      seen.add(candidate);
      results.push({
        absolutePath: candidate,
        provider,
        source: "provider-profile",
        sourceLabel: `${profile.label} ${virtualSource}`,
        label: `${path.basename(candidate)} · ${virtualSource}`,
        executable: false,
        activationProven: false,
        evidence: null,
      });
      continue;
    }
    if (stats.isDirectory()) {
      let entries = [];
      try { entries = fs.readdirSync(absolutePath, { withFileTypes: true }); } catch { continue; }
      for (const entry of entries) {
        if ((!entry.isFile() && !entry.isSymbolicLink()) || entry.name.startsWith(".")) continue;
        const candidate = stablePath(path.join(absolutePath, entry.name));
        if (seen.has(candidate)) continue;
        seen.add(candidate);
        results.push({
          absolutePath: candidate,
          provider,
          source: "provider-profile",
          sourceLabel: `${profile.label} plugin directory`,
          label: entry.name,
          executable: Boolean(fs.statSync(candidate).mode & 0o111),
          activationProven: true,
          evidence: { profile: provider, configuredPath, discovery: "recognized-plugin-directory" },
        });
      }
      continue;
    }
    if (!stats.isFile()) continue;
    let parsed = null;
    try { parsed = JSON.parse(fs.readFileSync(absolutePath, "utf8")); } catch {}
    if (!objectHasConfiguredHooks(parsed?.hooks)) continue;
    const candidate = stablePath(absolutePath);
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    results.push({
      absolutePath: candidate,
      provider,
      source: "provider-profile",
      sourceLabel: `${profile.label} hook configuration`,
      label: path.basename(candidate),
      event: Object.keys(parsed.hooks).sort().join(", "),
      executable: false,
      activationProven: true,
      evidence: { profile: provider, configuredPath, discovery: "parsed-hooks-configuration" },
    });
  }
  return results;
}

export function createContextInventoryReaders(overrides = {}) {
  // The default review-queue reader builds a read-only report; the default
  // doctor reader reuses it. The inventory keeps only doctor issues, which do
  // not depend on that report, so the report is built once per inventory.
  // The doctor reader takes the report out: a readers object kept for several
  // inventories never serves a report from an earlier call, and keeps none.
  const queueReports = new Map();
  // T-c1 L7 F5: one `git status` serves both (0.8 s each on a large project such as Sillage).
  const readQueueReport = (root) => {
    const gitEntries = readGitStatusEntries(root);
    const report = buildDocQaReport(root, { readOnly: true, gitStatuses: gitEntries });
    queueReports.set(root, { report, gitEntries });
    return report;
  };
  const takeQueueReport = (root) => {
    const taken = queueReports.get(root);
    queueReports.delete(root);
    if (!taken) return {};
    return { docqa: taken.report, gitStatuses: new Map([...taken.gitEntries].map(([rel, entry]) => [rel, entry.status])) };
  };
  return Object.freeze({
    listProjects: (options) => listContextHubProjects({ ...options, readOnly: true }),
    readSettings: (root) => readMemoryWebappSettings(root),
    listInstructions: (root, settings) => listStartupContextFiles(root, settings),
    readProviderRuntime: (provider, root) => defaultReadProviderRuntime(provider, root),
    listProviderInstructions: (root, folder, provider, runtime) => defaultListProviderInstructions(root, folder, provider, runtime),
    listSkillFolders: (root, settings) => listStartupSkillFolders(root, settings),
    listProviderSkillFolders: (root, folder, provider) => defaultListProviderSkillFolders(root, folder, provider),
    listHooks: (root, settings) => listStartupHookFiles(root, settings),
    listProviderHookSources: (root, folder, provider) => defaultListProviderHookSources(root, folder, provider),
    listProviderMcpServers: (root, provider) => defaultListProviderMcpServers(root, provider),
    listDocuments: (root) => listMemoryFiles(root, { readOnly: true }),
    readDocument: (root, relPath) => readMemoryFile(root, relPath, { readOnly: true }),
    readReviewState: (root) => readDocReviewState(root, { readOnly: true }),
    readGlobalReviewLedger: (root) => readGlobalReviewLedger(root, { readOnly: true }),
    readReviewQueue: (root) => buildAgentReviewQueue(root, { readOnly: true, report: readQueueReport(root) }),
    readDoctor: (root) => buildContextRoomDoctorReport(root, { readOnly: true, ...takeQueueReport(root) }),
    readSharedConnection: (root) => readSharedProjectConnection(root),
    readSharedStatus: (root) => sharedContextStatus(root),
    verifySharedMain: (repository, options) => readSharedMainRevision(repository, options),
    readSharedDocuments: defaultReadSharedDocuments,
    readSharedSkills: (root, options) => sharedSkillEffectiveProjection(root, options),
    readSharedInstructions: (root, options) => sharedInstructionLocationsStatus(root, options),
    listProposals: (root, options) => listSharedProposals(root, options),
    ...overrides,
  });
}

function normalizeTarget(target, readers) {
  const source = typeof target === "string" ? { root: target } : (target || {});
  const root = source.root || source.location?.root || "";
  const resolvedRoot = root ? stablePath(root) : "";
  const projects = readers.listProjects({ refreshGit: false }) || [];
  const registered = projects.filter((item) => item.available !== false && resolvedRoot && stablePath(item.root) === resolvedRoot);
  const selected = registered[0] || null;
  const folderAbsolute = resolvedRoot
    ? stablePath(source.folderAbsolute || source.folder?.absolutePath || path.join(resolvedRoot, typeof source.folder === "string" ? source.folder : source.folder?.path || "."))
    : "";
  if (resolvedRoot) folderChain(resolvedRoot, folderAbsolute);
  const projectId = String(source.projectId || source.project?.id || selected?.logicalProjectId || selected?.id || source.shared?.projectId || "").trim();
  if (!projectId) throw inventoryError("context-target-missing", "Context inventory requires a project identity.");
  const locationId = String(source.locationId || source.location?.id || selected?.id || "").trim();
  return {
    root: resolvedRoot,
    projectId,
    locationId,
    folder: resolvedRoot ? (unixPath(path.relative(resolvedRoot, folderAbsolute)) || ".") : ".",
    folderAbsolute,
    sharedProjectId: String(source.sharedProjectId || source.project?.sharedProjectId || source.shared?.projectId || selected?.shared?.projectId || "").trim(),
    registered: Boolean(selected || source.registered),
    projects,
  };
}

function registeredTargetsFor(target, provider) {
  const selected = target.projects.find((item) => item.id === target.locationId);
  const registeredLogicalProjectId = selected?.logicalProjectId || target.projectId;
  const targets = target.projects.map((item) => ({
    projectId: item.logicalProjectId === registeredLogicalProjectId ? target.projectId : (item.logicalProjectId || item.id),
    locationId: item.id,
    folder: ".",
    provider,
  }));
  // An unregistered root is still the inspected target: its own applications stay in scope.
  if (target.locationId && !selected) targets.push({ projectId: target.projectId, locationId: target.locationId, folder: ".", provider });
  return targets;
}

function addResource(inventory, resource, application = null) {
  const existing = inventory.resourceIds.get(resource.id);
  if (!existing) {
    inventory.resourceIds.set(resource.id, resource);
    inventory.resources.push(resource);
  }
  if (application) {
    const applicationId = [resource.id, coordinateId(application.coordinate), application.scope || "project", application.destination || "", application.subtree || ""].join("\0");
    if (!inventory.applicationIds.has(applicationId)) {
      inventory.applicationIds.add(applicationId);
      inventory.applications.push({ ...application, resourceId: resource.id });
      inventory.relations.push({ from: resource.id, to: coordinateId(application.coordinate), type: "applies-to", evidence: application.evidence || null });
    }
  }
  return existing || resource;
}

/** Origin by install location only: the project and agent settings folders are the user's, provider-managed folders are the agent's. */
function classifyResourceOrigins(inventory, target) {
  const homes = [process.env.CODEX_HOME || "~/.codex", "~/.claude", claudeHome(), "~/.agents", "~/.config/opencode"].map((home) => stablePath(expandHome(home)));
  for (const resource of inventory.resources) {
    if (!["instruction", "skill", "hook"].includes(resource.kind) || String(resource.source || "").startsWith("shared")) continue;
    const absolutePath = resource.metadata?.absolutePath ? stablePath(resource.metadata.absolutePath) : "";
    if (!absolutePath) continue;
    const home = homes.find((directory) => isWithin(directory, absolutePath));
    const inProject = Boolean(target.root) && isWithin(target.root, absolutePath);
    resource.origin = resource.source === "local-managed" || (home && unixPath(path.relative(home, absolutePath)).split("/").includes(".system"))
      ? { class: "provider", reason: "Installed in a folder the agent manages." }
      : home && unixPath(path.relative(home, absolutePath)).startsWith("plugins/")
        ? { class: "unconfirmed", reason: "Installed by a plugin." }
        : inProject ? { class: "yours", reason: "Inside this project." }
          : home ? { class: "yours", reason: "In your agent settings folder." }
            : { class: "unconfirmed", reason: "Outside this project and your agent settings folders." };
  }
}

function expandProvenDeviceApplications(inventory) {
  const resources = new Map(inventory.resources.map((resource) => [resource.id, resource]));
  const originals = [...inventory.applications];
  for (const application of originals) {
    if (application.scope !== "device" || !application.evidence || application.status === "uncertain" || application.evidence.consumerSource === "accepted-assignment-consumers") continue;
    const resource = resources.get(application.resourceId);
    if (!resource) continue;
    for (const registeredTarget of inventory.registeredTargets) {
      if (registeredTarget.locationId === application.coordinate.locationId) continue;
      addResource(inventory, resource, {
        ...application,
        coordinate: { ...registeredTarget, provider: application.coordinate.provider },
        reason: `${application.reason} This device-scoped resource also applies to this explicitly registered location.`,
        evidence: { ...application.evidence, consumerSource: "context-hub-registry" },
      });
    }
  }
}

function localFileVersion(absolutePath) {
  try { return sha256(fs.readFileSync(absolutePath)); } catch { return "missing"; }
}

function applicationStatus({ providers, provider, enabled = true, review = null, uncertain = false }) {
  if (!enabled) return "disabled";
  if (!providerApplies(providers, provider)) return "inactive";
  if (review?.required) return "unverified";
  if (uncertain) return "uncertain";
  return "active";
}

function addLocalInstructions(inventory, target, coordinate, settings, queue, reviewState, globalLedger, readers) {
  const chain = new Set(folderChain(target.root, target.folderAbsolute));
  const runtime = coordinate.provider === "all" ? {} : readers.readProviderRuntime(coordinate.provider, target.root) || {};
  const exact = readers.listProviderInstructions(target.root, target.folderAbsolute, coordinate.provider, runtime) || [];
  const profile = coordinate.provider === "all" ? null : contextProviderProfile(coordinate.provider);
  // Codex reads one instruction file per folder (AGENTS.override.md before AGENTS.md): the exact chain already chose it,
  // so the legacy listing must not bring back the file it skipped (audit lot 2, item 16).
  const oneOnly = profile?.instructions?.onePerDirectory
    ? new Set([...(profile.instructions.projectFiles || []), ...(profile.instructions.globalFiles || [])])
    : new Set();
  const legacy = (readers.listInstructions(target.root, settings) || [])
    .filter((item) => !oneOnly.has(path.basename(item.startupContext?.absolutePath || "")));
  const seen = new Set();
  const ownerDirectory = (item) => stablePath(item.startupContext?.evidence?.directory || path.dirname(item.startupContext.absolutePath));
  const accepted = [...exact, ...legacy].filter((item) => {
    const absolutePath = item.startupContext?.absolutePath;
    if (!absolutePath || (item.startupContext?.source !== "global" && !chain.has(ownerDirectory(item)))) return false;
    const identity = stablePath(absolutePath);
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  }).sort((left, right) => {
    const leftPath = left.startupContext?.absolutePath || "";
    const rightPath = right.startupContext?.absolutePath || "";
    const leftGlobal = left.startupContext?.source === "global" ? 0 : 1;
    const rightGlobal = right.startupContext?.source === "global" ? 0 : 1;
    const leftDepth = leftGlobal ? ownerDirectory(left).split(path.sep).length : 0;
    const rightDepth = rightGlobal ? ownerDirectory(right).split(path.sep).length : 0;
    const leftOrder = Number.isFinite(left.startupContext?.profileOrder) ? left.startupContext.profileOrder : Infinity;
    const rightOrder = Number.isFinite(right.startupContext?.profileOrder) ? right.startupContext.profileOrder : Infinity;
    return leftGlobal - rightGlobal || leftDepth - rightDepth || (leftOrder === rightOrder ? 0 : leftOrder < rightOrder ? -1 : 1) || leftPath.localeCompare(rightPath);
  });
  let previous = null;
  accepted.forEach((item, index) => {
    const details = item.startupContext || {};
    const absolutePath = stablePath(details.absolutePath);
    const owner = ownerDirectory(item);
    const relPath = isWithin(target.root, absolutePath) ? unixPath(path.relative(target.root, absolutePath)) : displayPath(absolutePath);
    const providers = providersForFile(path.basename(absolutePath), details.provider || "");
    const version = localFileVersion(absolutePath);
    const verified = currentVerifiedReview({ root: target.root, relPath, absolutePath, contentHash: version, reviewState, globalLedger });
    const pending = queue.get(relPath) || queue.get(details.displayPath) || queue.get(absolutePath) || null;
    const review = verified
      ? { required: false, status: "verified", reviewedAt: verified.reviewedAt || null }
      : { required: true, status: pending?.review?.status || "unverified", reason: pending?.reviewReason || "unverified-current" };
    const resource = {
      id: resourceIdForFile(absolutePath),
      kind: "instruction",
      source: details.source === "global" ? "device" : "local",
      locator: displayPath(absolutePath),
      providers,
      version,
      truthState: review.required ? "unverified" : "accepted",
      review,
      metadata: { name: path.basename(absolutePath), absolutePath, relativePath: relPath },
    };
    // « Agent instructions off » is a Context Room setting of this project: the agents still load the global files (audit lot 1, item 6).
    const status = details.inactiveReason ? "inactive" : applicationStatus({ providers, provider: coordinate.provider, enabled: details.source === "global" || settings.startupContext?.enabled !== false, uncertain: details.activationProven === false });
    addResource(inventory, resource, {
      coordinate,
      status,
      scope: details.source === "global" ? "device" : owner === stablePath(target.root) ? "project" : "subtree",
      subtree: details.source === "global" ? "." : (unixPath(path.relative(target.root, owner)) || "."),
      order: index,
      reason: details.inactiveReason || details.uncertainReason
        || (status === "inactive" ? `${path.basename(absolutePath)} is not read by ${coordinate.provider}.`
          : details.source === "global" ? "Configured global instruction applies before project instructions." : "Instruction is in the selected folder ancestor chain."),
      evidence: details.evidence || { scanner: "startup-context", source: details.source || "ancestor" },
    });
    if (previous) inventory.relations.push({ from: previous.id, to: resource.id, type: /override/i.test(path.basename(absolutePath)) ? "overridden-by" : "precedes", evidence: { order: index } });
    previous = resource;
  });
}

function addLocalSkills(inventory, target, coordinate, settings, queue, reviewState, globalLedger, readers) {
  let order = 1000;
  const legacy = (readers.listSkillFolders(target.root, settings) || []).map((folder) => ({
    ...folder,
    providers: coordinate.provider === "all" ? ["all"] : [coordinate.provider],
    source: folder.readOnly ? "local-managed" : "local",
    activationProven: false,
  }));
  const exact = readers.listProviderSkillFolders(target.root, target.folderAbsolute, coordinate.provider) || [];
  for (const folder of [...exact, ...legacy]) {
    for (const skillName of folder.skills || []) {
      const directoryCandidate = path.join(folder.absolutePath, skillName, "SKILL.md");
      const fileCandidate = path.join(folder.absolutePath, `${skillName}.md`);
      const absolutePath = fs.existsSync(directoryCandidate) ? directoryCandidate : fileCandidate;
      const providers = folder.providers || ["all"];
      const version = localFileVersion(absolutePath);
      const relPath = isWithin(target.root, absolutePath) ? unixPath(path.relative(target.root, absolutePath)) : displayPath(absolutePath);
      const pending = queue.get(relPath) || queue.get(displayPath(absolutePath)) || queue.get(absolutePath) || null;
      const verified = currentVerifiedReview({ root: target.root, relPath, absolutePath, contentHash: version, reviewState, globalLedger });
      const review = verified ? { required: false, status: "verified", reviewedAt: verified.reviewedAt || null }
        : pending ? { required: true, status: pending.review?.status || "unverified", reason: pending.reviewReason || "unverified-current" } : null;
      addResource(inventory, {
        id: resourceIdForFile(absolutePath),
        kind: "skill",
        source: folder.source || (folder.readOnly ? "local-managed" : "local"),
        locator: displayPath(absolutePath),
        providers,
        version,
        // Only a current human review makes a local skill accepted; an unwatched one is merely discovered.
        truthState: verified ? "accepted" : review?.required ? "unverified" : "discovered",
        review,
        metadata: { name: skillName, absolutePath: stablePath(absolutePath), folder: folder.displayPath, readOnly: Boolean(folder.readOnly) },
      }, {
        coordinate,
        status: applicationStatus({ providers, provider: coordinate.provider, enabled: settings.startupSkills?.enabled !== false && !(folder.disabledSkills || []).includes(skillName), uncertain: folder.activationProven !== true }),
        scope: folder.scope || (isWithin(target.root, folder.absolutePath) ? "project" : "device"),
        subtree: folder.subtree || ".",
        order: order++,
        reason: (folder.disabledSkills || []).includes(skillName) ? `Turned off in ${coordinate.provider} settings (skillOverrides or [[skills.config]]); it stays on disk.`
          : folder.activationProven ? `Discovered in an exact ${coordinate.provider} skill location.` : `Skill exists in a legacy configured folder, but ${coordinate.provider} activation is not proven by the provider profile.`,
        evidence: folder.activationProven ? folder.evidence : null,
      });
    }
  }
}

function addHooks(inventory, target, coordinate, settings, readers) {
  let order = 2000;
  const contextEvents = coordinate.provider === "all" ? [] : contextProviderProfile(coordinate.provider).hooks?.contextEvents || [];
  const legacy = readers.listHooks(target.root, settings) || [];
  const exact = readers.listProviderHookSources(target.root, target.folderAbsolute, coordinate.provider) || [];
  for (const item of [...exact, ...legacy]) {
    const hook = item.startupHook || item;
    if (!hook.absolutePath) continue;
    const absolutePath = stablePath(hook.absolutePath);
    const providers = providersForFile(path.basename(absolutePath), hook.provider || "");
    const proven = hook.activationProven === true
      || (["git-hooks", "core-hooks-path"].includes(hook.source) && hook.executable === true);
    const injectsContext = String(hook.event || "").split(/,\s*/).filter((event) => contextEvents.includes(event));
    addResource(inventory, {
      id: resourceIdForFile(absolutePath),
      kind: "hook",
      source: "local",
      locator: displayPath(absolutePath),
      providers,
      version: localFileVersion(absolutePath),
      truthState: "discovered",
      metadata: { name: hook.label || path.basename(absolutePath), absolutePath, event: hook.event || "", executable: Boolean(hook.executable), tracked: Boolean(hook.tracked), injectsContext },
    }, {
      coordinate,
      status: applicationStatus({ providers, provider: coordinate.provider, enabled: settings.startupHooks?.enabled !== false, uncertain: !proven }),
      scope: isWithin(target.root, absolutePath) ? "project" : "device",
      order: order++,
      reason: proven ? `${hook.sourceLabel || hook.source || "Configured"} hook is linked to a recognized provider or Git hook source.` : "Hook source was discovered, but activation is not proven.",
      evidence: proven ? (hook.evidence || { scanner: "startup-hooks", source: hook.source || "", event: hook.event || "" }) : null,
    });
  }
}

function addProviderConfigs(inventory, target, coordinate) {
  if (coordinate.provider === "all") return;
  const profile = contextProviderProfile(coordinate.provider);
  let order = 3000;
  for (const configuredPath of profile.configuration || []) {
    const absolutePath = configuredPath.startsWith("~") ? expandHome(configuredPath) : path.join(target.root, configuredPath);
    if (!fs.existsSync(absolutePath) || !fs.statSync(absolutePath).isFile()) continue;
    addResource(inventory, {
      id: resourceIdForFile(absolutePath),
      kind: "provider-config",
      source: configuredPath.startsWith("~") ? "device" : "local",
      locator: displayPath(absolutePath),
      providers: [coordinate.provider],
      version: localFileVersion(absolutePath),
      truthState: "discovered",
      metadata: { name: path.basename(absolutePath), absolutePath: stablePath(absolutePath) },
    }, {
      coordinate,
      status: "active",
      scope: configuredPath.startsWith("~") ? "device" : "project",
      order: order++,
      reason: `Recognized ${profile.label} configuration location.`,
      evidence: { profile: profile.id, profileVersion: profile.version, source: configuredPath },
    });
  }
}

/** Dotted TOML key, quotes kept apart: 'a."b.c".d' gives ["a", "b.c", "d"]. */
function tomlKeyParts(text) {
  const parts = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < text.length && text[j] !== ch) j += ch === '"' && text[j] === "\\" ? 2 : 1;
      current += text.slice(i + 1, j);
      quoted = true;
      i = j;
    } else if (ch === ".") { parts.push(quoted ? current : current.trim()); current = ""; quoted = false; }
    else current += ch;
  }
  parts.push(quoted ? current : current.trim());
  return parts.filter((part) => part !== "");
}

/**
 * MCP servers of one Codex config.toml, every TOML form: [mcp_servers.x], [mcp_servers.'x'], x = { … } under
 * [mcp_servers], dotted x.command = … lines (audit lot 2, item 16). A sub-table header alone ([mcp_servers.x.env])
 * makes no server. Map name -> { disabled }.
 */
export function tomlMcpServers(content, key = "mcp_servers") {
  const servers = new Map();
  const ensure = (name) => { if (!servers.has(name)) servers.set(name, { disabled: false }); return servers.get(name); };
  let table = [];
  let arrayTable = false;
  for (const line of String(content || "").split(/\r?\n/)) {
    const header = line.match(/^\s*(\[\[?)\s*(.+?)\s*\]\]?\s*(?:#.*)?$/);
    if (header && !line.includes("=")) {
      arrayTable = header[1] === "[[";
      table = tomlKeyParts(header[2]);
      if (!arrayTable && table.length === 2 && table[0] === key) ensure(table[1]);
      continue;
    }
    if (arrayTable) continue;
    const assignment = line.match(/^\s*((?:"[^"]*"|'[^']*'|[A-Za-z0-9_\-. ])+?)\s*=\s*(.*)$/);
    if (!assignment) continue;
    const full = [...table, ...tomlKeyParts(assignment[1])];
    if (full[0] !== key || full.length < 2) continue;
    const value = assignment[2].trim();
    if (table.length < 2) ensure(full[1]);
    if (!servers.has(full[1])) continue;
    if (full.length === 2 && value.startsWith("{") && /\benabled\s*=\s*false\b/.test(value)) servers.get(full[1]).disabled = true;
    if (full.length === 3 && full[2] === "enabled" && /^false\b/.test(value)) servers.get(full[1]).disabled = true;
  }
  return servers;
}

/** trust_level of this project in the user Codex config.toml ([projects."<path>"]): "trusted", "untrusted" or "". */
export function codexProjectTrust(root) {
  let content = "";
  try { content = fs.readFileSync(path.join(expandHome(process.env.CODEX_HOME || "~/.codex"), "config.toml"), "utf8"); } catch { return ""; }
  const wanted = new Set([stablePath(root), path.resolve(root)]);
  let table = [];
  let level = "";
  for (const line of content.split(/\r?\n/)) {
    const header = line.match(/^\s*\[\s*(.+?)\s*\]\s*(?:#.*)?$/);
    if (header && !line.includes("=")) { table = tomlKeyParts(header[1]); continue; }
    const match = line.match(/^\s*((?:"[^"]*"|'[^']*'|[A-Za-z0-9_\-. ])+?)\s*=\s*["']([^"']*)["']/);
    if (!match) continue;
    const full = [...table, ...tomlKeyParts(match[1])];
    if (full.length === 3 && full[0] === "projects" && full[2] === "trust_level" && wanted.has(full[1])) level = match[2];
  }
  return level;
}

/** Servers turned off for this project with Claude Code's /mcp: `projects[<root>].disabledMcpServers` in ~/.claude.json. */
function claudeDisabledMcpServers(root) {
  const projects = readJsonFile(expandHome("~/.claude.json")).value?.projects;
  if (!projects || typeof projects !== "object") return new Set();
  const entry = projects[stablePath(root)] || projects[path.resolve(root)] || projects[root];
  return new Set(Array.isArray(entry?.disabledMcpServers) ? entry.disabledMcpServers.map(String) : []);
}

function claudeProjectMcpApproval(root) {
  const approval = { all: false, enabled: new Set(), disabled: new Set() };
  for (const file of claudeSettingsFiles(root)) {
    const value = readJsonFile(file).value;
    if (!value) continue;
    if (typeof value.enableAllProjectMcpServers === "boolean") approval.all = value.enableAllProjectMcpServers;
    for (const name of Array.isArray(value.enabledMcpjsonServers) ? value.enabledMcpjsonServers : []) approval.enabled.add(String(name));
    for (const name of Array.isArray(value.disabledMcpjsonServers) ? value.disabledMcpjsonServers : []) approval.disabled.add(String(name));
  }
  return approval;
}

/** MCP servers are listed by name only; their tool definitions reach the agent at runtime and their size stays unknown. */
function defaultListProviderMcpServers(root, provider) {
  if (provider === "all") return CONCRETE_PROVIDERS.flatMap((each) => defaultListProviderMcpServers(root, each));
  const profile = contextProviderProfile(provider);
  const servers = [];
  for (const source of profile.mcp || []) {
    // CODEX_HOME moves ~/.codex/config.toml too (audit lot 1, item 4).
    const absolutePath = source.path.startsWith("~") ? expandProviderPath(source.path, provider) : path.join(root, source.path);
    const scope = source.path.startsWith("~") ? "device" : "project";
    if (source.format === "toml") {
      let content = "";
      try { content = fs.readFileSync(absolutePath, "utf8"); } catch { continue; }
      // Codex skips the .codex/ layer of a project marked untrusted in ~/.codex/config.toml (audit lot 2, item 16).
      const untrusted = provider === "codex" && scope === "project" && codexProjectTrust(root) === "untrusted";
      for (const [name, entry] of tomlMcpServers(content, source.key)) {
        servers.push({ name, absolutePath, scope, disabled: entry.disabled || untrusted, ...(untrusted ? { untrusted: true } : {}), approvalRequired: false });
      }
      continue;
    }
    const value = readJsonFile(absolutePath).value;
    if (!value) continue;
    const add = (entries, entryScope) => {
      for (const [name, config] of Object.entries(entries && typeof entries === "object" && !Array.isArray(entries) ? entries : {})) {
        servers.push({ name, absolutePath, scope: entryScope, disabled: config?.enabled === false || config?.disabled === true, approvalRequired: false, fingerprint: sha256(JSON.stringify(config ?? null)) });
      }
    };
    add(value[source.key], scope);
    if (source.projectKey) add(value[source.projectKey]?.[stablePath(root)]?.[source.key] || value[source.projectKey]?.[root]?.[source.key], "project");
    if (provider === "claude-code" && source.path === ".mcp.json") {
      const approval = claudeProjectMcpApproval(root);
      for (const server of servers.filter((item) => item.absolutePath === absolutePath)) {
        server.disabled = server.disabled || approval.disabled.has(server.name);
        server.approvalRequired = !approval.all && !approval.enabled.has(server.name);
      }
    }
  }
  if (provider === "claude-code") {
    const off = claudeDisabledMcpServers(root);
    for (const server of servers) if (off.has(server.name)) server.disabled = true;
  }
  return servers;
}

function addMcpServers(inventory, target, coordinate, readers) {
  let order = 3500;
  for (const server of readers.listProviderMcpServers(target.root, coordinate.provider) || []) {
    const absolutePath = stablePath(server.absolutePath);
    addResource(inventory, {
      id: `mcp:${absolutePath}#${server.name}`,
      kind: "mcp-server",
      source: server.scope === "device" ? "device" : "local",
      locator: `${displayPath(absolutePath)}#${server.name}`,
      providers: [coordinate.provider],
      version: server.fingerprint || localFileVersion(absolutePath),
      truthState: "discovered",
      metadata: { name: server.name, absolutePath },
    }, {
      coordinate,
      // The SDK (T3) and `claude -p` load a project .mcp.json server without asking; only the interactive terminal asks once (audit lot 1, item 10).
      status: server.disabled ? "disabled" : "active",
      scope: server.scope,
      order: order++,
      reason: server.untrusted ? "Codex skips this project's .codex/config.toml: the project is untrusted in ~/.codex/config.toml."
        : server.disabled ? "MCP server is disabled in its configuration."
        : server.approvalRequired ? "Project MCP server: the SDK and claude -p load it; the interactive terminal asks once before it loads."
          : "MCP server is configured; its tool definitions add context of unknown size.",
      evidence: server.disabled ? null : { profile: coordinate.provider, source: displayPath(absolutePath), discovery: "provider-mcp-configuration" },
    });
  }
}

function addAcceptedLocalDocuments(...args) {
  return withMemorySettingsScope(() => addAcceptedLocalDocumentsScoped(...args));
}

function addAcceptedLocalDocumentsScoped(inventory, target, coordinate, readers, queue = new Map()) {
  const reviewState = readers.readReviewState(target.root) || { reviews: {} };
  const globalLedger = readers.readGlobalReviewLedger(target.root) || { reviews: {} };
  const managedPaths = new Set((readers.listDocuments(target.root) || []).filter((item) => item.exists !== false).map((item) => unixPath(item.path)));
  const candidates = new Set([
    ...managedPaths,
    ...Object.keys(reviewState.reviews || {}),
    ...Object.values(globalLedger.reviews || {}).filter((item) => item?.root && stablePath(item.root) === target.root).map((item) => unixPath(item.relPath || "")),
  ]);
  let order = 4000;
  for (const relPath of candidates) {
    if (!relPath || !managedPaths.has(relPath)) continue;
    let file;
    try { file = readers.readDocument(target.root, relPath); } catch { continue; }
    if (!file?.exists) continue;
    const absolutePath = path.isAbsolute(relPath) ? relPath : path.join(target.root, relPath);
    const metadata = parseDocMetadata(file.content || "", relPath);
    if (!metadata.present || metadata.status !== "current") continue;
    const exactReview = currentVerifiedReview({ root: target.root, relPath, absolutePath, contentHash: file.contentHash || sha256(file.content || ""), reviewState, globalLedger });
    const queuedReview = queue.get(relPath) || queue.get(absolutePath) || null;
    const dependencyReviewRequired = queuedReview?.reviewReason === "dependency-changed";
    const verified = exactReview;
    const resource = {
      id: resourceIdForFile(absolutePath),
      kind: "document",
      source: "local",
      locator: relPath,
      providers: ["all"],
      version: file.contentHash || sha256(file.content || ""),
      truthState: verified ? "accepted" : "unverified",
      review: verified ? {
        status: "verified",
        reviewedAt: verified.reviewedAt || null,
        current: true,
        dependencyFreshness: dependencyReviewRequired ? "needs-review" : "current",
      } : { status: "unverified", current: true, dependencyFreshness: dependencyReviewRequired ? "needs-review" : "unknown" },
      metadata: {
        ...metadata,
        documentStatus: metadata.status,
        managed: true,
        absolutePath: stablePath(absolutePath),
        relativePath: relPath,
        dependencyReviewRequired,
        dependencyFreshness: dependencyReviewRequired ? "needs-review" : verified ? "current" : "unknown",
        ...(queuedReview?.dependencyChanges?.length ? { dependencyChanges: queuedReview.dependencyChanges } : {}),
      },
    };
    addResource(inventory, resource, {
      coordinate,
      status: verified ? "active" : "unverified",
      scope: metadata.scope || "project",
      order: order++,
      reason: verified
        ? dependencyReviewRequired
          ? "The current content hash remains human-verified; a declared dependency changed and its freshness needs review."
          : "Current managed document hash and its direct dependency versions were explicitly verified by a human."
        : "Current managed document hash has not been verified by a human.",
      evidence: verified ? { reviewSource: verified.source, contentHash: resource.version } : null,
    });
  }
}

function addSharedDocuments(inventory, main, sharedProjectId, coordinate, readers) {
  let order = 5000;
  for (const item of readers.readSharedDocuments(main, { projectId: sharedProjectId }) || []) {
    const metadata = item.metadata || parseDocMetadata(item.content || "", item.path);
    if (!metadata.present || metadata.status !== "current") continue;
    const resource = {
      id: resourceIdForShared(main.repository, item.path),
      kind: "document",
      source: "shared-main",
      locator: `shared://${main.repository}/${unixPath(item.path)}`,
      providers: ["all"],
      version: `${main.revision}:${item.contentHash || sha256(item.content || "")}`,
      truthState: "accepted",
      review: { status: "accepted", revision: main.revision },
      metadata: { ...metadata, documentStatus: metadata.status, managed: true, repository: main.repository, gitPath: unixPath(item.path), revision: main.revision },
    };
    addResource(inventory, resource, {
      coordinate,
      status: "active",
      scope: metadata.scope || "project",
      order: order++,
      reason: `Document is current at accepted ${main.defaultBranch} revision ${main.revision}.`,
      evidence: { repository: main.repository, revision: main.revision, defaultBranch: main.defaultBranch, gitPath: item.path },
    });
  }
}

function addSharedSkills(inventory, projection, coordinate, acceptedRevision, target) {
  if (!projection?.connected || !projection.revision || projection.revision !== acceptedRevision) return;
  const collections = new Map((projection.collections || []).map((item) => [item.id, item]));
  let order = 6000;
  for (const destination of projection.destinations || []) {
    const collection = collections.get(destination.collectionId) || {};
    for (const skill of destination.skills || []) {
      const gitPath = `${collection.path || destination.collectionId}/${skill}/SKILL.md`;
      const skillTarget = (destination.target || []).find((item) => item.skill === skill)?.target || "";
      const skillFile = skillTarget && fs.existsSync(skillTarget) && fs.statSync(skillTarget).isDirectory() ? path.join(skillTarget, "SKILL.md") : skillTarget;
      const blob = skillFile && fs.existsSync(skillFile) && fs.statSync(skillFile).isFile() ? localFileVersion(skillFile) : "unknown";
      const providers = destination.provider === "custom" ? ["all"] : [destination.provider];
      const status = destination.status === "ready" ? "active"
        : destination.status === "provider-disabled" ? "disabled"
          : destination.status === "shadowed" ? "shadowed"
            : destination.status === "disabled" ? "disabled" : "uncertain";
      const resource = {
        id: resourceIdForShared(projection.repository, gitPath),
        kind: "skill",
        source: "shared-main",
        locator: `shared://${projection.repository}/${gitPath}`,
        providers,
        version: `${acceptedRevision}:${blob}`,
        truthState: "accepted",
        metadata: { name: skill, repository: projection.repository, gitPath, revision: acceptedRevision, collectionId: destination.collectionId },
      };
      const provider = destination.provider === "custom" ? coordinate.provider : destination.provider;
      const registeredByRoot = new Map(target.projects.map((item) => [stablePath(item.root), item]));
      const consumerTargets = destination.scope === "device"
        ? inventory.registeredTargets.map((item) => ({ ...item, provider }))
        : (destination.consumers || []).flatMap((consumer) => {
          if (!consumer.projectRoot) return [];
          const project = registeredByRoot.get(stablePath(consumer.projectRoot));
          if (!project) return [];
          const registered = inventory.registeredTargets.find((item) => item.locationId === project.id);
          return registered ? [{ ...registered, provider }] : [];
        });
      const applications = consumerTargets.length ? consumerTargets : [{ ...coordinate, provider }];
      for (const consumerCoordinate of applications) {
        addResource(inventory, resource, {
          coordinate: consumerCoordinate,
          status,
          scope: destination.scope || "project",
          order: order++,
          destination: destination.destination,
          reason: destination.reason || destination.message || "Accepted Shared Skills assignment exposes this skill through a managed destination.",
          evidence: { assignmentId: destination.assignmentId || "", collectionId: destination.collectionId, revision: acceptedRevision, managed: true, consumerSource: consumerTargets.length ? "accepted-assignment-consumers" : "selected-coordinate" },
        });
      }
      if (destination.assignmentId) inventory.relations.push({ from: resource.id, to: `assignment:${destination.assignmentId}`, type: "assigned-by", evidence: { revision: acceptedRevision } });
    }
  }
}

function addSharedInstructions(inventory, projection, coordinate, acceptedRevision, target) {
  if (!projection?.connected || projection.revision !== acceptedRevision) return;
  const collections = new Map((projection.collections || []).map((item) => [item.id, item]));
  let order = 5000;
  for (const link of projection.links || []) {
    const collection = collections.get(link.collectionId) || {};
    const providers = [link.provider];
    const targetDirectory = link.scope === "device" ? "" : path.dirname(link.destination || "");
    const appliesToFolder = link.scope === "device" || (targetDirectory && isWithin(targetDirectory, target.folderAbsolute));
    const materializationStatus = link.materializationStatus || (link.status === "ready" ? "installed" : link.status);
    const activationStatus = link.activationStatus || "uncertain";
    const status = !providerApplies(providers, coordinate.provider) || !appliesToFolder ? "inactive"
      : link.status === "provider-disabled" || link.status === "provider-unavailable" ? "disabled"
        : ["conflict", "collision", "unmanaged-conflict"].includes(materializationStatus) ? "shadowed"
          : materializationStatus === "installed" && ["active", "configured"].includes(activationStatus) ? "active"
            : materializationStatus === "installed" && activationStatus === "inactive" ? "inactive" : "uncertain";
    const gitPath = `${collection.path || link.collectionId}/${link.source}`;
    const resource = {
      id: resourceIdForShared(projection.repository, gitPath),
      kind: "instruction",
      source: "shared-main",
      locator: `shared://${projection.repository}/${gitPath}`,
      providers,
      version: `${acceptedRevision}:${localFileVersion(link.target)}`,
      truthState: "accepted",
      review: { required: false, status: "accepted-main" },
      metadata: {
        name: path.basename(link.relativeTarget || link.destination || link.source),
        repository: projection.repository,
        gitPath,
        revision: acceptedRevision,
        collectionId: link.collectionId,
        assignmentId: link.assignmentId,
        absolutePath: link.destination,
        relativePath: link.relativeTarget,
        materializationStatus,
        activationStatus,
        activationReason: link.activationReason || "",
      },
    };
    addResource(inventory, resource, {
      coordinate,
      status,
      scope: link.scope || "project",
      subtree: link.scope === "device" ? "." : (unixPath(path.relative(target.root, targetDirectory)) || "."),
      order: order++,
      destination: link.destination,
      reason: link.message || link.activationReason || "Accepted Shared Instructions assignment exposes this instruction through a managed link.",
      evidence: { assignmentId: link.assignmentId, collectionId: link.collectionId, revision: acceptedRevision, managed: true, materializationStatus, activationStatus },
    });
    inventory.relations.push({ from: resource.id, to: `assignment:${link.assignmentId}`, type: "assigned-by", evidence: { revision: acceptedRevision } });
  }
}

function addProposalMetadata(inventory, proposals, coordinate) {
  for (const proposal of proposals || []) {
    const id = `proposal:${proposal.repository || "shared"}:${proposal.branch || proposal.id || proposal.head}`;
    inventory.proposals.push({ id, title: proposal.title || proposal.branch || id, head: proposal.head || "", status: proposal.reviewStatus || proposal.status || "open" });
    inventory.resources.push({
      id,
      kind: "proposal",
      source: "shared-proposal",
      locator: proposal.branch || proposal.id || id,
      providers: ["all"],
      version: proposal.head || "unknown",
      truthState: "proposal",
      review: { status: proposal.reviewStatus || "open" },
      metadata: { title: proposal.title || "", description: proposal.description || "", fileCount: proposal.fileCount || proposal.files?.length || 0, scope: proposal.scope || "project" },
    });
    inventory.resourceIds.set(id, inventory.resources.at(-1));
    inventory.relations.push({ from: id, to: coordinateId(coordinate), type: "proposal-for", evidence: { metadataOnly: true } });
  }
}

/**
 * Convert Context Room's existing read-only scanners and registries into the
 * structural inventory consumed by context_engine.mjs. Readers are injectable
 * so tests and offline callers never need network or mutable reconciliation.
 */
export function buildContextInventory(targetInput, options = {}) {
  const readers = createContextInventoryReaders(options.readers || {});
  const target = normalizeTarget(targetInput, readers);
  const provider = String(options.provider || targetInput?.provider || "codex").trim().toLowerCase();
  if (provider !== "all" && !PROVIDERS.has(provider)) throw inventoryError("unsupported-provider", `Unsupported context provider: ${provider}`);
  const coordinate = { projectId: target.projectId, locationId: target.locationId, folder: options.folder || target.folder, provider };
  const inventory = {
    coordinate,
    resolverVersion: "context-inventory/1",
    localEnvironment: target.root ? "available" : "unavailable",
    freshness: { state: "fresh", verified: true, source: "local" },
    resources: [], applications: [], relations: [], proposals: [], healthIssues: [],
    registeredTargets: registeredTargetsFor(target, provider),
    resourceIds: new Map(),
    applicationIds: new Set(),
  };

  let sharedConnection = target.root ? readers.readSharedConnection(target.root) : null;
  if (!sharedConnection && targetInput?.shared?.repository) sharedConnection = { ...targetInput.shared, projectId: target.sharedProjectId || targetInput.shared.projectId };
  let sharedMain = null;
  if (sharedConnection?.repository) {
    const refreshShared = options.refreshShared !== false;
    try {
      if (refreshShared) {
        sharedMain = readers.verifySharedMain(sharedConnection.repository, { refresh: true });
        inventory.freshness = { state: "fresh", verified: true, source: "shared-main", repository: sharedMain.repository, revision: sharedMain.revision, defaultBranch: sharedMain.defaultBranch };
        for (const review of sharedMain.commit?.dependencyReviewRequired || []) {
          inventory.healthIssues.push({
            type: "dependency_review_required",
            severity: "medium",
            path: review.path,
            resourceId: review.documentId ? `shared-document:${review.documentId}` : "",
            scope: "shared",
            provider: "all",
            message: `${review.path} depends on accepted shared documents that changed without dependency-review proof.`,
            dependencies: review.dependencies || [],
            revision: sharedMain.revision,
          });
        }
      } else {
        const status = target.root ? readers.readSharedStatus(target.root) : null;
        if (status?.revision) {
          sharedMain = {
            repository: sharedConnection.repository,
            revision: status.revision,
            defaultBranch: status.defaultBranch || status.repositoryConfig?.defaultBranch || "",
            repositoryConfig: status.repositoryConfig,
            checkout: status.checkout || "",
          };
        }
        inventory.freshness = { state: status?.online === false ? "offline" : "stale", verified: false, source: "shared-cache", repository: sharedConnection.repository, revision: status?.revision || "" };
        if (!options.allowStale) throw inventoryError("shared-freshness-unverified", "The accepted shared revision was not freshly verified.", { repository: sharedConnection.repository, revision: status?.revision || "" });
      }
    } catch (error) {
      if (!options.allowStale || error?.code === "shared-freshness-unverified") throw error?.code ? error : inventoryError("shared-freshness-unverified", error.message, { repository: sharedConnection.repository });
      const status = target.root ? readers.readSharedStatus(target.root) : null;
      inventory.freshness = { state: status?.online === false ? "offline" : "stale", verified: false, source: "shared-cache", repository: sharedConnection.repository, revision: status?.revision || "", error: error.message };
      if (status?.revision) sharedMain = { repository: sharedConnection.repository, revision: status.revision, defaultBranch: status.defaultBranch || status.repositoryConfig?.defaultBranch || "", repositoryConfig: status.repositoryConfig, checkout: status.checkout || "" };
    }
  }

  // « What agents load » lists instructions, skills and hooks with their token cost: no review state, no document, no
  // health check. `startupOnly` skips those readers, which cost most of the inventory (T-vitesse).
  const startupOnly = options.startupOnly === true;
  if (target.root) {
    const settings = readers.readSettings(target.root);
    const queueReport = (!startupOnly && readers.readReviewQueue(target.root)) || { queue: [] };
    const queue = reviewIndex(queueReport.queue || []);
    const reviewState = (!startupOnly && readers.readReviewState(target.root)) || { reviews: {} };
    const globalLedger = (!startupOnly && readers.readGlobalReviewLedger(target.root)) || { reviews: {} };
    addLocalInstructions(inventory, target, coordinate, settings, queue, reviewState, globalLedger, readers);
    addLocalSkills(inventory, target, coordinate, settings, queue, reviewState, globalLedger, readers);
    addHooks(inventory, target, coordinate, settings, readers);
    addProviderConfigs(inventory, target, coordinate);
    if (!startupOnly) {
      addMcpServers(inventory, target, coordinate, readers);
      addAcceptedLocalDocuments(inventory, target, coordinate, readers, queue);
      const doctor = readers.readDoctor(target.root) || { issues: [] };
      inventory.healthIssues.push(...(doctor.issues || []));
    }
  }

  if (sharedMain?.revision && sharedMain.repositoryConfig && sharedConnection?.projectId) {
    if (!startupOnly) addSharedDocuments(inventory, sharedMain, sharedConnection.projectId, coordinate, readers);
    if (target.root) {
      let instructionProjection = null;
      // A worker that may not take a Shared lock must say so: its answer would miss the Shared files without a word.
      const unlessUnsupervised = (error) => { if (error?.code === "filesystem_lock_worker_unsupervised") throw error; };
      try { instructionProjection = readers.readSharedInstructions(target.root, { refresh: false }); } catch (error) { unlessUnsupervised(error); }
      addSharedInstructions(inventory, instructionProjection, coordinate, sharedMain.revision, target);
      let projection = null;
      try { projection = readers.readSharedSkills(target.root, { refresh: false, provider }); } catch (error) { unlessUnsupervised(error); }
      addSharedSkills(inventory, projection, coordinate, sharedMain.revision, target);
      let proposals = [];
      if (!startupOnly) try { proposals = readers.listProposals(target.root, { allProjects: true, refresh: false }); } catch (error) { unlessUnsupervised(error); }
      addProposalMetadata(inventory, proposals, coordinate);
    }
  }

  inventory.healthIssues = inventory.healthIssues.map((issue) => normalizeHealthIssue(issue, inventory.resources));
  for (const issue of inventory.healthIssues) {
    if (issue.resourceId) inventory.relations.push({ from: issue.resourceId, to: `health:${issue.key || issue.type || sha256(JSON.stringify(issue)).slice(0, 12)}`, type: "has-health-issue", evidence: { severity: issue.severity || "", type: issue.type || "" } });
  }
  classifyResourceOrigins(inventory, target);
  expandProvenDeviceApplications(inventory);
  delete inventory.resourceIds;
  delete inventory.applicationIds;
  return inventory;
}

export function createContextInventoryAdapter(options = {}) {
  return (coordinate, runtimeOptions = {}) => buildContextInventory({
    ...(options.target || {}),
    projectId: coordinate.projectId,
    locationId: coordinate.locationId,
    folder: coordinate.folder,
  }, { ...options, ...runtimeOptions, provider: coordinate.provider, folder: coordinate.folder });
}
