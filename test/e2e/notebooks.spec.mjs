import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { initializeContextRoomProject, writeMemoryWebappSettings, createMemoryServer, createContextRoomDeviceService } from '../../src/context_room.mjs';
import { listNotebooks, readNotebook, mutateNotebook, decodeNotebook, importNotebookDraft } from '../../src/notebooks.mjs';
import { convertLisiereBoard } from '../../src/lisiere_notebook.mjs';
import { registerContextHubProject, listContextHubProjects } from '../../src/context_hub.mjs';
import { buildDocumentationCorpus } from '../../src/documentation.mjs';
import { listLocalProposals } from '../../src/local_proposals.mjs';
import { listSharedProposalWorkspaces } from '../../src/shared_context.mjs';
import { addNotebookSharedFixture, removeNotebookSharedFixture, notebookFixtureGit } from '../fixtures/notebook_shared.mjs';

// Waits until the page has no request in flight and no scheduled refresh, so a reload cannot cut a request short
// (WebKit reports that as "due to access control checks"). Real console errors stay visible to the caller.
const inFlightRequests = new WeakMap();
function trackRequests(page) {
  const open = new Set(); inFlightRequests.set(page, open);
  page.on('request', request => { if (!request.url().includes('/api/runtime-events')) open.add(request); }); // runtime-events is a stream that stays open on purpose
  for (const event of ['requestfinished', 'requestfailed']) page.on(event, request => open.delete(request));
}
async function waitForQuiet(page) {
  const busy = () => page.evaluate(() => Boolean(
    state.refreshInFlight || state.reportsRefreshInFlight || state.backgroundRefreshTimer || state.backgroundRefreshPendingOptions
    || state.localForegroundRefreshTimer || state.workspaceRegistrationPromise || state.workspacePresenceDrainPromise || state.workspacePresenceQueued
    || state.runtimeContextHubRefreshPromise || state.runtimeContextHubRefreshTimer || state.contextHubBusy || state.contextAttentionLoading
    || state.contextHubSnapshotPollTimer || state.contextHub?.freshness?.refreshing));
  const open = inFlightRequests.get(page);
  await expect.poll(async () => open.size === 0 && !(await busy()), { timeout: 15_000 }).toBe(true);
  await page.waitForTimeout(300);
  await expect.poll(async () => open.size === 0 && !(await busy()), { timeout: 15_000 }).toBe(true);
}
async function fixture(page, { devices = false, shared = false } = {}) {
  const scratch = fs.mkdtempSync(path.join(shared ? os.homedir() : os.tmpdir(), '.context-room-notebook-browser-'));
  const base = fs.realpathSync(scratch), root = path.join(base, 'project'), previous = {};
  for (const key of ['CONTEXT_ROOM_HUB_HOME', 'CONTEXT_ROOM_SHARED_HOME', 'CONTEXT_ROOM_REVIEW_AUTHORITY_HOME', 'GIT_CONFIG_GLOBAL']) { previous[key] = process.env[key]; process.env[key] = key === 'GIT_CONFIG_GLOBAL' ? '/dev/null' : path.join(scratch, key); }
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true }); fs.writeFileSync(path.join(root, 'docs/guide.md'), '# Synthetic guide\n');
  initializeContextRoomProject(root, { title: 'Synthetic notebooks', allowedPaths: ['docs/'], watchAllow: ['docs/'] });
  writeMemoryWebappSettings(root, { startupContext: { enabled: false }, startupSkills: { enabled: false }, startupHooks: { enabled: false } });
  const sharedFixture = shared ? addNotebookSharedFixture(root, base) : null;
  const deviceService = devices ? createContextRoomDeviceService({ root, stateRoot: path.join(base, 'private-devices') }) : null;
  if (deviceService) await deviceService.listen();
  const runtime = createMemoryServer({ root, deviceService }); await new Promise(resolve => runtime.server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${runtime.server.address().port}`, errors = []; page.on('pageerror', error => errors.push(error.message)); trackRequests(page);
  await page.goto(origin + '/'); await page.waitForFunction(() => typeof openContextRoomNotebook === 'function' && Boolean(state.ownerMutationNonce && state.projectId));
  return { root, runtime, origin, errors, deviceService, sharedFixture, async close() {
    try { if (!page.isClosed()) { await page.context().setOffline(false); await page.goto('about:blank'); } }
    finally { await new Promise(resolve => { runtime.server.close(resolve); runtime.server.closeAllConnections(); }); await runtime.waitForShutdown(); if (deviceService) await deviceService.close(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } removeNotebookSharedFixture(base); }
  } };
}
async function open(page, name = 'docs/Sketch.crnb') {
  await page.evaluate(async name => { window.testNotebook = await openContextRoomNotebook(name); }, name);
  const dialog = page.locator('dialog.notebook-dialog[open]'); await expect(dialog).toBeVisible(); await expect(dialog).toHaveAttribute('data-save-state', 'confirmed'); return dialog;
}
async function draw(page, { start = [90, 90], end = [260, 160], up = true } = {}) {
  const box = await page.locator('canvas.notebook-canvas').boundingBox();
  await page.mouse.move(box.x + start[0], box.y + start[1]); await page.mouse.down(); await page.mouse.move(box.x + end[0], box.y + end[1], { steps: 8 }); if (up) await page.mouse.up();
}

test('@smoke @notebook full owner pairing requires an explicit choice in the existing settings', async ({ page }, testInfo) => {
  const f = await fixture(page, { devices: true });
  try {
    await page.locator('#settingsButton').click();
    await page.locator('#settings-tab-preferences').click();
    await page.locator('summary').filter({ hasText: 'Connected devices' }).click();
    await page.getByRole('button', { name: 'Manage connected devices', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Connected devices', exact: true });
    const create = sheet.getByRole('button', { name: 'Create owner pairing code', exact: true });
    await expect(create).toBeDisabled();
    await sheet.getByLabel('Device name', { exact: true }).fill('Synthetic full tablet');
    await sheet.getByRole('checkbox').check();
    await create.click();
    const code = sheet.getByRole('textbox', { name: 'One-use owner pairing code' });
    await expect(code).toBeVisible();
    const ticket = JSON.parse(await code.inputValue());
    expect(ticket.grants).toEqual([{ mode: 'owner', serverId: f.deviceService.serverId }]);
    const paired = f.deviceService.authority.pair(ticket);
    await sheet.getByRole('button', { name: 'Close devices', exact: true }).click();
    await page.getByRole('button', { name: 'Manage connected devices', exact: true }).click();
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Disconnect Synthetic full tablet', exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('owner-pairing-permission.png') });
    const accessibility = await new AxeBuilder({ page }).include('.connected-devices-dialog').analyze();
    expect(accessibility.violations).toEqual([]);
    await sheet.getByRole('button', { name: 'Disconnect Synthetic full tablet', exact: true }).click();
    expect(f.deviceService.authority.list().find(device => device.id === paired.device.id).revokedAt).toBeTruthy();
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test('@smoke @notebook explicit view following stops on human input and presentation retains the notebook', async ({ page }, testInfo) => {
  const f = await fixture(page, { devices: true }); let pollTimer, release;
  try {
    const notebook = await open(page), resourceId = await notebook.getAttribute('data-resource-id'), scene = readNotebook(f.root, resourceId);
    const paired = f.deviceService.authority.pair(f.deviceService.createPairing({ projectId: f.runtime.projectId, paths: ['docs/Sketch.crnb'], label: 'View tablet' }));
    const target = { projectId: f.runtime.projectId, resourceId, path: scene.locator.path, locationRevision: scene.locator.revision };
    const authenticate = () => f.deviceService.authority.authenticate(paired.token);
    let deviceView = { sequence: 1, mode: 'share', target, viewport: [100, 50, 450, 300] }, latest, acknowledgeFrames = false;
    const poll = () => {
      if (acknowledgeFrames && latest?.frame) deviceView = { ...deviceView, receipt: { ...latest.frame, viewport: latest.frame.viewport } };
      latest = f.deviceService.navigation.poll(paired.device.id, authenticate, { clientSessionId: 'browser-view-fixture', view: deviceView }).view;
      return latest;
    };
    poll(); pollTimer = setInterval(poll, 500);
    const original = await page.evaluate(() => testNotebook.surface.viewportBounds());
    await expect(notebook).toHaveAttribute('data-view-mode', 'independent');
    expect(await page.evaluate(() => testNotebook.surface.viewportBounds())).toEqual(original);
    // Following a device takes the camera: it stops Follow agent, whose button is then unavailable. (dispatchEvent: no pointer input, so only the device choice can stop it.)
    const followAgent = notebook.getByRole('button', { name: 'Follow agent', exact: true });
    await followAgent.dispatchEvent('click'); await expect(followAgent).toHaveAttribute('aria-pressed', 'true');
    await notebook.getByRole('button', { name: 'Connect tablet', exact: true }).dispatchEvent('click');
    await page.getByRole('button', { name: 'Follow View tablet', exact: true }).click();
    await expect(notebook.locator('.notebook-view-state')).toContainText('Following View tablet.');
    await expect(followAgent).toHaveAttribute('aria-pressed', 'false'); await expect(followAgent).toBeDisabled(); await expect(notebook).toContainText('You took back the view.');
    await expect.poll(() => latest.receipt?.sequence).toBe(1);
    expect(await page.evaluate(() => testNotebook.surface.viewportBounds())).not.toEqual(original);
    const held = new Promise(resolve => { release = resolve; }); let observed;
    const requested = new Promise(resolve => { observed = resolve; });
    let complete; const continued = new Promise(resolve => { complete = resolve; });
    await page.route('**/api/devices/view', async route => { observed(); await held; await route.continue(); complete(); });
    deviceView = { ...deviceView, sequence: 2, viewport: [3000, 3000, 800, 500] }; poll();
    await requested;
    const humanView = await page.evaluate(() => ({ ...testNotebook.surface.view }));
    await draw(page, { start: [60, 40], end: [160, 80], up: false });
    await expect(notebook).toHaveAttribute('data-view-mode', 'independent');
    // Keep test interception stable until pen receipts finish. Disabling it
    // during a Chromium request can strand an unrelated notebook upload.
    release(); await continued; await page.mouse.up();
    await expect(notebook).toHaveAttribute('data-save-state', 'confirmed');
    expect(await page.evaluate(() => ({ ...testNotebook.surface.view }))).toEqual(humanView);

    deviceView = { sequence: 3, mode: 'follow', target }; poll();
    await notebook.getByRole('button', { name: 'Connect tablet', exact: true }).click();
    await page.getByRole('button', { name: 'Share my view with View tablet', exact: true }).click();
    await expect.poll(() => latest.frame?.target.resourceId).toBe(resourceId);
    await expect(notebook.locator('.notebook-view-state')).toContainText('display not yet confirmed');
    // Browser status contract only. Native rendering has its separate Android proof.
    // A narrow toolbar/status reflow can publish another viewport. The fixture
    // follows every subsequent frame, like the native client's rendered receipt.
    acknowledgeFrames = true; poll();
    await expect(notebook.locator('.notebook-view-state')).toHaveText('Current view displayed on View tablet.');
    await notebook.getByRole('button', { name: 'Presentation', exact: true }).click();
    await expect(notebook).toHaveClass(/notebook-presentation/);
    await expect(notebook.getByRole('toolbar', { name: 'Notebook tools' })).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath('notebook-presentation.png'), fullPage: true });
    const accessibility = await new AxeBuilder({ page }).include('.notebook-dialog').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(accessibility.violations).toEqual([]);
    await notebook.getByRole('button', { name: 'Exit presentation', exact: true }).click();
    await expect(notebook).not.toHaveClass(/notebook-presentation/);
    await expect(notebook.getByRole('toolbar', { name: 'Notebook tools' })).toBeVisible();
    expect(fs.existsSync(path.join(f.root, scene.locator.path))).toBe(false);
    expect(f.errors).toEqual([]);
  } catch (error) {
    await testInfo.attach('notebook-save-state', { contentType: 'application/json', body: Buffer.from(JSON.stringify(await page.evaluate(() => ({
      status: document.querySelector('.notebook-state')?.textContent, error: document.querySelector('.notebook-error')?.textContent,
      gesture: testNotebook.surface.gesture?.kind, pendingSurfaceTasks: testNotebook.surface.tasks.size,
      finishingStrokes: testNotebook.surface.finishingStrokes.size, flushPending: Boolean(testNotebook.client.flushing),
      body: document.querySelector('.notebook-dialog')?.outerHTML.slice(-5000)
    })))) });
    await page.screenshot({ path: testInfo.outputPath('notebook-before-cleanup.png') }); throw error;
  } finally { release?.(); clearInterval(pollTimer); await f.close(); }
});

test('@smoke @notebook an owner sees the Shared destination and submits one exact frozen drawing', async ({ page }, testInfo) => {
  const f = await fixture(page, { shared: true });
  try {
    const dialog = await open(page), main = notebookFixtureGit(f.sharedFixture.remote, ['rev-parse', 'main']);
    await draw(page); await expect(dialog).toHaveAttribute('data-save-state', 'confirmed');
    await dialog.getByRole('combobox', { name: 'Notebook proposal destination' }).selectOption('shared');
    await expect(dialog.getByText('Shared: Synthetic Shared › Drawing project › Sketch.crnb.', { exact: false })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('notebook-shared-destination.png'), fullPage: true });
    const response = page.waitForResponse(response => response.url().endsWith('/api/notebooks/submit') && response.request().method() === 'POST');
    await dialog.getByRole('button', { name: 'Submit for review', exact: true }).click();
    const receipt = await (await response).json(); expect(receipt.status).toBe('submitted'); expect(receipt.scope).toBe('shared');
    expect(receipt.accepted).toBe(false); expect(receipt.target.repositoryPath).toBe('projects/drawing/docs/Sketch.crnb');
    expect(listSharedProposalWorkspaces(f.root)).toHaveLength(1);
    await draw(page, { start: [90, 190], end: [250, 250] });
    await expect(dialog).toHaveAttribute('data-save-state', 'confirmed');
    const working = readNotebook(f.root, listNotebooks(f.root)[0].id);
    expect(working.document.objects).toHaveLength(2);
    const frozen = notebookFixtureGit(f.sharedFixture.remote, ['show', `${receipt.proposalRevision}:${receipt.target.repositoryPath}`]);
    expect(decodeNotebook(Buffer.from(frozen)).objects).toHaveLength(1);
    expect(notebookFixtureGit(f.sharedFixture.remote, ['rev-parse', 'main'])).toBe(main);
    expect(fs.existsSync(path.join(f.root, 'docs/Sketch.crnb'))).toBe(false);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test('@notebook pairing sheet shows a QR code and saves a pairing file', async ({ page }) => {
  const f = await fixture(page, { devices: true });
  try {
    const notebook = await open(page);
    await notebook.getByRole('button', { name: 'Connect tablet', exact: true }).click();
    const pairing = page.getByRole('dialog', { name: 'Connect tablet', exact: true });
    await pairing.getByRole('button', { name: 'Create pairing code', exact: true }).click();
    const code = pairing.getByRole('textbox', { name: 'One-use tablet pairing code', exact: true });
    const ticket = JSON.parse(await code.inputValue());
    const qr = pairing.getByRole('img', { name: 'QR code for this tablet' });
    await expect(qr).toBeVisible();
    expect(await qr.locator('path').getAttribute('d')).toMatch(/^M\d+ \d+h1v1h-1z/);
    const downloaded = page.waitForEvent('download');
    await pairing.getByRole('button', { name: 'Save pairing file', exact: true }).click();
    const download = await downloaded;
    expect(download.suggestedFilename()).toBe('context-room-pairing.json');
    expect(JSON.parse(fs.readFileSync(await download.path(), 'utf8'))).toEqual(ticket);
    f.deviceService.authority.cancelPairing(ticket.pairingId);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test('@smoke @notebook owner pairs, requests an exact display receipt and revokes a device', async ({ page }, testInfo) => {
  const f = await fixture(page, { devices: true });
  try {
    const notebook = await open(page);
    await notebook.getByRole('button', { name: 'Connect tablet', exact: true }).click();
    const pairing = page.getByRole('dialog', { name: 'Connect tablet', exact: true });
    await expect(pairing).toBeVisible();
    await pairing.getByLabel('Device name', { exact: true }).fill('Synthetic tablet');
    await pairing.getByRole('button', { name: 'Create pairing code', exact: true }).click();
    const code = pairing.getByRole('textbox', { name: 'One-use tablet pairing code', exact: true });
    await expect(code).toBeVisible();
    const ticket = JSON.parse(await code.inputValue());
    expect(ticket.grants).toEqual([{ mode: 'draw', projectId: f.runtime.projectId, paths: ['docs/Sketch.crnb'] }]);
    const pairedDevice = f.deviceService.authority.pair(ticket), device = pairedDevice.device;
    const authenticate = () => f.deviceService.authority.authenticate(pairedDevice.token);
    const clientSessionId = 'synthetic-native-session';
    f.deviceService.navigation.poll(device.id, authenticate, { clientSessionId });
    // Pairing code is an ephemeral synthetic credential; screenshots show the form, not its value.
    await pairing.getByRole('button', { name: 'Close connection', exact: true }).click();
    await notebook.getByRole('button', { name: 'Connect tablet', exact: true }).click();
    await expect(pairing.getByRole('button', { name: 'Disconnect Synthetic tablet', exact: true })).toBeVisible();
    const display = pairing.getByRole('status', { name: 'Synthetic tablet display status', exact: true });
    await expect(display).toHaveText('Tablet connected.');
    await pairing.getByRole('button', { name: 'Open on Synthetic tablet', exact: true }).click();
    await expect(display).toHaveText('Opening requested · waiting for the tablet.');
    const command = f.deviceService.navigation.poll(device.id, authenticate, { clientSessionId, busy: true }).command;
    expect(command.target.resourceId).toBe(await notebook.getAttribute('data-resource-id'));
    expect(command.target.projectId).toBe(f.runtime.projectId);
    f.deviceService.navigation.receipt(device.id, authenticate, { clientSessionId, operationId: command.operationId, status: 'deferred' });
    await expect(display).toHaveText('Tablet is drawing or editing · opening deferred.');
    // This is the browser's receipt rendering contract. Actual native rendering is
    // separately checked by the Android instrumentation, never inferred from this fixture.
    f.deviceService.navigation.receipt(device.id, authenticate, { clientSessionId, operationId: command.operationId, status: 'applied', target: command.target });
    await expect(display).toHaveText('Displayed on Synthetic tablet.');
    expect(fs.existsSync(path.join(f.root, 'docs/Sketch.crnb'))).toBe(false);
    await page.screenshot({ path: testInfo.outputPath('notebook-device-pairing.png'), fullPage: true });
    const accessibility = await new AxeBuilder({ page }).include('.notebook-pair-dialog').analyze();
    expect(accessibility.violations).toEqual([]);
    await pairing.getByRole('button', { name: 'Disconnect Synthetic tablet', exact: true }).click();
    await expect.poll(() => f.deviceService.authority.list().find(item => item.id === device.id).revokedAt).not.toBeNull();
    await pairing.getByRole('button', { name: 'Create pairing code', exact: true }).click();
    await expect(code).toBeVisible(); const unused = JSON.parse(await code.inputValue());
    const cancelled = page.waitForResponse(response => response.url().endsWith('/api/devices/cancel-pairing') && response.request().method() === 'POST');
    await pairing.getByRole('button', { name: 'Close connection', exact: true }).click();
    expect((await cancelled).ok()).toBe(true);
    expect(() => f.deviceService.authority.pair(unused)).toThrow('Pairing expired or is invalid.');
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test('@smoke @notebook continuous ink, independent remote changes, undo, frozen review correction and accepted-only corpus', async ({ page }, testInfo) => {
  const f = await fixture(page);
  try {
    const dialog = await open(page); const resourceId = await dialog.getAttribute('data-resource-id');
    await draw(page, { up: false });
    await expect.poll(() => readNotebook(f.root, resourceId).document.objects.length).toBe(1);
    // The first point is a distinct canonical receipt; wait for the moving prefix while the pen stays down.
    await expect.poll(() => readNotebook(f.root, resourceId).document.objects[0]?.points.length || 0).toBeGreaterThan(1);
    const before = readNotebook(f.root, resourceId);
    mutateNotebook(f.root, { protocolVersion: 1, resourceId, operationId: 'independent-agent', locationRevision: before.locator.revision, edits: [{ kind: 'put', id: 'agent-object', expectedRevision: 0, object: { id: 'agent-object', type: 'rect', x: 400, y: 100, width: 120, height: 80 } }] }, { actor: { kind: 'agent', id: 'synthetic-agent' }, canWrite: () => true });
    await expect.poll(() => page.evaluate(() => testNotebook.surface.document.objects.length)).toBe(2);
    expect(await page.evaluate(() => testNotebook.surface.gesture.kind)).toBe('ink');
    await page.mouse.up(); await expect(dialog).toHaveAttribute('data-save-state', 'confirmed');
    await dialog.getByRole('button', { name: 'Undo gesture', exact: true }).click();
    await expect.poll(() => readNotebook(f.root, resourceId).document.objects.map(o => o.id)).toEqual(['agent-object']);
    await dialog.getByRole('button', { name: 'Redo gesture', exact: true }).click(); await expect.poll(() => readNotebook(f.root, resourceId).document.objects.length).toBe(2);
    await expect(dialog).toHaveAttribute('data-save-state', 'confirmed');
    await page.screenshot({ path: testInfo.outputPath('notebook-desktop.png'), fullPage: true });
    expect(buildDocumentationCorpus(f.root).documents.some(d => d.path === 'docs/Sketch.crnb')).toBe(false);
    await dialog.getByRole('button', { name: 'Submit for review', exact: true }).click(); await expect.poll(() => listLocalProposals(f.root).length).toBe(1);
    const proposal = listLocalProposals(f.root)[0];
    const frozenRevision = readNotebook(f.root, resourceId).document.revision;
    await draw(page, { start: [150, 190], end: [300, 250] }); await expect.poll(() => readNotebook(f.root, resourceId).document.objects.length).toBe(3);
    await dialog.getByRole('button', { name: 'Close notebook', exact: true }).click(); await expect(dialog).toHaveCount(0);
    await page.evaluate(async proposalId => { const { openLocalProposalReview } = await import('/assets/ui/local-proposal-review.mjs'); await openLocalProposalReview({ item: { proposalId, type: 'local-proposal', title: 'Frozen notebook review', files: ['docs/Sketch.crnb'] }, ...captureNotebookApi(), onChange: () => {} }); }, proposal.id);
    const review = page.getByRole('dialog', { name: 'Frozen notebook review', exact: true });
    await expect(review.locator('.notebook-review-render svg')).toHaveCount(1); await expect(review.locator('textarea')).toHaveCount(0);
    await expect(review.locator('svg g[data-object-id]')).toHaveCount(2);
    await review.getByRole('button', { name: 'Correct notebook', exact: true }).click();
    const correction = page.locator('dialog.notebook-dialog[open]'); await expect(correction).toBeVisible();
    await expect(correction).toHaveAttribute('data-scene-revision', String(frozenRevision)); // exact frozen version, not the later working scene
    await correction.getByRole('button', { name: 'Rectangle', exact: true }).click();
    await draw(page, { start: [70, 240], end: [140, 285] });
    await correction.getByRole('button', { name: 'Use this correction', exact: true }).click(); await expect(correction).toHaveCount(0);
    await expect(review.getByRole('button', { name: 'Save and accept file', exact: true })).toBeVisible();
    expect(fs.existsSync(path.join(f.root, 'docs/Sketch.crnb'))).toBe(false);
    await review.getByRole('button', { name: 'Save and accept file', exact: true }).click();
    await expect.poll(() => fs.existsSync(path.join(f.root, 'docs/Sketch.crnb'))).toBe(true);
    const accepted = decodeNotebook(fs.readFileSync(path.join(f.root, 'docs/Sketch.crnb'))); expect(accepted.objects).toHaveLength(3);
    expect(accepted.objects.filter(o => o.type === 'ink')).toHaveLength(1);
    expect(readNotebook(f.root, resourceId).document.objects.filter(o => o.type === 'ink')).toHaveLength(2);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test('@smoke @notebook offline device cache survives reopening without a false receipt and replays once', async ({ page }) => {
  const f = await fixture(page);
  try {
    let dialog = await open(page); const resourceId = await dialog.getAttribute('data-resource-id');
    await page.context().setOffline(true); await draw(page); await expect(dialog.locator('[role=status]')).toContainText('Saved locally');
    expect(readNotebook(f.root, resourceId).document.objects).toHaveLength(0);
    const expected = await page.evaluate(async () => (await testNotebook.client.exportRecovery()).operations.map(operation => operation.operationId));
    await dialog.getByRole('button', { name: 'Close notebook', exact: true }).click();
    // The already loaded app shell opens exactly the same IndexedDB scope without a server.
    await page.evaluate(async () => { window.testNotebook = await openContextRoomNotebook('docs/Sketch.crnb'); });
    dialog = page.locator('dialog.notebook-dialog[open]'); await expect(dialog.locator('[role=status]')).toContainText('Saved locally');
    expect(await page.evaluate(async () => (await testNotebook.client.exportRecovery()).operations.map(operation => operation.operationId))).toEqual(expected);
    await expect(dialog.locator('.notebook-error')).not.toBeEmpty();
    // Coming back online must retire the old connection alert without requiring
    // a manual reconnect click (which can race the automatic flush).
    await page.context().setOffline(false);
    await expect(dialog).toHaveAttribute('data-save-state', 'confirmed'); expect(readNotebook(f.root, resourceId).document.objects).toHaveLength(1);
    await expect(dialog.locator('.notebook-error')).toBeEmpty();
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test('@notebook an offline cache saved under an earlier mount id moves to the current id and replays once', async ({ page }) => {
  const f = await fixture(page);
  const cacheServers = () => page.evaluate(async () => {
    const { IndexedNotebookStorage } = await import('/assets/notebook_client.mjs'), storage = new IndexedNotebookStorage();
    try { return (await storage.list()).map(entry => JSON.parse(entry.key)[0]); } finally { await storage.close(); }
  });
  try {
    let dialog = await open(page); const resourceId = await dialog.getAttribute('data-resource-id');
    await page.context().setOffline(true); await draw(page); await expect(dialog.locator('[role=status]')).toContainText('Saved locally');
    const expected = await page.evaluate(async () => (await testNotebook.client.exportRecovery()).operations.map(operation => operation.operationId));
    await dialog.getByRole('button', { name: 'Close notebook', exact: true }).click();
    await page.context().setOffline(false);
    // The cache was written before the volume's device number changed.
    await page.evaluate(async resourceId => {
      const { IndexedNotebookStorage } = await import('/assets/notebook_client.mjs'), storage = new IndexedNotebookStorage();
      try {
        const entry = (await storage.list()).find(item => JSON.parse(item.key)[3] === resourceId), key = JSON.parse(entry.key);
        await storage.rekey(entry.key, JSON.stringify(['earlier-mount', ...key.slice(1)]), metadata => ({ ...metadata,
          reopen: { ...metadata.reopen, capabilities: { ...metadata.reopen.capabilities, serverId: 'earlier-mount' } } }));
      } finally { await storage.close(); }
    }, resourceId);
    expect(await cacheServers()).toContain('earlier-mount');
    await page.route('**/api/notebooks/capabilities', async route => {
      const response = await route.fetch(), body = await response.json();
      await route.fulfill({ response, json: { ...body, serverIdAliases: [...body.serverIdAliases, 'earlier-mount'] } });
    });
    dialog = await open(page);
    expect(readNotebook(f.root, resourceId).document.objects).toHaveLength(1);
    expect(await page.evaluate(async () => (await testNotebook.client.exportRecovery()).operations)).toEqual([]);
    expect(expected.length).toBeGreaterThan(0);
    expect(await cacheServers()).not.toContain('earlier-mount');
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test('@notebook a chosen earlier-mount cache opens as itself when a newer cache holds the current id', async ({ page }) => {
  const f = await fixture(page);
  try {
    let dialog = await open(page); const resourceId = await dialog.getAttribute('data-resource-id');
    await page.context().setOffline(true); await draw(page); await expect(dialog.locator('[role=status]')).toContainText('Saved locally');
    await dialog.getByRole('button', { name: 'Close notebook', exact: true }).click();
    await page.context().setOffline(false);
    await page.evaluate(async resourceId => {
      const { IndexedNotebookStorage } = await import('/assets/notebook_client.mjs'), storage = new IndexedNotebookStorage();
      try {
        const entry = (await storage.list()).find(item => JSON.parse(item.key)[3] === resourceId), key = JSON.parse(entry.key);
        await storage.rekey(entry.key, JSON.stringify(['earlier-mount', ...key.slice(1)]), metadata => ({ ...metadata,
          reopen: { ...metadata.reopen, capabilities: { ...metadata.reopen.capabilities, serverId: 'earlier-mount' } } }));
      } finally { await storage.close(); }
    }, resourceId);
    // A newer, empty cache now holds the current id: the earlier one cannot move.
    dialog = await open(page); expect(readNotebook(f.root, resourceId).document.objects).toHaveLength(0);
    await dialog.getByRole('button', { name: 'Close notebook', exact: true }).click();
    await page.route('**/api/notebooks/capabilities', async route => {
      const response = await route.fetch(), body = await response.json();
      await route.fulfill({ response, json: { ...body, serverIdAliases: [...body.serverIdAliases, 'earlier-mount'] } });
    });
    await page.evaluate(async () => {
      const { cachedWorkingNotebooks, openCachedNotebook } = await import('/assets/ui/notebook-offline.mjs');
      const entry = (await cachedWorkingNotebooks()).find(item => JSON.parse(item.key)[0] === 'earlier-mount');
      window.testNotebook = await openCachedNotebook(entry);
    });
    dialog = page.locator('dialog.notebook-dialog[open]');
    await expect(dialog).toHaveAttribute('data-save-state', 'confirmed');
    expect(readNotebook(f.root, resourceId).document.objects).toHaveLength(1);
    await dialog.getByRole('button', { name: 'Close notebook', exact: true }).click();
    // Both caches remain, and the earlier one still appears in the offline list.
    expect(await page.evaluate(async () => {
      const { cachedWorkingNotebooks } = await import('/assets/ui/notebook-offline.mjs');
      return (await cachedWorkingNotebooks()).map(entry => JSON.parse(entry.key)[0] === 'earlier-mount').sort();
    })).toEqual([false, true]);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test('@smoke @notebook successful synchronization preserves unrelated local errors', async ({ page }) => {
  const f = await fixture(page);
  try {
    const dialog = await open(page);
    await dialog.locator('input[type=file]').setInputFiles({ name: 'invalid.gif', mimeType: 'image/gif', buffer: Buffer.from('invalid') });
    const alert = dialog.locator('.notebook-error');
    await expect(alert).toContainText('Choose a PNG, JPEG or WebP');
    await dialog.getByRole('button', { name: 'Sync now', exact: true }).click();
    await expect(dialog).toHaveAttribute('data-save-state', 'confirmed');
    await expect(alert).toContainText('Choose a PNG, JPEG or WebP');
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test('@smoke @notebook rapid handwriting survives slow local storage with separate undo', async ({ page }) => {
  const f = await fixture(page);
  try {
    const dialog = await open(page), resourceId = await dialog.getAttribute('data-resource-id');
    await page.evaluate(() => {
      const enqueue = testNotebook.surface.enqueue;
      const gate = new Promise(resolve => { window.releaseNotebookStorage = resolve; });
      testNotebook.surface.enqueue = async (...args) => { await gate; return enqueue(...args); };
    });
    await draw(page, { start: [40, 30], end: [95, 60] });
    await draw(page, { start: [115, 30], end: [175, 60] });
    expect(readNotebook(f.root, resourceId).document.objects).toHaveLength(0);
    expect(await page.evaluate(() => testNotebook.surface.finishingStrokes.size)).toBe(2);
    await page.evaluate(() => releaseNotebookStorage());
    await expect(dialog).toHaveAttribute('data-save-state', 'confirmed');
    expect(readNotebook(f.root, resourceId).document.objects).toHaveLength(2);
    await dialog.getByRole('button', { name: 'Undo gesture', exact: true }).click();
    await expect.poll(() => readNotebook(f.root, resourceId).document.objects.length).toBe(1);
    await dialog.getByRole('button', { name: 'Redo gesture', exact: true }).click();
    await expect.poll(() => readNotebook(f.root, resourceId).document.objects.length).toBe(2);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test('@notebook a stroke backlog reaches the Mac in batches, not one request per operation', async ({ page }) => {
  const f = await fixture(page);
  try {
    const dialog = await open(page), resourceId = await dialog.getAttribute('data-resource-id');
    const writes = [];
    page.on('request', request => { const path = new URL(request.url()).pathname; if (request.method() === 'POST' && /^\/api\/notebooks\/(?:mutate|batch)$/.test(path)) writes.push(path); });
    await draw(page, { start: [40, 30], end: [95, 60] });
    await expect(dialog).toHaveAttribute('data-save-state', 'confirmed');
    expect(readNotebook(f.root, resourceId).document.objects).toHaveLength(1);
    // A lone queued operation still uses mutate; a backlog must not wait one round trip per operation.
    expect(writes).toContain('/api/notebooks/batch');
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test('@notebook two quick close requests close the notebook once', async ({ page }) => {
  const f = await fixture(page);
  try {
    const dialog = await open(page);
    await page.evaluate(() => { window.notebookClosedEvents = 0; document.addEventListener('context-room-notebook-closed', () => { window.notebookClosedEvents += 1; }); });
    await page.evaluate(() => { const target = document.querySelector('dialog.notebook-dialog[open]'); target.dispatchEvent(new Event('cancel', { cancelable: true })); target.dispatchEvent(new Event('cancel', { cancelable: true })); });
    await expect(dialog).toBeHidden();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.notebookClosedEvents)).toBe(1);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test('@smoke @a11y @notebook object controls retain keyboard focus through independent scene updates', async ({ page }) => {
  const f = await fixture(page);
  try {
    const dialog = await open(page); await draw(page); await expect(dialog).toHaveAttribute('data-save-state', 'confirmed');
    if (!await dialog.getByRole('complementary', { name: 'Notebook objects and selection' }).isVisible()) await dialog.getByRole('button', { name: 'Objects', exact: true }).click();
    await dialog.locator('.notebook-objects button').first().focus();
    await page.evaluate(() => { window.originalObjectControl = document.activeElement; });
    const scene = readNotebook(f.root, await dialog.getAttribute('data-resource-id'));
    mutateNotebook(f.root, { protocolVersion: 1, resourceId: scene.resourceId, operationId: 'independent-keyboard-shape', locationRevision: scene.locator.revision,
      edits: [{ kind: 'put', id: 'independent-shape', expectedRevision: 0, object: { type: 'rect', x: 60, y: 80, width: 90, height: 70 } }] },
    { actor: { kind: 'human', id: 'other-synthetic-surface' }, canWrite: () => true });
    await expect(dialog.locator('[data-object-id="independent-shape"]')).toBeVisible();
    expect(await page.evaluate(() => originalObjectControl.isConnected && document.activeElement === originalObjectControl)).toBe(true);
  } finally { await f.close(); }
});

test('@smoke @notebook legacy connector routes and text spacing remain editable on the rendered canvas', async ({ page }, testInfo) => {
  const f = await fixture(page);
  try {
    const dialog = await open(page), scene = readNotebook(f.root, await dialog.getAttribute('data-resource-id'));
    const values = [
      { id: 'upper', type: 'rect', x: 200, y: 100, width: 120, height: 50 },
      { id: 'lower', type: 'rect', x: 200, y: 300, width: 120, height: 50 },
      { id: 'return', type: 'connector', from: 'upper', to: 'lower', fromSide: 'left', toSide: 'left', route: 'outside-left', routeOffset: 48 },
      { id: 'label', type: 'text', x: 350, y: 122, width: 180, height: 100, fontSize: 22, lineHeight: 1.4, text: 'Original\nSecond line' },
      { id: 'legacy-ink', type: 'ink', strokeWidth: 20, pressureCurve: 'linear', points: [[50, 390.5, .1], [250, 390.5, .1]] },
      { id: 'current-ink', type: 'ink', strokeWidth: 20, points: [[50, 420.5, .1], [250, 420.5, .1]] },
    ];
    mutateNotebook(f.root, { protocolVersion: 1, resourceId: scene.resourceId, operationId: 'legacy-preview', locationRevision: scene.locator.revision,
      edits: values.map(object => ({ kind: 'put', id: object.id, expectedRevision: 0, object })) }, { actor: { kind: 'import', id: 'synthetic-import' }, canWrite: () => true });
    await expect.poll(() => page.evaluate(() => testNotebook.surface.document.objects.length)).toBe(6);
    await dialog.getByRole('button', { name: 'Fit drawing', exact: true }).click();
    await expect.poll(() => page.evaluate(() => {
      const { canvas, view } = testNotebook.surface, ratio = canvas.width / canvas.clientWidth;
      const x = Math.round((view.x + 152 * view.scale) * ratio);
      // Verify a solid stretch after multiple paints, not one coincidentally
      // dark pixel from a leaked selection dash pattern.
      for (let worldY = 180; worldY < 250; worldY += 3) {
        const y = Math.round((view.y + worldY * view.scale) * ratio);
        const pixels = canvas.getContext('2d').getImageData(x - 2, y, 5, 1).data; let dark = false;
        for (let offset = 0; offset < pixels.length; offset += 4) if (pixels[offset] < 128 && pixels[offset + 1] < 128 && pixels[offset + 2] < 128 && pixels[offset + 3] > 200) dark = true;
        if (!dark) return false;
      }
      return true;
    })).toBe(true);
    expect(await page.evaluate(() => testNotebook.surface.document.objects.find(item => item.id === 'label').lineHeight)).toBe(1.4);
    const pressurePixels = await page.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 440;
      const context = canvas.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, 640, 440);
      for (const id of ['legacy-ink', 'current-ink']) testNotebook.surface.paintObject(context, testNotebook.surface.document.objects.find(item => item.id === id));
      return [context.getImageData(100, 392, 1, 1).data[0], context.getImageData(100, 422, 1, 1).data[0],
        context.getImageData(249, 420, 1, 1).data[0], context.getImageData(50, 420, 1, 1).data[0]];
    });
    expect(pressurePixels[0]).toBe(255); expect(pressurePixels[1]).toBeLessThan(128);
    expect(pressurePixels[2]).toBeLessThan(128); expect(pressurePixels[3]).toBeLessThan(128);
    await dialog.locator('canvas').screenshot({ path: testInfo.outputPath('legacy-editable-canvas.png') });
    expect(fs.existsSync(path.join(f.root, 'docs/Sketch.crnb'))).toBe(false);
    expect(readNotebook(f.root, scene.resourceId).accepted).toBe(false); expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test('@smoke @notebook recovered working notebook is discoverable and editable without an ordinary accepted file', async ({ page }, testInfo) => {
  const f = await fixture(page);
  try {
    const converted = convertLisiereBoard({ id: 'recovered-board', title: 'Recovered notebook', revision: 4 }, [
      { board: 'recovered-board', id: 'original-ink', revision: 3, data: JSON.stringify({ type: 'ink', width: 4, points: [[60, 90, .2], [190, 150, .8]] }) },
      { board: 'recovered-board', id: 'deleted-shape', revision: 4, data: null },
    ]);
    importNotebookDraft(f.root, { path: 'docs/Recovered.crnb', document: converted.document, tombstones: converted.tombstones,
      requestId: 'synthetic-recovery', sourceRevision: 'a'.repeat(64) }, { canWrite: () => true });
    await page.evaluate(() => openContextRoomNotebook(null, { directory: 'docs' }));
    await page.getByRole('dialog', { name: 'Notebook in this folder', exact: true }).getByRole('button', { name: 'docs/Recovered.crnb · working scene', exact: true }).click();
    const dialog = page.locator('dialog.notebook-dialog[open]');
    await expect(dialog).toHaveAttribute('data-resource-id', 'recovered-board');
    await expect(dialog).toHaveAttribute('data-save-state', 'confirmed');
    await draw(page, { start: [110, 210], end: [250, 260] });
    await expect.poll(() => readNotebook(f.root, 'recovered-board').document.objects.length).toBe(2);
    await expect(dialog).toHaveAttribute('data-save-state', 'confirmed');
    const after = readNotebook(f.root, 'recovered-board');
    expect(after.document.objects.find(object => object.id === 'original-ink')).toEqual(converted.document.objects[0]);
    expect(after.document.objects.find(object => object.id !== 'original-ink').createdBy.kind).toBe('human');
    expect(after.tombstones['deleted-shape']).toBe(4); expect(after.accepted).toBe(false);
    expect(fs.existsSync(path.join(f.root, 'docs/Recovered.crnb'))).toBe(false);
    await dialog.locator('canvas').screenshot({ path: testInfo.outputPath('recovered-editable-notebook.png') });
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test('@a11y @layout @notebook tactile targets, grayscale and keyboard-accessible objects', async ({ page }, testInfo) => {
  const f = await fixture(page);
  try {
    const dialog = await open(page); await draw(page); await expect(dialog).toHaveAttribute('data-save-state', 'confirmed');
    await dialog.getByRole('button', { name: 'E-ink contrast', exact: true }).click();
    const results = await new AxeBuilder({ page }).include('dialog.notebook-dialog[open]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(results.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) }))).toEqual([]);
    const box = await dialog.boundingBox(), canvas = await dialog.locator('canvas').boundingBox();
    expect(canvas.height).toBeGreaterThan(100); expect(box.width).toBeLessThanOrEqual(page.viewportSize().width);
    const targetSizes = await dialog.locator('button:visible').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height)); expect(Math.min(...targetSizes)).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: testInfo.outputPath('notebook-eink.png'), fullPage: true });
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test('@smoke @notebook PNG review uses native editable source and accepts only the inspected raster snapshot', async ({ page }, testInfo) => {
  const f = await fixture(page);
  try {
    const { createLocalDocumentationProposal, submitLocalDocumentationProposal } = await import('../../src/context_room.mjs');
    const original = Buffer.from(await page.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 180;
      const context = canvas.getContext('2d'); context.fillStyle = 'white'; context.fillRect(0, 0, 320, 180);
      context.fillStyle = 'black'; context.fillRect(25, 25, 20, 20);
      return canvas.toDataURL('image/png').split(',')[1];
    }), 'base64');
    let proposal = createLocalDocumentationProposal(f.root, { title: 'Synthetic native PNG review' });
    fs.mkdirSync(path.join(proposal.editRoot, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(proposal.editRoot, 'docs/drawing.png'), original);
    proposal = submitLocalDocumentationProposal(f.root, proposal.id);
    await page.evaluate(async id => {
      const { openLocalProposalReview } = await import('/assets/ui/local-proposal-review.mjs');
      await openLocalProposalReview({ item: { type: 'local-proposal', proposalId: id, title: 'Synthetic native PNG review', files: ['docs/drawing.png'] }, ...captureNotebookApi(), onChange: async () => {} });
    }, proposal.id);
    const review = page.getByRole('dialog', { name: 'Synthetic native PNG review', exact: true });
    await expect(review).toBeVisible();
    await review.getByLabel('Editable drawing notebook path', { exact: true }).fill('docs/native-drawing.crnb');
    await review.getByRole('button', { name: 'Draw in Context Room', exact: true }).click();
    const notebook = page.locator('dialog.notebook-dialog[open]');
    await expect(notebook).toBeVisible(); await expect(notebook).toHaveAttribute('data-save-state', 'confirmed');
    await draw(page); await expect(notebook).toHaveAttribute('data-save-state', 'confirmed');
    const resourceId = await notebook.getAttribute('data-resource-id');
    expect(readNotebook(f.root, resourceId).document.objects.length).toBeGreaterThan(1);
    await notebook.getByRole('button', { name: 'Close notebook', exact: true }).click();
    await expect(notebook).toHaveCount(0);
    await review.getByRole('button', { name: 'Use saved drawing', exact: true }).click();
    const preview = review.getByAltText('Exact saved Context Room drawing snapshot', { exact: true });
    await expect(preview).toBeVisible();
    await expect.poll(() => preview.evaluate(image => [image.naturalWidth, image.naturalHeight])).toEqual([320, 180]);
    const exactPreview = Buffer.from((await preview.getAttribute('src')).split(',')[1], 'base64');
    expect(fs.existsSync(path.join(f.root, 'docs/drawing.png'))).toBe(false);
    expect(fs.existsSync(path.join(f.root, 'docs/native-drawing.crnb'))).toBe(false);
    expect(listLocalProposals(f.root).find(item => item.id === proposal.id).status).not.toBe('accepted');
    // A later independent gesture must remain in the working scene, not enter
    // the frozen raster correction the person has already inspected.
    const scene = readNotebook(f.root, resourceId);
    mutateNotebook(f.root, { protocolVersion: 1, resourceId, operationId: 'after-raster-inspection', locationRevision: scene.locator.revision,
      edits: [{ kind: 'put', id: 'later-object', expectedRevision: 0, object: { type: 'rect', x: 30, y: 30, width: 60, height: 50, fill: '#000000' } }] },
    { actor: { kind: 'human', id: 'other-reviewer' }, canWrite: () => true });
    await page.screenshot({ path: testInfo.outputPath('native-drawing-frozen-review.png'), fullPage: true });
    await review.getByRole('button', { name: 'Save and accept file', exact: true }).click();
    await expect(review).not.toBeVisible();
    expect(fs.readFileSync(path.join(f.root, 'docs/drawing.png'))).toEqual(exactPreview);
    expect(readNotebook(f.root, resourceId).document.objects.some(object => object.id === 'later-object')).toBe(true);
    expect(fs.existsSync(path.join(f.root, 'docs/native-drawing.crnb'))).toBe(false);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test.describe('Notebooks space', () => {
  // A Hub with one project and a temporary Notebooks folder; the server can restart on the same data.
  async function hubFixture(page) {
    const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), '.context-room-notebook-space-'))), root = path.join(base, 'project'), spaceRoot = path.join(base, 'Notebooks'), previous = {};
    for (const key of ['CONTEXT_ROOM_HUB_HOME', 'CONTEXT_ROOM_SHARED_HOME', 'CONTEXT_ROOM_REVIEW_AUTHORITY_HOME', 'CONTEXT_ROOM_NOTEBOOK_SPACE_HOME', 'GIT_CONFIG_GLOBAL']) {
      previous[key] = process.env[key]; process.env[key] = key === 'GIT_CONFIG_GLOBAL' ? '/dev/null' : key === 'CONTEXT_ROOM_NOTEBOOK_SPACE_HOME' ? spaceRoot : path.join(base, key);
    }
    fs.mkdirSync(path.join(root, 'docs'), { recursive: true }); fs.writeFileSync(path.join(root, 'docs/guide.md'), '# Synthetic guide\n');
    initializeContextRoomProject(root, { title: 'Synthetic project', allowedPaths: ['docs/'], watchAllow: ['docs/'] });
    writeMemoryWebappSettings(root, { startupContext: { enabled: false }, startupSkills: { enabled: false }, startupHooks: { enabled: false } });
    registerContextHubProject(root, { title: 'Synthetic project' });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    let runtime = null;
    const stop = async () => { if (!runtime) return; const current = runtime; runtime = null; await new Promise(resolve => { current.server.close(resolve); current.server.closeAllConnections(); }); await current.waitForShutdown(); };
    const start = async () => {
      runtime = createMemoryServer({ root }); await new Promise(resolve => runtime.server.listen(0, '127.0.0.1', resolve));
      await page.goto(`http://127.0.0.1:${runtime.server.address().port}/?hub=1&view=hub`);
      await openNotebooksTab(page);
    };
    await start();
    return { root, spaceRoot, errors, start, stop, async close() {
      try { if (!page.isClosed()) await page.goto('about:blank'); }
      finally { await stop(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } fs.rmSync(base, { recursive: true, force: true }); }
    } };
  }
  // Notes without a project sit behind the row "No project · N notes" under the projects.
  // The row shows only when there is a note: with none, there is nothing to open.
  async function openNotebooksTab(page) {
    await page.waitForFunction(() => {
      if (!state.contextHub) return false;
      const space = contextHubNotebookSpace();
      return !space || (notebookSpaceItems.spaceId === space.id && notebookSpaceItems.hub === state.contextHub && Array.isArray(notebookSpaceItems.items));
    }, null, { timeout: 45000 });
    if (await page.locator('.app.sidebar-collapsed').count()) await page.evaluate(() => setExplorerCollapsedFromUser(false));
    const row = page.locator('#notebookSpaceRow');
    if (!(await row.isVisible())) return;
    await row.click();
    await expect(page.locator('#notebookSpacePanel')).toBeVisible({ timeout: 45000 });
  }
  // "New note" is a button on a touch screen only; a keyboard goes through "Go to".
  async function newNotebookWithInk(page, f) {
    const notes = page.locator('#notebookSpacePanel');
    const newNote = notes.getByRole('button', { name: 'New note', exact: true });
    if (await newNote.isVisible()) await newNote.click();
    else {
      await page.keyboard.press('ControlOrMeta+k');
      await page.locator('#contextHubProjectPicker').getByRole('option', { name: /^New note/ }).click();
    }
    const dialog = page.locator('dialog.notebook-dialog[open]'); await expect(dialog).toHaveAttribute('data-save-state', 'confirmed');
    const id = await dialog.getAttribute('data-resource-id');
    await draw(page);
    await expect.poll(() => readNotebook(f.spaceRoot, id).document.objects.length).toBe(1);
    await expect(dialog).toHaveAttribute('data-save-state', 'confirmed');
    await dialog.getByRole('button', { name: 'Close notebook', exact: true }).click(); await expect(dialog).toHaveCount(0);
    if (!(await notes.isVisible())) await page.locator('#notebookSpaceRow').click();
    await expect(notes.locator(`[data-notebook-id="${id}"]`)).toBeVisible({ timeout: 45000 });
    return { id, ink: readNotebook(f.spaceRoot, id).document.objects };
  }

  test('@smoke @notebook new notebook without a project is found again after a Hub restart', async ({ page }, testInfo) => {
    const f = await hubFixture(page);
    try {
      const panel = page.locator('#notebookSpacePanel');
      // No note yet: the Explorer shows no row and no tab for notes.
      await expect(page.locator('#notebookSpaceRow')).toBeHidden();
      await expect(page.locator('[data-global-explorer-mode="notebooks"]')).toHaveCount(0);
      const { id, ink } = await newNotebookWithInk(page, f);
      await panel.getByRole('button', { name: 'Back to projects', exact: true }).click();
      await expect(page.locator('#notebookSpaceRow')).toHaveText('No project · 1 note');
      await page.locator('#notebookSpaceRow').click();
      expect(listNotebooks(f.spaceRoot).map(entry => entry.path)).toEqual([`Carnets/${id}.crnb`]);
      expect(listNotebooks(f.root)).toEqual([]);
      await expect(panel.locator(`[data-notebook-id="${id}"]`)).toContainText('Edited');
      await expect(page.locator('#contextHubProjectsPanel')).not.toContainText('Notebooks');
      await f.stop(); await f.start();
      await panel.getByRole('button', { name: /^Resume · Note · / }).click();
      const reopened = page.locator('dialog.notebook-dialog[open]');
      await expect(reopened).toHaveAttribute('data-resource-id', id); await expect(reopened).toHaveAttribute('data-save-state', 'confirmed');
      expect(readNotebook(f.spaceRoot, id).document.objects).toEqual(ink);
      await page.screenshot({ path: testInfo.outputPath('notebook-space-resumed.png') });
      expect(f.errors).toEqual([]);
    } finally { await f.close(); }
  });

  test('@notebook the Notebooks space is hidden from every project view, not only the Hub home', async ({ page }) => {
    const f = await hubFixture(page);
    try {
      await newNotebookWithInk(page, f);
      const space = listContextHubProjects().find(project => project.space === 'notebooks');
      expect(space).toBeTruthy();
      const home = page.locator('#contextHubHomeProjectList .context-hub-home-project');
      await expect(home.filter({ hasText: 'Synthetic project' })).toHaveCount(1);
      await expect(home.filter({ hasText: 'Notebooks' })).toHaveCount(0);
      // Project picker: the space is neither listed nor counted, and a search for it finds nothing.
      await page.keyboard.press('ControlOrMeta+k');
      const picker = page.locator('#contextHubProjectPicker'); await expect(picker).toBeVisible();
      await page.locator('#contextHubProjectPickerSearch').fill('Notebooks');
      await expect(picker.locator('[data-context-hub-project-picker-choice]')).toHaveCount(0);
      await page.locator('#contextHubProjectPickerSearch').fill('');
      await expect(page.locator('#contextHubProjectPickerStatus')).toContainText('1 project');
      await expect(picker.locator('[data-context-hub-project-picker-choice]')).toHaveCount(1);
      await page.keyboard.press('Escape'); await expect(picker).toBeHidden();
      // Opening the space by its id (link, bookmark) shows no Context, To review or Shared of a project.
      const origin = new URL(page.url()).origin;
      await page.goto(`${origin}/?hub=1&view=hub&project=${encodeURIComponent(space.id)}`);
      await openNotebooksTab(page);
      await expect(page.locator('#globalExplorerScope strong', { hasText: /^Notebooks$/ })).toHaveCount(0);
      await expect(page.locator('#globalProjectList')).not.toContainText('Notebooks');
      await expect(page.locator('#contextHubHomeProjectList [data-context-hub-project-destination="open"]')).toHaveCount(1);
      await expect(page.getByRole('button', { name: /Connect Shared/i })).toHaveCount(0);
      expect(f.errors).toEqual([]);
    } finally { await f.close(); }
  });

  test('@notebook move to a project that only allows Carnets/ proposes a path it accepts', async ({ page }) => {
    const f = await hubFixture(page);
    try {
      const second = path.join(path.dirname(f.root), 'carnets-project'); fs.mkdirSync(path.join(second, 'Carnets'), { recursive: true });
      initializeContextRoomProject(second, { title: 'Carnets project', allowedPaths: ['Carnets/'], watchAllow: ['Carnets/'] });
      writeMemoryWebappSettings(second, { startupContext: { enabled: false }, startupSkills: { enabled: false }, startupHooks: { enabled: false } });
      registerContextHubProject(second, { title: 'Carnets project' });
      await f.stop(); await f.start();
      const { id } = await newNotebookWithInk(page, f);
      await page.locator('#notebookSpacePanel').locator(`[data-notebook-id="${id}"]`).getByRole('button', { name: /^Move to project · / }).click();
      const toProject = page.getByRole('dialog', { name: 'Move to project', exact: true });
      await toProject.getByRole('button', { name: 'Carnets project', exact: true }).click();
      await expect(toProject.getByLabel('File in the destination')).toHaveValue(/^Carnets\/.+\.crnb$/);
      await toProject.getByRole('button', { name: 'Preview', exact: true }).click();
      await expect(toProject.getByRole('status')).toContainText('Nothing is overwritten.');
      await toProject.getByRole('button', { name: 'Synthetic project', exact: true }).click();
      await expect(toProject.getByLabel('File in the destination')).toHaveValue(/^docs\/.+\.crnb$/);
    } finally { await f.close(); }
  });

  test('@notebook move to project and back keeps ink', async ({ page }, testInfo) => {
    const f = await hubFixture(page);
    try {
      const panel = page.locator('#notebookSpacePanel');
      const { id, ink } = await newNotebookWithInk(page, f);
      await panel.locator(`[data-notebook-id="${id}"]`).getByRole('button', { name: /^Move to project · / }).click();
      const toProject = page.getByRole('dialog', { name: 'Move to project', exact: true });
      // The place search ignores case and accents, like every search in the interface.
      await toProject.getByLabel('Search projects').fill('SYNTHÉTIC');
      await expect(toProject.getByRole('button', { name: 'Synthetic project', exact: true })).toBeVisible();
      await toProject.getByLabel('Search projects').fill('synthetiq');
      await expect(toProject.getByRole('button', { name: 'Synthetic project', exact: true })).toHaveCount(0);
      await toProject.getByLabel('Search projects').fill('');
      await toProject.getByRole('button', { name: 'Synthetic project', exact: true }).click();
      await expect(toProject.getByLabel('File in the destination')).toHaveValue(/^docs\/.+\.crnb$/);
      await toProject.getByLabel('File in the destination').fill('docs/Moved idea.crnb');
      await expect(toProject.getByRole('button', { name: 'Move', exact: true })).toBeDisabled();
      await toProject.getByRole('button', { name: 'Preview', exact: true }).click();
      await expect(toProject.getByRole('status')).toContainText('Synthetic project › docs/Moved idea.crnb. Nothing is overwritten.');
      await page.screenshot({ path: testInfo.outputPath('notebook-move-preview.png') });
      await toProject.getByRole('button', { name: 'Move', exact: true }).click();
      // The moved notebook is not in the document tree: the dialog offers to open it.
      await expect(toProject.getByRole('status')).toContainText('Moved to Synthetic project › docs/Moved idea.crnb');
      await toProject.getByRole('button', { name: 'Done', exact: true }).click();
      await expect(toProject).toHaveCount(0);
      await expect(panel.locator(`[data-notebook-id="${id}"]`)).toHaveCount(0);
      expect(listNotebooks(f.spaceRoot)).toEqual([]);
      expect(listNotebooks(f.root).map(entry => [entry.id, entry.path])).toEqual([[id, 'docs/Moved idea.crnb']]);
      expect(readNotebook(f.root, id).document.objects).toEqual(ink);
      expect(fs.existsSync(path.join(f.root, 'docs/Moved idea.crnb'))).toBe(false);

      const projectId = await page.evaluate(() => state.contextHub.projects.find(project => project.title === 'Synthetic project').id);
      await page.evaluate(projectId => openContextRoomNotebook(null, { directory: 'docs', projectId }), projectId);
      await page.getByRole('dialog', { name: 'Notebook in this folder', exact: true }).getByRole('button', { name: 'Move to Notebooks', exact: true }).click();
      const back = page.getByRole('dialog', { name: 'Move to Notebooks', exact: true });
      await back.getByRole('button', { name: 'Preview', exact: true }).click();
      await expect(back.getByRole('status')).toContainText('Nothing is overwritten.');
      await back.getByRole('button', { name: 'Move', exact: true }).click();
      await expect(back).toHaveCount(0);
      expect(listNotebooks(f.root)).toEqual([]);
      expect(listNotebooks(f.spaceRoot).map(entry => [entry.id, entry.path])).toEqual([[id, `Carnets/${id}.crnb`]]);
      expect(readNotebook(f.spaceRoot, id).document.objects).toEqual(ink);

      await panel.getByRole('button', { name: /^Resume · / }).click();
      const reopened = page.locator('dialog.notebook-dialog[open]');
      await expect(reopened).toHaveAttribute('data-resource-id', id); await expect(reopened).toHaveAttribute('data-save-state', 'confirmed');
      await draw(page, { start: [110, 210], end: [250, 260] });
      await expect.poll(() => readNotebook(f.spaceRoot, id).document.objects.length).toBe(2);
      expect(readNotebook(f.spaceRoot, id).document.objects[0]).toEqual(ink[0]);
      expect(f.errors).toEqual([]);
    } finally { await f.close(); }
  });

  test('@notebook the moved notebook opens from the dialog, and a touch screen keeps the keyboard closed', async ({ page }) => {
    await page.addInitScript(() => { const real = window.matchMedia.bind(window); window.matchMedia = query => query === '(pointer: coarse)' ? { matches: true, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : real(query); });
    const f = await hubFixture(page);
    try {
      const panel = page.locator('#notebookSpacePanel');
      const { id } = await newNotebookWithInk(page, f);
      await panel.locator(`[data-notebook-id="${id}"]`).getByRole('button', { name: /^Move to project · / }).click();
      const toProject = page.getByRole('dialog', { name: 'Move to project', exact: true });
      await expect(toProject).toBeVisible();
      expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('INPUT');
      await toProject.getByRole('button', { name: 'Synthetic project', exact: true }).click();
      await toProject.getByLabel('File in the destination').fill('docs/Moved, with comma.crnb');
      await toProject.getByRole('button', { name: 'Preview', exact: true }).click();
      await expect(toProject.getByRole('status')).toContainText('Nothing is overwritten.');
      await toProject.getByRole('button', { name: 'Move', exact: true }).click();
      await toProject.getByRole('button', { name: 'Open it', exact: true }).click();
      const opened = page.locator('dialog.notebook-dialog[open]');
      await expect(opened).toHaveAttribute('data-resource-id', id);
      expect(f.errors).toEqual([]);
    } finally { await f.close(); }
  });

  test('@notebook the notebook chooser leaves the keyboard closed on a touch screen', async ({ page }) => {
    await page.addInitScript(() => { const real = window.matchMedia.bind(window); window.matchMedia = query => query === '(pointer: coarse)' ? { matches: true, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : real(query); });
    const f = await hubFixture(page);
    try {
      const projectId = await page.evaluate(() => state.contextHub.projects.find(project => project.title === 'Synthetic project').id);
      await page.evaluate(projectId => openContextRoomNotebook(null, { directory: 'docs', projectId }), projectId);
      await expect(page.getByRole('dialog', { name: 'Notebook in this folder', exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('INPUT');
      expect(f.errors).toEqual([]);
    } finally { await f.close(); }
  });
});

test('@notebook export offers PNG and PDF downloads', async ({ page }) => {
  const f = await fixture(page);
  try {
    const notebook = await open(page); await draw(page);
    const format = notebook.getByRole('combobox', { name: 'Notebook export format' });
    const exported = async value => { await format.selectOption(value); const pending = page.waitForEvent('download'); await notebook.getByRole('button', { name: 'Export', exact: true }).click(); const download = await pending; return { name: download.suggestedFilename(), bytes: fs.readFileSync(await download.path()) }; };
    const png = await exported('png'); expect(png.name).toBe('Sketch.png'); expect(png.bytes.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const pdf = await exported('pdf'); expect(pdf.name).toBe('Sketch.pdf'); expect(pdf.bytes.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4');
    const text = pdf.bytes.toString('latin1'); expect(text).toContain('/Filter /DCTDecode'); expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test('@smoke @notebook the toolbars wrap at 800 px and scroll with a visible cue at 390 px', async ({ page }) => {
  const f = await fixture(page);
  try {
    for (const width of [800, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const dialog = await open(page);
      const bars = await dialog.locator('.notebook-toolbar').evaluateAll((toolbars) => toolbars.map((toolbar) => {
        const style = getComputedStyle(toolbar), scrolls = toolbar.scrollWidth > toolbar.clientWidth + 1;
        const outside = [...toolbar.children].filter((node) => node.getClientRects().length && node.getBoundingClientRect().right > innerWidth + 1).length;
        return { scrolls, cue: (style.maskImage || style.webkitMaskImage || 'none') !== 'none', outside: scrolls ? 0 : outside };
      }));
      for (const bar of bars) {
        expect(bar.outside, `width ${width}`).toBe(0);
        if (width === 800) expect(bar.scrolls, 'wraps at 800').toBe(false);
        else if (bar.scrolls) expect(bar.cue, 'cue when clipped at 390').toBe(true);
      }
      // An open notebook polls the Mac every 900 ms; closing it stops that loop, then no request is left to cut.
      await dialog.getByRole('button', { name: 'Close notebook', exact: true }).click(); await expect(dialog).toHaveCount(0);
      await waitForQuiet(page);
      await page.reload(); await page.waitForFunction(() => typeof openContextRoomNotebook === 'function' && Boolean(state.ownerMutationNonce && state.projectId));
    }
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test('@smoke @notebook the retry button says Sync now when the Mac confirmed and Reconnect when it did not', async ({ page }) => {
  const f = await fixture(page);
  try {
    const dialog = await open(page);
    await expect(dialog.getByRole('button', { name: 'Sync now', exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Reconnect', exact: true })).toHaveCount(0);
    await page.context().setOffline(true); await draw(page);
    await expect(dialog.locator('[role=status]')).toContainText('Saved locally');
    await expect(dialog.getByRole('button', { name: 'Reconnect', exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Sync now', exact: true })).toHaveCount(0);
  } finally { await f.close(); }
});
