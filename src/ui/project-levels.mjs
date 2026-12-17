// « What agents load »: the body of the panel. Three figures (at startup, on demand, total), an offer to turn the
// agent instructions on when they are off (T-c1, P1-10), then one box per level (global, project root, a subfolder)
// with its agent files and their tokens. Loaded on demand by the project page when the panel opens (lot T,
// 2026-11-30); the page gives its own row markup (`fileRow`).

/* global state, escapeHtml, formatTokenEstimate, api, setStatus, AGENT_PROVIDER_LABELS, globalProjectSelectedWorktree, globalProjectExplorerCacheKey,
   loadGlobalProjectInspection */

const style = document.createElement('style');
style.textContent = `
.pp-levels{padding:12px var(--inspector-gutter) 0;min-width:0}
.pp-levels li>*{min-width:0;overflow-wrap:anywhere}
.pp-off{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:10px 12px;border:1px solid var(--line);border-left:3px solid var(--accent);border-radius:8px}
.pp-off span{flex:1 1 180px;color:var(--muted)}
.pp-off strong{display:block;color:var(--text)}
.pp-off button{min-height:44px}
.pp-figures{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:0}
.pp-figures div{display:grid;gap:2px;padding:8px 10px;border:1px solid var(--line);border-radius:8px}
.pp-figures dt{color:var(--muted);font-size:12px}
.pp-figures dd{margin:0;font-size:18px;font-weight:600}
.pp-figures small{display:block;color:var(--muted);font-size:12px;font-weight:400}
`;
document.head.append(style);

const LEVEL_NAMES = { global: 'Global', root: 'Project root' };
// Hooks show their events; « Create … here » makes the instruction file a level lacks.
const fileDetail = (file) => file.kind === 'hook' ? 'Hook · ' + (file.event ? file.event + ' · ' : '') + (file.path || file.locator) + (file.unproven ? ' · may not run' : '') : (file.kind === 'skill' ? 'Skill · ' : file.kind === 'document' ? 'Doc · ' : '') + (file.path || file.locator);
const fileCost = (file) => file.kind === 'hook' ? (file.addsOutput ? 'can add its output' : '') : file.kind === 'document' ? formatTokenEstimate(file.onDemandTokens) + ' on request' : formatTokenEstimate(file.startupTokens) + (file.imports?.length ? ' incl. ' + file.imports.length + (file.imports.length === 1 ? ' @import' : ' @imports') : '');
// A subfolder is not loaded at start: Claude Code reads it on demand, Codex only when it starts there (audit lot 1, item 9).
const subfolderTokens = (named, provider) => named ? ' tokens at start'
  : provider === 'codex' ? ' tokens, only when Codex starts in this folder' : ' tokens, on demand when the agent works in this folder';
const oneLevel = (level, provider, fileRow) => {
  const named = Object.hasOwn(LEVEL_NAMES, level.level);
  const name = provider === 'claude-code' ? 'CLAUDE.md' : 'AGENTS.md';
  const target = (named ? '' : level.level.replace(/^\.\//, '') + '/') + name;
  return '<details class="pp-level" data-pp-level="' + escapeHtml(level.level) + '"' + (level.level === 'global' ? '' : ' open') + '><summary><strong>' + escapeHtml(named ? LEVEL_NAMES[level.level] : level.level + '/') + '</strong><span>'
    + level.files.length + (level.files.length === 1 ? ' file' : ' files') + ' · ' + formatTokenEstimate(level.startupTokens) + subfolderTokens(named, provider) + (level.onDemandTokens ? ' · ' + formatTokenEstimate(level.onDemandTokens) + ' on demand' : '') + (level.documentTokens ? ' · ' + formatTokenEstimate(level.documentTokens) + ' in PLAN/CONTEXT, read on request' : '') + '</span></summary><ul class="pp-list">'
    + (level.files.length ? level.files.map((file) => fileRow(file, fileDetail(file), fileCost(file))).join('') : '<li class="pp-empty">No agent file here.</li>')
    + (level.level === 'global' || level.files.some((file) => file.path === target || file.kind === 'instruction' && (file.name === name || name === 'AGENTS.md' && file.name === 'AGENTS.override.md')) ? '' : '<li><button type="button" class="pp-link" data-pp-create="' + escapeHtml(target) + '">Create ' + name + ' here</button></li>') + '</ul></details>';
};

/** The panel body for one project and one agent: the offer, the three figures, the levels. */
export const levelMarkup = (data, provider, fileRow) => {
  const sum = (key, levels = data.levels) => levels.reduce((total, level) => total + Number(level[key] || 0), 0);
  const startLevels = data.levels.filter((level) => Object.hasOwn(LEVEL_NAMES, level.level));
  const startup = sum('startupTokens', startLevels);
  // Subfolder files count on demand, not at startup.
  const onDemand = sum('onDemandTokens') + sum('documentTokens') + sum('startupTokens') - startup;
  const figure = (key, label, value) => '<div data-pp-figure="' + key + '"><dt>' + label + '</dt><dd>' + formatTokenEstimate(value) + '<small>tokens</small></dd></div>';
  return (data.instructionsOff ? '<div class="pp-off" role="note" data-startup-context-off><span><strong>Agent instructions are off for this project.</strong>Its own AGENTS.md and CLAUDE.md are not counted; the global files still are.</span><button class="primary" type="button" data-pp-instructions-on>Turn on</button></div>' : '')
    + '<dl class="pp-figures" aria-label="Tokens ' + escapeHtml(AGENT_PROVIDER_LABELS[provider] || provider) + ' loads">' + figure('startup', 'At startup', startup) + figure('demand', 'On demand', onDemand) + figure('total', 'Total', startup + onDemand) + '</dl>'
    + '<h3>Per level · ' + escapeHtml(AGENT_PROVIDER_LABELS[provider] || provider) + '</h3>'
    + data.levels.map((level) => oneLevel(level, provider, fileRow)).join('');
};

// « Turn on »: the owner's press, saved by the route Settings uses. Only this field changes; the page then reads
// the levels again (« pp-reload »). The figures and the levels come first: the checks stay under « Details ».
const turnInstructionsOn = async (project) => {
  const id = globalProjectSelectedWorktree(project).id;
  const url = '/api/context-hub/project-settings';
  const current = await api(url + '?projectId=' + encodeURIComponent(id));
  const saved = await api(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectId: id, expectedRevision: current.revision, settings: { startupContext: { ...current.settings.startupContext, enabled: true } } }) });
  // Settings and the checks under « Details » read the project again.
  state.globalProjectSettings.set(globalProjectExplorerCacheKey(project), saved);
  setStatus('Agent instructions are on');
  loadGlobalProjectInspection(project, { force: true }).catch((error) => setStatus(error.message));
};
document.getElementById('projectAgentLevels')?.addEventListener('click', (event) => {
  const on = event.target.closest('[data-pp-instructions-on]');
  const project = on && (state.contextHub?.projects || []).find((item) => item.projectKey === state.globalExplorerProjectKey);
  if (!project) return;
  on.disabled = true;
  turnInstructionsOn(project).then(() => on.dispatchEvent(new Event('pp-reload', { bubbles: true })), (error) => { on.disabled = false; setStatus(error.message); });
});
