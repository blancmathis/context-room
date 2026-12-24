/** Juice — start page: where you were, what waits for you, and on a phone the agents and the projects. */
import { $, act, api, closeMenu, docsOf, docUrl, esc, folderOf, href, hub, isLocal, nameOf, openGoto, openMenu, paint, plural, problemOf, projectAt, projects, refreshHub, remember, settle, spaceOf, toast, troubleOf, waitingIn, when } from './socle.js';
import { agentUrl, agentsOf } from './barre.js';
import { notesOf } from './carnets.js';
import { ALL_CLEAR, LOUPE, doubts, entry, incomplete, optionsMenu, pill, proposalBlock, queue, sinceVisit, unreachable, waitingCard } from './revue.js';

const phone = matchMedia('(max-width: 820px)'), FEW = 3;
let box = null, every = new Set(), opened = new Set(), allProjects = false;

export function mount(target) {
  box = document.createElement('div');
  box.className = 'home-inner';
  box.id = 'homeInner';
  target.append(box);
  every = new Set(); opened = new Set(remember('home open') || []); allProjects = false;
  box.addEventListener('click', onClick);
  phone.addEventListener('change', update);
}
export function unmount() { phone.removeEventListener('change', update); box = null; }

const head = (label, side = '') => '<div class="section-head"><h2 class="section-label">' + label + '</h2>' + side + '</div>';
const SEARCH = '<button type="button" class="search-trigger" id="homeSearchBtn" data-act="search" data-key="search">' + LOUPE + '<span class="search-trigger-text">Search projects, documents, filenames, or text</span><span class="kbd" aria-hidden="true">⌘K</span></button>';

/** The last document opened here that still exists. */
function resume() {
  let recent = [];
  try { recent = JSON.parse(localStorage.getItem('context-room-goto-recent') || '[]'); } catch { /* unreadable: no card */ }
  for (const entry of (Array.isArray(recent) ? recent : []).slice(0, 8)) {
    const spot = entry?.path && projectAt(entry.projectId);
    if (!spot || !isLocal(spot.project, spot.tree) || problemOf(spot.project, spot.tree)) continue;
    const { files, error } = docsOf(spot.tree.id), file = files?.find(f => f.path === entry.path);
    if (error || (files && !file)) continue;
    const at = Number(entry.at);
    return '<div class="resume-block">' + head('Resume', at ? '<span class="section-meta">' + esc(when(new Date(at).toISOString())) + '</span>' : '')
      + '<a class="resume-card" href="' + esc(docUrl(spot.tree.id, entry.path)) + '"><div class="resume-text"><div class="resume-title">' + esc(nameOf(entry.path, file?.title || '')) + '</div><div class="resume-path"><span>' + esc(spot.project.title) + '</span><span aria-hidden="true">›</span><span>' + esc(folderOf(entry.path)) + '</span></div></div><span class="resume-cta">Continue reading</span></a></div>';
  }
  return '';
}
function groupOf(group) {
  const n = group.rows.length, small = phone.matches, open = !small || opened.has(group.key), all = every.has(group.key), name = pill(n) + '<span class="review-group-name">' + esc(group.name) + '</span>';
  return '<div class="review-group"><div class="review-group-head' + (open ? '' : ' is-collapsed') + '">'
    + (small ? '<button type="button" class="review-group-left" data-open="' + esc(group.key) + '" data-key="open ' + esc(group.key) + '" aria-expanded="' + open + '">' + name + '</button>' : '<a class="review-group-left" href="' + esc(href({ project: group.tree })) + '">' + name + '</a>')
    + entry(group) + '</div>'
    + (open ? (all ? group.rows : group.rows.slice(0, FEW)).map(r => '<a class="review-item-row" href="' + esc(r.url) + '"><span class="review-item-title" title="' + esc(r.path) + '">' + esc(r.title) + '</span><span class="review-item-meta">' + (r.flag ? '<span class="review-item-flag">' + r.flag + '</span>' : '') + '<span>' + esc(r.place) + '</span></span></a>').join('')
      + (n > FEW ? '<button type="button" class="show-all-row" data-every="' + esc(group.key) + '" data-key="every ' + esc(group.key) + '" aria-expanded="' + all + '">' + (all ? 'Show fewer' : 'Show all ' + n) + '</button>' : '') : '') + '</div>';
}
function agents() {
  const first = projects().find(p => isLocal(p, p) && !problemOf(p));
  if (!first) return '';
  const found = agentsOf(first.id), row = (name, next, side = '') => '<a class="mobile-project-row" href="' + esc(agentUrl('', next)) + '"><span class="project-main"><span class="project-name">' + esc(name) + '</span></span>' + (side === '' ? '' : '<span class="project-count">' + esc(side) + '</span>') + '</a>';
  const count = list => found.files ? list.filter(l => l.level === 'global').reduce((n, l) => n + l.items.length, 0) : '';
  return '<div class="mobile-projects-block">' + head('Agents', '<span class="section-meta">Global</span>') + '<div class="mobile-project-list mobile-agents-list">'
    + (found.files || []).filter(f => f.level === 'global').map(f => row(f.name, { agent: f.provider || 'claude-code', file: f.locator }, { 'claude-code': 'Claude Code', codex: 'Codex' }[f.provider])).join('') + row('Skills', { section: 'skills' }, count(found.skills)) + row('MCP servers', { section: 'mcp' }, count(found.mcp)) + '</div></div>';
}
function projectList() {
  const list = projects(), sorted = [...list.filter(waitingIn), ...list.filter(p => !waitingIn(p))], shown = allProjects ? sorted : sorted.slice(0, FEW);
  return '<div class="mobile-projects-block">' + head('Projects', '<span class="section-meta">' + list.length + '</span>') + '<div class="mobile-project-list">' + shown.map(p => {
    const wrong = troubleOf(p), n = waitingIn(p);
    return '<a class="mobile-project-row' + (n ? ' has-pending' : '') + (wrong ? ' is-dimmed' : '') + '" href="' + esc(href({ project: p.id })) + '"><span class="project-square"></span><span class="project-main"><span class="project-name-line"><span class="project-name">' + esc(p.title) + '</span>' + (p.shared || p.mode === 'shared' ? '<span class="project-shared">Shared</span>' : '') + '</span>' + (wrong ? '<span class="project-problem">' + esc(wrong) + '</span>' : '') + '</span>'
      + (n ? '<span class="project-pending-pill" role="img" aria-label="' + n + ' to review">' + n + '</span>' : p.available && p.localReviewCount === null && !p.localReviewError ? '<span class="project-checking">Checking…</span>' : '') + '</a>';
  }).join('') + (list.length > FEW ? '<button type="button" class="show-all-row" data-act="projects" data-key="projects" aria-expanded="' + allProjects + '">' + (allProjects ? 'Show fewer projects' : 'Show all ' + list.length + ' projects') + '</button>' : '') + '</div></div>';
}
/** The notes that wait for a project. */
function notes() {
  const n = spaceOf() && notesOf(spaceOf().id).list?.length;
  return n ? '<div class="home-notes"><button type="button" class="show-all-row" data-act="notes" data-key="notes">No project · ' + plural(n, 'note') + '</button></div>' : '';
}

export function update() {
  if (!box) return;
  document.title = 'Context Room';
  if (!hub.value) { paint(box, SEARCH + (hub.error ? unreachable() : waitingCard('Loading projects…'))); settle(Boolean(hub.error)); return; }
  if (!projects({ hidden: true }).length) {
    paint(box, '<div class="first-launch-wrap"><div class="first-launch-card"><h1 class="first-launch-title">Add your first project</h1><p class="first-launch-desc">Pick a folder that holds your docs. Context Room adds a small <code>.context-room</code> settings folder to it.</p><button type="button" class="primary-yellow-btn" data-act="create" data-key="create">Add a project…</button></div></div>');
    settle(true);
    return;
  }
  const { rows, proposals, groups, snoozed } = queue(), files = rows.length - proposals.length, state = doubts(), since = sinceVisit();
  const list = esc(href({ view: 'changes' })), label = files ? plural(files, 'change') + ' across ' + plural(groups.length, 'project') : 'Full list';
  const body = groups.length ? '<div class="review-queue">' + groups.map(groupOf).join('') + '</div>' : state.checking ? waitingCard('Checking ' + plural(projects().length, 'project') + '…') : proposals.length || state.unread.length ? '' : ALL_CLEAR;
  paint(box, '<h1 class="is-spoken">Home</h1>' + SEARCH + (hub.error ? unreachable() : '') + resume() + incomplete(state.unread) + proposalBlock(proposals)
    + '<div>' + (body || snoozed.length ? '<div class="section-head"><h2 class="section-label">Awaiting review</h2><div class="section-head-right">' + (rows.length || snoozed.length ? '<a class="section-meta-link" id="fullReviewListLink" href="' + list + '">' + label + '</a>' : '') + optionsMenu(snoozed.length) + '</div></div>' : '')
    + (since ? '<p class="since-visit">' + esc(since) + '</p>' : '') + body + '</div>' + agents() + projectList() + notes());
  settle(!state.checking);
}

export async function checkAgain() {
  try { await api('/api/context-hub/refresh', { method: 'POST', body: {} }); await refreshHub(); toast(doubts().unread.length ? 'Still not complete' : 'The list is complete'); } catch (error) { toast('Not possible now: ' + error.message); }
}
function onClick(event) {
  const button = event.target.closest('button');
  if (!button) return;
  const { act: name, open, every: key } = button.dataset;
  if (name === 'options') { openMenu(button, $('#reviewMenu', box)); return; }
  if (button.matches('.menu-item')) closeMenu({ focus: true });
  if (name === 'search') openGoto();
  else if (name === 'create') void act('create', 'project');
  else if (name === 'notes') void act('create', 'notes');
  else if (name === 'decisions') void act('decisions');
  else if (name === 'snoozed') void act('snoozedWindow');
  else if (name === 'cleanup') void act('cleanup');
  else if (name === 'again') { button.disabled = true; void refreshHub().then(() => { button.disabled = false; }); }
  else if (name === 'check') { button.disabled = true; void checkAgain().then(() => { button.disabled = false; }); }
  else if (name === 'projects') { allProjects = !allProjects; update(); }
  else if (open) { opened.has(open) ? opened.delete(open) : opened.add(open); remember('home open', [...opened]); update(); }
  else if (key) { every.has(key) ? every.delete(key) : every.add(key); update(); }
}
