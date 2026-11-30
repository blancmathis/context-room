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
  await expect(status).toContainText(/\d+ projects? match/);
  await expect(status).not.toContainText(/ of \d+ projects/);
  expect(errors).toEqual([]);
});
