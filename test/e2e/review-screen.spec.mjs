import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { assistantFixture } from '../fixtures/assistant.mjs';
import { writeDocReviewDecision } from '../../src/context_room.mjs';

// R-revue (2026-11-30): the review screen has one place to decide a whole file (the file card
// with Accept and Reject), « OK / x » on each changed block, no « Accept all / Reject all » on top,
// and the changed document reads as rendered Markdown. Each test owns its project: it may decide.
const BASE = '# Other document\n\nIndependent human content.\n';
const AGENT = '# Other document\n\nA new first line.\n\nIndependent human content.\n\n## New part\n\nRun **make up** first.\n';

// docs/Other.md has an accepted version; then an agent rewrites it (or writes a new file).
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

test('a changed doc in review reads as rendered Markdown, with OK / x on each block', async ({ page }) => {
  const f = await assistantFixture();
  try {
    await openReview(page, f, AGENT);
    const doc = page.locator('.external-review-doc.review-rendered');
    // Rendered: the reading font, no Markdown signs on a new line, bold shown as bold.
    expect(await doc.evaluate((node) => getComputedStyle(node).fontFamily)).toMatch(/^Inter,/);
    const heading = doc.locator('.external-review-line.add', { hasText: 'New part' });
    await expect(heading).toBeVisible();
    expect(await heading.evaluate((node) => node.innerText.trim())).toBe('New part');
    const bold = doc.locator('.external-review-line.add strong', { hasText: 'make up' });
    await expect(bold).toBeVisible();
    expect(await bold.evaluate((node) => node.closest('.external-review-line').innerText.trim())).toBe('Run make up first.');

    // The top bar says what is left. It decides nothing.
    const top = page.locator('.external-review-actions');
    await expect(top).toContainText('2 changes left');
    const jump = top.getByRole('button', { name: '2 changes left. Jump to the first change' });
    await jump.click();
    await expect(doc.locator('.external-review-block.pending').first()).toHaveClass(/attention/);
    await expect(page.locator('[data-external-review-all]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^(Accept|Reject) all$/ })).toHaveCount(0);

    // One « OK / x » pair per changed block: reject the first block, accept the second.
    const controls = page.locator('.external-review-block.pending .external-review-block-controls');
    await expect(controls).toHaveCount(2);
    for (const button of await controls.first().locator('button').all()) {
      const box = await button.boundingBox();
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(32);
    }
    await controls.first().locator('[data-external-block-decision="reject"]').click();
    await expect(top).toContainText('1 change left');
    await page.locator('.external-review-block.pending [data-external-block-decision="accept"]').click();
    const kept = '# Other document\n\nIndependent human content.\n\n## New part\n\nRun **make up** first.\n';
    await expect.poll(() => fs.readFileSync(path.join(f.root, 'docs/Other.md'), 'utf8'), { timeout: 30_000 }).toBe(kept);
    await expect.poll(() => inQueue(page), { timeout: 30_000 }).toBe(false);
  } finally { try { if (!page.isClosed()) await page.goto('about:blank'); } finally { await f.close(); } }
});

test('@daily Reject in the file card brings back the accepted text and says so', async ({ page }) => {
  const f = await assistantFixture();
  try {
    await openReview(page, f, AGENT);
    const bar = page.locator('#reviewFlowBar');
    await expect(bar).toBeVisible();
    await expect(bar).toContainText('This file changed');
    await expect(bar.locator('[data-review-flow]')).toHaveText(['Accept A', 'Reject R', 'Later L']);
    const reject = bar.locator('[data-review-flow="reject"]');
    expect((await reject.boundingBox()).height).toBeGreaterThanOrEqual(44);
    // The card never covers the last lines of the document.
    const card = await bar.boundingBox();
    const { bottom, right } = await page.locator('.review-workspace').evaluate((node) => {
      const style = getComputedStyle(node);
      return { bottom: parseFloat(style.paddingBottom), right: parseFloat(style.paddingRight) };
    });
    if (await bar.evaluate((node) => node.classList.contains('review-side'))) {
      expect(right).toBeGreaterThanOrEqual(card.width - 1);
      const file = await page.locator('.file-panel').boundingBox();
      expect(file.x + file.width).toBeLessThanOrEqual(card.x + 1);
    } else {
      expect(bottom).toBeGreaterThanOrEqual(card.height);
    }

    await reject.click();
    await expect.poll(() => fs.readFileSync(path.join(f.root, 'docs/Other.md'), 'utf8'), { timeout: 30_000 }).toBe(BASE);
    await expect(page.locator('#status')).toHaveText('changes rejected · the accepted text is back', { timeout: 30_000 });
    await expect(bar).toBeHidden();
    await expect.poll(() => inQueue(page), { timeout: 30_000 }).toBe(false);
  } finally { try { if (!page.isClosed()) await page.goto('about:blank'); } finally { await f.close(); } }
});

test('@daily Accept in the file card keeps the new text', async ({ page }) => {
  const f = await assistantFixture();
  try {
    await openReview(page, f, AGENT);
    const bar = page.locator('#reviewFlowBar');
    await bar.locator('[data-review-flow="accept"]').click();
    await expect.poll(() => inQueue(page), { timeout: 30_000 }).toBe(false);
    expect(fs.readFileSync(path.join(f.root, 'docs/Other.md'), 'utf8')).toBe(AGENT);
    await expect(bar).toBeHidden();
  } finally { try { if (!page.isClosed()) await page.goto('about:blank'); } finally { await f.close(); } }
});

// Lot H (2026-11-30): a file never accepted leaves the disk only after a second gesture.
// The second gesture names the file and says where its copy is kept.
const NEW_FILE = '# New note\n\nWritten by an agent.\n';
const backups = (f) => {
  const dir = path.join(f.root, '.context-room/memory-webapp-backups');
  return fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).filter((rel) => String(rel).endsWith('New.md')) : [];
};

test('@daily Reject on a new file asks first; Cancel keeps it, Remove removes it and keeps a copy', async ({ page }) => {
  const f = await assistantFixture();
  try {
    await openReview(page, f, NEW_FILE, 'docs/New.md');
    const bar = page.locator('#reviewFlowBar');
    await expect(bar).toContainText('This file is new · Accept or reject, then edit.');
    const reject = bar.locator('[data-review-flow="reject"]');
    await reject.click();
    const dialog = page.getByRole('dialog', { name: 'Remove New.md?' });
    await expect(dialog).toContainText('A copy is kept in .context-room/memory-webapp-backups/ in this project.');
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    expect(fs.existsSync(path.join(f.root, 'docs/New.md'))).toBe(true);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('#status')).toHaveText('review not saved · docs/New.md kept · nothing removed', { timeout: 30_000 });
    expect(fs.readFileSync(path.join(f.root, 'docs/New.md'), 'utf8')).toBe(NEW_FILE);
    expect(await inQueue(page, 'docs/New.md')).toBe(true);
    expect(backups(f)).toEqual([]);

    await reject.click();
    await page.getByRole('dialog', { name: 'Remove New.md?' }).getByRole('button', { name: 'Remove New.md' }).click();
    await expect.poll(() => fs.existsSync(path.join(f.root, 'docs/New.md')), { timeout: 30_000 }).toBe(false);
    expect(backups(f)).toHaveLength(1);
    await expect(page.locator('#status')).toContainText('copy in .context-room/memory-webapp-backups/', { timeout: 30_000 });
    await expect.poll(() => inQueue(page, 'docs/New.md'), { timeout: 30_000 }).toBe(false);
  } finally { try { if (!page.isClosed()) await page.goto('about:blank'); } finally { await f.close(); } }
});

test('@daily In the flow, R alone does not remove a new file; the second gesture does', async ({ page }) => {
  const f = await assistantFixture();
  try {
    await openReview(page, f, NEW_FILE, 'docs/New.md');
    // A flow of one file: the card answers the keys.
    await page.evaluate(() => {
      reviewFlow = { startedAt: '', items: [{ id: 'new', projectId: state.activeProjectLocationId, path: 'docs/New.md', review: { path: 'docs/New.md' } }], index: 0, results: {}, done: false, busy: false };
      saveReviewFlow();
      return openReviewFlowItem();
    });
    const bar = page.locator('#reviewFlowBar');
    await expect(bar).not.toHaveAttribute('data-solo', /.*/);
    await expect(bar.locator('[data-review-flow="reject"]')).toBeEnabled({ timeout: 30_000 });
    await page.locator('body').focus();
    // A held key sends repeats: they count as one press.
    await page.keyboard.down('r');
    await page.keyboard.down('r');
    await page.keyboard.up('r');
    const dialog = page.getByRole('dialog', { name: 'Remove New.md?' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('r');
    await expect(dialog).toBeVisible();
    expect(fs.existsSync(path.join(f.root, 'docs/New.md'))).toBe(true);
    // Enter on the focused Cancel keeps the file.
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    expect(fs.existsSync(path.join(f.root, 'docs/New.md'))).toBe(true);

    await expect(bar.locator('[data-review-flow="reject"]')).toBeEnabled({ timeout: 30_000 });
    await page.keyboard.press('r');
    await dialog.getByRole('button', { name: 'Remove New.md' }).click();
    await expect.poll(() => fs.existsSync(path.join(f.root, 'docs/New.md')), { timeout: 30_000 }).toBe(false);
    expect(backups(f)).toHaveLength(1);
  } finally { try { if (!page.isClosed()) await page.goto('about:blank'); } finally { await f.close(); } }
});
