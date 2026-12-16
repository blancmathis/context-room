#!/usr/bin/env node
// check-set.mjs: checks a set of .view.html pages against the context-room-html-docs skill.
// Usage: check-set.mjs <folder> [--json] [--text <out-folder>] [--allow-placeholders]
// Exit code 1 when there is an error. No dependency.
// Visual language (references/visuals.md): data-role and data-state values, a verb on each flow arrow,
// the word budget of each page type, empty status rows, one followed value in the steps.
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync, statSync } from "node:fs";
import { join, dirname, resolve, basename, sep } from "node:path";

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const textIdx = args.indexOf("--text");
const textOut = textIdx >= 0 ? args[textIdx + 1] : null;
const folder = args.find((a, i) => !a.startsWith("--") && (textIdx < 0 || i !== textIdx + 1));
if (!folder || !existsSync(folder)) { console.error("Usage: check-set.mjs <folder> [--json] [--text <out-folder>] [--allow-placeholders]"); process.exit(2); }
const JSON_OUT = flag("--json"), ALLOW_PH = flag("--allow-placeholders");

const TYPES = ["home", "hub", "tour", "concept", "mechanism", "decision", "troubleshooting", "glossary"];
const LABELS = {
  en: { home: "Home", inShort: "In short", check: "Check yourself", remember: "Remember", sources: "Sources of truth" },
  fr: { home: "Accueil", inShort: "En bref", check: "Testez-vous", remember: "À retenir", sources: "Sources de vérité" },
};
// block -> types where it is required ("optional" = not required)
const REQ = {
  crumb: ["hub", "tour", "concept", "mechanism", "decision", "troubleshooting", "glossary"],
  guide: ["tour", "concept", "mechanism", "decision", "troubleshooting"],
  inShort: ["home", "hub", "tour", "concept", "mechanism", "decision", "troubleshooting"],
  check: ["tour", "concept", "mechanism"],
  remember: ["tour", "concept", "mechanism", "decision"],
  sources: ["home", "hub", "tour", "concept", "mechanism", "decision", "troubleshooting"],
};
const BANNED_TITLES = ["overview", "introduction", "details", "architecture", "misc", "aperçu", "apercu", "détails"];
const BANNED_LINKS = ["here", "click here", "read more", "ici"];
// visual language: who acts, state of a fact, word budget of the main content (nav, footer and link cards are not counted)
const ROLES = ["you", "agent", "system"], STATES = ["ok", "waiting", "stopped"];
const BUDGET = { home: 180, hub: 180, tour: 320, concept: 260, mechanism: 380, decision: 290 };
const ENTRY_BUDGET = { glossary: 35, troubleshooting: 55 };
const TYPE_WORDS = { home: "home", "home page": "home", hub: "hub", tour: "tour", concept: "concept", mechanism: "mechanism", decision: "decision", troubleshooting: "troubleshooting", glossary: "glossary", accueil: "home", visite: "tour", "mécanisme": "mechanism", "décision": "decision", "dépannage": "troubleshooting", glossaire: "glossary" };
const EMPTY_ROW = /^(nothing|none|n\/a|rien|aucun|aucune|—|-)(\s|\.|$)/i;
const VISUAL_RE = /^cr-(diagram-scroll|metrics|kpi-grid|stat-strip|scorecard|progress-list|bullet-chart|gauge|ring|delta-grid|status-summary|comparison|before-after|pros-cons|decision-matrix|feature-matrix|quadrant|spectrum|ranking|benchmark|distribution|bar-chart|grouped-bars|stacked-bar|diverging-bars|lollipop-chart|dot-plot|histogram|sparkline|heatmap|waterfall|timeline|roadmap|swimlane)$/;
const KNOWN_CR = new Set("cr-actor-sequence cr-affinity-group cr-affinity-groups cr-analogy-bridge cr-analogy-link cr-analogy-row cr-analogy-side cr-answer cr-architecture-layer cr-architecture-layers cr-argument-branches cr-argument-claim cr-argument-map cr-argument-side cr-badge cr-balance-center cr-balance-side cr-bar-chart cr-bar-fill cr-bar-group cr-bar-track cr-before-after cr-benchmark cr-benchmark-row cr-benchmark-track cr-branching-decision cr-bullet cr-bullet-chart cr-bullet-track cr-callout cr-card cr-causal-chain-map cr-causal-loop cr-cause-effect cr-cause-node cr-change-arrow cr-chart-label cr-chart-row cr-claim cr-claim-evidence cr-cluster cr-cluster-map cr-cluster-tag cr-cluster-tags cr-comparison cr-concept-arrow cr-concept-context cr-concept-core cr-concept-map cr-concept-spotlight cr-correction cr-cycle cr-cycle-step cr-decision-branch cr-decision-branches cr-decision-matrix cr-decision-root cr-decision-row cr-decision-tree cr-definition-anatomy cr-definition-part cr-definition-parts cr-definition-term cr-delta cr-delta-grid cr-dependency-branch cr-dependency-branches cr-dependency-chain cr-dependency-map cr-dependency-node cr-dependency-root cr-diagram cr-diagram-boundary cr-diagram-edge cr-diagram-group cr-diagram-junction cr-diagram-lane cr-diagram-legend cr-diagram-node cr-diagram-note cr-diagram-scroll cr-distribution cr-distribution-range cr-distribution-row cr-distribution-track cr-diverging-bars cr-diverging-fill cr-diverging-row cr-diverging-side cr-dot cr-dot-plot cr-dot-row cr-dot-track cr-ecosystem-core cr-ecosystem-map cr-ecosystem-ring cr-entity cr-evidence cr-evidence-list cr-example-nonexample cr-example-side cr-feature-matrix cr-feedback-loop cr-flow cr-footer cr-funnel cr-funnel-step cr-gauge cr-gauge-head cr-gauge-track cr-grid cr-grid-3 cr-grouped-bars cr-header cr-heatmap cr-heatmap-cell cr-histogram cr-histogram-bar cr-hub cr-hub-spoke cr-hypothesis cr-hypothesis-test cr-index-group cr-influence-map cr-influence-node cr-influence-row cr-influence-sign cr-insight-ladder cr-insight-step cr-ipo cr-ipo-stage cr-kicker cr-knowledge-index cr-kpi cr-kpi-grid cr-layered-model cr-list cr-logic-chain cr-logic-node cr-lollipop-chart cr-lollipop-row cr-lollipop-track cr-loop-node cr-map-node cr-matrix-cell cr-matrix-map cr-metric cr-metrics cr-misconception cr-misconception-correction cr-model-layer cr-nested-scopes cr-option cr-overlap-center cr-overlap-circle cr-overlap-map cr-page cr-principle-stack cr-problem cr-problem-solution cr-progress cr-progress-fill cr-progress-list cr-progress-track cr-pros-cons cr-pyramid cr-pyramid-step cr-quadrant cr-quadrant-cell cr-question cr-question-answer cr-ranking cr-ranking-bar cr-reasoning-map cr-relationship-label cr-relationship-node cr-relationship-pairs cr-relationship-row cr-ring cr-roadmap cr-roadmap-grid cr-roadmap-item cr-roadmap-label cr-roadmap-lane cr-roadmap-period cr-scope cr-score cr-score-grade cr-scorecard cr-section cr-sequence-actor cr-sequence-lifeline cr-sequence-message cr-solution cr-sparkline cr-sparkline-bar cr-spectrum cr-spectrum-labels cr-spectrum-point cr-spectrum-track cr-spoke cr-stacked-bar cr-stacked-segment cr-stat cr-stat-strip cr-status cr-status-board cr-status-column cr-status-item cr-status-summary cr-step cr-swimlane cr-swimlane-item cr-swimlane-row cr-swimlane-track cr-system-core cr-system-landscape cr-system-map cr-system-side cr-table cr-table-wrap cr-taxonomy cr-taxonomy-group cr-test-evidence cr-test-side cr-test-verdict cr-timeline cr-timeline-item cr-topic-item cr-topic-items cr-topic-lane cr-topic-lanes cr-tradeoff-balance cr-tree cr-vis-label cr-vis-note cr-vis-value cr-waterfall cr-waterfall-bar".split(" "));
for (const c of ["cr-page","cr-header","cr-kicker","cr-badge","cr-section","cr-footer","cr-answer","cr-grid","cr-grid-3","cr-card","cr-option","cr-flow","cr-step","cr-list","cr-callout","cr-table-wrap","cr-table"]) KNOWN_CR.add(c);
const VOID = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
const RAW = new Set(["script", "style", "template"]);
const BLOCK = new Set("address article aside blockquote body dd details div dl dt fieldset figcaption figure footer form header hr li main nav ol p pre section summary table tbody td tfoot th thead tr ul".split(" "));

// ---- parser: small DOM, enough for well-formed pages
function parse(html) {
  const root = { tag: "#root", attrs: {}, children: [], parent: null };
  let cur = root;
  const re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|[^<]+|</gi;
  let m;
  while ((m = re.exec(html))) {
    const s = m[0];
    if (s.startsWith("<!--") || /^<!doctype/i.test(s)) continue;
    if (!m[2]) { cur.children.push({ text: s, parent: cur }); continue; }
    const tag = m[2].toLowerCase();
    if (m[1]) {
      let n = cur; while (n && n.tag !== tag) n = n.parent;
      if (n && n.parent) cur = n.parent;
      continue;
    }
    const attrs = {};
    const ar = /([^\s=/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
    let a; while ((a = ar.exec(m[3]))) attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? "";
    const node = { tag, attrs, children: [], parent: cur };
    cur.children.push(node);
    if (RAW.has(tag)) { const end = html.toLowerCase().indexOf("</" + tag, re.lastIndex); if (end < 0) break; re.lastIndex = html.indexOf(">", end) + 1 || html.length; continue; }
    if (!VOID.has(tag) && !m[3].trimEnd().endsWith("/")) cur = node;
  }
  return root;
}
const decode = (s) => s.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));
const isEl = (n) => !!n.tag;
const classes = (n) => (n.attrs.class || "").split(/\s+/).filter(Boolean);
const hasClass = (n, c) => classes(n).includes(c);
function walk(n, fn) { for (const c of n.children || []) { if (isEl(c)) { fn(c); walk(c, fn); } } }
const all = (root, pred) => { const out = []; walk(root, (n) => pred(n) && out.push(n)); return out; };
const ancestor = (n, pred) => { for (let p = n.parent; p; p = p.parent) if (p.tag && pred(p)) return p; return null; };
const textOf = (n) => n.text !== undefined ? n.text : n.children.map(textOf).join("");
const norm = (s) => decode(s).replace(/\s+/g, " ").trim();
const slug = (s) => norm(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
function visibleWords(n, inDetailsClosed = false) {
  if (n.text !== undefined) return norm(n.text) ? norm(n.text).split(" ").length : 0;
  if (n.tag === "nav") return 0;
  let total = 0;
  for (const c of n.children) {
    if (n.tag === "details" && isEl(c) && c.tag !== "summary") continue;
    total += visibleWords(c);
  }
  return total;
}
const textNoLinks = (n) => n.text !== undefined ? n.text : n.tag === "a" ? "" : n.children.map(textNoLinks).join("");
const wordCount = (s) => norm(s) ? norm(s).split(" ").length : 0;
// a line that only sends the reader to a page ("Explained in: <a>"): route words, not content
const isRoute = (n) => n.tag === "p" && all(n, (x) => x.tag === "a").length > 0 && wordCount(textNoLinks(n)) <= 3;
// words of the main content: no nav, no footer, no link cards, no route line, no closed details body
function contentWords(n) {
  if (n.text !== undefined) return wordCount(n.text);
  if (n.tag === "nav" || n.tag === "footer" || hasClass(n, "set-links") || isRoute(n)) return 0;
  let total = 0;
  for (const c of n.children) { if (n.tag === "details" && isEl(c) && c.tag !== "summary") continue; total += contentWords(c); }
  return total;
}
// text as an agent receives it (documentation.mjs searchableHtml)
function extractText(root) {
  let out = "";
  const go = (n) => {
    if (n.text !== undefined) { out += decode(n.text); return; }
    if (n.tag && /^h[1-6]$/.test(n.tag)) { out += "\n# "; n.children.forEach(go); out += "\n"; return; }
    if (n.tag === "a" && (n.attrs.href !== undefined || n.attrs["data-cr-document"])) {
      n.children.forEach(go);
      const h = (n.attrs.href || "").trim(), cr = n.attrs["data-cr-document"];
      out += " [-> " + ((!h || h === "#") && cr ? "cr://" + cr : h) + "]";
      return;
    }
    n.children.forEach(go);
    out += BLOCK.has(n.tag) ? "\n" : " ";
  };
  go(root);
  return out.split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n") + "\n";
}

// ---- load pages
const dir = resolve(folder);
const files = readdirSync(dir).filter((f) => f.endsWith(".view.html")).sort();
const pages = new Map();
for (const f of files) {
  const raw = readFileSync(join(dir, f), "utf8");
  const root = parse(raw);
  const ids = new Set(); all(root, (n) => n.attrs.id !== undefined || n.attrs.name !== undefined).forEach((n) => { if (n.attrs.id !== undefined) ids.add(n.attrs.id); if (n.tag === "a" && n.attrs.name) ids.add(n.attrs.name); });
  pages.set(f, { f, raw, root, ids, errors: [], warnings: [], links: [], linkInfo: [] });
}
const err = (p, m) => p.errors.push(m);
const warn = (p, m) => p.warnings.push(m);
const hasPh = (s) => s.includes("{{");
const seenMeta = new Map();

for (const p of pages.values()) {
  const { raw, root } = p;
  const bytes = Buffer.byteLength(raw);
  p.bytes = bytes;
  if (bytes > 750000) err(p, "file over 750 000 bytes (the reader refuses it)");
  if (bytes > 40000) warn(p, "page over 40 000 bytes");
  if (!ALLOW_PH && raw.includes("{{")) err(p, "placeholder {{ left in the page");

  // metadata
  const meta = raw.match(/^\s*<!doctype html>\s*<!--([\s\S]*?)-->/i);
  const idm = meta && meta[1].match(/context_room:\s*[\s\S]*?\bid:\s*([^\s#]+)/);
  if (!idm) err(p, "metadata comment with context_room.id missing after the doctype");
  else if (seenMeta.has(idm[1])) err(p, "duplicate context_room.id " + idm[1] + " (also in " + seenMeta.get(idm[1]) + ")");
  else seenMeta.set(idm[1], p.f);

  const html = all(root, (n) => n.tag === "html")[0];
  const lang = ((html && html.attrs.lang) || "").toLowerCase().startsWith("fr") ? "fr" : "en";
  if (!html || !html.attrs.lang) warn(p, "<html lang> missing: English labels assumed");
  const L = LABELS[lang];

  const h1s = all(root, (n) => n.tag === "h1");
  if (h1s.length !== 1) err(p, "expected exactly one h1, found " + h1s.length);

  const main = all(root, (n) => n.tag === "main" && hasClass(n, "cr-page"))[0];
  let type = null;
  if (!main) err(p, "main.cr-page missing");
  else if (!main.attrs["data-page-type"]) err(p, "data-page-type missing on main");
  else if (!TYPES.includes(main.attrs["data-page-type"])) err(p, "unknown data-page-type " + main.attrs["data-page-type"]);
  else type = main.attrs["data-page-type"];
  p.type = type || "?";
  if (meta && !/depends_on:\s*(\n\s*-\s*\S|\[\s*\S)/.test(meta[1])) warn(p, "no depends_on owner in the metadata");

  // headings
  const heads = all(root, (n) => /^h[1-3]$/.test(n.tag));
  const idsSeen = new Set();
  for (const h of heads) {
    const t = norm(textOf(h));
    if (BANNED_TITLES.includes(t.toLowerCase())) warn(p, "banned title: " + t);
    if (h.tag === "h1") continue;
    const id = h.attrs.id;
    if (!id) { if (h.tag === "h2") err(p, 'h2 "' + t + '" has no id'); continue; }
    if (idsSeen.has(id)) err(p, "duplicate id " + id); idsSeen.add(id);
    if (!(hasPh(t) || hasPh(id)) && id !== slug(t)) warn(p, "id " + id + " differs from the slug of its text (" + slug(t) + ")");
  }
  const dupOther = new Map();
  all(root, (n) => n.attrs.id).forEach((n) => { if (/^h[1-3]$/.test(n.tag)) return; if (dupOther.has(n.attrs.id) || idsSeen.has(n.attrs.id)) err(p, "duplicate id " + n.attrs.id); dupOther.set(n.attrs.id, 1); });

  // blocks
  const h2 = (label) => all(root, (n) => n.tag === "h2" && norm(textOf(n)) === label)[0];
  const need = (block, ok, what) => { if (type && REQ[block].includes(type) && !ok) err(p, "required block missing: " + what); };
  const crumb = all(root, (n) => n.tag === "nav" && hasClass(n, "set-crumb"))[0];
  need("crumb", crumb && all(crumb, (n) => n.attrs["aria-current"] === "page").length, "breadcrumb (nav.set-crumb with aria-current)");
  if (crumb && p.f !== "index.view.html" && !all(crumb, (n) => n.tag === "a" && /^index\.view\.html/.test(n.attrs.href || "")).length) err(p, "breadcrumb has no link to index.view.html");
  const header = all(root, (n) => n.tag === "header" && hasClass(n, "cr-header"))[0];
  const h1 = h1s[0];
  let question = false;
  if (h1 && h1.parent) { const sib = h1.parent.children.filter(isEl); const i = sib.indexOf(h1); question = !!(sib[i + 1] && sib[i + 1].tag === "p"); }
  if (!question) err(p, "no question (p) right under the h1");
  need("guide", all(root, (n) => hasClass(n, "set-guide")).length, "guide line (.set-guide)");
  need("inShort", h2(L.inShort), '"' + L.inShort + '"');
  const checkH = h2(L.check);
  need("check", checkH, '"' + L.check + '"');
  need("remember", h2(L.remember), '"' + L.remember + '"');
  const srcH = h2(L.sources);
  need("sources", srcH && ancestor(srcH, (n) => n.tag === "footer"), '"' + L.sources + '" in the page footer (footer.set-foot)');
  for (const f of all(root, (n) => n.tag === "footer" && hasClass(n, "cr-footer"))) if (all(f, (n) => /^(h[1-6]|ul|ol|nav|details)$/.test(n.tag)).length) warn(p, "footer.cr-footer is one flex row in the reader: use footer.set-foot for a footer that holds blocks");
  for (const lab of [L.inShort, L.check, L.remember, L.sources]) { const h = h2(lab); if (h && ancestor(h, (n) => n.tag === "details")) warn(p, "fixed block inside <details>: " + lab); }
  if (checkH) { const sec = checkH.parent; const q = all(sec, (n) => n.tag === "summary").length; if (q < 2) warn(p, "fewer than 2 questions in " + L.check); }
  const pager = all(root, (n) => n.tag === "nav" && hasClass(n, "set-pager"))[0];
  p.pager = pager; p.guide = all(root, (n) => hasClass(n, "set-guide"))[0];
  if (type) {
    const rels = pager ? all(pager, (n) => n.tag === "a").map((a) => a.attrs.rel) : [];
    const wantRels = type === "home" || type === "hub" ? ["next"] : type === "glossary" ? ["up"] : ["up", "next"];
    if (!pager) err(p, "pager (nav.set-pager) missing");
    else for (const r of wantRels) if (!rels.includes(r)) err(p, "pager link rel=" + r + " missing");
    const hrefOf = (r) => { const a = pager && all(pager, (n) => n.tag === "a" && n.attrs.rel === r)[0]; return a ? (a.attrs.href || "").split("#")[0] : null; };
    if (hrefOf("prev") && hrefOf("prev") === hrefOf("up")) warn(p, "Previous and Up go to the same page (" + hrefOf("prev") + "): keep Up only");
  }

  // classes
  const unknown = new Set();
  all(root, (n) => classes(n).length).forEach((n) => classes(n).forEach((c) => { if (c.startsWith("cr-") && !KNOWN_CR.has(c)) unknown.add(c); }));
  if (unknown.size) warn(p, "unknown cr- class (not in the guide): " + [...unknown].join(", "));

  // images
  for (const im of all(root, (n) => n.tag === "img")) if (!/^data:/i.test(im.attrs.src || "")) err(p, "<img> src is not a data: URI");

  // stylesheet: the reader puts a relative one inline
  const sheets = all(root, (n) => n.tag === "link" && /stylesheet/i.test(n.attrs.rel || ""));
  if (!sheets.length) warn(p, 'no <link rel="stylesheet" href="set.css">');
  for (const s of sheets) { const h = (s.attrs.href || "").trim(); if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(h)) err(p, "stylesheet " + h + " is not a relative file"); else if (!h || !existsSync(resolve(dir, h))) err(p, "stylesheet not found: " + h); }

  // links
  for (const a of all(root, (n) => n.tag === "a" && n.attrs.href !== undefined)) {
    const href = a.attrs.href.trim();
    const t = norm(textOf(a)).toLowerCase();
    if (BANNED_LINKS.includes(t)) warn(p, 'link text "' + t + '"');
    p.links.push(href);
    p.linkInfo.push({ href, text: norm(textOf(a)), a });
    if (ALLOW_PH && hasPh(href)) continue;
    if (/^(https?:|mailto:)/i.test(href)) { err(p, "external link " + href + " (name the source in text)"); continue; }
    if (/^cr:\/\//i.test(href) || /^[a-z][a-z0-9+.-]*:/i.test(href)) continue;
    const [path, frag] = href.split("#");
    let target = p;
    if (path) {
      const abs = resolve(dir, path);
      if (!existsSync(abs) || !statSync(abs).isFile()) {
        if (abs.startsWith(dir + sep)) err(p, "link to a missing file: " + href);
        else warn(p, "link to a file outside the set is absent here: " + href + " (check the set in its place in the project)");
        continue;
      }
      target = pages.get(basename(abs)) && dirname(abs) === dir ? pages.get(basename(abs)) : null;
    }
    if (frag && target && !target.ids.has(decodeURIComponent(frag))) err(p, "anchor not found: " + href);
  }
  for (const para of all(root, (n) => n.tag === "p")) if (all(para, (n) => n.tag === "a").length > 3) { warn(p, "more than 3 links in one paragraph"); break; }

  // visuals
  const visuals = [];
  const findVis = (n) => { for (const c of n.children) { if (!isEl(c)) continue; if (classes(c).some((k) => VISUAL_RE.test(k) || k === "set-wire")) visuals.push(c); else findVis(c); } };
  findVis(root);
  p.visuals = visuals.length;
  if (visuals.length > 3) warn(p, visuals.length + " visuals (limit 3)");
  for (const v of visuals) {
    const nodes = all(v, (n) => classes(n).includes("cr-diagram-node")).length;
    if (nodes > 12) warn(p, "diagram with " + nodes + " nodes (limit 12)");
    const sib = v.parent.children.filter((c) => isEl(c));
    const i = sib.indexOf(v);
    if (!(sib[i - 1] && sib[i - 1].tag === "p") || !(sib[i + 1] && sib[i + 1].tag === "p")) warn(p, "visual without a <p> before and after");
  }

  // visual language: roles, states, flow verbs, status rows, followed value
  const label = (n) => norm(textOf(all(n, (x) => x.tag === "strong")[0] || n)).slice(0, 30);
  const badRole = new Set(), badState = new Set();
  all(root, (n) => n.attrs["data-role"] !== undefined && !ROLES.includes(n.attrs["data-role"])).forEach((n) => badRole.add(n.attrs["data-role"]));
  all(root, (n) => n.attrs["data-state"] !== undefined && !STATES.includes(n.attrs["data-state"])).forEach((n) => badState.add(n.attrs["data-state"]));
  for (const v of badRole) err(p, 'unknown data-role "' + v + '" (use ' + ROLES.join(", ") + ")");
  for (const v of badState) err(p, 'unknown data-state "' + v + '" (use ' + STATES.join(", ") + ")");
  for (const fl of all(root, (n) => hasClass(n, "set-flow"))) {
    const kids = fl.children.filter(isEl);
    kids.forEach((k, i) => {
      if (hasClass(k, "set-node") && kids[i + 1] && hasClass(kids[i + 1], "set-node")) err(p, 'flow: no verb (.set-verb) between "' + label(k) + '" and "' + label(kids[i + 1]) + '"');
      if (hasClass(k, "set-verb") && !norm(textOf(k))) err(p, "flow: an arrow (.set-verb) has no verb");
    });
  }
  for (const li of all(root, (n) => n.tag === "li" && n.parent && hasClass(n.parent, "set-status"))) {
    const head = li.children.filter(isEl)[0];
    const name = head && head.tag === "b" ? norm(textOf(head)) : "";
    const rest = norm(textOf(li)).slice(name.length).trim();
    if (!rest || EMPTY_ROW.test(rest)) warn(p, "empty status row (" + (name || "no word") + "): remove the row");
  }
  for (const ol of all(root, (n) => hasClass(n, "set-steps"))) {
    let last = null, run = 0, told = false;
    for (const li of ol.children.filter((c) => isEl(c) && c.tag === "li")) {
      const v = all(li, (n) => hasClass(n, "set-val"))[0];
      const t = v ? norm(textOf(v)) : null;
      run = t && t === last ? run + 1 : t ? 1 : 0; last = t;
      if (run > 2 && !told) { warn(p, 'value "' + t + '" repeated on more than 2 steps in a row: show a value only where it changes'); told = true; }
    }
  }

  // words
  p.words = visibleWords(root);
  p.content = contentWords(main || root);
  if (type && BUDGET[type] && p.content > BUDGET[type]) warn(p, "main content " + p.content + " words (budget for " + type + ": " + BUDGET[type] + "): move a fact to another page or into details, do not delete it");
  if (type && ENTRY_BUDGET[type]) for (const it of all(root, (n) => n.attrs["data-cr-item"] !== undefined)) {
    const w = contentWords(it);
    if (w > ENTRY_BUDGET[type]) warn(p, 'entry "' + norm(textOf(all(it, (n) => /^h[2-4]$/.test(n.tag))[0] || it)).slice(0, 40) + '" has ' + w + " words (budget per " + type + " entry: " + ENTRY_BUDGET[type] + ")");
  }
  // lookup pages are not read from top to bottom: entries are limited, not words
  if (type === "glossary" || type === "troubleshooting") { const items = all(root, (n) => n.attrs["data-cr-item"] !== undefined).length || all(root, (n) => n.tag === "h3").length; if (items > 40) warn(p, items + " entries (limit 40): split by area"); }
  else if (p.words > 1200) err(p, "visible words " + p.words + " (error above 1 200)");
  else if (p.words > 900) warn(p, "visible words " + p.words + " (warning above 900)");
}

// ---- set-level checks: reading time, main path, announced time and type, pager symmetry, diagrams, glossary
const setPage = (p, href) => {
  const path = href.split("#")[0];
  if (!path || hasPh(path) || /^[a-z][a-z0-9+.-]*:/i.test(path)) return null;
  const abs = resolve(dir, path);
  return dirname(abs) === dir ? pages.get(basename(abs)) || null : null;
};
const relLink = (p, rel) => p.pager ? all(p.pager, (n) => n.tag === "a" && n.attrs.rel === rel)[0] : undefined;
for (const p of pages.values()) p.min = Math.max(1, Math.ceil(p.words / 200 + 0.5 * p.visuals - 1e-9));
// main path: the chain of rel=next from the home page (the glossary is not counted)
const chain = [];
{
  let cur = pages.get("index.view.html");
  const seen = new Set();
  while (cur && !seen.has(cur.f)) { seen.add(cur.f); chain.push(cur); const nx = relLink(cur, "next"); cur = nx ? setPage(cur, nx.attrs.href || "") : null; }
}
const counted = chain.filter((c) => c.type !== "glossary");
counted.forEach((c, i) => { c.path = (i + 1) + "/" + counted.length; });
for (const p of pages.values()) {
  const g = p.guide;
  if (!g || p.type === "glossary") continue;
  const own = norm(textNoLinks(g));
  if (ALLOW_PH && hasPh(own)) continue;
  const m = own.match(/(\d+)\s*min\b/i);
  if (m && +m[1] !== p.min) warn(p, "guide line says " + m[1] + " min, computed " + p.min + " min");
  const label = /Main path|Parcours principal/i.test(own);
  const nums = own.match(/(?:Main path|Parcours principal)\s*:\s*(?:page|step|étape|etape)\s+(\d+)\s+(?:of|sur)\s+(\d+)/i);
  if (/(?:Main path|Parcours principal)\s*:\s*(?:step|étape|etape)\b/i.test(own)) warn(p, 'guide line says "step" for the main path: say "page" (steps belong to the tour)');
  if (p.path) {
    if (!label) warn(p, "page " + p.path.replace("/", " of ") + " of the main path: guide line has no Main path label");
    else if (nums && (nums[1] + "/" + nums[2]) !== p.path) warn(p, "guide line says page " + nums[1] + " of " + nums[2] + ", computed page " + p.path.replace("/", " of "));
  } else if (label) warn(p, "guide line has a Main path label, but the page is not on the chain of Next links from index.view.html");
}
for (const p of pages.values()) {
  for (const { href, text, a } of p.linkInfo) {
    const t = setPage(p, href);
    if (!t || (ALLOW_PH && hasPh(text))) continue;
    // three forms: "Name (type, N min)", a link card (.set-type badge, then "N min"), a pager line ("Next · Type · N min")
    let saidType = null, saidMin = null;
    const m = text.match(/\(([a-zà-ÿ ]+?),\s*(\d+)\s*min\)\s*$/i);
    const badge = all(a, (n) => hasClass(n, "set-type"))[0], small = all(a, (n) => n.tag === "small")[0];
    if (m) { saidType = m[1]; saidMin = m[2]; }
    else if (hasClass(a, "set-link") && badge) { saidType = norm(textOf(badge)); const mm = norm(textOf(badge.parent)).match(/(\d+)\s*min\b/i); saidMin = mm && mm[1]; }
    else if (small) { const parts = norm(textOf(small)).split("·").map((s) => s.trim()); saidType = parts.find((s) => TYPE_WORDS[s.toLowerCase()]) || null; const mm = parts.find((s) => /^\d+\s*min$/i.test(s)); saidMin = mm ? mm.match(/\d+/)[0] : null; }
    const ty = saidType && TYPE_WORDS[saidType.toLowerCase()];
    if (!ty) continue;
    if (ty !== t.type) warn(p, "link to " + t.f + " says type " + ty + ", the page is " + t.type);
    if (saidMin && +saidMin !== t.min) warn(p, "link to " + t.f + " says " + saidMin + " min, computed " + t.min + " min");
  }
  // Previous: needed when the page before on the main path is not the Up target
  if (p.pager && p.path && !relLink(p, "prev")) {
    const before = chain[chain.indexOf(p) - 1], upL = relLink(p, "up");
    const upT = upL && setPage(p, upL.attrs.href || "");
    if (before && before !== upT) warn(p, "pager has no rel=prev (the page before on the main path is " + before.f + ")");
  }
  const nx = relLink(p, "next");
  const b = nx && setPage(p, nx.attrs.href || "");
  if (b && b.f !== "index.view.html" && b.type !== "home" && b.type !== "glossary") {
    const pv = relLink(b, "prev"), upB = relLink(b, "up");
    if (!(pv && hasPh(pv.attrs.href || ""))) {
      // a page with no Previous goes back through Up (Previous = Up gives one link only)
      const back = pv ? setPage(b, pv.attrs.href || "") : upB ? setPage(b, upB.attrs.href || "") : null;
      if (!back || back.f !== p.f) warn(p, "Next goes to " + b.f + ", whose " + (pv ? "Previous" : "only link back (Up)") + " goes to " + (back ? back.f : "nothing") + " (expected " + p.f + ")");
    }
  }
  if (p.type === "glossary") {
    for (const h of all(p.root, (n) => n.tag === "h3" && n.attrs.id)) {
      const id = h.attrs.id;
      if (ALLOW_PH && hasPh(id)) continue;
      const linked = [...pages.values()].some((q) => q !== p && q.linkInfo.some((l) => setPage(q, l.href) === p && l.href.includes("#") && decodeURIComponent(l.href.split("#")[1]) === id));
      if (!linked) warn(p, "glossary entry " + id + " has no link from another page");
    }
  }
  // diagrams: 12 columns, no overlap
  const num = (style, k) => { const mm = style.match(new RegExp("--" + k + "\\s*:\\s*(\\d+)")); return mm ? +mm[1] : null; };
  const CELL = /^cr-diagram-(node|edge|lane|group|boundary)$/;
  for (const d of all(p.root, (n) => hasClass(n, "cr-diagram"))) {
    const cells = [];
    for (const c of all(d, (n) => classes(n).some((k) => CELL.test(k)))) {
      const style = c.attrs.style || "";
      if (ALLOW_PH && hasPh(style)) continue;
      const kind = classes(c).map((k) => k.match(CELL)).find(Boolean)[1];
      const bg = kind !== "node" && kind !== "edge";
      const col = num(style, "col") ?? (bg ? 1 : null), row = num(style, "row") ?? (bg ? 1 : null);
      const span = num(style, "span") ?? (kind === "node" ? 3 : kind === "edge" ? 1 : 12), rows = num(style, "rows") ?? 1;
      const label = norm(textOf(c));
      const title = kind === "node" ? all(c, (n) => n.tag === "strong")[0] : null;
      const name = kind + ' "' + (title ? norm(textOf(title)) : label).slice(0, 30) + '"';
      if (kind === "node" && (col === null || row === null)) { warn(p, "diagram " + name + " has no --col or no --row: it is left out of the overlap check"); continue; }
      if (col === null || row === null) continue;
      cells.push({ kind, name, label, col, row, span, rows, dir: c.attrs["data-dir"] });
    }
    const hit = (a, c) => a.col <= c.col + c.span - 1 && c.col <= a.col + a.span - 1 && a.row <= c.row + c.rows - 1 && c.row <= a.row + a.rows - 1;
    const place = (c) => "col " + c.col + ", row " + c.row;
    for (const c of cells) {
      if (c.col + c.span - 1 > 12) warn(p, "diagram " + c.name + " ends at column " + (c.col + c.span - 1) + " (" + place(c) + ", span " + c.span + "): columns after 12 have no width");
      if (c.kind === "node" && c.span < 2) warn(p, "diagram " + c.name + " has span " + c.span + " (" + place(c) + "): use 3, or 2 for short words");
      if (c.kind === "edge" && c.dir === "h" && c.label.length > 8 * c.span && !(ALLOW_PH && hasPh(c.label))) warn(p, "diagram edge label " + c.label.length + " characters (" + place(c) + ", span " + c.span + "): fits " + 8 * c.span);
    }
    const nodes = cells.filter((c) => c.kind === "node");
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) if (hit(nodes[i], nodes[j])) err(p, "diagram nodes overlap: " + nodes[i].name + " (" + place(nodes[i]) + ") and " + nodes[j].name + " (" + place(nodes[j]) + ")");
    for (const e of cells.filter((c) => c.kind === "edge")) for (const n of nodes) if (hit(e, n)) warn(p, "diagram edge (" + place(e) + ") touches " + n.name + " (" + place(n) + ")");
  }
}

// ---- reachability and clicks from the home page
const home = pages.get("index.view.html");
const dist = new Map();
if (!home) { for (const p of pages.values()) p.errors.push("no index.view.html in the folder"); }
else {
  dist.set(home.f, 0);
  const q = [home.f];
  while (q.length) {
    const f = q.shift();
    for (const href of pages.get(f).links) {
      const path = href.split("#")[0];
      if (!path || hasPh(path)) continue;
      const t = basename(path);
      if (pages.has(t) && dirname(resolve(dir, path)) === dir && !dist.has(t)) { dist.set(t, dist.get(f) + 1); q.push(t); }
    }
  }
  for (const p of pages.values()) {
    p.clicks = dist.has(p.f) ? dist.get(p.f) : null;
    if (p.clicks === null) err(p, "page not reachable from index.view.html");
    else if (p.clicks > 2) warn(p, p.clicks + " clicks from home (limit 2)");
  }
}

// ---- --text
if (textOut) {
  mkdirSync(textOut, { recursive: true });
  for (const p of pages.values()) writeFileSync(join(textOut, p.f.replace(/\.html$/, "") + ".txt"), extractText(p.root));
}

// ---- report
const totalBytes = [...pages.values()].reduce((s, p) => s + p.bytes, 0);
const setWarn = [];
if (pages.size > 25) setWarn.push("set has " + pages.size + " pages (limit 25)");
if (totalBytes > 500000) setWarn.push("set is " + totalBytes + " bytes (limit 500 000)");
const errorCount = [...pages.values()].reduce((s, p) => s + p.errors.length, 0);
if (JSON_OUT) {
  console.log(JSON.stringify({ folder: dir, pages: [...pages.values()].map((p) => ({ file: p.f, type: p.type, words: p.words, content: p.content, min: p.min, path: p.path ?? null, visuals: p.visuals, clicks: p.clicks ?? null, bytes: p.bytes, errors: p.errors, warnings: p.warnings })), setWarnings: setWarn, errors: errorCount }, null, 2));
} else {
  const pad = (s, n) => String(s).padEnd(n);
  console.log(pad("page", 30) + pad("type", 16) + pad("words", 7) + pad("min", 5) + pad("visuals", 9) + pad("clicks", 8) + pad("path", 7) + pad("errors", 8) + "warnings");
  for (const p of pages.values()) console.log(pad(p.f, 30) + pad(p.type, 16) + pad(p.words, 7) + pad(p.min, 5) + pad(p.visuals, 9) + pad(p.clicks ?? "-", 8) + pad(p.path ?? "-", 7) + pad(p.errors.length, 8) + p.warnings.length);
  for (const p of pages.values()) { for (const e of p.errors) console.log("ERROR   " + p.f + ": " + e); for (const w of p.warnings) console.log("warning " + p.f + ": " + w); }
  for (const w of setWarn) console.log("warning set: " + w);
  console.log("\nSet: " + pages.size + " pages, " + totalBytes + " bytes, " + errorCount + " errors, " + ([...pages.values()].reduce((s, p) => s + p.warnings.length, 0) + setWarn.length) + " warnings");
}
process.exit(errorCount ? 1 : 0);
