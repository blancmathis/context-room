// All docs, loaded with the project page.

/* global state, escapeHtml, api, globalProjectSelectedWorktree, contextRoomReviewsForExplorerPath, deferExplorerRender */

const DOC = /\.(md|mdx|markdown|txt|html?)$/i;
const FOLDER_ROWS = 12;

export const fold = (text) => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const nameOf = (path) => path.slice(path.lastIndexOf('/') + 1);
export const folderOf = (path) => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';

export function splitDocs(files) {
  const docs = [];
  const others = [];
  for (const file of files || []) (DOC.test(file.path) ? docs : others).push(file);
  return { docs, others };
}

/** Root first, then folders by name; inside a folder, files by name. */
export function groupByFolder(docs) {
  const groups = new Map();
  for (const doc of [...docs].sort((a, b) => nameOf(a.path).localeCompare(nameOf(b.path)))) {
    const folder = folderOf(doc.path);
    if (!groups.has(folder)) groups.set(folder, []);
    groups.get(folder).push(doc);
  }
  return [...groups].sort(([a], [b]) => (a ? 1 : 0) - (b ? 1 : 0) || a.localeCompare(b));
}

export const byDate = (docs) => [...docs].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)) || a.path.localeCompare(b.path));

/** Match every word. Prefer filename prefixes, then names, then paths or headings. */
export function filterDocs(docs, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return docs;
  const rank = (doc) => {
    const name = fold(nameOf(doc.path));
    const all = name + ' ' + fold(doc.path) + ' ' + fold(doc.title);
    if (!words.every((word) => all.includes(word))) return -1;
    return name.startsWith(words[0]) ? 0 : words.every((word) => name.includes(word)) ? 1 : 2;
  };
  return docs.map((doc) => [rank(doc), doc]).filter(([score]) => score >= 0)
    .sort(([left, a], [right, b]) => left - right || nameOf(a.path).localeCompare(nameOf(b.path)) || a.path.localeCompare(b.path))
    .map(([, doc]) => doc);
}

const STYLES = `
.pd{display:grid;gap:16px;padding:12px var(--page-gutter) 24px}
.pd-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px}
.pd-head h2{margin:0;font-size:20px;letter-spacing:-.02em}
.pd-head input{flex:1 1 200px;min-width:0}
.pd-head label{display:flex;align-items:center;gap:6px;color:var(--muted);font-size:0}
.pd-head select{border:0;background:transparent;color:var(--accent-fg);font:500 14px system-ui}
.pd-cols{display:grid;grid-template-columns:minmax(0,1fr);gap:12px 24px;align-items:start}
.pd summary{display:flex;align-items:center;gap:8px;min-height:36px;font-size:16px;overflow-wrap:anywhere;cursor:pointer;font-weight:600}
.pd summary::before{content:"";flex:none;width:7px;height:7px;border:solid var(--accent-fg);border-width:0 1.5px 1.5px 0;transform:rotate(-45deg)}
.pd [open]>summary::before{transform:rotate(45deg)}
.pd summary span,.pd-list small,.pd-list time{color:var(--muted);font:400 13px/1.35 system-ui}
.pd-list{margin:0;padding:0;list-style:none;background:var(--panel);border-radius:var(--native-radius-group)}
.pd-list li+li{border-top:var(--hairline)}
.pd-list button.pp-link{display:grid;width:100%;min-width:0;color:var(--text);overflow-wrap:anywhere;grid-template-columns:22px minmax(0,1fr) auto;align-items:center;gap:2px 12px;padding:10px 16px;min-height:48px;border-radius:10px}
.pd-list button:is(:hover,:focus-visible){background:var(--native-hover)}
.pd-list strong{font-size:16px;font-weight:550;letter-spacing:-.012em}
.pd-list i{position:relative;grid-row:1/3}
.pd-list [aria-description] i:after{content:"";position:absolute;bottom:-2px;right:-2px;width:9px;height:9px;border:1px solid var(--panel);background:var(--accent);border-radius:50%}
.pd-list small{grid-area:2/2;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.pd-list time{white-space:nowrap;grid-area:1/3/3}
.pd-more{border:0;background:none;color:var(--accent-fg);font:inherit;padding:6px 18px;cursor:pointer}
.pd-empty{margin:0;color:var(--muted)}
@media (min-width:981px){.pd-cols{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:639px){.pd-head input{order:1;flex-basis:100%;font-size:16px}.pd-head label{margin-left:auto}}
@media (pointer:coarse){.pd summary,.pd-more,.pd-head select{min-height:44px}}
`;

/** The docs in the order of the project's index (the accepted docs it links, in its order), then the others by path. */
export function byIndex(docs, sequence) {
  const place = new Map((sequence || []).map((entry, index) => [entry.path, index]));
  const rank = (doc) => place.get(doc.path) ?? place.size;
  return [...docs].sort((a, b) => rank(a) - rank(b) || a.path.localeCompare(b.path));
}

export function createProjectDocs(box, open, changed) {
  const style = document.createElement('style');
  style.textContent = STYLES;
  document.head.append(style);
  box.className = 'docqa-panel pd';
  box.innerHTML = '<div class="pd-head"><h2 id="projectDocsHeading">All docs</h2><input type="search" data-pd-filter placeholder="Filter by file, folder or title…" aria-label="Filter the docs of this project">'
    + '<label>Sort <select data-pd-sort aria-label="Sort the docs"><option value="folder">By folder</option><option value="date">By date</option></select></label></div><div data-pd-list></div>';
  box.setAttribute('aria-labelledby', 'projectDocsHeading');
  const input = box.querySelector('[data-pd-filter]');
  const sort = box.querySelector('[data-pd-sort]');
  const list = box.querySelector('[data-pd-list]');
  const heading = box.querySelector('h2');
  heading.setAttribute('aria-live', 'polite');
  const cache = new Map();
  const more = new Set();
  const opened = new Map();
  const open_ = (key, fallback) => opened.has(key) ? opened.get(key) : fallback;
  let id = '';
  let drawn = '';
  let shown = [];
  // An older reply never replaces a newer one.
  let reads = 0;
  let away = false;

  const when = (value) => {
    if (!value) return '';
    const date = new Date(value);
    return date.toLocaleDateString([], date.getFullYear() === new Date().getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
  };
  const row = (doc, review, detail) => {
    const name = nameOf(doc.path);
    const title = doc.title && fold(doc.title) !== fold(name.replace(DOC, '')) ? doc.title : '';
    const off = doc.watched === false;
    const text = [title, detail, off && 'Not watched'].filter(Boolean).join(' · ');
    const waiting = review.has(doc.path);
    return '<li><button type="button" class="pp-link" data-pd-open="' + escapeHtml(doc.path) + '" title="' + escapeHtml(doc.path) + '"'
      + (waiting ? ' aria-description="To review"' : '') + '>'
      + '<i aria-hidden="true"><svg class="ui-icon doc-glyph"><use href="#cr-icon-doc"></use></svg></i><strong>' + escapeHtml(name) + '</strong>'
      + (text ? '<small>' + escapeHtml(text) + '</small>' : '')
      + '<time>' + escapeHtml(when(doc.updatedAt)) + '</time></button></li>';
  };
  const folderBlock = ([folder, docs], review, root, folded) => {
    const all = more.has(folder) || docs.length <= FOLDER_ROWS;
    return '<details data-pd-key="' + escapeHtml(folder) + '"' + (open_(folder, !folded) ? ' open' : '') + '><summary>' + escapeHtml(folder ? folder + '/' : root + '/') + '<span>· ' + docs.length + '</span></summary><ul class="pd-list">'
      + (all ? docs : docs.slice(0, FOLDER_ROWS)).map((doc) => row(doc, review)).join('') + '</ul>'
      + (all ? '' : '<button type="button" class="pd-more" data-pd-more="' + escapeHtml(folder) + '">+ ' + (docs.length - FOLDER_ROWS) + ' more</button>') + '</details>';
  };

  function draw(project, immediate) {
    const data = cache.get(id);
    const review = pending;
    const map = state.docNavigation;
    const order = map?.value?.index && map.key.split('|')[0] === id ? map.value.sequence || [] : null;
    const option = sort.querySelector('[value=order]');
    if (order && !option) sort.insertAdjacentHTML('beforeend', '<option value="order">Reading order</option>');
    else if (!order && option) {
      if (sort.value === 'order') sort.value = 'folder';
      option.remove();
    }
    const key = JSON.stringify([id, data?.read, input.value, sort.value, [...more], [...review], order && map.key]);
    if (key === drawn || (!immediate && deferExplorerRender(list, () => draw(current)))) return;
    drawn = key;
    const focused = list.contains(document.activeElement) && document.activeElement.dataset.pdOpen;
    shown = [];
    if (!data?.files) heading.textContent = 'All docs';
    if (!data) return void (list.innerHTML = '<p class="pd-empty">Reading the docs…</p>');
    const warning = data.error ? '<p class="pd-empty" role="status">' + (data.files ? 'Showing the last list. ' : '')
      + escapeHtml(data.error) + ' <button type="button" class="pd-more" data-pd-retry>Retry</button></p>' : '';
    if (!data.files) return void (list.innerHTML = warning);
    const { docs, others } = splitDocs(data.files);
    const off = docs.filter((doc) => doc.watched === false).length;
    heading.textContent = 'All docs · ' + docs.length + (off ? ' · ' + off + ' not watched' : '');
    const query = input.value.trim();
    const dated = sort.value !== 'folder';
    const matches = query ? filterDocs(docs, query) : docs;
    shown = sort.value === 'order' ? byIndex(matches, order) : dated ? byDate(matches) : matches;
    const flat = (items) => '<ul class="pd-list">' + items.map((doc) => row(doc, review, folderOf(doc.path))).join('') + '</ul>';
    // Leave the first folder open, even on touch. Its initial list is capped at twelve rows.
    const compact = docs.length > FOLDER_ROWS && matchMedia('(pointer:coarse)').matches;
    list.innerHTML = warning + (query ? (shown.length ? flat(shown) : '<p class="pd-empty">No doc matches « ' + escapeHtml(query) + ' ».</p>')
      : dated ? flat(shown)
      : docs.length ? '<div class="pd-cols">' + groupByFolder(docs).map((group, index) => folderBlock(group, review, project.title || project.id, compact && index > 0)).join('') + '</div>'
      : '<p class="pd-empty">No doc in this project yet.</p>')
      + (others.length && !query ? '<details data-pd-others data-pd-key="/"' + (open_('/', false) ? ' open' : '') + '><summary>Other files<span>· ' + others.length + '</span></summary><ul class="pd-list">' + others.map((doc) => row(doc, review, folderOf(doc.path))).join('') + '</ul></details>' : '');
    if (focused) list.querySelector('[data-pd-open="' + CSS.escape(focused) + '"]')?.focus({ preventScroll: true });
    if (query) heading.textContent = shown.length + (shown.length === 1 ? ' match' : ' matches') + ' of ' + docs.length;
  }

  list.addEventListener('toggle', (event) => { if (event.target.dataset?.pdKey != null) opened.set(event.target.dataset.pdKey, event.target.open); }, true);
  input.addEventListener('input', () => draw(current));
  sort.addEventListener('change', () => draw(current));
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || !input.value.trim() || !shown.length || event.isComposing) return;
    event.preventDefault();
    open(shown[0].path);
  });
  list.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (button?.hasAttribute('data-pd-retry')) {
      if (button.hasAttribute('aria-disabled')) return;
      button.setAttribute('aria-disabled', 'true');
      revision = null;
      panel.show(current);
    } else if (button?.dataset.pdOpen) open(button.dataset.pdOpen);
    else if (button?.dataset.pdMore != null) {
      const folder = button.dataset.pdMore;
      more.add(folder);
      opened.set(folder, true);
      draw(current, true);
      list.querySelector('[data-pd-key="' + CSS.escape(folder) + '"]')?.querySelectorAll('button')[FOLDER_ROWS]?.focus();
    }
  });

  let pending = new Set(), revision;
  let current = null;
  const panel = {
    count(folder) {
      const files = cache.get(id)?.files;
      return files ? splitDocs(files).docs.filter((doc) => doc.path.startsWith(folder + '/')).length : null;
    },
    show(project) {
      const worktree = project && globalProjectSelectedWorktree(project);
      const next = worktree?.root && worktree.available !== false ? worktree.id : '';
      box.hidden = !next;
      current = project;
      if (!next) return void (id = '');
      const reviews = contextRoomReviewsForExplorerPath(next, '').filter((item) => item.type === 'local');
      pending = new Set(reviews.map((item) => item.localFile));
      const version = JSON.stringify(reviews.map((item) => item.revisionToken || item.localFile));
      const back = away && box.offsetParent;
      away = !box.offsetParent;
      if (next !== id) {
        input.value = '';
        more.clear();
        opened.clear();
      }
      if (next !== id || back || version !== revision) {
        revision = version;
        id = next;
        const read = reads += 1;
        api('/api/context-hub/project-docs?projectId=' + encodeURIComponent(next))
          .catch((error) => ({ error: error.message }))
          .then((data) => {
            if (read !== reads || id !== next) return;
            const retrying = list.querySelector('[data-pd-retry][aria-disabled]') === document.activeElement;
            cache.set(next, { ...data, read, files: data.files || cache.get(next)?.files });
            draw(current);
            if (retrying) (list.querySelector('[data-pd-retry]') || input).focus();
            changed?.();
          });
      }
      draw(project);
    },
  };
  return panel;
}
