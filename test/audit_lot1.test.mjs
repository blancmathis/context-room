// Audit lot 1 (T-skills-mcp-portee, 2026-12-17): switches, Codex folders, global instructions, provider winners, start totals.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { skillAndMcpLevels } from '../src/context_tools.mjs';
import { buildContextInventory, codexSkillConfigRules } from '../src/context_inventory.mjs';
import { buildContextGraph, resolveEffectiveContext } from '../src/context_engine.mjs';
import { startTokens, filterLevels, SAME_NAME_NOTE } from '../src/ui/skills-mcp.mjs';

const skill = (name) => `---\nname: ${name}\ndescription: ${name} skill.\n---\nBody of ${name}.\n`;
const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };

function env(t, prefix) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  const home = path.join(base, 'home'), root = path.join(base, 'project'), codex = path.join(base, 'codex-home');
  const before = { HOME: process.env.HOME, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, CODEX_HOME: process.env.CODEX_HOME };
  process.env.HOME = home; process.env.CODEX_HOME = codex; delete process.env.CLAUDE_CONFIG_DIR;
  t.after(() => {
    for (const [name, value] of Object.entries(before)) { if (value == null) delete process.env[name]; else process.env[name] = value; }
    fs.rmSync(base, { recursive: true, force: true });
  });
  fs.mkdirSync(root, { recursive: true });
  return { home, root, codex };
}
const rows = (levels) => levels.flatMap((level) => level.items.map((row) => ({ ...row, level: level.level })));
const find = (levels, name, levelName) => rows(levels).find((row) => row.name === name && (!levelName || row.level === levelName));

test('item 2: skillOverrides, [[skills.config]] and disabledMcpServers turn items off per provider', (t) => {
  const { home, root, codex } = env(t, 'cr-lot1-switch-');
  put(path.join(home, '.claude/skills/lint/SKILL.md'), skill('lint'));
  put(path.join(home, '.claude/settings.json'), JSON.stringify({ skillOverrides: { lint: 'off' } }));
  put(path.join(home, '.agents/skills/deploy/SKILL.md'), skill('deploy'));
  put(path.join(home, '.agents/skills/ship/SKILL.md'), skill('ship'));
  put(path.join(codex, 'config.toml'), '# rules\n[[skills.config]]\nname = "deploy"\nenabled = false\n\n[[skills.config]]\nname = "ship"\nenabled = false\n');
  put(path.join(root, '.codex/config.toml'), '[[skills.config]]\nname = "ship"\nenabled = true # the last rule wins\n');
  put(path.join(root, '.mcp.json'), JSON.stringify({ mcpServers: { db: { command: 'db' }, docs: { command: 'docs' } } }));
  put(path.join(home, '.claude.json'), JSON.stringify({ projects: { [root]: { disabledMcpServers: ['db'] } } }));
  const { skills, mcp } = skillAndMcpLevels(root);
  assert.deepEqual(find(skills, 'lint').disabledFor, ['claude-code']);
  assert.ok(find(skills, 'deploy').disabledFor.includes('codex'));
  assert.ok(!find(skills, 'ship').disabledFor.includes('codex'), 'the project rule comes last and turns ship back on');
  assert.deepEqual(find(mcp, 'db').disabledFor, ['claude-code']);
  assert.deepEqual(find(mcp, 'docs').disabledFor, []);
  const rules = codexSkillConfigRules('[[skills.config]]\npath = "/a/SKILL.md"\nenabled = false\n[other]\nname = "x"\n');
  assert.equal(rules.length, 1);
  assert.equal(rules[0].path, '/a/SKILL.md');
  assert.equal(rules[0].enabled, false);
});

test('item 4: Codex reads ~/.codex/skills, its .system folder and the project .codex/skills', (t) => {
  const { root, codex } = env(t, 'cr-lot1-codex-');
  put(path.join(codex, 'skills/old/SKILL.md'), skill('old'));
  put(path.join(codex, 'skills/.system/builtin/SKILL.md'), skill('builtin'));
  put(path.join(root, '.codex/skills/legacy/SKILL.md'), skill('legacy'));
  const { skills } = skillAndMcpLevels(root);
  for (const name of ['old', 'builtin', 'legacy']) assert.ok(find(skills, name)?.providers.includes('codex'), name + ' is read by Codex');
  assert.equal(find(skills, 'legacy').level, 'root');
});

test('item 6: with project instructions off, the global CLAUDE.md still loads', (t) => {
  const { home, root } = env(t, 'cr-lot1-instr-');
  put(path.join(home, '.claude/CLAUDE.md'), '# Global\n');
  put(path.join(root, 'CLAUDE.md'), '# Project\n');
  const readers = {
    listProjects: () => [{ id: 'location-a', logicalProjectId: 'project-a', root, available: true }],
    readSettings: () => ({ startupContext: { enabled: false }, startupSkills: { enabled: true }, startupHooks: { enabled: true } }),
    listInstructions: () => [], listDocuments: () => [], readReviewState: () => ({ reviews: {} }), readGlobalReviewLedger: () => ({ reviews: {} }),
    readReviewQueue: () => ({ queue: [] }), readDoctor: () => ({ issues: [] }), readSharedConnection: () => null, readSharedStatus: () => ({ connected: false }),
    readSharedDocuments: () => [], readSharedSkills: () => ({ connected: false }), readSharedInstructions: () => ({ connected: false }), listProposals: () => [],
    readProviderRuntime: () => ({ mode: 'claude-md-or-agents-md', modeSource: 'default', version: '2.1.289' }),
  };
  const inventory = buildContextInventory({ root, projectId: 'project-a', locationId: 'location-a', folder: '.' }, { provider: 'claude-code', readers });
  const effective = resolveEffectiveContext(buildContextGraph(inventory));
  const active = effective.instructions.map((entry) => entry.resource.locator);
  assert.ok(active.some((locator) => locator.endsWith('.claude/CLAUDE.md')), 'the global file is active');
  assert.ok(!active.some((locator) => locator === 'CLAUDE.md' || locator === path.join(root, 'CLAUDE.md')), 'the project file is off');
});

test('item 8: Claude Code keeps the personal skill and the local MCP server; Codex merges same-name MCP settings', (t) => {
  const { home, root, codex } = env(t, 'cr-lot1-winner-');
  put(path.join(home, '.claude/skills/review/SKILL.md'), skill('review'));
  put(path.join(root, '.claude/skills/review/SKILL.md'), skill('review'));
  put(path.join(root, 'app/.claude/skills/review/SKILL.md'), skill('review'));
  put(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { github: { command: 'a' } }, projects: { [root]: { mcpServers: { github: { command: 'b' } } } } }));
  put(path.join(root, '.mcp.json'), JSON.stringify({ mcpServers: { github: { command: 'c' } } }));
  put(path.join(codex, 'config.toml'), '[mcp_servers.figma]\ncommand = "f"\n');
  put(path.join(root, '.codex/config.toml'), '[mcp_servers.figma]\nargs = ["x"]\n');
  const { skills, mcp } = skillAndMcpLevels(root);
  assert.deepEqual(find(skills, 'review', 'global').notUsedBy, []);
  assert.deepEqual(find(skills, 'review', 'root').notUsedBy, ['claude-code'], 'a personal skill wins over a project one');
  assert.deepEqual(find(skills, 'review', 'app').notUsedBy, [], 'a nested skill is namespaced, never hidden');
  const github = rows(mcp).filter((row) => row.name === 'github');
  assert.deepEqual(github.find((row) => row.local).notUsedBy, [], 'the local server wins');
  assert.deepEqual(github.find((row) => row.source === '.mcp.json').notUsedBy, ['claude-code']);
  assert.deepEqual(github.find((row) => row.source === '~/.claude.json' && !row.local).notUsedBy, ['claude-code']);
  for (const row of rows(mcp).filter((row) => row.name === 'figma')) assert.deepEqual(row.mergedFor, ['codex']);
  assert.match(SAME_NAME_NOTE, /personal skill over a project one/);
});

test('item 9: the start total counts the global and root levels, never a subfolder', () => {
  const levels = [
    { level: 'global', items: [{ startupTokens: 10, providers: ['codex'], duplicates: [] }] },
    { level: 'root', items: [{ startupTokens: 5, providers: ['codex'], duplicates: [] }] },
    { level: 'app', items: [{ startupTokens: 100, providers: ['codex'], duplicates: [] }] },
  ];
  assert.equal(startTokens(filterLevels(levels, 'codex')), 15);
});

test('item 9: the « What agents load » start figure leaves subfolders out', async () => {
  const keep = { document: globalThis.document, escapeHtml: globalThis.escapeHtml, formatTokenEstimate: globalThis.formatTokenEstimate, AGENT_PROVIDER_LABELS: globalThis.AGENT_PROVIDER_LABELS };
  globalThis.document = { createElement: () => ({}), head: { append() {} }, getElementById: () => null };
  globalThis.escapeHtml = (text) => String(text);
  globalThis.formatTokenEstimate = (value) => String(value);
  globalThis.AGENT_PROVIDER_LABELS = { codex: 'Codex' };
  try {
    const { levelMarkup } = await import('../src/ui/project-levels.mjs');
    const html = levelMarkup({ levels: [
      { level: 'global', files: [], startupTokens: 10 },
      { level: 'root', files: [], startupTokens: 5 },
      { level: 'app', files: [], startupTokens: 100 },
    ] }, 'codex', () => '');
    assert.match(html, /data-pp-figure="startup"><dt>At startup<\/dt><dd>15</);
    assert.match(html, /data-pp-figure="demand"><dt>On demand<\/dt><dd>100</);
    assert.match(html, /100 tokens, only when Codex starts in this folder/);
  } finally {
    for (const [name, value] of Object.entries(keep)) { if (value === undefined) delete globalThis[name]; else globalThis[name] = value; }
  }
});
