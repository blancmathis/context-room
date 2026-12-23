/** Juice — a proposal on one screen: its files one by one, each with its text, its changes and its decision, then the end.
 * Where it comes from is in its own file (proposition-locale.js). The rules of a decision are those of the review of a file (passages.js, review-core.mjs).
 * Nothing is said to be decided before the server answers. */
import { buildExternalReviewBlocks, reviewRiskSignals, summarizeExternalReviewBlocks } from '/assets/ui/review-core.mjs';
import { bytesOf, extensionOf, isDiagram, isOpaque, lineEndingOf, permissionsOf, pictureType, textOf } from '/assets/ui/proposal-media.mjs';
import { $, act, classic, closeMenu, docUrl, emit, esc, follow, go, href, hub, nameOf, paint, place, plural, projectAt, settle, sheet, toast, when } from './socle.js';
import { hide } from './revue.js';
import { MARKDOWN, LOADING, PARTS, aside, banner, button, card, docChecks, gestures, isPage, lateChecks, line, link, openUnder, pieces, replace, risks, stepIn, verdictOf, words } from './passages.js';
import { about, dress, prose, reach } from './texte.js';
import { open as localSource } from './proposition-locale.js';

const VERDICTS = [['accept', 'Accept'], ['reject', 'Reject']], SAID = { accepted: 'Accepted', rejected: 'Rejected', closed: 'Closed', later: 'Later' };
let box = null, deaf = null, turn = 0, spot = null;
/** The proposal: where it comes from, and what this tab knows of it. `listed`: the server gave its files once. */
let source = null, own = null, who = '', at = { project: '', proposal: '' }, listed = false, listError = null, moves = null, movesOf = '';
/** The file on screen. */
let file = '', data = null, drawn = '', step = -1, places = new Map(), folded = {}, field = null, pressed = false, sides = null, asset = null, views = 0;
let busy = '', failure = null, clash = '', renewed = '', shownAt = 0, shownTimer = 0, leaving = false, diagramTimer = 0;
const files = new Map();

// ---------- What this tab keeps ----------
const KEY = 'context-room:juice-proposal:v1:', memory = new Map();
const blank = () => ({ title: '', why: '', at: '', revision: '', files: [], closed: [], over: false, later: {}, mine: {}, parts: {}, drafts: {}, ended: '', said: '' });
function recall(key) {
  if (memory.has(key)) return memory.get(key);
  try { return { ...blank(), ...JSON.parse(sessionStorage.getItem(KEY + key)) }; } catch { return blank(); }
}
function keep() {
  if (!own) return;
  memory.set(who, own);
  try { sessionStorage.setItem(KEY + who, JSON.stringify(own)); } catch { /* storage refused or full: this page still has it */ }
}
const all = () => [...own.files, ...own.closed.filter(c => !own.files.some(f => f.path === c.path)).map(c => ({ path: c.path, kind: '', decision: 'closed' }))].sort((a, b) => a.path < b.path ? -1 : 1);
const entry = path => all().find(f => f.path === path);
const waiting = () => own.over ? [] : own.files.filter(f => !f.decision);
const resultOf = f => f.decision || (own.later[f.path] ? 'later' : '');
const url = (path, end) => href({ view: 'proposal', project: at.project, proposal: at.proposal, file: path, review: end ? 'end' : '' });
const home = () => spot?.project.title || 'the project';

// ---------- The proposal and its files, as the server knows them ----------
function adopt(next) {
  for (const name of ['title', 'why', 'at', 'revision']) if (next[name] !== undefined) own[name] = next[name];
  own.files = next.files;
  if (next.closed) own.closed = next.closed;
  own.over = false; listed = true;
  keep();
  if (movesOf !== own.revision) void readMoves();
}
/** Its files are read again. A proposal that left the list was decided, or taken back: each file says what became of it. */
async function relist() {
  const from = source, mine = own;
  let next;
  try { next = await from.list(); } catch (error) { if (from === source) listError = error; return; }
  if (from !== source || busy) return;
  listError = null;
  if (next) adopt(next);
  else {
    for (const f of mine.files.filter(o => !o.decision)) {
      try { f.decision = (await from.file(f.path)).decision?.status || ''; }
      catch (error) { if (error.code === 'local_proposal_change') { mine.files = mine.files.filter(o => o !== f); mine.closed.push({ path: f.path, reason: '', at: '' }); } }
      if (from !== source) return;
    }
    mine.over = true; listed = true;
    keep();
  }
  emit();
}
async function readMoves() {
  const from = source, revision = movesOf = own.revision;
  let found = null;
  try { found = (await from.moves()).files; } catch { /* the text is shown without them */ }
  if (from !== source || revision !== movesOf) return;
  moves = found;
  if (box && data && !field && !busy) { drawn = ''; draw(); }
}
const clear = bytes => { try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); return true; } catch { return false; } };
async function read(path) {
  const got = await source.file(path), extension = extensionOf(path), versions = [bytesOf(got.beforeBase64), bytesOf(got.afterBase64)].filter(Boolean);
  const media = Boolean(pictureType(extension)) || ['pdf', 'crnb'].includes(extension) || versions.some(bytes => isOpaque(extension, bytes)), before = media ? '' : textOf(bytesOf(got.beforeBase64)), after = media ? '' : textOf(bytesOf(got.afterBase64));
  const hash = got.after?.hash || '';
  return { got, media, clean: !media && versions.every(clear), before, after, kind: got.kind, hash, token: [got.before?.hash, got.before?.mode, hash, got.after?.mode].join(':'), checks: got.documentChecks || [], checking: Boolean(got.documentChecksPending), signals: null, record: null };
}
async function load() {
  const path = file, from = source, mine = ++turn, closed = () => entry(path)?.decision === 'closed';
  if (!path || closed()) return;
  let next;
  try { next = await read(path); } catch (error) { next = { error }; }
  if (mine !== turn || from !== source || path !== file || busy) return;
  if (next.error) {
    // The Hub does not answer for a moment: what is on screen stays.
    if (data && !data.error && !next.error.status) return;
    await relist();
    if (mine !== turn || !box) return;
    if (!closed()) data = next;
    draw();
    return;
  }
  if (next.got.revision !== own.revision) await relist();
  if (mine !== turn || !box) return;
  receive(next);
  void checks(path, next);
  void ahead();
}
/** The next file is read while this one is on screen. */
async function ahead() {
  const from = source, list = all(), next = list.slice(list.findIndex(f => f.path === file) + 1).find(f => !f.decision);
  if (!next || files.has(next.path)) return;
  try { const answer = await read(next.path); if (from === source) files.set(next.path, answer); } catch { /* it is read when it opens */ }
}
async function checks(path, mine) {
  if (!mine.checking) return;
  mine.checking = false;
  try { mine.checks = await lateChecks(() => source.checks(path)); } catch { return; }
  if (mine === data && box) drawChecks();
}
/** A new answer about the file on screen. Another version is said, and no change decided on the old one is kept. */
function receive(next) {
  // A gesture is made again only on the version it was made on.
  if (failure?.path === file && failure.again.token !== next.token) failure = null;
  files.set(file, next);
  const f = entry(file), decision = next.got.decision?.status || '';
  if (f && f.decision !== decision) { f.decision = decision; const mine = own.files.find(o => o.path === file); if (mine) mine.decision = decision; emit(); }
  if (own.parts[file] && own.parts[file].token !== next.token && !decision) delete own.parts[file];
  if (data && !data.error && data.token === next.token) {
    next.signals = data.signals; next.diff = data.diff;
    if (!next.checking) next.checks = data.checking ? next.checks : data.checks;
    data = next;
    if (drawn === stamp()) drawBar(); else draw();
    return;
  }
  if (data && !data.error && !decision && clash !== file) renewed = file;
  clash = '';
  data = next; step = -1; field = null;
  keep();
  draw();
}

// ---------- The text: the version of the agent, or the one the person corrected ----------
const decided = () => entry(file)?.decision || '';
const known = () => Boolean(data && !data.error);
const draft = () => { const made = own.drafts[file]; return made && made.hash === data?.hash ? made.text : null; };
const now = () => draft() ?? data.after;
const partsOf = () => own.parts[file]?.decisions || {};
const namesOf = () => [data.got.rebased || data.got.unseen ? 'Current project file' : 'Accepted', 'Proposed'];
const open = () => known() && !own.over && !decided();
/** A text the person can correct: not one whose letters would be lost. */
const correctable = () => open() && data.clean && data.kind !== 'deleted';
const corrected = () => known() && Boolean(asset ? asset.dirty : draft() !== null);
const changesOf = () => known() && !data.media ? buildExternalReviewBlocks(data.before, now(), partsOf()).filter(b => b.kind === 'change') : [];
const note = decisions => { if (Object.keys(decisions).length) own.parts[file] = { token: data.token, decisions }; else delete own.parts[file]; keep(); };
/** Another text: a change that reads the same keeps its decision. */
function write(text) {
  const read = b => b.rows.map(row => row.type + row.line).join('\n'), group = list => { const map = new Map(); for (const b of list) map.set(read(b), [...(map.get(read(b)) || []), b]); return map; };
  const old = group(changesOf());
  if (text === data.after) delete own.drafts[file]; else own.drafts[file] = { hash: data.hash, text };
  delete own.parts[file];
  const made = {};
  for (const [key, list] of group(changesOf())) if (old.get(key)?.length === list.length) list.forEach((b, i) => { const was = old.get(key)[i].decision; if (was) made[b.id] = was; });
  note(made);
}
/** The proposed text becomes a field, in its place. `from` and `count`: its lines in the text. */
function correct(node, from, count) {
  if (field || busy || !correctable()) return;
  const start = now(), lines = start.split('\n'), end = lineEndingOf(start) === '\r\n' ? '\r' : '', last = lines[from + count - 1]?.endsWith('\r') ? '\r' : '', area = document.createElement('textarea');
  area.className = 'correct-field'; area.spellcheck = false; area.setAttribute('aria-label', 'Proposed text');
  area.value = lines.slice(from, from + count).map(text => text.replace(/\r$/, '')).join('\n');
  const fit = () => { area.style.height = 'auto'; area.style.height = area.scrollHeight + 'px'; };
  area.addEventListener('input', () => {
    const typed = area.value === '' ? [] : area.value.split('\n').map((text, i, list) => text + (i === list.length - 1 ? last : end));
    write([...lines.slice(0, from), ...typed, ...lines.slice(from + count)].join('\n'));
    own.said = ''; fit(); drawBar();
    if (isDiagram(extensionOf(file))) { clearTimeout(diagramTimer); diagramTimer = setTimeout(drawDiagram, 250); }
  });
  area.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); area.blur(); [...box.querySelectorAll('[data-act="more"]')].find(b => b.offsetParent)?.focus({ preventScroll: true }); } });
  // The button that took the focus is pressed first: the page moves after it.
  area.addEventListener('blur', () => { const done = () => setTimeout(() => leaveField(area)); if (pressed) addEventListener('pointerup', done, { once: true }); else done(); });
  for (const part of [...node.children]) if (!part.matches('.diff-box-label')) part.remove();
  node.removeAttribute('title');
  node.append(area);
  field = area;
  fit();
  area.focus({ preventScroll: true });
}
function leaveField(area) {
  if (field !== area) return;
  field = null;
  if (box && area.isConnected) draw();
}
/** From the menu: the first text that can be corrected, or the whole file. */
function startCorrection() {
  const node = $('[data-edit]', box);
  if (node) { node.scrollIntoView({ block: 'center' }); correct(node, ...node.dataset.edit.split(':').map(Number)); return; }
  frame('<article class="md-doc"><h1 class="md-h1">' + esc(nameOf(file)) + '</h1><div class="md-meta-line"><span class="md-path">' + esc(file) + '</span></div><div class="diff-box is-proposed"><div class="diff-box-label">Proposed</div></div></article>');
  // An HTML page is decided when it is seen as a page.
  if (isPage(file)) drawn = '';
  correct($('.diff-box', box), 0, now().split('\n').length);
}
function undoCorrection() {
  closeMenu();
  if (busy) return;
  if (asset) asset.undo(); else { field = null; write(data.after); }
  own.said = ''; drawn = asset ? drawn : '';
  if (asset) drawBar(); else draw();
}

// ---------- Deciding ----------
const stamp = () => [file, data?.token, decided(), own.over].join('\n');
/** The file has been on screen for a moment: a second tap meant for the page before decides nothing here. */
const ready = () => Boolean(open() && !busy && drawn === stamp() && performance.now() - shownAt > 300);
async function decide(verdict, block = '') {
  if (!ready() || verdict === 'accept' && clash === file) return;
  const path = file, d = data, mine = now(), title = nameOf(path), earlier = partsOf();
  let status = verdict + 'ed', body = {}, decisions = null, refused = 0;
  if (asset) { if (verdict === 'accept' && asset.dirty) body = { contentBase64: asset.content() }; }
  else if (verdict === 'accept' || block) {
    const made = verdictOf(d.before, mine, earlier, verdict, block);
    if (block && made.pending) {
      note(made.decisions);
      own.said = 'Change ' + verdict + 'ed.';
      replace(box, made.blocks.find(b => b.id === block), places);
      step = Math.min(step, made.pending - 1);
      drawBar();
      return;
    }
    decisions = made.decisions; refused = made.refused;
    if (refused && refused === made.all.length) status = 'rejected';
    else { status = 'accepted'; if (refused || mine !== d.after) body = { content: refused ? made.merged : mine }; }
  }
  const row = source.row(), from = source;
  busy = path; failure = null; renewed = '';
  drawBar();
  let answer;
  try { answer = await from.decide(path, status, d.got.revision, body); }
  catch (error) { busy = ''; if (from === source) await failed(path, error, { verdict, block, token: d.token }); return; }
  busy = '';
  if (from !== source) return;
  if (decisions && status === 'accepted') note(decisions);
  own.mine[path] = { text: body.content ?? null, media: body.contentBase64 || '' };
  settled(path, answer, row);
  moved(path, (status === 'accepted' ? 'Accepted ' : 'Rejected ') + title + (status === 'accepted' && refused ? ', without ' + plural(refused, 'change') : '') + '.');
}
/** The server decided: nothing of this file waits any more. */
function settled(path, answer, row) {
  delete own.later[path]; delete own.drafts[path]; files.delete(path); clash = '';
  import('./proposition-fichiers.js').then(made => made.forget(who + '\n' + path + '\n')).catch(() => {});
  if (answer) adopt(answer);
  if (row && !waiting().length) hide(row.id, row.token);
  emit();
  void follow();
}
async function failed(path, error, again) {
  const title = nameOf(path), gone = error.name === 'TypeError', row = source.row();
  if (error.code === 'local_proposal_conflict' && error.details?.details?.action === 'compare-current') { clash = path; drawChecks(); drawBar(); $('[data-key="compare"]', box)?.scrollIntoView({ block: 'center' }); return; }
  await relist();
  if (!own) return;
  // The answer was lost, not the decision.
  const result = entry(path)?.decision, meant = again.verdict === 'accept' ? 'accepted' : 'rejected';
  if (gone && !listError && result === meant) { own.mine[path] = { text: null, media: '' }; settled(path, null, row); moved(path, SAID[result] + ' ' + title + '.'); return; }
  const why = gone ? 'Context Room does not answer' : error.message;
  failure = { path, why, again, reload: error.code === 'review_authority_nonce_required' };
  if (!gone) toast(unsaved(title, why));
  emit();
  drawBar();
  if (file === path && !gone) void load();
}
const unsaved = (title, why = '') => 'Not saved · ' + title + '. ' + (why || 'It stays in the proposal.');
function retry() {
  const last = failure;
  if (!last) return;
  // The Hub started again: the page is opened again to speak to it, and says what is still not saved.
  if (last.reload) { own.unsent = { path: last.path, why: '', again: last.again }; keep(); location.reload(); return; }
  if (last.path !== file) { move(last.path); return; }
  if (!ready()) return;
  // The write may have arrived: the file is read first, then the same gesture is made again on the same version.
  // « Not saved » stays said until then.
  const from = source;
  void relist().then(load).then(() => {
    if (from !== source || file !== last.path || !box) return;
    if (decided()) failure = null;
    if (failure === last && !listError && data?.token === last.again.token) void decide(last.again.verdict, last.again.block); else drawBar();
  });
}
/** The file of the project changed: it is shown beside the version of the agent. */
async function compare() {
  if (busy || !known()) return;
  const path = file, from = source, row = source.row();
  busy = path; drawBar();
  let answer, error = null;
  try { answer = await from.compare(path, data.got.revision); } catch (problem) { error = problem; }
  busy = '';
  if (from !== source) return;
  if (error) { toast('Not compared. ' + (error.name === 'TypeError' ? 'Context Room does not answer.' : error.message)); drawBar(); await relist(); void load(); return; }
  adopt(answer);
  files.delete(path);
  if (answer.settled) { settled(path, answer, row); own.said = path + ' in the project already matches the agent\'s version. Nothing is left to decide for this file; no file was written.'; data = null; draw(); return; }
  own.said = 'You compare with the file as it is now.';
  if (file === path) await load();
}
function later() {
  if (!file || busy) return;
  if (!decided()) own.later[file] = 1;
  emit();
  moved(file, 'Saved ' + nameOf(file) + ' for later.');
}
/** After a decision: the next file that waits, or the end. */
function moved(path, said) {
  own.said = said;
  keep();
  if (!box || path !== file) return;
  const list = all(), next = list.slice(list.findIndex(f => f.path === path) + 1).find(f => !f.decision);
  if (next && !own.over) move(next.path); else end('finished');
}
function move(path) { leaving = true; go(url(path)); }
function end(how) { own.ended = how; keep(); go(url('', true)); }
function around(dir) {
  const list = all(), next = list[list.findIndex(f => f.path === file) + dir];
  if (next) move(next.path); else if (dir > 0) end('finished');
}
function rejectRest() {
  closeMenu();
  if (busy) return;
  void act('ask', {
    title: 'Reject the whole proposal?', text: 'The files you did not accept stay as they are in your project. The files you already accepted are kept.', ok: 'Reject proposal', busy: 'Rejecting…',
    look: win => { $('[data-ok]', win.box).classList.add('is-danger'); },
    async run() {
      const from = source, row = source.row(), done = [];
      let error = null;
      busy = 'all'; drawBar();
      try { for (const f of [...waiting()]) { adopt(await from.decide(f.path, 'rejected', own.revision)); own.mine[f.path] = { text: null, media: '' }; done.push(f.path); } }
      catch (problem) { error = problem; }
      busy = '';
      if (from !== source) return;
      done.forEach(path => settled(path, null, row));
      if (error) {
        await relist(); void load();
        throw new Error((done.length ? plural(done.length, 'file') + (done.length === 1 ? ' is' : ' are') + ' rejected, the others are not. ' : '') + (error.name === 'TypeError' ? 'Context Room does not answer.' : error.message));
      }
      return () => { own.said = ''; end('finished'); };
    },
  });
}

// ---------- The bar ----------
function status() {
  const result = decided();
  if (busy && busy !== 'tool') return { text: 'Saving…' };
  if (failure) return { bad: true, text: unsaved(nameOf(failure.path)), why: failure.why, act: button('quiet-btn', 'retry', failure.reload ? 'Reload' : 'Retry', ' data-key="retry"' + (failure.reload || failure.path !== file || ready() ? '' : ' disabled')) };
  if (result === 'closed') return { text: own.said || 'Closed without a decision by you.' };
  if (result) return { text: (own.mine[file] ? 'You ' + result + ' this file.' : 'This file is already ' + result + '.') };
  if (clash === file) return { text: 'Not accepted. The file in your project changed.' };
  if (own.over) return { text: 'This proposal is closed.' };
  if (renewed === file) return { text: 'Changed since this review started. You decide on the version shown.' };
  return { text: corrected() ? 'You corrected this text.' : own.said || own.why || '' };
}
function drawBar() {
  if (!box || !file) return;
  clearTimeout(shownTimer);
  if (known() && !busy && performance.now() - shownAt <= 300) shownTimer = setTimeout(drawBar, 310 - (performance.now() - shownAt));
  const list = all(), n = list.findIndex(f => f.path === file), can = open(), able = ready(), off = able ? '' : ' disabled', blocked = able && clash !== file ? '' : ' disabled', whole = known() && data.kind !== 'modified';
  const left = can && !whole ? changesOf().filter(b => !b.decision) : [], page = known() && !data.media && isPage(file), some = page ? can && !whole && sides?.total || 0 : whole ? can && !data.media ? box.querySelectorAll('.diff-passage').length : 0 : left.length, saves = can && corrected() ? 'Save and accept' : 'Accept file';
  const text = !can || data.media ? '' : data.kind === 'added' ? 'New file' : data.kind === 'deleted' ? 'Removed file' : page ? sides?.words || '' : left.length ? plural(left.length, 'change') + ' left' : changesOf().length ? 'All changes decided' : 'No change in the text';
  const next = kind => button(kind, 'next', n < list.length - 1 ? 'Next file' : 'Finish', ' data-key="go-' + kind + '"');
  line(box, {
    nav: button('quiet-icon-btn', 'stop', '×', ' data-key="stop" aria-label="Stop this review" title="Stop this review. Your decisions are kept."') + button('quiet-icon-btn', 'prev', '‹', ' data-key="prev" aria-label="Previous file" title="Previous file (←)"' + (n > 0 ? '' : ' disabled')),
    where: '<span class="pos-wrap">' + button('pos-btn', 'files', 'File ' + (n + 1) + ' of ' + list.length + '<span class="pos-chev" aria-hidden="true">▾</span>', ' data-key="files" aria-haspopup="menu" aria-expanded="false" title="Files of this proposal"') + '</span>' + button('quiet-icon-btn', 'next', '›', ' data-key="next" aria-label="Next file" title="Next file (→)"'),
    share: Math.round((n + 1) / list.length * 100), words: text, steps: some > (whole ? 1 : 0), some, nth: page ? sides?.at ?? -1 : step, sides: low => sides?.buttons(low) || '', page, say: status(), able,
    controls: !known() ? '' : !can ? next('btn-accept-main') : button('quiet-btn', 'later', 'Later <span class="kbd-line">L</span>', ' id="laterFileBtn" data-key="later" title="Decide later. The file stays in the proposal."')
      + button('quiet-btn', 'reject', 'Reject file <span class="kbd-line">R</span>', ' id="rejectFileBtn" data-key="reject" title="Leaves this file as it is in your project."' + off)
      + (corrected() ? button('quiet-btn', 'undocorrection', 'Undo correction', ' id="undoCorrectionBtn" data-key="undocorrection"' + (busy ? ' disabled' : '')) : '')
      + button('btn-accept-main', 'accept', '<span class="accept-label">' + saves + '</span> <span class="key-cap">A</span>', ' id="acceptFileBtn" data-key="accept" title="' + (known() && data.kind === 'deleted' ? 'Removes this file from your project.' : 'Writes this version in your project.') + '"' + blocked),
    low: !known() ? '' : !can ? next('btn-accept-main') : '<button type="button" class="btn-accept-main" data-act="accept" data-key="m-accept"' + blocked + '>' + saves + '</button><button type="button" class="btn-card-quiet" data-act="reject" data-key="m-reject"' + off + '>Reject file</button>'
      + button('btn-card-quiet', 'later', 'Later', ' data-key="m-later"'),
    two: false,
  });
}

// ---------- What to know before deciding ----------
const notice = (text, more = '') => '<div class="dep-notice"><span>' + text + '</span>' + more + '</div>';
const quote = text => { const first = text.replace(/^[\s#>*+-]+/, '').split(/\s+/).slice(0, 7).join(' '); return '“' + esc(first.length > 70 ? first.slice(0, 69) + '…' : first) + (first.length < text.trim().length ? '…' : '') + '”'; };
/** Blocks that only moved: they came here, or they are kept in another file. */
function movedHere() {
  const here = moves?.find(f => f.path === file)?.moved || [], away = (moves || []).flatMap(f => f.path === file ? [] : f.moved.filter(m => m.from === file).map(m => ({ to: f.path, parts: m.parts, blocks: m.blocks })));
  return { here, away, count: here.reduce((n, m) => n + m.blocks, 0) };
}
/** Where the moved blocks stand in the text on screen. */
function calmParts(kind) {
  const { here, away } = movedHere();
  if (kind === 'deleted') return away.flatMap(m => m.parts.map(p => ({ line: p.fromLine, text: p.text })));
  const parts = here.flatMap(m => m.parts.map(p => ({ line: p.line, text: p.text })));
  if (draft() === null) return parts;
  const text = '\n' + now().replace(/\r\n/g, '\n') + '\n';
  return parts.map(p => ({ p, at: text.indexOf('\n' + p.text + '\n') })).filter(found => found.at >= 0).map(({ p, at }) => ({ text: p.text, line: text.slice(0, at).split('\n').length }));
}
function drawChecks() {
  const part = box && $('[data-part="checks"]', box);
  if (!part || !known()) return;
  const d = data, can = open(), result = decided(), { here, away, count } = movedHere(), lost = own.drafts[file] && own.drafts[file].hash !== d.hash && !result ? own.drafts[file].text : '';
  if (can && !d.media) d.signals ||= d.kind === 'deleted' ? [] : reviewRiskSignals(d.before, d.after);
  const mode = permissionsOf(d.got), seen = can ? sides?.notice() : null;
  paint(part, (clash === file ? notice('The file in your project changed after this proposal was made.', button('passage-btn', 'compare', 'Compare with current file', ' id="compareBtn" data-key="compare"')) : '')
    + (result ? notice('Read only. This decision is taken; it cannot be taken back here.') : own.over ? notice('This proposal is closed. Nothing can be decided here now.') : '')
    + (can && d.got.unseen ? notice('The agent did not have this file in its working copy. You compare the project file today with the agent\'s version.') : '')
    + (can && d.kind === 'deleted' ? notice('Accepting removes this file. Its accepted text can be recovered.') : '') + (mode ? notice(esc(mode)) : '')
    + (!d.media && !d.clean ? notice('This file has letters that are not in UTF-8. It is accepted or rejected as a whole.') : '')
    + (lost ? banner('lost', 'Your corrected text was not saved', 'It is shown here.', '<pre class="plain-text">' + esc(lost) + '</pre>', '', Boolean(folded.lost)) : '')
    + away.map(m => '<div class="check-banner"><div class="check-toggle"><span>' + (m.blocks === 1 ? '1 block is' : m.blocks + ' blocks are') + ' kept, unchanged, in ' + esc(nameOf(m.to)) + '</span></div></div>').join('')
    + (count ? '<div class="check-banner is-moved"><button type="button" class="check-toggle" data-act="fold" data-fold="moved" data-key="fold-moved" aria-expanded="' + Boolean(folded.moved) + '"><span>' + plural(count, 'block') + ' moved here unchanged</span><span class="chev" aria-hidden="true">▸</span></button>' + (folded.moved ? '<div class="check-body">' + here.flatMap(m => m.parts.map(p => '<div class="check-item-row"><span class="check-line-num">Same text</span><span>' + quote(p.text) + ', from ' + esc(nameOf(m.from)) + '</span></div>')).join('') + '</div>' : '') + '</div>' : '')
    + (sides?.said || '') + (seen ? banner('unseen', seen.title, seen.summary, seen.rows, button('quiet-btn', 'source', 'Show the changed lines', ' data-key="source"'), !folded.unseen) : '')
    + (can && !d.media ? risks(d.signals, folded) + docChecks(d.checks, folded) : ''));
}

// ---------- The page ----------
const shut = () => { views++; field = null; clearTimeout(diagramTimer); sides?.close(); sides = null; asset?.close(); asset = null; };
const frame = html => { shut(); const page = $('[data-part="page"]', box); paint(page, '<!--' + views + '-->'); page.innerHTML = html; };
const shownNow = () => { if (drawn !== stamp()) { shownAt = performance.now(); drawn = stamp(); } };
function draw() {
  if (!box || !file || !own) return;
  document.title = nameOf(file) + ' — ' + (own.title || 'Proposal') + ' — ' + home() + ' — Context Room';
  const closed = decided() === 'closed' && own.closed.find(c => c.path === file);
  if (closed) {
    drawn = '';
    frame(card('Closed without a decision', '<strong>' + esc(file) + '</strong>: ' + (closed.reason ? closed.reason === 'deleted-both-sides' ? 'deleted on both sides. ' : 'already in the project. ' : '') + 'Closed without a decision by you' + (closed.at ? ' (Compare with current file), ' + esc(when(closed.at)) : '') + '. No file was written.', button('btn-secondary', 'next', 'Next file ›')));
    drawBar(); settle(true); return;
  }
  if (!data) { drawn = ''; frame(LOADING); drawBar(); settle(false); return; }
  if (data.error) { drawn = ''; frame(card('This file could not be read', esc(data.error.name === 'TypeError' ? 'Context Room does not answer.' : data.error.message), button('btn-yellow', 'again', 'Try again') + link('btn-secondary', classic({ project: at.project }), 'Open the classic page'), file)); drawBar(); settle(true); return; }
  about(at.project, file);
  if (data.media) { void drawAsset(); return; }
  const result = decided(), mine = own.mine[file];
  if (isPage(file) && !(result === 'accepted' && data.kind === 'deleted') && !(result === 'rejected' && data.kind === 'added')) { void drawPage(); return; }
  const kept = result === 'accepted' ? mine?.text ?? data.after : result === 'rejected' ? data.before : null, d = data;
  let body, kind = '';
  if (result === 'accepted' && d.kind === 'deleted') body = '<p class="doc-empty">This file is removed from your project.</p>';
  else if (result === 'rejected' && d.kind === 'added') body = '<p class="doc-empty">This file is not in your project.</p>';
  else if (kept !== null) body = prose(kept).html || '<p class="doc-empty">This document is empty.</p>';
  else if (d.kind !== 'modified') {
    const removed = d.kind === 'deleted', parts = calmParts(d.kind), text = removed ? d.before : now();
    if (parts.length) body = pieces({ text, path: file, moved: parts, sign: removed ? 'del' : 'add', correct: correctable() });
    else { body = prose(text).html || '<p class="doc-empty">This document is empty.</p>'; kind = removed ? ' removed-body' : ' new-file-body'; }
  } else if (!changesOf().length) body = prose(now()).html || '<p class="doc-empty">This document is empty.</p>';
  else {
    const made = words({ before: d.before, after: now(), decisions: partsOf(), path: file }, () => ({ verdicts: correctable() ? VERDICTS : [], names: namesOf(), correct: correctable() }));
    places = made.places; body = made.html;
  }
  const head = MARKDOWN.test(file) && prose(kept ?? (d.kind === 'deleted' ? d.before : now())).outline[0], title = head?.level === 1 && head.text.length < 200 ? head.text : nameOf(file), sum = summarizeExternalReviewBlocks(buildExternalReviewBlocks(d.before, now()));
  frame('<article class="md-doc"><div class="md-eyebrow">' + esc(source.origin + ' · ' + own.title) + '</div><h1 class="md-h1">' + esc(title) + '</h1><div class="md-meta-line"><span class="md-path">' + esc(file).replaceAll('/', '/<wbr>') + '</span>' + (result ? '' : '<span class="md-dot">·</span>') + (d.kind === 'modified' ? '<button type="button" class="md-changes-link" id="jumpFirstChangeBtn" data-act="nextpassage" hidden></button>' : '')
    + (result ? '' : d.kind === 'added' ? '<span class="md-new">This file is new</span>' : '<span class="md-stats">' + (d.kind === 'deleted' ? '' : '<span class="is-plus">+' + sum.additions + '</span> ') + '<span class="is-minus">−' + sum.deletions + '</span></span>')
    + button('quiet-icon-btn md-mobile-more', 'more', '⋯', ' aria-label="More options" aria-haspopup="menu" aria-expanded="false"') + '</div><div data-part="checks"></div><div class="prose' + kind + '" id="reviewProse">' + body + '</div>' + (isDiagram(extensionOf(file)) && !result ? '<div data-part="diagram"></div>' : '') + '</article>');
  const text = $('#reviewProse', box);
  dress(text, title);
  reach(text);
  shownNow();
  drawChecks(); drawBar();
  if (isDiagram(extensionOf(file))) void drawDiagram();
  settle(true);
}
async function drawDiagram() {
  const mine = views, module = await import('./proposition-fichiers.js').catch(() => null), host = box && $('[data-part="diagram"]', box);
  if (module && host && mine === views) module.diagrams(host, [[namesOf()[0], data.before], [namesOf()[1], now()]].filter(([, text]) => text));
}
/** An HTML page shows as a page, in a closed frame. It can be decided once that frame is on screen. */
async function drawPage() {
  const path = file, d = data, mineText = decided() === 'accepted' ? own.mine[path]?.text ?? d.after : now(), key = [who, path, d.token, mineText === d.after ? '' : mineText].join('\n'), from = source;
  if (sides?.key === key) { shownNow(); drawChecks(); drawBar(); settle(true); return; }
  frame('<div class="page-review"><div data-part="checks"></div><div class="page-host"></div></div>');
  drawn = '';
  const mine = views;
  drawChecks(); drawBar();
  let made;
  try { [made] = await Promise.all([import('./relecture-html.js'), sheet('relecture-html')]); } catch { /* said below */ }
  if (!box || mine !== views) return;
  if (!made) { frame(card('This page could not be shown', 'Context Room does not answer.', button('btn-yellow', 'again', 'Try again'), path)); settle(true); return; }
  const changes = buildExternalReviewBlocks(d.before, mineText).filter(b => b.kind === 'change').length;
  sides = made.openReview($('.page-host', box), { id: at.project, file: path, d: { before: d.before, after: mineText, kind: d.kind, changes, away: d.kind === 'deleted', compared: true, locked: false }, staged: false, key,
    async read(name, side) { const { mimeType, data } = await from.resource(name, side, d.got.revision); return mimeType === 'text/css' ? { content: textOf(bytesOf(data)) } : { dataUrl: 'data:' + mimeType + ';base64,' + data }; },
    shown() { if (mine !== views) return; shownNow(); drawChecks(); drawBar(); settle(true); }, changed() { if (mine === views) { drawChecks(); drawBar(); } } });
  // Nothing to see on the page: what changed is open at once.
  folded.unseen = sides.total > 0;
  drawChecks(); drawBar();
}
/** A picture, a PDF, a notebook: both versions, side by side. */
async function drawAsset() {
  const path = file, d = data;
  if (asset && drawn === stamp()) { drawChecks(); drawBar(); settle(true); return; }
  frame('<article class="md-doc is-wide"><div class="md-eyebrow">' + esc(source.origin + ' · ' + own.title) + '</div><h1 class="md-h1">' + esc(nameOf(path)) + '</h1><div class="md-meta-line"><span class="md-path">' + esc(path).replaceAll('/', '/<wbr>') + '</span>' + (d.kind === 'added' ? '<span class="md-dot">·</span><span class="md-new">This file is new</span>' : '')
    + button('quiet-icon-btn md-mobile-more', 'more', '⋯', ' aria-label="More options" aria-haspopup="menu" aria-expanded="false"') + '</div><div data-part="checks"></div><div data-part="asset"></div></article>');
  drawn = '';
  const mine = views;
  drawChecks(); drawBar();
  const made = await import('./proposition-fichiers.js').catch(() => null);
  if (!box || mine !== views) return;
  if (!made) { frame(card('This file could not be shown', 'Context Room does not answer.', button('btn-yellow', 'again', 'Try again'), path)); settle(true); return; }
  const kept = own.mine[path]?.media;
  asset = made.open($('[data-part="asset"]', box), { project: at.project, proposal: at.proposal, file: kept ? { ...d.got, afterBase64: kept } : d.got, key: who + '\n' + path + '\n' + d.hash, names: namesOf(), editable: open(),
    say(text, bad) { if (bad) toast(text); else { own.said = text; drawBar(); } }, busy(value) { busy = value ? 'tool' : ''; drawBar(); }, changed() { own.said = ''; drawBar(); } });
  shownNow();
  drawBar(); settle(true);
}

// ---------- The end ----------
function drawEnd() {
  file = ''; data = null; drawn = '';
  for (const part of ['bar', 'strip', 'low']) paint($('[data-part="' + part + '"]', box), '');
  const list = all(), rest = list.filter(f => !f.decision), can = waiting(), first = can.find(f => !own.later[f.path]) || can[0], stopped = own.ended === 'stopped' && can.length, how = result => list.filter(f => resultOf(f) === result).length;
  const sub = [own.title, how('accepted') && how('accepted') + ' accepted', how('rejected') && how('rejected') + ' rejected', how('closed') && how('closed') + ' closed without a decision', can.length && can.length + (can.every(f => own.later[f.path]) ? ' for later' : ' not decided')].filter(Boolean).join(' · ');
  const sep = '<span class="breadcrumb-sep" aria-hidden="true">›</span>', crumb = (to, text) => link('breadcrumb-link', href(to), text);
  document.title = 'Review — ' + (own.title || 'Proposal') + ' — ' + home() + ' — Context Room';
  shut();
  paint($('[data-part="page"]', box), '<div class="app-line"><nav class="breadcrumb" aria-label="Breadcrumb">' + crumb({}, 'Home') + sep + crumb({ project: at.project }, esc(home())) + sep + crumb({ project: at.project }, 'Proposals') + '</nav></div><div class="finished-wrap is-proposal"><h1 class="finished-h1">' + (stopped ? 'Review stopped' : can.length ? plural(can.length, 'file') + ' left' : 'Review finished') + '</h1><p class="finished-sub">' + esc(sub) + (rest.length ? '<br>' + (own.over ? 'This proposal is closed. ' : '') + (how('accepted') ? 'Accepted files are in your project. ' : '') + (own.over ? '' : 'Only what is left stays in the proposal.') : '') + '</p><div class="finished-list">'
    + list.map(f => { const result = resultOf(f), kind = result === 'accepted' || result === 'rejected' ? ' is-' + result : ''; return '<div class="finished-row"><span class="finished-title">' + link('', url(f.path), esc(nameOf(f.path))) + '</span><span class="finished-result' + kind + '">' + (SAID[result] || 'Not decided') + '</span></div>'; }).join('')
    + '</div><div class="finished-actions">'
    + (first ? link('btn-yellow-pill', url(first.path), 'Continue', ' id="continueReviewBtn" data-key="continue"') + link('quiet-btn', href({ project: at.project }), 'Back to ' + esc(home())) : link('btn-yellow-pill', href({ project: at.project }), 'Back to ' + esc(home()), ' data-key="home"')) + '</div></div>');
  settle(true);
}

// ---------- The menus ----------
function filesMenu(target) {
  const node = $('#fileMenu', box), sign = f => { const result = resultOf(f); return f.decision ? '<span class="menu-item-side is-' + result + '">' + SAID[result] + '</span>' : '<span class="menu-item-side">' + ({ added: 'New', deleted: 'Removed' }[f.kind] || '') + '<span class="pending-dot" role="img" aria-label="Awaiting review"></span></span>'; };
  node.innerHTML = '<div class="file-menu-head"><div class="file-menu-title">' + esc(own.title) + '</div><div class="file-menu-sub">' + [home(), 'From an agent', own.at && when(own.at)].filter(Boolean).map(esc).join(' · ') + '</div>' + (own.why ? '<p class="file-menu-why">' + esc(own.why) + '</p>' : '') + '</div><div class="menu-divider"></div>'
    + all().map(f => button('menu-item' + (f.path === file ? ' is-current' : ''), 'pick', '<span class="menu-item-title">' + esc(nameOf(f.path)) + '</span>' + sign(f), ' role="menuitem" title="' + esc(f.path) + '" data-path="' + esc(f.path) + '"' + (f.path === file ? ' aria-current="true"' : ''))).join('')
    + (waiting().length ? '<div class="menu-divider"></div>' + button('menu-item', 'rejectall', '<span>Reject the whole proposal…</span>', ' role="menuitem"') : '');
  openUnder(target, node, true);
}
/** A file that is not in the project yet has no page to discuss or to mark. */
function menu(target) {
  const node = $('#moreMenu', box), result = decided(), there = known() && (data.kind === 'added' ? result === 'accepted' : !(data.kind === 'deleted' && result === 'accepted')), old = classic({ project: at.project, view: 'file', file }), item = (name, text) => button('menu-item', name, '<span>' + text + '</span>', ' role="menuitem"'), rule = '<div class="menu-divider"></div>';
  node.innerHTML = (there ? link('menu-item', old, 'Discuss', ' role="menuitem"') + link('menu-item', old, 'Mark a passage', ' role="menuitem"') : '') + (correctable() ? item('correct', 'Correct the proposed text') : '') + (open() && corrected() && matchMedia('(max-width: 820px)').matches ? item('undocorrection', 'Undo correction') : '') + (there || correctable() ? rule : '') + item('why', 'Why review this file') + item('context', 'Context')
    + (sides && data.kind === 'modified' ? item('source', 'Changed lines') : '') + (there ? item('changes', 'Changes since last commit') + rule + item('delete', 'Delete…') : '');
  openUnder(target, node);
}
const extra = name => aside(box, async () => {
  const path = file, d = data;
  try { await (await import('./relecture-menu.js'))[name]({ projectId: at.project, projectTitle: home(), path, title: nameOf(path) }, d, () => { void follow(); void load(); }); } catch { toast('Not loaded. Check the connection and try again.'); }
});

// ---------- Gestures ----------
function stepTo(dir) {
  if (sides) sides.step(dir); else step = stepIn(box, step, dir);
  drawBar();
}
/** A change is decided while its text is a field: the text is drawn first, with its new changes. */
function passage(target) {
  const nodes = [...box.querySelectorAll('.diff-passage')], n = nodes.indexOf(target.closest('.diff-passage'));
  if (!field) { void decide(target.dataset.verdict, target.dataset.block); return; }
  field = null; draw();
  const again = [...box.querySelectorAll('.diff-passage')];
  if (again.length === nodes.length && again[n]) void decide(target.dataset.verdict, again[n].dataset.passage);
}
const ACTS = {
  accept: () => decide('accept'), reject: () => decide('reject'), later, passage, undocorrection: undoCorrection, retry, compare, files: filesMenu, more: menu,
  stop: () => end('stopped'), prev: () => around(-1), next: () => around(1), nextpassage: () => stepTo(1), pick: b => { const path = b.dataset.path; closeMenu({ focus: true }); if (path !== file) move(path); }, rejectall: rejectRest,
  again: () => { data = null; listError = null; if (!listed) { update(); void begin(); return; } draw(); void load(); }, fold: b => { const key = b.dataset.fold; folded[key] = !folded[key]; drawChecks(); },
  correct: () => aside(box, startCorrection), why: () => extra('why'), context: () => extra('context'), changes: () => extra('changes'), delete: () => extra('erase'),
  side: b => { sides?.show(b.dataset.side); drawBar(); }, source: () => aside(box, () => sides?.source()),
};
const press = () => { pressed = true; }, release = () => { pressed = false; };

export function mount(target) {
  box = target;
  box.innerHTML = PARTS + '<div class="menu-popover is-fixed file-menu" id="fileMenu" role="menu" aria-label="Files of this proposal"></div>';
  deaf = gestures(box, { acts: ACTS, step: stepTo, flip() { if (!sides) return false; sides.show(sides.side === 'before' ? 'after' : 'before'); drawBar(); return true; } });
  box.addEventListener('click', event => {
    const node = event.target.closest('[data-edit]');
    if (node && !field && !event.target.closest('a, button, textarea') && !String(getSelection())) correct(node, ...node.dataset.edit.split(':').map(Number));
  });
  addEventListener('pointerdown', press, true); addEventListener('pointerup', release); addEventListener('pointercancel', release);
}
export function unmount() {
  deaf();
  removeEventListener('pointerdown', press, true); removeEventListener('pointerup', release); removeEventListener('pointercancel', release);
  clearTimeout(shownTimer);
  turn++;
  shut();
  if (own) { own.said = ''; keep(); }
  box = null; source = null; own = null; who = ''; file = ''; data = null; busy = ''; failure = null; files.clear();
}
async function begin() {
  const from = source;
  await relist();
  if (from === source && box) update();
}
export function update() {
  const to = place();
  if (!box || to.view !== 'proposal') return;
  const key = to.project + '\n' + to.proposal, wait = html => { file = ''; data = null; for (const part of ['bar', 'strip', 'low']) paint($('[data-part="' + part + '"]', box), ''); shut(); paint($('[data-part="page"]', box), html); };
  spot = projectAt(to.project);
  if (key !== who) {
    if (own) keep();
    who = key; at = { project: to.project, proposal: to.proposal }; source = localSource(at.project, at.proposal); own = recall(key);
    listed = own.files.length > 0; listError = null; moves = null; movesOf = ''; file = ''; data = null; busy = ''; failure = own.unsent || null; own.unsent = null; clash = ''; renewed = ''; files.clear();
    if (!leaving) own.said = '';
    void begin();
  }
  const back = link('btn-secondary', href({ project: at.project }), 'Back to ' + esc(home()));
  if (!listed) {
    document.title = 'Proposal — ' + home() + ' — Context Room';
    wait(listError ? card('This proposal could not be read', esc(listError.name === 'TypeError' ? 'Context Room does not answer.' : listError.message), button('btn-yellow', 'again', 'Try again') + link('btn-secondary', classic({ project: at.project }), 'Open the classic page')) : LOADING);
    settle(Boolean(listError)); return;
  }
  const list = all();
  if (!list.length) { wait(card('This proposal is closed', 'It does not wait for a decision any more.', back)); settle(true); return; }
  if (to.review === 'end') { drawEnd(); return; }
  if (!list.some(f => f.path === to.file)) { const next = waiting()[0]; go(next ? url(next.path) : url('', true), { replace: true }); return; }
  if (to.file === file) { drawBar(); return; }
  file = to.file; data = files.get(file) || null; step = -1; field = null; drawn = ''; clash = ''; renewed = ''; folded = isPage(file) ? { unseen: 1, risk: 1, docs: 1 } : {};
  if (failure && failure.path !== file) failure = null;
  if (!leaving) own.said = '';
  leaving = false; own.ended = '';
  draw();
  void load();
}
/** Something changed on this device: the proposal and the file on screen are read again. */
export function refresh() {
  if (!source || busy) return;
  const from = source;
  void relist().then(() => { if (from !== source || !box) return; if (file) { drawBar(); void load(); } else update(); });
}
/** The files of the proposal, on top of the side bar. */
export const side = () => own && listed ? { title: own.title, files: all().map(f => ({ title: nameOf(f.path), url: url(f.path), kind: f.kind, result: f.decision, on: f.path === file })) } : null;
