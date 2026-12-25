// Presentation only. The project page owns the document request. Never read a
// folder for Home, or borrow a title from a different checkout of the project.
/* global state, el, escapeHtml, contextRoomReviewsForExplorerPath, globalProjectSelectedWorktree,
   workspaceProjectHref, renderGlobalProjectExplorer, contextHubProjectUnreadable */
const collections = new Map();
const words = (value) => value.replace(/[-_]+/g, ' ').replace(/^./u, (first) => first.toUpperCase());
const leaf = (path) => path.split('/').pop();

export function folderLabel(path) {
  return path.replace(/^docs\//i, '').split('/').map(words).join(' › ');
}

export function documentLabel(path, title) {
  const name = leaf(path);
  if (title?.trim() && title !== name && title !== path) return title.trim();
  // Keep the names people use for instruction files, code, dotfiles and assets.
  if (!/^[\p{L}\d][\p{L}\d _-]*\.(?:mdx?|markdown|html?|txt)$/iu.test(name)
      || /^[A-Z0-9_-]+\./.test(name)) return name;
  return words(name.slice(0, name.lastIndexOf('.')));
}

function duplicateTitles(docs) {
  const names = new Set();
  const duplicates = new Set();
  for (const doc of docs) {
    const name = documentLabel(doc.path, doc.title);
    if (names.has(name)) duplicates.add(name);
    names.add(name);
  }
  return duplicates;
}

const countText = (n) => n + (n === 1 ? ' document' : ' documents');
let browsing = '';
function collection(project, tree) {
  if (!tree || tree.available === false || contextHubProjectUnreadable(project, tree)) return;
  return collections.get(tree.id);
}

export const library = {
  folderLabel, documentLabel, duplicateTitles,
  remember(id, docs, group) {
    const groups = group(docs).map(([folder, items]) => [folder, items, duplicateTitles(items)]);
    collections.set(id, { groups, byPath: new Map(docs.map(doc => [doc.path, doc])) });
    renderGlobalProjectExplorer();
  },

  count(project) {
    const data = collection(project, globalProjectSelectedWorktree(project));
    return data ? countText(data.byPath.size) : '';
  },

  scope(project, tree) {
    const data = collection(project, tree);
    const tab = document.querySelector('[data-global-explorer-mode="project"]');
    const active = data?.byPath.size && browsing === project.projectKey;
    tab.textContent = active ? 'Documents' : 'Files';
    tab.toggleAttribute('data-show-documents', Boolean(active));
    if (data?.byPath.size) tab.removeAttribute('aria-pressed');
    tab.title = active ? 'Show documents by title' : 'Browse files and folders';
    return data ? '<span class="library-count">' + countText(data.byPath.size) + '</span>' : '';
  },

  browse(key) {
    browsing = key;
    state.explorerDocumentView = 'location';
  },

  switchView(mode, button) {
    if (mode === 'projects') browsing = '';
    if (mode !== 'project') return;
    // While titles are loading, a second press of Files must still mean Files.
    this.browse(button.hasAttribute('data-show-documents') ? '' : state.globalExplorerProjectKey);
  },

  links(project, path) {
    const tree = globalProjectSelectedWorktree(project);
    const data = collection(project, tree);
    if (!data?.byPath.size || browsing === project.projectKey || (path && !data.byPath.has(path))
        || state.selectedStartupContext || state.explorerDocumentView === 'related') return '';
    const pending = new Set(contextRoomReviewsForExplorerPath(tree.id, '').map(item => item.localFile));
    const key = escapeHtml(project.projectKey);
    return '<nav class="library" aria-label="Project documents">' + data.groups.map(([folder, docs, duplicates]) => {
      const group = folderLabel(folder) || 'Documents';
      return '<section><h3 title="' + escapeHtml(folder) + '">' + escapeHtml(group) + '</h3>' + docs.map(doc => {
        const name = documentLabel(doc.path, doc.title);
        const title = duplicates.has(name) ? name + ' · ' + leaf(doc.path) : name;
        const full = escapeHtml(doc.path);
        return '<a class="global-project-tree-entry" href="' + escapeHtml(workspaceProjectHref(tree.id, doc.path))
          + '" data-kind="file" data-global-project-file="' + full + '" data-global-project-key="' + key
          + '" title="' + full + '"><span>' + escapeHtml(title) + '</span>'
          + (pending.has(doc.path) ? '<i role="img" aria-label="To review"></i>' : '') + '</a>';
      }).join('') + '</section>';
    }).join('') + '</nav>';
  },

  // The text of the document stays untouched. The breadcrumb and the date
  // belong to the surrounding reader, and only describe this exact location.
  breadcrumb(project) {
    const path = state.selected;
    const folder = folderLabel(path.split('/').slice(0, -1).join('/'));
    return '<button type="button" class="crumb-home" data-crumb-home>Home</button><span class="crumb-home"> › </span>'
      + '<button type="button" data-crumb-project title="Back to project documents"><svg class="ui-icon" aria-hidden="true"><use href="#cr-icon-left"></use></svg>'
      + escapeHtml(project.title || project.id) + '</button>'
      + (folder ? '<span class="crumb-folder"> › ' + escapeHtml(folder) + '</span>' : '')
      + '<span class="crumb-review"> › Review</span>'
      + '<span class="crumb-file"> › ' + escapeHtml(leaf(path)) + '</span>';
  },

  // The one-line reader uses the file's existing More menu. Route its extra
  // commands to the live controls so history, shortcuts and guards stay shared.
  reading() {
    const root = el('viewer').querySelector('.review-workspace.no-diff .file-panel');
    if (!root?.querySelector('#docReader.markdown-view:not(.plain-text-view), .external-review-doc.review-rendered')) return;
    const menu = root.querySelector('header summary[aria-label="More"] + .file-menu-list');
    if (!menu || menu.querySelector('.reading-tools')) return;
    const tools = document.createElement('div');
    tools.className = 'reading-tools';
    for (const id of ['back', 'forward', 'graphLocal', 'contextPanelToggle']) {
      const control = el(id);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'file-action';
      button.textContent = control.getAttribute('aria-label');
      button.onclick = () => control.click();
      tools.append(button);
      menu.parentElement.addEventListener('toggle', () => { button.disabled = control.disabled; });
    }
    const next = root.querySelector('header [data-next-review]');
    if (next) menu.prepend(next);
    menu.prepend(tools);
    const heading = root.querySelector('#docReader .doc-reader-body > h1:first-child');
    if (!heading) return;
    const doc = collections.get(state.activeProjectLocationId)?.byPath.get(state.selected);
    const updated = Date.parse(doc?.updatedAt);
    const label = Number.isFinite(updated) ? 'Updated ' + new Date(updated).toLocaleDateString(undefined, { dateStyle: 'medium' }) + '  ·  ' : '';
    heading.dataset.byline = label + 'Markdown';
  },

  review(item, label, worktree) {
    const path = item.localFile;
    if (!path || item.type !== 'local' || item.localReview?.startupContext || path.startsWith('~')) return '';
    const title = documentLabel(path, collections.get(item.projectId)?.byPath.get(path)?.title || label);
    if (title === leaf(path)) return '';
    const place = [worktree, folderLabel(path.split('/').slice(0, -1).join('/'))].filter(Boolean).join(' · ');
    return '<strong class="review-title">' + escapeHtml(title) + '</strong>'
      + (place ? '<span class="review-path">' + escapeHtml(place) + '</span>' : '')
      + '<span class="sr-only"> · ' + escapeHtml(path) + '</span>';
  },

  summary(groups, summary, fresh) {
    el('reviewQueueHeading').textContent = groups?.length ? 'Awaiting review' : 'To review';
    const item = summary.querySelector('.review-summary-item');
    if (!fresh || !groups?.length || !item || state.contextHubSource !== 'all') return;
    // One project, one proposal: its subjects and branches count once, as in the total.
    const total = groups.reduce((n, group) => n + group.items.length - Math.max(0, group.proposals - 1), 0);
    if (total !== Number(item.querySelector('strong')?.textContent)) return;
    item.querySelector('span').textContent = (total === 1 ? 'change' : 'changes')
      + ' across ' + groups.length + (groups.length === 1 ? ' project' : ' projects');
  },
};
