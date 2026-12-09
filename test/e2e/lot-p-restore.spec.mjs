import { test, expect } from "@playwright/test";
import { listWatchRemovals, readMemoryWebappSettings, removeWatchedPathByAgent } from "../../src/context_room.mjs";
import { lotHub } from "./lot-t-hub.mjs";

// Lot P (2026-12-01, Mathis question 9 = A): an agent took a folder out of review. The home page and the project page
// show a « Restore » notice; one press puts the folder back under review. Each test runs on its own temporary Hub.
test.use({ serviceWorkers: "block", viewport: { width: 1280, height: 800 } });

test("@daily a folder an agent took out of review shows Restore on the home page and the project page; Restore puts it back", async ({ page }) => {
  const hub = await lotHub();
  try {
    removeWatchedPathByAgent(hub.notes.folder, "docs/", { actor: "Codex" });
    await page.goto(hub.origin + "/?hub=1&view=hub&explorer=collapsed");
    const home = page.locator("#homeWatchRemovals");
    await expect(home).toContainText("docs/ left review in Field Notes · Codex", { timeout: 30_000 });
    await expect(home).toContainText("Agents can change it without your review.");
    // The changes that already waited stay in To review: the notice counts them.
    await expect(home).toContainText(/\d+ changes still wait for review/);
    const restoreHome = home.getByRole("button", { name: "Restore review of docs/" });
    expect((await restoreHome.boundingBox()).height).toBeGreaterThanOrEqual(44);

    // The same notice on the project page, under its header.
    await page.goto(hub.page(hub.notes.id));
    await expect(page.locator("#projectPageHead h2")).toHaveText("Field Notes", { timeout: 30_000 });
    const notice = page.locator("#projectWatchRemovals");
    await expect(notice).toContainText("docs/ left review · Codex", { timeout: 30_000 });
    // T-c1 F3: one notice on the screen, and it leaves at once (the Hub answers late on purpose).
    await expect(page.locator(".wr-box p")).toHaveCount(1);
    await page.route(/\/api\/context-hub(\/(review-queue|refresh|attention))?(\?|$)/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 5000));
      await route.continue().catch(() => {});
    });
    await notice.getByRole("button", { name: "Restore review of docs/" }).click();
    await expect(page.locator("#status")).toContainText("docs/ is under review again");
    await expect(page.locator(".wr-box")).toHaveCount(0, { timeout: 3_000 });
    await page.waitForTimeout(1500);
    await expect(page.locator(".wr-box")).toHaveCount(0);
    await page.unroute(/context-hub/);
    expect(readMemoryWebappSettings(hub.notes.folder).watchAllow).toContain("docs/");
    expect(listWatchRemovals(hub.notes.folder)).toEqual([]);

    // Back home, the notice is gone after the Hub snapshot.
    await page.goto(hub.origin + "/?hub=1&view=hub&explorer=collapsed");
    await expect(page.locator("#contextHubHomeProjectList")).toContainText("Field Notes", { timeout: 30_000 });
    await expect(page.locator("#homeWatchRemovals")).toHaveCount(0);
  } finally {
    await hub.close();
  }
});
