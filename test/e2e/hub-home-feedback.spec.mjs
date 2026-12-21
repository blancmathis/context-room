import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { test, expect } from "@playwright/test";
import { registerContextHubProject } from "../../src/context_hub.mjs";
import { initializeContextRoomProject } from "../../src/context_room.mjs";
import { lotHub } from "./lot-t-hub.mjs";

function fixture() {
  const fixturePath = process.env.CONTEXT_ROOM_E2E_FIXTURE;
  if (!fixturePath) throw new Error("Missing Context Room e2e fixture");
  return JSON.parse(fs.readFileSync(fixturePath, "utf8"));
}

async function openHub(page) {
  await page.goto(`${fixture().origin}/?hub=1&view=hub`);
  await expect(page.locator("body")).not.toHaveClass(/app-booting|app-recovery/);
  await expect.poll(() => page.evaluate(() => state.runtimeEventsConnected), { timeout: 30_000 }).toBe(true);
  // Boot requests (queue, sections, register, history, reports) must settle: they share the host's 6 connections.
  await expect.poll(async () => JSON.parse(await page.locator("body").getAttribute("data-workspace-diagnostics") || "{}").phase || "", { timeout: 30_000 }).toBe("ready");
  await expect.poll(() => page.evaluate(() => Boolean(state.contextHub)
    && state.contextHub?.freshness?.refreshing !== true
    && !state.runtimeContextHubRefreshPromise
    && !state.runtimeContextHubRefreshTimer
    && !state.runtimeContextHubRefreshPending
    && !state.runtimeContextHubRefreshGeneration), { timeout: 30_000 }).toBe(true);
}

test("@smoke a lost Hub connection is shown after a short grace period and clears on reconnect", async ({ page }) => {
  await openHub(page);
  const status = page.locator("#status");
  // A dropped event stream that comes back within the grace period stays silent
  // (the browser's own reconnect delay is 3 to 5 s).
  await page.evaluate(() => state.runtimeEventSource.onerror());
  await page.waitForTimeout(5_000);
  await expect(page.locator("body")).not.toHaveClass(/hub-connection-lost/);
  await page.evaluate(() => state.runtimeEventSource.dispatchEvent(new MessageEvent("ready", { data: "{}" })));
  await expect(page.locator("body")).not.toHaveClass(/hub-connection-lost/);
  await expect(status).not.toHaveText(/unreachable/i);
  // A stream that stays down is reported after 8 s, with the brand dot as a second cue.
  // Failed retries repeat the error and must not push the report back.
  await page.evaluate(() => state.runtimeEventSource.onerror());
  await page.waitForTimeout(4_000);
  await page.evaluate(() => state.runtimeEventSource.onerror());
  // The report is due 4 s after this retry; a loaded CI runner fires late timers late.
  await expect(status).toHaveText("Hub unreachable · reconnecting…", { timeout: 12_000 });
  await expect(page.locator("body")).toHaveClass(/hub-connection-lost/);
  const weight = () => status.evaluate((node) => getComputedStyle(node).fontWeight);
  expect(await weight()).toBe("600");
  // Unrelated messages replace the outage text and lose the red style.
  await page.evaluate(() => setStatus("Saved"));
  await expect(status).toHaveText("Saved");
  expect(await weight()).not.toBe("600");
  await page.evaluate(() => state.runtimeEventSource.dispatchEvent(new MessageEvent("ready", { data: "{}" })));
  await expect(status).toHaveText("Hub reconnected");
  await expect(page.locator("body")).not.toHaveClass(/hub-connection-lost/);
});

test("@daily a background refresh of the home keeps a Hub outage on screen", async ({ page }) => {
  await openHub(page);
  const status = page.locator("#status");
  // The outage state as the grace timer leaves it, then the refresh that redraws the home.
  await page.evaluate(() => { document.body.classList.add("hub-connection-lost"); setStatus(hubUnreachableText()); showHome(); });
  await expect(status).toHaveText("Hub unreachable · reconnecting…");
  await page.evaluate(() => state.runtimeEventSource.dispatchEvent(new MessageEvent("ready", { data: "{}" })));
  await expect(status).toHaveText("Hub reconnected");
  await page.evaluate(() => showHome());
  await expect(status).toHaveText("ready");
});

test("@smoke a closed event stream is reopened with a growing wait, one source at a time", async ({ page }) => {
  await openHub(page);
  let refused = 0;
  await page.route("**/api/runtime-events**", async (route) => {
    if (refused < 1) { refused += 1; await route.fulfill({ status: 404, body: "{}" }); return; }
    await route.continue();
  });
  const first = await page.evaluate(() => { window.__firstSource = state.runtimeEventSource; return true; });
  expect(first).toBe(true);
  // The browser closes a stream after an HTTP error and does not retry by itself.
  await page.evaluate(() => { state.runtimeEventSource.close(); state.runtimeEventSource.onerror(); });
  await expect.poll(() => page.evaluate(() => state.runtimeEventSource !== window.__firstSource), { timeout: 5_000 }).toBe(true);
  // The first reopen gets a 404; the next one (after a longer wait) succeeds and resets the backoff.
  await expect.poll(() => page.evaluate(() => state.runtimeEventsConnected), { timeout: 15_000 }).toBe(true);
  expect(refused).toBe(1);
  await expect.poll(() => page.evaluate(() => state.runtimeEventsReopenAttempts), { timeout: 5_000 }).toBe(0);
  expect(await page.evaluate(() => state.runtimeEventsReopenTimer)).toBeNull();
});

test("@smoke review cleanup shows that it is opening and never stacks two dialogs", async ({ page }) => {
  await openHub(page);
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route("**/api/review-cleanup", async (route) => {
    await held;
    await route.continue();
  });
  await page.locator("#reviewQueueTools").evaluate((node) => { node.open = true; });
  const trigger = page.locator("#reviewQueuePanel [data-review-cleanup]");
  await trigger.click();
  await expect(trigger).toHaveText("Opening review cleanup…");
  await expect(trigger).toHaveAttribute("aria-busy", "true");
  await trigger.click({ force: true });
  release();
  await expect(page.locator('dialog[open][aria-label="Review cleanup"]')).toHaveCount(1);
  await expect(trigger).toHaveText("Clean up older changes");
  await page.waitForTimeout(500);
  await expect(page.locator('dialog[aria-label="Review cleanup"]')).toHaveCount(1);
});

test("@smoke two cleanup triggers share one load", async ({ page }) => {
  await openHub(page);
  let release;
  let requests = 0;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route("**/api/review-cleanup", async (route) => {
    requests += 1;
    await held;
    await route.continue();
  });
  // Settings has its own [data-review-cleanup] button; add a second trigger the same way.
  await page.evaluate(() => {
    const other = document.createElement("button");
    other.id = "otherCleanupTrigger";
    other.dataset.reviewCleanup = "";
    other.textContent = "Manage review cleanup";
    document.body.append(other);
  });
  await page.locator("#reviewQueueTools").evaluate((node) => { node.open = true; });
  await page.locator("#reviewQueuePanel [data-review-cleanup]").click();
  await page.locator("#otherCleanupTrigger").click();
  release();
  await expect(page.locator('dialog[open][aria-label="Review cleanup"]')).toHaveCount(1);
  await page.waitForTimeout(500);
  expect(requests).toBe(1);
  await expect(page.locator('dialog[aria-label="Review cleanup"]')).toHaveCount(1);
});

test("@smoke home opens documents, resumes the last file and jumps to reviews", async ({ page }) => {
  const hub = await lotHub();
  try {
    await page.goto(hub.origin + "/?hub=1&view=hub&explorer=collapsed");
    const find = page.locator("#hubFind");
    const last = page.locator("#hubRecent button");
    const project = page.locator("#contextHubHomeProjectList").getByRole("button", { name: "Documents · Field Notes" });
    await expect(project).toBeInViewport();
    await expect(last).toHaveCount(0);
    await find.click();
    await expect(page.locator("#contextHubProjectPickerSearch")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(find).toBeFocused();
    await project.click();
    await expect(page.locator("#projectPageHead h2")).toHaveText("Field Notes");
    await expect(page.locator("[data-pp-options]")).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("[data-pp-tools]")).toBeHidden();
    const guide = page.locator('[data-pd-open="docs/guide.md"]');
    await expect(guide.locator("strong")).toHaveText("Field guide");
    await guide.click();
    await expect.poll(() => new URL(page.url()).searchParams.get("file")).toBe("docs/guide.md");
    await page.locator("#brandHome").click();
    await expect(last.locator("strong")).toHaveText("Field guide");
    await expect(last).toContainText("guide.md");
    await expect(last).toContainText("Field Notes");
    await expect(last).toBeInViewport();
    const compact = await page.evaluate(() => innerWidth <= 980);
    const jump = page.locator("[data-hub-jump]");
    if (compact) {
      await expect(page.locator(".pp-group").first()).toBeInViewport();
      await page.locator("#explorerOpen").click();
      await expect(page.locator(".global-project-row", { hasText: "Field Notes" })).toBeVisible();
      await page.locator("#sidebarToggle").click();
    } else {
      await expect(project).toBeInViewport();
      await expect(jump).toBeInViewport();
    }
    await expect(jump).toHaveText("5 to review");
    await last.click();
    await expect.poll(() => new URL(page.url()).searchParams.get("file")).toBe("docs/guide.md");
    await page.locator("#brandHome").click();
    if (compact) await jump.press("Enter");
    else await jump.click();
    await expect(page.locator("#reviewQueueHeading")).toBeFocused();
    await expect(page.locator("#reviewQueueHeading")).toBeInViewport();
    await page.getByRole("button", { name: "Enter review · Field Notes" }).click();
    await expect(page.locator("#reviewFlowBar")).toContainText("Field Notes");
    await expect(page.locator("#reviewFlowBar progress")).toHaveAttribute("value", "1");
    await expect(page.locator("#reviewFlowBar progress")).toHaveAttribute("max", "4");
    expect(await page.evaluate(() => currentReviewFlow().items.map(item => item.projectId))).toEqual(Array(4).fill(hub.notes.id));
  } finally {
    await hub.close();
  }
});

test("@smoke Add document writes only in the project where the form opened", async ({ page }) => {
  const hub = await lotHub();
  try {
    await page.goto(hub.page(hub.notes.id));
    await page.locator("[data-pp-add]").click();
    const title = page.locator("#markdownCreateTitle");
    await expect(title).toBeFocused();
    await title.fill("Field observations");
    const rel = "docs/field-observations.md";
    await expect(page.locator("#markdownCreatePathPreview")).toHaveText(rel);
    const create = page.locator("#createStructuredMarkdown");
    await page.evaluate(id => { state.activeProjectLocationId = id; }, hub.trial.id);
    await create.click();
    await expect(page.locator("#newDocumentError")).toContainText("project changed");
    for (const project of [hub.notes, hub.trial]) expect(fs.existsSync(path.join(project.folder, rel))).toBe(false);
    await page.evaluate(id => { state.activeProjectLocationId = id; }, hub.notes.id);
    await create.click();
    await expect.poll(() => new URL(page.url()).searchParams.get("file")).toBe(rel);
    expect(new URL(page.url()).searchParams.get("project")).toBe(hub.notes.id);
    expect(fs.readFileSync(path.join(hub.notes.folder, rel), "utf8")).toContain("Field observations");
    expect(fs.existsSync(path.join(hub.trial.folder, rel))).toBe(false);
  } finally {
    await hub.close();
  }
});

test("@daily the compact directory reveals every project and keeps keyboard focus on the next name", async ({ page }) => {
  const hub = await lotHub();
  try {
    for (const title of ["Aster", "Birch", "Cedar", "Elm", "Fir"]) {
      const folder = path.join(path.dirname(hub.notes.folder), title);
      fs.mkdirSync(path.join(folder, "docs"), { recursive: true });
      initializeContextRoomProject(folder, { title, allowedPaths: ["docs/"], watchAllow: ["docs/"] });
      registerContextHubProject(folder, { title });
    }
    await page.setViewportSize({ width: 320, height: 690 });
    await page.goto(hub.origin + "/?hub=1&view=hub&explorer=collapsed");
    const list = page.locator("#contextHubHomeProjectList");
    const toggle = page.locator("#hubShowProjects");
    await expect(toggle).toHaveText("All 7 projects");
    await expect(list.locator("li:visible")).toHaveCount(5);
    await toggle.press("Enter");
    await expect(list.locator("li:visible")).toHaveCount(7);
    await expect(list.locator("li").nth(5).locator("button").first()).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await toggle.click();
    await expect(list.locator("li:visible")).toHaveCount(5);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    await list.getByRole("button", { name: "Documents · Old Trial" }).click();
    await expect(page.locator("#projectPageHead h2")).toHaveText("Old Trial");
    await expect(page.locator("#projectPageHead .pp-title")).toContainText("1 document");
    await expect(page.locator("[data-pd-open]").first()).toBeInViewport();
    await page.locator("[data-pp-home]").click();
    await expect(page.locator("#hubFind")).toBeInViewport();
  } finally {
    await hub.close();
  }
});

test("@daily a relocated Git folder explains the problem without offering a false confirmation", async ({ page }) => {
  const hub = await lotHub();
  try {
    const folder = hub.trial.folder;
    execFileSync("git", ["init", "-q", folder]);
    registerContextHubProject(folder, { title: "Old Trial" });
    fs.renameSync(folder + "/.git", folder + "/archive");
    fs.symlinkSync(folder + "/archive", folder + "/.git");
    await page.goto(hub.origin + "/?hub=1&view=hub&explorer=collapsed");
    const problem = page.locator("#reviewQueue .hub-access", { hasText: "Old Trial" });
    await expect(problem.locator("summary")).toContainText("Git folder moved");
    await page.locator("#contextHubHomeProjectList").getByRole("button", { name: "See details · Old Trial" }).click();
    await expect(page.locator("#projectPageHead h2")).toHaveText("Old Trial");
    await expect(page.locator("#projectPageHead")).toContainText("Project unavailable");
    await expect(problem).toBeInViewport();
    await expect(page.locator("#reviewQueue")).toContainText("Context Room needs the original Git folder");
    await expect(page.locator("#reviewQueueTools")).toBeHidden();
    await expect(page.locator("#status")).not.toContainText(folder);
    await problem.locator("summary").click();
    await expect(problem.locator("p")).toContainText(folder);
    await expect(page.getByRole("button", { name: "Confirm location" })).toHaveCount(0);
    await expect(page.locator("#projectTrust")).toBeHidden();
    await expect(page.locator("#reviewQueue")).not.toContainText("Everything is reviewed");
  } finally {
    await hub.close();
  }
});

test("@smoke the project name opens its documents even without a documentation map", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openHub(page);
  // The home project rows show only while the Explorer is collapsed.
  await page.evaluate(() => setExplorerCollapsedFromUser(true));
  await page.locator("#contextHubHomeProjectList").getByRole("button", { name: "Documents · Beacon", exact: true }).click();
  // Beacon has no docs/index.md: the map hides once its answer arrives (A-bugs n° 15) and « All docs » is the target.
  await expect(page.locator("#documentsMapPanel")).toBeHidden();
  await expect(page.locator("#projectDocs")).toBeInViewport();
});
