/** Juice — reading screen: one Markdown document, its outline, its context, find in page and the ⋯ menu.
 * Writing, Delete and Revert live in edition.js, loaded on the first use. The graph opens the classic page at the same file. Discuss is in parler.js: a Markdown, HTML or .txt file only, as on the server.
 * An HTML page, an image or a PDF fills this same screen: its surface is in page-html.js, loaded with the first one. Its text is not edited here, as in the classic page: it is only shown, and run on request. */
import { $, api, byFolder, classic, closeMenu, copy, docList, docsOf, docUrl, esc, fresh, go, href, hub, isLocal, menuOpen, nameOf as labelOf, NOTEBOOK, notLoaded, openMenu, partLost, paint, place, problemOf, projectAt, refreshHub, remember, reviewUrl, settle, sheet, talking, TALKS, toast, when, sure, titled } from './socle.js';
import { about, DIAGRAM, dress, editorLine, engine, IMAGE, isTwin, leaf, plainLine, plainLineAt, prose, reach } from './texte.js';
import { queue } from './revue.js';

const SIZES = [17, 18, 20, 22, 24, 26];
const HTML = /\.html?$/i, ASSET = /\.(?:png|jpe?g|gif|webp|avif|svg|pdf)$/i, isPage = path => HTML.test(path) || ASSET.test(path);
/** What the file is, in one word. Only a Markdown text has a layout. */
const MARKDOWN = /\.(?:md|markdown)$/i, kindOf = path => HTML.test(path) ? 'HTML' : MARKDOWN.test(path) ? 'Markdown' : DIAGRAM.test(path) ? 'Diagram' : 'Text';
const isMarkdown = () => kindOf(file) === 'Markdown';
/** The Hub does not give this file: no reader for its type, or too big. */
const isBare = error => ['file_path_not_allowed', 'file_too_large'].includes(error?.code);
const weight = bytes => bytes < 1000 ? bytes + ' bytes' : bytes < 999_500 ? Math.round(bytes / 1000) + ' KB' : (bytes / 1e6).toFixed(1) + ' MB';
/** A file that is not in UTF-8: some letters could not be read, so writing it back would damage it. The server refuses it too. */
async function foreign({ content, contentHash }) {
  if (!content?.includes('\uFFFD')) return false;
  if (!globalThis.crypto?.subtle) return true;
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content)));
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('') !== contentHash;
}
const PENCIL = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z"/></svg>';
const narrow = matchMedia('(max-width: 1120px)');
let box, panel, shade, part, scroller, shown = '', spot = null, id = '', file = '', list = null;
let page = null, facts = null, diff = null, order = null, reads = 0, started = false, early = null;
let mode = 'outline', tab = 'details', opened = {}, looked = '', finding = false, query = '', exact = false, hits = [], hit = 0, arrived = '', said = null, stuck = false;
let pen = null, opening = false, press = null;
/** `pages`: the module of the pages, or why it did not load. `surface`: the page on screen, if it is one. */
let pages = null, surface = null;
/** The templates of the project, read the first time one of its documents is empty. */
let templates = { id: '', list: [], busy: false };
/** What an agent points to here: `notes`, and the module that shows a place (pointer.js). */
let notes = [], pointer = null, pointing = null;

const link = (kind, url, text, more = '') => '<a class="' + kind + '" href="' + esc(url) + '"' + more + '>' + text + '</a>';
const button = (kind, act, text, more = '') => '<button type="button" class="' + kind + '" data-act="' + act + '"' + more + '>' + text + '</button>';
const setting = (key, value) => {
  try { return value === undefined ? localStorage.getItem('context-room:' + key) || '' : localStorage.setItem('context-room:' + key, value); } catch { return ''; }
};
const old = (more = {}) => classic({ project: id, view: 'file', file, ...more });

export function mount(target) {
  box = target;
  box.innerHTML = '<div class="doc-container" id="docContainer"><div data-part="top"></div><div data-part="head"></div><div data-part="notes"></div><div data-part="find"></div><div class="page-surface" hidden></div><article class="prose" id="docProse"></article><div data-part="edit"></div><div data-part="foot"></div></div>'
    + '<div class="menu-popover is-fixed" id="moreMenu" role="menu" aria-label="Document options"></div><div class="menu-popover is-fixed" id="tocMenu" role="dialog" aria-label="On this page"></div><dialog class="modal-window" id="readingModal" aria-label="Text size"></dialog>';
  part = name => $('[data-part="' + name + '"]', box);
  shade = document.createElement('div');
  shade.className = 'panel-backdrop';
  shade.onclick = closePanel;
  panel = document.createElement('aside');
  panel.className = 'right-panel';
  panel.id = 'rightPanel';
  panel.setAttribute('aria-label', 'Document outline and details');
  $('.app').append(shade, panel);
  scroller = $('.main-scroll');
  scroller.addEventListener('scroll', onScroll, { passive: true });
  narrow.addEventListener('change', hold);
  addEventListener('resize', widths);
  for (const area of [box, panel]) area.addEventListener('click', onClick);
  // A tap on the text opens it for writing; the module comes while the finger is still down.
  for (const area of [box, panel]) area.addEventListener('pointerdown', event => {
    press = { x: event.clientX, y: event.clientY, busy: !getSelection().isCollapsed || menuOpen() };
    wish = null;
    if (event.target.closest('#docProse, [data-act="edit"]') && ready()) void writer().catch(() => {});
  });
  box.addEventListener('input', event => { if (event.target.id === 'findInput') { query = event.target.value; hit = 0; search(true); } });
  box.addEventListener('change', event => { if (event.target.id === 'pageButtons') { setting('page-buttons', event.target.checked ? '1' : '0'); draw(); } });
  box.addEventListener('keydown', event => {
    if (event.target.id === 'findInput' && event.key === 'Enter') { event.preventDefault(); step(event.shiftKey ? -1 : 1); }
  });
  panel.addEventListener('input', event => { if (event.target.id === 'metaSearch') { looked = event.target.value; $('#metaSearch + .disclosure-body', panel).textContent = metadata(); } });
  // Context: the arrows go from one tab to the next.
  panel.addEventListener('keydown', event => {
    if (!event.target.matches('[role=tab]') || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const tabs = [...panel.querySelectorAll('[role=tab]')], at = tabs.indexOf(event.target);
    const to = { ArrowRight: tabs[(at + 1) % tabs.length], ArrowLeft: tabs.at(at - 1), Home: tabs[0], End: tabs.at(-1) }[event.key]?.dataset.tab;
    if (!to) return;
    event.preventDefault(); event.stopPropagation();
    tab = to; drawPanel(); $('#tab-' + to, panel).focus();
  });
  const modal = $('#readingModal', box);
  // The window is above everything: no key goes to the page behind it. Escape closes it by itself.
  modal.addEventListener('keydown', event => { event.stopPropagation(); if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') event.preventDefault(); });
  modal.addEventListener('click', event => { if (event.target === modal) modal.close(); });
  size();
}
export function unmount() {
  pen?.leave();
  reads++;
  scroller.removeEventListener('scroll', onScroll);
  narrow.removeEventListener('change', hold);
  removeEventListener('resize', widths);
  unmark();
  closeSurface();
  $('#main').inert = false;
  panel.remove(); shade.remove();
  shown = ''; spot = page = facts = said = null;
}

export function update() {
  const at = place();
  // The address has already left for another screen, still on its way: nothing to read here. A notebook is never read as a text.
  if (!at.file || NOTEBOOK.test(at.file)) return;
  spot = projectAt(at.project);
  const key = (spot ? spot.tree.id : at.project) + '\n' + at.file;
  if (key !== shown) {
    pen?.leave();
    closeSurface();
    shown = key; id = spot ? spot.tree.id : at.project; file = at.file; about(id, file);
    page = facts = diff = said = null; notes = []; started = false; reads++;
    mode = 'outline'; tab = 'details'; opened = {}; looked = ''; finding = false; query = ''; hits = []; hit = 0; arrived = '';
    hold();
  }
  if (isPage(file) && !pages) loadPages();
  list = spot && isLocal(spot.project, spot.tree) && !problemOf(spot.project, spot.tree) ? docList(spot) : null;
  if (spot && !started && isLocal(spot.project, spot.tree) && !problemOf(spot.project, spot.tree)) { started = true; void load(); }
  soon();
  draw();
}
function loadPages() {
  pages = {};
  void Promise.all([import('./page-html.js'), sheet('page-html'), sheet('viewer')]).then(([module]) => { pages = module; }, error => { pages = { error }; partLost(); }).then(() => { if (isPage(file)) draw(); });
}
function closeSurface() { surface?.destroy(); surface = null; }
/** Something changed on this device: the same file is read again, without a flash. */
export function refresh() { if (writing()) void pen.check(); else if (started) void load(); }

// ---------- Reading ----------
async function load() {
  const mine = ++reads, project = id, q = '?path=' + encodeURIComponent(file);
  const ask = path => api(path, { project }).catch(error => ({ error }));
  let text, review;
  // An image or a PDF has no accepted text, no lines to compare and no metadata: nothing else is asked.
  const asset = ASSET.test(file);
  // Both answers must be about the same bytes: a file saved between the two is read again.
  for (let tries = 0; tries < 3; tries++) {
    const base = asset ? { available: false } : ask('/api/file/review-base' + q + '&checks=0');
    text = ask('/api/file' + q);
    if (!tries && !page) void ahead(mine, text);
    [text, review] = await Promise.all([text, base]);
    if (mine !== reads) return;
    if (text.error || review.error || sameBytes(text, review)) break;
  }
  if (text.linked) text.readOnly = true;
  if (await foreign(text)) text.foreign = true;
  if (mine !== reads) return;
  // The Hub does not answer for a moment: the text already on screen stays.
  if (page && !page.soon && !page.text.error && text.error && !text.error.status) return;
  page = { text, review };
  draw();
  // A document that was just created here opens ready to write.
  if (fresh.id === id && fresh.file === file) {
    fresh.id = '';
    if (!text.error && text.contentHash === fresh.hash) void edit({ draft: { text: text.content, hash: text.contentHash } });
  }
  const asked = wish;
  wish = null;
  void recover(mine, text).then(() => { if (asked && asked.key === shown) void edit({ offset: asked.hash === text.contentHash ? asked.offset : null }); });
  // What follows can be slow: the text never waits for it.
  const later = (promise, keep) => promise.then(value => { if (mine === reads) { keep(value); draw(); } });
  void later(ask('/api/docs/navigation'), value => { order = !value.error && value.index ? (value.sequence || []).map(doc => doc.path) : null; });
  if (asset) facts = { error: true };
  if (isBare(text.error)) void later(ask('/api/context-hub/document-inspect?' + new URLSearchParams({ path: file, projectId: id, locationId: id })), value => { if (page.text === text) text.size = value.document?.size; });
  if (text.error || text.exists === false) return;
  void later(ask('/api/agent/annotations' + q).then(async value => { if (value.error) return notes; const left = (value.annotations || []).filter(note => !note.resolved); if (left.length) await point(); return left; }).catch(() => notes), value => { notes = value; });
  if (asset) return;
  if (review.gitUnchanged) diff = { path: file, changed: false, additions: 0, deletions: 0, patch: '', available: true };
  else void later(ask('/api/file/diff' + q), value => { diff = value.error ? false : value; });
  void later(ask('/api/context-hub/document-inspect?' + new URLSearchParams({ path: file, projectId: id, locationId: id })), value => { facts = value; });
}

/** A first text whose comparison is slow. The list knows it: when nothing waits for review, the file on disk is the text to read. Writing waits for the comparison. */
async function ahead(mine, asked) {
  const [text] = await Promise.all([asked, new Promise(done => setTimeout(done, 400))]);
  if (text.error || text.exists === false || text.linked || await foreign(text)) return;
  early = { mine, text };
  if (soon()) draw();
}
/** The list can come after the text: tried again each time it is read. */
const soon = () => early?.mine === reads && !page && !isPage(file) && sure() && !docsOf(id).known && list?.some(doc => doc.path === file && doc.watched && !doc.pending) && (page = { text: early.text, review: { available: false }, soon: true });
const locked = text => text.linked ? 'Read only: this file is a link to another one' : 'Read only';
const sameBytes = (text, review) => !text.contentHash || !review.currentHash || text.contentHash === review.currentHash;
/** This file in the review queue: a picture or a file without a preview is not in the list of documents. */
const waits = () => queue().rows.find(row => row.tree === id && row.path === file);
/** Which text is on screen, and what a human has said about it. Only a base marked « review » was accepted by a human. */
function verdict() {
  const { text, review } = page, doc = list?.find(d => d.path === file), base = review.error || review.available === false ? null : review;
  const kind = base?.changeKind || 'unchanged', reviewed = base?.baseline === 'review', differs = kind !== 'unchanged', gone = Boolean(text.error) || text.exists === false;
  const content = gone ? '' : text.content || '', updated = !gone && when(text.updatedAt) ? 'Updated ' + when(text.updatedAt) : '';
  const answer = (state, parts, card = null, shownText = content) => ({ state, content: shownText, meta: [...parts, !gone && text.foreign ? 'Read only: some letters are in an old encoding' : '', kindOf(file)].filter(Boolean).join(' · '), card, gone: gone && shownText === '' });
  if (ASSET.test(file) && !gone && waits()) return answer('new', [updated], { title: '1 proposed change awaiting your review', sub: 'You are looking at the file as it is now.' });
  if (list && !doc?.watched && !doc?.pending && !gone) return answer(text.readOnly ? 'readonly' : 'unwatched', [text.readOnly ? locked(text) : 'Not watched', updated]);
  if (ASSET.test(file) && !gone) return answer('readonly', ['Read only']);
  // The counts of the last visit do not say that a text is accepted.
  const counted = sure() && Number.isInteger(spot.tree.localReviewCount), queued = facts?.trust?.contentVerification === 'needs-review';
  // Right after a save, the list of the Hub can still hold the state of the moment before: the file and its record, read now, say it is accepted.
  const late = reviewed && !differs && sameBytes(text, review) && facts?.trust?.contentVerification === 'accepted' && facts.trust.dependencyFreshness === 'current';
  const waiting = doc?.pending && !late || reviewed && differs || !counted && (queued || facts?.trust?.dependencyFreshness === 'needs-review');
  if (waiting) {
    const edit = gone || text.readOnly || text.foreign || HTML.test(file) ? '' : ' Decide first, then you can edit it.';
    const title = '1 proposed change awaiting your review';
    if (reviewed && kind !== 'added') {
      if (!differs) return answer('dependency', ['Accepted version', updated], { title: facts?.trust?.dependencyFreshness === 'needs-review' ? 'A document it depends on has changed' : 'This document is awaiting your review', sub: 'You are reading the accepted version. Check that it is still right.' });
      return answer('waiting', ['Accepted version'], { title: gone ? 'A deletion is awaiting your review' : title, sub: 'You are reading the accepted version.' + edit }, base.baseContent || '');
    }
    if (base && !base.baseline && differs && kind !== 'added' && base.baseContent) return answer('waiting', ['Last committed version'], { title, sub: 'You are reading the last committed version. Nobody has accepted it here.' }, base.baseContent);
    return answer('new', ['Not accepted yet', updated], base ? { title: 'New document awaiting your review', sub: 'Nobody has accepted this text yet.' + edit } : { title, sub: 'The accepted version could not be read. This text is not accepted yet.' });
  }
  if (text.readOnly) return answer('readonly', [locked(text)]);
  if (spot.tree.trustOffered) return answer('new', ['Not accepted yet', updated]);
  // No count yet, or no accepted version on record: the page does not claim one.
  return reviewed && !differs && counted && sameBytes(text, review) ? answer('accepted', ['Accepted version', updated]) : answer('unknown', [updated]);
}

// ---------- Writing ----------
const writing = () => Boolean(pen?.isOpen());
const writer = async () => { [pen] = await Promise.all([import('./edition.js'), sheet('edition')]); return pen; };
const editable = () => Boolean(!isPage(file) && said && !said.fixed && !said.card && page && !page.text.error);
/** Asked before the comparison was there: kept, and done when it comes, unless a hand went elsewhere meanwhile. */
let wish = null;
const ready = () => editable() || Boolean(page?.soon);
async function edit({ at = where(), offset = null, draft = null } = {}) {
  if (page?.soon && !draft) wish = { key: shown, offset, hash: page.text.contentHash };
  if (opening || writing() || !draft && !editable()) return;
  const key = shown, name = titleOf(prose(page.text.content || '').outline);
  opening = true;
  try {
    await writer();
    if (key !== shown || !page) return;
    finding = false; hits = []; mode = 'outline'; unmark(); closeMenu();
    await pen.open({ project: id, file, name, box: part('edit'), scroller, render: isMarkdown() && editorLine, redraw: draw, done }, draft || { text: page.text.content, hash: page.text.contentHash }, { at, offset });
  } catch { notLoaded(); } finally { opening = false; }
}
/** Back to reading, at the line that was on screen. */
function done({ at, changed: other, wrote }) {
  if (wrote) {
    page.text = { ...page.text, exists: true, error: undefined, content: wrote.content, contentHash: wrote.contentHash, updatedAt: wrote.updatedAt || page.text.updatedAt };
    // Saving is accepting: the server has moved the accepted version with the file.
    if (wrote.accepted) page.review = { available: true, changeKind: 'unchanged', baseline: 'review', baseContent: wrote.content, currentHash: wrote.contentHash };
  }
  draw();
  back(at);
  ([...document.querySelectorAll('[data-act="edit"]')].find(b => b.offsetParent) || $('#main')).focus({ preventScroll: true });
  const key = shown;
  void load().then(() => { if (other && key === shown && !writing()) back(at); });
}
/** A text that was typed here and that no save has confirmed comes back by itself, whatever the state of the file. */
async function recover(mine, text) {
  if (isPage(file) || writing() || opening || text.readOnly || text.foreign || text.error && text.error.status !== 404) return;
  const start = 'context-room:juice-draft:' + id + '\n' + file + '\n';
  try { if (!Object.keys(localStorage).some(key => key.startsWith(start))) return; } catch { return; }
  try {
    const draft = await (await writer()).draftOf(id, file, text.content || '');
    if (!draft || mine !== reads) return;
    await edit({ at: history.state?.at || null, draft });
    toast('Your unsaved text is back.');
  } catch { notLoaded(); }
}
/** One tap on the text, and not on a link, a box, a diagram or a selection. */
async function tap(event) {
  const start = press;
  if (!event.target.closest('#docProse') || event.target.closest('input, summary, .mermaid-render, figcaption, .diagram-links, [data-mermaid-document]:not(.standalone)') || !start || start.busy || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10 || !getSelection().isCollapsed || !ready()) return;
  const key = shown;
  try { await writer(); } catch { notLoaded(); return; }
  if (key !== shown || !ready()) return;
  const offset = pen.offsetAt(event, page.text.content, $('#docProse')), plain = event.target.closest('.plain-part') && offset !== null;
  const number = plain ? page.text.content.replace(/\r\n?/g, '\n').slice(0, offset).split('\n').length : 0, line = plain ? plainLine($('#docProse'), number) : event.target.closest('[data-line-number]');
  void edit({ at: line ? { line: number || line.dataset.lineNumber, top: line.getBoundingClientRect().top - scroller.getBoundingClientRect().top } : where(), offset });
}
function drawEditing() {
  const outline = isMarkdown() ? engine.markdownOutline(pen.text()) : [], title = titleOf(outline), view = spot && page && list ? verdict() : { state: 'unknown', meta: kindOf(file) };
  said = { ...view, title, heads: sections(outline, title), before: null, after: null, locked: false, card: null };
  titled(title + ' — ' + (spot?.project.title || 'Project') + ' — Context Room');
  paint(part('top'), '<div class="top-line">' + crumbs() + '<div class="top-controls">' + pen.controls() + '</div></div>');
  paint(part('head'), '<h1 class="doc-title">' + esc(title) + '</h1><div class="doc-meta">' + esc(view.meta) + '</div><div class="mobile-actions">' + pen.controls() + '</div>');
  paint(part('find'), ''); paint(part('foot'), '');
  $('#docProse').hidden = true;
  drawPanel();
  pen.status();
  settle(true);
}

// ---------- What an agent points to ----------
const point = () => pointing ||= Promise.all([import('./pointer.js'), sheet('pointer')]).then(([module]) => { pointer = module; }, error => { pointing = null; throw error; });
/** Undefined: this file is not drawn yet. False: the place is not in it. */
export function arrive(want) {
  if (stuck) return true;
  if (!said || place().file !== file || want.lines && diff === null && !said.asset) return undefined;
  if (!pointer) { void point().catch(() => {}); return undefined; }
  if (want.lines && changed()) openPanel('changes');
  return want.lines && !want.target || pointer.show(want, { box, scroller, content: writing() ? pen.text() : said.content, pen: writing() && pen, surface, title: said.title });
}
const drawNotes = () => paint(part('notes'), notes.length && pointer ? pointer.notesHtml(notes) : '');
async function resolveNote(noteId, target) {
  const key = shown;
  target.disabled = true;
  const written = await pointer.resolve(id, file, noteId);
  target.disabled = false;
  if (!written || key !== shown) return;
  notes = notes.filter(note => note.id !== noteId);
  drawNotes();
  ($('[data-act="note-resolve"]', box) || $('#main')).focus({ preventScroll: true });
}

// ---------- Page ----------
const titleOf = outline => list?.find(d => d.path === file)?.title || outline.find(h => h.level === 1)?.text || leaf(file);
const sections = (outline, title) => {
  const kept = outline.filter((h, i) => h.level < 4 && !(h.level === 1 && outline.findIndex(o => o.level === 1) === i && isTwin(h.text, title)));
  const top = Math.min(...kept.map(h => h.level));
  return kept.map(h => ({ ...h, sub: h.level > top }));
};
const contents = heads => '<ul class="toc-list">' + heads.map(h => '<li>' + link('toc-link' + (h.sub ? ' is-sub' : ''), '#' + h.slug, esc(h.text), ' data-jump="' + esc(h.slug) + '"') + '</li>').join('') + '</ul>';
const LOADING = '<div class="opening" role="status"><span class="spinner"></span><span>Opening file…</span></div>' + [[52, 'height:24px;margin-bottom:24px'], [94], [88], [76, 'margin-bottom:28px'], [90], [82], [64]].map(([w, more = '']) => '<div class="skeleton-bar" style="width:' + w + '%;' + more + '"></div>').join('');
const missing = (title, text, actions) => '<div class="missing-card"><h1>' + title + '</h1><p>' + text + '</p>' + (file ? '<div class="missing-path">' + esc(file).replaceAll('/', '/<wbr>') + '</div>' : '') + '<div class="missing-actions">' + actions + '</div></div>';

function neighbours() {
  const docs = order?.includes(file) ? order : list ? byFolder(list).flatMap(group => group.docs.map(d => d.path)) : [];
  const at = docs.indexOf(file), card = path => path && { path, title: list?.find(d => d.path === path)?.title || leaf(path) };
  return at < 0 ? [] : [card(docs[at - 1]), card(docs[at + 1])];
}
function crumbs() {
  const name = spot?.project.title || 'Project', doc = list?.find(d => d.path === file), sep = '<span class="breadcrumb-sep" aria-hidden="true">›</span>';
  return '<nav class="breadcrumb" aria-label="Breadcrumb">' + link('breadcrumb-link', href(), 'Home') + sep + link('breadcrumb-link', href({ project: id }), esc(name))
    + (doc ? sep + link('breadcrumb-link', href({ project: id }), esc(doc.place), ' data-folder="' + esc(doc.folder) + '"') : '') + '</nav>';
}
/** Every state goes through here: the same parts, in the same order. */
function draw() {
  if (writing()) { drawEditing(); return; }
  const wrong = spot && problemOf(spot.project, spot.tree), known = spot && (list && (!docsOf(id).known || list.some(d => d.path === file)) || docsOf(id).error);
  let title = leaf(file) || 'Document', stop = '', top = crumbs(), view = null, text = null;
  const back = link('btn-secondary', href({ project: id }), 'Back to ' + esc(spot?.project.title)), again = button('quiet-btn', 'retry', 'Retry');
  if (!spot) stop = !hub.value && !hub.error ? LOADING : hub.value ? missing('This project is not in Context Room any more', 'It may have been removed on this device.', link('btn-secondary', href(), 'All projects')) : missing('Context Room could not be read', esc(hub.error.message), again);
  else if (wrong) stop = missing(esc(wrong), 'The project folder cannot be read on this device.', back + again);
  else if (!isLocal(spot.project, spot.tree)) stop = missing('This project is shared-only', 'Its files are read inside a proposal.', back);
  else if (pages?.error && isPage(file)) stop = missing('Could not open this file', 'The viewer could not be loaded.', back + again);
  else if (!page || !known || isPage(file) && !pages?.openHtml) stop = LOADING;
  else {
    view = verdict();
    const { error } = page.text;
    if (isBare(error)) stop = missing(error.code === 'file_too_large' ? 'This file is too big to open here' : 'No preview for this file', (page.text.size ? weight(page.text.size) + '. ' : '') + 'Open it with its own app on your computer.', (waits() ? link('btn-yellow', reviewUrl(id, file), 'Enter review') : '') + button('btn-secondary', 'copy-full', 'Copy path') + back);
    else if (view.gone) stop = error?.status === 404 || !error ? missing('This file no longer exists', 'It may have been moved or deleted.', back + again + (view.card ? link('btn-secondary', reviewUrl(id, file), 'Enter review') : '')) : missing('Could not open this file', esc(error.message), back + again);
  }
  const box = part('head'), body = $('#docProse');
  if (stop) closeSurface();
  frameAs(!stop && isPage(file));
  if (!stop && isPage(file)) { drawPage(view, top); return; }
  if (stop) {
    said = null; stuck = stop !== LOADING;
    titled(title + ' — Context Room');
    paint(part('top'), '<div class="top-line">' + top + '</div>');
    paint(box, stop); paint(part('notes'), ''); paint(part('find'), ''); paint(part('foot'), ''); paint(body, '');
    body.hidden = true;
    mode = 'outline'; hold(); paint(panel, '');
    settle(stop !== LOADING);
    return;
  }
  text = prose(view.content);
  title = titleOf(text.outline);
  const heads = sections(text.outline, title), locked = view.state === 'readonly', fixed = locked || Boolean(page.text.foreign || page.soon), [before, after] = neighbours();
  said = { ...view, title, heads, before, after, locked, fixed };
  titled(title + ' — ' + spot.project.title + ' — Context Room');
  paint(part('top'), '<div class="top-line">' + top + '<div class="top-controls">' + (locked ? '' : talkAs('quiet-btn')) + moreAs('quiet-icon-btn') + '</div></div>');
  paint(box, '<h1 class="doc-title">' + esc(title) + '</h1><div class="doc-meta">' + esc(view.meta === 'Read only · Markdown' ? 'Read only' : view.meta) + '</div>'
    + (view.card ? '<div class="review-waiting-card"><div><div class="review-waiting-title">' + view.card.title + '</div><div class="review-waiting-sub">' + view.card.sub + '</div></div>' + link('btn-yellow', reviewUrl(id, file), 'Enter review') + '</div>' : '')
    + '<div class="mobile-actions">' + (fixed || view.card ? '' : button('btn-secondary', 'edit', 'Edit', ' data-key="edit"')) + (locked ? '' : talkAs('btn-secondary')) + moreAs('btn-secondary') + '</div>'
    + (heads.length ? '<div class="mobile-toc"><button type="button" class="mobile-toc-btn" data-act="toc" data-key="toc" aria-expanded="' + Boolean(opened.toc) + '"><span>On this page</span><span aria-hidden="true">▾</span></button><div class="mobile-toc-list' + (opened.toc ? ' is-open' : '') + '">' + contents(heads) + '</div></div>' : ''));
  drawNotes(); paint(part('find'), findBar());

  body.hidden = false;
  const html = (isMarkdown() ? view.content?.trim() : view.content) ? text.html : nothingYet();
  if (body.dataset.of !== shown || drawnHtml !== html) {
    const keep = body.dataset.of === shown ? scroller.scrollTop : null;
    body.dataset.of = shown; drawnHtml = html;
    body.innerHTML = html;
    dress(body, title);
    if (keep !== null) scroller.scrollTop = keep;
    if (finding) search();
    widths();
  }
  const card = (doc, name, next) => doc ? link('doc-nav-card' + (next ? ' is-next' : ''), docUrl(id, doc.path), '<span class="doc-nav-label">' + name + '</span><span class="doc-nav-title">' + (next ? esc(doc.title) + ' →' : '← ' + esc(doc.title)) + '</span>') : '<span></span>';
  paint(part('foot'), (setting('page-buttons') === '1' ? '<div class="page-buttons-bar">' + button('', 'page-up', '‹ Previous page') + button('', 'page-down', 'Next page ›') + '</div>' : '')
    + (before || after ? '<nav class="doc-nav" aria-label="Adjacent documents">' + card(before, 'Previous') + card(after, 'Next', true) + '</nav>' : ''));
  drawPanel();
  settle(true);
  // An address with a section opens there, once; coming back keeps the place that was left.
  if (location.hash !== arrived) { arrived = location.hash; if (arrived && !history.state?.scroll) jump(decode(arrived.slice(1)), { quiet: true }); }
  onScroll();
}
let drawnHtml = null;
/** An empty Markdown can start from a template of the project; the blank one is the file as it is. */
function nothingYet() {
  const bare = /\.md$/.test(file) && !said.fixed && !said.card && !page.text.content?.trim();
  if (bare && templates.id !== id) {
    const mine = templates = { id, list: [], busy: false };
    api('/api/context-hub/project-settings?projectId=' + encodeURIComponent(id)).then(answer => {
      if (templates !== mine) return;
      mine.list = (answer.settings?.markdownTemplates || []).filter(t => t.enabled !== false && t.id !== 'blank');
      if (shown && !writing()) draw();
    }).catch(() => { if (templates === mine) templates.id = ''; });
  }
  return '<p class="doc-empty">This ' + (isMarkdown() ? 'document' : 'file') + ' is empty.</p>'
    + (bare && templates.list.length ? '<div class="template-row" role="group" aria-label="Template"><span class="template-label" aria-hidden="true">Template</span>' + templates.list.map(t => button('btn-secondary', 'template', esc(t.title || t.id), ' data-template="' + esc(t.id) + '"')).join('') + '</div>' : '');
}
/** The Hub gives the text of the template, only if the file is still empty. It opens in the editor, and is saved as any text written here. */
async function fill(templateId) {
  if (templates.busy || !editable()) return;
  const key = shown, project = id, path = file;
  templates.busy = true;
  try {
    const made = await api('/api/markdown/apply-template', { method: 'POST', project, body: { path, title: labelOf(path), templateId, preview: true } });
    templates.busy = false;
    if (key === shown) await edit({ draft: { text: made.content, saved: page.text.content || '', hash: made.contentHash } });
    return;
  } catch (error) { toast(error.message); }
  templates.busy = false;
  if (key !== shown) return;
  await load();
  if (key === shown) $('#main').focus({ preventScroll: true });
}
const findBar = () => finding ? '<div class="find-bar" role="search"><input class="find-input" id="findInput" type="text" placeholder="Find" aria-label="Find in this page" autocomplete="off" autocapitalize="off" spellcheck="false" data-key="find">'
    + button('find-btn', 'find-prev', '‹', ' aria-label="Previous match"') + button('find-btn', 'find-next', '›', ' aria-label="Next match"') + button('find-btn', 'find-exact', 'Exact', ' aria-pressed="false" title="Match upper and lower case"') + '<span class="find-count" role="status"></span>' + button('find-btn is-close', 'find-close', '×', ' aria-label="Close find"') + '</div>' : '';
const moreAs = kind => button(kind, 'more', '⋯', ' aria-label="More options" aria-haspopup="menu" aria-expanded="false" data-key="' + kind + '"' + (kind === 'quiet-icon-btn' ? ' id="moreMenuBtn"' : ''));
const talkAs = kind => !TALKS.test(file) || page?.text.foreign ? '' : button(kind, 'discuss', 'Discuss', ' aria-haspopup="menu" aria-expanded="false" data-key="discuss-' + kind + '"');
/** The same screen for a text and for a page: only its frame changes. */
function frameAs(paged) {
  for (const node of [$('#docContainer', box), panel, shade]) node.classList.toggle('is-page', paged);
  $('.page-surface', box).hidden = !paged;
}
function drawPage(view, top) {
  const asset = ASSET.test(file), locked = view.state === 'readonly', [before, after] = neighbours(), body = $('#docProse');
  body.hidden = true; body.dataset.of = ''; body.replaceChildren();
  surface ||= (asset ? pages.openAsset : pages.openHtml)($('.page-surface', box), { id, file, home: moreButton, openId, at: () => !locked && spot,
    openPath: (path, fragment, fresh) => leave(docUrl(id, path) + fragment, fresh),
    changed: what => { draw(); if (what && finding) search(); } });
  surface.zoom(chosen() / SIZES[0]);
  // JavaScript is only offered for the file as it is now, never for the text under a change that waits.
  if (asset) surface.show(page.text); else surface.show(view.content, view.card && view.state !== 'dependency' ? '' : page.text.contentHash, page.text);
  const title = titleOf(surface.heads()), heads = sections(surface.heads(), title);
  said = { ...view, title, heads, before, after, locked, asset, fixed: true };
  titled(title + ' — ' + spot.project.title + ' — Context Room');
  paint(part('top'), '<div class="app-line">' + top + '<div class="app-controls">' + (surface.canRun() ? button('quiet-btn', 'run', 'Run JavaScript', ' data-key="run"') : '')
    + (asset ? '' : button('quiet-btn', 'headings', 'On this page', ' id="tocBtn" aria-haspopup="dialog" aria-expanded="false" data-key="headings"')) + (locked ? '' : talkAs('quiet-btn')) + moreAs('quiet-icon-btn') + '</div></div>');
  paint(part('head'), view.card ? '<div class="review-bar"><div class="review-bar-text"><strong>' + view.card.title + '</strong><span>' + view.card.sub + '</span></div>' + link('btn-yellow', reviewUrl(id, file), 'Enter review') + '</div>' : '');
  drawNotes(); paint(part('find'), findBar()); paint(part('foot'), '');
  drawPanel();
  settle(true);
  surface.land();
}
function leave(url, fresh) { if (fresh) open(url, '_blank', 'noopener'); else go(url); }
const decode = text => { try { return decodeURIComponent(text); } catch { return text; } };

// ---------- Right panel ----------
function connections() {
  const nodes = facts?.connections?.nodes || [], me = nodes.find(n => n.path === facts.document?.path), seen = new Set();
  return (facts?.connections?.edges || []).map(edge => ({ type: edge.type, out: edge.from === me?.id, doc: nodes.find(n => n.id === (edge.from === me?.id ? edge.to : edge.from)) }))
    .concat((surface ? surface.links() : [...document.querySelectorAll('#docProse a[data-doc-link-resolved]')].map(a => a.dataset.docLinkResolved)).map(path => ({ type: 'link', out: true, doc: { path } })))
    .filter(({ type, out, doc }) => doc?.path && doc !== me && doc.path !== file && !seen.has(type + out + doc.path) && seen.add(type + out + doc.path));
}
/** The graph only knows the documents that declare an ID: without it, « Linked from » cannot be answered. */
const inGraph = () => (facts?.connections?.nodes || []).some(n => n.path === facts.document?.path);
const nameOf = doc => list?.find(d => d.path === doc.path)?.title || doc.label || leaf(doc.path);
const once = links => links.filter((l, i) => links.findIndex(o => o.doc.path === l.doc.path) === i);
const cards = links => once(links).map(({ doc }) => link('dep-card', docUrl(id, doc.path), '<span>' + esc(nameOf(doc)) + '</span><span class="dep-place">' + esc(list?.find(d => d.path === doc.path)?.place || '') + '</span>')).join('');
const row = (label, value, mono = '', after = '') => '<div class="kv-row"><div class="kv-label">' + label + '</div><div class="kv-val' + mono + '">' + value + '</div>' + after + '</div>';
const quiet = text => '<p class="panel-note">' + text + '</p>';
const section = (title, html) => '<div class="right-section"><h2 class="right-heading">' + title + '</h2>' + html + '</div>';
const VERIFIED = { accepted: 'Accepted version', dependency: 'Accepted version', waiting: 'A change is waiting for review', new: 'Not accepted yet', unwatched: 'Not watched', readonly: 'Read only', unknown: 'No accepted version known' };
/** What the metadata says, one line for each value: « key.key: value ». */
const flat = (value, at = '') => value && typeof value === 'object' && Object.keys(value).length ? Object.entries(value).flatMap(([key, next]) => flat(next, at ? at + '.' + key : key)) : [at + ': ' + (typeof value === 'string' ? value : JSON.stringify(value))];
const folded = text => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function metadata() {
  const raw = facts.metadata?.raw || {}, asked = folded(looked.trim());
  if (!Object.keys(raw).length) return 'No metadata.';
  return asked ? flat(raw).filter(line => folded(line).includes(asked)).join('\n') || 'Nothing found.' : JSON.stringify(raw, null, 2);
}
const each = (values, none = 'None') => [...new Set(values.filter(Boolean))].map(esc).join('<br>') || none;
function details() {
  const issues = facts?.health || [], wait = facts ? 'Not available' : 'Reading…';
  const fold = (key, title, text, head = '') => '<button type="button" class="disclosure-btn" data-act="fold" data-fold="' + key + '" data-key="fold-' + key + '" aria-expanded="' + Boolean(opened[key]) + '"><span>' + title + '</span><span aria-hidden="true">▸</span></button>' + (opened[key] ? head + '<pre class="disclosure-body" tabindex="0">' + esc(text) + '</pre>' : '');
  return row('Path', esc(file).replaceAll('/', '/<wbr>'), ' is-mono', button('quiet-btn copy-path', 'copy', 'Copy path'))
    + (HTML.test(file) ? row('Type', 'HTML page') : '') + row('Verified', VERIFIED[said.state])
    + row('Dependencies', !facts || facts.error ? wait : facts.trust?.dependencyFreshness === 'needs-review' ? 'A document it depends on has changed' : dependencies().length ? 'Up to date' : 'None')
    + row(facts?.profiles?.length > 1 ? 'Profiles' : 'Profile', !facts || facts.error ? wait : each((facts.profiles || []).map(p => p.profile?.id))) + row(facts?.identities?.length > 1 ? 'Document IDs' : 'Document ID', !facts || facts.error ? wait : each((facts.identities || []).map(i => i.value)), facts?.identities?.[0] ? ' is-mono' : '')
    + row('Health', !facts || facts.error ? wait : issues.length ? issues.map(i => esc(i.message || i.type)).join('<br>') : 'No issue')
    + (facts && !facts.error ? fold('all', 'All metadata', metadata(), Object.keys(facts.metadata?.raw || {}).length ? '<input class="find-input meta-search" id="metaSearch" type="search" value="' + esc(looked) + '" placeholder="Search keys or values…" aria-label="Search metadata keys or values" autocomplete="off" autocapitalize="off" spellcheck="false" data-key="meta-search">' : '') + fold('raw', 'Raw source', (facts.metadata?.sources || []).map(s => s.raw).filter(Boolean).join('\n\n') || 'No metadata.') : '');
}
const dependencies = () => (facts?.relations || []).filter(r => r.type === 'depends-on');
function panelTab() {
  if (tab === 'details') return details();
  if (!facts) return quiet('Reading…');
  if (facts.error) return quiet('The links of this document could not be read.');
  const all = connections();
  if (tab === 'depends') {
    const found = once(all.filter(l => l.out && l.type === 'depends-on')), lost = dependencies().length - found.length;
    return cards(found) + (lost > 0 ? quiet(lost + (lost === 1 ? ' dependency was' : ' dependencies were') + ' not found in this project.') : '') + quiet(dependencies().length ? 'This document goes back to review when one of these changes.' : 'This document depends on nothing.');
  }
  const images = [...new Set([...document.querySelectorAll('#docProse img[data-md-image]')].map(i => leaf(i.dataset.mdImage)))], links = all.filter(l => !IMAGE.test(l.doc.path) && l.type !== 'depends-on');
  return section('Links to', cards(links.filter(l => l.out)) || quiet('No link.')) + section('Linked from', cards(links.filter(l => !l.out)) || quiet(inGraph() ? 'No link.' : 'Not available for this document.')) + (images.length ? section('Images', images.map(name => '<div class="kv-val is-mono">' + esc(name) + '</div>').join('')) : '');
}
function changes() {
  const lines = diff.patch.split('\n'), from = lines.findIndex(line => line.startsWith('@@')), marks = from < 0 ? [] : lines.slice(from).filter(line => /^[+-]/.test(line) && line.length > 1);
  return '<div class="side-panel-head"><h2>Changes <span class="change-count">+' + diff.additions + ' −' + diff.deletions + '</span></h2>' + button('quiet-btn', 'panel-close', 'Hide', ' id="panelClose"') + '</div>'
    + marks.slice(0, 400).map(line => '<div class="diff-line ' + (line[0] === '+' ? 'is-add' : 'is-del') + '">' + (line[0] === '+' ? '+ ' : '− ') + esc(line.slice(1)) + '</div>').join('')
    + (marks.length > 400 ? quiet('The first 400 lines are shown.') : '') + (said.locked ? '' : button('quiet-btn revert-link', 'revert', 'Revert…'));
}
function drawPanel() {
  let html;
  if (mode === 'changes' && !changed()) mode = 'outline';
  if (mode === 'changes') html = changes();
  else if (mode === 'context') {
    html = '<div class="side-panel-head"><h2>Context</h2>' + button('quiet-icon-btn', 'panel-close', '×', ' id="panelClose" aria-label="Close Context" data-key="panel-close"') + '</div><div class="panel-tabs" role="tablist" aria-label="Context">'
      + [['details', 'Details'], ['links', 'Links'], ['depends', 'Depends on']].map(([key, name]) => '<button type="button" class="panel-tab" role="tab" data-act="tab" data-tab="' + key + '" data-key="tab-' + key + '" id="tab-' + key + '" aria-controls="panelBody" aria-selected="' + (tab === key) + '" tabindex="' + (tab === key ? 0 : -1) + '">' + name + '</button>').join('')
      + '</div><div id="panelBody" role="tabpanel" aria-labelledby="tab-' + tab + '">' + panelTab() + '</div>';
  } else if (surface) html = '';
  else {
    const related = once(connections().filter(l => !IMAGE.test(l.doc.path))).slice(0, 5);
    html = (said.heads.length ? section('On this page', contents(said.heads)) : '') + (related.length ? section('Related', '<ul class="related-list">' + related.map(({ doc }) => '<li>' + link('related-link', docUrl(id, doc.path), esc(nameOf(doc))) + '</li>').join('') + '</ul>') : '')
      + (said.fixed || said.card || writing() ? '' : '<div class="right-footer">' + button('edit-doc-btn', 'edit', PENCIL + '<span>Edit ' + (isMarkdown() ? 'document' : 'file') + '</span>', ' data-key="edit"') + '</div>');
  }
  paint(panel, html);
  hold();
  mark();
}
const changed = () => Boolean(diff?.changed && diff.available !== false && diff.patch);
/** Below 1120 px, and over a page, the panel is a drawer: what is behind it waits. */
function hold() {
  const open = mode !== 'outline';
  panel.classList.toggle('is-open', open);
  shade.classList.toggle('is-open', open);
  $('#main').inert = open && (narrow.matches || Boolean(surface));
}
function openPanel(next) { mode = next; drawPanel(); $('#panelClose', panel)?.focus({ preventScroll: true }); }
function closePanel() {
  mode = 'outline';
  if (said) drawPanel(); else hold();
  moreButton()?.focus({ preventScroll: true });
}
const moreButton = () => [...box.querySelectorAll('[data-act="more"]')].find(b => b.offsetParent);

// ---------- Place in the text ----------
// The parts of a long document that were never on screen have a guessed height, so a distance from the top
// does not find a place again. The line being read, and its distance from the edge, do.
export function where() {
  if (writing()) return pen.where();
  if (surface) return surface.where();
  const text = $('#docProse'), edge = scroller.getBoundingClientRect().top, seen = nodes => [...nodes].find(node => node.getBoundingClientRect().bottom > edge);
  const block = said && text && scroller.scrollTop ? seen(text.children) : null, line = block && (seen(block.querySelectorAll('[data-line-number]')) || block);
  if (line?.matches('.plain-part')) {
    const number = plainLineAt(text, line, edge);
    return { line: number, top: plainLine(text, number).getBoundingClientRect().top - edge };
  }
  const top = line?.dataset.lineNumber ? line.getBoundingClientRect().top - edge : Infinity;
  return top < scroller.clientHeight ? { line: line.dataset.lineNumber, top } : null;
}
export function back(at) {
  if (writing()) return pen.back(at);
  // The reader leaves out some lines of the file, such as its header: the first one that shows is the place.
  const text = $('#docProse'), node = n => $('.plain-part', text) ? plainLine(text, Number(n)) : $('[data-line-number="' + Number(n) + '"]', text), one = at && said && [at, ...at.rest || []].find(({ line: n }) => node(n)?.getClientRects().length);
  if (!one) return false;
  const line = node(one.line), land = () => { scroller.scrollTop += line.getBoundingClientRect().top - scroller.getBoundingClientRect().top - one.top; };
  land();
  // What is above it takes its real height when it comes on screen.
  requestAnimationFrame(() => (line.startContainer || line).isConnected && land());
  return true;
}

// ---------- What the conversation is about ----------
/** The file as it is on the disk, also when the page shows its accepted version. */
export function subject() {
  if (!said) return stuck ? null : undefined;
  if (said.locked || !TALKS.test(file) || !page || page.text.error || page.text.foreign) return null;
  const pages = HTML.test(file), wrote = writing() ? pen.saved() : null, text = wrote ? wrote.content : page.text.content || '', waiting = said.state === 'waiting' || said.state === 'new';
  return { project: id, file, title: said.title, kind: pages ? 'page' : 'doc', text, hash: wrote ? wrote.hash : page.text.contentHash, live: () => writing() ? pen.live() : text, waiting, review: waiting && said.card ? reviewUrl(id, file) : '',
    prose: pages || wrote ? '' : '#docProse', exact: !pages && !wrote && said.content === text, append: pages || said.card ? null : append };
}
/** Dictated words go at the end of the document, through the editor: it keeps them until their save is confirmed. Null: nothing was added. */
async function append(words) {
  if (writing()) await pen.finish();
  if (writing() || !editable()) return null;
  const kept = page.text.content || '', end = kept.match(/\r\n?|\n/)?.[0] || '\n', tail = kept && !kept.endsWith(end) ? end + end : kept && !kept.endsWith(end + end) ? end : '', first = (kept + tail).split(end).length, key = shown;
  await edit({ draft: { text: kept + tail + words.replace(/\r\n?|\n/g, end) + end, saved: kept, hash: page.text.contentHash } });
  if (!writing()) return null;
  await pen.finish();
  if (writing()) return false;
  if (key === shown) {
    const root = $('#docProse'), place = $('.plain-part', root) && plainLine(root, first);
    if (place) {
      const land = () => { if (place.startContainer.isConnected) scroller.scrollTop += place.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientHeight / 2; };
      land(); requestAnimationFrame(land);
      return true;
    }
    const lines = [...document.querySelectorAll('#docProse [data-line-number]')].filter(line => Number(line.dataset.lineNumber) >= first);
    lines[0]?.scrollIntoView({ block: 'center' });
    for (const line of lines) line.classList.add('is-highlighted');
    setTimeout(() => { for (const line of lines) line.classList.remove('is-highlighted'); }, 1800);
  }
  return true;
}

// ---------- Sections ----------
function jump(slug, { quiet: silent = false } = {}) {
  if (writing()) { const head = said.heads.find(h => h.slug === slug); if (head) pen.jump(head.index); return Boolean(head); }
  if (surface) { closeMenu(); surface.jump(slug); return true; }
  const target = [...document.querySelectorAll('#docProse [data-heading-id]')].find(h => h.dataset.headingId === slug);
  if (!target) { if (!silent) toast('This section is not in the document.'); return false; }
  arrived = '#' + encodeURIComponent(slug);
  if (location.hash !== arrived) history.replaceState(history.state, '', arrived);
  arrived = location.hash;
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
  // Long documents are measured as they come on screen: the second call lands exactly.
  target.scrollIntoView();
  requestAnimationFrame(() => target.isConnected && target.scrollIntoView());
  return true;
}
let marking = 0;
function onScroll() { closeMenuOnScroll(); marking ||= requestAnimationFrame(() => { marking = 0; if (said) mark(); }); }
let menuAt = 0;
function closeMenuOnScroll() { if ($('#moreMenu', box).classList.contains('is-open') && Math.abs(scroller.scrollTop - menuAt) > 8) closeMenu(); }
/** The section being read, in the outline. */
function mark() {
  if (writing()) for (const h of said.heads) { const line = pen.lineAt(h.index); if (line) line.dataset.headingId = h.slug; }
  const heads = [...document.querySelectorAll((writing() ? '#docHighlighter' : '#docProse') + ' [data-heading-id]')], line = scroller.getBoundingClientRect().top + 60;
  const listed = new Set(said.heads.map(h => h.slug)), end = scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
  const shownHeads = heads.filter(h => listed.has(h.dataset.headingId)), passed = shownHeads.filter(h => h.getBoundingClientRect().top <= line);
  const now = (end ? shownHeads.at(-1) : passed.at(-1) || shownHeads[0])?.dataset.headingId;
  for (const a of document.querySelectorAll('.toc-link')) {
    const on = a.dataset.jump === now;
    a.classList.toggle('is-active', on);
    if (on) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current');
  }
}

// ---------- Find in page: the text is marked, never changed ----------
export function find() {
  if (!said || said.asset) return;
  if (writing()) { void pen.find(); return; }
  if (mode !== 'outline' && (narrow.matches || surface)) closePanel();
  if (!finding) { finding = true; draw(); search(); }
  // The words of a diagram file are in its source.
  if ($('.mermaid-document.standalone[data-view-mode="rendered"]', box)) { $('.standalone [data-mermaid-view="split"]', box).click(); search(); }
  const input = $('#findInput', box);
  input.value = query;
  input.focus({ preventScroll: true });
  input.select();
  input.scrollIntoView({ block: 'nearest' });
}
const unmark = () => { surface?.unmark(); globalThis.CSS?.highlights?.delete('juice-find'); globalThis.CSS?.highlights?.delete('juice-find-now'); };
const HIDDEN = '.md-sign, .markdown-marker, .markdown-frontmatter, .table-sep, .fence, .is-title-twin, .mermaid-document:not(.standalone) .mermaid-source, svg, script, style';
function search(follow = false) {
  hits = [];
  const wanted = exact ? query : query.toLowerCase();
  if (surface) hits = surface.search(query, exact);
  else if (wanted.trim()) for (const line of box.querySelectorAll('#docProse :is(.markdown-line:not(.md-row), .md-cell, .plain-part, .standalone .mermaid-source)')) {
    if (line.closest(HIDDEN)) continue;
    const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT, node => node.parentElement.closest(HIDDEN) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT), nodes = [];
    let text = '';
    while (walk.nextNode()) { nodes.push([text.length, walk.currentNode]); text += walk.currentNode.data; }
    // Lower case can change the length of a few letters: then the text is compared as it is.
    const low = text.toLowerCase(), hay = exact || low.length !== text.length ? text : low;
    const spotAt = at => { const [from, node] = nodes.findLast(([start]) => start <= at); return [node, at - from]; };
    for (let at = hay.indexOf(wanted); at >= 0; at = hay.indexOf(wanted, at + wanted.length)) {
      const range = document.createRange(), [last, offset] = spotAt(at + wanted.length - 1);
      range.setStart(...spotAt(at)); range.setEnd(last, offset + 1);
      hits.push(range);
    }
  }
  hit = Math.min(hit, Math.max(0, hits.length - 1));
  showHit(follow);
}
function showHit(follow) {
  unmark();
  const count = $('.find-count', box), now = hits[hit];
  if (count) count.textContent = !query.trim() ? '' : hits.length ? hit + 1 + ' of ' + hits.length : 'No match';
  const toggle = $('[data-act="find-exact"]', box);
  toggle?.setAttribute('aria-pressed', String(exact));
  toggle?.classList.toggle('is-active', exact);
  if (!now) return;
  if (surface) surface.mark(hits, now);
  else if (globalThis.Highlight && CSS.highlights) { CSS.highlights.set('juice-find', new Highlight(...hits)); const one = new Highlight(now); one.priority = 1; CSS.highlights.set('juice-find-now', one); }
  else if (!follow) { const chosen = getSelection(); chosen.removeAllRanges(); chosen.addRange(now); }
  if (document.activeElement?.closest?.('.find-bar')) now.startContainer.parentElement.scrollIntoView({ block: 'center' });
}
function step(by) { if (hits.length) { hit = (hit + by + hits.length) % hits.length; showHit(); } }
function closeFind() {
  finding = false; hits = []; unmark(); draw();
  (moreButton() || $('#main')).focus({ preventScroll: true });
}
export function escape() { if (finding) closeFind(); else if (mode !== 'outline') closePanel(); else if (writing()) void pen.finish(); }

// ---------- Text size ----------
const chosen = () => SIZES.find(n => n === Number(setting('reading-size'))) || SIZES[0];
function size() { $('#docContainer', box).style.setProperty('--read', chosen()); surface?.zoom(chosen() / SIZES[0]); }
function sizes() {
  const modal = $('#readingModal', box);
  modal.innerHTML = '<div class="modal-header"><h2 class="modal-title">Text size</h2>' + button('kbd', 'modal-close', 'Esc', ' aria-label="Close"') + '</div><div class="modal-body"><div class="size-pills" role="group" aria-label="Text size">'
    + SIZES.map(n => button('size-pill' + (n === chosen() ? ' is-active' : ''), 'size', n + (n === 17 ? ' Standard' : ''), ' data-size="' + n + '" aria-pressed="' + (n === chosen()) + '"')).join('')
    + '</div>' + (surface ? '' : '<label class="page-buttons-label"><input type="checkbox" id="pageButtons"' + (setting('page-buttons') === '1' ? ' checked' : '') + '><span>Page buttons</span></label>') + '<p class="modal-note">Kept on this device only.</p></div>';
  if (!modal.open) { modal.showModal(); modal.onclose = () => moreButton()?.focus({ preventScroll: true }); }
  $('.size-pill.is-active', modal).focus();
}

// ---------- Menu and clicks ----------
function more(target) {
  const menu = $('#moreMenu', box), { before, after, locked } = said, known = list?.find(d => d.path === file), entry = (act, text, after = '') => button('menu-item', act, '<span>' + text + '</span>' + after, ' role="menuitem"');
  const page = (doc, text) => doc ? link('menu-item', docUrl(id, doc.path), text, ' role="menuitem"') : '';
  const line = '<div class="menu-divider"></div>';
  // Where no Edit button is on screen, it is here: for a keyboard, and for who does not tap the text.
  menu.innerHTML = (ready() && !locked && ![...document.querySelectorAll('[data-act="edit"]')].some(b => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden') ? entry('edit', isMarkdown() ? 'Edit document' : 'Edit file') : '') + entry('context', 'Context') + link('menu-item', classic({ project: id, view: 'graph', graphScope: 'local', file }), 'Local graph', ' role="menuitem"') + line
    + (said.asset ? '' : entry('find', 'Find in page', '<span class="kbd">/</span>') + entry('sizes', 'Text size')) + (changed() ? entry('changes', 'Changes since last commit') : '') + (surface?.hasScripts() ? line + entry('source', 'View HTML and JavaScript') : '')
    + (before || after ? line + page(before, 'Previous file') + page(after, 'Next file') : '') + (locked ? '' : line + (known ? entry('watch', known.watched ? 'Stop watching' : 'Watch this file') : '') + entry('delete', 'Delete…'));
  drop(target, menu);
}
function drop(target, menu) {
  openMenu(target, menu);
  const at = target.getBoundingClientRect(), high = menu.offsetHeight, below = at.bottom + 6;
  menu.style.left = Math.max(8, Math.min(at.right, innerWidth - 8) - menu.offsetWidth) + 'px';
  menu.style.top = Math.max(8, Math.min(below, innerHeight - high - 8)) + 'px';
  menuAt = scroller.scrollTop;
}
async function openId(selector, fresh = false) {
  try {
    const found = await api('/api/context-hub/document-resolve?' + new URLSearchParams({ selector, projectId: id, locationId: id }), { project: id });
    const anchor = found.anchor || selector.split('#')[1] || '';
    const url = found.path && docUrl(id, found.path) + (anchor ? '#' + anchor : '');
    if (surface && url) leave(url, fresh); else if (found.path === file && anchor) jump(decode(anchor)); else if (url) location.assign(url);
  } catch { toast('This document was not found in the project.'); }
}
function onClick(event) {
  const target = event.target.closest('a, button');
  if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (!target) { void tap(event); return; }
  if (target.dataset.act?.startsWith('edit-')) { pen?.run(target.dataset.act); return; }
  const { act, jump: to, docAnchor, docLinkCr: cr, docLinkResolved: path, docLinkAnchor: anchor, folder } = target.dataset;
  if (to || docAnchor || path === file && anchor) { event.preventDefault(); if (opened.toc) { opened.toc = false; draw(); } jump(decode((to || docAnchor || anchor).replace(/^#/, ''))); return; }
  if (cr) { event.preventDefault(); void openId(cr); return; }
  if (folder !== undefined) { remember('folds ' + id, { ...remember('folds ' + id), [folder]: false }); return; }
  if (target.dataset.mermaidView) {
    const figure = target.closest('[data-mermaid-document]');
    figure.dataset.viewMode = target.dataset.mermaidView;
    for (const one of figure.querySelectorAll('[data-mermaid-view]')) { one.classList.toggle('active', one === target); one.setAttribute('aria-pressed', String(one === target)); }
    return;
  }
  const run = {
    more: () => more(target), context: () => { closeMenu(); openPanel('context'); }, changes: () => { closeMenu(); openPanel('changes'); }, 'panel-close': closePanel,
    find: () => { closeMenu(); find(); }, 'find-prev': () => step(-1), 'find-next': () => step(1), 'find-exact': () => { exact = !exact; hit = 0; search(true); }, 'find-close': closeFind,
    sizes: () => { closeMenu(); sizes(); }, size: () => { setting('reading-size', target.dataset.size); size(); sizes(); }, 'modal-close': () => $('#readingModal', box).close(),
    toc: () => { opened.toc = !opened.toc; draw(); }, fold: () => { opened[target.dataset.fold] = !opened[target.dataset.fold]; drawPanel(); }, tab: () => { tab = target.dataset.tab; drawPanel(); },
    discuss: () => talking().then(talk => talk.discuss(target), notLoaded),
    copy: () => copy(file, 'Path copied'), 'copy-full': () => copy(/^[~/]/.test(file) ? file : spot.tree.root.replace(/\/$/, '') + '/' + file, 'Path copied'), 'page-up': () => turn(-1), 'page-down': () => turn(1),
    edit: () => { closeMenu({ focus: true }); void edit(); }, template: () => void fill(target.dataset.template),
    watch: () => { closeMenu({ focus: true }); const { title, watched } = list.find(d => d.path === file), at = [id, file, title], here = location.href; import('./portee.js').then(s => watched ? s.stopWatching(...at, false, () => location.href === here) : s.watchFile(...at), notLoaded); },
    delete: () => { closeMenu(); moreButton()?.focus({ preventScroll: true }); writer().then(p => p.remove({ project: id, file, done: () => { void docsOf(id).load(); go(href({ project: id }), { replace: true }); } }), notLoaded); },
    revert: () => { writer().then(p => p.revert({ project: id, file, revision: diff.revision, done: answer => { if (answer.deleted) { go(href({ project: id }), { replace: true }); return; } diff = null; closePanel(); void load(); } }), notLoaded); },
    run: () => surface.run(said.title), source: () => { closeMenu(); surface.source(said.title); },
    headings: () => { const menu = $('#tocMenu', box); pages.outlineMenu(menu, said.heads); drop(target, menu); if (menu.classList.contains('is-open')) $('input', menu)?.focus({ preventScroll: true }); },
    'note-go': () => { const note = notes.find(n => n.id === target.dataset.id); if (note && pointer.show({ target: { type: note.targetType, value: note.target } }, { box, scroller, content: writing() ? pen.text() : said.content, pen: writing() && pen, surface, title: said.title }) === false) toast('This place is not in the document any more.'); },
    'note-resolve': () => void resolveNote(target.dataset.id, target),
    retry: () => { if (pages?.error) loadPages(); void refreshHub(); if (spot) { void docsOf(id).load(); if (started) void load(); } },
  }[act];
  if (run) run();
}
const widths = () => reach(box);
const turn = by => scroller.scrollBy({ top: by * (scroller.clientHeight - 80) });
