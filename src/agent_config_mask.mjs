// Agent configuration files hold MCP secrets: env values, headers, tokens. Context Room shows their key names, never
// their values (audit lot 1, item 1, 2026-12-17). The mask keeps the file shape: each secret value becomes the string
// "[redacted:xxxxxxxx]", where xxxxxxxx is a keyed fingerprint of the raw value. A changed value thus shows as a changed
// line without its value, and a save of masked text puts back the raw value whose fingerprint matches.
import { execFileSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SECRET_TABLES = new Set(["env", "headers", "http_headers"]);
// Tables whose values name an environment variable, never hold a secret.
const NAME_TABLES = new Set(["env_http_headers"]);
const SECRET_KEY = /(token|secret|password|passwd|api[_-]?key|apikey|authorization|bearer|cookie|credential|private[_-]?key|access[_-]?key)/i;
const NAME_KEY = /(_env_var|^env_vars|^env_key)$/i;
const PLACEHOLDER = /"\[redacted:([0-9a-f]{8})\]"/g;

// One key per process: a fingerprint means nothing outside the process that made it.
const PROCESS_KEY = randomBytes(32);

/** True for the agent configuration files whose values Context Room masks: any .mcp.json and any .codex/config.toml. */
export function isMaskedAgentConfig(relPath) {
  const normalized = String(relPath || "").replaceAll("\\", "/");
  const base = path.posix.basename(normalized);
  return base === ".mcp.json" || (base === "config.toml" && path.posix.basename(path.posix.dirname(normalized)) === ".codex");
}

function secretPath(keys) {
  const names = keys.map((key) => String(key).toLowerCase());
  if (names.some((name) => NAME_TABLES.has(name))) return false;
  if (names.some((name) => SECRET_TABLES.has(name))) return true;
  const at = names.indexOf("shell_environment_policy");
  if (at >= 0 && names[at + 1] === "set") return true;
  const last = names.at(-1) || "";
  return SECRET_KEY.test(last) && !NAME_KEY.test(last);
}

// ---- JSON (tolerant: comments and trailing commas do not stop it) ----
function jsonSpans(text) {
  const spans = [];
  const stack = [];
  let i = 0;
  const top = () => stack.at(-1);
  const pathKeys = () => {
    const keys = [];
    for (const frame of stack) if (frame.type === "obj" && frame.key != null) keys.push(frame.key);
    return keys;
  };
  const value = (start, end) => {
    const frame = top();
    if (frame?.type === "obj") { if (secretPath(pathKeys())) spans.push([start, end]); frame.expectKey = false; }
    else if (frame?.type === "arr") { if (secretPath(pathKeys())) spans.push([start, end]); }
  };
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) { i += 1; continue; }
    if (ch === "/" && text[i + 1] === "/") { while (i < text.length && text[i] !== "\n") i += 1; continue; }
    if (ch === "/" && text[i + 1] === "*") { const end = text.indexOf("*/", i + 2); i = end < 0 ? text.length : end + 2; continue; }
    if (ch === "{" || ch === "[") {
      const frame = top();
      if (frame?.type === "obj") frame.expectKey = false;
      stack.push(ch === "{" ? { type: "obj", key: null, expectKey: true } : { type: "arr" });
      i += 1; continue;
    }
    if (ch === "}" || ch === "]") { stack.pop(); i += 1; continue; }
    if (ch === ",") { const frame = top(); if (frame?.type === "obj") { frame.expectKey = true; frame.key = null; } i += 1; continue; }
    if (ch === ":") { i += 1; continue; }
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      const end = Math.min(j + 1, text.length);
      const frame = top();
      if (frame?.type === "obj" && frame.expectKey) {
        try { frame.key = JSON.parse(text.slice(i, end)); } catch { frame.key = text.slice(i + 1, end - 1); }
        frame.expectKey = false;
      } else value(i, end);
      i = end; continue;
    }
    let j = i;
    while (j < text.length && !/[\s,\]\}:]/.test(text[j])) j += 1;
    if (j === i) j = i + 1;
    value(i, j);
    i = j;
  }
  return spans;
}

// ---- TOML ----
function tomlKey(text, i, stop) {
  const keys = [];
  let current = "";
  while (i < text.length && !stop(text[i])) {
    const ch = text[i];
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < text.length && text[j] !== ch && text[j] !== "\n") j += ch === '"' && text[j] === "\\" ? 2 : 1;
      current += text.slice(i + 1, j);
      i = j + 1; continue;
    }
    if (ch === ".") { keys.push(current.trim()); current = ""; i += 1; continue; }
    current += ch; i += 1;
  }
  keys.push(current.trim());
  return { keys: keys.filter((key) => key !== ""), end: i };
}

function tomlSpans(text) {
  const spans = [];
  let i = 0;
  let table = [];
  const skipBlank = (newlines) => {
    while (i < text.length) {
      const ch = text[i];
      if (ch === " " || ch === "\t" || ch === "\r" || (newlines && ch === "\n")) i += 1;
      else if (ch === "#") { while (i < text.length && text[i] !== "\n") i += 1; }
      else break;
    }
  };
  const parseValue = (keys) => {
    skipBlank(false);
    const start = i;
    const ch = text[i];
    if (ch === "{") {
      i += 1;
      while (i < text.length) {
        skipBlank(true);
        if (text[i] === "}") { i += 1; break; }
        if (text[i] === ",") { i += 1; continue; }
        const key = tomlKey(text, i, (c) => c === "=" || c === "}" || c === "\n");
        i = key.end;
        if (text[i] !== "=") { if (text[i] === "}") { i += 1; break; } i += 1; continue; }
        i += 1;
        parseValue([...keys, ...key.keys]);
      }
      return;
    }
    if (ch === "[") {
      i += 1;
      while (i < text.length) {
        skipBlank(true);
        if (text[i] === "]") { i += 1; break; }
        if (text[i] === ",") { i += 1; continue; }
        const before = i;
        parseValue(keys);
        if (i === before) i += 1;
      }
      return;
    }
    if (ch === '"' || ch === "'") {
      const triple = text.startsWith(ch.repeat(3), i);
      if (triple) {
        const end = text.indexOf(ch.repeat(3), i + 3);
        i = end < 0 ? text.length : end + 3;
        while (text[i] === ch) i += 1;
      } else {
        let j = i + 1;
        while (j < text.length && text[j] !== ch && text[j] !== "\n") j += ch === '"' && text[j] === "\\" ? 2 : 1;
        i = Math.min(j + 1, text.length);
      }
    } else {
      while (i < text.length && !/[,\]\}\n#]/.test(text[i])) i += 1;
      let end = i;
      while (end > start && /\s/.test(text[end - 1])) end -= 1;
      if (end > start && secretPath(keys)) spans.push([start, end]);
      return;
    }
    if (secretPath(keys)) spans.push([start, i]);
  };
  while (i < text.length) {
    skipBlank(true);
    if (i >= text.length) break;
    if (text[i] === "[") {
      const double = text[i + 1] === "[";
      const key = tomlKey(text, i + (double ? 2 : 1), (c) => c === "]" || c === "\n");
      table = key.keys;
      i = key.end;
      while (i < text.length && text[i] !== "\n") i += 1;
      continue;
    }
    const key = tomlKey(text, i, (c) => c === "=" || c === "\n");
    i = key.end;
    if (text[i] !== "=") { i += 1; continue; }
    i += 1;
    parseValue([...table, ...key.keys]);
    while (i < text.length && text[i] !== "\n") { if (text[i] === "#") { while (i < text.length && text[i] !== "\n") i += 1; break; } i += 1; }
  }
  return spans;
}

const fingerprint = (raw, key) => createHmac("sha256", key).update(raw).digest("hex").slice(0, 8);

function spansOf(relPath, text) {
  return path.posix.basename(String(relPath || "").replaceAll("\\", "/")) === ".mcp.json" ? jsonSpans(text) : tomlSpans(text);
}

/** The text with every secret value replaced by "[redacted:xxxxxxxx]"; other text unchanged. */
export function maskAgentConfigSecrets(relPath, text, { key = PROCESS_KEY } = {}) {
  const source = String(text ?? "");
  if (!isMaskedAgentConfig(relPath) || !source) return source;
  let out = "";
  let at = 0;
  for (const [start, end] of spansOf(relPath, source)) {
    if (start < at) continue;
    out += source.slice(at, start) + '"[redacted:' + fingerprint(source.slice(start, end), key) + ']"';
    at = end;
  }
  return out + source.slice(at);
}

/** True when the text holds at least one placeholder. */
export const hasAgentConfigPlaceholder = (text) => new RegExp(PLACEHOLDER.source).test(String(text ?? ""));

/**
 * A masked text made whole again: each placeholder takes back the raw value with the same fingerprint, read from the
 * raw sources (the file on disk, its review base). `missing` counts placeholders no source explains.
 */
export function unmaskAgentConfigSecrets(relPath, text, rawSources = [], { key = PROCESS_KEY } = {}) {
  const values = new Map();
  for (const raw of rawSources) {
    const source = String(raw ?? "");
    if (!source) continue;
    for (const [start, end] of spansOf(relPath, source)) values.set(fingerprint(source.slice(start, end), key), source.slice(start, end));
  }
  let missing = 0;
  const content = String(text ?? "").replace(PLACEHOLDER, (match, id) => {
    if (values.has(id)) return values.get(id);
    missing += 1;
    return match;
  });
  return { content, missing };
}

/**
 * A Git patch of an agent configuration file with masked lines only: the header (paths, new file, rename) stays, the
 * hunks are made again from the masked base and the masked current text. "" when Git cannot make them: never raw text.
 */
export function maskAgentConfigPatch(relPath, patch, base, current, { key = PROCESS_KEY } = {}) {
  const text = String(patch || "");
  if (!isMaskedAgentConfig(relPath) || !text) return text;
  const hunk = text.startsWith("@@") ? 0 : text.indexOf("\n@@") + 1;
  if (hunk <= 0 && !text.startsWith("@@")) return /^[-+](?![-+]{2} )/m.test(text) ? "" : text;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "cr-masked-diff-"));
  try {
    const left = path.join(directory, "a"), right = path.join(directory, "b");
    fs.writeFileSync(left, maskAgentConfigSecrets(relPath, base, { key }));
    fs.writeFileSync(right, maskAgentConfigSecrets(relPath, current, { key }));
    let out = "";
    try {
      out = execFileSync("git", ["diff", "--no-index", "--no-color", "--no-ext-diff", "--", left, right], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    } catch (error) {
      if (error?.status !== 1) return "";
      out = String(error.stdout || "");
    }
    const start = out.startsWith("@@") ? 0 : out.indexOf("\n@@") + 1;
    return text.slice(0, hunk) + (start > 0 || out.startsWith("@@") ? out.slice(start) : "");
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}
