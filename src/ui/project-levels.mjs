// « What agents load », level by level: the markup of one level (global, project root, a subfolder) with its agent
// files and their tokens. Loaded on demand by the project page when the panel opens (lot T, 2026-11-30); the page
// gives its own row markup (`fileRow`).

/* global escapeHtml, formatTokenEstimate */

const LEVEL_NAMES = { global: 'Global', root: 'Project root' };
// Hooks show their events; « Create … here » makes the instruction file a level lacks.
const fileDetail = (file) => file.kind === 'hook' ? 'Hook · ' + (file.event ? file.event + ' · ' : '') + (file.path || file.locator) + (file.unproven ? ' · may not run' : '') : (file.kind === 'skill' ? 'Skill · ' : file.kind === 'document' ? 'Doc · ' : '') + (file.path || file.locator);
const fileCost = (file) => file.kind === 'hook' ? (file.addsOutput ? 'can add its output' : '') : file.kind === 'document' ? formatTokenEstimate(file.onDemandTokens) + ' on request' : formatTokenEstimate(file.startupTokens);
export const levelMarkup = (level, provider, fileRow) => {
  const named = Object.hasOwn(LEVEL_NAMES, level.level);
  const name = provider === 'claude-code' ? 'CLAUDE.md' : 'AGENTS.md';
  const target = (named ? '' : level.level.replace(/^\.\//, '') + '/') + name;
  return '<details class="pp-level" data-pp-level="' + escapeHtml(level.level) + '"' + (level.level === 'global' ? '' : ' open') + '><summary><strong>' + escapeHtml(named ? LEVEL_NAMES[level.level] : level.level + '/') + '</strong><span>'
    + level.files.length + (level.files.length === 1 ? ' file' : ' files') + ' · ' + (named ? '' : 'adds ') + formatTokenEstimate(level.startupTokens) + ' tokens at start' + (level.onDemandTokens ? ' · ' + formatTokenEstimate(level.onDemandTokens) + ' on demand' : '') + (level.documentTokens ? ' · ' + formatTokenEstimate(level.documentTokens) + ' in PLAN/CONTEXT, read on request' : '') + '</span></summary><ul class="pp-list">'
    + (level.files.length ? level.files.map((file) => fileRow(file, fileDetail(file), fileCost(file))).join('') : '<li class="pp-empty">No agent file here.</li>')
    + (level.level === 'global' || level.files.some((file) => file.path === target || file.kind === 'instruction' && (file.name === name || name === 'AGENTS.md' && file.name === 'AGENTS.override.md')) ? '' : '<li><button type="button" class="pp-link" data-pp-create="' + escapeHtml(target) + '">Create ' + name + ' here</button></li>') + '</ul></details>';
};
