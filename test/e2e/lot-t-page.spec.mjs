import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { setCliProjectsHidden } from "../../src/agent_cli.mjs";
import { lotHub } from "./lot-t-hub.mjs";

// Lot T (2026-11-30): the project page. Each test runs on its own temporary Hub.
test.use({ serviceWorkers: "block", viewport: { width: 1280, height: 800 } });

async function openNotes(page, hub) {
  await page.goto(hub.page(hub.notes.id));
  await expect(page.locator("#projectPageHead h2")).toHaveText("Field Notes", { timeout: 30_000 });
}

test("@daily the Trust banner says what Trust does, leads to Documents to review, and the dialog gives the reason of each file left out", async ({ page }) => {
  const hub = await lotHub();
  try {
    await openNotes(page, hub);
    const offer = page.locator("#projectTrust");
    await expect(offer).toContainText("No files are approved for agents yet.", { timeout: 30_000 });
    // One sentence and the button (T-c1, P2-4): the dialog shows the list before anything is accepted.
    await expect(offer.locator("p")).toHaveText("First review No files are approved for agents yet. Review them one by one below or preview the list.");
    await expect(offer.getByRole("button", { name: "Preview files to trust…" })).toBeVisible();

    // The dialog names each file it leaves out, with its own reason (the list is the server's; here a made one).
    const preview = { offered: true, reason: "", count: 1, items: [{ path: "docs/guide.md", contentHash: "0".repeat(64) }], revision: "r", excluded: [
      { path: "docs/staged.md", reason: "staged_content_differs" },
      { path: "docs/locked.md", reason: "unreadable" },
      { path: "docs/above.md", reason: "accepted_at_git_top_level" },
    ] };
    let answer = preview;
    await page.route("**/api/context-hub/trust-current?*", (route) => route.request().method() === "GET" ? route.fulfill({ json: answer }) : route.fallback());
    await offer.getByRole("button", { name: "Preview files to trust…" }).click();
    const dialog = page.getByRole("dialog", { name: "Trust the current versions?" });
    await expect(dialog.getByRole("list", { name: "1 file to trust" })).toContainText("docs/guide.md");
    await expect(dialog).toContainText("3 files are left out");
    await expect(dialog).toContainText("docs/staged.md: its staged content differs");
    await expect(dialog).toContainText("docs/locked.md: it cannot be read");
    await expect(dialog).toContainText("docs/above.md: it is already accepted from the top folder of its Git repository");
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await dialog.getByRole("button", { name: "Cancel" }).click();

    // Too many files: the way out is the list of documents to review, not another folder.
    answer = { offered: false, reason: "too_many_files", count: 6000, maxFiles: 5000, items: [], excluded: [], revision: null };
    await offer.getByRole("button", { name: "Preview files to trust…" }).click();
    await expect(page.locator("#status")).toContainText("Shorten Documents to review in Settings");
    await expect(page.locator("#status")).not.toContainText("smaller folder");
    await page.unroute("**/api/context-hub/trust-current?*");

    // The direct link: Settings opens on « Documents to review » of this project.
    await offer.getByRole("button", { name: "Review settings" }).click();
    await expect(page.locator("#settingsPage")).toBeVisible();
    // T-c1 L5 (P1-17): a checklist writes the hidden #watchAllow field; the checklist has the focus.
    await expect(page.locator("#watchScopePicker")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("#watchAllow")).toHaveValue(/docs\//);
    await expect(page.locator("#watchScopePicker")).toBeFocused();
  } finally {
    await hub.close();
  }
});

test("@daily « All docs » comes first on the project page: Find opens and focuses the filter on a short window", async ({ page }) => {
  const hub = await lotHub();
  try {
    await page.setViewportSize({ width: 1280, height: 420 });
    await openNotes(page, hub);
    const filter = page.locator("#projectDocs [data-pd-filter]");
    await expect(page.locator("#projectDocs")).toContainText("guide.md", { timeout: 30_000 });
    // T-c1, P1-3: the docs are the first block, so the header has no second « All docs » that scrolls to them.
    await expect(page.locator("#projectPageHead").getByRole("button", { name: "All docs" })).toHaveCount(0);
    await expect(page.locator('[data-pp-find]')).toBeInViewport();
    await page.locator('[data-pp-find]').click();
    await expect(filter).toBeInViewport();
    await expect(filter).toBeFocused();
    // What is typed next filters the docs.
    await page.keyboard.type("plan");
    await expect(page.locator("#projectDocs [data-pd-open] strong")).toHaveText(["Plan for the spring"]);
  } finally {
    await hub.close();
  }
});

test("All docs retries a failed read without losing the filter or the chosen sort", async ({ page }) => {
  const hub = await lotHub();
  try {
    let unavailable = true;
    await page.route("**/api/context-hub/project-docs?*", (route) => unavailable
      ? route.fulfill({ status: 500, json: { error: "Cannot list this project" } })
      : route.fulfill({ json: { files: [
        { path: "docs/a.md", updatedAt: "2026-03-01" },
        { path: "docs/b.md", updatedAt: "2026-04-01" },
        { path: "other.md", updatedAt: "2026-05-01" },
      ] } }));
    await openNotes(page, hub);
    const docs = page.locator("#projectDocs");
    await expect(docs.getByRole("button", { name: "Retry" })).toBeVisible();
    await page.locator('[data-pp-find]').click();
    await docs.locator("[data-pd-filter]").fill("docs/");
    await docs.locator("[data-pd-sort]").selectOption("date");
    unavailable = false;
    await docs.getByRole("button", { name: "Retry" }).click();
    await expect(docs.locator("[data-pd-open] strong")).toHaveText(["b.md", "a.md"]);
    await expect(docs.getByRole("button", { name: "Retry" })).toHaveCount(0);
  } finally { await hub.close(); }
});

test("@daily « All docs » lists HTML pages, finds them, and shows a doc written while another page was open", async ({ page }) => {
  const hub = await lotHub();
  try {
    await openNotes(page, hub);
    const docs = page.locator("#projectDocs");
    // The HTML page is a doc: counted, listed with its title, and found by the filter.
    await page.locator('[data-pp-find]').click();
    await expect(docs.getByRole("heading", { name: "All docs · 4" })).toBeVisible({ timeout: 30_000 });
    await expect(docs.locator("[data-pd-others]")).toHaveCount(0);
    await docs.locator("[data-pd-filter]").fill("launch");
    await expect(docs.locator("[data-pd-open] strong")).toHaveText(["Launch page"]);
    await expect(docs.locator("[data-pd-open] small")).toContainText("index.html");
    await expect(docs.locator("[data-pd-open]")).toHaveAccessibleDescription("To review");
    await expect(docs.getByRole("heading")).toHaveText("1 match of 4");
    await docs.locator("[data-pd-filter]").fill("");

    // A doc opens; meanwhile an agent writes a new one. Back on the project page, the list has it.
    await docs.getByRole("button", { name: "guide.md" }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("file")).toBe("docs/guide.md");
    fs.writeFileSync(path.join(hub.notes.folder, "docs", "fresh.md"), "# Fresh from an agent\n");
    await page.goBack();
    await expect(page.locator("#projectPageHead h2")).toHaveText("Field Notes");
    await expect(docs.getByRole("button", { name: /^Fresh from an agent/ })).toBeVisible({ timeout: 30_000 });
    await expect(docs.getByRole("heading", { name: "All docs · 5" })).toBeVisible();
  } finally {
    await hub.close();
  }
});

test("@daily the HTML preview loads its modules alongside the first HTML file", async ({ page }) => {
  const hub = await lotHub();
  let release, annotate, finish;
  const held = new Promise((resolve) => { release = resolve; });
  const notes = new Promise((resolve) => { annotate = resolve; });
  const updates = new Promise((resolve) => { finish = resolve; });
  try {
    const modules = new Set();
    const needed = ["html-interactions.mjs", "visual-document-styles.mjs"];
    page.on("request", (request) => {
      const name = new URL(request.url()).pathname.split("/").pop();
      if (needed.includes(name)) modules.add(name);
    });
    const file = "docs/site/index.html";
    const source = '<!doctype html><h1>Launch</h1><input type="search" data-cr-search><button data-cr-filter="live">Live</button>'
      + '<p data-cr-item="live">April</p><p data-cr-item="live">May</p><p data-cr-item="draft">April draft</p>';
    fs.writeFileSync(path.join(hub.notes.folder, file), source);
    fs.writeFileSync(path.join(hub.notes.folder, "docs/site/other.html"), source);
    await openNotes(page, hub);
    const row = page.locator('[data-pd-open="' + file + '"]');
    await expect(row).toBeVisible();
    expect(modules.size).toBe(0);
    let waiting = false;
    await page.route((url) => url.pathname === "/api/file" && url.searchParams.get("path") === file, async (route) => {
      waiting = true;
      await held;
      await route.continue();
    });
    await page.route("**/api/file/diff?*", async (route) => {
      await updates;
      await route.continue();
    });
    await page.route((url) => url.pathname === "/api/agent/annotations" && url.searchParams.get("path") === file, async (route) => {
      await notes;
      await route.fulfill({ json: { annotations: [{ id: "html-note", note: "Check the launch date" }] } });
    });
    await row.click();
    await expect.poll(() => waiting && [...modules].sort()).toEqual(needed);
    release();
    const frame = page.frameLocator("iframe.html-preview-frame");
    const heading = frame.locator("h1");
    await expect(heading).toHaveText("Launch");
    await frame.getByRole("searchbox").fill("apr");
    await frame.getByRole("button", { name: "Live" }).click();
    await expect(frame.locator("[data-cr-item]:visible")).toHaveText(["April"]);
    await heading.evaluate((node) => node.dataset.reading = "yes");
    annotate();
    await expect(page.locator(".agent-annotations")).toContainText("Check the launch date");
    await expect(heading).toHaveAttribute("data-reading", "yes");
    // The real review replaces the preview with a comparison of the same version.
    finish();
    await expect(page.locator("[data-crh-note]")).toHaveText("New page");
    await expect(frame.getByRole("searchbox")).toHaveValue("apr");
    await expect(frame.locator("[data-cr-item]:visible")).toHaveText(["April"]);
    await page.locator("[data-crumb-project]").click();
    await page.locator('[data-pd-open="docs/site/other.html"]').click();
    await expect(page.locator("[data-crh-note]")).toHaveText("New page");
    await expect(frame.getByRole("searchbox")).toHaveValue("");
    await expect(frame.locator("[data-cr-item]:visible")).toHaveCount(3);
  } finally {
    release();
    annotate();
    finish();
    await page.unrouteAll({ behavior: "wait" });
    await hub.close();
  }
});

test("@daily a hidden project stays out of the Projects list of the home page when the Explorer is closed", async ({ page }) => {
  const hub = await lotHub();
  try {
    setCliProjectsHidden([hub.trial.folder], { hidden: true });
    await page.goto(hub.origin + "/?hub=1&view=hub&explorer=collapsed");
    const list = page.locator("#contextHubHomeProjectList");
    await expect(list).toContainText("Field Notes", { timeout: 30_000 });
    await expect(page.locator(".app")).toHaveClass(/sidebar-collapsed/);
    await expect(list).toBeVisible();
    await expect(list).not.toContainText("Old Trial");
    await expect(page.locator("#contextHubProjectCoverage")).toContainText("1 project · 1 hidden");
    // Hiding removes nothing: the project is still in the Hub and on the disk.
    expect(await page.evaluate(() => state.contextHub.projects.some((project) => project.title === "Old Trial"))).toBe(true);
    expect(fs.existsSync(path.join(hub.trial.folder, "docs", "readme.md"))).toBe(true);

    // Every project hidden: the page says so, and does not offer « Add your first project ».
    setCliProjectsHidden([hub.notes.folder], { hidden: true });
    await page.reload();
    await expect(list).toContainText("Every project is hidden", { timeout: 30_000 });
    await expect(page.locator("#contextHubProjectCoverage")).toContainText("0 projects · 2 hidden");
    await expect(page.locator("#contextHubWelcome")).toBeHidden();
  } finally {
    await hub.close();
  }
});

test("@daily a project page that cannot be read asks once, says so, and Retry reads it again", async ({ page }) => {
  const hub = await lotHub();
  try {
    let reads = 0;
    let broken = true;
    await page.route("**/api/context-hub/project-page?*", (route) => {
      reads += 1;
      return broken ? route.fulfill({ status: 500, json: { error: "The shortcuts file is damaged" } }) : route.fallback();
    });
    await openNotes(page, hub);
    const tiles = page.locator("#projectTiles");
    await expect(tiles).toContainText("The shortcuts of this project could not be read", { timeout: 30_000 });
    const once = reads;
    await page.waitForTimeout(1500);
    expect(reads).toBe(once);
    expect(once).toBeLessThanOrEqual(2);
    // No Edit on a page that was not read: a change would replace the saved shortcuts.
    await expect(tiles.getByRole("button", { name: "Edit" })).toHaveCount(0);
    // The rest of the page still works.
    await expect(page.locator("#projectDocs")).toContainText("guide.md");

    broken = false;
    await tiles.getByRole("button", { name: "Retry" }).click();
    await expect(tiles.getByRole("button", { name: "Edit" })).toBeFocused();
    await expect(tiles).not.toContainText("could not be read");
    expect(reads).toBe(once + 1);
  } finally {
    await hub.close();
  }
});
