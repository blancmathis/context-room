import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { lotHub } from "./lot-t-hub.mjs";

// T-c1, lot L7 (2026-12-10): fixes from the real trial. A temporary Hub; the real ~/.context-room is never read.

test("@daily All docs lists the docs the review scope leaves out, marked Not watched, and they open", async ({ page }) => {
  const hub = await lotHub();
  try {
    // « Old Trial » watches docs/ only: CONTEXT.md and notes/ are on disk, outside the scope (goalong.ai).
    fs.writeFileSync(path.join(hub.trial.folder, "CONTEXT.md"), "# Trial context\n\nWhat this trial is.\n");
    fs.mkdirSync(path.join(hub.trial.folder, "notes"));
    fs.writeFileSync(path.join(hub.trial.folder, "notes", "ideas.md"), "# Ideas\n");
    fs.mkdirSync(path.join(hub.trial.folder, "node_modules", "pkg"), { recursive: true });
    fs.writeFileSync(path.join(hub.trial.folder, "node_modules", "pkg", "README.md"), "# Vendor\n");
    const failed = [];
    page.on("response", (response) => { if (response.status() >= 400) failed.push(response.status() + " " + response.url()); });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(hub.page(hub.trial.id));
    await expect(page.locator("#projectPageHead h2")).toHaveText("Old Trial", { timeout: 30_000 });
    await expect(page.locator("#projectDocs h2")).toHaveText("All docs · 3 · 2 not watched", { timeout: 30_000 });
    const off = page.locator("#projectDocs [data-pd-open='CONTEXT.md']").locator("xpath=..");
    await expect(off).toContainText("Not watched");
    await expect(page.locator("#projectDocs [data-pd-open='docs/readme.md']").locator("xpath=..")).not.toContainText("Not watched");
    await expect(page.locator("#projectDocs")).not.toContainText("Vendor");
    await page.locator("#projectDocs [data-pd-open='CONTEXT.md']").click();
    await expect(page.getByText("What this trial is.").first()).toBeVisible({ timeout: 30_000 });
    expect(failed).toEqual([]);
  } finally {
    await hub.close();
  }
});

test("@daily an unavailable project sends no read that fails", async ({ page }) => {
  const hub = await lotHub();
  try {
    // A new folder in the same place: the Hub asks to confirm its identity and marks it unavailable.
    fs.renameSync(hub.trial.folder, hub.trial.folder + "-old");
    fs.cpSync(hub.trial.folder + "-old", hub.trial.folder, { recursive: true });
    const failed = [];
    page.on("response", (response) => { if (response.status() >= 400) failed.push(response.status() + " " + response.url()); });
    const errors = [];
    page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(hub.page(hub.trial.id));
    await expect(page.locator("#projectPageHead h2")).toHaveText("Old Trial", { timeout: 30_000 });
    await expect(page.getByText("Project unavailable").first()).toBeVisible();
    await page.waitForTimeout(4000);
    expect(failed).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await hub.close();
  }
});

test("@daily the first read of a new Hub says nothing failed", async ({ page }) => {
  const hub = await lotHub();
  try {
    // The Hub has no snapshot yet: every local project is still being read (localReviewCount null, refreshing).
    await page.route(/\/api\/context-hub(\?.*)?$/, async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      const response = await route.fetch();
      const body = await response.json();
      body.generatedAt = "";
      body.freshness = { ...body.freshness, generatedAt: "", ageMs: null, fresh: false, refreshing: true };
      for (const project of body.projects || []) {
        if (project.mode === "shared") continue;
        project.localReviewCount = null;
        for (const worktree of project.worktrees || []) worktree.localReviewCount = null;
      }
      await route.fulfill({ response, json: body });
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(hub.origin + "/?hub=1&view=hub");
    await expect(page.locator("#reviewQueueHeading")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/projects checked/).first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(3000);
    await expect(page.locator(".review-status-unconfirmed")).toHaveCount(0);
    await expect(page.getByText("could not be inspected")).toHaveCount(0);
  } finally {
    await hub.close();
  }
});
