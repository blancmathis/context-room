// Audit lot 1, item 1 (2026-12-17): .mcp.json and .codex/config.toml show key names, never secret values.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { initializeContextRoomProject, createMemoryServer } from '../src/context_room.mjs';
import { isMaskedAgentConfig, maskAgentConfigSecrets, unmaskAgentConfigSecrets } from '../src/agent_config_mask.mjs';

const FAKE = /fake-s3cr3t/;
const sha = (text) => createHash('sha256').update(text).digest('hex');

test('the mask hides env, headers and secret-like values in JSON and TOML, and keeps names and the file shape', () => {
  assert.equal(isMaskedAgentConfig('.mcp.json'), true);
  assert.equal(isMaskedAgentConfig('apps/web/.mcp.json'), true);
  assert.equal(isMaskedAgentConfig('.codex/config.toml'), true);
  assert.equal(isMaskedAgentConfig('config.toml'), false);
  const json = JSON.stringify({ mcpServers: { gh: { command: 'npx', env: { TOKEN: 'fake-s3cr3t-1', PORT: 8080 }, headers: { Authorization: 'Bearer fake-s3cr3t-2' } }, x: { apiKey: 'fake-s3cr3t-3', bearer_token_env_var: 'GH_TOKEN' } } }, null, 2);
  const maskedJson = maskAgentConfigSecrets('.mcp.json', json);
  assert.doesNotMatch(maskedJson, FAKE);
  assert.match(maskedJson, /"TOKEN": "\[redacted:[0-9a-f]{8}\]"/);
  assert.match(maskedJson, /"command": "npx"/);
  assert.match(maskedJson, /"bearer_token_env_var": "GH_TOKEN"/, 'a key that names a variable keeps its value');
  assert.doesNotThrow(() => JSON.parse(maskedJson));
  const toml = '[mcp_servers.gh]\ncommand = "gh"\nenv = { A = "fake-s3cr3t-4" }\n\n[mcp_servers.gh.env]\nTOKEN = "fake-s3cr3t-5" # comment\nLONG = """\nfake-s3cr3t-6\n"""\n\n[mcp_servers.gh.http_headers]\nAuthorization = \'Bearer fake-s3cr3t-7\'\n\n[mcp_servers.gh.env_http_headers]\nX_KEY = "VAR_NAME"\n\n[model_providers.p]\napi_key = "fake-s3cr3t-8"\nname = "keep"\n';
  const maskedToml = maskAgentConfigSecrets('.codex/config.toml', toml);
  assert.doesNotMatch(maskedToml, FAKE);
  for (const kept of ['command = "gh"', 'TOKEN = "[redacted:', '# comment', 'X_KEY = "VAR_NAME"', 'name = "keep"']) assert.ok(maskedToml.includes(kept), kept);
  // A save of masked text takes back each raw value; an unknown placeholder is counted, never invented.
  assert.equal(unmaskAgentConfigSecrets('.mcp.json', maskedJson, [json]).content, json);
  assert.equal(unmaskAgentConfigSecrets('.codex/config.toml', maskedToml, [toml]).content, toml);
  assert.equal(unmaskAgentConfigSecrets('.mcp.json', '{"env":{"A":"[redacted:00000000]"}}', [json]).missing, 1);
});

const gitEnv = { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' };
const git = (root, ...args) => execFileSync('git', args, { cwd: root, env: gitEnv, encoding: 'utf8' });

test('the file view, the diff, the review base and the save never show an MCP secret value; the backup can restore it', async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cr-mask-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const committed = JSON.stringify({ mcpServers: { gh: { command: 'npx', env: { TOKEN: 'fake-s3cr3t-old' } } } }, null, 2) + '\n';
  fs.writeFileSync(path.join(root, '.mcp.json'), committed);
  initializeContextRoomProject(root, { allowedPaths: ['.mcp.json'], watchAllow: [] });
  git(root, 'init', '-q'); git(root, 'add', '-A'); git(root, 'commit', '-q', '-m', 'init');
  const changed = committed.replace('fake-s3cr3t-old', 'fake-s3cr3t-new');
  fs.writeFileSync(path.join(root, '.mcp.json'), changed);

  const { server } = createMemoryServer({ root });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const base = 'http://127.0.0.1:' + server.address().port;
  const query = '?path=' + encodeURIComponent('.mcp.json');

  const fileResponse = await fetch(base + '/api/file' + query);
  const fileText = await fileResponse.text();
  assert.equal(fileResponse.status, 200, fileText);
  assert.doesNotMatch(fileText, FAKE);
  const file = JSON.parse(fileText);
  assert.match(file.content, /"TOKEN": "\[redacted:/);
  assert.equal(file.redacted, true);
  assert.equal(file.contentHash, sha(changed), 'the hash stays on the raw bytes: saves and reviews keep working');

  const diffText = await (await fetch(base + '/api/file/diff' + query)).text();
  assert.doesNotMatch(diffText, FAKE);
  const diff = JSON.parse(diffText);
  assert.match(diff.patch, /^-.*"TOKEN": "\[redacted:/m);
  assert.match(diff.patch, /^\+.*"TOKEN": "\[redacted:/m);
  assert.deepEqual([diff.additions, diff.deletions], [1, 1]);

  const reviewText = await (await fetch(base + '/api/file/review-base' + query)).text();
  assert.doesNotMatch(reviewText, FAKE);

  // The person adds a server in the masked view and saves: the secret on disk stays whole.
  const edited = file.content.replace('"mcpServers": {', '"mcpServers": {\n    "docs": { "command": "docs" },');
  const save = await fetch(base + '/api/file', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: '.mcp.json', content: edited, expectedContentHash: file.contentHash }) });
  const saveText = await save.text();
  assert.equal(save.status, 200, saveText);
  assert.doesNotMatch(saveText, FAKE);
  const onDisk = fs.readFileSync(path.join(root, '.mcp.json'), 'utf8');
  assert.match(onDisk, /fake-s3cr3t-new/);
  assert.match(onDisk, /"docs"/);
  assert.doesNotMatch(onDisk, /redacted/);
  const backup = JSON.parse(saveText).backupPath;
  assert.ok(backup, 'a save keeps a backup');
  const backupText = fs.readFileSync(path.join(root, backup), 'utf8');
  assert.match(backupText, /fake-s3cr3t-new/, 'the backup keeps the raw bytes: it restores the file whole');
  assert.equal(isMaskedAgentConfig(backup), true, 'the backup keeps its file name, so every view masks it');
  assert.doesNotMatch(maskAgentConfigSecrets(backup, backupText), FAKE);

  // A placeholder that matches nothing is refused: Context Room never writes "[redacted:…]" as a value.
  const bad = await fetch(base + '/api/file', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: '.mcp.json', content: '{"mcpServers":{"gh":{"env":{"TOKEN":"[redacted:00000000]"}}}}\n', expectedContentHash: sha(onDisk) }) });
  assert.equal(bad.status, 409);
  assert.equal(fs.readFileSync(path.join(root, '.mcp.json'), 'utf8'), onDisk);
});
