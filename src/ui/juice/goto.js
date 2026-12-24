/** Juice — « Go to » (⌘K): projects, proposals, documents of every project, agents and settings. */
import { documentLabel, folderLabel } from '/assets/document-library.mjs';
import { $, NOTEBOOK, api, docList, docUrl, esc, go, href, hub, onData, place, projectAt, projects, proposalsOf, reviewUrl, shadow, toast, waitingIn, when } from './socle.js';
import { allNotes, canHold, make, readAll } from './carnets.js';

const MOST = 6;
let modal, input, results, back = null, backRoot = document, items = [], at = 0, moved = false;
let found = { query: '', files: [], text: [] }, seq = 0, timer = 0, pending = false, enter = false, failed = false, listed = false;

export const isOpen = () => Boolean(modal?.classList.contains('is-open'));
const folderOf = path => path.includes('/') ? folderLabel(path.slice(0, path.lastIndexOf('/'))) : '';
const sub = (...parts) => parts.filter(Boolean).join(' · ');

/** The server searches every project; an index that is not ready yet is asked again, a bounded number of times. */
function search(query, tries = 0) {
  clearTimeout(timer);
  const mine = ++seq;
  pending = Boolean(query);
  if (!query) { failed = false; return; }
  timer = setTimeout(async () => {
    let again = 0;
    try {
      const answer = await api('/api/context-hub/document-search?scope=all&limit=40&query=' + encodeURIComponent(query));
      if (mine !== seq) return;
      found = { query, files: answer.files || [], text: answer.text || [] };
      failed = false;
      if (answer.building) again = Math.min(800, 100 * (tries + 1));
    } catch {
      if (mine !== seq) return;
      failed = true;
      again = Math.min(60_000, 5500 * 2 ** tries);
    }
    if (again && tries < 8) timer = setTimeout(() => mine === seq && search(query, tries + 1), again);
    pending = Boolean(again && tries < 8 && !failed);
    draw(true);
    if (enter && !pending) { enter = false; choose(); }
  }, tries ? 0 : 75);
}

/** The real title comes from the documents of the project: asked for the few that show first, never for every project. */
function reviews(most) {
  return projects().flatMap(p => (p.localReviews || []).map(r => ({ p, r }))).slice(0, most).map(({ p, r }) => {
    const spot = projectAt(r.worktreeId || p.id) || { project: p, tree: p }, doc = docList(spot)?.find(d => d.path === r.path);
    return { title: doc?.title || documentLabel(r.path, ''), sub: sub(p.title, folderOf(r.path)), url: reviewUrl(r.worktreeId || p.id, r.path) };
  });
}
function settings() {
  return [['Appearance', 'appearance'], ['Devices', 'devices'], ['Projects', 'projects'], ['Shared repositories', 'repos'], ['What to review', 'review'], ['Agents', 'agents'], ['Templates', 'templates'], ['Git protection', 'git'], ['Shared docs', 'shared']]
    .map(([title, id]) => ({ title, sub: 'Settings', url: href({ project: place().project, view: 'settings', settings: id }) }));
}
/** The notebooks, then « New note »: in the project on screen, or without a project. */
function notes(pick) {
  const spot = place().project && projectAt(place().project), here = canHold(spot) && spot.project.space !== 'notebooks' ? spot : null;
  const fresh = { title: 'New note', sub: here ? 'In ' + here.project.title : 'No project', key: 'new note notebook', url: '#new-note', run: () => make(here?.tree.id || '').catch(error => toast(error.name === 'TypeError' ? 'The Mac does not answer. A new note needs it.' : error.message)) };
  return [...pick(allNotes().map(note => ({ title: note.title, sub: sub(note.name, when(note.changedAt)), url: note.url }))), ...pick([fresh])];
}
function groups(query) {
  const list = projects().map(p => ({ title: p.title, sub: waitingIn(p) ? waitingIn(p) + ' to review' : p.shared || p.mode === 'shared' ? 'Shared' : 'Project', url: href({ project: p.id }) }));
  if (!query) {
    const agents = projects().flatMap(p => proposalsOf(p).map(x => ({ title: x.title, sub: sub(p.title, 'Proposal'), url: x.url }))).slice(0, 2), waits = new Set(projects().filter(waitingIn).map(p => href({ project: p.id })));
    return [['To review', [...agents, ...reviews(4 - agents.length)]], ['Projects', [...list].sort((a, b) => waits.has(b.url) - waits.has(a.url)).slice(0, MOST)]];
  }
  const words = query.toLowerCase().split(/\s+/), first = words[0];
  const pick = l => l.filter(i => words.every(w => (i.key || i.title + ' ' + i.sub).toLowerCase().includes(w)))
    .sort((a, b) => b.title.toLowerCase().startsWith(first) - a.title.toLowerCase().startsWith(first)).slice(0, MOST);
  // Until the server answers for these words, only the known documents that still match stay.
  const fits = f => found.query === query || words.every(w => (documentLabel(f.path, f.title) + ' ' + f.path + ' ' + f.projectTitle).toLowerCase().includes(w));
  const seen = new Set(), documents = [];
  for (const file of [...found.files, ...found.text].filter(fits)) {
    const id = file.projectId + '\n' + file.path;
    if (seen.has(id) || documents.length === MOST || NOTEBOOK.test(file.path)) continue;
    seen.add(id);
    documents.push({ title: documentLabel(file.path, file.title), sub: sub(file.projectTitle, folderOf(file.path)), match: file.snippet, url: docUrl(file.projectId, file.path) });
  }
  return [['Projects', pick(list)],
    ['Proposals', pick(projects().flatMap(p => proposalsOf(p).map(x => ({ title: x.title, sub: sub(p.title, x.shared ? 'Shared' : 'From an agent'), url: x.url }))))],
    ['Documents', documents], ['Notebooks', notes(pick)],
    ['Agents', pick([{ title: 'Global', id: '' }, ...projects()].flatMap(p => [['Skills', 'skills'], ['MCP servers', 'mcp']].map(([title, section]) => ({ title, sub: p.title, url: href({ project: p.id, view: 'agents', section }) }))))], ['Settings', pick(settings())]];
}

function draw(keep = false) {
  if (!isOpen()) return;
  const query = input.value.trim(), chosen = keep && moved ? items[at]?.url : '';
  items = []; moved = Boolean(chosen);
  const html = groups(query).filter(([, list]) => list.length).map(([name, list]) => '<div class="search-group-label" role="presentation">' + name + '</div>' + list.map(item => {
    items.push(item);
    return '<a class="search-result-item" role="option" tabindex="-1" id="hit-' + (items.length - 1) + '" href="' + esc(item.url) + '">' + (item.match ? '<span class="search-text-match"><span class="search-result-title">' + esc(item.title) + '</span><span class="search-result-text">' + esc(item.match) + '</span></span>' : '<span class="search-result-title">' + esc(item.title) + '</span>')
      + '<span class="search-result-sub">' + esc(item.sub) + '</span></a>';
  }).join('')).join('');
  results.innerHTML = html || '<div class="search-empty" role="status">' + (!hub.value ? 'Reading your projects…' : pending ? 'Searching…' : failed ? 'The search did not answer. Trying again…' : query ? 'No result for “' + esc(query) + '”.' : 'No projects yet.') + '</div>';
  mark(Math.max(0, chosen ? items.findIndex(i => i.url === chosen) : 0));
}
function mark(next) {
  at = next;
  results.querySelectorAll('.search-result-item').forEach((node, i) => { node.classList.toggle('is-selected', i === at); node.setAttribute('aria-selected', String(i === at)); });
  const node = $('#hit-' + at, results);
  if (node) input.setAttribute('aria-activedescendant', node.id); else input.removeAttribute('aria-activedescendant');
  node?.scrollIntoView({ block: 'nearest' });
}
function choose() {
  const item = items[at];
  if (!item) return;
  close({ focus: false });
  if (item.run) void item.run(); else go(item.url);
}

export function open() {
  if (isOpen()) return;
  back = document.activeElement;
  while (back?.shadowRoot?.activeElement) back = back.shadowRoot.activeElement;
  backRoot = back?.getRootNode() || document;
  modal.classList.add('is-open');
  input.value = ''; listed = false;
  found = { query: '', files: [], text: [] };
  search('');
  draw();
  input.focus();
  api('/api/context-hub/document-search?scope=all&warm=1').catch(() => {});
}
export function close({ focus = true } = {}) {
  if (!isOpen()) return;
  modal.classList.remove('is-open');
  clearTimeout(timer); seq++; enter = false;
  if (!focus) return;
  // The page may have been drawn again meanwhile: the same button then has another node.
  if (back && !back.isConnected && back.dataset.key) back = backRoot.querySelector('[data-key="' + CSS.escape(back.dataset.key) + '"]');
  back?.focus?.({ preventScroll: true });
}
export function key(event) {
  if (event.key === 'Escape') close();
  else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { moved = true; if (items.length) mark((at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length); }
  else if (event.key === 'Tab') { const esc = $('#searchEscBtn', modal); (modal.getRootNode().activeElement === input ? esc : input).focus(); }
  else if (event.key === 'Enter' && modal.getRootNode().activeElement === input) { if (items.length) choose(); else enter = pending; }
  else return;
  event.preventDefault();
}
export function mount(host) {
  const box = shadow(host, '/assets/ui/juice/goto.css'), wrap = document.createElement('div');
  wrap.innerHTML = '<div class="modal-backdrop" id="searchModal" role="dialog" aria-modal="true" aria-label="Go to"><div class="modal-window"><div class="search-input-wrap"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.2" y2="16.2"/></svg><input class="search-input" id="searchInput" type="text" role="combobox" aria-expanded="true" aria-controls="searchResults" aria-label="Go to" placeholder="Search projects, documents, agents or settings" autocomplete="off" autocapitalize="off" spellcheck="false"><button type="button" class="kbd" id="searchEscBtn">Esc</button></div><div class="search-results" id="searchResults" role="listbox" aria-label="Results"></div><div class="search-footer"><span><span class="kbd">↑↓</span> to move</span><span><span class="kbd">Enter</span> to open</span><span><span class="kbd">Esc</span> to close</span></div></div></div>';
  box.append(wrap);
  modal = $('#searchModal', wrap); input = $('#searchInput', wrap); results = $('#searchResults', wrap);
  input.addEventListener('input', () => { enter = false; search(input.value.trim()); draw(); if (!listed) { listed = true; void readAll().then(() => draw(true)); } });
  results.addEventListener('mousemove', event => { const i = [...results.querySelectorAll('.search-result-item')].indexOf(event.target.closest('.search-result-item')); if (i >= 0 && i !== at) { moved = true; mark(i); } });
  modal.addEventListener('click', event => {
    if (event.target === modal || event.target.closest('#searchEscBtn')) close();
    else if (items[[...results.querySelectorAll('.search-result-item')].indexOf(event.target.closest('.search-result-item'))]?.run) { event.preventDefault(); mark([...results.querySelectorAll('.search-result-item')].indexOf(event.target.closest('.search-result-item'))); choose(); }
    else if (event.target.closest('.search-result-item') && !event.metaKey && !event.ctrlKey) close({ focus: false });
  });
  onData(() => draw(true));
}
