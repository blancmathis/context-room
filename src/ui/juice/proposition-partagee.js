/** Juice — where a proposal comes from: a team, through its Git repository. Same contract as proposition-locale.js, and what only a team has:
 * a decision that is taken back, several files at once, and what goes on main or is rejected.
 * One exact version is reviewed: its head. The server opens a room for it and stays the only judge; nothing here decides alone.
 * `open`: one branch. `openAll`: the proposal of a project, where each branch is a subject beside those of this device. Then the gestures of proposition.js that only a team has. */
import { contextHubStatusLabel, contextRoomProposalBlockedState, contextRoomProposalOpenFailure, terminalAcceptanceResponseIsVerified, terminalRejectionResponseIsVerified } from '/assets/ui/shared-proposal.mjs';
import { bytesOf, extensionOf, isOpaque, pictureType, textOf } from '/assets/ui/proposal-media.mjs';
import { $, act, answered, api, awayUntil, closeMenu, emit, esc, go, href, hub, isLocal, isTeam, nameOf, plural, projectAt, refreshHub, toast, tokenOf, waitsAt } from './socle.js';
import { hide } from './revue.js';
import { button, card } from './passages.js';
import { ofTeam, open as localSource } from './proposition-locale.js';
import * as page from './proposition.js';

/** The list of the Hub is what this device last knew: only this asks the repository of the team again. It decides nothing. */
let queue = Promise.resolve(), waiting = null;
/** Resolves to the problem, if any. An answer that was already on its way is not taken for a newer one. */
const sync = () => waiting ||= queue.then(() => { waiting = null; return queue = api('/api/context-hub/refresh', { method: 'POST', body: {} }).then(() => null, error => error).then(async error => { await refreshHub(); return error || hub.error; }); });

const base64 = text => { let out = ''; for (const byte of new TextEncoder().encode(text)) out += String.fromCharCode(byte); return btoa(out); };
const NO_DECISION = 'No review decision is available in this state.', TITLES = { conflict: 'Conflict', recovery_required: 'Recovery required', not_found: 'Unavailable', error: 'Could not open' };
const STALE = { phase: 'stale', text: ['This proposal has a newer version. You cannot decide on the old one.'] };
/** What is said of a proposal that cannot be decided: one title, its sentences. */
function told({ phase, message, details }) {
  if (phase === 'stale') return STALE;
  const status = details?.reviewStatus;
  if (status === 'external_merge_recovery_required') return { phase, title: 'Already on main', text: ['Main already has every change of this proposal. Nothing is left to decide.'] };
  return { phase, title: phase === 'terminal' ? status === 'accepted' ? contextHubStatusLabel(status) : 'Closed' : TITLES[phase] || TITLES.error, text: [message, NO_DECISION] };
}

/** `project`: the folder where it is read; `proposal`: its branch; `head`: the version the address asks for; `room`: the review of that version, when this tab still knows it. */
export function open(project, proposal, { repositoryId = '', head = '', room = null } = {}) {
  /** `room`: the review the server opened for this version. `last`: what it said of the files. */
  let opening = null, last = null;
  /** The versions a part of which went on main from here: the list of the Hub may still name them. `stale`: a newer version that is not what is left of this one. */
  const past = new Set();
  let stale = '';
  /** The reading of the files that is on its way, and how many decisions were sent: an answer older than a decision is not kept. */
  let reading = null, sent = 0;
  /** `gone`: why it left the list of the team. */
  let seen = false, gone = null;
  const item = () => {
    const one = (hub.value?.items || []).find(each => each.type === 'shared' && each.branch === proposal && (repositoryId ? each.repositoryId === repositoryId : each.projectId === project)) || null;
    seen ||= Boolean(one);
    return one;
  };
  const title = () => room?.review.title || item()?.title || 'Proposal';
  /** A part of this version is on main: the proposal goes on with the files that wait, in its new version. */
  const advance = next => { past.add(head); head = next; room = null; last = null; reading = null; stale = ''; sent++; void sync(); };
  const renewed = () => { const now = item()?.head; return Boolean(head && now && now !== head && !past.has(now) && now !== stale) && now; };
  /** What is left after a send starts from main as it is: the list does not know it yet. */
  const main = () => past.has(item()?.head) ? 0 : Number(item()?.mainAdvancedBy || 0);
  const ask = () => api('/api/context-hub/review', { method: 'POST', project, body: { proposal, repositoryId: repositoryId || item()?.repositoryId, expectedHead: head } });
  const reason = error => told(contextRoomProposalOpenFailure(Object.assign(new Error(error.message), { code: error.code, status: error.status, details: error.details?.details || error.details })));
  /** It is not in the list any more: the server says if main has it all. */
  function lost() {
    if (!gone) {
      gone = told({ phase: 'not_found', message: 'This exact proposal is not in the list of the team any more.' });
      if (head) void ask().catch(error => { if (error.details && reason(error).title === 'Already on main') { gone = reason(error); emit(); } });
    }
    return gone;
  }
  async function enter() {
    if (room) return room;
    return opening ||= (async () => {
      if (!hub.value) await refreshHub();
      if (!item() || head && item().head !== head && !past.has(item().head)) await sync();
      const one = item(), advanced = main();
      head ||= one?.head || '';
      try {
        const made = await ask();
        if (made.review?.proposalHead !== head) throw Object.assign(new Error('The server opened another version.'), { code: 'shared_context_review_stale' });
        return room = { url: made.url.replace(/\/?$/, '/'), project: made.projectId, review: made.review, main: advanced };
      } catch (error) {
        if (error.name !== 'TypeError') error.state = reason(error);
        throw error;
      }
    })().finally(() => { opening = null; });
  }
  const call = async (route, body) => {
    const { url, project: own } = await enter(), path = '/api/shared-context/' + route, news = own + ' ' + path;
    if (!body) return api(url + path.slice(1), { room: own });
    // The answer brings the list: only when it fails is the news of this decision a reason to read it.
    if (/^(?:review-files|unreview-file)$/.test(route)) answered.push(news);
    try { return await api(url + path.slice(1), { method: 'POST', room: own, body: { expectedProposalHead: head, ...body } }); }
    catch (error) { const at = answered.indexOf(news); if (at >= 0) answered.splice(at, 1); throw error; }
  };
  const read = (route, query) => call(route + (query ? '?' + new URLSearchParams(query) : ''));
  /** The review where each file was read with these two texts. A decision is only about the texts that were on screen. */
  const readIn = new Map(), sign = got => [got.before?.hash, got.before?.mode, got.after?.hash, got.after?.mode].join(':');
  async function readFile(path) { const at = await enter(), got = await read('review-file', { path }); readIn.set(path + '\n' + sign(got), at); return got; }
  async function stillThere(path, token) { if (token && readIn.get(path + '\n' + token) !== await enter() && token !== sign(await read('review-file', { path }))) throw new Error('This file changed meanwhile. Look at it again.'); }
  const shape = () => ({ title: title(), why: room?.review.description || '', at: item()?.updatedAt || room?.review.createdAt || '', revision: head, remains: last.acceptedChangesRemain, files: last.files, closed: last.closed || [] });
  const list = () => { const mine = reading ||= readList().finally(() => { if (reading === mine) reading = null; }); return mine; };
  async function readList() {
    const newer = room && renewed();
    if (newer) {
      // Another window may have put a part on main: the review of this version says it.
      const { accepted } = await read('review-files').catch(error => { if (error.name === 'TypeError') throw error; return {}; });
      if (accepted?.partial?.head) advance(accepted.partial.head); else stale = newer;
    }
    const before = sent;
    // Main moved: the server says again what has to be reviewed.
    if (room && room.main !== main()) room = null;
    const had = Boolean(room);
    try { last = await read('review-files'); }
    catch (error) {
      if (!had || error.name === 'TypeError') throw error;
      room = null;
      last = await read('review-files');
    }
    return before === sent ? shape() : readList();
  }
  /** The decision is taken. A list that does not come back does not undo it. */
  async function after(paths, decision, answer) {
    sent++; reading = null;
    if (answer?.reviewFiles) { last = { partialSend: last?.partialSend, ...answer.reviewFiles }; return shape(); }
    try { return await list(); } catch { last = { ...last, files: last.files.map(f => paths.includes(f.path) ? { ...f, decision } : f) }; return shape(); }
  }
  const batch = async (decision, paths, more) => after(paths, decision, await call('review-files', { decision: decision === 'accepted' ? 'accept' : 'reject', files: paths, ...more }));
  const shown = path => room?.review.projectPath && path.startsWith(room.review.projectPath + '/') ? path.slice(room.review.projectPath.length + 1) : path.replace(/^projects\/[^/]+\//, '');
  return {
    shared: true, project, branch: proposal, item, advance,
    /** The server gave its files at least once. `knew`: a version this page was at before. */
    opened: () => Boolean(room), knew: one => past.has(one), room: () => room,
    /** How many files one decision takes, unless they are decided together. */
    limit: 200,
    list, batch, shown, sync,
    file: readFile,
    /** The server does not say which blocks only moved in the proposal of a team. */
    moves: async () => ({ files: [] }),
    checks: path => read('review-file', { path }),
    resource: (path, side) => read('review-file-resource', { path, side }),
    /** `corrected`: { content } or { contentBase64 }, the version of the person. `token`: the texts on screen. */
    decide: async (path, decision, _revision, { content, contentBase64 } = {}, _change, token) => await stillThere(path, token) || batch(decision, [path], content !== undefined ? { correction: base64(content) } : contentBase64 ? { correction: contentBase64 } : {}),
    /** `restore`: something else changed the file in the review room. The proposed version is put back in its place. */
    unreview: async (path, restore = false) => after([path], '', await call('unreview-file', { path, ...(restore ? { restore } : {}) })),
    row() { const one = item(); return one && { id: one.id, token: tokenOf(one) }; },
    head: () => head,
    title,
    /** The version to open now. */
    newest: () => item()?.head || head,
    /** Why nothing can be decided, or null. */
    state() {
      const one = item();
      if (!one) return seen && hub.value ? lost() : null;
      gone = null;
      if (past.has(one.head)) return null;
      if (head && one.head !== head) return room && stale !== one.head ? null : STALE;
      const blocked = contextRoomProposalBlockedState(one);
      return blocked && told(blocked);
    },
    /** Main moved since the room was opened, or there is another version: the files are read again. */
    behind: () => Boolean(room && item() && (room.main !== main() || renewed())),
    /** What to know above every file, and about this one. */
    notes(file) {
      const kept = (page.own?.closed || []).filter(f => f.kept && page.own.lost[f.path] && page.teamIn(page.source, f.change) === this);
      const one = item(), n = main(), status = hub.value?.sharedRepositories?.find(r => r.id === one?.repositoryId)?.status;
      return [
        status && status.online === false ? status.revision ? 'Shared is offline. Review and navigation use cached accepted main @' + String(status.revision).slice(0, 7) + '.' : 'Shared is offline and no accepted main snapshot is cached on this device.' : '',
        n ? 'Main advanced by ' + plural(n, 'commit') + '.' : '',
        kept.length ? 'Your corrected text of ' + (kept.length === 1 ? nameOf(kept[0].path) : kept.length + ' files') + ' is not on main. Open ' + (kept.length === 1 ? 'that file' : 'these files') + ' to see it.' : '',
        file?.again && !file.decision ? file.again === 'other' ? 'Your decision could not be kept. Look at this file again.' : (file.again === 'main' ? 'Main' : 'The agent') + ' changed this file since your decision.' : '',
      ].filter(Boolean);
    },
    /** A proposal that creates a project is decided as a whole. */
    together: () => Boolean((room ? room.review : item())?.createsProject && (last ? last.files.length : item()?.fileCount) > 1),
    /** Can the files that are decided go on main while the others wait? An old server does not say it: it cannot. */
    partial: () => last?.partialSend || { available: false },
    details() {
      const one = item(), review = room?.review;
      return [['Branch', proposal], ['Version', head], ['Made from', review?.baseRevision || one?.baseRevision], ['Into', review?.defaultBranch], ['Repository', one?.repositoryName], ['Author', one?.author?.name]].filter(([, value]) => value);
    },
    /** A one-time permission for this exact version. It is asked for by a gesture and used by the next one. */
    async challenge(action, paths) {
      const made = await call(action + '-challenge', paths ? { paths } : {}), { review } = await enter();
      if (!made.challengeId || made.action !== action || made.proposalHead !== head || made.authorityId !== review.authorityId) throw new Error('The confirmation does not match this version. Refresh the status, then try again.');
      return made.challengeId;
    },
    /** The end of the proposal, or of its decided files (`paths`); null when the server did not prove it. */
    async finish(action, challengeId, paths) {
      const { review } = await enter(), answer = await call(action, { challengeId, ...(paths ? { paths } : {}) });
      if (action === 'accept') {
        if (answer.accepted === false) throw Object.assign(new Error((answer.reason || 'The proposal was not accepted') + '.'), { refused: true });
        return terminalAcceptanceResponseIsVerified(answer, review) && (!paths || answer.partial?.head) ? { action, commit: answer.commit, partial: answer.partial } : null;
      }
      return terminalRejectionResponseIsVerified(answer, { ...review, rejectionPrefix: item()?.rejectionPrefix }) ? { action, branch: answer.rejectionBranch } : null;
    },
    /** An answer was lost: what the server wrote down says if it was done. Nothing is sent again. */
    async outcome() {
      // A page that was opened again has no room yet: the server gives it back, or says why it cannot.
      const { accepted, rejected } = await read('review-files').catch(error => { if (error.name === 'TypeError') throw error; return {}; });
      if (accepted?.commit) return { action: 'accept', commit: accepted.commit, partial: accepted.partial };
      if (rejected) return { action: 'reject', branch: rejected.rejectionBranch || '' };
      const problem = await sync(), one = item();
      if (problem) throw problem;
      if (!one) throw new Error('This exact proposal is not in the list of the team any more.');
      // What this device last knew of main proves nothing.
      if (hub.value.sharedRepositories?.find(r => r.id === one.repositoryId)?.status?.online === false) throw new Error('Shared is offline.');
      const done = one.head === head && { merged: 'accept', rejected: 'reject' }[one.reviewStatus];
      // Accepted is written down, but nothing says that main has it.
      if (one.reviewStatus === 'accepted' && one.head === head) throw new Error('Main is not confirmed.');
      return done ? { action: done } : null;
    },
  };
}

/** A branch is named like that among the subjects of a project; the files of a subject carry its name, for two branches can hold the same path. */
export const subjectId = (one, items) => '@' + one.branch + (items.some(o => o !== one && isTeam(o) && o.branch === one.branch) ? '~' + one.repositoryId : '');
export const real = path => path.replace(/^@[^:]+:\//, '');
/** The proposal of a project: what the agents of this device ask for, and each branch of its team. The Hub gives the files of a branch;
 * its room opens when one of its files is read or decided, or when its review was begun before. A branch that fails does not stop the others.
 * `repositoryId`: what a team shares outside the folders of this device. `first`: the address names a branch, the list of the Hub is needed. */
export function openAll(project, { repositoryId = '', first = false } = {}) {
  const local = localSource(project), teams = new Map(), lists = new Map(), trouble = new Map(), lapsed = new Map(), wanted = new Set(), left = new Set();
  let mine = null, sign = '', begun = false;
  const folder = () => { if (repositoryId || project.startsWith('shared:')) return false; const at = projectAt(project); return !at || isLocal(at.project, at.tree); };
  const branches = () => (waitsAt(project, repositoryId)?.parts || []).filter(isTeam);
  const signature = items => items.map(one => one.id + '@' + one.head).join('\n');
  const forget = id => { for (const map of [teams, lists, trouble, lapsed, wanted]) map.delete(id); };
  function look() {
    const items = branches(), ids = items.map(one => subjectId(one, items));
    sign = signature(items);
    items.forEach((one, i) => {
      const id = ids[i], held = teams.get(id);
      if (left.has(id + '@' + one.head)) return;
      if (!held || !held.opened() && !trouble.has(id) && held.head() !== one.head && !held.knew(one.head)) { forget(id); teams.set(id, open(project, one.branch, { repositoryId: one.repositoryId, head: one.head })); }
      if (one.reviewStatus === 'in_review' && !trouble.has(id)) wanted.add(id);
    });
    // One that was read stays, and says what became of it; one that is snoozed leaves.
    for (const [id, team] of [...teams]) if (!ids.includes(id) && (!lists.has(id) || team.item() && awayUntil(team.item()))) forget(id);
  }
  // One that did not answer is asked again with the next list of the Hub, not before.
  const quiet = id => trouble.has(id) || lapsed.get(id) === hub.value;
  function whole() {
    const subjects = { ...mine?.subjects }, all = [], closed = [...(mine?.closed || [])], holders = new Map();
    for (const [id, team] of teams) {
      const got = lists.get(id), item = team.item(), onMain = item?.alreadyOnMain || [];
      subjects[id] = { title: team.title(), why: got?.why || item?.description || '', at: item?.updatedAt || got?.at || '', revision: team.head(), remains: got?.remains, cold: !got };
      for (const f of got?.closed || onMain.map(path => ({ path, reason: 'already-in-project' }))) closed.push({ ...f, path: id + ':/' + f.path, change: id });
      for (const f of got?.files || (item?.files || []).filter(path => !onMain.includes(path)).map(path => ({ path }))) {
        const key = item?.repositoryId + '\n' + f.path;
        holders.set(key, [...(holders.get(key) || []), id]);
        all.push({ ...f, path: id + ':/' + f.path, change: id, key });
      }
    }
    return { ...mine, closed, subjects, files: [...(mine?.files || []), ...all.map(({ key, ...f }) => ({ ...f, also: holders.get(key).filter(id => id !== f.change).map(id => subjects[id].title) }))] };
  }
  /** A gesture on one subject: its answer takes its place in the whole. */
  const on = async (change, team, here) => {
    if (!teams.has(change)) { mine = await here(); return whole(); }
    wanted.add(change);
    lists.set(change, await team(teams.get(change)));
    return whole();
  };
  /** Why a branch could not open is kept: it is not asked again before the person refreshes it. */
  const opening = async (id, work) => { try { return await work(teams.get(id)); } catch (error) { if (error.state) trouble.set(id, error); throw error; } };
  return {
    project, team: change => teams.get(change) || null,
    async list() {
      try { if (folder()) mine = await local.list(); }
      catch (error) { if (hub.value) throw error; await refreshHub(); if (!hub.value || folder()) throw error; }
      if (!hub.value && (first || !mine || !mine.files.length)) await refreshHub();
      if (!hub.value && !mine) throw hub.error || new Error('Context Room does not answer.');
      look();
      // What is known shows at once; the reviews begun before are read right after.
      if (begun || !mine?.files.length) await Promise.all([...teams.keys()].filter(id => !trouble.has(id) && (wanted.has(id) || teams.get(id).opened())).map(async id => {
        try { const team = teams.get(id), got = await opening(id, one => one.list()); if (teams.get(id) === team) { lists.set(id, got); lapsed.delete(id); } } catch { lapsed.set(id, hub.value); }
      }));
      begun = true;
      return whole();
    },
    async file(path, change) {
      if (!ofTeam(change)) return local.file(path, change);
      // The page may ask for a file it remembers before the list of the Hub is here.
      if (!teams.has(change)) { if (!hub.value) await refreshHub(); look(); }
      if (!teams.has(change)) throw hub.value ? new Error('This proposal is not in the list of the team any more.') : hub.error || new Error('Context Room does not answer.');
      wanted.add(change);
      const got = await opening(change, team => team.file(real(path)));
      return { ...got, change, revision: teams.get(change)?.head() };
    },
    moves: files => { const own = files.filter(f => mine?.subjects[f.change]); return own.length ? local.moves(own) : { files: [] }; },
    checks: (path, change) => teams.has(change) ? teams.get(change).checks(real(path)) : local.checks(path, change),
    resource: (path, side, revision, change) => teams.has(change) ? teams.get(change).resource(real(path), side) : local.resource(path, side, revision, change),
    decide: (path, decision, revision, corrected, change, token) => on(change, team => team.decide(real(path), decision, revision, corrected, change, token), () => local.decide(path, decision, revision, corrected, change)),
    unreview: (path, restore, change) => on(change, team => team.unreview(real(path), restore)),
    batch: (decision, paths, change) => on(change, team => team.batch(decision, paths.map(real))),
    async compare(path, revision, change) { mine = await local.compare(path, revision, change); return { ...whole(), settled: mine.settled }; },
    setAside: local.setAside, putBack: local.putBack, sync,
    shown: path => { const id = path.startsWith('@') && path.slice(0, path.indexOf(':')); return id ? teams.get(id)?.shown(real(path)) ?? real(path) : path; },
    row: () => [...local.row(), ...[...teams].flatMap(([change, team]) => { const row = team.row(); return row ? [{ ...row, change }] : []; })],
    /** Why nothing can be decided on this branch now, or null. */
    halt: id => trouble.get(id)?.state || teams.get(id)?.state() || null,
    /** The list of the Hub changed, or a review has to be read. */
    behind: () => Boolean(hub.value) && (signature(branches()) !== sign || [...teams].some(([id, team]) => !quiet(id) && (wanted.has(id) && !lists.has(id) || team.behind()))),
    /** A part went on main: what is left is known already, and is read again in its new version. */
    sent(id, head, gone) { const team = teams.get(id), old = lists.get(id); if (!team) return; if (old) lists.set(id, { ...old, revision: head, files: old.files.filter(f => !gone.has(f.path)) }); team.advance(head); wanted.add(id); },
    /** It is over: it does not come back while the list of the Hub still names it. */
    leave(id) { const team = teams.get(id); if (team) left.add(id + '@' + (team.item()?.head || team.head())).add(id + '@' + team.head()); forget(id); },
    /** Its newest version is opened, if it is still there. */
    renew(id) { forget(id); look(); wanted.add(id); },
  };
}

// ---------- The gestures of the page that only a team has ----------
const { performance: clock } = globalThis;
const mute = error => error.name === 'TypeError' ? 'Context Room does not answer.' : error.message;
const redraw = () => { if (!page.box) return; if (page.file) page.drawBar(); else page.update(); };
const quoted = title => '“' + title + '”';
/** The second tap of a double tap confirms nothing. */
function calm(danger) {
  let opened = Infinity;
  return { ready: () => clock.now() - opened > 400, look(win) { opened = clock.now(); setTimeout(() => win.refresh(), 420); if (danger) $('[data-ok]', win.box).classList.add('is-danger'); } };
}
const jobOf = change => { const { source: from, own: mine, who: key } = page, rows = from.row(); return { from, mine, key, change, row: change ? rows.filter(one => one.change === change) : rows ? [rows] : [] }; };
/** What each branch holds. `can`: its accepted files can go on main now. In the page of one branch there is one part, without a name. */
export function parts(from = page.source, mine = page.own) {
  const ids = from.team ? Object.keys(mine.subjects).filter(from.team) : from.shared ? [undefined] : [];
  return ids.map(id => {
    const team = page.teamIn(from, id), files = mine.files.filter(f => f.change === id), how = result => files.filter(f => f.decision === result), accepted = how('accepted'), rejected = how('rejected'), waits = files.filter(f => !f.decision);
    const { title, remains } = id ? mine.subjects[id] : mine, n = accepted.filter(f => f.reviewKind !== 'dependency-review').length, asked = page.slot(id, mine).asked, halt = id ? from.halt(id) : null, partial = team.partial();
    return { id, team, title: title || 'Proposal', files, accepted, rejected, waits, asked, halt, partial, n, head: team.head(), over: files.length + mine.closed.filter(f => f.change === id).length > 0 && !waits.length && (!accepted.length || remains === false),
      can: !asked && !halt && n > 0 && (waits.length ? partial.available && !team.together() : remains !== false) };
  });
}
/** How many files the end puts on main. */
export const ready = list => list.filter(p => p.can).reduce((n, p) => n + p.n, 0);

/** A decision is taken back: the file waits again, with the text the person had made. A file that something else changed comes back the same way,
 * in its proposed version. The files of a new project come back together. */
export async function unreview(path) {
  const { own } = page, f = page.entry(path), team = f && page.teamOf(path), restore = Boolean(f?.changed || path === page.file && page.strayed());
  if (page.busy || !team || page.slot(f.change).asked || !f.decision && !restore) return;
  const { from, mine, key } = jobOf(f.change), live = () => from === page.source && Boolean(page.box), paths = team.together() ? own.files.filter(o => o.change === f.change).map(o => o.path) : [path], extension = extensionOf(path);
  page.set({ busy: path }); redraw();
  let answer = null, error = null, text = null;
  try {
    const got = await from.file(path, f.change);
    if (got.decision?.status === 'accepted' && got.acceptedBase64 && got.acceptedBase64 !== got.afterBase64 && !pictureType(extension) && !isOpaque(extension, bytesOf(got.acceptedBase64))) text = { hash: got.after?.hash || '', text: textOf(bytesOf(got.acceptedBase64)) };
    // What the person had written is not lost with the file it was in.
    else if (restore && typeof mine.mine[path]?.text === 'string') text = { hash: got.after?.hash || '', text: mine.mine[path].text };
    answer = await from.unreview(path, restore, f.change);
  } catch (problem) { error = problem; }
  if (from === page.source) page.free();
  if (error) {
    const reached = await page.relist(from, mine, key);
    // The answer was lost, not the gesture.
    if (!(error.name === 'TypeError' && reached && mine.files.some(o => o.path === path && !o.decision && !o.changed))) {
      toast('Not taken back · ' + nameOf(path) + '. ' + mute(error));
      void sync();
      if (live()) { redraw(); if (page.file) void page.load(); }
      return;
    }
  }
  for (const one of paths) { delete mine.mine[one]; delete mine.parts[one]; delete mine.later[one]; if (from === page.source) page.files.delete(one); }
  if (text) mine.drafts[path] = text;
  if (answer) page.take(mine, answer);
  page.store(key, mine);
  emit();
  if (!live()) return;
  mine.said = paths.length > 1 ? 'The ' + paths.length + ' files of this project are back in review.' : nameOf(path) + (restore ? ' is back in its proposed version.' : ' is back in review.');
  if (page.file === path) { page.set({ data: null, drawn: '' }); page.draw(); void page.load(); } else page.move(path);
}

/** Several files, one decision: not those where the person already corrected or rejected a part. */
export const loose = () => { const { own } = page; return parts().filter(p => !p.asked && !p.halt && !(p.team.together() && p.files.some(f => f.changed))).flatMap(p => p.waits.filter(f => !f.changed && !own.drafts[f.path] && !own.parts[f.path]).map(f => f.path)); };
const chosenIn = change => page.all().filter(f => f.change === change && page.picked.has(f.path)).map(f => f.path);
/** No other file of this branch can be chosen. */
export const full = change => { const team = page.teamIn(page.source, change); return !team.together() && chosenIn(change).length >= team.limit; };
export function choose() {
  if (page.busy) return;
  page.set({ picked: page.picked ? null : new Set(page.source.shared && page.source.together() ? loose() : []) });
  if (page.file) page.end('finished'); else page.drawEnd();
}
export function pickFile(target) {
  const { path } = target.dataset, { picked } = page, f = page.entry(path), team = f && page.teamOf(path);
  if (!picked || !team) return;
  // The files of a new project go together.
  if (team.together()) { const was = picked.has(path); for (const one of loose()) if (page.entry(one).change === f.change) picked[was ? 'delete' : 'add'](one); }
  else if (!picked.delete(path) && !full(f.change)) picked.add(path);
  page.drawEnd();
}
export function together(decision) {
  if (page.busy || !page.picked?.size) return;
  const paths = [...page.picked], n = paths.length, verb = decision === 'accepted' ? 'Accept' : 'Reject', { source: from, own: mine } = page, live = () => from === page.source && Boolean(page.box);
  const jobs = parts().map(p => ({ ...jobOf(p.id), head: p.head, team: p.team, paths: chosenIn(p.id) })).filter(job => job.paths.length);
  void act('ask', {
    title: verb + ' ' + plural(n, 'selected file') + '?', text: decision === 'accepted' ? 'Every change of ' + (n === 1 ? 'this file is' : 'these files is') + ' kept in the proposal. Nothing goes on main yet.' : (n === 1 ? 'This file stays as it is' : 'These files stay as they are') + ' on main.',
    ok: verb, busy: verb === 'Accept' ? 'Accepting…' : 'Rejecting…', yellow: decision === 'accepted', ...calm(decision === 'rejected'),
    async run() {
      if (live() && page.busy) throw new Error('Another decision is being saved. Wait a moment, then try again.');
      if (jobs.some(job => job.team.head() !== job.head || job.team.state())) throw Object.assign(new Error('This proposal changed meanwhile. Close this window and look at it again.'), { final: true });
      let done = 0;
      // One branch after the other.
      for (const job of jobs) {
        let answer = null, error = null;
        if (live()) { page.set({ busy: 'all' }); redraw(); }
        try { answer = await from.batch(decision, job.paths, job.change); } catch (problem) { error = problem; }
        if (from === page.source) page.free();
        if (error) {
          const reached = await page.relist(from, mine, job.key), taken = reached && job.paths.every(path => mine.files.find(f => f.path === path)?.decision === decision);
          if (live()) redraw();
          if (!(error.name === 'TypeError' && taken)) { void sync(); throw new Error((done ? plural(done, 'file') + (done === 1 ? ' is' : ' are') + ' ' + decision + ', the others are not. ' : '') + mute(error)); }
        }
        for (const path of job.paths) { mine.mine[path] = { text: null, media: '' }; if (live()) page.picked?.delete(path); }
        page.settled(job, answer, job.paths);
        done += job.paths.length;
      }
      if (live()) page.set({ picked: null });
      return () => { if (live()) redraw(); };
    },
  });
}

/** The server proved it: only now is it said. What is finished leaves the page, the other files stay in it. */
function concluded({ from, mine, key, row, change, asked, title }, done) {
  const live = from === page.source, end = page.slot(change, mine), gone = new Set(asked.paths);
  end.asked = null; mine.said = '';
  if (done.partial || change) {
    const partial = done.partial?.head;
    if (done.action === 'accept' || !partial) mine.done.push({ title, action: done.action, n: asked.n, whole: !partial });
    mine.files = mine.files.filter(f => f.change !== change || partial && !gone.has(real(f.path)));
    for (const path of gone) { const id = change ? change + ':/' + path : path; for (const name of ['mine', 'parts', 'later']) delete mine[name][id]; if (live) page.files.delete(id); }
    if (partial) {
      if (change) { if (mine.subjects[change]) mine.subjects[change].revision = partial; if (from.team(change)?.head() === asked.head) from.sent(change, partial, gone); }
      else { mine.revision = partial; if (from.head() === asked.head) from.advance(partial); }
    } else { from.leave(change); delete mine.subjects[change]; }
  } else mine.result = { ...done, head: asked.head };
  page.store(key, mine);
  if (!done.partial) for (const one of row) hide(one.id, one.token);
  if (live && !change && done.partial) page.moveOn();
  emit();
  void sync();
}
/** What became of an end whose answer was lost: the review of that exact version says it. Nothing is sent. `sure`: without a trace of it, it was not done; right after a lost answer, the server may still be at work. */
export async function verify(job, sure = true) {
  const end = page.slot(job.change, job.mine), { asked } = end, done = await open(job.from.project, asked.branch, asked).outcome();
  if (done) concluded({ ...job, asked, title: asked.title }, done); else if (sure) { end.asked = null; page.store(job.key, job.mine); }
  return done;
}
/** Every end of this tab whose answer did not arrive. */
export const doubtful = () => page.source.team ? Object.keys(page.own.ends).filter(id => page.own.ends[id].asked) : page.own.asked ? [undefined] : [];
export async function verifyAll() {
  let changed = false;
  for (const id of doubtful()) changed = Boolean(await verify(jobOf(id)).catch(() => null)) || changed;
  return changed;
}

/** What the window says before anything leaves: what goes, what is refused, what waits. */
function question(action, todo) {
  if (action === 'reject') return { title: todo[0].id ? 'Reject ' + quoted(todo[0].title) + '?' : 'Reject this proposal?', text: 'Nothing goes on main. The exact version stays archived on a rejected branch.', ok: 'Reject proposal', busy: 'Rejecting…' };
  const no = todo.reduce((n, p) => n + p.rejected.length, 0), rest = todo.reduce((n, p) => n + p.waits.length, 0), n = ready(todo), base = { ok: 'Put on main', busy: 'Putting on main…', yellow: true };
  if (!rest && todo.length === 1) return { ...base, title: 'Put this proposal on main?', text: no ? no === 1 ? 'Only the file changes you kept are committed and pushed. The rejected file stays as it is on main.' : 'Only the file changes you kept are committed and pushed. The rejected files stay as they are on main.' : 'Your team gets every file change of this proposal.' };
  const several = todo.length > 1;
  return { ...base, title: 'Put ' + plural(n, 'file') + ' on main?', text: [
    several ? 'Your team gets ' + todo.map(p => plural(p.n, 'file') + ' of ' + quoted(p.title)).join(', then ') + '.' : 'Your team gets the ' + (n === 1 ? 'file' : n + ' files') + ' you accepted.',
    no ? (no === 1 ? 'The rejected file stays as it is' : 'The ' + no + ' rejected files stay as they are') + ' on main and ' + (no === 1 ? 'leaves' : 'leave') + ' this proposal.' : '',
    rest ? (rest === 1 ? 'The file without a decision stays' : 'The ' + rest + ' files without a decision stay') + ' in this proposal. Decisions another person started on ' + (rest === 1 ? 'it' : 'them') + ' are not kept.' : '',
  ].filter(Boolean).join(' ') };
}
/** The end: a first gesture asks the server for a permission that is used once, a second one, in the window, uses it. With several branches, each has its own permission, and they leave one after the other.
 * `change`: one branch only. Without it, every branch that has accepted files. */
export async function conclude(action, change) {
  closeMenu();
  const { source: from, own: mine, who: key } = page, live = () => from === page.source && Boolean(page.box);
  if (page.busy || !from || from.shared && (page.halted() || !from.head())) return;
  const alone = from.shared, look = () => parts(from, mine), todo = look().filter(p => (alone || action === 'accept' && !change || p.id === change) && (action === 'accept' ? p.can : !p.halt)), [first] = todo;
  if (!first) return;
  const same = p => [p.head, ...p.files.map(f => f.path + '\n' + f.decision + '\n' + (f.changed || ''))].join('\n'), marks = new Map(todo.map(p => [p.id, same(p)])), pathsOf = p => action === 'accept' && p.waits.length ? [...p.accepted, ...p.rejected].map(f => real(f.path)) : undefined;
  const stop = message => Object.assign(new Error(message), { final: true });
  let challenge = '', error = null, done = null;
  page.set({ busy: 'terminal' }); redraw();
  try { if (first.asked) done = await verify(jobOf(first.id)); if (!done) challenge = await first.team.challenge(action, pathsOf(first)); } catch (problem) { error = problem; }
  if (from === page.source) page.free();
  if (error) {
    toast('Nothing was sent. ' + mute(error));
    void sync();
    if (live()) { await page.relist(); if (live()) redraw(); }
    return;
  }
  if (live()) redraw();
  if (done || !live()) return;
  /** One branch: what the server proved, or why it did not. */
  async function send(p) {
    const now = look().find(one => one.id === p.id), paths = pathsOf(p), job = { ...jobOf(p.id), title: p.title };
    if (!now || now.head !== p.head || p.team.state() || action === 'accept' && same(now) !== marks.get(p.id)) return { why: 'This proposal changed meanwhile. Close this window and look at it again.' };
    let end = null, problem = null;
    try { if (p !== first) challenge = await p.team.challenge(action, paths); } catch (caught) { return { why: mute(caught) }; }
    // Written before it is sent: a page that is closed now finds out later what became of it.
    const { repositoryId } = p.team.item() || page.at, asked = { action, head: p.head, branch: p.team.branch, repositoryId, room: p.team.room(), title: p.title, n: p.n, paths: paths || p.files.map(f => real(f.path)) };
    page.slot(p.id, mine).asked = asked; page.store(key, mine);
    try { end = await p.team.finish(action, challenge, paths); } catch (caught) { problem = caught; }
    const refused = Boolean(problem) && problem.name !== 'TypeError' && (problem.refused || problem.status < 500);
    if (end) concluded({ ...job, asked }, end); else { try { end = await verify(job, refused); } catch { /* it stays to be verified */ } }
    return end ? { end } : { why: refused ? problem.message : (action === 'accept' ? 'Main is not confirmed.' : 'The rejection is not confirmed.') + ' The answer did not arrive. Nothing is sent again before it is verified.' };
  }
  void act('ask', {
    ...question(action, todo), ...calm(action === 'reject'),
    async run() {
      if (live() && page.busy) throw new Error('Another decision is being saved. Wait a moment, then try again.');
      const sent = [];
      let failed = null, other = false;
      if (live()) { page.set({ busy: 'terminal' }); redraw(); }
      for (const p of todo) {
        const { end, why } = await send(p);
        if (!end) { failed = { p, why }; break; }
        other ||= end.action !== action;
        sent.push(p);
      }
      if (from === page.source) page.free();
      if (failed) {
        if (live()) { await page.relist(); if (live()) redraw(); }
        const { p, why } = failed, after = todo.slice(todo.indexOf(p) + 1).map(one => quoted(one.title));
        // The permission is used: only a new gesture asks for another one.
        throw stop(todo.length === 1 ? why : (sent.length ? sent.map(one => quoted(one.title)).join(', ') + (sent.length === 1 ? ' is' : ' are') + ' on main. ' : '') + quoted(p.title) + ' is not: ' + why + (after.length ? ' ' + after.join(', ') + (after.length === 1 ? ' was' : ' were') + ' not sent.' : ''));
      }
      return () => { if (other) toast('Already decided in another window.'); if (!live()) return; page.update(); if (!page.halted()) page.refresh(); };
    },
  });
}
/** « Refresh status »: what became of the last gesture, or the newest version. */
export async function newest(change) {
  if (page.busy || !page.source) return;
  const { source: from, own: mine } = page, wait = () => { page.set({ busy: 'terminal' }); redraw(); };
  if (page.slot(change, mine).asked) {
    wait();
    try { await verify(jobOf(change)); } catch (error) { toast('Not verified. ' + mute(error)); }
    if (from === page.source) { page.free(); redraw(); page.refresh(); }
    return;
  }
  // A newer version that is already known opens at once.
  if (change || from.newest() === from.head()) {
    wait();
    const problem = await sync();
    if (from !== page.source) return;
    page.free();
    if (!page.box) return;
    if (problem) { redraw(); toast('Not refreshed. Context Room does not answer.'); return; }
    if (change) {
      from.renew(change);
      await page.relist();
      if (from === page.source && page.box) { if (page.file) { page.draw(); void page.load(); } else page.update(); }
      return;
    }
    redraw();
  }
  if (from.newest() !== from.head()) { mine.said = 'You see the newest version.'; page.set({ leaving: true }); go(urlOf(from.newest()), { replace: true }); return; }
  page.set({ listError: null, checked: false });
  page.update();
  void page.begin();
}

/** What a proposal of a team says before it is on main: these files can go now, or only all together. */
export function unsent(teams, done) {
  const left = teams.some(p => p.waits.length), some = teams.some(p => p.partial.available), none = some || done.length ? 'None of these files is on main yet.' : 'Nothing is on main yet.', why = !some && teams.some(p => p.accepted.length) && teams.find(p => p.waits.length && p.partial.reason)?.partial.reason;
  if (teams.some(p => p.asked)) return 'The last answer did not arrive: main is not confirmed.';
  if (teams.every(p => !p.files.length)) return 'Main already has every change of this proposal. Reject the proposal to close it.';
  if (left) return none + (some ? ' What you accept can go now, the other files stay in this proposal.' : ' The proposal stays in your list until you decide every file.' + (why ? ' ' + why : ''));
  return teams.some(p => p.can) ? none : 'No accepted change remains: reject the proposal to close it.';
}
/** « Put 2 files on main »: every branch that has accepted files. */
export const put = (kind, teams, more) => { const n = ready(teams); return n ? button(kind, 'acceptproposal', 'Put ' + plural(n, 'file') + ' on main', ' data-key="acceptproposal"' + more) : ''; };
/** What went, and what did not. */
export const went = done => done.map(one => '“' + one.title + '”' + (one.action !== 'accept' ? ' is rejected. Nothing went on main.' : one.whole ? ' is now on main. Your team and their agents read this version.' : ': ' + plural(one.n, 'file') + (one.n === 1 ? ' is' : ' are') + ' now on main.'));
/** A branch where nothing can be decided now, and why. */
export const stop = (halt, title, change, path) => card(esc(halt.title || title), halt.text.map(esc).join('<br>'), button('btn-yellow', 'refreshstatus', 'Refresh status', ' data-key="refresh" data-change="' + esc(change) + '"'), path);
/** A text the person had corrected, in a file that main closed since: it is put with the texts this tab gives back. Once: thrown away, it does not return. */
export function recover(mine) {
  const give = ({ corrected, ...f }) => {
    if (!corrected) return f;
    if (mine.given?.[f.path] !== corrected.hash) {
      const text = corrected.at ? 'Your version of this file: ' + corrected.at : textOf(bytesOf(corrected.base64)), list = mine.lost[f.path] || [];
      if (!list.includes(text)) mine.lost[f.path] = [...list, text];
      (mine.given ||= {})[f.path] = corrected.hash;
    }
    return { ...f, kept: true };
  };
  mine.files = mine.files.map(give); mine.closed = mine.closed.map(give);
}
/** The branch on screen in this version. */
const urlOf = head => href({ view: 'proposal', project: page.at.project, proposal: page.at.proposal, repositoryId: page.at.repositoryId, proposalHead: head });
/** One branch opened by its own address, and the project has more: it opens in the proposal of the project, with what this tab keeps of it. */
export function join(to, held, group) {
  const one = group.parts.find(p => p.branch === to.proposal && (!to.repositoryId || p.repositoryId === to.repositoryId)), id = subjectId(one, group.parts), [project, repositoryId] = group.at.split('\n'), key = page.keyFor({ project, proposal: 'project', repositoryId }), kept = page.recall(key), same = held.mine.revision === one.head;
  for (const name of ['drafts', 'lost', ...same ? ['mine', 'later', 'parts'] : []]) for (const path of Object.keys(held.mine[name])) kept[name][id + ':/' + path] ??= held.mine[name][path];
  for (const [path, hash] of Object.entries(held.mine.given || {})) (kept.given ||= {})[id + ':/' + path] ??= hash;
  page.store(key, kept); page.store(held.key, page.blank());
  go(href({ view: 'proposal', project, proposal: 'project', repositoryId, file: to.review === 'end' ? '' : id + ':/' + to.file, review: to.review }), { replace: true });
}
