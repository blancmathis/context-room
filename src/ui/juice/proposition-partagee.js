/** Juice — where a proposal comes from: a team, through its Git repository. Same contract as proposition-locale.js, and what only a team has:
 * a decision that is taken back, several files at once, and the end of the whole proposal (« on main » or rejected).
 * One exact version is reviewed: its head. The server opens a room for it and stays the only judge; nothing here decides alone. */
import { contextHubStatusLabel, contextRoomProposalBlockedState, contextRoomProposalOpenFailure, contextRoomProposalReviewState, terminalAcceptanceResponseIsVerified, terminalRejectionResponseIsVerified } from '/assets/ui/shared-proposal.mjs';
import { api, hub, plural, refreshHub } from './socle.js';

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
  return { phase, title: phase === 'terminal' ? status === 'accepted' ? contextHubStatusLabel(status) : 'Closed' : TITLES[phase] || TITLES.error, text: [message, NO_DECISION] };
}

/** `project`: the folder where it is read; `proposal`: its branch; `head`: the version the address asks for. */
export function open(project, proposal, { repositoryId = '', head = '' } = {}) {
  /** `room`: the review the server opened for this version. `last`: what it said of the files. */
  let room = null, opening = null, last = null;
  /** The reading of the files that is on its way, and how many decisions were sent: an answer older than a decision is not kept. */
  let reading = null, sent = 0;
  let seen = false;
  const item = () => {
    const one = (hub.value?.items || []).find(each => each.type === 'shared' && each.branch === proposal && (repositoryId ? each.repositoryId === repositoryId : each.projectId === project)) || null;
    seen ||= Boolean(one);
    return one;
  };
  const title = () => room?.review.title || item()?.title || 'Proposal';
  const main = () => Number(item()?.mainAdvancedBy || 0);
  async function enter() {
    if (room) return room;
    return opening ||= (async () => {
      if (!hub.value) await refreshHub();
      if (!item() || head && item().head !== head) await sync();
      const one = item(), advanced = main();
      head ||= one?.head || '';
      try {
        const made = await api('/api/context-hub/review', { method: 'POST', project, body: { proposal, repositoryId: repositoryId || one?.repositoryId, expectedHead: head } });
        if (made.review?.proposalHead !== head) throw Object.assign(new Error('The server opened another version.'), { code: 'shared_context_review_stale' });
        return room = { url: made.url.replace(/\/?$/, '/'), project: made.projectId, review: made.review, main: advanced };
      } catch (error) {
        if (error.name !== 'TypeError') error.state = told(contextRoomProposalOpenFailure(Object.assign(new Error(error.message), { code: error.code, status: error.status, details: error.details?.details || error.details })));
        throw error;
      }
    })().finally(() => { opening = null; });
  }
  const call = async (route, body) => { const { url, project: own } = await enter(); return api(url + 'api/shared-context/' + route, body ? { method: 'POST', room: own, body: { expectedProposalHead: head, ...body } } : { room: own }); };
  const read = (route, query) => call(route + (query ? '?' + new URLSearchParams(query) : ''));
  const shape = () => ({ title: title(), why: room?.review.description || '', at: item()?.updatedAt || room?.review.createdAt || '', revision: head, remains: last.acceptedChangesRemain, files: last.files });
  const list = () => { const mine = reading ||= readList().finally(() => { if (reading === mine) reading = null; }); return mine; };
  async function readList() {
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
    if (answer?.reviewFiles) { last = answer.reviewFiles; return shape(); }
    try { return await list(); } catch { last = { ...last, files: last.files.map(f => paths.includes(f.path) ? { ...f, decision } : f) }; return shape(); }
  }
  const batch = async (decision, paths, more) => after(paths, decision, await call('review-files', { decision: decision === 'accepted' ? 'accept' : 'reject', files: paths, ...more }));
  const shown = path => room?.review.projectPath && path.startsWith(room.review.projectPath + '/') ? path.slice(room.review.projectPath.length + 1) : path.replace(/^projects\/[^/]+\//, '');
  return {
    shared: true, origin: 'Shared proposal',
    /** How many files one decision takes, unless they are decided together. */
    limit: 200,
    list, batch, shown, sync,
    file: path => read('review-file', { path }),
    /** The server does not say which blocks only moved in the proposal of a team. */
    moves: async () => ({ files: [] }),
    checks: path => read('review-file', { path }),
    resource: (path, side) => read('review-file-resource', { path, side }),
    /** `corrected`: { content } or { contentBase64 }, the version of the person. */
    decide: (path, decision, _revision, { content, contentBase64 } = {}) => batch(decision, [path], content !== undefined ? { correction: base64(content) } : contentBase64 ? { correction: contentBase64 } : {}),
    /** `restore`: something else changed the file in the review room. The proposed version is put back in its place. */
    unreview: async (path, restore = false) => after([path], '', await call('unreview-file', { path, ...(restore ? { restore } : {}) })),
    row() { const one = item(); return one && { id: one.id, token: one.revisionToken || one.head }; },
    head: () => head,
    title,
    /** The version to open now. */
    newest: () => item()?.head || head,
    /** Why nothing can be decided, or null. */
    state() {
      const one = item();
      if (!one) return seen && hub.value ? told({ phase: 'not_found', message: 'This exact proposal is not in the list of the team any more.' }) : null;
      if (head && one.head !== head) return STALE;
      const blocked = contextRoomProposalBlockedState(one);
      return blocked && told(blocked);
    },
    /** Main moved since the room was opened: the files are read again. */
    behind: () => Boolean(room && item() && room.main !== main()),
    /** What to know above every file. */
    notes() {
      const one = item(), state = one && contextRoomProposalReviewState(one), n = main(), status = hub.value?.sharedRepositories?.find(r => r.id === one?.repositoryId)?.status;
      return [
        status && status.online === false ? status.revision ? 'Shared is offline. Review and navigation use cached accepted main @' + String(status.revision).slice(0, 7) + '.' : 'Shared is offline and no accepted main snapshot is cached on this device.' : '',
        n ? 'Main advanced by ' + plural(n, 'commit') + '.' + (state?.key === 'updated' && !last?.files.some(f => f.decision) ? ' ' + state.label + '.' : '') : '',
      ].filter(Boolean);
    },
    /** A proposal that creates a project is decided as a whole. */
    together: () => Boolean(room?.review.createsProject && last?.files.length > 1),
    details() {
      const one = item(), review = room?.review;
      return [['Branch', proposal], ['Version', head], ['Made from', review?.baseRevision || one?.baseRevision], ['Into', review?.defaultBranch], ['Repository', one?.repositoryName], ['Author', one?.author?.name]].filter(([, value]) => value);
    },
    /** A one-time permission for this exact version. It is asked for by a gesture and used by the next one. */
    async challenge(action) {
      const made = await call(action + '-challenge', {}), { review } = await enter();
      if (!made.challengeId || made.action !== action || made.proposalHead !== head || made.authorityId !== review.authorityId) throw new Error('The confirmation does not match this version. Refresh the status, then try again.');
      return made.challengeId;
    },
    /** The end of the whole proposal, or null when the server did not prove it. */
    async finish(action, challengeId) {
      const { review } = await enter(), answer = await call(action, { challengeId });
      if (action === 'accept') {
        if (answer.accepted === false) throw Object.assign(new Error((answer.reason || 'The proposal was not accepted') + '.'), { refused: true });
        return terminalAcceptanceResponseIsVerified(answer, review) ? { action, commit: answer.commit } : null;
      }
      return terminalRejectionResponseIsVerified(answer, { ...review, rejectionPrefix: item()?.rejectionPrefix }) ? { action, branch: answer.rejectionBranch } : null;
    },
    /** An answer was lost: what the server wrote down says if it was done. Nothing is sent again. */
    async outcome() {
      // A page that was opened again has no room yet: the server gives it back, or says why it cannot.
      const { accepted, rejected } = await read('review-files').catch(error => { if (error.name === 'TypeError') throw error; return {}; });
      if (accepted?.commit) return { action: 'accept', commit: accepted.commit };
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
