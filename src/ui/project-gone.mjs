// P1-18 (T-c1): the folder of a project is gone. One notice replaces the queue, the docs and the shortcuts of its
// page: « Folder not found: <path> », Hide project, Check again. Loaded on demand, with the first such project.

/* global importUi, escapeHtml, setStatus, globalProjectSelectedWorktree, contextHubFolderMissing, projectListHidden, refreshContextHubUi,
   openContextHubProject, returnToGlobalContextHubHome, isExplorerDesktopViewport, applyExplorerCollapsed */

const CSS = `.pp-gone :is(#reviewQueuePanel,#projectTiles,#projectDocs,#projectNotebooks,#projectTrust,#projectWatchRemovals,#projectAgentLevels){display:none}
#projectGone{margin:6px var(--page-gutter) 10px}
#projectGone code{overflow-wrap:anywhere}
@media (pointer:coarse){#projectGone button{min-height:44px;min-width:44px}}`;

export function createProjectGone(head, current) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const box = document.createElement('section');
  box.id = 'projectGone';
  box.className = 'docqa-panel';
  head.after(box);
  let shown = '';
  let entered = '';

  box.addEventListener('click', (event) => {
    const project = current();
    if (!project) return;
    // The Hub reads the folders again; a project that is back opens as on its first visit.
    if (event.target.closest('[data-pp-check]')) {
      return void Promise.resolve(refreshContextHubUi()).then(() => {
        const now = current();
        if (!now || contextHubFolderMissing(now)) return setStatus('Folder still not found');
        return openContextHubProject(globalProjectSelectedWorktree(now)?.id || now.id);
      }).catch((error) => setStatus(error.message));
    }
    if (!event.target.closest('[data-pp-hide]')) return;
    const name = project.title || project.id;
    importUi('/assets/ui/project-more.mjs').then((module) => module.setProjectHidden([project.projectKey], true))
      .then(() => returnToGlobalContextHubHome())
      .then(() => setStatus(name + ' is hidden from the Projects list · search or ⌘K still finds it'), (error) => setStatus(error.message));
  });

  return {
    show() {
      const project = current();
      box.hidden = !project || !contextHubFolderMissing(project);
      // The class hides the queue, the docs and the shortcuts of the page.
      document.body.classList.toggle('pp-gone', !box.hidden);
      if (box.hidden) return void (entered = '');
      // Below 981 px the Explorer is a drawer: entering the project closes it, as on a project page.
      if (entered !== project.projectKey) {
        entered = project.projectKey;
        if (!isExplorerDesktopViewport()) applyExplorerCollapsed(true);
      }
      const markup = '<p><strong>Folder not found:</strong> <code>' + escapeHtml(globalProjectSelectedWorktree(project).root) + '</code></p><p class="pp-empty">Put the folder back at this place, then check again. '
        + (projectListHidden().includes(project.projectKey) ? 'This project is hidden from the Projects list.</p>' : 'Or hide the project: nothing is deleted.</p><button class="secondary" type="button" data-pp-hide>Hide project</button>')
        + '<button class="secondary" type="button" data-pp-check>Check again</button>';
      // Drawn again only on a change: a Hub refresh must not replace the button under a click.
      if (markup !== shown) box.innerHTML = shown = markup;
    },
  };
}
