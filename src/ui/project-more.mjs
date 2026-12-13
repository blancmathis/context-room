// What only the Files view offered, now on the project page (R12): « Trust the current versions » while no file of the
// project is accepted, the project's notebooks, and a ⋯ button (hide the project, the internal Hub folder, Trust…).
// Loaded on demand with the first project page; it calls the page's own functions and `state`.

/* global importUi, state, IS_HOSTED_HUB, escapeHtml, setStatus, globalProjectSelectedWorktree, api, showSettingsPage, openSettingsSearchItem,
   captureNotebookApi, openContextRoomNotebook, openGlobalExplorerContextMenu, applyContextHubAttentionState, renderGlobalProjectExplorer,
   projectListPrefs, projectListHidden, saveProjectListPrefs, confirmReviewUndo */

const CSS = `#projectTrust{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;margin:0 var(--page-gutter) 12px;padding:12px 16px;border-radius:var(--native-radius-group);background:var(--native-selection)}
#projectTrust button{padding:4px 0;line-height:1.3;color:var(--accent-fg)}
#projectNotebooks{padding:0 var(--page-gutter) 12px}
#projectTrust p{margin:0;flex:1 1 240px}
@media(max-width:639px){#projectTrust{padding-inline:12px;column-gap:8px}#projectTrust button{flex:1;text-wrap:balance}#projectTrust [data-pp-trust]{flex:1.22}#projectTrust p{flex-basis:100%}}
#projectNotebooks h2{margin:18px 0 6px;font-size:15px}
#projectNotebooks ul{display:flex;flex-wrap:wrap;gap:6px;margin:0;padding:0;list-style:none}
@media (pointer:coarse){#projectTrust button,#projectNotebooks button,#projectPageHead [data-pp-more]{min-height:44px;min-width:44px}}`;

const mounted = (worktree) => Boolean(worktree?.root) && worktree.available !== false;
const byDate = (left, right) => String(right.changedAt || '').localeCompare(String(left.changedAt || ''));

export function createProjectMore(head, docsBox) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const trust = document.createElement('div');
  trust.id = 'projectTrust';
  trust.hidden = true;
  // The offer comes after a read: say it.
  trust.setAttribute('role', 'status');
  head.after(trust);
  const notes = document.createElement('section');
  notes.id = 'projectNotebooks';
  notes.setAttribute('aria-labelledby', 'projectNotebooksHeading');
  notes.hidden = true;
  docsBox.after(notes);
  const notebooks = new Map();
  let entered = '';

  const current = () => (state.contextHub?.projects || []).find((project) => project.projectKey === state.globalExplorerProjectKey) || null;
  const worktreeOf = (project) => globalProjectSelectedWorktree(project) || project;

  async function ask(map, key, load) {
    map.set(key, null);
    try { map.set(key, await load()); } catch { map.set(key, undefined); }
    render();
  }

  function render() {
    const project = current();
    const shown = Boolean(project) && !head.hidden;
    // The offer comes from the Hub snapshot's cheap hint (no file of the project accepted yet), never from a
    // request of its own: only the dialog reads the exact list and its count.
    const worktree = shown && worktreeOf(project);
    const offer = mounted(worktree) && worktree.trustOffered === true && !IS_HOSTED_HUB;
    // T-c1 P1-9: after Trust, the whole confirmation stays where Trust was pressed, with its Undo.
    const done = !offer && worktree && state.trustDone?.projectId === worktree.id && state.trustDone;
    const kind = offer ? 'offer' : done ? 'done' : '';
    trust.hidden = !kind;
    // The banner says the Trust in full: the top bar does not repeat it, cut short.
    const bar = document.getElementById('status');
    if (done && bar?.textContent.startsWith('Trusted ')) bar.setAttribute('data-quiet', '');
    // A Hub refresh must not replace the button under a click.
    if (kind && trust.dataset.kind !== kind) {
      trust.dataset.kind = kind;
      trust.innerHTML = done ? '<p><strong>Trusted ' + done.count + ' current version' + (done.count === 1 ? '' : 's') + '.</strong> Agents now get them. Later changes still go to review.</p>'
        + '<button class="secondary" type="button" data-pp-trust-undo>Undo…</button>'
        : '<p><strong>No file is accepted yet, so agents get none.</strong></p>'
        + '<button class="secondary" type="button" data-pp-trust>Trust the current versions…</button><button class="secondary" type="button" data-pp-scope>Documents to review ›</button>';
    }
    // Lot P: a file an agent took out of review gets a « Restore » notice under the banner (module on demand).
    const removals = mounted(worktree) && worktree.watchRemovals?.length;
    if (removals || document.getElementById('projectWatchRemovals')) importUi('/assets/ui/watch-removals.mjs').then((module) => module.renderWatchRemovals('projectWatchRemovals', (box) => trust.after(box), removals ? [worktree] : []), () => {});
    const list = shown ? notebooks.get(project.projectKey) : null;
    notes.hidden = !list?.length;
    if (list?.length) {
      notes.innerHTML = '<h2 id="projectNotebooksHeading">Notebooks · ' + list.length + '</h2><ul>'
        + list.map((item) => '<li><button class="secondary" type="button" data-pp-notebook="' + escapeHtml(item.id) + '">' + escapeHtml(item.title || item.id) + '</button></li>').join('') + '</ul>';
    }
  }

  function show(project) {
    if (project && !head.hidden && !head.querySelector('[data-pp-more]')) head.insertAdjacentHTML('beforeend', '<button class="secondary" type="button" data-pp-more aria-haspopup="menu" aria-expanded="false">⋯</button>');
    // The page keeps ⋯ from one project to the next: its name follows.
    if (project) head.querySelector('[data-pp-more]')?.setAttribute('aria-label', 'Project actions · ' + (project.title || project.id));
    if (!project) entered = '';
    const worktree = project && worktreeOf(project);
    // Notebooks are read again each time the page is entered: one may have been made from the tree.
    if (mounted(worktree) && entered !== project.projectKey) {
      entered = project.projectKey;
      void ask(notebooks, project.projectKey, async () => [...((await captureNotebookApi(project.id).api('/api/notebooks')).notebooks || [])].sort(byDate));
    }
    render();
  }

  // ⋯ says whether its menu is open.
  const menu = document.getElementById('explorerContextMenu');
  if (menu) new MutationObserver(() => head.querySelector('[data-pp-more]')?.setAttribute('aria-expanded', String(!menu.hidden && state.globalExplorerContextTarget?.kind === 'project')))
    .observe(menu, { attributes: true, attributeFilter: ['hidden'] });
  head.addEventListener('click', (event) => {
    const project = current();
    if (project && event.target.closest('[data-pp-more]')) openGlobalExplorerContextMenu(event, { scope: 'project', kind: 'project', path: '', projectKey: project.projectKey });
  });
  // « Documents to review » is the list Trust takes: Settings opens on it. The settings of the project load first.
  const scope = (tries) => {
    if (state.page !== 'settings') return;
    const ready = document.getElementById('watchAllow');
    if (ready || tries === 50) openSettingsSearchItem('watched-paths');
    if (!ready && tries) setTimeout(scope, 100, tries - 1);
  };
  trust.addEventListener('click', (event) => {
    const project = current();
    const trigger = event.target.closest('[data-pp-trust]');
    if (project && trigger) void showTrustCurrentVersionsDialog(worktreeOf(project).id, project.title || project.id, { trigger }).catch((error) => setStatus(error.message));
    if (event.target.closest('[data-pp-trust-undo]')) confirmReviewUndo(state.trustDone?.id);
    if (project && event.target.closest('[data-pp-scope]')) {
      showSettingsPage();
      scope(50);
    }
  });
  notes.addEventListener('click', (event) => {
    const project = current();
    const button = event.target.closest('[data-pp-notebook]');
    if (!project || !button) return;
    const reload = () => { entered = ''; show(current()); };
    openContextRoomNotebook('', { projectId: project.id, resourceId: button.dataset.ppNotebook, onClosed: reload }).catch((error) => setStatus(error.message));
  });

  return { show };
}

// The Trust dialog is its own module (lot T); the banner, ⋯ and a new project open it here.
export const showTrustCurrentVersionsDialog = (...args) => importUi('/assets/ui/project-trust.mjs').then((module) => module.showTrustCurrentVersionsDialog(...args));

// Hidden projects are Hub state (lot H, 2026-11-30): an agent hides one with `context-room project hide`.
export async function setProjectHidden(projectKeys, hidden) {
  applyContextHubAttentionState(await api("/api/context-hub/hidden-projects", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectKeys, hidden }) }));
  renderGlobalProjectExplorer();
}

// ⋯ « Hide from / Show in the Projects list ».
export function toggleProjectHidden(project) {
  const hide = !projectListHidden().includes(project.projectKey), name = project.title || project.id;
  return setProjectHidden([project.projectKey], hide).then(() => setStatus(name + (hide ? " is hidden from the Projects list · search or ⌘K still finds it" : " is back in the Projects list")), (error) => setStatus(error.message));
}

// A list hidden in this browser before goes to the Hub once, then leaves the browser. Other fields stay.
export async function moveHiddenProjectsToHub() {
  const { hidden, ...prefs } = projectListPrefs();
  if (!Array.isArray(hidden)) return;
  const keys = hidden.filter((key) => !projectListHidden().includes(key) && state.contextHub?.projects?.some((project) => project.projectKey === key));
  if (keys.length) await setProjectHidden(keys, true);
  saveProjectListPrefs(prefs);
}
