/** The one Markdown renderer of Context Room, for the classic page and the new one (/?ui=juice).
 * It works line by line: every source line gives one element that carries `data-line-index` (from 0) and
 * `data-line-number` (from 1), and the Markdown signs stay in the text. Editing, review and conversations rely on it.
 *
 * The host gives four functions:
 *   escapeHtml(text)
 *   currentDocumentDirectory()    folder of the document being read, "" at the root of the project
 *   isKnownContextRoomFile(path)  true when the project has this file: only then a path becomes a link
 *   docLinkCheck(target)          for a link to a file that is not known: "missing", "unchecked" (label only) or "" (source link)
 *
 * The functions keep no indent and call nothing outside: the classic page (app.mjs) reads this file and writes the text
 * between the two region marks in its own script, with host functions of the same names.
 */
export function createMarkdownRenderer({ escapeHtml, currentDocumentDirectory, isKnownContextRoomFile, docLinkCheck }) {
// #region renderer
function usePlainTextSurface(filePath, text) {
  const value = String(text || "");
  return !String(filePath || "").toLowerCase().endsWith(".md") || value.length > 120_000 || value.split("\n", 2_501).length > 2_500;
}

// Large Markdown stays rendered for reading, one section per H1/H2; the browser skips off-screen sections.
function useSectionedMarkdownView(filePath, text) {
  const value = String(text || "");
  return String(filePath || "").toLowerCase().endsWith(".md") && value.length <= 2_000_000 && value.split("\n", 40_001).length <= 40_000;
}

function markdownHeadingPlainText(text) {
  return String(text || "").replace(/\x60([^\x60]*)\x60/g, "$1").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_~]/g, "").trim();
}

// GitHub-style anchor: lowercase, punctuation dropped, spaces become hyphens.
function markdownHeadingSlug(text) {
  return markdownHeadingPlainText(text).toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
}

function markdownFrontmatterEnd(lines) {
  if (lines[0]?.trim() !== "---") return -1;
  for (let index = 1; index < Math.min(lines.length, 200); index += 1) {
    const trimmed = lines[index].trim();
    if (trimmed === "---" || trimmed === "...") return lines.slice(1, index).some((line) => /^[A-Za-z0-9_-]+\s*:/.test(line)) ? index : -1;
  }
  return -1;
}

// Headings outside front matter and code fences, with anchors made unique in document order.
function markdownOutline(text) {
  const lines = String(text || "").split("\n");
  const used = new Map();
  const headings = [];
  let inFence = false;
  for (let index = markdownFrontmatterEnd(lines) + 1; index < lines.length; index += 1) {
    if (/^\s*(\x60{3}|~~~)/.test(lines[index])) {
      inFence = !inFence;
      continue;
    }
    const heading = !inFence && lines[index].match(/^(\s{0,3})(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (!heading) continue;
    const base = markdownHeadingSlug(heading[3]) || "section";
    const count = used.get(base) || 0;
    used.set(base, count + 1);
    headings.push({ index, level: heading[2].length, text: markdownHeadingPlainText(heading[3]), slug: count ? base + "-" + count : base });
  }
  return headings;
}

function renderMarkdownSections(text, outline, options) {
  const lines = text.split("\n");
  const starts = [0, ...outline.filter((heading) => heading.level <= 2 && heading.index > 0).map((heading) => heading.index)];
  return starts.map((start, position) => '<section class="markdown-section">'
    + renderMarkdownBlocks(lines.slice(start, starts[position + 1] ?? lines.length).join("\n"), { ...options, lineOffset: start })
    + '</section>').join("");
}

function mermaidViewModeButtons(active = "rendered") {
  const button = (mode, label) => '<button type="button" data-mermaid-view="' + mode + '" class="' + (active === mode ? 'active' : '') + '" aria-pressed="' + String(active === mode) + '">' + label + '</button>';
  return '<span class="mermaid-view-modes" role="group" aria-label="Diagram view">' + button("rendered", "Rendered") + button("source", "Source") + button("split", "Split") + '</span>';
}

function renderMarkdownLines(text, options = {}) {
  if (options.renderMermaid) return renderMarkdownBlocks(text, options);
  let inFence = false;
  const lines = String(text || "").split("\n");
  const decorations = Array.isArray(options.lineDecorations) ? options.lineDecorations : [];
  return groupMarkdownTables(lines.map((line, index) => {
      const startsFence = /^\s*(\`\`\`|~~~)/.test(line);
      const rendered = renderMarkdownLine(line, index, { ...options, inFence: inFence || startsFence });
      if (startsFence) inFence = !inFence;
      return decorateMarkdownLine(rendered, decorations[index]);
    }), options);
}

// C1-L3: consecutive table rows share one scrolling wrapper; CSS lays the rows out as a grid. The editor keeps plain lines.
function groupMarkdownTables(parts, options = {}) {
  if (options.sourceFaithful) return parts.join("");
  let open = false;
  const out = parts.map((part) => {
    const row = /^<\w+ class="markdown-line[^"]* md-row/.test(part);
    const prefix = row && !open ? '<div class="markdown-table">' : !row && open ? '</div>' : '';
    open = row;
    return prefix + part;
  });
  return out.join("") + (open ? '</div>' : '');
}

function renderMarkdownBlocks(text, options = {}) {
  const lines = String(text || "").split("\n");
  const output = [];
  const offset = options.lineOffset || 0;
  let inFence = false;
  let index = 0;
  const frontmatterEnd = options.reader && !offset ? markdownFrontmatterEnd(lines) : -1;
  if (frontmatterEnd > 0) {
    const fields = lines.slice(1, frontmatterEnd).filter((line) => /^[A-Za-z0-9_-]+\s*:/.test(line)).length;
    output.push('<details class="markdown-frontmatter"><summary>Front matter <span>' + fields + (fields === 1 ? ' field' : ' fields') + '</span></summary>'
      + lines.slice(0, frontmatterEnd + 1).map((line, at) => at === 0 || at === frontmatterEnd
        ? '<div class="markdown-line frontmatter" data-line-index="' + at + '" data-line-number="' + (at + 1) + '">' + escapeHtml(line) + '</div>'
        : renderMarkdownLine(line, at, { ...options, inFence: true })).join("")
      + '</details>');
    index = frontmatterEnd + 1;
  }
  for (; index < lines.length;) {
    const mermaidStart = !inFence ? lines[index].match(/^\s*(\x60{3}|~~~)\s*mermaid\s*$/i) : null;
    if (mermaidStart) {
      const fence = mermaidStart[1];
      const sourceLines = [];
      let end = index + 1;
      while (end < lines.length && !new RegExp("^\\s*" + fence.replace(/[\x60~]/g, "\\$&") + "\\s*$").test(lines[end])) {
        sourceLines.push(lines[end]);
        end += 1;
      }
      const source = sourceLines.join("\n");
      output.push('<figure class="mermaid-document"' + (options.figureLines ? ' data-line-index="' + (index + offset) + '" data-line-end="' + (Math.min(end, lines.length - 1) + offset) + '"' : '') + ' data-mermaid-document data-view-mode="rendered"><div class="mermaid-render" data-mermaid-source>' + escapeHtml(source) + '</div><pre class="mermaid-source">' + escapeHtml(source) + '</pre><figcaption><span>Mermaid diagram</span>' + mermaidViewModeButtons("rendered") + '</figcaption><div class="diagram-links" data-diagram-links aria-label="Diagram links"></div></figure>');
      index = end < lines.length ? end + 1 : end;
      continue;
    }
    if (options.semantic && !inFence) {
      const firstListItem = lines[index].match(/^(\s*(?:[-*+]|\d+[.)])\s+)(.*)$/);
      if (firstListItem) {
        const ordered = /\d/.test(firstListItem[1]);
        const tag = ordered ? "ol" : "ul";
        const items = [];
        let end = index;
        while (end < lines.length) {
          const listItem = lines[end].match(/^(\s*(?:[-*+]|\d+[.)])\s+)(.*)$/);
          if (!listItem || /\d/.test(listItem[1]) !== ordered) break;
          items.push(renderMarkdownLine(lines[end], end + offset, { ...options, semanticListItem: true }));
          end += 1;
        }
        output.push('<' + tag + ' class="markdown-list-group" role="list">' + items.join("") + '</' + tag + '>');
        index = end;
        continue;
      }
    }
    const startsFence = /^\s*(\x60{3}|~~~)/.test(lines[index]);
    output.push(renderMarkdownLine(lines[index], index + offset, { ...options, inFence: inFence || startsFence }));
    if (startsFence) inFence = !inFence;
    index += 1;
  }
  return groupMarkdownTables(output, options);
}

function decorateMarkdownLine(rendered, decoration) {
  if (!decoration) return rendered;
  const extraClass = decoration.className ? " " + decoration.className : "";
  const markerAttr = decoration.marker ? ' data-review-marker="' + escapeHtml(decoration.marker) + '"' : "";
  const finalLineAttr = Number.isInteger(decoration.finalLineIndex) ? ' data-final-line-index="' + decoration.finalLineIndex + '"' : "";
  const decorated = String(rendered).replace(/^<div class="markdown-line([^"]*)"/, '<div class="markdown-line' + extraClass + '$1"' + markerAttr + finalLineAttr);
  if (!decoration.intralineHtml) return decorated;
  const contentStart = decorated.indexOf(">");
  const contentEnd = decorated.lastIndexOf("</div>");
  if (contentStart < 0 || contentEnd <= contentStart) return decorated;
  return decorated.slice(0, contentStart + 1) + decoration.intralineHtml + decorated.slice(contentEnd);
}

function renderMarkdownLine(line, index, options = {}) {
  const raw = String(line || "");
  const trimmed = raw.trim();
  const attrs = ' data-line-index="' + index + '" data-line-number="' + (index + 1) + '"';
  if (!raw) return '<div class="markdown-line blank"' + attrs + (options.semantic ? ' aria-hidden="true"' : '') + '>&nbsp;</div>';
  const heading = raw.match(/^(\s{0,3})(#{1,6})\s+(.+?)\s*#*\s*$/);
  if (heading && !options.inFence) {
    const semanticLevel = heading[2].length;
    const level = Math.min(4, semanticLevel);
    const text = heading[3].trim();
    const tag = options.semantic ? "h" + semanticLevel : "div";
    const semanticHeading = raw.match(/^(\s{0,3}#{1,6}\s+)(.+?)(\s+#+\s*)?$/);
    const prefix = semanticHeading?.[1] || heading[1] + heading[2] + " ";
    const content = semanticHeading?.[2] || text;
    const suffix = semanticHeading?.[3] || "";
    const headingId = options.headingSlugs?.get(index);
    return '<' + tag + ' class="markdown-line h' + level + '"' + attrs + (headingId ? ' data-heading-id="' + escapeHtml(headingId) + '"' : '') + ' data-heading-marker="' + escapeHtml(heading[2]) + '" data-heading-text="' + escapeHtml(text) + '"><span class="markdown-marker" aria-hidden="true">' + escapeHtml(prefix) + '</span>' + renderMarkdownInline(content, options) + (suffix ? '<span class="markdown-marker" aria-hidden="true">' + escapeHtml(suffix) + '</span>' : '') + '</' + tag + '>';
  }
  if (options.inFence) return '<div class="markdown-line ' + (/^\s*(\`\`\`|~~~)/.test(raw) ? "fence" + (/^\s*[\x60~]+\s*$/.test(raw) ? " fence-end" : "") : "code") + '"' + attrs + '>' + escapeHtml(raw || " ").replace(/^(\s*)(\`{3,}|~{3,})/, (_, space, fence) => space + mdSign(fence)) + '</div>';
  if (/^\s*[-*_]{3,}\s*$/.test(raw)) return '<div class="markdown-line hr"' + attrs + (options.semantic ? ' role="separator" aria-label="Thematic break"' : '') + '>' + escapeHtml(raw) + '</div>';
  if (trimmed === "---" || trimmed === "...") return '<div class="markdown-line frontmatter"' + attrs + '>' + escapeHtml(raw) + '</div>';
  const quote = raw.match(/^(\s*>+\s?)(.*)$/);
  if (quote) {
    const tag = options.semantic ? "blockquote" : "div";
    return '<' + tag + ' class="markdown-line quote"' + attrs + '><span class="markdown-marker"' + (options.semantic ? ' aria-hidden="true"' : '') + '>' + escapeHtml(quote[1]) + '</span>' + renderMarkdownInline(quote[2], options) + '</' + tag + '>';
  }
  const list = raw.match(/^(\s*(?:[-*+]|\d+[.)])\s+)(.*)$/);
  if (list) {
    const tag = options.semanticListItem ? "li" : "div";
    return '<' + tag + ' class="markdown-line list"' + attrs + '><span class="markdown-marker"' + (options.semanticListItem ? ' aria-hidden="true"' : '') + '>' + escapeHtml(list[1]) + '</span>' + renderMarkdownInline(list[2], options) + '</' + tag + '>';
  }
  const tag = options.semantic ? "p" : "div";
  if (/^\s*\|/.test(raw)) return '<' + tag + ' class="markdown-line body table md-row' + (/^[\s|:-]+$/.test(raw) ? ' table-sep' : '') + '"' + attrs + '>' + renderMarkdownTableCells(raw, options) + '</' + tag + '>';
  const image = options.reader && raw.match(/!\[([^\]]*)\]\(<?([^)\s>]+)/), imagePath = image && resolveDocLinkPath(image[2]);
  return '<' + tag + ' class="markdown-line body' + (/^\s*\|/.test(raw) || !options.reader && /!\[/.test(raw) ? " table" : "") + '"' + attrs + '>' + renderMarkdownInline(raw, options) + (imagePath ? '<img class="markdown-image" data-md-image="' + escapeHtml(imagePath) + '" alt="' + escapeHtml(image[1]) + '">' : "") + '</' + tag + '>';
}

// C1-L3: each cell keeps its pipe (.md-pipe) so the line's text stays the source.
function renderMarkdownTableCells(raw, options) {
  const cuts = [];
  let code = false;
  for (let at = 0; at < raw.length; at += 1) {
    if (raw[at] === "\x60") code = !code;
    else if (raw[at] === "|" && !code && raw[at - 1] !== "\\") cuts.push(at);
  }
  const lead = raw.slice(0, cuts[0]), tail = raw.slice(cuts[cuts.length - 1] + 1);
  const closed = cuts.length > 1 && !tail.trim();
  const pipe = '<span class="md-pipe">|</span>';
  const ends = closed ? cuts.slice(0, -1) : cuts;
  return ends.map((cut, at) => '<span class="md-cell">' + (at ? '' : escapeHtml(lead)) + pipe
    + renderMarkdownInline(raw.slice(cut + 1, at + 1 < ends.length ? ends[at + 1] : closed ? cuts[cuts.length - 1] : raw.length), options)
    + (closed && at === ends.length - 1 ? pipe + escapeHtml(tail) : '') + '</span>').join("");
}

function renderMarkdownInline(value, options = {}) {
  return String(value || "").split(/(\`[^\`\n]+\`)/g).map((part) => {
    if (/^\`[^\`\n]+\`$/.test(part)) {
      const token = part.slice(1, -1), code = mdSign("\`") + escapeHtml(token) + mdSign("\`");
      const docLinkAttrs = markdownDocLinkAttributes(token, options);
      const className = 'markdown-inline-code' + (isMarkdownPathToken(token) ? ' markdown-path' : '');
      if (options.interactiveLinks && docLinkAttrs) return '<a href="#" class="' + className + '"' + docLinkAttrs + '>' + code + '</a>';
      return '<span class="' + className + '"' + docLinkAttrs + '>' + code + '</span>';
    }
    return renderMarkdownPlainInline(part, options);
  }).join("");
}

function isMarkdownPathToken(value) {
  return isMarkdownDocLinkTarget(value) || /^(?:~\/|\.{1,2}\/|\.?[A-Za-z0-9_-]+\/)[A-Za-z0-9_./@~-]+$/.test(String(value || ""));
}

// R8b: Markdown signs stay in the text, in .md-sign; CSS hides them except on the editor's cursor line.
function mdSign(text) {
  return '<span class="md-sign">' + text + '</span>';
}

function renderMarkdownPlainInline(value, options = {}) {
  return String(value || "").split(/(!?\[[^\]\n]+\]\([^) \n]+\))/g).map((part) => {
    const link = part.match(/^(!?)\[([^\]\n]+)\]\(([^) \n]+)\)$/);
    if (link && options.reader && link[1]) return mdSign(escapeHtml(part));
    if (link && options.reader && /^#[^#\s]+$/.test(link[3])) {
      return '<a href="' + escapeHtml(link[3]) + '" class="markdown-doc-link markdown-anchor-link" data-doc-anchor="' + escapeHtml(link[3].slice(1)) + '">' + renderMarkdownPlainInline(link[2], { ...options, interactiveLinks: false }) + '</a>';
    }
    if (link) {
      const docLinkAttrs = markdownDocLinkAttributes(link[3], { ...options, interactiveLinks: !options.sourceFaithful });
      // R8b: the source link keeps its target in the DOM (hidden by CSS), so review shows it.
      const sourceLink = (labelHtml, attrs) => '<span class="markdown-source-link' + (attrs ? ' markdown-path"' + attrs : '"') + '>' +
          '<span class="markdown-link-punctuation md-sign">' + link[1] + '[</span>' +
          '<span class="markdown-link-label">' + labelHtml + '</span>' +
          '<span class="markdown-link-punctuation md-sign">](</span>' +
          '<span class="markdown-link-target md-sign">' + escapeHtml(link[3]) + '</span>' +
          '<span class="markdown-link-punctuation md-sign">)</span>' +
        '</span>';
      if (options.sourceFaithful) return sourceLink(escapeHtml(link[2]), docLinkAttrs);
      const label = renderMarkdownPlainInline(link[2], { ...options, interactiveLinks: false });
      if (docLinkAttrs && options.interactiveLinks) return '<a href="#" class="markdown-doc-link markdown-path"' + docLinkAttrs + '>' + label + '</a>';
      if (docLinkAttrs) return '<span class="markdown-doc-link markdown-path"' + docLinkAttrs + '>' + label + '</span>';
      const checked = options.reader && isMarkdownDocLinkTarget(link[3]) && docLinkCheck(link[3]);
      if (checked) return checked === "missing" ? '<span class="markdown-doc-link-missing" title="Not in this project: ' + escapeHtml(link[3]) + '">' + label + '</span>' : label;
      return options.reader ? sourceLink(label, "") : escapeHtml(part);
    }
    return escapeHtml(part).replace(/(^|[\s([{])((?:~\/|\.{1,2}\/|\.?[A-Za-z0-9_-]+\/)?[A-Za-z0-9_./@~-]*[A-Za-z0-9_@~-]+\.[A-Za-z0-9_-]+(?:#[A-Za-z0-9_.-]+)?|(?:~\/|\.{1,2}\/|\.?[A-Za-z0-9_-]+\/)[A-Za-z0-9_./@~-]+)/g, (match, prefix, rawPath) => {
      const docLinkAttrs = markdownDocLinkAttributes(rawPath, options);
      if (options.interactiveLinks && docLinkAttrs) return prefix + '<a href="#" class="markdown-path"' + docLinkAttrs + '>' + rawPath + '</a>';
      return prefix + '<span class="markdown-path"' + docLinkAttrs + '>' + rawPath + '</span>';
    }).replace(/\*\*(?=\S)(.*?\S)\*\*/g, "<strong>" + mdSign("**") + "$1" + mdSign("**") + "</strong>")
      .replace(/(^|[^*\w/])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![*\w])/g, "$1<em>" + mdSign("*") + "$2" + mdSign("*") + "</em>")
      .replace(/&lt;((?:https?|mailto):\S*?)&gt;/g, mdSign("&lt;") + "$1" + mdSign("&gt;"));
  }).join("");
}

function markdownDocLinkAttributes(rawTarget, options = {}) {
  if (/^cr:\/\/[a-z0-9]+(?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9]+(?:[a-z0-9-]*[a-z0-9])?)+(?:#[A-Za-z0-9_.-]+)?$/i.test(String(rawTarget || "").trim())) {
    const title = options.interactiveLinks ? "Resolve " : "Ctrl/Cmd-click to resolve ";
    return ' data-doc-link-path="' + escapeHtml(rawTarget) + '" data-doc-link-cr="' + escapeHtml(rawTarget) + '" title="' + title + escapeHtml(rawTarget) + '"';
  }
  const resolved = resolveDocLinkPath(rawTarget);
  if (!resolved) return "";
  const title = options.interactiveLinks ? "Open " : "Ctrl/Cmd-click to open ";
  const anchor = String(rawTarget || "").match(/#([^#\s]+)$/)?.[1] || "";
  return ' data-doc-link-path="' + escapeHtml(rawTarget) + '" data-doc-link-resolved="' + escapeHtml(resolved) + '"' + (anchor ? ' data-doc-link-anchor="' + escapeHtml(anchor) + '"' : '') + ' title="' + title + escapeHtml(resolved + (anchor ? "#" + anchor : "")) + '"';
}

function isMarkdownDocLinkTarget(value) {
  const target = cleanMarkdownDocLinkTarget(value);
  if (!target && /^cr:\/\//i.test(String(value || "").trim())) return /^cr:\/\/[a-z0-9]+(?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9]+(?:[a-z0-9-]*[a-z0-9])?)+(?:#[A-Za-z0-9_.-]+)?$/i.test(String(value || "").trim());
  if (!target) return false;
  if (/^(?:[a-z][a-z0-9+.-]*:|#)/i.test(target)) return false;
  return /^(?:~\/|\.{1,2}\/|\.?[A-Za-z0-9_-]+\/)?[A-Za-z0-9_./@~-]*[A-Za-z0-9_@~-]+\.[A-Za-z0-9_-]+(?:#[A-Za-z0-9_.-]+)?$/.test(target) ||
    /^(?:~\/|\.{1,2}\/|\.?[A-Za-z0-9_-]+\/)[A-Za-z0-9_./@~-]+$/.test(target);
}

function cleanMarkdownDocLinkTarget(value) {
  let target = String(value || "").trim();
  if (!target) return "";
  target = target.replace(/^<(.+)>$/, "$1").replace(/^[\`'"]|[\`'"]$/g, "");
  if (/^(?:[a-z][a-z0-9+.-]*:|#)/i.test(target)) return "";
  return target.split(/[?#]/)[0].replaceAll("\\", "/").trim();
}

function resolveDocLinkPath(rawTarget) {
  const target = cleanMarkdownDocLinkTarget(rawTarget);
  if (!target || !isMarkdownDocLinkTarget(target) || target.startsWith("/")) return "";
  const candidates = [];
  if (/^(?:\.{1,2}\/)/.test(target)) {
    candidates.push(normalizeDocPath(currentDocumentDirectory() ? currentDocumentDirectory() + "/" + target : target));
  } else {
    candidates.push(normalizeDocPath(target));
    const relative = currentDocumentDirectory() ? normalizeDocPath(currentDocumentDirectory() + "/" + target) : "";
    if (relative && relative !== candidates[0]) candidates.push(relative);
  }
  return candidates.find((candidate) => candidate && isKnownContextRoomFile(candidate)) || "";
}

function normalizeDocPath(value) {
  const parts = String(value || "").replaceAll("\\", "/").split("/");
  const stack = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!stack.length) return "";
      stack.pop();
      continue;
    }
    stack.push(part);
  }
  return stack.join("/");
}
// #endregion

return { usePlainTextSurface, useSectionedMarkdownView, markdownHeadingPlainText, markdownHeadingSlug, markdownFrontmatterEnd, markdownOutline, renderMarkdownSections, mermaidViewModeButtons, renderMarkdownLines, groupMarkdownTables, renderMarkdownBlocks, decorateMarkdownLine, renderMarkdownLine, renderMarkdownTableCells, renderMarkdownInline, isMarkdownPathToken, mdSign, renderMarkdownPlainInline, markdownDocLinkAttributes, isMarkdownDocLinkTarget, cleanMarkdownDocLinkTarget, resolveDocLinkPath, normalizeDocPath };
}
