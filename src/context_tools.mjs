// Skills and MCP servers of one project, level by level and for every provider at once (decision 11, next to the
// agent files of context_levels.mjs): global (this device), the project root, then each subfolder that adds its own.
// Read-only, names and sources only: no value of an MCP configuration (command, arguments, URL, env, headers) leaves here.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { listContextProviderProfiles } from "./provider_profiles.mjs";
import { frontmatterField } from "./context_losses.mjs";
import { estimateTokens } from "./documentation.mjs";
import { createContextInventoryReaders } from "./context_inventory.mjs";
import { agentLevelFolders, folderLevel } from "./context_levels.mjs";

const MAX_ROWS = 600;
const MAX_DESCRIPTION = 200;

const real = (file) => { try { return fs.realpathSync(file); } catch { return path.resolve(file); } };
const readText = (file) => { try { return fs.readFileSync(file, "utf8"); } catch { return null; } };
const sha = (text) => createHash("sha256").update(text).digest("hex");
const parses = (text) => { try { JSON.parse(text); return true; } catch { return false; } };
const listed = (read) => { try { return read() || []; } catch { return []; } };
const withoutFrontmatter = (text) => text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
const projectPaths = (profile) => (profile.mcp || []).map((source) => source.path).filter((item) => !item.startsWith("~"));

/** How the source of a skill or a server is written on screen: inside the project, under the home folder, or in full. */
export function sourceNames(root, home = os.homedir()) {
  const base = real(root), homeReal = real(home);
  return (file) => {
    const rel = path.relative(base, file).replaceAll("\\", "/");
    if (rel && rel !== ".." && !rel.startsWith("../") && !path.isAbsolute(rel)) return rel;
    return file === homeReal ? "~" : file.startsWith(homeReal + path.sep) ? "~/" + path.relative(homeReal, file).replaceAll("\\", "/") : file;
  };
}

/** The paths, relative to one folder, that make that folder a level here: a skills folder or an MCP file of any provider. */
export function toolLevelMarkers() {
  return [...new Set(listContextProviderProfiles().flatMap((profile) => [...(profile.skills.project || []), ...projectPaths(profile)]))];
}

/**
 * `{ providers, skills, mcp, truncated }`. `skills` and `mcp` are levels `{ level, items }`, global first, then the
 * root, then subfolders. One item per file (skills) or per server and file (MCP), with every provider that reads it.
 * `duplicates` lists the other items one provider sees under the same name; `same` tells if their content is equal
 * (null when unknown). `disabledFor`: providers whose settings turn the item off (skillOverrides, [[skills.config]],
 * enabled = false, /mcp). `notUsedBy`: providers that keep another item of the same name (Claude Code: a personal
 * skill over a project one; an MCP server local over project over user). `mergedFor`: providers that merge same-name
 * MCP servers field by field (Codex, the closest file winning). Codex keeps both of two same-name skills.
 */
export function skillAndMcpLevels(root, { skip, readers = createContextInventoryReaders(), home = os.homedir() } = {}) {
  const base = real(root);
  const profiles = listContextProviderProfiles();
  const inProject = (file) => {
    const rel = path.relative(base, file).replaceAll("\\", "/");
    return rel && rel !== ".." && !rel.startsWith("../") && !path.isAbsolute(rel) ? rel : "";
  };
  const shown = sourceNames(root, home);
  const skills = new Map();
  const servers = new Map();
  let truncated = false;
  const row = (rows, key, make) => {
    if (!rows.has(key)) {
      if (rows.size >= MAX_ROWS) return void (truncated = true);
      rows.set(key, { ...make(), providers: [], duplicates: [], disabledFor: [], notUsedBy: [], mergedFor: [] });
    }
    return rows.get(key);
  };
  const reads = (item, provider, off = false) => {
    if (!item) return;
    if (!item.providers.includes(provider)) item.providers.push(provider);
    if (off && !item.disabledFor.includes(provider)) item.disabledFor.push(provider);
  };

  for (const rel of ["", ...agentLevelFolders(root, "all", { skip, markers: toolLevelMarkers() })]) {
    const folder = path.join(root, rel);
    for (const profile of profiles) {
      for (const location of listed(() => readers.listProviderSkillFolders(root, folder, profile.id))) {
        const level = location.scope === "device" ? "global" : location.scope === "subtree" && location.subtree !== "." ? folderLevel(location.subtree) : "root";
        for (const name of location.skills || []) {
          // A custom command is one Markdown file (.claude/commands/<name>.md); a plugin skill is shown as plugin:name.
          const found = location.commands ? path.join(location.absolutePath, name + ".md") : path.join(location.absolutePath, name, "SKILL.md");
          const file = real(found);
          reads(row(skills, level + "\n" + file, () => {
            const text = readText(file);
            const description = text == null ? "" : String(frontmatterField(text, "description") || "");
            return {
              level,
              name: location.plugin ? `${location.plugin}:${name}` : name,
              description: description.length > MAX_DESCRIPTION ? description.slice(0, MAX_DESCRIPTION - 1) + "…" : description,
              source: shown(found),
              // Only a file inside the project opens in the Hub.
              path: level === "global" || location.plugin ? "" : inProject(file),
              startupTokens: text == null ? null : estimateTokens(`${frontmatterField(text, "name") || name}: ${description}`),
              onDemandTokens: text == null ? null : estimateTokens(withoutFrontmatter(text).trim()),
              hash: text == null ? "" : sha(text),
            };
          }), profile.id, (location.disabledSkills || []).includes(name));
        }
      }
      // A subfolder is read for MCP only when it holds an MCP file of this provider: the device files are not parsed again for nothing.
      if (rel && !projectPaths(profile).some((item) => fs.existsSync(path.join(folder, item)))) continue;
      const found = listed(() => readers.listProviderMcpServers(folder, profile.id));
      for (const server of found) {
        const file = real(server.absolutePath);
        const level = server.scope === "device" ? "global" : folderLevel(rel) || "root";
        reads(row(servers, level + "\n" + file + "\n" + server.name, () => ({
          level,
          name: String(server.name),
          source: shown(file),
          // A project entry kept in a device file (Claude Code local scope): it never reaches the repository.
          local: server.scope !== "device" && !inProject(file),
          status: server.disabled ? "disabled" : server.approvalRequired ? "approval" : "configured",
          hash: String(server.fingerprint || ""),
        })), profile.id, server.disabled);
      }
      // An MCP file that exists but cannot be read or parsed stays visible: « No server here » would be false.
      for (const source of profile.mcp || []) {
        const device = source.path.startsWith("~");
        if (device && rel) continue;
        const file = device ? path.join(home, source.path.slice(2)) : path.join(folder, source.path);
        if (found.some((server) => real(server.absolutePath) === real(file)) || !fs.existsSync(file)) continue;
        const text = readText(file);
        if (text != null && (source.format !== "json" || parses(text))) continue;
        const level = device ? "global" : folderLevel(rel) || "root";
        reads(row(servers, level + "\n" + real(file) + "\n", () => ({ level, name: path.basename(file), source: shown(real(file)), local: false, status: "unreadable", hash: "" })), profile.id);
      }
    }
  }

  const order = (name) => name === "global" ? 0 : name === "root" ? 1 : 2;
  const levels = (rows, kind) => {
    const items = [...rows.values()];
    const byName = new Map();
    for (const item of items) byName.set(item.name, [...(byName.get(item.name) || []), item]);
    for (const group of byName.values()) {
      for (const provider of profiles.map((profile) => profile.id)) {
        const members = group.filter((item) => item.providers.includes(provider));
        if (members.length < 2) continue;
        if (kind === "mcp" && provider === "codex") {
          for (const item of members) item.mergedFor.push(provider);
          continue;
        }
        if (provider !== "claude-code") continue;
        // Claude Code: personal skill over project skill (nested ones keep their own /folder:name); MCP local > project > user.
        const rank = kind === "skills" ? (item) => item.level === "global" ? 2 : item.level === "root" ? 1 : 0
          : (item) => item.local ? 3 : item.level === "global" ? 1 : 2;
        const best = Math.max(...members.map(rank));
        const winners = members.filter((item) => rank(item) === best);
        if (winners.length !== 1) continue;
        for (const item of members) {
          if (item === winners[0] || (kind === "skills" && rank(item) === 0)) continue;
          item.notUsedBy.push(provider);
        }
      }
      for (const item of group) {
        for (const other of group) {
          const shared = other === item ? [] : item.providers.filter((provider) => other.providers.includes(provider));
          if (shared.length) item.duplicates.push({ level: other.level, source: other.source, providers: shared, same: item.hash && other.hash ? item.hash === other.hash : null });
        }
      }
    }
    const names = new Set(["global", "root", ...items.map((item) => item.level)]);
    return [...names].sort((left, right) => order(left) - order(right) || left.localeCompare(right)).map((level) => ({
      level,
      items: items.filter((item) => item.level === level).sort((left, right) => left.name.localeCompare(right.name) || left.source.localeCompare(right.source))
        .map(({ hash, level: own, ...item }) => item),
    }));
  };
  return { providers: profiles.map(({ id, label }) => ({ id, label })), skills: levels(skills, "skills"), mcp: levels(servers, "mcp"), truncated };
}
