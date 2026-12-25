/** Juice — a proposal on one screen: its files one by one, each with its text, its changes and its decision, then the end.
 * Where it comes from is in its own file: an agent of this device (proposition-locale.js), or a team (proposition-partagee.js, `source.shared`). The rules of a decision are those of the review of a file (passages.js, review-core.mjs).
 * Nothing is said to be decided before the server answers. */
import { buildExternalReviewBlocks, reviewRiskSignals, summarizeExternalReviewBlocks } from '/assets/ui/review-core.mjs';
import { bytesOf, extensionOf, isDiagram, isOpaque, lineEndingOf, permissionsOf, pictureType, textOf } from '/assets/ui/proposal-media.mjs';
import { $, act, classic, closeMenu, emit, esc, follow, go, href, nameOf, notLoaded, paint, partLost, place, plural, projectAt, settle, sheet, talking, TALKS, toast, when } from './socle.js';
import { hide, tick } from './revue.js';
import { MARKDOWN, LOADING, PARTS, aside, banner, button, card, docChecks, gestures, isPage, lateChecks, line, link, noChange, openUnder, pieces, replace, risks, stepIn, verdictOf, words } from './passages.js';
import { about, dress, prose, reach } from './texte.js';
import { about as subjectNotes, asideList, canLeave, gather, leaves, leaving as question, open as localSource, subjectLine } from './proposition-locale.js';
import { open as teamSource } from './proposition-partagee.js';

const VERDICTS = [['accept', 'Accept'], ['reject', 'Reject']], SAID = { accepted: 'Accepted', rejected: 'Rejected', closed: 'Closed', later: 'Later' };
const KINDS = { A: 'Created', D: 'Deleted', R: 'Renamed', C: 'Copied', added: 'Created', deleted: 'Deleted', review: 'Dependency review' };
let box = null, deaf = null, turn = 0, spot = null;
/** The proposal: where it comes from, and what this tab knows of it. `listed`: the server gave its files once. */
let source = null, own = null, who = '', at = { project: '', proposal: '', repositoryId: '', head: '' }, listed = false, listError = null, moves = null, movesOf = '';
/** The file on screen. */
let file = '', data = null, drawn = '', step = -1, places = new Map(), folded = {}, field = null, pressed = false, sides = null, asset = null, views = 0;
/** `base`: the text and the decisions of the moment the field opened. `astray`: the file where a change the person rejected has to be decided again. */
let busy = '', failure = null, clash = '', renewed = '', shownAt = 0, shownTimer = 0, leaving = false, diagramTimer = 0, base = null, astray = '';
/** The proposal of a team. `checked`: the server spoke of this version; `picked`: the files chosen together, null when nothing is chosen; `many`: how many files the menu shows. */
let checked = false, picked = null, many = 40;
/** The proposal of a project. `newer`: another version of the file on screen, not shown yet; `showsAside`: the files set aside are listed; `turned`: the subject whose gestures are open. */
let newer = null, showsAside = false, turned = '';
const files = new Map();

// ---------- What this tab keeps ----------
const KEY = 'context-room:juice-proposal:v1:', memory = new Map();
const blank = () => ({ title: '', why: '', at: '', revision: '', files: [], closed: [], over: false, subjects: {}, later: {}, mine: {}, parts: {}, drafts: {}, lost: {}, ended: '', said: '', asked: null, result: null });
function recall(key) {
  if (memory.has(key)) return memory.get(key);
  try { return { ...blank(), ...JSON.parse(sessionStorage.getItem(KEY + key)) }; } catch { return blank(); }
}
function store(key, mine) {
  memory.set(key, mine);
  try { sessionStorage.setItem(KEY + key, JSON.stringify(mine)); } catch { /* storage refused or full: this page still has it */ }
}
const keep = () => { if (own) store(who, own); };
/** A corrected text that cannot be accepted any more is not thrown away: it is shown until the person discards it. */
function putBy(mine, path) {
  const text = mine.drafts[path]?.text, list = mine.lost[path] || [];
  delete mine.drafts[path];
  if (text !== undefined && !list.includes(text)) mine.lost[path] = [...list, text];
}
/** That text is in the project after all, or the person discards it. */
function drop(mine, path, text) {
  const list = (mine.lost[path] || []).filter(one => one !== text);
  if (list.length) mine.lost[path] = list; else delete mine.lost[path];
}
/** Its files, subject by subject. */
const all = () => { const ids = Object.keys(own.subjects), rank = f => ids.indexOf(f.change); return [...own.files, ...own.closed.filter(c => !own.files.some(f => f.path === c.path)).map(c => ({ path: c.path, kind: '', decision: 'closed', change: c.change }))].sort((a, b) => rank(a) - rank(b) || (a.path < b.path ? -1 : 1)); };
const subjectOf = f => own.subjects[f?.change], several = () => Object.keys(own.subjects).length > 1;
/** The title of a subject, over its first file; nothing when the proposal has only one. */
const headOf = (f, i, list) => several() && subjectOf(f) && f.change !== list[i - 1]?.change ? subjectOf(f).title || 'Proposal' : '';
const entry = path => all().find(f => f.path === path);
const waiting = (mine = own) => mine.over ? [] : mine.files.filter(f => !f.decision);
const resultOf = f => f.decision || (own.later[f.path] ? 'later' : '');
const url = (path, end) => href({ view: 'proposal', project: at.project, proposal: at.proposal, repositoryId: at.repositoryId, proposalHead: at.head, file: path, review: end ? 'end' : '' });
/** The same proposal in the classic page. */
const older = () => classic(at.repositoryId ? { view: 'proposal', project: at.project, proposal: at.proposal, repositoryId: at.repositoryId, proposalHead: at.head } : { project: at.project });
const shared = () => Boolean(source?.shared);
/** The path the person reads: the one of the project. */
const shown = path => source?.shown?.(path) ?? path;
const home = () => spot?.project.title || 'the project';
const titled = () => subjectOf(entry(file))?.title || own.title;
/** The list of the Hub may arrive after the proposal: the tab then says the name of the project, and drawBar the open menu. */
function named() {
  if (file && place().review !== 'end') document.title = nameOf(file) + ' — ' + (titled() || 'Proposal') + ' — ' + home() + ' — Context Room';
}

// ---------- The proposal and its files, as the server knows them ----------
/** `mine`: what this tab keeps of that proposal; the person may look at another one by then. */
function take(mine, next) {
  if (next.subjects) next = gather(mine, next);
  for (const name of ['title', 'why', 'at', 'revision']) if (next[name] !== undefined) mine[name] = next[name];
  if ('remains' in next) mine.remains = next.remains;
  mine.files = next.files;
  if (next.closed) mine.closed = next.closed;
  mine.over = Boolean(next.over);
  putOff(mine);
}
/** Corrections of files that do not wait for a decision any more. */
function putOff(mine) {
  const open = new Set(waiting(mine).map(f => f.path));
  for (const path of Object.keys(mine.drafts)) if (!open.has(path)) putBy(mine, path);
}
function adopt(next) {
  take(own, next);
  listed = true;
  // What was read ahead is shown only in the version that waits now.
  for (const [path, { got }] of files) if (path !== file && got.change && (entry(path)?.change !== got.change || own.subjects[got.change]?.revision !== got.revision)) files.delete(path);
  keep();
  void readMoves();
}
/** Its files are read again. A subject that left the list was decided, or taken back: each of its files says what became of it. True: the server answered. */
async function relist(from = source, mine = own, key = who) {
  const live = from === source;
  let next;
  try { next = await from.list(); } catch (error) { if (from === source) { listError = error; if (error.state && checked) emit(); } return false; }
  if (live && (from !== source || busy)) return false;
  if (live) listError = null;
  if (next.subjects) {
    const left = [];
    for (const f of mine.files.filter(o => !o.decision && !next.subjects[o.change] && !next.files.some(n => n.path === o.path) && !next.aside?.some(n => n.path === o.path && n.change === o.change))) {
      try { f.decision = (await from.file(f.path, f.change)).decision?.status || ''; if (!f.decision) left.push(f); }
      catch (error) { if (error.code === 'local_proposal_change') mine.closed.push({ path: f.path, change: f.change, reason: '', at: '' }); else if (error.code !== 'local_proposal_newer_version') left.push(f); }
      if (live && (from !== source || busy)) return false;
    }
    if (!Object.keys(next.subjects).length) { next.over = true; next.files = left; }
  }
  if (live) adopt(next); else { take(mine, next); store(key, mine); }
  emit();
  // The file on screen left the proposal: another one opens, and it is said.
  if (live && box && file && !from.shared && !entry(file)) { if (!leaving) own.said = nameOf(file) + ' left this proposal.'; leaving = true; update(); }
  return true;
}
/** Read again after each decision: a block is kept only where it is accepted. */
async function readMoves() {
  const from = source, key = own.revision + own.files.map(f => '\n' + f.path + ':' + f.decision).join('');
  if (movesOf === key) return;
  movesOf = key;
  let found = null;
  try { found = (await from.moves(own.files)).files; } catch { /* the text is shown without them */ }
  if (from !== source || key !== movesOf) return;
  if (!found) movesOf = '';
  const was = JSON.stringify(movedHere());
  moves = found;
  if (!box || !known() || field || busy || newer || JSON.stringify(movedHere()) === was) return;
  if (data.kind === 'modified' || data.media || isPage(file) || decided()) drawChecks(); else { drawn = ''; draw(); }
}
const clear = bytes => { try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); return true; } catch { return false; } };
async function read(path) {
  const got = await source.file(path, entry(path)?.change), extension = extensionOf(path), versions = [bytesOf(got.beforeBase64), bytesOf(got.afterBase64)].filter(Boolean);
  const media = Boolean(pictureType(extension)) || ['pdf', 'crnb'].includes(extension) || versions.some(bytes => isOpaque(extension, bytes)), before = media ? '' : textOf(bytesOf(got.beforeBase64)), after = media ? '' : textOf(bytesOf(got.afterBase64));
  const hash = got.after?.hash || '', accepted = !media && got.acceptedBase64 ? textOf(bytesOf(got.acceptedBase64)) : null;
  return { got, media, clean: !media && versions.every(clear), odd: /\r(?!\n)/.test(before + '\n' + after), before, after, accepted, kind: got.kind, hash, token: [got.before?.hash, got.before?.mode, hash, got.after?.mode].join(':'), checks: got.documentChecks || [], checking: Boolean(got.documentChecksPending), signals: null, record: null };
}
async function load(again = 1) {
  const path = file, from = source, mine = ++turn, closed = () => entry(path)?.decision === 'closed', change = entry(path)?.change, other = () => again > 0 && entry(path)?.change !== change;
  if (!path || closed()) return;
  let next;
  try { next = await read(path); } catch (error) { next = { error }; }
  if (mine !== turn || from !== source || path !== file || busy) return;
  if (next.error) {
    // The Hub does not answer for a moment: what is on screen stays.
    if (data && !data.error && !next.error.status) return;
    await relist();
    if (mine !== turn || !box) return;
    if (other()) return load(0);
    if (!closed()) data = next;
    draw();
    return;
  }
  if (next.got.revision !== (subjectOf(entry(path)) || own).revision) await relist();
  if (mine !== turn || !box) return;
  if (other()) return load(0);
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
  try { mine.checks = await lateChecks(() => source.checks(path, mine.got.change)); } catch { return; }
  if (mine === data && box) drawChecks();
}
/** A new answer about the file on screen. Another version is said, and no change decided on the old one is kept.
 * In the proposal of a project the text does not move under the eyes: the person asks for the newer version (`asked`), and decides nothing until then. */
function receive(next, asked = false) {
  const f = entry(file), decision = next.got.decision?.status || '';
  // A gesture is made again only on the version it was made on.
  if (failure?.path === file && (decision || failure.again.token !== next.token)) failure = null;
  files.set(file, next);
  newer = !asked && !shared() && !decision && !decided() && known() && clash !== file && data.token !== next.token ? next : null;
  if (newer) { drawBar(); return; }
  // So is a corrected text.
  if (own.drafts[file] && (decision || own.drafts[file].hash !== next.hash)) putBy(own, file);
  if (next.accepted !== null) drop(own, file, next.accepted);
  if (f && f.decision !== decision) { f.decision = decision; const mine = own.files.find(o => o.path === file); if (mine) mine.decision = decision; emit(); }
  if (own.parts[file] && own.parts[file].token !== next.token && !decision) delete own.parts[file];
  if (data && !data.error && data.token === next.token) {
    next.signals = data.signals; next.diff = data.diff;
    if (!next.checking) next.checks = data.checking ? next.checks : data.checks;
    const same = data.accepted === next.accepted;
    data = next;
    // A field that is open stays open.
    if (same && (drawn === stamp() || field && !decision)) { drawChecks(); drawBar(); } else draw();
    return;
  }
  if (data && !data.error && !decision && clash !== file) renewed = file;
  clash = ''; astray = '';
  data = next; step = -1; field = null;
  keep();
  draw();
}

// ---------- The text: the version of the agent, or the one the person corrected ----------
const decided = () => entry(file)?.decision || '';
/** A file that did not change, and that has to be read again because of another one: it cannot be rejected. */
const dependent = () => data?.got?.reviewKind === 'dependency-review';
const known = () => Boolean(data && !data.error);
const draft = () => { const made = own.drafts[file]; return made && made.hash === data?.hash ? made.text : null; };
const now = () => draft() ?? data.after;
const partsOf = () => own.parts[file]?.decisions || {};
const namesOf = () => [data.got.rebased || data.got.unseen ? 'Current project file' : 'Accepted', 'Proposed'];
/** Something else changed this file in the review room of a team, before or after the decision. The proposed version comes back first. */
const strayed = () => shared() && known() && (data.got.changed || entry(file)?.changed) || '';
const open = () => known() && !own.over && !decided() && !strayed();
/** A text the person can correct: not one whose letters would be lost. */
const correctable = () => open() && data.clean && !data.odd && data.kind !== 'deleted' && !(shared() && (isPage(file) || data.got.masked || dependent() || source.together()));
const corrected = () => known() && Boolean(asset ? asset.dirty : draft() !== null);
const changesIn = (text, decisions) => buildExternalReviewBlocks(data.before, text, decisions).filter(b => b.kind === 'change');
const changesOf = () => known() && !data.media ? changesIn(now(), partsOf()) : [];
const note = decisions => { if (Object.keys(decisions).length) own.parts[file] = { token: data.token, decisions }; else delete own.parts[file]; keep(); };
/** The changes of a text, by what they read. */
function grouped(text, decisions) {
  const map = new Map();
  for (const b of changesIn(text, decisions)) { const key = b.rows.map(row => row.type + row.line).join('\n'); map.set(key, [...(map.get(key) || []), b]); }
  return map;
}
const state = () => ({ changes: grouped(now(), partsOf()), astray });
/** Another text: a change that reads the same keeps its decision. `from`: the changes as they were when the field opened, so that a word
 * half typed does not make one forgotten. A change the person rejected, and that reads otherwise now, is said: it waits again. */
function write(text, from = state()) {
  const made = {}, carried = new Set();
  let fresh = false, waits = false;
  for (const [key, list] of grouped(text, {})) {
    const old = from.changes.get(key), same = old?.length === list.length;
    if (same) carried.add(key); else fresh = true;
    list.forEach((b, i) => { const was = same && old[i].decision; if (was) made[b.id] = was; else waits = true; });
  }
  const lost = fresh && [...from.changes].some(([key, list]) => !carried.has(key) && list.some(b => b.decision === 'reject'));
  astray = waits && (lost || from.astray) ? file : '';
  if (text === data.after) delete own.drafts[file]; else own.drafts[file] = { hash: data.hash, text };
  if (failure?.path === file) failure = null;
  note(made);
}
/** The proposed text becomes a field, in its place. `from` and `count`: its lines in the text. */
function correct(node, from, count) {
  if (field || busy || newer || !correctable()) return;
  const start = now(), lines = start.split('\n'), raw = lines.slice(from, from + count), shown = raw.map(text => text.replace(/\r$/, '')), end = lineEndingOf(start) === '\r\n' ? '\r' : '', last = raw.at(-1)?.endsWith('\r') ? '\r' : '', area = document.createElement('textarea');
  /** The end of each line: a line that was there keeps its own, a new one takes the one of the text. */
  const ended = typed => {
    const room = Math.min(typed.length, raw.length) - 1;
    let head = 0, tail = 0;
    while (head < room && typed[head] === shown[head]) head++;
    while (tail < room - head && typed[typed.length - 1 - tail] === shown[raw.length - 1 - tail]) tail++;
    return typed.map((text, i) => i === typed.length - 1 ? text + last : i < head ? raw[i] : i >= typed.length - tail ? raw[raw.length - typed.length + i] : text + end);
  };
  area.className = 'correct-field'; area.spellcheck = false; area.setAttribute('aria-label', 'Proposed text');
  area.value = shown.join('\n');
  const fit = () => { area.style.height = 'auto'; area.style.height = area.scrollHeight + 'px'; };
  area.addEventListener('input', () => {
    write([...lines.slice(0, from), ...(area.value === '' ? [] : ended(area.value.split('\n'))), ...lines.slice(from + count)].join('\n'), base);
    own.said = ''; fit(); drawBar();
    if (isDiagram(extensionOf(file))) { clearTimeout(diagramTimer); diagramTimer = setTimeout(drawDiagram, 250); }
  });
  area.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); area.blur(); [...box.querySelectorAll('[data-act="more"]')].find(b => b.offsetParent)?.focus({ preventScroll: true }); } });
  // The button that took the focus is pressed first: the page moves after it.
  area.addEventListener('blur', () => { const done = () => setTimeout(() => leaveField(area)); if (pressed) addEventListener('pointerup', done, { once: true }); else done(); });
  for (const part of [...node.children]) if (!part.matches('.diff-box-label')) part.remove();
  node.removeAttribute('title');
  node.append(area);
  field = area; base = state();
  fit();
  area.focus({ preventScroll: true });
}
function leaveField(area) {
  if (field === area && box && area.isConnected) { closeField(); if (halted()) update(); } else if (field === area) field = null;
}
/** The text is drawn with its changes. One that came back is on screen for a moment before anything can be sent. */
function closeField() {
  field = null;
  if (astray === file) drawn = '';
  draw();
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
  if (asset) asset.undo(); else { field = null; write(data.after, base || state()); }
  own.said = ''; drawn = asset ? drawn : '';
  if (asset) drawBar(); else draw();
}

// ---------- Deciding ----------
const stamp = () => [file, data?.token, decided(), own.over, strayed()].join('\n');
/** The file has been on screen for a moment: a second tap meant for the page before decides nothing here. */
const ready = () => Boolean(open() && !newer && !source.together?.() && !busy && drawn === stamp() && performance.now() - shownAt > 300);
async function decide(verdict, block = '') {
  if (newer) { toast('Nothing is decided. ' + NEWER); return; }
  if (!ready() || block && !correctable() || verdict === 'accept' && clash === file || verdict === 'reject' && dependent()) return;
  const path = file, d = data, mine = now(), title = nameOf(path), earlier = partsOf();
  let status = verdict + 'ed', body = {}, decisions = null, refused = 0;
  if (asset) { if (verdict === 'accept' && asset.dirty) body = { contentBase64: asset.content() }; }
  else if (verdict === 'accept' || block) {
    const made = verdictOf(d.before, mine, earlier, verdict, block);
    if (block && made.pending) {
      astray = '';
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
  // The person can leave during the send: what they sent, and what this tab keeps of the proposal, go with it.
  const job = { path, from: source, mine: own, key: who, row: source.row(), hash: d.hash, sent: { text: body.content ?? null, media: body.contentBase64 || '' }, parts: status === 'accepted' && decisions && Object.keys(decisions).length ? { token: d.token, decisions } : null,
    said: (status === 'accepted' ? 'Accepted ' : 'Rejected ') + title + (status === 'accepted' && refused ? ', without ' + plural(refused, 'change') : '') + '.', send: () => job.from.decide(path, status, d.got.revision, body, d.got.change), again: { verdict, block, token: d.token, status } };
  busy = path; failure = null; renewed = ''; astray = '';
  drawBar();
  let answer = null, error = null;
  try { answer = await job.send(); } catch (problem) { error = problem; }
  if (job.from === source) free();
  if (error) await failed(job, error); else saved(job, answer);
}
/** The work is over. A file that was opened meanwhile is read now. */
function free() {
  busy = '';
  if (box && file && !data) void load();
}
function saved(job, answer) {
  const { path, from, mine, sent, parts, said } = job;
  if (parts) mine.parts[path] = parts;
  mine.mine[path] = sent;
  settled(job, answer);
  if (from === source) moved(path, said);
}
/** The server decided: nothing of these files waits any more. */
function settled(job, answer, paths = [job.path]) {
  const { from, mine, key, row, hash, sent } = job;
  for (const path of paths) {
    delete mine.later[path]; delete mine.drafts[path];
    if (sent?.text) drop(mine, path, sent.text);
    if (from === source) files.delete(path);
  }
  if (hash !== undefined) import('./proposition-fichiers.js').then(made => made.forget(key + '\n' + job.path + '\n' + hash)).catch(() => {});
  if (from === source) { clash = ''; if (answer) adopt(answer); else keep(); }
  else {
    if (answer) take(mine, answer);
    store(key, mine);
    // The person came back to it before the answer.
    if (mine === own) refresh();
  }
  // The proposal of a team leaves the lists when it is on main or rejected, not before.
  if (!from.shared) for (const one of row) if (mine.subjects[one.change] && !waiting(mine).some(f => f.change === one.change)) hide(one.id, one.token);
  emit();
  void follow();
}
async function failed(job, error) {
  const { path, from, mine, key, again } = job, title = nameOf(path), here = () => from === source && Boolean(box);
  if (error.code === 'local_proposal_conflict' && error.details?.details?.action === 'compare-current') {
    if (here() && file === path) { clash = path; drawChecks(); drawBar(); $('[data-key="compare"]', box)?.scrollIntoView({ block: 'center' }); } else toast(unsaved(title, 'The file in your project changed.'));
    return;
  }
  // Another version may be there: the lists say it.
  if (from.shared) void from.sync();
  const reached = await relist(from, mine, key), result = mine.files.find(f => f.path === path)?.decision || '';
  // The answer was lost, not the decision: the same gesture says it, and the server refuses it when another one was taken.
  if (error.name === 'TypeError' && reached && result === again.status) { try { if (from.shared) await same(job); saved(job, from.shared ? null : await job.send()); return; } catch (problem) { error = problem; } }
  // Decided elsewhere: there is nothing to send again.
  const lost = error.name === 'TypeError', taken = reached && Boolean(result) && (!lost || result !== again.status), gone = lost && !taken, why = gone ? 'Context Room does not answer' : lost ? 'This file already has a decision.' : error.message;
  const left = taken ? null : { path, why, again, reload: error.code === 'review_authority_nonce_required' };
  if (!gone || !here()) toast(unsaved(title, why));
  if (here()) {
    failure = left;
    if (file === path && !gone) void load();
  } else if (left) {
    // It is said again when the person comes back.
    if (mine === own) failure = left; else { mine.unsent = left; store(key, mine); }
  }
  emit();
  drawBar();
}
/** The answer was lost: the decision the server has is the one that was sent, corrected text included. It is not sent again. */
async function same({ from, path, sent }) {
  if (sent.text === null && !sent.media) return;
  const kept = (await from.file(path)).acceptedBase64 || '';
  if (sent.media ? kept !== sent.media : textOf(bytesOf(kept)) !== sent.text) throw new Error('This file already has a decision.');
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
  const path = file, job = { path, from: source, mine: own, key: who, row: source.row(), hash: '' }, here = () => job.from === source && Boolean(box);
  busy = path; drawBar();
  let answer = null, error = null;
  try { answer = await job.from.compare(path, data.got.revision, data.got.change); } catch (problem) { error = problem; }
  if (job.from === source) free();
  if (error) {
    toast('Not compared. ' + (error.name === 'TypeError' ? 'Context Room does not answer.' : error.message));
    if (here()) { drawBar(); await relist(); if (here()) void load(); } else if (job.mine === own) refresh();
    return;
  }
  // What the person corrected in it was not written.
  if (answer.settled) { putBy(job.mine, path); settled(job, answer); }
  else if (here()) { adopt(answer); files.delete(path); }
  else { take(job.mine, answer); store(job.key, job.mine); if (job.mine === own) refresh(); }
  if (!here()) return;
  if (file === path) own.said = answer.settled ? path + ' in the project already matches the agent\'s version. Nothing is left to decide for this file; no file was written.' : 'You compare with the file as it is now.';
  if (file === path && answer.settled) { data = null; draw(); return; }
  // Another file on screen: its next decision needs the new state of the proposal.
  await load();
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
  if (shared()) { void conclude('reject'); return; }
  // The answer is about the files of this question, in the version they have now.
  const from = source, mine = own, key = who, row = source.row(), asked = waiting().map(({ path, change }) => ({ path, change, revision: own.subjects[change]?.revision })), paths = asked.map(f => f.path), n = paths.length;
  const parts = moves?.flatMap(f => paths.includes(f.path) ? f.moved.filter(emptied).map(m => nameOf(m.from)) : []) || [];
  void act('ask', {
    title: 'Reject the whole proposal?', text: (n === 1 ? 'The file you did not accept stays as it is' : 'The ' + n + ' files you did not accept stay as they are') + ' in your project.' + (own.files.some(f => f.decision === 'accepted') ? ' The files you already accepted are kept.' : '')
      + (parts.length ? ' Text that moved out of ' + [...new Set(parts)].join(', ') + ' is only in the files you reject: your project loses it.' : ''), ok: 'Reject proposal', busy: 'Rejecting…',
    look: win => { $('[data-ok]', win.box).classList.add('is-danger'); },
    async run() {
      const live = () => from === source, done = [], left = () => asked.filter(f => waiting(mine).some(o => o.path === f.path && o.change === f.change));
      if (live() && busy) throw new Error('Another decision is being saved. Wait a moment, then try again.');
      if (left().some(f => mine.subjects[f.change]?.revision !== f.revision)) throw new Error('The agent changed this proposal meanwhile. Close this window and look at it again.');
      let error = null;
      if (live()) { busy = 'all'; drawBar(); }
      for (const { path, change, revision } of left()) {
        try { take(mine, await from.decide(path, 'rejected', revision, {}, change)); } catch (problem) { error = problem; break; }
        mine.mine[path] = { text: null, media: '' };
        done.push(path);
      }
      if (live()) free();
      settled({ from, mine, key, row }, null, done);
      if (live()) void readMoves();
      // An answer that was lost is not a refusal: the list says what is decided.
      if (error && (!await relist(from, mine, key) || left().length)) {
        if (live()) void load();
        const others = left().length;
        throw new Error((others < n ? plural(n - others, 'file') + (n - others === 1 ? ' is' : ' are') + ' decided, ' + (others === 1 ? 'the other is' : 'the others are') + ' not. ' : '') + (error.name === 'TypeError' ? 'Context Room does not answer.' : error.message));
      }
      return () => { if (live()) { own.said = ''; end('finished'); } };
    },
  });
}

// ---------- What only the proposal of a project has ----------
const NEWER = 'A newer version is here: show it, then decide.';
function showNewer() {
  const next = newer;
  if (!next || busy) return;
  receive(next, true);
  void checks(file, next);
}
/** A subject goes out of the proposal, with its files that have no decision. Nothing is decided, and each file can come back. */
function setAside(target) {
  const { change } = target.dataset, from = source, mine = own, key = who, one = own.subjects[change], paths = waiting().filter(f => f.change === change).map(f => f.path), n = paths.length;
  closeMenu();
  if (busy || !n) return;
  void act('ask', {
    ...question(one.title || 'Proposal', n),
    async run() {
      const live = () => from === source;
      if (live() && busy) throw new Error('Another decision is being saved. Wait a moment, then try again.');
      if (mine.subjects[change]?.revision !== one.revision) throw new Error('The agent changed this proposal meanwhile. Close this window and look at it again.');
      let error = null;
      if (live()) { busy = 'all'; redraw(); }
      try { await from.setAside(change, paths, one.revision); } catch (problem) { error = problem; }
      if (live()) free();
      if (live() && !error) { mine.said = 'Set aside: ' + one.title + '.'; leaving = true; }
      const reached = await relist(from, mine, key);
      if (error && !(error.name === 'TypeError' && reached && !waiting(mine).some(f => f.change === change))) throw error.name === 'TypeError' ? new Error('Context Room does not answer.') : error;
      return () => { if (!live() || !box) return; if (file) leaving = false; redraw(); };
    },
  });
}
async function putBack(target) {
  const { change, path } = target.dataset, from = source, mine = own, key = who;
  if (busy) return;
  closeMenu();
  busy = path; redraw();
  let error = null;
  try { await from.putBack(change, path); } catch (problem) { error = problem; }
  if (from === source) free();
  await relist(from, mine, key);
  if (error && !mine.files.some(f => f.path === path && f.change === change)) toast('Not put back · ' + nameOf(path) + '. ' + (error.name === 'TypeError' ? 'Context Room does not answer.' : error.message));
  else if (from === source) own.said = nameOf(path) + ' is back in this proposal.';
  if (from === source) redraw();
}
/** Something opens in the list: it is drawn again in its place. */
function again(key) {
  const target = $('.pos-btn[aria-expanded="true"]', box);
  if (!target) { if (!file) drawEnd(); return; }
  const top = $('#fileMenu', box).scrollTop;
  closeMenu(); filesMenu(target);
  $('#fileMenu', box).scrollTop = top;
  [...box.querySelectorAll('#fileMenu [data-key]')].find(node => node.dataset.key === key)?.focus({ preventScroll: true });
}

// ---------- What only the proposal of a team has ----------
const jobOf = () => ({ from: source, mine: own, key: who, row: source.row(), head: at.head });
const redraw = () => { if (!box) return; if (file) drawBar(); else update(); };
/** Nothing can be decided now: it is over, or another version, a conflict… A sentence that is being written is not taken away. */
const halted = () => shared() && !busy && !field && (own.result?.head === at.head && at.head ? own.result : checked && source.state() || listError?.state) || null;
/** A decision is taken back: the file waits again, with the text the person had made. A file that something else changed comes back the same way,
 * in its proposed version. The files of a new project come back together. */
async function unreview(path) {
  const f = entry(path), restore = Boolean(f?.changed || path === file && strayed());
  if (busy || !shared() || own.asked || !f?.decision && !restore) return;
  const job = jobOf(), { from, mine, key } = job, live = () => from === source && Boolean(box), paths = from.together() ? mine.files.map(o => o.path) : [path];
  busy = path; redraw();
  let answer = null, error = null, text = null;
  try {
    const got = await from.file(path);
    if (got.decision?.status === 'accepted' && got.acceptedBase64 && got.acceptedBase64 !== got.afterBase64 && !pictureType(extensionOf(path)) && !isOpaque(extensionOf(path), bytesOf(got.acceptedBase64))) text = { hash: got.after?.hash || '', text: textOf(bytesOf(got.acceptedBase64)) };
    // What the person had written is not lost with the file it was in.
    else if (restore && typeof mine.mine[path]?.text === 'string') text = { hash: got.after?.hash || '', text: mine.mine[path].text };
    answer = await from.unreview(path, restore);
  } catch (problem) { error = problem; }
  if (from === source) free();
  if (error) {
    const reached = await relist(from, mine, key);
    // The answer was lost, not the gesture.
    if (!(error.name === 'TypeError' && reached && mine.files.some(o => o.path === path && !o.decision && !o.changed))) {
      toast('Not taken back · ' + nameOf(path) + '. ' + (error.name === 'TypeError' ? 'Context Room does not answer.' : error.message));
      void from.sync();
      if (live()) { redraw(); if (file) void load(); }
      return;
    }
  }
  for (const one of paths) { delete mine.mine[one]; delete mine.parts[one]; delete mine.later[one]; if (from === source) files.delete(one); }
  if (text) mine.drafts[path] = text;
  if (answer) take(mine, answer);
  store(key, mine);
  emit();
  if (!live()) return;
  own.said = paths.length > 1 ? 'The ' + paths.length + ' files of this project are back in review.' : nameOf(path) + (restore ? ' is back in its proposed version.' : ' is back in review.');
  if (file === path) { data = null; drawn = ''; draw(); void load(); } else move(path);
}
/** Several files, one decision: not those where the person already corrected or rejected a part. */
const loose = () => source.together() && own.files.some(f => f.changed) ? [] : waiting().filter(f => !f.changed && !own.drafts[f.path] && !own.parts[f.path]).map(f => f.path);
/** No other file can be chosen. */
const full = () => !source.together() && picked.size >= source.limit;
function choose() {
  if (busy) return;
  picked = picked ? null : new Set(source.together() ? loose() : []);
  if (file) end('finished'); else drawEnd();
}
function pickFile(target) {
  const { path } = target.dataset;
  if (!picked) return;
  if (source.together()) picked = new Set(picked.size ? [] : loose());
  else if (!picked.delete(path) && !full()) picked.add(path);
  drawEnd();
}
function together(decision) {
  if (busy || !picked?.size) return;
  const job = jobOf(), { from, mine, key, head } = job, paths = [...picked], n = paths.length, live = () => from === source && Boolean(box), verb = decision === 'accepted' ? 'Accept' : 'Reject';
  let opened = Infinity;
  void act('ask', {
    title: verb + ' ' + plural(n, 'selected file') + '?', text: decision === 'accepted' ? 'Every change of ' + (n === 1 ? 'this file is' : 'these files is') + ' kept in the proposal. Nothing goes on main yet.' : (n === 1 ? 'This file stays as it is' : 'These files stay as they are') + ' on main.',
    ok: verb, busy: verb === 'Accept' ? 'Accepting…' : 'Rejecting…', yellow: decision === 'accepted',
    // As at the end: the second tap of a double tap confirms nothing.
    ready: () => performance.now() - opened > 400,
    look(win) { opened = performance.now(); setTimeout(() => win.refresh(), 420); if (decision === 'rejected') $('[data-ok]', win.box).classList.add('is-danger'); },
    async run() {
      if (live() && busy) throw new Error('Another decision is being saved. Wait a moment, then try again.');
      if (mine.revision !== head || from.state()) throw Object.assign(new Error('This proposal changed meanwhile. Close this window and look at it again.'), { final: true });
      let answer = null, error = null;
      if (live()) { busy = 'all'; redraw(); }
      try { answer = await from.batch(decision, paths); } catch (problem) { error = problem; }
      if (from === source) free();
      if (error) {
        const reached = await relist(from, mine, key), done = reached && paths.every(path => mine.files.find(f => f.path === path)?.decision === decision);
        if (live()) redraw();
        if (!(error.name === 'TypeError' && done)) { void from.sync(); throw error.name === 'TypeError' ? new Error('Context Room does not answer.') : error; }
      }
      for (const path of paths) mine.mine[path] = { text: null, media: '' };
      settled(job, answer, paths);
      if (live()) picked = null;
      return () => { if (live()) redraw(); };
    },
  });
}
/** The server proved it: only now is it said, and the proposal leaves the lists. */
function concluded({ from, mine, key, row, head }, done) {
  mine.result = { ...done, head }; mine.asked = null; mine.said = '';
  store(key, mine);
  if (row) hide(row.id, row.token);
  emit();
  void from.sync();
}
/** What became of an end whose answer was lost. Nothing is sent. `sure`: without a trace of it, it was not done; right after a lost answer, the server may still be at work. */
async function verify(job, sure = true) {
  const done = await job.from.outcome();
  if (done) concluded(job, done); else if (sure) { job.mine.asked = null; store(job.key, job.mine); }
  return done;
}
const ENDS = {
  accept: n => ({ title: 'Put this proposal on main?', text: n ? n === 1 ? 'Only the file changes you kept are committed and pushed. The rejected file stays as it is on main.' : 'Only the file changes you kept are committed and pushed. The rejected files stay as they are on main.' : 'Your team gets every file change of this proposal.', ok: 'Put on main', busy: 'Putting on main…', yellow: true }),
  reject: () => ({ title: 'Reject this proposal?', text: 'Nothing goes on main. The exact version stays archived on a rejected branch.', ok: 'Reject proposal', busy: 'Rejecting…' }),
};
/** The end of the whole proposal: a first gesture asks the server for a permission that is used once, a second one, in the window, uses it. */
async function conclude(action) {
  closeMenu();
  if (busy || !shared() || halted() || !at.head || action === 'accept' && !acceptable()) return;
  const job = jobOf(), { from, mine, head } = job, live = () => from === source && Boolean(box);
  let challenge = '', error = null, done = null, opened = Infinity;
  busy = 'terminal'; redraw();
  try { if (mine.asked) done = await verify(job); if (!done) challenge = await from.challenge(action); } catch (problem) { error = problem; }
  if (from === source) free();
  if (error) {
    toast('Nothing was sent. ' + (error.name === 'TypeError' ? 'Context Room does not answer.' : error.message));
    void from.sync();
    if (live()) { await relist(); if (live()) redraw(); }
    return;
  }
  if (live()) redraw();
  if (done || !live()) return;
  void act('ask', {
    ...ENDS[action](mine.files.filter(f => f.decision === 'rejected').length),
    // The second tap of a double tap confirms nothing.
    ready: () => performance.now() - opened > 400,
    look(win) { opened = performance.now(); setTimeout(() => win.refresh(), 420); if (action === 'reject') $('[data-ok]', win.box).classList.add('is-danger'); },
    async run() {
      const stop = message => Object.assign(new Error(message), { final: true });
      if (live() && busy) throw new Error('Another decision is being saved. Wait a moment, then try again.');
      if (mine.revision !== head || from.state() || action === 'accept' && waiting(mine).length) throw stop('This proposal changed meanwhile. Close this window and look at it again.');
      let end = null, problem = null;
      if (live()) { busy = 'terminal'; redraw(); }
      // Written before it is sent: a page that is closed now finds out later what became of it.
      mine.asked = { action, head }; store(job.key, mine);
      try { end = await from.finish(action, challenge); } catch (caught) { problem = caught; }
      const refused = Boolean(problem) && problem.name !== 'TypeError' && (problem.refused || problem.status < 500);
      if (end) concluded(job, end); else { try { end = await verify(job, refused); } catch { /* it stays to be verified */ } }
      if (from === source) free();
      if (!end) {
        if (live()) { await relist(); if (live()) redraw(); }
        // The permission is used: only a new gesture asks for another one.
        throw stop(refused ? problem.message : (action === 'accept' ? 'Main is not confirmed.' : 'The rejection is not confirmed.') + ' The answer did not arrive. Nothing is sent again before it is verified.');
      }
      return () => { if (end.action !== action) toast('Already decided in another window.'); if (live()) update(); };
    },
  });
}
/** « Refresh status »: what became of the last gesture, or the newest version. */
async function newest() {
  if (busy || !shared()) return;
  const job = jobOf(), { from } = job;
  if (own.asked) {
    busy = 'terminal'; redraw();
    try { await verify(job); } catch (error) { toast('Not verified. ' + (error.name === 'TypeError' ? 'Context Room does not answer.' : error.message)); }
    if (from === source) { free(); redraw(); }
    return;
  }
  // A newer version that is already known opens at once.
  if (from.newest() === at.head) {
    busy = 'terminal'; redraw();
    const problem = await from.sync();
    if (from !== source) return;
    free();
    if (!box) return;
    redraw();
    if (problem) { toast('Not refreshed. Context Room does not answer.'); return; }
  }
  const head = from.newest();
  if (head !== at.head) { own.said = 'You see the newest version.'; leaving = true; go(href({ view: 'proposal', project: at.project, proposal: at.proposal, repositoryId: at.repositoryId, proposalHead: head }), { replace: true }); return; }
  listError = null; checked = false;
  update();
  void begin();
}

// ---------- The bar ----------
const CHANGED = { 'after-decision': 'Changed since your decision', 'before-decision': 'Changed since this review opened' }, BACK = 'Put the proposed version back';
function status() {
  const result = decided();
  if (busy && busy !== 'tool') return { text: busy === 'terminal' ? 'Verifying…' : 'Saving…' };
  if (newer) return { bad: true, text: 'A newer version is here. You cannot decide on this one.', act: button('quiet-btn', 'shownewer', 'Show it', ' data-key="shownewer"') };
  if (strayed() && (!failure || failure.path === file)) return { bad: true, text: CHANGED[strayed()] + '.' };
  if (failure) return { bad: true, text: unsaved(nameOf(failure.path)), why: failure.why, act: button('quiet-btn', 'retry', failure.reload ? 'Reload' : 'Retry', ' data-key="retry"' + (failure.reload || failure.path !== file || ready() ? '' : ' disabled')) };
  if (result === 'closed') return { text: own.said || 'Closed without a decision by you.' };
  if (result && shared()) return { text: 'You ' + result + ' this file.', act: own.asked ? '' : button('quiet-btn', 'unreview', 'Unreview', ' data-key="unreview" data-path="' + esc(file) + '"' + (source.together() ? ' title="All the files of this new project come back in review."' : '')) };
  if (result) return { text: (own.mine[file] ? 'You ' + result + ' this file.' : 'This file is already ' + result + '.') };
  if (clash === file) return { text: 'Not accepted. The file in your project changed.' };
  if (own.over) return { text: 'This proposal is closed.' };
  if (astray === file) return { text: 'A change you rejected waits for your decision again.' };
  if (renewed === file) return { text: 'Changed since this review started. You decide on the version shown.' };
  return { text: corrected() ? 'You corrected this text.' : own.said || own.why || '' };
}
function drawBar() {
  if (!box || !file) return;
  const from = $('#fileMenu .file-menu-sub', box);
  if (from) from.textContent = origin();
  clearTimeout(shownTimer);
  if (known() && !busy && performance.now() - shownAt <= 300) shownTimer = setTimeout(drawBar, 310 - (performance.now() - shownAt));
  const list = all(), n = list.findIndex(f => f.path === file), can = open(), able = ready(), off = able ? '' : ' disabled', blocked = able && clash !== file ? '' : ' disabled', whole = known() && data.kind !== 'modified';
  const left = can && !whole ? changesOf().filter(b => !b.decision) : [], page = known() && !data.media && isPage(file), some = page ? can && !whole && sides?.total || 0 : whole ? can && !data.media ? box.querySelectorAll('.diff-passage').length : 0 : left.length, saves = can && corrected() ? 'Save and accept' : 'Accept file';
  const text = !can || data.media ? '' : data.kind === 'added' ? 'New file' : data.kind === 'deleted' ? 'Removed file' : page ? sides?.words || '' : left.length ? plural(left.length, 'change') + ' left' : changesOf().length ? 'All changes decided' : noChange(data.before, now());
  const next = kind => button(kind, 'next', n < list.length - 1 ? 'Next file' : 'Finish', ' data-key="go-' + kind + '"');
  line(box, {
    nav: button('quiet-icon-btn', 'stop', '×', ' data-key="stop" aria-label="Stop this review" title="Stop this review. Your decisions are kept."') + button('quiet-icon-btn', 'prev', '‹', ' data-key="prev" aria-label="Previous file" title="Previous file (←)"' + (n > 0 ? '' : ' disabled')),
    where: '<span class="pos-wrap">' + button('pos-btn', 'files', 'File ' + (n + 1) + ' of ' + list.length + '<span class="pos-chev" aria-hidden="true">▾</span>', ' data-key="files" aria-haspopup="menu" aria-expanded="false" title="Files of this proposal"') + '</span>' + button('quiet-icon-btn', 'next', '›', ' data-key="next" aria-label="Next file" title="Next file (→)"'),
    share: Math.round((n + 1) / list.length * 100), words: text, steps: some > (whole ? 1 : 0), some, nth: page ? sides?.at ?? -1 : step, sides: low => sides?.buttons(low) || '', page, say: status(), able,
    controls: !known() ? '' : !can ? next('btn-accept-main') : button('quiet-btn', 'later', 'Later <span class="kbd-line">L</span>', ' id="laterFileBtn" data-key="later" title="Decide later. The file stays in the proposal."')
      + button('quiet-btn', 'reject', 'Reject file <span class="kbd-line">R</span>', ' id="rejectFileBtn" data-key="reject" title="' + (shared() ? 'Leaves this file as it is on main.' : 'Leaves this file as it is in your project.') + '"' + (dependent() ? ' disabled' : off))
      + (corrected() ? button('quiet-btn', 'undocorrection', 'Undo correction', ' id="undoCorrectionBtn" data-key="undocorrection"' + (busy ? ' disabled' : '')) : '')
      + button('btn-accept-main', 'accept', '<span class="accept-label">' + saves + '</span> <span class="key-cap">A</span>', ' id="acceptFileBtn" data-key="accept" title="' + (shared() ? 'Keeps this file in the proposal. Nothing goes on main yet.' : known() && data.kind === 'deleted' ? 'Removes this file from your project.' : 'Writes this version in your project.') + '"' + blocked),
    low: !known() ? '' : !can ? next('btn-accept-main') : '<button type="button" class="btn-accept-main" data-act="accept" data-key="m-accept"' + blocked + '>' + saves + '</button><button type="button" class="btn-card-quiet" data-act="reject" data-key="m-reject"' + (dependent() ? ' disabled' : off) + '>Reject file</button>'
      + button('btn-card-quiet', 'later', 'Later', ' data-key="m-later"'),
    two: false,
  });
}

// ---------- What to know before deciding ----------
const notice = (text, more = '') => '<div class="dep-notice"><span>' + text + '</span>' + more + '</div>';
const quote = text => { const first = text.replace(/^[\s#>*+-]+/, '').split(/\s+/).slice(0, 7).join(' '); return '“' + esc(first.length > 70 ? first.slice(0, 69) + '…' : first) + (first.length < text.trim().length ? '…' : '') + '”'; };
/** Is this block in that file? By the text the person accepted or corrected; else by the version of the agent, which has it. */
function holds(path, block, unknown) {
  const text = own.mine[path]?.text ?? own.drafts[path]?.text;
  return text === undefined || text === null ? unknown : ('\n' + text.replace(/\r\n/g, '\n') + '\n').includes('\n' + block + '\n');
}
/** These blocks left a file that is accepted without them. */
const emptied = m => entry(m.from)?.decision === 'accepted' && m.parts.some(p => !holds(m.from, p.text, false));
/** Blocks that only moved: they came here, or they are kept in another file. */
function movedHere() {
  const here = moves?.find(f => f.path === file)?.moved || [], away = (moves || []).flatMap(f => f.path === file ? [] : f.moved.filter(m => m.from === file).map(m => ({ to: f.path, parts: m.parts, blocks: m.blocks, result: entry(f.path)?.decision || '' })))
    .filter(m => m.result !== 'rejected' && (m.result || !own.over) && m.parts.every(p => holds(m.to, p.text, true)));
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
  if (!part) return;
  const lost = (own.lost[file] || []).map((text, i) => banner('lost' + i, 'Your corrected text was not saved', 'It is shown here.', '<pre class="plain-text">' + esc(text) + '</pre>', '<div class="check-dead-link">' + button('quiet-btn', 'discard', 'Discard', ' data-n="' + i + '" data-key="discard' + i + '" title="Throws this text away."') + '</div>', Boolean(folded['lost' + i]))).join('');
  if (!known() || decided() === 'closed') { paint(part, lost); return; }
  const d = data, can = open(), result = decided(), { here, away, count } = movedHere(), gone = can ? here.filter(emptied) : [], one = gone.length === 1 && gone[0].blocks === 1;
  if (can && !d.media) d.signals ||= d.kind === 'deleted' ? [] : reviewRiskSignals(d.before, d.after);
  const mode = permissionsOf(d.got), seen = can ? sides?.notice() : null, f = entry(file);
  paint(part, subjectNotes(own, f, several() && all().find(o => o.change === f?.change) === f) + (clash === file ? notice('The file in your project changed after this proposal was made.', button('passage-btn', 'compare', 'Compare with current file', ' id="compareBtn" data-key="compare"')) : '')
    + (shared() ? source.notes().map(text => notice(esc(text))).join('') + (can && source.together() ? notice('This proposal creates a project: its files are decided together.', button('passage-btn', 'select', 'Select files', ' data-key="together"')) : '') + (d.got.status === 'R' && d.got.fromPath ? notice('Renamed from <strong>' + esc(shown(d.got.fromPath)) + '</strong>. ' + (result === 'rejected' ? 'That path stays on main.' : (result ? '' : 'If you accept, ') + (result ? 'That' : 'that') + ' path leaves main with this proposal.')) : '')
      + (strayed() ? notice('Something else changed this file on this device. That version cannot go on main. If you put the proposed version back, it replaces what was written here. Then you decide.', own.asked ? '' : button('passage-btn', 'unreview', BACK, ' data-key="unreview" data-path="' + esc(file) + '"')) : '')
      + (can && d.got.masked ? notice('This file holds masked values. It is accepted or rejected as a whole.') : '') + (dependent() ? notice('Dependency review. This file did not change; another file of this proposal changes what it relies on.') : '') : '')
    + (shared() ? '' : result ? notice('Read only. This decision is taken; it cannot be taken back here.') : own.over ? notice('This proposal is closed. Nothing can be decided here now.') : '')
    + (can && d.got.unseen ? notice('The agent did not have this file in its working copy. You compare the project file today with the agent\'s version.') : '')
    + (can && d.kind === 'deleted' ? notice(shared() ? 'If you accept, this file leaves the project when the proposal goes on main.' : 'Accepting removes this file. Its accepted text can be recovered.') : '') + (mode ? notice(esc(mode)) : '')
    + (!d.media && !d.clean ? notice('This file has letters that are not in UTF-8. It is accepted or rejected as a whole.') : can && !d.media && d.odd ? notice('This file has line endings of an old system. It is accepted or rejected as a whole.') : '')
    + (gone.length ? notice((one ? 'The block moved here is' : 'The blocks moved here are') + ' already gone from ' + [...new Set(gone.map(m => esc(nameOf(m.from))))].join(', ') + '. If you reject this file, your project loses ' + (one ? 'it.' : 'them.')) : '')
    + lost
    + away.map(m => '<div class="check-banner"><div class="check-toggle"><span>' + (m.blocks === 1 ? '1 block is' : m.blocks + ' blocks are') + ' kept, unchanged, in ' + esc(nameOf(m.to)) + (m.result ? '' : ', if you accept that file') + '</span></div></div>').join('')
    + (count ? '<div class="check-banner is-moved"><button type="button" class="check-toggle" data-act="fold" data-fold="moved" data-key="fold-moved" aria-expanded="' + Boolean(folded.moved) + '"><span>' + plural(count, 'block') + ' moved here unchanged</span><span class="chev" aria-hidden="true">▸</span></button>' + (folded.moved ? '<div class="check-body">' + here.flatMap(m => m.parts.map(p => '<div class="check-item-row"><span class="check-line-num">Same text</span><span>' + quote(p.text) + ', from ' + esc(nameOf(m.from)) + '</span></div>')).join('') + '</div>' : '') + '</div>' : '')
    + (sides?.said || '') + (seen ? banner('unseen', seen.title, seen.summary, seen.rows, button('quiet-btn', 'source', 'Show the changed lines', ' data-key="source"'), !folded.unseen) : '')
    + (can && !d.media ? risks(d.signals, folded) + docChecks(d.checks, folded) : ''));
}

// ---------- The page ----------
const shut = () => { views++; field = null; base = null; clearTimeout(diagramTimer); sides?.close(); sides = null; asset?.close(); asset = null; };
const frame = html => { shut(); const page = $('[data-part="page"]', box); paint(page, '<!--' + views + '-->'); page.innerHTML = html; };
const shownNow = () => { if (drawn !== stamp()) { shownAt = performance.now(); drawn = stamp(); } };
/** What was accepted: the server knows it; else what this tab sent, or the version of the agent. */
const acceptedText = () => data.accepted ?? own.mine[file]?.text ?? data.after;
function draw() {
  if (!box || !file || !own) return;
  named();
  const closed = decided() === 'closed' && own.closed.find(c => c.path === file);
  if (closed) {
    drawn = '';
    frame(card('Closed without a decision', '<strong>' + esc(file) + '</strong>: ' + (closed.reason ? closed.reason === 'deleted-both-sides' ? 'deleted on both sides. ' : 'already in the project. ' : '') + 'Closed without a decision by you' + (closed.at ? ' (Compare with current file), ' + esc(when(closed.at)) : '') + '. No file was written.', button('btn-secondary', 'next', 'Next file ›')) + (own.lost[file] ? '<div class="md-doc" data-part="checks"></div>' : ''));
    drawChecks(); drawBar(); settle(true); return;
  }
  if (!data) { drawn = ''; frame(LOADING); drawBar(); settle(false); return; }
  if (data.error) { drawn = ''; frame(card('This file could not be read', esc(data.error.name === 'TypeError' ? 'Context Room does not answer.' : data.error.message), button('btn-yellow', 'again', 'Try again') + link('btn-secondary', older(), 'Open the classic page'), shown(file))); drawBar(); settle(true); return; }
  about(at.project, shown(file));
  if (data.media) { void drawAsset(); return; }
  const result = decided();
  if (isPage(file) && !(result === 'accepted' && data.kind === 'deleted') && !(result === 'rejected' && data.kind === 'added')) { void drawPage(); return; }
  const kept = result === 'accepted' ? acceptedText() : result === 'rejected' ? data.before : null, d = data;
  let body, kind = '';
  if (result === 'accepted' && d.kind === 'deleted') body = '<p class="doc-empty">' + (shared() ? 'This file is removed in the proposal.' : 'This file is removed from your project.') + '</p>';
  else if (result === 'rejected' && d.kind === 'added') body = '<p class="doc-empty">' + (shared() ? 'This file stays out of main.' : 'This file is not in your project.') + '</p>';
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
  frame('<article class="md-doc"><div class="md-eyebrow">' + esc(source.origin + ' · ' + titled()) + '</div><h1 class="md-h1">' + esc(title) + '</h1><div class="md-meta-line"><span class="md-path">' + esc(shown(file)).replaceAll('/', '/<wbr>') + '</span>' + (result ? '' : '<span class="md-dot">·</span>') + (d.kind === 'modified' ? '<button type="button" class="md-changes-link" id="jumpFirstChangeBtn" data-act="nextpassage" hidden></button>' : '')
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
  const mine = views, module = await import('./proposition-fichiers.js').catch(partLost), host = box && $('[data-part="diagram"]', box);
  if (module && host && mine === views) module.diagrams(host, [[namesOf()[0], data.before], [namesOf()[1], now()]].filter(([, text]) => text));
}
/** An HTML page shows as a page, in a closed frame. It can be decided once that frame is on screen. */
async function drawPage() {
  const path = file, d = data, mineText = decided() === 'accepted' ? acceptedText() : now(), key = [who, path, d.token, mineText === d.after ? '' : mineText].join('\n'), from = source;
  if (sides?.key === key) { shownNow(); drawChecks(); drawBar(); settle(true); return; }
  frame('<div class="page-review"><div data-part="checks"></div><div class="page-host"></div></div>');
  drawn = '';
  const mine = views;
  drawChecks(); drawBar();
  let made;
  try { [made] = await Promise.all([import('./relecture-html.js'), sheet('relecture-html')]); } catch { partLost(); }
  if (!box || mine !== views) return;
  if (!made) { frame(card('This page could not be shown', 'Context Room does not answer.', button('btn-yellow', 'again', 'Try again'), path)); settle(true); return; }
  const changes = buildExternalReviewBlocks(d.before, mineText).filter(b => b.kind === 'change').length;
  sides = made.openReview($('.page-host', box), { id: at.project, file: path, d: { before: d.before, after: mineText, kind: d.kind, changes, away: d.kind === 'deleted', compared: true, locked: false }, staged: false, key,
    async read(name, side) { const { mimeType, data } = await from.resource(name, side, d.got.revision, d.got.change); return mimeType === 'text/css' ? { content: textOf(bytesOf(data)) } : { dataUrl: 'data:' + mimeType + ';base64,' + data }; },
    shown() { if (mine !== views) return; shownNow(); drawChecks(); drawBar(); settle(true); }, changed() { if (mine === views) { drawChecks(); drawBar(); } } });
  // Nothing to see on the page: what changed is open at once.
  folded.unseen = sides.total > 0;
  drawChecks(); drawBar();
}
/** A picture, a PDF, a notebook: both versions, side by side. */
async function drawAsset() {
  const path = file, d = data;
  if (asset && drawn === stamp()) { drawChecks(); drawBar(); settle(true); return; }
  frame('<article class="md-doc is-wide"><div class="md-eyebrow">' + esc(source.origin + ' · ' + titled()) + '</div><h1 class="md-h1">' + esc(nameOf(path)) + '</h1><div class="md-meta-line"><span class="md-path">' + esc(shown(path)).replaceAll('/', '/<wbr>') + '</span>' + (d.kind === 'added' ? '<span class="md-dot">·</span><span class="md-new">This file is new</span>' : '')
    + button('quiet-icon-btn md-mobile-more', 'more', '⋯', ' aria-label="More options" aria-haspopup="menu" aria-expanded="false"') + '</div><div data-part="checks"></div><div data-part="asset"></div></article>');
  drawn = '';
  const mine = views;
  drawChecks(); drawBar();
  const made = await import('./proposition-fichiers.js').catch(partLost);
  if (!box || mine !== views) return;
  if (!made) { frame(card('This file could not be shown', 'Context Room does not answer.', button('btn-yellow', 'again', 'Try again'), path)); settle(true); return; }
  const kept = decided() === 'accepted' && (d.got.acceptedBase64 || own.mine[path]?.media);
  asset = made.open($('[data-part="asset"]', box), { project: at.project, proposal: d.got.change || at.proposal, file: kept ? { ...d.got, afterBase64: kept } : d.got, key: who + '\n' + path + '\n' + d.hash, names: namesOf(), editable: open() && !(shared() && (/\.crnb$/i.test(path) || d.got.masked || dependent() || source.together())), team: shared(),
    say(text, bad) { if (bad) toast(text); else { own.said = text; drawBar(); } }, busy(value) { busy = value ? 'tool' : ''; drawBar(); }, changed() { own.said = ''; drawBar(); } });
  shownNow();
  drawBar(); settle(true);
}

// ---------- The end ----------
/** One page with nothing to decide on it but its buttons. `sub` and `more`: made here, already escaped. */
function ending(title, sub, more) {
  const sep = '<span class="breadcrumb-sep" aria-hidden="true">›</span>', crumb = (to, text) => link('breadcrumb-link', href(to), text);
  return '<div class="app-line"><nav class="breadcrumb" aria-label="Breadcrumb">' + crumb({}, 'Home') + sep + crumb({ project: at.project }, esc(home())) + sep + crumb({ project: at.project }, 'Proposals') + '</nav></div><div class="finished-wrap is-proposal"><h1 class="finished-h1">' + title + '</h1><p class="finished-sub">' + sub + '</p>' + more + '</div>';
}
/** Every file is decided, and something is left to put on main. */
const acceptable = () => !waiting().length && own.remains !== false && own.files.some(f => f.decision === 'accepted');
/** On main, rejected, or nothing to decide now. */
function drawHalt(halt) {
  const back = kind => link(kind, href({ project: at.project }), 'Back to ' + esc(home()), ' data-key="home"'), title = own.title || source.title();
  document.title = title + ' — ' + home() + ' — Context Room';
  if (halt.action) return halt.action === 'accept' ? ending('On main', esc(title) + ' is now on main. Your team and their agents read this version.', back('btn-yellow-pill')) : ending('Proposal rejected', 'Nothing went on main. The exact version of ' + esc(title) + ' stays archived.', back('btn-yellow-pill'));
  return ending(esc(halt.title || title), halt.text.map(esc).join('<br>'), '<div class="finished-actions">' + button('btn-yellow-pill', 'refreshstatus', 'Refresh status', ' data-key="refresh"') + back('quiet-btn') + '</div>');
}
function drawEnd() {
  file = ''; data = null; drawn = ''; newer = null;
  for (const part of ['bar', 'strip', 'low']) paint($('[data-part="' + part + '"]', box), '');
  const list = all(), rest = list.filter(f => !f.decision), can = waiting(), first = can.find(f => !own.later[f.path]) || can[0], stopped = own.ended === 'stopped' && can.length, how = result => list.filter(f => resultOf(f) === result).length;
  const team = shared(), sub = [own.title, how('accepted') && how('accepted') + ' accepted', how('rejected') && how('rejected') + ' rejected', how('closed') && how('closed') + ' closed without a decision', can.length && can.length + (can.every(f => own.later[f.path]) ? ' for later' : ' not decided')].filter(Boolean).join(' · ');
  const off = busy ? ' disabled' : '', several = picked ? loose() : [], homeward = kind => link(kind, href({ project: at.project }), 'Back to ' + esc(home()), ' data-key="home"');
  document.title = 'Review — ' + (own.title || 'Proposal') + ' — ' + home() + ' — Context Room';
  shut();
  if (picked) for (const path of picked) if (!several.includes(path)) picked.delete(path);
  const fixed = picked && [...picked].some(path => entry(path)?.reviewKind === 'dependency-review');
  paint($('[data-part="page"]', box), ending(!list.length ? 'Nothing waits here' : stopped ? 'Review stopped' : can.length ? plural(can.length, 'file') + ' left' : team ? 'Every file is reviewed' : 'Review finished',
    esc(sub) + (team ? own.asked ? '<br>The last answer did not arrive: main is not confirmed.' : can.length ? '<br>Nothing is on main yet. The proposal stays in your list until you decide every file.' : acceptable() ? '. Nothing is on main yet.' : '. No accepted change remains: reject the proposal to close it.'
      : rest.length ? '<br>' + (own.over ? 'This proposal is closed. ' : '') + (how('accepted') ? 'Accepted files are in your project. ' : '') + (own.over ? '' : 'Only what is left stays in the proposal.') : ''),
    (team ? source.notes().map(text => notice(esc(text))).join('') + (picked && !source.together() && several.length > source.limit ? notice('You can choose ' + source.limit + ' files at a time.') : '') : '') + '<div class="finished-list">'
    + list.map((f, i) => { const result = resultOf(f), title = headOf(f, i, list), kind = result === 'accepted' || result === 'rejected' ? ' is-' + result : ''; return (title ? '<div class="finished-row subject-label">' + esc(title) + '</div>' : '') + '<div class="finished-row' + (f.changed ? ' is-changed' : '') + '">' + (several.includes(f.path) ? '<button type="button" class="pick-file" role="checkbox"' + (full() && !picked.has(f.path) ? ' disabled' : '') + ' aria-checked="' + picked.has(f.path) + '" aria-label="' + esc(nameOf(f.path)) + '" data-act="pickfile" data-path="' + esc(f.path) + '" data-key="pick-' + esc(f.path) + '">' + tick(picked.has(f.path)) + '</button>' : '') + '<span class="finished-title">' + link('', url(f.path), esc(nameOf(f.path))) + (f.status === 'R' && f.fromPath ? '<span class="finished-why">Renamed from ' + esc(shown(f.fromPath)) + '</span>' : '') + '</span>'
      + (team && (kind || f.changed) && !own.asked ? button('quiet-btn', 'unreview', f.changed ? BACK : 'Unreview', ' data-path="' + esc(f.path) + '" data-key="un-' + esc(f.path) + '" aria-label="' + (f.changed ? BACK + ': ' : 'Unreview ') + esc(nameOf(f.path)) + '"' + off) : '') + '<span class="finished-result' + kind + '">' + (CHANGED[f.changed] || SAID[result] || 'Not decided') + '</span></div>'; }).join('') + asideList(own, showsAside, 1)
    + '</div><div class="finished-actions">'
    + (picked ? button('btn-yellow-pill', 'acceptselected', 'Accept selected', ' data-key="acceptselected"' + (picked.size && !busy ? '' : ' disabled')) + button('quiet-btn', 'rejectselected', 'Reject selected', ' data-key="rejectselected"' + (picked.size && !busy && !fixed ? '' : ' disabled')) + button('quiet-btn', 'select', 'Cancel', ' data-key="select"')
      : team && own.asked ? button('btn-yellow-pill', 'refreshstatus', 'Refresh status', ' data-key="refresh"' + off) + homeward('quiet-btn')
      : first ? link('btn-yellow-pill', url(first.path), 'Continue', ' id="continueReviewBtn" data-key="continue"') + homeward('quiet-btn') + (team && loose().length > 1 ? button('quiet-btn', 'select', 'Select files', ' data-key="select"' + off) : '')
      : team ? (acceptable() ? button('btn-yellow-pill', 'acceptproposal', 'Accept proposal', ' data-key="acceptproposal"' + off) : '') + button('quiet-btn', 'rejectproposal', 'Reject proposal', ' data-key="rejectproposal"' + off)
      : homeward('btn-yellow-pill')) + '</div>'));
  settle(true);
}

// ---------- The menus ----------
/** Where the proposal comes from. The lists of the Hub may arrive after the menu is open. */
const origin = () => [several() ? plural(Object.keys(own.subjects).length, 'subject') : home(), shared() ? 'Shared' : several() ? 'From agents' : 'From an agent', own.at && when(own.at)].filter(Boolean).join(' · ');
function filesMenu(target) {
  const list = all(), limit = Math.max(many, list.findIndex(f => f.path === file) + 1), node = $('#fileMenu', box), sign = f => { const result = resultOf(f); return f.decision ? '<span class="menu-item-side is-' + result + '">' + SAID[result] + '</span>' : '<span class="menu-item-side">' + (shared() ? KINDS[f.reviewKind === 'dependency-review' ? 'review' : f.status] || KINDS[f.kind] || '' : { added: 'New', deleted: 'Removed' }[f.kind] || '') + '<span class="pending-dot" role="img" aria-label="Awaiting review"></span></span>'; };
  node.innerHTML = '<div class="file-menu-head"><div class="file-menu-title">' + esc(own.title || home()) + '</div><div class="file-menu-sub">' + esc(origin()) + '</div>' + (own.why ? '<p class="file-menu-why">' + esc(own.why) + '</p>' : '') + '</div><div class="menu-divider"></div>'
    + list.slice(0, limit).map((f, i) => subjectLine(own, f, headOf(f, i, list), turned === f.change) + button('menu-item' + (f.path === file ? ' is-current' : ''), 'pick', '<span class="menu-item-title">' + esc(nameOf(f.path)) + '</span>' + sign(f), ' role="menuitem" title="' + esc(shown(f.path)) + '" data-path="' + esc(f.path) + '"' + (f.path === file ? ' aria-current="true"' : ''))).join('')
    + (list.length > limit ? button('menu-item', 'morefiles', '<span>Load more files</span><span class="menu-item-side">' + (list.length - limit) + ' remaining</span>', ' role="menuitem"') : '')
    + (waiting().length || shared() ? '<div class="menu-divider"></div>' + (!several() && list[0] && canLeave(own, list[0].change) ? leaves(list[0].change) : '') + button('menu-item', 'rejectall', '<span>Reject the whole proposal…</span>', ' role="menuitem"') : '') + asideList(own, showsAside);
  openUnder(target, node, true);
}
/** The next files of a long proposal. */
function moreFiles() {
  many += 40;
  const target = $('.pos-btn[aria-expanded="true"]', box), from = many - 40;
  if (!target) return;
  closeMenu(); filesMenu(target);
  box.querySelectorAll('#fileMenu [data-act="pick"]')[from]?.focus({ preventScroll: false });
}
/** A file that is not in the project yet has no page to discuss or to mark. */
const inProject = () => known() && !shared() && (data.kind === 'added' ? decided() === 'accepted' : !(data.kind === 'deleted' && decided() === 'accepted'));
/** What the conversation is about: the file of the project, not the text that is proposed. */
export function subject() {
  if (!file || !data) return listError || listed && place().review === 'end' ? null : undefined;
  if (!inProject() || data.media || !TALKS.test(file)) return null;
  const taken = decided() === 'accepted';
  return { project: at.project, file, title: nameOf(file), kind: 'proposal', text: taken ? acceptedText() : data.before, hash: taken ? '' : data.got.before?.hash || '', prose: isPage(file) ? '' : '#reviewProse', waiting: false, review: '' };
}
function menu(target) {
  const node = $('#moreMenu', box), there = inProject(), talk = Boolean(subject()), item = (name, text) => button('menu-item', name, '<span>' + text + '</span>', ' role="menuitem"'), rule = '<div class="menu-divider"></div>';
  node.innerHTML = (talk ? item('discuss', 'Discuss') : '') + (correctable() ? item('correct', 'Correct the proposed text') : '') + (open() && corrected() && matchMedia('(max-width: 820px)').matches ? item('undocorrection', 'Undo correction') : '') + (talk || correctable() ? rule : '') + item('why', 'Why review this file') + item('context', 'Context')
    + (sides && data.kind === 'modified' ? item('source', 'Changed lines') : '') + (shared() ? item('revision', 'Git revision details') : '') + (there ? item('changes', 'Changes since last commit') + rule + item('delete', 'Delete…') : '');
  openUnder(target, node);
}
/** The version of Git, closed unless it is asked for. */
const revision = () => aside(box, () => act('ask', { title: 'Git revision details', cancel: 'Close', html: '<div class="review-facts">' + source.details().map(([name, value]) => '<div><span>' + esc(name) + '</span><code>' + esc(value) + '</code></div>').join('') + '</div>' }));
const extra = name => aside(box, async () => {
  const path = file, d = data;
  try { await (await import('./relecture-menu.js'))[name]({ projectId: at.project, projectTitle: home(), path: shown(path), title: nameOf(path) }, d, () => { void follow(); void load(); }); } catch { notLoaded(); }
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
  closeField();
  if (astray === file) return;
  const again = [...box.querySelectorAll('.diff-passage')];
  if (again.length === nodes.length && again[n]) void decide(target.dataset.verdict, again[n].dataset.passage);
}
/** The whole file. A text that is a field is drawn first: when a change rejected before came back with it, nothing is sent, the person says. */
function whole(verdict) {
  if (field) closeField();
  if (verdict === 'reject' || astray !== file || ready()) void decide(verdict);
}
const discard = target => { const n = Number(target.dataset.n), text = own.lost[file]?.[n]; if (text === undefined) return; drop(own, file, text); delete folded['lost' + n]; keep(); drawChecks(); };
const ACTS = {
  discuss: () => talking().then(talk => talk.talkAbout(), notLoaded),
  accept: () => whole('accept'), reject: () => whole('reject'), discard, later, passage, undocorrection: undoCorrection, retry, compare, files: filesMenu, more: menu,
  stop: () => end('stopped'), prev: () => around(-1), next: () => around(1), nextpassage: () => stepTo(1), pick: b => { const path = b.dataset.path; closeMenu({ focus: true }); if (path !== file) move(path); }, rejectall: rejectRest,
  unreview: b => unreview(b.dataset.path), acceptproposal: () => conclude('accept'), rejectproposal: () => conclude('reject'), select: choose, pickfile: pickFile, acceptselected: () => together('accepted'), rejectselected: () => together('rejected'), morefiles: moreFiles, shownewer: showNewer, setaside: setAside, putback: putBack, aside: () => { showsAside = !showsAside; again('aside'); }, subject: b => { const { change, key } = b.dataset; turned = turned === change ? '' : change; again(key); }, revision, refreshstatus: newest,
  again: () => { data = null; newer = null; listError = null; if (!listed) { update(); void begin(); return; } draw(); void load(); }, fold: b => { const key = b.dataset.fold; folded[key] = !folded[key]; drawChecks(); },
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
  box = null; source = null; own = null; who = ''; file = ''; data = null; busy = ''; failure = null; newer = null; files.clear();
}
async function begin() {
  const from = source, job = from.shared && own.asked ? jobOf() : null;
  // Its end is proved: there is no room to open any more.
  if (from.shared && at.head && own.result?.head === at.head) { checked = true; if (box) update(); return; }
  if (job) await verify(job).catch(() => {});
  await relist();
  if (from !== source) return;
  checked = true;
  if (from.shared) at.head ||= from.head();
  if (box) update();
}
export function update() {
  const to = place();
  if (!box || to.view !== 'proposal') return;
  // The address of one subject opens the proposal of its project.
  const one = to.proposal.startsWith('local-') ? to.proposal : '', team = !one && (to.proposal !== 'project' || Boolean(to.repositoryId)), proposal = team ? to.proposal : 'project', key = to.project + '\n' + proposal + (team ? '\n' + to.repositoryId : ''), other = key === who && team && to.proposalHead && to.proposalHead !== at.head, wait = html => { file = ''; data = null; for (const part of ['bar', 'strip', 'low']) paint($('[data-part="' + part + '"]', box), ''); shut(); paint($('[data-part="page"]', box), html); };
  spot = projectAt(to.project);
  if (key !== who || other) {
    if (own) keep();
    who = key; astray = ''; at = { project: to.project, proposal, repositoryId: team ? to.repositoryId : '', head: team ? to.proposalHead : '' }; source = team ? teamSource(at.project, at.proposal, at) : localSource(at.project); own = recall(key);
    // Another version of the proposal of a team: what was decided on the old one says nothing of it.
    const same = !team || !at.head || own.revision === at.head;
    if (!same) { own.mine = {}; own.later = {}; own.result = null; own.asked = null; }
    listed = own.files.length > 0 && same && (team || waiting().length > 0 || to.review === 'end' || all().some(f => f.path === to.file)); listError = null; checked = false; picked = null; many = 40; moves = null; movesOf = ''; file = ''; data = null; busy = ''; failure = own.unsent || null; own.unsent = null; clash = ''; renewed = ''; newer = null; showsAside = false; turned = ''; files.clear();
    if (!leaving) own.said = '';
    void begin();
  }
  const back = link('btn-secondary', href({ project: at.project }), 'Back to ' + esc(home()));
  const halt = halted();
  if (halt) { const page = drawHalt(halt); wait(page); settle(true); return; }
  if (!listed) {
    document.title = 'Proposal — ' + home() + ' — Context Room';
    wait(listError ? card('This proposal could not be read', esc(listError.name === 'TypeError' ? 'Context Room does not answer.' : listError.message), button('btn-yellow', 'again', 'Try again') + link('btn-secondary', older(), 'Open the classic page')) : team ? LOADING.replace('Opening file…', 'Verifying…') : LOADING);
    settle(Boolean(listError)); return;
  }
  const list = all();
  if (one && !checked && !list.some(f => f.change === one)) { wait(LOADING); settle(false); return; }
  if (!list.length && !own.aside?.length) { wait(card('This proposal is closed', 'It does not wait for a decision any more.', back)); settle(true); return; }
  if (checked && !busy && !field && source.behind?.()) refresh();
  if (one) {
    const its = list.filter(f => f.change === one), into = own.aside?.filter(o => o.change === one && o.into) || [];
    const next = list.find(f => f.path === to.file) || its.find(f => !f.decision) || its[0] || list.find(f => into.some(o => o.path === f.path));
    if (!next) own.said = 'That subject does not wait for a decision any more.';
    leaving = true;
    go(to.review === 'end' ? url('', true) : url(next?.path || ''), { replace: true });
    return;
  }
  if (to.review === 'end') { drawEnd(); return; }
  picked = null;
  if (!list.some(f => f.path === to.file)) { const next = waiting().find(f => f.path === failure?.path) || waiting()[0]; go(next ? url(next.path) : url('', true), { replace: true }); return; }
  if (to.file === file) { named(); drawBar(); return; }
  const first = !file;
  file = to.file; data = files.get(file) || null; step = -1; field = null; drawn = ''; clash = ''; renewed = ''; newer = null; astray = ''; folded = isPage(file) ? { unseen: 1, risk: 1, docs: 1 } : {};
  if (failure && failure.path !== file && !first) failure = null;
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
export const side = () => own && listed && !halted() && !(at.head && own.result?.head === at.head) ? { title: own.title || home(), files: all().map((f, i, list) => ({ title: nameOf(f.path), url: url(f.path), kind: f.kind, result: f.decision, on: f.path === file, group: headOf(f, i, list) })) } : null;
