// The Hub's directory and recent documents. Use the existing catalogue and the
// local Go to history. Rendering a shortcut must never open or scan a project.
/* global el, state, IS_HOSTED_HUB, escapeHtml, projectListShows, contextHubLocalCoverage, contextHubPrioritizedProjects,
   contextHubProjectPickerLocation, contextHubProjectAttentionLabel, contextHubProjectSourceBadges,
   contextHubProjectSharedRecovery, contextHubProjectUnreadable, contextHubSinceLastVisitText,
   projectListHidden, projectToReviewCount, contextHubLocalReviewsConfirmed, updateGlobalExplorerMarkup,
   renderNotebookSpace, openContextHubProjectPicker, gotoRecentChoices, openGotoDocument, setStatus,
   revealProjectReviews, contextHubLocationsToConfirm, contextHubToReviewTotal */

import { library, folderLabel, documentLabel } from './document-library.mjs';

const icon = (name) => '<svg class="ui-icon" aria-hidden="true"><use href="#cr-icon-' + name + '"></use></svg>';
const FOLD = 5;

// The same back action on a readable project, a missing folder or a blocked location.
export function projectHeading(project, { gone, blocked, agentOptions, toolsOpen }) {
  const count = projectToReviewCount(project);
  const total = contextHubToReviewTotal();
  const back = '<button class="secondary pp-back" type="button" data-pp-home title="All projects'
    + (total ? ' · ' + total + ' to review' : '') + '">' + icon('left') + 'Projects</button>';
  const title = escapeHtml(project.title || project.id);
  const local = project.mode !== 'shared';
  const info = !gone && !blocked && [library.count(project), local ? 'Local' : 'Shared'].filter(Boolean).join(' · ');
  const status = count ? '<button class="pp-review" type="button" data-pp-queue><span class="pp-count"><i>' + count
    + '</i> to review</span><span class="pp-see">View changes <b aria-hidden="true">→</b></span></button>'
    : '<span class="pp-count">' + (blocked ? 'Project unavailable' : !contextHubLocalReviewsConfirmed(project) ? 'Checking…' : 'Nothing to review') + '</span>';
  const heading = '<div class="pp-title"><h2>' + title + '</h2>'
    + (info ? '<span>' + info + '</span>' : '') + (!gone && !count ? status : '') + '</div>';
  if (gone) return heading + back;
  const find = local && !blocked ? '<button type="button" class="secondary" data-pp-find aria-controls="projectDocs">'
    + icon('search') + 'Find<span> in ' + title + '</span></button>' : '';
  const tools = blocked ? '' : '<button type="button" class="secondary" data-pp-options aria-expanded="' + agentOptions
    + '" aria-controls="projectAgentOptions">Manage</button>';
  const options = blocked ? '' : '<div id="projectAgentOptions"' + (agentOptions ? '' : ' hidden') + '>'
    + '<button class="secondary" type="button" data-pp-agents aria-expanded="' + Boolean(state.projectAgentsOpen) + '">What agents load</button>'
    + (project.mode === 'shared' ? '' : '<button class="secondary" type="button" data-pp-tools aria-expanded="' + toolsOpen + '">Skills &amp; MCP</button>') + '</div>';
  const create = !blocked && project.mode !== 'shared' && !IS_HOSTED_HUB
    ? '<button type="button" class="secondary" data-pp-add>+ Add document</button>' : '';
  return heading + back + '<div class="pp-controls">' + find + create + tools + '</div>' + options + (count ? status : '');
}

function projectRow(project) {
  const name = project.title || project.id;
  const title = escapeHtml(name);
  const key = escapeHtml(project.projectKey);
  const blocked = contextHubProjectUnreadable(project);
  const attention = escapeHtml(contextHubProjectAttentionLabel(project));
  const pending = projectToReviewCount(project);
  const shared = project.mode === 'shared';
  const review = !blocked && pending;
  const action = (id, label) => 'type="button" class="context-hub-home-project-destination" data-context-hub-project-destination="'
    + id + '" data-project-key="' + key + '" aria-label="' + label + ' · ' + title + '"';
  const status = contextHubProjectSharedRecovery(project) ? 'Recovery required'
    : blocked ? contextHubLocationsToConfirm(project).length ? 'Confirm location' : 'Unavailable'
    : pending && (shared || contextHubLocalReviewsConfirmed(project)) ? pending + ' to review'
    : attention;
  return '<li class="context-hub-home-project" aria-current="' + (project.projectKey === state.globalExplorerProjectKey) + '">'
    + '<button ' + action('open', blocked ? 'See details' : shared ? 'Open project' : 'Documents') + ' title="'
    + escapeHtml(contextHubProjectPickerLocation(project)) + ' · ' + attention + '">'
    + icon('folder') + '<span class="global-project-row-title"><strong>' + title + '</strong>'
    + contextHubProjectSourceBadges(project) + '</span>'
    + (!review ? '<span class="context-hub-home-project-attention"' + (blocked ? ' data-blocked' : '') + '>' + status + '</span>' : '')
    + '</button>'
    + (review ? '<button ' + action('review', 'To review') + ' title="' + attention + '">'
      + '<span class="context-hub-home-project-attention">' + status + '</span>' + icon('right') + '</button>' : '')
    + '</li>';
}

// A recently opened file belongs to one exact location. Another available
// worktree of the same project cannot stand in for a missing one.
export function lastDocument(choices, projects) {
  return choices.find((item) => {
    const project = projects.find((entry) => entry.projectKey === item.projectKey);
    return project && project.mode !== 'shared' && (project.worktrees?.length ? project.worktrees : [project])
      .some((entry) => entry.id === item.projectId && entry.available !== false);
  });
}

function recentRow(item) {
  const name = escapeHtml(documentLabel(item.path));
  const path = escapeHtml(item.path);
  const title = escapeHtml(item.projectTitle || item.projectId);
  const read = state.lastRead;
  const heading = read?.projectId === item.projectId && read?.path === item.path && read?.title;
  const folder = folderLabel(item.path.split('/').slice(0, -1).join('/'));
  const elapsed = Math.floor((Date.now() - item.at) / 60000);
  const when = !Number.isFinite(elapsed) || elapsed < 0 ? '' : elapsed < 1 ? 'Just now'
    : new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(-Math.floor(elapsed / (elapsed < 60 ? 1 : elapsed < 1440 ? 60 : 1440)),
      elapsed < 60 ? 'minute' : elapsed < 1440 ? 'hour' : 'day');
  return '<div class="resume-heading"><h2>Resume</h2><span>' + when + '</span></div>'
    + '<button type="button" data-recent-path="' + path + '" data-recent-project="' + escapeHtml(item.projectId)
    + '" title="' + title + ' · ' + path + '"><span class="resume-copy"><strong>' + (heading ? escapeHtml(heading) : name)
    + '</strong><span>' + title + (folder ? ' › ' + escapeHtml(folder) : '') + '<span class="sr-only"> · ' + path + '</span>'
    + '</span></span><span class="resume-cta">Continue reading</span></button>';
}

export function createHubHome() {
  state.library = library;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const start = el('hubStart');
  const recent = el('hubRecent');
  const panel = el('contextHubProjectsPanel');
  const list = el('contextHubHomeProjectList');
  const more = el('hubShowProjects');
  const find = el('hubFind');
  const coverage = el('contextHubProjectCoverage');
  const since = el('contextHubSinceLastVisit');
  let shortcut;
  let expanded = false;

  if (globalThis.ContextRoomNativeOwner) find.querySelector('kbd')?.remove();
  else if (!/Mac|iPhone|iPad/.test(navigator.platform)) find.querySelector('kbd').textContent = 'Ctrl K';
  find.addEventListener('click', () => openContextHubProjectPicker(find, { purpose: 'open' }));
  start.querySelector('[data-hub-jump]').addEventListener('click', () => revealProjectReviews(''));
  recent.addEventListener('click', (event) => {
    const button = event.target.closest('[data-recent-path]');
    if (!button) return;
    if (shortcut?.projectId === button.dataset.recentProject && shortcut.path === button.dataset.recentPath) {
      openGotoDocument(shortcut).catch((error) => setStatus(error.message));
    }
  });
  more.addEventListener('click', () => {
    expanded = !expanded;
    render();
    if (expanded) list.children[FOLD]?.querySelector('button')?.focus();
  });

  function render() {
    const hub = state.contextHub;
    const landing = !state.globalExplorerProjectKey;
    panel.hidden = false;
    document.querySelectorAll('.hub-home-action').forEach((button) => { button.hidden = false; });
    if (!hub) {
      coverage.textContent = 'Loading…';
      updateGlobalExplorerMarkup(list, '<li class="global-project-explorer-empty">Loading projects…</li>');
      return;
    }
    renderNotebookSpace();
    const known = (hub.projects || []).filter((project) => project.space !== 'notebooks');
    const projects = contextHubPrioritizedProjects(known.filter(projectListShows));
    const hidden = known.filter((project) => projectListHidden().includes(project.projectKey)).length;
    const { inspected, total } = contextHubLocalCoverage(projects);
    const empty = !projects.length && !hidden;
    el('contextHubWelcome').hidden = !empty;
    el('notebookSpacePanel')?.setAttribute('data-no-projects', String(empty));
    start.hidden = !landing || empty;
    panel.hidden = empty;
    if (!start.hidden) {
      shortcut = lastDocument(gotoRecentChoices(), projects);
      recent.hidden = !shortcut;
      updateGlobalExplorerMarkup(recent, shortcut ? recentRow(shortcut) : '');
      const count = contextHubToReviewTotal();
      start.querySelector('[data-hub-total]').textContent = state.contextHubReviewQueueReady && count ? count + ' to review' : 'To review';
    }
    since.textContent = contextHubSinceLastVisitText();
    since.hidden = !since.textContent;
    coverage.textContent = projects.length + (projects.length === 1 ? ' project' : ' projects')
      + (hidden ? ' · ' + hidden + ' hidden' : '') + (inspected < total ? ' · ' + inspected + '/' + total + ' checked' : '')
      + (hub.freshness?.refreshing ? ' · updating…' : '');
    more.hidden = projects.length <= FOLD;
    more.setAttribute('aria-expanded', String(expanded));
    more.textContent = expanded ? 'Show fewer projects' : 'All ' + projects.length + ' projects';
    updateGlobalExplorerMarkup(list, projects.length ? projects.map(projectRow).join('')
      : '<li class="global-project-explorer-empty">Every project is hidden. Search by name to open one.</li>');
  }
  return render;
}

const CSS = `
#projectPageHead {
  display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:end;
  gap:14px; padding:16px var(--page-gutter) 8px
}
#projectPageHead :is(button,.pp-controls,.pp-see), #projectAgentOptions { display:flex; align-items:center; gap:9px }
#projectPageHead button { min-height:30px; font-size:12px; font-weight:400 }
#projectPageHead .pp-back { grid-column:1/-1; grid-row:1; justify-self:start; padding:0; color:var(--muted) }
#projectPageHead .pp-title { min-width:0; color:var(--muted); font-size:13px; line-height:1.55 }
#projectPageHead .pp-title span + span::before { content:" · " }
#projectPageHead h2 { margin:0 0 4px; color:var(--label-strong); font:500 28px/1.2 var(--room-sans); letter-spacing:-.02em; overflow-wrap:anywhere }
.pp-controls { justify-self:end; flex-wrap:wrap; justify-content:end }
.pp-controls button, .pp-controls [data-pp-more] { justify-content:center; padding:0 11px; border:var(--hairline); color:var(--muted); border-radius:7px }
#projectPageHead [data-pp-find] { gap:0 }
[data-pp-find] svg { width:14px; margin-right:6px }
[data-pp-find] span { max-width:9em; white-space:pre; text-overflow:ellipsis; overflow:hidden }
.pp-controls [aria-expanded=true] { color:var(--text); background:var(--native-selection) }
#projectAgentOptions { grid-column:1/-1; justify-content:end; flex-wrap:wrap; gap:4px; padding:6px; background:var(--room-surface); border-radius:8px }
#projectPageHead .pp-review { grid-column:1/-1; width:100%; min-height:52px; border:1px solid var(--room-rule); background:var(--room-surface); border-radius:9px; padding:8px 18px; cursor:pointer; justify-content:space-between }
.pp-review .pp-count { display:flex; align-items:center; gap:10px; font-size:14px; color:var(--text) }
#projectPageHead .pp-see { white-space:nowrap; color:var(--room-on-signal); background:var(--room-signal); border-radius:24px; padding:5px 12px; font:520 12px/1.3 var(--room-sans) }
@media (min-width:981px) {
  .app:not(.sidebar-collapsed):has([data-global-explorer-back]) #projectPageHead .pp-back { display:none }
  .app:not(.sidebar-collapsed) #projectPageHead { padding-top:48px; row-gap:24px }
  .app:not(.sidebar-collapsed) #projectPageHead .pp-title { grid-column:1 }
  .app:not(.sidebar-collapsed) #projectPageHead .pp-controls { grid-column:2 }
  #projectPageHead:has(.pp-review) .pp-review { margin-top:20px; position:relative; overflow:visible }
  #projectPageHead .pp-review::before { position:absolute; content:""; bottom:calc(100% + 24px); inset-inline:0; border-top:var(--hairline) }
}
@media (max-width:760px) {
  #projectPageHead .pp-controls { grid-column:1/-1; justify-self:start; justify-content:start; width:100% }
  #projectPageHead .pp-controls button { padding:0 8px }
  [data-pp-find] span { display:none }
  #projectPageHead .pp-review { padding-inline:12px }
}
#reviewQueuePanel.access-only > header, #reviewQueuePanel.access-only #reviewQueueTools { display:none }
#reviewQueuePanel.access-only .review-tools:not(:has(#reviewHistoryPanel:not([hidden]))) { display:none }
#reviewQueuePanel.access-only .hub-access summary { font-size:15px; font-weight:600 }
#reviewQueuePanel.access-only .review-status-unconfirmed { font-size:14px; padding:16px; margin-top:0 }
.hub-access .hub-access { margin-left:16px }
#projectTrust { margin:0 var(--page-gutter) 12px; padding:10px 16px; gap:4px 14px; display:flex; align-items:center; flex-wrap:wrap;
  background:color-mix(in srgb,var(--accent) 6%,var(--surface-reader)); border-radius:10px; color:var(--text-soft) }
#projectTrust p { flex:1 1 36ch; margin:0; line-height:1.45 }
#projectTrust p strong { display:block; font-size:15px; color:var(--text); margin-bottom:2px }
#projectTrust button { color:var(--accent-fg); line-height:1.3; min-height:40px; padding:6px 8px }
#projectTrust button[data-pp-trust] { font-weight:650; border:1px solid color-mix(in srgb,var(--accent) 35%,var(--line)) }
#projectTrust button:hover, #projectPageHead button:hover { background:var(--native-hover) }
#projectTrust :is(button,a):focus-visible, #projectPageHead button:focus-visible { outline:2px solid var(--accent-fg); outline-offset:1px }
#globalProjectList .global-project-row-menu { display:grid; place-items:center }
@media (max-width:639px) {
  #projectPageHead { padding-block:4px 14px; gap:10px 4px }
  #projectPageHead h2 { font-size:24px }
  #projectTrust { gap:8px; padding:12px }
  #projectTrust p { flex-basis:100% }
  #projectTrust button { flex:1; padding-inline:4px }
}
@media (pointer:coarse) {
  #projectPageHead button, #projectTrust button, .hub-access summary { min-height:44px; min-width:44px }
}
#hubStart, #contextHubProjectsPanel, #hubRecent { min-width:0 }
#contextHubProjectsPanel header>div { display:flex; align-items:center; width:100%; justify-content:space-between }
main:has(#home:not([hidden]) #hubStart:not([hidden])) [data-context-hub-project-goto] { display:none }
main:has(#home:not([hidden]) #hubStart:not([hidden])) .context-room-brand { margin-right:auto }
.context-hub-home-projects { list-style:none; margin:0; padding:0 }
.context-hub-home-project-destination { min-height:44px; min-width:0; width:100%; text-align:left;
  color:var(--text); background:transparent; border:0; border-radius:8px; padding:8px; cursor:pointer }
.context-hub-home-project svg { flex:none; color:var(--muted) }
.context-hub-home-project button:hover { background:var(--native-hover) }
:is(#hubStart,#contextHubProjectsPanel) button:focus-visible { outline:2px solid var(--accent-fg); outline-offset:-2px }
#contextHubProjectsPanel { border-top:0; padding:0 var(--page-gutter) 20px }
#contextHubProjectsPanel > header { padding:22px 0 12px; background:none; border:0; min-height:0 }
#contextHubProjectsPanel header>div { flex-wrap:wrap; gap:6px }
#contextHubProjectsHeading { font-size:20px }
#contextHubProjectCoverage { font-variant-numeric:tabular-nums }
.context-hub-home-project { min-width:0; display:flex; align-items:stretch }
.context-hub-home-project + li { border-top:var(--hairline) }
.context-hub-home-project[aria-current=true] { border-radius:8px; background:var(--native-selection) }
.context-hub-home-project-destination { display:flex; align-items:center; gap:10px; padding-block:12px; overflow-wrap:anywhere }
.context-hub-home-project .global-project-row-title { display:flex; flex-wrap:wrap; gap:2px 6px }
.context-hub-home-project .global-project-row-title strong { white-space:normal; overflow-wrap:anywhere; font-size:15px; font-weight:600 }
.context-hub-home-project .context-hub-source:only-of-type[data-source=local] { display:none }
.context-hub-home-project :is(.context-hub-source,.context-hub-worktree-count) { padding:0; border:0; background:none; color:var(--muted); font-size:13px }
.context-hub-home-project-attention { margin-left:auto; font-size:13px; font-variant-numeric:tabular-nums; color:var(--muted); text-align:right }
.context-hub-home-project-attention[data-blocked], .hub-blocked { color:color-mix(in srgb,var(--danger-fg) 58%,var(--text)) }
.context-hub-home-project [data-context-hub-project-destination=review] { flex:none; width:auto; max-width:44%; gap:4px }
.context-hub-home-project [data-context-hub-project-destination=review] span { color:var(--accent-fg); font-weight:550 }
#hubShowProjects { display:none; min-height:44px; margin:4px auto 0; color:var(--accent-fg) }
.global-project-row-wrap .hub-blocked { font-size:12px }
.global-project-row-wrap .global-project-row { min-height:44px }
.global-project-row-wrap .global-project-row-title strong { white-space:normal; overflow-wrap:anywhere; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical }
@media (hover:hover) and (pointer:fine) {
  .global-project-row-wrap:not(:hover,:focus-within) .global-project-row-menu { opacity:0 }
}
@media (pointer:coarse) { #hubFind kbd { display:none } }
@media (min-width:981px) {
  .app.sidebar-collapsed #home .docqa-grid:has(#hubStart:not([hidden])) { grid-template-columns:minmax(0,2fr) minmax(0,3fr) }
  .app.sidebar-collapsed #home #hubStart { grid-column:1/-1 }
  #home #hubStart:not([hidden]) + #contextHubProjectsPanel { grid-area:2/1/auto/2; width:auto; border-right:var(--hairline); border-radius:0 }
  .sidebar-collapsed #home #hubStart:not([hidden]) ~ #reviewQueuePanel { grid-area:2/2; border-top:0 }
  .sidebar-collapsed #home #hubStart:not([hidden]) ~ #reviewQueuePanel .review-file { grid-template-columns:minmax(0,1fr); gap:1px }
  .sidebar-collapsed #home #hubStart:not([hidden]) ~ #reviewQueuePanel .review-path { grid-area:2/1 }
  .sidebar-collapsed #home #hubStart:not([hidden]) ~ #reviewQueuePanel .context-room-review-row-state:empty { display:none }
}
@media (max-width:1279px) {
  #hubStart[hidden] + #contextHubProjectsPanel { order:1 }
}
@media (min-width:1280px) {
  #hubStart[hidden] + #contextHubProjectsPanel .context-hub-home-projects { max-height: min(540px, calc(100dvh - 240px)); overflow:auto }
}
@media (max-width:980px) {
  #hubShowProjects { display:block }
  .context-hub-home-projects:has(+ [aria-expanded=false]) li:nth-child(n+6) { display:none }
  #contextHubProjectsPanel { padding-bottom:12px }
  #contextHubProjectsPanel > header { padding-block:16px 8px }
  .context-hub-home-project-destination { padding-inline:4px; gap:8px }
}
@media (max-width:359px) {
  main:has(#home:not([hidden]) #projectPageHead:not([hidden])) #brandHome { min-width:44px; justify-content:center }
  main:has(#home:not([hidden]) #projectPageHead:not([hidden])) #brandHome strong { display:none }
  #projectTrust button { font-size:13px }
}
`;
