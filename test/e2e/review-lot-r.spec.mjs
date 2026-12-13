import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { assistantFixture } from '../fixtures/assistant.mjs';
import { writeDocReviewDecision } from '../../src/context_room.mjs';

// Lot R (2026-11-30): review in flow. Each test first failed on origin/perso (8ce43d3).
const BASE = '# Other document\n\nIndependent human content.\n';
const AGENT = '# Other document\n\nA new first line.\n\nIndependent human content.\n\n## New part\n\nRun **make up** first.\n';
const NEW_FILE = '# New note\n\nWritten by an agent.\n';

async function openReview(page, f, text, rel = 'docs/Other.md') {
  writeDocReviewDecision(f.root, 'docs/Other.md', { status: 'verified' });
  await page.goto(f.url);
  await page.waitForFunction(() => Boolean(state.ownerMutationNonce && state.projectId));
  fs.writeFileSync(path.join(f.root, rel), text);
  await expect.poll(() => page.evaluate(async (file) => {
    applyBackgroundReportPayload(await api('/api/reports'));
    return Boolean(state.docqa?.queue?.some((item) => item.path === file));
  }, rel), { timeout: 10_000 }).toBe(true);
  await page.evaluate((file) => openContextHubLocalReview({ path: file }), rel);
  await expect(page.locator('.external-review-doc.review-rendered')).toBeVisible({ timeout: 30_000 });
}

const inQueue = (page, rel = 'docs/Other.md') => page.evaluate(async (file) => (await api('/api/docqa')).queue.some((item) => item.path === file), rel);
const close = async (page, f) => { try { if (!page.isClosed()) await page.goto('about:blank'); } finally { await f.close(); } };
const oneFileFlow = (page, rel) => page.evaluate((file) => {
  reviewFlow = { startedAt: 'lot-r', items: [{ id: 'one', projectId: state.activeProjectLocationId, path: file, review: { path: file } }], index: 0, results: {}, done: false, busy: false };
  saveReviewFlow();
  return openReviewFlowItem();
}, rel);

// #1: OK on every block keeps the disk; only the review base is written. An agent write that
// lands before it must not become the accepted version.
test('@daily lot R #1: blocks accepted while an agent writes leave the newer version in To review', async ({ page }) => {
  const f = await assistantFixture();
  try {
    await openReview(page, f, AGENT);
    const NEWER = AGENT + '\nWritten by the agent after the human looked.\n';
    let seen = null;
    await page.route('**/api/docqa/review-baseline', async (route) => {
      seen ??= route.request().postDataJSON();
      fs.writeFileSync(path.join(f.root, 'docs/Other.md'), NEWER);
      await route.continue();
    });
    for (let left = 2; left > 0; left--) {
      await page.locator('.external-review-block.pending [data-external-block-decision="accept"]').first().click();
      if (left > 1) await expect(page.locator('.external-review-actions')).toContainText('1 change left');
    }
    await expect(page.locator('#status')).toContainText('changed before', { timeout: 30_000 });
    expect(typeof seen?.expectedContentHash).toBe('string');
    expect(fs.readFileSync(path.join(f.root, 'docs/Other.md'), 'utf8')).toBe(NEWER);
    await expect.poll(() => inQueue(page), { timeout: 30_000 }).toBe(true);
    await page.unroute('**/api/docqa/review-baseline');
    // The server refuses this path without the version the human saw.
    const refused = await page.evaluate(() => api('/api/docqa/review-baseline', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: 'docs/Other.md', note: 'no hash' }) }).then(() => 'saved', (error) => error.message));
    expect(refused).toContain('expectedContentHash');
    expect(await inQueue(page)).toBe(true);
  } finally { await close(page, f); }
});

// #7: Reject on the card is the whole file, even after OK on a block.
test('@daily lot R #7: Reject on the card after OK on one block brings back the whole accepted text', async ({ page }) => {
  const f = await assistantFixture();
  try {
    await openReview(page, f, AGENT);
    await page.locator('.external-review-block.pending [data-external-block-decision="accept"]').first().click();
    await expect(page.locator('.external-review-actions')).toContainText('1 change left');
    await page.locator('#reviewFlowBar [data-review-flow="reject"]').click();
    await expect.poll(() => fs.readFileSync(path.join(f.root, 'docs/Other.md'), 'utf8'), { timeout: 30_000 }).toBe(BASE);
    await expect(page.locator('#status')).toHaveText('changes rejected · the accepted text is back', { timeout: 30_000 });
    await expect.poll(() => inQueue(page), { timeout: 30_000 }).toBe(false);
  } finally { await close(page, f); }
});

test('@daily lot R #7: x on one block then Accept on the card keeps that refusal', async ({ page }) => {
  const f = await assistantFixture();
  try {
    await openReview(page, f, AGENT);
    await page.locator('.external-review-block.pending [data-external-block-decision="reject"]').first().click();
    await expect(page.locator('.external-review-actions')).toContainText('1 change left');
    await page.locator('#reviewFlowBar [data-review-flow="accept"]').click();
    const kept = '# Other document\n\nIndependent human content.\n\n## New part\n\nRun **make up** first.\n';
    await expect.poll(() => fs.readFileSync(path.join(f.root, 'docs/Other.md'), 'utf8'), { timeout: 30_000 }).toBe(kept);
  } finally { await close(page, f); }
});

// G2#4: x on the last block of a new file opens « Remove »; A/R/L/P do nothing behind it.
test('@daily lot R: A/R/L/P do nothing while a dialog is open', async ({ page }) => {
  const f = await assistantFixture();
  try {
    await openReview(page, f, NEW_FILE, 'docs/New.md');
    await oneFileFlow(page, 'docs/New.md');
    const bar = page.locator('#reviewFlowBar');
    await expect(bar.locator('[data-review-flow="reject"]')).toBeEnabled({ timeout: 30_000 });
    await page.locator('.external-review-block.pending [data-external-block-decision="reject"]').click();
    const dialog = page.getByRole('dialog', { name: 'Remove New.md?' });
    await expect(dialog).toBeVisible();
    for (const key of ['l', 'p', 'a', 'r']) await page.keyboard.press(key);
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(() => ({ index: reviewFlow.index, done: Boolean(reviewFlow.done) }))).toEqual({ index: 0, done: false });
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    expect(fs.existsSync(path.join(f.root, 'docs/New.md'))).toBe(true);
    await expect(bar.locator('[data-review-flow="reject"]')).toBeEnabled({ timeout: 30_000 });
    await page.locator('body').focus();
    await page.keyboard.press('l');
    await expect.poll(() => page.evaluate(() => reviewFlow.index)).toBe(1);
  } finally { await close(page, f); }
});

// G2#3: in a flow, the card is the only navigation; « Next review » on top is gone.
test('@daily lot R: no « Next review » on top during a flow', async ({ page }) => {
  const f = await assistantFixture();
  try {
    await openReview(page, f, AGENT);
    fs.writeFileSync(path.join(f.root, 'docs/Original.md'), '# Original document\n\nChanged by an agent.\n');
    writeDocReviewDecision(f.root, 'docs/Original.md', { status: 'verified' });
    fs.writeFileSync(path.join(f.root, 'docs/Original.md'), '# Original document\n\nChanged again.\n');
    await expect.poll(() => page.evaluate(async () => {
      applyBackgroundReportPayload(await api('/api/reports'));
      return state.docqa?.queue?.length || 0;
    }), { timeout: 10_000 }).toBeGreaterThan(1);
    await page.evaluate(() => { renderViewer(); updateHeader(); });
    await expect(page.locator('[data-next-review]')).toHaveCount(1);
    await oneFileFlow(page, 'docs/Other.md');
    await expect(page.locator('#reviewFlowBar [data-review-flow="later"]')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('[data-next-review]')).toHaveCount(0);
  } finally { await close(page, f); }
});

// G2#10 and G2#6: the summary counts files without a decision; an error stays with its file.
test('@daily lot R: summary after Previous, and errors kept per file and project', async ({ page }) => {
  const f = await assistantFixture();
  try {
    await page.goto(f.url);
    await page.waitForFunction(() => Boolean(state.ownerMutationNonce && state.projectId));
    const out = await page.evaluate(() => {
      const item = (id, projectId, projectTitle) => ({ id, projectId, projectTitle, path: 'docs/a.md', review: { path: 'docs/a.md' } });
      reviewFlow = { startedAt: 's', items: [item('x', 'p1', 'Alpha'), item('y', 'p2', 'Beta'), item('z', 'p1', 'Alpha')], index: 1, results: { x: 'accepted', y: 'accepted' }, done: true, stopped: true, busy: false };
      renderReviewFlowPanel();
      const summary = el('reviewFlowPanel').innerText;
      reviewFlow.done = false;
      reviewFlow.results = { x: 'saving', y: 'saving' };
      settleReviewFlowDecision({ requestId: 'r1', flowStartedAt: 's', itemId: 'x', projectId: 'p1', path: 'docs/a.md', status: 'verified' }, 'disk full');
      settleReviewFlowDecision({ requestId: 'r2', flowStartedAt: 's', itemId: 'y', projectId: 'p2', path: 'docs/a.md', status: 'verified' }, '');
      const failures = reviewFlow.failures;
      reviewFlow = null; saveReviewFlow();
      return { summary, failures };
    });
    expect(out.summary).toContain('2 accepted');
    expect(out.summary).toContain('1 not reached');
    expect(out.failures).toHaveLength(1);
    expect(out.failures[0]).toMatchObject({ itemId: 'x', path: 'docs/a.md', project: 'Alpha', message: 'disk full' });
  } finally { await close(page, f); }
});
