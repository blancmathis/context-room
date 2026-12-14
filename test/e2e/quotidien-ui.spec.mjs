import fs from "node:fs";
import { test, expect } from "@playwright/test";

// Daily-use fixes (A-bugs n° 1, 5, 6, 9 of 2026-11-29). Read-only on the shared fixture: nothing is accepted here.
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
const params = (page) => Object.fromEntries(["project", "view", "file"].map((key) => [key, new URL(page.url()).searchParams.get(key)]));

test("@daily n° 1: Back and Forward step through home, project and doc, with one workspace id", async ({ page }) => {
  const data = fixture();
  const errors = watchErrors(page, data);
  await page.goto(data.origin + "/?hub=1");
  await waitForBoot(page);
  const workspace = () => new URL(page.url()).searchParams.get("workspace");
  const id = workspace();
  await page.locator("#reviewQueue").getByRole("button", { name: /^Open project / }).first().click();
  await expect(page.locator("#projectPageHead h2")).toBeVisible();
  await expect.poll(() => params(page).project).toBeTruthy();
  const project = params(page);
  await page.locator('a.global-project-tree-entry[href*="AGENTS.md"]').first().click();
  await expect.poll(() => params(page).file).toBe("AGENTS.md");

  await page.goBack();
  await expect.poll(() => params(page)).toEqual(project);
  await expect(page.locator("#projectPageHead h2")).toBeVisible();
  await page.goBack();
  await expect.poll(() => params(page).project).toBe(null);
  await page.goForward();
  await expect.poll(() => params(page)).toEqual(project);
  await page.goForward();
  await expect.poll(() => params(page).file).toBe("AGENTS.md");
  expect(workspace()).toBe(id);
  await page.reload();
  await waitForBoot(page);
  expect(workspace()).toBe(id);
  expect(errors).toEqual([]);
});

test("@daily n° 5: a doc waiting for review shows the review card by URL, after a reload and never Mark verified", async ({ page }) => {
  const data = fixture();
  const errors = watchErrors(page, data);
  await page.goto(atlasUrl(data, "&view=file&file=AGENTS.md"));
  await waitForBoot(page);
  // T-c1 P1-6: one card at the bottom, the same as in the flow (no banner with its own buttons).
  const card = page.locator("#reviewFlowBar");
  await expect(card.locator('[data-review-flow="accept"]')).toBeVisible({ timeout: 15_000 });
  await expect(card.locator('[data-review-flow="later"]')).toBeVisible();
  await expect(page.locator("[data-doc-review]")).toHaveCount(0);
  await page.reload();
  await waitForBoot(page);
  await expect(card.locator('[data-review-flow="accept"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Mark verified" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("n° 6: a project page says « Checking… », never « Nothing to review », before its count is known", async ({ page }) => {
  const data = fixture();
  const errors = watchErrors(page, data);
  // Every text the count shows, from the first paint.
  await page.addInitScript(() => {
    window.ppCounts = [];
    new MutationObserver(() => {
      const text = document.querySelector("#projectPageHead .pp-count")?.textContent;
      if (text && window.ppCounts.at(-1) !== text) window.ppCounts.push(text);
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  await page.goto(atlasUrl(data, "&view=hub"));
  await waitForBoot(page);
  await expect(page.locator("#projectPageHead .pp-count")).toHaveText(/^\d+ to review$/, { timeout: 30_000 });
  const counts = await page.evaluate(() => window.ppCounts);
  expect(counts.filter((text) => text === "Nothing to review")).toEqual([]);
  // A new project has no count until its first scan (the Hub sends null): « Checking… », not « Nothing to review ».
  // A late snapshot can bring the count back, so set it again each try.
  await expect.poll(() => page.evaluate(async () => {
    const project = state.contextHub.projects.find((item) => item.projectKey === state.globalExplorerProjectKey);
    Object.assign(project, { localReviewCount: null, sharedProposalCount: 0 });
    state.contextHub.items = state.contextHub.items.filter((item) => contextHubProjectForItem(item)?.projectKey !== project.projectKey);
    state.contextHub.workingDrafts = [];
    syncProjectPage();
    await new Promise((resolve) => setTimeout(resolve, 300));
    return document.querySelector("#projectPageHead .pp-count")?.textContent;
  })).toBe("Checking…");
  expect(errors).toEqual([]);
});

test("n° 9: the review hint in the top bar ends when the doc no longer waits for review", async ({ page }) => {
  const data = fixture();
  const errors = watchErrors(page, data);
  await page.goto(atlasUrl(data, "&view=file&file=AGENTS.md"));
  await waitForBoot(page);
  await expect(page.locator("#reviewFlowBar [data-review-flow=\"accept\"]")).toBeVisible({ timeout: 15_000 });
  // While the doc waits, the hint stays; once its queue entry is gone (accepted elsewhere), the next refresh clears it.
  const status = page.locator("#status");
  await page.evaluate(() => { setStatus("no changed lines here · accept the file to close its review"); refreshDocReviewBanner(); });
  await expect(status).toHaveText("no changed lines here · accept the file to close its review");
  await page.evaluate(() => {
    state.docqa = { ...state.docqa, queue: (state.docqa?.queue || []).filter((item) => item.path !== "AGENTS.md") };
    refreshDocReviewBanner();
  });
  await expect(status).toHaveText("");
  await expect(page.locator("[data-doc-review-banner]")).toHaveCount(0);
  await expect(page.locator("#reviewFlowBar")).toBeHidden();
  expect(errors).toEqual([]);
});
