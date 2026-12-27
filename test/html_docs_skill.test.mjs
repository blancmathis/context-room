import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync, utimesSync } from "node:fs";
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
    .replace('<header class="cr-header">', '<p><a href="tour.view.html#no-such-anchor">x</a></p>\n<header class="cr-header">'));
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
const lines = (r, re) => r.stdout.split("\n").filter((l) => re.test(l) && !l.startsWith("Warnings by code"));

test("rule 1: only an h2 without id is an error; an h3 without id is silent", () => {
  const dir = mkSet({
    "index.view.html": home("", "a.view.html"),
    "a.view.html": page({ id: "a", prev: "index.view.html", body: '<section><h2>No id here</h2><h3>Quiet</h3><h3 id="odd-id">Another</h3></section>' }),
  });
  const r = run(dir);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /a\.view\.html: h2 "No id here" has no id/);
  assert.doesNotMatch(r.stdout, /h3 "Quiet"/);
  assert.match(r.stdout, /ERROR   a\.view\.html: heading-id: id odd-id differs from the slug of its text \(another\)/);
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
  assert.match(run(dir).stdout, /^page\s+type\s+words\s+open\s+min\s+visuals\s+clicks\s+path\s+errors\s+warnings$/m);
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
  assert.match(bad.stdout, /ERROR   a\.view\.html: unstyled-role: data-role "room" has no \[data-role=room\] rule in set\.css \(use you, agent, system\)/);
  assert.match(bad.stdout, /ERROR   a\.view\.html: unstyled-state: data-state "accepted" has no \[data-state=accepted\] rule in set\.css \(use ok, waiting, stopped\)/);
  assert.match(bad.stdout, /ERROR   a\.view\.html: flow: no verb \(\.set-verb\) between "Edits" and "Live"/);
  const good = run(mk(flow('<span class="set-verb">pushes</span>')));
  assert.equal(good.status, 0, good.stdout);
  assert.doesNotMatch(good.stdout, /unknown data-|flow:/);
});

test("rule 11 (v3.10 D8): one word counter per page, no prose budget; a lookup page keeps one per entry", () => {
  const words = (n) => '<section><h2 id="x">X</h2><p>' + "word ".repeat(n) + "</p></section>";
  const entry = (id, n) => '<article data-cr-item="t"><h3 id="' + id + '">' + id + "</h3><p>" + "word ".repeat(n) + '</p><p>Explained in: <a href="a.view.html">A (concept, 2 min)</a></p></article>';
  const cards = '<div class="set-links"><a class="set-link" href="a.view.html"><strong>' + "word ".repeat(200) + "</strong></a></div>";
  const r = run(mkSet({
    "index.view.html": home('<section><h2 id="y">Y</h2><p><a href="g.view.html#alpha">alpha</a> <a href="g.view.html#beta">beta</a></p></section>'),
    "a.view.html": page({ id: "a", prev: "index.view.html", next: "b.view.html", body: words(300) }),
    "b.view.html": page({ id: "b", type: "mechanism", prev: "a.view.html", next: "g.view.html", body: words(300) + cards }),
    "g.view.html": page({ id: "g", type: "glossary", prev: "b.view.html", body: '<section><h2 id="terms">Terms</h2>' + entry("alpha", 20) + entry("beta", 60) + "</section>" }),
  }));
  assert.doesNotMatch(r.stdout, /main content \d+ words/, "v3.10 D8: no prose budget warning, one counter only");
  assert.deepEqual(lines(r, /^warning g\.view\.html: entry /), ['warning g.view.html: entry "beta" has 67 words (budget per glossary entry: 35)']);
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

const EN = { lang: "en", inShort: "In short", check: "Check yourself", remember: "Remember", sources: "Sources of truth", changeThis: "Change this", livesIn: "Lives in:", askAgent: "Ask your agent:", ifChange: "If you change it:", checkArea: "Check this area", areas: "Areas", more: "More in this area", coverage: "Coverage",
  rule: ["If:", "Then:", "Otherwise:", "Why:", "Source:"], field: ["Field", "Means"] };
const FR = { lang: "fr", inShort: "En bref", check: "Testez-vous", remember: "À retenir", sources: "Sources de vérité", changeThis: "Pour changer ceci", livesIn: "Se trouve dans :", askAgent: "Demandez à votre agent :", ifChange: "Si vous le changez :", checkArea: "Testez cette zone", areas: "Zones", more: "Plus dans cette zone", coverage: "Couverture",
  rule: ["Si :", "Alors :", "Sinon :", "Pourquoi :", "Source :"], field: ["Champ", "Sens"] };
// a rule card (D2): heading, If, Then and Otherwise with a state mark, Why, Source
const ruleCard = (L, id, name, cells = {}) => {
  const c = { if: "14 days.", then: "Refund.", otherwise: "No refund.", why: "Fair to families.", ...cells };
  const row = (k, i, text, mark) => '<p data-key="' + k + '"><span class="set-key">' + L.rule[i] + "</span> " + (mark ? '<span class="set-state" data-state="' + mark + '">' + (mark === "ok" ? "✓" : "✕") + "</span> " : "") + text + "</p>";
  return '<article class="set-rule"><h3 id="' + id.toLowerCase() + '">' + id + " " + name + "</h3>" + row("if", 0, c.if) + row("then", 1, c.then, "ok") + row("otherwise", 2, c.otherwise, "stopped") + row("why", 3, c.why) + row("source", 4, "<code>billy:src/billing/refund.ts#canRefund</code>") + "</article>";
};
// a real table: 3 items on 2 columns, each cell starts with its key
const fieldTable = (fr) => { const L = fr ? FR : EN, k = (i) => '<span class="set-key">' + L.field[i] + (fr ? " :" : ":") + "</span> ";
  return '<table class="cr-table"><thead><tr><th>' + L.field[0] + "</th><th>" + L.field[1] + "</th></tr></thead><tbody>" + ["day", "amount", "family"].map((f) => "<tr><td>" + k(0) + f + ".</td><td>" + k(1) + (fr ? "Sens de " : "Meaning of ") + f + ".</td></tr>").join("") + "</tbody></table>"; };
const slugify = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const ROWS = {
  en: [
    ["—", "—", "Start 1", "index.view.html", "Home", "home", "What does Billy do for a family?", "—", "owner.home"],
    ["—", "—", "Start 2", "review.view.html", "Project review", "review", "Can you answer without the pages?", "—", "owner.home"],
    ["—", "—", "—", "find.view.html", "Find", "find", "Which page answers my question?", "—", "—"],
    ["—", "—", "—", "glossary.view.html", "Glossary", "glossary", "What does a word mean here?", "—", "owner.home"],
    ["Billing", "BIL", "BIL 1", "bil-hub.view.html", "Billing", "hub", "What does billing do?", "—", "owner.billing"],
    ["Billing", "BIL", "BIL 2", "bil-refunds.view.html", "Refund rule", "concept", "When does a family get money back?", "BIL-R03", "owner.billing"],
    ["Billing", "BIL", "—", "bil-tour.view.html", "One invoice", "tour", "What happens to one invoice?", "—", "owner.billing"],
    ["Billing", "BIL", "—", "bil-invoices.view.html", "Invoices", "mechanism", "How is an invoice made?", "—", "owner.billing"],
  ],
  fr: [
    ["—", "—", "Start 1", "index.view.html", "Accueil", "home", "Que fait Billy pour une famille ?", "—", "owner.home"],
    ["—", "—", "Start 2", "review.view.html", "Révision", "review", "Savez-vous répondre sans les pages ?", "—", "owner.home"],
    ["—", "—", "—", "find.view.html", "Trouver", "find", "Quelle page répond à ma question ?", "—", "—"],
    ["—", "—", "—", "glossary.view.html", "Glossaire", "glossary", "Que veut dire un mot ici ?", "—", "owner.home"],
    ["Facturation", "BIL", "BIL 1", "bil-hub.view.html", "Facturation", "hub", "Que fait la facturation ?", "—", "owner.billing"],
    ["Facturation", "BIL", "BIL 2", "bil-refunds.view.html", "Règle de remboursement", "concept", "Quand une famille est-elle remboursée ?", "BIL-R03", "owner.billing"],
    ["Facturation", "BIL", "—", "bil-tour.view.html", "Une facture", "tour", "Que devient une facture ?", "—", "owner.billing"],
    ["Facturation", "BIL", "—", "bil-invoices.view.html", "Factures", "mechanism", "Comment une facture est-elle faite ?", "—", "owner.billing"],
  ],
};
const QUESTIONS = ["## Questions", "", "| Question | Kind | Target |", "|---|---|---|", "| When does a family get money back? | find | `bil-refunds.view.html#bil-r03` |", "| What does billing do? | learn | `bil-hub.view.html` |", "| Can a family pay in two parts? | change | Not covered |", "| How do I move the refund window? | change | `bil-refunds.view.html#bil-r03` |", ""];
const KINDS = { mechanism: "trigger steps screen returns edge-cases excludes mid-change on-failure limits who", component: "where in-out depends change-safely", concept: "is-isnt example seen-in" };
const answersOf = (r) => r[9] || (KINDS[r[5]] ? KINDS[r[5]].split(" ").map((k) => k + " n/a: fixture").join("; ") : "—");
// ## Coverage: one entry covered at an anchor when its page is in the set, else Not covered with a reason
const MODES = ["Modes: none — the refund path reads no switch", "States: none — a refund is one step and saves no state", ""];
const BRANCH = "| branch | `canRefund`, `makeInvoice` | Not covered: the fixture functions have no branch |";
const coverageOf = (rows) => ["## Coverage", "", "| Kind | Item | Covered in |", "|---|---|---|", rows.some((r) => r[3] === "bil-refunds.view.html") ? "| entry | Family asks for a `refund` (docs/billing.md:12) | `bil-refunds.view.html#bil-r03` |" : "| entry | Family asks for a `refund` (docs/billing.md:12) | Not covered: the refund page is not written |", BRANCH, "", ...MODES];
const outlineOf = (rows, extra = "", questions = QUESTIONS, coverage = coverageOf(rows)) => ["# Outline", "", "## Pages", "", "| Area | Code | Path order | Page | Type | Question | IDs | depends_on | Answers |", "|---|---|---|---|---|---|---|---|---|",
  ...rows.map((r) => "| " + [r[0], r[1], r[2], "`" + r[3] + "` " + r[4], r[5], r[6], r[7], r[8], answersOf(r)].join(" | ") + " |"), "", ...questions, ...coverage,
  "## ID registry", "", "| ID | Name | Status | Retired | Replaced by |", "|---|---|---|---|---|", "| BIL-R03 | Refund window | active | — | — |", "| BIL-R04 | Invoice day | active | — | — |", "| BIL-R01 | Refund on request | retired | 2026-11-01 | BIL-R03 |", "",
  "## Not covered", "", "- Taxes", extra, ""].join("\n");
const h2 = (t, id) => '<h2 id="' + (id || slugify(t)) + '">' + t + "</h2>";
function v3page(row, L) {
  const [, code, , file, short, type, question, , dep] = row;
  const fr = L.lang === "fr";
  const sources = dep === "—" ? "" : h2(L.sources) + '<ul><li>Owner (<code>docs/owner.md</code>) ' + (fr ? "possède ceci." : "owns this.") + "</li></ul><p>" + (fr ? "Vérifié le 2026-12-16 à 74f21e4." : "Checked 2026-12-16 at 74f21e4.") + "</p>";
  const notion = (body, ask, lives) => '<section class="set-answer">' + h2(L.inShort) + "<p>" + (fr ? "Court." : "Short.") + "</p></section>" + body +
    "<section>" + h2(L.check) + '<details><summary>One?</summary><p>a</p></details><details data-check="impact"><summary>Two?</summary><p>b</p></details></section>' +
    '<section class="set-remember">' + h2(L.remember) + "<ul><li>x</li></ul></section>" +
    '<section class="set-change">' + h2(L.changeThis) + '<ul class="cr-list"><li data-key="lives-in"><span class="set-key">' + L.livesIn + "</span> " + lives + '</li>' + (/\w+:src\/.*#\w/.test(lives) ? '<li data-key="decides"><span class="set-key">' + (fr ? "Point de décision :" : "Decision point:") + "</span> " + lives + (fr ? ", aujourd'hui il vérifie le délai" : ", today it checks the window") + '</li><li data-key="touches"><span class="set-key">' + (fr ? "Touche aussi :" : "Also touches:") + "</span> " + (fr ? "rien" : "none") + "</li>" : "") + '<li data-key="if-change"><span class="set-key">' + L.ifChange + "</span> " + (fr ? "La page des factures bouge. Tests : npm test." : "The invoice page moves. Tests: npm test.") + '</li><li data-key="plain"><span class="set-key">' + (fr ? "Exemple de changement :" : "Example change:") + "</span> " + (fr ? "un délai plus long." : "a longer window.") + '</li><li data-key="ask"><span class="set-key">' + L.askAgent + "</span> <code>" + ask + "</code></li>\n<!-- nav used-by -->\n<!-- /nav -->\n</ul></section>";
  const blocks = {
    home: '<section class="set-answer">' + h2(L.inShort) + "<p>Billy.</p></section><section>" + h2(L.areas) + '<ul><li data-area="BIL">BIL</li></ul>\n<!-- nav areas -->\n<!-- /nav -->\n</section>',
    review: "<section>" + h2("Questions") + '<details><summary>Q?</summary><p>BIL-R03: <a href="bil-refunds.view.html#bil-r03">refund window</a>.</p></details></section><section>' + h2(L.coverage) + "\n<!-- nav coverage -->\n<!-- /nav -->\n</section>",
    find: "<!-- nav find -->\n<!-- /nav -->",
    glossary: '<section data-cr-list>' + h2(fr ? "Termes" : "Terms") + '<article data-cr-item="t"><h3 id="refund">Refund</h3><p>Money back.</p></article></section>',
    hub: '<section class="set-answer">' + h2(L.inShort) + "<p>Bills.</p></section><section>" + h2(L.checkArea) + Array.from({ length: 8 }, (_, i) => "<details><summary>Q" + i + "?</summary><p>a</p></details>").join("") + "</section><section>" + h2(L.more) + "\n<!-- nav hub -->\n<!-- /nav -->\n</section>",
    concept: notion("<section>" + h2(fr ? "Règles" : "Rules") + ruleCard(L, "BIL-R03", fr ? "Délai de remboursement" : "Refund window") + "</section>",
      fr ? "Dans bil-refunds.view.html#bil-r03 et billy:src/billing/refund.ts#canRefund, change BIL-R03 « Délai de remboursement » de 14 jours à 30 jours. Puis mets à jour bil-hub.view.html#testez-cette-zone. Vérifie : npm test refunds."
        : 'In bil-refunds.view.html#bil-r03 and billy:src/billing/refund.ts#canRefund, change BIL-R03 "Refund window" from 14 days to 30 days. Then update bil-hub.view.html#check-this-area. Check: npm test refunds.',
      "<code>billy:src/billing/refund.ts#canRefund</code>"),
    mechanism: notion("<!-- no model: one sentence says it --><section>" + h2(fr ? "Étapes" : "Steps") + "<p>" + (fr ? "Une facture." : "An invoice.") + "</p>" + fieldTable(fr) + "</section>",
      fr ? "Dans docs/billing.md#invoices et billy:src/billing/invoice.ts#makeInvoice, change le jour de facture de 1 à 5. Vérifie : npm test invoices." : 'In docs/billing.md#invoices and billy:src/billing/invoice.ts#makeInvoice, change the invoice day from day 1 to day 5. Check: npm test invoices.',
      "<code>docs/billing.md#invoices</code>, <code>billy:src/billing/invoice.ts#makeInvoice</code>"),
  };
  blocks.decision = blocks.mechanism;
  blocks.tour = '<section class="set-answer">' + h2(L.inShort) + "<p>" + (fr ? "Court." : "Short.") + "</p></section><section>" + h2(fr ? "Une facture, étape par étape" : "One invoice, step by step") + "<p>" + (fr ? "Une facture part." : "An invoice goes out.") + "</p></section><section>" + h2(L.check) + "<details><summary>One?</summary><p>a</p></details><details><summary>Two?</summary><p>b</p></details></section>" + '<section class="set-remember">' + h2(L.remember) + "<ul><li>x</li></ul></section>";
  return ["<!doctype html>", "<!--", "context_room:", "  id: guide." + file.replace(".view.html", ""), ...(dep === "—" ? [] : ["  depends_on:", "    - " + dep]), "-->",
    '<html lang="' + L.lang + '"><head><meta charset="utf-8"><title>' + short + '</title><link rel="stylesheet" href="set.css"></head><body>',
    '<main class="cr-page" data-page-type="' + type + '"' + (code !== "—" ? ' data-area="' + code + '"' : "") + ">", "<!-- nav frame -->", "<!-- /nav -->",
    '<header class="cr-header"><div><h1>' + short + "</h1><p>" + question + "</p></div></header>", blocks[type],
    '<footer class="set-foot">' + sources + "\n<!-- nav pager -->\n<!-- /nav -->\n</footer>", "</main></body></html>", ""].join("\n");
}
// a valid v3 set; change(file, html) edits a page, rows / outlineExtra edit outline.md
// a valid selftest.md (references/question-test.md): 10 rows, a Score line
const K10 = ["demand", "demand", "demand", "demand", "branch", "branch", "branch", "resume", "change", "defect"];
const ROLES = "Roles: author qa-a · reader qa-r · grader qa-g · builder main";
const SELFTEST = ["# Self-test", "", "| # | Question | Keys | Answer anchor | Verdict | Fixed | Kind | Coverage |", "|---|---|---|---|---|---|---|---|",
  ...Array.from({ length: 10 }, (_, i) => "| " + (i + 1) + " | Q" + (i + 1) + "? | 3/3 | bil-refunds.view.html#bil-r03 | right | — | " + K10[i] + " | C1 |"), "", ROLES, "", "Score: 10/10 (independent)", ""].join("\n");
const AUDIT = "# Fact audit\n\nRun: `refund`, `billy refund --now` → one refund request, blocking until the bank answers\n";
function mkV3({ lang = "en", rows, change = (f, s) => s, outlineExtra = "", nav = true, questions, selftest = SELFTEST, coverage, audit = AUDIT } = {}) {
  const L = lang === "fr" ? FR : EN, R = rows || ROWS[lang];
  const dir = mkdtempSync(join(tmpdir(), "html-docs-v3-"));
  cpSync(join(templates, "set.css"), join(dir, "set.css"));
  writeFileSync(join(dir, "outline.md"), outlineOf(R, outlineExtra, questions, coverage));
  if (selftest !== null) writeFileSync(join(dir, "selftest.md"), selftest);
  if (audit !== null) writeFileSync(join(dir, "fact-audit.md"), audit);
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
  assert.match(refunds, /<nav class="set-crumb" aria-label="Breadcrumb"><a href="index\.view\.html">Home<\/a>&nbsp;› <a href="bil-hub\.view\.html">BIL Billing<\/a> <span class="set-tools"><a href="find\.view\.html">Find<\/a>&nbsp;· <a href="glossary\.view\.html">Glossary<\/a><\/span><\/nav>/);
  assert.doesNotMatch(refunds, /set-guide|class="set-type"|page 2 of 2/, "v3.17: no line says the type, the length or the rank");
  assert.match(refunds, /<nav class="set-path" aria-label="Billing path"><ol><li><a href="bil-hub\.view\.html" title="BIL Billing"><b>1<\/b><span>BIL Billing<\/span><\/a><\/li><li class="set-now"><span aria-current="page"><b>2<\/b><small class="set-of">\/ 2 ·<\/small><span>Refund rule<\/span><\/span><\/li><\/ol>/);
  assert.doesNotMatch(refunds, /rel="up"/);
  assert.match(refunds, /<a rel="next" href="bil-hub\.view\.html#check-this-area"><small>Next<\/small> Check this area<\/a>/);
  assert.doesNotMatch(refunds, /rel="prev"/);
  assert.match(refunds, /<span class="set-key">Used by:<\/span> <a href="review\.view\.html">Project review<\/a><\/li>/);
  assert.match(read(dir, "bil-invoices.view.html"), /<nav class="set-pager" aria-label="Page sequence">\n<a rel="prev" href="bil-tour\.view\.html"[^>]*>Previous<\/a>\n<a rel="next" href="bil-hub\.view\.html"><small>Next<\/small> Back to the hub<\/a>\n<\/nav>/, "Up = Next: one link only");
  assert.match(read(dir, "review.view.html"), /<a rel="next" href="index\.view\.html#areas"><small>Next<\/small> Areas<\/a>/);
  const hub = read(dir, "bil-hub.view.html");
  assert.match(hub, /href="bil-refunds\.view\.html"><strong>When does a family get money back\?<\/strong><span>1 min<\/span><\/a>/);
  assert.match(hub, /href="bil-invoices\.view\.html"/);
  const home = read(dir, "index.view.html"), review = read(dir, "review.view.html");
  assert.match(review, /<li><a href="bil-hub\.view\.html">BIL Billing<\/a>: written \(4 of 4 pages\)<\/li>/);
  assert.match(review, /<span class="set-key">Not covered:<\/span> Taxes<\/p>/);
  assert.match(review, /<span class="set-key">Questions not covered:<\/span><\/p>\n<ul class="set-uncovered">\n<li>Can a family pay in two parts\? <small>change<\/small><\/li>\n<\/ul>/);
  assert.doesNotMatch(home, /set-coverage|nav coverage/);
  assert.match(home, /<a class="set-link" href="bil-hub\.view\.html" data-area="BIL">/);
  const old = mkV3({ change: onPage(REF, (s) => s.replace("</header>\n", "</header>\n<!-- nav legend -->\n<p class=\"set-legend\">x</p>\n<!-- /nav -->\n")) });
  run(old, "--write-nav");
  assert.match(read(old, REF), /<!-- nav legend -->\n<!-- \/nav -->/, "v3.17: an old legend region is emptied");
  assert.match(refunds, /<li data-key="used-by"><span class="set-key">Used by:<\/span>/);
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

test("v3: a hub must list every page of its area and end in Check this area (3 to 6 questions)", () => {
  assert.doesNotMatch(run(mkV3()).stdout, /hub misses|Check this area/);
  const dir = mkV3({ change: (f, s) => f === "bil-hub.view.html" ? s.replace("\n<!-- nav hub -->\n<!-- /nav -->\n", "").replace(/<details><summary>Q[0-5]\?<\/summary><p>a<\/p><\/details>/g, "") : s });
  const r = run(dir);
  assert.match(r.stdout, /ERROR   bil-hub\.view\.html: hub misses pages of its area: bil-tour\.view\.html, bil-invoices\.view\.html/);
  assert.match(r.stdout, /warning bil-hub\.view\.html: "Check this area" has 2 questions \(3 to 6\)/);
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
  assert.match(readFileSync(join(out, "bil-invoices.view.txt"), "utf8"), /^Field: day\. Means: Meaning of day\.$/m);
  assert.match(readFileSync(join(out, "bil-refunds.view.txt"), "utf8"), /^If: 14 days\.\nThen: ✓ Refund\.$/m);
  editFile(dir, "bil-invoices.view.html", (s) => s.replace('<span class="set-key">Means:</span> ', ""));
  assert.match(run(dir).stdout, /ERROR   bil-invoices\.view\.html: table Field · Means, row 1: cell 2 does not start with its key/);
});

test("v3: the frame holds 15 words at most before the first h2", () => {
  const ok = JSON.parse(run(mkV3(), "--json").stdout);
  assert.ok(ok.pages.every((p) => p.frameWords <= 15), JSON.stringify(ok.pages.map((p) => [p.file, p.frameWords])));
  const long = ROWS.en.map((r) => r[1] === "BIL" ? ["Billing and refunds of families", ...r.slice(1)] : r);
  const dir = mkV3({ rows: long, change: (f, s) => s.replace('<header class="cr-header"><div>', '<header class="cr-header"><div><p class="cr-kicker">Billy the family billing tool</p>') });
  assert.match(run(dir).stdout, /ERROR   bil-tour\.view\.html: frame has 1\d words before the first h2 \(limit 15/);
});

test("v3: a notion page needs Change this (Lives in, Ask your agent); the request follows the grammar of the page language", () => {
  const ok = run(mkV3());
  assert.doesNotMatch(ok.stdout, /Change this|grammar/);
  const dir = mkV3({ change: (f, s) => f === "bil-invoices.view.html" ? s.replace(/<li data-key="lives-in">.*?<\/li>/, "") : f === "bil-refunds.view.html" ? s.replace("In bil-refunds.view.html#bil-r03 and billy:src/billing/refund.ts#canRefund, change", "Please change") : s });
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

test("templates: set.css styles data-role person, you, agent and system (D1)", () => {
  const flow = (role) => '<section><h2 id="x">X</h2><div class="set-facts"><article data-role="' + role + '"><strong>A</strong></article></div></section>';
  const mk = (role) => mkSet({ "index.view.html": home(), "a.view.html": page({ id: "a", prev: "index.view.html", next: "index.view.html", guide: "Concept · 1 min · Main path: page 2 of 2", body: flow(role) }) });
  for (const role of ["person", "agent", "system", "you"]) assert.equal(run(mk(role)).status, 0, role);
  assert.match(run(mk("human")).stdout, /unstyled-role: data-role "human" has no \[data-role=human\] rule in set\.css/);
});

test("v3: an area above 15 pages is a warning", () => {
  assert.doesNotMatch(run(mkV3()).stdout, /split the area/);
  const many = ROWS.en.concat(Array.from({ length: 13 }, (_, i) => ["Billing", "BIL", "—", "bil-later" + i + ".view.html", "Later " + i, "concept", "Later question " + i + "?", "—", "owner.billing"]));
  assert.match(run(mkV3({ rows: many })).stdout, /warning set: area BIL has 17 pages \(limit 15\): split the area/);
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
  writeFileSync(join(repo, "src", "billing", "refund.ts"), "// BIL-R03\nexport function canRefund() {}\n");
  writeFileSync(join(repo, "src", "billing", "invoice.ts"), "// BIL-R04\nexport function makeInvoice() {}\n");
  mkdirSync(join(repo, "docs"));
  writeFileSync(join(repo, "docs", "billing.md"), "---\nid: owner.billing\n---\n# Billing\n\n## Invoices\n\nDay 1.\n");
  writeFileSync(join(repo, "docs", "home.md"), "---\nid: owner.home\n---\n# Home\n");
  writeFileSync(join(repo, "package.json"), '{"name":"billy"}');
  const ok = run(mkV3(), "--repo", repo);
  assert.equal(ok.status, 0, ok.stdout);
  assert.match(ok.stdout, /0 warnings/);
  writeFileSync(join(repo, "src", "billing", "refund.ts"), "export function refundable() {}\n");
  const r = run(mkV3(), "--repo", repo);
  assert.match(r.stdout, /^note.*repo-ids: 1 ID\(s\) of owner\.billing born in this set, not yet in .*: BIL-R03$/m);
  assert.equal(lines(r, /repo-symbols/).length, 1, "one line per page, not one per citation");
  assert.match(r.stdout, /warning bil-refunds\.view\.html: repo-symbols: 1 symbol\(s\) have no occurrence in .*: billy:src\/billing\/refund\.ts#canRefund$/m);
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
  assert.match(s.stdout, /^4 pages to review/m);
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
  assert.match(p, /<a href="index\.view\.html">Accueil<\/a>&nbsp;› <a href="bil-hub\.view\.html">BIL Facturation<\/a> <span class="set-tools"><a href="find\.view\.html">Trouver<\/a>&nbsp;· <a href="glossary\.view\.html">Glossaire<\/a>/);
  assert.match(p, /<nav class="set-path" aria-label="Parcours Facturation">/);
  assert.match(p, /<a rel="next" href="bil-hub\.view\.html#testez-cette-zone"><small>Suivant<\/small> Testez cette zone<\/a>/);
  assert.match(p, /<span class="set-key">Utilisé par :<\/span>/);
  assert.match(read(dir, "review.view.html"), /Facturation<\/a>: écrit \(4 pages sur 4\)/);
  editFile(dir, "bil-refunds.view.html", (s) => s.replace("Dans bil-refunds", "Change bil-refunds"));
  assert.match(run(dir).stdout, /warning bil-refunds\.view\.html: request outside the grammar: .*Write: Dans <owner>#<section>/);
});

test("v3: without the app's resolver the checker stops with exit 2 and says why", () => {
  const ok = run(mkV3());
  assert.equal(ok.status, 0);
  const lone = mkdtempSync(join(tmpdir(), "html-docs-lone-"));
  for (const f of ["check-set.mjs", "models.mjs"]) cpSync(join(skill, "scripts", f), join(lone, f));
  const env = { ...process.env, HOME: lone };
  delete env.CONTEXT_ROOM_SRC;
  env.PATH = lone;
  const r = spawnSync(process.execPath, [join(lone, "check-set.mjs"), mkV3()], { encoding: "utf8", env, cwd: lone });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /cannot import sectionRecords and findSection from Context Room/);
  const legacy = spawnSync(process.execPath, [join(lone, "check-set.mjs"), templates, "--allow-placeholders"], { encoding: "utf8", env, cwd: lone });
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
  const dir = mkV3({ change: (f, s) => f === "bil-invoices.view.html" ? s.replace("</tbody>", '<tr><td><span class="set-key">Field:</span> tax.</td></tr></tbody>') : s });
  assert.match(run(dir).stdout, /ERROR   bil-invoices\.view\.html: table Field · Means, row 4: 1 cells for 2 columns/);
  const noHead = mkV3({ change: (f, s) => f === "bil-invoices.view.html" ? s.replace(/<thead>.*?<\/thead>/, "") : s });
  assert.match(run(noHead).stdout, /warning bil-invoices\.view\.html: table without a header row of th cells/);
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

test("templates: one template per page type, the home has two doors", () => {
  const types = readdirSync(templates).filter((f) => f.endsWith(".view.html")).map((f) => readFileSync(join(templates, f), "utf8").match(/data-page-type="([a-z]+)"/)[1]).sort();
  assert.deepEqual(types, ["component", "concept", "decision", "find", "glossary", "home", "hub", "mechanism", "review", "tour", "troubleshooting"]);
  const home = readFileSync(join(templates, "index.view.html"), "utf8");
  for (const re of [/id="learn-the-project"/, /id="find-and-change"/, /data-area="REL"/]) assert.match(home, re);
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

// ---- v3.1: the new rules of decisions.md (D1 to D13), one failing and one passing case each
const fresh = (dir) => { run(dir, "--write-nav"); return run(dir); };
const onPage = (file, fn) => (f, s) => f === file ? fn(s) : s;
const REF = "bil-refunds.view.html", INV = "bil-invoices.view.html";
const words = (n, w = "word") => Array.from({ length: n }, () => w).join(" ");

test("v3.1 D1: a data-role or data-state value is allowed only when set.css styles it (person = alias of you)", () => {
  const css = (roles) => roles.map((r) => ".cr-page [data-role=" + r + "]{color:red}").join("\n") + "\n.set-state[data-state=ok]{}\n.set-state[data-state=stopped]{}\n.set-state[data-state=waiting]{}\n";
  const mk = (role, roles) => { const dir = mkV3({ change: onPage(INV, (s) => s.replace("<p>An invoice.</p>", '<p>An invoice.</p><div class="set-facts"><article data-role="' + role + '"><strong>A</strong></article></div>')) }); writeFileSync(join(dir, "set.css"), css(roles)); return fresh(dir); };
  for (const role of ["you", "person", "agent", "system"]) assert.doesNotMatch(mk(role, ["you", "person", "agent", "system"]).stdout, /unstyled/, role);
  assert.match(mk("person", ["you", "agent", "system"]).stdout, /ERROR   bil-invoices\.view\.html: unstyled-role: data-role "person" has no \[data-role=person\] rule in set\.css/);
  assert.match(mk("human", ["you", "person", "agent", "system"]).stdout, /unstyled-role: data-role "human"/);
  const st = mkV3({ change: onPage(REF, (s) => s.replace('data-state="stopped"', 'data-state="done"')) });
  assert.match(fresh(st).stdout, /ERROR   bil-refunds\.view\.html: unstyled-state: data-state "done" has no \[data-state=done\] rule in set\.css/);
});

test("v3.1 D4: In short has 35 words at most (42 in French)", () => {
  const mk = (n, lang = "en") => run(mkV3({ lang, change: onPage(REF, (s) => s.replace(lang === "fr" ? "<p>Court.</p>" : "<p>Short.</p>", "<p>" + words(n) + "</p>")) }));
  assert.doesNotMatch(mk(35).stdout, /answer-long/);
  assert.match(mk(36).stdout, /ERROR   bil-refunds\.view\.html: answer-long: "In short" has 36 words \(limit 35\)/);
  assert.doesNotMatch(mk(42, "fr").stdout, /answer-long/);
  assert.match(mk(43, "fr").stdout, /ERROR   bil-refunds\.view\.html: answer-long: "En bref" has 43 words \(limit 42\)/);
});

test("v3.1 D2: a rule card has a heading, five keyed rows and a state mark on Then and Otherwise", () => {
  const r = run(mkV3({ change: onPage(REF, (s) => s.replace(/<p data-key="why">.*?<\/p>/, "").replace(/(<p data-key="then"><span class="set-key">Then:<\/span> )<span class="set-state"[^>]*>✓<\/span> /, "$1")
    .replace("</article>", '</article><article class="set-rule"><p data-key="if">x</p></article>')) }));
  assert.match(r.stdout, /ERROR   bil-refunds\.view\.html: rule-card: BIL-R03 has no Why row/);
  assert.match(r.stdout, /ERROR   bil-refunds\.view\.html: rule-mark: BIL-R03 Then has no state mark/);
  assert.match(r.stdout, /ERROR   bil-refunds\.view\.html: rule-card: a rule card has no heading "ID Name"/);
  // the keys may come from the label alone (French labels on a French page)
  const fr = run(mkV3({ lang: "fr", change: onPage(REF, (s) => s.replace(/ data-key="[a-z]+"/g, "")) }));
  assert.doesNotMatch(fr.stdout, /rule-card|rule-mark/);
});

test("v3.1 D2: If, Then, Otherwise have 15 words at most, Why 12 (French x1.2)", () => {
  const mk = (cells, lang = "en") => run(mkV3({ lang, change: onPage(REF, (s) => s.replace(/<article class="set-rule">[\s\S]*?<\/article>/, ruleCard(lang === "fr" ? FR : EN, "BIL-R03", "Refund window", cells))) }));
  assert.doesNotMatch(mk({ if: words(15), then: words(15), otherwise: words(15), why: words(12) }).stdout, /rule-cell/);
  const r = mk({ if: words(16), why: words(13) });
  assert.match(r.stdout, /ERROR   bil-refunds\.view\.html: rule-cell: BIL-R03 If has 16 words \(limit 15\)/);
  assert.match(r.stdout, /warning bil-refunds\.view\.html: rule-why: BIL-R03 Why has 13 words \(limit 12\)/, "v3.7 D5: the Why cap only warns");
  assert.doesNotMatch(r.stdout, /rule-cell: BIL-R03 Why/);
  assert.doesNotMatch(mk({ then: words(18), why: words(14) }, "fr").stdout, /rule-cell/);
  assert.match(mk({ then: words(19) }, "fr").stdout, /rule-cell: BIL-R03 Alors has 19 words \(limit 18\)/);
});

test("v3.1 D2: a rule ID outside a rule card and a rule written as a table are errors", () => {
  const r = run(mkV3({ change: onPage(REF, (s) => s.replace('<article class="set-rule">', "<div>").replace("</article>", "</div>")) }));
  assert.match(r.stdout, /ERROR   bil-refunds\.view\.html: rule-no-card: BIL-R03 is not in a rule card/);
  const t = run(mkV3({ change: onPage(INV, (s) => s.replace(/<th>Field<\/th><th>Means<\/th>/, "<th>If</th><th>Means</th>").replace(/<span class="set-key">Field:<\/span>/g, '<span class="set-key">If:</span>')) }));
  assert.match(t.stdout, /ERROR   bil-invoices\.view\.html: rule-table: table If · Means writes a rule as a table/);
});

test("v3.1 D2: own rule IDs per page: concept 2, mechanism 3, component 3, decision 1 D and no R", () => {
  const extra = "\n| ID | Name | Status | Retired | Replaced by |\n|---|---|---|---|---|\n| BIL-R05 | Extra | active | — | — |\n| BIL-R06 | More | active | — | — |\n";
  const rows = (ids) => ROWS.en.map((r) => r[3] === REF ? [...r.slice(0, 7), ids, r[8]] : r);
  const cards = (ids) => onPage(REF, (s) => s.replace("</article>", "</article>" + ids.map((id) => ruleCard(EN, id, "Rule " + id.slice(-2))).join("")));
  assert.doesNotMatch(run(mkV3({ rows: rows("BIL-R03, BIL-R05"), outlineExtra: extra, change: cards(["BIL-R05"]) })).stdout, /rule-cap/);
  assert.match(run(mkV3({ rows: rows("BIL-R03, BIL-R05, BIL-R06"), outlineExtra: extra, change: cards(["BIL-R05", "BIL-R06"]) })).stdout, /ERROR   bil-refunds\.view\.html: rule-cap: a concept page owns 3 R IDs \(limit 2\): split the page by meaning/);
  const dec = ROWS.en.map((r) => r[3] === INV ? [...r.slice(0, 5), "decision", r[6], "BIL-R04", r[8]] : r);
  const d = run(mkV3({ rows: dec, change: onPage(INV, (s) => s.replace("<p>An invoice.</p>", ruleCard(EN, "BIL-R04", "Invoice day"))) }));
  assert.match(d.stdout, /ERROR   bil-invoices\.view\.html: rule-cap: a decision page owns no rule ID \(BIL-R04\)/);
});

test("v3.1 D9: outline.md needs ## Questions; each question has a kind and a target that resolves", () => {
  assert.match(run(mkV3({ questions: [] })).stdout, /ERROR   set: questions: outline\.md has no ## Questions table/);
  const q = (rows) => ["## Questions", "", "| Question | Kind | Target |", "|---|---|---|", ...rows, ""];
  const r = run(mkV3({ questions: q(["| Where? | browse | `bil-hub.view.html` |", "| Who pays? | find | — |", "| Who owns it? | find | `gone.view.html#x` |",
    "| When? | find | `bil-refunds.view.html#nowhere` |", "| How? | find | the hub |", "| What? | learn | `bil-refunds.view.html#bil-r03` |"]) }));
  assert.match(r.stdout, /ERROR   set: outline\.md line \d+: questions: kind browse of "Where\?" \(use learn, find or change\)/);
  assert.match(r.stdout, /ERROR   set: outline\.md line \d+: question-target: "Who pays\?" has no target/);
  assert.match(r.stdout, /ERROR   set: outline\.md line \d+: question-target: target gone\.view\.html#x of "Who owns it\?": no such page in outline\.md/);
  assert.match(r.stdout, /ERROR   set: outline\.md line \d+: question-target: target bil-refunds\.view\.html#nowhere of "When\?": anchor not found/);
  assert.match(r.stdout, /ERROR   set: outline\.md line \d+: question-target: target the hub of "How\?" is not page\.view\.html#id or Not covered/);
  assert.doesNotMatch(r.stdout, /"What\?"/);
  // a target on a page listed but not written yet is not checked
  const later = mkV3({ questions: q(["| How is an invoice made? | learn | `bil-invoices.view.html#steps` |"]) });
  rmSync(join(later, INV));
  assert.doesNotMatch(fresh(later).stdout, /question-target/);
});

test("v3.1 D10: each term of ## Terms has a glossary entry; its first use on a page links to it", () => {
  const terms = "\n## Terms\n\n- refund, refunds -> refund\n- invoice -> invoice\n";
  const r = run(mkV3({ outlineExtra: terms }));
  assert.match(r.stdout, /ERROR   set: outline\.md line \d+: term-entry: invoice has no entry glossary\.view\.html#invoice/);
  assert.doesNotMatch(r.stdout, /term-entry: refund/);
  assert.match(r.stdout, /warning bil-refunds\.view\.html: term-link: first use of "Refund" has no link to glossary\.view\.html#refund/);
  assert.match(r.stdout, /warning review\.view\.html: term-link: first use of "refund" has no link to glossary\.view\.html#refund/);
  assert.doesNotMatch(r.stdout, /(glossary|bil-hub)\.view\.html: term-link/);
  const ok = run(mkV3({ outlineExtra: "\n## Terms\n\n- refund -> refund\n", change: (f, s) => f === REF ? s.replace("</span> Refund.", '</span> <a href="glossary.view.html#refund">Refund</a>.') : f === "review.view.html" ? s.replace("<p>BIL-R03: ", '<p><a href="glossary.view.html#refund">refund</a> BIL-R03: ') : s }));
  assert.doesNotMatch(ok.stdout, /term-link|term-entry/);
  const noGloss = mkV3({ outlineExtra: "\n## Terms\n\n- refund -> refund\n- bad line\n" });
  rmSync(join(noGloss, "glossary.view.html"));
  const g = fresh(noGloss);
  assert.match(g.stdout, /term-entry: refund: the glossary glossary\.view\.html is not written \(it belongs to the root slice\)/);
  assert.match(g.stdout, /term-entry: write a term as "- term, other form -> glossary-id"/);
});

test("v3.1 D4: with --repo, an owner ID in depends_on or in a cr:// link must exist", () => {
  const repo = mkdtempSync(join(tmpdir(), "html-docs-owners-"));
  writeFileSync(join(repo, "billing.md"), "---\nid: owner.billing\n---\n# Billing\n");
  const r = run(mkV3(), "--repo", repo);
  assert.match(r.stdout, /ERROR   index\.view\.html: unknown-owner: owner ID owner\.home \(depends_on or cr:\/\/ link\) has no document with "id: owner\.home"/);
  assert.doesNotMatch(r.stdout, /unknown-owner: owner ID owner\.billing/);
  writeFileSync(join(repo, "home.md"), "---\nid: owner.home\n---\n# Home\n");
  assert.doesNotMatch(run(mkV3(), "--repo", repo).stdout, /unknown-owner/);
});

test("v3.1 D5: Change this has known keys once each; If you change it on mechanism, component, decision", () => {
  const r = run(mkV3({ change: onPage(INV, (s) => s.replace(/<li data-key="if-change">.*?<\/li>/, '<li data-key="note">Note.</li><li data-key="lives-in"><span class="set-key">Lives in:</span> <code>src/a.ts#b</code></li>')) }));
  assert.match(r.stdout, /ERROR   bil-invoices\.view\.html: change-row: a row of "Change this" has no known key \(note\)/);
  assert.match(r.stdout, /ERROR   bil-invoices\.view\.html: change-row: "Lives in" occurs twice in "Change this"/);
  assert.match(r.stdout, /ERROR   bil-invoices\.view\.html: change-impact: mechanism page without "If you change it" in "Change this"/);
  assert.doesNotMatch(run(mkV3({ change: onPage(REF, (s) => s.replace(/<li data-key="if-change">.*?<\/li>/, "")) })).stdout, /change-impact/, "a concept may leave it out");
});

test("v3.1 D5: a mechanism or component names code in Change this when the set cites code", () => {
  const noCode = (s) => s.replace(/<li data-key="decides">.*?<\/li><li data-key="touches">.*?<\/li>/, "").replace(", <code>billy:src/billing/invoice.ts#makeInvoice</code>", "").replace(" and billy:src/billing/invoice.ts#makeInvoice", "");
  assert.match(run(mkV3({ change: onPage(INV, noCode) })).stdout, /ERROR   bil-invoices\.view\.html: change-code: "Change this" names no code address \(repo:path#symbol\) while the set cites code/);
  assert.doesNotMatch(run(mkV3({ change: onPage(INV, (s) => noCode(s).replace("<code>docs/billing.md#invoices</code>", "<code>docs/billing.md#invoices</code>, <code>src/billing/invoice.ts#makeInvoice</code>")) })).stdout, /change-code/, "a path without the repo is a code address");
  assert.doesNotMatch(run(mkV3({ change: (f, s) => f === INV ? noCode(s) : s.replace(/billy:src\/billing\/refund\.ts#canRefund/g, "docs/billing.md#refunds") })).stdout, /change-code/, "a set that cites no code");
});

test("v3.1 D5: Change this caps (If you change it 20 words, Ask your agent 35, Lives in 2 addresses) and the new grammar", () => {
  const r = run(mkV3({ change: onPage(INV, (s) => s.replace("The invoice page moves. Tests: npm test.", words(21)).replace("<code>docs/billing.md#invoices</code>,", "<code>docs/a.md#b</code>, <code>docs/c.md#d</code>, <code>docs/billing.md#invoices</code>,")) }));
  assert.match(r.stdout, /warning bil-invoices\.view\.html: change-long: "If you change it" has 21 words \(limit 20\)/);
  assert.match(r.stdout, /warning bil-invoices\.view\.html: change-lives: "Lives in" gives 4 addresses: keep 2, then write "\+2"/);
  const ask = (t) => run(mkV3({ change: onPage(REF, (s) => s.replace(/<code>In bil-refunds[^<]*<\/code>/, "<code>" + t + "</code>")) })).stdout;
  assert.match(ask("In bil-refunds.view.html#bil-r03, change " + words(40) + ". Check: npm test."), /change-long: "Ask your agent" has 4\d words \(limit 35\)/);
  assert.doesNotMatch(ask("In bil-refunds.view.html#bil-r03 and src/billing/refund.ts#canRefund, change the refund to a credit note. Check: npm test refunds."), /grammar/);
  assert.doesNotMatch(ask("In bil-refunds.view.html#bil-r03, change BIL-R03 from 14 days to 30 days. Check: npm test."), /grammar/);
  assert.match(ask("In bil-refunds.view.html#bil-r03, change BIL-R03 to 30 days. Check: npm test."), /request outside the grammar/);
  assert.match(ask("In bil-refunds.view.html#bil-r03, change BIL-R03 from 14 days to 30 days."), /request outside the grammar/);
});

test("v3.1 D6, D11: no page needs a legend (v3.17); Coverage lives on the review page only", () => {
  const r = run(mkV3({ change: (f, s) => f === "index.view.html" ? s.replace("</section>", "\n<!-- nav coverage -->\n<!-- /nav -->\n</section>") : s }));
  assert.doesNotMatch(r.stdout, /nav legend/);
  assert.match(r.stdout, /ERROR   index\.view\.html: coverage-place: nav coverage region on a home page: Coverage lives on the Project review page only/);
  const noCov = run(mkV3({ change: onPage("review.view.html", (s) => s.replace("\n<!-- nav coverage -->\n<!-- /nav -->\n", "")) }));
  assert.match(noCov.stdout, /ERROR   review\.view\.html: no <!-- nav coverage --> \.\.\. <!-- \/nav --> markers/);
  const hand = run(mkV3({ change: onPage(REF, (s) => s.replace("<p>Short.</p>", '<p>Short.</p><p class="set-legend">Blue: you.</p>')) }));
  assert.match(hand.stdout, /warning bil-refunds\.view\.html: legend-authored: a legend written by hand/);
});

test("v3.1 D11: --write-nav writes the muted line of unwritten areas, the Start path duration and the minutes of links", () => {
  const rows = ROWS.en.concat([["Payments", "PAY", "PAY 1", "pay-hub.view.html", "Payments", "hub", "What do payments do?", "—", "owner.billing"]]);
  const card = '<div class="set-links"><a class="set-link" href="bil-refunds.view.html"><strong>Refunds?</strong><span>9 min</span></a></div><p>Read <a href="bil-hub.view.html">Billing (hub, 7 min)</a> and <!-- nav duration -->\n<!-- /nav --> of tour.</p>';
  const dir = mkV3({ rows, change: onPage("index.view.html", (s) => s.replace('<li data-area="BIL">BIL</li>', '<li data-area="BIL">BIL</li><li data-area="PAY">PAY</li>').replace("<p>Billy.</p></section>", "<p>Billy.</p></section><section>" + h2("Go") + card + "</section>")) });
  const home = read(dir, "index.view.html");
  assert.match(home, /<p class="set-muted">Not written yet: PAY Payments<\/p>/);
  assert.match(home, /<span class="set-time">2 pages, about 2 min<\/span>/);
  assert.match(home, /<strong>Refunds\?<\/strong><span>1 min<\/span>/);
  assert.match(home, /Billing \(hub, 1 min\)/);
  assert.match(run(dir, "--write-nav").stdout, /nav written: no change/);
  assert.doesNotMatch(run(dir).stdout, /says \d+ min/);
});

test("v3.1 D4: closed words in a rule card or a Rule note are warnings unless Simplified:", () => {
  const note = (t) => '<p class="set-note" data-kind="rule"><b>Rule</b> ' + t + "</p>";
  const r = run(mkV3({ change: onPage(REF, (s) => s.replace("</span> Refund.", "</span> Only a refund.").replace("<p>Short.</p>", "<p>Short.</p>" + note("A refund never comes twice."))) }));
  assert.match(r.stdout, /warning bil-refunds\.view\.html: closed-word: "Only" in rule card BIL-R03: enumerate the cases, write the exception visibly in the card, or start with "Simplified:"/);
  assert.doesNotMatch(run(mkV3({ change: onPage(REF, (s) => s.replace("</span> Refund.", "</span> Only a refund, except a gift card.")) })).stdout, /closed-word/, "a visible exception is enough");
  assert.match(run(mkV3({ change: onPage(REF, (s) => s.replace("</span> Refund.", "</span> Only a refund.").replace("</article>", "<details><summary>More</summary><p>Except a gift card.</p></details></article>")) })).stdout, /closed-word: "Only" in rule card BIL-R03.*the exception sits in <details>: keep it visible in the card/);
  assert.match(r.stdout, /warning bil-refunds\.view\.html: closed-word: "never" in the Rule note "Rule A refund never comes twice\."/);
  assert.doesNotMatch(run(mkV3({ change: onPage(REF, (s) => s.replace("<p>Short.</p>", "<p>Short.</p>" + note("Simplified: a refund never comes twice."))) })).stdout, /closed-word/);
  assert.match(run(mkV3({ lang: "fr", change: onPage(REF, (s) => s.replace("<p>Court.</p>", "<p>Court.</p>" + note("Les deux remboursements partent."))) })).stdout, /closed-word: "Les deux".*"Simplifié :"/);
});

test("v3.1 D8: a fork on a page with rule IDs links one of them; D4: a mechanism has a Steer or Impact question", () => {
  const fork = (link) => '<div class="set-fork"><div class="set-from">A family asks.</div><div class="set-branches"><article><span class="set-if">If 14 days</span><p>Refund. ' + link + "</p></article></div></div>";
  const mk = (link) => run(mkV3({ change: onPage(REF, (s) => s.replace("<p>Short.</p></section>", "<p>Short.</p></section><section>" + h2("Paths") + "<p>Before.</p>" + fork(link) + "<p>After.</p></section>")) }));
  assert.match(mk("").stdout, /warning bil-refunds\.view\.html: fork-id: a fork links none of the rules of this page \(BIL-R03\)/);
  assert.doesNotMatch(mk('<a href="#bil-r03">BIL-R03</a>').stdout, /fork-id/);
  const s = run(mkV3({ change: onPage(INV, (x) => x.replace(' data-check="impact"', "")) }));
  assert.match(s.stdout, /warning bil-invoices\.view\.html: steer-missing: "Check yourself" has no Steer or Impact question/);
  assert.doesNotMatch(run(mkV3({ change: onPage(REF, (x) => x.replace(' data-check="impact"', "")) })).stdout, /steer-missing/, "a concept needs none");
});

test("v3.1 D2: a real table compares 3 items or more on 2 to 4 columns", () => {
  const two = run(mkV3({ change: onPage(INV, (s) => s.replace(/<tr><td><span class="set-key">Field:<\/span> family\.<\/td>.*?<\/tr>/, "")) }));
  assert.match(two.stdout, /warning bil-invoices\.view\.html: table-shape: table Field · Means has 2 rows and 2 columns: a table compares 3 items or more on 2 to 4 columns/);
  assert.doesNotMatch(run(mkV3()).stdout, /table-shape/);
});

test("v3.1 D3: the budget counts rule cards and visible details, not Change this, footers or hidden answers", () => {
  const base = JSON.parse(run(mkV3(), "--json").stdout).pages.find((p) => p.file === INV).content;
  const more = (fn) => JSON.parse(run(mkV3({ change: onPage(INV, fn) }), "--json").stdout).pages.find((p) => p.file === INV).content - base;
  assert.equal(more((s) => s.replace("<p>An invoice.</p>", "<p>An invoice.</p><details><summary>More</summary><p>" + words(10) + "</p></details>")), 11);
  assert.equal(more((s) => s.replace("<summary>One?</summary><p>a</p>", "<summary>One?</summary><p>" + words(10) + "</p>")), 0, "a hidden answer does not count");
  assert.equal(more((s) => s.replace("The invoice page moves.", words(10))), 0, "Change this does not count");
  assert.equal(more((s) => s.replace("owns this.", words(10))), 0, "the footer does not count");
  const card = JSON.parse(run(mkV3(), "--json").stdout).pages.find((p) => p.file === REF);
  assert.ok(card.content >= 15, "the rule card counts: " + card.content);
});

test("v3.2 r2 F3, F2: Find groups each page under its question, without addresses", () => {
  const dir = mkV3({ change: onPage(REF, (s) => s.replace("<p>Short.</p>", '<p>Short.</p><p data-role="system"><span class="set-who">Billy</span> <span class="set-state" data-state="ok">✓ refunded</span></p>')) });
  run(dir, "--write-nav");
  const find = read(dir, "find.view.html");
  assert.doesNotMatch(find, /<li data-cr-item[^>]*>.*<code>/, "no address repeated on a row");
  assert.match(find, /<li data-cr-item="[a-z]+ question"><a href="[^"]+">[^<]+<\/a> <span class="set-muted">· /);
  assert.doesNotMatch(find, /data-cr-item="[a-z]+ section"><a href="index\.view\.html#/, "the home sections are frame");
});

test("v3.1 D13: Find has no frame budget; set-* blocks count as visuals", () => {
  const kicker = '<p class="cr-kicker">' + words(20) + "</p>";
  const r = run(mkV3({ change: (f, s) => f === "find.view.html" || f === "bil-hub.view.html" ? s.replace('<header class="cr-header"><div>', '<header class="cr-header"><div>' + kicker) : s }));
  assert.match(r.stdout, /ERROR   bil-hub\.view\.html: frame has/);
  assert.doesNotMatch(r.stdout, /find\.view\.html: frame has/);
  const v = JSON.parse(run(mkV3({ change: onPage(REF, (s) => s.replace("<p>Short.</p></section>", '<p>Short.</p></section><section>' + h2("Two") + '<p>Before.</p><div class="set-facts"><article><strong>A</strong></article></div><p>Between.</p><div class="set-fork"><div class="set-from">F <a href="#bil-r03">BIL-R03</a></div></div><p>After.</p></section>')) }), "--json").stdout);
  assert.equal(v.pages.find((p) => p.file === REF).visuals, 2);
});

test("render-set: a missing playwright-core is skipped (exit 2) with every place tried and a PLAYWRIGHT_CORE example", () => {
  const lone = mkdtempSync(join(tmpdir(), "html-docs-render-"));
  cpSync(join(skill, "scripts", "render-set.mjs"), join(lone, "render-set.mjs"));
  const rt = join(lone, "runtime");
  mkdirSync(join(rt, "src"), { recursive: true });
  for (const f of ["context_room.mjs", "context_hub.mjs"]) writeFileSync(join(rt, "src", f), "");
  const env = { HOME: lone, PATH: "" };
  const r = spawnSync(process.execPath, [join(lone, "render-set.mjs"), templates, "--runtime", rt], { encoding: "utf8", env, cwd: lone });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /NOT RENDERED \(skipped, not passed\): playwright-core not found\. Tried:\n/);
  assert.match(r.stdout, new RegExp(join(lone, "node_modules", "playwright-core").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(r.stdout, /PLAYWRIGHT_CORE=\/path\/to\/node_modules\/playwright-core/);
  const bad = spawnSync(process.execPath, [join(lone, "render-set.mjs"), templates, "--runtime", rt], { encoding: "utf8", env: { ...env, PLAYWRIGHT_CORE: join(lone, "nope") }, cwd: lone });
  assert.equal(bad.status, 2);
  assert.match(bad.stdout, /PLAYWRIGHT_CORE=.*nope has no index\.mjs: give the playwright-core folder itself/);
});

test("v3.1 fix r1: change-code reads Lives in and Ask your agent only; --repo sees untracked owner docs; closed words per language", () => {
  const noCode = (s) => s.replace(/<li data-key="decides">.*?<\/li><li data-key="touches">.*?<\/li>/, "").replace(", <code>billy:src/billing/invoice.ts#makeInvoice</code>", "").replace(" and billy:src/billing/invoice.ts#makeInvoice", "");
  const inImpact = (s) => noCode(s).replace("The invoice page moves. Tests: npm test.", "The invoice page moves. Tests: <code>billy:src/billing/invoice.ts#makeInvoice</code>.");
  assert.match(run(mkV3({ change: onPage(INV, inImpact) })).stdout, /change-code/, "a code address in If you change it does not count");
  const repo = mkdtempSync(join(tmpdir(), "html-docs-owners-git-"));
  const g = (...a) => execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...a], { cwd: repo, encoding: "utf8" });
  g("init", "-q");
  writeFileSync(join(repo, "billing.md"), "---\nid: owner.billing\n---\n# Billing\n");
  g("add", "billing.md"); g("commit", "-q", "-m", "x");
  writeFileSync(join(repo, "home.md"), "---\nid: owner.home\n---\n# Home\n");
  assert.doesNotMatch(run(mkV3(), "--repo", repo).stdout, /unknown-owner/, "a new owner doc not committed yet counts");
  const note = (t) => '<p class="set-note" data-kind="rule"><b>Rule</b> ' + t + "</p>";
  assert.doesNotMatch(run(mkV3({ change: onPage(REF, (s) => s.replace("<p>Short.</p>", "<p>Short.</p>" + note("Tous refunds are sent."))) })).stdout, /closed-word/, "a French word on an English page");
});

// ---- v3.3: one test per new checker code or option
const mkRepoV33 = (testBody = "") => {
  const repo = mkdtempSync(join(tmpdir(), "html-docs-v33-repo-"));
  mkdirSync(join(repo, "src", "billing"), { recursive: true }); mkdirSync(join(repo, "test")); mkdirSync(join(repo, "docs"));
  writeFileSync(join(repo, "src", "billing", "refund.ts"), "// BIL-R03 BIL-R04\nexport function canRefund() {}\n");
  writeFileSync(join(repo, "src", "billing", "invoice.ts"), "export function makeInvoice() {}\n");
  writeFileSync(join(repo, "test", "refund.test.ts"), testBody);
  writeFileSync(join(repo, "docs", "billing.md"), "---\nid: owner.billing\n---\n# Billing\n\n## Invoices\n\nDay 1.\n");
  writeFileSync(join(repo, "docs", "home.md"), "---\nid: owner.home\n---\n# Home\n");
  return repo;
};
const LIVES_RE = /(<li data-key="lives-in"><span class="set-key">[^<]*<\/span> )[\s\S]*?(<\/li>)/;

test("v3.3: change-lives-id: a page with 2 rule IDs has one Lives in row per ID", () => {
  const rows = ROWS.en.map((r) => r[3] === REF ? r.map((c, i) => i === 7 ? "BIL-R03, BIL-R04" : c) : r);
  const two = (s) => s.replace("</article>", "</article>" + ruleCard(EN, "BIL-R04", "Invoice day"));
  const bad = fresh(mkV3({ rows, change: onPage(REF, two) }));
  assert.match(bad.stdout, /ERROR   bil-refunds\.view\.html: change-lives-id: the page owns 2 rules: write one "Lives in" row per rule ID \(missing: BIL-R03, BIL-R04\)/);
  const ok = fresh(mkV3({ rows, change: onPage(REF, (s) => two(s).replace(LIVES_RE, (m, a, b) => a + "BIL-R03 <code>billy:src/billing/refund.ts#canRefund</code>" + b + '<li data-key="lives-in"><span class="set-key">Lives in:</span> BIL-R04 <code>billy:src/billing/refund.ts#canRefund</code></li>')) }));
  assert.doesNotMatch(ok.stdout, /change-lives-id/);
});

test("v3.3: change-code on a concept whose rule card cites code", () => {
  const strip = (s) => s.replace(LIVES_RE, (m, a, b) => a + "the refund file" + b).replace(" and billy:src/billing/refund.ts#canRefund", "");
  assert.match(fresh(mkV3({ change: onPage(REF, strip) })).stdout, /ERROR   bil-refunds\.view\.html: change-code: "Change this" names no code address/);
  assert.doesNotMatch(fresh(mkV3()).stdout, /change-code/);
});

test("v3.7 D4c: change-question is gone: a page with IDs needs no change question", () => {
  const q = QUESTIONS.filter((l) => !l.startsWith("| How do I move"));
  assert.doesNotMatch(fresh(mkV3({ questions: q })).stdout, /change-question/);
});

test("v3.4: map-code: the home map holds meaning; outline.md ## Code fills <!-- nav code -->", () => {
  const map = (n1) => onPage("index.view.html", (s) => s.replace("<p>Billy.</p></section>", '<p>Billy.</p></section><div class="set-flow"><div class="set-node"><strong>Hooks</strong>' + n1 + '</div><div class="set-node"><strong>Site</strong> serves pages</div></div>\n<!-- nav code -->\n<!-- /nav -->\n'));
  assert.match(fresh(mkV3({ change: map(" <code>billy:src/billing/refund.ts</code>") })).stdout, /warning index\.view\.html: map-code: 1 node\(s\) of the home map hold a code path or a not-written line \(Hooks\)/);
  const dir = mkV3({ outlineExtra: "\n## Code\n\n- BIL: billy:src/billing/refund.ts\n", change: map(" catch events") });
  assert.doesNotMatch(fresh(dir).stdout, /map-code/);
  assert.match(read(dir, "index.view.html"), /<details class="set-code"><summary>Where the code is \(1\)<\/summary>\n<ul class="set-areas">\n<li><b>BIL<\/b> \w+ <code>billy:src\/billing\/refund\.ts<\/code><\/li>/, "v3.13: set.css breaks a code, not --write-nav");
});

test("v3.3: hub-first-visual: a hub opens with a structure map, not a flow", () => {
  const vis = (cls) => onPage("bil-hub.view.html", (s) => s.replace("<p>Bills.</p></section>", '<p>Bills.</p></section><div class="' + cls + '"><article class="set-node"><strong>Refunds</strong></article><article class="set-node"><strong>Invoices</strong></article></div>'));
  assert.match(fresh(mkV3({ change: vis("set-flow") })).stdout, /warning bil-hub\.view\.html: hub-first-visual: the first visual of a hub is a set-flow/);
  assert.doesNotMatch(fresh(mkV3({ change: vis("set-facts") })).stdout, /hub-first-visual/);
});

test("v3.3: link-twice: an item ID is linked once per page, Change this left out", () => {
  const twice = onPage(REF, (s) => s.replace("<p>Short.</p>", '<p>Short. See <a href="#bil-r03">BIL-R03</a> and <a href="#bil-r03">the window</a>.</p>'));
  assert.match(fresh(mkV3({ change: twice })).stdout, /warning bil-refunds\.view\.html: link-twice: #bil-r03 linked more than once/);
  const inChange = onPage(REF, (s) => s.replace("<p>Short.</p>", '<p>Short. See <a href="#bil-r03">BIL-R03</a>.</p>').replace(LIVES_RE, (m, a, b) => a + '<a href="#bil-r03">BIL-R03</a> <code>billy:src/billing/refund.ts#canRefund</code>' + b));
  assert.doesNotMatch(fresh(mkV3({ change: inChange })).stdout, /link-twice/);
  const plain = onPage(REF, (s) => s.replace("<p>Short.</p>", '<p>Short. <a href="bil-hub.view.html">Hub</a>, <a href="bil-hub.view.html">hub again</a>.</p>'));
  assert.doesNotMatch(fresh(mkV3({ change: plain })).stdout, /link-twice/, "a page link is not an item ID");
});

test("v3.3: fork-branches: a fork has 3 branches at most", () => {
  const fork = (n) => onPage(INV, (s) => s.replace("<p>An invoice.</p>", '<p>An invoice.</p><div class="set-fork"><p>Paid?</p><div class="set-branches">' + Array.from({ length: n }, (_, i) => "<div><strong>Case " + i + "</strong></div>").join("") + "</div></div>"));
  assert.match(fresh(mkV3({ change: fork(4) })).stdout, /warning bil-invoices\.view\.html: fork-branches: a fork with 4 branches \(limit 3\)/);
  assert.doesNotMatch(fresh(mkV3({ change: fork(3) })).stdout, /fork-branches/);
});

test("v3.3: answer-links: In short has 3 links at most", () => {
  const links = (n) => onPage(REF, (s) => s.replace("<p>Short.</p>", "<p>Short. " + ["bil-hub", "index", "glossary", "find"].slice(0, n).map((f) => '<a href="' + f + '.view.html">' + f + "</a>").join(", ") + ".</p>"));
  assert.match(fresh(mkV3({ change: links(4) })).stdout, /warning bil-refunds\.view\.html: answer-links: "In short" has 4 links \(limit 3\)/);
  assert.doesNotMatch(fresh(mkV3({ change: links(3) })).stdout, /answer-links/);
});

test("v3.3: closed-word leaves code out", () => {
  const cell = (then) => onPage(REF, (s) => s.replace(/<article class="set-rule">[\s\S]*?<\/article>/, ruleCard(EN, "BIL-R03", "Refund window", { then })));
  assert.doesNotMatch(fresh(mkV3({ change: cell("Refund by <code>refundOnly</code> with <code>only</code>.") })).stdout, /closed-word/);
  assert.match(fresh(mkV3({ change: cell("Refund only by card.") })).stdout, /closed-word: "only" in rule card BIL-R03/);
});

test("v3.3: term candidates: CamelCase words, code words and unlinked rule names on 2 pages or more", () => {
  const add = (f, s) => f === INV || f === "bil-hub.view.html" ? s.replace(/<p>(An invoice\.|Bills\.)<\/p>/, "<p>$1 The ReleaseGate keeps the refund window.</p>") : s;
  const r = run(mkV3({ change: add }));
  assert.match(r.stdout, /^warning set: term-candidates: \d+ word\(s\) on 2 pages or more, not in ## Terms: .*ReleaseGate \(2\)/m);
  const code = (f, s) => f === INV || f === "bil-hub.view.html" ? s.replace(/<p>(An invoice\.|Bills\.)<\/p>/, "<p>$1 Each <code>worktree</code> keeps a copy.</p>") : s;
  assert.doesNotMatch(run(mkV3({ change: code })).stdout, /term-candidates[^\n]*worktree/, "v3.7 D4e: a word in <code> is code, not a term");
  assert.match(r.stdout, /term-candidates: .*Refund window/);
  const j = JSON.parse(run(mkV3({ change: add }), "--json").stdout);
  assert.ok(j.termCandidates.includes("ReleaseGate"), JSON.stringify(j.termCandidates));
  assert.doesNotMatch(run(mkV3()).stdout, /term-candidates/, "a rule name inside a link or its own heading is not a candidate");
});

test("v3.3: --render: render-missing when render.json lacks a page or is absent", () => {
  const dir = mkV3(), imgs = mkdtempSync(join(tmpdir(), "html-docs-render-"));
  assert.match(run(dir, "--render", imgs).stdout, /warning set: render-missing: no render\.json in /);
  const names = readdirSync(dir).filter((f) => f.endsWith(".view.html")).map((f) => f.replace(".view.html", ""));
  writeFileSync(join(imgs, "render.json"), JSON.stringify(Object.fromEntries(names.filter((n) => n !== "glossary").map((n) => [n, { "1280": n + ".png" }]))));
  const r = run(dir, "--render", imgs);
  assert.equal(lines(r, /render-missing/).length, 1, r.stdout);
  assert.match(r.stdout, /warning glossary\.view\.html: render-missing: no image of this page in /);
});

test("v3.3: --uses <symbol> lists source and test files, pages left out, and says the read mode", () => {
  const repo = mkRepoV33("import { canRefund } from '../src/billing/refund';\n");
  writeFileSync(join(repo, "docs", "x.view.html"), "canRefund");
  const r = run(mkV3(), "--uses", "canRefund", "--repo", repo);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /^source  src\/billing\/refund\.ts$/m);
  assert.match(r.stdout, /^test    test\/refund\.test\.ts$/m);
  assert.doesNotMatch(r.stdout, /x\.view\.html/);
  assert.match(r.stdout, /note    read .* in file mode/);
  gitIn(repo, "init", "-q");
  assert.match(run(mkV3(), "--uses", "canRefund", "--repo", repo).stdout, /in git mode/);
  assert.match(run(mkV3(), "--uses", "nothingHere", "--repo", repo).stdout, /^no file contains nothingHere$/m);
});

test("v3.3: change-test and ask-id read Change this against the code (--repo)", () => {
  const cite = (s) => s.replace("The invoice page moves. Tests: npm test.", "The invoice page moves. Tests: test/refund.test.ts.")
    .replace(LIVES_RE, (m, a, b) => a + "<code>billy:src/billing/refund.ts</code><code>#canRefund</code>" + b);
  const bad = run(mkV3({ change: onPage(REF, cite) }), "--repo", mkRepoV33("test('x', () => {});\n"));
  assert.match(bad.stdout, /ERROR   bil-refunds\.view\.html: change-test: test test\/refund\.test\.ts contains none of the symbols of Lives in \(canRefund\)/, "two neighbouring code elements make one address");
  assert.doesNotMatch(run(mkV3({ change: onPage(REF, cite) }), "--repo", mkRepoV33("canRefund();\n")).stdout, /change-test/);
  const ask = onPage(REF, (s) => s.replace('change BIL-R03 "Refund window"', 'change BIL-R04 "Invoice day"'));
  assert.match(run(mkV3({ change: ask }), "--repo", mkRepoV33()).stdout, /ERROR   bil-refunds\.view\.html: ask-id: Ask changes BIL-R04, which has no heading on this page/);
  assert.doesNotMatch(run(mkV3(), "--repo", mkRepoV33()).stdout, /ask-id/);
});

test("v3.3: checked-sha: --commit, a commit of a git --repo, never the enclosing repository's HEAD", () => {
  assert.match(run(mkV3(), "--commit", "abc1234").stdout, /ERROR   bil-refunds\.view\.html: checked-sha: Checked names 74f21e4, the subject is at abc1234 \(--commit\)/);
  assert.doesNotMatch(run(mkV3(), "--commit", "74f21e4").stdout, /checked-sha/);
  const repo = mkRepoV33(); gitIn(repo, "init", "-q"); gitIn(repo, "add", "-A"); gitIn(repo, "commit", "-q", "-m", "x");
  assert.match(run(mkV3(), "--repo", repo).stdout, /checked-sha: 74f21e4 is not a commit of /);
  const head = gitIn(repo, "rev-parse", "--short=7", "HEAD").trim();
  assert.doesNotMatch(run(mkV3({ change: (f, s) => s.replace("74f21e4", head) }), "--repo", repo).stdout, /checked-sha/);
  // file mode: the subject is a folder of a bigger repository
  const parent = mkdtempSync(join(tmpdir(), "html-docs-parent-")), sub = join(parent, "subject");
  cpSync(mkRepoV33(), sub, { recursive: true }); gitIn(parent, "init", "-q"); gitIn(parent, "add", "-A"); gitIn(parent, "commit", "-q", "-m", "p");
  const ph = gitIn(parent, "rev-parse", "--short=7", "HEAD").trim();
  const r = run(mkV3({ change: (f, s) => s.replace("74f21e4", ph) }), "--repo", sub);
  assert.match(r.stdout, /checked-sha: [0-9a-f]{7} is the HEAD of the enclosing repository, not the subject's commit/);
  assert.match(r.stdout, /the subject has no \.git of its own: pass --commit <sha>/);
});

test("v3.3: --rules prints every code with its level and fix", () => {
  const r = run(mkV3(), "--rules");
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^link-twice\s+warning\s+a page links each item ID/m);
  assert.match(r.stdout, /^checked-sha\s+error\s+/m);
  assert.match(r.stdout, /Exit 1 = errors, 2 = usage or setup/);
});

test("v3.3: render-set exports codeCuts: a break between two word characters is a cut", async () => {
  const { codeCuts } = await import("file://" + join(skill, "scripts", "render-set.mjs"));
  assert.deepEqual(codeCuts("slipway:src/approve.ts", [8, 12]), [], "after : and after / are clean breaks");
  assert.deepEqual(codeCuts("slipway:src/approve.ts", [14]), ["ipway:src/ap|prove.ts"]);
  assert.deepEqual(codeCuts("src/review_screen.mjs", [11]), [], "v3.7 D6: after _ is a clean break");
  assert.equal(codeCuts("src/review_screen.mjs", [10]).length, 1, "before _ is a cut");
});

// ---- v3.4
const ansRows = (file, answers) => ROWS.en.map((r) => r[3] === file ? [...r.slice(0, 9), answers] : r);
const mechNA = (but) => KINDS.mechanism.split(" ").filter((k) => k !== but).map((k) => k + " n/a: x").join("; ");

test("v3.4: Answers column: unknown kind, missing kinds, a missing anchor and a paragraph answer", () => {
  assert.match(run(mkV3({ rows: ansRows(INV, "foo #x; " + mechNA()) })).stdout, /ERROR   bil-invoices\.view\.html: answer-kinds: unknown kind foo for a mechanism/);
  assert.match(run(mkV3({ rows: ansRows(INV, "trigger n/a: x") })).stdout, /warning bil-invoices\.view\.html: answer-kinds: the Answers column of outline\.md answers no steps, returns, excludes/);
  assert.match(run(mkV3({ rows: ansRows(INV, "trigger #nope; " + mechNA("trigger")) })).stdout, /ERROR   bil-invoices\.view\.html: answer-anchor: #nope \(trigger\) is not on this page/);
  const para = run(mkV3({ rows: ansRows(INV, "trigger #short; " + mechNA("trigger")), change: onPage(INV, (s) => s.replace("<p>Short.</p>", '<p id="short">Short.</p>')) }));
  assert.match(para.stdout, /warning bil-invoices\.view\.html: answer-form: #short \(trigger\) is a paragraph/);
  const list = run(mkV3({ rows: ansRows(INV, "trigger #short; " + mechNA("trigger")), change: onPage(INV, (s) => s.replace("<p>Short.</p>", '<ul id="short"><li>Short.</li></ul>')) }));
  assert.doesNotMatch(list.stdout, /answer-/);
  assert.match(run(mkV3({ rows: ansRows(INV, "trigger maybe") })).stdout, /answer-kinds: "trigger maybe": write kind #anchor or kind n\/a: reason/);
});

test("v3.4 P7: an answer anchored in the Answers column is not counted in the page budget", () => {
  const big = onPage(REF, (s) => s.replace("<p>Short.</p></section>", '<p>Short.</p></section><div id="ex"><p>' + words(300) + "</p></div>"));
  const content = (o) => JSON.parse(run(mkV3(o), "--json").stdout).pages.find((p) => p.file === REF).content;
  assert.ok(content({ change: big, rows: ansRows(REF, "example #ex; is-isnt n/a: x; seen-in n/a: x") }) < content({ change: big }) - 250, "the JSON content count leaves the anchored answer out");
  assert.doesNotMatch(run(mkV3({ change: big })).stdout, /main content/, "v3.10 D8: no prose budget warning");
});

test("v3.4: Change this: Decision point, Also touches, In plain words, the ask names the decision symbol", () => {
  const li = (k) => new RegExp('<li data-key="' + k + '">.*?</li>');
  assert.match(run(mkV3({ change: onPage(REF, (s) => s.replace(li("touches"), "")) })).stdout, /warning bil-refunds\.view\.html: change-touches: "Decision point" without "Also touches"/);
  assert.match(run(mkV3({ change: onPage(REF, (s) => s.replace(li("plain"), "")) })).stdout, /warning bil-refunds\.view\.html: change-plain: no "Example change" row before "Ask your agent"/);
  assert.match(run(mkV3({ change: onPage(REF, (s) => s.replace(/<code>In bil-refunds[^<]*<\/code>/, "<code>In bil-refunds.view.html#bil-r03, change the window. Check: npm test.</code>")) })).stdout, /warning bil-refunds\.view\.html: ask-decides: "Ask your agent" does not name canRefund/);
  assert.match(run(mkV3({ change: onPage(REF, (s) => s.replace(li("decides"), '<li data-key="decides"><span class="set-key">Decision point:</span> the refund code</li>')) })).stdout, /ERROR   bil-refunds\.view\.html: change-decides: "Decision point" gives no path#symbol/);
  assert.match(run(mkV3({ change: onPage(INV, (s) => s.replace(li("decides"), "")) })).stdout, /ERROR   bil-invoices\.view\.html: change-decides: "Change this" has no "Decision point" row/);
  const many = Array.from({ length: 6 }, (_, i) => "<code>billy:src/f" + i + ".ts</code>").join(", ");
  assert.match(run(mkV3({ change: onPage(REF, (s) => s.replace(/(<li data-key="touches"><span class="set-key">[^<]*<\/span>) none/, "$1 " + many)) })).stdout, /change-touches: "Also touches" gives 6 files \(limit 5\)/);
});

test("v3.4: --repo checks the Decision point symbol, the Also touches files and a heading clash of an ID", () => {
  const repo = mkdtempSync(join(tmpdir(), "html-docs-repo-"));
  mkdirSync(join(repo, "src", "billing"), { recursive: true });
  writeFileSync(join(repo, "src", "billing", "refund.ts"), "// BIL-R03\nexport function canRefund() {}\n");
  writeFileSync(join(repo, "src", "billing", "invoice.ts"), "// BIL-R04\nexport function makeInvoice() {}\n");
  const touch = onPage(REF, (s) => s.replace(/(<li data-key="touches"><span class="set-key">[^<]*<\/span>) none/, "$1 <code>billy:src/billing/invoice.ts</code>"));
  assert.match(run(mkV3({ change: touch }), "--repo", repo).stdout, /warning bil-refunds\.view\.html: touches-uses: src\/billing\/invoice\.ts \(Also touches\) does not contain canRefund/);
  writeFileSync(join(repo, "src", "billing", "invoice.ts"), "// BIL-R04\nimport { canRefund } from './refund';\nexport function makeInvoice() {}\n");
  assert.doesNotMatch(run(mkV3({ change: touch }), "--repo", repo).stdout, /touches-uses/);
  writeFileSync(join(repo, "src", "billing", "refund.ts"), "// BIL-R03\nexport function refundable() {}\n");
  assert.match(run(mkV3(), "--repo", repo).stdout, /ERROR   bil-refunds\.view\.html: change-decides: canRefund is not in src\/billing\/refund\.ts/);
  writeFileSync(join(repo, "src", "billing", "refund.ts"), "// BIL-R03\nexport function canRefund() {}\n");
  mkdirSync(join(repo, "docs"));
  writeFileSync(join(repo, "docs", "fees.md"), "# Fees\n\n## BIL-R03 Late fee\n\nA fee.\n");
  assert.match(run(mkV3(), "--repo", repo).stdout, /warning set: repo-ids: BIL-R03 heads "Late fee" in .*, not "Refund window": pick another ID/);
});

test("v3.4: id-undefined: an ID cited on a page or in outline.md has a heading or a page row", () => {
  assert.match(run(mkV3({ change: onPage(REF, (s) => s.replace("<p>Short.</p>", "<p>Short. See BIL-R09.</p>")) })).stdout, /ERROR   set: id-undefined: BIL-R09 is cited \(bil-refunds\.view\.html\)/);
  assert.match(run(mkV3({ outlineExtra: "\nBIL-R08 comes later.\n" })).stdout, /id-undefined: BIL-R08 is cited \(outline\.md/);
  assert.doesNotMatch(run(mkV3({ change: onPage(INV, (s) => s.replace("<p>Short.</p>", "<p>Short. See BIL-R03.</p>")) })).stdout, /id-undefined/, "an ID with its heading is defined");
  const later = ROWS.en.concat([["Billing", "BIL", "—", "bil-fees.view.html", "Fees", "concept", "When is a fee due?", "BIL-R09", "owner.billing"]]);
  assert.doesNotMatch(run(mkV3({ rows: later, change: onPage(REF, (s) => s.replace("<p>Short.</p>", "<p>Short. See BIL-R09.</p>")) })).stdout, /id-undefined/, "an ID on the row of a page not written yet");
});

test("v3.4: --render: render-overflow is an error for each page that scrolls sideways", () => {
  const dir = mkV3(), imgs = mkdtempSync(join(tmpdir(), "html-docs-render-"));
  const names = readdirSync(dir).filter((f) => f.endsWith(".view.html")).map((f) => f.replace(".view.html", ""));
  writeFileSync(join(imgs, "render.json"), JSON.stringify(Object.fromEntries(names.map((n) => [n, { "480": { overflowX: n === "glossary", wide: n === "glossary" ? ["code.long"] : [] } }]))));
  const r = run(dir, "--render", imgs);
  assert.equal(lines(r, /render-overflow/).length, 1, r.stdout);
  assert.match(r.stdout, /ERROR   glossary\.view\.html: render-overflow: the page scrolls sideways at 480 \(wide: code\.long\)/);
});

test("v3.6 D5: set.css wraps long code under 760 px; the path keeps numbers and the current name there, without :has()", () => {
  const a = readFileSync(join(templates, "set.css"), "utf8"), b = readFileSync(join(templates, "small", "set.css"), "utf8");
  assert.equal(a, b, "both set.css copies are the same");
  assert.doesNotMatch(a, /overflow-wrap:\s*anywhere/, "v3.8 E3: a soft break only, never anywhere");
  assert.match(a, /\.cr-page code\s*\{[^}]*overflow-wrap:\s*break-word/);
  assert.match(a, /\.set-path li>a>span\s*\{[^}]*display:\s*none/);
  assert.match(a, /\.set-path li\s*\{[^}]*flex:\s*0 1 auto/);
  assert.doesNotMatch(a, /\.set-path[^{]*:has\(/);
  assert.doesNotMatch(a, /\.set-path li span\s*\{[^}]*text-overflow:\s*ellipsis/);
});

test("v3.6 D5: --write-nav gives every step of a path its short name, not only the current one and its neighbours", () => {
  const tour = readFileSync(join(templates, "tour.view.html"), "utf8");
  assert.match(tour, /<a href="review\.view\.html" title="Project review"><b>4<\/b><span>Project review<\/span><\/a>/);
});


test("v3.6 D1: selftest: selftest.md is missing, short, has no Score line or fixes an anchor that does not exist (errors)", () => {
  assert.doesNotMatch(run(mkV3()).stdout, /(ERROR|warning) +set: selftest/);
  const r0 = run(mkV3({ selftest: null }));
  assert.equal(r0.status, 1, r0.stdout);
  assert.match(r0.stdout, /ERROR   set: selftest: no selftest\.md: run the question test of references\/question-test\.md/);
  const short = SELFTEST.split("\n").filter((l) => !/^\| 10 \|/.test(l)).join("\n");
  assert.match(run(mkV3({ selftest: short })).stdout, /ERROR   set: selftest: selftest\.md has 9 new question row\(s\) \(10 at least\)/);
  assert.match(run(mkV3({ selftest: SELFTEST.replace("Score: 10/10 (independent)", "All good.") })).stdout, /ERROR   set: selftest: selftest\.md has no line "Score: x\/10 \(independent\)"/);
  const badFix = SELFTEST.replace("| 3 | Q3? | 3/3 | bil-refunds.view.html#bil-r03 | right | — |", "| 3 | Q3? | 2/3 | bil-refunds.view.html#bil-r03 | partial | bil-refunds.view.html#no-such |").replace("10/10", "9.5/10");
  assert.match(run(mkV3({ selftest: badFix })).stdout, /ERROR   set: selftest: selftest\.md fixes bil-refunds\.view\.html#no-such, which does not exist/);
  const goodFix = badFix.replace("#no-such", "#bil-r03");
  assert.doesNotMatch(run(mkV3({ selftest: goodFix })).stdout, /(ERROR|warning) +set: selftest/);
});

// n rows partial (2/3 keys), the Score their sum
const partials = (n) => SELFTEST.split("\n").map((l) => { const m = l.match(/^\| (\d+) \|/); return m && +m[1] <= n ? l.replace("| 3/3 |", "| 2/3 |").replace("| right |", "| partial |") : l; }).join("\n").replace("10/10", (10 - n / 2) + "/10");

test("v3.7 D2/D4ab: selftest: the Score is the sum of the verdicts, right needs every key, each answer anchor exists", () => {
  const out = (s) => run(mkV3({ selftest: s })).stdout;
  assert.doesNotMatch(out(partials(2)), /(ERROR|warning) +set: selftest/);
  assert.match(out(SELFTEST.replace("10/10", "9.5/10")), /ERROR   set: selftest: Score 9\.5\/10 is not the sum of the verdicts \(10\/10\)/);
  assert.match(out(SELFTEST.replace("| 4 | Q4? | 3/3 |", "| 4 | Q4? | 2/3 |")), /ERROR   set: selftest: question 4 is right with 2\/3 keys: right needs every key point/);
  assert.match(out(SELFTEST.replace("| 5 | Q5? | 3/3 | bil-refunds.view.html#bil-r03 | right |", "| 5 | Q5? | 0/3 | not found | right (Not covered) |")), /ERROR   set: selftest: verdict "right \(Not covered\)" of question 5 is not right, partial, wrong or not covered/);
  assert.doesNotMatch(out(SELFTEST.replace("| 5 | Q5? | 3/3 | bil-refunds.view.html#bil-r03 | right |", "| 5 | Q5? | 0/3 | — | not covered |").replace("10/10", "9/10")), /(ERROR|warning) +set: selftest/);
  assert.match(out(SELFTEST.replace("| 6 | Q6? | 3/3 | bil-refunds.view.html#bil-r03 |", "| 6 | Q6? | 3/3 | bil-refunds.view.html#gone |")), /ERROR   set: selftest: selftest\.md answers at bil-refunds\.view\.html#gone, which does not exist/);
});

test("v3.13: --write-nav writes only between its markers: no <wbr>, no set-nobr in the body", () => {
  const dir = mkV3({ change: onPage(REF, (s) => s.replace("</main>", "<p>Run <code>billy:src/billing/refund_window.ts</code> once.</p><pre><code>billy:src/billing/refund_window.ts</code></pre></main>")) });
  run(dir, "--write-nav");
  const s = readFileSync(join(dir, REF), "utf8");
  assert.match(s, /<p>Run <code>billy:src\/billing\/refund_window\.ts<\/code> once\.<\/p>/);
  assert.doesNotMatch(s.replace(/<!-- nav [\s\S]*?<!-- \/nav -->/g, ""), /<wbr>/);
  assert.match(s, /<pre><code>billy:src\/billing\/refund_window\.ts<\/code><\/pre>/);
  run(dir, "--write-nav");
  assert.equal(readFileSync(join(dir, REF), "utf8"), s, "a second --write-nav changes nothing");
});

test("v3.6 D1 / v3.15: selftest-score: not independent is a warning; the indicative score is round 1, a note, never an error", () => {
  const notInd = run(mkV3({ selftest: SELFTEST.replace("(independent)", "(not independent: no agent free)") }));
  assert.equal(notInd.status, 0, notInd.stdout);
  assert.match(notInd.stdout, /warning set: selftest-score: the question test was not independent \(not independent: no agent free\)/);
  const low = run(mkV3({ selftest: partials(3) }));
  assert.match(low.stdout, /note    selftest: indicative score 8\.5\/10 \(round 1; it ranks sets, it does not predict the blind score\)/);
  assert.doesNotMatch(low.stdout, /(ERROR|warning) +set: selftest/);
  assert.doesNotMatch(run(mkV3({ selftest: partials(2) })).stdout, /(ERROR|warning) +set: selftest/);
});

test("v3.6 D7: tour-missing: a set with a mechanism page and no tour page is an error", () => {
  const r = run(mkV3({ rows: ROWS.en.filter((x) => x[5] !== "tour") }));
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /ERROR   set: tour-missing: the set has a mechanism page and no tour page/);
  assert.doesNotMatch(run(mkV3({ rows: ROWS.en.filter((x) => x[5] !== "tour" && x[5] !== "mechanism") })).stdout, /tour-missing/);
});

test("v3.6 D10: home-code: a code path in the home page's own text is a warning; Change this and generated regions are not", () => {
  const home = (s) => s.replace("<p>Billy.</p>", "<p>Billy. It starts in <code>billy:src/billing/refund.ts</code>.</p>");
  const r = run(mkV3({ change: onPage("index.view.html", home) }));
  assert.match(r.stdout, /warning index\.view\.html: home-code: the home page holds 1 code path\(s\) in its own text \(src\/billing\/refund\.ts\)/);
  assert.doesNotMatch(run(mkV3({ change: onPage(REF, home) })).stdout, /home-code/, "only the home page");
});

test("v3.6 D6: details-open: a <details open> is an error, on every page type", () => {
  assert.doesNotMatch(run(mkV3()).stdout, /details-open/);
  const r = run(mkV3({ change: onPage(INV, (s) => s.replace("<details><summary>One?", "<details open><summary>One?")) }));
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /ERROR   bil-invoices\.view\.html: details-open: a <details> is open by default/);
});

test("v3.6 D5/D6: --render: render-path above 2 rows at 480 and render-overflow at 1280 are errors", () => {
  const dir = mkV3(), imgs = mkdtempSync(join(tmpdir(), "html-docs-render-"));
  const names = readdirSync(dir).filter((f) => f.endsWith(".view.html")).map((f) => f.replace(".view.html", ""));
  const ok = { overflowX: false, wide: [], clipped: [], pathRows: 1 };
  writeFileSync(join(imgs, "render.json"), JSON.stringify(Object.fromEntries(names.map((n) => [n, { "1280": n === "glossary" ? { ...ok, overflowX: true, wide: [".set-table:x"] } : ok, "480": n === "index" ? { ...ok, pathRows: 3 } : n === "glossary" ? ok : { ...ok, pathRows: 2 } }]))));
  const r = run(dir, "--render", imgs);
  assert.equal(lines(r, /render-path/).length, 1, r.stdout);
  assert.match(r.stdout, /ERROR   index\.view\.html: render-path: the path bar takes 3 rows at 480 \(2 at most\)/);
  assert.match(r.stdout, /ERROR   glossary\.view\.html: render-overflow: the page scrolls sideways at 1280 \(wide: \.set-table:x\)/);
});

test("v3.6 D8: the budget counts prose; bullet lists, tables and code are left out", () => {
  const words = (n) => Array.from({ length: n }, (_, i) => "word" + i).join(" ");
  const asList = run(mkV3({ change: onPage(REF, (s) => s.replace("<p>Short.</p></section>", "<p>Short.</p></section><section><h2 id=\"cases\">Cases</h2><ul>" + Array.from({ length: 30 }, () => "<li>" + words(12) + "</li>").join("") + "</ul><pre><code>" + words(80) + "</code></pre></section>")) }));
  assert.doesNotMatch(asList.stdout, /main content \d+ words/, asList.stdout);
  const asProse = run(mkV3({ change: onPage(REF, (s) => s.replace("<p>Short.</p></section>", "<p>Short.</p></section><section><h2 id=\"cases\">Cases</h2><p>" + words(360) + "</p></section>")) }));
  assert.doesNotMatch(asProse.stdout, /main content \d+ words/, "v3.10 D8: one counter, visible words");
});

test("v3.6 D9: --rules also prints the labels in both languages, the colours and what the reader renders", () => {
  const r = run("--rules");
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^Labels \(--write-nav writes them/m);
  assert.match(r.stdout, /In short · Check yourself · Remember · Change this · Sources of truth · Checked \| En bref · Testez-vous/);
  assert.match(r.stdout, /^Colours \(set\.css\)/m);
  assert.match(r.stdout, /^What the reader renders/m);
  assert.match(r.stdout, /pathRows \(rows of the path bar; 2 at most at 480\)/);
  assert.doesNotMatch(r.stdout, /^change-question/m);
  for (const c of ["selftest", "selftest-score", "tour-missing", "home-code", "details-open", "render-path", "rule-why", "render-word", "summary-words"]) assert.match(r.stdout, new RegExp("^" + c + "\\s+(error|warning)\\s", "m"), c);
});

test("v3.6 D5/D9: render-set exports pathRowsOf and findChromium (newest revision, headless shell first)", async () => {
  const { pathRowsOf, findChromium } = await import("file://" + join(skill, "scripts", "render-set.mjs"));
  assert.equal(pathRowsOf([]), 0);
  assert.equal(pathRowsOf([100, 101.5, 100, 99]), 1);
  assert.equal(pathRowsOf([100, 150, 101, 200]), 3);
  const root = mkdtempSync(join(tmpdir(), "html-docs-pw-"));
  const exe = (d, ...p) => { mkdirSync(join(root, d, ...p.slice(0, -1)), { recursive: true }); writeFileSync(join(root, d, ...p), ""); return join(root, d, ...p); };
  exe("chromium_headless_shell-1200", "chrome-mac", "headless_shell");
  const want = exe("chromium_headless_shell-1259", "chrome-headless-shell-mac-arm64", "chrome-headless-shell");
  exe("chromium-1259", "chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium");
  mkdirSync(join(root, "chromium-1300"));
  assert.equal(findChromium([join(root, "missing"), root]), want);
  assert.equal(findChromium([join(root, "missing")]), null);
});

test("v3.5: change-today: a Decision point with only its path#symbol is a warning", () => {
  assert.doesNotMatch(run(mkV3()).stdout, /change-today/);
  const r = run(mkV3({ change: onPage(REF, (s) => s.replace(", today it checks the window", "")) }));
  assert.match(r.stdout, /warning bil-refunds\.view\.html: change-today: "Decision point" gives .*only: say what it checks there today/);
});

test("v3.5: repo-prefix: a code address names another repo than --repo (error); the package.json name is accepted", () => {
  const repo = mkdtempSync(join(tmpdir(), "html-docs-repo-"));
  mkdirSync(join(repo, "src", "billing"), { recursive: true });
  writeFileSync(join(repo, "src", "billing", "refund.ts"), "// BIL-R03\nexport function canRefund() {}\n");
  writeFileSync(join(repo, "src", "billing", "invoice.ts"), "// BIL-R04\nexport function makeInvoice() {}\n");
  const bad = run(mkV3(), "--repo", repo);
  assert.match(bad.stdout, /ERROR   bil-refunds\.view\.html: repo-prefix: .*names the repo "billy", but --repo is html-docs-repo-\w+: write html-docs-repo-\w+:src\/billing\/refund\.ts/);
  writeFileSync(join(repo, "package.json"), '{"name":"@acme/billy"}');
  assert.doesNotMatch(run(mkV3(), "--repo", repo).stdout, /repo-prefix/);
});

test("v3.5: orphan-page: a page on no path that neither home nor its hub links to is an error", () => {
  assert.doesNotMatch(run(mkV3()).stdout, /orphan-page/);
  const dir = mkV3();
  for (const f of ["index.view.html", "bil-hub.view.html"]) editFile(dir, f, (s) => s.replace(/<a [^>]*href="bil-invoices\.view\.html[^"]*"[^>]*>[\s\S]*?<\/a>/g, "x"));
  assert.match(run(dir).stdout, /ERROR   bil-invoices\.view\.html: orphan-page: the page is on no path/);
});

test("v3.5: --render: render-cut is an error when a block clips its text", () => {
  const dir = mkV3(), imgs = mkdtempSync(join(tmpdir(), "html-docs-render-"));
  const names = readdirSync(dir).filter((f) => f.endsWith(".view.html")).map((f) => f.replace(".view.html", ""));
  writeFileSync(join(imgs, "render.json"), JSON.stringify(Object.fromEntries(names.map((n) => [n, { "480": { overflowX: false, wide: [], clipped: n === "glossary" ? [".set-path li span"] : [] } }]))));
  const r = run(dir, "--render", imgs);
  assert.equal(lines(r, /render-cut/).length, 1, r.stdout);
  assert.match(r.stdout, /ERROR   glossary\.view\.html: render-cut: text is cut inside a block at 480 \(\.set-path li span\)/);
});

test("v3.5: render-set: a playwright-core without its Chromium gives the install command (exit 2)", () => {
  const lone = mkdtempSync(join(tmpdir(), "html-docs-render-"));
  cpSync(join(skill, "scripts", "render-set.mjs"), join(lone, "render-set.mjs"));
  const rt = join(lone, "runtime");
  mkdirSync(join(rt, "src"), { recursive: true });
  for (const f of ["context_room.mjs", "context_hub.mjs"]) writeFileSync(join(rt, "src", f), "");
  const pw = join(lone, "pw");
  mkdirSync(pw);
  writeFileSync(join(pw, "package.json"), '{"name":"playwright-core","version":"9.9.9"}');
  writeFileSync(join(pw, "index.mjs"), 'export const chromium = { launch: async () => { throw new Error("browserType.launch: Executable doesn\'t exist at /x/chrome"); } };');
  const r = spawnSync(process.execPath, [join(lone, "render-set.mjs"), templates, "--runtime", rt], { encoding: "utf8", env: { HOME: lone, PATH: "", PLAYWRIGHT_CORE: pw }, cwd: lone });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /playwright-core 9\.9\.9 at .* has no Chromium of its revision/);
  assert.match(r.stdout, /Run this, then render again:\n  node .*cli\.js install chromium-headless-shell/);
});

test("v3.10 D8: the word counter sentence of check-set is the one of writing.md, and small-set.md does not repeat it", () => {
  const rule = (run("--rules").stdout.match(/Two counts, [^\n]*?never cut a fact or an edge case\./) || [])[0];
  assert.ok(rule, "check-set --rules gives the counter sentence");
  assert.ok(readFileSync(join(skill, "references", "writing.md"), "utf8").includes(rule), "writing.md");
  assert.ok(!readFileSync(join(skill, "references", "small-set.md"), "utf8").includes("Two counts,"), "small-set.md says it once, by reference");
});

test("v3.5/v3.6 D3: old names still read: left-out as excludes, breaks-kept as on-failure, In plain words as Example change", () => {
  const ans = "trigger #short; " + mechNA("trigger").replace("excludes n/a: x", "left-out n/a: x").replace("on-failure n/a: x", "breaks-kept n/a: x");
  assert.ok(ans.includes("breaks-kept n/a"));
  const r = run(mkV3({ rows: ansRows(INV, ans), change: onPage(INV, (s) => s.replace("<p>Short.</p>", '<ul id="short"><li>Short.</li></ul>')) }));
  assert.doesNotMatch(r.stdout, /answer-kinds/);
  const old = run(mkV3({ change: onPage(REF, (s) => s.replace('<li data-key="plain"><span class="set-key">Example change:', '<li><span class="set-key">In plain words:')) }));
  assert.doesNotMatch(old.stdout, /change-plain/);
});

test("v3.6 D4 / v3.9: edge-cases (old name refused) and returns take one item per gesture: a second item is read, and its anchor must exist", () => {
  const ans = "refused #short; refused #second-gesture; " + mechNA("refused");
  const r = run(mkV3({ rows: ansRows(INV, ans), change: onPage(INV, (s) => s.replace("<p>Short.</p>", '<ul id="short"><li>Short.</li></ul>')) }));
  assert.doesNotMatch(r.stdout, /answer-kinds/, r.stdout);
  assert.match(r.stdout, /second-gesture/, r.stdout);
  const ok = run(mkV3({ rows: ansRows(INV, "refused #short; refused #short2; " + mechNA("refused")), change: onPage(INV, (s) => s.replace("<p>Short.</p>", '<ul id="short"><li>Short.</li></ul><ul id="short2"><li>Other.</li></ul>')) }));
  assert.doesNotMatch(ok.stdout, /answer-kinds|answer-anchor|edge-fold|mechanism-slots/, ok.stdout);
});

test("v3.8 E1: a page whose outline row has no owner may carry depends_on: []; a missing owner list is still an error", () => {
  const rows = ROWS.en.map((r) => r[3] === "glossary.view.html" ? [...r.slice(0, 8), "—"] : r);
  const ok = run(mkV3({ rows, change: onPage("glossary.view.html", (s) => s.replace("  depends_on:\n    - owner.home\n", "  depends_on: []\n").replace('<a href="cr://owner.home">Owner</a>', "The code")) }));
  assert.doesNotMatch(ok.stdout, /depends_on/, ok.stdout);
  const bad = run(mkV3({ change: onPage(INV, (s) => s.replace("  depends_on:\n    - owner.billing\n", "")) }));
  assert.match(bad.stdout, /ERROR   bil-invoices\.view\.html: depends_on missing in the metadata: list its owner document IDs/, bad.stdout);
});

test("v3.8 E2: --render: render-stale is an error when a page is newer than render.json", () => {
  const dir = mkV3(), imgs = mkdtempSync(join(tmpdir(), "html-docs-render-"));
  const names = readdirSync(dir).filter((f) => f.endsWith(".view.html")).map((f) => f.replace(".view.html", ""));
  const ok = { overflowX: false, wide: [], clipped: [], pathRows: 1 };
  writeFileSync(join(imgs, "render.json"), JSON.stringify(Object.fromEntries(names.map((n) => [n, { "1280": ok, "480": ok }]))));
  const old = new Date(Date.now() - 60000), fresh = new Date(Date.now() + 5000);
  utimesSync(join(imgs, "render.json"), old, old);
  const r = run(dir, "--render", imgs);
  assert.match(r.stdout, /render-stale: a page is newer than render\.json/, r.stdout);
  assert.equal(r.status, 1);
  utimesSync(join(imgs, "render.json"), fresh, fresh);
  assert.doesNotMatch(run(dir, "--render", imgs).stdout, /render-stale/);
});

test("v3.8 E2: a path without extension under bin/ is a code address; render-path also needs a readable current step", () => {
  const home = (code) => run(mkV3({ change: onPage("index.view.html", (s) => s.replace("<p>Billy.</p>", "<p>Run <code>" + code + "</code>.</p>")) }));
  assert.match(home("bin/billy").stdout, /home-code: the home page holds 1 code path\(s\) in its own text \(bin\/billy\)/);
  assert.doesNotMatch(home("docs/billy").stdout, /home-code/);
  const dir = mkV3(), imgs = mkdtempSync(join(tmpdir(), "html-docs-render-"));
  const names = readdirSync(dir).filter((f) => f.endsWith(".view.html")).map((f) => f.replace(".view.html", ""));
  const ok = { overflowX: false, wide: [], clipped: [], pathRows: 1 };
  writeFileSync(join(imgs, "render.json"), JSON.stringify(Object.fromEntries(names.map((n) => [n, { "1280": ok, "480": n === "index" ? { ...ok, pathLabel: false } : { ...ok, pathLabel: true } }]))));
  const r = run(dir, "--render", imgs);
  assert.match(r.stdout, /ERROR   index\.view\.html: render-path: the path bar shows no readable name for the current step at 480/, r.stdout);
  assert.equal(lines(r, /render-path/).length, 1, r.stdout);
});

test("v3.8 E3 / v3.13: --write-nav puts no <wbr> in a code; render-set counts a break inside an ID as a cut", async () => {
  const dir = mkV3({ change: onPage(INV, (s) => s.replace("<code>docs/billing.md#invoices</code>", "<code>billy:src/billing/CHG-R05-handler/invoice_rules.ts</code>")) });
  const html = read(dir, INV);
  assert.doesNotMatch(html, /CHG-<wbr>R05/, "no break inside the ID");
  assert.match(html, /<code>billy:src\/billing\/CHG-R05-handler\/invoice_rules\.ts<\/code>/, "v3.13: set.css breaks a long code");
  const { codeCuts } = await import("file://" + join(skill, "scripts", "render-set.mjs"));
  assert.equal(codeCuts("see CHG-R05 now", [8]).length, 1, "CHG-|R05 is a cut");
  assert.deepEqual(codeCuts("see CHG-R05 now", [4]), [], "a break before the ID is clean");
  assert.deepEqual(codeCuts("a-b-c-d-e", [2]), [], "a break after a hyphen elsewhere is clean");
});

test("v3.8 E3: a table without class cr-table is a warning; set.css has no overflow-wrap:anywhere and both copies are equal", () => {
  const r = run(mkV3({ change: onPage(REF, (s) => s.replace("<p>Short.</p></section>", "<p>Short.</p><table><tr><td>a</td></tr></table></section>")) }));
  assert.match(r.stdout, /warning bil-refunds\.view\.html: table-class: /, r.stdout);
  assert.doesNotMatch(run(mkV3()).stdout, /table-class/);
  const css = readFileSync(join(templates, "set.css"), "utf8");
  assert.doesNotMatch(css, /overflow-wrap:\s*anywhere/);
  assert.equal(css, readFileSync(join(templates, "small", "set.css"), "utf8"));
  assert.ok(Buffer.byteLength(css) <= 24576, "set.css stays inside its limit");
});

test("v3.8 E4: a thousands group with a plain space is a warning; a non-breaking space and a code span are not", () => {
  const withNum = (n) => run(mkV3({ change: onPage(REF, (s) => s.replace("<p>Short.</p>", "<p>Short: " + n + " families.</p>")) }));
  assert.match(withNum("3 600").stdout, /warning bil-refunds\.view\.html: number-space: 3 600 has a plain space/);
  assert.doesNotMatch(withNum("3&nbsp;600").stdout, /number-space/);
  assert.doesNotMatch(withNum("3\u202f600").stdout, /number-space/);
  assert.doesNotMatch(withNum("36 00").stdout, /number-space/);
  assert.doesNotMatch(run(mkV3({ change: onPage(REF, (s) => s.replace("<p>Short.</p>", "<p>Short: <code>3 600</code>.</p>")) })).stdout, /number-space/);
});

test("v3.8 E5: a closed block says what it holds: a title-only summary is a warning; Change this needs no count (v3.17), a count it gives is true", () => {
  const more = (t) => run(mkV3({ change: onPage(REF, (s) => s.replace("<p>Short.</p></section>", "<p>Short.</p><details><summary>" + t + "</summary><p>x</p></details></section>")) }));
  assert.match(more("More detail").stdout, /warning bil-refunds\.view\.html: summary-words: <summary> More detail says only its title/);
  assert.doesNotMatch(more("More detail: 2 cases").stdout, /says only its title/);
  assert.doesNotMatch(more("What if the day is a Sunday?").stdout, /says only its title/);
  const change = (phrase) => run(mkV3({ change: onPage(REF, (s) => s.replace('<h2 id="change-this">Change this</h2>', '<details><summary><h2 id="change-this">Change this</h2><span>' + phrase + "</span></summary>").replace(/<\/ul><\/section>\n<footer/, "</ul></details></section>\n<footer")) }));
  assert.doesNotMatch(change("where it lives").stdout, /summary-words/);
  const held = +change("99 items: where it lives").stdout.match(/says 99 items but the block holds (\d+)/)[1];
  assert.ok(held > 0);
  assert.doesNotMatch(change(held + " items: where it lives").stdout, /summary-words/);
});

test("v3.8 E7: the Object grid is gone and step 2 starts from each entry the actor uses", () => {
  assert.doesNotMatch(readFileSync(join(skill, "references", "small-set.md"), "utf8"), /Object grid/);
  assert.match(readFileSync(join(skill, "SKILL.md"), "utf8"), /Start from each entry the actor uses \(command, route, button, what they read first\); for each human gesture, read the code that draws the screen/);
});

// v3.9 (T-skill-html/v3-eval9/decision-v3.9.md)
const notSlots = KINDS.mechanism.split(" ").filter((k) => !["screen", "edge-cases"].includes(k)).map((k) => k + " n/a: x").join("; ");
const onSteps = (html) => onPage(INV, (s) => s.replace("<p>An invoice.</p>", "<p>An invoice.</p>" + html));

test("v3.9 C2 / v3.10 D3: a mechanism answers screen and edge-cases (refused reads as edge-cases, sees as screen); v3.13: edge cases are visible text, 4 at most", () => {
  assert.match(run(mkV3({ rows: ansRows(INV, notSlots) })).stdout, /ERROR   bil-invoices\.view\.html: mechanism-slots: the Answers column of outline\.md answers no screen, edge-cases/);
  assert.match(run(mkV3({ rows: ansRows(INV, notSlots + "; refused n/a: x") })).stdout, /mechanism-slots: .*answers no screen:/);
  assert.doesNotMatch(run(mkV3({ rows: ansRows(INV, notSlots + "; refused n/a: x; sees n/a: x") })).stdout, /mechanism-slots/, "the old name sees reads as screen");
  const ans = "screen n/a: x; edge-cases #edge; " + notSlots;
  const ok = run(mkV3({ rows: ansRows(INV, ans), change: onSteps('<ul id="edge"><li>Empty input.</li><li>Sent twice.</li></ul>') }));
  assert.doesNotMatch(ok.stdout, /edge-fold|edge-many|mechanism-slots|answer-kinds/, ok.stdout);
  assert.match(run(mkV3({ rows: ansRows(INV, ans), change: onSteps('<details id="edge"><summary>Edge cases (2)</summary><ul><li>a</li><li>b</li></ul></details>') })).stdout, /warning bil-invoices\.view\.html: edge-fold: #edge \(edge-cases\) is in a closed block/);
  // v3.13: more than 4 cases go to a When it stops page
  const rows = (n) => '<table class="cr-table" id="edge"><tbody>' + Array.from({ length: n }, (_, i) => '<tr><td><span class="set-key">Message:</span> m' + i + '</td><td><span class="set-key">Cause:</span> c' + i + "</td></tr>").join("") + "</tbody></table>";
  assert.doesNotMatch(run(mkV3({ rows: ansRows(INV, ans), change: onSteps(rows(4)) })).stdout, /edge-many|edge-fold/);
  assert.match(run(mkV3({ rows: ansRows(INV, ans), change: onSteps(rows(5)) })).stdout, /warning bil-invoices\.view\.html: edge-many: #edge holds 5 cases \(4 at most\)/);
});

test("v3.10 D3 / v3.11 D4: a decision screen has skip, read and aids in reading order (old keys still read); a Coverage decision is covered on a page with a decision screen", () => {
  const screen = (keys) => '<ul class="set-screen" id="scr">' + keys.map((k) => '<li data-key="' + k + '"><b>' + k + ":</b> none.</li>").join("") + "</ul>";
  const cov = (row) => ["## Coverage", "", "| Kind | Item | Covered in |", "|---|---|---|", row, BRANCH, "", ...MODES];
  const miss = run(mkV3({ change: onSteps(screen(["read"])) })).stdout;
  assert.match(miss, /ERROR   bil-invoices\.view\.html: screen-parts: the decision screen #scr has no skip part/);
  const full = run(mkV3({ change: onSteps(screen(["skip", "read", "aids"])) })).stdout;
  assert.doesNotMatch(full, /screen-parts/, full);
  assert.doesNotMatch(run(mkV3({ change: onSteps(screen(["folds", "shows", "buttons", "aids"])) })).stdout, /screen-parts/, "old keys read as skip and read");
  assert.match(run(mkV3({ change: onSteps(screen(["read", "skip", "aids"])) })).stdout, /ERROR   bil-invoices\.view\.html: screen-parts: the decision screen #scr is not in reading order: skip, then read, then aids/);
  const dec = cov("| decision | Family presses `refund` | `bil-refunds.view.html#bil-r03` |");
  assert.match(run(mkV3({ coverage: dec })).stdout, /ERROR   set: outline\.md line \d+: coverage: decision-screen: "Family presses `refund`" is a human decision, and bil-refunds\.view\.html has no decision screen/);
  assert.doesNotMatch(run(mkV3({ coverage: dec, change: onPage(REF, (s) => s.replace("<p>Short.</p>", "<p>Short.</p>" + screen(["skip", "read", "aids"]))) })).stdout, /decision-screen|screen-parts/);
  assert.match(run(mkV3({ coverage: cov("| décision | X `refund` | `bil-refunds.view.html#bil-r03` |") })).stdout, /decision-screen/, "the French kind reads too");
});

test("v3.10 D9: a Coverage entry gives its exact visible name in backticks, found in the text at its anchor", () => {
  const cov = (row) => ["## Coverage", "", "| Kind | Item | Covered in |", "|---|---|---|", row, BRANCH, "", ...MODES];
  assert.match(run(mkV3({ coverage: cov("| entry | Family asks for a refund | `bil-refunds.view.html#bil-r03` |") })).stdout, /warning set: outline\.md line \d+: coverage: coverage-name: "Family asks for a refund" gives no exact name/);
  const wrong = run(mkV3({ coverage: cov("| entry | Family runs `billy refund --now` | `bil-refunds.view.html#bil-r03` |") }));
  assert.match(wrong.stdout, /ERROR   set: outline\.md line \d+: coverage: coverage-name: `billy refund --now` of .* is not in the text at bil-refunds\.view\.html#bil-r03/);
  assert.notEqual(wrong.status, 0);
  assert.doesNotMatch(run(mkV3({ coverage: cov("| problem | A refund was refused | `bil-refunds.view.html#bil-r03` |") })).stdout, /coverage-name/, "a problem needs no exact name");
  assert.doesNotMatch(run(mkV3()).stdout, /coverage-name/, "the name in backticks is at the anchor");
});

test("v3.10 D8: an edge case listed in outline.md ## Edge cases stays on its page; the word cap says split the page", () => {
  const edges = (line) => "\n## Edge cases\n\n" + line + "\n";
  const ok = run(mkV3({ outlineExtra: edges("- bil-invoices.view.html: an invoice") }));
  assert.doesNotMatch(ok.stdout, /edge-lost/, ok.stdout);
  const lost = run(mkV3({ outlineExtra: edges("- bil-invoices.view.html: an invoice; Sent twice") }));
  assert.match(lost.stdout, /ERROR   set: outline\.md line \d+: edge-lost: "Sent twice" is listed for bil-invoices\.view\.html in ## Edge cases but is not on the page: at the word cap, split the page in two; never drop a case/);
  assert.match(run(mkV3({ outlineExtra: edges("- gone.view.html: a") })).stdout, /edge-lost: gone\.view\.html is no page of outline\.md/);
  assert.match(run(mkV3({ outlineExtra: edges("- some cases") })).stdout, /edge-lost: write an edge case line as/);
  const long = run(mkV3({ change: onSteps("<p>" + Array.from({ length: 1300 }, (_, i) => "w" + i).join(" ") + "</p>") })).stdout;
  assert.match(long, /ERROR   bil-invoices\.view\.html: words: visible words \d+ \(error above 1 200\): split the page in two \(a new row in outline\.md, linked from this page\); never cut a fact or an edge case/);
});

test("v3.10 D9 / v3.13: a summary keeps a space before its phrase; --write-nav leaves a code as written; a break inside an option is a cut", async () => {
  const glued = run(mkV3({ change: onSteps('<details><summary>Edge cases (2)<span>empty, twice</span></summary><p>x</p></details>') })).stdout;
  assert.match(glued, /warning bil-invoices\.view\.html: summary-space: <summary> "Edge cases \(2\)empty, twice" glues its title to the phrase after it/);
  assert.doesNotMatch(run(mkV3({ change: onSteps('<details><summary>Edge cases (2) <span>empty, twice</span></summary><p>x</p></details>') })).stdout, /summary-space/);
  const dir = mkV3({ change: onSteps("<p><code>billy run --cwd . --thread t7 --dry-run</code> <code>billy run --cwd . --thread t7</code></p>") });
  run(dir, "--write-nav");
  const html = readFileSync(join(dir, INV), "utf8");
  assert.match(html, /<code>billy run --cwd \. --thread t7 --dry-run<\/code> <code>billy run --cwd \. --thread t7<\/code>/, "v3.13: set.css keeps a code whole or breaks it");
  const { codeCuts } = await import("file://" + join(skill, "scripts", "render-set.mjs"));
  assert.equal(codeCuts("run --cwd . --thread t7", [14]).length, 1, "--|thread is a cut");
  assert.deepEqual(codeCuts("run --cwd . --thread t7", [12]), [], "a break before the option is clean");
});

test("v3.10 D5(iv): Change this may cite a test to create as new test: <path>; a cited test missing from the repo is an error", () => {
  const repo = mkdtempSync(join(tmpdir(), "html-docs-newtest-"));
  mkdirSync(join(repo, "src", "billing"), { recursive: true });
  writeFileSync(join(repo, "src", "billing", "refund.ts"), "// BIL-R03\nexport function canRefund() {}\n");
  writeFileSync(join(repo, "src", "billing", "invoice.ts"), "// BIL-R04\nexport function makeInvoice() {}\n");
  mkdirSync(join(repo, "docs"));
  writeFileSync(join(repo, "docs", "billing.md"), "---\nid: owner.billing\n---\n# Billing\n\n## Invoices\n\nDay 1.\n");
  writeFileSync(join(repo, "docs", "home.md"), "---\nid: owner.home\n---\n# Home\n");
  writeFileSync(join(repo, "package.json"), '{"name":"billy"}');
  const ifc = (t) => ({ change: onPage(REF, (s) => s.replace("The invoice page moves. Tests: npm test.", t)) });
  const missing = run(mkV3(ifc("The invoice page moves. Tests: <code>test/refund.test.ts</code>.")), "--repo", repo);
  assert.match(missing.stdout, /ERROR   bil-refunds\.view\.html: change-newtest: test test\/refund\.test\.ts is not in .*: cite a test that exists, or write new test: test\/refund\.test\.ts/);
  const fresh = run(mkV3(ifc("The invoice page moves. New test: <code>test/refund.test.ts</code>.")), "--repo", repo);
  assert.doesNotMatch(fresh.stdout, /change-newtest|change-test/, fresh.stdout);
  mkdirSync(join(repo, "test"));
  writeFileSync(join(repo, "test", "refund.test.ts"), "canRefund();\n");
  assert.match(run(mkV3(ifc("The invoice page moves. New test: <code>test/refund.test.ts</code>.")), "--repo", repo).stdout, /warning bil-refunds\.view\.html: change-newtest: new test test\/refund\.test\.ts already exists/);
  assert.doesNotMatch(run(mkV3(ifc("The invoice page moves. Tests: <code>test/refund.test.ts</code>.")), "--repo", repo).stdout, /change-newtest/);
});

test("v3.9 C3: outline.md needs ## Coverage; each row is covered at an anchor that exists, or Not covered with a reason; Not covered rows reach the review and Find", () => {
  assert.match(run(mkV3({ coverage: [] })).stdout, /ERROR   set: coverage: outline\.md has no ## Coverage table/);
  const cov = (rows) => ["## Coverage", "", "| Kind | Item | Covered in |", "|---|---|---|", ...rows, ...(rows.length ? [BRANCH] : []), "", ...MODES];
  assert.match(run(mkV3({ coverage: cov([]) })).stdout, /ERROR   set: coverage: the ## Coverage table of outline\.md has no row/);
  const bad = run(mkV3({ coverage: cov(["| route | A | `bil-refunds.view.html#bil-r03` |", "| entry | B | `bil-refunds.view.html#nope` |", "| problem | C | Not covered |", "| entry | D | somewhere |", "| entry | E | `gone.view.html#x` |"]) })).stdout;
  assert.match(bad, /coverage: kind route of "A" \(use entry, decision, mode, problem, input, state, object, branch or refusal\)/);
  assert.match(bad, /coverage: "B": bil-refunds\.view\.html#nope: anchor not found/);
  assert.match(bad, /coverage: "C" is Not covered with no reason/);
  assert.match(bad, /coverage: "D": somewhere is not page\.view\.html#anchor or Not covered: reason/);
  assert.match(bad, /coverage: "E": gone\.view\.html#x: no such page in outline\.md/);
  const dir = mkV3({ coverage: cov(["| entry | Family asks for a `refund` (docs/billing.md:12) | `bil-refunds.view.html#bil-r03` |", "| problem | Pay in two parts | Not covered: payment plans are set in the bank app |"]) });
  const r = run(dir);
  assert.doesNotMatch(r.stdout, /coverage/, r.stdout);
  assert.match(read(dir, "review.view.html"), /<li>Pay in two parts <small>payment plans are set in the bank app<\/small><\/li>/);
  assert.match(read(dir, "find.view.html"), /<h2 id="not-covered">Not covered<\/h2>[\s\S]*<li data-cr-item="project question">Pay in two parts/);
});

test("v3.9 C5 / v3.15: double-escape, cr-link and code-count", () => {
  const dbl = run(mkV3({ change: onSteps("<p>Tom &amp;amp; Jerry, &amp;#39;x&amp;#39; and <code>a &amp;lt; b</code>.</p>") })).stdout;
  assert.match(dbl, /ERROR   bil-invoices\.view\.html: double-escape: the text shows &amp;amp;, &amp;#39;/);
  assert.doesNotMatch(dbl, /double-escape: .*&amp;lt;/);
  assert.match(run(mkV3({ change: onSteps("<p><code>x &amp;#39; y</code></p>") })).stdout, /double-escape: the text shows &amp;#39;/);
  assert.doesNotMatch(run(mkV3({ change: onSteps("<p>Tom &amp; Jerry, <code>a &lt; b</code>.</p>") })).stdout, /double-escape/);
  assert.doesNotMatch(run(mkV3({})).stdout, /cr-link/);
  // v3.15: a cr:// link is never written: a page of the set by its relative href, an owner outside as plain text with its path
  assert.match(run(mkV3({ change: onPage(REF, (s) => s.replace("Owner (<code>docs/owner.md</code>)", '<a href="cr://owner.billing">Owner</a> (<code>docs/owner.md</code>)')) })).stdout, /warning bil-refunds\.view\.html: cr-link: 1 cr:\/\/ link\(s\)/);
  const hand = run(mkV3({ change: onPage("index.view.html", (s) => s.replace("<p>Billy.</p>", '<p>Billy.</p><details class="set-code"><summary>Where the code is (5)</summary><ul><li><code>billy:src/a.ts</code></li></ul></details>')) })).stdout;
  assert.match(hand, /warning index\.view\.html: code-count: Where the code is is written by hand/);
  assert.match(hand, /ERROR   index\.view\.html: code-count: Where the code is says \(5\) but the block holds 1 addresses/);
  const dir = mkV3({ outlineExtra: "\n## Code\n\n- BIL: billy:src/billing/refund.ts, billy:src/billing/invoice.ts\n", change: onPage("index.view.html", (s) => s.replace("<p>Billy.</p></section>", "<p>Billy.</p>\n<!-- nav code -->\n<!-- /nav -->\n</section>")) });
  assert.match(read(dir, "index.view.html"), /Where the code is \(2\)/);
  assert.doesNotMatch(run(dir).stdout, /code-count/);
});

test("v3.9 C6: In short uses no undefined term: a code name or a ## Terms form links, or comes with its plain words", () => {
  const inShort = (html) => onPage(INV, (s) => s.replace("<p>Short.</p>", "<p>" + html + "</p>"));
  assert.match(run(mkV3({ change: inShort("Short, from <code>makeInvoice</code>.") })).stdout, /warning bil-invoices\.view\.html: inshort-term: "In short" names <code>makeInvoice<\/code> with no link and no plain words/);
  assert.doesNotMatch(run(mkV3({ change: inShort("Short, from <code>makeInvoice</code> (the invoice maker).") })).stdout, /inshort-term/);
  assert.doesNotMatch(run(mkV3({ change: inShort('Short, from <a href="bil-tour.view.html"><code>makeInvoice</code></a>.') })).stdout, /inshort-term/);
  const term = run(mkV3({ outlineExtra: "\n## Terms\n\n- refund -> refund\n", change: inShort("A refund, short.") })).stdout;
  assert.match(term, /warning bil-invoices\.view\.html: inshort-term: "refund" in "In short" is a term of outline\.md with no link and no plain words/);
  assert.doesNotMatch(term, /bil-invoices\.view\.html: term-link/);
});

test("v3.9/v3.10: the same set.css in both copies, path names wrap above 760 px, Planned has its own style; the references carry C1, C4 and C6", () => {
  const css = readFileSync(join(templates, "set.css"), "utf8");
  assert.equal(css, readFileSync(join(templates, "small", "set.css"), "utf8"));
  assert.match(css, /^\/\* set\.css v3\.17 /);
  assert.match(css, /\.set-nobr\{white-space:nowrap\}/, "v3.10 D9: an option never breaks");
  assert.match(css, /\.cr-page summary>span\{margin-left:\.5em/, "v3.10 D9: the phrase after a summary title keeps its space");
  assert.match(css, /\.set-path-short>ol\{flex-wrap:wrap\}/);
  assert.doesNotMatch(css, /\.set-path-short li>a>span\{display:none\}/);
  assert.match(css, /\.set-note:is\([^)]*\[data-kind=planned\]\)\{[^}]*dashed/);
  assert.match(css, /\.set-status>li\[data-kind=planned\]/);
  const ref = (f) => readFileSync(join(skill, "references", f), "utf8");
  assert.match(ref("question-test.md"), /demand \(4\)[\s\S]*branch \(3\)[\s\S]*resume \(1\)[\s\S]*change \(2\)[\s\S]*a key: 3 points/, "v3.15 (was v3.10 D1)");
  assert.match(ref("question-test.md"), /Then list where you got lost: page, line/);
  assert.match(ref("writing.md"), /each doc of the project that describes the behaviour today, as path#anchor[\s\S]*the state that survives a run/);
  assert.match(ref("writing.md"), /Code names stay verbatim in `<code>`/);
  const sk = readFileSync(join(skill, "SKILL.md"), "utf8");
  assert.match(sk, /\(v4\.1\)/);
  assert.match(ref("question-test.md"), /it never says a set is ready\. The indicative score is round 1[\s\S]*Kind recheck[\s\S]*never a new section/, "v3.15");
  assert.match(ref("writing.md"), /It ends with a Fix line: the function to change/, "v3.14");
  assert.match(ref("small-set.md"), /One Start path: one page per tour step that creates an object or passes a gate/, "v3.15");
  assert.match(sk, /the code that handles empty or odd input/);
  assert.match(sk, /Coverage table/);
});

// ---- v3.11 (decision-v3.11.md D1–D8)
const covRows = (...rows) => ["## Coverage", "", "| Kind | Item | Covered in |", "|---|---|---|", ...rows, BRANCH, "", "States: none — a refund is one step and saves no state", ""];
const ENTRY = "| entry | Family asks for a `refund` (docs/billing.md:12) | `bil-refunds.view.html#bil-r03` |";

test("v3.11 D1: coverage-mode: a Coverage table names its modes, or says Modes: none with a reason", () => {
  const none = run(mkV3({ coverage: covRows(ENTRY) }));
  assert.match(none.stdout, /ERROR   set: coverage-mode: ## Coverage has no row of Kind mode/);
  assert.notEqual(none.status, 0);
  assert.match(run(mkV3({ coverage: [...covRows(ENTRY), "Modes: none", ""] })).stdout, /ERROR   set: outline\.md line \d+: coverage-mode: "Modes: none" gives no reason/);
  assert.doesNotMatch(run(mkV3({ coverage: [...covRows(ENTRY), "Modes : aucun — le remboursement ne lit aucun réglage", ""] })).stdout, /coverage-mode/, "the French line reads too");
  const mode = (name) => run(mkV3({ coverage: covRows(ENTRY, "| mode | Family asks by mail: `" + name + "` | `bil-refunds.view.html#bil-r03` |") })).stdout;
  assert.doesNotMatch(mode("refund"), /coverage-mode|coverage-name|kind mode/);
  assert.match(mode("refund --mail"), /ERROR   set: outline\.md line \d+: coverage: coverage-name: `refund --mail` of .* is not in the text at bil-refunds\.view\.html#bil-r03/);
  assert.doesNotMatch(run(mkV3({ coverage: covRows(ENTRY, "| mode | none — the refund path reads no switch | — |") })).stdout, /coverage/, "a mode row \"none — why\" reads too");
});

test("v3.11 D1: coverage-option: a Not covered row never names an option or a form of a covered entry", () => {
  const nc = (item) => run(mkV3({ coverage: covRows("| entry | Family asks for a `refund`, or with --fast | `bil-refunds.view.html#bil-r03` |", "| problem | " + item + " | Not covered: rare |", ...MODES) })).stdout;
  assert.match(nc("A refund with --fast twice"), /ERROR   set: outline\.md line \d+: coverage-option: --fast is an option of the covered "refund"/);
  assert.match(nc("Family runs `refund now`"), /coverage-option: `refund now` is a form of the covered entry "refund"/);
  assert.doesNotMatch(nc("Pay in two parts"), /coverage-option/);
});

test("v3.11 D1: coverage-cause: a covered problem row gives one cause and its effect", () => {
  const p = (item) => run(mkV3({ coverage: covRows(ENTRY, "| problem | " + item + " | `bil-refunds.view.html#bil-r03` |", ...MODES) })).stdout;
  assert.match(p("A refund was refused"), /warning set: outline\.md line \d+: coverage: coverage-cause: "A refund was refused" gives no cause and effect/);
  assert.doesNotMatch(p("The window closed after 14 days, so the refund is never paid"), /coverage-cause/);
  assert.doesNotMatch(p("La fenêtre est close, donc le remboursement n'arrive jamais"), /coverage-cause/);
});

test("v3.11 D1: tour-start: the first Coverage entry is in the first step of the tour", () => {
  const steps = (first) => onPage("bil-tour.view.html", (s) => s.replace("</main>", '<ol class="set-steps"><li><p>' + first + '</p></li><li><p>Billy answers.</p></li></ol></main>'));
  const bad = run(mkV3({ change: steps("Family opens the app.") })).stdout;
  assert.match(bad, /ERROR   set: outline\.md line \d+: tour-start: the first entry of ## Coverage \(`refund`\) is not in the first step of bil-tour\.view\.html/);
  assert.doesNotMatch(run(mkV3({ change: steps("Family asks for a <code>refund</code>.") })).stdout, /tour-start/);
  assert.doesNotMatch(run(mkV3()).stdout, /tour-start/, "a tour without set-steps is not read");
});

const ROUND = (n, prefix, partial = 0, score, anchor = "bil-refunds.view.html#bil-r03", words = 0) => ["## Round " + n, "", "| # | Question | Keys | Answer anchor | Verdict | Fixed | Kind | Coverage |", "|---|---|---|---|---|---|---|---|",
  ...Array.from({ length: 10 }, (_, i) => "| " + (i + 1) + " | " + prefix + (i + 1) + "? | " + (i < partial ? "2/3" : "3/3") + " | " + anchor + " | " + (i < partial ? "partial" : "right") + " | — | " + K10[i] + " | C1 |"), "", ROLES, "", ...(words ? ["Words: " + words, ""] : []), "Score: " + (score ?? 10 - partial / 2) + "/10 (independent)", ""].join("\n");

test("v3.11 D3 / v3.15: selftest rounds: each round is checked, new questions and subjects, 4 rounds at most, the indicative score is round 1", () => {
  const out = (s) => run(mkV3({ selftest: "# Self-test\n\n" + s }));
  const ok = out(ROUND(1, "A", 2) + ROUND(2, "B", 0, undefined, "bil-refunds.view.html#in-short"));
  assert.doesNotMatch(ok.stdout, /(ERROR|warning) +set: selftest/, ok.stdout);
  // v3.15 (calibration 2026-12-19): the indicative score is round 1 (PREDICTION in check-set.mjs), a note; a new round tests new subjects; one family alone is not enough
  assert.match(out(ROUND(1, "A", 4) + ROUND(2, "B", 0, undefined, "bil-refunds.view.html#in-short")).stdout, /note    selftest: indicative score 8\/10 \(round 1;/, "8 then 10: round 1 is 8");
  assert.doesNotMatch(out(ROUND(1, "A", 4) + ROUND(2, "B", 4, undefined, "bil-refunds.view.html#in-short")).stdout, /(ERROR|warning) +set: selftest-score/, "no threshold");
  assert.match(out(ROUND(1, "A", 2) + ROUND(2, "B")).stdout, /warning set: selftest-topic: round 2: bil-refunds\.view\.html#bil-r03 was already tested in an earlier round/);
  const fam = (s, k) => s.replaceAll(ROLES, ROLES.replace("grader qa-g", "grader qa-g (same family)")), two = ROUND(1, "A", 2) + ROUND(2, "B", 0, undefined, "bil-refunds.view.html#in-short");
  assert.match(out(fam(two)).stdout, /ERROR   set: selftest-family: the last rounds were graded by the builder's model family only/);
  assert.doesNotMatch(out(fam(ROUND(1, "A", 2)) + ROUND(2, "B", 0, undefined, "bil-refunds.view.html#in-short")).stdout, /selftest-family/, "one round graded by another family is enough");
  assert.match(out(ROUND(1, "A", 2) + ROUND(2, "A")).stdout, /ERROR   set: selftest-repeat: round 2: question 1 was already asked in round 1: a fresh author writes new questions from Coverage/);
  assert.match(out(ROUND(1, "A") + ROUND(2, "B", 0, 9)).stdout, /ERROR   set: selftest: round 2: Score 9\/10 is not the sum of the verdicts \(10\/10\): score the first full reader pass/);
  const four = ROUND(1, "A", 4) + ROUND(2, "B", 4) + ROUND(3, "C", 4) + ROUND(4, "D", 4);
  assert.doesNotMatch(out(four).stdout, /selftest-score|not ready/, "four rounds under 9: no error, no status line");
  assert.match(out(four + ROUND(5, "E")).stdout, /ERROR   set: selftest: selftest\.md has 5 rounds \(4 at most\)/);
});

test("v3.15: selftest-keys: each key has 3 points", () => {
  assert.match(run(mkV3({ selftest: SELFTEST.replaceAll("| 3/3 |", "| 2/2 |") })).stdout, /warning set: selftest-keys: 10 question\(s\) have no key of 3 points: 3 points, one on what is excluded, refused or kept/);
  assert.match(run(mkV3({ selftest: SELFTEST.replaceAll("| 3/3 |", "| 4/4 |") })).stdout, /selftest-keys: 10 question/);
  assert.doesNotMatch(run(mkV3()).stdout, /selftest-keys/);
});

test("v3.11 D2: selftest-pages: an answer cites 2 pages at most", () => {
  const three = SELFTEST.replace("| 2 | Q2? | 3/3 | bil-refunds.view.html#bil-r03 |", "| 2 | Q2? | 3/3 | bil-refunds.view.html#bil-r03, bil-tour.view.html, bil-invoices.view.html |");
  assert.match(run(mkV3({ selftest: three })).stdout, /warning set: selftest-pages: question 2 is answered on 3 pages: one anchor carries the whole short answer/);
  const two = SELFTEST.replace("| 2 | Q2? | 3/3 | bil-refunds.view.html#bil-r03 |", "| 2 | Q2? | 3/3 | bil-refunds.view.html#bil-r03, bil-tour.view.html |");
  assert.doesNotMatch(run(mkV3({ selftest: two })).stdout, /selftest-pages/);
});

test("v3.11 D5: vague-if: \"if any\", \"may be\", \"le cas échéant\" name the entry that creates the item", () => {
  const w = (html) => run(mkV3({ change: onSteps(html) })).stdout;
  assert.match(w("<p>The refund file, if any, is kept.</p>"), /warning bil-invoices\.view\.html: vague-if: "The refund file, if any, is kept\."/);
  assert.match(w("<ul><li>Le reçu est joint le cas échéant.</li></ul>"), /vague-if: "Le reçu est joint le cas échéant\."/);
  assert.doesNotMatch(w("<p>The refund file, if any, is written by <code>billy refund</code>.</p>"), /vague-if/);
  assert.doesNotMatch(w("<p>The refund file, if any, is created by the nightly job.</p>"), /vague-if/);
  assert.match(w("<p>A may be late.</p><p>B may be late.</p><p>C may be late.</p><p>D may be late.</p>"), /vague-if: 1 more sentence\(s\) like these on the page/);
});

test("v3.11 D6: edge-notice: a refusal that does not block names its function and says before or after the write", () => {
  const w = (html) => run(mkV3({ change: onSteps(html) })).stdout;
  const row = (a) => '<div class="cr-table-wrap"><table class="cr-table"><tr><td><span class="set-key">Message:</span> None: does not block</td><td><span class="set-key">Action:</span> ' + a + "</td></tr></table></div>";
  assert.match(w(row("The second press does nothing.")), /warning bil-invoices\.view\.html: edge-notice: .* does not block, and gives no function in <code> that computes the notice and before or after the write/);
  assert.doesNotMatch(w(row("<code>refundOnce</code> sees the record before any write.")), /edge-notice/);
  const li = (t) => '<details><summary>Edge cases (1)</summary><ul><li>' + t + "</li></ul></details>";
  assert.match(w(li("A badge shows; it does not block.")), /edge-notice/);
  assert.doesNotMatch(w("<ul><li>A badge shows; it does not block.</li></ul>"), /edge-notice/, "only a refusal row or an Edge cases item");
});

test("v3.11 D6: touches-entry: Also touches names the entries, not only files", () => {
  const t = (rest) => run(mkV3({ change: onPage(REF, (s) => s.replace(/(<li data-key="touches"><span class="set-key">[^<]*<\/span>) none/, "$1 " + rest)) })).stdout;
  assert.match(t("<code>billy:src/billing/invoice.ts</code>, <code>test/refund.test.ts</code>"), /ERROR   bil-refunds\.view\.html: touches-entry: "Also touches" lists files only/);
  assert.doesNotMatch(t("<code>billy:src/billing/invoice.ts</code>. Entries: <code>billy refund</code>, <kbd>Refund</kbd>"), /touches-entry/);
  assert.doesNotMatch(t('<code>billy:src/billing/invoice.ts</code>, the "Refund" button'), /touches-entry/);
  assert.doesNotMatch(run(mkV3()).stdout, /touches-entry/, "none passes");
});

test("v3.11 D8: the resolver is found from the current folder when the checker is copied outside a checkout", () => {
  const lone = mkdtempSync(join(tmpdir(), "html-docs-lone-"));
  for (const f of ["check-set.mjs", "models.mjs"]) cpSync(join(skill, "scripts", f), join(lone, f));
  const env = { ...process.env, HOME: lone, PATH: lone };
  delete env.CONTEXT_ROOM_SRC;
  const fromCwd = spawnSync(process.execPath, [join(lone, "check-set.mjs"), mkV3()], { encoding: "utf8", env, cwd: join(skill, "..", "..", "..") });
  assert.equal(fromCwd.status, 0, fromCwd.stdout + fromCwd.stderr);
  const none = spawnSync(process.execPath, [join(lone, "check-set.mjs"), mkV3()], { encoding: "utf8", env, cwd: lone });
  assert.match(none.stderr, /Fix: CONTEXT_ROOM_SRC=<the src folder of a Context Room checkout>/);
});

test("v3.11: --rules lists every new code", () => {
  const r = run("--rules").stdout;
  for (const c of ["coverage-mode", "coverage-option", "coverage-cause", "tour-start", "selftest-repeat", "selftest-keys", "selftest-pages", "vague-if", "edge-notice", "touches-entry"]) assert.match(r, new RegExp("\\b" + c + "\\b"), c);
});

// ---- v3.12 (decision-v3.12.md rules 1–8)
test("v3.15: selftest-profile: a Kind column, 4 demand, 3 branch, 1 resume, 2 change (defect counts as change); n/a: resume moves its quota to branch; 2 questions at most on input, state or problem rows", () => {
  const out = (s, o = {}) => run(mkV3({ selftest: s, ...o })).stdout;
  assert.doesNotMatch(out(SELFTEST), /selftest-profile/);
  const noCol = SELFTEST.replace("| Fixed | Kind |", "| Fixed |").replace("|---|---|---|---|---|---|---|---|", "|---|---|---|---|---|---|---|").replace(/ \| (demand|branch|resume|change|defect) \| (?=C1 \|$)/gm, " | ");
  assert.match(out(noCol), /ERROR   set: selftest-profile: no Kind column/);
  assert.match(out(SELFTEST.replace(/\| (branch|resume|change|defect) \| (?=C1 \|$)/gm, "| demand | ")), /ERROR   set: selftest-profile: 10 demand \(want 4\), 0 branch \(want 3\), 0 resume \(want 1\), 0 change \(want 2\)/);
  assert.match(out(SELFTEST.replace("| demand | C1 |", "| gesture | C1 |")), /selftest-profile: question\(s\) 1 have no kind of the profile; 3 demand \(want 4\)/);
  const noResume = SELFTEST.replace("| resume |", "| branch |");
  assert.match(out(noResume), /selftest-profile: 4 branch \(want 3\), 0 resume \(want 1\)/);
  assert.doesNotMatch(out(noResume.replace(ROLES, "n/a: resume — a refund is one step and saves no state\n\n" + ROLES)), /selftest-profile/);
  const iso = (n) => out(SELFTEST.replace(/\| C1 \|$/gm, (m, i) => m).split("\n").map((l) => { const k = l.match(/^\| (\d+) \|/); return k && +k[1] <= n ? l.replace(/\| C1 \|$/, "| C2 |") : l; }).join("\n"), { coverage: [...covRows(ENTRY, "| problem | Pay in two parts, so the family asks the bank | Not covered: payment plans are set in the bank app |"), MODES[0], ""] });
  assert.match(iso(3), /ERROR   set: selftest-profile: 3 questions test rows of Kind input, state or problem \(2 at most\)/);
  assert.doesNotMatch(iso(2), /selftest-profile/);
});

test("v3.12: selftest-roles: an independent round names four roles; the grader is neither the builder nor the author", () => {
  const out = (s) => run(mkV3({ selftest: s })).stdout;
  assert.match(out(SELFTEST.replace(ROLES, "")), /ERROR   set: selftest-roles: name author, reader, grader, builder/);
  assert.match(out(SELFTEST.replace("grader qa-g", "grader main")), /ERROR   set: selftest-roles: grader = builder/);
  assert.match(out(SELFTEST.replace("reader qa-r", "reader qa-a")), /selftest-roles: reader = author/);
  assert.doesNotMatch(out(SELFTEST.replace(ROLES, "").replace("(independent)", "(not independent: no agent free)")), /selftest-roles/);
});

test("v3.12: coverage-state: state rows at the resume table, or States: none with a reason; input rows sit in a table", () => {
  const cov = (...rows) => run(mkV3({ coverage: ["## Coverage", "", "| Kind | Item | Covered in |", "|---|---|---|", ENTRY, ...rows, BRANCH, "", ...MODES.slice(0, 1), ""] })).stdout;
  assert.match(cov(), /ERROR   set: coverage-state: ## Coverage has no row of Kind state/);
  assert.match(run(mkV3({ coverage: [...covRows(ENTRY).slice(0, -3), "", "States: none", ""] })).stdout, /coverage-state: "States: none" gives no reason/);
  const st = cov("| state | Stop after the check | `bil-refunds.view.html#bil-r03` |");
  assert.match(st, /coverage-state: "Stop after the check" gives no "stop right after/);
  assert.match(st, /coverage-table: "Stop after the check" \(state\) is not at a table/);
  assert.doesNotMatch(st, /ERROR   set: coverage-state/);
  assert.doesNotMatch(cov("| state | Stop right after the check → the refund runs again | `bil-invoices.view.html#steps` |"), /coverage-state|coverage-table/);
  assert.doesNotMatch(cov("| input | An empty invoice | `bil-invoices.view.html#steps` |", "| object | The refund note | `bil-refunds.view.html#bil-r03` |"), /coverage-table|kind (input|object)/);
});

test("v3.12: code-wbr, exclusion-dest, case-rule; --write-nav leaves a short code as written", () => {
  const add = (html) => run(mkV3({ change: onPage(REF, (s) => s.replace("</main>", html + "</main>")) })).stdout;
  assert.match(add("<p>See <code>a/<wbr>b.ts</code>.</p>"), /warning bil-refunds\.view\.html: code-wbr: <code>a\/b\.ts<\/code> is under 30 characters/);
  assert.match(add("<p>Old rows are dropped.</p>"), /warning bil-refunds\.view\.html: exclusion-dest: "Old rows are dropped\."/);
  assert.doesNotMatch(add("<p>Old rows are dropped and go to the archive.</p>"), /exclusion-dest/);
  const card = (c) => '<section><article class="set-case"><h3 id="late">Late</h3><p><b>Cause</b> ' + c + "</p></article></section>";
  assert.match(add(card("The window is closed.")), /warning bil-refunds\.view\.html: case-rule: Cause "Cause The window is closed\." names no rule/);
  assert.doesNotMatch(add(card("The window is closed (BIL-R03).")), /case-rule/);
  assert.doesNotMatch(add(card("A browser cache. No rule.")), /case-rule/);
  // a case may close its code lines: they keep the label and value shape, and leave the entry count
  const closed = (line) => card("<span>No rule.</span></p><details><summary>How do I change this in the code?</summary>" + line + "</details><p><b>Do</b> <span>Wait.</span>");
  assert.match(add(closed("<p>Fix: retry.</p>")), /label-value/);
  assert.doesNotMatch(add(closed("<p><b>Fix</b> <span>Retry in the job.</span></p>")), /label-value/);
  const dir = mkV3({ change: onPage(REF, (s) => s.replace("</main>", "<p>Run <code>src/a/b.ts</code>.</p></main>")) });
  assert.match(read(dir, REF), /<code>src\/a\/b\.ts<\/code>/);
});

test("v3.12: render-set counts a code that breaks although it fits on one line", async () => {
  const { cutsOf } = await import("file://" + join(skill, "scripts", "render-set.mjs"));
  assert.deepEqual(cutsOf({ text: "slipway:src/gate/release-x.ts", breaks: [8], whole: true, code: true }), ["slipway:src/gate/release-x.ts (fits on one line)"]);
  assert.deepEqual(cutsOf({ text: "slipway:src/gate/release.ts", breaks: [8], whole: false, code: true }), [], "v3.15: a code longer than 24 characters, wider than its column, may break");
  assert.deepEqual(cutsOf({ text: "src/a/b.ts", breaks: [4], whole: false, code: true }), ["src/|a/b.ts (short word)"], "v3.15: a short code word never breaks");
  assert.equal(cutsOf({ text: "see well-known", breaks: [9], whole: false }).length, 0, "a hyphen in prose may break");
  assert.equal(cutsOf({ text: "REL-R01", breaks: [4], whole: false, link: true }).length, 1, "a short word in a link never breaks");
  assert.equal(cutsOf({ text: "see CHG-R05 now", breaks: [8], whole: false }).length, 1);
});

test("v3.12 to v3.17: --rules lists every new code; SKILL.md says v4.1", () => {
  const r = run("--rules").stdout;
  for (const c of ["selftest-profile", "coverage-branch", "coverage-object", "refusal-cited", "tour-steps", "heading-id", "cr-link", "selftest-keys", "selftest-roles", "coverage-state", "code-wbr", "exclusion-dest", "case-rule", "selftest-topic", "selftest-family", "nobr-name", "heading-repeat", "touches-doc", "edge-many", "coverage-inventory", "entry-run", "off-path", "cell-fragments", "selftest-coverage", "slot-repeat", "defect-fix", "coverage-start", "mode-final", "label-value", "open-words", "said-twice", "side-bar", "details-nested", "mark-repeat", "img-size"]) assert.match(r, new RegExp("\\b" + c + "\\b"), c);
  assert.match(readFileSync(join(skill, "SKILL.md"), "utf8"), /\(v4\.1\)/);
  assert.doesNotMatch(run("--rules").stdout, /selftest-kinds|selftest-growth|cr-link-path/, "v3.15 removes them");
});

test("v3.13: touches-doc, nobr-name, cell-fragments, heading-repeat", () => {
  const add = (html, f = REF) => run(mkV3({ change: onPage(f, (s) => s.replace("</main>", html + "</main>")) })).stdout;
  // touches-doc: a page whose owners include a doc names that doc in Also touches
  const withDoc = (t) => run(mkV3({ change: onPage(REF, (s) => s.replace('</li><li data-key="decides">', ', <code>docs/billing.md#refunds</code></li><li data-key="decides">').replace(/(<li data-key="touches"><span class="set-key">[^<]*<\/span>) none/, "$1 " + t)) })).stdout;
  assert.match(withDoc("<code>billy:src/billing/refund_window.ts</code>, <kbd>Refund</kbd>"), /ERROR   bil-refunds\.view\.html: touches-doc: "Also touches" names no doc of the project/);
  assert.doesNotMatch(withDoc("<code>billy:src/billing/refund_window.ts</code>, <code>docs/billing.md#refunds</code>, <kbd>Refund</kbd>"), /touches-doc/);
  // nobr-name: an item ID inside a sentence may break at its hyphen; one that opens its block cannot
  assert.doesNotMatch(add(""), /nobr-name/);
  assert.match(add("<p>See the rule BIL-R03 now.</p>"), /warning bil-refunds\.view\.html: nobr-name: 1 hyphenated name\(s\) outside <code> may break at the hyphen \(BIL-R03\)/);
  assert.doesNotMatch(add('<p>See the rule <span class="set-nobr">BIL-R03</span> now.</p><p>BIL-R03 opens the block.</p>'), /nobr-name/);
  // cell-fragments: 3 colons in one bullet are fragments; a code path or a time is not a colon
  assert.match(add("<ul><li>Message: none. Cause: late. Action: wait.</li></ul>"), /warning bil-refunds\.view\.html: cell-fragments: "Message: none\. Cause: late\. Action: wait\." has 3 colons/);
  assert.doesNotMatch(add("<ul><li>Run <code>billy:src/a.ts</code> at 10:30: the refund leaves. If late: wait.</li></ul>"), /cell-fragments/);
  // heading-repeat: two pages never share an h2
  const both = run(mkV3({ change: (f, s) => [REF, INV].includes(f) ? s.replace("</main>", '<section><h2 id="who-pays">Who pays</h2><p>The family.</p></section></main>') : s })).stdout;
  assert.match(both, /ERROR   set: heading-repeat: "who pays" heads (bil-refunds|bil-invoices)\.view\.html, (bil-refunds|bil-invoices)\.view\.html/);
  assert.doesNotMatch(add('<section><h2 id="who-pays">Who pays</h2><p>The family.</p></section>'), /heading-repeat/);
  // v3.17: "Exact cases" heads each mechanism, "Check this area" each hub
  const fixed = (t) => run(mkV3({ change: (f, s) => [REF, INV].includes(f) ? s.replace("</main>", '<section><h2 id="' + t.toLowerCase().replace(/ /g, "-") + '">' + t + "</h2><p>One.</p></section></main>") : s })).stdout;
  assert.doesNotMatch(fixed("Exact cases"), /heading-repeat/);
  assert.doesNotMatch(fixed("Check this area"), /heading-repeat/);
});

test("v3.13: coverage-inventory, entry-run, off-path; the path bar for phones", () => {
  // coverage-inventory: each item of ## Inventory in questions.md has a Coverage row
  const dir = mkV3();
  writeFileSync(join(dir, "questions.md"), "# Questions\n\n## Inventory\n\n- `refund` — the refund command\n- `billy export` — the export\n");
  assert.match(run(dir).stdout, /ERROR   set: coverage-inventory: 1 item\(s\) of ## Inventory in questions\.md have no Coverage row \("`billy export` — the export"\)/);
  writeFileSync(join(dir, "questions.md"), "# Questions\n\n## Inventory\n\n- `refund` — the refund command\n");
  assert.doesNotMatch(run(dir).stdout, /coverage-inventory/);
  // entry-run: each entry was run, and fact-audit.md says what it showed
  assert.doesNotMatch(run(mkV3()).stdout, /entry-run/);
  assert.match(run(mkV3({ audit: null })).stdout, /ERROR   set: entry-run: no fact-audit\.md next to the set/);
  assert.doesNotMatch(run(mkV3({ audit: null }), "--allow-placeholders").stdout, /entry-run/);
  assert.match(run(mkV3({ audit: "# Fact audit\n\nRun: `billy pay` → paid\n" })).stdout, /ERROR   set: entry-run: `refund` has no "Run:" line in fact-audit\.md/);
  // off-path: a small set (no hub) keeps every fact page on the Start path
  assert.match(run(mkV3({ rows: ROWS.en.filter((r) => r[5] !== "hub") })).stdout, /ERROR   set: outline\.md line \d+: off-path: bil-tour\.view\.html \(tour\) is off the Start path of a small set/);
  assert.doesNotMatch(run(mkV3()).stdout, /off-path/, "a set with hubs");
  // the path frame holds a one-line bar that set.css shows under 640 px
  assert.match(read(mkV3(), REF), /<li class="set-now"><span aria-current="page"><b>2<\/b><small class="set-of">\/ 2 ·<\/small>/);
  const css = readFileSync(join(templates, "set.css"), "utf8");
  assert.match(css, /\.set-of\{display:none\}/);
  assert.match(css, /@media \(max-width:639px\)\{\.set-path li:not\(\.set-now\)\{display:none\}\.set-of\{display:inline\}/);
  assert.match(css, /\.cr-page code\{[^}]*display:inline-block;max-width:100%;overflow-wrap:break-word/, "a long code breaks inside its own box");
});


// ---- v3.14 (decision-v3.14.md)
const addRow = (s, row) => s.replace(/(\| 10 \| [^\n]*\n)/, (m) => m + row + "\n");
test("v3.14 / v3.15: selftest: a recheck repeats a missed question and never counts; a Coverage column cites a row by number; no word count", () => {
  const out = (s) => run(mkV3({ selftest: "# Self-test\n\n" + s })).stdout;
  const r2 = (row) => ROUND(1, "A", 2) + addRow(ROUND(2, "B", 0, undefined, "bil-refunds.view.html#in-short"), row);
  const rc = (q) => "| 11 | " + q + " | 3/3 | bil-refunds.view.html#in-short | right | — | recheck | `refund` |";
  assert.doesNotMatch(out(r2(rc("A1?"))), /(ERROR|warning) +set: selftest/, "a recheck of a missed question is fine");
  assert.match(out(r2(rc("A3?"))), /ERROR   set: selftest-repeat: round 2: question 11 rechecks a question round 1 got right/);
  assert.match(out(r2(rc("Z9?"))), /ERROR   set: selftest-repeat: round 2: question 11 is a recheck of no earlier question/);
  // selftest-coverage
  const so = (s) => run(mkV3({ selftest: s })).stdout;
  assert.match(so(SELFTEST.replace("| Kind | Coverage |", "| Kind | Notes |")), /ERROR   set: selftest-coverage: no Coverage column/);
  assert.match(so(SELFTEST.replace(/(\| 2 \| Q2\? [^\n]*)C1 \|/, (m, a) => a + "`taxes` |")), /ERROR   set: selftest-coverage: question\(s\) 2 cite no ## Coverage row/);
  // v3.15: by number; a number with no row is an error; "outside Coverage" is a gap (warning)
  assert.match(so(SELFTEST.replace(/(\| 2 \| Q2\? [^\n]*)C1 \|/, (m, a) => a + "C9 |")), /ERROR   set: selftest-coverage: question\(s\) 2 cite no ## Coverage row: give its number \(C12\)/);
  assert.match(so(SELFTEST.replace(/(\| 2 \| Q2\? [^\n]*)C1 \|/, (m, a) => a + "outside Coverage |")), /warning set: selftest-coverage: question\(s\) 2 test a fact outside Coverage: a gap/);
  // v3.15: no constant word count: a Words line is no longer read
  assert.doesNotMatch(out(ROUND(1, "A", 2) + ROUND(2, "B", 0, undefined, "bil-refunds.view.html#in-short", 400)), /selftest-growth/);
});

test("v3.14: coverage-start, mode-final, the Warnings by code line", () => {
  assert.match(run(mkV3({ coverage: [...covRows(ENTRY.replace(" (docs/billing.md:12)", "")), ...MODES] })).stdout, /ERROR   set: outline\.md line \d+: coverage-start: the first entry of ## Coverage cites no doc as path:line/);
  assert.doesNotMatch(run(mkV3({ coverage: [...covRows(ENTRY.replace(":12", "#L12")), ...MODES] })).stdout, /coverage-start/);
  const modes = covRows(ENTRY, "| mode | Family asks by mail: `mail` | `bil-refunds.view.html#bil-r03` |", "| mode | Family asks in the app: `app` | `bil-refunds.view.html#bil-r03` |");
  assert.match(run(mkV3({ coverage: modes })).stdout, /ERROR   set: mode-final: ## Coverage has 2 modes or more and no table row "final gesture"/);
  const table = onPage(REF, (s) => s.replace("<p>Short.</p></section>", '<p>Short.</p></section><section><h2 id="by-mode">By mode</h2><table class="cr-table"><tr><th>Step</th><th>Mail</th><th>App</th></tr><tr><td>Final gesture</td><td>send</td><td>tap</td></tr></table></section>'));
  assert.doesNotMatch(run(mkV3({ coverage: modes, change: table })).stdout, /mode-final/);
  const w = run(mkV3({ change: onPage(REF, (s) => s.replace("<p>Short.</p>", "<p>Costs 12 000 euros.</p>")) }));
  assert.match(w.stdout, /^Warnings by code: number-space 1/m);
});

test("v3.14: label-value, slot-repeat, defect-fix on a page; Remember is optional", () => {
  const pg = (html) => run(mkV3({ change: onPage(REF, (s) => s.replace("<p>Short.</p></section>", html)) })).stdout;
  const facts = (li) => '<p>Short.</p></section><section><h2 id="facts">Facts</h2><ul class="cr-list">' + li + "</ul></section>";
  assert.match(pg(facts("<li><b>Window</b> 30 days</li>")), /ERROR   bil-refunds\.view\.html: label-value: 1 item\(s\) of a cr-list or a case \(Window 30 days\)/);
  assert.doesNotMatch(pg(facts("<li><b>Window</b> <span>30 days</span></li>")), /label-value/);
  const steps = '</section><section><h2 id="steps">Steps</h2><ol class="set-steps"><li>Run <code>refund</code>.</li><li>Wait 30 days.</li></ol></section>';
  assert.match(pg("<p>Run <code>refund</code> within 30 days.</p>" + steps), /warning bil-refunds\.view\.html: slot-repeat: "In short" only repeats numbers and code names of the steps/);
  assert.doesNotMatch(pg("<p>Run <code>refund</code> within 30 days; the bank pays in 5 days.</p>" + steps), /slot-repeat/);
  const fail = (fix) => '<p>Short.</p></section><section><h2 id="can-fail">It can fail when the bank is down</h2><p>The refund waits.</p>' + fix + "</section>";
  assert.match(pg(fail("")), /warning bil-refunds\.view\.html: defect-fix: It can fail when the bank is down end\(s\) with no Fix line/);
  assert.doesNotMatch(pg(fail("<p>Fix: retry in the refund job.</p>")), /defect-fix/);
  const noRem = run(mkV3({ change: (f, s) => s.replace(/<section class="set-remember">[\s\S]*?<\/section>/, "") }));
  assert.doesNotMatch(noRem.stdout, /Remember|remember/, noRem.stdout);
});

test("v3.14: the home lists each Change this; --render makes a split number an error", () => {
  const dir = mkV3({ change: onPage("index.view.html", (s) => s.replace("<!-- nav areas -->", "<!-- nav changes -->\n<!-- /nav -->\n<!-- nav areas -->")) });
  const idx = read(dir, "index.view.html");
  assert.match(idx, /<details class="set-code set-changes"><summary>Change this, page by page \(\d+\)/);
  assert.match(idx, /set-changes[\s\S]*href="bil-refunds\.view\.html#change-this"/);
  assert.doesNotMatch(run(dir).stdout, /code-count|ERROR/);
  const sp = mkV3({ change: onPage(REF, (s) => s.replace("<p>Short.</p>", "<p>Costs 12 000 euros.</p>")) }), imgs = mkdtempSync(join(tmpdir(), "html-docs-render-"));
  const names = readdirSync(sp).filter((f) => f.endsWith(".view.html")).map((f) => f.replace(".view.html", ""));
  const ok = { overflowX: false, wide: [], clipped: [], pathRows: 1 };
  writeFileSync(join(imgs, "render.json"), JSON.stringify(Object.fromEntries(names.map((n) => [n, { "1280": ok, "480": ok }]))));
  assert.match(run(sp, "--render", imgs).stdout, /ERROR   bil-refunds\.view\.html: render-word: the number 12 000 can split between its digit groups/);
});

// v3.15: the coverage rules are checked, never text alone
const tpl15 = (fn, audit) => {
  const p = mkdtempSync(join(tmpdir(), "html-docs-v315-")), d = join(p, "set");
  cpSync(templates, d, { recursive: true });
  if (audit) writeFileSync(join(p, "fact-audit.md"), "Run: `docs/release-flow.md` → read\nRun: `slipway push` → c-118\n- Run: `Roll back` → previous build live\n" + audit);
  fn((f, a, b) => { const s = readFileSync(join(d, f), "utf8"); assert.ok(s.includes(a), f + ": " + a); writeFileSync(join(d, f), s.replace(a, b)); });
  return run(d, "--allow-placeholders").stdout;
};
test("v3.15: coverage-branch, coverage-object, refusal-cited, tour-steps and Run: after a dash", () => {
  assert.match(tpl15(() => {}, "Refusal: `swapLive` \"stops\" src/gate.ts:4\n"), /0 errors, 0 warnings/, "the template, a dash before Run: and a quoted refusal are clean");
  assert.match(tpl15((s) => s("outline.md", "| branch | `swapLive`: If", "| branch | `otherFn`: If")), /warning set: coverage-branch: 1 function\(s\) cited in a step or a Change this have no branch row in ## Coverage \(`swapLive`\)/);
  assert.match(tpl15((s) => s("mechanism.view.html", "If the build has no approval record, <code>swapLive</code> stops.", "With no approval record, <code>swapLive</code> stops.")), /warning set: outline\.md line \d+: coverage: coverage-branch: "`swapLive`: If the build[^"]*" is not, at mechanism\.view\.html#what-does-approve-write, a sentence "If X, Y\." with the exact name/);
  assert.match(tpl15((s) => s("mechanism.view.html", "What is in a preview?</h3>", "Content of a preview</h3>")), /ERROR   set: outline\.md line \d+: coverage: coverage-object: "The preview[^"]*" sits under the heading "Content of a preview": an object row needs an h2 or h3 that asks the reader's question/);
  assert.match(tpl15((s) => s("outline.md", "| branch | `ReleaseRecord` |", "| refusal | `E_NOPE` \"Not approved\" | `mechanism.view.html#excludes` |\n| branch | `ReleaseRecord` |")), /warning set: outline\.md line \d+: refusal-cited: `E_NOPE` is not on mechanism\.view\.html/);
  assert.match(tpl15(() => {}, "Refusal: `swapLive` \"the swap stops for good\" src/gate.ts:4\n"), /warning set: fact-audit\.md: refusal-cited: the message of `swapLive` is not quoted word for word in the set \("the swap stops for good"\)/);
  assert.match(tpl15(() => {}, "Refusal: `E_GONE` \"Build gone\" src/gate.ts:9\n"), /warning set: fact-audit\.md: refusal-cited: `E_GONE` is not in the set/);
  const link = ' See <a href="concept.view.html">Two versions</a>.</p>';
  assert.match(tpl15((s) => { s("tour.view.html", "on its own branch.</p>", "on its own branch." + link); s("tour.view.html", "names the change c-118.</p>", "names the change c-118." + link); s("tour.view.html", "press Approve. Why", 'press Approve. See <a href="concept.view.html">Two versions</a>. Why'); }), /warning set: tour-steps: concept\.view\.html carries 3 actor steps of the tour tour\.view\.html \(2 at most\)/);
  assert.doesNotMatch(tpl15((s) => s("tour.view.html", "on its own branch.</p>", "on its own branch." + link)), /tour-steps/, "2 actor steps on one page are fine");
});

test("v3.17: the home does not list the glossary off the path, the top line has it", () => {
  const r = run(join(templates, "small"), "--allow-placeholders");
  assert.match(r.stdout, /0 errors, 0 warnings/);
  assert.doesNotMatch(readFileSync(join(templates, "small", "index.view.html"), "utf8"), /Off the path/);
});

// v3.16: the calm screen, the 10 rules of the skill unslop-ui said for pages
test("v3.16: SKILL.md holds the 10 calm rules; no block of set.css or of the reader has a bar on its left edge", () => {
  const sk = readFileSync(join(skill, "SKILL.md"), "utf8"), part = sk.slice(sk.indexOf("## The calm screen: 10 rules"), sk.indexOf("## Page types"));
  assert.deepEqual([...part.matchAll(/^\| (\d+) \| /gm)].map((m) => Number(m[1])), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.match(part, /\*\*Never "extra":\*\* a fact, an edge case, a refusal/);
  const bar = (css) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => !/::?(before|after)/.test(m[1]) && /border-left(-width)?:[^;]*?([3-9]|\d\d)px/.test(m[2])).map((m) => m[1].trim());
  assert.deepEqual(bar(readFileSync(join(templates, "set.css"), "utf8")), []);
  const reader = readFileSync(new URL("../src/ui/visual-document-styles.mjs", import.meta.url), "utf8");
  assert.deepEqual(bar(reader).filter((s) => !/balance-center/.test(s)), [], "a triangle is not a bar");
});

test("v3.16: side-bar, details-nested, mark-repeat, img-size: one failing and one passing case each", () => {
  const add = (html) => tpl15((s) => s("concept.view.html", '<h2 id="go-deeper">Go deeper</h2>', '<h2 id="go-deeper">Go deeper</h2>' + html));
  const mark = (state) => '<li><span class="set-state" data-state="' + state + '">x</span> A row.</li>';
  assert.match(tpl15((s) => s("set.css", ".set-node>strong{", ".set-node{border-left:5px solid red}\n.set-node>strong{")), /warning \S+: side-bar: set\.css draws a bar on the left edge of \.set-node: [\s\S]*Warnings by code: side-bar 1/, "said once for the set");
  assert.match(add('<p style="border-left: 4px solid red">A row.</p>'), /concept\.view\.html: side-bar: a bar on the left edge of <p>/);
  assert.match(add("<style>.mine{border-inline-start:3px solid red}</style>"), /concept\.view\.html: side-bar: a bar on the left edge of \.mine/);
  assert.doesNotMatch(add('<style>.mine{border-left:1px solid red}.mine::after{border-left:7px solid red}</style>'), /side-bar/, "a thin line and an arrow are fine");
  assert.match(add("<details><summary>A</summary><details><summary>B</summary><p>C.</p></details></details>"), /concept\.view\.html: details-nested/);
  assert.doesNotMatch(add("<details><summary>A</summary><p>B.</p></details><details><summary>C</summary><p>D.</p></details>"), /details-nested/);
  assert.match(add("<ul>" + mark("ok").repeat(3) + "</ul>"), /concept\.view\.html: mark-repeat: 3 rows all carry the mark "ok"/);
  assert.doesNotMatch(add("<ul>" + mark("ok").repeat(2) + mark("stopped") + "</ul>"), /mark-repeat/, "the exception shows");
  assert.match(add('<img alt="A" src="data:image/png;base64,AA==">'), /concept\.view\.html: img-size/);
  assert.doesNotMatch(add('<img alt="A" width="4" height="4" src="data:image/png;base64,AA==">'), /img-size/);
});

// v3.17: fewer words on the screen, the exact layer one press away
test("v3.17: open-words counts the page with every block closed; said-twice names a line that says In short again", () => {
  const at = '<h2 id="go-deeper">Go deeper</h2>', long = "<p>" + "One plain word here. ".repeat(60) + "</p>";
  const add = (html) => tpl15((s) => s("concept.view.html", at, html + at));
  assert.match(add(long), /concept\.view\.html: open-words: \d+ words open on the screen \(aim 220 for a concept\)/);
  assert.doesNotMatch(add("<details><summary>What if it is long?</summary>" + long + "</details>"), /open-words/, "a closed block does not count");
  const short = readFileSync(join(templates, "concept.view.html"), "utf8").match(/<h2 id="in-short">[^<]*<\/h2>\s*<p>([\s\S]*?)<\/p>/)[1];
  assert.match(add('<p class="set-note" data-kind="rule"><b>Rule</b> ' + short + "</p>"), /concept\.view\.html: said-twice: /);
  assert.doesNotMatch(add('<p class="set-note" data-kind="rule"><b>Rule</b> A hotfix waits like any other change.</p>'), /said-twice/, "a new fact is fine");
});

test("v3.17: a rule card gives its Source, or Lives in of Change this gives it", () => {
  const bare = (s) => s.replace(/<p data-key="source">[\s\S]*?<\/p>/, "");
  assert.notEqual(read(mkV3(), REF), bare(read(mkV3(), REF)), "the fixture has a Source line");
  assert.doesNotMatch(run(mkV3({ change: onPage(REF, bare) })).stdout, /rule-card/);
  assert.match(run(mkV3({ change: onPage(REF, (s) => bare(s).replace(/<li data-key="lives-in">[\s\S]*?<\/li>/, "")) })).stdout, /ERROR   bil-refunds\.view\.html: .*[Ss]ource/);
});

test("v3.17: every template stays inside its open-words aim, with no legend, no type line and no closed block that is open", () => {
  for (const dir of [templates, join(templates, "small")]) {
    const json = JSON.parse(run(dir, "--allow-placeholders", "--json").stdout);
    for (const p of json.pages) if (p.openAim) assert.ok(p.open <= p.openAim, p.file + ": " + p.open + "/" + p.openAim);
    for (const f of readdirSync(dir).filter((f) => f.endsWith(".view.html"))) assert.doesNotMatch(readFileSync(join(dir, f), "utf8"), /set-legend|nav legend|set-guide|class="set-type"|<details[^>]* open/, f);
  }
});

// v4.0: a mechanism is a model, drawn from models/<id>.model.json, with no script
const { buildModel, PARTS } = await import("../.codex/skills/context-room-html-docs/scripts/models.mjs");
const GATE = { id: "gate", question: "Which refunds need a second person?", facts: { max: { value: 14, rule: "BIL-R03" } }, height: 200,
  points: { in: [34, 90], stop: [180, 90] }, canals: [["in", "paid"]],
  parts: { clerk: { is: "end", at: "in", label: "Clerk" }, limit: { is: "gate", at: [220, 90], dir: "right", label: "{max} days or less" }, paid: { is: "room", at: [410, 90], size: [110, 64], states: { no: ["Waits"], yes: ["Paid"] }, good: "yes" } },
  cases: [{ id: "early", label: "Early", path: ["in", "paid"], play: [["say", "The clerk asks."], ["set", "limit", "open"], ["go", "paid"], ["set", "paid", "yes"]], end: "Paid.", rule: "BIL-R03" },
    { id: "late", label: "Late", path: ["in", "stop"], play: [["go", "stop"], ["set", "limit", "stuck"]], end: "Refused.", rule: "BIL-R03" }] };
function withModel(model = GATE, { page = (s) => s, seen = true } = {}) {
  const dir = mkV3({ change: onPage(REF, (s) => page(s.replace('href="set.css">', 'href="set.css"><link rel="stylesheet" href="model.css">').replace('<article class="set-rule">', '<!-- model gate -->\n<!-- /model -->\n<article class="set-rule">'))) });
  cpSync(join(templates, "model.css"), join(dir, "model.css"));
  mkdirSync(join(dir, "models")); writeFileSync(join(dir, "models", "gate.model.json"), JSON.stringify(model, null, 1));
  if (seen) assert.equal(run(dir, "--seen", "gate").status, 0);
  run(dir, "--write-nav");
  return dir;
}
test("v4.0: a model is drawn on its page with no script, its first case plays, its numbers come from the rule", () => {
  const dir = withModel(), r = run(dir);
  assert.match(r.stdout, /0 errors, 0 warnings/, r.stdout);
  const page = read(dir, REF), figure = page.match(/<figure class="set-model"[\s\S]*?<\/figure>/)[0];
  assert.doesNotMatch(figure, /<script|\son[a-z]+=|xlink|#[0-9a-f]{6}\b/i);
  assert.match(figure, /id="gate-early" checked>/);
  assert.match(figure, />14 days or less</);
  assert.match(figure, /Paid\. <a class="set-nobr" href="#bil-r03">BIL-R03<\/a>/);
  assert.match(run(dir, "--write-nav").stdout, /nav written: no change/, "a second run changes nothing");
  const words = (d) => JSON.parse(run(d, "--json").stdout).pages.find((p) => p.file === REF).words;
  assert.equal(words(dir), words(mkV3()), "the text of a model is not counted twice");
  assert.match(run(dir, "--cites", "BIL-R03").stdout, /^models\/gate\.model\.json$/m);
});
test("v4.0: a rule that changes stops its models until someone reads both; a value that leaves its rule is an error", () => {
  const dir = withModel(), edit = (a, b) => editFile(dir, REF, (s) => { assert.ok(s.includes(a), a); return s.replace(a, b); });
  const card = read(dir, REF).match(/<article class="set-rule">[\s\S]*?<\/article>/)[0], why = card.match(/Why:<\/span>([^<]*)/)[1];
  edit(why, why + " And more.");
  assert.match(run(dir).stdout, /ERROR   bil-refunds\.view\.html: model-changed: BIL-R03 changed since models\/gate\.model\.json was last read/);
  assert.match(run(dir, "--seen", "gate").stdout, /models\/gate\.model\.json: read with BIL-R03/);
  assert.doesNotMatch(run(dir).stdout, /model-/);
  assert.match(run(withModel({ ...GATE, facts: { max: { value: 15, rule: "BIL-R03" } } })).stdout, /model-fact: max is 15 in models\/gate\.model\.json, and BIL-R03 does not say 15/);
  assert.match(run(withModel({ ...GATE, facts: { max: { value: 14, rule: "BIL-R99" } } })).stdout, /model-fact: models\/gate\.model\.json names BIL-R99, and no page/);
  assert.match(run(withModel(GATE, { seen: false })).stdout, /model-changed: nobody recorded/);
  assert.equal(run(dir, "--seen", "nothing").status, 2);
});
test("v4.0: model-spec, model-stale, model-css, model-number, model-size, model-rule, model-none, model-unused", () => {
  const out = (m, o) => run(withModel(m, o)).stdout, dir = withModel();
  editFile(dir, REF, (s) => s.replace(">Clerk<", ">Clark<"));
  assert.match(run(dir).stdout, /model-stale: the drawing of gate/);
  assert.match(run(dir, "--write-nav").stdout, /nav written: bil-refunds/);
  assert.match(out(GATE, { page: (s) => s.replace('<link rel="stylesheet" href="model.css">', "") }), /ERROR .*model-css/);
  assert.match(out(GATE, { page: (s) => s.replace("<!-- /model -->", "") }), /ERROR .*model-spec: model gate has no/);
  assert.match(out({ ...GATE, cases: GATE.cases.slice(0, 1) }), /ERROR .*model-spec: models\/gate\.model\.json: cases: 2 at least/);
  assert.match(out({ ...GATE, cases: [GATE.cases[0], { ...GATE.cases[1], play: [["set", "limit", "melted"]] }] }), /no such state \(shut, open, stuck\)/);
  assert.match(out({ ...GATE, cases: [GATE.cases[0], { ...GATE.cases[1], end: "Refused after 20 days." }] }), /warning .*model-number: models\/gate\.model\.json: 20 typed by hand/);
  assert.doesNotMatch(out({ ...GATE, examples: ["20"], cases: [GATE.cases[0], { ...GATE.cases[1], end: "Refused after 20 days." }] }), /model-number/);
  assert.match(out({ ...GATE, cases: [GATE.cases[0], { ...GATE.cases[1], play: [["say", words(15)]] }] }), /model-size: .*caption of 15 words/);
  assert.match(out({ ...GATE, cases: [GATE.cases[0], { ...GATE.cases[1], rule: undefined }] }), /model-rule: .*case late names no rule/);
  const more = withModel(); writeFileSync(join(more, "models", "alone.model.json"), JSON.stringify({ ...GATE, id: "alone" }));
  assert.match(run(more).stdout, /model-unused: models\/alone\.model\.json is on no page/);
  assert.match(run(mkV3({ change: onPage(INV, (s) => s.replace(/<!-- no model: [^>]*-->/, "")) })).stdout, /warning bil-invoices\.view\.html: model-none/);
});
test("v4.0: facts count ({max*2}), French labels, every part draws, a shape takes no script and no colour", () => {
  const m = buildModel({ ...GATE, cases: [{ ...GATE.cases[0], end: "{max*2} then {max+1} then {max-1}." }, GATE.cases[1]] }, "fr");
  assert.match(m.html, /28 then 15 then 13\./); assert.match(m.html, />Revoir</);
  for (const [kind, p] of Object.entries(PARTS)) { const d = p.draw({ at: [9, 9], label: "L", from: [0, 0], to: [9, 9], limit: 5, max: 10, svg: "<path d='M0 0'/>", states: { a: {}, b: {} } }, "x", "m"); assert.ok(d.front || d.top, kind); assert.ok(kind === "text" || d.states[d.start], kind); }
  const shape = (svg) => buildModel({ ...GATE, parts: { ...GATE.parts, s: { is: "shape", at: [9, 9], svg, states: { a: {} } } } }).errors;
  assert.deepEqual(shape('<path class="leaf" d="M0 0h9"/>'), []);
  for (const bad of ["<script>1</script>", '<path onclick="x"/>', '<path fill="#ff0000"/>']) assert.match(shape(bad)[0], /shape s: paths, rects and circles only/);
});

test("v4.1: the atlas starter builds alone, with no dependency, and no browser opens outside mute.mjs", () => {
  const from = join(templates, "atlas"), dir = join(mkdtempSync(join(tmpdir(), "atlas-")), "atlas");
  cpSync(from, dir, { recursive: true });
  const r = spawnSync(process.execPath, ["build.mjs"], { cwd: dir, encoding: "utf8", env: { ...process.env, ATLAS_TOOLS: "" } });
  assert.equal(r.status, 0, r.stderr);
  const page = readFileSync(join(dir, "atlas.html"), "utf8");
  assert.match(page, /The invoice book/);
  assert.doesNotMatch(page, /(?:src|href)="https?:/);
  for (const f of ["freeze.mjs", "check.mjs", "shots.mjs"]) assert.doesNotMatch(readFileSync(join(from, f), "utf8"), /\.launch\(/, f);
});
