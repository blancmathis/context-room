// What the effective context costs an agent, in three parts: loaded at startup,
// loaded on demand, and unknown. Estimates only (characters ÷ 4, no tokenizer);
// gauges compare against hard limits only. Deterministic, no model calls.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { CONTEXT_LOSS_LIMITS, codexProjectDocLimit, frontmatterField } from "./context_losses.mjs";
import { estimateTokens } from "./documentation.mjs";

export const CONTEXT_COST_METHOD = "Estimate: characters ÷ 4, no tokenizer.";

function readText(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

/**
 * The @path imports of one Claude Code instruction file, recursively (at most 4 hops), each file once.
 * A path is relative to the importing file; ~ is the home folder. Imports inside code fences or inline code are ignored.
 * Rows are { path, real, tokens, missing }.
 */
export function claudeImports(file, content, home = os.homedir()) {
  const rows = [];
  const seen = new Set();
  try { if (file) seen.add(fs.realpathSync(file)); } catch {}
  const walk = (from, text, depth) => {
    if (depth > 4) return;
    let fenced = false;
    for (const line of String(text || "").split(/\r?\n/)) {
      if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; continue; }
      if (fenced) continue;
      const bare = line.replace(/`[^`]*`/g, " ");
      for (const match of bare.matchAll(/(?:^|\s)@((?:~\/|\.{1,2}\/|\/)?[^\s@`]+)/g)) {
        const raw = match[1].replace(/[),.;:]+$/, "");
        if (!/[\/.]/.test(raw)) continue;
        const target = raw.startsWith("~/") ? path.join(home, raw.slice(2)) : path.resolve(path.dirname(from || "."), raw);
        let real = target;
        try { real = fs.realpathSync(target); } catch {}
        if (seen.has(real)) continue;
        seen.add(real);
        // Only a regular file is read: an import of /dev/zero or a FIFO must not stop the Hub.
        let regular = false;
        try { regular = fs.statSync(real).isFile(); } catch {}
        const body = regular ? readText(real) : null;
        rows.push({ path: raw, real, tokens: body == null ? null : estimateTokens(body), ...(body == null ? { missing: true } : {}) });
        if (body != null) walk(real, body, depth + 1);
      }
    }
  };
  if (file) walk(file, content, 1);
  return rows;
}

function withoutFrontmatter(text) {
  return String(text || "").replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
}

function tokens(text) {
  return text ? estimateTokens(text) : 0;
}

// effective: resolveEffectiveContext() output.
export function contextCost(effective, { root = "", home = os.homedir(), readFile = readText } = {}) {
  const provider = effective?.coordinate?.provider || "";
  const entries = {};
  const startup = { tokens: 0, resources: 0, unmeasured: 0 };
  const onDemand = { tokens: 0, resources: 0, unmeasured: 0 };
  const limits = [];
  const text = (entry) => {
    const file = entry.resource?.metadata?.absolutePath || "";
    return file ? readFile(file) : null;
  };

  // One file is loaded once, however many resources (local file, managed Shared link) point at it.
  const counted = new Set();
  const realFile = (entry) => { const file = entry.resource?.metadata?.absolutePath || ""; try { return file ? fs.realpathSync(file) : ""; } catch { return file; } };
  for (const entry of effective?.instructions || []) {
    const identity = realFile(entry);
    if (identity && counted.has(identity)) {
      entries[entry.resource.id] = { mode: "startup", startupTokens: 0, bytes: 0, note: "Same file as another resource: counted once." };
      continue;
    }
    if (identity) counted.add(identity);
    const content = text(entry);
    const cost = { mode: "startup", startupTokens: content == null ? null : tokens(content), bytes: content == null ? null : Buffer.byteLength(content) };
    // Claude Code loads @path imports too (audit lot 2, item 11): counted here, each file once.
    if (content != null && provider === "claude-code") {
      const imports = claudeImports(entry.resource?.metadata?.absolutePath || "", content, home);
      const added = imports.filter((item) => item.tokens != null && !counted.has(item.real));
      for (const item of added) counted.add(item.real);
      if (imports.length) {
        cost.imports = imports.map(({ path: shown, tokens: count, missing }) => ({ path: shown, tokens: count, ...(missing ? { missing: true } : {}) }));
        const extra = added.reduce((sum, item) => sum + item.tokens, 0);
        if (cost.startupTokens != null) cost.startupTokens += extra;
        cost.note = `Includes ${imports.length} imported file${imports.length === 1 ? "" : "s"} (@path).`;
      }
    }
    entries[entry.resource.id] = cost;
    startup.resources += 1;
    if (cost.startupTokens == null) startup.unmeasured += 1;
    else startup.tokens += cost.startupTokens;
  }

  for (const entry of effective?.skills || []) {
    const content = text(entry);
    const name = content == null ? "" : frontmatterField(content, "name") || entry.resource.metadata?.name || "";
    const description = content == null ? "" : frontmatterField(content, "description") || "";
    // Agents read every skill's name and description at startup and the body only when they use it.
    const cost = content == null
      ? { mode: "description", startupTokens: null, onDemandTokens: null }
      : { mode: "description", startupTokens: tokens(`${name}: ${description}`), onDemandTokens: tokens(withoutFrontmatter(content).trim()), descriptionChars: description.length };
    entries[entry.resource.id] = cost;
    startup.resources += 1;
    onDemand.resources += 1;
    if (cost.startupTokens == null) {
      startup.unmeasured += 1;
      onDemand.unmeasured += 1;
    } else {
      startup.tokens += cost.startupTokens;
      onDemand.tokens += cost.onDemandTokens;
    }
    if (cost.descriptionChars >= CONTEXT_LOSS_LIMITS.skillDescriptionChars * CONTEXT_LOSS_LIMITS.nearRatio) {
      limits.push({ id: "skill-description", label: `${name || entry.resource.locator} description`, locator: entry.resource.locator, used: cost.descriptionChars, max: CONTEXT_LOSS_LIMITS.skillDescriptionChars, unit: "characters" });
    }
  }

  for (const entry of effective?.documents || []) {
    const content = text(entry);
    const cost = { mode: "on-demand", onDemandTokens: content == null ? null : tokens(content) };
    entries[entry.resource.id] = cost;
    onDemand.resources += 1;
    if (cost.onDemandTokens == null) onDemand.unmeasured += 1;
    else onDemand.tokens += cost.onDemandTokens;
  }

  const unknownIds = new Set((effective?.unknown || []).map((item) => item.resourceId));
  for (const entry of [...(effective?.hooks || []), ...(effective?.mcpServers || [])]) {
    entries[entry.resource.id] = { mode: unknownIds.has(entry.resource.id) ? "unknown" : "none" };
  }
  for (const entry of effective?.providerConfigs || []) entries[entry.resource.id] = { mode: "none" };

  const unknown = (effective?.unknown || []).map(({ kind, locator, reason }) => ({ kind, locator, reason }));
  if (provider === "claude-code") {
    unknown.push({ kind: "memory", locator: "~/.claude/projects/…/memory/MEMORY.md", reason: "Claude Code can load its auto memory at startup; Context Room does not measure it." });
  }

  if (provider === "codex") {
    const { limit, source } = codexProjectDocLimit({ root, home });
    const used = (effective?.instructions || [])
      .filter((entry) => entry.application?.scope !== "device")
      .reduce((sum, entry) => sum + (entries[entry.resource.id]?.bytes || 0), 0);
    limits.unshift({ id: "codex-project-doc", label: "Codex project instructions", used, max: limit, unit: "bytes", source });
  }

  return { schemaVersion: "context-room.context-cost/1", method: CONTEXT_COST_METHOD, startup, onDemand, unknown, limits, entries };
}
