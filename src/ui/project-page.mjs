// The page of one project in the Hub (R3a): its name, its part of « To review », then tiles that lead into its docs.
// Loaded on demand by the Hub page (it calls the page's own functions and `state`). The first part is pure data:
// the Hub server imports it to keep the tiles of each project.

export const PROJECT_TILE_TYPES = ['agents', 'all', 'recent', 'folder', 'file'];
const MAX_TILES = 60;

export const projectTileKey = (tile) => tile.path ? tile.type + ':' + tile.path : tile.type;

function cleanTilePath(value) {
  if (typeof value !== 'string' || value.length > 1024) return '';
  const parts = value.split('/').filter(Boolean);
  return parts.length && !parts.some((part) => part === '.' || part === '..') ? parts.join('/') : '';
}

/** Unknown types, bad paths and repeats drop out. No `tiles` list = the default (worked out from the tree); an empty list is a real choice. */
export function normalizeProjectPage(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tiles)) return { version: 1, tiles: null };
  const seen = new Set();
  const tiles = [];
  for (const item of raw.tiles) {
    if (!item || !PROJECT_TILE_TYPES.includes(item.type)) continue;
    const tile = { type: item.type, size: item.size === 'half' ? 'half' : 'full' };
    if (item.type === 'folder' || item.type === 'file') {
      tile.path = cleanTilePath(item.path);
      if (!tile.path) continue;
    }
    const key = projectTileKey(tile);
    if (seen.has(key) || tiles.length >= MAX_TILES) continue;
    seen.add(key);
    tiles.push(tile);
  }
  return { version: 1, tiles };
}

/** The default page: one tile per top-level folder of the tree. « Agent files » (the header has « What agents load ») and « Recent docs » are opt-in. */
export const defaultProjectTiles = (folders = []) => folders.map((path) => ({ type: 'folder', path, size: 'half' }));

/** Each change returns a new list and never mutates. */
export function moveProjectTile(tiles, key, delta) {
  const index = tiles.findIndex((tile) => projectTileKey(tile) === key);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= tiles.length) return tiles;
  const next = [...tiles];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}
export const removeProjectTile = (tiles, key) => tiles.filter((tile) => projectTileKey(tile) !== key);
export function addProjectTile(tiles, tile) {
  const next = normalizeProjectPage({ tiles: [...tiles, tile] }).tiles;
  return next.length > tiles.length ? next : tiles;
}
export const sizeProjectTile = (tiles, key) => tiles.map((tile) => projectTileKey(tile) === key ? { ...tile, size: tile.size === 'full' ? 'half' : 'full' } : tile);

const TILE_INFO = {
  agents: ['Agent files', 'What agents load'],
  all: ['All docs', 'The whole tree'],
  recent: ['Recent docs', 'Go to the newest'],
};
const tileName = (tile) => TILE_INFO[tile.type]?.[0] || tile.path.split('/').pop() + (tile.type === 'folder' ? '/' : '');

const CSS = `
#projectPageHead{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 14px;padding:4px var(--page-gutter) 2px}
#projectPageHead h2{margin:0;font-size:20px}
#projectPageHead .pp-count{border:0;padding:0;background:none;color:var(--muted);font:inherit}
#projectPageHead button.pp-count{cursor:pointer;text-decoration:underline}
#projectPageHead .pp-end{margin-left:auto}
#projectGone{margin:6px var(--page-gutter) 10px}
#projectGone code{overflow-wrap:anywhere}
.pp-gone #reviewQueuePanel,.pp-gone #projectTiles,.pp-gone #projectDocs,.pp-gone #projectNotebooks,.pp-gone #projectTrust,.pp-gone #projectWatchRemovals,.pp-gone #projectAgentLevels{display:none}
.pp-tiles{display:grid;gap:10px;padding:12px var(--page-gutter)}
.pp-tiles-head{display:flex;align-items:center;gap:10px}
.pp-tiles-head h2{margin:0;font-size:15px}
.pp-tiles-head button{margin-left:auto}
.pp-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:0;padding:0;list-style:none}
.pp-grid>li{grid-column:span 2;display:flex;gap:6px;min-width:0}
.pp-grid>li.pp-half{grid-column:span 1}
.pp-tile{flex:1;min-width:0;min-height:56px;display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:2px 10px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:transparent;color:var(--text);text-align:left;cursor:pointer;font:inherit}
.pp-tile:hover,.pp-tile:focus-visible{border-color:var(--accent)}
.pp-tile svg{grid-row:span 2;width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.6}
.pp-tile strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pp-tile small{color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pp-edit{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
.pp-edit button,.pp-add button{min-width:34px;min-height:34px}
.pp-add{display:flex;flex-wrap:wrap;align-items:center;gap:6px;color:var(--muted)}
.pp-empty{color:var(--muted);margin:0}
#reviewQueuePanel.pp-none{display:none!important}
.pp-group{display:flex;align-items:center;gap:10px;padding:14px var(--page-gutter) 4px;cursor:pointer}
.pp-group button{margin-left:auto}
.pp-levels{display:grid;gap:6px;margin-bottom:12px}
.pp-levels h3,.pp-recent h3{margin:0;font-size:14px}
.pp-levels summary{display:flex;flex-wrap:wrap;gap:4px 10px;padding:8px 0;cursor:pointer}
.pp-levels summary span,.pp-list small{color:var(--muted)}
.pp-list{display:grid;gap:2px;margin:0;padding:0;list-style:none}
.pp-list li{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px;min-height:36px}
.pp-list li>span:last-child{margin-left:auto;color:var(--muted)}
.pp-link{border:0;background:none;color:var(--accent);font:inherit;padding:4px 0;min-height:32px;cursor:pointer;text-align:left}
@media (max-width:639px){.pp-grid>li.pp-half{grid-column:span 2}}
@media (pointer:coarse){.pp-edit button,.pp-add button,#projectPageHead button,#projectGone button,.pp-tiles-head button,.pp-link,.pp-group button{min-height:44px;min-width:44px}}
`;

const ICONS = {
  folder: '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4l2 2h9A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/>',
  file: '<path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6"/>',
  agents: '<path d="M12 3v3M7 8h10a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM9.5 13h.01M14.5 13h.01"/>',
  recent: '<path d="M12 7v5l3 2M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9z"/>',
};
ICONS.all = ICONS.folder;

/* global state, el, escapeHtml, api, setStatus, projectToReviewCount, renderGlobalProjectExplorer, renderContextHealth, openContextHubProject,
   openGlobalProjectInspection, openContextHubProjectPicker, returnToGlobalContextHubHome, globalProjectSelectedWorktree,
   globalProjectExplorerPageKey, globalProjectExpandedFolderKey, loadGlobalProjectExplorerPage, isExplorerCollapsed,
   isExplorerDesktopViewport, setExplorerCollapsedFromUser, applyExplorerCollapsed, agentContextProvider, AGENT_PROVIDER_LABELS,
   contextHubReviewItems, contextHubProjectForItem, openGlobalProjectExplorer,
   contextHubPrioritizedProjects, contextHubFolderMissing, projectListHidden, refreshContextHubUi */

// A copy on an unmounted disk keeps its root but is not available: no request goes to it.
const mounted = (worktree) => Boolean(worktree?.root) && worktree.available !== false;
const reviewCount = (project) => projectToReviewCount(project);
const fileRow = (file, detail, right = '') => '<li>' + (file.path ? '<button type="button" class="pp-link" data-pp-open="' + escapeHtml(file.path) + '">' + escapeHtml(file.name) + '</button>' : '<span>' + escapeHtml(file.name) + '</span>')
  + '<small>' + escapeHtml(detail) + '</small>' + (right ? '<span>' + escapeHtml(right) + '</span>' : '') + '</li>';

export function createProjectPage() {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const queue = el('reviewQueuePanel');
  const head = document.createElement('header');
  head.id = 'projectPageHead';
  head.hidden = true;
  const tiles = document.createElement('section');
  tiles.id = 'projectTiles';
  tiles.className = 'docqa-panel pp-tiles';
  tiles.setAttribute('aria-labelledby', 'projectTilesHeading');
  tiles.hidden = true;
  // « All docs » (R9) is its own module, fetched with the first project page.
  const docsBox = document.createElement('section');
  docsBox.id = 'projectDocs';
  docsBox.hidden = true;
  let docsView = null;
  let docCount = null;
  let moreView = null;
  // Order: docs, « To review », shortcuts.
  // P1-18 (T-c1): the folder of the project is gone: this notice replaces the queue, the docs and the shortcuts.
  const goneBox = document.createElement('section');
  goneBox.id = 'projectGone';
  goneBox.className = 'docqa-panel';
  goneBox.hidden = true;
  queue?.before(head, goneBox, docsBox);
  queue?.after(tiles);
  // « What agents load »: the agent files of each level (global, root, subfolders) with their tokens, above the checks.
  const levelsBox = document.createElement('section');
  levelsBox.className = 'pp-levels';
  levelsBox.id = 'projectAgentLevels';
  levelsBox.hidden = true;
  el('contextHealth')?.before(levelsBox);
  const levels = new Map();
  // A reply after a close is dropped.
  let generation = 0;
  let levelsShown = '';
  // The markup of one level (project-levels.mjs) comes with the first open of the panel.
  let levelMarkup = null;
  let recent = null;
  let entered = '';
  const pages = new Map();
  let editing = false;
  let toolsOpen = false;
  let toolsView = null;

  const currentProject = () => state.globalExplorerProjectKey && ['project', 'computer'].includes(state.globalExplorerMode)
    ? (state.contextHub?.projects || []).find((project) => project.projectKey === state.globalExplorerProjectKey) || null
    : null;
  const rootFolders = (project) => {
    const details = state.globalProjectExplorerDetails.get(globalProjectExplorerPageKey(project));
    return details ? (details.entries || []).filter((entry) => entry.type === 'directory' && !entry.name.startsWith('.')).map((entry) => entry.path) : null;
  };
  const tilesOf = (project) => pages.get(project.projectKey)?.page.tiles || defaultProjectTiles(rootFolders(project) || []);

  // One chain per project: a save waits for the load and for the previous save,
  // then sends the revision the server returned last, so quick edits never 409.
  const chains = new Map();
  const revisions = new Map();
  const enqueue = (key, step) => {
    const run = (chains.get(key) || Promise.resolve()).then(step);
    chains.set(key, run);
    return run;
  };

  function load(project) {
    const key = project.projectKey;
    if (pages.has(key)) return chains.get(key);
    pages.set(key, { page: { version: 1, tiles: null }, revision: '', loading: true });
    return enqueue(key, async () => {
      try {
        const data = await api('/api/context-hub/project-page?project=' + encodeURIComponent(key));
        revisions.set(key, data.revision || '');
        if (pages.get(key)?.loading) pages.set(key, data);
      } catch (error) {
        // No new read from here (it was an endless loop): the page says so and offers Retry.
        pages.set(key, { page: {}, failed: 1 });
        editing = false;
        setStatus(error.message);
      }
      sync();
    });
  }
  const failed = (project) => pages.get(project.projectKey)?.failed;

  function save(project, next) {
    const key = project.projectKey;
    const stored = pages.get(key);
    // Lot V: an edit made before the shortcuts are read would save the default list over them.
    if (!stored || stored.loading || stored.failed) return setStatus('Wait until the shortcuts have been read.');
    pages.set(key, { ...stored, page: { version: 1, tiles: next }, loading: false });
    sync();
    const run = enqueue(key, async () => {
      try {
        const data = await api('/api/context-hub/project-page', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ project: key, page: { tiles: next }, expectedRevision: revisions.get(key) || '' }),
        });
        revisions.set(key, data.revision || '');
        if (chains.get(key) === run) pages.set(key, data);
      } catch (error) {
        if (chains.get(key) === run) {
          pages.delete(key);
          revisions.delete(key);
          setStatus(error.message);
          void load(project);
        }
      }
      sync();
    });
    return run;
  }

  // The tree loader returns null while the same listing is in flight (just after a reload): wait for it.
  async function listing(project, directory) {
    for (let tries = 0; tries < 50; tries += 1) {
      const details = await loadGlobalProjectExplorerPage(project, { directory });
      if (details || !state.globalProjectExplorerLoading.has(globalProjectExplorerPageKey(project, { directory, query: '' }))) return details;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return null;
  }

  // A path is asked for only once its parent listing shows it: a gone path never costs a 404.
  async function listedInProject(project, path, type) {
    const parts = path.split('/');
    for (let index = 0; index < parts.length; index += 1) {
      const child = parts.slice(0, index + 1).join('/');
      const directory = parts.slice(0, index).join('/');
      const wanted = index === parts.length - 1 ? type : 'directory';
      const has = (page) => (page?.entries || []).some((entry) => entry.type === wanted && entry.path === child);
      // Lot V: a folder lists 250 entries a page; the path may sit on a later page.
      let details = await listing(project, directory);
      for (let more = 0; details?.nextCursor != null && !has(details) && more < 20; more += 1) {
        details = await loadGlobalProjectExplorerPage(project, { directory, cursor: details.nextCursor, force: true });
      }
      if (!has(details)) return false;
    }
    return true;
  }

  async function revealFolder(project, folder) {
    const parts = folder.split('/');
    for (let index = 0; index < parts.length; index += 1) {
      const parent = parts.slice(0, index).join('/');
      const child = parts.slice(0, index + 1).join('/');
      const details = await listing(project, parent);
      // Only a folder seen in its parent's listing is asked for: a gone folder never costs a 404.
      if (!(details?.entries || []).some((entry) => entry.type === 'directory' && entry.path === child)) {
        setStatus(folder + ' is not in this project any more');
        return;
      }
      state.globalProjectExpandedFolders.add(globalProjectExpandedFolderKey(project, child));
    }
    await loadGlobalProjectExplorerPage(project, { directory: folder });
    showTree();
    window.requestAnimationFrame(() => {
      const row = [...document.querySelectorAll('#globalProjectList [data-global-project-folder]')].find((node) => node.dataset.globalProjectFolder === folder);
      row?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      row?.focus({ preventScroll: true });
    });
  }

  function showTree() {
    if (isExplorerCollapsed() || !isExplorerDesktopViewport()) setExplorerCollapsedFromUser(false);
    renderGlobalProjectExplorer();
  }

  function openFile(project, filePath) {
    const worktree = globalProjectSelectedWorktree(project);
    listedInProject(project, filePath, 'file').then((found) => {
      if (!found) return setStatus(filePath + (/(^|\/)\./.test(filePath) ? ' is not in the tree: hidden files may be off in Settings' : ' is not in this project any more'));
      if (!isExplorerDesktopViewport()) setExplorerCollapsedFromUser(true);
      return openContextHubProject(worktree?.id || project.id, { filePath });
    }).catch((error) => setStatus(error.message));
  }

  // « Recent docs » lists the newest docs of this project under the shortcuts; a second press hides it.
  function toggleRecent(project) {
    const worktree = globalProjectSelectedWorktree(project);
    if (!mounted(worktree)) return setStatus('This project has no local copy on this device');
    const key = worktree.id;
    if (recent?.key === key) recent = null;
    else {
      recent = { key, files: null };
      api('/api/context-hub/project-recent?projectId=' + encodeURIComponent(key))
        .then((data) => { if (recent?.key === key) recent.files = data.files || []; }, (error) => { if (recent?.key === key) recent.error = error.message; })
        .finally(sync);
    }
    sync();
  }

  function recentMarkup(project) {
    if (!recent || recent.key !== globalProjectSelectedWorktree(project)?.id) return '';
    const when = (value) => new Date(value).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    return '<div class="pp-recent" id="projectRecentDocs"><h3>Recent docs</h3>' + (recent.error ? '<p class="pp-empty">' + escapeHtml(recent.error) + '</p>'
      : !recent.files ? '<p class="pp-empty">Reading…</p>'
      : recent.files.length ? '<ul class="pp-list">' + recent.files.map((file) => fileRow({ path: file.path, name: file.path.split('/').pop() }, file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : '', when(file.updatedAt))).join('') + '</ul>'
      : '<p class="pp-empty">No doc yet.</p>') + '</div>';
  }

  function syncLevels(project) {
    const worktree = project && state.projectAgentsOpen ? globalProjectSelectedWorktree(project) : null;
    levelsBox.hidden = !mounted(worktree);
    if (levelsBox.hidden) return void (levelsShown = '');
    const provider = agentContextProvider();
    const key = worktree.id + '|' + provider;
    if (!levels.has(key)) {
      levels.set(key, null);
      const asked = generation;
      const keep = (data) => { if (asked === generation) levels.set(key, data); };
      Promise.all([api('/api/context-hub/project-agents?projectId=' + encodeURIComponent(worktree.id) + '&provider=' + encodeURIComponent(provider)), import('/assets/ui/project-levels.mjs')])
        .then(([data, module]) => { levelMarkup = module.levelMarkup; keep(data); }, (error) => keep({ error: error.message }))
        .finally(sync);
    }
    const data = levels.get(key);
    // Drawn again only when its data changes, so an open or closed level stays as the person left it.
    const shown = key + (data ? data.error ? ':error' : ':ready' : ':loading');
    if (shown === levelsShown) return;
    levelsShown = shown;
    levelsBox.innerHTML = '<h3>Per level · ' + escapeHtml(AGENT_PROVIDER_LABELS[provider] || provider) + '</h3>'
      + (!data ? '<p class="pp-empty">Reading agent files…</p>' : data.error ? '<p class="pp-empty">' + escapeHtml(data.error) + '</p>' : data.levels.map((level) => levelMarkup(level, provider, fileRow)).join(''));
  }

  // « Skills & MCP » is its own module (skills-mcp.mjs), fetched on the first press and placed under the shortcuts.
  function syncTools(project) {
    const worktree = project && toolsOpen ? globalProjectSelectedWorktree(project) : null;
    const id = mounted(worktree) ? worktree.id : '';
    if (!toolsView) {
      if (!id) return;
      toolsView = import('/assets/ui/skills-mcp.mjs').then((module) => module.createSkillsMcp(tiles, (filePath) => {
        const now = currentProject();
        if (now) openFile(now, filePath);
      }, () => {
        toolsOpen = false;
        sync();
        head.querySelector('[data-pp-tools]')?.focus();
      }));
      toolsView.catch((error) => {
        toolsView = null;
        toolsOpen = false;
        setStatus(error.message);
        sync();
      });
    }
    toolsView.then((view) => view.show(id), () => {});
  }

  function openTile(project, tile) {
    if (tile.type === 'file') openFile(project, tile.path);
    else if (tile.type === 'folder') void revealFolder(project, tile.path).catch((error) => setStatus(error.message));
    else if (tile.type === 'agents') openAgents(project);
    else if (tile.type === 'recent') toggleRecent(project);
    else {
      showTree();
      window.requestAnimationFrame(() => el('globalProjectList')?.querySelector('.global-project-tree-entry')?.focus());
    }
  }

  function openAgents(project) {
    state.projectAgentsOpen = true;
    openGlobalProjectInspection('startup', project);
    window.requestAnimationFrame(() => el('contextHealthPanel')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  }

  function tileMarkup(tile, index, count) {
    const key = escapeHtml(projectTileKey(tile));
    const name = tileName(tile);
    const hint = tile.path || TILE_INFO[tile.type][1];
    const kind = tile.type === 'folder' ? 'Folder' : tile.type === 'file' ? 'File' : '';
    // Under the name: a folder's doc count, a file's folder.
    const docs = tile.type === 'folder' ? docCount?.(tile.path) : null;
    const sub = !kind ? hint : docs != null ? docs + (docs === 1 ? ' doc' : ' docs') : tile.type === 'file' && tile.path.includes('/') ? tile.path.slice(0, tile.path.lastIndexOf('/') + 1) : kind;
    return '<li class="pp-' + tile.size + '"><button class="pp-tile" type="button" data-tile-type="' + tile.type + '" data-project-tile="' + key + '" title="' + escapeHtml(hint) + '"'
      + (kind ? ' aria-label="' + kind + ' ' + escapeHtml(name.replace(/\/$/, '')) + '"' : '') + '>'
      + '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICONS[tile.type] + '</svg><strong>' + escapeHtml(name) + '</strong><small>' + escapeHtml(sub) + '</small></button>'
      + (editing ? '<span class="pp-edit">'
        + '<button type="button" data-tile-move="-1" data-tile-key="' + key + '" aria-label="Move ' + escapeHtml(name) + ' up"' + (index ? '' : ' disabled') + '>↑</button>'
        + '<button type="button" data-tile-move="1" data-tile-key="' + key + '" aria-label="Move ' + escapeHtml(name) + ' down"' + (index < count - 1 ? '' : ' disabled') + '>↓</button>'
        + '<button type="button" data-tile-size data-tile-key="' + key + '" aria-label="' + (tile.size === 'full' ? 'Half width' : 'Full width') + ' · ' + escapeHtml(name) + '">' + (tile.size === 'full' ? '½' : '⇔') + '</button>'
        + '<button type="button" data-tile-remove data-tile-key="' + key + '" aria-label="Remove ' + escapeHtml(name) + '">✕</button></span>' : '')
      + '</li>';
  }

  function sync() {
    const project = currentProject();
    // Tabs: Projects · <this project> · Computer. Inside a project, Projects leads back to the list (decision 8).
    const tabProject = state.globalExplorerProjectKey && (state.contextHub?.projects || []).find((item) => item.projectKey === state.globalExplorerProjectKey);
    const tab = document.querySelector('[data-global-explorer-mode="project"]');
    if (tab) {
      tab.hidden = !tabProject;
      tab.textContent = tabProject ? tabProject.title || tabProject.id : '';
    }
    const back = document.querySelector('[data-global-explorer-mode="projects"]');
    const inProject = Boolean(tabProject) && state.globalExplorerMode === 'project';
    back?.toggleAttribute('data-global-explorer-back', inProject);
    for (const name of ['title', 'aria-label']) {
      if (inProject) back?.setAttribute(name, 'Back to projects');
      else back?.removeAttribute(name);
    }
    head.hidden = tiles.hidden = !project;
    const gone = Boolean(project) && contextHubFolderMissing(project);
    document.body.classList.toggle('pp-gone', gone);
    goneBox.hidden = !gone;
    if (gone) {
      const root = globalProjectSelectedWorktree(project).root;
      const markup = '<p><strong>Folder not found:</strong> <code>' + escapeHtml(root) + '</code></p><p class="pp-empty">Put the folder back at this place, then check again. '
        + (projectListHidden().includes(project.projectKey) ? 'This project is hidden from the Projects list.</p>' : 'Or hide the project: nothing is deleted.</p><button class="secondary" type="button" data-pp-hide>Hide project</button>') + '<button class="secondary" type="button" data-pp-check>Check again</button>';
      if (goneBox.dataset.shown !== markup) goneBox.innerHTML = goneBox.dataset.shown = markup;
      head.querySelector('[data-pp-more]')?.remove();
      setHead('<button class="secondary pp-back" type="button" data-pp-home>‹ To review</button><h2>' + escapeHtml(project.title || project.id) + '</h2>');
      entered = project.projectKey;
      editing = toolsOpen = false;
      return;
    }
    const toReview = reviewCount(project);
    band(project);
    syncLevels(project);
    syncTools(project);
    if (project || docsView) (docsView ||= import('/assets/ui/project-docs.mjs').then((module) => module.createProjectDocs(docsBox, (filePath) => {
      const now = currentProject();
      if (now) openFile(now, filePath);
    }, sync))).then((view) => { docCount = view.count; view.show(currentProject()); }, (error) => setStatus(error.message));
    // Trust, notebooks and ⋯ (R12) are their own module too.
    if (project || moreView) (moreView ||= import('/assets/ui/project-more.mjs').then((module) => module.createProjectMore(head, docsBox))).then((view) => view.show(currentProject()), (error) => setStatus(error.message));
    group();
    if (!project) {
      editing = false;
      toolsOpen = false;
      entered = '';
      return;
    }
    // Below 981 px the Explorer is a drawer: entering a project closes it, so it never covers the page.
    if (entered !== project.projectKey) {
      entered = project.projectKey;
      if (!isExplorerDesktopViewport()) applyExplorerCollapsed(true);
      if (failed(project)) pages.delete(entered);
    }
    if (!pages.has(project.projectKey)) void load(project);
    const all = (state.contextHub?.projects || []).reduce((sum, item) => sum + reviewCount(item), 0);
    setHead('<button class="secondary pp-back" type="button" data-pp-home>‹ To review' + (all ? ' · ' + all : '') + '</button><h2>' + escapeHtml(project.title || project.id) + '</h2>'
      + (toReview ? '<button class="pp-count" type="button" data-pp-queue>' + toReview + ' to review</button>' : '<span class="pp-count">' + (project.localReviewCount == null && project.available !== false ? 'Checking…' : 'Nothing to review') + '</span>')
      + '<button class="secondary pp-end" type="button" data-pp-tools aria-expanded="' + toolsOpen + '">Skills &amp; MCP</button>'
      + '<button class="secondary" type="button" data-pp-agents aria-expanded="' + String(Boolean(state.projectAgentsOpen)) + '">What agents load</button>');
    const list = tilesOf(project);
    const keys = new Set(list.map(projectTileKey));
    const addable = [{ type: 'agents' }, { type: 'all' }, { type: 'recent' }, ...(rootFolders(project) || []).map((path) => ({ type: 'folder', path }))]
      .filter((tile) => !keys.has(projectTileKey(tile)));
    tiles.innerHTML = '<div class="pp-tiles-head"><h2 id="projectTilesHeading">Shortcuts</h2>' + (failed(project) ? '<span class="pp-empty">The shortcuts of this project could not be read.</span><button class="secondary" type="button" data-tiles-retry>Retry'
      : '<button class="secondary" type="button" data-tiles-edit' + (pages.get(project.projectKey)?.loading ? ' disabled' : '') + ' aria-pressed="' + editing + '">' + (editing ? 'Done' : 'Edit')) + '</button></div>'
      + (list.length ? '<ul class="pp-grid">' + list.map((tile, index) => tileMarkup(tile, index, list.length)).join('') + '</ul>' : '<p class="pp-empty">No shortcut. Edit adds one; ⋯ › Pin to project page in the tree pins a file or a folder.</p>')
      + (editing && addable.length ? '<div class="pp-add">Add: ' + addable.map((tile) => '<button class="secondary" type="button" data-tile-add="' + escapeHtml(JSON.stringify(tile)) + '">' + escapeHtml(tileName(tile)) + '</button>').join('') + '</div>' : '')
      + recentMarkup(project);
  }

  // Redrawn only on a change; ⋯ (project-more.mjs) and the focus stay.
  let headShown = '';
  function setHead(markup) {
    if (markup === headShown) return;
    headShown = markup;
    const more = head.querySelector('[data-pp-more]');
    const focused = head.contains(document.activeElement) ? [...document.activeElement.attributes].find((item) => item.name.startsWith('data-pp-'))?.name : '';
    head.innerHTML = markup;
    if (more) head.append(more);
    if (focused) head.querySelector('[' + focused + ']')?.focus({ preventScroll: true });
  }

  // On « To review » (all projects), one heading per project run: « Name · N », then Open project ›.
  const reviewList = el('reviewQueue');
  const watcher = new MutationObserver(group);
  // The band hides only when nothing of this project would show in it (not while the queue is unknown).
  function band(project) {
    const busy = (key) => reviewCount(project) || contextHubReviewItems().some((item) => contextHubProjectForItem(item)?.projectKey === key)
      || (state.contextHub?.workingDrafts || []).some((draft) => draft.projectKey === key) || !el('reviewFlowPanel')?.hidden;
    queue?.classList.toggle('pp-none', Boolean(project && state.contextHubReviewQueueReady && project.localReviewCount != null && !busy(project.projectKey)));
  }

  function group() {
    if (!reviewList) return;
    watcher.disconnect();
    for (const node of reviewList.querySelectorAll(':scope > .pp-group')) node.remove();
    const project = currentProject();
    band(project);
    if (!project) {
      const all = contextHubReviewItems();
      const items = new Map(all.map((item) => [item.id, item]));
      const order = new Map(contextHubPrioritizedProjects(state.contextHub?.projects || []).map((item, index) => [item.projectKey, index]));
      const rank = (owner) => owner ? order.get(owner.projectKey) ?? order.size : order.size + 1;
      // One group per project, in project order (N2); rows keep their order inside a group.
      const rows = [...reviewList.querySelectorAll(':scope > [data-context-room-review-entry]')]
        .map((row, index) => ({ row, index, owner: contextHubProjectForItem(items.get(row.dataset.contextRoomReviewEntry)) }))
        .sort((left, right) => rank(left.owner) - rank(right.owner) || left.index - right.index);
      const anchor = rows[0] && document.createComment('');
      rows[0]?.row.before(anchor);
      for (const { row } of rows) anchor.before(row);
      anchor?.remove();
      // The count is the project's whole review, not the rows shown (the list stops at 80).
      rows.forEach(({ row, owner }, index) => {
        if (!owner || owner.projectKey === rows[index - 1]?.owner?.projectKey) return;
        const header = document.createElement('div');
        header.className = 'pp-group';
        header.dataset.ppGroup = owner.projectKey;
        header.innerHTML = '<strong>' + escapeHtml(owner.title || owner.id) + ' · ' + reviewCount(owner) + '</strong><button class="secondary" type="button">Open project ›</button>';
        header.addEventListener('click', (event) => {
          event.stopPropagation();
          void openGlobalProjectExplorer(owner).catch((error) => setStatus(error.message));
        });
        row.before(header);
      });
    }
    // Lot I: a checkout name once per group.
    let last;
    for (const row of reviewList.querySelectorAll(':scope > *')) {
      const label = row.querySelector('.context-hub-worktree-label');
      if (label) label.hidden = label.textContent === last;
      last = label?.textContent;
    }
    watcher.observe(reviewList, { childList: true });
  }

  head.addEventListener('click', (event) => {
    const project = currentProject();
    if (!project) return;
    if (event.target.closest('[data-pp-home]')) void returnToGlobalContextHubHome().catch((error) => setStatus(error.message));
    else if (event.target.closest('[data-pp-queue]')) queue?.scrollIntoView({ block: 'start' });
    else if (event.target.closest('[data-pp-agents]')) {
      if (state.projectAgentsOpen) closeAgents();
      else openAgents(project);
    } else if (event.target.closest('[data-pp-tools]')) {
      if (!toolsOpen && !mounted(globalProjectSelectedWorktree(project))) return setStatus('This project has no local copy on this device');
      toolsOpen = !toolsOpen;
      sync();
    }
  });

  goneBox.addEventListener('click', (event) => {
    const project = currentProject();
    // The Hub reads the folders again; a project that is back opens as on its first visit.
    if (project && event.target.closest('[data-pp-check]')) {
      return void Promise.resolve(refreshContextHubUi()).then(() => {
        const now = currentProject();
        if (!now || contextHubFolderMissing(now)) return setStatus('Folder still not found');
        return openContextHubProject(globalProjectSelectedWorktree(now)?.id || now.id);
      }).catch((error) => setStatus(error.message));
    }
    if (!project || !event.target.closest('[data-pp-hide]')) return;
    const name = project.title || project.id;
    import('/assets/ui/project-more.mjs').then((module) => module.setProjectHidden([project.projectKey], true))
      .then(() => returnToGlobalContextHubHome())
      .then(() => setStatus(name + ' is hidden from the Projects list · search or ⌘K still finds it'), (error) => setStatus(error.message));
  });

  levelsBox.addEventListener('click', (event) => {
    const button = event.target.closest('[data-pp-open]');
    const create = event.target.closest('[data-pp-create]');
    const project = currentProject();
    if (button && project) openFile(project, button.dataset.ppOpen);
    // An empty file, accepted at once; it opens to be written. A file already there just opens.
    if (create && project) {
      const id = globalProjectSelectedWorktree(project)?.id || project.id;
      const filePath = create.dataset.ppCreate;
      create.disabled = true;
      api('/api/markdown/create', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: filePath, ifMissing: true }), targetProjectId: id })
        .then(() => { generation += 1; levels.clear(); return openContextHubProject(id, { filePath }); })
        .catch((error) => { create.disabled = false; setStatus(error.message); });
    }
  });

  function closeAgents() {
    state.projectAgentsOpen = false;
    generation += 1;
    levels.clear();
    renderContextHealth();
    sync();
  }

  tiles.addEventListener('click', (event) => {
    const project = currentProject();
    if (!project) return;
    const button = event.target.closest('button');
    if (!button) return;
    const retry = button.matches('[data-tiles-retry]');
    if (retry) pages.delete(project.projectKey);
    if (retry || button.matches('[data-tiles-edit]')) {
      editing = !retry && !editing;
      sync();
      // The keyboard stays on the button that replaces Retry (Edit, or Retry again).
      if (retry) void load(project).then(() => tiles.querySelector('.pp-tiles-head button')?.focus());
      return;
    }
    if (button.dataset.ppOpen) return openFile(project, button.dataset.ppOpen);
    const tile = button.dataset.projectTile && tilesOf(project).find((item) => projectTileKey(item) === button.dataset.projectTile);
    if (tile) return openTile(project, tile);
    const list = tilesOf(project);
    const key = button.dataset.tileKey;
    if (button.dataset.tileMove) void save(project, moveProjectTile(list, key, Number(button.dataset.tileMove)));
    else if (button.matches('[data-tile-size]')) void save(project, sizeProjectTile(list, key));
    else if (button.matches('[data-tile-remove]')) void save(project, removeProjectTile(list, key));
    else if (button.dataset.tileAdd) void save(project, addProjectTile(list, { ...JSON.parse(button.dataset.tileAdd), size: 'half' }));
  });

  // « What agents load » is a side panel that closes; it is not a third page.
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'secondary';
  close.dataset.ppClose = '';
  close.textContent = 'Close';
  close.addEventListener('click', closeAgents);
  el('contextHealthPanel')?.querySelector('h2')?.after(close);

  return {
    sync,
    /** Pins a file or a folder of the tree (⋯ › Pin to project page). */
    async pin(project, target) {
      // A pin never replaces shortcuts that were not read: it reads them again first.
      if (failed(project)) pages.delete(project.projectKey);
      await load(project);
      if (failed(project)) return;
      const list = tilesOf(project);
      const next = addProjectTile(list, { type: target.kind === 'folder' ? 'folder' : 'file', path: target.path, size: 'half' });
      if (next === list) return setStatus('Already on the project page');
      await save(project, next);
      setStatus('Pinned to the project page');
    },
  };
}
