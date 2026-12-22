import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { renderAppHtml } from "../src/context_room.mjs";
import { createMarkdownRenderer } from "../src/ui/markdown.mjs";

const escapeHtml = (value) => String(value || "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const renderer = (known = []) => createMarkdownRenderer({ escapeHtml, currentDocumentDirectory: () => "docs", isKnownContextRoomFile: (path) => known.includes(path), docLinkCheck: () => "" });
const reader = { renderMermaid: true, semantic: true, interactiveLinks: true, reader: true, figureLines: true };

test("the classic page and the new page use the same Markdown renderer", () => {
  const shared = fs.readFileSync(new URL("../src/ui/markdown.mjs", import.meta.url), "utf8").split(/\n\/\/ #(?:end)?region.*\n/)[1];
  const page = renderAppHtml();
  assert.ok(shared.length > 10_000 && page.includes(shared), "the page carries the text of src/ui/markdown.mjs");
  for (const name of Object.keys(renderer())) assert.equal(page.split("function " + name + "(").length, 2, name + " is defined once");
});

test("every block of a rendered document says which source lines it comes from", () => {
  const text = ["---", "id: a", "---", "# Title", "", "- one", "- two", "```mermaid", "graph TD", "  A-->B", "```", "| a | b |", "|---|---|", "text", "```js", "code", "```"].join("\n");
  const html = renderer().renderMarkdownLines(text, reader), lines = new Set();
  for (const [tag] of html.matchAll(/<[^>]*data-line-index="[^>]*>/g)) {
    const from = Number(tag.match(/data-line-index="(\d+)"/)[1]), to = Number(tag.match(/data-line-end="(\d+)"/)?.[1] ?? from);
    for (let line = from; line <= to; line += 1) { assert.ok(!lines.has(line), "line " + line + " comes once"); lines.add(line); }
  }
  assert.deepEqual([...lines].sort((a, b) => a - b), text.split("\n").map((_, index) => index));
  assert.match(html, /data-line-index="7" data-line-end="10" data-mermaid-document/);
});

test("a document cannot bring markup, a script or an outside address into the page", () => {
  const html = renderer(["docs/a.png"]).renderMarkdownLines(["<script>alert(1)</script>", "<img src=x onerror=alert(1)>", "![x](https://out.example/a.png)", "[y](javascript:alert(1))", "[z](https://out.example/)", "![in](a.png)", '[q](a.png"onclick="x)'].join("\n"), reader);
  const tags = html.match(/<[a-z][^>]*>/g).join("\n");
  assert.doesNotMatch(tags, /<(?:script|iframe|object|embed|style|link)|\s(?:src|srcset|style|on\w+)=|href="(?!#)/);
  assert.match(html, /<img class="markdown-image" data-md-image="docs\/a.png" alt="in">/);
});
