/** Juice — writing in the page: one text file, saved while you type. Loaded on the first use.
 *
 * What protects the text (the rules of a save are shared with the classic page, in doc-save.mjs):
 *   - the project and the file are fixed when the editor opens; a save never follows the address of the page;
 *   - every save carries the version the text was made from; the server writes the file, moves the accepted version, then records the decision;
 *   - every keystroke is kept on this device until the server has confirmed it: another page, a reload, a stopped Hub or a refused save lose nothing;
 *   - a file changed by someone else is never overwritten without a choice made here. */
import { createDocEditor } from '/assets/ui/doc-editor.mjs';
import { buildDefaultMergeText, changedLineRange, fileSaveRequest, fitsKeepalive, hasConflictMarkers, isDiskConflict, isOwnDiskText, rememberSentText } from '/assets/ui/doc-save.mjs';
import { $, act, api, cue, esc, follow, sheet, toast } from './socle.js';

const PAUSE = 2000, DRAFT = 'context-room:juice-draft:', LOCK = 'context-room:juice-pen:', pen = crypto.randomUUID();
const leaf = path => path.slice(path.lastIndexOf('/') + 1), wait = ms => new Promise(done => setTimeout(done, ms));
const button = (kind, name, text, more = '') => '<button type="button" class="' + kind + '" data-act="edit-' + name + '"' + more + '>' + text + '</button>';
const arrow = path => '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + '</svg>';
const UNDO = arrow('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'), REDO = arrow('<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>');
/** How the lines of a file end, by its first one. */
const lineEnd = value => value.match(/\r\n?|\n/)?.[0] || '\n';
/** The text of the editor as it goes to the disk: a line nobody touched keeps its own end, a new one takes `eol`. `was`: the text before this keystroke. */
function withEnds(value, was, eol) {
  if (eol === '\n' && !was.includes('\r')) return value;
  const old = was.split(/(\r\n?|\n)/), now = value.split('\n'), count = (old.length + 1) / 2, most = Math.min(count, now.length);
  let head = 0, tail = 0;
  while (head < most && old[2 * head] === now[head]) head++;
  while (tail < most - head && old[2 * (count - 1 - tail)] === now[now.length - 1 - tail]) tail++;
  const end = i => i >= now.length - tail ? old[2 * (i + count - now.length) + 1] : i < count - tail ? old[2 * i + 1] || eol : eol;
  return now.map((line, i) => i === now.length - 1 ? line : line + end(i)).join('');
}
/** The document being written, and those left before their save was confirmed. */
let job = null;
const left = new Map();

// ---------- Kept on this device ----------
// A page that lives holds a lock with its own name: its drafts are not offered to another tab.
navigator.locks?.request(LOCK + pen, () => new Promise(() => {})).catch(() => {});
const place = (project, file) => DRAFT + project + '\n' + file + '\n';
const drop = key => { try { localStorage.removeItem(key); } catch { /* private window */ } };
function keep(mine) {
  // A job that was taken over shares its key with the new one: it must not touch that draft.
  if (mine.dead) return;
  const key = place(mine.project, mine.file) + pen;
  if (mine.text === mine.saved) { mine.unkept = false; drop(key); return; }
  try {
    localStorage.setItem(key, JSON.stringify({ text: mine.text, saved: mine.saved, hash: mine.hash, sent: mine.sent, at: Date.now() }));
    mine.unkept = false;
  } catch { mine.unkept = true; }
}
/** The text of this file that no save has confirmed: from this page, or from one that is closed. */
export async function draftOf(project, file, content) {
  const start = place(project, file), alive = async () => new Set(((await navigator.locks?.query().catch(() => null))?.held || []).map(lock => lock.name));
  const known = Object.keys(localStorage).filter(key => key.startsWith(start));
  const free = held => known.filter(key => key === start + pen || !held.has(LOCK + key.slice(start.length)));
  let keys = free(await alive());
  // After a reload, the lock of the page that has just closed can live a moment longer.
  if (!keys.length && known.length) { await wait(300); keys = free(await alive()); }
  const drafts = [];
  for (const key of keys) {
    try {
      const draft = JSON.parse(localStorage.getItem(key));
      if (typeof draft.text !== 'string' || typeof draft.saved !== 'string' || !draft.hash || draft.text === content) drop(key); else drafts.push({ ...draft, key });
    } catch { drop(key); }
  }
  return drafts.sort((a, b) => b.at - a.at)[0] || null;
}

// ---------- Saving: one at a time ----------
// `agent`: a file of an agent has its own door, found again each time (its number moves when a folder appears).
const readDisk = mine => mine.agent ? mine.agent.read() : api('/api/file?path=' + encodeURIComponent(mine.file), { project: mine.project });
/** The disk holds another version than expected: this page wrote it, or someone else did. */
function meet(mine, disk) {
  if (isOwnDiskText(disk, mine.saved, mine.sent) || disk.exists && disk.content === mine.text) {
    Object.assign(mine, { saved: disk.content, hash: disk.contentHash, updatedAt: disk.updatedAt, sent: [], conflict: null, turn: mine.turn + 1, wrote: true, taken: true });
    keep(mine);
    return true;
  }
  if (!mine.conflict) cue('attention');
  mine.conflict = { content: disk.exists ? disk.content : '', hash: disk.contentHash, exists: disk.exists };
  return false;
}
function save(mine, { all = false, closing = false } = {}) {
  clearTimeout(mine.timer);
  mine.timer = 0;
  mine.all ||= all;
  mine.saving ||= send(mine, closing).finally(() => { mine.saving = null; mine.all = false; status(mine); });
  status(mine);
  return mine.saving;
}
/** True when the server has confirmed every character. */
async function send(mine, closing) {
  for (let own = 0; mine.text !== mine.saved && !mine.dead;) {
    if (mine.conflict) return false;
    const text = mine.text;
    mine.error = null;
    mine.sent = rememberSentText(mine.sent, text);
    keep(mine);
    status(mine);
    try {
      if (mine.agent && !(closing && mine.startup)) mine.startup = await mine.agent.find();
      const { route, body } = fileSaveRequest(mine.startup || null, mine.file, text, mine.hash);
      const answer = await api(route, { method: 'POST', body, project: mine.project, keepalive: closing && fitsKeepalive(body) });
      Object.assign(mine, { saved: text, hash: answer.contentHash, updatedAt: answer.updatedAt, sent: [], tries: 0, told: '', turn: mine.turn + 1, wrote: true, taken: false });
      keep(mine);
      // The outline and the name of the page follow the text that is saved.
      if (mine === job) mine.redraw();
      if (mine.text !== text && !mine.all) { mine.timer = setTimeout(save, PAUSE, mine); return false; }
    } catch (error) {
      let refused = error;
      if (isDiskConflict(error)) {
        try {
          const disk = await readDisk(mine);
          // An answer was lost after the write: the text on disk is ours, so the save starts again from it. Once.
          if (own++ ? false : meet(mine, disk)) continue;
          if (mine.conflict) { redraw(mine); return false; }
        } catch (unread) { refused = unread; }
      }
      fail(mine, refused);
      return false;
    }
  }
  return true;
}
function fail(mine, error) {
  if (mine.dead) return;
  const away = !error.status;
  // A Hub that has restarted takes no write from an older page: the page is loaded again, and the draft with it.
  mine.stale = error.code === 'review_authority_nonce_required';
  mine.error = away ? 'Context Room does not answer. Your text is kept on this device.' : mine.stale ? 'Context Room has restarted. Reload the page: your text comes back.' : error.message;
  if (mine.told !== mine.error) { mine.told = mine.error; toast(away ? mine.error : 'Not saved: ' + error.message); }
  // Only a silence is tried again without a click: the server gave a reason for the rest.
  if (away) mine.timer = setTimeout(save, Math.min(30_000, 2000 * 2 ** mine.tries++), mine, { all: true });
}
/** Something changed on this device: is it this file? */
export async function check() {
  const mine = job, turn = mine?.turn;
  if (!mine || mine.saving) return;
  const disk = await readDisk(mine).catch(() => null);
  // A save that ended meanwhile makes this answer too old.
  if (!disk || mine !== job || mine.saving || mine.turn !== turn) return;
  if (disk.contentHash === mine.hash) {
    if (mine.conflict) { mine.conflict = null; redraw(mine); }
    if (mine.text !== mine.saved && (mine.error || !mine.timer)) void save(mine);
    return;
  }
  if (mine.conflict?.hash === disk.contentHash) return;
  if (meet(mine, disk)) { if (mine.text !== mine.saved) void save(mine); return; }
  if (mine.touched) { redraw(mine); return; }
  toast('This file changed on disk.');
  giveWay(mine);
}
/** Nothing was typed here: the reader shows the new version, and says if it waits for review. Said a moment before, and never under a hand that writes: a key pressed now keeps the editor open, with the choice of a version. */
function giveWay(mine) {
  clearTimeout(mine.yield);
  mine.yield = setTimeout(() => { if (mine === job && mine.conflict && !mine.touched) close(true); }, 1200);
}
function typed(mine) {
  const first = !mine.touched;
  mine.text = withEnds(mine.source.value, mine.text, mine.eol);
  mine.touched = true;
  clearTimeout(mine.timer);
  mine.timer = 0;
  keep(mine);
  if (mine.text !== mine.saved) mine.timer = setTimeout(save, PAUSE, mine);
  else mine.error = null;
  if (first && mine.conflict) redraw(mine); else status(mine);
}

// ---------- The editor in the page ----------
export const isOpen = () => Boolean(job);
export const text = () => job.source.value;
/** What the disk has, and what is written here with the line ends of the file. */
export const saved = () => ({ content: job.saved, hash: job.hash }), live = () => job.text;
const PLAIN = (line, i) => '<div class="markdown-line" data-line-index="' + i + '">' + esc(line) + '</div>';
/** Only the lines that changed are drawn again, so a long file stays quick. `was`: what is drawn, one entry per line; a code fence changes the lines after it, so its state is part of the entry. */
function drawLines(layer, was, value, render) {
  let fence = false;
  const now = value.split('\n').map(line => { const edge = render !== PLAIN && /^\s*(```|~~~)/.test(line), code = fence || edge; if (edge) fence = !fence; return (code ? '`' : ' ') + line; });
  const most = Math.min(was.length, now.length);
  let head = 0, tail = 0;
  while (head < most && was[head] === now[head]) head++;
  while (tail < most - head && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
  const lines = [...layer.children], fresh = document.createElement('template');
  fresh.innerHTML = now.slice(head, now.length - tail).map((entry, i) => render(entry.slice(1), head + i, entry[0] === '`')).join('');
  layer.insertBefore(fresh.content, lines[was.length - tail] || null);
  for (const line of lines.slice(head, was.length - tail)) line.remove();
  if (was.length !== now.length) for (let i = 1; i <= tail; i++) {
    const { dataset } = lines[was.length - i];
    dataset.lineIndex = now.length - i;
    if (dataset.lineNumber) dataset.lineNumber = now.length - i + 1;
  }
  return now;
}
/** `host`: { project, file, name, box, scroller, render, redraw, done }. `render(line, index, inFence)` draws one line; without it, the text has no layout. `start`: the text on screen, or a draft; `at`: the line to keep in place; `offset`: the caret. */
export async function open(host, { text: content, saved = content, hash, sent = [], key = '' }, { at = null, offset = null } = {}) {
  if (job) return;
  const before = left.get(place(host.project, host.file));
  // The same file was left before its save ended: that work stops, its text is in the draft.
  if (before) { before.dead = true; clearTimeout(before.timer); left.delete(place(host.project, host.file)); }
  const shown = content.replace(/\r\n?/g, '\n');
  const mine = job = { ...host, text: content, saved, hash, sent, eol: lineEnd(saved), source: { value: shown }, touched: content !== saved, turn: 0, tries: 0, timer: 0, saving: null, conflict: null, error: null, all: false };
  keep(mine);
  if (key && key !== place(mine.project, mine.file) + pen && !mine.unkept) drop(key);
  await sheet('edition');
  if (mine !== job) return;
  mine.box.innerHTML = '<div data-part="notice"></div><div class="markdown-editor-shell' + (mine.render ? '' : ' is-plain') + '"><div class="md-editor" id="docHighlighter" aria-hidden="true"></div>'
    + '<textarea class="markdown-editor-input" id="docEditor" aria-label="Text of ' + esc(mine.name) + '" spellcheck="false" autocomplete="off"></textarea><div class="markdown-editor-caret" id="markdownEditorCaret" hidden></div></div>';
  const area = mine.area = $('#docEditor', mine.box), layer = mine.layer = $('#docHighlighter', mine.box);
  let drawn = [];
  const draw = () => { drawn = drawLines(layer, drawn, area.value, mine.render || PLAIN); mine.core?.updateMarkdownEditorVisualSelection(true); };
  let frame = 0;
  area.value = shown;
  draw();
  redraw(mine);
  const nothing = () => {};
  mine.engine = { selected: mine.file, selectedProjectId: mine.project, saved: shown };
  mine.core = createDocEditor({
    el: id => id === 'editor' ? mine.source : id === 'docReader' ? null : document.getElementById(id), state: mine.engine,
    isMacPlatform: () => /Mac|iPhone|iPad/.test(navigator.platform), isDocLinkModifierEventActive: () => false, wireMarkdownEditorDocLinks: nothing,
    updateMarkdownEditorHighlight: () => { frame ||= requestAnimationFrame(() => { frame = 0; draw(); reveal(mine); }); },
    loadTextTools: () => import('/assets/ui/text-tools.mjs'), setStatus: toast, scheduleDocAutosave: () => typed(mine),
    syncMarkdownEditorScroll: nothing, scheduleCodexReferenceActionUpdate: () => dispatchEvent(new Event('juice-select')), updateHeader: nothing, updatePreview: nothing, updateConflictCompareLive: nothing, scheduleConflictCheck: nothing, scheduleSessionStatePush: nothing,
  });
  mine.core.wireRenderedMarkdownEditor();
  area.addEventListener('keydown', () => { if (mine.conflict && !mine.touched) giveWay(mine); requestAnimationFrame(() => reveal(mine)); });
  area.addEventListener('select', () => { if (mine.engine.editorFind?.element.contains(document.activeElement)) reveal(mine, true); });
  // Selecting with the mouse past an edge of the page moves the page.
  area.addEventListener('pointermove', event => {
    if (!mine.engine.markdownPointerSelection) return;
    const { top, bottom } = mine.scroller.getBoundingClientRect(), by = event.clientY < top + 28 ? -24 : event.clientY > bottom - 28 ? 24 : 0;
    if (by) mine.scroller.scrollTop += by;
  });
  for (const name of ['focus', 'blur']) area.addEventListener(name, mine.core.updateMarkdownEditorVisualSelection);
  fit();
  addEventListener('resize', fit);
  addEventListener('keydown', onKey, true);
  document.addEventListener('mousedown', holdFocus);
  const lines = shown.split('\n'), caret = offset ?? Math.max(mine.render ? under(area.value) : 0, lines.slice(0, Math.max(0, Number(at?.line || 1) - 1)).reduce((sum, line) => sum + line.length + 1, 0));
  area.setSelectionRange(caret, caret);
  area.focus({ preventScroll: true });
  mine.core.updateMarkdownEditorVisualSelection();
  if (at) back(at); else if (offset == null) reveal(mine);
  status(mine);
  if (mine.text !== mine.saved) mine.timer = setTimeout(save, PAUSE, mine);
  void check();
}
/** Where writing starts when nobody chose a place: under the header of the document and its title, on the empty line that follows. What is typed at once never breaks them. */
const under = text => /^(?:---\n(?:[\s\S]*?\n)??---[ \t]*(?:\n|$))?(?:(?:[ \t]*\n)*# .*(?:\n|$))?/.exec(text)[0].length;
/** The writing area is as tall as the window and stays under the eye: the browser never scrolls the page to follow its own caret. */
function fit() { job?.box.style.setProperty('--view', job.scroller.clientHeight + 'px'); }
function reveal(mine, middle = false) {
  if (mine !== job) return;
  const caret = $('#markdownEditorCaret', mine.box), { selectionStart, selectionEnd, selectionDirection } = mine.area;
  const target = caret.hidden ? mine.core.markdownEditorDomPosition(selectionDirection === 'backward' ? selectionStart : selectionEnd)?.line : caret;
  if (!target) return;
  const box = mine.scroller.getBoundingClientRect(), seen = globalThis.visualViewport, bottom = Math.min(box.bottom, seen ? seen.offsetTop + seen.height : Infinity), at = target.getBoundingClientRect();
  if (at.top >= box.top + 12 && at.bottom <= bottom - 24) return;
  mine.scroller.scrollTop += middle ? at.top - (box.top + bottom) / 2 : at.top < box.top + 12 ? at.top - box.top - 40 : at.bottom - bottom + 56;
}
export const lineAt = index => job?.layer?.querySelector('.markdown-line[data-line-index="' + index + '"]');
export function where() {
  const mine = job, edge = mine.scroller.getBoundingClientRect().top;
  if (!mine.layer || !mine.scroller.scrollTop) return null;
  // Every line on screen: the reader leaves some of them out, and takes the first one it shows.
  const height = mine.scroller.clientHeight, seen = [];
  for (const node of mine.layer.querySelectorAll('.markdown-line')) {
    const box = node.getBoundingClientRect(), top = box.top - edge;
    if (top >= height) break;
    if (box.bottom > edge) seen.push({ line: Number(node.dataset.lineIndex) + 1, top });
  }
  return seen.length ? { ...seen[0], rest: seen.slice(1) } : null;
}
export function back(at) {
  const line = at && lineAt(at.line - 1);
  if (!line) return false;
  job.scroller.scrollTop += line.getBoundingClientRect().top - job.scroller.getBoundingClientRect().top - at.top;
  return true;
}
export function jump(index) {
  const mine = job, caret = mine.area.value.split('\n').slice(0, index).reduce((sum, line) => sum + line.length + 1, 0);
  mine.area.setSelectionRange(caret, caret);
  mine.area.focus({ preventScroll: true });
  mine.core.updateMarkdownEditorVisualSelection();
  back({ line: index + 1, top: 24 });
}
export const find = () => job.core?.openEditorFind();
/** The place in the source of a point of the reader. */
export function offsetAt(event, source, reader) {
  // A plain text comes in parts: the place in one of them, then where that part starts.
  const part = event.target.closest('.plain-part, .mermaid-source'), at = createDocEditor({ el: () => null, state: {} }).readerSourceOffset(event, source.replace(/\r\n?/g, '\n'), part || reader);
  return part && at !== null ? at + Number(part.dataset.from || 0) : at;
}

// ---------- What the page shows around it ----------
export const controls = () => button('quiet-icon-btn', 'undo', UNDO, ' aria-label="Undo" title="Undo" data-editor-undo data-key="undo"') + button('quiet-icon-btn', 'redo', REDO, ' aria-label="Redo" title="Redo" data-editor-redo data-key="redo"')
  + '<span class="save-status" role="status"></span>' + button('btn-secondary', 'done', 'Done', ' data-key="done"');
/** Buttons and « Saving / Saved »: called after each drawing of the page, and at each step of a save. */
export function status(mine = job) {
  if (!mine || mine !== job) return;
  for (const way of ['undo', 'redo']) for (const one of document.querySelectorAll('[data-editor-' + way + ']')) one.disabled = !mine.core?.editorHistoryAvailable(way);
  const waits = mine.text !== mine.saved, wrong = waits && (mine.conflict || mine.error);
  const html = !waits ? 'Saved' : !wrong ? 'Saving…' : mine.conflict ? 'Not saved' : 'Not saved · ' + (mine.stale ? button('retry-link', 'renew', 'Reload') : button('retry-link', 'retry', 'Retry'));
  for (const box of document.querySelectorAll('.save-status')) {
    if (box.dataset.now !== html) { box.dataset.now = html; box.innerHTML = html; }
    box.classList.toggle('is-error', Boolean(wrong));
    box.title = wrong && mine.error || '';
  }
}
function redraw(mine) {
  if (mine !== job) return;
  const box = $('[data-part="notice"]', mine.box), { conflict } = mine;
  if (box && box.dataset.of !== (conflict?.hash || '')) {
    box.dataset.of = conflict?.hash || '';
    box.innerHTML = conflict ? '<div class="disk-notice" role="alert"><span>' + (conflict.exists ? 'This file also changed on disk. Choose which version to keep before saving.' : 'This file was deleted on disk. Keep your edits to write it again.') + '</span><div class="disk-notice-actions">'
      + (conflict.exists ? button('btn-secondary', 'compare', 'Compare') + button('quiet-btn', 'reload', 'Reload from disk') : '') + button('quiet-btn', 'mine', 'Keep my edits') + '</div></div>' : '';
  }
  mine.redraw();
  status(mine);
}
const holdFocus = event => { if (event.target.closest?.('[data-act="edit-undo"], [data-act="edit-redo"]')) event.preventDefault(); };
function onKey(event) {
  if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 's') return;
  event.preventDefault();
  if (!$('.modal-backdrop.is-open')) void save(job, { all: true });
}
export function run(name) {
  const mine = job;
  if (!mine?.core) return;
  const history = way => { mine.core.applyMarkdownEditorHistory(mine.area, way); mine.area.focus({ preventScroll: true }); mine.core.updateMarkdownEditorVisualSelection(); };
  ({ 'edit-undo': () => history('undo'), 'edit-redo': () => history('redo'), 'edit-done': () => void finish(), 'edit-retry': () => { mine.told = ''; void save(mine, { all: true }); },
    'edit-renew': () => location.reload(), 'edit-compare': () => compare(mine), 'edit-reload': () => reload(mine), 'edit-mine': () => overwrite(mine) })[name]?.();
}

// ---------- Leaving ----------
function close(changed = false) {
  const mine = job, at = where();
  job = null;
  clearTimeout(mine.timer);
  removeEventListener('resize', fit);
  removeEventListener('keydown', onKey, true);
  document.removeEventListener('mousedown', holdFocus);
  globalThis.CSS?.highlights?.delete('markdown-editor-selection');
  mine.box.innerHTML = '';
  if (changed !== null) mine.done({ at, changed, wrote: mine.wrote ? { content: mine.saved, contentHash: mine.hash, updatedAt: mine.updatedAt, accepted: !mine.taken } : null });
}
/** « Done » and Escape: the save first, then the reader at the same line. A text that is not saved stays on screen. */
export async function finish() {
  const mine = job;
  if (!mine || mine.ending) return;
  mine.ending = true;
  if (mine.text !== mine.saved) await save(mine, { all: true });
  mine.ending = false;
  if (mine !== job) return;
  if (mine.text === mine.saved) close(Boolean(mine.conflict));
  else toast(mine.conflict ? 'Choose which version to keep first.' : 'Not saved yet. Your text stays here.');
}
/** Another page opens: the save goes on behind, and the text stays on this device until it is confirmed. */
export function leave() {
  const mine = job;
  if (!mine) return;
  close(null);
  if (mine.text === mine.saved) return;
  const key = place(mine.project, mine.file), lost = () => mine.conflict ? leaf(mine.file) + ' also changed on disk. Open it again to choose a version.' : leaf(mine.file) + ' is not saved yet. Your text is kept: open it again.';
  mine.told = 'silent';
  left.set(key, mine);
  void save(mine, { all: true }).then(done => {
    if (left.get(key) !== mine) return;
    if (done || mine.conflict) left.delete(key);
    if (!done) toast(lost());
  });
}
const flush = () => { for (const mine of [job, ...left.values()]) if (mine && !mine.conflict && mine.text !== mine.saved) void save(mine, { all: true, closing: true }); };
addEventListener('pagehide', flush);
// A tab that closes in Firefox is hidden first, and only what leaves then arrives.
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
// The browser asks only when this device could not keep the text.
addEventListener('beforeunload', event => { if ([job, ...left.values()].some(mine => mine?.unkept)) event.preventDefault(); });

// ---------- The file also changed on disk ----------
/** From here, the text is compared with the version on disk that the human has just seen, and no other. */
function base(mine, seen) { Object.assign(mine, { saved: seen.content, hash: seen.hash, sent: [], conflict: null, error: null, told: '', turn: mine.turn + 1, wrote: true, taken: true }); }
function put(mine, value) {
  const { area } = mine, at = Math.min(area.selectionStart, value.length), sign = name => area.dispatchEvent(new InputEvent(name, { inputType: 'insertReplacementText' }));
  sign('beforeinput');
  area.value = value;
  area.setSelectionRange(at, at);
  sign('input');
}
function takeDisk(mine, seen) {
  base(mine, seen);
  mine.eol = lineEnd(seen.content);
  put(mine, seen.content.replace(/\r\n?/g, '\n'));
  // Nothing was typed since: a file with mixed line ends is not written again.
  clearTimeout(mine.timer);
  Object.assign(mine, { text: seen.content, timer: 0, touched: false });
  keep(mine);
  redraw(mine);
  mine.area.focus({ preventScroll: true });
}
function takeText(mine, seen, value) {
  base(mine, seen);
  if (value !== mine.area.value) put(mine, value);
  typed(mine);
  redraw(mine);
  mine.area.focus({ preventScroll: true });
  void save(mine, { all: true });
}
function reload(mine) {
  const seen = mine.conflict;
  if (!seen) return;
  if (mine.text === mine.saved) { takeDisk(mine, seen); return; }
  void act('ask', { title: 'Reload from disk?', text: 'Your unsaved edits leave the page. Nothing is written.', ok: 'Reload from disk', run: () => () => { if (mine === job) takeDisk(mine, seen); } });
}
function overwrite(mine) {
  const seen = mine.conflict;
  if (!seen) return;
  void act('ask', { title: 'Keep your edits?', text: seen.exists ? 'Your text replaces the version on disk. Context Room keeps a copy of that version.' : 'The file is written again with your text.', ok: 'Keep my edits', run: () => () => { if (mine === job) takeText(mine, seen, mine.area.value); } });
}
/** The lines around the difference; a line the other side does not have is marked. */
function side(lines, others, from, to, mark) {
  const start = Math.max(0, from - 3), end = Math.min(lines.length, to + 3), there = new Set(others), cut = lines.slice(start, Math.min(end, start + 400));
  return (start ? '<div class="compare-cut">…</div>' : '') + cut.map((line, i) => '<div class="' + (start + i >= from && start + i < to && !there.has(line) ? 'diff-line ' + mark : 'compare-line') + '">' + (esc(line) || '&nbsp;') + '</div>').join('') + (start + cut.length < lines.length ? '<div class="compare-cut">…</div>' : '');
}
async function compare(mine) {
  const seen = mine.conflict;
  if (!seen) return;
  const disk = seen.content.replace(/\r\n?/g, '\n'), own = mine.area.value, both = buildDefaultMergeText(mine.saved.replace(/\r\n?/g, '\n'), own, disk);
  const there = disk.split('\n'), here = own.split('\n'), { start, baseEnd, nextEnd } = changedLineRange(there, here);
  const column = (name, html) => '<div><div class="compare-label">' + name + '</div><div class="compare-col" tabindex="0" role="region" aria-label="' + name + '">' + html + '</div></div>';
  const choice = (name, label) => '<button type="button" class="btn-secondary" data-take="' + name + '">' + label + '</button>';
  const win = await act('open', { label: 'Compare versions', wide: true, focus: '[data-close]',
    html: '<div class="modal-header"><h2 class="modal-title">Compare versions</h2><button type="button" class="kbd" data-close aria-label="Close">Esc</button></div><div class="modal-body"><div class="compare-grid">'
      + column('On disk', side(there, here, start, baseEnd, 'is-add')) + column('Your edits', side(here, there, start, nextEnd, 'is-mine'))
      + '</div><label class="compare-label" for="compareMerged">Merged result</label><textarea class="compare-merged" id="compareMerged" spellcheck="false"></textarea><p class="ask-error" role="alert"></p></div>'
      + '<div class="modal-footer">' + choice('disk', 'Use disk') + choice('mine', 'Use mine') + choice('both', 'Use both') + '</div>' });
  if (!win) return;
  $('.modal-window', win.box).classList.add('is-large');
  const merged = $('#compareMerged', win.box);
  merged.value = both;
  win.box.addEventListener('click', event => {
    const take = event.target.closest('[data-take]')?.dataset.take;
    if (!take) return;
    if (take === 'both' && hasConflictMarkers(merged.value) && !hasConflictMarkers(own) && !hasConflictMarkers(disk)) {
      $('.ask-error', win.box).textContent = 'Both versions changed the same lines. Edit the merged result and remove the marks, then click Use both again.';
      merged.focus();
      return;
    }
    void act('close');
    if (mine !== job) return;
    if (take === 'disk') takeDisk(mine, seen); else takeText(mine, seen, take === 'mine' ? own : merged.value);
  });
}

// ---------- Delete and revert ----------
export async function remove({ project, file, folder = false, done }) {
  let manifest;
  // The exact version on screen is the only one the server will delete.
  try { manifest = await api('/api/files/delete-preview', { method: 'POST', body: { paths: [file] }, project }); }
  catch (error) { toast(error.status ? 'Not possible: ' + error.message : 'Context Room does not answer.'); return; }
  const inside = manifest.items[0]?.files;
  void act('ask', { title: 'Delete this ' + (folder ? 'folder' : 'file') + ' from disk?', text: !folder ? '' : inside === 1 ? 'The file in it goes too.' : inside ? 'The ' + inside + ' files in it go too.' : 'It is empty.', html: '<p class="file-path">' + esc(file).replaceAll('/', '/<wbr>') + '</p>', ok: folder ? 'Delete folder' : 'Delete file', busy: 'Deleting…', async run() {
    await api('/api/files/delete', { method: 'POST', body: manifest, project });
    void follow();
    return () => { toast('Deleted ' + file); done(); };
  } });
}
export function revert({ project, file, revision, done }) {
  void act('ask', { title: 'Revert changes since last commit?', text: 'This restores the last accepted version, or the last commit if there is none.', ok: 'Revert', busy: 'Reverting…', async run() {
    const answer = await api('/api/file/revert', { method: 'POST', body: { path: file, expectedRevision: revision }, project });
    void follow();
    // The server goes back to the accepted version when there is one: a text saved here is that version, and stays.
    return () => { toast(answer.reverted ? answer.deleted ? 'Reverted · file removed' : 'Reverted' : 'Nothing to revert: this text is the accepted version.'); done(answer); };
  } });
}
