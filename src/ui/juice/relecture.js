/** Juice — review of a changed document: the whole text with its changed passages, one thin bar, then the end of the series.
 * The rules (passages, recomposition, sending, decision) are those of the classic page: /assets/ui/review-core.mjs.
 * A decision always speaks of the exact version on screen; the server stays the only judge. */
import { acceptKeepsDisk, buildExternalReviewBlocks, createReviewSaves, reviewDecision, reviewRiskSignals, settleReviewFlow, summarizeExternalReviewBlocks } from '/assets/ui/review-core.mjs';
import { $, act, api, ASSET, classic, cue, docUrl, emit, esc, follow, go, gone, href, hub, isLocal, keyOf, nameOf, NOTEBOOK, notLoaded, paint, partLost, place, plural, problemOf, projectAt, refreshHub, reviewUrl, settle, sheet, talking, TALKS, toast, tools, titled } from './socle.js';
import { hide, isDone, queue, series } from './revue.js';
import { MARKDOWN, LOADING, PARTS, aside, button, card, docChecks, gestures, isPage, lateChecks, line, link, noChange, openUnder, replace, risks, stepIn, verdictOf, words } from './passages.js';
import { about, dress, engine, prose, reach } from './texte.js';

const HERE = 'The file stays in the review queue.';
/** What the server refused with its own reason: the person reads it, the bar has no room for it. */
const NOTHING = /Nothing was changed/, unsaved = (title, why = '') => 'Not saved · ' + title + '. ' + (NOTHING.test(why) ? why : 'It stays in the review queue.');
let box = null, flow = null, item = null, data = null, shown = '', drawn = '', turn = 0, spot = null;
/** The page on screen, when the file is one (relecture-html.js). */
let sides = null, views = 0, deaf = null;
/** A picture, a PDF or an office file on screen (proposition-fichiers.js), and the files whose decision is on its way. */
let versions = null, tooling = false;
const flying = new Set();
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
/** The server took the last decision of the series: one sound, another one when nothing waits any more. */
const heard = () => { if (flow.items.every(i => decided(i.id) && flow.results[i.id] !== 'saving')) cue(queue().rows.length ? 'review-complete' : 'all-clear'); };
const left = () => flow.items.filter(i => !decided(i.id));
const count = () => Object.values(flow.results).filter(isDone).length;
const at = (tree, path) => flow?.items.find(i => i.projectId === tree && i.path === path);
const urlOf = i => reviewUrl(i.projectId, i.path);
const itemOf = r => ({ id: r.id, token: r.token, projectId: r.tree, projectTitle: r.projectName, path: r.path, title: r.title });
/** Several removals of one folder are confirmed on their own screen, not one after the other. */
const together = (r, rows) => r.removed && rows.filter(o => o.removed && o.tree === r.tree).length > 1;
/** What came in the queue of this project after its series was made: a new file, or a new version of a decided one. */
const since = () => (queue().groups.find(g => g.key === flow.project)?.rows || []).filter((r, n, rows) => { const i = at(r.tree, r.path); return i ? decided(i.id) && i.token && i.token !== r.token && !flow.passages[i.id] : !together(r, rows); });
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
  const from = group.rows.indexOf(row), rows = [...group.rows.slice(from), ...group.rows.slice(0, from)].filter(r => r === row || !together(r, group.rows));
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
      else { flow.stale = false; flow.choice[record.itemId] ||= 'accepted'; kept.delete(record.itemId); heard(); }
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
const asking = new Map();
/** The place of a file in the review list, asked for this file alone, at most one question at a time. */
function placeOf({ projectId: project, path }) {
  const key = project + '\n' + path;
  let asked = asking.get(key);
  if (!asked) {
    asked = api('/api/docqa?path=' + encodeURIComponent(path), { project }).then(answer => (answer.queue || []).find(entry => entry.path === path) || null);
    asking.set(key, asked);
    asked.catch(() => {}).finally(() => { if (asking.get(key) === asked) asking.delete(key); });
  }
  return asked;
}
/** Two answers about one file do not speak of the same version. */
const unsteady = () => new Error('This file is being written, or its letters are in an old encoding. Try again in a moment, or save it in UTF-8.');
/** A file that is not text: its two versions come together, with the revision that a decision names. */
async function readAsset(i) {
  let file = null;
  try { file = await api('/api/docqa/asset-file?path=' + encodeURIComponent(i.path), { project: i.projectId }); } catch (error) { if (error.status !== 404) return { error }; }
  const waits = Boolean(file?.pending);
  return {
    asset: true, file, before: '', after: '', record: waits ? {} : null, unsure: false, away: !file || file.afterBase64 === null, hash: file?.revision || 'none', kind: file?.kind || 'deleted', base: 'asset', compared: true, locked: false,
    changes: waits ? 1 : 0, plus: 0, minus: 0, checks: [], checking: false, signals: [], diff: null,
  };
}
/** `first`: gets the text and its changes as soon as they are here. The place in the queue comes later, and nothing is decided before it. */
async function read(i, first) {
  if (ASSET.test(i.path) || NOTEBOOK.test(i.path)) return readAsset(i);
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
  const blocks = buildExternalReviewBlocks(before, after), sum = summarizeExternalReviewBlocks(blocks);
  const made = {
    before, after, record: null, unsure: false, away, hash: base.currentHash || text.contentHash || '', kind: base.changeKind || 'unchanged', base: base.baselineHash || String(before.length), compared: base.available !== false,
    locked: Boolean(text.readOnly || text.startupContext?.readOnly), startup: text.startupContext, changes: blocks.filter(b => b.kind === 'change').length, plus: sum.additions, minus: sum.deletions,
    checks: base.documentChecks || [], checking: Boolean(base.documentChecksPending), signals: null, diff: null,
  };
  first?.({ ...made, waits: true });
  let record = null, unsure = false;
  try { record = await placeOf(i); } catch { unsure = true; }
  // The list was read last: a version that is younger than the text on screen is not the one it would decide.
  if (record?.currentHash && base.currentHash && record.currentHash !== base.currentHash) return { again: true };
  return { ...made, record, unsure };
}
async function load() {
  const i = item, mine = ++turn;
  if (!i || reviewUrl(i.projectId, i.path) !== urlOf(i)) return;
  // Once it is decided, only the queue says what to show: nothing is drawn before it.
  const first = part => { if (mine === turn && i === item && !busy && !decided(i.id) && flow.results[i.id] !== 'saving' && !flow.undone && (!data || data.error || data.waits && !same(data, part))) receive(part); };
  let next = await read(i, first);
  if (next.again) next = await read(i, first);
  if (mine !== turn || i !== item || busy) return;
  // The Hub does not answer for a moment: what is on screen stays.
  if (next.error && data && !data.error && !data.waits && !next.error.status) return;
  receive(next.again ? { error: unsteady() } : next);
  if (data.error || data.other) return;
  void checks(i, data);
  void ahead();
}
/** The next file is read while this one is on screen. */
async function ahead() {
  const next = flow.items.slice(flow.items.indexOf(item) + 1).find(i => !decided(i.id));
  // Pictures and PDFs are heavy: only this one and the next are kept.
  for (const [id, was] of files) if (was.asset && id !== item.id && id !== next?.id) files.delete(id);
  if (!next || files.has(next.id) || reviewUrl(next.projectId, next.path) !== urlOf(next)) return;
  const answer = await read(next);
  if (!answer.error && !answer.again && !answer.other) files.set(next.id, answer);
}
async function checks(i, mine) {
  if (!mine.checking) return;
  mine.checking = false;
  try { mine.checks = await lateChecks(() => api('/api/docqa/document-checks?path=' + encodeURIComponent(i.path), { project: i.projectId })); } catch { return; }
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
    } else if (!isDone(result) && result !== 'saving' && !next.record && !next.changes && !next.unsure && !next.waits && !flow.undone) {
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
  if (!redo && same(data, next)) { const waited = data.waits; if (!waited) { next.checks = data.checking ? next.checks : data.checks; next.checking = false; } next.signals = data.signals; next.diff = data.diff; data = next; if (waited && isPage(item.path) && staged()) draw(); else { if (waited) drawChecks(); drawBar(); } return; }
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
const ready = () => Boolean(item && data && !data.error && !data.other && !data.unsure && !data.waits && !hub.known && data.hash && !clash() && !busy && !tooling && !flying.has(item.id) && !decided(item.id) && flow.results[item.id] !== 'saving' && drawn === item.id + '\n' + data.hash && performance.now() - shownAt > 300 && (data.compared || !data.changes));
async function decide(verdict, block = '') {
  if (!ready() || verdict === 'reject' && !rejectKind()) return;
  if (data.asset) { if (verdict === 'reject' && data.kind === 'added') removeNew(item, data); else await decideFile(item, data, verdict); return; }
  const i = item, d = data, earlier = { ...partsOf() }, { all, decisions, blocks, pending, refused, merged } = verdictOf(d.before, d.after, earlier, verdict, block);
  const note = value => { if (Object.keys(value).length) flow.passages[i.id] = { hash: d.hash, base: d.base, decisions: value }; else delete flow.passages[i.id]; keep(); };
  if (block && pending) {
    note(decisions);
    flow.said = 'Change ' + verdict + 'ed.';
    replace(box, blocks.find(b => b.id === block), places);
    step = Math.min(step, pending - 1);
    drawBar();
    return;
  }
  const back = d.away && (refused || verdict === 'reject'), choice = back && !all.length || refused && refused === all.length ? 'rejected' : 'accepted', stays = d.away ? !back : merged === d.after; // an empty file has no change to refuse, and comes back all the same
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
/** The Hub writes the version that was on screen, or refuses; its answer closes the decision. */
async function settleFile(i, d, verdict) {
  // Another file can be on screen when the answer comes: only this correction is over.
  const mine = versions, mended = verdict === 'accept' && item === i && mine?.dirty ? { contentBase64: mine.content() } : {};
  const answer = await api('/api/docqa/asset-decision', { method: 'POST', project: i.projectId, body: { path: i.path, decision: verdict === 'accept' ? 'accepted' : 'rejected', expectedRevision: d.hash, ...mended } });
  if (mended.contentBase64) mine.undo();
  flow.results[i.id] = verdict === 'accept' ? 'accepted' : 'changes'; flow.choice[i.id] = verdict === 'accept' ? 'accepted' : 'rejected';
  flow.hashes[i.id] = (verdict === 'accept' ? d.away : d.kind === 'added') ? '' : 'decided';
  flow.alone = false; flow.changed = ''; flow.stale = false;
  flow.failures = flow.failures.filter(f => f.itemId !== i.id);
  if (answer.undoId) flow.receipts[i.id] = { asset: answer.undoId }; else delete flow.receipts[i.id];
  hide(i.id, i.token);
  files.delete(i.id);
  keep();
}
async function decideFile(i, d, verdict) {
  busy = i.id; flying.add(i.id); flow.changed = '';
  flow.failures = flow.failures.filter(f => f.itemId !== i.id);
  drawBar();
  try { await settleFile(i, d, verdict); }
  catch (error) {
    // One code for every refusal of these files: only a changed file has a newer version to look at.
    if (/revision/.test(error.code) && !/changed/i.test(error.message)) error.code = '';
    if (item === i) busy = '';
    flying.delete(i.id);
    files.delete(i.id);
    failed(i, error, { verdict });
    if (item === i && box) { drawBar(); if (error.status === 409) void load(); } else { toast(unsaved(i.title, error.message)); emit(); }
    return;
  }
  if (item === i) busy = '';
  flying.delete(i.id);
  heard();
  void follow();
  emit();
  moved(i, (verdict === 'accept' ? 'Accepted ' : 'Rejected ') + i.title + '.');
  if (item === i && box) void load();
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
      // The list of the Hub can have come behind the question.
      i = at(i.projectId, i.path) || i;
      if (d.asset) {
        try { await settleFile(i, d, 'reject'); } catch (error) { if (error.status === 409) { void load(); error.final = true; } throw error; }
        return () => { heard(); void follow(); moved(i, 'Rejected ' + i.title + '. The file is removed, a copy is kept.'); if (item === i && box) void load(); };
      }
      const diff = d.diff || (d.diff = await api('/api/file/diff?path=' + encodeURIComponent(i.path), { project: i.projectId }));
      if (!diff.revision || diff.currentHash && diff.currentHash !== d.hash) { d.diff = null; void load(); throw Object.assign(new Error('This file changed since you opened it. Close, look at the new version, then decide again.'), { final: true }); }
      try { await api('/api/file/revert', { method: 'POST', project: i.projectId, body: { path: i.path, expectedRevision: diff.revision } }); }
      catch (error) { d.diff = null; if (error.status === 409) { void load(); error.final = true; } throw error; }
      flow.results[i.id] = 'changes'; flow.choice[i.id] = 'rejected'; flow.hashes[i.id] = ''; flow.alone = false;
      flow.failures = flow.failures.filter(f => f.itemId !== i.id);
      hide(i.id, i.token);
      files.delete(i.id);
      keep();
      return () => { heard(); void follow(); moved(i, 'Rejected ' + i.title + '. The file is removed, a copy is kept.'); };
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
  const undone = () => { flow.cut = Object.values(partsOf()).includes('reject'); forget(i.id); delete flow.seen[i.id]; flow.undone = 4; keep(); files.delete(i.id); if (item !== i || !box) return; data = null; draw(); void load(); };
  if (receipt.asset) {
    void act('ask', {
      title: 'Undo this acceptance?', text: 'The acceptance of ' + i.path + ' in ' + i.projectTitle + ' is removed. The file is not restored: it goes back to review against the version accepted before.', ok: 'Undo acceptance', busy: 'Undoing…', yellow: true,
      async run() {
        try { await api('/api/docqa/asset-undo', { method: 'POST', project: i.projectId, body: { path: i.path, undoId: receipt.asset } }); }
        catch (error) { if (error.status === 409) throw Object.assign(new Error('This decision can no longer be undone. ' + error.message), { final: true }); throw error; }
        return () => { void follow(); undone(); toast('Acceptance undone · ' + i.path + ' is back in review'); };
      },
    });
    return;
  }
  void act('undo', { ...receipt, action: 'verified', path: i.path, projectId: i.projectId, projectTitle: i.projectTitle }, () => { tools.close(); undone(); });
}

// ---------- The bar ----------
const pending = () => data && !data.error && !data.other ? buildExternalReviewBlocks(data.before, data.after, partsOf()).filter(b => b.kind === 'change' && !b.decision) : [];
function status() {
  const id = item.id, bad = flow.failures.find(f => f.itemId === id) || flow.failures[0], who = bad && flow.items.find(i => i.id === bad.itemId);
  if (busy || flying.has(id) || flow.results[id] === 'saving') return { text: 'Saving…' };
  if (bad) return { bad: true, text: unsaved(who?.title || bad.path), why: bad.message, act: button('quiet-btn', 'retry', flow.stale ? 'Reload' : /newer version/.test(bad.message) ? 'Look again' : 'Retry', ' data-key="retry" data-id="' + esc(bad.itemId) + '"') };
  if (decided(id)) return { text: flow.choice[id] === 'elsewhere' ? flow.still === id ? 'Undone, but this version still counts as accepted.' : 'Nothing waits for review in this file.' : 'You ' + (flow.choice[id] === 'rejected' ? 'rejected' : 'accepted') + ' this file.' };
  if (clash()) return { text: 'This file has a merge conflict in Git. Resolve it, then decide.' };
  if (flow.changed === id) return { text: 'Changed since this review started. You decide on the version shown.' };
  return { text: flow.said || '' };
}
/** Why this very version waits: the queue says it, and before it the list of the Hub. For the words only, never for a decision. */
const why = () => (data.record || data.waits && (hub.value?.items || []).find(one => one.type === 'local' && one.projectId === item.projectId)?.reviews?.find(r => r.path === item.path && r.currentHash === data.hash))?.reviewReason || '';
function drawBar() {
  if (!box || !item) return;
  clearTimeout(shownTimer);
  if (data && !busy && performance.now() - shownAt <= 300) shownTimer = setTimeout(drawBar, 310 - (performance.now() - shownAt));
  const many = flow.items.length > 1, n = flow.items.indexOf(item), before = Math.max(0, flow.total - flow.items.length), total = before + flow.items.length, done = decided(item.id), able = ready(), kind = data && !data.error && !data.other ? rejectKind() : '', left = done ? [] : pending(), say = status(), off = able ? '' : ' disabled';
  const known = data && !data.error && !data.other, words = !known ? '' : done || data.waits && !data.changes && !data.away && !why() ? '' : !data.changes ? data.away ? 'This file is removed' : why() === 'unverified-current' ? 'Not accepted yet' : data.asset ? 'No change' : noChange(data.before, data.after) : data.kind === 'added' && !versions?.dirty ? 'New file' : data.away ? 'This file is removed' : versions?.dirty ? 'Your correction' : data.asset ? 'This file changed' : isPage(item.path) ? sides?.words || '' : left.length ? plural(left.length, 'change') + ' left' : 'All changes decided';
  const nav = many ? button('quiet-icon-btn', 'stop', '×', ' data-key="stop" aria-label="Stop this review" title="Stop this review. Your decisions are kept."') + button('quiet-icon-btn', 'prev', '‹', ' data-key="prev" aria-label="Previous file" title="Previous file (←)"' + (n ? '' : ' disabled')) : '';
  const where = many ? '<span class="review-pos">File ' + (before + n + 1) + ' of ' + total + '</span>' + button('quiet-icon-btn', 'next', '›', ' data-key="next" aria-label="Next file" title="Next file (→)"') : '';
  const html = known && isPage(item.path), some = html ? !done && sides?.total || 0 : left.length, nth = html ? sides?.at ?? -1 : step, steps = some && data.kind !== 'added' && !data.away;
  const low = done ? doneControls('btn-card-quiet', true) : known ? '<button type="button" class="btn-accept-main" data-act="accept" data-key="m-accept"' + off + '>' + accepts() + '</button>' + (versions?.dirty ? button('btn-card-quiet', 'uncorrect', 'Undo correction', ' data-key="m-uncorrect"') : '') + (kind ? '<button type="button" class="btn-card-quiet" data-act="reject" data-key="m-reject"' + off + '>Reject file</button>' : '') + '<button type="button" class="btn-card-quiet" data-act="later" data-key="m-later">Later</button>' : '';
  line(box, { nav, where, share: Math.round((before + n + 1) / total * 100), words, steps, some, nth, sides: low => sides?.buttons(low) || '', page: html, say, controls: controls(done, kind, off, known), low, two: done || !kind, able });
}
/** A correction on screen goes with the decision. */
const accepts = () => versions?.dirty ? 'Save and accept file' : 'Accept file';
const doneControls = (kind, low = false) => (flow.receipts[item.id] && flow.choice[item.id] === 'accepted' ? button(kind, 'undo', 'Undo', ' data-key="undo' + low + '" title="The file goes back to review"') : '') + (flow.items.length > 1 ? button(low ? 'btn-accept-main' : 'btn-accept-main', 'next', 'Next file', ' data-key="go' + low + '"') : link(kind, data?.away || flow.hashes[item.id] === '' ? href({ project: item.projectId }) : docUrl(item.projectId, item.path), data?.away || flow.hashes[item.id] === '' ? 'Back to ' + esc(item.projectTitle) : 'Open document'));
const controls = (done, kind, off, known) => done ? doneControls('quiet-btn') : !known ? '' : button('quiet-btn', 'later', 'Later <span class="kbd-line">L</span>', ' id="laterFileBtn" data-key="later" title="Decide later. ' + HERE + '"')
  + (versions?.dirty ? button('quiet-btn', 'uncorrect', 'Undo correction', ' data-key="uncorrect"') : '')
  + (kind ? button('quiet-btn', 'reject', 'Reject file <span class="kbd-line">R</span>', ' id="rejectFileBtn" data-key="reject" title="' + (kind === 'new' ? 'Removes this new file, after a confirmation.' : 'Brings the whole file back to its accepted ' + (data.asset ? 'version.' : 'text.')) + '"' + off) : '')
  + button('btn-accept-main', 'accept', accepts() + ' <span class="key-cap">A</span>', ' id="acceptFileBtn" data-key="accept" title="' + (versions?.dirty ? 'Writes your correction, then accepts it.' : data.asset ? 'Accepts this version of the file.' : data.changes ? 'Accepts every change that is not decided yet.' : 'This text is still right.') + '"' + off);

/** Where each change stands in the text on screen (passages.js draws it). */
let places = new Map();
function changed() {
  const verdicts = [['accept', 'Accept'], ...(rejectKind() === 'diff' ? [['reject', 'Reject']] : [])], made = words({ before: data.before, after: data.after, decisions: partsOf(), path: item.path }, () => ({ verdicts }));
  places = made.places;
  return made.html;
}
function drawChecks() {
  const part = $('[data-part="checks"]', box);
  if (!part) return;
  data.signals ||= data.away || decided(item.id) ? [] : reviewRiskSignals(data.before, data.after);
  const deps = (data.record?.dependencyChanges || []).map(d => d.documentId || d.path || '').filter(Boolean);
  paint(part, decided(item.id) ? '' : (sides?.said || '') + (data.record?.reviewReason === 'dependency-changed' || deps.length ? '<div class="dep-notice">A document it depends on changed' + (deps.length ? ' · <strong>' + esc(deps.map(d => nameOf(d)).join(', ')) + '</strong>' : '') + (data.changes ? '' : '<div class="dep-notice-sub">No change in the text.</div>') + '</div>' : '')
    + (isPage(item.path) ? '' : risks(data.signals, folded) + docChecks(data.checks, folded)));
}

// ---------- The page ----------
const shut = () => { views++; sides?.close(); versions?.close(); sides = versions = null; tooling = false; };
const frame = html => { shut(); paint($('[data-part="page"]', box), html); };
function draw() {
  if (!box || !item) return;
  const old = classic({ project: item.projectId, view: 'file', file: item.path }), other = data?.other;
  titled(item.title + ' — Review — ' + item.projectTitle + ' — Context Room');
  if (other) {
    data = { other: true }; drawn = '';
    frame(card('This file is reviewed in the classic page', 'This kind of file is not reviewed here yet. Nothing is decided on this screen.', link('btn-yellow', old, 'Open it there') + (flow.items.length > 1 ? button('btn-secondary', 'next', 'Next file ›') : ''), item.path));
    drawBar(); settle(true);
    return;
  }
  if (!data) { drawn = ''; frame(LOADING); drawBar(); settle(false); return; }
  if (data.error) { drawn = ''; frame(card('This file could not be read', esc(data.error.name === 'TypeError' ? 'Context Room does not answer.' : data.error.message), button('btn-yellow', 'again', 'Try again') + link('btn-secondary', old, 'Open the classic page'), item.path)); drawBar(); settle(true); return; }
  about(item.projectId, item.path);
  if (data.asset) { void drawFile(); return; }
  if (isPage(item.path)) { void drawPage(); return; }
  const now = item.id + '\n' + data.hash, first = drawn !== now, done = decided(item.id), removed = data.away && !Object.values(partsOf()).includes('reject') && !(done && flow.choice[item.id] === 'rejected'), whole = data.kind === 'added' && data.changes && !done;
  // The title is written once: the one of the text, when it starts with a title.
  const head = MARKDOWN.test(item.path) && engine.markdownOutline(data.after || data.before)[0], title = head?.level === 1 && head.text.length < 200 ? head.text : item.title;
  // What is said after the decision names the file as the text on screen does.
  if (title !== item.title && !item.title.includes(' · ')) { item.title = title; titled(title + ' — Review — ' + item.projectTitle + ' — Context Room'); }
  const page = $('[data-part="page"]', box);
  let body;
  if (whole || !data.changes && !data.away) body = prose(data.after).html || '<p class="doc-empty">This document is empty.</p>';
  else if (removed && done) body = '<p class="doc-empty">This file is removed. Its removal is accepted.</p>';
  else if (data.away) body = prose(data.before).html;
  else body = changed();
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
  const i = item, d = data, key = [i.projectId, i.path, d.hash, d.base, d.before.length, d.changes, staged()].join('\n'), page = $('[data-part="page"]', box);
  if (d.away && decided(i.id)) { frame('<p class="doc-empty">' + (flow.choice[i.id] === 'rejected' ? 'This page is back in the folder. Its removal is rejected.' : 'This file is removed. Its removal is accepted.') + '</p>'); drawBar(); settle(true); return; }
  if (sides?.key === key) { drawChecks(); drawBar(); settle(true); return; }
  frame('<!--' + drawn.length + shownAt + '-->');
  drawn = '';
  page.innerHTML = '<div class="page-review"><div data-part="checks"></div><div class="page-host"></div></div>';
  const mine = views;
  drawChecks(); drawBar();
  let made;
  try { [made] = await Promise.all([import('./relecture-html.js'), sheet('relecture-html')]); } catch { partLost(); }
  if (!box || mine !== views) return;
  if (!made) { frame(card('This page could not be shown', 'Context Room does not answer.', button('btn-yellow', 'again', 'Try again'), i.path)); settle(true); return; }
  sides = made.openReview($('.page-host', page), { id: i.projectId, file: i.path, d, staged: d.changes && staged(), key,
    shown() { if (mine !== views) return; shownAt = performance.now(); drawn = item.id + '\n' + d.hash; drawChecks(); drawBar(); settle(true); }, changed() { if (mine === views) { drawChecks(); drawBar(); } } });
  drawChecks(); drawBar();
}

/** A picture, a PDF or a file without a preview: its accepted version and the one that waits, side by side. It can be decided once both are on screen. */
async function drawFile() {
  const i = item, d = data, done = decided(i.id), note = NOTEBOOK.test(i.path), page = $('[data-part="page"]', box), key = 'review\n' + i.projectId + '\n' + i.path + '\n' + d.hash + (done ? ':done' : '');
  // The two pictures are the same: what waits is said in words.
  const f = d.file || {}, rights = mode => (mode & 0o777).toString(8), only = d.changes && !done && f.beforeBase64 && f.beforeBase64 === f.afterBase64 && f.beforeMode !== f.afterMode ? '<p class="diff-note">Only the permissions of this file changed: ' + rights(f.beforeMode) + ' → ' + rights(f.afterMode) + '.</p>' : '';
  if (d.away && (done || !d.changes)) { drawn = ''; frame('<p class="doc-empty">' + (done && flow.choice[i.id] === 'accepted' ? 'This file is removed. Its removal is accepted.' : 'This file is not in the project any more.') + '</p>'); drawBar(); settle(true); return; }
  if (versions?.key === key) { drawBar(); settle(true); return; }
  frame('<!--' + drawn.length + shownAt + '-->');
  drawn = '';
  page.innerHTML = '<article class="md-doc is-wide"><h1 class="md-h1">' + esc(i.title) + '</h1><div class="md-meta-line"><span class="md-path">' + (note ? 'Notebook · ' + esc(i.projectTitle) : esc(i.path).replaceAll('/', '/<wbr>')) + '</span>' + (note && !d.away ? '<span class="md-dot">·</span><span style="color:var(--ink-primary);font-weight:500">A copy of the sheet</span>' : d.kind === 'added' && d.changes ? '<span class="md-dot">·</span><span class="md-new">This file is new</span>' : '')
    + button('quiet-icon-btn md-mobile-more', 'more', '⋯', ' aria-label="More options" aria-haspopup="menu" aria-expanded="false"') + '</div>' + only + '<div data-part="asset"></div></article>';
  drawBar();
  const mine = views, made = await import('./proposition-fichiers.js').catch(partLost);
  if (!box || mine !== views) return;
  if (!made) { frame(card('This file could not be shown', 'Context Room does not answer.', button('btn-yellow', 'again', 'Try again'), i.path)); settle(true); return; }
  versions = made.open($('[data-part="asset"]', page), { project: i.projectId, file: { ...d.file, path: i.path }, key, names: ['Accepted', d.changes && !done ? 'Proposed' : 'In the project'], editable: Boolean(d.changes && !done && !d.away), single: !d.changes || note && d.kind === 'added', say: text => toast(text), busy(on) { tooling = on; drawBar(); }, changed() { drawBar(); },
    title(name) { if (mine === views) $('.md-h1', page).textContent = item.title = name; } });
  versions.key = key;
  settle(true);
  await versions.ready;
  if (mine !== views) return;
  shownAt = performance.now(); drawn = item.id + '\n' + d.hash;
  drawBar();
}

// ---------- The end of the series ----------
function drawEnd() {
  item = null; data = null; shown = 'end'; drawn = '';
  for (const part of ['bar', 'strip', 'low']) paint($('[data-part="' + part + '"]', box), '');
  if (!flow || flow.alone) { go(href({ project: place().project }), { replace: true }); return; }
  const results = i => flow.results[i.id], stopped = flow.ended === 'stopped', still = left().filter(i => results(i) !== 'saving'), all = flow.items, how = choice => all.filter(i => (decided(i.id) || results(i) === 'saving') && flow.choice[i.id] === choice).length;
  const later = still.filter(i => results(i) === 'later').length, failures = still.filter(i => results(i) === 'failed').length, none = still.length - later - failures;
  const names = { later: 'Later', failed: 'Not saved', saving: 'Saving…' }, nameOf = i => names[results(i)] || (decided(i.id) ? { accepted: 'Accepted', rejected: 'Rejected', elsewhere: 'Already decided' }[flow.choice[i.id]] || 'Accepted' : flow.seen[i.id] ? 'Not decided' : 'Not reached');
  const open = still.length, more = since(), first = still[0], n = count(), total = Math.max(flow.total, n + open + more.length), home = flow.title || all[0]?.projectTitle || 'the project';
  titled('Review — ' + home + ' — Context Room');
  const sep = '<span class="breadcrumb-sep" aria-hidden="true">›</span>';
  const parts = [how('accepted') && how('accepted') + ' accepted', how('rejected') && how('rejected') + ' rejected', how('elsewhere') && how('elsewhere') + ' already decided', failures && failures + ' not saved', later && later + ' for later', none && none + (stopped ? ' not reached' : ' not decided')].filter(Boolean);
  frame('<div class="app-line"><nav class="breadcrumb" aria-label="Breadcrumb">' + link('breadcrumb-link', href(), 'Home') + sep + link('breadcrumb-link', href({ project: flow.tree }), esc(home)) + sep + '<span class="review-pos">Review</span></nav></div><div class="finished-wrap"><h1 class="finished-h1">' + (stopped ? 'Review stopped' : open ? plural(open, 'file') + ' left' : 'Review finished') + '</h1><p class="finished-sub">' + parts.join(' · ') + (open ? '<br>' + (open === 1 ? 'It stays' : 'They stay') + ' in Awaiting review until you decide.' : '') + (more.length ? '<br>' + plural(more.length, 'new change') + (more.length === 1 ? ' is' : ' are') + ' awaiting review.' : '') + '</p><div class="finished-list">'
    + all.map(i => { const bad = flow.failures.find(f => f.itemId === i.id), result = nameOf(i); return '<div class="finished-row"><span class="finished-title">' + link('', urlOf(i), esc(i.title)) + (bad ? '<span class="finished-why">' + esc(bad.message) + '</span>' : '') + '</span>' + (bad ? button('quiet-btn', 'retry', flow.stale ? 'Reload' : /newer version/.test(bad.message) ? 'Look again' : 'Retry', ' data-id="' + esc(i.id) + '" data-key="retry-' + esc(i.id) + '"') : '') + '<span class="finished-result' + ({ Accepted: ' is-accepted', Rejected: ' is-rejected', 'Not saved': ' is-rejected' }[result] || '') + '">' + result + '</span></div>'; }).join('')
    + '</div><div class="finished-actions">' + (open || more.length ? link('btn-yellow-pill', open ? urlOf(first) : more[0].url, open ? 'Continue · ' + Math.min(n + 1, total) + ' of ' + total : 'Enter review', ' id="continueReviewBtn" data-act="continue" data-key="continue"') + link('quiet-btn', href({ project: flow.tree }), 'Back to ' + esc(home)) : link('btn-yellow-pill', href({ project: flow.tree }), 'Back to ' + esc(home), ' data-key="home"')) + '</div></div>');
  settle(true);
}

// ---------- The ⋯ menu ----------
function menu(target) {
  const node = $('#moreMenu', box), entry = (act, text) => button('menu-item', act, '<span>' + text + '</span>', ' role="menuitem"'), line = '<div class="menu-divider"></div>', known = data && !data.error && !data.other;
  node.innerHTML = (subject() ? entry('discuss', 'Discuss') + line : '') + entry('why', 'Why review this file') + entry('context', 'Context') + (known && !data.away ? (sides && data.changes ? entry('source', data.kind === 'added' ? 'Page source' : 'Changed lines') + entry('hides', 'What the page does not show') : '') + (data.asset ? '' : entry('changes', 'Changes since last commit')) : '') + (known && !data.away && !data.locked ? line + entry('delete', 'Delete…') : '');
  openUnder(target, node);
}
/** What the menu opens is in its own file. */
const extra = (name, more) => aside(box, async () => {
  const i = item, d = data;
  try { await (await import('./relecture-menu.js'))[name](i, d, () => dropped(i), more); } catch { notLoaded(); }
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
  step = stepIn(box, step, dir);
  drawBar();
}
const around = dir => {
  const i = flow.items[flow.items.indexOf(item) + dir];
  if (i) open(i); else if (dir > 0 && flow.items.length > 1) end('finished');
};
const ACTS = {
  uncorrect: () => { versions?.undo(); drawBar(); },
  discuss: () => talking().then(talk => talk.talkAbout(), notLoaded),
  accept: () => decide('accept'), reject: () => decide('reject'), later, passage: b => decide(b.dataset.verdict, b.dataset.block), undo,
  stop: () => end('stopped'), prev: () => around(-1), next: () => around(1), nextpassage: () => stepTo(1), retry: b => retry(b.dataset.id), again: () => { if (!hub.value) { void refreshHub(); return; } data = null; draw(); void load(); },
  fold: b => { folded[b.dataset.fold] = !folded[b.dataset.fold]; drawChecks(); }, more: b => menu(b), continue: () => { flow.paused = true; keep(); },
  why: () => extra('why'), context: () => extra('context'), hides: () => extra('hides', sides?.notice()), changes: () => extra('changes'), delete: () => extra('erase'),
  side: b => { sides?.show(b.dataset.side); drawBar(); }, source: () => aside(box, () => sides?.source()),
};

/** What the conversation is about: the file as it is on the disk now. */
export function subject() {
  if (!item) return hub.value || shown === 'end' ? null : undefined;
  if (!data) return undefined;
  if (data.error || data.other || data.away || data.locked || !TALKS.test(item.path)) return null;
  const done = decided(item.id);
  // A rejected file is back to its version from before: it is read again before anyone speaks of it.
  if (done && flow.choice[item.id] === 'rejected' && data.changes) return null;
  return { project: item.projectId, file: item.path, title: item.title, kind: 'review', text: data.after, hash: data.hash, prose: isPage(item.path) ? '' : '#reviewProse', waiting: !done && data.changes > 0, review: '' };
}

export function mount(target) {
  box = target;
  box.innerHTML = PARTS;
  shown = ''; item = null; data = null;
  flow ||= series.read();
  deaf = gestures(box, { acts: ACTS, step: stepTo, flip() { if (!sides) return false; sides.show(sides.side === 'before' ? 'after' : 'before'); drawBar(); return true; } });
}
export function unmount() {
  deaf();
  clearTimeout(shownTimer);
  turn++;
  if (flow) { flow.paused = true; flow.said = ''; keep(); }
  shut();
  // The next visit opens at once, on a text that is read again before anything is decided. A decided file and the heavy ones are not kept.
  for (const [id, was] of [...files].reverse()) if (was.asset || flow && (decided(id) || flow.results[id] === 'saving') || was.after.length > 500_000) files.delete(id); else was.waits = true;
  for (const id of [...files.keys()].slice(0, -8)) files.delete(id);
  box = null; item = null; data = null;
}
export function update() {
  const now = place();
  if (!box || !now.review) return;
  if (now.review === 'end') { drawEnd(); return; }
  if (!now.file) return;
  spot = projectAt(now.project);
  if (!hub.value && !at(now.project, now.file)) { paint($('[data-part="page"]', box), hub.error ? card('Context Room could not be read', esc(hub.error.message), button('btn-yellow', 'again', 'Try again')) : LOADING); settle(false); return; }
  const problem = spot ? problemOf(spot.project, spot.tree) || (isLocal(spot.project, spot.tree) ? '' : 'No local copy') : hub.value ? 'This project is not in Context Room any more' : '';
  const tree = spot?.tree.id || now.project;
  if (problem) { item = null; frame(card(esc(problem), 'Nothing can be reviewed here now.', link('btn-secondary', href(), 'Home'), now.file)); settle(true); return; }
  const key = tree + '\n' + now.file, here = key === shown && item, before = flow;
  // A decision is on its way: the series waits for it.
  if (here && busy) { drawBar(); return; }
  const taken = here && before?.alone && !decided(here.id), one = enter(tree, now.file);
  if (here && before === flow) { item = one; drawBar(); return; }
  if (taken && data && !data.error && !data.other) {
    // The list of the Hub came after the file: it takes its place in the series, and its page is not drawn again.
    if (NOTEBOOK.test(now.file)) one.title = here.title;
    if (drawn) drawn = one.id + '\n' + data.hash;
    files.set(one.id, data); flow.seen[one.id] = data.hash;
    const name = $('.md-h1', box);
    if (name?.textContent === here.title) name.textContent = one.title;
    item = one; drawBar(); void load();
    return;
  }
  if (key === shown && item) { item = one; data = null; }
  shown = key; item = one; step = -1; folded = {}; busy = '';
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
