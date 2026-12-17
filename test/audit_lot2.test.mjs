// Audit lot 2 (T-skills-mcp-portee, 2026-12-17): secrets in args and url, review scope of new projects, links,
// worktree, synced, plugin and command skills, Claude Code settings layers, TOML MCP forms, Codex trust, @imports.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const hub = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-lot2-hub-'));
process.env.CONTEXT_ROOM_HUB_HOME = hub;
process.on('exit', () => fs.rmSync(hub, { recursive: true, force: true }));

const { maskAgentConfigSecrets, unmaskAgentConfigSecrets } = await import('../src/agent_config_mask.mjs');
const { initializeContextRoomProject } = await import('../src/context_room.mjs');
const { skillAndMcpLevels } = await import('../src/context_tools.mjs');
const { agentLevelFolders } = await import('../src/context_levels.mjs');
const { claudeImports } = await import('../src/context_cost.mjs');
const { buildContextInventory, claudeInstructionRuntime, codexProjectTrust, mainCheckoutOf, markdownFilesBelow, tomlMcpServers } = await import('../src/context_inventory.mjs');
const { buildContextGraph, resolveEffectiveContext } = await import('../src/context_engine.mjs');

const skill = (name) => '---\nname: ' + name + '\ndescription: ' + name + ' skill.\n---\nBody of ' + name + '.\n';
const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const link = (target, at) => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.symlinkSync(target, at); };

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
  fs.mkdirSync(home, { recursive: true });
  return { base, home, root, codex };
}
const rows = (levels) => levels.flatMap((level) => level.items.map((row) => ({ ...row, level: level.level })));
const find = (levels, name) => rows(levels).find((row) => row.name === name);

test('mask: secrets inside args and url are hidden, the rest stays, and the round trip is exact', () => {
  const json = JSON.stringify({ mcpServers: { api: {
    command: 'npx',
    args: ['server', '--token=SEKRET1', '--api-key', 'SEKRET2', '-H', 'Authorization: Bearer SEKRET3', '--env-file', 'local.env', 'API_TOKEN=SEKRET6'],
    url: 'https://user:SEKRET4@host.example/mcp?token=SEKRET5&page=2',
  } } }, null, 2);
  const toml = '[mcp_servers.api]\ncommand = "npx"\nargs = ["server", "--token=SEKRET1", "--api-key", "SEKRET2"]\nurl = "https://host.example/mcp?key=SEKRET5&page=2"\n';
  for (const [file, text] of [['.mcp.json', json], ['.codex/config.toml', toml]]) {
    const masked = maskAgentConfigSecrets(file, text);
    assert.ok(!/SEKRET/.test(masked), file + ' hides every secret: ' + masked);
    for (const kept of ['--token=', '--api-key', 'page=2', 'server']) assert.ok(masked.includes(kept), file + ' keeps ' + kept);
    if (file === '.mcp.json') {
      assert.ok(masked.includes('local.env'), 'a file path after --env-file is not a secret');
      assert.ok(masked.includes('Authorization:'), 'the header name stays');
      assert.ok(masked.includes('host.example'), 'the host stays');
      assert.doesNotThrow(() => JSON.parse(masked), 'the masked JSON is still JSON');
    }
    const back = unmaskAgentConfigSecrets(file, masked, [text]);
    assert.equal(back.missing, 0);
    assert.equal(back.content, text, file + ' comes back whole');
  }
});

test('items 5, 13, 16: the first init signs .claude skills, .claude/CLAUDE.md, rules and linked instructions inside the root', (t) => {
  const { base, root } = env(t, 'cr-lot2-init-');
  put(path.join(root, 'CLAUDE.md'), '# Project\n');
  put(path.join(root, '.claude/CLAUDE.md'), '# Claude folder\n');
  put(path.join(root, '.claude/rules/style.md'), '# Style\n');
  put(path.join(root, '.claude/skills/s1/SKILL.md'), skill('s1'));
  put(path.join(root, 'shared/agents-source.md'), '# Shared\n');
  link(path.join(root, 'shared/agents-source.md'), path.join(root, 'sub/AGENTS.md'));
  put(path.join(base, 'outside.md'), '# Outside\n');
  link(path.join(base, 'outside.md'), path.join(root, 'out/AGENTS.md'));
  const { config } = initializeContextRoomProject(root);
  for (const wanted of ['.claude/CLAUDE.md', '.claude/rules/style.md', '.claude/skills/s1/SKILL.md', 'sub/AGENTS.md']) {
    assert.ok(config.allowedPaths.includes(wanted), wanted + ' is in the scope: ' + config.allowedPaths.join(', '));
  }
  assert.ok(!config.allowedPaths.includes('out/AGENTS.md'), 'a link that leaves the root stays out of the scope');
});

test('item 13: linked level folders and linked rule folders inside the root are read once', (t) => {
  const { base, root } = env(t, 'cr-lot2-links-');
  put(path.join(root, 'zz/web/CLAUDE.md'), '# Web\n');
  link(path.join(root, 'zz/web'), path.join(root, 'apps'));
  put(path.join(base, 'far/CLAUDE.md'), '# Far\n');
  link(path.join(base, 'far'), path.join(root, 'far'));
  const levels = agentLevelFolders(root, 'claude-code');
  assert.ok(levels.includes('apps'), levels.join(', '));
  assert.ok(!levels.includes('zz/web'), 'the same folder is not read twice');
  assert.ok(!levels.includes('far'), 'a link out of the root is not followed');
  put(path.join(root, 'ruleset/naming.md'), '# Naming\n');
  link(path.join(root, 'ruleset'), path.join(root, '.claude/rules/shared'));
  link(path.join(root, '.claude/rules'), path.join(root, '.claude/rules/loop'));
  const files = markdownFilesBelow(path.join(root, '.claude/rules'));
  assert.equal(files.filter((file) => file.endsWith('naming.md')).length, 1, files.join(', '));
});

test('item 14: a worktree without .claude/skills reads the main checkout skills', (t) => {
  const { base } = env(t, 'cr-lot2-wt-');
  const main = path.join(base, 'main'), tree = path.join(base, 'tree');
  put(path.join(main, '.claude/skills/wt/SKILL.md'), skill('wt'));
  put(path.join(main, '.git/worktrees/tree/commondir'), '../..\n');
  put(path.join(tree, '.git'), 'gitdir: ' + path.join(main, '.git/worktrees/tree') + '\n');
  assert.equal(mainCheckoutOf(tree), main);
  const row = find(skillAndMcpLevels(tree).skills, 'wt');
  assert.ok(row?.providers.includes('claude-code'), 'the main checkout skill loads in the worktree');
});

test('item 15: synced, plugin and command skills load for Claude Code; syncClaudeAiSkills false turns synced off', (t) => {
  const { home, root } = env(t, 'cr-lot2-plugins-');
  put(path.join(home, '.claude/skills/synced/syn/SKILL.md'), skill('syn'));
  put(path.join(home, '.claude/plugins/cache/mkt/tools/1.0.0/skills/lint/SKILL.md'), skill('lint'));
  put(path.join(home, '.claude/settings.json'), JSON.stringify({ enabledPlugins: { 'tools@mkt': true } }));
  put(path.join(root, '.claude/commands/deploy.md'), '---\ndescription: Deploy.\n---\nDeploy now.\n');
  const { skills } = skillAndMcpLevels(root);
  assert.ok(find(skills, 'syn')?.providers.includes('claude-code'), 'synced skill');
  const plugin = find(skills, 'tools:lint');
  assert.ok(plugin?.providers.includes('claude-code'), 'plugin skill, shown as plugin:name');
  assert.equal(plugin.path, '', 'a plugin skill does not open in the Hub');
  const command = find(skills, 'deploy');
  assert.ok(command?.providers.includes('claude-code'), 'custom command');
  assert.equal(command.description, 'Deploy.');
  put(path.join(home, '.claude/settings.json'), JSON.stringify({ syncClaudeAiSkills: false }));
  assert.equal(find(skillAndMcpLevels(root).skills, 'syn'), undefined, 'synced skills are off');
});

test('item 16: the AGENTS.md setting is read from user settings under cc-plugin-agents-md@builtin, never from the project', (t) => {
  const { home, root } = env(t, 'cr-lot2-ccplugin-');
  const options = { pluginConfigs: { 'cc-plugin-agents-md@builtin': { options: { instructionFiles: 'claude-md' } } } };
  put(path.join(root, '.claude/settings.json'), JSON.stringify(options));
  assert.equal(claudeInstructionRuntime(root).modeSource, 'default', 'project settings do not change it');
  put(path.join(home, '.claude/settings.json'), JSON.stringify(options));
  const runtime = claudeInstructionRuntime(root);
  assert.notEqual(runtime.modeSource, 'default');
  assert.equal(runtime.mode, 'claude-md');
});

test('item 16: every TOML server form is read, and an untrusted Codex project has its servers off', (t) => {
  const servers = tomlMcpServers([
    "[mcp_servers.'quoted']", 'command = "q"', '',
    '[mcp_servers]', 'inline = { command = "i", enabled = false }', 'dotted.command = "d"', '',
    '[mcp_servers.envonly.env]', 'KEY = "x"', '',
    '[mcp_servers.off]', 'command = "o"', 'enabled = false',
  ].join('\n'));
  assert.deepEqual([...servers.keys()].sort(), ['dotted', 'inline', 'off', 'quoted']);
  assert.equal(servers.get('inline').disabled, true);
  assert.equal(servers.get('off').disabled, true);
  assert.equal(servers.get('dotted').disabled, false);

  const { root, codex } = env(t, 'cr-lot2-trust-');
  put(path.join(root, '.codex/config.toml'), '[mcp_servers.x]\ncommand = "x"\n');
  put(path.join(codex, 'config.toml'), '[projects."' + root + '"]\ntrust_level = "untrusted"\n');
  assert.equal(codexProjectTrust(root), 'untrusted');
  assert.ok(find(skillAndMcpLevels(root).mcp, 'x')?.disabledFor.includes('codex'), 'Codex skips the project layer');
});

test('item 16: Codex reads AGENTS.override.md instead of AGENTS.md in one folder', (t) => {
  const { root } = env(t, 'cr-lot2-override-');
  put(path.join(root, 'AGENTS.md'), '# Base\n');
  put(path.join(root, 'AGENTS.override.md'), '# Override\n');
  const legacy = { label: 'AGENTS.md', startupContext: { absolutePath: path.join(root, 'AGENTS.md'), displayPath: 'AGENTS.md', source: 'project' } };
  const readers = {
    listProjects: () => [{ id: 'location-a', logicalProjectId: 'project-a', root, available: true }],
    readSettings: () => ({ startupContext: { enabled: true }, startupSkills: { enabled: true }, startupHooks: { enabled: true } }),
    listInstructions: () => [legacy], listDocuments: () => [], readReviewState: () => ({ reviews: {} }), readGlobalReviewLedger: () => ({ reviews: {} }),
    readReviewQueue: () => ({ queue: [] }), readDoctor: () => ({ issues: [] }), readSharedConnection: () => null, readSharedStatus: () => ({ connected: false }),
    readSharedDocuments: () => [], readSharedSkills: () => ({ connected: false }), readSharedInstructions: () => ({ connected: false }), listProposals: () => [],
    readProviderRuntime: () => ({}),
  };
  const inventory = buildContextInventory({ root, projectId: 'project-a', locationId: 'location-a', folder: '.' }, { provider: 'codex', readers });
  const active = resolveEffectiveContext(buildContextGraph(inventory)).instructions.map((entry) => path.basename(entry.resource.locator));
  assert.ok(active.includes('AGENTS.override.md'), active.join(', '));
  assert.ok(!active.includes('AGENTS.md'), 'AGENTS.md is not counted next to the override');
});

test('item 11: @path imports are followed (relative, ~, 4 hops, once each) and ignored in code', (t) => {
  const { home, root } = env(t, 'cr-lot2-imports-');
  const main = path.join(root, 'CLAUDE.md');
  const content = 'Read @docs/a.md and `@docs/b.md`.\n```\n@docs/c.md\n```\nAlso @~/g.md, mail @someone.\n';
  put(main, content);
  put(path.join(root, 'docs/a.md'), 'A @./d.md\n');
  put(path.join(root, 'docs/d.md'), 'D @a.md\n');
  put(path.join(home, 'g.md'), 'G\n');
  const rows = claudeImports(main, content, home);
  assert.deepEqual(rows.map((row) => row.path), ['docs/a.md', './d.md', '~/g.md']);
  assert.ok(rows.every((row) => row.tokens > 0));
  put(path.join(root, 'chain/1.md'), '@2.md'); put(path.join(root, 'chain/2.md'), '@3.md'); put(path.join(root, 'chain/3.md'), '@4.md');
  put(path.join(root, 'chain/4.md'), '@5.md'); put(path.join(root, 'chain/5.md'), 'end');
  assert.deepEqual(claudeImports(main, '@chain/1.md', home).map((row) => row.path), ['chain/1.md', '2.md', '3.md', '4.md'], 'at most 4 hops');
});

test('an @import of a device file is skipped, never read (it would stop the Hub)', { timeout: 5000 }, (t) => {
  const { root } = env(t, 'cr-lot2-dev-');
  const claude = path.join(root, 'CLAUDE.md');
  put(claude, 'Rules.\n@/dev/zero\n');
  const rows = claudeImports(claude, fs.readFileSync(claude, 'utf8'));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].missing, true);
  assert.equal(rows[0].tokens, null);
});

test('watch set --dry-run fails where the real call fails: a folder outside the review scope', async (t) => {
  const { spawnSync } = await import('node:child_process');
  const { root } = env(t, 'cr-lot2-dry-');
  spawnSync('git', ['init', '-q'], { cwd: root });
  put(path.join(root, 'AGENTS.md'), '# A\n');
  put(path.join(root, 'docs', 'a.md'), '# a\n');
  initializeContextRoomProject(root, {});
  put(path.join(root, 'zz-outside', 'b.md'), '# b\n');
  const cli = fileURLToPath(new URL('../bin/context-room.mjs', import.meta.url));
  const run = (...extra) => {
    const out = spawnSync(process.execPath, [cli, 'watch', 'set', 'zz-outside', ...extra, '--format', 'json'], { cwd: root, env: process.env, encoding: 'utf8' });
    return { status: out.status, result: JSON.parse(out.stdout || out.stderr) };
  };
  const dry = run('--dry-run');
  const real = run();
  assert.notEqual(dry.status, 0, 'the preview must not say ok');
  assert.equal(dry.result.ok, false);
  assert.match(dry.result.error.message, /not covered by allowedPaths/);
  assert.equal(real.status, dry.status);
  assert.equal(real.result.error.message, dry.result.error.message);
});
