import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { test, expect } from "@playwright/test";
import { openFileTree, readerAction } from "./workspace-actions.mjs";
import { createMemoryServer, initializeContextRoomProject, writeDocReviewDecision } from "../../src/context_room.mjs";
import { contextHubHostRoot, registerContextHubProject } from "../../src/context_hub.mjs";

// Lot N: two projects share the same paths (docs/README.md). Every read, write and cache keys on project + path.
test.use({ serviceWorkers: "block", viewport: { width: 1440, height: 900 } });

const SAME = "# Same\n\nSame text in both projects.\n";

function write(root, relativePath, content) {
  fs.mkdirSync(path.dirname(path.join(root, relativePath)), { recursive: true });
  fs.writeFileSync(path.join(root, relativePath), content, "utf8");
}

async function fixture() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cr-project-path-")));
  const previous = {};
  for (const key of ["HOME", "CONTEXT_ROOM_HUB_HOME", "CONTEXT_ROOM_SHARED_HOME", "CONTEXT_ROOM_REVIEW_AUTHORITY_HOME", "GIT_CONFIG_GLOBAL"]) {
    previous[key] = process.env[key];
    process.env[key] = key === "GIT_CONFIG_GLOBAL" ? "/dev/null" : path.join(base, key);
  }
  fs.mkdirSync(process.env.HOME, { recursive: true });
  const roots = {};
  for (const title of ["Alpha", "Beacon"]) {
    const root = path.join(base, title);
    write(root, "docs/README.md", SAME);
    write(root, "docs/next.md", "# Next " + title + "\n");
    write(root, "docs/page.html", '<!doctype html><html><head><link rel="stylesheet" href="page.css"></head><body><p id="tone">Same page</p></body></html>\n');
    write(root, "docs/page.css", "#tone { color: " + (title === "Alpha" ? "rgb(200, 0, 0)" : "rgb(0, 0, 200)") + " !important; }\n");
    initializeContextRoomProject(root, { title, allowedPaths: ["docs/"], watchAllow: ["docs/"] });
    for (const rel of ["docs/README.md", "docs/next.md", "docs/page.html", "docs/page.css"]) writeDocReviewDecision(root, rel, { status: "verified" });
    registerContextHubProject(root, { title });
    roots[title] = root;
  }
  const hostRoot = contextHubHostRoot();
  fs.mkdirSync(hostRoot, { recursive: true });
  initializeContextRoomProject(hostRoot, { title: "Context Room", allowedPaths: [], watchAllow: [] });
  const runtime = createMemoryServer({ root: hostRoot, registerInHub: false });
  await new Promise((resolve) => runtime.server.listen(0, "127.0.0.1", resolve));
  return {
    roots,
    origin: `http://127.0.0.1:${runtime.server.address().port}`,
    read: (title, rel = "docs/README.md") => fs.readFileSync(path.join(roots[title], rel), "utf8"),
    async close() {
      await new Promise((resolve) => { runtime.server.closeAllConnections(); runtime.server.close(resolve); });
      await runtime.waitForShutdown();
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      try { execFileSync("chmod", ["-R", "u+w", base], { stdio: "ignore" }); } catch {}
      fs.rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
    },
  };
}

async function projectIds(page) {
  await expect.poll(() => page.evaluate(() => (state.contextHub?.projects || []).filter((p) => p.mode !== "shared").length), { timeout: 15_000 }).toBe(2);
  return page.evaluate(() => Object.fromEntries(state.contextHub.projects.map((p) => [p.title, p.id])));
}

async function openDoc(page, hub, id, file = "docs/README.md") {
  await page.goto(`${hub.origin}/?hub=1&project=${encodeURIComponent(id)}&view=file&file=${encodeURIComponent(file)}`);
  await expect(page.locator("body")).not.toHaveClass(/app-booting|app-recovery/);
  await expect(page.locator(file.endsWith(".html") ? "iframe.html-preview-frame" : "#docReader")).toBeVisible({ timeout: 15_000 });
}

async function bootHub(page, hub) {
  await page.goto(hub.origin + "/?hub=1&view=hub");
  await expect(page.locator("body")).not.toHaveClass(/app-booting|app-recovery/);
  return projectIds(page);
}

test("@daily an edit saved after a project switch lands in the project it was typed in", async ({ page }) => {
  const hub = await fixture();
  try {
    const ids = await bootHub(page, hub);
    await openDoc(page, hub, ids.Alpha);
    await page.locator("#docReader .markdown-line", { hasText: "Same text" }).click();
    const editor = page.locator("#docEditor");
    await expect(editor).toBeFocused();
    await editor.evaluate((node) => node.setSelectionRange(node.value.length, node.value.length));
    await editor.pressSequentially("Typed in Alpha.");
    // Within the 2 s autosave pause, Mathis opens the other project, then goes Back.
    await page.locator('[data-global-explorer-mode="projects"]').click();
    const back = page.locator("[data-global-explorer-back]");
    if (await back.isVisible().catch(() => false)) await back.click();
    await page.locator("a.global-project-row", { has: page.locator(".global-project-row-title strong", { hasText: "Beacon" }) }).first().click();
    await expect(page.locator("#globalExplorerScope strong")).toHaveText("Beacon");
    await page.goBack();
    await expect.poll(() => hub.read("Alpha"), { timeout: 6_000 }).toContain("Typed in Alpha.");
    expect(hub.read("Beacon")).toBe(SAME);
  } finally {
    await hub.close();
  }
});

async function openProjectFromList(page, title) {
  await page.locator('[data-global-explorer-mode="projects"]').click();
  const back = page.locator("[data-global-explorer-back]");
  if (await back.isVisible().catch(() => false)) await back.click();
  await page.locator("a.global-project-row", { has: page.locator(".global-project-row-title strong", { hasText: title }) }).first().click();
  await expect(page.locator("#globalExplorerScope strong")).toHaveText(title);
}

async function openTreeFile(page, name) {
  await openFileTree(page);
  const folder = page.locator('#globalProjectList [data-global-project-folder="docs"]');
  if (await folder.getAttribute("aria-expanded") !== "true") await folder.click();
  await page.locator(`a.global-project-tree-entry[href*="${encodeURIComponent(name)}"]`).first().click();
  await expect(page.locator("#docReader")).toBeVisible();
}

test("@daily Previous and Next go back to the file in the project it was read in", async ({ page }) => {
  const hub = await fixture();
  try {
    const ids = await bootHub(page, hub);
    await page.goto(`${hub.origin}/?hub=1&project=${encodeURIComponent(ids.Alpha)}`);
    await expect(page.locator("#globalExplorerScope strong")).toHaveText("Alpha", { timeout: 15_000 });
    await openTreeFile(page, "README.md");
    await openTreeFile(page, "next.md");
    await expect(page.locator("#docReader")).toContainText("Next Alpha");
    await openProjectFromList(page, "Beacon");
    await openTreeFile(page, "README.md");
    await readerAction(page, "Previous file");
    await expect(page.locator("#docReader")).toContainText("Next Alpha");
    await expect(page.locator("#globalExplorerScope strong")).toHaveText("Alpha");
    await readerAction(page, "Next file");
    await expect(page.locator("#docReader")).toContainText("Same text");
    await expect(page.locator("#globalExplorerScope strong")).toHaveText("Beacon");
  } finally {
    await hub.close();
  }
});

async function goToDoc(page, id, file = "docs/README.md") {
  await page.evaluate(([id, file]) => {
    window.history.pushState({}, "", "/?hub=1&project=" + encodeURIComponent(id) + "&view=file&file=" + encodeURIComponent(file));
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, [id, file]);
}

test("@daily a late inspector answer for one project never fills the panel of the same path in another", async ({ page }) => {
  const hub = await fixture();
  try {
    const ids = await bootHub(page, hub);
    let release, beaconAsked = false;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route((url) => url.pathname === "/api/context-hub/document-inspect", async (route) => {
      const projectId = new URL(route.request().url()).searchParams.get("projectId");
      if (projectId === ids.Beacon) { beaconAsked = true; return route.continue(); }
      const response = await route.fetch();
      const body = await response.json();
      await held;
      body.health = [{ type: "inspection_unavailable", message: "Alpha inspection" }];
      await route.fulfill({ response, json: body });
    });
    await openDoc(page, hub, ids.Alpha);
    await readerAction(page, "Context");
    await goToDoc(page, ids.Beacon);
    await expect(page.locator("#globalExplorerScope strong")).toHaveText("Beacon");
    await expect.poll(() => beaconAsked).toBe(true);
    await expect(page.locator("#documentContextBody")).toContainText("context-room-documentation");
    await page.waitForTimeout(1000);
    release();
    await page.waitForTimeout(800);
    await expect(page.locator("#documentContextBody")).not.toContainText("Loading document context");
    await expect(page.locator("#documentContextBody")).not.toContainText("Alpha inspection");
  } finally {
    await hub.close();
  }
});

test("@daily an HTML page with the same path takes its stylesheet from its own project", async ({ page }) => {
  const hub = await fixture();
  try {
    const ids = await bootHub(page, hub);
    const tone = page.frameLocator("iframe.html-preview-frame").locator("#tone");
    await openDoc(page, hub, ids.Alpha, "docs/page.html");
    await expect(tone).toHaveCSS("color", "rgb(200, 0, 0)");
    await goToDoc(page, ids.Beacon, "docs/page.html");
    await expect(page.locator("#globalExplorerScope strong")).toHaveText("Beacon");
    await expect(tone).toHaveCSS("color", "rgb(0, 0, 200)");
  } finally {
    await hub.close();
  }
});
