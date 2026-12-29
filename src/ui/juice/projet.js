/** Juice — project page: what waits for review, pinned documents, and every document by folder. */
import { contextHubProjectSharedRecovery } from '/assets/ui/shared-recovery.mjs';
import { $, act as run, api, assetsOf, byFolder, classic, closeMenu, copy, docList, docsOf, docUrl, esc, folderOf, foldersIn, go, href, hub, isLocal, keyOf, known, learn, namesOf, orderIn, openMenu, paint, place, plural, problemOf, projectAt, proposalsOf, refreshHub, remember, reviewUrl, settle, sheet, sure, toast, tools, when, titled } from './socle.js';

const CHEVRON = size => '<svg width="' + size + '" height="' + size + '" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3,4.5 6,7.5 9,4.5"/></svg>';
const LOUPE = (size, style = '') => '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + style + '><circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.2" y2="16.2"/></svg>';
const SORTS = [['folder', 'By folder'], ['date', 'By date'], ['reading', 'Reading order']];
const FEW = 12, MANY = 120, STEP = 120, GROUPS = 60;
/** The number of the next window: a new one each time it is used, or this page would be drawn again for nothing. */
let other = crypto.randomUUID();
let box, part, shown = '', spot = null, list = null, finding = false, query = '', folds = {}, all = new Map(), sort = 'folder', everyNotice = false, open = false;

export function mount(target) {
  open = true;
  box = target.appendChild(document.createElement('div'));
  box.innerHTML = '<div class="project-inner" id="projectInner"><div data-part="top"></div><div data-part="find"></div><div data-part="list"></div></div><div class="menu-popover is-fixed" id="docRowMenu" role="menu" aria-label="Document options"></div>';
  part = name => $('[data-part="' + name + '"]', box);
  sort = remember('sort') || 'folder';
  box.addEventListener('click', onClick);
  box.addEventListener('contextmenu', event => {
    const row = event.target.closest('.doc-row'), line = event.target.closest('.folder-line');
    if (!row && !line) return;
    event.preventDefault();
    if (row) rowMenu(row, event.clientX, event.clientY); else void folderMenu($('.folder-head', line).dataset.folder, event.clientX, event.clientY);
  });
  box.addEventListener('input', event => { if (event.target.id === 'findInput') { query = event.target.value; drawList(); } });
  // The arrows go from the field to the documents and back; Enter opens the first one.
  box.addEventListener('keydown', event => {
    const field = event.target.id === 'findInput', step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || !field && !event.target.matches('.doc-row-main')) return;
    if (!step && !(field && event.key === 'Enter' && query.trim())) return;
    const rows = [...part('list').querySelectorAll('.doc-row-main')].filter(row => row.offsetParent), at = rows.indexOf(event.target);
    if (!step) { event.preventDefault(); rows[0]?.click(); return; }
    if (field ? step < 0 || !rows.length : at < 0) return;
    event.preventDefault();
    (rows[Math.min(at + step, rows.length - 1)] || $('#findInput', box)).focus();
  });
}
/** The project shown while its folder could not be read. */
let away = '';
export function unmount() { open = false; shown = ''; spot = null; }

export function update() {
  // A late answer never writes over the screen that came next.
  if (!open) return;
  const at = place();
  spot = projectAt(at.project);
  const id = spot ? spot.tree.id : at.project;
  if (id !== shown) {
    shown = id; finding = false; query = ''; all = new Map(); everyNotice = false;
    folds = remember('folds ' + id) || {};
  }
  titled((spot ? spot.project.title + ' — ' : '') + 'Context Room');
  if (!spot) { nothing(); return; }
  const { project, tree } = spot, local = isLocal(project, tree), wrong = problemOf(project, tree);
  // A folder that is back: what was read while it was gone is an error, read it again.
  if (wrong) away = id;
  else if (away === id) { away = ''; if (local) void docsOf(id).load(); }
  const docs = local && !wrong ? docsOf(id) : null;
  list = docs ? docList(spot) : null;
  if (list) { readPins(project); readOrder(id); readMade(id); }
  paint(part('top'), header(docs) + (wrong ? problem(wrong) : '') + (docs ? notices(docs) + strips() + pinned() : !wrong ? strips() : ''));
  paint(part('find'), list?.length ? '<div class="find-bar" id="findBar">' + LOUPE(14, ' style="color:var(--ink-muted)"') + '<input class="find-input" id="findInput" type="text" placeholder="Find in ' + esc(project.title) + '…" aria-label="Find in ' + esc(project.title) + '" autocomplete="off" autocapitalize="off" spellcheck="false"><span class="find-count" id="findCount" role="status"></span><button type="button" class="kbd" id="findEscBtn" aria-label="Close find">Esc</button></div>' : '');
  if (!wrong && !local) paint(part('list'), card('This project is shared-only. Browse its files inside a proposal.'));
  else if (wrong) paint(part('list'), '');
  else drawList();
  // The pins and the count of changes can come later and push the list down: the place is final only after them.
  settle(Boolean(!docs || docs.error || list && pages.get(keyOf(project)) !== null && (tree.localReviewCount !== null || tree.localReviewError)));
}

const card = (text, action = '') => '<div class="state-card"><div class="state-card-text">' + text + '</div>' + action + '</div>';
const link = (kind, url, text) => '<a class="' + kind + '" href="' + esc(url) + '">' + text + '</a>';
const LOADING = '<div class="loading-head" role="status"><span class="spinner"></span><span>Reading the docs…</span></div>' + [42, 34, 50, 38, 46, 30].map(w => '<div class="skeleton-row"><div class="skeleton-bar" style="width:' + w + '%"></div><div class="skeleton-bar" style="width:12%"></div></div>').join('');

/** The Hub has not answered yet, or the address names a project that is gone. */
function nothing() {
  list = null;
  paint(part('top'), ''); paint(part('find'), '');
  const html = !hub.value ? hub.error ? card('Context Room could not be read. ' + esc(hub.error.message), '<button type="button" class="secondary-btn" data-act="again">Try again</button>') : LOADING
    : card('This project is not in Context Room any more.', link('secondary-btn', href(), 'All projects'));
  paint(part('list'), html);
  settle(Boolean(hub.value || hub.error));
}

// ---------- Top of the page ----------
function header(docs) {
  const { project, tree } = spot, id = tree.id, trees = project.worktrees || [], waiting = tree.localReviewCount, more = docs?.more;
  const name = t => esc(t.branch || t.root?.split('/').pop() || t.id);
  const facts = [
    '<span>' + [list ? more?.atLeast ? list.length + more.count + '+ documents' : plural(list.length + (more?.count || 0), 'document') : '', project.shared || project.mode === 'shared' ? 'Shared' : 'Local'].filter(Boolean).join(' · ') + '</span>',
    trees.length > 1 ? '<span class="worktree-wrap"><button type="button" class="worktree-btn" id="worktreeBtn" data-act="worktrees" data-key="worktrees" aria-haspopup="menu" aria-expanded="false"><span>' + name(tree) + '</span>' + CHEVRON(10) + '</button><div class="menu-popover align-left" id="worktreeMenu" role="menu" aria-label="Worktrees">'
      + trees.map(t => '<a class="menu-item" role="menuitemradio" aria-checked="' + (t.id === id) + '" href="' + esc(href({ project: t.id })) + '"><span style="font-family:var(--font-mono);font-size:12px">' + name(t) + '</span><span class="menu-check">' + (t.id === id ? '✓' : '') + '</span></a>').join('') + '</div></span>' : '',
  ].filter(Boolean).join('<span>·</span>')
    // An empty strip while the Hub still counts is not « nothing to review ».
    + (docs && waiting === null && !tree.localReviewError ? '<span>·</span><span>Checking…</span>' : '')
    // Said only when the Hub has just said it: until then these words keep their place, and are not seen.
    + (list?.length && waiting === 0 && !assetsOf(id).length && !proposalsOf(project).length && !tree.trustOffered ? '<span>·</span><span>Nothing to review</span>'.replaceAll('<span', () => sure() ? '<span' : '<span style="visibility:hidden"') : '');
  const holds = isLocal(project, tree) && !problemOf(project, tree), item = (text, url) => link('menu-item" role="menuitem', url, text);
  return '<a class="mobile-back-link" id="mobileBackBtn" href="' + esc(href()) + '">← All projects</a><div class="project-header"><div class="project-title-block"><h1 class="project-title">' + esc(project.title) + '</h1><div class="project-subtitle">' + facts + '</div></div><div class="header-actions">'
    + (list ? '<button type="button" class="header-btn' + (finding ? ' is-active' : '') + '" id="findBtn" data-act="find" data-key="find" aria-expanded="' + finding + '">' + LOUPE(13) + '<span class="label-full">Find in ' + esc(project.title) + '</span><span class="label-short">Find</span></button>' : '')
    + (docs || proposes(project) ? '<button type="button" class="header-btn" id="addDocBtn" data-act="new-doc" data-key="new-doc"><span class="label-full">+ Add document</span><span class="label-short">+ Add</span></button>' : '')
    + '<button type="button" class="header-btn" id="manageBtn" data-act="manage" data-key="manage" aria-haspopup="menu" aria-expanded="false">Manage</button><div class="menu-popover align-right" id="manageMenu" role="menu" aria-label="Manage">'
    + (holds ? '<button type="button" class="menu-item" role="menuitem" data-act="notebooks">Notebooks<span></span></button>' : '') + (docs ? item('Document graph', classic({ project: id, view: 'graph', graphScope: 'project' })) + '<button type="button" class="menu-item" role="menuitem" data-act="new-folder">New folder…</button>' : '') + (holds || docs ? '<div class="menu-divider"></div>' : '')
    + item('Review settings', href({ project: id, view: 'settings', settings: 'review' })) + (tree.root ? '<button type="button" class="menu-item" role="menuitem" data-act="copy-root">Copy path</button>' : '')
    + '<a class="menu-item" role="menuitem" target="_blank" rel="noopener" href="' + esc(href({ project: id, workspace: other })) + '" data-act="window">Open in new workspace</a><div class="menu-divider"></div>' + '<button type="button" class="menu-item" role="menuitem" data-act="hide">' + (isHidden(project) ? 'Put back in the Projects list' : 'Hide from the Projects list') + '</button>' + '</div></div></div>';
}
/** A Shared project without a local copy takes a new document as a proposal. */
const proposes = project => project.mode === 'shared' && Boolean(project.shared?.repository && project.shared.projectId) && !project.pendingSharedCreation;
const isHidden = project => (hub.value.attention?.hiddenProjects || []).includes(keyOf(project));
const button = (kind, act, text, more = '') => '<button type="button" class="' + kind + '" data-act="' + act + '" data-key="' + act + '"' + more + '>' + text + '</button>';
const notice = ({ title, desc = '', path = '', actions = '', error = false }) => '<div class="notice-card' + (error ? ' is-error" role="alert' : '') + '"><div class="notice-body"><div class="notice-title">' + title + '</div>' + (path ? '<div class="notice-path">' + esc(path) + '</div>' : '') + (desc ? '<div class="notice-desc">' + desc + '</div>' : '') + '</div>' + (actions ? '<div class="notice-actions">' + actions + '</div>' : '') + '</div>';
function problem(wrong) {
  const { project, tree } = spot, AGAIN = button('secondary-btn', 'again', 'Check again'), hide = isHidden(project) ? '' : button('secondary-btn', 'hide', 'Hide project');
  return wrong === 'Folder not found'
    ? notice({ error: true, title: 'Folder not found', path: tree.root, desc: 'Put the folder back at this place, then check again. Or hide the project: nothing is deleted.', actions: AGAIN + hide })
    : tree.unavailableReason === 'identity to confirm' && typeof tree.confirmRootIdentity === 'string'
      ? notice({ error: true, title: esc(wrong), path: tree.root, desc: 'Is this the same project folder? Context Room does not read it until you decide.', actions: button('primary-yellow-btn', 'confirm', 'Confirm location…') + hide })
      : notice({ error: true, title: esc(wrong), path: tree.root, desc: wrong.startsWith('Git folder moved') ? 'Context Room needs the original Git folder. You can’t confirm a different location here.' : 'Restore access to the project folder, then check again.', actions: AGAIN + hide });
}
function notices(docs) {
  const { tree } = spot, done = tools?.trusted.get(tree.id), left = (tree.watchRemovals || []).filter(r => r.waiting !== false);
  let html = '';
  if (docs.error) html += notice({ error: true, title: 'The list of files could not be read.', desc: list ? 'Showing the last list.' : esc(docs.error.message), actions: '<button type="button" class="secondary-btn" data-act="reread" data-key="reread">Retry</button>' });
  if (tree.localReviewError) html += notice({ error: true, title: 'The review state could not be read.', desc: esc(typeof tree.localReviewError === 'string' ? tree.localReviewError : tree.localReviewError.message) });
  for (const r of everyNotice ? left : left.slice(0, 2)) {
    const at = new Date(r.at), doc = list?.find(d => d.path === r.path);
    html += notice({ title: esc(doc?.title || r.path) + ' left review' + (r.actor ? ' · ' + esc(r.actor) : '') + (isNaN(at) ? '' : ' · ' + at.getDate() + ' ' + at.toLocaleString('en', { month: 'short' }) + ', ' + at.toTimeString().slice(0, 5)) + '.', desc: 'Agents can change it without your review.',
      actions: ['restore', 'dismiss'].map(name => button('secondary-btn', name, name === 'restore' ? 'Restore' : 'Keep it out', ' data-id="' + esc(r.id) + '"').replace('data-key="' + name, () => 'data-key="' + name + ' ' + esc(r.id))).join('') });
  }
  if (left.length > 2 && !everyNotice) html += notice({ title: plural(left.length - 2, 'more file') + ' left review.', actions: button('secondary-btn', 'notices', 'See them') });
  if (contextHubProjectSharedRecovery(spot.project)) html += notice({ title: 'Recovery required', desc: 'An update of this shared project stopped halfway.', actions: button('secondary-btn', 'recovery', 'See the update…') });
  if (tree.trustOffered) html += notice({ title: 'First review. No files are approved for agents yet.', desc: 'Review them one by one, or preview the list.', actions: button('primary-yellow-btn', 'trust', 'Preview files to trust…') + link('secondary-btn', href({ project: tree.id, view: 'settings', settings: 'review' }), 'Review settings') });
  if (done) html += notice({ title: 'Trusted ' + plural(done.count, 'file') + '.', desc: 'Agents can read them now. The next change to one of them waits for you.', actions: button('secondary-btn', 'undo', 'Undo') });
  return html;
}
function strips() {
  const { project, tree } = spot;
  if (tree.trustOffered) return '';
  const files = assetsOf(tree.id), n = (tree.localReviewCount || 0) + files.length, first = (project.localReviews || []).find(r => !r.worktreeId || r.worktreeId === tree.id)?.path || files[0]?.assetPath;
  const enter = (url, label) => '<a class="enter-review-btn" href="' + esc(url) + '" aria-label="' + esc(label) + '"><span>Enter review</span><span class="arrow" aria-hidden="true">→</span></a>', pill = count => '<span class="pending-count-pill">' + count + '</span>';
  const rows = [];
  if (n) rows.push(pill(n) + '<span class="review-strip-text"><span class="text-full">' + plural(n, 'change') + ' awaiting review</span><span class="text-short">' + (n === 1 ? 'change' : 'changes') + ' to review</span></span></div>' + enter(first ? reviewUrl(tree.id, first) : classic({ project: tree.id }), 'Enter review, ' + plural(n, 'change')));
  for (const p of proposalsOf(project)) rows.push(pill(p.files) + '<span class="strip-name"><span class="review-strip-text">' + esc(p.title) + '</span><span class="strip-sub">' + esc(p.names ? namesOf(p.names) + ' · ' + p.from : p.from === 'Shared' ? 'Shared proposal' : 'Proposal from an agent') + '</span></span></div>' + enter(p.url, 'Enter review, ' + p.title));
  return rows.map((row, i) => '<div class="review-strip' + (i < rows.length - 1 ? ' has-next' : '') + '"><div class="review-strip-left">' + row + '</div>').join('');
}

// ---------- Pinned documents and folders: shortcuts of the project; every other shortcut stays as it is ----------
const pages = new Map(), stale = new Set();
function readPins(project) {
  const key = keyOf(project);
  if (pages.has(key) && !stale.has(key)) return;
  stale.delete(key);
  // The pins of the last visit are shown; they change only once the Hub has given its own.
  if (!pages.get(key)) { const tiles = known('pins ' + key); pages.set(key, tiles && { tiles, before: true }); }
  const old = pages.get(key);
  // While a new answer is on its way the last one stays on screen; a change made meanwhile wins.
  api('/api/context-hub/project-page?project=' + encodeURIComponent(key))
    .then(({ page, revision }) => { if ((pages.get(key) || null) === (old || null) && !old?.busy) { pages.set(key, { tiles: page.tiles, revision, busy: 0, saving: Promise.resolve() }); learn('pins ' + key, page.tiles || []); update(); } })
    .catch(() => { if (pages.get(key)) { if (old?.before) stale.add(key); return; } pages.delete(key); if (spot && keyOf(spot.project) === key) settle(true); });
}
/** A folder at the top of the project is one of the default shortcuts of the classic page: nobody pinned it. */
const isShown = tile => tile.type === 'file' || tile.type === 'folder' && tile.path.includes('/');
const pins = () => (pages.get(keyOf(spot.project))?.tiles || []).filter(isShown);
const pinName = ({ type, path }) => type === 'folder' ? folderOf(path + '/x') : list?.find(d => d.path === path)?.title || path.split('/').pop();
function pinned() {
  const tiles = pins();
  if (!tiles.length) return '';
  return '<div class="pinned-section"><span class="pinned-label">Pinned</span><div class="pinned-list">' + tiles.map((tile, i) => ({ ...tile, i, name: esc(pinName(tile)) })).map(({ path, type, name, i }) => '<div class="pinned-chip">' + (type === 'folder' ? '<button type="button" class="pinned-link" data-act="pinned-folder" data-dir="' + esc(path) + '" data-key="pinned ' + esc(path) + '">' + name + '</button>' : '<a class="pinned-link" href="' + esc(openUrl(path)) + '">' + name + '</a>') + '<button type="button" class="pinned-more" data-act="pin-menu" data-key="pin ' + esc(path) + '" aria-haspopup="menu" aria-expanded="false" aria-label="Pinned item options: ' + name + '">⋯</button><div class="menu-popover align-right" role="menu" data-path="' + esc(path) + '">'
    + (i ? '<button type="button" class="menu-item" role="menuitem" data-pin="-1">Move left</button>' : '') + (i < tiles.length - 1 ? '<button type="button" class="menu-item" role="menuitem" data-pin="1">Move right</button>' : '') + (tiles.length > 1 ? '<div class="menu-divider"></div>' : '') + '<button type="button" class="menu-item" role="menuitem" data-pin="0">Remove</button></div></div>').join('') + '</div></div>';
}
function savePins(change, said) {
  const { project } = spot, key = keyOf(project), page = pages.get(key);
  if (!page || page.before) { toast('The pinned documents are not read yet. Try again.'); return; }
  // The first pin keeps the default shortcuts of the classic page: one per top-level folder.
  const now = page.tiles || [...new Set((list || []).filter(d => d.folder).map(d => d.folder.split('/')[0]))].map(path => ({ type: 'folder', path, size: 'half' }));
  page.tiles = change([...now]);
  page.busy++;
  update();
  page.saving = page.saving.then(async () => {
    if (pages.get(key) !== page) return;
    try {
      const answer = await api('/api/context-hub/project-page', { method: 'POST', body: { project: key, page: { tiles: page.tiles }, expectedRevision: page.revision } });
      page.revision = answer.revision;
      toast(said);
    } catch (error) { pages.delete(key); toast('Not saved: ' + error.message); update(); } finally { page.busy--; }
  });
}
const isPin = path => tile => isShown(tile) && tile.path === path;
function togglePin(path, type = 'file') {
  if (pins().some(isPin(path))) savePins(tiles => tiles.filter(t => !isPin(path)(t)), 'Removed from the project page');
  else if (pages.get(keyOf(spot.project))?.tiles?.length >= 60) toast('A project page holds 60 shortcuts at most.');
  else savePins(tiles => [...tiles, { type, path, size: 'half' }], 'Pinned to the project page');
}
function movePin(path, step) {
  if (!step) { togglePin(path); return; }
  savePins(tiles => {
    const files = tiles.map((t, i) => isShown(t) ? i : -1).filter(i => i >= 0), from = tiles.findIndex(isPin(path)), to = files[files.indexOf(from) + step];
    if (to !== undefined) [tiles[from], tiles[to]] = [tiles[to], tiles[from]];
    return tiles;
  }, 'Moved');
}

// ---------- Reading order: the index of the project, when it has one ----------
const orders = new Map();
function readOrder(id) {
  if (orders.has(id) && !stale.has(id)) return;
  stale.delete(id);
  const paths = known('order ' + id);
  if (!orders.has(id)) { orders.set(id, paths && new Map(paths.map((path, i) => [path, i]))); }
  api('/api/docs/navigation', { project: id })
    .then(value => { learn('order ' + id, orderIn(value)); orders.set(id, value.index ? new Map((value.sequence || []).map((step, i) => [step.path, i])) : null); if (id === shown && (value.index || paths)) update(); })
    .catch(() => { if (!orders.get(id)) orders.delete(id); });
}
/** Something changed on this device: the answers already here are asked again. */
export function refresh() { for (const key of [...pages.keys(), ...orders.keys()]) stale.add(key); madeAsked = shown + '\n'; }

// ---------- Documents ----------
const openUrl = path => docUrl(spot.tree.id, path);
function mark(text) {
  const at = query.trim() ? text.toLowerCase().indexOf(query.trim().toLowerCase()) : -1, to = at + query.trim().length;
  return at < 0 ? esc(text) : esc(text.slice(0, at)) + '<span class="search-highlight">' + esc(text.slice(at, to)) + '</span>' + esc(text.slice(to));
}
const docRow = (doc, tag) => '<div class="doc-row' + (doc.watched ? '' : ' is-unwatched') + '" data-path="' + esc(doc.path) + '"><a class="doc-row-main" href="' + esc(openUrl(doc.path)) + '"><span class="doc-title" title="' + esc(doc.title) + '">' + mark(doc.title) + '</span></a><div class="doc-row-right">'
  + (tag ? '<span class="doc-folder-tag">' + mark(doc.place) + '</span>' : '') + (doc.pending ? '<span class="pending-tag">Pending</span>' : '') + (doc.watched ? '' : '<span class="unwatched-tag">Not watched</span>')
  + '<time class="doc-date" datetime="' + esc(doc.at) + '">' + esc(when(doc.at)) + '</time><button type="button" class="row-more-btn" data-act="row" data-key="row ' + esc(doc.path) + '" aria-haspopup="menu" aria-expanded="false" aria-label="Document options: ' + esc(doc.title) + '">⋯</button></div></div>';
const cut = (docs, id, base = FEW) => { const n = all.get(id) || base; return docs.length <= n ? [docs, 0] : [docs.slice(0, n), docs.length - n]; };
const more = (id, n) => n ? '<button type="button" class="folder-more-btn" data-all="' + esc(id) + '" data-key="all ' + esc(id) + '">+ ' + n + ' more</button>' : '';

/** A folder that was made here and holds no document yet: shown as long as it is on the disk. */
let made = [], madeAsked = '';
function readMade(id) {
  const paths = remember('made ' + id) || [], key = id + '\n' + paths.length + paths.join('\n');
  if (key === madeAsked) return;
  if (!madeAsked.startsWith(id + '\n')) made = [];
  madeAsked = key;
  if (paths.length) void onDisk(id, paths).then(there => { if (key === madeAsked) { made = there; if (list && shown === id) drawList(); } }, () => {});
}
/** Asked from the top down: a folder that is gone is never asked for. */
async function onDisk(id, paths) {
  const read = new Map(), inside = dir => read.get(dir) || read.set(dir, foldersIn(id, dir)).get(dir);
  const there = async path => { const up = path.slice(0, Math.max(0, path.lastIndexOf('/'))); return (!up || await there(up)) && (await inside(up)).includes(path); };
  const found = await Promise.all(paths.map(there));
  return paths.filter((path, i) => found[i]);
}
const madeFolders = () => made.filter(path => !list.some(d => d.folder === path || d.folder.startsWith(path + '/'))).map(path => ({ folder: path, name: folderOf(path + '/x'), docs: [] }));
function folderGroup(group, shut) {
  const [docs, rest] = cut(group.docs, group.folder);
  return '<section class="folder-group' + (shut ? ' is-closed' : '') + '"><div class="folder-line"><button type="button" class="folder-head" aria-expanded="' + !shut + '" data-folder="' + esc(group.folder) + '" data-key="folder ' + esc(group.folder) + '"><span class="folder-head-left"><span class="folder-chevron">' + CHEVRON(11) + '</span><span>' + esc(group.name) + '</span></span><span class="folder-count">' + group.docs.length + '</span></button><button type="button" class="row-more-btn" data-act="folder-menu" data-key="folder menu ' + esc(group.folder) + '" aria-haspopup="menu" aria-expanded="false" aria-label="Folder options: ' + esc(group.name) + '">⋯</button></div><div class="doc-list">' + (shut ? '' : docs.map(d => docRow(d)).join('') + more(group.folder, rest)) + '</div></section>';
}

function drawList() {
  if (!list) { paint(part('list'), docsOf(shown).error ? '' : LOADING); return; }
  if (!list.length) { paint(part('list'), card('No documents yet. Add a Markdown or HTML file to this project.', button('secondary-btn', 'new-doc', '+ Add document').replace('data-key="new-doc', 'data-key="new-doc-empty')) + madeFolders().map(group => folderGroup(group, folds[group.folder] ?? false)).join('')); return; }
  const words = query.trim().toLowerCase(), order = orders.get(shown), by = sort === 'reading' && !order ? 'folder' : sort;
  $('#findBar', box).classList.toggle('is-open', finding);
  $('#findBtn', box)?.classList.toggle('is-active', finding);
  $('#findBtn', box)?.setAttribute('aria-expanded', String(finding));
  const hits = finding && words ? list.filter(d => d.title.toLowerCase().includes(words) || d.place.toLowerCase().includes(words)) : list;
  $('#findCount', box).textContent = finding && words ? hits.length + (hits.length === 1 ? ' match of ' : ' matches of ') + list.length : '';
  const away = list.filter(d => !d.watched).length, rest = docsOf(shown).more, choices = SORTS.filter(([id]) => id !== 'reading' || order);
  let html = '<div class="list-meta-bar"><span>' + [away ? away + ' not watched' : '', rest ? rest.count ? rest.count + (rest.atLeast ? '+' : '') + ' more not listed' : 'Some folders not listed' : ''].filter(Boolean).join(' · ') + '</span><div class="sort-wrap"><button type="button" class="sort-btn" id="sortBtn" data-act="sort" data-key="sort" aria-haspopup="menu" aria-expanded="false"><span>' + SORTS.find(([id]) => id === by)[1] + '</span>' + CHEVRON(10) + '</button><div class="menu-popover align-right" id="sortMenu" role="menu" aria-label="Order">'
    + choices.map(([id, name]) => '<button type="button" class="menu-item" role="menuitemradio" aria-checked="' + (id === by) + '" data-sort="' + id + '"><span>' + name + '</span><span class="menu-check">' + (id === by ? '✓' : '') + '</span></button>').join('') + '</div></div></div>';
  if (!hits.length) html += card('No matches for “' + esc(query.trim()) + '”.');
  else if (by === 'folder' && !(finding && words)) {
    const groups = [...byFolder(hits), ...madeFolders()].sort((a, b) => !a.folder - !b.folder || a.name.localeCompare(b.name, 'en'));
    const [shownGroups, restGroups] = cut(groups, ' folders', GROUPS);
    let pendingOpen = 0;
    html += shownGroups.map((group, i) => {
      // A large project opens on its first folder and at most three waiting folders, keeping DOM bounded.
      const openByDefault = list.length <= MANY || i === 0 || (pendingOpen < 3 && group.docs.some(d => d.pending) && ++pendingOpen);
      return folderGroup(group, folds[group.folder] ?? !openByDefault);
    }).join('') + more(' folders', restGroups);
  } else {
    const rank = d => order?.get(d.path) ?? Infinity;
    const sorted = [...hits].sort((a, b) => by === 'reading' ? (rank(a) === rank(b) ? a.path.localeCompare(b.path) : rank(a) - rank(b)) : by === 'date' ? String(b.at).localeCompare(String(a.at)) : 0);
    const id = ' ' + by, [shownDocs, restDocs] = cut(sorted, id, 100);
    html += '<div class="doc-list">' + shownDocs.map(d => docRow(d, true)).join('') + more(id, restDocs) + '</div>';
  }
  paint(part('list'), html);
}
export function find() {
  if (!list?.length) return;
  finding = true;
  drawList();
  $('#findInput', box).focus();
  $('#findInput', box).select();
}
/** What an agent asks to see here: a search, or a folder. */
export function arrive({ search, folder }) {
  if (!list) return spot ? undefined : true;
  if (!list.length) return false;
  const dir = String(folder || '').replace(/\/$/, '');
  if (search) {
    finding = true; query = search;
    $('#findInput', box).value = search;
    drawList();
    return true;
  }
  if (sort !== 'folder') { sort = 'folder'; drawList(); }
  let head = [...box.querySelectorAll('.folder-head')].find(node => node.dataset.folder === dir) || [...box.querySelectorAll('.folder-head')].find(node => node.dataset.folder.startsWith(dir + '/'));
  if (!head && byFolder(list).length > (all.get(' folders') || GROUPS)) { all.set(' folders', Infinity); drawList(); head = [...box.querySelectorAll('.folder-head')].find(node => node.dataset.folder === dir) || [...box.querySelectorAll('.folder-head')].find(node => node.dataset.folder.startsWith(dir + '/')); }
  if (!head) return false;
  if (head.getAttribute('aria-expanded') !== 'true') { folds[head.dataset.folder] = false; drawList(); head = [...box.querySelectorAll('.folder-head')].find(node => node.dataset.folder === head.dataset.folder); }
  head.scrollIntoView({ block: 'start' });
  return true;
}
export function escape() {
  if (!finding) return;
  finding = false; query = '';
  $('#findInput', box).value = '';
  drawList();
  $('#findBtn', box)?.focus({ preventScroll: true });
}

// ---------- Menu of one document, or of one folder ----------
const entry = (act, text, after = '') => '<button type="button" class="menu-item" role="menuitem" data-act="' + act + '">' + text + after + '</button>', LINE = '<div class="menu-divider"></div>';
/** How many notebooks: asked when the menu opens, the page does not wait for it. */
async function countNotes() {
  const said = $('[data-act="notebooks"] span', box), { notesOf } = said ? await import('./carnets.js') : {}, notes = notesOf?.(shown);
  await notes?.load();
  if (notes?.list?.length) said.textContent = ' (' + notes.list.length + ')';
}
function dropMenu(button, { path, folder = false, html, label }, x, y) {
  const menu = $('#docRowMenu', box);
  closeMenu();
  menu.dataset.path = path;
  menu.dataset.kind = folder ? 'folder' : 'file';
  menu.setAttribute('aria-label', label);
  menu.innerHTML = html;
  openMenu(button, menu);
  const { width, height } = menu.getBoundingClientRect();
  menu.style.left = Math.min(Math.max(8, x), innerWidth - width - 8) + 'px';
  menu.style.top = Math.max(8, Math.min(y, innerHeight - height - 8)) + 'px';
}
const pinEntry = path => entry('pin', pins().some(isPin(path)) ? 'Unpin from project page' : 'Pin to project page');
function rowMenu(row, x, y) {
  const { path } = row.dataset, doc = list.find(d => d.path === path);
  if (!doc) return;
  dropMenu($('.row-more-btn', row), { path, label: 'Document options', html: link('menu-item" role="menuitem', openUrl(path), 'Open') + link('menu-item" role="menuitem', classic({ project: shown, view: 'graph', graphScope: 'local', file: path }), 'Open local graph') + entry(doc.watched ? 'unwatch' : 'watch', doc.watched ? 'Stop watching' : 'Watch this file')
    + pinEntry(path) + entry('copy-path', 'Copy path') + LINE + entry('delete', 'Delete…') }, x, y);
}
/** The documents of a folder, those of its own folders included. */
const inside = folder => list.filter(d => d.path.startsWith(folder + '/'));
/** The review queue comes with the first menu of a folder: the page itself does not need it. */
let queue = null;
const waitingIn = folder => queue?.().rows.filter(r => r.kind === 'file' && r.tree === shown && r.path.startsWith(folder + '/')) || [];
async function folderMenu(folder, x, y) {
  queue ||= await import('./revue.js').then(module => module.queue, () => null);
  // Read after the wait: the list can be drawn again meanwhile.
  const button = open && $('[data-key="' + CSS.escape('folder menu ' + folder) + '"]', box), waits = folder ? waitingIn(folder).length : 0;
  if (!button) return;
  dropMenu(button, { path: folder, folder: true, label: 'Folder options', html: entry('new-here', 'New document…') + (!folder ? '' : entry('folder-here', 'New folder…') + LINE + entry('watch-folder', 'Watch this folder…') + (inside(folder).some(d => d.watched) ? entry('unwatch', 'Stop watching') : '')
    + (waits ? entry('snooze', 'Snooze reviews…', '<span class="menu-check">' + waits + '</span>') : '') + (folder.includes('/') ? pinEntry(folder) : '') + entry('folder-agents', 'Agent environment') + entry('copy-path', 'Copy path') + LINE + entry('delete', 'Delete…', '')) }, x, y);
}

const lost = () => toast('Context Room does not answer. Try again.');
/** The code may come late: the project, the path and the name are those of the click, and no question opens over another page. */
const scope = work => { const at = location.href; import('./portee.js').then(rules => work(rules, () => location.href === at), lost); };
function removeHere(path, folder) {
  const id = shown;
  Promise.all([import('./edition.js'), sheet('edition')]).then(([pen]) => pen.remove({ project: id, file: path, folder, done: () => {
    if (folder) remember('made ' + id, (remember('made ' + id) || []).filter(at => at !== path && !at.startsWith(path + '/')));
    void docsOf(id).load();
  } }), lost);
}
const wait = (button, work) => { button.disabled = true; return Promise.resolve(work).finally(() => { button.disabled = false; }); };
function onClick(event) {
  const button = event.target.closest('button, .menu-item'), menu = button?.closest('.menu-popover'), row = event.target.closest('.doc-row');
  if (!button) {
    // The whole row opens its document, like its name.
    if (row && !event.target.closest('a') && !event.metaKey && !event.ctrlKey && !String(getSelection())) go(openUrl(row.dataset.path));
    return;
  }
  const { act, all: every, folder, sort: next, pin } = button.dataset, menuPath = menu?.dataset.path, dir = menu?.dataset.kind === 'folder', name = () => dir ? folderOf(menuPath + '/x') : list?.find(d => d.path === menuPath)?.title || menuPath;
  const open = { worktrees: '#worktreeMenu', manage: '#manageMenu', sort: '#sortMenu' }[act];
  if (open) { openMenu(button, $(open, box)); if (act === 'manage') void countNotes(); return; }
  if (act === 'pin-menu') { openMenu(button, button.nextElementSibling); return; }
  if (act === 'row') {
    if (button.getAttribute('aria-expanded') === 'true') { closeMenu(); return; }
    const at = button.getBoundingClientRect();
    rowMenu(row, at.right - 215, at.bottom + 4);
    return;
  }
  if (act === 'folder-menu') {
    if (button.getAttribute('aria-expanded') === 'true') { closeMenu(); return; }
    const at = button.getBoundingClientRect();
    void folderMenu($('.folder-head', button.parentElement).dataset.folder, at.right - 215, at.bottom + 4);
    return;
  }
  if (act === 'window') setTimeout(() => { other = crypto.randomUUID(); update(); });
  if (button.matches('.menu-item')) closeMenu({ focus: button.tagName === 'BUTTON' });
  if (act === 'find') { if (finding) escape(); else find(); }
  else if (button.id === 'findEscBtn') escape();
  // The Hub reads the folders again now: its last answer can be thirty seconds old.
  else if (act === 'again') wait(button, api('/api/context-hub/refresh', { method: 'POST', body: {} }).then(refreshHub).then(() => { if (spot && problemOf(spot.project, spot.tree)) toast('Still not there.'); }, error => { toast(error.message); return refreshHub(); }));
  else if (act === 'new-doc') void run('create', 'document_', { id: shown });
  else if (act === 'notebooks') void run('create', 'notebooks', { id: shown });
  else if (act === 'new-folder') void run('create', 'folder', { id: shown });
  else if (act === 'recovery') void run('create', 'recovery', { id: shown });
  else if (act === 'hide') void run('hideProject', spot.project, !isHidden(spot.project));
  else if (act === 'confirm') void run('confirmLocation', spot);
  else if (act === 'restore' || act === 'dismiss') wait(button, run('watchRemoval', spot.tree.id, button.dataset.id, act));
  else if (act === 'trust') { button.textContent = 'Listing files…'; wait(button, run('trust', spot)).then(() => { button.textContent = 'Preview files to trust…'; }); }
  else if (act === 'undo') void run('undo', tools.trusted.get(spot.tree.id));
  else if (act === 'notices') { everyNotice = true; update(); }
  else if (act === 'reread') docsOf(shown).load();
  else if (act === 'copy-root') copy(spot.tree.root, 'Path copied');
  else if (act === 'copy-path') copy(menuPath, 'Path copied');
  else if (act === 'pin') togglePin(menuPath, dir ? 'folder' : 'file');
  else if (act === 'pinned-folder') { if (!arrive({ folder: button.dataset.dir })) toast('No document in this folder now.'); }
  else if (act === 'new-here') void run('create', 'document_', { id: shown, folder: menuPath });
  else if (act === 'folder-here') void run('create', 'folder', { id: shown, within: menuPath });
  else if (act === 'watch' || act === 'unwatch' || act === 'watch-folder') {
    const at = [shown, menuPath, name()];
    scope((rules, still) => act === 'watch' ? rules.watchFile(...at) : act === 'unwatch' ? rules.stopWatching(...at, dir, still) : rules.watchFolder(...at, still));
  }
  else if (act === 'snooze') void run('snooze', waitingIn(menuPath));
  else if (act === 'folder-agents') go(href({ project: shown, view: 'agents', section: 'folder', file: menuPath || '.' }));
  else if (act === 'delete') removeHere(menuPath, dir);
  else if (pin !== undefined) movePin(menuPath, Number(pin));
  else if (next) { sort = next; remember('sort', next); drawList(); }
  else if (every !== undefined) { all.set(every, (all.get(every) || (every === ' folders' ? GROUPS : every[0] === ' ' ? 100 : FEW)) + STEP); drawList(); }
  else if (folder !== undefined) { folds[folder] = button.getAttribute('aria-expanded') === 'true'; remember('folds ' + shown, folds); drawList(); }
}
