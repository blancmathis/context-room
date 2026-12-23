import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { test, expect } from '@playwright/test';
import { initializeContextRoomProject, readReviewBaseFile, writeDocReviewDecision } from '../../src/context_room.mjs';
import { registerContextHubProject, unregisterContextHubProject } from '../../src/context_hub.mjs';

function fixture() {
  const fixturePath = process.env.CONTEXT_ROOM_E2E_FIXTURE;
  if (!fixturePath) throw new Error('Missing Context Room UX fixture');
  return JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
}

test('@smoke an acceptance can be undone from Recent decisions and the file goes back to review', async ({ page }, testInfo) => {
  const data = fixture();
  const root = path.join(data.base, `Undo-${testInfo.project.name}-${testInfo.repeatEachIndex}-${testInfo.retry}`);
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'README.md'), '# Undo\n', 'utf8');
  const git = (args) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });
  git(['init', '--initial-branch=main']);
  git(['config', 'user.email', 'undo@example.test']);
  git(['config', 'user.name', 'Undo Test']);
  initializeContextRoomProject(root, { title: `Undo ${testInfo.project.name}`, allowedPaths: ['docs/'], watchAllow: ['docs/'] });
  git(['add', '.']);
  git(['commit', '-m', 'Initial']);
  fs.appendFileSync(path.join(root, 'docs', 'README.md'), '\nAccepted from the queue.\n', 'utf8');
  writeDocReviewDecision(root, 'docs/README.md', { status: 'verified', receiptSource: 'hub-queue' });
  registerContextHubProject(root, { title: `Undo ${testInfo.project.name}` });

  try {
    await page.goto(`${data.origin}/?hub=1&view=hub`);
    const panel = page.locator('#reviewHistoryPanel');
    await expect(panel).toBeVisible({ timeout: 30_000 });
    await panel.locator('summary').click();
    const row = panel.locator('li', { hasText: `Undo ${testInfo.project.name}` }).filter({ hasText: 'Accepted' });
    // A finished review flow counted this acceptance; after the undo it must not.
    await page.evaluate((title) => {
      const receipt = state.reviewHistory.find((entry) => entry.projectTitle === title && entry.path === 'docs/README.md');
      reviewFlow = {
        startedAt: new Date().toISOString(), done: true, busy: false, index: 2, results: { undone: 'accepted', other: 'later' },
        items: [
          { id: 'undone', projectId: receipt.projectId, path: 'docs/README.md', review: { path: 'docs/README.md' }, lever: 'docs' },
          { id: 'other', projectId: 'another-project', path: 'docs/README.md', review: { path: 'docs/README.md' }, lever: 'docs' },
        ],
      };
      saveReviewFlow();
      renderReviewFlowPanel();
    }, `Undo ${testInfo.project.name}`);
    await expect(page.locator('#reviewFlowPanel')).toContainText('1 accepted');
    await row.getByRole('button', { name: 'Undo this acceptance' }).click();
    const dialog = page.getByRole('dialog', { name: 'Undo this acceptance?' });
    await expect(dialog).toContainText('The file is not restored');
    await dialog.getByRole('button', { name: 'Undo acceptance' }).click();
    await expect(panel.locator('li', { hasText: `Undo ${testInfo.project.name}` }).first()).toContainText('Acceptance undone', { timeout: 30_000 });
    await expect(row.getByRole('button', { name: 'Undo this acceptance' })).toHaveCount(0);
    // The file is back in review: the flow summary no longer counts it as accepted.
    await expect(page.locator('#reviewFlowPanel')).toContainText('0 accepted · 0 rejected · 1 later');
    expect(await page.evaluate(() => reviewFlow.items.map((item) => item.id))).toEqual(['other']);
    expect(fs.readFileSync(path.join(root, 'docs', 'README.md'), 'utf8')).toContain('Accepted from the queue.');
  } finally {
    unregisterContextHubProject(root);
  }
});

// The review page sends the review base before the decision: Undo goes back to what was there before both.
test('@smoke a changed file accepted in the review goes back to review with the same change', async ({ page }, testInfo) => {
  const data = fixture(), title = `Undo review ${testInfo.project.name}`, file = 'docs/Guide.md';
  const root = path.join(data.base, `Undo-review-${testInfo.project.name}-${testInfo.repeatEachIndex}-${testInfo.retry}`), full = path.join(root, file);
  const accepted = '# Guide\n\nThe accepted text.\n', changed = '# Guide\n\nThe accepted text.\n\nWritten by an agent.\n';
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, accepted, 'utf8');
  initializeContextRoomProject(root, { title, allowedPaths: ['docs/'], watchAllow: ['docs/'] });
  writeDocReviewDecision(root, file, { status: 'verified' });
  fs.writeFileSync(full, changed, 'utf8');
  const project = registerContextHubProject(root, { title });
  const sent = [];
  page.on('request', (request) => { const name = new URL(request.url()).pathname; if (request.method() === 'POST' && /review-baseline$|docqa\/review$/.test(name)) sent.push(name.split('/').pop()); });
  try {
    await page.goto(`${data.origin}/?hub=1&project=${encodeURIComponent(project.id)}&view=file&file=${encodeURIComponent(file)}`);
    await expect(page.locator('.external-review-doc.review-rendered')).toBeVisible({ timeout: 30_000 });
    await page.locator('#reviewFlowBar [data-review-flow="accept"]').click();
    await expect.poll(() => sent, { timeout: 30_000 }).toEqual(['review-baseline', 'review']);
    await expect.poll(() => readReviewBaseFile(root, file, { readOnly: true }).baseContent, { timeout: 30_000 }).toBe(changed);
    await page.goto(`${data.origin}/?hub=1&view=hub`);
    const panel = page.locator('#reviewHistoryPanel');
    await expect(panel).toBeVisible({ timeout: 30_000 });
    await panel.locator('summary').click();
    await panel.locator('li', { hasText: title }).filter({ hasText: 'Accepted' }).getByRole('button', { name: 'Undo this acceptance' }).click();
    await page.getByRole('dialog', { name: 'Undo this acceptance?' }).getByRole('button', { name: 'Undo acceptance' }).click();
    await expect(panel.locator('li', { hasText: title }).first()).toContainText('Acceptance undone', { timeout: 30_000 });
    expect(readReviewBaseFile(root, file, { readOnly: true })).toMatchObject({ baseContent: accepted, changeKind: 'modified' });
    expect(fs.readFileSync(full, 'utf8')).toBe(changed);
    await page.goto(`${data.origin}/?hub=1&project=${encodeURIComponent(project.id)}&view=file&file=${encodeURIComponent(file)}`);
    await expect(page.locator('.external-review-block.pending')).toHaveCount(1, { timeout: 30_000 });
    await expect(page.locator('.external-review-block.pending')).toContainText('Written by an agent.');
  } finally {
    unregisterContextHubProject(root);
  }
});
