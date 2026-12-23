import test from "node:test";
import assert from "node:assert/strict";
import { parseToml } from "../src/toml_strict.mjs";

const plain = (text) => JSON.parse(JSON.stringify(parseToml(text).value));

test("the strict TOML reader knows what a config file can hold", () => {
  assert.deepEqual(plain([
    "# note", 'model = "a#b" # end', "'quoted key'.x = 'C:\\dir'", "n = [1, 2.5e3, 0xff, 1_000, # c", "  -inf, 1979-05-27T07:32:00Z,]", "",
    "[a.b]", 'text = """', "[[skills.config]]", 'say ""quote"" \\', "   joined \\u00e9\"\"\"\"", "raw = '''it's'''", "[a]", "on = true", "[[list]]", "p = { x = 1, y.z = [] }", "[list.sub]", "k = false", "[[list]]", "",
  ].join("\n")), {
    model: "a#b", "quoted key": { x: "C:\\dir" }, n: [{ literal: "1" }, { literal: "2.5e3" }, { literal: "0xff" }, { literal: "1_000" }, { literal: "-inf" }, { literal: "1979-05-27T07:32:00Z" }],
    a: { b: { text: '[[skills.config]]\nsay ""quote"" joined é"', raw: "it's" }, on: true }, list: [{ p: { x: { literal: "1" }, y: { z: [] } }, sub: { k: false } }, {}],
  });
  assert.equal(parseToml("a = 1\r\n[b]\r\nc = 'x'\r\n").blocks[1].entries[0].path[0], "c");
  const text = "[[skills.config]]\nenabled = true # why\n", [{ start, end }] = parseToml(text).blocks[1].entries;
  assert.equal(text.slice(start, end), "true");
  assert.equal(Object.keys(parseToml('__proto__ = "x"').value)[0], "__proto__");
});

test("the strict TOML reader follows Codex: TOML 1.1", () => {
  assert.deepEqual(plain('exporter = { otlp-http = {\n  endpoint = "x", # why\n  headers = { "a-b" = "c", }\n}}\nempty = {\n}\r\nat = 07:32\nday = 2026-01-02T07:32Z\nesc = "\\e\\x41"\n[next]\non = true\n'),
    { exporter: { "otlp-http": { endpoint: "x", headers: { "a-b": "c" } } }, empty: {}, at: { literal: "07:32" }, day: { literal: "2026-01-02T07:32Z" }, esc: "\x1bA", next: { on: true } });
});

test("the strict TOML reader refuses what is not TOML, and never quotes it", () => {
  for (const text of ["a = [1,", "a", "a = ", "a = 1 b = 2", "a = 1\na = 2", "[a]\n[a]", "a = 1\n[a]", "[[a]]\n[a]", "[a]\n[[a]]", "a = [1]\n[[a]]", "a = {}\n[a.b]", "a.b = 1\n[a]", "[a.b.c]\nz = 9\n[a]\nb.c.t = 1", "a = {,}", "a = {x = 1,,}", "a = {x = 1\n", "a = {x = 1 y = 2}", "a = {x\n= 1}", "a = {x = 1,\nx = 2}", "a = 7:32", 'a = "\\x4"',
    'a = "x', 'a = "\\q"', "a = 'x\ny'", 'a = """x', "a = 01", "a = 1__0", "a = tru", "a = truex", "[a", "[[a]", "[]", "a = \u0001", "a = 'secret-value' oops", "\ufeffa = 1", 'a = "\\ud800"', "a = " + "[".repeat(500)]) {
    assert.throws(() => parseToml(text), (error) => error.code === "toml_invalid" && /^line \d+$/.test(error.message), JSON.stringify(text.slice(0, 40)));
  }
});
