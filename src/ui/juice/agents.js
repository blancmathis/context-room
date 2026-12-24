/** Juice — Agents: what the three agents read, for every project (Global) or for one project on top of it. Instructions,
 * skills, MCP servers, hooks, their cost in tokens and what to check. A skill opens as a small project: its files take the
 * place of the sidebar. The lists never show a command, an address or a key of a hook or of an MCP server: the text of a hook
 * is shown only when its file is opened. One folder of a project has its own page: what an agent has when it works there. */
import { $, act as windowOf, api, began, closeMenu, copy, emit, esc, go, href, hub, isLocal, leaveSettings, notLoaded, openMenu, paint, partLost, place, plural, problemOf, projectAt, projects, refreshHub, remember, settle, sheet, toast } from './socle.js';
import { agentsAgain } from './barre.js';
import { queue } from './revue.js';

export const AGENTS = { 'claude-code': 'Claude Code', codex: 'Codex', opencode: 'OpenCode' };
const OWN = { 'claude-code': 'CLAUDE.md', codex: 'AGENTS.md', opencode: 'AGENTS.md' };
const STATES = { configured: 'Configured', disabled: 'Disabled', approval: 'Needs approval', unreadable: 'Cannot be read' };
const IMAGE = /\.(?:png|jpe?g|gif|webp|avif|svg)$/i, TEXT = /\.(?:md|markdown)$/i, FEW = 8, SIDE = 12, LINES = 3000, MANY = 30;
const leaf = path => path.slice(path.lastIndexOf('/') + 1), dirOf = path => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
const enc = encodeURIComponent;
const PENCIL = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
let box = null, kind = '', body = null, shown = '', arrived = '', texts = null;
/** The editor of the documents, the file it holds, and the file to write in as soon as it is read. */
let pen = null, penKey = '', opening = false, wanted = '';
const open = new Set(), every = new Set(), folders = new Set();

// ---------- Where we are ----------
function spot() {
  const at = place(), found = projectAt(at.project), cut = at.skill.indexOf(':'), lost = Boolean(!hub.value && hub.error);
  // Global has no project of its own: the first one that can be read is only the door to the device files.
  const tree = at.project ? found?.tree : projects().find(p => isLocal(p, p) && !problemOf(p));
  return { id: tree?.id || '', project: at.project, title: found?.project.title || (at.project ? 'Project' : 'Global'), agent: at.agent in AGENTS ? at.agent : remember('agent') || 'claude-code', file: at.file, section: at.section,
    level: cut > 0 ? at.skill.slice(0, cut) : '', skill: cut > 0 ? at.skill.slice(cut + 1) : '', wrong: found ? isLocal(found.project, found.tree) ? problemOf(found.project, found.tree) : 'No copy on this device' : at.project && hub.value ? 'This project is not in the list' : !tree && hub.value ? 'Add a project first: Context Room reads the agent files through it.' : lost ? 'Context Room could not be read. ' + hub.error.message : '', lost };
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
  own.running = (own.running || 0) + 1;
  try { const value = await read(); if (at >= own.at) Object.assign(own, { at, value, error: null }); } catch (error) { if (at >= own.at) own.error = error; }
  own.running--;
  if (own.late) { own.late = false; own.asked = false; }
  if (box) emit();
}
const q = here => '?projectId=' + enc(here.id);
const READ = {
  tools: here => [here.id + ' tools', () => api('/api/context-hub/project-tools' + q(here))],
  switches: here => [here.id + ' switches', () => api('/api/startup-skills/switch', { project: here.id })],
  levels: here => [here.id + ' ' + here.agent, () => api('/api/context-hub/project-agents' + q(here) + '&provider=' + here.agent)],
  // Slow on a large project, and never needed to read the page: asked after the rest.
  health: here => [here.id + ' health', () => api('/api/context-hub/project-inspection' + q(here)).then(value => (value.effectiveContext?.healthIssues || []).filter(issue => isAgentFile(issue.path || '')))],
  // The hook files of the project that the Hub opens; their commands are left out.
  hooks: here => [here.id + ' hooks', () => api('/api/startup-hooks', { project: here.id }).then(value => (value.files || []).map(({ startupContext: h }) => ({ locator: h.displayPath, name: h.fileName, event: h.event || h.sourceLabel || '' })))],
  folder: (here, where) => [here.id + ' folder ' + here.agent + ' ' + where, () => api('/api/context/effective?projectId=' + enc(here.id) + '&locationId=' + enc(here.id) + '&folder=' + enc(where) + '&provider=' + here.agent + '&allowStale=1')],
  files: here => [here.id + ' files', () => api('/api/files', { project: here.id }).then(value => (value.files || []).map(f => f.path))],
  // The files of a global skill: no project lists them.
  beside: (here, where) => [here.id + ' beside ' + where, () => readHome({ type: 'agent-file', path: where }, here).then(value => value.files || [])],
};
function get(name, here, where) {
  const [key, read] = READ[name](here, where), own = entry(key);
  if (here.id && !own.asked) void load(key, read);
  return own;
}
const isAgentFile = path => /(?:^|\/)(?:CLAUDE|AGENTS|SKILL)(?:\.[\w-]+)*\.md$/i.test(path) || /(?:^|\/)\.(?:claude|codex|agents|opencode)\//.test(path);
/** Something changed on this device: what was read is read again, without a flash. A first answer still on its way is kept and shown, then asked again: a busy project changes faster than it answers. */
export function refresh() {
  const here = spot();
  if (writing()) void pen.check();
  for (const [key, own] of store) if (!key.startsWith(here.id + ' ') || !own.value && !own.running) store.delete(key); else if (own.value) own.asked = false; else own.late = true;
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
/** The switches of an agent, for every project or for this one; and the switch of one skill. */
const switches = (agent, here) => get('switches', here).value?.agents?.[agent]?.[here.project ? 'project' : 'global'];
const switchOf = (item, agent, here) => switches(agent, here)?.skills.find(own => own.source === item.source);
const stateOf = (item, agent, here) => switchOf(item, agent, here)?.state || (item.disabledFor.includes(agent) ? 'off' : 'on');
const isOn = (item, agent, here) => stateOf(item, agent, here) !== 'off';
const folderOf = item => /\/SKILL\.md$/.test(item.source) ? dirOf(item.source) : '';
const inside = (files, item) => item.path && folderOf(item) ? (files || []).filter(path => path.startsWith(dirOf(item.path) + '/')).map(path => path.slice(dirOf(item.path).length + 1)) : [];
/** Two folders of one level can hold the same name: the second one also says its folder. */
const skillKey = item => item.level + ':' + item.name + (item.twin ? '|' + item.twin : '');
function tagOf(item, here) {
  if (isPlugin(item)) return 'From a plugin';
  if (isBuiltIn(item)) return 'Built in';
  const own = item.level === 'global' && switchOf(item, here.agent, here);
  if (own?.own && here.project) return own.state === 'off' ? 'Off here only' : 'On here only';
  return isOn(item, here.agent, here) && item.duplicates.some(d => d.providers.includes(here.agent) && (here.project || d.level === 'global')) ? 'Duplicate name' : '';
}
const WHY = item => isPlugin(item) ? 'This skill comes from a plugin. Turn off the plugin to turn it off.' : isBuiltIn(item) ? 'This skill comes with ' + AGENTS.codex + '.' : '';
/** Why a switch is closed; '' when it is open. */
function closed(item, agent, here) {
  const level = switches(agent, here), own = switchOf(item, agent, here);
  return WHY(item) || (!level ? 'The switches could not be read.' : level.closed || own?.closed || (level.problem ? level.problem + ' Its switches wait until it is repaired.' : !own ? 'Context Room does not switch a skill of a subfolder.' : ''));
}
const scopeOf = here => here.project ? 'in ' + here.title + ' only' : 'in every project';
function toggle(item, agent, here) {
  const why = closed(item, agent, here);
  return button('toggle-switch', 'switch ' + agent + ' ' + skillKey(item), '', ' role="switch" aria-checked="' + isOn(item, agent, here) + '" aria-label="' + esc(item.name + ' for ' + AGENTS[agent] + ', ' + scopeOf(here)) + '"' + (why ? ' title="' + esc(why) + '" disabled' : ''));
}
/** What the last gesture on a switch could not do; it stays until the next one. */
let refused = '', refusedAt = '', switching = false;
async function turn(item, agent, state, target) {
  const here = spot(), level = switches(agent, here), own = switchOf(item, agent, here);
  if (switching || !own || closed(item, agent, here)) return;
  switching = true;
  refused = '';
  target.setAttribute('aria-busy', 'true');
  let said = item.name + ' is ' + state + ' for ' + AGENTS[agent] + ', ' + scopeOf(here) + '. From the next session.';
  try {
    const { failed } = await api('/api/startup-skills/switch', { method: 'POST', project: here.id, body: { agent, scope: here.project ? 'project' : 'global', folder: own.folder, skill: own.name, state, expected: level.files } });
    if (failed.length) said = refused = item.name + ' is ' + state + ', but not in ' + failed.map(one => one.folder + ' (' + one.error + ')').join(', ') + '.';
  } catch (error) { said = refused = error.name === 'TypeError' ? 'Context Room does not answer. Look at the switch again before you go on.' : item.name + ' was not changed. ' + error.message; }
  switching = false;
  target.removeAttribute('aria-busy');
  refusedAt = location.href;
  toast(said);
  if (!box) return;
  // Its state is read from the disk, then what depends on it.
  await load(...READ.switches(here));
  for (const [key, one] of store) if (key.startsWith(here.id + ' ') && !/ (?:switches|health|files)$/.test(key)) one.asked = false;
  agentsAgain(here.id);
  if (box) emit();
}
function pressSwitch(rest, target) {
  const cut = rest.indexOf(' '), agent = rest.slice(0, cut), key = rest.slice(cut + 1), here = spot(), all = get('tools', here).value?.skills;
  const item = here.skill ? subject(here).item : [...itemsOf(all, here, false), ...itemsOf(all, here, true)].find(one => skillKey(one) === key);
  if (item) void turn(item, agent, target.dataset.state || (target.getAttribute('aria-checked') === 'true' ? 'off' : 'on'), target);
}
/** The Claude Code folders do not agree: both sides are named, and a person chooses. */
const differs = (item, agent, here) => !closed(item, agent, here) && switchOf(item, agent, here)?.states;
function choose(item, agent, here) {
  const states = differs(item, agent, here), all = switches(agent, here)?.folders;
  if (!states) return '';
  const where = state => all.filter((folder, i) => states[i] === state).join(', '), one = state => button('btn-secondary', 'switch ' + agent + ' ' + skillKey(item) + ' ' + state, 'Turn ' + state + (here.project ? ' in ' + esc(here.title) : ' in all ' + all.length), ' data-state="' + state + '"');
  return note('The ' + AGENTS[agent] + ' folders differ. On in ' + where('on') + '. Off in ' + where('off') + '.', '<span class="notice-actions">' + one('on') + one('off') + '</span>');
}
function skillRow(item, here, files) {
  const state = stateOf(item, here.agent, here), on = state !== 'off', tag = tagOf(item, here), n = inside(files, item).length;
  return '<div class="item-row has-switch' + (on ? '' : ' is-off') + '">' + link('row-open', to({ skill: skillKey(item) }, here), '<span class="row-main">' + name(item.name) + sub(item.description) + '</span><span class="row-right">' + (tag ? '<span class="quiet-tag">' + tag + '</span>' : '') + (n > 1 ? '<span class="row-files">' + n + ' files</span>' : '')
    + (state === 'on' ? tokens(item.startupTokens) : '<span class="row-tokens">' + (on ? esc(state) : 'Off') + '</span>') + '</span>', ' data-key="' + esc('skill ' + skillKey(item)) + '"') + '<span class="switch-cell">' + (differs(item, here.agent, here) ? link('switch-choose', to({ skill: skillKey(item) }, here), 'Choose', ' title="The Claude Code folders differ" aria-label="' + esc('Choose for ' + item.name + ': the folders differ') + '"') : toggle(item, here.agent, here)) + '</span></div>';
}
const some = (list, id, draw) => (every.has(id) ? list : list.slice(0, FEW)).map(draw).join('') + (list.length > FEW && !every.has(id) ? button('more-row-btn', 'every ' + id, '+ ' + (list.length - FEW) + ' more') : '');

// ---------- The first page ----------
function instructions(levels, here) {
  const files = level => (level?.files || []).filter(f => f.kind === 'instruction'), at = id => levels.levels.find(l => l.level === id), waits = new Set(waitingFor(here).map(r => r.path));
  const row = (f, dim = false) => link('item-row' + (dim ? ' is-dimmed' : ''), dim ? agentsUrl({ agent: here.agent }) : to({ file: f.path || f.locator }, here), '<div class="row-main">' + name(f.name) + sub(f.path || f.locator, true) + '</div><div class="row-right">' + (f.path && waits.has(f.path) ? '<span class="pending-tag">Pending</span>' : '') + tokens(f.startupTokens || f.onDemandTokens) + '</div>', ' data-key="' + esc('file ' + (f.path || f.locator)) + '"');
  const missing = '<div class="item-row is-dimmed is-static"><div class="row-main">' + name('No ' + OWN[here.agent] + ' here') + '</div>' + (here.project ? button('btn-secondary', 'create file', 'Create ' + OWN[here.agent]) : '') + '</div>', global = files(at('global'));
  if (!here.project) return section('instructions', 'Instructions', '', '', '<div class="rows-list">' + (global.map(f => row(f)).join('') || missing) + '</div>');
  return section('instructions', 'Instructions', '', '', '<div class="rows-list">' + (global.length ? step('Global') + global.map(f => row(f, true)).join('') : '') + step(here.title) + (files(at('root')).map(f => row(f)).join('') || missing)
    + levels.levels.filter(l => l.level !== 'global' && l.level !== 'root' && files(l).length).map(l => step(l.level + '/', 'only when the agent works in this folder') + files(l).map(f => row(f)).join('')).join('') + '</div>');
}
function skills(tools, here) {
  const add = button('btn-secondary', 'new skill', '+ New skill'), level = switches(here.agent, here), shared = !here.project && level?.folders.length > 1;
  // What a person must know before a switch: one line, only when there is something to say.
  const told = (refused || level?.problem || !level ? note(refused || level?.problem || 'The switches could not be read. ' + (get('switches', here).error?.message || '')) : '')
    + (level?.closed || shared ? '<p class="fold-note skills-note">' + esc(level.closed || level.folders.length + ' ' + AGENTS[here.agent] + ' folders share these skills: ' + level.folders.join(', ') + '. A switch changes them all.') + '</p>' : '');
  const files = here.project ? get('files', here).value : null, global = itemsOf(tools.skills, here, false), row = item => skillRow(item, here, files);
  if (!here.project) return section('skills', 'Skills', global.length, add, told + '<div class="rows-list">' + (some(global, 'skills', row) || empty('No skill here.')) + '</div>');
  const changed = global.filter(item => switchOf(item, here.agent, here)?.own).length, own = itemsOf(tools.skills, here, true), levels = [...new Set(own.map(i => i.level))];
  return section('skills', 'Skills', own.length, add, told + '<div class="rows-list">' + (own.length ? levels.map(l => (l === 'root' ? '' : step(l + '/', 'only when the agent works in this folder')) + some(own.filter(i => i.level === l), 'skills ' + l, row)).join('') : empty('No skill here.')) + '</div>'
    + (global.length ? fold('skills', 'Global · ' + global.length + (changed ? ' · ' + changed + ' changed here' : ''), () => some(global, 'global skills', row)) : ''));
}
function servers(tools, here) {
  const row = m => still(name(m.name), '<span class="row-state">' + (m.disabledFor.includes(here.agent) ? STATES.disabled : STATES[m.status] || STATES.configured) + '</span>'), global = itemsOf(tools.mcp, here, false), own = itemsOf(tools.mcp, here, true);
  const list = here.project ? own : global;
  return section('mcp', 'MCP servers', list.length, '', '<div class="rows-list">' + (list.map(row).join('') || empty('No server here.')) + '</div>' + (here.project && global.length ? fold('mcp', 'Global · ' + global.length, () => global.map(row).join('')) : ''));
}
const hookRow = (h, here, opens) => opens ? link('item-row', to({ section: 'hook', file: h.locator }, here), '<div class="row-main">' + name(h.event || h.name) + sub(h.locator, true) + '</div>', ' data-key="' + esc('hook ' + h.locator + ' ' + h.event) + '"') : still(name(h.event || h.name) + sub(h.locator, true));
function hooks(levels, here) {
  const list = levels.levels.filter(l => here.project || l.level === 'global').flatMap(l => l.files.filter(f => f.kind === 'hook')), files = here.project && get('hooks', here).value || [], can = new Set(files.map(f => f.locator));
  // Git and the hook managers run for every agent: no agent lists them.
  const all = [...list, ...files.filter(f => !list.some(h => h.locator === f.locator))];
  return fold('hooks', 'Hooks · ' + all.length, () => all.map(h => hookRow(h, here, can.has(h.locator))).join('') + '<p class="fold-note">' + (!all.length ? 'No hook here.' : 'Read only. The command of a hook is not shown here' + (can.size ? ': open its file.' : '.') + (can.size && all.some(h => !can.has(h.locator)) ? ' A hook without a link is in a file that Context Room does not open.' : '')) + '</p>');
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
const segment = here => '<div class="agent-segment" role="radiogroup" aria-label="Agent">' + Object.entries(AGENTS).map(([id, text]) => button('agent-seg-btn' + (id === here.agent ? ' is-active' : ''), 'agent ' + id, text, ' role="radio" aria-checked="' + (id === here.agent) + '" tabindex="' + (id === here.agent ? 0 : -1) + '"')).join('') + '</div>';
const reading = '<div class="tokens-line">&nbsp;</div><div class="loading-note" role="status">Reading agent files…</div>' + [1, 3, 2].map(n => '<div class="skeleton-group">' + '<div class="skeleton-row"></div>'.repeat(n) + '</div>').join('');
const PARTS = [['instructions', 'Agent instructions', 'No instruction applies to this folder.'], ['skills', 'Skills', 'No skill applies here.'], ['mcpServers', 'MCP servers', 'No server here.'], ['hooks', 'Hooks and automation', 'No hook here.'], ['providerConfigs', 'Provider configuration', ''], ['documents', 'Accepted documents', '']];
const UNKNOWN = { 'hook-output': 'hook output', 'mcp-tools': 'MCP tools', memory: 'memory' };
/** What one agent has when it works in one folder of the project; the address names it: `section=folder&file=<folder>`. */
function environment(here) {
  const own = get('folder', here, here.file), at = here.file === '.' ? here.title : here.file, value = own.value;
  const head = link('mobile-back-link is-shown', to({}, here), '← Agents') + '<div class="agents-header"><div><h1 class="agents-title">' + esc(at) + '</h1><div class="agents-subtitle">' + esc((here.file === '.' ? '' : here.title + ' · ') + 'what an agent has when it works in this folder') + '</div></div>' + segment(here) + '</div>';
  if (here.wrong || !here.project || !value && own.error) return head + '<div class="tokens-line"></div>' + note(here.wrong || (!here.project ? 'Open a project first.' : 'The environment of this folder could not be read. ' + own.error.message), (here.wrong || !here.project) && !here.lost ? '' : button('btn-secondary', 'again', 'Try again'));
  if (!value) return head + reading;
  const { cost } = value, skillsHere = get('tools', here).value?.skills || [], opens = new Set((get('hooks', here).value || []).map(h => h.locator)), unknown = [...new Set((cost?.unknown || []).map(u => UNKNOWN[u.kind] || u.kind))];
  const row = kind => ({ resource, application }) => {
    const { metadata = {}, locator } = resource, spent = cost?.entries?.[resource.id], inProject = metadata.relativePath && !/^(?:~|\/|\.\.)/.test(metadata.relativePath) ? metadata.relativePath : '';
    if (kind === 'mcpServers') return still(name(metadata.name || locator));
    if (kind === 'hooks') return hookRow({ locator, name: metadata.name, event: metadata.event || '' }, here, opens.has(locator));
    const skill = kind === 'skills' && skillsHere.find(s => s.source === locator || s.path && locator.endsWith('/' + s.path)), inner = '<div class="row-main">' + name(metadata.name || leaf(locator)) + sub(kind === 'inactive' ? application?.reason || locator : inProject || locator, kind !== 'inactive') + '</div>' + (kind === 'inactive' ? '' : '<div class="row-right">' + tokens(spent?.startupTokens || spent?.onDemandTokens) + '</div>');
    const url = skill ? to({ skill: skillKey(skill) }, here) : kind === 'instructions' ? to({ file: inProject || locator }, here) : kind === 'documents' && inProject ? href({ project: here.project, view: 'file', file: inProject }) : '';
    return url ? link('item-row', url, inner, ' data-key="' + esc(kind + ' ' + locator) + '"') : '<div class="item-row is-static">' + inner + '</div>';
  };
  return head + '<div class="tokens-line">' + (cost ? '≈ ' + cost.startup.tokens.toLocaleString('en-US') + ' tokens at the start of each session' + (cost.onDemand.resources ? ' · ≈ ' + short(cost.onDemand.tokens) + ' more if everything is read' : '') + (unknown.length ? ' · not measured: ' + esc(unknown.join(', ')) : '') : '') + '</div>'
    + (value.freshness?.state && value.freshness.state !== 'fresh' ? note('This is the last known state. It could not be checked again now.', button('btn-secondary', 'again', 'Try again')) : '')
    + PARTS.map(([kind, title, none]) => {
      const all = value[kind] || [], theirs = all.filter(e => e.resource.origin?.class === 'provider'), mine = all.filter(e => !theirs.includes(e));
      return !all.length && !none ? '' : section(kind, title, mine.length, '', '<div class="rows-list">' + (some(mine, 'folder ' + kind, row(kind)) || empty(theirs.length ? 'Nothing of yours here.' : none)) + '</div>' + (theirs.length ? fold('provided ' + kind, 'Provided by the agent · ' + theirs.length, () => theirs.map(row(kind)).join('')) : ''));
    }).join('') + '<div class="footer-folds">' + (value.inactive?.length ? fold('inactive', 'Inactive · ' + value.inactive.length, () => value.inactive.map(row('inactive')).join('')) : '')
    + (value.healthIssues?.length ? fold('folder health', 'Health · ' + value.healthIssues.length + ' to check', () => value.healthIssues.map(i => still(name(i.message || i.type) + sub(i.path || '', true))).join('')) : '') + '</div>';
}
function overview(here) {
  const tools = get('tools', here), levels = get('levels', here), states = get('switches', here), at = here.project ? here.title + ' · on top of Global' : 'Global · every project on this Mac', off = here.project && levels.value?.instructionsOff;
  const head = link('mobile-back-link', href({ project: here.project }), '← ' + esc(here.project ? here.title : 'Home')) + '<div class="agents-header"><div><h1 class="agents-title">Agents</h1><div class="agents-subtitle">' + esc(at) + '</div></div>' + segment(here) + '</div>';
  const error = here.wrong || !tools.value && tools.error || !levels.value && levels.error;
  if (error) return head + '<div class="tokens-line"></div>' + note(here.wrong || 'The agent files could not be read. ' + error.message, here.wrong && !here.lost ? '' : button('btn-secondary', 'again', 'Try again'));
  if (!tools.value || !levels.value || !states.value && !states.error) return head + reading;
  const total = levels.value.levels.filter(l => l.level === 'global' || here.project && !off && l.level === 'root').reduce((n, l) => n + l.startupTokens, 0), waits = waitingFor(here);
  return head + '<div class="tokens-line">≈ ' + total.toLocaleString('en-US') + ' tokens at the start of each session' + (off ? ' (Global only)' : '') + '</div>'
    + (off ? note('Agent instructions are off for this project. Its own files are not counted. The global files still are.', button('btn-secondary', 'instructions on', 'Turn on')) : '')
    + (waits.length ? '<div class="review-strip"><div class="review-strip-left"><span class="review-count-circle">' + waits.length + '</span><span class="review-strip-title">' + esc(waits.length === 1 ? leaf(waits[0].path) + ' changed by an agent' : plural(waits.length, 'agent file') + ' changed by an agent') + '</span></div>' + link('btn-yellow', waits[0].url, 'Enter review →') + '</div>' : '')
    + instructions(levels.value, here) + skills(tools.value, here) + servers(tools.value, here) + '<div class="footer-folds">' + hooks(levels.value, here) + health(tools.value, here) + '</div>';
}

// ---------- One file, or one file of a skill ----------
/** What the address names: its words, its path in the project ('' when only the device has it), and the files beside it. */
function subject(here) {
  if (here.skill) {
    const tools = get('tools', here), [wanted, twin = ''] = here.skill.split('|'), item = itemsOf(tools.value?.skills, here, here.level !== 'global').find(i => i.level === here.level && i.name === wanted && (i.twin || '') === twin);
    if (!item) return { wait: !tools.value && !tools.error, error: tools.error };
    const own = item, folder = folderOf(item), files = folder ? item.path ? get('files', here) : get('beside', here, item.source) : null, list = item.path ? inside(files?.value, own) : [...files?.value || []], file = here.file || 'SKILL.md';
    if (folder && !list.includes('SKILL.md')) list.unshift('SKILL.md');
    return { item: own, counted: Boolean(item.path || files?.value), main: file === 'SKILL.md' || !folder, file, list, title: here.file && file !== 'SKILL.md' ? leaf(file) : item.name, where: folder ? folder + '/' + file : item.source, path: item.path ? folder ? dirOf(item.path) + '/' + file : item.path : '' };
  }
  // Its text is read only when it is opened.
  if (here.section === 'hook') return { hook: true, title: leaf(here.file), where: here.file, path: '', level: 'root', list: [] };
  const levels = get('levels', here), device = here.file.startsWith('~') || here.file.startsWith('/'), known = levels.value?.levels.flatMap(l => l.files.map(f => ({ ...f, level: l.level }))).find(f => f.kind === 'instruction' && (f.path || f.locator) === here.file);
  return { title: leaf(here.file), where: here.file, path: device ? '' : here.file, tokens: known && (known.startupTokens || known.onDemandTokens), level: device ? 'global' : known?.level || 'root', list: [] };
}
const levelName = (level, here) => level === 'global' ? 'Global' : here.title;
function metaOf(doc, here) {
  const at = text => text ? ' · ' + text + ' tokens' : '';
  if (doc.hook) return here.title + ' · hook · read only here';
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
  return { head: '<div class="skill-head">' + back + '<div class="sidebar-project-head"><span class="sidebar-project-name">' + esc(doc.item.name) + '</span><span class="sidebar-project-meta">' + (doc.counted ? plural(Math.max(1, doc.list.length), 'file') + ' · ' : '') + esc(levelName(doc.item.level, here)) + '</span></div></div>', html: '<div class="skill-tree">' + tree(doc, here, ROWS) + '</div>' };
}
/** Folders and « + N more » of that sidebar. */
export function press(target) { if (target.dataset.act) act(target.dataset.act, target); }

const readers = (doc, here) => '<div class="on-block"><span class="on-label">' + (here.project ? 'On in ' + esc(here.title) : 'On in every project') + '</span><span class="on-list">' + Object.keys(AGENTS).map(agent => {
  const reads = doc.item.providers.includes(agent);
  return '<span class="on-item' + (reads && isOn(doc.item, agent, here) ? '' : ' is-off') + '"' + (reads ? '' : ' title="' + AGENTS[agent] + ' does not read this folder."') + '>' + AGENTS[agent] + (reads ? differs(doc.item, agent, here) ? '<span class="on-none">Differs</span>' : toggle(doc.item, agent, here) : '<span class="on-none">Not read</span>') + '</span>';
}).join('') + '</span></div>' + (refused ? note(refused) : '') + Object.keys(AGENTS).filter(agent => doc.item.providers.includes(agent)).map(agent => choose(doc.item, agent, here)).join('') + whys(doc.item, here).map(text => '<p class="fold-note on-why">' + esc(text) + '</p>').join('');
/** Under the switches: what a closed one waits for, and what this project changes. */
const whys = (item, here) => locked(item) ? [] : [...new Set(Object.keys(AGENTS).filter(agent => item.providers.includes(agent)).map(agent => {
  const own = switchOf(item, agent, here);
  return closed(item, agent, here) || (own?.own && item.level === 'global' && here.project ? AGENTS[agent] + ': ' + own.state + ' here only. The other projects do not change.' : '');
}).filter(Boolean))];
function docHead(doc, here) {
  const crumb = (text, url) => link('breadcrumb-link', url, esc(text)), files = doc.list.length;
  return '<div class="doc-top-bar"><nav class="breadcrumb" aria-label="Breadcrumb">' + [crumb('Agents', to({}, here)), crumb(doc.item || doc.level !== 'global' ? here.title : 'Global', to(doc.item ? { section: 'skills' } : {}, here)), doc.item && !doc.main ? crumb(doc.item.name, to({ skill: skillKey(doc.item) }, here)) : ''].filter(Boolean).join('<span class="breadcrumb-sep" aria-hidden="true">›</span>') + '</nav>'
    + '<div class="doc-more"><button type="button" class="quiet-icon-btn" data-act="more" data-key="more" aria-label="More options" aria-haspopup="menu" aria-expanded="false">⋯</button><div class="menu-popover align-right" id="agentsMenu" role="menu">' + menuOf(doc, here) + '</div></div></div>'
    + '<h1 class="doc-h1">' + esc(doc.title) + '</h1><div class="doc-meta-line">' + esc(metaOf(doc, here)) + '</div>'
    + (doc.item && files > 1 ? '<div class="skill-files-phone">' + fold('phone files', 'Files · ' + files, () => tree(doc, here, ROWS)) + '</div>' : '')
    + (doc.item && doc.main ? (locked(doc.item) ? note((isPlugin(doc.item) ? 'This skill comes from a plugin.' : 'This skill comes with Codex.') + ' It is read only here.') : '') + readers(doc, here) + (doc.item.description ? '<div class="when-block"><div class="when-label">When agents use it</div><div class="when-text">' + esc(doc.item.description) + '</div></div>' : '') : '');
}
const menuOf = (doc, here) => {
  const item = (act, label) => '<button type="button" class="menu-item" role="menuitem" data-act="' + act + '">' + label + '</button>';
  if (!doc.item && doc.level === 'global' && text?.value?.home?.type === 'startup-context' && TEXT.test(doc.where)) return item('copy path', 'Copy path') + '<div class="menu-divider"></div>' + item('delete file', 'Delete…');
  return item('copy path', 'Copy path') + (doc.path && text?.value?.readOnly === false ? item('changes', 'Changes since last commit') : '') + (!doc.main || locked(doc.item) ? '' : doc.item.path ? text?.value?.home ? '<div class="menu-divider"></div>' + item('delete skill', 'Delete this skill…') : ''
    : '<div class="menu-divider"></div><button type="button" class="menu-item" role="menuitem" aria-disabled="true"><span>Delete this skill…<span class="menu-item-note">Context Room does not delete a global skill yet</span></span></button>');
};

/** The number of a hook can move: it is asked each time, and the answer must name the same file. */
async function readHook(doc, here) {
  const left = () => Object.assign(new Error('This hook is not in the list any more.'), { status: 404 }), found = (await api('/api/startup-hooks', { project: here.id })).files.find(f => f.startupContext.displayPath === doc.where);
  if (!found) throw left();
  const value = await api('/api/startup-hooks/file?order=' + found.startupContext.order, { project: here.id });
  if (value.startupContext.displayPath !== doc.where) throw left();
  return { content: value.content, contentHash: value.contentHash, write: false };
}
/** The text of the file on screen: { key, value | error }. */
let text = null;
async function readText(doc, here, key) {
  const mine = text = { key: key, value: text?.key === key ? text.value : null, error: null, busy: true }, at = began();
  mine.at = at;
  try {
    if (doc.hook) mine.value = await readHook(doc, here); else {
    // The door to write in is looked for beside the text; without one, a file of the project is read only here.
    const far = !doc.path && IMAGE.test(doc.where), [value, own] = await Promise.all([doc.path ? api('/api/file?path=' + enc(doc.path), { project: here.id }) : null, far ? null : doorOf(doc, here).catch(error => { if (!doc.path) throw error; return null; })]);
    mine.value = { ...value || (far ? { far } : await readHome(own, here)), home: own };
    mine.value.agent = mine.value.readOnly === false && doc.path ? null : own;
    mine.value.write = mine.value.exists !== false && TEXT.test(doc.where) && !(doc.item && locked(doc.item)) && !(own?.type === 'agent-file' && mine.value.readOnly) && Boolean(own || doc.path && mine.value.readOnly === false); }
  } catch (error) { mine.error = error; }
  mine.busy = false;
  if (!box || text !== mine) return;
  emit();
  if (mine.value?.write) void recover(mine, doc, here);
}
// ---------- Writing: the editor of the documents, through the door the Hub keeps for agent files ----------
const gone = () => Object.assign(new Error('This file is not in the list of agent files any more.'), { status: 404 });
/** The door of a file, among the agent files of this project that the Hub lets a human write; null: none. Its number can move, so it is asked each time. */
async function homeOf(doc, here) {
  if (doc.item) {
    if (locked(doc.item)) return null;
    const own = folderOf(doc.item), at = dirOf(own || doc.where), skill = own ? leaf(own) : leaf(doc.where).replace(/\.md$/, '');
    const { root, folders } = await api('/api/startup-skills', { project: here.id });
    // A skill of the project has a path in it; a global one, its place under the home folder.
    const found = folders.find(f => (doc.item.path ? f.absolutePath === root + '/' + at : f.displayPath === at) && !f.readOnly && f.skills.includes(skill));
    return found ? { type: 'startup-skill', folder: found.order, skill, at: found.displayPath + '/' + (own ? skill : leaf(doc.where)) } : null;
  }
  const found = (await api('/api/startup-context', { project: here.id })).files.find(f => f.startupContext.displayPath === doc.where || doc.path && f.startupContext.explorerPath === doc.path);
  return found ? { type: 'startup-context', order: found.startupContext.order } : null;
}
/** The door to one file: the one above, where a watched file keeps its review; else, for a file outside the project, its place on this Mac. */
const doorOf = async (doc, here) => (doc.item && !doc.main ? null : await homeOf(doc, here)) || (doc.path ? null : { type: 'agent-file', path: doc.where });
const readHome = (home, here) => api(home.type === 'agent-file' ? '/api/agent-files/file?path=' + enc(home.path) : home.type === 'startup-skill' ? '/api/startup-skills/file?folder=' + home.folder + '&skill=' + enc(home.skill) : '/api/startup-context/file?order=' + home.order, { project: here.id });
const writing = () => Boolean(pen?.isOpen());
const writer = async () => { [pen] = await Promise.all([import('./edition.js'), sheet('edition')]); return pen; };
async function edit(draft = null) {
  const page = text, here = spot(), doc = subject(here);
  if (opening || writing() || !page?.value?.write) return;
  opening = true;
  try { texts ||= await import('./texte.js'); await writer(); } catch { notLoaded(); return; } finally { opening = false; }
  // The text can have been read again meanwhile: the same file, its last version.
  if (!box || text?.key !== page.key || !text.value?.write) return;
  const { value } = text, find = async () => { const home = await doorOf(doc, here); if (!home) throw gone(); return home; };
  penKey = page.key;
  wanted = '';
  body.hidden = true;
  await pen.open({ project: here.id, file: doc.path || doc.where, name: leaf(doc.where), box: $('[data-part="edit"]', box), scroller: $('.main-scroll'), render: texts.editorLine, redraw: update, done: written,
    agent: value.agent && { find, read: async () => readHome(await find(), here) } }, draft || { text: value.content || '', hash: value.contentHash });
}
function written({ wrote }) {
  if (body) body.hidden = false;
  if (wrote && text?.value) Object.assign(text.value, { content: wrote.content, contentHash: wrote.contentHash });
  if (!box) return;
  // The description and the tokens come from the text.
  refresh();
  $('[data-key="edit"]', box)?.focus({ preventScroll: true });
}
/** A text of this file that no save confirmed comes back; a new file opens ready to write. */
async function recover(mine, doc, here) {
  const file = doc.path || doc.where, start = 'context-room:juice-draft:' + here.id + '\n' + file + '\n', fresh = wanted === doc.where;
  if (!texts) { try { texts = await import('./texte.js'); } catch { partLost(); return; } emit(); }
  let draft = null;
  try { if (!writing() && Object.keys(localStorage).some(key => key.startsWith(start))) draft = await (await writer()).draftOf(here.id, file, mine.value.content || ''); } catch { /* private window */ }
  if (text !== mine || !draft && !fresh) return;
  await edit(draft);
  if (draft && writing()) toast('Your unsaved text is back.');
}
/** Where a new skill of this level goes, for the agent on screen: a folder that is already there. */
const NEW = { 'claude-code': ['.claude/skills'], codex: ['.agents/skills', '.codex/skills'], opencode: ['.opencode/skills', '.agents/skills', '.claude/skills'] };
const placeOf = (list, here) => NEW[here.agent].map(want => list.folders.find(f => !f.readOnly && f.folderName === want && f.absolutePath === list.root + '/' + want)).find(Boolean) || null;
async function newSkill() {
  const here = spot(), clean = value => value.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  // Global stays closed: its folders are the agent's own.
  let level = here.project ? 'root' : 'global';
  const folders = { global: null, root: null };
  if (here.project) try { folders.root = placeOf(await api('/api/startup-skills', { project: here.id }), here); } catch (error) { toast('The skill folders could not be read. ' + error.message); return; }
  const choice = (id, label) => '<button type="button" class="choice" role="radio" data-level="' + id + '"' + (folders[id] ? '' : ' disabled') + '>' + esc(label) + '</button>';
  const win = await windowOf('open', { label: 'New skill', focus: folders[level] ? '#newSkillName' : '[data-close]', html: '<div class="modal-header"><h2 class="modal-title">New skill</h2><button type="button" class="kbd" data-close aria-label="Close">Esc</button></div><form class="modal-body new-skill"><label class="field-label is-first" for="newSkillName">Name</label>'
    + '<input class="field mono" id="newSkillName" type="text" placeholder="e.g. release-check" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="newSkillFolder"><p class="field-note" id="newSkillFolder"></p><div class="field-label">Level</div><div class="choice-row" role="radiogroup" aria-label="Level">' + choice('global', 'Global') + (here.project ? choice('root', here.title) : '') + '</div>'
    + '<p class="ask-error" role="alert"></p><div class="ask-actions"><button type="button" class="text-btn" data-close>Cancel</button><button type="submit" class="yellow-btn">Create skill</button></div></form>' });
  if (!win) return;
  const input = $('#newSkillName', win.box), said = $('.ask-error', win.box), ok = $('[type="submit"]', win.box);
  const draw = () => {
    const own = folders[level];
    for (const one of win.box.querySelectorAll('[data-level]')) { const on = one.dataset.level === level; one.classList.toggle('is-on', on); one.setAttribute('aria-checked', String(on)); }
    $('#newSkillFolder', win.box).textContent = own ? own.folderName + '/' + (clean(input.value) || 'name') + '/SKILL.md'
      : level === 'root' ? here.title + ' has no ' + NEW[here.agent].join(' or ') + ' folder that Context Room can write in.' : 'Context Room does not create a global skill yet. Open a project, or ask your agent.';
    ok.disabled = !own || win.busy;
    said.textContent = '';
  };
  draw();
  input.addEventListener('input', draw);
  win.box.addEventListener('click', event => { const one = event.target.closest('[data-level]'); if (one) { level = one.dataset.level; draw(); } });
  $('form', win.box).addEventListener('submit', async event => {
    event.preventDefault();
    const skill = clean(input.value), folder = folders[level];
    if (win.busy || !folder) return;
    const stop = message => { said.textContent = message; input.focus(); };
    if (!skill) { stop('Enter a skill name using lowercase letters, numbers, or hyphens'); return; }
    if (folder.skills.includes(skill)) { stop(skill + ' already exists here'); return; }
    win.busy = true;
    draw();
    try {
      // The numbers of the folders may have moved while this window was open.
      const now = (await api('/api/startup-skills', { project: here.id })).folders.find(f => f.displayPath === folder.displayPath && !f.readOnly);
      if (!now) throw gone();
      if (now.skills.includes(skill)) throw new Error(skill + ' already exists here');
      await api('/api/startup-skills/create', { method: 'POST', body: { folder: now.order, skill }, project: here.id });
    } catch (error) { win.busy = false; draw(); stop(error.name === 'TypeError' ? 'Context Room does not answer. Nothing was created here.' : error.message); return; }
    win.busy = false;
    void windowOf('close');
    if (!box) return;
    const source = folder.folderName + '/' + skill + '/SKILL.md';
    await Promise.all(['tools', 'files'].map(n => load(...READ[n](here))));
    const item = itemsOf(entry(READ.tools(here)[0]).value?.skills, here, true).find(i => i.source === source);
    if (!item) { toast('Created ' + skill + '.'); refresh(); return; }
    wanted = source;
    go(to({ skill: skillKey(item) }, here));
  });
}
async function removeSkill() {
  const here = spot(), doc = subject(here), { item } = doc, folder = text.value.home.at, count = Math.max(1, inside((await api('/api/files', { project: here.id }).catch(() => null))?.files?.map(f => f.path) || [], item).length);
  void windowOf('ask', { title: 'Delete ' + item.name + '?', html: '<p class="file-path">' + esc(folder).replaceAll('/', '/<wbr>') + '</p>', ok: 'Delete skill', busy: 'Deleting…',
    text: 'Agents stop using it in ' + here.title + '. A copy of its ' + plural(count, 'file') + ' is kept in the backups. To keep it but not use it, turn it off.',
    async run() {
      const home = await homeOf(doc, here);
      if (!home) throw gone();
      if (writing()) await pen.finish();
      await api('/api/startup-skills/delete', { method: 'POST', body: { folder: home.folder, skill: home.skill }, project: here.id });
      return () => { toast('Deleted ' + item.name); if (box) { go(to({ section: 'skills' }, here), { replace: true }); refresh(); } };
    } });
}
/** The instructions of every project: same window and same backup as the classic page. */
function removeFile() {
  const here = spot(), doc = subject(here);
  void windowOf('ask', { title: 'Delete ' + doc.title + '?', html: '<p class="file-path">' + esc(doc.where).replaceAll('/', '/<wbr>') + '</p>', ok: 'Delete file', busy: 'Deleting…',
    text: AGENTS[here.agent] + ' stops reading it in every project. Context Room will back it up first.' + (writing() ? ' Your unsaved text goes too.' : ''),
    async run() {
      const home = await homeOf(doc, here);
      if (!home) throw gone();
      // The save goes first: the backup keeps the last text, and nothing is written after the file is gone.
      if (writing()) await pen.finish();
      const { backupPath } = await api('/api/startup-context/delete', { method: 'POST', body: { order: home.order }, project: here.id });
      return () => { toast('Deleted ' + doc.title + (backupPath ? '. A backup is kept.' : '')); if (box) { go(to({}, here), { replace: true }); refresh(); } };
    } });
}
async function createFile() {
  const here = spot(), path = OWN[here.agent];
  try { await api('/api/markdown/create', { method: 'POST', body: { path, title: path, ifMissing: true }, project: here.id }); }
  catch (error) { toast(error.name === 'TypeError' ? 'Context Room does not answer. Nothing was created.' : path + ' was not created. ' + error.message); return; }
  if (!box) return;
  refresh();
  wanted = path;
  go(to({ file: path }, here));
}
async function instructionsOn() {
  const here = spot(), url = '/api/context-hub/project-settings';
  try {
    const { revision, settings } = await api(url + q(here));
    await api(url, { method: 'POST', body: { projectId: here.id, expectedRevision: revision, settings: { startupContext: { ...settings.startupContext, enabled: true } } } });
    toast('Agent instructions are on for ' + here.title + '.');
  } catch (error) { toast('Not changed. ' + error.message); }
  refresh();
}

// ---------- Changes since the last commit ----------
let panel = null;
async function showChanges() {
  const here = spot(), doc = subject(here), mine = panel = { key: text?.key, diff: null, error: null };
  emit();
  $('[data-act="panel close"]', box)?.focus({ preventScroll: true });
  try { mine.diff = await api('/api/file/diff?path=' + enc(doc.path), { project: here.id }); } catch (error) { mine.error = error; }
  if (box && panel === mine) emit();
}
function closePanel() { panel = null; emit(); $('[data-key="more"]', box)?.focus({ preventScroll: true }); }
function panelHtml() {
  const { diff, error } = panel, all = (diff?.patch || '').split('\n'), from = all.findIndex(line => line.startsWith('@@')), lines = from < 0 ? [] : all.slice(from).filter(line => /^[+-]/.test(line));
  return '<div class="side-panel-head"><h2>Changes' + (diff && diff.available !== false ? ' <span class="change-count">+' + (diff.additions || 0) + ' −' + (diff.deletions || 0) + '</span>' : '') + '</h2>' + button('quiet-icon-btn', 'panel close', '×', ' aria-label="Close"') + '</div>'
    + (error || diff?.available === false ? '<p class="fold-note">' + esc(diff?.reason || 'There is no commit to compare this file with.') + '</p>' : !diff ? '<p class="fold-note" role="status">Reading…</p>' : lines.slice(0, LINES).map(line => '<div class="diff-line ' + (line[0] === '+' ? 'is-add">+ ' : 'is-del">− ') + esc(line.slice(1)) + '</div>').join('') || '<p class="fold-note">Nothing changed since the last commit.</p>');
}
const withoutHead = value => value.replace(/^---\r?\n[\s\S]*?\r?\n---(?:[ \t]*\r?\n)*/, '');
const code = value => { const lines = value.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n'); return '<div class="code-view" tabindex="0" role="region" aria-label="Text of the file">' + lines.slice(0, LINES).map((line, i) => '<div class="code-line"><span class="code-num" aria-hidden="true">' + (i + 1) + '</span><span>' + (esc(line) || ' ') + '</span></div>').join('') + '</div>' + (lines.length > LINES ? '<p class="fold-note">The first ' + LINES.toLocaleString('en-US') + ' lines are shown.</p>' : ''); };
/** A script and a page are shown as text: nothing of a skill runs here. */
function drawText(doc, here) {
  const { value, error } = text, set = html => { if (body.dataset.kind !== 'plain' || body.dataset.html !== html) { body.dataset.kind = 'plain'; body.className = 'doc-plain'; body.innerHTML = html; body.dataset.html = html; } };
  if (!value) return set(error ? note(error.status === 403 || error.status === 404 ? 'This file cannot be opened here. ' + error.message : 'The file could not be read. ' + error.message, button('btn-secondary', 'read again', 'Try again')) : '<div class="loading-note" role="status">Reading…</div><div class="skeleton-row"></div><div class="skeleton-row"></div>');
  if (value.far) return set(note('Context Room does not show an image of a global skill yet. Copy its path to open it.', button('btn-secondary', 'copy path', 'Copy path')));
  if (value.exists === false) return set(note('This file is no longer on the disk.'));
  const at = doc.path || doc.where;
  if (value.dataUrl || IMAGE.test(at)) return set(value.dataUrl ? '<div class="image-view"><img alt="' + esc(leaf(at)) + '" src="' + esc(value.dataUrl) + '"></div>' : note('This image cannot be shown here.'));
  if (!TEXT.test(at)) return set(code(value.content || ''));
  if (!texts) { void import('./texte.js').then(module => { texts = module; emit(); }, notLoaded); return; }
  const sign = text.key + '\n' + value.contentHash;
  if (body.dataset.sign === sign && body.dataset.kind === 'prose') return;
  Object.assign(body.dataset, { kind: 'prose', sign, html: '' });
  body.className = 'prose';
  const folder = doc.item && folderOf(doc.item) ? (doc.item.path ? dirOf(doc.item.path) : folderOf(doc.item)) + '/' : '';
  texts.textInto(body, { project: here.id, file: at, title: doc.title, more: doc.list.map(path => folder + path), alone: !doc.path }, withoutHead(value.content || ''));
  // A link to another file of the skill stays in the skill. A global file has no other link: its words stay.
  for (const a of body.querySelectorAll('a[data-doc-link-resolved]')) if (folder && a.dataset.docLinkResolved.startsWith(folder)) a.href = to({ skill: skillKey(doc.item), file: a.dataset.docLinkResolved.slice(folder.length) }, here); else if (!doc.path) a.replaceWith(...a.childNodes);
}
function stopWriting() { if (writing()) pen.leave(); if (body) body.hidden = false; }
function drawDoc(here) {
  // The list of projects comes first: until then, no file is asked.
  const doc = here.id || here.wrong ? subject(here) : { wait: true }, key = [here.id, here.level, here.skill, doc.where].join('\n'), head = $('[data-part="head"]', box);
  document.title = (doc.title || here.skill || 'Agents') + ' — ' + here.title + ' — Context Room';
  if (writing() && penKey !== key) stopWriting();
  if (!writing() && (here.wrong || doc.wait || doc.error || here.skill && !doc.item)) {
    paint(head, link('mobile-back-link is-shown', to({ section: 'skills' }, here), '← Agents') + (doc.wait && !here.wrong ? '<div class="loading-note" role="status">Reading agent files…</div>' : note(here.wrong || (doc.error ? 'The agent files could not be read. ' + doc.error.message : here.skill + ' is not here any more.'), here.lost ? button('btn-secondary', 'again', 'Try again') : '')));
    body.innerHTML = ''; body.dataset.kind = ''; settle(!doc.wait);
    return;
  }
  // A small skill shows its files at once; a large one, only the folders that lead to the open file.
  if (doc.item && arrived !== key) for (let at = dirOf(doc.file); at; at = dirOf(at)) folders[doc.list.length > MANY ? 'add' : 'delete'](skillKey(doc.item) + ' ' + at + '/');
  arrived = key;
  paint(head, docHead(doc, here));
  const part = name => $('[data-part="' + name + '"]', box), pens = writing();
  if (panel && panel.key !== key) panel = null;
  part('panel').classList.toggle('is-open', Boolean(panel));
  if (panel) paint(part('panel'), panelHtml());
  paint(part('bar'), pens ? '<div class="editor-bar"><span class="editor-warning">' + (doc.level === 'global' || doc.item?.level === 'global' ? 'This changes every project.' : '') + '</span><span class="editor-controls">' + pen.controls() + '</span></div>' : '');
  paint(part('dock'), pens ? button('edit-doc-btn', 'edit-done', PENCIL + '<span>Done editing</span>', ' data-focus="edit"') : text?.key === key && text.value?.write ? button('edit-doc-btn', 'edit', PENCIL + '<span>Edit document</span>') : '');
  if (pens) { pen.status(); settle(true); return; }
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
export function unmount() { stopWriting(); panel = null; wanted = ''; document.removeEventListener('visibilitychange', again); box = body = null; text = null; }
/** The files of the agents have no live event of their own: they are read again when one comes back to the window. */
function again() { if (!document.hidden) refresh(); }
export function update() {
  if (!box || place().view !== 'agents') return;
  const here = spot(), next = here.section === 'folder' && here.file ? 'folder' : here.file || here.skill ? 'doc' : 'list';
  if (refusedAt !== location.href) refused = '';
  if (kind !== next) {
    stopWriting();
    kind = next; shown = '';
    box.className = next === 'doc' ? 'doc-container agents-doc' : 'agents-page';
    box.innerHTML = next === 'doc' ? '<div data-part="head"></div><div data-part="bar"></div><div data-part="edit"></div><div data-part="body"></div><div class="doc-edit-dock" data-part="dock"></div><aside class="agents-panel" data-part="panel" aria-label="Changes since last commit"></aside>' : '<div data-part="page"></div>';
    body = $('[data-part="body"]', box);
  }
  if (next === 'doc') { drawDoc(here); return; }
  if (next === 'folder') {
    const own = get('folder', here, here.file);
    document.title = (here.file === '.' ? here.title : here.file) + ' — Agents — Context Room';
    paint($('[data-part="page"]', box), environment(here));
    settle(Boolean(here.wrong || own.value || own.error));
    return;
  }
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
  if (panel) { closePanel(); return; }
  if (writing()) { void pen.finish(); return; }
  if (!here.file && !here.skill) leaveSettings();
  else if (up) history.go(-up);
  else if (here.section === 'folder') leaveSettings();
  else go(to(here.skill ? { section: 'skills' } : {}, here), { replace: true });
}
function act(name, target) {
  const here = spot(), rest = name.slice(name.indexOf(' ') + 1), first = name.split(' ')[0], flip = (set, id) => { if (!set.delete(id)) set.add(id); emit(); };
  if (first !== 'switch') refused = '';
  if (first.startsWith('edit-')) pen?.run(first);
  else if (first === 'agent') { remember('agent', rest); go(agentsUrl({ project: here.project, agent: rest, section: here.section, file: here.section === 'folder' ? here.file : '' }), { replace: true }); }
  else if (first === 'fold') flip(open, rest);
  else if (first === 'folder') flip(folders, rest);
  else if (first === 'every') flip(every, rest);
  else if (first === 'switch') pressSwitch(rest, target);
  else if (name === 'more') openMenu(target, $('#agentsMenu', box));
  else if (name === 'copy path') { closeMenu({ focus: true }); const { where } = subject(here); void copy(where, 'Copied ' + where); }
  else if (name === 'edit') void edit();
  else if (name === 'new skill') void newSkill();
  else if (name === 'create file') void createFile();
  else if (name === 'instructions on') void instructionsOn();
  else if (name === 'changes') { closeMenu({ focus: true }); void showChanges(); }
  else if (name === 'panel close') closePanel();
  else if (name === 'delete file') { closeMenu({ focus: true }); removeFile(); }
  else if (name === 'delete skill') { closeMenu({ focus: true }); void removeSkill(); }
  else if (name === 'again' || name === 'read again') { if (here.lost) void refreshHub(); for (const own of store.values()) own.asked = false; shown = ''; emit(); }
}
