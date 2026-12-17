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
// A whole value becomes "[redacted:xxxxxxxx]" (quotes included); a secret inside a string (a --token= flag, a URL
// password or query key) becomes [redacted:xxxxxxxx] in place, so the rest of the string stays readable.
const PLACEHOLDER = /"\[redacted:([0-9a-f]{8})\]"|\[redacted:([0-9a-f]{8})\]/g;
const ANY_PLACEHOLDER = /\[redacted:[0-9a-f]{8}\]/;
// Flags of a command line whose value is a secret (--token=x, --api-key x); a flag naming a variable or a file is not.
const SECRET_FLAG = /(token|secret|password|passwd|api[_-]?key|apikey|auth|credential|private[_-]?key|access[_-]?key|cookie|bearer)/i;
const NAME_FLAG = /(env|env[_-]?var|var|file|path|type|url)$/i;
const HEADER_FLAGS = new Set(["-H", "--header"]);
// URL query keys whose value is a secret (?token=, &key=, &sig=).
const SECRET_QUERY = /(token|secret|password|passwd|pass|key|auth|signature|^sig$|credential|session)/i;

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
  const value = (start, end, string = false) => {
    const frame = top();
    if (frame?.type === "obj") frame.expectKey = false;
    if (frame?.type !== "obj" && frame?.type !== "arr") return;
    const keys = pathKeys();
    if (secretPath(keys)) return void spans.push([start, end]);
    if (!string) { if (frame.type === "arr") frame.flag = null; return; }
    // The array of an "args" key: a command line (the key of the frame below the array).
    const parent = stack.at(-2);
    const args = frame.type === "arr" && parent?.type === "obj" && String(parent.key || "").toLowerCase() === "args";
    const found = stringSecretSpans(text, start + 1, end - 1, args ? frame : null);
    if (found === "whole") spans.push([start, end]); else spans.push(...found);
  };
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) { i += 1; continue; }
    if (ch === "/" && text[i + 1] === "/") { while (i < text.length && text[i] !== "\n") i += 1; continue; }
    if (ch === "/" && text[i + 1] === "*") { const end = text.indexOf("*/", i + 2); i = end < 0 ? text.length : end + 2; continue; }
    if (ch === "{" || ch === "[") {
      const frame = top();
      if (frame?.type === "obj") frame.expectKey = false;
      stack.push(ch === "{" ? { type: "obj", key: null, expectKey: true } : { type: "arr", flag: null });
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
      } else value(i, end, true);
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
  const parseValue = (keys, line = null) => {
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
      // An "args" array is a command line: a secret flag makes the next item secret.
      const state = String(keys.at(-1) || "").toLowerCase() === "args" ? { flag: null } : null;
      i += 1;
      while (i < text.length) {
        skipBlank(true);
        if (text[i] === "]") { i += 1; break; }
        if (text[i] === ",") { i += 1; continue; }
        const before = i;
        parseValue(keys, state);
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
        if (!secretPath(keys)) {
          const found = stringSecretSpans(text, start + 1, Math.max(start + 1, i - 1), line);
          if (found === "whole") spans.push([start, i]); else spans.push(...found);
          return;
        }
      }
    } else {
      if (line) line.flag = null;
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

/**
 * Secret parts of one string value (body = text[from, to)): a URL password or token user, a secret URL query value,
 * and in a command line ("args", with its state) a --flag=value, the item after a bare secret flag, the value of a
 * -H header, a NAME=value whose name looks secret. "whole" when the whole item is the secret.
 */
function stringSecretSpans(text, from, to, line) {
  const body = text.slice(from, to);
  const spans = [];
  if (line) {
    const flag = line.flag;
    line.flag = null;
    if (flag === "value") return "whole";
    if (flag === "header") {
      const colon = body.indexOf(":");
      if (colon < 0) return "whole";
      let start = colon + 1;
      while (body[start] === " ") start += 1;
      return start < body.length ? [[from + start, to, true]] : [];
    }
    if (HEADER_FLAGS.has(body)) line.flag = "header";
    const named = body.match(/^(--?[A-Za-z0-9_.-]+)=([\s\S]+)$/) || body.match(/^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]+)$/);
    if (named && SECRET_FLAG.test(named[1]) && !NAME_FLAG.test(named[1]) && !/^[a-z][a-z0-9+.-]*:\/\//i.test(named[2])) {
      return [[from + named[1].length + 1, to, true]];
    }
    if (/^--?[A-Za-z0-9_.-]+$/.test(body) && SECRET_FLAG.test(body) && !NAME_FLAG.test(body)) line.flag = "value";
  }
  for (const match of body.matchAll(/[a-z][a-z0-9+.-]*:\/\/([^\s\/@"'?#]+)@/gi)) {
    const userStart = match.index + match[0].indexOf("//") + 2;
    const colon = match[1].indexOf(":");
    spans.push(colon < 0 ? [from + userStart, from + userStart + match[1].length, true] : [from + userStart + colon + 1, from + userStart + match[1].length, true]);
  }
  for (const match of body.matchAll(/[?&]([^=&#\s"'?]+)=([^&#\s"']*)/g)) {
    if (!match[2] || !SECRET_QUERY.test(match[1])) continue;
    const start = match.index + match[0].length - match[2].length;
    spans.push([from + start, from + start + match[2].length, true]);
  }
  return spans.filter(([start, end]) => end > start).sort((left, right) => left[0] - right[0]);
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
  for (const [start, end, inner] of spansOf(relPath, source)) {
    if (start < at) continue;
    const id = fingerprint(source.slice(start, end), key);
    out += source.slice(at, start) + (inner ? "[redacted:" + id + "]" : '"[redacted:' + id + ']"');
    at = end;
  }
  return out + source.slice(at);
}

/** True when the text holds at least one placeholder. */
export const hasAgentConfigPlaceholder = (text) => ANY_PLACEHOLDER.test(String(text ?? ""));

/**
 * A masked text made whole again: each placeholder takes back the raw value with the same fingerprint, read from the
 * raw sources (the file on disk, its review base). `missing` counts placeholders no source explains.
 */
export function unmaskAgentConfigSecrets(relPath, text, rawSources = [], { key = PROCESS_KEY } = {}) {
  const whole = new Map();
  const inside = new Map();
  for (const raw of rawSources) {
    const source = String(raw ?? "");
    if (!source) continue;
    for (const [start, end, inner] of spansOf(relPath, source)) (inner ? inside : whole).set(fingerprint(source.slice(start, end), key), source.slice(start, end));
  }
  let missing = 0;
  const content = String(text ?? "").replace(PLACEHOLDER, (match, wholeId, innerId) => {
    const values = wholeId ? whole : inside;
    const id = wholeId || innerId;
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
