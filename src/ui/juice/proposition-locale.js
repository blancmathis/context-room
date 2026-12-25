/** Juice — where a proposal comes from: the agents of this device. A project has one proposal: the files of every subject that waits in its folder.
 * The server keeps one record for each subject; this file puts them together, and sends each gesture to the subject that holds the file.
 * The screen (proposition.js) only knows what this file gives back; the server stays the only judge. Versions are bytes in base64, or null when the file does not exist on that side. */
import { api, esc, hub, nameOf, plural, when } from './socle.js';
import { button } from './passages.js';

/** `project`: the folder that holds the proposal. */
export function open(project) {
  /** The subjects, as the server gave them. `sent`: how many gestures were answered; a list that was asked before one of them is not used. */
  let last = null, away, sent = 0;
  const ask = (proposal, route, more) => api('/api/docqa/' + route + '?' + new URLSearchParams({ proposal, ...more }), { project });
  const send = async (proposal, route, body) => {
    if (!last) await read();
    const answer = await api('/api/docqa/' + route, { method: 'POST', project, body: { proposal, ...body } });
    sent++;
    return answer;
  };
  async function read() {
    for (let left = 3; ; left--) {
      const before = sent, answer = await api('/api/docqa/local-proposals', { project });
      if (before !== sent && left > 1) continue;
      last = answer.proposals; away = answer.setAside;
      return;
    }
  }
  /** One proposal. A file that two old subjects hold is shown once, in its newest version. */
  function whole() {
    const files = [], closed = [], subjects = {}, seen = new Set(), late = new Set(), order = [...last].sort((a, b) => (a.submittedAt || '') < (b.submittedAt || '') ? -1 : 1);
    for (const { id, title, description, submittedAt, revision } of order) subjects[id] = { title, why: description || '', at: submittedAt || '', revision };
    for (const one of order.reverse()) {
      for (const { path, kind, decision } of one.changes) {
        if (seen.has(path) || one.setAside?.[path]) continue;
        seen.add(path);
        files.push({ path, kind, decision: decision?.status || '', change: one.id, with: (one.assembled?.[path] || []).filter(o => o.change !== one.id).map(o => o.title) });
      }
      for (const [path, entry] of Object.entries(one.settledFiles || {})) if (!late.has(path)) { late.add(path); closed.push({ path, change: one.id, reason: entry.reason, at: entry.at }); }
    }
    return { subjects, files, closed, aside: away };
  }
  const merged = (change, answer) => { last = [...last.filter(one => one.id !== change), { ...last.find(one => one.id === change), ...answer }]; return whole(); };
  return {
    /** Every subject that waits. None: `subjects` is empty. */
    async list() { await read(); return whole(); },
    file: async (path, change) => ({ ...await ask(change, 'local-proposal-file', { path }), change }),
    /** Which blocks only moved from one file to another, inside a subject. */
    async moves(files) {
      const answers = await Promise.all([...new Set(files.map(f => f.change))].map(async change => {
        const mine = new Set(files.filter(f => f.change === change).map(f => f.path)), found = await ask(change, 'local-proposal-blocks').catch(() => null);
        return found?.files.filter(f => mine.has(f.path)).map(f => ({ ...f, moved: f.moved.filter(m => mine.has(m.from)) }));
      }));
      if (!answers.some(Boolean)) throw new Error('No answer');
      return { files: answers.flatMap(list => list || []) };
    },
    checks: (path, change) => ask(change, 'document-checks', { path }),
    /** A picture or a style that a page of the proposal uses, in its own version. */
    resource: (path, side, revision, change) => ask(change, 'local-proposal-resource', { path, side, revision }),
    /** `corrected`: { content } or { contentBase64 }, the version of the person. */
    decide: async (path, decision, expectedRevision, corrected, change) => merged(change, await send(change, 'local-proposal-decision', { path, decision, expectedRevision, ...corrected })),
    /** The file of the project changed: it takes the place of the accepted version. `settled`: the two are the same already. */
    compare: async (path, expectedRevision, change) => { const answer = await send(change, 'local-proposal-rebase', { path, expectedRevision }); return { ...merged(change, answer), settled: answer.settled }; },
    /** The person takes files out of the proposal, or puts one back. Nothing is decided. */
    setAside: (change, paths, expectedRevision) => send(change, 'local-proposal-set-aside', { paths, expectedRevision }),
    putBack: (change, path) => send(change, 'local-proposal-restore', { path }),
    origin: 'Proposal from an agent',
    /** Its rows in the lists of the app: { id, token, change }. */
    row: () => (hub.value?.items || []).filter(item => item.type === 'local-proposal' && item.projectId === project).map(item => ({ id: item.id, token: item.revisionToken, change: item.proposalId })),
  };
}

/** This subject is a branch of a team: it is named by it, « @branch » (proposition-partagee.js). */
export const ofTeam = change => change?.[0] === '@';
const HALF_DAY = 43_200_000;
/** What the tab shows after an answer. A subject leaves the list of the server with its last decision: its files stay in this review, with their results, until another review starts. */
export function gather(mine, next, now = Date.now()) {
  const here = new Set([...next.files, ...next.closed].map(f => f.path)), owner = new Map(mine.files.map(f => [f.path, f.change]));
  const old = now - (mine.seen || now) > HALF_DAY || !next.over && (mine.over || mine.files.every(f => f.decision)) && next.files.some(f => !f.decision);
  // A text the person wrote stays in sight, even when its file left.
  for (const f of mine.files) if (!f.decision && !here.has(f.path) && (mine.drafts[f.path] || mine.lost[f.path]) && !mine.closed.some(c => c.path === f.path)) mine.closed.push({ path: f.path, change: f.change, reason: '', at: '' });
  const stays = f => !here.has(f.path) && (mine.drafts[f.path] || mine.lost[f.path] || !old && !ofTeam(f.change) && !next.subjects[f.change]);
  const files = [...next.files, ...mine.files.filter(f => f.decision && stays(f))], closed = [...next.closed, ...mine.closed.filter(stays)];
  // The same file, in another subject: what was said of the first version is not about this one.
  for (const f of next.files) if (owner.has(f.path) && owner.get(f.path) !== f.change) { delete mine.mine[f.path]; delete mine.later[f.path]; }
  // Another version of a branch: its files are read anew.
  for (const f of next.files) if (ofTeam(f.change) && (mine.subjects[f.change]?.revision ?? next.subjects[f.change].revision) !== next.subjects[f.change].revision) { delete mine.mine[f.path]; delete mine.later[f.path]; }
  const known = { ...mine.subjects, ...next.subjects }, held = new Set([...files, ...closed].map(f => f.change));
  // Oldest first at the start; after that a subject keeps its place, even when its agent sends it again.
  const used = [...new Set([...Object.keys(mine.subjects), ...Object.keys(next.subjects)])].filter(id => held.has(id)).sort((a, b) => ofTeam(a) - ofTeam(b));
  files.sort((a, b) => used.indexOf(a.change) - used.indexOf(b.change) || (a.path < b.path ? -1 : 1));
  const one = used.length === 1 ? known[used[0]] : {};
  mine.subjects = Object.fromEntries(used.map(id => [id, known[id]]));
  mine.aside = next.aside;
  mine.seen = now;
  return { files, closed, over: next.over, title: one.title || '', why: one.why || '', at: used.map(id => known[id].at).sort().at(-1) || '', revision: used.map(id => known[id].revision).join() };
}

const WHY = { assembled: 'Assembled into', 'same-version': 'Same version as', replaced: 'Replaced by', withdrawn: 'Taken back by the agent', 'newer-decided': 'A newer version was decided', 'set-aside': 'Set aside by you' };
/** The files out of the proposal, newest first: why, and one gesture to put each one back. */
function asideRows(mine, role) {
  const names = new Map([...mine.aside.map(o => [o.change, o.title]), ...Object.entries(mine.subjects).map(([id, one]) => [id, one.title])]);
  return [...mine.aside].sort((a, b) => a.at < b.at ? 1 : -1).slice(0, 40).map(o => {
    const into = /^(?:as|sa|re)/.test(o.reason) && ' ' + (names.get(o.into) ? '“' + names.get(o.into) + '”' : 'another change') || '';
    return button('menu-item aside-row', 'putback', '<span class="menu-item-title">' + esc(nameOf(o.path)) + '<span class="finished-why">' + esc([(o.reason === 'set-aside' && o.by === 'agent' ? 'Set aside by an agent' : WHY[o.reason] || 'Set aside') + into, o.note, o.at && when(o.at)].filter(Boolean).join(' · ')) + '</span></span><span class="menu-item-side">Put back</span>',
      role + ' title="' + esc(o.path + ' · ' + o.title) + '" aria-label="Put back ' + esc(nameOf(o.path)) + '" data-change="' + esc(o.change) + '" data-path="' + esc(o.path) + '" data-key="back-' + esc(o.change + o.path) + '"');
  }).join('');
}
/** One closed line, at the end of a list. `page`: the list is not a menu. */
export const asideList = (mine, open, page, role = page ? '' : ' role="menuitem"') => mine.aside?.length ? '<div class="menu-divider"></div>' + button('menu-item aside-toggle', 'aside', '<span>Set aside · ' + mine.aside.length + '</span><span class="chev" aria-hidden="true">▸</span>', role + ' data-key="aside" aria-expanded="' + open + '"') + (open ? asideRows(mine, role) : '') : '';
export const canLeave = (mine, change) => Boolean(mine.aside) && !mine.over && !ofTeam(change) && mine.files.some(f => f.change === change && !f.decision);
export const leaves = change => button('menu-item', 'setaside', '<span>Set aside this subject…</span>', ' role="menuitem" data-change="' + esc(change) + '" data-key="leave-' + esc(change) + '"');
/** The title of a subject in the list of files; its gestures open under it. */
export const subjectLine = (mine, { change }, title, open) => !title ? '' : !canLeave(mine, change) && !ofTeam(change) ? '<div class="subject-label">' + esc(title) + '</div>'
  : button('menu-item subject-label', 'subject', '<span class="menu-item-title">' + esc(title) + '</span><span aria-hidden="true">⋯</span>', ' role="menuitem" title="Options of this subject" data-change="' + esc(change) + '" data-key="subject-' + esc(change) + '" aria-expanded="' + open + '"') + (!open ? '' : ofTeam(change) ? button('menu-item', 'rejectproposal', '<span>Reject this subject…</span>', ' role="menuitem" data-change="' + esc(change) + '"') : leaves(change));
/** Before the text: what the subject is about, at its first file, and what was put together in this one. */
export function about(mine, f, first) {
  const one = mine.subjects[f?.change], joined = f?.with || [];
  return (first && one ? '<div class="dep-notice"><span><strong>' + esc(one.title) + '</strong>' + (one.why ? '<br>' + esc(one.why) : '') + '</span></div>' : '')
    + (f?.also?.length ? '<div class="check-banner"><div class="check-toggle"><span>Also in ' + esc(f.also.map(title => '“' + title + '”').join(', ')) + '</span></div></div>' : '')
    + (joined.length ? '<div class="check-banner"><div class="check-toggle"><span><strong>' + (joined.length + 1) + ' changes together</strong> · ' + esc([...joined, one?.title].filter(Boolean).join(', ')) + '</span></div></div>' : '');
}
export const leaving = (title, n) => ({ title: 'Set aside “' + title + '”?', text: (n === 1 ? 'Its file without a decision leaves' : 'Its ' + plural(n, 'file') + ' without a decision leave') + ' this proposal. Nothing changes in your project, and you can put ' + (n === 1 ? 'it' : 'them') + ' back.', ok: 'Set aside', busy: 'Setting aside…' });
