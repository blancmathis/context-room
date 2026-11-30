// What only the Files view offered, now on the project page (R12): « Trust the current versions » while no file of the
// project is accepted, the project's notebooks, and a ⋯ button (hide the project, the internal Hub folder, Trust…).
// Loaded on demand with the first project page; it calls the page's own functions and `state`.

/* global state, IS_HOSTED_HUB, IS_HOSTED_CONTEXT_ROOM, escapeHtml, setStatus, globalProjectSelectedWorktree, api, showConfirmDialog,
   settleReviewFlowSavesBeforeBulkReview, refreshReviewCachesAfterBulkReview, refreshContextHubReviewQueueAfterUndo, syncProjectPage,
   captureNotebookApi, openContextRoomNotebook, openGlobalExplorerContextMenu, applyContextHubAttentionState, renderGlobalProjectExplorer,
   projectListPrefs, projectListHidden, saveProjectListPrefs */

const CSS = `#projectTrust{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;margin:6px 0 10px;padding:10px 12px;border:1px solid var(--line);border-radius:8px}
#projectTrust p{margin:0;flex:1 1 240px}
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
    trust.hidden = !offer;
    // A Hub refresh must not replace the button under a click.
    if (offer && !trust.firstChild) {
      trust.innerHTML = '<p><strong>No file of this project has an accepted version yet.</strong> Agents get none of them until they are accepted.</p>'
        + '<button class="primary" type="button" data-pp-trust>Trust the current versions…</button>';
    }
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
  trust.addEventListener('click', (event) => {
    const project = current();
    const trigger = event.target.closest('[data-pp-trust]');
    if (project && trigger) void showTrustCurrentVersionsDialog(worktreeOf(project).id, project.title || project.id, { trigger });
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

// The page's own Trust (the banner, ⋯, a new project) opens here too.
export async function showTrustCurrentVersionsDialog(projectId, projectTitle = "", { afterAdd = false, trigger = null } = {}) {
  if (!projectId || IS_HOSTED_CONTEXT_ROOM) return;
  if (trigger?.getAttribute("aria-busy") === "true") return;
  // Listing a large project takes seconds: the button says so and cannot be pressed twice.
  const triggerLabel = trigger?.textContent || "";
  if (trigger) { trigger.disabled = true; trigger.setAttribute("aria-busy", "true"); trigger.textContent = "Listing files…"; }
  let preview;
  try {
    preview = await api("/api/context-hub/trust-current?projectId=" + encodeURIComponent(projectId));
  } catch (error) {
    if (!afterAdd) setStatus(error.message || "The list of files could not be read.");
    return;
  } finally {
    if (trigger?.isConnected) { trigger.disabled = false; trigger.removeAttribute("aria-busy"); trigger.textContent = triggerLabel; }
  }
  if (preview?.reason === "too_many_files") {
    setStatus("This project has " + preview.count + " files waiting, more than the " + preview.maxFiles + " one trust can take. Register a smaller folder, or review the files one by one.");
    return;
  }
  if (!preview?.offered || !preview.items?.length) {
    if (!afterAdd) setStatus(preview?.reason === "has_accepted_versions" ? "This project already has accepted versions. Review its files one by one." : "No file is waiting for a first acceptance.");
    return;
  }
  const count = preview.items.length;
  const plural = count === 1 ? "" : "s";
  const requestId = crypto.randomUUID();
  showConfirmDialog({
    title: "Trust the current versions?",
    body: (afterAdd ? "Project added. " : "") + count + " file" + plural + (projectTitle ? " in " + projectTitle : "") + (count === 1 ? " has" : " have") + " no accepted version yet, so agents get none of them. "
      + "Trusting accepts each file below exactly as it is now. One receipt records it, and you can undo it from Recent decisions for 30 days. "
      + "Later changes still go to review." + (preview.excluded?.length ? " " + preview.excluded.length + " file(s) with different staged content are left for review." : ""),
    listItems: preview.items.map((item) => item.path),
    listLabel: count + " file" + plural + " to trust",
    confirmLabel: "Trust " + count + " file" + plural,
    confirmPendingLabel: "Trusting…",
    confirmVariant: "primary",
    focusCancel: true,
    onConfirm: async () => {
      await settleReviewFlowSavesBeforeBulkReview();
      try {
        await api("/api/context-hub/trust-current", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ projectId, items: preview.items, requestId }),
        });
      } catch (error) {
        if (error?.code === "trust_current_stale") throw new Error("Files changed since this list was shown. Nothing was trusted. Cancel, then open it again to see the new list.");
        if (error?.code === "review_control_file_too_large") throw new Error("This project has too many files to trust in one step. Nothing was trusted. Review its files one by one, or register a smaller folder.");
        throw error;
      }
      state.reviewHistoryStale = true;
      setStatus("Trusted " + count + " current version" + plural + " · undo from Recent decisions");
      // A large Hub rescans for seconds: the page follows the trust now.
      const hub = state.contextHub || {}, trusted = new Set(preview.items.map((item) => item.path));
      for (const project of hub.projects || []) {
        const places = [project, ...project.worktrees || []];
        if (!places.some((place) => place.id === projectId)) continue;
        for (const place of places) if (place === project || place.id === projectId) Object.assign(place, { trustOffered: false, localReviewCount: Math.max(0, Number(place.localReviewCount || 0) - count) });
      }
      hub.items = hub.items?.filter((item) => item.projectId !== projectId || !trusted.has(item.path));
      syncProjectPage();
      refreshReviewCachesAfterBulkReview(projectId);
      await refreshContextHubReviewQueueAfterUndo();
    },
  });
}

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
