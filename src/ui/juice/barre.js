/** Juice — left sidebar: every project at home, the documents of one project inside it. */
import { $, act, byFolder, closeMenu, docList, docsOf, docUrl, emit, esc, foldSide, href, hub, calm, isLocal, known, learn, leaveSettings, onData, once, openGoto, openMenu, paint, place, plural, pressSide, problemOf, projectAt, projects, proposalsOf, remember, screenSide, shadow, troubleOf, waitingIn } from './socle.js';

const CHEVRON = '<span class="tree-chevron" aria-hidden="true"><svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="3,4.5 6,7.5 9,4.5"/></svg></span>';
const DOT = '<span class="pending-dot" role="img" aria-label="Pending review"></span>';
const FEW = 6;
const folded = new Set(remember('side-folded') || []), opened = new Set(), places = {};
let scroll, head, gear, key = '', active = '', showHidden = false, seek = 0;

const side = text => '<span class="tree-side">' + esc(text) + '</span>';
const row = ({ title, url, after = '', on = false, dim = false }) => '<li><a class="tree-doc-btn' + (dim ? ' is-dimmed' : '') + (on ? ' is-active" aria-current="page' : '') + '" href="' + esc(url) + '" title="' + esc(title) + '"><span class="tree-doc-title">' + esc(title) + '</span>' + after + '</a></li>';
function folder(id, name, items, agents = false) {
  const shut = folded.has(id);
  return '<div class="tree-folder' + (agents ? ' agents-folder' : '') + (shut ? ' is-closed' : '') + '"><button type="button" class="tree-folder-btn" aria-expanded="' + !shut + '" data-fold="' + esc(id) + '" data-key="fold ' + esc(id) + '">' + CHEVRON + '<span class="tree-folder-name">' + esc(name) + '</span></button><ul class="tree-children">' + items + '</ul></div>';
}

// ---------- Agents: instruction files, skills and MCP servers, for the device or for one project ----------
const agents = new Map();
export function agentsOf(id) {
  // The rows of the last visit stay until the Hub has inspected the project again.
  if (!agents.has(id)) { const last = known('agents ' + id); agents.set(id, { files: null, skills: null, mcp: null, before: Boolean(last), ...last }); agentsAgain(id); }
  return agents.get(id);
}
/** Read again without a flash: the rows stay until the answer comes. */
export function agentsAgain(id) {
  const entry = agents.get(id), at = '?projectId=' + encodeURIComponent(id);
  if (!entry) return;
  const note = (name, value) => { (entry.said ||= {})[name] = { value, at: Date.now() }; return value; };
  // The inspection is slow on a large project and holds the Hub: outside the Agents screen, it comes after what the page needs.
  void (place().view === 'agents' ? Promise.resolve() : calm(entry.files ? 4000 : 120)).then(() => Promise.all([
    ...['claude-code', 'codex'].map(provider => once('/api/context-hub/project-agents' + at + '&provider=' + provider).then(a => (note(provider, a).levels || []).flatMap(l => (l.files || []).filter(f => f.kind === 'instruction').map(f => ({ ...f, level: l.level, provider }))))),
    once('/api/context-hub/project-tools' + at).then(tools => note('tools', tools)),
  ])).then(([claude, codex, tools]) => {
    const both = new Map();
    for (const f of [...claude, ...codex]) { const id = f.locator || f.path; both.set(id, both.has(id) ? { ...f, provider: '' } : f); }
    entry.files = [...both.values()]; entry.before = false;
    entry.skills = tools.skills || []; entry.mcp = tools.mcp || [];
    const counts = list => list.map(l => ({ level: l.level, items: l.items.map(i => ({ providers: i.providers })) }));
    learn('agents ' + id, { files: entry.files.map(({ name, level, locator, path, provider }) => ({ name, level, locator, path, provider })), skills: counts(entry.skills), mcp: counts(entry.mcp) });
    emit();
  }).catch(() => { if (!entry.files || entry.before) agents.delete(id); });
}
/** What the Hub said last here about one agent, or about the tools, and when: the Agents screen starts with it. */
export const saidOf = (id, name) => agents.get(id)?.said?.[name] || null;
/** Address of the Agents screen for one row of this list. */
export const agentUrl = (id, next) => href({ project: id, view: 'agents', ...next });
function agentRows(id, level, docs) {
  const found = agentsOf(id), at = place(), own = level === 'global' ? '' : id, open = at.view === 'agents' && at.project === own ? at : null;
  const link = (title, next, after = '') => row({ title, after, url: agentUrl(own, next), on: Boolean(open) && (next.file ? open.file === next.file : !open.file && (open.section || 'skills') === next.section) });
  // Until the inspection answers, keep the place of the rows: nothing below may jump.
  if (!found.files) return ['CLAUDE.md', 'AGENTS.md'].filter(name => docs?.some(d => d.path === name)).map(name => link(name, { agent: name === 'CLAUDE.md' ? 'claude-code' : 'codex', file: name })).join('')
    + link('Skills', { section: 'skills' }) + link('MCP servers', { section: 'mcp' });
  const here = level === 'global' ? l => l === 'global' : l => l !== 'global', agent = open?.agent || remember('agent') || 'claude-code', count = list => list.filter(l => here(l.level)).reduce((n, l) => n + l.items.filter(i => i.providers.includes(agent)).length, 0);
  const files = found.files.filter(f => here(f.level)), reader = { 'claude-code': 'Claude Code', codex: 'Codex' };
  return files.map(f => link(f.name, { agent: f.provider || 'claude-code', file: f.path || f.locator }, f.path?.includes('/') && level !== 'global' ? side(f.path.slice(0, f.path.lastIndexOf('/'))) : reader[f.provider] ? side(reader[f.provider]) : '')).join('')
    + link('Skills', { section: 'skills' }, side(count(found.skills))) + link('MCP servers', { section: 'mcp' }, side(count(found.mcp)));
}

function home() {
  if (!hub.value) return hub.error ? '<p class="note">' + esc(hub.error.message) + '</p>'
    : '<div class="sidebar-label"><span>Projects</span></div><div class="bones" role="status" aria-label="Loading projects">' + [76, 62, 84, 54, 68].map(w => '<i style="width:' + w + '%"></i>').join('') + '</div>';
  const list = projects({ hidden: showHidden }), away = projects({ hidden: true }).length - projects().length;
  const first = list.find(p => isLocal(p, p) && !problemOf(p)), global = first ? agentRows(first.id, 'global') : '';
  return (global ? '<div class="sidebar-label"><span>Agents</span><span>Global</span></div><ul class="agents-list">' + global + '</ul>' : '')
    + '<div class="sidebar-label"><span>Projects</span><span>' + list.length + '</span></div><ul class="project-list">' + list.map(p => {
      const wrong = troubleOf(p), n = waitingIn(p);
      return '<li><a class="project-row' + (n ? ' has-pending' : '') + (wrong ? ' is-dimmed' : '') + '" href="' + esc(href({ project: p.id })) + '"><span class="project-square"></span><span class="project-main"><span class="project-name-line"><span class="project-name">' + esc(p.title) + '</span>'
        + (p.shared || p.mode === 'shared' ? '<span class="project-shared">Shared</span>' : '') + '</span>' + (wrong ? '<span class="project-problem">' + esc(wrong) + '</span>' : '') + '</span>'
        + (n ? '<span class="project-pending-pill" aria-label="' + n + ' to review">' + n + '</span>' : p.available && p.localReviewCount === null && !p.localReviewError ? '<span class="project-checking">Checking…</span>' : '') + '</a></li>';
    }).join('') + '</ul>' + (away ? '<button type="button" class="hidden-projects-btn" data-hidden data-key="hidden" aria-expanded="' + showHidden + '">' + (showHidden ? 'Leave out ' + away + ' hidden' : away + ' hidden') + '</button>' : '');
}

function inside({ project, tree }) {
  const id = tree.id, readable = isLocal(project, tree) && !problemOf(project, tree), docs = readable ? docList({ project, tree }) : null, proposals = proposalsOf(project), shared = project.shared || project.mode === 'shared';
  let html = '<a class="back-link" href="' + esc(href()) + '">← All projects</a><a class="sidebar-project-head" href="' + esc(href({ project: id })) + '"><span class="sidebar-project-name">' + esc(project.title) + '</span><span class="sidebar-project-meta">'
    + [docs ? plural(docs.length, 'document') : '', shared ? 'Shared' : ''].filter(Boolean).join(' · ') + '</span></a>';
  const open = place().view === 'proposal' ? screenSide() : null;
  if (open) html += folder(id + '/proposal', 'Proposal · ' + open.title, open.files.map(f => (f.group ? '<li class="sidebar-label"><span>' + esc(f.group) + '</span></li>' : '') + row({ ...f, after: f.result ? '<span class="tree-side' + ({ accepted: ' is-accepted', rejected: ' is-rejected' }[f.result] || '') + '">' + ({ accepted: 'Accepted', rejected: 'Rejected' }[f.result] || 'Closed') + '</span>' : '<span class="tree-pair">' + side({ added: 'New', deleted: 'Removed' }[f.kind] || '').replace('tree-side', 'tree-side is-kind') + DOT + '</span>' })).join(''), true);
  else if (proposals.length) html += folder(id + '/proposals', 'Proposals', proposals.map(p => row({ title: p.title, url: p.url, after: '<span class="tree-pair">' + side(plural(p.files, 'file')) + DOT + '</span>' })).join(''), true);
  if (!readable) return html;
  const rows = agentRows(id, 'project', docs);
  html += folder(id + '/agents', 'Agents', rows, true);
  if (!docs) return html + (docsOf(id).error ? '' : '<div class="bones">' + [62, 76, 54].map(w => '<i style="width:' + w + '%"></i>').join('') + '</div>');
  return html + byFolder(docs).map(group => {
    const name = id + ':' + group.folder, all = opened.has(name), shown = group.docs.filter((d, i) => all || i < FEW || d.pending || d.path === active), rest = group.docs.length - shown.length;
    const more = rest || all && group.docs.length > FEW ? '<li><button type="button" class="tree-more-btn" data-more="' + esc(name) + '" data-key="more ' + esc(name) + '">' + (rest ? '+ ' + rest + ' more' : 'Show fewer') + '</button></li>' : '';
    return folder(name, group.name, shown.map(d => row({ title: d.title, after: d.pending ? DOT : '', on: d.path === active, dim: !d.watched, url: docUrl(id, d.path) })).join('') + more);
  }).join('');
}

function draw() {
  const at = place(), found = projectAt(at.project), settings = at.view === 'settings', own = settings ? screenSide() || { head: '', html: '' } : at.view === 'agents' && at.skill ? screenSide() : null, next = own ? at.view + at.skill : found ? found.tree.id : '';
  head.hidden = !own;
  gear.classList.toggle('is-active', settings);
  gear.href = href({ project: at.project, view: 'settings' });
  if (own) paint(head, own.head);
  if (settings) gear.setAttribute('aria-current', 'page'); else gear.removeAttribute('aria-current');
  const now = at.view === 'agents' ? 'agents ' + at.section + at.file : at.view === 'proposal' ? 'proposal ' + at.file : at.file, moved = next !== key || now !== active;
  if (next !== key) { places[key] = scroll.scrollTop; key = next; }
  active = now;
  paint(scroll, own ? own.html : found ? inside(found) : home());
  if (moved) { scroll.scrollTop = places[key] || 0; seek = Infinity; }
  // The list may come after the page, and in parts: the open document is brought into view when its row exists, and kept there while the rest arrives.
  const row = performance.now() < seek && $('.is-active', scroll);
  if (row) { row.scrollIntoView({ block: 'nearest' }); if (seek === Infinity) seek = performance.now() + 3000; }
}

export function mount(aside) {
  const host = document.createElement('div');
  host.className = 'cr-side';
  aside.append(host);
  const box = shadow(host, '/assets/ui/juice/barre.css'), wrap = document.createElement('div');
  wrap.className = 'wrap';
  wrap.innerHTML = '<div class="sidebar-top"><a class="brand" href="' + esc(href()) + '" aria-label="Context Room Home">' + $('#mobileBrand').innerHTML + '</a><span class="top-tools"><button type="button" class="icon-btn cr-search" aria-label="Go to (⌘K)" title="Go to (⌘K)"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.2" y2="16.2"/></svg></button><button type="button" class="icon-btn cr-fold" aria-label="Hide sidebar (⌘B)" title="Hide sidebar (⌘B)">' + $('#sideOpenBtn').innerHTML + '</button></span></div>'
    + '<div class="sidebar-head" hidden></div><nav class="sidebar-scroll" aria-label="Projects and documents"></nav>'
    + '<div class="sidebar-footer"><div class="menu-popover align-top" role="menu"><button type="button" class="menu-item" role="menuitem" data-create="project">Add a project…</button><button type="button" class="menu-item" role="menuitem" data-create="shared">New shared project</button><button type="button" class="menu-item" role="menuitem" data-create="codex">Import from Codex</button></div>'
    + '<button type="button" class="add-project-btn" aria-haspopup="menu" aria-expanded="false"><span class="add-square" aria-hidden="true">+</span><span>Add project</span></button>'
    + '<div class="user-row"><span class="device-line">On this device</span><a class="icon-btn cr-gear" href="' + esc(href({ view: 'settings' })) + '" aria-label="Settings" title="Settings"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1l2.1-2.1M17 7l2.1-2.1"/></svg></a></div></div>';
  box.append(wrap);
  scroll = $('.sidebar-scroll', wrap);
  // A hand on the list: it stays where that hand puts it.
  for (const kind of ['wheel', 'pointerdown', 'touchmove', 'keydown']) scroll.addEventListener(kind, () => { if (seek !== Infinity) seek = 0; }, { passive: true });
  head = $('.sidebar-head', wrap); gear = $('.cr-gear', wrap);
  wrap.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) { if (event.target.closest('.menu-item')) closeMenu(); return; }
    const { fold, more, create } = button.dataset;
    if (button.matches('.cr-search')) openGoto();
    else if (button.matches('.cr-fold')) foldSide(true);
    else if (button.matches('.add-project-btn')) openMenu(button, $('.menu-popover', wrap));
    else if (create) { closeMenu({ focus: true }); void act('create', create); }
    else if (fold) { folded.delete(fold) || folded.add(fold); remember('side-folded', [...folded]); draw(); }
    else if (more) { opened.delete(more) || opened.add(more); draw(); }
    else if (button.matches('[data-leave]')) leaveSettings();
    else if (button.matches('.project-picker-btn')) openMenu(button, button.nextElementSibling);
    else if (button.matches('[data-hidden]')) { showHidden = !showHidden; draw(); }
    else pressSide(button);
  });
  onData(draw);
  draw();
}
