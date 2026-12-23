/** Juice — the text of a document, as the reading screen and the review show it: the engine of the classic page, then links, images,
 * tables, code and diagrams made safe. One document at a time: `about` says which one. */
import { createMarkdownRenderer } from '/assets/ui/markdown.mjs';
import { $, api, docsOf, docUrl, esc } from './socle.js';

export const IMAGE = /\.(?:png|jpe?g|gif|webp|avif|svg)$/i;
const WEB = /^https?:\/\//i;
export const leaf = path => path.slice(path.lastIndexOf('/') + 1);
export const isTwin = (heading, title) => heading.trim() === title || title.startsWith(heading.trim() + ' · ');

// ---------- Text: the engine of the classic page, then links and images made safe ----------
let id = '', file = '', known = new Set(), made = {}, alone = false;
/** The document the next calls speak of: its links and its images start from its folder. */
export function about(project, path) { id = project; file = path; }
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
export const engine = createMarkdownRenderer({
  escapeHtml: value => String(value).replace(/[&<>"]/g, c => ENTITIES[c]),
  currentDocumentDirectory: () => file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '',
  isKnownContextRoomFile: path => known.has(path) || IMAGE.test(path),
  // A path that is not in the list may still exist: the page does not say it is missing.
  docLinkCheck: () => 'unchecked',
});
export function prose(text, more = []) {
  const files = docsOf(id).files;
  if (made.text === text && made.files === files && made.file === file) return made;
  known = new Set([...(alone ? [] : files || []).map(f => f.path), ...more]);
  const path = file.replace(/\.markdown$/i, '.md'), cut = engine.useSectionedMarkdownView(path, text), plain = !cut && engine.usePlainTextSurface(path, text);
  const outline = plain ? [] : engine.markdownOutline(text);
  const options = { renderMermaid: true, semantic: true, interactiveLinks: true, reader: true, figureLines: true, headingSlugs: new Map(outline.map(h => [h.index, h.slug])) };
  return made = { text, files, file, outline, html: plain ? '<pre class="plain-text">' + esc(text) + '</pre>' : cut ? engine.renderMarkdownSections(text, outline, options) : engine.renderMarkdownLines(text, options) };
}
export function put(kind, text, more = {}) { return Object.assign(document.createElement(kind), { textContent: text }, more); }
export function dress(root, title) {
  const first = $('h1.markdown-line', root);
  if (first && isTwin(first.textContent.replace(/^#\s+/, ''), title)) first.classList.add('is-title-twin');
  for (const a of root.querySelectorAll('a[data-doc-link-resolved]')) {
    const path = a.dataset.docLinkResolved, anchor = a.dataset.docLinkAnchor;
    if (IMAGE.test(path) && !known.has(path) && a.classList.contains('markdown-inline-code')) { a.replaceWith(put('code', a.textContent, { className: 'markdown-inline-code' })); continue; }
    a.href = docUrl(id, path) + (anchor ? '#' + encodeURIComponent(anchor.replace(/^#/, '')) : '');
  }
  for (const node of root.querySelectorAll('.markdown-source-link')) {
    const label = $('.markdown-link-label', node), to = $('.markdown-link-target', node)?.textContent.trim() || '';
    if (label && (WEB.test(to) || /^mailto:/i.test(to))) label.replaceWith(Object.assign(put('a', ''), { innerHTML: label.innerHTML, href: to, target: '_blank', rel: 'noopener noreferrer', className: 'external-link', title: to }));
  }
  // An image from the web is a link: nothing leaves this device before a click.
  for (const sign of root.querySelectorAll('.md-sign')) {
    const [, alt, to] = sign.textContent.match(/^!\[([^\]]*)\]\(\s*<?([^\s>)]+)[^)]*\)$/) || [];
    if (!to || sign.parentElement.querySelector('img[data-md-image]')) continue;
    if (WEB.test(to)) { let host = to; try { host = new URL(to).host; } catch { /* shown as written */ } sign.replaceWith(put('a', (alt || 'Image') + ' — image on ' + host, { href: to, target: '_blank', rel: 'noopener noreferrer', className: 'external-link' })); }
    else sign.replaceWith(put('span', (alt ? alt + ' — ' : '') + leaf(to), { className: 'image-name', title: to }));
  }
  for (const img of root.querySelectorAll('img[data-md-image]')) void picture(img);
  for (const table of root.querySelectorAll('.markdown-table')) {
    const frame = put('div', '', { className: 'table-wrap' });
    table.replaceWith(frame);
    frame.append(table);
    table.setAttribute('role', 'table');
    const rows = [...table.querySelectorAll('.md-row')], head = rows[1]?.classList.contains('table-sep');
    rows.forEach((row, i) => {
      row.setAttribute('role', 'row');
      if (!i && head) row.classList.add('is-head');
      for (const cell of row.querySelectorAll('.md-cell')) cell.setAttribute('role', !i && head ? 'columnheader' : 'cell');
    });
  }
  let block = null;
  for (const line of [...root.querySelectorAll('.markdown-line.fence, .markdown-line.code')]) {
    if (line.classList.contains('fence') && !line.classList.contains('fence-end')) { block = put('div', '', { className: 'code-block' }); line.before(block); }
    if (block) block.append(line);
    if (line.classList.contains('fence-end')) block = null;
  }
  for (const item of root.querySelectorAll('li.markdown-line')) {
    const marker = $('.markdown-marker', item), deep = marker ? Math.min(5, Math.floor((marker.textContent.match(/^\s*/)[0].replace(/\t/g, '    ').length + 1) / 2)) : 0;
    if (deep) item.style.setProperty('--deep', deep);
    const words = document.createTreeWalker(item, NodeFilter.SHOW_TEXT, node => node.parentElement.closest('.markdown-marker') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT).nextNode();
    const [all, done] = words?.data.match(/^\s*\[([ xX])\]\s+/) || [];
    if (!all) continue;
    words.data = words.data.slice(all.length);
    item.classList.add('is-task');
    const text = item.textContent.replace(marker?.textContent || '', '').trim();
    item.prepend(put('input', '', { type: 'checkbox', disabled: true, checked: done !== ' ', ariaLabel: text }));
  }
  void diagrams(root);
}
const pictures = new Map();
async function picture(img) {
  // The project list has no images: a target is read next to the document, then from the project folder.
  const sign = img.previousElementSibling?.classList.contains('md-sign') ? img.previousElementSibling : null, target = sign?.textContent.match(/\]\(\s*<?([^\s>)]+)/)?.[1] || '';
  const path = img.dataset.mdImage, folder = file.includes('/') ? file.slice(0, file.lastIndexOf('/') + 1) : '', near = folder + path, key = id + '\n' + folder + '\n' + path;
  const places = alone ? [] : !folder || known.has(path) || /^\.{1,2}\//.test(target) ? [path] : path.split('/')[0] === folder.split('/')[0] ? [path, near] : [near, path];
  sign?.remove();
  const read = at => api('/api/file?path=' + encodeURIComponent(at), { project: id }).then(value => value.dataUrl || '', () => '');
  if (!pictures.has(key)) pictures.set(key, places.reduce((found, at) => found.then(url => url || read(at)), Promise.resolve('')));
  const url = await pictures.get(key);
  if (!url) { pictures.delete(key); img.replaceWith(put('span', (img.alt ? img.alt + ' — ' : '') + leaf(path) + ' could not be shown', { className: 'image-name', title: path })); return; }
  const figure = put('span', '', { className: 'doc-figure' });
  img.src = url;
  img.replaceWith(figure);
  figure.append(img);
  if (img.alt) figure.append(put('span', leaf(path) + ' — ' + img.alt, { className: 'doc-caption', ariaHidden: 'true' }));
}

/** For the Agents screen: the same text, links and pictures. `alone`: a file outside the project, so no file of the project answers
 * for one of its links or pictures. */
export function textInto(target, at, text) {
  about(at.project, at.file); made = {}; alone = Boolean(at.alone);
  target.innerHTML = prose(text, at.more).html;
  made = {};
  dress(target, at.title);
  alone = false;
}
export const editorLines = text => engine.renderMarkdownLines(text, { sourceFaithful: true });

// ---------- Diagrams: drawn on this device; a line that names an address or a script is left out, and the page says so ----------
let drawing = null, drawings = 0;
const UNSAFE = /\b(?:callback|javascript:|file:)|\/\/|\\|url\s*\(|\bimg\s*:|<\/?[A-Za-z][^>]*>|^\s*%%\{/i, CLICK = /^\s*click\s/i;
async function diagrams(root) {
  const figures = [...root.querySelectorAll('[data-mermaid-document]')];
  if (!figures.length) return;
  drawing ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/vendor/mermaid.min.js';
    script.onload = () => resolve(window.mermaid);
    script.onerror = () => { drawing = null; reject(new Error('The diagram viewer could not be loaded.')); };
    document.head.append(script);
  });
  for (const figure of figures) {
    const holder = $('[data-mermaid-source]', figure), source = holder.textContent, links = $('[data-diagram-links]', figure);
    const targets = [...source.matchAll(/^\s*click\s+([\w.:-]+)\s+["'](cr:\/\/[^"']+)["']/gim)];
    if (links && targets.length) links.innerHTML = '<strong>Diagram links</strong><ul>' + targets.map(([, node, to]) => '<li><a href="#" data-doc-link-cr="' + esc(to) + '">' + esc(node + ' → ' + to) + '</a></li>').join('') + '</ul>';
    try {
      const mermaid = await drawing;
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', htmlLabels: false, suppressErrorRendering: true, theme: document.documentElement.dataset.theme === 'light' ? 'neutral' : 'dark' });
      const lines = source.replace(/\r\n?/g, '\n').replace(/^\s*---\n[\s\S]*?\n---\n/, '').split('\n').filter(line => !CLICK.test(line)), safe = lines.filter(line => !UNSAFE.test(line.replace(/<br\s*\/?>/gi, ' '))), left = lines.length - safe.length;
      const { svg } = await mermaid.render('juice-diagram-' + ++drawings, safe.join('\n'));
      holder.innerHTML = svg;
      if (left) $('figcaption > span', figure).textContent = 'Mermaid diagram · ' + left + (left === 1 ? ' line' : ' lines') + ' left out: an address or a script';
      reach(root);
    } catch (error) { holder.textContent = 'This diagram could not be drawn: ' + error.message; }
  }
}

/** A wide table or code block can be scrolled with the keyboard. */
export function reach(root) {
  for (const node of root.querySelectorAll('.table-wrap, .code-block, .mermaid-render')) {
    const wide = node.scrollWidth > node.clientWidth + 1;
    if (wide) { node.tabIndex = 0; node.setAttribute('role', 'region'); node.setAttribute('aria-label', node.classList.contains('table-wrap') ? 'Table' : node.classList.contains('code-block') ? 'Code' : 'Diagram'); }
    else for (const name of ['tabindex', 'role', 'aria-label']) node.removeAttribute(name);
  }
}
