import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { sectionRecords, findSection } from "../src/documentation.mjs";

const skill = join(dirname(fileURLToPath(import.meta.url)), "..", ".codex", "skills", "context-room-html-docs");
const checker = join(skill, "scripts", "check-set.mjs");
const templates = join(skill, "templates");
const run = (...a) => spawnSync(process.execPath, [checker, ...a], { encoding: "utf8" });

test("the templates pass with placeholders allowed", () => {
  const r = run(templates, "--allow-placeholders");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /11 pages/);
});

test("the templates fail without --allow-placeholders", () => {
  const r = run(templates);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /placeholder \{\{ left/);
});

test("set.css: five fixed hues plus white, generic role and state names, under 24 KB", () => {
  const css = readFileSync(join(templates, "set.css"), "utf8");
  assert.ok(Buffer.byteLength(css) < 24576);
  const hues = [...new Set((css.match(/#[0-9a-f]{3,8}\b/gi) || []).map((h) => h.toLowerCase()))].sort();
  assert.deepEqual(hues, ["#0072b2", "#0a7d5a", "#64748b", "#c62828", "#e69f00", "#fff"]);
  assert.doesNotMatch(css, /rgb\(|hsl\(/i);
  assert.match(css, /data-role=system/);
  assert.match(css, /data-state=ok/);
  assert.doesNotMatch(css, /data-role=room|data-state=accepted|--set-room/);
});

test("the templates are real pages: no placeholder in the text a reader sees", () => {
  const out = mkdtempSync(join(tmpdir(), "html-docs-real-"));
  run(templates, "--allow-placeholders", "--text", out);
  for (const f of readdirSync(out)) assert.doesNotMatch(readFileSync(join(out, f), "utf8").replace(/\[-> [^\]]*\]/g, ""), /\{\{/, f);
});

test("a broken set gives the expected errors", () => {
  const dir = mkdtempSync(join(tmpdir(), "html-docs-set-"));
  cpSync(templates, dir, { recursive: true });
  const edit = (f, fn) => writeFileSync(join(dir, f), fn(readFileSync(join(dir, f), "utf8")));
  edit("concept.view.html", (s) => s
    .replace('href="mechanism.view.html"', 'href="gone.view.html"')
    .replace('<h2 id="in-short">In short</h2>', '<h2 id="in-brief">In brief</h2>')
    .replace('<a rel="up" href="hub.view.html">', '<a rel="up" href="tour.view.html#no-such-anchor">'));
  writeFileSync(join(dir, "orphan.view.html"), readFileSync(join(dir, "decision.view.html"), "utf8").replace("guide.decision", "guide.orphan"));
  const r = run(dir, "--allow-placeholders");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /link to a missing file: gone\.view\.html/);
  assert.match(r.stdout, /anchor not found: tour\.view\.html#no-such-anchor/);
  assert.match(r.stdout, /concept\.view\.html: required block missing: "In short"/);
  assert.match(r.stdout, /orphan\.view\.html: page not reachable/);
  const json = JSON.parse(run(dir, "--allow-placeholders", "--json").stdout);
  assert.ok(json.errors >= 4);
});

test("--text writes one plain-text file per page, headings prefixed", () => {
  const out = mkdtempSync(join(tmpdir(), "html-docs-text-"));
  const r = run(templates, "--allow-placeholders", "--text", out);
  assert.equal(r.status, 0, r.stdout);
  assert.equal(readdirSync(out).length, 11);
  const t = readFileSync(join(out, "concept.view.txt"), "utf8");
  assert.match(t, /^# Live version and preview$/m);
  assert.match(t, /^# In short$/m);
  assert.doesNotMatch(t, /<|rel=/);
});

test("a set without its set.css is an error", () => {
  const dir = mkdtempSync(join(tmpdir(), "html-docs-nocss-"));
  cpSync(templates, dir, { recursive: true });
  rmSync(join(dir, "set.css"));
  const r = run(dir, "--allow-placeholders");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /stylesheet not found: set\.css/);
});

test("no template uses footer.cr-footer, which the reader shows as one row", () => {
  for (const f of readdirSync(templates).filter((f) => f.endsWith(".html"))) assert.doesNotMatch(readFileSync(join(templates, f), "utf8"), /class="cr-footer"/, f);
});

// ---- helpers: a small valid set built in a temporary folder
// Previous = Up gives one link only: the helper drops Previous then
const pager = (prev, next, up = "index.view.html") => (prev && prev !== up ? '<a rel="prev" href="' + prev + '">Previous</a>' : "") + '<a rel="up" href="' + up + '">Up</a>' + (next ? '<a rel="next" href="' + next + '">Next</a>' : "");
const page = ({ id, type = "concept", guide = "", body = "", prev, next, glossary = "" }) => [
  "<!doctype html>", "<!--", "context_room:", "  id: guide." + id, "  depends_on:", "    - system.x", "-->",
  '<html lang="en"><head><meta charset="utf-8"><title>' + id + '</title><link rel="stylesheet" href="set.css"></head><body>',
  '<main class="cr-page" data-page-type="' + type + '">',
  '<nav class="set-crumb"><a href="index.view.html">Home</a> › <span aria-current="page">' + id + "</span></nav>",
  '<header class="cr-header"><div><p class="cr-kicker">k</p><h1>' + id + "</h1><p>A question?</p>" + (guide ? '<p class="set-guide">' + guide + "</p>" : "") + "</div></header>",
  '<section class="cr-callout"><h2 id="in-short">In short</h2><p>Short.</p></section>',
  body,
  '<section><h2 id="check-yourself">Check yourself</h2><details><summary>One?</summary><p>a</p></details><details><summary>Two?</summary><p>b</p></details></section>',
  '<section class="cr-callout"><h2 id="remember">Remember</h2><ul><li>x</li></ul></section>',
  '<footer class="set-foot"><h2 id="sources-of-truth">Sources of truth</h2><ul><li>x</li></ul><nav class="set-pager">' + pager(prev, next) + "</nav></footer>",
  "</main></body></html>", "",
].join("\n");
const mkSet = (files) => {
  const dir = mkdtempSync(join(tmpdir(), "html-docs-rule-"));
  cpSync(join(templates, "set.css"), join(dir, "set.css"));
  for (const [f, html] of Object.entries(files)) writeFileSync(join(dir, f), html);
  return dir;
};
const home = (body = "", next = "a.view.html") => page({ id: "index", type: "home", body, next });
const warnings = (r) => r.stdout.split("\n").filter((l) => l.startsWith("warning "));
const lines = (r, re) => r.stdout.split("\n").filter((l) => re.test(l));

test("rule 1: only an h2 without id is an error; an h3 without id is silent", () => {
  const dir = mkSet({
    "index.view.html": home("", "a.view.html"),
    "a.view.html": page({ id: "a", prev: "index.view.html", body: '<section><h2>No id here</h2><h3>Quiet</h3><h3 id="odd-id">Another</h3></section>' }),
  });
  const r = run(dir);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /a\.view\.html: h2 "No id here" has no id/);
  assert.doesNotMatch(r.stdout, /h3 "Quiet"/);
  assert.match(r.stdout, /warning a\.view\.html: id odd-id differs from the slug of its text \(another\)/);
});

test("rule 2: a missing link is an error inside the set folder, a warning outside it", () => {
  const dir = mkSet({
    "index.view.html": home(),
    "a.view.html": page({ id: "a", prev: "index.view.html", body: '<section><h2 id="x">X</h2><p><a href="gone.view.html">Inside</a> <a href="../outside/doc.md">Outside</a></p></section>' }),
  });
  const r = run(dir);
  assert.match(r.stdout, /ERROR   a\.view\.html: link to a missing file: gone\.view\.html/);
  assert.doesNotMatch(r.stdout, /ERROR.*outside/);
  assert.match(r.stdout, /warning a\.view\.html: link to a file outside the set is absent here: \.\.\/outside\/doc\.md \(check the set in its place in the project\)/);
});

test("rule 3: --text shows the target after each link text", () => {
  const out = mkdtempSync(join(tmpdir(), "html-docs-text-"));
  const dir = mkSet({
    "index.view.html": home('<section><h2 id="x">X</h2><p>See <a href="a.view.html#in-short">the page</a> and <a href="" data-cr-document="owner.one">the owner</a>.</p></section>'),
    "a.view.html": page({ id: "a", prev: "index.view.html" }),
  });
  run(dir, "--text", out);
  const t = readFileSync(join(out, "index.view.txt"), "utf8");
  assert.match(t, /the page \[-> a\.view\.html#in-short\]/);
  assert.match(t, /the owner \[-> cr:\/\/owner\.one\]/);
});

test("rule 4: reading time = max(1, ceil(words / 200 + 0.5 x visuals)), shown in a min column", () => {
  const visual = '<p>Before.</p><div class="cr-diagram-scroll"><div class="cr-diagram"></div></div><p>After.</p>';
  const dir = mkSet({
    "index.view.html": home(),
    "a.view.html": page({ id: "a", prev: "index.view.html", next: "b.view.html", body: '<section><h2 id="x">X</h2><p>' + "word ".repeat(700) + "</p></section>" }),
    "b.view.html": page({ id: "b", prev: "a.view.html", body: '<section><h2 id="x">X</h2>' + visual + "</section>" }),
  });
  const json = JSON.parse(run(dir, "--json").stdout);
  for (const p of json.pages) assert.equal(p.min, Math.max(1, Math.ceil(p.words / 200 + 0.5 * p.visuals)), p.file);
  assert.ok(json.pages.find((p) => p.file === "a.view.html").min >= 4);
  assert.match(run(dir).stdout, /^page\s+type\s+words\s+min\s+visuals\s+clicks\s+path\s+errors\s+warnings$/m);
});

test("rule 5: main path = chain of Next links from the home page; the guide line must agree", () => {
  const files = (ga, gb, gc) => ({
    "index.view.html": home('<section><h2 id="x">X</h2><p><a href="c.view.html">C</a></p></section>'),
    "a.view.html": page({ id: "a", prev: "index.view.html", next: "b.view.html", guide: ga }),
    "b.view.html": page({ id: "b", prev: "a.view.html", next: "index.view.html", guide: gb }),
    "c.view.html": page({ id: "c", guide: gc }),
  });
  const bad = run(mkSet(files("Concept · 1 min · Main path: step 2 of 5", "Concept · 1 min", "Concept · 1 min · Main path: page 4 of 4")));
  assert.match(bad.stdout, /warning a\.view\.html: guide line says "step"/);
  assert.match(bad.stdout, /warning a\.view\.html: guide line says page 2 of 5, computed page 2 of 3/);
  assert.match(bad.stdout, /warning b\.view\.html: page 3 of 3 of the main path: guide line has no Main path label/);
  assert.match(bad.stdout, /warning c\.view\.html: guide line has a Main path label, but the page is not on the chain/);
  const dir = mkSet(files("Concept · 1 min · Main path: page 2 of 3", "Concept · 1 min · Main path: page 3 of 3", "Concept · 1 min"));
  const good = run(dir);
  assert.doesNotMatch(good.stdout, /Main path|"step"/);
  const json = JSON.parse(run(dir, "--json").stdout);
  assert.deepEqual(json.pages.map((p) => [p.file, p.path]), [["a.view.html", "2/3"], ["b.view.html", "3/3"], ["c.view.html", null], ["index.view.html", "1/3"]]);
  assert.match(good.stdout, /^a\.view\.html\s.*\s2\/3\s/m);
});

test("rule 6: announced time and type must match the target and the page", () => {
  const link = (t) => '<section><h2 id="x">X</h2><p><a href="b.view.html">B (' + t + ")</a></p></section>";
  const mk = (guide, t) => mkSet({
    "index.view.html": home(),
    "a.view.html": page({ id: "a", prev: "index.view.html", next: "b.view.html", guide, body: link(t) }),
    "b.view.html": page({ id: "b", type: "mechanism", prev: "a.view.html" }),
  });
  const bad = run(mk("Concept · 99 min", "decision, 99 min"));
  assert.match(bad.stdout, /warning a\.view\.html: guide line says 99 min, computed 1 min/);
  assert.match(bad.stdout, /warning a\.view\.html: link to b\.view\.html says type decision, the page is mechanism/);
  assert.match(bad.stdout, /warning a\.view\.html: link to b\.view\.html says 99 min, computed 1 min/);
  const good = run(mk("Concept · 1 min", "mechanism, 1 min"));
  assert.doesNotMatch(good.stdout, /guide line says|link to b\.view\.html says/);
  // the two other forms: a link card (type badge, then minutes) and the Next line of the pager
  const card = (ty, n) => '<section><h2 id="x">X</h2><div class="set-links"><a class="set-link" href="b.view.html"><strong>How?</strong><span><span class="set-type">' + ty + "</span> " + n + " min · B</span></a></div></section>";
  const v2 = (ty, n) => mkSet({
    "index.view.html": home(),
    "a.view.html": page({ id: "a", prev: "index.view.html", next: "b.view.html", body: card(ty, n) }).replace(">Next</a>", "><small>Next · " + ty + " · " + n + " min</small> B</a>"),
    "b.view.html": page({ id: "b", type: "mechanism", prev: "a.view.html" }),
  });
  const bad2 = run(v2("Decision", 99));
  assert.equal(lines(bad2, /^warning a\.view\.html: link to b\.view\.html says type decision, the page is mechanism$/).length, 2);
  assert.equal(lines(bad2, /^warning a\.view\.html: link to b\.view\.html says 99 min, computed 1 min$/).length, 2);
  assert.equal(lines(run(v2("Mechanism", 1)), /link to b\.view\.html says/).length, 0);
});

test("rule 7: Next A to B needs a way back from B to A (Previous, or Up when B has no Previous), unless B is the home page", () => {
  const dir = mkSet({
    "index.view.html": home("", "a.view.html"),
    "a.view.html": page({ id: "a", prev: "index.view.html", next: "b.view.html" }),
    "b.view.html": page({ id: "b", prev: "index.view.html", next: "c.view.html" }),
    "c.view.html": page({ id: "c", prev: "a.view.html", next: "index.view.html" }),
  });
  const w = lines(run(dir), /^warning .*Next goes to/);
  assert.deepEqual(w, [
    "warning a.view.html: Next goes to b.view.html, whose only link back (Up) goes to index.view.html (expected a.view.html)",
    "warning b.view.html: Next goes to c.view.html, whose Previous goes to a.view.html (expected b.view.html)",
  ]);
});

test("rule 8: diagram grid: overlap, column 12, span, edges, labels, missing place", () => {
  const node = (t, st) => '<article class="cr-diagram-node" style="' + st + '"><strong>' + t + "</strong></article>";
  const edge = (t, st, dir = "h") => '<div class="cr-diagram-edge" data-dir="' + dir + '" style="' + st + '"><span>' + t + "</span></div>";
  const diagram = (cells) => '<section><h2 id="x">X</h2><p>Before.</p><div class="cr-diagram-scroll"><div class="cr-diagram">' + cells.join("") + "</div></div><p>After.</p></section>";
  const check = (cells) => run(mkSet({ "index.view.html": home(diagram(cells)), "a.view.html": page({ id: "a", prev: "index.view.html", next: "index.view.html", guide: "Concept · 1 min · Main path: page 2 of 2" }) }));
  const bad = check([
    node("One", "--col:1;--row:1;--span:3"), node("Two", "--col:3;--row:1;--span:3"),
    node("Wide", "--col:11;--row:3;--span:3"), node("Thin", "--col:1;--row:5;--span:1"),
    node("Lost", "--row:7"), node("Left", "--col:1;--row:9;--span:3"), node("Right", "--col:6;--row:9;--span:3"),
    edge("a verb far too long", "--col:4;--row:9;--span:2"), edge("touch", "--col:3;--row:9;--span:1"),
  ]);
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /ERROR   index\.view\.html: diagram nodes overlap: node "One" \(col 1, row 1\) and node "Two" \(col 3, row 1\)/);
  assert.match(bad.stdout, /warning index\.view\.html: diagram node "Wide" ends at column 13 .*columns after 12 have no width/);
  assert.match(bad.stdout, /warning index\.view\.html: diagram node "Thin" has span 1/);
  assert.match(bad.stdout, /warning index\.view\.html: diagram node "Lost" has no --col or no --row/);
  assert.match(bad.stdout, /warning index\.view\.html: diagram edge \(col 3, row 9\) touches node "Left"/);
  assert.match(bad.stdout, /warning index\.view\.html: diagram edge label 19 characters \(col 4, row 9, span 2\): fits 16/);
  assert.equal(lines(bad, /diagram nodes overlap/).length, 1);
  const good = check([
    '<div class="cr-diagram-lane" style="--row:1">Lane</div>',
    node("One", "--col:1;--row:1"), node("Two", "--col:5;--row:1;--span:2"), edge("feeds", "--col:4;--row:1"), edge("down", "--col:2;--row:2", "v"),
  ]);
  assert.equal(good.status, 0, good.stdout);
  assert.match(good.stdout, /0 warnings/);
});

test("rule 9: a glossary entry that no other page links to is a warning", () => {
  const gl = (extra) => page({ id: "g", type: "glossary", prev: "a.view.html", body: '<section><h2 id="terms">Terms</h2><h3 id="alpha">Alpha</h3><p>x</p><h3 id="beta">Beta</h3><p>y</p></section>' + extra });
  const mk = (body) => mkSet({
    "index.view.html": home(),
    "a.view.html": page({ id: "a", prev: "index.view.html", next: "g.view.html", body }),
    "g.view.html": gl(""),
  });
  const r = run(mk('<section><h2 id="x">X</h2><p>The <a href="g.view.html#alpha">alpha</a>.</p></section>'));
  assert.deepEqual(lines(r, /^warning g\.view\.html: glossary entry/), ["warning g.view.html: glossary entry beta has no link from another page"]);
  const ok = run(mk('<section><h2 id="x">X</h2><p><a href="g.view.html#alpha">alpha</a> <a href="g.view.html#beta">beta</a></p></section>'));
  assert.equal(lines(ok, /glossary entry/).length, 0);
});

test("rule 10: an unknown data-role or data-state is an error; a flow needs a verb between two nodes", () => {
  const flow = (verb) => '<section><h2 id="x">X</h2><div class="set-flow"><div class="set-node" data-role="agent"><strong>Edits</strong></div>' + verb + '<div class="set-node" data-state="ok"><strong>Live</strong></div></div></section>';
  const mk = (body) => mkSet({ "index.view.html": home(), "a.view.html": page({ id: "a", prev: "index.view.html", next: "index.view.html", guide: "Concept · 1 min · Main path: page 2 of 2", body }) });
  const bad = run(mk(flow("").replace('data-role="agent"', 'data-role="room"').replace('data-state="ok"', 'data-state="accepted"')));
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /ERROR   a\.view\.html: unknown data-role "room" \(use person, agent, system; you = person\)/);
  assert.match(bad.stdout, /ERROR   a\.view\.html: unknown data-state "accepted" \(use ok, waiting, stopped\)/);
  assert.match(bad.stdout, /ERROR   a\.view\.html: flow: no verb \(\.set-verb\) between "Edits" and "Live"/);
  const good = run(mk(flow('<span class="set-verb">pushes</span>')));
  assert.equal(good.status, 0, good.stdout);
  assert.doesNotMatch(good.stdout, /unknown data-|flow:/);
});

test("rule 11: the main content has a word budget per page type; a lookup page has one per entry", () => {
  const words = (n) => '<section><h2 id="x">X</h2><p>' + "word ".repeat(n) + "</p></section>";
  const entry = (id, n) => '<article data-cr-item="t"><h3 id="' + id + '">' + id + "</h3><p>" + "word ".repeat(n) + '</p><p>Explained in: <a href="a.view.html">A (concept, 2 min)</a></p></article>';
  const cards = '<div class="set-links"><a class="set-link" href="a.view.html"><strong>' + "word ".repeat(200) + "</strong></a></div>";
  const r = run(mkSet({
    "index.view.html": home('<section><h2 id="y">Y</h2><p><a href="g.view.html#alpha">alpha</a> <a href="g.view.html#beta">beta</a></p></section>'),
    "a.view.html": page({ id: "a", prev: "index.view.html", next: "b.view.html", body: words(300) }),
    "b.view.html": page({ id: "b", type: "mechanism", prev: "a.view.html", next: "g.view.html", body: words(300) + cards }),
    "g.view.html": page({ id: "g", type: "glossary", prev: "b.view.html", body: '<section><h2 id="terms">Terms</h2>' + entry("alpha", 20) + entry("beta", 60) + "</section>" }),
  }));
  assert.match(r.stdout, /warning a\.view\.html: main content 3\d\d words \(budget for concept: 260\): move a fact/);
  assert.doesNotMatch(r.stdout, /b\.view\.html: main content/);
  assert.deepEqual(lines(r, /^warning g\.view\.html: entry /), ['warning g.view.html: entry "beta" has 61 words (budget per glossary entry: 35)']);
  const json = JSON.parse(run(templates, "--allow-placeholders", "--json").stdout);
  for (const p of json.pages) assert.ok(p.content <= p.words, p.file);
});

test("rule 12: an empty status row and a value repeated on more than 2 steps in a row are warnings", () => {
  const step = (n, v) => '<li data-role="agent"><h3 id="step-' + n + '">Step ' + n + "</h3><p>Text.</p>" + (v ? '<span class="set-val">' + v + "</span>" : "") + "</li>";
  const body = (steps, rows) => '<section><h2 id="x">X</h2><ol class="set-steps">' + steps + '</ol><ul class="set-status">' + rows + "</ul></section>";
  const mk = (b) => mkSet({ "index.view.html": home(), "a.view.html": page({ id: "a", prev: "index.view.html", body: b }) });
  const bad = run(mk(body(step(1, "4 EUR") + step(2, "4 EUR") + step(3, "4 EUR"), "<li><b>Works</b><span>The push.</span></li><li><b>Planned</b><span></span></li><li><b>Broken</b><span>Nothing.</span></li>")));
  assert.deepEqual(lines(bad, /^warning a\.view\.html: (empty status row|value )/), [
    "warning a.view.html: empty status row (Planned): remove the row",
    "warning a.view.html: empty status row (Broken): remove the row",
    'warning a.view.html: value "4 EUR" repeated on more than 2 steps in a row: show a value only where it changes',
  ]);
  const good = run(mk(body(step(1, "4 EUR") + step(2, "4 EUR") + step(3) + step(4, "5 EUR"), "<li><b>Works</b><span>The push.</span></li>")));
  assert.equal(lines(good, /empty status row|repeated on more/).length, 0);
});

test("rule 13: Previous = Up gives one link; Previous is needed when the page before is not the Up target", () => {
  const raw = (id, links) => page({ id }).replace(/<nav class="set-pager">.*?<\/nav>/, '<nav class="set-pager">' + links + "</nav>");
  const link = (rel, href) => '<a rel="' + rel + '" href="' + href + '">' + rel + "</a>";
  const bad = run(mkSet({
    "index.view.html": home(),
    "a.view.html": raw("a", link("prev", "index.view.html") + link("up", "index.view.html") + link("next", "b.view.html")),
    "b.view.html": raw("b", link("up", "index.view.html") + link("next", "index.view.html")),
  }));
  assert.match(bad.stdout, /warning a\.view\.html: Previous and Up go to the same page \(index\.view\.html\): keep Up only/);
  assert.match(bad.stdout, /warning b\.view\.html: pager has no rel=prev \(the page before on the main path is a\.view\.html\)/);
  const good = run(mkSet({
    "index.view.html": home(),
    "a.view.html": raw("a", link("up", "index.view.html") + link("next", "b.view.html")),
    "b.view.html": raw("b", link("prev", "a.view.html") + link("up", "index.view.html") + link("next", "index.view.html")),
  }));
  assert.doesNotMatch(good.stdout, /Previous and Up|pager has no rel=prev|Next goes to/);
});

test("the templates give no warning, whatever the new rules", () => {
  assert.match(run(templates, "--allow-placeholders").stdout, /0 errors, 0 warnings/);
});

// ---- v3: outline.md, --write-nav, the new rules (one passing and one failing case each)

const EN = { lang: "en", inShort: "In short", check: "Check yourself", remember: "Remember", sources: "Sources of truth", changeThis: "Change this", livesIn: "Lives in:", askAgent: "Ask your agent:", checkArea: "Check this area", areas: "Areas", more: "More in this area" };
const FR = { lang: "fr", inShort: "En bref", check: "Testez-vous", remember: "À retenir", sources: "Sources de vérité", changeThis: "Pour changer ceci", livesIn: "Se trouve dans :", askAgent: "Demandez à votre agent :", checkArea: "Testez cette zone", areas: "Zones", more: "Plus dans cette zone" };
const slugify = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const ROWS = {
  en: [
    ["—", "—", "Start 1", "index.view.html", "Home", "home", "What does Billy do for a family?", "—", "owner.home"],
    ["—", "—", "Start 2", "review.view.html", "Project review", "review", "Can you answer without the pages?", "—", "owner.home"],
    ["—", "—", "—", "find.view.html", "Find", "find", "Which page answers my question?", "—", "—"],
    ["—", "—", "—", "glossary.view.html", "Glossary", "glossary", "What does a word mean here?", "—", "owner.home"],
    ["Billing", "BIL", "BIL 1", "bil-hub.view.html", "Billing", "hub", "What does billing do?", "—", "owner.billing"],
    ["Billing", "BIL", "BIL 2", "bil-refunds.view.html", "Refund rule", "concept", "When does a family get money back?", "BIL-R03", "owner.billing"],
    ["Billing", "BIL", "—", "bil-invoices.view.html", "Invoices", "mechanism", "How is an invoice made?", "—", "owner.billing"],
  ],
  fr: [
    ["—", "—", "Start 1", "index.view.html", "Accueil", "home", "Que fait Billy pour une famille ?", "—", "owner.home"],
    ["—", "—", "Start 2", "review.view.html", "Révision", "review", "Savez-vous répondre sans les pages ?", "—", "owner.home"],
    ["—", "—", "—", "find.view.html", "Trouver", "find", "Quelle page répond à ma question ?", "—", "—"],
    ["—", "—", "—", "glossary.view.html", "Glossaire", "glossary", "Que veut dire un mot ici ?", "—", "owner.home"],
    ["Facturation", "BIL", "BIL 1", "bil-hub.view.html", "Facturation", "hub", "Que fait la facturation ?", "—", "owner.billing"],
    ["Facturation", "BIL", "BIL 2", "bil-refunds.view.html", "Règle de remboursement", "concept", "Quand une famille est-elle remboursée ?", "BIL-R03", "owner.billing"],
    ["Facturation", "BIL", "—", "bil-invoices.view.html", "Factures", "mechanism", "Comment une facture est-elle faite ?", "—", "owner.billing"],
  ],
};
const outlineOf = (rows, extra = "") => ["# Outline", "", "## Pages", "", "| Area | Code | Path order | Page | Type | Question | IDs | depends_on |", "|---|---|---|---|---|---|---|---|",
  ...rows.map((r) => "| " + [r[0], r[1], r[2], "`" + r[3] + "` " + r[4], r[5], r[6], r[7], r[8]].join(" | ") + " |"), "",
  "## ID registry", "", "| ID | Name | Status | Retired | Replaced by |", "|---|---|---|---|---|", "| BIL-R03 | Refund window | active | — | — |", "| BIL-R04 | Invoice day | active | — | — |", "| BIL-R01 | Refund on request | retired | 2026-11-01 | BIL-R03 |", "",
  "## Not covered", "", "- Taxes", extra, ""].join("\n");
const h2 = (t, id) => '<h2 id="' + (id || slugify(t)) + '">' + t + "</h2>";
function v3page(row, L) {
  const [, code, , file, short, type, question, , dep] = row;
  const fr = L.lang === "fr";
  const sources = dep === "—" ? "" : h2(L.sources) + '<ul><li><a href="cr://' + dep + '">Owner</a> ' + (fr ? "possède ceci." : "owns this.") + "</li></ul><p>" + (fr ? "Vérifié le 2026-12-16 à 74f21e4." : "Checked 2026-12-16 at 74f21e4.") + "</p>";
  const notion = (body, ask, lives) => '<section class="set-answer">' + h2(L.inShort) + "<p>" + (fr ? "Court." : "Short.") + "</p></section>" + body +
    "<section>" + h2(L.check) + "<details><summary>One?</summary><p>a</p></details><details><summary>Two?</summary><p>b</p></details></section>" +
    '<section class="set-remember">' + h2(L.remember) + "<ul><li>x</li></ul></section>" +
    '<section class="set-change">' + h2(L.changeThis) + '<ul class="cr-list"><li><span class="set-key">' + L.livesIn + "</span> " + lives + '</li><li><span class="set-key">' + L.askAgent + "</span> <code>" + ask + "</code></li>\n<!-- nav used-by -->\n<!-- /nav -->\n</ul></section>";
  const blocks = {
    home: '<section class="set-answer">' + h2(L.inShort) + "<p>Billy.</p></section><section>" + h2(L.areas) + '<ul><li data-area="BIL">BIL</li></ul>\n<!-- nav areas -->\n<!-- /nav -->\n<!-- nav coverage -->\n<!-- /nav -->\n</section>',
    review: "<section>" + h2("Questions") + '<details><summary>Q?</summary><p>BIL-R03: <a href="bil-refunds.view.html#bil-r03">refund window</a>.</p></details></section>',
    find: "<!-- nav find -->\n<!-- /nav -->",
    glossary: '<section data-cr-list>' + h2(fr ? "Termes" : "Terms") + '<article data-cr-item="t"><h3 id="refund">Refund</h3><p>Money back.</p></article></section>',
    hub: '<section class="set-answer">' + h2(L.inShort) + "<p>Bills.</p></section><section>" + h2(L.checkArea) + Array.from({ length: 8 }, (_, i) => "<details><summary>Q" + i + "?</summary><p>a</p></details>").join("") + "</section><section>" + h2(L.more) + "\n<!-- nav hub -->\n<!-- /nav -->\n</section>",
    concept: notion("<section>" + h2(fr ? "Règles" : "Rules") + '<h3 id="bil-r03">BIL-R03 ' + (fr ? "Délai de remboursement" : "Refund window") + '</h3><table class="cr-table"><thead><tr><th>' + (fr ? "Si" : "If") + "</th><th>" + (fr ? "Alors" : "Then") + '</th></tr></thead><tbody><tr><td><span class="set-key">' + (fr ? "Si :" : "If:") + "</span> 14 days.</td><td><span class=\"set-key\">" + (fr ? "Alors :" : "Then:") + "</span> Refund.</td></tr></tbody></table></section>",
      fr ? "Dans bil-refunds.view.html#bil-r03, change BIL-R03 « Délai de remboursement » de 14 jours à 30 jours. Puis mets à jour bil-hub.view.html#testez-cette-zone. Vérifie : npm test refunds."
        : 'In bil-refunds.view.html#bil-r03, change BIL-R03 "Refund window" from 14 days to 30 days. Then update bil-hub.view.html#check-this-area. Check: npm test refunds.',
      "<code>billy:src/billing/refund.ts#canRefund</code>"),
    mechanism: notion("<section>" + h2(fr ? "Étapes" : "Steps") + "<p>" + (fr ? "Une facture." : "An invoice.") + "</p></section>",
      fr ? "Dans docs/billing.md#invoices, change BIL-R04 « Jour de facture » de 1 à 5. Vérifie : npm test invoices." : 'In docs/billing.md#invoices, change BIL-R04 "Invoice day" from day 1 to day 5. Check: npm test invoices.',
      "<code>docs/billing.md#invoices</code>"),
  };
  return ["<!doctype html>", "<!--", "context_room:", "  id: guide." + file.replace(".view.html", ""), ...(dep === "—" ? [] : ["  depends_on:", "    - " + dep]), "-->",
    '<html lang="' + L.lang + '"><head><meta charset="utf-8"><title>' + short + '</title><link rel="stylesheet" href="set.css"></head><body>',
    '<main class="cr-page" data-page-type="' + type + '"' + (code !== "—" ? ' data-area="' + code + '"' : "") + ">", "<!-- nav frame -->", "<!-- /nav -->",
    '<header class="cr-header"><div><h1>' + short + "</h1><p>" + question + "</p></div></header>", blocks[type],
    '<footer class="set-foot">' + sources + "\n<!-- nav pager -->\n<!-- /nav -->\n</footer>", "</main></body></html>", ""].join("\n");
}
// a valid v3 set; change(file, html) edits a page, rows / outlineExtra edit outline.md
function mkV3({ lang = "en", rows, change = (f, s) => s, outlineExtra = "", nav = true } = {}) {
  const L = lang === "fr" ? FR : EN, R = rows || ROWS[lang];
  const dir = mkdtempSync(join(tmpdir(), "html-docs-v3-"));
  cpSync(join(templates, "set.css"), join(dir, "set.css"));
  writeFileSync(join(dir, "outline.md"), outlineOf(R, outlineExtra));
  for (const r of ROWS[lang]) if (R.some((x) => x[3] === r[3])) writeFileSync(join(dir, r[3]), change(r[3], v3page(r, L)));
  if (nav) run(dir, "--write-nav");
  return dir;
}
const read = (dir, f) => readFileSync(join(dir, f), "utf8");
const errs = (r) => r.stdout.split("\n").filter((l) => l.startsWith("ERROR"));
const editFile = (dir, f, fn) => writeFileSync(join(dir, f), fn(read(dir, f)));

test("documentation.mjs exports sectionRecords and findSection, unchanged: an ID heading resolves by its lower-case ID", () => {
  const html = '<main><h2 id="rules">Rules</h2><h3 id="bil-r03">BIL-R03 Refund window</h3><p>x</p><h3 id="bil-r04">BIL-R04 Invoice day</h3></main>';
  const doc = { path: "a.view.html", sections: sectionRecords(html, "a.view.html", "html") };
  assert.deepEqual(doc.sections.map((s) => s.slug), ["rules", "bil-r03-refund-window", "bil-r04-invoice-day"]);
  assert.equal(findSection(doc, "bil-r03").heading, "BIL-R03 Refund window");
  assert.equal(findSection(doc, "rules").slug, "rules");
  assert.equal(findSection(doc, ""), null);
  assert.throws(() => findSection(doc, "bil-r05"), /Documentation section not found: a\.view\.html#bil-r05/);
  assert.throws(() => findSection(doc, "bil-r0"), /Ambiguous documentation section/);
});

test("v3: --write-nav fills every block from outline.md; a second run changes nothing; the set checks clean", () => {
  const dir = mkV3();
  assert.match(run(dir, "--write-nav").stdout, /nav written: no change/);
  const r = run(dir);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /0 errors, 0 warnings/);
  const refunds = read(dir, "bil-refunds.view.html");
  assert.match(refunds, /<nav class="set-crumb" aria-label="Breadcrumb"><a href="index\.view\.html">Home<\/a> › <a href="bil-hub\.view\.html">BIL Billing<\/a> <span class="set-tools"><a href="find\.view\.html">Find<\/a> · <a href="glossary\.view\.html">Glossary<\/a><\/span><\/nav>/);
  assert.match(refunds, /<span class="set-type">Concept<\/span> · 1 min · Billing path page 2 of 2<\/p><ol><li><a href="bil-hub\.view\.html" title="BIL Billing"><b>1<\/b><\/a><\/li><li><span aria-current="page"><b>2<\/b><span>Refund rule<\/span><\/span><\/li><\/ol>/);
  assert.match(refunds, /<a rel="up" href="bil-hub\.view\.html"><small>Up<\/small> BIL Billing<\/a>\n<a rel="next" href="bil-hub\.view\.html#check-this-area"><small>Next<\/small> Check this area<\/a>/);
  assert.doesNotMatch(refunds, /rel="prev"/);
  assert.match(refunds, /<span class="set-key">Used by:<\/span> <a href="review\.view\.html">Project review<\/a><\/li>/);
  assert.match(read(dir, "bil-invoices.view.html"), /<a rel="up" href="bil-hub\.view\.html"><small>Up<\/small> BIL Billing<\/a>\n<a rel="next" href="bil-hub\.view\.html"><small>Next<\/small> Back to the hub<\/a>/);
  assert.match(read(dir, "review.view.html"), /<a rel="next" href="index\.view\.html#areas"><small>Next<\/small> Areas<\/a>/);
  const hub = read(dir, "bil-hub.view.html");
  assert.match(hub, /href="bil-refunds\.view\.html"><strong>When does a family get money back\?<\/strong><span><span class="set-type">Concept<\/span> 1 min · Refund rule<\/span>/);
  assert.match(hub, /href="bil-invoices\.view\.html"/);
  const home = read(dir, "index.view.html");
  assert.match(home, /<li><a href="bil-hub\.view\.html">BIL Billing<\/a>: written \(3 of 3 pages\)<\/li>/);
  assert.match(home, /<span class="set-key">Not covered:<\/span> Taxes<\/p>/);
  assert.match(home, /<a class="set-link" href="bil-hub\.view\.html" data-area="BIL">/);
  const find = read(dir, "find.view.html");
  for (const [kind, href] of [["question", "bil-refunds.view.html"], ["section", "bil-refunds.view.html#rules"], ["id", "bil-refunds.view.html#bil-r03"], ["term", "glossary.view.html#refund"]])
    assert.match(find, new RegExp('<li data-cr-item="[a-z]+ ' + kind + '"><a href="' + href.replace(/\./g, "\\.") + '">'), kind);
  assert.match(find, /<h2 id="bil-billing">BIL Billing<\/h2>/);
  assert.match(find, /<button data-cr-filter="bil">BIL<\/button>/);
});

test("v3: generated blocks must be fresh and present (stale frame, stale Find, missing markers)", () => {
  const ok = run(mkV3());
  assert.doesNotMatch(ok.stdout, /stale|markers/);
  const dir = mkV3();
  writeFileSync(join(dir, "outline.md"), read(dir, "outline.md").replace("Refund rule", "Refunds"));
  assert.match(run(dir).stdout, /ERROR   bil-refunds\.view\.html: generated frame is stale: run check-set\.mjs --write-nav/);
  assert.match(run(dir).stdout, /ERROR   find\.view\.html: Find is stale or misses an entry/);
  const gone = mkV3({ change: (f, s) => f === "bil-hub.view.html" ? s.replace("<!-- nav pager -->\n<!-- /nav -->", "") : s });
  assert.match(run(gone).stdout, /ERROR   bil-hub\.view\.html: no <!-- nav pager --> \.\.\. <!-- \/nav --> markers/);
});

test("v3: a page missing from outline.md, a page on 2 paths and a broken path chain are errors", () => {
  assert.equal(run(mkV3()).status, 0);
  const extra = mkV3();
  writeFileSync(join(extra, "bil-extra.view.html"), read(extra, "bil-invoices.view.html").replace("guide.bil-invoices", "guide.bil-extra"));
  assert.match(run(extra).stdout, /ERROR   bil-extra\.view\.html: page not in outline\.md/);
  const two = ROWS.en.map((r) => r[3] === "bil-invoices.view.html" ? [...r.slice(0, 2), "Start 3, BIL 3", ...r.slice(3)] : r);
  assert.match(run(mkV3({ rows: two })).stdout, /ERROR   set: outline\.md line \d+: bil-invoices\.view\.html is on 2 paths/);
  const gap = ROWS.en.map((r) => r[3] === "bil-refunds.view.html" ? [...r.slice(0, 2), "BIL 3", ...r.slice(3)] : r);
  assert.match(run(mkV3({ rows: gap })).stdout, /ERROR   set: outline\.md: broken path chain: BIL path has positions 1, 3 \(want 1 to 2\)/);
});

test("v3: a dead end (no Next, no primary card) is an error", () => {
  assert.doesNotMatch(run(mkV3()).stdout, /dead end/);
  const dir = mkV3();
  editFile(dir, "bil-invoices.view.html", (s) => s.replace(/<a rel="next"[^\n]*\n/, ""));
  assert.match(run(dir).stdout, /ERROR   bil-invoices\.view\.html: dead end: no Next in the pager and no primary card/);
});

test("v3: a hub must list every page of its area and end in Check this area (8 questions)", () => {
  assert.doesNotMatch(run(mkV3()).stdout, /hub misses|Check this area/);
  const dir = mkV3({ change: (f, s) => f === "bil-hub.view.html" ? s.replace("\n<!-- nav hub -->\n<!-- /nav -->\n", "").replace(/<details><summary>Q[0-4]\?<\/summary><p>a<\/p><\/details>/g, "") : s });
  const r = run(dir);
  assert.match(r.stdout, /ERROR   bil-hub\.view\.html: hub misses pages of its area: bil-invoices\.view\.html/);
  assert.match(r.stdout, /warning bil-hub\.view\.html: "Check this area" has 3 questions \(8 to 12\)/);
});

test("v3: page questions are unique and match outline.md", () => {
  assert.doesNotMatch(run(mkV3()).stdout, /question/);
  const dup = ROWS.en.map((r) => r[3] === "bil-invoices.view.html" ? [...r.slice(0, 6), "When does a family get money back?", ...r.slice(7)] : r);
  const r = run(mkV3({ rows: dup }));
  assert.match(r.stdout, /ERROR   set: outline\.md line \d+: duplicate page question/);
  assert.match(r.stdout, /ERROR   bil-invoices\.view\.html: page question differs from outline\.md/);
});

test("v3: IDs are well formed, unique, registered, each with its own heading; retired IDs stay out", () => {
  assert.doesNotMatch(run(mkV3()).stdout, /^(ERROR|warning) /m);
  const bad = ROWS.en.map((r) => r[3] === "bil-invoices.view.html" ? [...r.slice(0, 7), "BIL-R3, BIL-R03", r[8]] : r);
  const r1 = run(mkV3({ rows: bad }));
  assert.match(r1.stdout, /badly formed ID BIL-R3/);
  assert.match(r1.stdout, /duplicate ID BIL-R03/);
  assert.match(r1.stdout, /ERROR   bil-invoices\.view\.html: ID BIL-R03 has no heading of its own/);
  const dir = mkV3({ change: (f, s) => f === "bil-refunds.view.html" ? s.replace("<p>Short.</p>", "<p>Short. BIL-R01 is gone.</p>").replace(h2("Rules"), h2("Rules of BIL-R03", "rules")) : s });
  const r2 = run(dir);
  assert.match(r2.stdout, /ERROR   bil-refunds\.view\.html: retired ID BIL-R01 in use \(retired 2026-11-01, replaced by BIL-R03\)/);
  assert.match(r2.stdout, /ERROR   bil-refunds\.view\.html: heading "Rules of BIL-R03" contains BIL-R03/);
  const unlisted = mkV3({ change: (f, s) => f === "bil-invoices.view.html" ? s.replace(h2("Steps"), h2("Steps") + '<h3 id="bil-s01">BIL-S01 Sent</h3>') : s });
  assert.match(run(unlisted).stdout, /ERROR   bil-invoices\.view\.html: ID heading BIL-S01 is not listed for this page in outline\.md/);
});

test("v3: every address must resolve for the Hub (an id) and for docs read (a heading)", () => {
  assert.doesNotMatch(run(mkV3()).stdout, /docs read cannot resolve|anchor not found/);
  const dir = mkV3({ change: (f, s) => f === "bil-refunds.view.html" ? s.replace("<p>Short.</p>", '<p id="odd">Short.</p>')
    : f === "review.view.html" ? s.replace("<summary>Q?</summary>", '<summary>Q? <a href="bil-refunds.view.html#odd">odd</a> <code>bil-refunds.view.html#nowhere</code></summary>') : s });
  const r = run(dir);
  assert.match(r.stdout, /ERROR   review\.view\.html: address bil-refunds\.view\.html#odd: docs read cannot resolve it \(Documentation section not found/);
  assert.match(r.stdout, /ERROR   review\.view\.html: anchor not found: bil-refunds\.view\.html#nowhere/);
});

test("v3: a Source or owner link must be in depends_on, and depends_on must match outline.md", () => {
  assert.doesNotMatch(run(mkV3()).stdout, /depends_on/);
  const dir = mkV3({ change: (f, s) => f === "bil-refunds.view.html" ? s.replace("owns this.</li>", 'owns this.</li><li><a href="cr://owner.tax">Tax</a> owns tax.</li>') : f === "bil-invoices.view.html" ? s.replace("    - owner.billing", "    - owner.other\n    - owner.billing") : s });
  const r = run(dir);
  assert.match(r.stdout, /ERROR   bil-refunds\.view\.html: Source or owner link cr:\/\/owner\.tax is missing from depends_on/);
  assert.match(r.stdout, /ERROR   bil-invoices\.view\.html: depends_on differs from outline\.md \(page: owner\.billing, owner\.other; outline: owner\.billing\)/);
});

test("v3: table cells start with their key, so --text keeps it; a cell without key is an error", () => {
  const out = mkdtempSync(join(tmpdir(), "html-docs-v3-text-"));
  const dir = mkV3();
  assert.equal(run(dir, "--text", out).status, 0);
  assert.match(readFileSync(join(out, "bil-refunds.view.txt"), "utf8"), /^If: 14 days\. Then: Refund\.$/m);
  editFile(dir, "bil-refunds.view.html", (s) => s.replace('<span class="set-key">Then:</span> ', ""));
  assert.match(run(dir).stdout, /ERROR   bil-refunds\.view\.html: table If · Then, row 1: cell 2 does not start with its key/);
});

test("v3: the frame holds 15 words at most before the first h2", () => {
  const ok = JSON.parse(run(mkV3(), "--json").stdout);
  assert.ok(ok.pages.every((p) => p.frameWords <= 15), JSON.stringify(ok.pages.map((p) => [p.file, p.frameWords])));
  const long = ROWS.en.map((r) => r[1] === "BIL" ? ["Billing and refunds of families", ...r.slice(1)] : r);
  const dir = mkV3({ rows: long, change: (f, s) => s.replace('<header class="cr-header"><div>', '<header class="cr-header"><div><p class="cr-kicker">Billy the family billing tool</p>') });
  assert.match(run(dir).stdout, /ERROR   bil-refunds\.view\.html: frame has 2\d words before the first h2 \(limit 15/);
});

test("v3: a notion page needs Change this (Lives in, Ask your agent); the request follows the grammar of the page language", () => {
  const ok = run(mkV3());
  assert.doesNotMatch(ok.stdout, /Change this|grammar/);
  const dir = mkV3({ change: (f, s) => f === "bil-invoices.view.html" ? s.replace(/<li><span class="set-key">Lives in:<\/span>.*?<\/li>/, "") : f === "bil-refunds.view.html" ? s.replace("In bil-refunds.view.html#bil-r03, change", "Please change") : s });
  const r = run(dir);
  assert.match(r.stdout, /ERROR   bil-invoices\.view\.html: notion page without "Change this" \(Lives in, Ask your agent\)/);
  assert.match(r.stdout, /warning bil-refunds\.view\.html: request outside the grammar: "Please change BIL-R03/);
});

test('v3: "should" in the main content is a warning (French: devrait, il faudrait)', () => {
  assert.doesNotMatch(run(mkV3()).stdout, /should/);
  const en = mkV3({ change: (f, s) => f === "bil-invoices.view.html" ? s.replace("<p>An invoice.</p>", "<p>An invoice should go out on day 1.</p>") : s });
  assert.match(run(en).stdout, /warning bil-invoices\.view\.html: main content uses "should": write must, must not or can/);
  const fr = mkV3({ lang: "fr", change: (f, s) => f === "bil-invoices.view.html" ? s.replace("<p>Une facture.</p>", "<p>Il faudrait envoyer la facture le 1.</p>") : s });
  assert.match(run(fr).stdout, /warning bil-invoices\.view\.html: main content uses "devrait" or "il faudrait"/);
});

test("v3: data-area must match outline.md and the home map; a moved file needs its move listed", () => {
  assert.doesNotMatch(run(mkV3()).stdout, /data-area|born/);
  const dir = mkV3({ change: (f, s) => f === "index.view.html" ? s.replace('<li data-area="BIL">BIL</li>', "<li>BIL</li>").replace("\n<!-- nav areas -->\n<!-- /nav -->", "") : f === "bil-invoices.view.html" ? s.replace(' data-area="BIL"', "") : s });
  const r = run(dir);
  assert.match(r.stdout, /ERROR   bil-hub\.view\.html: data-area BIL is absent from the home map/);
  assert.match(r.stdout, /ERROR   bil-invoices\.view\.html: data-area missing on main/);
  const moved = ROWS.en.concat([["Payments", "PAY", "PAY 1", "pay-hub.view.html", "Payments", "hub", "What do payments do?", "—", "owner.billing"]]).map((r) => r[3] === "bil-invoices.view.html" ? ["Payments", "PAY", "—", ...r.slice(3)] : r);
  const mk = (extra) => mkV3({ rows: moved, outlineExtra: extra, change: (f, s) => f === "bil-invoices.view.html" ? s.replace('data-area="BIL"', 'data-area="PAY"') : f === "index.view.html" ? s.replace('<li data-area="BIL">BIL</li>', '<li data-area="BIL">BIL</li><li data-area="PAY">PAY</li>') : s });
  const write = (dir) => { writeFileSync(join(dir, "pay-hub.view.html"), v3page(moved.at(-1), EN)); run(dir, "--write-nav"); return run(dir); };
  assert.match(write(mk("")).stdout, /ERROR   bil-invoices\.view\.html: file born in BIL sits in area PAY: list the move in outline\.md/);
  assert.doesNotMatch(write(mk("\n## Moves\n\n| Page | Born | Now | Date |\n|---|---|---|---|\n| bil-invoices.view.html | BIL | PAY | 2026-12-16 |\n")).stdout, /born in/);
});

test("data-role accepts person, agent, system and the alias you", () => {
  const flow = (role) => '<section><h2 id="x">X</h2><div class="set-facts"><article data-role="' + role + '"><strong>A</strong></article></div></section>';
  const mk = (role) => mkSet({ "index.view.html": home(), "a.view.html": page({ id: "a", prev: "index.view.html", next: "index.view.html", guide: "Concept · 1 min · Main path: page 2 of 2", body: flow(role) }) });
  for (const role of ["person", "agent", "system", "you"]) assert.equal(run(mk(role)).status, 0, role);
  assert.match(run(mk("human")).stdout, /unknown data-role "human" \(use person, agent, system; you = person\)/);
});

test("v3: an area above 15 pages is a warning", () => {
  assert.doesNotMatch(run(mkV3()).stdout, /split the area/);
  const many = ROWS.en.concat(Array.from({ length: 13 }, (_, i) => ["Billing", "BIL", "—", "bil-later" + i + ".view.html", "Later " + i, "concept", "Later question " + i + "?", "—", "owner.billing"]));
  assert.match(run(mkV3({ rows: many })).stdout, /warning set: area BIL has 16 pages \(limit 15\): split the area/);
});

test("a glossary above 40 entries is a warning", () => {
  const entries = (n) => Array.from({ length: n }, (_, i) => '<article data-cr-item="t"><h3 id="t' + i + '">T' + i + "</h3><p>x</p></article>").join("");
  const mk = (n) => mkV3({ change: (f, s) => f === "glossary.view.html" ? s.replace("</article></section>", "</article>" + entries(n) + "</section>") : s });
  assert.doesNotMatch(run(mk(39)).stdout, /entries \(limit 40\)/);
  assert.match(run(mk(40)).stdout, /warning glossary\.view\.html: 41 entries \(limit 40\): split by area/);
});

test("v3: a duplicate heading slug is a warning (docs read adds -2)", () => {
  assert.doesNotMatch(run(mkV3()).stdout, /duplicate heading slug/);
  const dir = mkV3({ change: (f, s) => f === "bil-invoices.view.html" ? s.replace("<p>An invoice.</p>", "<p>An invoice.</p><h3 id=\"steps-2\">Steps</h3>") : s });
  assert.match(run(dir).stdout, /warning bil-invoices\.view\.html: duplicate heading slug "steps": docs read names the second one steps-2/);
});

test("v3: Find above 600 000 bytes is an error", () => {
  assert.doesNotMatch(run(mkV3()).stdout, /Find is \d+ bytes/);
  const dir = mkV3({ change: (f, s) => f === "find.view.html" ? s.replace("</main>", "<!-- " + "x".repeat(610000) + " --></main>") : s });
  assert.match(run(dir).stdout, /ERROR   find\.view\.html: Find is \d+ bytes \(error above 600 000\)/);
});

test("v3: --repo checks cited code paths (error), IDs and symbols (warning)", () => {
  const repo = mkdtempSync(join(tmpdir(), "html-docs-repo-"));
  mkdirSync(join(repo, "src", "billing"), { recursive: true });
  writeFileSync(join(repo, "src", "billing", "refund.ts"), "// BIL-R03\n// BIL-R04\nexport function canRefund() {}\n");
  mkdirSync(join(repo, "docs"));
  writeFileSync(join(repo, "docs", "billing.md"), "---\nid: owner.billing\n---\n# Billing\n\n## Invoices\n\nDay 1.\n");
  const ok = run(mkV3(), "--repo", repo);
  assert.equal(ok.status, 0, ok.stdout);
  assert.match(ok.stdout, /0 warnings/);
  writeFileSync(join(repo, "src", "billing", "refund.ts"), "export function refundable() {}\n");
  const r = run(mkV3(), "--repo", repo);
  assert.match(r.stdout, /warning set: ID BIL-R03 has no occurrence in /);
  assert.match(r.stdout, /warning bil-refunds\.view\.html: symbol canRefund of billy:src\/billing\/refund\.ts#canRefund has no occurrence/);
  rmSync(join(repo, "src", "billing", "refund.ts"));
  assert.match(run(mkV3(), "--repo", repo).stdout, /ERROR   bil-refunds\.view\.html: cited code path missing in .*: billy:src\/billing\/refund\.ts#canRefund/);
});

const gitIn = (cwd, ...a) => execFileSync("git", ["-C", cwd, "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...a], { encoding: "utf8" });
test("v3: --against <ref> warns on a renamed file, heading or ID; --stale lists pages whose sources changed", () => {
  const dir = mkV3();
  writeFileSync(join(dir, "docs.md"), "---\nid: owner.billing\n---\n# Billing\n");
  gitIn(dir, "init", "-q"); gitIn(dir, "add", "-A"); gitIn(dir, "commit", "-q", "-m", "set");
  assert.doesNotMatch(run(dir, "--against", "HEAD").stdout, /address break/);
  assert.match(run(dir, "--stale", "HEAD").stdout, /^0 pages to review/m);
  editFile(dir, "bil-invoices.view.html", (s) => s.replace(h2("Steps"), h2("How it runs")));
  rmSync(join(dir, "glossary.view.html"));
  writeFileSync(join(dir, "docs.md"), "---\nid: owner.billing\n---\n# Billing\nChanged.\n");
  const r = run(dir, "--against", "HEAD");
  assert.match(r.stdout, /warning set: glossary\.view\.html existed at HEAD: renamed or removed \(address break\)/);
  assert.match(r.stdout, /warning bil-invoices\.view\.html: heading #steps existed at HEAD and is gone \(address break\)/);
  const s = run(dir, "--stale", "HEAD");
  assert.equal(s.status, 0);
  assert.match(s.stdout, /^bil-refunds\.view\.html: docs\.md changed since HEAD \(owner owner\.billing\)$/m);
  assert.match(s.stdout, /^3 pages to review/m);
});

test("v3: --cites <ID> lists every page#section that names the ID, the owner marked", () => {
  const r = run(mkV3(), "--cites", "BIL-R03");
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^bil-refunds\.view\.html#bil-r03  \(owner\)$/m);
  assert.match(r.stdout, /^review\.view\.html#questions$/m);
  assert.doesNotMatch(r.stdout, /find\.view\.html/);
  assert.equal(run(mkV3(), "--cites", "BIL-3").status, 2);
});

test("v3: French pages get French labels from --write-nav and are checked with French labels", () => {
  const dir = mkV3({ lang: "fr" });
  const r = run(dir);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /0 errors, 0 warnings/);
  const p = read(dir, "bil-refunds.view.html");
  assert.match(p, /<a href="index\.view\.html">Accueil<\/a> › <a href="bil-hub\.view\.html">BIL Facturation<\/a> <span class="set-tools"><a href="find\.view\.html">Trouver<\/a> · <a href="glossary\.view\.html">Glossaire<\/a>/);
  assert.match(p, /<span class="set-type">Concept<\/span> · 1 min · Parcours Facturation page 2 sur 2/);
  assert.match(p, /<a rel="next" href="bil-hub\.view\.html#testez-cette-zone"><small>Suivant<\/small> Testez cette zone<\/a>/);
  assert.match(p, /<span class="set-key">Utilisé par :<\/span>/);
  assert.match(read(dir, "index.view.html"), /Facturation<\/a>: écrit \(3 pages sur 3\)/);
  editFile(dir, "bil-refunds.view.html", (s) => s.replace("Dans bil-refunds", "Change bil-refunds"));
  assert.match(run(dir).stdout, /warning bil-refunds\.view\.html: request outside the grammar: .*Write: Dans <owner>#<section>/);
});

test("v3: without the app's resolver the checker stops with exit 2 and says why", () => {
  const ok = run(mkV3());
  assert.equal(ok.status, 0);
  const lone = mkdtempSync(join(tmpdir(), "html-docs-lone-"));
  cpSync(checker, join(lone, "check-set.mjs"));
  const env = { ...process.env, HOME: lone };
  delete env.CONTEXT_ROOM_SRC;
  const r = spawnSync(process.execPath, [join(lone, "check-set.mjs"), mkV3()], { encoding: "utf8", env });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /cannot import sectionRecords and findSection from Context Room/);
  const legacy = spawnSync(process.execPath, [join(lone, "check-set.mjs"), templates, "--allow-placeholders"], { encoding: "utf8", env });
  assert.equal(legacy.status, 2, "the templates are a v3 set too");
});

test("v3: --write-nav writes nothing to a page whose nav markers are unbalanced, and the check says why", () => {
  const dir = mkV3();
  const f = "bil-refunds.view.html", before = read(dir, f);
  const broken = before.replace(/(<!-- nav frame -->\n[\s\S]*?)<!-- \/nav -->\n/, "$1");
  writeFileSync(join(dir, f), broken);
  const r = run(dir, "--write-nav");
  assert.equal(r.status, 1, r.stdout);
  assert.equal(read(dir, f), broken, "the page is left as it was");
  assert.match(r.stdout, /nav written: no change/);
  assert.match(r.stdout, /ERROR   bil-refunds\.view\.html: nav markers unbalanced: <!-- nav used-by --> opens inside the frame region/);
  assert.equal(read(dir, "find.view.html"), read(mkV3(), "find.view.html"), "no other page is written either");
  assert.match(read(dir, f), /BIL-R03 Refund window/);
  const nested = mkV3();
  editFile(nested, f, (s) => s.replace("<!-- nav pager -->\n", "<!-- nav pager -->\n<!-- nav hub -->\n"));
  const n = run(nested, "--write-nav");
  assert.equal(n.status, 1);
  assert.match(n.stdout, /ERROR   bil-refunds\.view\.html: nav markers unbalanced: <!-- nav hub --> opens inside the pager region/);
  const swallowed = mkV3();
  editFile(swallowed, f, (s) => s.replace(/<!-- \/nav -->\n<header/, "<header").replace("</header>", "</header>\n<!-- /nav -->"));
  const before2 = read(swallowed, f), w = run(swallowed, "--write-nav");
  assert.equal(read(swallowed, f), before2);
  assert.match(w.stdout, /ERROR   bil-refunds\.view\.html: region frame holds <h/);
});

test("v3: an address written as plain text must resolve too (Ask your agent without <code>, any sentence; owner .md sections with --repo)", () => {
  const dir = mkV3({ change: (f, s) => f === "bil-refunds.view.html" ? s.replace(/<code>(In bil-refunds[^<]*)<\/code>/, (_, t) => t.replace("#bil-r03", "#bil-r99").replace("bil-hub.view.html#check-this-area", "bil-hub.view.html#nope"))
    : f === "review.view.html" ? s.replace("<p>BIL-R03:", "<p>See bil-refunds.view.html#nosuch now. BIL-R03:") : s });
  const r = run(dir);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /ERROR   bil-refunds\.view\.html: anchor not found: bil-refunds\.view\.html#bil-r99/);
  assert.match(r.stdout, /ERROR   bil-refunds\.view\.html: anchor not found: bil-hub\.view\.html#nope/);
  assert.match(r.stdout, /ERROR   review\.view\.html: anchor not found: bil-refunds\.view\.html#nosuch/);
  const repo = mkdtempSync(join(tmpdir(), "html-docs-repo-"));
  mkdirSync(join(repo, "docs"));
  writeFileSync(join(repo, "docs", "billing.md"), "# Billing\n\n## Refunds\n");
  assert.match(run(mkV3(), "--repo", repo).stdout, /ERROR   bil-invoices\.view\.html: owner address docs\/billing\.md#invoices: docs read cannot resolve it \(Documentation section not found/);
  const bad = mkV3({ change: (f, s) => f === "review.view.html" ? s.replace('href="bil-refunds.view.html#bil-r03"', 'href="bil-refunds.view.html#%E0%A4%A"') : s });
  const b = run(bad);
  assert.equal(b.status, 1);
  assert.match(b.stdout, /ERROR   review\.view\.html: address bil-refunds\.view\.html#%E0%A4%A: malformed %-escape/);
});

test("v3: every ID in a page must be in the ID registry (a foreign code is a warning)", () => {
  assert.doesNotMatch(run(mkV3()).stdout, /ID registry/);
  const dir = mkV3({ change: (f, s) => f === "review.view.html" ? s.replace("<p>BIL-R03:", "<p>BIL-R42 and XYZ-R01. BIL-R03:") : s });
  const r = run(dir);
  assert.match(r.stdout, /ERROR   review\.view\.html: ID BIL-R42 is not in the ID registry of outline\.md/);
  assert.match(r.stdout, /warning review\.view\.html: ID XYZ-R01 is not in the ID registry of outline\.md \(if it belongs to another set/);
});

test("v3: Sources of truth needs \"Checked <date> at <sha>\"; --stale recorded reads it and skips pages without Sources", () => {
  const dir = mkV3();
  writeFileSync(join(dir, "docs.md"), "---\nid: owner.billing\n---\n# Billing\n");
  writeFileSync(join(dir, "docs-v2.md"), "---\nid: owner.billing-v2\n---\n# Billing v2\n");
  gitIn(dir, "init", "-q"); gitIn(dir, "add", "-A"); gitIn(dir, "commit", "-q", "-m", "set");
  const sha = gitIn(dir, "rev-parse", "--short", "HEAD").trim();
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".view.html"))) editFile(dir, f, (s) => s.replace("at 74f21e4", "at " + sha));
  gitIn(dir, "commit", "-q", "-am", "sha");
  writeFileSync(join(dir, "docs-v2.md"), "---\nid: owner.billing-v2\n---\n# Billing v2\nChanged.\n");
  assert.match(run(dir, "--stale", "HEAD").stdout, /^0 pages to review/m, "owner.billing must not match owner.billing-v2");
  writeFileSync(join(dir, "docs.md"), "---\nid: owner.billing\n---\n# Billing\nChanged.\n");
  const s = run(dir, "--stale", "recorded");
  assert.match(s.stdout, /^bil-refunds\.view\.html: docs\.md changed since [0-9a-f]+ \(owner owner\.billing\)$/m);
  assert.doesNotMatch(s.stdout, /find\.view\.html|glossary\.view\.html|no recorded sha/);
  editFile(dir, "bil-hub.view.html", (s) => s.replace(/<p>Checked [^<]*<\/p>/, "<p>Checked on 2026-12-16.</p>"));
  assert.match(run(dir).stdout, /warning bil-hub\.view\.html: "Sources of truth" has no line "Checked <date> at <commit sha>"/);
  assert.match(run(dir, "--stale", "recorded").stdout, /^bil-hub\.view\.html: no recorded sha/m);
});

test("v3: a table needs a th header row and one cell per column", () => {
  const dir = mkV3({ change: (f, s) => f === "bil-refunds.view.html" ? s.replace("</tbody>", '<tr><td><span class="set-key">If:</span> 15 days.</td></tr></tbody>') : s });
  assert.match(run(dir).stdout, /ERROR   bil-refunds\.view\.html: table If · Then, row 2: 1 cells for 2 columns/);
  const noHead = mkV3({ change: (f, s) => f === "bil-refunds.view.html" ? s.replace(/<thead>.*?<\/thead>/, "") : s });
  assert.match(run(noHead).stdout, /warning bil-refunds\.view\.html: table without a header row of th cells/);
});

test("v3: an outline row without its file is a warning; an area whose hub is missing is an error", () => {
  const dir = mkV3();
  rmSync(join(dir, "bil-invoices.view.html"));
  run(dir, "--write-nav");
  assert.match(run(dir).stdout, /warning set: outline\.md lists 1 page\(s\) not written yet: bil-invoices\.view\.html/);
  rmSync(join(dir, "bil-hub.view.html"));
  run(dir, "--write-nav");
  assert.match(run(dir).stdout, /ERROR   set: area BIL: its hub bil-hub\.view\.html is not written/);
});

test("templates: one template per page type, the home has two doors, areas and Coverage", () => {
  const types = readdirSync(templates).filter((f) => f.endsWith(".view.html")).map((f) => readFileSync(join(templates, f), "utf8").match(/data-page-type="([a-z]+)"/)[1]).sort();
  assert.deepEqual(types, ["component", "concept", "decision", "find", "glossary", "home", "hub", "mechanism", "review", "tour", "troubleshooting"]);
  const home = readFileSync(join(templates, "index.view.html"), "utf8");
  for (const re of [/id="learn-the-project"/, /id="find-and-change"/, /id="areas"/, /<!-- nav areas -->/, /<!-- nav coverage -->/, /id="how-these-pages-work"/]) assert.match(home, re);
  assert.doesNotMatch(readFileSync(join(skill, "SKILL.md"), "utf8"), /none yet/);
  assert.match(readFileSync(join(templates, "concept.view.html"), "utf8"), /kind: canonical[\s\S]*canonical_for:[\s\S]*last_verified:[\s\S]*sources:/);
  for (const f of readdirSync(templates).filter((f) => f.endsWith(".view.html"))) assert.doesNotMatch(readFileSync(join(templates, f), "utf8"), /Checked on|Where it lives/, f);
});

test("set.css: keyed cells hide on wide screens and stack under 760 px; the generated classes have styles", () => {
  const css = readFileSync(join(templates, "set.css"), "utf8");
  assert.match(css, /\.cr-page td>\.set-key\{display:none\}/);
  assert.match(css, /@media \(max-width:760px\)/);
  assert.doesNotMatch(css, /max-width:700px/);
  for (const c of ["set-rel", "set-change", "set-tools", "set-coverage", "set-filters"]) assert.match(css, new RegExp("\\." + c + "\\b"), c);
});
