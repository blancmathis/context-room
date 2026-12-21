// All docs, loaded with the project page.

/* global state, escapeHtml, readProjectDocs, globalProjectSelectedWorktree, contextRoomReviewsForExplorerPath, deferExplorerRender */

import { mountDocList } from './project-doc-list.mjs';

const DOC = /\.(md|mdx|markdown|txt|html?)$/i;
const FOLDER_ROWS = 12;

const filterWords = (query) => fold(query).split(/\s+/).filter(Boolean);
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
  const words = filterWords(query);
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

// Mark the first matching term in each field. Never apply folded offsets to a different-length string.
function docLabel(query) {
  const words = filterWords(query);
  if (!words.length) return escapeHtml;
  return (value) => {
    const text = value.normalize('NFC');
    const lower = fold(text);
    if (lower.length !== text.length) return escapeHtml(value);
    for (const word of words) {
      const start = lower.indexOf(word);
      if (start < 0) continue;
      const end = start + word.length;
      return escapeHtml(text.slice(0, start)) + '<mark>' + escapeHtml(text.slice(start, end)) + '</mark>' + escapeHtml(text.slice(end));
    }
    return escapeHtml(value);
  };
}

/** The docs in the order of the project's index (the accepted docs it links, in its order), then the others by path. */
export function byIndex(docs, sequence) {
  const place = new Map((sequence || []).map((entry, index) => [entry.path, index]));
  const rank = (doc) => place.get(doc.path) ?? place.size;
  return [...docs].sort((a, b) => rank(a) - rank(b) || a.path.localeCompare(b.path));
}

export function createProjectDocs(box, open, changed) {
  const { input, sort, list, heading, find, bar } = mountDocList(box, () => draw(current, true));
  const cache = new Map();
  const more = new Set();
  const opened = new Map();
  const open_ = (key, fallback) => opened.has(key) ? opened.get(key) : fallback;
  let id = '';
  let drawn = '';
  // An older reply never replaces a newer one.
  let reads = 0;
  let away = false;

  const day = new Intl.DateTimeFormat([], { day: 'numeric', month: 'short' });
  const full = new Intl.DateTimeFormat([], { day: 'numeric', month: 'short', year: 'numeric' });
  const when = (value) => {
    if (!value) return '';
    const date = new Date(value);
    return Number.isNaN(+date) ? '' : (date.getFullYear() === new Date().getFullYear() ? day : full).format(date);
  };
  const row = (doc, review, folder, label = escapeHtml, duplicates) => {
    const name = nameOf(doc.path);
    const title = doc.title?.trim() && doc.title !== name ? doc.title.trim() : '';
    const off = doc.watched === false;
    const flat = folder || label !== escapeHtml;
    const shown = title || (!flat && state.library?.documentLabel(doc.path)) || name;
    const showName = flat ? title : duplicates?.has(shown) && name !== shown;
    const info = [showName && label(name), off && 'Not watched'].filter(Boolean).join(' · ');
    const detail = (info ? '<span>' + info + '</span>' : '')
      + (folder ? '<span class="pd-folder">' + label(folder) + '</span>' : '');
    const waiting = review.has(doc.path);
    return '<li><button type="button" class="pp-link" data-pd-open="' + escapeHtml(doc.path) + '" title="' + escapeHtml(title ? doc.path + ' · ' + title : doc.path) + '"'
      + (waiting ? ' aria-description="To review"' : '') + '>'
      + '<span class="pd-copy"><strong>' + label(shown) + '</strong>'
      + (!flat && !showName && name !== shown ? '<span class="sr-only"> · ' + escapeHtml(name) + '</span>' : '')
      + (detail ? '<small>' + detail + '</small>' : '')
      + '</span><time>' + escapeHtml(when(doc.updatedAt)) + '</time></button></li>';
  };
  const folderBlock = ([folder, docs], review, root, folded) => {
    const duplicates = state.library?.duplicateTitles(docs);
    const all = more.has(folder) || docs.length <= FOLDER_ROWS;
    return '<details data-pd-key="' + escapeHtml(folder) + '"' + (open_(folder, !folded) ? ' open' : '') + '><summary title="' + escapeHtml(folder || root) + '">' + escapeHtml(folder ? state.library?.folderLabel(folder) || folder : root) + '<span>' + docs.length + '</span></summary><ul class="pd-list">'
      + (all ? docs : docs.slice(0, FOLDER_ROWS)).map((doc) => row(doc, review, '', escapeHtml, duplicates)).join('') + '</ul>'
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
    if (!data?.files) heading.textContent = 'All docs';
    if (!data) return void (list.innerHTML = '<p class="pd-empty">Reading the docs…</p>');
    const warning = data.error ? '<p class="pd-empty" role="status">' + (data.files ? 'Showing the last list. ' : '')
      + escapeHtml(data.error) + ' <button type="button" class="pd-more" data-pd-retry>Retry</button></p>' : '';
    if (!data.files) return void (list.innerHTML = warning);
    const { docs, others } = data;
    const off = docs.filter((doc) => doc.watched === false).length;
    heading.textContent = 'All docs · ' + docs.length + (off ? ' · ' + off + ' not watched' : '');
    const query = input.value.trim();
    const dated = sort.value !== 'folder';
    const matches = query ? filterDocs(docs, query) : docs;
    const shown = sort.value === 'order' ? byIndex(matches, order) : dated ? byDate(matches) : matches;
    const label = docLabel(query);
    const flat = (items) => '<ul class="pd-list pd-flat">' + items.map((doc) => row(doc, review, folderOf(doc.path), label)).join('') + '</ul>';
    // Leave the first folder open, even on touch. Its initial list is capped at twelve rows.
    const compact = docs.length > FOLDER_ROWS && matchMedia('(pointer:coarse)').matches;
    list.innerHTML = warning + (query ? (shown.length ? flat(shown) : '<p class="pd-empty">No doc matches « ' + escapeHtml(query) + ' ».</p>')
      : dated ? flat(shown)
      : docs.length ? '<div class="pd-cols">' + groupByFolder(docs).map((group, index) => folderBlock(group, review, project.title || project.id, compact && index > 0)).join('') + '</div>'
      : '<p class="pd-empty">No documents yet. Add a Markdown or HTML file to this project.</p>')
      + (others.length && !query ? '<details data-pd-others data-pd-key="/"' + (open_('/', false) ? ' open' : '') + '><summary>Other files<span>· ' + others.length + '</span></summary>' + flat(others) + '</details>' : '');
    if (focused) list.querySelector('[data-pd-open="' + CSS.escape(focused) + '"]')?.focus({ preventScroll: true });
    if (query) heading.textContent = shown.length + (shown.length === 1 ? ' match' : ' matches') + ' of ' + docs.length;
  }

  list.addEventListener('toggle', (event) => { if (event.target.dataset?.pdKey != null) opened.set(event.target.dataset.pdKey, event.target.open); }, true);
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
    find,
    count(folder) {
      const data = cache.get(id);
      if (!data?.docs) return null;
      if (!data.counts.has(folder)) data.counts.set(folder, data.docs.filter((doc) => doc.path.startsWith(folder + '/')).length);
      return data.counts.get(folder);
    },
    show(project) {
      const worktree = project && globalProjectSelectedWorktree(project);
      const next = worktree?.root && worktree.available !== false ? worktree.id : '';
      box.hidden = !next;
      current = project;
      if (!next) return void (id = '');
      // Jumping directly to a file (Go to, Back) needs no walk of the hidden project page.
      if (box.closest('[hidden]')) { away = true; return; }
      const reviews = contextRoomReviewsForExplorerPath(next, '').filter((item) => item.type === 'local');
      pending = new Set(reviews.map((item) => item.localFile));
      const version = JSON.stringify(reviews.map((item) => item.revisionToken || item.localFile));
      const back = away;
      away = false;
      if (next !== id) {
        input.value = '';
        bar.hidden = sort.value === 'folder';
        more.clear();
        opened.clear();
      }
      if (next !== id || back || version !== revision) {
        revision = version;
        id = next;
        const read = reads += 1;
        const signal = state.projectReads?.signal;
        const early = state.projectDocsRequest;
        state.projectDocsRequest = null;
        (early?.id === next ? early.result : readProjectDocs(next))
          .then((data) => {
            if (read !== reads || id !== next || signal?.aborted) return;
            const last = cache.get(next);
            // A fresh read on return need not replace a list the user is already navigating.
            if (data.files && last?.files && !last.error && JSON.stringify(last.files) === JSON.stringify(data.files)) return;
            const retrying = list.querySelector('[data-pd-retry][aria-disabled]') === document.activeElement;
            cache.set(next, data.files
              ? { ...data, read, ...splitDocs(data.files), counts: new Map() }
              : { ...last, ...data, read });
            if (data.files) state.library?.remember(next, cache.get(next).docs, groupByFolder);
            draw(current);
            if (retrying) {
              const nextFocus = list.querySelector('[data-pd-retry], [data-pd-open]');
              if (nextFocus) nextFocus.focus();
              else find();
            }
            changed?.();
          });
      }
      draw(project);
    },
  };
  return panel;
}
