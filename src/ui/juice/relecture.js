/** Juice — review of a changed document: the whole text with its changed passages, one thin bar, then the end of the series.
 * The rules (passages, recomposition, sending, decision) are those of the classic page: /assets/ui/review-core.mjs.
 * A decision always speaks of the exact version on screen; the server stays the only judge. */
import { acceptKeepsDisk, buildExternalReviewBlocks, computeExternalReviewContent, createReviewSaves, externalReviewIntralineRows, externalReviewRowsForDecision, reviewDecision, reviewRiskSignals, settleReviewFlow, summarizeExternalReviewBlocks } from '/assets/ui/review-core.mjs';
import { $, act, api, classic, closeMenu, docUrl, emit, esc, follow, go, href, hub, isLocal, keyOf, menuOpen, nameOf, openMenu, paint, place, plural, problemOf, projectAt, reviewUrl, settle, sheet, toast, tools, when } from './socle.js';
import { gone, hide, isDone, queue, series } from './revue.js';
import { about, dress, engine, prose, reach } from './texte.js';

const MARKDOWN = /\.(?:md|markdown)$/i, isPage = path => /\.html?$/i.test(path), HERE = 'The file stays in the review queue.';
/** What the server refused with its own reason: the person reads it, the bar has no room for it. */
const NOTHING = /Nothing was changed/, unsaved = (title, why = '') => 'Not saved · ' + title + '. ' + (NOTHING.test(why) ? why : 'It stays in the review queue.');
const link = (kind, url, text, more = '') => '<a class="' + kind + '" href="' + esc(url) + '"' + more + '>' + text + '</a>';
const button = (kind, act, text, more = '') => '<button type="button" class="' + kind + '" data-act="' + act + '"' + more + '>' + text + '</button>';
const LOADING = '<div class="opening" role="status"><span class="spinner"></span><span>Opening file…</span></div>' + [52, 94, 88, 76, 90, 82, 64].map(w => '<div class="skeleton-bar" style="width:' + w + '%"></div>').join('');

let box = null, flow = null, item = null, data = null, shown = '', drawn = '', turn = 0, spot = null;
/** The page on screen, when the file is one (relecture-html.js). */
let sides = null, views = 0;
let busy = '', step = -1, folded = {}, shownAt = 0, shownTimer = 0, leaving = false;
/** Files already read, by id: the next one opens at once, then is read again. */
const files = new Map(), kept = new Map();

// ---------- The series: kept in this tab, one project at a time ----------
/** A file read outside a series never takes the place of a series that is not finished. */
const keep = () => {
  if (!flow) return;
  const was = flow.alone && series.read();
  if (!was || was.alone || was.items.every(i => isDone(was.results[i.id]))) series.write(flow);
};
const decided = id => isDone(flow.results[id]);
const left = () => flow.items.filter(i => !decided(i.id));
const count = () => Object.values(flow.results).filter(isDone).length;
const at = (tree, path) => flow?.items.find(i => i.projectId === tree && i.path === path);
const urlOf = i => reviewUrl(i.projectId, i.path, true);
const itemOf = r => ({ id: r.id, token: r.token, projectId: r.tree, projectTitle: r.projectName, path: r.path, title: r.title });
/** The file of the address inside its series: the one under way, a new round of it, or a new one. */
function enter(tree, path) {
  const found = at(tree, path), key = spot ? keyOf(spot.project) : '', group = queue().groups.find(g => g.key === key), row = group?.rows.find(r => r.tree === tree && r.path === path);
  if (found && !flow.paused && !(flow.alone && row && !count())) return found;
  // Back in the browser: a decided file stays decided until a new version waits.
  if (found && (!row || decided(found.id) && row.token === found.token)) { flow.paused = false; keep(); return found; }
  if (!row) {
    flow = { alone: true, project: key, startedAt: new Date().toISOString(), items: [{ id: 'file:' + tree + ':' + path, token: '', projectId: tree, projectTitle: spot?.project.title || 'Project', path, title: nameOf(path) }], ...EMPTY(), total: 1 };
    return flow.items[0];
  }
  const from = group.rows.indexOf(row), folders = group.rows.filter(r => r.removed), rows = [...group.rows.slice(from), ...group.rows.slice(0, from)].filter(r => r === row || !r.removed || folders.filter(o => o.tree === r.tree).length < 2);
  // The queue of the Hub came after the page: what was already decided in this file goes with it.
  const parts = found && flow.alone && flow.passages[found.id];
  if (flow?.alone) flow = series.read();
  const again = flow && !flow.alone && flow.project === key && flow.items.some(i => !decided(i.id));
  if (!again) flow = { project: key, startedAt: new Date().toISOString(), ...EMPTY() };
  Object.assign(flow, { title: group.name, tree: group.tree, items: rows.map(itemOf), paused: false, ended: '' });
  for (const i of flow.items) if (decided(i.id) || flow.results[i.id] === 'later') delete flow.results[i.id];
  if (parts) flow.passages[row.id] = parts;
  flow.total = Math.max(flow.total, count() + flow.items.length);
  keep();
  return at(tree, path);
}
const EMPTY = () => ({ results: {}, choice: {}, hashes: {}, passages: {}, seen: {}, receipts: {}, failures: [], said: '', total: 0 });

// ---------- Sending: one decision after the other, behind the next page ----------
const saves = createReviewSaves({
  async api(path, { targetProjectId, method, body, keepalive } = {}) {
    const answer = await api(path, { method, body, keepalive, project: targetProjectId });
    if (path === '/api/docqa/review' && JSON.parse(body).status === 'needs_changes' && !answer.rejected) throw new Error('The accepted page was not put back.');
    if (path === '/api/docqa/review' && flow) {
      const mine = flow.items.find(i => i.projectId === targetProjectId && i.path === JSON.parse(body).path);
      if (mine && answer.receipt) flow.receipts[mine.id] = answer.receipt;
    }
    return answer;
  },
  currentFlow: () => flow,
  settle(record, failure, error) {
    const took = settleReviewFlow(flow, record, failure), i = took && flow.items.find(o => o.id === record.itemId);
    if (took) {
      if (failure) { if (!i) flow.items.push({ id: record.itemId, token: '', projectId: record.projectId, projectTitle: flow.title || '', path: record.path, title: nameOf(record.path) }); gone.delete(record.itemId); flow.stale = error?.code === 'review_authority_nonce_required'; if (/newer version/.test(failure)) files.delete(record.itemId); }
      else { flow.stale = false; flow.choice[record.itemId] ||= 'accepted'; kept.delete(record.itemId); }
      keep();
    }
    if (failure && (error || took) && (!took || !box || item?.id !== record.itemId || NOTHING.test(failure))) toast(unsaved(i?.title || record.path, failure));
    emit();
    if (took && box && item?.id === record.itemId && !busy) void load();
    return took;
  },
  idle: () => { void follow(); },
  lost: text => { toast(text); void follow(); },
});
// Closing the page sends what waits; what could not leave is checked on the next visit.
addEventListener('pagehide', () => { keep(); saves.flush(); });
flow = series.read();
// This page has the owner's key of the Hub that runs now.
if (flow) flow.stale = false;
void saves.reconcile().catch(() => {});

// ---------- Reading one file: the text, its accepted version and its place in the queue speak of the same bytes ----------
const lists = new Map();
/** The review list of a project, at most one question at a time. */
function listOf(project) {
  let asked = lists.get(project);
  if (!asked) {
    asked = api('/api/docqa', { project }).then(answer => answer.queue || []);
    lists.set(project, asked);
    asked.catch(() => {}).finally(() => { if (lists.get(project) === asked) lists.delete(project); });
  }
  return asked;
}
/** Two answers about one file do not speak of the same version. */
const unsteady = () => new Error('This file is being written, or its letters are in an old encoding. Try again in a moment, or save it in UTF-8.');
async function read(i) {
  const q = '?path=' + encodeURIComponent(i.path), ask = path => api(path + q, { project: i.projectId }).catch(error => ({ error }));
  let text, base;
  for (let tries = 0; tries < 3; tries++) {
    [text, base] = await Promise.all([ask('/api/file'), ask('/api/file/review-base')]);
    if (text.error || base.error || !text.contentHash || !base.currentHash || text.contentHash === base.currentHash) break;
  }
  const away = text.exists === false || text.error?.status === 404, error = !away && text.error || base.error;
  if (error) return { error };
  if (text.dataUrl || typeof text.content !== 'string' && !away) return { other: true };
  const before = base.baseContent || '', after = away ? '' : text.content;
  if (!away && text.contentHash && base.currentHash && text.contentHash !== base.currentHash) return { error: unsteady() };
  let record = null, unsure = false;
  try { record = (await listOf(i.projectId)).find(entry => entry.path === i.path) || null; } catch { unsure = true; }
  // The list was read last: a version that is younger than the text on screen is not the one it would decide.
  if (record?.currentHash && base.currentHash && record.currentHash !== base.currentHash) return { again: true };
  const blocks = buildExternalReviewBlocks(before, after), sum = summarizeExternalReviewBlocks(blocks);
  return {
    before, after, record, unsure, away, hash: base.currentHash || text.contentHash || '', kind: base.changeKind || 'unchanged', base: base.baselineHash || String(before.length), compared: base.available !== false,
    locked: Boolean(text.readOnly || text.startupContext?.readOnly), startup: text.startupContext, changes: blocks.filter(b => b.kind === 'change').length, plus: sum.additions, minus: sum.deletions,
    checks: base.documentChecks || [], checking: Boolean(base.documentChecksPending), signals: null, diff: null,
  };
}
async function load() {
  const i = item, mine = ++turn;
  if (!i || reviewUrl(i.projectId, i.path) !== urlOf(i)) return;
  let next = await read(i);
  if (next.again) next = await read(i);
  if (mine !== turn || i !== item || busy) return;
  // The Hub does not answer for a moment: what is on screen stays.
  if (next.error && data && !data.error && !next.error.status) return;
  receive(next.again ? { error: unsteady() } : next);
  if (data.error || data.other) return;
  void checks(i, data);
  void ahead();
}
/** The next file is read while this one is on screen. */
async function ahead() {
  const next = flow.items.slice(flow.items.indexOf(item) + 1).find(i => !decided(i.id));
  if (!next || files.has(next.id) || reviewUrl(next.projectId, next.path) !== urlOf(next)) return;
  const answer = await read(next);
  if (!answer.error && !answer.again && !answer.other) files.set(next.id, answer);
}
async function checks(i, mine, retried = false) {
  if (!mine.checking) return;
  mine.checking = false;
  let answer;
  try { answer = await api('/api/docqa/document-checks?path=' + encodeURIComponent(i.path), { project: i.projectId }); } catch { return; }
  if (answer.documentChecksSuperseded && !retried) { mine.checking = true; return checks(i, mine, true); }
  mine.checks = answer.documentChecksSuperseded ? [{ type: 'checks_unavailable', message: 'Documentation checks were skipped: another file was checked first. Open the file again to retry.' }] : answer.documentChecks || [];
  if (mine === data && box) drawChecks();
}
const same = (a, b) => a && b && !a.error && !b.error && a.hash === b.hash && a.before === b.before && a.after === b.after && a.locked === b.locked && a.away === b.away;
function forget(id) {
  for (const list of [flow.results, flow.choice, flow.hashes, flow.passages, flow.receipts]) delete list[id];
  gone.delete(id);
}
/** A new answer about the file on screen. Another version is said, and nothing decided on the old one is kept. */
function receive(next) {
  const id = item.id, result = flow.results[id];
  let redo = false;
  if (!next.error && !next.other) {
    files.set(id, next);
    const seen = flow.seen[id], parts = flow.passages[id];
    // Refused by the Hub: nothing is decided, so every change is shown again.
    redo = parts && result === 'failed' && !buildExternalReviewBlocks(next.before, next.after, parts.decisions).some(b => b.kind === 'change' && !b.decision);
    if (redo) delete flow.passages[id];
    if (parts && (parts.hash !== next.hash || parts.base !== next.base) && !isDone(result)) delete flow.passages[id];
    if (isDone(result) && next.record && next.changes && next.hash !== flow.hashes[id]) {
      forget(id);
    } else if (!isDone(result) && result !== 'saving' && !next.record && !next.changes && !next.unsure && !flow.undone) {
      // It left the queue: this decision had arrived, or another window took one.
      flow.results[id] = 'accepted'; flow.choice[id] ||= result === 'failed' ? 'accepted' : 'elsewhere';
      flow.failures = flow.failures.filter(f => f.itemId !== id);
    }
    // After Undo, the list of the Hub can be a moment late.
    if (next.record && flow.undone) flow.said = !next.changes ? 'Back in review. The accepted text before this one was not kept, so no change is shown.' : flow.cut ? 'Back in review. What you rejected is no longer in the file.' : '';
    if (next.record || !flow.undone) flow.undone = 0; else if (--flow.undone) setTimeout(() => { if (item?.id === id && !busy) void load(); }, 1500);
    else { flow.results[id] = 'accepted'; flow.choice[id] = 'elsewhere'; }
    flow.changed = seen && seen !== next.hash && !decided(id) ? id : flow.changed === id && !decided(id) ? id : '';
    flow.seen[id] = next.hash;
    keep();
  }
  if (!redo && same(data, next)) { next.checks = data.checking ? next.checks : data.checks; next.checking = false; next.signals = data.signals; next.diff = data.diff; data = next; drawBar(); return; }
  data = next;
  step = -1;
  draw();
}

// ---------- Deciding ----------
const partsOf = () => flow.passages[item.id]?.decisions || {};
/** The server puts a page back as a whole, but not one whose next commit is prepared in Git. */
const staged = () => isPage(item.path) && data.kind !== 'added' && /^[^ ?]/.test(data.record?.gitStatus || '');
/** Two versions fight in Git: the Hub takes no decision before one is chosen. */
const clash = () => /U|AA|DD/.test(data?.record?.gitStatus || '');
const rejectKind = () => !data.changes && !data.away || data.locked || clash() || !data.compared || staged() ? '' : data.kind === 'added' ? 'new' : 'diff';
/** The text has been on screen for a moment: a second tap meant for the page before decides nothing here. */
const ready = () => Boolean(item && data && !data.error && !data.other && !data.unsure && data.hash && !clash() && !busy && !decided(item.id) && flow.results[item.id] !== 'saving' && drawn === item.id + '\n' + data.hash && performance.now() - shownAt > 300 && (data.compared || !data.changes));
async function decide(verdict, block = '') {
  if (!ready() || verdict === 'reject' && !rejectKind()) return;
  const i = item, d = data, earlier = { ...partsOf() }, all = buildExternalReviewBlocks(d.before, d.after, earlier).filter(b => b.kind === 'change'), decisions = { ...earlier };
  for (const b of all) if (block ? b.id === block && !b.decision : verdict === 'reject' || !b.decision) decisions[b.id] = verdict;
  const blocks = buildExternalReviewBlocks(d.before, d.after, decisions), sum = summarizeExternalReviewBlocks(blocks), refused = blocks.filter(b => b.decision === 'reject').length;
  const note = value => { if (Object.keys(value).length) flow.passages[i.id] = { hash: d.hash, base: d.base, decisions: value }; else delete flow.passages[i.id]; keep(); };
  if (block && sum.pending) {
    note(decisions);
    flow.said = 'Change ' + verdict + 'ed.';
    replace(blocks.find(b => b.id === block));
    step = Math.min(step, sum.pending - 1);
    drawBar();
    return;
  }
  const merged = computeExternalReviewContent(blocks, d.before, d.after), back = d.away && (refused || verdict === 'reject'), choice = back && !all.length || refused && refused === all.length ? 'rejected' : 'accepted', stays = d.away ? !back : merged === d.after; // an empty file has no change to refuse, and comes back all the same
  if (d.kind === 'added' && refused && !merged) { removeNew(i, d); return; }
  if ((refused || back) && isPage(i.path)) {
    // A page is never written from here: the server brings its accepted bytes back, or nothing.
    flow.choice[i.id] = 'rejected'; flow.hashes[i.id] = d.base; flow.changed = '';
    flow.failures = flow.failures.filter(f => f.itemId !== i.id);
    files.delete(i.id);
    send(i, reviewDecision({ itemId: i.id, projectId: i.projectId, path: i.path, status: 'needs_changes', flowStartedAt: flow.startedAt, baseline: false, expectedContentHash: d.hash, review: d.record }));
    moved(i, 'Rejected ' + i.title + '.');
    return;
  }
  if (stays && !d.away && all.length && !refused && !acceptKeepsDisk(d.before, d.after, decisions)) return;
  if (!stays && d.locked) { toast('Read-only file: rejecting a change needs write access.'); return; }
  note(decisions);
  flow.results[i.id] = 'saving'; flow.choice[i.id] = choice; flow.changed = '';
  flow.failures = flow.failures.filter(f => f.itemId !== i.id);
  let hash = d.hash;
  if (!stays) {
    // Write first, then the accepted version, then the decision.
    busy = i.id; keep(); drawBar();
    try { hash = (await api('/api/file/save-reviewed', { method: 'POST', project: i.projectId, body: { path: i.path, content: merged, expectedContentHash: d.hash } })).contentHash; }
    catch (error) {
      busy = '';
      note(earlier);
      failed(i, error, { verdict, block });
      if (error.status === 409 && item === i) void load(); else if (item === i) draw();
      return;
    }
    busy = '';
    files.delete(i.id);
  }
  flow.hashes[i.id] = hash;
  const decision = reviewDecision({ itemId: i.id, projectId: i.projectId, path: i.path, status: 'verified', flowStartedAt: flow.startedAt, baseline: all.length > 0 || d.away, expectedContentHash: hash, review: stays ? d.record : d.record && { dependencyVersions: d.record.dependencyVersions } });
  send(i, decision);
  moved(i, (choice === 'accepted' ? 'Accepted ' : 'Rejected ') + i.title + (refused && choice === 'accepted' ? ', without ' + plural(refused, 'change') : '') + '.');
}
function send(i, decision) {
  kept.set(i.id, { decision });
  flow.results[i.id] = 'saving';
  flow.alone = false;
  hide(i.id, i.token);
  keep();
  void saves.queue(decision);
  emit();
}
function failed(i, error, again = null) {
  const why = /revision/.test(error.code) ? 'a newer version is waiting' : error.name === 'TypeError' ? 'Context Room does not answer' : error.message;
  flow.results[i.id] = 'failed';
  flow.stale = error.code === 'review_authority_nonce_required';
  flow.failures = [...flow.failures.filter(f => f.itemId !== i.id), { itemId: i.id, project: '', path: i.path, message: why }];
  if (again) kept.set(i.id, again);
  if (NOTHING.test(why)) toast(unsaved(i.title, why));
  keep();
}
/** A file nobody ever accepted: Reject takes it out of the folder, after a second gesture. */
function removeNew(i, d) {
  void act('ask', {
    title: 'Remove ' + i.title + '?', text: 'It has no accepted version. Reject removes it from the project. A copy is kept in the project backups.', ok: 'Remove file', busy: 'Removing…',
    look: win => { $('[data-ok]', win.box).classList.add('is-danger'); },
    async run() {
      const diff = d.diff || (d.diff = await api('/api/file/diff?path=' + encodeURIComponent(i.path), { project: i.projectId }));
      if (!diff.revision || diff.currentHash && diff.currentHash !== d.hash) { d.diff = null; void load(); throw Object.assign(new Error('This file changed since you opened it. Close, look at the new version, then decide again.'), { final: true }); }
      try { await api('/api/file/revert', { method: 'POST', project: i.projectId, body: { path: i.path, expectedRevision: diff.revision } }); }
      catch (error) { d.diff = null; if (error.status === 409) { void load(); error.final = true; } throw error; }
      flow.results[i.id] = 'changes'; flow.choice[i.id] = 'rejected'; flow.hashes[i.id] = ''; flow.alone = false;
      flow.failures = flow.failures.filter(f => f.itemId !== i.id);
      hide(i.id, i.token);
      files.delete(i.id);
      keep();
      return () => { void follow(); moved(i, 'Rejected ' + i.title + '. The file is removed, a copy is kept.'); };
    },
  });
}
function later() {
  if (!item || busy) return;
  if (!decided(item.id) && flow.results[item.id] !== 'saving') flow.results[item.id] = 'later';
  keep();
  if (flow.items.length < 2) { toast('Saved ' + item.title + ' for later.'); go(href({ project: item.projectId })); return; }
  moved(item, 'Saved ' + item.title + ' for later.');
}
/** After a decision: the next file that waits, or the end. */
function moved(i, said) {
  flow.said = said;
  keep();
  if (item !== i || !box) return;
  if (flow.items.length < 2) { toast(said); flow.said = ''; draw(); return; }
  const next = flow.items.slice(flow.items.indexOf(i) + 1).find(o => !decided(o.id) && flow.results[o.id] !== 'saving');
  if (next) open(next); else end('finished');
}
function open(i) { leaving = true; go(urlOf(i)); }
function end(how) { flow.ended = how; keep(); go(href({ project: flow.tree || item?.projectId || '', view: 'hub', review: 'end' })); }
function retry(id) {
  const i = flow.items.find(o => o.id === id), last = kept.get(id), why = flow.failures.find(f => f.itemId === id)?.message || '';
  if (!i) return;
  if (flow.stale) { keep(); location.reload(); return; }
  if (last?.decision && !/newer version/.test(why)) {
    flow.failures = flow.failures.filter(f => f.itemId !== id);
    send(i, Object.assign(last.decision, { reviewSent: null }));
    draw();
    return;
  }
  kept.delete(id);
  if (item !== i || place().review === 'end') { open(i); return; }
  // The write may have arrived: the file is read first, then the same gesture is made again on the same version.
  const hash = data?.hash;
  void load().then(() => {
    if (item !== i || decided(id)) { if (item === i) moved(i, flow.choice[id] === 'rejected' ? 'Rejected ' + i.title + '.' : 'Accepted ' + i.title + '.'); return; }
    if (last?.verdict && data?.hash === hash && !flow.changed) void decide(last.verdict, last.block);
  });
}
function undo() {
  const i = item, receipt = flow.receipts[i.id];
  if (!receipt) return;
  void act('undo', { ...receipt, action: 'verified', path: i.path, projectId: i.projectId, projectTitle: i.projectTitle }, () => { tools.close(); flow.cut = Object.values(partsOf()).includes('reject'); forget(i.id); delete flow.seen[i.id]; flow.undone = 4; keep(); files.delete(i.id); data = null; draw(); void load(); });
}

// ---------- The bar ----------
const pending = () => data && !data.error && !data.other ? buildExternalReviewBlocks(data.before, data.after, partsOf()).filter(b => b.kind === 'change' && !b.decision) : [];
function status() {
  const id = item.id, bad = flow.failures.find(f => f.itemId === id) || flow.failures[0], who = bad && flow.items.find(i => i.id === bad.itemId);
  if (busy || flow.results[id] === 'saving') return { text: 'Saving…' };
  if (bad) return { bad: true, text: unsaved(who?.title || bad.path), why: bad.message, act: button('quiet-btn', 'retry', flow.stale ? 'Reload' : /newer version/.test(bad.message) ? 'Look again' : 'Retry', ' data-key="retry" data-id="' + esc(bad.itemId) + '"') };
  if (decided(id)) return { text: flow.choice[id] === 'elsewhere' ? flow.still === id ? 'Undone, but this version still counts as accepted.' : 'Nothing waits for review in this file.' : 'You ' + (flow.choice[id] === 'rejected' ? 'rejected' : 'accepted') + ' this file.' };
  if (clash()) return { text: 'This file has a merge conflict in Git. Resolve it, then decide.' };
  if (flow.changed === id) return { text: 'Changed since this review started. You decide on the version shown.' };
  return { text: flow.said || '' };
}
function drawBar() {
  if (!box || !item) return;
  clearTimeout(shownTimer);
  if (data && !busy && performance.now() - shownAt <= 300) shownTimer = setTimeout(drawBar, 310 - (performance.now() - shownAt));
  const many = flow.items.length > 1, n = flow.items.indexOf(item), done = decided(item.id), able = ready(), kind = data && !data.error && !data.other ? rejectKind() : '', left = done ? [] : pending(), say = status(), off = able ? '' : ' disabled';
  const known = data && !data.error && !data.other, words = !known ? '' : done ? '' : !data.changes ? data.away ? 'This file is removed' : data.record?.reviewReason === 'unverified-current' ? 'Not accepted yet' : 'No change in the text' : data.kind === 'added' ? 'New file' : data.away ? 'This file is removed' : isPage(item.path) ? sides?.words || '' : left.length ? plural(left.length, 'change') + ' left' : 'All changes decided';
  const nav = many ? button('quiet-icon-btn', 'stop', '×', ' data-key="stop" aria-label="Stop this review" title="Stop this review. Your decisions are kept."') + button('quiet-icon-btn', 'prev', '‹', ' data-key="prev" aria-label="Previous file" title="Previous file (←)"' + (n ? '' : ' disabled')) : '';
  const next = many ? button('quiet-icon-btn', 'next', '›', ' data-key="next" aria-label="Next file" title="Next file (→)"') : '', where = 'File ' + (n + 1) + ' of ' + flow.items.length;
  const html = known && isPage(item.path), some = html ? !done && sides?.total || 0 : left.length, nth = html ? sides?.at ?? -1 : step, steps = some && data.kind !== 'added' && !data.away;
  const pos = '<span class="step-pos">' + (nth < 0 ? 1 : nth + 1) + ' of ' + some + '</span>';
  const sideButtons = low => sides?.buttons(low) || '';
  const note = '<span class="review-status' + (say.bad ? ' is-error' : '') + '" role="status" title="' + esc([say.text, say.why].filter(Boolean).join(' · ')) + '">' + esc(say.text) + '</span>' + (say.act || '');
  paint($('[data-part="bar"]', box), '<div class="app-line is-review"><nav class="breadcrumb" id="breadcrumbNav" aria-label="Review">' + nav + (many ? '<span class="review-pos">' + where + '</span>' + next + '<span class="review-sep"></span>' : '')
    + (steps ? button('quiet-btn change-count', 'nextpassage', words + ' ↓', ' data-step="1" data-key="count" title="Go to the next change"') : words ? '<span class="change-count">' + words + '</span>' : '')
    + (steps && some > 1 ? '<span class="change-stepper">' + '<button type="button" class="quiet-icon-btn" data-step="-1" data-key="up" aria-label="Previous change" title="Previous change (↑)">↑</button>' + pos + '<button type="button" class="quiet-icon-btn" data-step="1" data-key="down" aria-label="Next change" title="Next change (↓)">↓</button></span>' : '')
    + sideButtons('') + note + '</nav><div class="app-controls">' + controls(done, kind, off, known)
    + button('quiet-icon-btn', 'more', '⋯', ' id="moreBtn" data-key="more" aria-label="More options" aria-haspopup="menu" aria-expanded="false"') + '</div>' + (many ? '<span class="review-progress"><span style="width:' + Math.round((n + 1) / flow.items.length * 100) + '%"></span></span>' : '') + '</div>');
  paint($('[data-part="strip"]', box), (!many && !say.text ? '' : '<div class="mobile-progress-strip"><div class="mobile-progress-meta">' + nav + (many ? '<span class="review-pos">' + where + '</span>' + next : '') + note + '</div>' + (many ? '<div class="progress-track"><div style="width:' + Math.round((n + 1) / flow.items.length * 100) + '%"></div></div>' : '') + '</div>') + (html ? '<div class="page-tools">' + (sideButtons('m') || '<span>' + words + '</span>') + '<span class="spacer"></span>' + (steps ? (some > 1 ? button('quiet-icon-btn', 'nextpassage', '↑', ' data-step="-1" data-key="m-up" aria-label="Previous change"') + pos : '') + button('quiet-btn', 'nextpassage', 'Next ↓', ' data-step="1" data-key="m-down" aria-label="Next change"') : '') + button('quiet-icon-btn', 'more', '⋯', ' data-key="m-more" aria-label="More options" aria-haspopup="menu" aria-expanded="false"') + '</div>' : ''));
  const low = done ? doneControls('btn-card-quiet', true) : known ? '<button type="button" class="btn-accept-main" data-act="accept" data-key="m-accept"' + off + '>Accept file</button>' + (kind ? '<button type="button" class="btn-card-quiet" data-act="reject" data-key="m-reject"' + off + '>Reject file</button>' : '') + '<button type="button" class="btn-card-quiet" data-act="later" data-key="m-later">Later</button>' : '';
  paint($('[data-part="low"]', box), low ? '<div class="mobile-decision-bar"><div class="mobile-decision-grid' + (kind && !done ? '' : ' is-two') + '">' + low + '</div></div>' : '');
  const jump = $('#jumpFirstChangeBtn', box);
  if (jump) { jump.textContent = words; jump.hidden = !steps; }
  for (const b of box.querySelectorAll('.passage-btn')) b.disabled = !able;
}
const doneControls = (kind, low = false) => (flow.receipts[item.id] && flow.choice[item.id] === 'accepted' ? button(kind, 'undo', 'Undo', ' data-key="undo' + low + '" title="The file goes back to review"') : '') + (flow.items.length > 1 ? button(low ? 'btn-accept-main' : 'btn-accept-main', 'next', 'Next file', ' data-key="go' + low + '"') : link(kind, data?.away || flow.hashes[item.id] === '' ? href({ project: item.projectId }) : docUrl(item.projectId, item.path), data?.away || flow.hashes[item.id] === '' ? 'Back to ' + esc(item.projectTitle) : 'Open document'));
const controls = (done, kind, off, known) => done ? doneControls('quiet-btn') : !known ? '' : button('quiet-btn', 'later', 'Later <span class="kbd-line">L</span>', ' id="laterFileBtn" data-key="later" title="Decide later. ' + HERE + '"')
  + (kind ? button('quiet-btn', 'reject', 'Reject file <span class="kbd-line">R</span>', ' id="rejectFileBtn" data-key="reject" title="' + (kind === 'new' ? 'Removes this new file, after a confirmation.' : 'Brings the whole file back to its accepted text.') + '"' + off) : '')
  + button('btn-accept-main', 'accept', 'Accept file <span class="key-cap">A</span>', ' id="acceptFileBtn" data-key="accept" title="' + (data.changes ? 'Accepts every change that is not decided yet.' : 'This text is still right.') + '"' + off);

// ---------- The text: what does not change is drawn as in the reading screen, each change in its two versions ----------
/** Where a line stands: in the text, in a block of code, or in the header of the file. */
function scanner(text) {
  const plain = !MARKDOWN.test(item.path) || text.length > 600_000, lines = text.split('\n'), front = plain ? -1 : engine.markdownFrontmatterEnd(lines);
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
/** Lines without a change. A part that starts inside a block of code stays code. */
function calm(lines, scan) {
  let html = '', part = [], from = scan.at;
  const kind = scan.kind, close = () => { if (part.length) html += scan.plain || kindNow !== 'text' ? mono(part) : '<div class="calm-text">' + engine.renderMarkdownLines(part.join('\n'), { ...OPTIONS, lineOffset: from }) + '</div>'; part = []; from = scan.at; };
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
function version(rows, sign, marks, scan, label) {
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
  return '<div class="diff-box ' + (sign === 'del' ? 'is-accepted' : 'is-proposed') + '"><div class="diff-box-label">' + label + '</div>' + body + '</div>';
}
const inline = text => engine.renderMarkdownInline(text, { interactiveLinks: true });
function passage(block, old, now) {
  const rows = block.rows.map((row, index) => ({ row, index })), dels = rows.some(r => r.row.type === 'del'), adds = rows.some(r => r.row.type === 'add'), text = old.kind === 'text' && now.kind === 'text';
  const marks = externalReviewIntralineRows(block.rows, text ? inline : esc, false), trim = type => block.rows.filter(r => r.type === type).map(r => r.line.replace(/\s+/g, ' ').trim()).join('\n');
  const spaces = dels && adds && trim('del') === trim('add') ? '<div class="diff-note">Only spaces change here.</div>' : '';
  const acts = '<div class="diff-passage-actions">' + [['accept', 'Accept'], ...(rejectKind() === 'diff' ? [['reject', 'Reject']] : [])].map(([verdict, name]) => button('passage-btn', 'passage', name, ' data-verdict="' + verdict + '" data-block="' + block.id + '" aria-label="' + name + ' this change"')).join('') + '</div>';
  return '<div class="diff-passage" data-passage="' + block.id + '" role="group" aria-label="Change"><div class="diff-grid' + (dels && adds ? '' : ' is-single') + '">'
    + (dels ? version(rows, 'del', marks, old, adds ? 'Accepted' : 'Accepted · Removed') : '') + (adds ? version(rows, 'add', marks, now, dels ? 'Proposed' : 'Proposed · Added') : '') + '</div>' + spaces + acts + '</div>';
}
/** A passage that was decided: the text it leaves, without a frame. */
const settled = (block, scan) => '<div class="passage-done" data-passage="' + block.id + '" tabindex="-1">' + calm(externalReviewRowsForDecision(block).map(row => row.line), scan) + '</div>';
let scans = new Map();
function words() {
  const blocks = buildExternalReviewBlocks(data.before, data.after, partsOf()), old = scanner(data.before), now = scanner(data.after), copy = scan => { const twin = { at: scan.at, kind: scan.kind, plain: scan.plain, front: scan.front }; return twin; };
  scans = new Map();
  return blocks.map(block => {
    const lines = type => block.rows.filter(row => row.type === type).map(row => row.line);
    if (block.kind === 'context') { const html = calm(block.rows.map(row => row.line), now); block.rows.forEach(row => old.take(row.line)); return html; }
    const state = copy(now);
    scans.set(block.id, state);
    if (!block.decision) return passage(block, old, now);
    const html = settled(block, still(state));
    lines('del').forEach(line => old.take(line)); lines('add').forEach(line => now.take(line));
    return html;
  }).join('');
}
/** The place of a passage, to draw it again alone. */
function still(state) {
  let fence = state.kind === 'code' ? 'code' : '', n = state.at;
  return { get at() { return n; }, get kind() { return state.plain ? 'code' : n && n <= state.front ? 'front' : fence ? 'code' : 'text'; }, plain: state.plain, front: state.front, take(line) { n++; if (!state.plain && n > state.front + 1 && FENCE.test(line)) fence = fence ? '' : 'code'; } };
}
function replace(block) {
  const node = $('[data-passage="' + block.id + '"]', box), held = node.contains(document.activeElement), next = [...box.querySelectorAll('.diff-passage')].find(n => n !== node && node.compareDocumentPosition(n) & 4) || $('.diff-passage:not([data-passage="' + block.id + '"])', box);
  const holder = document.createElement('div');
  holder.innerHTML = settled(block, still(scans.get(block.id)));
  const made = holder.firstChild;
  node.replaceWith(made);
  dress(made, '');
  reach(made);
  // The keyboard goes on with the next change; the page does not move.
  if (held) ($('[data-act="passage"]', next || made) || made).focus({ preventScroll: true });
}

const FENCE = /^\s*(?:`{3}|~~~)/;
const NOUNS = { invisible: ['invisible character', 'Invisible character'], command: ['new shell command', 'Shell command'], env: ['new environment variable', 'Environment variable'], url: ['new URL', 'URL'] };
function banner(key, title, summary, rows, foot = '') {
  const open = !folded[key];
  return '<div class="check-banner"><button type="button" class="check-toggle" data-act="fold" data-fold="' + key + '" data-key="fold-' + key + '" aria-expanded="' + open + '"><span class="chev" aria-hidden="true">▸</span><span><strong>' + title + '</strong> · ' + esc(summary) + '</span></button>' + (open ? '<div class="check-body">' + rows + '</div>' + foot : '') + '</div>';
}
function drawChecks() {
  const part = $('[data-part="checks"]', box);
  if (!part) return;
  data.signals ||= data.away || decided(item.id) ? [] : reviewRiskSignals(data.before, data.after);
  const signals = data.signals, list = data.checks.filter(c => /^(?:dead_link|duplicate_doc|duplicate_partial|checks_unavailable)$/.test(c?.type)), dead = list.filter(c => c.type === 'dead_link').length, has = type => list.some(c => c.type === type);
  const cut = text => text.length > 120 ? text.slice(0, 119) + '…' : text, more = n => n > 8 ? '<div class="check-item-row"><span class="check-line-num">' + (n - 8) + ' more</span></div>' : '';
  const deps = (data.record?.dependencyChanges || []).map(d => d.documentId || d.path || '').filter(Boolean);
  const seen = sides?.notice();
  paint(part, decided(item.id) ? '' : (sides?.said || '') + (seen ? banner('unseen', seen.title, seen.summary, seen.rows, data.changes ? button('quiet-btn', 'source', 'Show the changed lines', ' data-key="source"') : '') : '') + (data.record?.reviewReason === 'dependency-changed' || deps.length ? '<div class="dep-notice">A document it depends on changed' + (deps.length ? ' · <strong>' + esc(deps.map(d => nameOf(d)).join(', ')) + '</strong>' : '') + (data.changes ? '' : '<div class="dep-notice-sub">No change in the text.</div>') + '</div>' : '')
    + (signals.length ? banner('risk', 'Check before accepting', Object.keys(NOUNS).map(kind => { const n = signals.filter(s => s.kind === kind).length; return n ? plural(n, NOUNS[kind][0]) : ''; }).filter(Boolean).join(' · '), signals.slice(0, 8).map(s => '<div class="check-item-row"><span>' + NOUNS[s.kind][1] + '</span><span class="check-code">' + esc(cut(s.label)) + '</span><span class="check-line-num">line ' + s.lines.slice(0, 3).join(', ') + (s.lines.length > 3 ? '…' : '') + '</span></div>').join('') + more(signals.length)) : '')
    + (list.length ? banner('docs', 'Documentation checks', [dead ? plural(dead, 'new dead link') : '', has('duplicate_doc') ? 'likely duplicate' : '', has('duplicate_partial') ? 'duplicate check partial' : '', has('checks_unavailable') ? 'unavailable' : ''].filter(Boolean).join(' · '), list.slice(0, 8).map(c => '<div class="check-item-row">' + (c.type === 'dead_link' ? '<span class="check-line-num">Line ' + Number(c.line) + '</span>' : '') + '<span>' + esc(c.message) + '</span></div>').join('') + more(list.length), '<div class="check-dead-link">You can still accept.</div>') : ''));
}

// ---------- The page ----------
const shut = () => { views++; sides?.close(); sides = null; };
const frame = html => { shut(); paint($('[data-part="page"]', box), html); };
const card = (title, text, actions, path = '') => '<div class="missing-card"><h1>' + title + '</h1><p>' + text + '</p>' + (path ? '<div class="missing-path">' + esc(path).replaceAll('/', '/<wbr>') + '</div>' : '') + '<div class="missing-actions">' + actions + '</div></div>';
function draw() {
  if (!box || !item) return;
  const old = classic({ project: item.projectId, view: 'file', file: item.path }), other = reviewUrl(item.projectId, item.path) !== urlOf(item) || data?.other;
  document.title = item.title + ' — Review — ' + item.projectTitle + ' — Context Room';
  if (other) {
    data = { other: true }; drawn = '';
    frame(card('This file is reviewed in the classic page', 'Images, PDFs and notebooks are not reviewed here yet. Nothing is decided on this screen.', link('btn-yellow', old, 'Open it there') + (flow.items.length > 1 ? button('btn-secondary', 'next', 'Next file ›') : ''), item.path));
    drawBar(); settle(true);
    return;
  }
  if (!data) { drawn = ''; frame(LOADING); drawBar(); settle(false); return; }
  if (data.error) { drawn = ''; frame(card('This file could not be read', esc(data.error.name === 'TypeError' ? 'Context Room does not answer.' : data.error.message), button('btn-yellow', 'again', 'Try again') + link('btn-secondary', old, 'Open the classic page'), item.path)); drawBar(); settle(true); return; }
  about(item.projectId, item.path);
  if (isPage(item.path)) { void drawPage(); return; }
  const now = item.id + '\n' + data.hash, first = drawn !== now, done = decided(item.id), removed = data.away && !Object.values(partsOf()).includes('reject') && !(done && flow.choice[item.id] === 'rejected'), whole = data.kind === 'added' && data.changes && !done;
  // The title is written once: the one of the text, when it starts with a title.
  const head = MARKDOWN.test(item.path) && prose(data.after || data.before).outline[0], title = head?.level === 1 && head.text.length < 200 ? head.text : item.title;
  const page = $('[data-part="page"]', box);
  let body;
  if (whole || !data.changes && !data.away) body = prose(data.after).html || '<p class="doc-empty">This document is empty.</p>';
  else if (removed && done) body = '<p class="doc-empty">This file is removed. Its removal is accepted.</p>';
  else if (data.away) body = prose(data.before).html;
  else body = words();
  const more = button('quiet-icon-btn md-mobile-more', 'more', '⋯', ' aria-label="More options" aria-haspopup="menu" aria-expanded="false"');
  frame('<!--' + drawn.length + shownAt + '-->');
  page.innerHTML = '<article class="md-doc"><h1 class="md-h1">' + esc(title) + '</h1><div class="md-meta-line"><span class="md-path">' + esc(item.path).replaceAll('/', '/<wbr>') + '</span>' + (data.changes || data.away || data.locked ? '<span class="md-dot">·</span>' : '') + '<button type="button" class="md-changes-link" id="jumpFirstChangeBtn" data-act="nextpassage" hidden></button>'
    + (whole ? '<span class="md-new">This file is new</span>' : data.changes || data.away ? '<span class="md-stats"><span class="is-plus">+' + data.plus + '</span> <span class="is-minus">−' + data.minus + '</span></span>' : '') + (data.locked ? '<span>Read only</span>' : '') + more + '</div><div data-part="checks"></div>'
    + '<div class="prose' + (whole ? ' new-file-body' : removed && !done ? ' removed-body' : '') + '" id="reviewProse">' + (removed && !done ? '<p class="removed-note">This file is removed from the folder. This was its accepted text.</p>' : '') + body + '</div></article>';
  const text = $('#reviewProse', page);
  dress(text, title);
  reach(text);
  if (first) { shownAt = performance.now(); drawn = now; }
  drawChecks();
  drawBar();
  settle(true);
}

/** An HTML page shows as a page, in a closed frame. It can be decided once that frame is on screen. */
async function drawPage() {
  const i = item, d = data, key = [i.id, d.hash, d.base, d.before.length, d.changes].join('\n'), page = $('[data-part="page"]', box);
  if (d.away && decided(i.id)) { frame('<p class="doc-empty">' + (flow.choice[i.id] === 'rejected' ? 'This page is back in the folder. Its removal is rejected.' : 'This file is removed. Its removal is accepted.') + '</p>'); drawBar(); settle(true); return; }
  if (sides?.key === key) { drawChecks(); drawBar(); settle(true); return; }
  frame('<!--' + drawn.length + shownAt + '-->');
  drawn = '';
  page.innerHTML = '<div class="page-review"><div data-part="checks"></div><div class="page-host"></div></div>';
  const mine = views;
  drawChecks(); drawBar();
  let made;
  try { [made] = await Promise.all([import('./relecture-html.js'), sheet('relecture-html')]); } catch { /* said below */ }
  if (!box || mine !== views) return;
  if (!made) { frame(card('This page could not be shown', 'Context Room does not answer.', button('btn-yellow', 'again', 'Try again'), i.path)); settle(true); return; }
  sides = made.openReview($('.page-host', page), { id: i.projectId, file: i.path, d, staged: d.changes && staged(), key,
    shown() { if (mine !== views) return; shownAt = performance.now(); drawn = i.id + '\n' + d.hash; drawChecks(); drawBar(); settle(true); }, changed() { if (mine === views) { drawChecks(); drawBar(); } } });
  // Nothing to see on the page: what changed is open at once.
  folded.unseen = sides.total > 0;
  drawChecks(); drawBar();
}

// ---------- The end of the series ----------
function drawEnd() {
  item = null; data = null; shown = 'end'; drawn = '';
  for (const part of ['bar', 'strip', 'low']) paint($('[data-part="' + part + '"]', box), '');
  if (!flow || flow.alone) { go(href({ project: place().project }), { replace: true }); return; }
  const results = i => flow.results[i.id], stopped = flow.ended === 'stopped', still = left().filter(i => results(i) !== 'saving'), all = flow.items, how = choice => all.filter(i => (decided(i.id) || results(i) === 'saving') && flow.choice[i.id] === choice).length;
  const later = still.filter(i => results(i) === 'later').length, failures = still.filter(i => results(i) === 'failed').length, none = still.length - later - failures;
  const names = { later: 'Later', failed: 'Not saved', saving: 'Saving…' }, nameOf = i => names[results(i)] || (decided(i.id) ? { accepted: 'Accepted', rejected: 'Rejected', elsewhere: 'Already decided' }[flow.choice[i.id]] || 'Accepted' : flow.seen[i.id] ? 'Not decided' : 'Not reached');
  const open = still.length, first = still.find(i => reviewUrl(i.projectId, i.path) === urlOf(i)) || still[0], n = count(), home = flow.title || all[0]?.projectTitle || 'the project';
  document.title = 'Review — ' + home + ' — Context Room';
  const parts = [how('accepted') && how('accepted') + ' accepted', how('rejected') && how('rejected') + ' rejected', how('elsewhere') && how('elsewhere') + ' already decided', failures && failures + ' not saved', later && later + ' for later', none && none + (stopped ? ' not reached' : ' not decided')].filter(Boolean);
  frame('<div class="app-line"><nav class="breadcrumb" aria-label="Breadcrumb">' + link('', href({ project: flow.tree }), esc(home)) + '<span>/</span><span class="review-pos">Review</span></nav></div><div class="finished-wrap"><h1 class="finished-h1">' + (stopped ? 'Review stopped' : open ? plural(open, 'file') + ' left' : 'Review finished') + '</h1><p class="finished-sub">' + parts.join(' · ') + (open ? '<br>' + (open === 1 ? 'It stays' : 'They stay') + ' in Awaiting review until you decide.' : '') + '</p><div class="finished-list">'
    + all.map(i => { const bad = flow.failures.find(f => f.itemId === i.id), result = nameOf(i); return '<div class="finished-row"><span class="finished-title">' + link('', urlOf(i), esc(i.title)) + (bad ? '<span class="finished-why">' + esc(bad.message) + '</span>' : '') + '</span>' + (bad ? button('quiet-btn', 'retry', flow.stale ? 'Reload' : /newer version/.test(bad.message) ? 'Look again' : 'Retry', ' data-id="' + esc(i.id) + '" data-key="retry-' + esc(i.id) + '"') : '') + '<span class="finished-result' + ({ Accepted: ' is-accepted', Rejected: ' is-rejected', 'Not saved': ' is-rejected' }[result] || '') + '">' + result + '</span></div>'; }).join('')
    + '</div><div class="finished-actions">' + (open ? link('btn-yellow-pill', urlOf(first), 'Continue · ' + Math.min(n + 1, flow.total) + ' of ' + flow.total, ' id="continueReviewBtn" data-act="continue" data-key="continue"') + link('quiet-btn', href({ project: flow.tree }), 'Back to ' + esc(home)) : link('btn-yellow-pill', href({ project: flow.tree }), 'Back to ' + esc(home), ' data-key="home"')) + '</div></div>');
  settle(true);
}

// ---------- The ⋯ menu ----------
function menu(target) {
  const old = classic({ project: item.projectId, view: 'file', file: item.path }), node = $('#moreMenu', box), entry = (act, text) => button('menu-item', act, '<span>' + text + '</span>', ' role="menuitem"'), line = '<div class="menu-divider"></div>', known = data && !data.error && !data.other;
  node.innerHTML = link('menu-item', old, 'Discuss', ' role="menuitem"') + link('menu-item', old, 'Mark a passage', ' role="menuitem"') + line + entry('why', 'Why review this file') + entry('context', 'Context') + (known && !data.away ? (sides && data.changes ? entry('source', 'Changed lines') : '') + entry('changes', 'Changes since last commit') : '') + (known && !data.away && !data.locked ? line + entry('delete', 'Delete…') : '');
  openMenu(target, node);
  const spot = target.getBoundingClientRect();
  node.style.left = Math.max(8, Math.min(spot.right, innerWidth - 8) - node.offsetWidth) + 'px';
  node.style.top = Math.max(8, Math.min(spot.bottom + 6, innerHeight - node.offsetHeight - 8)) + 'px';
}
const moreButton = () => [...box.querySelectorAll('[data-act="more"]')].find(b => b.offsetParent);
/** What the menu opens is in its own file. */
const extra = name => aside(async () => {
  const i = item, d = data;
  try { await (await import('./relecture-menu.js'))[name](i, d, () => dropped(i)); } catch { toast('Not loaded. Check the connection and try again.'); }
});
/** Deleted from the menu. */
function dropped(i) {
  files.delete(i.id);
  if (flow.items.length < 2) { go(href({ project: i.projectId }), { replace: true }); return; }
  const next = flow.items[flow.items.indexOf(i) + 1];
  flow.items = flow.items.filter(o => o !== i); flow.total--; flow.said = 'Deleted ' + i.title + '.';
  keep();
  if (next) go(urlOf(next), { replace: true }); else end('finished');
}

// ---------- Gestures ----------
function stepTo(dir) {
  if (sides) { sides.step(dir); drawBar(); return; }
  const all = [...box.querySelectorAll('.diff-passage')];
  if (!all.length) return;
  step = step < 0 ? dir > 0 ? 0 : all.length - 1 : (step + dir + all.length) % all.length;
  const node = all[step], calmly = matchMedia('(prefers-reduced-motion: reduce)').matches || all.length > 40 ? 'auto' : 'smooth';
  drawBar();
  node.scrollIntoView({ behavior: calmly, block: node.offsetHeight > innerHeight * 0.7 ? 'start' : 'center' });
  node.classList.add('is-flash');
  setTimeout(() => node.classList.remove('is-flash'), 900);
}
const around = dir => {
  const i = flow.items[flow.items.indexOf(item) + dir];
  if (i) open(i); else if (dir > 0 && flow.items.length > 1) end('finished');
};
const ACTS = {
  accept: () => decide('accept'), reject: () => decide('reject'), later, passage: b => decide(b.dataset.verdict, b.dataset.block), undo,
  stop: () => end('stopped'), prev: () => around(-1), next: () => around(1), nextpassage: () => stepTo(1), retry: b => retry(b.dataset.id), again: () => { data = null; draw(); void load(); },
  fold: b => { folded[b.dataset.fold] = !folded[b.dataset.fold]; drawChecks(); }, more: b => menu(b), continue: () => { flow.paused = true; keep(); },
  why: () => extra('why'), context: () => extra('context'), changes: () => extra('changes'), delete: () => extra('erase'),
  side: b => { sides?.show(b.dataset.side); drawBar(); }, source: () => aside(() => sides?.source()),
};
/** From the menu to a window: the focus comes back to ⋯. */
function aside(work) { closeMenu(); moreButton()?.focus({ preventScroll: true }); void work(); }
function onClick(event) {
  const view = event.target.closest('.mermaid-view-modes button');
  if (view) { const figure = view.closest('[data-mermaid-document]'); figure.dataset.viewMode = view.dataset.mermaidMode || view.dataset.viewMode || view.textContent.trim().toLowerCase(); for (const b of figure.querySelectorAll('.mermaid-view-modes button')) b.classList.toggle('active', b === view); return; }
  const target = event.target.closest('[data-act], [data-step]');
  if (!target || !box.contains(target)) return;
  // The second tap of a double tap was meant for the page before.
  if (event.detail > 1 && /^(?:accept|reject|later|passage|next)$/.test(target.dataset.act || '')) return;
  if (target.dataset.step) stepTo(Number(target.dataset.step)); else void ACTS[target.dataset.act]?.(target);
}
const typing = node => Boolean(node?.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/.test(node?.tagName || ''));
const KEYS = { a: 'accept', r: 'reject', l: 'later', p: 'prev', b: 'side', n: 'step' };
function onKey(event) {
  // A key that is held is one gesture: the next page is not decided by it.
  if (event.repeat && (event.key === 'Enter' || event.key === ' ') && box?.contains(event.target) && event.target.closest('button, a')) { event.preventDefault(); return; }
  const name = KEYS[event.key.toLowerCase()];
  if (!name || !item || event.repeat || event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || typing(event.composedPath()[0]) || menuOpen() || $('.app').inert || $('.modal-backdrop.is-open, dialog[open]') || $('#goto').contains(event.composedPath()[0])) return;
  if (name === 'side' || name === 'step') {
    if (!sides) return;
    event.preventDefault();
    if (name === 'step') stepTo(event.shiftKey ? -1 : 1); else { sides.show(sides.side === 'before' ? 'after' : 'before'); drawBar(); }
    return;
  }
  const target = $('.app-line [data-act="' + name + '"]', box);
  if (!target || target.disabled) return;
  event.preventDefault();
  void ACTS[name](target);
}

export function mount(target) {
  box = target;
  box.innerHTML = '<div class="is-review-screen"><div data-part="bar"></div><div data-part="strip"></div><div data-part="page"></div><div data-part="low"></div></div><div class="menu-popover is-fixed" id="moreMenu" role="menu" aria-label="Document options"></div>';
  shown = ''; item = null; data = null;
  flow ||= series.read();
  box.addEventListener('click', onClick);
  addEventListener('keydown', onKey);
}
export function unmount() {
  removeEventListener('keydown', onKey);
  clearTimeout(shownTimer);
  turn++;
  if (flow) { flow.paused = true; flow.said = ''; keep(); }
  shut();
  box = null; item = null; data = null; files.clear();
}
export function update() {
  const now = place();
  if (!box || !now.review) return;
  if (now.review === 'end') { drawEnd(); return; }
  if (!now.file) return;
  spot = projectAt(now.project);
  if (!hub.value && !at(now.project, now.file)) { paint($('[data-part="page"]', box), hub.error ? card('Context Room could not be read', esc(hub.error.message), '') : LOADING); settle(false); return; }
  const problem = spot ? problemOf(spot.project, spot.tree) || (isLocal(spot.project, spot.tree) ? '' : 'No local copy') : hub.value ? 'This project is not in Context Room any more' : '';
  const tree = spot?.tree.id || now.project;
  if (problem) { item = null; frame(card(esc(problem), 'Nothing can be reviewed here now.', link('btn-secondary', href(), 'Home'), now.file)); settle(true); return; }
  const key = tree + '\n' + now.file, before = flow, one = enter(tree, now.file);
  if (key === shown && item && before === flow) { item = one; drawBar(); return; }
  if (key === shown && item) { item = one; data = null; }
  shown = key; item = one; step = -1; folded = isPage(now.file) ? { unseen: 1, risk: 1, docs: 1 } : {}; busy = '';
  if (!leaving) flow.said = '';
  leaving = false; flow.ended = '';
  data = null;
  const known = files.get(item.id);
  drawn = '';
  if (known) receive(known); else draw();
  void load();
}
/** Something changed on this device: the file on screen is read again. */
export function refresh() { if (item && !busy && flow.results[item.id] !== 'saving') void load(); }
