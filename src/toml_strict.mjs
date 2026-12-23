// A strict TOML 1.1 reader for one use: change one value of a person's config file as text, and prove that nothing else
// changed. It gives the values and the place of each one. Anything it does not know is an error, so the caller writes
// nothing. An error names a line, never its text: a config file can hold keys. 1.1, because Codex reads 1.1: there, an
// inline table can take several lines.
const BARE = /[A-Za-z0-9_-]+/y;
const STAMP = /(?:\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:[Zz]|[+-]\d{2}:\d{2})?)?|\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)/y;
const NUMBER = /(?:0x[0-9A-Fa-f](?:_?[0-9A-Fa-f])*|0o[0-7](?:_?[0-7])*|0b[01](?:_?[01])*|[+-]?(?:inf|nan|(?:0|[1-9](?:_?\d)*)(?:\.\d(?:_?\d)*)?(?:[eE][+-]?\d(?:_?\d)*)?))/y;
const ESCAPES = { b: "\b", t: "\t", n: "\n", f: "\f", r: "\r", e: "\x1b", '"': '"', "\\": "\\" };
const MAX_DEPTH = 64;

/**
 * `{ value, blocks }`. `value`: tables without prototype, strings and booleans as such, numbers and dates as
 * `{ literal }`. `blocks`: the root, then each [table] and [[array table]] in file order, as
 * `{ path, array, entries: [{ path, start, end }] }`; start and end are the place of the value in the text.
 */
export function parseToml(text) {
  let at = 0;
  const fail = () => { throw Object.assign(new Error("line " + text.slice(0, at).split("\n").length), { code: "toml_invalid" }); };
  // How a table came to be decides whether it can still grow: header, implied (by a longer header), dotted, inline, list.
  const kinds = new WeakMap();
  const make = (kind) => { const table = Object.create(null); kinds.set(table, kind); return table; };
  const match = (pattern) => { pattern.lastIndex = at; const found = pattern.exec(text); if (!found) return null; at = pattern.lastIndex; return found[0]; };
  const space = () => { while (text[at] === " " || text[at] === "\t") at += 1; };
  const control = (ch) => (ch < " " && ch !== "\t") || ch === "\x7f";
  const newline = () => { if (text[at] === "\n") at += 1; else if (text[at] === "\r" && text[at + 1] === "\n") at += 2; else return false; return true; };
  const comment = () => { if (text[at] !== "#") return; while (at < text.length && text[at] !== "\n" && !(text[at] === "\r" && text[at + 1] === "\n")) { if (control(text[at])) fail(); at += 1; } };
  const lineEnd = () => { space(); comment(); if (at < text.length && !newline()) fail(); };
  const blank = () => { do { space(); comment(); } while (newline()); };

  function escaped() {
    const ch = text[at + 1];
    if (Object.hasOwn(ESCAPES, ch || "")) { at += 2; return ESCAPES[ch]; }
    const size = ch === "x" ? 2 : ch === "u" ? 4 : ch === "U" ? 8 : 0, hex = text.slice(at + 2, at + 2 + size), point = Number.parseInt(hex, 16);
    if (!size || !/^[0-9A-Fa-f]+$/.test(hex) || hex.length !== size || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) fail();
    at += 2 + size;
    return String.fromCodePoint(point);
  }
  function string(many) {
    const quote = text[at], triple = quote.repeat(3), parts = [];
    if (many && text.startsWith(triple, at)) {
      at += 3;
      newline();
      for (;;) {
        if (at >= text.length) fail();
        if (text.startsWith(triple, at)) {
          at += 3;
          // One or two more quotes belong to the text.
          for (let more = 0; more < 2 && text[at] === quote; more += 1) { parts.push(quote); at += 1; }
          return parts.join("");
        }
        const from = at;
        if (newline()) { parts.push(text.slice(from, at)); continue; }
        if (quote === '"' && text[at] === "\\") {
          const rest = /\\[ \t]*\r?\n/y;
          if (match(rest)) { while (space(), newline()); continue; }
          parts.push(escaped());
          continue;
        }
        if (control(text[at])) fail();
        parts.push(text[at]);
        at += 1;
      }
    }
    at += 1;
    while (text[at] !== quote) {
      if (at >= text.length || control(text[at])) fail();
      if (quote === '"' && text[at] === "\\") parts.push(escaped()); else { parts.push(text[at]); at += 1; }
    }
    at += 1;
    return parts.join("");
  }
  function key() {
    const path = [];
    for (;;) {
      space();
      const part = text[at] === '"' || text[at] === "'" ? string(false) : match(BARE);
      if (part == null) fail();
      path.push(part);
      space();
      if (text[at] !== ".") return path;
      at += 1;
    }
  }
  function value(depth) {
    if (depth > MAX_DEPTH) fail();
    const ch = text[at];
    if (ch === '"' || ch === "'") return string(true);
    if (ch === "[") {
      const list = [];
      at += 1;
      for (;;) {
        blank();
        if (text[at] === "]") { at += 1; return list; }
        list.push(value(depth + 1));
        blank();
        if (text[at] === ",") at += 1; else if (text[at] !== "]") fail();
      }
    }
    if (ch === "{") {
      const table = make("inline");
      at += 1;
      for (;;) {
        blank();
        if (text[at] === "}") { at += 1; return table; }
        entry(table, depth + 1);
        blank();
        if (text[at] === ",") at += 1; else if (text[at] !== "}") fail();
      }
    }
    const word = match(/true|false/y), literal = word || match(STAMP) || match(NUMBER);
    if (!literal || (at < text.length && !/[\s,\]}#]/.test(text[at]))) fail();
    return word ? word === "true" : { literal };
  }
  function entry(table, depth) {
    const path = key();
    if (text[at] !== "=") fail();
    at += 1;
    space();
    let own = table;
    for (const part of path.slice(0, -1)) {
      if (!(part in own)) own[part] = make("dotted");
      own = own[part];
      if (kinds.get(own) !== "dotted") fail();
    }
    const name = path.at(-1);
    if (name in own) fail();
    const start = at;
    own[name] = value(depth);
    return { path, start, end: at };
  }

  const root = make("header"), blocks = [{ path: [], array: false, entries: [] }];
  let table = root;
  for (;;) {
    blank();
    if (at >= text.length) return { value: root, blocks };
    if (text[at] !== "[") { blocks.at(-1).entries.push(entry(table, 0)); lineEnd(); continue; }
    const array = text[at + 1] === "[";
    at += array ? 2 : 1;
    const path = key();
    if (text[at] !== "]" || (array && text[at + 1] !== "]")) fail();
    at += array ? 2 : 1;
    let own = root;
    for (const part of path.slice(0, -1)) {
      if (!(part in own)) own[part] = make("implied");
      own = own[part];
      if (kinds.get(own) === "list") own = own.at(-1);
      if (!["header", "implied", "dotted"].includes(kinds.get(own))) fail();
    }
    const name = path.at(-1), known = own[name];
    if (array) {
      if (!(name in own)) { own[name] = []; kinds.set(own[name], "list"); } else if (kinds.get(known) !== "list") fail();
      own[name].push(table = make("header"));
    } else {
      if (name in own && kinds.get(known) !== "implied") fail();
      table = name in own ? known : own[name] = make("header");
      kinds.set(table, "header");
    }
    lineEnd();
    blocks.push({ path, array, entries: [] });
  }
}
