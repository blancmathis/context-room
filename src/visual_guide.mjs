import { VISUAL_DOCUMENT_PATTERNS } from "./context_room.mjs";
import { VISUAL_PATTERN_EXAMPLES } from "./visual_pattern_examples.mjs";

// What an agent in any project needs to write a visual HTML document that Context Room
// renders: when to choose HTML, the rules, a page skeleton, and the cr-* patterns.
// Deterministic; the same for every project.
export const VISUAL_GUIDE_CHOOSE = Object.freeze([
  "Write Markdown by default.",
  "Choose HTML only when several relationships, branches, actors, states, boundaries or layers are easier to follow spatially.",
  "Do not diagram a simple idea: with fewer than three meaningful relationships, write prose, bullets or a short comparison.",
  "Each visual answers one explicit question, stated in a sentence before it.",
  "Use metrics and charts only for genuinely quantitative questions.",
]);

export const VISUAL_GUIDE_RULES = Object.freeze([
  "Write semantic HTML with cr-* classes. Context Room injects their styles in the reader and in the review.",
  "Keep the explanation readable without JavaScript. No external resources or copied theme CSS. The reader and the visual diff keep scripts off.",
  "For a custom simulation, put CSS in <style> and JavaScript in an inline <script> at the end of the body. After local or Shared acceptance, choose Run JavaScript in the local Hub. This opens a fresh, isolated copy with the active theme. Use its own DOM and embedded data. No external scripts, imports, fetch, parent access or saved state. The reader's data-cr-* controls stay in the reader.",
  'Example: <p>Each turn adds 200 ms. Three turns take 600 ms.</p><label>Turns <input id="turns" type="range" min="1" max="6" value="3"></label> <output id="time" for="turns">600 ms</output><script>const turns = document.getElementById("turns"); turns.addEventListener("input", () => { document.getElementById("time").value = turns.valueAsNumber * 200 + " ms"; });</script>',
  'Link to <h2 id="mews"> with href="#mews" or href="reservations.html#mews". Keep every panel and list item in the HTML.',
  'Inside <section data-cr-list>, add <input type="search" data-cr-search aria-label="Search">, <button data-cr-filter="voice">Voice</button> and <article data-cr-item="voice edge">…</article>. Search ignores accents and case. All selected tags must match. Optional <p data-cr-empty hidden>No results</p>.',
  'Use <button data-cr-copy="cmd">Copy</button> with a visible <code id="cmd"> or <pre id="cmd">. Only displayed text is copied.',
  'Use <div data-cr-tabs aria-label="Views"><button aria-controls="plan">Plan</button><button aria-controls="log">Log</button></div> followed by <section id="plan">…</section> and <section id="log">…</section>. Arrow keys, Home and End switch panels. The choice lasts for this browser tab.',
  "Keep the meaning in text: headings, short labels, one sentence before and after each visual. Agents read the extracted text, not the markup.",
  "Use <details> for secondary detail. Never require hover or animation.",
  "Keep the screen calm. No coloured bar on the left edge of a block: a tint, a dot or nothing. Delete the line that repeats its title or its picture. Plain words. No <details> inside a <details>. In a list the normal state is silent: mark only the exception. A row that leads somewhere is one link. Give each image its width and height. Then look at the page once more and delete again, never a fact.",
  "Wrap a diagram in <div class=\"cr-diagram-scroll\" tabindex=\"0\">. Place nodes with --col, --row, --span and --rows; link them with .cr-diagram-edge[data-dir=\"h\"|\"v\"] and name each relationship that is not obvious.",
  "Node kinds: data-kind=\"external|state|decision|event|store\". Tones: data-tone=\"accent|positive|warning|negative\".",
]);

export const VISUAL_GUIDE_PAGE = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Title</title></head>
<body>
<main class="cr-page">
  <header class="cr-header"><div><p class="cr-kicker">Area</p><h1>Title</h1><p>The question this page answers.</p></div></header>
  <section>
    <h2>Section</h2>
    <p>One sentence that says what the visual shows.</p>
    <!-- one cr-* pattern: context-room docs visual-guide --pattern <id> -->
    <p>One sentence on what to conclude.</p>
  </section>
</main>
</body>
</html>`;

const DIAGRAM_GROUP = "diagram";

export function visualGuide({ pattern = "" } = {}) {
  const patterns = VISUAL_DOCUMENT_PATTERNS.map(({ id, className, group }) => ({
    id, className, group, title: VISUAL_PATTERN_EXAMPLES[id]?.title || id, purpose: VISUAL_PATTERN_EXAMPLES[id]?.purpose || "",
  }));
  const guide = { schemaVersion: "context-room.visual-guide/1", choose: VISUAL_GUIDE_CHOOSE, rules: VISUAL_GUIDE_RULES, page: VISUAL_GUIDE_PAGE, patterns };
  if (!pattern) return guide;
  const selected = patterns.find((entry) => entry.id === pattern || entry.className === pattern);
  if (!selected) throw Object.assign(new Error(`Unknown visual pattern: ${pattern}. Run docs visual-guide for the list.`), { code: "visual_pattern_unknown" });
  const html = VISUAL_PATTERN_EXAMPLES[selected.id].example;
  return { ...guide, example: { ...selected,
    html: selected.group === DIAGRAM_GROUP ? `<div class="cr-diagram-scroll" tabindex="0">\n  ${html}\n</div>` : html } };
}

export function renderVisualGuide(guide) {
  if (guide.example) return `${guide.example.title} (${guide.example.className}): ${guide.example.purpose}\n\n${guide.example.html}\n`;
  const groups = new Map();
  for (const entry of guide.patterns) {
    if (!groups.has(entry.group)) groups.set(entry.group, []);
    groups.get(entry.group).push(`  ${entry.id} (${entry.className}): ${entry.purpose}`);
  }
  return [
    "Visual HTML documents", "", "Choose", ...guide.choose.map((line) => `- ${line}`), "",
    "Rules", ...guide.rules.map((line) => `- ${line}`), "", "Page", guide.page, "",
    `Patterns (${guide.patterns.length}). Print one example: context-room docs visual-guide --pattern <id>`,
    ...[...groups].flatMap(([group, lines]) => [`${group}`, ...lines]),
  ].join("\n") + "\n";
}
