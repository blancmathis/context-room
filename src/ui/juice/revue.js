/** Juice — what waits for review: one model, drawn by the start page and by the full list. */
import { CLOSED, NOTEBOOK, awayUntil, docsOf, emit, esc, folderOf, gone, hub, isAsset, joined, keyOf, known, nameOf, namesOf, plural, projects, remember, reviewUrl, spaceOf, sure, tokenOf } from './socle.js';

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
    // The same list as the project page: one request for both. When it cannot be read, the names stay.
    const own = docsOf(id), read = own.known || !own.files ? own.first : own.load();
    void read.then(() => { if (own.files) entry.names = namesIn(own.files); emit(); })
      .finally(() => { reading--; pump(); });
  }
}
const namesIn = files => files && new Map(files.map(file => [file.path, file.title]));
function titlesOf(id, versions) {
  let entry = titles.get(id);
  if (!entry) titles.set(id, entry = { names: namesIn(known('docs ' + id)), versions: '' });
  if (entry.versions !== versions) { entry.versions = versions; if (!line.includes(id)) line.push(id); pump(); }
  return entry.names;
}

// ---------- The queue ----------
/** What the server knows of a row: one review, or each subject of the proposal of a project. */
export const partsOf = r => r.parts || [r];
/** Removed in Git, not renamed, no conflict: these can be confirmed together. */
const isRemoval = r => r.batchDeletion === true || r.resourceState === 'absent' && !r.oldPath && /D/.test(r.gitStatus || '') && !/U|DD|AA/.test(r.gitStatus);
const flagOf = r => r.reviewStatus === 'needs_changes' ? 'Changes requested' : r.resourceState === 'absent' ? 'Deleted' : r.oldPath ? 'Renamed' : r.reviewReason === 'added' ? 'New file' : r.reviewReason === 'dependency-changed' ? 'Dependency changed' : '';
/** Files by project, proposals, and what is snoozed. Hidden projects and the Hub's own folder stay out. */
export function queue() {
  const value = hub.value;
  if (!value) return { rows: [], proposals: [], groups: [], snoozed: [] };
  const space = spaceOf(), known = new Map([...projects({ hidden: true }), space].filter(Boolean).map(p => [keyOf(p), p])), all = new Map(value.projects.map(p => [keyOf(p), p]));
  const away = new Set(value.attention?.hiddenProjects || []);
  const rows = [], snoozed = [], groups = new Map(), here = new Set();
  const add = (row, project, at) => {
    here.add(row.id);
    if (gone.get(row.id) === row.token) return;
    // What agents of this device ask for comes back whole: with its first subject that is due, or with a new one.
    const until = partsOf(row).map(({ id, token }) => awayUntil({ id, revisionToken: token })).sort()[0];
    if (until) { snoozed.push({ ...row, until }); return; }
    rows.push(row);
    if (row.kind !== 'file') return;
    if (!groups.has(row.project)) groups.set(row.project, { key: row.project, name: row.projectName, tree: project?.id || row.tree, rows: [], at: '' , rank: Number.isInteger(project?.priorityRank) ? project.priorityRank : Infinity });
    const group = groups.get(row.project);
    group.rows.push(row);
    if (String(at || '') > group.at) group.at = String(at);
  };
  for (const item of value.items || []) if (item.type === 'local-proposal' || item.type === 'shared') here.add(item.id);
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
    // The list of a team keeps its decided files; the one of an agent has only what waits.
    const settledIn = list => list.reduce((n, p) => n + (Array.isArray(p.settledFiles) ? p.settledFiles.length : 0), 0), files = item.fileCount ?? item.files?.length ?? 0, settled = settledIn(item.parts);
    add({
      id: item.id, token: tokenOf(item), kind: 'proposal', shared: item.team, project: key, projectName, tree: project?.id || item.projectId || '', title: (item.names ? projectName : item.title) || 'Proposal', under: item.names ? namesOf(item.names) : '', parts: item.parts.map(p => ({ id: p.id, token: tokenOf(p), title: p.title })), files, from: item.from,
      stuck: item.reviewStatus === 'needs_changes', flag: item.reviewStatus === 'needs_changes' ? 'Changes requested' : '', left: settled ? Math.max(0, files - settledIn(item.parts.filter(p => p.type === 'shared'))) : 0, begun: settled > 0 || item.reviewStatus === 'in_review',
      url: item.url,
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
/** Before 2026-12-25 this page kept the version of a branch without its first word. */
const bare = token => String(token).replace('shared:', '');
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
  if (!value || !sure()) return new Set();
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
  // The place of the sentence, until the Hub has said what waits now.
  if (hub.value && !sure()) return before.covered.length ? '\u00a0' : '';
  const now = covered(), both = new Set(before.covered.filter(key => now.has(key)));
  if (!both.size) return '';
  const then = new Map(before.reviews.filter(([, , key]) => both.has(key)).map(([id, token]) => [id, bare(token)])), current = pendingIn(both), where = new Map();
  const names = new Map(hub.value.projects.map(p => [keyOf(p), p.title || p.id]));
  let added = 0, updated = 0;
  for (const [id, token, key] of current) {
    if (!then.has(id)) added++; else if (then.get(id) !== bare(token)) updated++; else continue;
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
export const svg = (size, width, inside, name = '') => '<svg' + (name ? ' class="' + name + '"' : '') + ' width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + width + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inside + '</svg>';
const TICK = svg(11, 3, '<polyline points="20 6 9 17 4 12"/>'), DASH = svg(11, 3, '<line x1="5" y1="12" x2="19" y2="12"/>');
export const tick = on => '<span class="check' + (on === 'part' ? ' is-part' : on ? ' is-on' : '') + '">' + (on === 'part' ? DASH : TICK) + '</span>';
