import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { assistantFixture } from '../fixtures/assistant.mjs';
import { writeDocReviewDecision } from '../../src/context_room.mjs';

test('accepted HTML runs on demand in an isolated view and rechecks the version on restart', async ({ page }) => {
  const f = await assistantFixture();
  try {
    const file = 'docs/latency.html';
    const source = '<!doctype html><h1>Latency</h1><button>Add a turn</button><output>100</output><p id="checks"></p>' +
      '<script src="/outside.js"></script><script type="module">' +
      'const out = document.querySelector("output");document.querySelector("button").onclick = () => out.value = +out.value + 100;' +
      'const checks = document.querySelector("#checks");try { top.document.title = "unexpected"; } catch { checks.textContent = "isolated"; }' +
      'fetch("/api/health").catch(() => checks.textContent += " offline");</script>';
    fs.writeFileSync(path.join(f.root, file), source);
    writeDocReviewDecision(f.root, file, { status: 'verified' });
    await page.goto(f.url);
    await page.waitForFunction(() => Boolean(state.ownerMutationNonce && state.projectId));
    await page.evaluate(path => selectFile(path), file);
    const preview = page.frameLocator('iframe.html-preview-frame');
    await expect(preview.locator('script')).toHaveCount(0);
    const run = page.getByRole('button', { name: 'Run JavaScript' });
    await run.click();
    const dialog = page.getByRole('dialog', { name: 'Interactive document' });
    const shell = dialog.locator('iframe');
    await expect(shell).toHaveAttribute('sandbox', 'allow-scripts');
    expect(await shell.evaluate(node => node.contentDocument === null)).toBe(true);
    const demo = dialog.frameLocator('iframe').frameLocator('iframe');
    await expect(demo.locator('script[src]')).toHaveCount(0);
    await expect(demo.locator('#checks')).toHaveText('isolated offline');
    await demo.getByRole('button').click();
    await expect(demo.locator('output')).toHaveText('200');
    // A late report can change the provisional mark. Reconcile it without
    // destroying either the reader or the running, isolated view.
    const reconciled = await page.evaluate(() => {
      const mark = document.querySelector('[data-doc-review-banner]');
      if (mark) mark.remove();
      else document.querySelector('.html-preview-shell').insertAdjacentHTML('beforebegin', docReviewBannerMarkup(state.selected));
      renderAfterBackgroundReportPayload();
      return Boolean(document.querySelector('[data-doc-review-banner]')) === docAwaitingReview(state.selected);
    });
    expect(reconciled).toBe(true);
    await expect(dialog).toBeVisible();
    await expect(demo.locator('output')).toHaveText('200');
    await expect(preview.locator('output')).toHaveText('100');
    await dialog.getByRole('button', { name: 'Restart' }).click();
    await expect(demo.locator('output')).toHaveText('100');
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
    await run.click();
    await expect(demo.locator('#checks')).toHaveText('isolated offline');
    // Change the file as Restart checks it. An earlier write can let the
    // filesystem watcher close the dialog before the click reaches the app.
    let rechecked = false;
    await page.route(url => url.pathname === '/api/file' && url.searchParams.get('interactive') === '1'
      && url.searchParams.get('path') === file, async route => {
      fs.writeFileSync(path.join(f.root, file), source.replace('+ 100', '+ 999'));
      rechecked = true;
      await route.continue();
    }, { times: 1 });
    await dialog.getByRole('button', { name: 'Restart' }).click();
    await expect(dialog).toHaveCount(0);
    expect(rechecked).toBe(true);
    await expect(run).toHaveCount(0);
  } finally {
    try { if (!page.isClosed()) await page.goto('about:blank'); } finally { await f.close(); }
  }
});

test('HTML relative file links navigate through Context Room while executable links stay inert', async ({ page }) => {
  const data = JSON.parse(fs.readFileSync(process.env.CONTEXT_ROOM_E2E_FIXTURE, 'utf8'));
  const project = data.projects.atlas;
  fs.writeFileSync(path.join(project.root, 'docs/link-probe.html'), '<!doctype html><html><body><a href="README.md">Open sibling document</a><a href="javascript:alert(1)">Unsafe link</a><script>parent.__unsafeHtmlExecuted=true</script></body></html>');
  await page.goto(`${data.origin}/?hub=1&project=${encodeURIComponent(project.id)}&view=file&file=docs%2Flink-probe.html`);
  const preview = page.frameLocator('iframe.html-preview-frame');
  // This untracked page opens in review. Exercise the final frame's policy
  // after Git has turned the initial preview into the page comparison.
  await page.waitForFunction(() => state.selected === 'docs/link-probe.html' && !state.openingFilePath);
  await expect(preview.getByRole('link', { name: 'Open sibling document' })).toBeVisible();
  await expect(preview.locator('a', { hasText: 'Unsafe link' })).not.toHaveAttribute('href', /./);
  expect(await page.evaluate(() => Boolean(globalThis.__unsafeHtmlExecuted))).toBe(false);
  // Even if an author script escaped sanitization, the frame CSP must deny it.
  await page.locator('iframe.html-preview-frame').evaluate(frame => { const script=frame.contentDocument.createElement('script'); script.textContent='parent.__unsafeHtmlExecuted=true'; frame.contentDocument.body.append(script); });
  expect(await page.evaluate(() => Boolean(globalThis.__unsafeHtmlExecuted))).toBe(false);
  await preview.getByRole('link', { name: 'Open sibling document' }).click();
  await expect.poll(() => page.evaluate(() => state.selected)).toBe('docs/README.md');
  await expect(page.locator('iframe.html-preview-frame')).toHaveCount(0);
});

async function openHtml(page, testInfo, source, sibling) {
  const data = JSON.parse(fs.readFileSync(process.env.CONTEXT_ROOM_E2E_FIXTURE, 'utf8'));
  const project = data.projects.atlas;
  const file = `docs/${sibling ? 'tabs' : 'list'}-${testInfo.project.name}.html`;
  fs.writeFileSync(path.join(project.root, file), source);
  if (sibling) fs.writeFileSync(path.join(project.root, 'docs/destination.html'), sibling);
  await page.goto(`${data.origin}/?hub=1&project=${encodeURIComponent(project.id)}&view=hub`);
  await page.waitForFunction(id => state.activeProjectLocationId === id && !document.body.classList.contains('app-booting'), project.id);
  await page.evaluate(path => selectFile(path), file);
  return page.frameLocator('iframe.html-preview-frame');
}

test('HTML search, intersecting tags and copying only visible code stay local to the preview', async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    window.copies = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => window.copies.push(text) } });
  });
  const doc = await openHtml(page, testInfo, `
    <section data-cr-list>
      <label>Search <input type="search" data-cr-search oninput="parent.unsafe=true"></label>
      <button data-cr-filter="voice">Voice</button><button data-cr-filter="edge">Edge</button>
      <p data-cr-item="voice edge">Réservation</p><p data-cr-item="voice">Reminder</p>
      <p data-cr-item="edge">Voiceover</p><p data-cr-empty hidden>Nothing found</p>
    </section>
    <section data-cr-list><p data-cr-item>Separate list</p></section>
    <code id="cmd">npm <span hidden>hidden </span>test</code><button data-cr-copy="cmd">Copy</button>
    <pre hidden id="secret">Invisible</pre><button data-cr-copy="#secret">Hidden</button>
    <button data-cr-copy="status">Parent</button><script>parent.unsafe=true</script>`);
  const search = doc.getByRole('searchbox');
  await search.fill('RESERVAT');
  await expect(doc.locator('[data-cr-item]:visible')).toHaveText(['Réservation', 'Separate list']);
  await search.fill('');
  await doc.getByText('Voice', { exact: true }).click();
  await expect(doc.locator('[data-cr-item]:visible')).toHaveText(['Réservation', 'Reminder', 'Separate list']);
  await doc.getByText('Edge', { exact: true }).click();
  await expect(doc.locator('[data-cr-item]:visible')).toHaveText(['Réservation', 'Separate list']);
  await search.fill('reminder');
  await expect(doc.getByText('Nothing found')).toBeVisible();
  await doc.getByText('Edge', { exact: true }).click();
  await expect(doc.getByText('Reminder')).toBeVisible();
  await expect(doc.getByText('Nothing found')).toBeHidden();
  await doc.getByText('Copy', { exact: true }).evaluate(button => button.click());
  await doc.getByText('Hidden', { exact: true }).click();
  await doc.getByText('Parent', { exact: true }).click();
  expect(await page.evaluate(() => [window.copies, Boolean(window.unsafe)])).toEqual([[], false]);
  await doc.getByRole('button', { name: 'Copy' }).click();
  expect(await page.evaluate(() => window.copies)).toEqual(['npm test']);
});

test('HTML tabs remember keyboard choices and fragment links reveal sections across documents', async ({ page }, testInfo) => {
  const tabs = `<div data-cr-tabs aria-label="Providers"><button aria-controls="one">One</button><button aria-controls="two">Two</button></div>`;
  const space = '<p>Body</p>'.repeat(48);
  const doc = await openHtml(page, testInfo, `
    <a href="#r%C3%A9sum%C3%A9">Summary</a>
    ${tabs}<section id="one">${space}<h2 id="résumé">Résumé</h2><a href="destination.html#mews">Destination</a></section>
    <section id="two">Second tab</section>`,
    tabs + '<section id="one">First</section><section id="two">' + space + '<details><summary>More</summary><h2 id="mews">Mews</h2></details></section>');
  const first = doc.getByRole('tab', { name: 'One' }), second = doc.getByRole('tab', { name: 'Two' });
  await first.press('ArrowLeft');
  await expect(second).toBeFocused();
  await second.press('Home');
  await expect(first).toHaveAttribute('aria-selected', 'true');
  await first.press('End');
  await expect(second).toHaveAttribute('aria-selected', 'true');
  await page.evaluate(() => renderViewer());
  await expect(second).toHaveAttribute('aria-selected', 'true');
  await doc.getByText('Summary').click();
  await expect(first).toHaveAttribute('aria-selected', 'true');
  await expect(doc.locator('#résumé')).toBeInViewport();
  await doc.getByText('Destination').click();
  await page.waitForFunction(() => state.selected === 'docs/destination.html' && !state.openingFilePath);
  await expect(doc.locator('details')).toHaveAttribute('open', '');
  await expect(second).toHaveAttribute('aria-selected', 'true');
  await expect(doc.locator('#mews')).toBeInViewport();
});
