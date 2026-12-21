import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { test, expect } from "@playwright/test";
import { lotHub } from "./lot-t-hub.mjs";
import { assistantFixture } from "../fixtures/assistant.mjs";
import { initializeContextRoomProject, writeDocReviewDecision } from "../../src/context_room.mjs";
import { registerContextHubProject } from "../../src/context_hub.mjs";
import { setCliProjectsHidden } from "../../src/agent_cli.mjs";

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
    await expect(page.getByText(/projects? being checked/).first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(3000);
    await expect(page.locator(".review-status-unconfirmed")).toHaveCount(0);
    await expect(page.getByText("could not be inspected")).toHaveCount(0);
  } finally {
    await hub.close();
  }
});

test("the review screen says nothing is saving before a gesture, and not after the last block is saved", async ({ page }) => {
  const f = await assistantFixture();
  try {
    writeDocReviewDecision(f.root, "docs/Other.md", { status: "verified" });
    await page.goto(f.url);
    await page.waitForFunction(() => Boolean(state.ownerMutationNonce && state.projectId));
    fs.writeFileSync(path.join(f.root, "docs/Other.md"), "# Other document\n\nA new first line.\n\nIndependent human content.\n\n## New part\n\nRun make up first.\n");
    await expect.poll(() => page.evaluate(async () => {
      applyBackgroundReportPayload(await api("/api/reports"));
      return Boolean(state.docqa?.queue?.some((item) => item.path === "docs/Other.md"));
    }), { timeout: 10_000 }).toBe(true);
    await page.evaluate(() => openContextHubLocalReview({ path: "docs/Other.md" }));
    await expect(page.locator(".external-review-doc.review-rendered")).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(1500);
    await expect(page.locator("#status")).not.toContainText("saving");
    const controls = page.locator(".external-review-block.pending .external-review-block-controls");
    await controls.first().locator("[data-external-block-decision='accept']").click();
    await expect(page.locator(".external-review-block.pending")).toHaveCount(1, { timeout: 15_000 });
    await page.waitForTimeout(2500);
    await expect(page.locator("#status")).not.toContainText("saving");
    await expect(page.getByText("saving...", { exact: true })).toHaveCount(0);
    await page.locator(".external-review-block.pending [data-external-block-decision='accept']").click();
    await expect.poll(() => page.evaluate(async () => (await api("/api/docqa")).queue.some((item) => item.path === "docs/Other.md")), { timeout: 30_000 }).toBe(false);
    await page.waitForTimeout(1500);
    await expect(page.locator("#status")).not.toContainText("saving");
  } finally { try { if (!page.isClosed()) await page.goto("about:blank"); } finally { await f.close(); } }
});

test("@daily L10 a doc an agent takes out of review is « Not watched » in All docs too", async ({ page }) => {
  test.setTimeout(120_000);
  const hub = await lotHub();
  try {
    const cli = path.resolve(import.meta.dirname, "../../bin/context-room.mjs");
    // As in the trial (verbe): the first init put README.md in the scope and watched it on its own; then the agent takes it out.
    const folder = path.join(path.dirname(hub.notes.folder), "Verbe");
    fs.mkdirSync(path.join(folder, "docs"), { recursive: true });
    fs.writeFileSync(path.join(folder, "README.md"), "# Verbe\n");
    fs.writeFileSync(path.join(folder, "docs", "guide.md"), "# Guide\n");
    initializeContextRoomProject(folder, { title: "Verbe", allowedPaths: ["docs/", "README.md"], watchAllow: ["docs/", "README.md"] });
    const id = registerContextHubProject(folder, { title: "Verbe" }).id;
    execFileSync(process.execPath, [cli, "watch", "set", "README.md", "--mode", "off", "--root", folder], { env: process.env, stdio: "pipe" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(hub.page(id));
    await expect(page.locator("#projectDocs [data-pd-open='README.md']").locator("xpath=..")).toContainText("Not watched", { timeout: 30_000 });
    await expect(page.locator("#projectDocs [data-pd-open='docs/guide.md']").locator("xpath=..")).not.toContainText("Not watched");
    await expect(page.locator("#projectDocs h2")).toContainText("1 not watched");
  } finally {
    await hub.close();
  }
});

test("@daily a project page whose folder comes back shows its count again without a click", async ({ page }) => {
  test.setTimeout(120_000);
  const hub = await lotHub();
  try {
    await page.goto(hub.page(hub.notes.id));
    const head = page.locator("#projectPageHead");
    await expect(head).toContainText("4 to review", { timeout: 30_000 });
    await page.waitForTimeout(3000);
    const moved = hub.notes.folder + " moved";
    fs.renameSync(hub.notes.folder, moved);
    await expect(page.locator("#projectGone")).toContainText("Folder not found", { timeout: 30_000 });
    await page.waitForTimeout(2000);
    fs.renameSync(moved, hub.notes.folder);
    await expect(head).toContainText("4 to review", { timeout: 20_000 });
    await expect(page.locator("#projectGone")).toBeHidden();
  } finally {
    await hub.close();
  }
});

test("@daily L10 a project archived on a disk that is not there says « Folder not found », never « Nothing to review »", async ({ page }) => {
  test.setTimeout(120_000);
  const hub = await lotHub();
  try {
    await page.goto(hub.page(hub.notes.id));
    const head = page.locator("#projectPageHead");
    await expect(head).toContainText("4 to review", { timeout: 30_000 });
    await page.waitForTimeout(3000);
    // The folder goes to an archive disk; a link to it stays, and the disk is unplugged.
    const archived = hub.notes.folder + " archived";
    fs.renameSync(hub.notes.folder, archived);
    fs.symlinkSync(path.join(path.dirname(hub.notes.folder), "unplugged-disk", "notes"), hub.notes.folder);
    try {
      await expect(page.locator("#projectGone")).toContainText("Folder not found", { timeout: 30_000 });
      await expect(head).not.toContainText("Nothing to review");
    } finally {
      fs.unlinkSync(hub.notes.folder);
      fs.renameSync(archived, hub.notes.folder);
    }
  } finally {
    await hub.close();
  }
});

test("@daily a doc already in review that an agent changes again shows the new text within 20 s", async ({ page }) => {
  test.setTimeout(120_000);
  const hub = await lotHub();
  try {
    await page.goto(hub.origin + "/?hub=1&project=" + encodeURIComponent(hub.notes.id) + "&view=file&file=" + encodeURIComponent("docs/guide.md"));
    await expect(page.getByText("How the team works.").first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(3000);
    fs.writeFileSync(path.join(hub.notes.folder, "docs", "guide.md"), "# Field guide\n\nHow the team works.\n\nSecond pass ZQX-77.\n");
    await expect(page.getByText("Second pass ZQX-77.").first()).toBeVisible({ timeout: 20_000 });
    await page.goto(hub.page(hub.notes.id));
    await expect(page.locator("#projectPageHead")).toContainText("4 to review", { timeout: 30_000 });
    await page.waitForTimeout(3000);
    fs.writeFileSync(path.join(hub.notes.folder, "docs", "plan.md"), "# Plan for the spring\n\nThird pass ZQX-78.\n");
    await page.locator(".review-item", { hasText: "plan.md" }).first().click();
    await expect(page.getByText("Third pass ZQX-78.").first()).toBeVisible({ timeout: 20_000 });
  } finally {
    await hub.close();
  }
});

test("@daily L10 one number to review: the page, the API, the sidebar, the back link and the home agree", async ({ page }) => {
  test.setTimeout(120_000);
  const hub = await lotHub();
  try {
    // A new image waits beside the docs (a « local-asset », as on the BOOX project); « Old Trial » is hidden, as BOOX is.
    fs.writeFileSync(path.join(hub.notes.folder, "docs", "drawing.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
    const read = async () => (await (await page.request.get(hub.origin + "/api/context-hub")).json());
    await expect.poll(async () => (await read()).projects.filter((project) => project.toReviewCount > 0).length, { timeout: 30_000 }).toBe(2);
    setCliProjectsHidden([hub.trial.folder], { hidden: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(hub.page(hub.notes.id));
    await expect(page.locator(".pp-count")).toContainText("to review", { timeout: 30_000 });
    const hubState = await read();
    const notes = hubState.projects.find((project) => project.title === "Field Notes");
    const trial = hubState.projects.find((project) => project.title === "Old Trial");
    // The image counts: files + 1.
    expect(notes.toReviewCount).toBe(Number(notes.localReviewCount) + 1);
    expect(trial.toReviewCount).toBeGreaterThan(0);
    await expect(page.locator(".pp-count")).toHaveText(notes.toReviewCount + " to review");
    // The hidden project is not in the total, on the back link or on the home.
    const total = hubState.projects.filter((project) => project.projectKey !== trial.projectKey).reduce((sum, project) => sum + project.toReviewCount, 0);
    await expect(page.locator("[data-pp-home]")).toHaveAttribute("title", "All projects · " + total + " to review");
    await page.locator("[data-pp-home]:visible, [data-global-explorer-back]:visible").first().click();
    await expect(page.locator("#reviewSummary .review-summary-item strong").first()).toHaveText(String(total), { timeout: 30_000 });
    await expect(page.locator('.global-project-row[data-global-project-key="' + notes.projectKey + '"] .sr-only')).toContainText(notes.toReviewCount + " to review");
  } finally {
    await hub.close();
  }
});
