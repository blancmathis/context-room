import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const skill = join(dirname(fileURLToPath(import.meta.url)), "..", ".codex", "skills", "context-room-html-docs");
const checker = join(skill, "scripts", "check-set.mjs");
const templates = join(skill, "templates");
const run = (...a) => spawnSync(process.execPath, [checker, ...a], { encoding: "utf8" });

test("the templates pass with placeholders allowed", () => {
  const r = run(templates, "--allow-placeholders");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /7 pages/);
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
    .replace('<a rel="up" href="index.view.html">', '<a rel="up" href="tour.view.html#no-such-anchor">'));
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
  assert.equal(readdirSync(out).length, 7);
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
  assert.match(bad.stdout, /ERROR   a\.view\.html: unknown data-role "room" \(use you, agent, system\)/);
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
