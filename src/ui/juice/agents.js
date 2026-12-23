/** Juice — Agents: what the three agents read, for every project (Global) or for one project on top of it. Instructions,
 * skills, MCP servers, hooks, their cost in tokens and what to check. A skill opens as a small project: its files take the
 * place of the sidebar. A command, an address or a key of a hook or of an MCP server never comes here: the Hub keeps them. */
import { $, api, began, copy, closeMenu, emit, esc, go, href, isLocal, leaveSettings, onData, openMenu, paint, place, plural, problemOf, projectAt, projects, hub, remember, settle, toast } from './socle.js';
import { agentsAgain } from './barre.js';
import { queue } from './revue.js';

export const AGENTS = { 'claude-code': 'Claude Code', codex: 'Codex', opencode: 'OpenCode' };
const OWN = { 'claude-code': 'CLAUDE.md', codex: 'AGENTS.md', opencode: 'AGENTS.md' };
const STATES = { configured: 'Configured', disabled: 'Disabled', approval: 'Needs approval', unreadable: 'Cannot be read' };
const IMAGE = /\.(?:png|jpe?g|gif|webp|avif|svg)$/i, TEXT = /\.(?:md|markdown)$/i, FEW = 8, SIDE = 12, LINES = 3000, MANY = 30;
const leaf = path => path.slice(path.lastIndexOf('/') + 1), dirOf = path => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
const enc = encodeURIComponent;
let box = null, kind = '', body = null, shown = '', arrived = '', texts = null;
const open = new Set(), every = new Set(), folders = new Set();

// ---------- Where we are ----------
function spot() {
  const at = place(), found = projectAt(at.project), cut = at.skill.indexOf(':');
  // Global has no project of its own: the first one that can be read is only the door to the device files.
  const tree = at.project ? found?.tree : projects().find(p => isLocal(p, p) && !problemOf(p));
  return { id: tree?.id || '', project: at.project, title: found?.project.title || (at.project ? 'Project' : 'Global'), agent: at.agent in AGENTS ? at.agent : remember('agent') || 'claude-code', file: at.file, section: at.section,
    level: cut > 0 ? at.skill.slice(0, cut) : '', skill: cut > 0 ? at.skill.slice(cut + 1) : '', wrong: found ? isLocal(found.project, found.tree) ? problemOf(found.project, found.tree) : 'No copy on this device' : at.project && hub.value ? 'This project is not in the list' : !tree && hub.value ? 'Add a project first: Context Room reads the agent files through it.' : '' };
}
/** Address of this screen; the rest of the page uses it too. */
export const agentsUrl = ({ project = '', agent = '', section = '', skill = '', file = '' } = {}) => href({ project, view: 'agents', agent, section, skill, file });
const to = (next = {}, here = spot()) => agentsUrl({ project: here.project, agent: here.agent, ...next });

// ---------- What the Hub says; an answer older than the one on screen is dropped ----------
const store = new Map();
function entry(key) { if (!store.has(key)) store.set(key, { value: null, error: null, at: 0, asked: false }); return store.get(key); }
async function load(key, read) {
  const own = entry(key), at = began();
  own.asked = true;
  try { const value = await read(); if (at >= own.at) Object.assign(own, { at, value, error: null }); } catch (error) { if (at >= own.at) own.error = error; }
  if (box) emit();
}
const q = here => '?projectId=' + enc(here.id);
const READ = {
  tools: here => [here.id + ' tools', () => api('/api/context-hub/project-tools' + q(here))],
  levels: here => [here.id + ' ' + here.agent, () => api('/api/context-hub/project-agents' + q(here) + '&provider=' + here.agent)],
  // Slow on a large project, and never needed to read the page: asked after the rest.
  health: here => [here.id + ' health', () => api('/api/context-hub/project-inspection' + q(here)).then(value => (value.effectiveContext?.healthIssues || []).filter(issue => isAgentFile(issue.path || '')))],
  files: here => [here.id + ' files', () => api('/api/files', { project: here.id }).then(value => (value.files || []).map(f => f.path))],
};
function get(name, here) {
  const [key, read] = READ[name](here), own = entry(key);
  if (here.id && !own.asked) void load(key, read);
  return own;
}
const isAgentFile = path => /(?:^|\/)(?:CLAUDE|AGENTS|SKILL)(?:\.[\w-]+)*\.md$/i.test(path) || /(?:^|\/)\.(?:claude|codex|agents|opencode)\//.test(path);
/** Something changed on this device: what was read is read again, without a flash. */
export function refresh() {
  const here = spot();
  for (const [key, own] of store) if (!key.startsWith(here.id + ' ') || !own.value) store.delete(key); else own.asked = false;
  shown = shown && '?';
  if (here.id) agentsAgain(here.id);
  emit();
}

// ---------- Small parts ----------
const short = n => n >= 1000 ? (Math.round(n / 100) / 10) + 'k' : String(n), about = n => Number.isInteger(n) ? '≈ ' + short(n) : '';
const link = (cls, url, html, more = '') => '<a class="' + cls + '" href="' + esc(url) + '"' + more + '>' + html + '</a>';
const button = (cls, act, html, more = '') => '<button type="button" class="' + cls + '" data-act="' + esc(act) + '" data-key="' + esc(act) + '"' + more + '>' + html + '</button>';
const name = text => '<span class="row-name">' + esc(text) + '</span>', sub = (text, mono = false) => text ? '<span class="row-sub' + (mono ? ' mono' : '') + '" title="' + esc(text) + '">' + esc(text) + '</span>' : '';
const tokens = n => about(n) ? '<span class="row-tokens">' + about(n) + '</span>' : '';
const still = (left, right = '') => '<div class="item-row is-static"><div class="row-main">' + left + '</div>' + (right ? '<div class="row-right">' + right + '</div>' : '') + '</div>';
const step = (text, note = '') => '<div class="step-label">' + esc(text) + (note ? ' <span class="step-note">' + note + '</span>' : '') + '</div>';
const empty = text => '<div class="empty-line">' + text + '</div>';
const section = (id, title, count, right, html) => '<section class="agents-section" id="sec-' + id + '"><div class="section-head"><div class="section-title-wrap"><h2 class="section-title">' + title + '</h2>' + (count === '' ? '' : '<span class="section-count">' + count + '</span>') + '</div>' + right + '</div>' + html + '</section>';
function fold(id, title, html) {
  const on = open.has(id);
  return '<div>' + button('fold-line' + (on ? ' is-open' : ''), 'fold ' + id, '<span class="fold-left"><span class="fold-chev" aria-hidden="true">▸</span><span>' + esc(title) + '</span></span>', ' aria-expanded="' + on + '"') + (on ? '<div class="fold-content">' + html() + '</div>' : '') + '</div>';
}
const note = (text, right = '') => '<div class="notice-strip"><div class="notice-text">' + esc(text) + '</div>' + right + '</div>';

// ---------- What one agent reads ----------
const itemsOf = (levels, here, own) => (levels || []).filter(l => own ? l.level !== 'global' : l.level === 'global').flatMap(l => l.items.map(item => ({ ...item, level: l.level }))).filter(item => item.providers.includes(here.agent)).map((item, i, all) => all.findIndex(o => o.level === item.level && o.name === item.name) === i ? item : { ...item, twin: folderOf(item) || item.source });
const isPlugin = item => item.name.includes(':'), isBuiltIn = item => /\/\.system\//.test(item.source), locked = item => isPlugin(item) || isBuiltIn(item);
const isOn = (item, agent) => !item.disabledFor.includes(agent);
const folderOf = item => /\/SKILL\.md$/.test(item.source) ? dirOf(item.source) : '';
const inside = (files, item) => item.path && folderOf(item) ? (files || []).filter(path => path.startsWith(dirOf(item.path) + '/')).map(path => path.slice(dirOf(item.path).length + 1)) : [];
/** Two folders of one level can hold the same name: the second one also says its folder. */
const skillKey = item => item.level + ':' + item.name + (item.twin ? '|' + item.twin : '');
function tagOf(item, here) {
  if (isPlugin(item)) return 'From a plugin';
  if (isBuiltIn(item)) return 'Built in';
  return isOn(item, here.agent) && item.duplicates.some(d => d.providers.includes(here.agent) && (here.project || d.level === 'global')) ? 'Duplicate name' : '';
}
const WHY = item => isPlugin(item) ? 'This skill comes from a plugin. Turn off the plugin to turn it off.' : isBuiltIn(item) ? 'This skill comes with ' + AGENTS.codex + '.' : '';
function toggle(item, agent, here) {
  const on = isOn(item, agent);
  return '<button class="toggle-switch" type="button" role="switch" aria-checked="' + on + '" aria-label="' + esc(item.name + ' for ' + AGENTS[agent]) + '" title="' + esc(WHY(item) || 'Read only') + '" disabled></button>';
}
function skillRow(item, here, files) {
  const on = isOn(item, here.agent), tag = tagOf(item, here), n = inside(files, item).length;
  return '<div class="item-row has-switch' + (on ? '' : ' is-off') + '">' + link('row-open', to({ skill: skillKey(item) }, here), '<span class="row-main">' + name(item.name) + sub(item.description) + '</span><span class="row-right">' + (tag ? '<span class="quiet-tag">' + tag + '</span>' : '') + (n > 1 ? '<span class="row-files">' + n + ' files</span>' : '')
    + (on ? tokens(item.startupTokens) : '<span class="row-tokens">Off</span>') + '</span>', ' data-key="' + esc('skill ' + skillKey(item)) + '"') + '<span class="switch-cell">' + toggle(item, here.agent, here) + '</span></div>';
}
const some = (list, id, draw) => (every.has(id) ? list : list.slice(0, FEW)).map(draw).join('') + (list.length > FEW && !every.has(id) ? button('more-row-btn', 'every ' + id, '+ ' + (list.length - FEW) + ' more') : '');

// ---------- The first page ----------
function instructions(levels, here) {
  const files = level => (level?.files || []).filter(f => f.kind === 'instruction'), at = id => levels.levels.find(l => l.level === id), waits = new Set(waitingFor(here).map(r => r.path));
  const row = (f, dim = false) => link('item-row' + (dim ? ' is-dimmed' : ''), dim ? agentsUrl({ agent: here.agent }) : to({ file: f.path || f.locator }, here), '<div class="row-main">' + name(f.name) + sub(f.path || f.locator, true) + '</div><div class="row-right">' + (f.path && waits.has(f.path) ? '<span class="pending-tag">Pending</span>' : '') + tokens(f.startupTokens || f.onDemandTokens) + '</div>', ' data-key="' + esc('file ' + (f.path || f.locator)) + '"');
  const missing = '<div class="item-row is-dimmed is-static"><div class="row-main">' + name('No ' + OWN[here.agent] + ' here') + '</div></div>', global = files(at('global'));
  if (!here.project) return section('instructions', 'Instructions', '', '', '<div class="rows-list">' + (global.map(f => row(f)).join('') || missing) + '</div>');
  return section('instructions', 'Instructions', '', '', '<div class="rows-list">' + (global.length ? step('Global') + global.map(f => row(f, true)).join('') : '') + step(here.title) + (files(at('root')).map(f => row(f)).join('') || missing)
    + levels.levels.filter(l => l.level !== 'global' && l.level !== 'root' && files(l).length).map(l => step(l.level + '/', 'only when the agent works in this folder') + files(l).map(f => row(f)).join('')).join('') + '</div>');
}
function skills(tools, here) {
  const files = here.project ? get('files', here).value : null, global = itemsOf(tools.skills, here, false), row = item => skillRow(item, here, files);
  if (!here.project) return section('skills', 'Skills', global.length, '', '<div class="rows-list">' + (some(global, 'skills', row) || empty('No skill here.')) + '</div>');
  const own = itemsOf(tools.skills, here, true), levels = [...new Set(own.map(i => i.level))];
  return section('skills', 'Skills', own.length, '', '<div class="rows-list">' + (own.length ? levels.map(l => (l === 'root' ? '' : step(l + '/', 'only when the agent works in this folder')) + some(own.filter(i => i.level === l), 'skills ' + l, row)).join('') : empty('No skill here.')) + '</div>'
    + (global.length ? fold('skills', 'Global · ' + global.length, () => some(global, 'global skills', row)) : ''));
}
function servers(tools, here) {
  const row = m => still(name(m.name), '<span class="row-state">' + (m.disabledFor.includes(here.agent) ? STATES.disabled : STATES[m.status] || STATES.configured) + '</span>'), global = itemsOf(tools.mcp, here, false), own = itemsOf(tools.mcp, here, true);
  const list = here.project ? own : global;
  return section('mcp', 'MCP servers', list.length, '', '<div class="rows-list">' + (list.map(row).join('') || empty('No server here.')) + '</div>' + (here.project && global.length ? fold('mcp', 'Global · ' + global.length, () => global.map(row).join('')) : ''));
}
function hooks(levels, here) {
  const list = levels.levels.filter(l => here.project || l.level === 'global').flatMap(l => l.files.filter(f => f.kind === 'hook'));
  return fold('hooks', 'Hooks · ' + list.length, () => list.map(h => still(name(h.event || h.name) + sub(h.locator, true))).join('') + '<p class="fold-note">' + (list.length ? 'Read only. The command of a hook is not shown here: open its file.' : 'No hook here.') + '</p>');
}
function health(tools, here) {
  const own = get('health', here), seen = new Set(), found = [];
  for (const item of [...itemsOf(tools.skills, here, false), ...here.project ? itemsOf(tools.skills, here, true) : []]) {
    const others = item.duplicates.filter(d => d.providers.includes(here.agent) && (here.project || d.level === 'global'));
    if (!others.length || seen.has(item.name)) continue;
    seen.add(item.name);
    found.push([(others.length === 1 ? 'Two' : others.length + 1) + ' skills are named ' + item.name, [item.source, ...others.map(o => o.source)].join(' · ')]);
  }
  for (const m of [...itemsOf(tools.mcp, here, false), ...here.project ? itemsOf(tools.mcp, here, true) : []]) if (m.status === 'unreadable') found.push([m.name + ' cannot be read', m.source]);
  if (here.project) for (const issue of own.value || []) found.push([issue.message || issue.type, issue.path]);
  const more = here.project && !own.value && !own.error;
  return fold('health', 'Health · ' + (more ? 'checking…' : found.length ? found.length + ' to check' : 'nothing to check'), () => found.map(([text, where]) => still(name(text) + sub(where, true))).join('') + (own.error && here.project ? '<p class="fold-note">The documents of this project could not be checked.</p>' : found.length || more ? '' : '<p class="fold-note">Nothing to check.</p>'));
}
/** The instruction files of this project that wait for a human. */
const waitingFor = here => here.project ? queue().rows.filter(r => r.kind === 'file' && r.path && isAgentFile(r.path) && projectAt(r.tree || r.projectId)?.tree.id === here.id) : [];
function overview(here) {
  const tools = get('tools', here), levels = get('levels', here), at = here.project ? here.title + ' · on top of Global' : 'Global · every project on this Mac', off = here.project && levels.value?.instructionsOff;
  const head = link('mobile-back-link', href({ project: here.project }), '← ' + esc(here.project ? here.title : 'Home')) + '<div class="agents-header"><div><h1 class="agents-title">Agents</h1><div class="agents-subtitle">' + esc(at) + '</div></div><div class="agent-segment" role="radiogroup" aria-label="Agent">'
    + Object.entries(AGENTS).map(([id, text]) => button('agent-seg-btn' + (id === here.agent ? ' is-active' : ''), 'agent ' + id, text, ' role="radio" aria-checked="' + (id === here.agent) + '" tabindex="' + (id === here.agent ? 0 : -1) + '"')).join('') + '</div></div>';
  const error = here.wrong || !tools.value && tools.error || !levels.value && levels.error;
  if (error) return head + '<div class="tokens-line"></div>' + note(here.wrong || 'The agent files could not be read. ' + error.message, here.wrong ? '' : button('btn-secondary', 'again', 'Try again'));
  if (!tools.value || !levels.value) return head + '<div class="tokens-line">&nbsp;</div><div class="loading-note" role="status">Reading agent files…</div>' + [1, 3, 2].map(n => '<div class="skeleton-group">' + '<div class="skeleton-row"></div>'.repeat(n) + '</div>').join('');
  const total = levels.value.levels.filter(l => l.level === 'global' || here.project && !off && l.level === 'root').reduce((n, l) => n + l.startupTokens, 0), waits = waitingFor(here);
  return head + '<div class="tokens-line">≈ ' + total.toLocaleString('en-US') + ' tokens at the start of each session' + (off ? ' (Global only)' : '') + '</div>'
    + (off ? note('Agent instructions are off for this project. Its own files are not counted. The global files still are.') : '')
    + (waits.length ? '<div class="review-strip"><div class="review-strip-left"><span class="review-count-circle">' + waits.length + '</span><span class="review-strip-title">' + esc(waits.length === 1 ? leaf(waits[0].path) + ' changed by an agent' : plural(waits.length, 'agent file') + ' changed by an agent') + '</span></div>' + link('btn-yellow', waits[0].url, 'Enter review →') + '</div>' : '')
    + instructions(levels.value, here) + skills(tools.value, here) + servers(tools.value, here) + '<div class="footer-folds">' + hooks(levels.value, here) + health(tools.value, here) + '</div>';
}

// ---------- One file, or one file of a skill ----------
/** What the address names: its words, its path in the project ('' when only the device has it), and the files beside it. */
function subject(here) {
  if (here.skill) {
    const tools = get('tools', here), [wanted, twin = ''] = here.skill.split('|'), item = itemsOf(tools.value?.skills, here, here.level !== 'global').find(i => i.level === here.level && i.name === wanted && (i.twin || '') === twin);
    if (!item) return { wait: !tools.value && !tools.error, error: tools.error };
    const own = item, files = item.path && folderOf(item) ? get('files', here) : null, list = files ? inside(files.value, own) : [], file = here.file || 'SKILL.md', folder = folderOf(item);
    if (folder && !list.includes('SKILL.md')) list.unshift('SKILL.md');
    return { item: own, main: file === 'SKILL.md' || !folder, file, list, title: here.file && file !== 'SKILL.md' ? leaf(file) : item.name, where: folder ? folder + '/' + file : item.source, path: item.path ? folder ? dirOf(item.path) + '/' + file : item.path : '' };
  }
  const levels = get('levels', here), device = here.file.startsWith('~') || here.file.startsWith('/'), known = levels.value?.levels.flatMap(l => l.files.map(f => ({ ...f, level: l.level }))).find(f => f.kind === 'instruction' && (f.path || f.locator) === here.file);
  return { title: leaf(here.file), where: here.file, path: device ? '' : here.file, tokens: known && (known.startupTokens || known.onDemandTokens), level: device ? 'global' : known?.level || 'root', list: [] };
}
const levelName = (level, here) => level === 'global' ? 'Global' : here.title;
function metaOf(doc, here) {
  const at = text => text ? ' · ' + text + ' tokens' : '';
  if (!doc.item) return doc.level === 'global' ? 'Global · ' + AGENTS[here.agent] + ' reads it at the start of every session, in every project' + at(about(doc.tokens))
    : doc.level === 'root' ? here.title + ' · ' + AGENTS[here.agent] + ' reads it on top of Global' + at(about(doc.tokens)) : doc.level + '/ · ' + AGENTS[here.agent] + ' reads it when it works in this folder' + at(about(doc.tokens));
  if (doc.main) return leaf(doc.where) + ' · agents read this file first' + (about(doc.item.startupTokens) ? ' · ' + about(doc.item.startupTokens) + ' tokens at start, ' + about(doc.item.onDemandTokens) + ' when used' : '');
  return IMAGE.test(doc.file) ? doc.file + ' · image' : doc.file + ' · agents ' + (/^scripts\//.test(doc.file) ? 'run' : 'open') + ' it when SKILL.md asks for it';
}
function tree(doc, here, item) {
  const top = { dirs: new Map(), files: [] };
  for (const path of doc.list) {
    const parts = path.split('/'), file = parts.pop();
    let at = top;
    for (const part of parts) { if (!at.dirs.has(part)) at.dirs.set(part, { dirs: new Map(), files: [] }); at = at.dirs.get(part); }
    at.files.push({ path, file });
  }
  const key = skillKey(doc.item) + ' ', pad = deep => ' style="padding-left:' + (10 + deep * 14) + 'px"', first = f => f.path === 'SKILL.md' ? 0 : 1;
  const draw = (node, deep, where) => {
    const files = [...node.files].sort((a, b) => first(a) - first(b)), all = every.has(key + where), in_ = deep ? deep + 0.8 : 0;
    return (all ? files : files.filter((f, i) => i < SIDE || f.path === doc.file)).map(f => item.file({ ...f, on: f.path === doc.file, pad: pad(in_), url: to({ skill: skillKey(doc.item), file: f.path === 'SKILL.md' ? '' : f.path }, here) })).join('')
      + (files.length > SIDE && !all ? item.more('every ' + key + where, files.length - SIDE, pad(in_)) : '')
      + [...node.dirs].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([dir, own]) => { const id = key + where + dir + '/', shut = folders.has(id) !== doc.list.length > MANY; return item.folder({ dir, id, shut, pad: pad(deep), html: draw(own, deep + 1, where + dir + '/') }); }).join('');
  };
  return draw(top, 0, '');
}
const CHEVRON = '<span class="tree-chevron" aria-hidden="true"><svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="3,4.5 6,7.5 9,4.5"/></svg></span>';
const ROWS = {
  file: f => '<a class="tree-doc-btn' + (f.on ? ' is-active" aria-current="page' : '') + '" href="' + esc(f.url) + '" title="' + esc(f.path) + '"' + f.pad + '><span class="tree-doc-title">' + esc(f.file) + '</span>' + (f.path === 'SKILL.md' ? '<span class="tree-side">Read first</span>' : '') + '</a>',
  more: (act, n, pad) => '<button type="button" class="tree-more-btn" data-act="' + esc(act) + '" data-key="' + esc(act) + '"' + pad + '>+ ' + n + ' more</button>',
  folder: d => '<div class="tree-folder' + (d.shut ? ' is-closed' : '') + '"><button type="button" class="tree-folder-btn" data-act="folder ' + esc(d.id) + '" data-key="folder ' + esc(d.id) + '" aria-expanded="' + !d.shut + '"' + d.pad + '>' + CHEVRON + '<span class="tree-folder-name">' + esc(d.dir) + '</span></button><div class="tree-children">' + d.html + '</div></div>',
};
/** The sidebar while a skill is open: its files, and the way back to the list. */
export function side() {
  const here = spot();
  if (!here.skill) return null;
  const doc = subject(here), back = link('back-link', to({ section: 'skills' }, here), '← Skills' + (here.project ? ' of ' + esc(here.title) : ''));
  if (!doc.item) return { head: '<div class="skill-head">' + back + '</div>', html: '' };
  return { head: '<div class="skill-head">' + back + '<div class="sidebar-project-head"><span class="sidebar-project-name">' + esc(doc.item.name) + '</span><span class="sidebar-project-meta">' + (doc.item.path ? plural(Math.max(1, doc.list.length), 'file') + ' · ' : '') + esc(levelName(doc.item.level, here)) + '</span></div></div>', html: '<div class="skill-tree">' + tree(doc, here, ROWS) + '</div>' };
}
/** Folders and « + N more » of that sidebar. */
export function press(target) { if (target.dataset.act) act(target.dataset.act, target); }

const readers = (doc, here) => '<div class="on-block"><span class="on-label">' + (here.project ? 'On in ' + esc(here.title) : 'On in every project') + '</span><span class="on-list">' + Object.keys(AGENTS).map(agent => {
  const reads = doc.item.providers.includes(agent);
  return '<span class="on-item' + (reads && isOn(doc.item, agent) ? '' : ' is-off') + '"' + (reads ? '' : ' title="' + AGENTS[agent] + ' does not read this folder."') + '>' + AGENTS[agent] + (reads ? toggle(doc.item, agent, here) : '<span class="on-none">Not read</span>') + '</span>';
}).join('') + '</span></div>';
function docHead(doc, here) {
  const crumb = (text, url) => link('breadcrumb-link', url, esc(text)), files = doc.list.length;
  return '<div class="doc-top-bar"><nav class="breadcrumb" aria-label="Breadcrumb">' + [crumb('Agents', to({}, here)), crumb(doc.item || doc.level !== 'global' ? here.title : 'Global', to(doc.item ? { section: 'skills' } : {}, here)), doc.item && !doc.main ? crumb(doc.item.name, to({ skill: skillKey(doc.item) }, here)) : ''].filter(Boolean).join('<span class="breadcrumb-sep" aria-hidden="true">›</span>') + '</nav>'
    + '<div class="doc-more"><button type="button" class="quiet-icon-btn" data-act="more" data-key="more" aria-label="More options" aria-haspopup="menu" aria-expanded="false">⋯</button><div class="menu-popover align-right" id="agentsMenu" role="menu">' + menuOf(doc, here) + '</div></div></div>'
    + '<h1 class="doc-h1">' + esc(doc.title) + '</h1><div class="doc-meta-line">' + esc(metaOf(doc, here)) + '</div>'
    + (doc.item && files > 1 ? '<div class="skill-files-phone">' + fold('phone files', 'Files · ' + files, () => tree(doc, here, ROWS)) + '</div>' : '')
    + (doc.item && doc.main ? (locked(doc.item) ? note((isPlugin(doc.item) ? 'This skill comes from a plugin.' : 'This skill comes with Codex.') + ' It is read only here.') : '') + readers(doc, here) + (doc.item.description ? '<div class="when-block"><div class="when-label">When agents use it</div><div class="when-text">' + esc(doc.item.description) + '</div></div>' : '') : '');
}
const menuOf = doc => '<button type="button" class="menu-item" role="menuitem" data-act="copy path">Copy path</button>';

/** The text of the file on screen: { key, value | error }. */
let text = null;
async function readText(doc, here, key) {
  const mine = text = { key: key, value: text?.key === key ? text.value : null, error: null, busy: true }, at = began();
  mine.at = at;
  try { mine.value = await api('/api/file?path=' + enc(doc.path), { project: here.id }); } catch (error) { mine.error = error; }
  mine.busy = false;
  if (box && text === mine) emit();
}
const withoutHead = value => value.replace(/^---\r?\n[\s\S]*?\r?\n---(?:[ \t]*\r?\n)*/, '');
const code = value => { const lines = value.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n'); return '<div class="code-view" tabindex="0" role="region" aria-label="Text of the file">' + lines.slice(0, LINES).map((line, i) => '<div class="code-line"><span class="code-num" aria-hidden="true">' + (i + 1) + '</span><span>' + (esc(line) || ' ') + '</span></div>').join('') + '</div>' + (lines.length > LINES ? '<p class="fold-note">The first ' + LINES.toLocaleString('en-US') + ' lines are shown.</p>' : ''); };
/** A script and a page are shown as text: nothing of a skill runs here. */
function drawText(doc, here) {
  const { value, error } = text, set = html => { if (body.dataset.kind !== 'plain' || body.dataset.html !== html) { body.dataset.kind = 'plain'; body.className = 'doc-plain'; body.innerHTML = html; body.dataset.html = html; } };
  if (!value) return set(error ? note(error.status === 403 || error.status === 404 ? 'This file cannot be opened here. ' + error.message : 'The file could not be read. ' + error.message, button('btn-secondary', 'read again', 'Try again')) : '<div class="loading-note" role="status">Reading…</div><div class="skeleton-row"></div><div class="skeleton-row"></div>');
  if (value.exists === false) return set(note('This file is no longer on the disk.'));
  if (value.dataUrl || IMAGE.test(doc.path)) return set(value.dataUrl ? '<div class="image-view"><img alt="' + esc(leaf(doc.path)) + '" src="' + esc(value.dataUrl) + '"></div>' : note('This image cannot be shown here.'));
  if (!TEXT.test(doc.path)) return set(code(value.content || ''));
  if (!texts) { void import('./lecture.js').then(module => { texts = module; emit(); }, () => toast('Not loaded. Check the connection and try again.')); return; }
  const sign = text.key + '\n' + value.contentHash;
  if (body.dataset.sign === sign && body.dataset.kind === 'prose') return;
  Object.assign(body.dataset, { kind: 'prose', sign, html: '' });
  body.className = 'prose';
  const folder = doc.item && folderOf(doc.item) ? dirOf(doc.item.path) + '/' : '';
  texts.textInto(body, { project: here.id, file: doc.path, title: doc.title, more: doc.list.map(path => folder + path) }, withoutHead(value.content || ''));
  // A link to another file of the skill stays in the skill.
  if (folder) for (const a of body.querySelectorAll('a[data-doc-link-resolved]')) if (a.dataset.docLinkResolved.startsWith(folder)) a.href = to({ skill: skillKey(doc.item), file: a.dataset.docLinkResolved.slice(folder.length) }, here);
}
function drawDoc(here) {
  const doc = subject(here), key = [here.id, here.level, here.skill, doc.where].join('\n'), head = $('[data-part="head"]', box);
  document.title = (doc.title || here.skill || 'Agents') + ' — ' + here.title + ' — Context Room';
  if (here.wrong || doc.wait || doc.error || here.skill && !doc.item) {
    paint(head, link('mobile-back-link is-shown', to({ section: 'skills' }, here), '← Agents') + (doc.wait && !here.wrong ? '<div class="loading-note" role="status">Reading agent files…</div>' : note(here.wrong || (doc.error ? 'The agent files could not be read. ' + doc.error.message : here.skill + ' is not here any more.'))));
    body.innerHTML = ''; body.dataset.kind = ''; settle(!doc.wait);
    return;
  }
  // A small skill shows its files at once; a large one, only the folders that lead to the open file.
  if (doc.item && arrived !== key) for (let at = dirOf(doc.file); at; at = dirOf(at)) folders[doc.list.length > MANY ? 'add' : 'delete'](skillKey(doc.item) + ' ' + at + '/');
  arrived = key;
  paint(head, docHead(doc, here));
  if (!doc.path) {
    text = null; shown = key;
    if (body.dataset.kind !== 'far') { body.dataset.kind = 'far'; body.className = 'doc-plain'; body.innerHTML = note('Context Room does not open the text of a global file here yet. Copy its path to open it in your editor.', button('btn-secondary', 'copy path', 'Copy path')); }
    settle(true);
    return;
  }
  if (shown !== key) { shown = key; void readText(doc, here, key); }
  drawText(doc, here);
  settle(Boolean(text?.value || text?.error));
}

// ---------- The screen ----------
export function mount(target) {
  box = document.createElement('div');
  target.append(box);
  kind = shown = arrived = '';
  text = null;
  box.addEventListener('click', event => { const one = event.target.closest('[data-act]'); if (one) act(one.dataset.act, one); });
  box.addEventListener('keydown', event => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key], group = event.target.closest('[role="radiogroup"]');
    if (!by || !group || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    const all = [...group.children];
    const next = all[(all.indexOf(event.target) + by + all.length) % all.length];
    next.focus();
    next.click();
  });
  document.addEventListener('visibilitychange', again);
}
export function unmount() { document.removeEventListener('visibilitychange', again); box = body = null; text = null; }
/** The files of the agents have no live event of their own: they are read again when one comes back to the window. */
function again() { if (!document.hidden) refresh(); }
export function update() {
  if (!box || place().view !== 'agents') return;
  const here = spot(), next = here.file || here.skill ? 'doc' : 'list';
  if (kind !== next) {
    kind = next; shown = '';
    box.className = next === 'doc' ? 'doc-container agents-doc' : 'agents-page';
    box.innerHTML = next === 'doc' ? '<div data-part="head"></div><div data-part="body"></div>' : '<div data-part="page"></div>';
    body = $('[data-part="body"]', box);
  }
  if (next === 'doc') { drawDoc(here); return; }
  document.title = 'Agents — ' + here.title + ' — Context Room';
  paint($('[data-part="page"]', box), overview(here));
  const ready = Boolean(here.wrong || get('tools', here).value && get('levels', here).value || get('tools', here).error), key = here.project + '\n' + here.section, fresh = !history.state?.scroll;
  settle(ready);
  if (!ready || arrived === key) return;
  arrived = key;
  if (fresh && here.section) $('#sec-' + here.section, box)?.scrollIntoView({ block: 'start' });
}
/** Escape: from a file to the list, from the list to where one came from. */
export function escape() {
  const { up } = history.state || {}, here = spot();
  if (!here.file && !here.skill) leaveSettings();
  else if (up) history.go(-up);
  else go(to(here.skill ? { section: 'skills' } : {}, here), { replace: true });
}
function act(name, target) {
  const here = spot(), rest = name.slice(name.indexOf(' ') + 1), first = name.split(' ')[0], flip = (set, id) => { if (!set.delete(id)) set.add(id); emit(); };
  if (first === 'agent') { remember('agent', rest); go(agentsUrl({ project: here.project, agent: rest, section: here.section }), { replace: true }); }
  else if (first === 'fold') flip(open, rest);
  else if (first === 'folder') flip(folders, rest);
  else if (first === 'every') flip(every, rest);
  else if (name === 'more') openMenu(target, $('#agentsMenu', box));
  else if (name === 'copy path') { closeMenu({ focus: true }); const { where } = subject(here); void copy(where, 'Copied ' + where); }
  else if (name === 'again' || name === 'read again') { for (const own of store.values()) own.asked = false; shown = ''; emit(); }
}
