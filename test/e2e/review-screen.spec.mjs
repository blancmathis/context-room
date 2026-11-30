import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { assistantFixture } from '../fixtures/assistant.mjs';
import { writeDocReviewDecision } from '../../src/context_room.mjs';

// R-revue (2026-11-30): the review screen has one place to decide a whole file (the card at the
// bottom: Accept, Reject), « OK / x » on each changed block, no « Accept all / Reject all » on top,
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
    expect(await doc.evaluate((node) => getComputedStyle(node).fontFamily)).toMatch(/system-ui/);
    const heading = doc.locator('.external-review-line.add', { hasText: 'New part' });
    await expect(heading).toBeVisible();
    expect(await heading.evaluate((node) => node.innerText.trim())).toBe('New part');
    const bold = doc.locator('.external-review-line.add strong', { hasText: 'make up' });
    await expect(bold).toBeVisible();
    expect(await bold.evaluate((node) => node.closest('.external-review-line').innerText.trim())).toBe('Run make up first.');

    // The top bar says what is left. It decides nothing.
    const top = page.locator('.external-review-actions');
    await expect(top).toContainText('2 left');
    await expect(top.locator('[data-external-review-jump="first"]')).toBeVisible();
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
    await expect(top).toContainText('1 left');
    await page.locator('.external-review-block.pending [data-external-block-decision="accept"]').click();
    const kept = '# Other document\n\nIndependent human content.\n\n## New part\n\nRun **make up** first.\n';
    await expect.poll(() => fs.readFileSync(path.join(f.root, 'docs/Other.md'), 'utf8'), { timeout: 30_000 }).toBe(kept);
    await expect.poll(() => inQueue(page), { timeout: 30_000 }).toBe(false);
  } finally { try { if (!page.isClosed()) await page.goto('about:blank'); } finally { await f.close(); } }
});

test('Reject in the bottom card brings back the accepted text and says so', async ({ page }) => {
  const f = await assistantFixture();
  try {
    await openReview(page, f, AGENT);
    const bar = page.locator('#reviewFlowBar');
    await expect(bar).toBeVisible();
    await expect(bar).toContainText('This file changed');
    await expect(bar.locator('[data-review-flow]')).toHaveText(['Accept', 'Reject']);
    const reject = bar.locator('[data-review-flow="reject"]');
    expect((await reject.boundingBox()).height).toBeGreaterThanOrEqual(44);
    // The card never covers the last lines of the document.
    const space = await page.locator('.external-review-doc').evaluate((node) => parseFloat(getComputedStyle(node).paddingBottom));
    expect(space).toBeGreaterThanOrEqual((await bar.boundingBox()).height);

    await reject.click();
    await expect.poll(() => fs.readFileSync(path.join(f.root, 'docs/Other.md'), 'utf8'), { timeout: 30_000 }).toBe(BASE);
    await expect(page.locator('#status')).toHaveText('changes rejected · the accepted text is back', { timeout: 30_000 });
    await expect(bar).toBeHidden();
    await expect.poll(() => inQueue(page), { timeout: 30_000 }).toBe(false);
  } finally { try { if (!page.isClosed()) await page.goto('about:blank'); } finally { await f.close(); } }
});

test('Accept in the bottom card keeps the new text', async ({ page }) => {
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

test('Reject in the bottom card removes a file that was never accepted', async ({ page }) => {
  const f = await assistantFixture();
  try {
    await openReview(page, f, '# New note\n\nWritten by an agent.\n', 'docs/New.md');
    const bar = page.locator('#reviewFlowBar');
    await expect(bar).toContainText('This file is new · Accept keeps it. Reject removes it.');
    await bar.locator('[data-review-flow="reject"]').click();
    await expect.poll(() => fs.existsSync(path.join(f.root, 'docs/New.md')), { timeout: 30_000 }).toBe(false);
    await expect.poll(() => inQueue(page, 'docs/New.md'), { timeout: 30_000 }).toBe(false);
    await expect(bar).toBeHidden();
  } finally { try { if (!page.isClosed()) await page.goto('about:blank'); } finally { await f.close(); } }
});
