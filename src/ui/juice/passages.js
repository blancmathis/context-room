/** Juice — the drawing of a changed text, shared by the review of a file (relecture.js) and by a proposal (proposition.js).
 * It keeps nothing: each screen says what is decided, what can be decided and what is folded. */
import { buildExternalReviewBlocks, computeExternalReviewContent, externalReviewIntralineRows, externalReviewRowsForDecision } from '/assets/ui/review-core.mjs';
import { $, closeMenu, esc, menuOpen, openMenu, paint, plural } from './socle.js';
import { dress, engine, reach } from './texte.js';

export const MARKDOWN = /\.(?:md|markdown)$/i, isPage = path => /\.html?$/i.test(path);
const FENCE = /^\s*(?:`{3}|~~~)/;
export const link = (kind, url, text, more = '') => '<a class="' + kind + '" href="' + esc(url) + '"' + more + '>' + text + '</a>';
export const button = (kind, act, text, more = '') => '<button type="button" class="' + kind + '" data-act="' + act + '"' + more + '>' + text + '</button>';
export const LOADING = '<div class="opening" role="status"><span class="spinner"></span><span>Opening file…</span></div>' + [52, 94, 88, 76, 90, 82, 64].map(w => '<div class="skeleton-bar" style="width:' + w + '%"></div>').join('');
export const card = (title, text, actions, path = '') => '<div class="missing-card"><h1>' + title + '</h1><p>' + text + '</p>' + (path ? '<div class="missing-path">' + esc(path).replaceAll('/', '/<wbr>') + '</div>' : '') + '<div class="missing-actions">' + actions + '</div></div>';

/** Where a line stands: in the text, in a block of code, or in the header of the file. */
export function scanner(text, path) {
  const plain = !MARKDOWN.test(path) || text.length > 600_000, lines = text.split('\n'), front = plain ? -1 : engine.markdownFrontmatterEnd(lines);
  let n = 0, fence = '';
  return { get at() { return n; }, get kind() { return plain ? 'code' : n && n <= front ? 'front' : fence ? 'code' : 'text'; }, plain, front, take(line) {
    n++;
    if (plain || n <= front + 1) return;
    const mark = line.match(/^\s*(`{3}|~~~)/)?.[1];
    if (mark) fence = fence ? '' : mark;
  } };
}
const OPTIONS = { renderMermaid: true, semantic: true, interactiveLinks: true, reader: true, figureLines: true };
const mono = lines => '<pre class="plain-text">' + esc(lines.join('\n')) + '</pre>';
const renderCalm = (part, from) => {
  if (part.length <= 120) return engine.renderMarkdownLines(part.join('\n'), { ...OPTIONS, lineOffset: from });
  let out = '';
  for (let i = 0; i < part.length; i += 100) {
    out += '<section class="markdown-section">' + engine.renderMarkdownLines(part.slice(i, i + 100).join('\n'), { ...OPTIONS, lineOffset: from + i }) + '</section>';
  }
  return out;
};
/** Lines without a change. A part that starts inside a block of code stays code. */
export function calm(lines, scan) {
  let html = '', part = [], from = scan.at;
  const kind = scan.kind, close = () => { if (part.length) html += scan.plain || kindNow !== 'text' ? mono(part) : '<div class="calm-text">' + renderCalm(part, from) + '</div>'; part = []; from = scan.at; };
  // The header is one piece when no change cuts it.
  let kindNow = kind === 'text' && !scan.at && scan.front > 0 && lines.length <= scan.front ? 'front' : kind;
  for (const line of lines) {
    part.push(line);
    scan.take(line);
    if (kindNow !== 'text' && scan.kind === 'text' && !scan.plain) { if (kindNow === 'code') part.pop(); close(); kindNow = 'text'; }
  }
  // The sign that opens a block of code says nothing when its first line is a change.
  if (kindNow === 'text' && FENCE.test(part.at(-1)) && scan.kind === 'code') part.pop();
  close();
  return html;
}
/** One version of a passage. Every sign of the file shows here: nothing is accepted without having been on screen. */
function version(rows, sign, marks, scan, label, more = '') {
  const lines = rows.filter(({ row }) => row.type === sign), text = scan.kind === 'text', cls = sign === 'del' ? 'diff-del' : 'diff-add', wrap = html => '<span class="' + cls + '">' + html + '</span>';
  const blank = lines.every(({ row }) => !row.line.trim());
  const body = blank ? '<div class="diff-note">' + (lines.length === 1 ? 'Empty line' : lines.length + ' empty lines') + '</div>' : lines.map(({ row, index }) => {
    const mark = marks.get(index)?.html, code = !text || FENCE.test(row.line) || scan.kind !== 'text';
    scan.take(row.line);
    if (!row.line.trim()) return '<div class="diff-line is-blank"></div>';
    if (code) return '<div class="diff-line is-code">' + (mark || wrap(esc(row.line))) + '</div>';
    const [, before, words] = row.line.match(/^(\s*(?:#{1,6}\s+|>+\s?|(?:[-*+]|\d+[.)])\s+)?)([\s\S]*)$/), head = before.match(/#+/)?.[0].length || 0;
    return '<div class="diff-line' + (head ? ' is-head' : '') + '">' + (before ? '<span class="diff-sign">' + esc(before.replace(/[-*+](?=\s+$)/, '•')) + '</span>' : '') + (mark || wrap(inline(words))) + '</div>';
  }).join('');
  if (blank) for (const { row } of lines) scan.take(row.line);
  return '<div class="diff-box ' + (sign === 'del' ? 'is-accepted' : 'is-proposed') + '"' + more + '><div class="diff-box-label">' + label + '</div>' + body + '</div>';
}
export const inline = text => engine.renderMarkdownInline(text, { interactiveLinks: true });
const place = (from, count) => ' data-edit="' + from + ':' + count + '" title="Click to correct"';
const NAMES = ['Accepted', 'Proposed'];
/** One change in its two versions. `verdicts`: the buttons under it; `correct`: the proposed text can be corrected in place: its box says which lines of the new text it holds. */
export function passage(block, old, now, { verdicts = [], names = NAMES, correct = false } = {}) {
  const rows = block.rows.map((row, index) => ({ row, index })), dels = rows.some(r => r.row.type === 'del'), adds = rows.some(r => r.row.type === 'add'), text = old.kind === 'text' && now.kind === 'text';
  const marks = externalReviewIntralineRows(block.rows, text ? inline : esc, false), trim = type => block.rows.filter(r => r.type === type).map(r => r.line.replace(/\s+/g, ' ').trim()).join('\n');
  const spaces = dels && adds && trim('del') === trim('add') ? '<div class="diff-note">Only spaces change here.</div>' : '';
  const acts = verdicts.length ? '<div class="diff-passage-actions">' + verdicts.map(([verdict, name]) => button('passage-btn', 'passage', name, ' data-verdict="' + verdict + '" data-block="' + block.id + '" aria-label="' + name + ' this change"')).join('') + '</div>' : '';
  return '<div class="diff-passage" data-passage="' + block.id + '" role="group" aria-label="Change"><div class="diff-grid' + (dels && adds ? '' : ' is-single') + '">'
    + (dels ? version(rows, 'del', marks, old, names[0] + (adds ? '' : ' · Removed')) : '') + (adds ? version(rows, 'add', marks, now, names[1] + (dels ? '' : ' · Added'), correct ? place(now.at, rows.filter(r => r.row.type === 'add').length) : '') : '') + '</div>' + spaces + acts + '</div>';
}
/** A passage that was decided: the text it leaves, without a frame. */
export const settled = (block, scan) => '<div class="passage-done" data-passage="' + block.id + '" tabindex="-1">' + calm(externalReviewRowsForDecision(block).map(row => row.line), scan) + '</div>';
/** The place of a passage, to draw it again alone. */
export function still(state) {
  let fence = state.kind === 'code' ? 'code' : '', n = state.at;
  return { get at() { return n; }, get kind() { return state.plain ? 'code' : n && n <= state.front ? 'front' : fence ? 'code' : 'text'; }, plain: state.plain, front: state.front, take(line) { n++; if (!state.plain && n > state.front + 1 && FENCE.test(line)) fence = fence ? '' : 'code'; } };
}
/** The whole text with its changes. `options(block)` is asked for each change that waits; `places` keeps where each change stands. */
export function words({ before, after, decisions, path }, options = () => ({})) {
  const blocks = buildExternalReviewBlocks(before, after, decisions), old = scanner(before, path), now = scanner(after, path), places = new Map();
  const html = blocks.map(block => {
    const lines = type => block.rows.filter(row => row.type === type).map(row => row.line);
    if (block.kind === 'context') { const html = calm(block.rows.map(row => row.line), now); block.rows.forEach(row => old.take(row.line)); return html; }
    const state = { at: now.at, kind: now.kind, plain: now.plain, front: now.front };
    places.set(block.id, state);
    if (!block.decision) return passage(block, old, now, options(block));
    const html = settled(block, still(state));
    lines('del').forEach(line => old.take(line)); lines('add').forEach(line => now.take(line));
    return html;
  }).join('');
  return { html, places };
}
/** A new or a removed file where some blocks only moved: those and the title stay calm in the new file and leave the removed one, the rest is a change. `moved`: their lines, { line, text }. */
export function pieces({ text, path, moved, sign, correct }) {
  const lines = text.replace(/\n$/, '').split('\n'), scan = scanner(text, path), kept = new Set(moved.flatMap(m => m.text.split('\n').map((_, i) => m.line - 1 + i))), runs = [], first = lines.findIndex(line => line.trim());
  if (!scan.plain && /^#\s+\S/.test(lines[first]) && lines[first].length < 200 && lines.slice(first + 1).some(line => line.trim())) kept.add(first);
  let blank = [];
  lines.forEach((line, n) => {
    if (!line.trim()) { blank.push(line); return; }
    const still = kept.has(n), last = runs.at(-1);
    if (last?.still === still) last.lines.push(...blank, line);
    else { if (blank.length) runs.push({ still: true, lines: blank }); runs.push({ still, lines: [line] }); }
    blank = [];
  });
  return runs.map(run => {
    if (run.still) { const text = calm(run.lines, scan); return sign === 'del' ? '' : text; }
    const at = scan.at, rows = run.lines.map((line, index) => ({ row: { type: sign, line }, index }));
    return '<div class="diff-passage" role="group" aria-label="Change"><div class="diff-grid is-single">' + version(rows, sign, new Map(), scan, sign === 'del' ? 'Accepted · Removed' : 'Proposed · Added', correct ? place(at, rows.length) : '') + '</div></div>';
  }).join('');
}
/** A change was decided: it is drawn again alone, the page does not move. */
export function replace(box, block, places) {
  const node = $('[data-passage="' + block.id + '"]', box), held = node.contains(document.activeElement), next = [...box.querySelectorAll('.diff-passage')].find(n => n !== node && node.compareDocumentPosition(n) & 4) || $('.diff-passage:not([data-passage="' + block.id + '"])', box);
  const holder = document.createElement('div');
  holder.innerHTML = settled(block, still(places.get(block.id)));
  const made = holder.firstChild;
  node.replaceWith(made);
  dress(made, '');
  reach(made);
  // The keyboard goes on with the next change; the page does not move.
  if (held) ($('[data-act="passage"]', next || made) || made).focus({ preventScroll: true });
}

/** What a gesture decides: one change (`block`), or every change that waits; Reject takes back all of them.
 * `merged` is the text that is left, `pending` what still waits, `refused` how many changes are out. */
export function verdictOf(before, after, earlier, verdict, block = '') {
  const all = buildExternalReviewBlocks(before, after, earlier).filter(b => b.kind === 'change'), decisions = { ...earlier };
  for (const b of all) if (block ? b.id === block && !b.decision : verdict === 'reject' || !b.decision) decisions[b.id] = verdict;
  const blocks = buildExternalReviewBlocks(before, after, decisions), count = test => blocks.filter(b => b.kind === 'change' && test(b)).length;
  return { all, decisions, blocks, pending: count(b => !b.decision), refused: count(b => b.decision === 'reject'), merged: computeExternalReviewContent(blocks, before, after) };
}

// ---------- What to look at before accepting ----------
const NOUNS = { invisible: ['invisible character', 'Invisible character'], command: ['new shell command', 'Shell command'], env: ['new environment variable', 'Environment variable'], url: ['new URL', 'URL'] };
/** Without a `key`, it is always open. */
export function banner(key, title, summary, rows, foot = '', open = true) {
  const said = '<span><strong>' + title + '</strong>' + (summary ? ' · ' + esc(summary) : '') + '</span>';
  return '<div class="check-banner">' + (!key ? '<div class="check-toggle">' + said + '</div>' : '<button type="button" class="check-toggle" data-act="fold" data-fold="' + key + '" data-key="fold-' + key + '" aria-expanded="' + open + '"><span class="chev" aria-hidden="true">▸</span>' + said + '</button>') + (open ? '<div class="check-body">' + rows + '</div>' + foot : '') + '</div>';
}
const cut = text => text.length > 120 ? text.slice(0, 119) + '…' : text, more = n => n > 8 ? '<div class="check-item-row"><span class="check-line-num">' + (n - 8) + ' more</span></div>' : '';
/** What reads like a command, an address or a hidden sign in the new text. `folded`: what the person closed; nothing in a window. */
export const risks = (signals, folded) => !signals.length ? '' : banner(folded && 'risk', 'Check before accepting', Object.keys(NOUNS).map(kind => { const n = signals.filter(s => s.kind === kind).length; return n ? plural(n, NOUNS[kind][0]) : ''; }).filter(Boolean).join(' · '), signals.slice(0, 8).map(s => '<div class="check-item-row"><span>' + NOUNS[s.kind][1] + '</span><span class="check-code">' + esc(cut(s.label)) + '</span><span class="check-line-num">line ' + s.lines.slice(0, 3).join(', ') + (s.lines.length > 3 ? '…' : '') + '</span></div>').join('') + more(signals.length), '', !folded?.risk);
/** No change to decide on, line by line. */
export const noChange = (before, after) => before === after ? 'No change in the text' : 'Only line breaks change';
/** The documentation checks of the server: a warning, never a refusal. */
export function docChecks(checks, folded) {
  const list = (checks || []).filter(c => /^(?:dead_link|duplicate_doc|duplicate_partial|checks_unavailable)$/.test(c?.type)), dead = list.filter(c => c.type === 'dead_link').length, has = type => list.some(c => c.type === type);
  return !list.length ? '' : banner(folded && 'docs', 'Documentation checks', [dead ? plural(dead, 'new dead link') : '', has('duplicate_doc') ? 'likely duplicate' : '', has('duplicate_partial') ? 'duplicate check partial' : '', has('checks_unavailable') ? 'unavailable' : ''].filter(Boolean).join(' · '), list.slice(0, 8).map(c => '<div class="check-item-row">' + (c.type === 'dead_link' ? '<span class="check-line-num">Line ' + Number(c.line) + '</span>' : '') + '<span>' + esc(c.message) + '</span></div>').join('') + more(list.length), '<div class="check-dead-link">You can still accept.</div>', !folded?.docs);
}
/** The checks were not ready with the file: they are asked once more when a newer file took their place. */
export async function lateChecks(ask) {
  let answer = await ask();
  if (answer.documentChecksSuperseded) answer = await ask();
  return answer.documentChecksSuperseded ? [{ type: 'checks_unavailable', message: 'Documentation checks were skipped: another file was checked first. Open the file again to retry.' }] : answer.documentChecks || [];
}

// ---------- The line of the review, on top and, on a phone, under the thumb ----------
/** The empty parts a review screen is made of. */
export const PARTS = '<div class="is-review-screen"><div data-part="bar"></div><div data-part="strip"></div><div data-part="page"></div><div data-part="low"></div></div><div class="menu-popover is-fixed" id="moreMenu" role="menu" aria-label="Document options"></div>';
/** `nav`: stop and previous; `where`: the place in the series, with next; `share`: how far, in %; `words`: what waits here; `some` changes to go through, `nth` is on screen;
 * `sides(low)`: the versions of an HTML page (`page`); `say`: what just happened; `controls` and `low`: the decision; `two`: two buttons only on a phone. */
export function line(box, { nav = '', where = '', share = 0, words = '', steps = false, some = 0, nth = -1, sides = () => '', page = false, say, controls, low, two, able }) {
  const pos = '<span class="step-pos">' + (nth < 0 ? 1 : nth + 1) + ' of ' + some + '</span>', part = name => $('[data-part="' + name + '"]', box);
  const note = '<span class="review-status' + (say.bad ? ' is-error' : '') + '" role="status" title="' + esc([say.text, say.why].filter(Boolean).join(' · ')) + '">' + esc(say.text) + '</span>' + (say.act || '');
  paint(part('bar'), '<div class="app-line is-review"><nav class="breadcrumb" id="breadcrumbNav" aria-label="Review">' + nav + (where ? where + '<span class="review-sep"></span>' : '')
    + (steps && some === 1 ? button('quiet-btn change-count', 'nextpassage', words + ' ↓', ' data-step="1" data-key="count" title="Go to the next change"') : words ? '<span class="change-count">' + words + '</span>' : '')
    + (steps && some > 1 ? '<span class="change-stepper"><button type="button" class="quiet-icon-btn" data-step="-1" data-key="up" aria-label="Previous change" title="Previous change (↑)">↑</button>' + pos + '<button type="button" class="quiet-icon-btn" data-step="1" data-key="down" aria-label="Next change" title="Next change (↓)">↓</button></span>' : '')
    + sides('') + note + '</nav><div class="app-controls">' + controls
    + button('quiet-icon-btn', 'more', '⋯', ' id="moreBtn" data-key="more" aria-label="More options" aria-haspopup="menu" aria-expanded="false"') + '</div>' + (where ? '<span class="review-progress"><span style="width:' + share + '%"></span></span>' : '') + '</div>');
  paint(part('strip'), (!where && !say.text ? '' : '<div class="mobile-progress-strip"><div class="mobile-progress-meta">' + nav + where + note + '</div>' + (where ? '<div class="progress-track"><div style="width:' + share + '%"></div></div>' : '') + '</div>') + (page ? '<div class="page-tools">' + (sides('m') || '<span>' + words + '</span>') + '<span class="spacer"></span>' + (steps ? (some > 1 ? button('quiet-icon-btn', 'nextpassage', '↑', ' data-step="-1" data-key="m-up" aria-label="Previous change"') + pos : '') + button('quiet-btn', 'nextpassage', 'Next change ↓', ' data-step="1" data-key="m-down"') : '') + button('quiet-icon-btn', 'more', '⋯', ' data-key="m-more" aria-label="More options" aria-haspopup="menu" aria-expanded="false"') + '</div>' : ''));
  paint(part('low'), low ? '<div class="mobile-decision-bar"><div class="mobile-decision-grid' + (two ? ' is-two' : '') + '">' + low + '</div></div>' : '');
  const jump = $('#jumpFirstChangeBtn', box);
  if (jump) { jump.textContent = words; jump.hidden = !steps; }
  for (const b of box.querySelectorAll('[data-act="passage"]')) b.disabled = !able;
}

// ---------- Gestures ----------
/** From the menu to a window: the focus comes back to ⋯. */
export function aside(box, work) {
  closeMenu();
  [...box.querySelectorAll('[data-act="more"]')].find(b => b.offsetParent)?.focus({ preventScroll: true });
  void work();
}
const KEYS = { a: 'accept', r: 'reject', l: 'later', p: 'prev', b: 'side', n: 'step' };
/** The buttons and the keys of a review. `acts`: what each button does; `step`: to the next change; `flip`: to the other version of an HTML page, false when there is none.
 * Gives what takes the keys away. */
export function gestures(box, { acts, step, flip }) {
  box.addEventListener('click', event => {
    const view = event.target.closest('.mermaid-view-modes button');
    if (view) { mermaidView(view); return; }
    const target = event.target.closest('[data-act], [data-step]');
    if (!target || !box.contains(target)) return;
    // The second tap of a double tap was meant for the page before.
    if (event.detail > 1 && /^(?:accept|reject|later|passage|next)$/.test(target.dataset.act || '')) return;
    if (target.dataset.step) step(Number(target.dataset.step)); else void acts[target.dataset.act]?.(target);
  });
  const onKey = event => {
    // A key that is held is one gesture: the next page is not decided by it.
    if (event.repeat && (event.key === 'Enter' || event.key === ' ') && box.contains(event.target) && event.target.closest('button, a')) { event.preventDefault(); return; }
    const name = KEYS[event.key.toLowerCase()];
    if (!name || event.repeat || event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || typing(event.composedPath()[0]) || menuOpen() || $('.app').inert || $('.modal-backdrop.is-open, dialog[open]') || $('#goto').contains(event.composedPath()[0])) return;
    if (name === 'side') { if (flip()) event.preventDefault(); return; }
    // Only a page needs a key here: its frame scrolls with the arrows.
    if (name === 'step') { if ($('.page-host', box)) { event.preventDefault(); step(event.shiftKey ? -1 : 1); } return; }
    const target = $('.app-line [data-act="' + name + '"]', box);
    if (!target || target.disabled) return;
    event.preventDefault();
    void acts[name](target);
  };
  addEventListener('keydown', onKey);
  return () => removeEventListener('keydown', onKey);
}
export const typing = node => Boolean(node?.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/.test(node?.tagName || ''));
/** The menu opens under its button, inside the window. */
export function openUnder(target, node, start = false) {
  openMenu(target, node);
  const spot = target.getBoundingClientRect();
  node.style.left = Math.max(8, Math.min(start ? spot.left : Math.min(spot.right, innerWidth - 8) - node.offsetWidth, innerWidth - node.offsetWidth - 8)) + 'px';
  node.style.top = Math.max(8, Math.min(spot.bottom + 6, innerHeight - node.offsetHeight - 8)) + 'px';
}
/** Goes to the next change that waits, or back. Gives its number. */
let hand = 0;
for (const type of ['wheel', 'touchmove', 'pointerdown', 'keydown']) addEventListener(type, () => { hand++; }, { capture: true, passive: true });
export function stepIn(box, step, dir) {
  const all = [...box.querySelectorAll('.diff-passage')];
  if (!all.length) return -1;
  const to = step < 0 ? dir > 0 ? 0 : all.length - 1 : (step + dir + all.length) % all.length, node = all[to], was = hand;
  const jump = matchMedia('(prefers-reduced-motion: reduce)').matches || all.length > 40 || Math.abs(node.getBoundingClientRect().top) > innerHeight * 3;
  const land = (at, behavior = 'auto') => at.scrollIntoView({ behavior, block: at.offsetHeight > innerHeight * 0.7 ? 'start' : 'center' });
  land(node, jump ? 'auto' : 'smooth');
  // What is above takes its real height when it comes on screen, and a new drawing stops a smooth move: a second look lands, unless a hand moved the page.
  const look = () => { const at = box.querySelectorAll('.diff-passage')[to], spot = at?.getBoundingClientRect(); if (at && was === hand && (spot.top > innerHeight * 0.8 || spot.bottom < innerHeight * 0.2)) land(at); };
  if (jump) requestAnimationFrame(look);
  setTimeout(look, 700);
  node.classList.add('is-flash');
  setTimeout(() => node.classList.remove('is-flash'), 900);
  return to;
}
/** The drawing of a diagram: the picture, its source, or both. */
function mermaidView(view) {
  const figure = view.closest('[data-mermaid-document]');
  figure.dataset.viewMode = view.dataset.mermaidMode || view.dataset.viewMode || view.textContent.trim().toLowerCase();
  for (const b of figure.querySelectorAll('.mermaid-view-modes button')) b.classList.toggle('active', b === view);
}
