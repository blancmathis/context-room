/** Juice — base of the new page: addresses, API, data, live events, keyboard, menus, theme and touch.
 * Every screen is a module with mount(box), update(), unmount(), and optional find() and escape(). */
import { documentLabel, folderLabel } from '/assets/document-library.mjs';
import { contextHubProjectSharedRecovery } from '/assets/ui/shared-recovery.mjs';

const root = document.documentElement;
export const $ = (selector, box = document) => box.querySelector(selector);
export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
export const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
const stored = {
  get(key, box = sessionStorage) { try { return box.getItem(key) || ''; } catch { return ''; } },
  set(key, value, box = sessionStorage) { try { box.setItem(key, value); } catch { /* private window */ } },
};
/** The window title; the same one is not written again. */
export const titled = text => { if (document.title !== text) document.title = text; };

// ---------- The last known lists: on screen at once after a reload, then read again ----------
// Names and states only, never the text of a document, and only on the computer itself: not on a linked device.
export const HERE = /^(?:127\.0\.0\.1|localhost)$/.test(location.hostname) && !globalThis.ContextRoomNativeOwner && !$('meta[name="context-room-browser-device"]')?.content;
export const KNOWN = 'context-room:known:1:', learned = new Map();
/** Written before each list: one that is damaged, or that another version of this page wrote, is not the same any more. */
export function sumOf(text) { let sum = 0; for (let i = 0; i < text.length; i++) sum = Math.imul(sum ^ text.charCodeAt(i), 16777619); return (sum >>> 0).toString(36).padStart(8, '.'); }
/** liste.js, once the page is complete: it writes these lists, and reads the next ones in advance. */
let lists = null;
const listing = () => import('./liste.js').then(module => lists = module);
export function known(name) {
  if (!HERE) return null;
  try {
    const kept = localStorage.getItem(KNOWN + name), text = kept?.slice(8);
    if (kept && sumOf(text) === kept.slice(0, 8)) return JSON.parse(text);
    if (kept) localStorage.removeItem(KNOWN + name);
  } catch { /* storage refused */ }
  return null;
}
/** The lists of another Hub, seen before at this address: nothing of them stays. */
function forget() { try { for (const key of Object.keys(localStorage)) if (key.startsWith(KNOWN)) localStorage.removeItem(key); } catch { /* storage refused */ } }
/** Written when nothing else happens: the page never waits for it. */
export function learn(name, value) { if (HERE) { learned.set(name, value); lists?.keep(); } }
/** Small per-tab memory (folds, sort): never project data. */
export function remember(key, value) {
  if (value !== undefined) return stored.set('context-room:juice:' + key, JSON.stringify(value));
  try { return JSON.parse(stored.get('context-room:juice:' + key) || 'null'); } catch { return null; }
}

// ---------- The only two globals: the tablet application reads them ----------
window.state = { ownerMutationNonce: $('meta[name="context-room-owner-nonce"]')?.content || '' };
window.openContextRoomNativeConversation = target => import('./tablette.js').then(module => module.openNative(target), () => { notLoaded(); throw new Error('The conversation did not load. Open it again.'); });

// ---------- Addresses ----------
const WORKSPACE = /^[A-Za-z0-9_-]{8,120}$/;
export const workspaceId = [new URLSearchParams(location.search).get('workspace') || '', stored.get('context-room:workspace-id')]
  .find(id => WORKSPACE.test(id)) || crypto.randomUUID();
stored.set('context-room:workspace-id', workspaceId);
export function place() {
  const q = new URLSearchParams(location.search);
  const at = { view: q.get('view') || (q.get('settings') ? 'settings' : 'hub') };
  for (const name of ['project', 'file', 'proposal', 'settings', 'review', 'agent', 'section', 'skill', 'repositoryId', 'proposalHead']) at[name] = q.get(name) || '';
  return at;
}
function address(base, next) {
  const q = new URLSearchParams({ ...base, hub: '1' });
  q.set('workspace', next.workspace || workspaceId);
  for (const [name, value] of Object.entries(next)) if (name !== 'workspace' && value) q.set(name, value);
  if (next.project && !next.view) q.set('view', 'hub');
  return '/?' + q;
}
/** Address inside the new page. */
export const href = (next = {}) => address({}, next);
/** Same place in the classic page, for what the new page does not show yet. The next place opens here again. */
export const classic = (next = {}) => address({ ui: 'visit' }, next);
/** Only the classic page draws these: the same places as in startPage (page.mjs). */
const elsewhere = q => ['graph', 'codex-prompts'].includes(q.get('view')) || q.get('view') === 'settings' && /^(?:codex-prompts|advanced-extensions)$/.test(q.get('settings') || '');
/** A drawing sheet: it has its own screen. */
export const NOTEBOOK = /\.crnb$/i;
/** The files a conversation can be about, as on the server (assistant_sources.mjs). */
export const TALKS = /\.(?:md|markdown|txt|html?)$/i;
/** Not text, and reviewed all the same: the two versions are shown side by side. */
export const ASSET = /\.(?:png|jpe?g|gif|webp|avif|svg|pdf|docx|xlsx|pptx)$/i;
export const docUrl = (project, file) => href({ project, view: 'file', file });
export const reviewUrl = (project, file) => href({ project, view: 'file', file, review: 1 });
export const isJuice = ({ origin, pathname, searchParams: q }) => origin === location.origin && pathname === '/' && q.get('hub') === '1' && (q.get('ui') || 'juice') === 'juice' && !elsewhere(q)
  && (['', 'hub', 'changes', 'settings', 'agents', 'file'].includes(q.get('view') || '') || q.get('view') === 'proposal' && Boolean(q.get('proposal')));
/** The first address of a window, with the names this page uses. Links of the classic page, of the agents and old favourites stay good. */
function arrival(url) {
  const q = url.searchParams, view = q.get('view') || '', was = { search: q.get('search'), filters: [q.get('folder')], create: view === 'new-doc' };
  q.delete('ui'); q.set('hub', '1');
  if (elsewhere(q)) return null;
  if (view === 'project-manager') { q.set('view', 'settings'); q.set('settings', 'projects'); }
  if (view === 'diff') q.set('view', 'file');
  if (view === 'explorer' && !q.get('project')) q.set('project', (q.get('explorerProject') || '').replace('local:', ''));
  if (!isJuice(url) || !q.get('file') && q.get('view') === 'file') q.set('view', 'hub');
  for (const name of [...q.keys()]) if (/^(search|folder|explorer.*)$/.test(name)) q.delete(name);
  return was;
}

// ---------- API ----------
const wait = ms => new Promise(done => setTimeout(done, ms));
let hubProject = '';
/** The questions on their way. What is slow and not needed to read the page waits for them (`max` ms at most): the Hub answers one after the other. */
let underWay = 0;
export async function calm(max) { const end = Date.now() + max; do await wait(40); while (underWay && Date.now() < end); }
export async function api(path, options) { underWay++; try { return await ask(path, options); } finally { underWay--; } }
async function ask(path, { method = 'GET', body, project = '', room = '', signal, keepalive, headers: more } = {}) {
  const read = method === 'GET';
  for (let tried = 1, busy = 1; ;) {
    const headers = { ...more };
    // `room`: the review of a team's proposal answers as a project of its own.
    if (room || hubProject) headers['x-context-room-project'] = room || hubProject;
    if (project && !project.startsWith('shared:')) headers['x-context-room-target-project'] = project;
    if (!read) headers['x-context-room-owner-nonce'] = window.state.ownerMutationNonce;
    if (body) headers['content-type'] = 'application/json';
    let response, answer;
    try {
      response = await fetch(path, { method, headers, body: body && (typeof body === 'string' ? body : JSON.stringify(body)), signal, keepalive, cache: 'no-store' });
      // A read that arrives cut is a read that failed, not an empty answer.
      answer = await response.json().catch(error => { if (read && response.ok) throw error; return {}; });
    }
    catch (error) {
      if (error.name === 'AbortError' || !read || tried >= 3) throw error;
      await wait(180 * tried++);
      continue;
    }
    if (!hubProject && !room) hubProject = response.headers.get('x-context-room-project') || '';
    if (response.ok) return answer;
    if (answer.code === 'context_hub_registry_busy' && busy <= 4) { await wait(1000 * busy++); continue; }
    if (/^context_room_project_(changed|identity_required)$/.test(answer.code) && read && !room && tried < 3) { hubProject = ''; tried++; continue; }
    throw Object.assign(new Error(answer.error || answer.message || 'Context Room answered ' + response.status + '.'), { status: response.status, code: answer.code || '', details: answer });
  }
}

/** A read shared by all those who ask it at the same moment. One made in advance (liste.js) serves once, when it is young. After a change on this device a question is a new one. */
export const asking = new Map(), early = new Map();
export function once(path, project = '') {
  const key = project + ' ' + path, ready = early.get(key);
  if (ready) { early.delete(key); if (!ready.done || Date.now() - ready.at < 10_000) return ready.answer.catch(() => once(path, project)); }
  if (!asking.has(key)) { const one = api(path, { project }).finally(() => { if (asking.get(key) === one) asking.delete(key); }); asking.set(key, one); }
  return asking.get(key);
}

// ---------- Data shared by the sidebar, « Go to » and the screens ----------
/** `known`: the list of the last visit, the Hub has not answered yet; `short`: some counts are those of before, the Hub counts again. Nothing is decided on them. */
export const hub = { value: null, error: null, known: false, short: false };
export const sure = () => Boolean(hub.value) && !hub.known && !hub.short;
const docs = new Map(), listeners = new Set();
export const onData = listener => { listeners.add(listener); return () => listeners.delete(listener); };
export const emit = () => { listeners.forEach(listener => listener()); hold(); };
/** While the list on screen is not confirmed, its buttons that decide do nothing. A file under review has its own check. */
const HOLDS = /^(?:accept|reject|trust|undo|restore|dismiss|confirm|cleanup|snooze|snooze-one|snoozed|decisions|watch|unwatch|watch-folder|delete)$/, decides = ({ dataset: d }) => Boolean(d && (HOLDS.test(d.act) || d.removal || d.confirm));
const holding = () => !sure() && ['accueil', 'changements', 'projet'].includes(screenName);
let held = false;
function hold() {
  const now = holding();
  if (!now && !held) return;
  held = now;
  for (const button of $('#main').querySelectorAll('button')) {
    if (!decides(button)) continue;
    if (now && !button.disabled) { button.disabled = true; button.dataset.held = ''; }
    else if (!now && 'held' in button.dataset) { button.disabled = false; delete button.dataset.held; }
  }
}
/** One request at a time; a call made while one runs asks for one more. */
function single(work) {
  let running = null, again = false;
  return () => {
    if (running) { again = true; return running; }
    running = (async () => { do { again = false; await work(); } while (again); })().finally(() => { running = null; });
    return running;
  };
}
let unread = 0, unreadTimer = 0;
export const refreshHub = single(async () => {
  let counting = false;
  try {
    const value = await api('/api/context-hub', { headers: { 'x-context-room-hub-view': 'juice' } }), other = hub.known && hubProject && known('of') !== hubProject;
    // Hydrate project.localReviews from local items so the wire payload sends each pending file once.
    const reviewsByProject = new Map((value.items || []).filter(item => item.type === 'local' && Array.isArray(item.reviews)).map(item => [item.projectKey, item.reviews]));
    for (const p of value.projects || []) if (!p.localReviews) p.localReviews = reviewsByProject.get(keyOf(p)) || [];
    counting = value.projects.some(p => p.available && p.localReviewCount === null);
    hub.short = counting && unread < 10 && (hub.known || hub.short) ? await listing().then(module => module.fill(value, hub.value), () => false) : false;
    if (other) { forget(); reloadWhenFree(); }
    hub.value = value; hub.known = false; hub.error = null;
    if (hubProject) learn('of', hubProject);
    learn('hub', value);
  } catch (error) {
    hub.error = error;
    // The Hub refused, or does not answer: that is what the page says, not the list of the last visit.
    if (hub.known) { hub.value = null; hub.known = false; }
  }
  tellLine();
  emit();
  // A count that is not known yet arrives a little later: ask again, more and more slowly.
  clearTimeout(unreadTimer);
  if (!counting) unread = 0;
  else if (unread < 10) unreadTimer = setTimeout(refreshHub, Math.min(30_000, 1000 * 2 ** unread++));
});
/** Asks the Hub until its answer is younger than this moment: it reads the projects again thirty seconds after the last time, at the latest. */
let late = 0;
export async function follow(since = Date.now(), turn = 0) {
  clearTimeout(late);
  await refreshHub();
  if (turn < 6 && Date.parse(hub.value?.freshness?.generatedAt || '') < since) late = setTimeout(follow, [2, 4, 8, 17, 5, 10][turn] * 1000, since, turn + 1);
}
export function docsOf(id) {
  let entry = docs.get(id);
  if (!entry) {
    // The list of the last visit first: `known` until the Hub has read the folder again.
    const last = known('docs ' + id);
    entry = { files: last, more: last && known('more ' + id), known: Boolean(last), error: null };
    entry.load = single(async () => {
      try {
        const { files = [], more = null } = await once('/api/context-hub/project-docs?projectId=' + encodeURIComponent(id));
        // `more`: the documents on the disk that the list does not hold.
        if (more || entry.more) learn('more ' + id, more);
        entry.files = files; entry.more = more; entry.known = false; entry.error = null;
        learn('docs ' + id, entry.files.map(({ path, title, updatedAt, watched }) => ({ path, title, updatedAt, watched })));
      }
      catch (error) {
        entry.error = error;
        if (entry.known) { entry.files = null; entry.known = false; }
        // The folder is not the one the Hub knows any more: only a younger answer of the Hub can say why.
        if (error.status === 409) void follow();
      }
      emit();
    });
    docs.set(id, entry);
    entry.first = entry.load();
  } else if (entry.stale) { entry.stale = false; entry.load(); }
  return entry;
}
const byName = (a, b) => a.localeCompare(b, 'en');
const isHost = p => p.space === 'notebooks' || p.title === 'Context Room Hub' || /\/\.context-room\/hub\/host$/.test(p.root || '');
/** Every project a human can open, in their own order, then by name. */
export function projects({ hidden = false } = {}) {
  const away = new Set(hub.value?.attention?.hiddenProjects || []);
  const rank = p => Number.isInteger(p.priorityRank) ? p.priorityRank : Infinity;
  return (hub.value?.projects || []).filter(p => !isHost(p) && (hidden || !away.has(p.projectKey || 'local:' + p.id)))
    .sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)) || byName(a.title || a.id, b.title || b.id));
}
export const keyOf = p => p.projectKey || 'local:' + p.id;
/** The place of the notes without a project: never shown as a project. */
export const spaceOf = () => (hub.value?.projects || []).find(p => p.space === 'notebooks');
export function projectAt(id) {
  const project = id && (hub.value?.projects || []).find(p => p.id === id || p.projectKey === id || p.worktrees?.some(w => w.id === id));
  if (!project) return null;
  const tree = project.worktrees?.find(w => w.id === id) || project.worktrees?.find(w => w.id === project.id) || project.worktrees?.[0]
    || { ...project, branch: project.worktree?.branch || '' };
  return { project, tree };
}
/** Same rule as the classic page: a Shared project without a local copy is not an error. */
export function problemOf(project, tree = project) {
  if (project.mode === 'shared' || !tree.root || tree.available !== false) return '';
  const why = tree.unavailableReason || 'Not available';
  return why === 'folder missing' || why.includes('(not reachable)') ? 'Folder not found' : why[0].toUpperCase() + why.slice(1);
}
/** What a row of the lists says: the folder is out of reach, or an update of the Shared project stopped halfway. */
export const troubleOf = project => problemOf(project) || (contextHubProjectSharedRecovery(project) ? 'Recovery required' : '');
export const isLocal = (project, tree) => Boolean(tree.root) && project.mode !== 'shared';
/** One project has one proposal: the subjects of the agents of this device in one folder, and those of the team. `proposalId`: one of its subjects, to open it there. */
export const proposalUrl = item => href({ view: 'proposal', project: item.projectId, proposal: item.type === 'shared' ? item.branch : item.proposalId || 'project', repositoryId: item.repositoryId, proposalHead: item.type === 'shared' ? item.head : '' });
/** The number beside a project: its files, its pictures, and its proposal, which counts once whatever the server counts in it. */
export const waitingIn = project => (project.localReviewCount || 0) + (hub.value?.items || []).filter(item => isAsset(item) && item.projectKey === keyOf(project)).length + proposalsOf(project).length;
/** Pictures, PDFs, office files and notebooks that wait in one folder: files of the review, not proposals. */
export const assetsOf = id => (hub.value?.items || []).filter(item => isAsset(item) && item.projectId === id);
export const isAsset = item => item.type === 'local-asset';
/** Decided a moment ago (id → version): hidden until the Hub says the same. */
export const gone = new Map();
export const isTeam = item => item.type === 'shared';
const local = item => item.type === 'local-proposal', isProposal = item => local(item) || isTeam(item);
/** The version of a proposal, as the server writes it down. */
export const tokenOf = item => item.revisionToken || (item.head ? 'shared:' + item.head : '');
const isGone = item => gone.get(item.id) === tokenOf(item);
/** When this version of a review comes back, '' when it is not snoozed. */
export function awayUntil(item) {
  const one = hub.value?.attention?.snoozes?.[item.id];
  return one?.revisionToken === tokenOf(item) && Date.parse(one.until) > Date.now() && one.until || '';
}
/** Nothing is left to decide in these. */
export const CLOSED = new Set(['clean', 'merged', 'unavailable']);
/** What a team shares outside its projects: each has its own line, and no folder. */
const SCOPES = /^(?:global|skills|instructions)$/;
const keysOf = item => item.projectKeys?.length ? item.projectKeys : [item.projectKey];
/** The project where the proposal of a team is read. Only the Hub says which folder is linked to it: never its name. */
export const homeOf = item => !SCOPES.test(item.projectId) && keysOf(item).map(key => hub.value?.projects?.find(p => keyOf(p) === key)).find(Boolean) || null;
/** The subjects of one project, as one item: `parts` are these subjects, `names` their titles when there are several. Those of a team go with the folder of `home`. */
// A file that two agents of this device hold counts once; each branch of a team counts its own.
// A snoozed branch of a team stands alone while something else waits in its proposal: its place (`at`) ends with its id.
export function joined(items, home) {
  const groups = new Map(), live = items.filter(item => !isGone(item) && !(isTeam(item) && CLOSED.has(item.reviewStatus))), folders = new Set(live.filter(local).map(item => item.projectId));
  const placeOf = item => {
    if (local(item)) return item.projectId + '\n';
    const at = home && !SCOPES.test(item.projectId) ? home : homeOf(item);
    return at ? ([at.id, ...(at.worktrees || []).map(w => w.id)].find(id => folders.has(id)) || at.id) + '\n' : item.projectId + '\n' + (item.repositoryId || '');
  };
  const awake = new Set(live.filter(item => isProposal(item) && !awayUntil(item)).map(placeOf));
  return live.flatMap(item => {
    if (!isProposal(item)) return item;
    let at = placeOf(item);
    if (isTeam(item) && awayUntil(item) && awake.has(at)) at += '\n' + item.id;
    const parts = groups.get(at);
    if (parts) { parts.push(item); return []; }
    groups.set(at, [item]);
    return at;
  }).map(at => {
    const parts = groups.get(at);
    if (!parts) return at;
    parts.sort((a, b) => isTeam(a) - isTeam(b));
    const [projectId, repositoryId, apart] = at.split('\n'), [item] = parts, team = parts.filter(isTeam), mine = parts.filter(local), url = proposalUrl(mine[0] || parts[1] ? { projectId, repositoryId } : { ...item, projectId }), one = { ...item, parts, at, apart, url, team: team.length > 0, from: [mine.length ? mine.length > 1 ? 'From agents' : 'From an agent' : '', team.length ? 'Shared' : ''].filter(Boolean).join(' · ') };
    if (!parts[1]) return one;
    return { ...one, projectKeys: [...new Set(parts.flatMap(keysOf))], id: 'proposals:' + url, title: item.projectTitle, names: parts.map(p => p.title || 'Proposal'), fileCount: new Set(mine.flatMap(p => p.files || [])).size + team.reduce((n, p) => n + (p.fileCount ?? p.files?.length ?? 0), 0), revisionToken: parts.map(p => p.id + tokenOf(p)).join(), reviewStatus: (parts.find(p => p.reviewStatus !== 'needs_changes') || item).reviewStatus };
  });
}
const waits = test => joined((hub.value?.items || []).filter(isProposal)).find(test) || null;
/** What waits in the proposal of one place: a folder, or what a team shares outside its projects. */
export const waitsAt = (project, repositoryId = '') => waits(one => one.at === project + '\n' + repositoryId);
/** The same, found by one branch of a team. */
export const waitsWith = (branch, repositoryId) => waits(one => one.parts.some(p => p.branch === branch && (!repositoryId || p.repositoryId === repositoryId)));
/** « Retry rules, Release notes + 2 ». */
export const namesOf = names => names.slice(0, 2).join(', ') + (names.length > 2 ? ' + ' + (names.length - 2) : '');
export function proposalsOf(project) {
  return joined((hub.value?.items || []).filter(item => isProposal(item) && (keysOf(item)[0] ? keysOf(item).includes(keyOf(project)) : item.projectId === project.id)), project).filter(one => !one.apart)
    .map(({ id, title, names, files, fileCount, from, url }) => ({ id, title: (names ? project.title : title) || 'Proposal', names, files: fileCount ?? files?.length ?? 0, from, url }));
}
const INSTRUCTIONS = /^(?:AGENTS|CLAUDE|SKILL)(?:\.[\w-]+)*\.md$/i;
const leaf = path => path.slice(path.lastIndexOf('/') + 1);
/** Same name everywhere for one document. */
export const nameOf = (path, title = '') => INSTRUCTIONS.test(leaf(path)) ? leaf(path) : documentLabel(path, title);
export const folderOf = path => path.includes('/') ? folderLabel(path.slice(0, path.lastIndexOf('/'))) || path.slice(0, path.lastIndexOf('/')) : 'Project folder';
/** Documents ready to show: name, folder, waiting and watched marks. */
export function docList({ project, tree }) {
  const files = docsOf(tree.id).files;
  if (!files) return null;
  const waiting = new Set((project.localReviews || []).filter(r => !r.worktreeId || r.worktreeId === tree.id).map(r => r.path));
  const list = files.map(file => {
    const folder = file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : '';
    return { path: file.path, title: INSTRUCTIONS.test(leaf(file.path)) ? leaf(file.path) : documentLabel(file.path, file.title), folder,
      place: folder ? folderLabel(folder) || folder : 'Project folder', at: file.updatedAt, watched: file.watched !== false, pending: waiting.has(file.path) };
  });
  const seen = new Map();
  for (const doc of list) seen.set(doc.folder + '\n' + doc.title, (seen.get(doc.folder + '\n' + doc.title) || 0) + 1);
  for (const doc of list) if (seen.get(doc.folder + '\n' + doc.title) > 1) doc.title += ' · ' + leaf(doc.path);
  return list;
}
/** The reading order of a project, when it has an index. */
export const orderIn = value => value.index ? (value.sequence || []).map(step => step.path) : null;
/** Folders on the disk, one level at a time. */
export const foldersIn = async (id, path = '') => ((await api('/api/context-hub/project-explorer?' + new URLSearchParams({ projectId: id, path }))).entries || []).filter(entry => entry.type === 'directory').map(entry => entry.path);
/** The document that was just created here: the reader opens it ready to write, once. */
export const fresh = { id: '', file: '', hash: '' };
/** Folders by name, the files at the top of the project last. */
export function byFolder(list) {
  const groups = new Map();
  for (const doc of list) groups.has(doc.folder) ? groups.get(doc.folder).docs.push(doc) : groups.set(doc.folder, { folder: doc.folder, name: doc.place, docs: [doc] });
  return [...groups.values()].sort((a, b) => !a.folder - !b.folder || byName(a.name, b.name));
}
export function when(iso) {
  const at = new Date(iso), seconds = (Date.now() - at) / 1000;
  if (!iso || isNaN(at)) return '';
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return Math.floor(seconds / 60) + ' min ago';
  const midnight = new Date().setHours(0, 0, 0, 0);
  if (at >= midnight) return Math.floor(seconds / 3600) + ' h ago';
  if (at >= midnight - 86_400_000) return 'Yesterday';
  return at.getDate() + ' ' + at.toLocaleString('en', { month: 'short' }) + (at.getFullYear() === new Date().getFullYear() ? '' : ' ' + at.getFullYear());
}

// ---------- Drawing: same text, nothing happens; an open menu or the focus never disappears ----------
const drawn = new WeakMap(), later = new Map();
export function paint(box, html) {
  if (drawn.get(box) === html) { later.delete(box); return; }
  if (menu && box.contains(menu.button)) { later.set(box, html); return; }
  const active = box.getRootNode().activeElement, key = active && box.contains(active) ? active.dataset.key : '';
  box.innerHTML = html;
  drawn.set(box, html);
  if (key) $('[data-key="' + CSS.escape(key) + '"]', box)?.focus({ preventScroll: true });
  hold();
}

const DECIDES = /^(?:accept|reject|later|passage|next)$/;
/** A button or a link that is drawn again between the press and the release gets no click from the browser: the new one, same `name` (or same address) and same place, takes it. A decision never does. */
export function keepClicks(doc, name = 'key') {
  let down = null;
  // A link of a page under review leads nowhere: only our own links count.
  const mark = node => node.dataset?.[name] || name === 'key' && node.localName === 'a' && node.getAttribute('href');
  doc.addEventListener('pointerdown', event => { const node = event.button ? null : event.composedPath().find(mark); down = node && { node, root: node.getRootNode(), url: location.href }; }, true);
  doc.addEventListener('pointercancel', () => { down = null; }, true);
  doc.addEventListener('pointerup', event => {
    const was = down;
    down = null;
    if (!was || was.node.isConnected || was.url !== location.href || event.metaKey || event.ctrlKey || event.shiftKey || DECIDES.test(was.node.dataset.act)) return;
    let now = was.root.elementFromPoint?.(event.clientX, event.clientY);
    while (now && !mark(now)) now = now.parentElement;
    if (now && mark(now) === mark(was.node)) now.click();
  }, true);
}

// ---------- Menus ----------
let menu = null;
export const menuOpen = () => Boolean(menu);
export function openMenu(button, box) {
  const same = menu?.box === box && menu.button === button;
  closeMenu();
  if (same) return;
  menu = { button, box };
  box.classList.add('is-open');
  button.setAttribute('aria-expanded', 'true');
  hold();
  seenIn(box)[0]?.focus({ preventScroll: true });
}
const seenIn = box => [...box.querySelectorAll('.menu-item')].filter(item => item.getClientRects().length);
export function closeMenu({ focus = false } = {}) {
  if (!menu) return;
  const { button, box } = menu;
  menu = null;
  box.classList.remove('is-open');
  button.setAttribute('aria-expanded', 'false');
  if (focus) button.focus({ preventScroll: true });
  const waiting = [...later];
  later.clear();
  waiting.forEach(([target, html]) => paint(target, html));
}
function menuKeys(event) {
  const items = seenIn(menu.box), at = items.indexOf(menu.box.getRootNode().activeElement);
  const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? items.length - 1 : at - 1, Home: 0, End: items.length - 1 }[event.key];
  if (event.key === 'Escape') closeMenu({ focus: true });
  else if (to !== undefined) items[(to + items.length) % items.length]?.focus();
  else { if (event.key === 'Tab') closeMenu({ focus: true }); return; }
  event.preventDefault();
}

// ---------- Messages ----------
let toastTimer = 0;
/** A long sentence, a reason for example, stays long enough to be read. */
export function toast(text) {
  const box = $('#toast');
  box.textContent = text;
  box.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('is-visible'), Math.max(2600, text.length * 70));
}
export async function copy(text, said) {
  try { await navigator.clipboard.writeText(text); toast(said); } catch { toast('Copy is not allowed here: ' + text); }
}

// ---------- Screens and history ----------
const SCREENS = { reglages: () => import('./reglages.js'), projet: () => import('./projet.js'), lecture: () => import('./lecture.js'), accueil: () => import('./accueil.js'), changements: () => import('./changements.js'), relecture: () => import('./relecture.js'), agents: () => import('./agents.js'), proposition: () => import('./proposition.js'), carnet: () => import('./carnet.js') };
/** The first one is the drawing of the screen: only the screens that name it have it, while they are open. The others stay. */
const SHEETS = { reglages: ['reglages', 'actions'], projet: ['projet'], lecture: ['lecture', 'texte'], accueil: ['revue', 'actions'], changements: ['revue', 'actions'], relecture: ['relecture', 'texte', 'actions'], agents: ['agents', 'lecture', 'texte', 'actions'], proposition: ['proposition', 'relecture', 'texte', 'actions'], carnet: ['carnet', 'actions'] };
const DRAWINGS = new Set(Object.values(SHEETS).map(parts => parts[0]));
const sheets = new Map();
/** One stylesheet of this folder, asked once, ready when it resolves; false when it did not arrive, and the next call asks again. `own`: the drawing of a screen, it waits for that screen to open. */
export function sheet(name, own = false) {
  if (!sheets.has(name)) sheets.set(name, new Promise(done => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/assets/ui/juice/' + name + '.css';
    if (own) { link.dataset.sheet = name; link.media = 'not all'; }
    link.onload = () => done(true);
    link.onerror = () => { sheets.delete(name); link.remove(); done(false); };
    document.head.append(link);
  }));
  return sheets.get(name);
}
/** The code of a screen, then its stylesheets; false for what did not arrive. */
export const partsOf = name => [SCREENS[name](), ...SHEETS[name].map(part => sheet(part, DRAWINGS.has(part)))].map(part => part.catch(() => false));
let screen = null, screenName = '', turn = 0, shownTurn = -1;
const scroller = () => $('.main-scroll');
let wanted = null, scrollTimer = 0;
const keepScroll = () => { clearTimeout(scrollTimer); if (wanted === null) history.replaceState({ ...history.state, scroll: scroller().scrollTop, at: screen?.where?.() }, ''); };
/** Called by a screen after it has drawn; `ready` once its data is there. */
export function settle(ready) {
  tell();
  if (wanted === null) return;
  if (!wanted || !screen?.back?.(history.state?.at)) scroller().scrollTop = wanted;
  if (ready || !wanted) wanted = null;
}
function mount(module, name) {
  screen?.unmount();
  // A new box for each screen: what the last one listened to goes away with it.
  const box = $('#screen').cloneNode(false);
  $('#screen').replaceWith(box);
  // On the sheet, not on the link: Safari asks the server again for a link whose media changes, and draws without it meanwhile.
  document.querySelectorAll('link[data-sheet]').forEach(({ sheet, dataset }) => { if (sheet) sheet.media.mediaText = SHEETS[name]?.includes(dataset.sheet) ? 'all' : 'not all'; });
  screen = module; screenName = name;
  screen.mount(box);
}
/** A part of the page did not arrive. The browser keeps that failure until the page loads again: it does so alone, once, as soon as Context Room answers. */
const answers = () => fetch('/assets/ui/juice/commun.css', { cache: 'no-store' }).then(answer => answer.ok, () => false);
let missed = false, unreadTurn = 0;
export function notLoaded() { toast('Not loaded. This page opens again as soon as Context Room answers.'); partLost(); }
export function partLost() {
  missed = true;
  // It answers already: the wait is over.
  if (source?.readyState === EventSource.OPEN) void answers().then(ok => { if (ok && missed) { missed = false; reloadWhenFree(); } });
}
function reloadWhenFree() { if (busy()) setTimeout(reloadWhenFree, 1500); else location.reload(); }
const UNREAD = {
  mount(box) {
    const mine = ++unreadTurn;
    document.title = 'Context Room';
    box.innerHTML = '<div class="unread-card" role="alert"><h1>This page is not open yet</h1><p>Context Room did not answer. The page opens by itself when it is back.</p><button type="button">Try again</button></div>';
    $('button', box).onclick = async () => { if (await answers()) location.reload(); else toast('Context Room does not answer yet.'); };
    const ask = async () => {
      if (mine !== unreadTurn) return;
      if (!history.state?.reopened && await answers() && mine === unreadTurn) { history.replaceState({ ...history.state, reopened: true }, ''); reloadWhenFree(); return; }
      setTimeout(ask, 3000);
    };
    setTimeout(ask, 1000);
    settle(true);
  },
  update() {}, subject: () => null, unmount() { unreadTurn++; },
};
async function show() {
  // The notes without a project have a window, not a page.
  if (!place().view && place().project && projectAt(place().project)?.project.space === 'notebooks') { go(href(), { replace: true }); return; }
  const at = place(), name = at.view === 'agents' ? 'agents' : at.view === 'settings' ? 'reglages' : at.view === 'proposal' ? 'proposition' : at.review ? 'relecture' : at.view === 'file' ? (NOTEBOOK.test(at.file) ? 'carnet' : 'lecture') : at.view === 'changes' ? 'changements' : at.project ? 'projet' : 'accueil', mine = ++turn;
  closeMenu();
  gotoWindow?.close({ focus: false });
  sidebar(false);
  // These take the list of the Hub as the truth: they wait for the one of now.
  if (hub.known && ['proposition', 'reglages'].includes(name)) await firstHub;
  const [module, ...drawn] = await Promise.all(partsOf(name));
  if (mine !== turn) return;
  if (!module || drawn.includes(false)) mount(UNREAD, ''); else {
    if (screenName !== name) mount(module, name);
    if (history.state?.reopened) history.replaceState({ ...history.state, reopened: false }, '');
  }
  shownTurn = mine;
  emit();
  if (document.activeElement === document.body) $('#main').focus({ preventScroll: true });
  present();
  tell();
}
/** The document on screen, for the conversation: null when there is none to talk about, undefined while it is read. */
export const subject = () => screen?.subject?.();
export const hubId = () => hubProject;
/** The width of the text changes: the line being read stays where it is. */
export function stay(work) { const at = screen?.where?.(); work(); if (at) screen?.back?.(at); }
/** The conversation comes with the first document, after its text. */
let talk = null, talker = null;
export const talking = () => talk ||= import('./parler.js').then(module => talker = module).catch(error => { talk = null; throw error; });
function tell() { const { view } = place(); if (view === 'file' || view === 'proposal') talking().then(module => module.sync(), partLost); else talker?.sync(); }
/** Shows a place in the open screen. Undefined: not drawn yet, or the screen before is still there; false: it is not there. */
export const screenArrive = want => shownTurn !== turn ? undefined : screen.arrive ? screen.arrive(want) : true;
/** The last time a hand moved something here. */
export let activeAt = 0;
/** What the open screen shows in the sidebar instead of the projects. */
export const screenSide = () => screen?.side?.();
export const pressSide = button => screen?.press?.(button);
/** Inside the settings and the agents, each address knows how many steps lead back to where one came from; `up`: to the list a file was opened from. */
function steps(url, replace) {
  const view = url.searchParams.get('view'), at = place(), inside = at.view === view, was = history.state || {}, by = replace ? 0 : 1;
  if (view === 'agents') return { depth: (inside && was.depth || 0) + by, from: inside ? was.from : location.pathname + location.search, up: !url.searchParams.get('file') && !url.searchParams.get('skill') ? 0 : !inside ? 0 : at.file || at.skill ? was.up && was.up + by : by };
  if (view !== 'settings') return {};
  return { depth: (inside && was.depth || 0) + by, from: inside ? was.from : location.pathname + location.search, list: inside && !at.settings };
}
export function leaveSettings() {
  const { depth, from } = history.state || {}, { project } = place();
  if (depth && from) history.go(-depth); else go(href(project ? { project } : {}));
}
export function go(target, { replace = false } = {}) {
  const url = new URL(target, location.href);
  if (!isJuice(url)) { keepScroll(); location.assign(url); return; }
  url.searchParams.delete('ui');
  if (url.href === location.href) { sidebar(false); return; }
  if (!replace) keepScroll();
  wanted = 0;
  lists?.drop(url.searchParams.get('project'));
  history[replace ? 'replaceState' : 'pushState']({ scroll: 0, came: replace ? history.state?.came : 1, ...steps(url, replace) }, '', url);
  void show();
}
export function sidebar(open) {
  $('#sidebar').classList.toggle('is-open', open);
  $('#sidebarBackdrop').classList.toggle('is-open', open);
  $('#mobileMenuBtn').setAttribute('aria-expanded', String(open));
}
/** Wide screen: the sidebar is put away, or comes back, for every page of this browser. Under the bar of a phone, it opens over the page. */
export function foldSide(away = !root.classList.contains('no-side')) {
  if ($('#mobileMenuBtn').offsetWidth) { sidebar(!$('#sidebar').classList.contains('is-open')); return; }
  stay(() => root.classList.toggle('no-side', away));
  stored.set('context-room:no-side', away ? '1' : '', localStorage);
  (away ? $('#sideOpenBtn') : $('.cr-fold', $('#sidebar > .cr-side').shadowRoot))?.focus({ preventScroll: true });
}

// ---------- Keyboard ----------
let gotoWindow = null, finding = null;
/** « Go to » comes when the page is complete, or with its first use. */
const finder = () => finding ||= import('./goto.js').then(async module => {
  if (!$('#goto').shadowRoot) module.mount($('#goto'));
  // Without its drawing it is hidden, and takes no key.
  const link = $('link', $('#goto').shadowRoot);
  if (!link.sheet) await new Promise(done => { link.addEventListener('load', done); link.addEventListener('error', done); });
  return gotoWindow = module;
}).catch(error => { finding = null; throw error; });
export const openGoto = () => { closeMenu(); sidebar(false); if (gotoWindow) gotoWindow.open(); else finder().then(window => window.open(), notLoaded); };
const ARROWS = {
  ArrowUp: '#breadcrumbNav [data-step="-1"]', ArrowDown: '#breadcrumbNav [data-step="1"]',
  ArrowLeft: '#breadcrumbNav [data-act="prev"], #pdfPrevBtn', ArrowRight: '#breadcrumbNav [data-act="next"], #pdfNextBtn',
};
const typing = node => Boolean(node?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(node?.tagName || ''));
function onKey(event) {
  if (event.defaultPrevented || event.isComposing) return;
  if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    if (gotoWindow?.isOpen()) gotoWindow.close(); else openGoto();
    return;
  }
  if (gotoWindow?.isOpen()) { gotoWindow.key(event); return; }
  if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'b' && !typing(event.composedPath()[0])) { event.preventDefault(); if (!event.repeat) foldSide(); return; }
  if (menu) { menuKeys(event); return; }
  if (event.key === 'Escape') {
    if ($('#sidebar').classList.contains('is-open')) { sidebar(false); $('#mobileMenuBtn').focus(); } else screen?.escape?.();
    return;
  }
  if (event.metaKey || event.ctrlKey || event.altKey || typing(event.composedPath()[0])) return;
  if (event.key === '/' && screen?.find) { event.preventDefault(); screen.find(); return; }
  const button = !event.shiftKey && ARROWS[event.key] && $(ARROWS[event.key]);
  if (button) { event.preventDefault(); if (!event.repeat) button.click(); }
}
function onClick(event) {
  const path = event.composedPath();
  if (menu && !path.includes(menu.box) && !path.includes(menu.button)) closeMenu();
  if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = path.find(node => node.tagName === 'A' && node.href);
  if (!link || link.target || link.hasAttribute('download')) return;
  const url = new URL(link.href);
  if (url.origin !== location.origin) return;
  event.preventDefault();
  go(url);
}

// ---------- Colours and touch: they follow the device while the page is open ----------
const hosts = new Set([root]);
export function shadow(host, sheet) {
  const box = host.attachShadow({ mode: 'open' }), link = document.createElement('link');
  host.style.visibility = 'hidden';
  link.rel = 'stylesheet';
  link.href = sheet;
  link.onload = link.onerror = () => { host.style.visibility = ''; };
  box.append(link);
  hosts.add(host);
  touch();
  return box;
}
const coarse = matchMedia('(pointer: coarse)'), light = matchMedia('(prefers-color-scheme: light)');
const touch = () => hosts.forEach(host => host.classList.toggle('is-touch', coarse.matches));
let savedMode = stored.get('context-room:juice-mode', localStorage) || 'system', asked = '';
function colour() {
  const colorMode = asked || savedMode;
  root.dataset.theme = ['light', 'dark'].includes(colorMode) ? colorMode : light.matches ? 'light' : 'dark';
  $('meta[name="theme-color"]').content = root.dataset.theme === 'light' ? '#f7f6f2' : '#141313';
}
/** The choices that hold for every project. A number is taken before each read: an answer older than what is on screen is dropped. */
export const prefs = { value: null, error: null };
let clock = 0, prefsAt = 0;
export const began = () => ++clock;
export function takePrefs(value, at) {
  if (!value || at < prefsAt) return;
  prefsAt = at; prefs.value = { ...prefs.value, ...value }; prefs.error = null;
  savedMode = prefs.value.appearance?.colorMode || 'system';
  stored.set('context-room:juice-mode', savedMode, localStorage);
  colour();
}
export async function readSettings() {
  const at = began();
  try { takePrefs((await api('/api/settings')).settings, at); } catch (error) { prefs.error = error; /* the last known colours stay */ }
}
/** Colours asked for and not saved yet; '' goes back to the saved ones. */
export function showColour(mode) { asked = mode; colour(); }
/** The sounds of the classic page, at the same moments: never without the choice of the person. */
export function cue(name) {
  const { enabled, volume } = prefs.value?.sounds || {};
  if (enabled && volume > 0) import('/assets/ui/sounds.mjs').then(sounds => sounds.playCue(name, volume)).catch(() => {});
}
let beat = 0;
/** The last button pressed: Safari does not focus it, and a window still gives the focus back to it. */
export let pressed = null;
function onBeat(event) {
  const button = pressed = event.composedPath().find(node => node.tagName === 'BUTTON');
  if (!button || button.disabled || button.dataset.sound || Date.now() - beat < 35) return;
  beat = Date.now();
  cue('interaction');
}

// ---------- This window, for the agents that work beside it ----------
const clientInstanceId = crypto.randomUUID();
let session = {}, lastPresence = '', lastPresenceAt = 0, presenceTimer = 0;
async function register({ required = false } = {}) {
  const visible = document.visibilityState === 'visible';
  if (!visible && !required) return;
  const at = place(), found = projectAt(at.project), project = found?.project, tree = found?.tree;
  const body = { workspaceId, clientInstanceId, projectId: tree?.id || '', scopeProjectId: project ? project.shared?.projectId || keyOf(project) : '',
    projectTitle: project?.title || '', locationId: tree?.id || '', worktree: tree?.branch || tree?.root || '', view: at.view, folder: '', file: at.view === 'agents' ? '' : at.file, proposal: at.proposal,
    label: session.label || '', sessionId: session.sessionId || '', visible, focused: visible && document.hasFocus(), url: location.href, title: document.title };
  const text = JSON.stringify(body);
  if (!required && text === lastPresence && Date.now() - lastPresenceAt < 2000) return;
  lastPresence = text; lastPresenceAt = Date.now();
  await api('/api/workspaces/register', { method: 'POST', body });
}
function present() { clearTimeout(presenceTimer); presenceTimer = setTimeout(() => register().catch(() => {}), 300); }
/** Somebody writes, chooses or answers a question: the page does not leave. */
const busy = () => Boolean(typing(document.activeElement) || gotoWindow?.isOpen() || $('dialog[open], .modal-backdrop.is-open, .is-selecting, .is-marking, .dictate-row, .markdown-editor-shell'));
/** The agent gives this window a name, shown in its list, and the number of its own session. */
export function nameWindow(label, sessionId = session.sessionId) { session = { label, sessionId }; return register({ required: true }); }
/** An agent asks this window to open something: commande.js says when, and asks first if it would interrupt. */
async function readCommand() {
  const project = lastPresence ? JSON.parse(lastPresence).projectId : place().project;
  const { command } = await api('/api/workspaces/' + encodeURIComponent(workspaceId) + '/command');
  if (command?.id) await (await import('./commande.js')).receive(command, project);
}

// ---------- Live events ----------
const CURSOR = 'context-room:runtime-event-cursor:' + workspaceId;
let cursor = Number(stored.get(CURSOR)) || 0, source = null, failures = 0, lostTimer = 0, wasLost = false, resynced = false, refreshTimer = 0, refreshedAt = 0;
const setCursor = value => { cursor = Number(value) || 0; stored.set(CURSOR, String(cursor)); };
/** The actions of the owner and their windows: loaded on the first use. */
export let tools = null;
export async function act(name, ...rest) {
  try { [tools] = await Promise.all([import('./actions.js'), sheet('actions')]); } catch { notLoaded(); return; }
  return tools[name](...rest);
}
/** From now on, no answer to an older question is shared. */
export let newsAt = 0;
export function news() { newsAt = Date.now(); lists?.drop(); early.clear(); asking.clear(); }
/** What this window has just changed, and has the answer of (« project path »): the news of it does not ask the screen again. `relisted`: nor does the list that the Hub makes again after it, once and before this moment. */
const answered = [];
let relisted = 0;
/** Before a decision whose answer brings the list. What it gives is called at the end: when the news does not come it is forgotten, and hides no other change. */
export function expects(name) {
  const own = { name }, drop = () => { const at = answered.indexOf(own); if (at >= 0) answered.splice(at, 1); };
  answered.push(own);
  return done => { if (done) { relisted = Date.now() + 10_000; setTimeout(drop, 10_000); } else drop(); };
}
function expected({ projectId, path, source: from } = {}) {
  if (from === 'context-hub-refresh') { const own = Date.now() < relisted; relisted = 0; return own; }
  const at = answered.findIndex(one => one.name === projectId + ' ' + path);
  return at >= 0 && Boolean(answered.splice(at, 1));
}
let whole = false;
/** Something changed: read again what is on screen, at most every 2 seconds. `own`: only the lists. */
function refresh(own = false) {
  whole ||= !own;
  if (refreshTimer) return;
  refreshTimer = setTimeout(() => {
    refreshTimer = 0; refreshedAt = Date.now();
    news();
    const again = whole; whole = false;
    const at = () => projectAt(place().project), shown = at()?.tree.id;
    // The old list stays on screen until the new one is here.
    for (const [id, entry] of docs) if (id !== shown) entry.stale = true;
    // The Hub answers first: a folder that is gone is not read again.
    void refreshHub().then(() => { const spot = at(); if (spot && !problemOf(spot.project, spot.tree)) { docs.get(spot.tree.id)?.load(); if (again || screen?.behind?.()) screen?.refresh?.(); } else if (['settings', 'agents'].includes(place().view)) screen?.refresh?.(); });
  }, Math.max(150, refreshedAt + 2000 - Date.now()));
}
/** `slow`: the page has been open for more than a second. */
let slow = false;
function tellLine() {
  const line = $('#offlineLine'), text = wasLost ? 'Hub unreachable · reconnecting…' : slow && hub.value && !sure() ? 'Checking…' : '';
  line.textContent = text; line.hidden = !text;
}
function lost() {
  lostTimer ||= setTimeout(() => { wasLost = true; tellLine(); }, 8000);
}
function connected() {
  failures = 0;
  clearTimeout(lostTimer); lostTimer = 0;
  if (missed) { missed = false; reloadWhenFree(); }
  if (wasLost) { wasLost = false; tellLine(); toast('Hub reconnected'); refresh(); }
}
function connect() {
  source?.close();
  resynced = false;
  source = new EventSource('/api/runtime-events?workspace=' + encodeURIComponent(workspaceId) + '&since=' + cursor);
  source.addEventListener('ready', event => {
    const { cursor: at, instanceId } = JSON.parse(event.data), known = stored.get(CURSOR + ':instance');
    connected();
    if (known && known !== instanceId && !resynced) { setCursor(at); refresh(); } else if (!known) setCursor(at);
    stored.set(CURSOR + ':instance', instanceId || '');
  });
  source.addEventListener('runtime', event => {
    const message = JSON.parse(event.data);
    if (message.type === 'resync-required') { resynced = true; answered.length = relisted = 0; setCursor(message.cursor); refresh(); return; }
    if (message.cursor <= cursor) return;
    setCursor(message.cursor);
    if (message.type === 'workspace-command') void readCommand().catch(() => {});
    else refresh(expected(message.data));
  });
  source.onerror = () => {
    lost();
    if (source.readyState === EventSource.CLOSED) setTimeout(connect, Math.min(30_000, 1000 * 2 ** failures++));
  };
}

// ---------- Start ----------
export let firstHub = null;
/** The list of the last visit, when it holds the place of the address: a project or a file it does not know yet is never said to be gone. */
function recall() {
  const at = place(), value = ['proposal', 'settings'].includes(at.view) ? null : known('hub');
  if (!Array.isArray(value?.projects) || !Array.isArray(value.items)) return;
  hub.value = value;
  if (at.project && !projectAt(at.project)) hub.value = null; else { hub.known = true; setTimeout(() => { slow = true; tellLine(); }, 1000); }
}
async function start() {
  const asked = new URL(location.href), was = arrival(asked);
  if (!was) { location.replace(asked); return; }
  asked.searchParams.set('workspace', workspaceId);
  history.scrollRestoration = 'manual';
  wanted = history.state?.scroll || 0;
  history.replaceState(history.state, '', asked);
  colour(); touch();
  coarse.addEventListener('change', touch);
  light.addEventListener('change', colour);
  addEventListener('keydown', onKey);
  addEventListener('click', onClick);
  addEventListener('click', onBeat, true);
  addEventListener('click', event => { if (holding() && event.composedPath().some(node => decides(node))) { event.preventDefault(); event.stopImmediatePropagation(); } }, true);
  keepClicks(document);
  addEventListener('popstate', () => { tools?.away(); clearTimeout(scrollTimer); wanted = history.state?.scroll || 0; void show(); });
  addEventListener('pagehide', keepScroll);
  addEventListener('focus', present);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { present(); void readSettings(); } });
  scroller().addEventListener('scroll', () => { clearTimeout(scrollTimer); scrollTimer = setTimeout(keepScroll, 120); }, { passive: true });
  for (const type of ['wheel', 'touchmove']) scroller().addEventListener(type, () => { wanted = null; activeAt = Date.now(); }, { passive: true });
  for (const type of ['keydown', 'pointerdown']) addEventListener(type, () => { wanted = pressed = null; activeAt = Date.now(); });
  $('#mobileBrand').href = href();
  $('#mobileMenuBtn').onclick = () => sidebar(true);
  $('#sideOpenBtn').onclick = () => foldSide(false);
  $('#mobileSearchBtn').onclick = openGoto;
  $('#sidebarBackdrop').onclick = () => sidebar(false);
  onData(() => screen?.update());
  recall();
  const known = firstHub = refreshHub().then(present);
  void readSettings();
  const bar = await import('./barre.js').catch(() => null);
  if (!bar) { mount(UNREAD, ''); return; }
  bar.mount($('#sidebar'));
  await show();
  connect();
  setInterval(() => { if (!document.hidden && source?.readyState !== EventSource.OPEN) refresh(); }, 60_000);
  if (was.create && place().project) void known.then(() => act('create', 'document_', { id: place().project }));
  if (place().view === 'hub' && (was.search || was.filters[0])) void known.then(() => import('./commande.js')).then(module => module.arrive({ ...was, projectId: place().project })).catch(() => {});
  await register({ required: true }).then(async () => /[#&](pair|session|label)=/.test(location.hash) && (await import('./commande.js')).pair()).then(readCommand).catch(() => {});
  import('/assets/ui/perso-reload.mjs').catch(() => {});
  // The page is complete: what comes now is for the next ones.
  setTimeout(() => void finder().then(listing).then(module => module.begin(), () => {}), 2000);
}
void start();
