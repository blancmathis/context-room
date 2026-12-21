import fs from "node:fs";
import { test, expect } from "@playwright/test";

// Daily-use fixes, lot 2 (A-bugs n° 6, 8, 10, 12, 13, 15, 16, 17, 18 of 2026-11-29). Read-only on the shared fixture.
test.use({ serviceWorkers: "block", viewport: { width: 1440, height: 900 } });

function fixture() {
  const fixturePath = process.env.CONTEXT_ROOM_E2E_FIXTURE;
  if (!fixturePath) throw new Error("Missing Context Room fixture");
  return JSON.parse(fs.readFileSync(fixturePath, "utf8"));
}

async function waitForBoot(page) {
  await expect(page.locator("body")).not.toHaveClass(/app-booting|app-recovery/);
  await expect.poll(async () => JSON.parse(await page.locator("body").getAttribute("data-workspace-diagnostics") || "{}").phase || "").toBe("ready");
}

function watchErrors(page, data) {
  const errors = [];
  page.on("pageerror", (error) => { if (!/due to access control checks/.test(error.message)) errors.push(error.message); });
  page.on("response", (response) => { if (response.status() >= 400 && response.url().startsWith(data.origin)) errors.push(response.status() + " " + response.url()); });
  return errors;
}

const atlasUrl = (data, query = "") => `${data.origin}/?hub=1&project=${encodeURIComponent(data.projects.atlas.id)}${query}`;

test("n° 13: the status line never shows a French word", async ({ page }) => {
  const data = fixture();
  await page.addInitScript(() => {
    window.statusTexts = [];
    new MutationObserver(() => {
      const text = document.querySelector("#status")?.textContent;
      if (text && window.statusTexts.at(-1) !== text) window.statusTexts.push(text);
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  await page.goto(data.origin + "/?hub=1");
  await waitForBoot(page);
  const texts = await page.evaluate(() => window.statusTexts);
  expect(texts.filter((text) => /chargement/i.test(text))).toEqual([]);
  // The loading status exists in English: the app source has no French status text.
  const source = await page.evaluate(async () => (await fetch(document.querySelector("script[src*='app']")?.src || "/assets/app.mjs")).text());
  expect(source).not.toMatch(/setStatus\("chargement/);
});

test("n° 12: the Go to header says how many projects match, not « 1 of 27 projects »", async ({ page }) => {
  const data = fixture();
  const errors = watchErrors(page, data);
  await page.goto(data.origin + "/?hub=1&view=hub");
  await waitForBoot(page);
  await page.keyboard.press("ControlOrMeta+k");
  const search = page.locator("#contextHubProjectPickerSearch");
  await search.fill("atlas");
  const status = page.locator("#contextHubProjectPickerStatus");
  // T-c1 L6 (P2-13): « 2 projects, 12 docs ».
  await expect(status).toContainText(/^\d+ projects?(, \d+ docs?)?/);
  await expect(status).not.toContainText(/ of \d+ projects/);
  expect(errors).toEqual([]);
});

test("n° 15: a doc keeps Settings and Local graph accessible with the sidebar open or closed", async ({ page }) => {
  const data = fixture();
  const errors = watchErrors(page, data);
  await page.goto(atlasUrl(data, "&view=file&file=docs/operations.md"));
  await waitForBoot(page);
  await expect(page.locator("#settingsButton")).toBeVisible();
  await expect(page.locator("aside #settingsButton")).toBeVisible();
  const more = page.locator('.file-menu summary[aria-label="More"]');
  await more.click();
  await expect(page.getByRole("button", { name: "Local graph", exact: true })).toBeVisible();
  await more.click();
  await page.locator("#sidebarToggle").click();
  await expect(page.locator(".workspace-dock #settingsButton")).toBeVisible();
  const graph = page.locator("#graphLocal");
  await expect(graph).toBeVisible({ timeout: 15_000 });
  const icon = await graph.locator("svg").boundingBox();
  const label = await graph.locator("span").boundingBox();
  expect(label.x - (icon.x + icon.width)).toBeGreaterThanOrEqual(4);
  const discuss = page.locator("[data-file-conversation]");
  await expect(discuss).toBeVisible();
  const caret = await page.locator('summary[aria-label="More ways to discuss"]').boundingBox();
  const main = await discuss.boundingBox();
  expect(Math.abs((caret.y + caret.height / 2) - (main.y + main.height / 2))).toBeLessThanOrEqual(3);
  // Settings still opens from the doc page.
  await page.locator("#settingsButton").click();
  await expect(page.locator(".settings-tabs")).toBeVisible();
  expect(errors).toEqual([]);
});

test("n° 16: « All docs » is inset like the other sections; the Documents map shows only when an index orders it", async ({ page }) => {
  const data = fixture();
  const errors = watchErrors(page, data);
  await page.goto(atlasUrl(data, "&view=hub"));
  await waitForBoot(page);
  const docs = page.locator("#projectDocs");
  await expect(docs).toBeVisible({ timeout: 20_000 });
  const box = await docs.boundingBox();
  const firstFolder = docs.locator(".pd-cols summary").first();
  await expect(firstFolder).toBeVisible();
  expect((await firstFolder.boundingBox()).x - box.x).toBeGreaterThanOrEqual(12);
  await page.locator("[data-pp-find]").click();
  const heading = await docs.locator("h2").boundingBox();
  expect(heading.x - box.x).toBeGreaterThanOrEqual(12);
  // Atlas has no docs/index.md: the second list would only repeat « All docs ».
  await expect.poll(() => page.evaluate(() => Boolean(state.docNavigation?.value))).toBe(true);
  await expect(page.locator("#documentsMapPanel")).toBeHidden();
  expect(errors).toEqual([]);
});

test("n° 18: Settings explains where docs are kept without jargon", async ({ page }) => {
  const data = fixture();
  const errors = watchErrors(page, data);
  await page.goto(data.origin + "/?hub=1");
  await waitForBoot(page);
  await page.locator("#settingsButton").click();
  await expect(page.locator(".settings-tabs")).toBeVisible();
  await expect(page.locator("#settingsPage")).toContainText("Where your docs are kept");
  const text = await page.locator("#settingsPage").innerText();
  expect(text).not.toMatch(/canonical documentation|accepted documentation source|Projects and shared contexts/);
  expect(errors).toEqual([]);
});

test("n° 6: the review counts never show a dash while they load", async ({ page }) => {
  const data = fixture();
  await page.addInitScript(() => {
    window.summaryTexts = [];
    new MutationObserver(() => {
      const text = document.querySelector("#reviewSummary")?.textContent || "";
      if (text && window.summaryTexts.at(-1) !== text) window.summaryTexts.push(text);
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  await page.goto(data.origin + "/?hub=1");
  await waitForBoot(page);
  await expect.poll(() => page.evaluate(() => window.summaryTexts.length)).toBeGreaterThan(0);
  const texts = await page.evaluate(() => window.summaryTexts);
  expect(texts.filter((text) => text.includes("—"))).toEqual([]);
});

test("n° 17: at 800 px the project page has no link or folder toggle under 32 px", async ({ page }) => {
  const data = fixture();
  const errors = watchErrors(page, data);
  await page.setViewportSize({ width: 800, height: 900 });
  await page.goto(atlasUrl(data, "&view=hub"));
  await waitForBoot(page);
  await expect(page.locator("#projectDocs")).toBeVisible({ timeout: 20_000 });
  const small = await page.evaluate(() => [...document.querySelectorAll("#projectPage .pp-link, #projectDocs summary")]
    .map((e) => ({ name: e.className + e.textContent.slice(0, 20), box: e.getBoundingClientRect() }))
    .filter((e) => e.box.width && e.box.height && e.box.height < 32).map((e) => e.name + " " + Math.round(e.box.height)));
  expect(small).toEqual([]);
  expect(errors).toEqual([]);
});
