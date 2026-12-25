/** Juice — what waits for review: one model, drawn by the start page and by the full list. */
import { NOTEBOOK, api, emit, esc, folderOf, gone, href, hub, isAsset, joined, keyOf, nameOf, namesOf, plural, projects, proposalsOf, remember, reviewUrl, spaceOf } from './socle.js';

/** The notebooks of a folder, once they are read. */
let notes;
export function notesIn(id) {
  notes ||= import('./carnets.js').then(module => { notes = module; emit(); }, () => { notes = 0; });
  return notes.notesOf?.(id).list || [];
}

/** The same version can come back at once (an agent writes the refused text again): after a moment, only the Hub speaks. */
export function hide(id, token) {
  if (!token) return;
  gone.set(id, token);
  setTimeout(() => { if (gone.get(id) === token) { gone.delete(id); emit(); } }, 30_000);
}

// ---------- Titles: the API lists paths; the names come from the documents of each project ----------
const titles = new Map(), line = [];
let reading = 0;
function pump() {
  while (reading < 2 && line.length) {
    const id = line.shift(), entry = titles.get(id);
    reading++;
    api('/api/context-hub/project-docs?projectId=' + encodeURIComponent(id))
      .then(answer => { entry.names = new Map((answer.files || []).map(file => [file.path, file.title])); emit(); })
      .catch(() => { /* the file names stay */ })
      .finally(() => { reading--; pump(); });
  }
}
function titlesOf(id, versions) {
  let entry = titles.get(id);
  if (!entry) titles.set(id, entry = { names: null, versions: '' });
  if (entry.versions !== versions) { entry.versions = versions; if (!line.includes(id)) line.push(id); pump(); }
  return entry.names;
}

// ---------- The queue ----------
/** What the server knows of a row: one review, or each subject of the proposal of a folder. */
export const partsOf = r => r.parts || [r];
/** Removed in Git, not renamed, no conflict: these can be confirmed together. */
const isRemoval = r => r.batchDeletion === true || r.resourceState === 'absent' && !r.oldPath && /D/.test(r.gitStatus || '') && !/U|DD|AA/.test(r.gitStatus);
const CLOSED = new Set(['clean', 'merged', 'unavailable']);
const flagOf = r => r.reviewStatus === 'needs_changes' ? 'Changes requested' : r.resourceState === 'absent' ? 'Deleted' : r.oldPath ? 'Renamed' : r.reviewReason === 'added' ? 'New file' : r.reviewReason === 'dependency-changed' ? 'Dependency changed' : '';
/** Files by project, proposals, and what is snoozed. Hidden projects and the Hub's own folder stay out. */
export function queue() {
  const value = hub.value;
  if (!value) return { rows: [], proposals: [], groups: [], snoozed: [] };
  const space = spaceOf(), known = new Map([...projects({ hidden: true }), space].filter(Boolean).map(p => [keyOf(p), p])), all = new Map(value.projects.map(p => [keyOf(p), p]));
  const away = new Set(value.attention?.hiddenProjects || []), snoozes = value.attention?.snoozes || {}, now = Date.now();
  const rows = [], snoozed = [], groups = new Map(), here = new Set();
  const add = (row, project, at) => {
    here.add(row.id);
    if (gone.get(row.id) === row.token) return;
    // A proposal comes back whole: with its first subject that is due, or with a new one.
    const until = partsOf(row).map(({ id, token }) => snoozes[id]?.revisionToken === token && Date.parse(snoozes[id].until) > now ? snoozes[id].until : '').sort()[0];
    if (until) { snoozed.push({ ...row, until }); return; }
    rows.push(row);
    if (row.kind !== 'file') return;
    if (!groups.has(row.project)) groups.set(row.project, { key: row.project, name: row.projectName, tree: project?.id || row.tree, rows: [], at: '' , rank: Number.isInteger(project?.priorityRank) ? project.priorityRank : Infinity });
    const group = groups.get(row.project);
    group.rows.push(row);
    if (String(at || '') > group.at) group.at = String(at);
  };
  for (const item of value.items || []) if (item.type === 'local-proposal') here.add(item.id);
  for (const item of joined(value.items || [])) {
    // The proposal of a team belongs to the folders linked to it.
    const keys = item.projectKeys?.length ? item.projectKeys : [item.projectKey || 'local:' + item.projectId], key = keys.find(k => known.has(k)) || keys[0], project = known.get(key);
    if (away.has(key) || (!project && all.has(key)) || CLOSED.has(item.reviewStatus)) continue;
    const projectName = (project && project === space ? 'No project' : project?.title) || item.projectTitle || item.projectId || 'Project';
    if (item.type === 'local') {
      const reviews = (item.reviews || []).filter(r => !CLOSED.has(r.reviewStatus)), trees = Map.groupBy ? Map.groupBy(reviews, r => r.worktreeId || item.projectId) : reviews.reduce((map, r) => map.set(r.worktreeId || item.projectId, [...(map.get(r.worktreeId || item.projectId) || []), r]), new Map());
      for (const [tree, list] of trees) {
        const names = titlesOf(tree, list.map(r => r.revisionToken).join()), seen = new Map();
        const made = list.map(r => ({
          id: item.id + ':worktree:' + tree + ':file:' + r.path, token: r.revisionToken, kind: 'file', project: key, projectName, tree, path: r.path, title: nameOf(r.path, names?.get(r.path) || ''), place: folderOf(r.path),
          flag: flagOf(r), removed: isRemoval(r), stuck: r.reviewStatus === 'needs_changes', url: reviewUrl(tree, r.path),
        }));
        for (const row of made) seen.set(row.place + '\n' + row.title, (seen.get(row.place + '\n' + row.title) || 0) + 1);
        for (const row of made) {
          if (seen.get(row.place + '\n' + row.title) > 1) row.title += ' · ' + row.path.split('/').pop();
          add(row, project, item.updatedAt);
        }
      }
      continue;
    }
    if (isAsset(item)) {
      const path = item.assetPath, note = NOTEBOOK.test(path);
      add({ id: item.id, token: item.revisionToken, kind: 'file', project: key, projectName, tree: item.projectId, path, title: note && notesIn(item.projectId).find(one => one.path === path)?.title || nameOf(path), place: note ? 'Notebooks' : folderOf(path), flag: { added: 'New file', deleted: 'Deleted' }[item.changeKind] || '', removed: false, stuck: false, url: reviewUrl(item.projectId, path) }, project, item.updatedAt);
      continue;
    }
    const shared = !item.type.startsWith('local-'), seen = project && proposalsOf(project).find(p => p.id === item.id);
    const files = item.fileCount ?? item.files?.length ?? 0, settled = (item.parts || [item]).reduce((n, p) => n + (Array.isArray(p.settledFiles) ? p.settledFiles.length : 0), 0);
    add({
      id: item.id, token: item.revisionToken || item.head || '', kind: 'proposal', shared, project: key, projectName, tree: project?.id || item.projectId || '', title: (item.names ? projectName : item.title) || 'Proposal', under: item.names ? namesOf(item.names) : '', parts: item.parts?.map(p => ({ id: p.id, token: p.revisionToken || '' })), files, from: shared ? 'Shared' : item.names ? 'From agents' : 'From an agent',
      stuck: item.reviewStatus === 'needs_changes', flag: item.reviewStatus === 'needs_changes' ? 'Changes requested' : '', left: !settled ? 0 : shared ? Math.max(0, files - settled) : files, begun: settled > 0 || item.reviewStatus === 'in_review',
      url: item.url || seen?.url || href({ view: 'proposal', project: item.projectId, proposal: item.branch, repositoryId: item.repositoryId, proposalHead: item.head }),
    }, project, item.updatedAt);
  }
  for (const id of gone.keys()) if (!here.has(id)) gone.delete(id);
  return {
    rows, snoozed, proposals: rows.filter(r => r.kind === 'proposal'),
    groups: [...groups.values()].sort((a, b) => (a.rank === b.rank ? 0 : a.rank - b.rank) || b.at.localeCompare(a.at) || a.name.localeCompare(b.name, 'en')),
  };
}
// ---------- The review under way: this tab keeps it, one project at a time ----------
const SERIES = 'context-room:juice-review:v1';
export const isDone = result => result === 'accepted' || result === 'changes';
export const series = {
  read() { try { const flow = JSON.parse(sessionStorage.getItem(SERIES)); return flow?.items?.length && flow.results ? flow : null; } catch { return null; } },
  write(flow) { try { sessionStorage.setItem(SERIES, JSON.stringify(flow)); } catch { /* storage refused: the review goes on without a memory */ } },
};
/** Where « Enter review » of a project leads: its first file, or the place where the review was left. */
export function entry(group, text = 'Enter review') {
  const kept = series.read(), flow = kept?.alone ? null : kept, done = flow?.project === group.key ? Object.values(flow.results).filter(isDone).length : 0;
  const waits = flow?.project === group.key && Object.keys(flow.results).length ? flow.items.map(i => group.rows.find(r => r.id === i.id && !isDone(flow.results[i.id]))).filter(Boolean) : [];
  const first = waits.find(r => flow.results[r.id] !== 'later') || waits[0], total = Math.max(flow?.total || 0, done + group.rows.length);
  return enter((first || group.rows[0]).url, group.name, first ? 'Continue · ' + Math.min(done + 1, total) + ' of ' + total : text);
}
// A decision that could not leave before the page closed is checked here too.
try { if (localStorage.getItem('context-room:review-flow-outbox:v1')) import('./relecture.js').catch(() => {}); } catch { /* storage refused */ }

/** The list is complete only when every readable project gave its answer. */
export function doubts() {
  const value = hub.value, open = projects().filter(p => p.available !== false && p.root && p.mode !== 'shared');
  return {
    checking: open.some(p => p.localReviewCount === null && !p.localReviewError),
    unread: [...open.filter(p => p.localReviewError).map(p => p.title), ...(value?.repositoryErrors || []).map(e => {
      const names = projects().filter(p => p.shared && (p.shared.repositoryId === e.repositoryId || p.shared.repository === e.repository)).map(p => p.title);
      return names.length ? names.join(', ') : 'a shared repository';
    })],
  };
}

// ---------- Since your last visit: same memory and same rules as the classic page ----------
const VISIT = 'context-room:last-visit:v2';
const isVisit = v => v && Number.isFinite(Date.parse(v.at)) && Array.isArray(v.covered) && Array.isArray(v.reviews);
let visit = null;
function lastVisit() {
  if (visit) return visit.value;
  let value = remember('visit');
  if (value === null) {
    try { value = JSON.parse(localStorage.getItem(VISIT) || 'null'); } catch { value = null; }
    value = isVisit(value) ? value : false;
    remember('visit', value);
  }
  visit = { value: isVisit(value) ? value : null };
  return visit.value;
}
function covered() {
  const value = hub.value;
  if (!value) return new Set();
  const shared = !(value.repositoryErrors || []).length && (value.sharedRepositories || []).every(r => r.status?.online === true);
  return new Set(value.projects.filter(p => p.available !== false && !p.localReviewError && Number.isInteger(p.localReviewCount) && (p.worktrees || []).every(t => t.available === false || Number.isInteger(t.localReviewCount)) && (shared || (!p.shared && p.mode !== 'shared'))).map(keyOf));
}
function pendingIn(keys) {
  const { rows, snoozed } = queue();
  return [...rows, ...snoozed].filter(r => keys.has(r.project)).flatMap(r => partsOf(r).map(p => [p.id, p.token, r.project]));
}
export function sinceVisit() {
  const before = lastVisit();
  if (!before) return '';
  const now = covered(), both = new Set(before.covered.filter(key => now.has(key)));
  if (!both.size) return '';
  const then = new Map(before.reviews.filter(([, , key]) => both.has(key)).map(([id, token]) => [id, token])), current = pendingIn(both), where = new Map();
  const names = new Map(hub.value.projects.map(p => [keyOf(p), p.title || p.id]));
  let added = 0, updated = 0;
  for (const [id, token, key] of current) {
    if (!then.has(id)) added++; else if (then.get(id) !== token) updated++; else continue;
    where.set(names.get(key), (where.get(names.get(key)) || 0) + 1);
  }
  const ids = new Set(current.map(([id]) => id)), settled = [...then.keys()].filter(id => !ids.has(id)).length;
  if (!added && !updated && !settled) return 'Since your last visit: no new change.';
  const top = [...where].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([name, n]) => name + ' ' + n).join(', ');
  return 'Since your last visit: ' + [added ? plural(added, 'new review') : '', updated ? updated + ' updated' : '', settled ? settled + ' no longer pending' : ''].filter(Boolean).join(' · ') + (top ? ' (' + top + (where.size > 3 ? ', …' : '') + ')' : '') + '.';
}
addEventListener('pagehide', () => {
  const now = covered();
  if (!now.size) return;
  let before = null;
  try { before = JSON.parse(localStorage.getItem(VISIT) || 'null'); } catch { /* unreadable: start again */ }
  before = isVisit(before) ? before : { covered: [], reviews: [] };
  const kept = before.covered.filter(key => !now.has(key)), reviews = [...pendingIn(now), ...before.reviews.filter(([, , key]) => kept.includes(key))];
  if (reviews.length > 5000) return;
  try { localStorage.setItem(VISIT, JSON.stringify({ at: new Date().toISOString(), covered: [...now, ...kept], reviews })); } catch { /* storage refused */ }
});

// ---------- Shared drawing ----------
const svg = (size, width, inside, name = '') => '<svg' + (name ? ' class="' + name + '"' : '') + ' width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + width + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inside + '</svg>';
export const LOUPE = svg(15, 1.75, '<circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.2" y2="16.2"/>');
const TICK = svg(11, 3, '<polyline points="20 6 9 17 4 12"/>'), DASH = svg(11, 3, '<line x1="5" y1="12" x2="19" y2="12"/>');
export const tick = on => '<span class="check' + (on === 'part' ? ' is-part' : on ? ' is-on' : '') + '">' + (on === 'part' ? DASH : TICK) + '</span>';
export const enter = (url, label, text = 'Enter review') => '<a class="enter-review-btn" href="' + esc(url) + '" aria-label="' + esc(text + ': ' + label) + '"><span>' + text + '</span><span class="arrow" aria-hidden="true">→</span></a>';
export const pill = n => '<span class="pending-count-pill">' + n + '</span>';
const subOf = r => (r.under || r.projectName) + ' · ' + (r.left ? plural(r.left, 'file') + ' left' : plural(r.files, 'file')) + ' · ' + r.from + (r.flag ? ' · ' + r.flag : '');
export const proposalBlock = list => !list.length ? '' : '<div class="proposal-block"><div class="section-head"><h2 class="section-label">Proposals</h2><span class="section-meta">' + list.length + ' awaiting review</span></div><div class="review-group">'
  + list.map(r => '<div class="review-group-head is-collapsed proposal-row" data-item="' + esc(r.id) + '"><a class="review-group-left" href="' + esc(r.url) + '">' + pill(r.files) + '<span class="project-main"><span class="review-group-name">' + esc(r.title) + '</span><span class="proposal-sub">' + esc(subOf(r)) + '</span></span></a>' + enter(r.url, r.title, r.begun ? 'Continue' : 'Enter review') + '</div>').join('') + '</div></div>';
export const optionsMenu = snoozed => '<button type="button" class="more-btn" data-act="options" data-key="options" aria-label="Review options" aria-haspopup="menu" aria-expanded="false">⋯</button><div class="menu-popover align-right" id="reviewMenu" role="menu" aria-label="Review options">'
  + '<button type="button" class="menu-item" role="menuitem" data-act="decisions">Recent decisions</button><button type="button" class="menu-item" role="menuitem" data-act="snoozed"><span>Snoozed</span><span class="menu-check" style="width:auto;color:var(--ink-muted)">' + (snoozed || '') + '</span></button><button type="button" class="menu-item" role="menuitem" data-act="cleanup">Clean up older changes</button></div>';
export const ALL_CLEAR = '<div class="all-clear-card">' + svg(18, 2.2, '<polyline points="20 6 9 17 4 12"/>', 'all-clear-icon') + '<div><div class="all-clear-title">All changes reviewed</div><div class="all-clear-sub">New changes will appear here.</div></div></div>';
export const waitingCard = text => '<div class="loading-card" role="status"><div class="loading-head"><span class="spinner"></span><span>' + text + '</span></div>' + [[46, 16], [36, 12], [52, 14]].map(([a, b]) => '<div class="skeleton-row"><div class="skeleton-bar" style="width:' + a + '%"></div><div class="skeleton-bar" style="width:' + b + '%"></div></div>').join('') + '</div>';
export const notice = (title, sub, actions = '') => '<div class="notice" role="status"><div><div class="notice-title">' + title + '</div>' + (sub ? '<div class="notice-sub">' + sub + '</div>' : '') + '</div>' + (actions ? '<div class="notice-actions">' + actions + '</div>' : '') + '</div>';
export const unreachable = () => notice('Context Room could not be read', esc(hub.error.message), '<button type="button" class="quiet-btn" data-act="again" data-key="again">Try again</button>');
export const incomplete = unread => unread.length ? notice('This list may be incomplete', esc(unread.slice(0, 3).join(', ') + (unread.length > 3 ? ' and ' + (unread.length - 3) + ' more' : '')) + ' could not be checked.', '<button type="button" class="quiet-btn" data-act="check" data-key="check">Check again</button>') : '';
