import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { test, expect } from "@playwright/test";
import { readerAction } from "./workspace-actions.mjs";
import { createMemoryServer, initializeContextRoomProject, writeDocReviewDecision } from "../../src/context_room.mjs";
import { contextHubHostRoot, registerContextHubProject } from "../../src/context_hub.mjs";

// Lot V (2026-12-01): the UI keeps its state per project + path. Two projects share docs/README.md.
// Each test failed on origin/perso (5590f4a) first.
test.use({ serviceWorkers: "block", viewport: { width: 1440, height: 900 } });

const SAME = "# Same\n\nSame text in both projects.\n";
const AGENT = "# Same\n\nA new first line.\n\nSame text in both projects.\n\n## New part\n\nRun make up first.\n";
const TARGET = "x-context-room-target-project";

function write(root, relativePath, content) {
  fs.mkdirSync(path.dirname(path.join(root, relativePath)), { recursive: true });
  fs.writeFileSync(path.join(root, relativePath), content, "utf8");
}

async function fixture({ readme = {}, many = 0 } = {}) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cr-lot-v-ui-")));
  const previous = {};
  for (const key of ["HOME", "CONTEXT_ROOM_HUB_HOME", "CONTEXT_ROOM_SHARED_HOME", "CONTEXT_ROOM_REVIEW_AUTHORITY_HOME", "GIT_CONFIG_GLOBAL"]) {
    previous[key] = process.env[key];
    process.env[key] = key === "GIT_CONFIG_GLOBAL" ? "/dev/null" : path.join(base, key);
  }
  fs.mkdirSync(process.env.HOME, { recursive: true });
  const roots = {};
  for (const title of ["Alpha", "Beacon"]) {
    const root = path.join(base, title);
    const rels = ["docs/README.md", "docs/next.md"];
    write(root, "docs/README.md", readme[title] ?? SAME);
    write(root, "docs/next.md", "# Next " + title + "\n");
    if (title === "Alpha") for (let index = 0; index < many; index += 1) {
      const rel = "docs/n" + String(index).padStart(3, "0") + ".md";
      // These filler rows exercise listing and search, not review writes. Only
      // the documents actually opened below require an accepted baseline.
      write(root, rel, "# Note " + index + "\n");
    }
    if (title === "Alpha" && many) { write(root, "docs/zz-last.md", "# Last of many\n"); rels.push("docs/zz-last.md"); }
    initializeContextRoomProject(root, { title, allowedPaths: ["docs/"], watchAllow: ["docs/"] });
    for (const rel of rels) writeDocReviewDecision(root, rel, { status: "verified" });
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
    write: (title, content, rel = "docs/README.md") => write(roots[title], rel, content),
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

async function bootHub(page, hub) {
  await page.goto(hub.origin + "/?hub=1&view=hub");
  await expect(page.locator("body")).not.toHaveClass(/app-booting|app-recovery/);
  await expect.poll(() => page.evaluate(() => (state.contextHub?.projects || []).filter((p) => p.mode !== "shared").length), { timeout: 15_000 }).toBe(2);
  return page.evaluate(() => Object.fromEntries(state.contextHub.projects.map((p) => [p.title, p.id])));
}

async function openDoc(page, hub, id, file = "docs/README.md") {
  await page.goto(`${hub.origin}/?hub=1&project=${encodeURIComponent(id)}&view=file&file=${encodeURIComponent(file)}`);
  await expect(page.locator("body")).not.toHaveClass(/app-booting|app-recovery/);
  await expect(page.locator("#docReader")).toBeVisible({ timeout: 15_000 });
}

async function goToDoc(page, id, title, { file = "docs/README.md", review = false } = {}) {
  await page.evaluate(([id, file]) => {
    window.history.pushState({}, "", "/?hub=1&project=" + encodeURIComponent(id) + "&view=file&file=" + encodeURIComponent(file));
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, [id, file]);
  await expect(page.locator("#globalExplorerScope strong")).toHaveText(title);
  await expect.poll(() => page.evaluate(() => state.selectedProjectId)).toBe(id);
  await expect(review ? changedDocument(page) : page.locator("#docReader")).toBeVisible();
}

async function openProjectPage(page, hub, id, title) {
  await page.goto(`${hub.origin}/?hub=1&project=${encodeURIComponent(id)}`);
  await expect(page.locator("#projectPageHead h2")).toHaveText(title, { timeout: 30_000 });
}

async function switchProject(page, title) {
  await page.locator('[data-global-explorer-mode="projects"]').click();
  const back = page.locator("[data-global-explorer-back]");
  if (await back.isVisible().catch(() => false)) await back.click();
  await page.locator("a.global-project-row", { has: page.locator(".global-project-row-title strong", { hasText: title }) }).first().click();
  await expect(page.locator("#globalExplorerScope strong")).toHaveText(title);
}

function hold() {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  return { held, release };
}

// Open the pending change the same way a person following a document link would.
// Both revisions are on disk before the Hub builds its first review snapshot.
const changedDocument = (page) => page.getByRole("document", { name: "Document with file changes highlighted" });

async function openChangedReadme(page, hub, id) {
  await page.goto(hub.origin + "/?hub=1&project=" + encodeURIComponent(id) + "&view=file&file=docs/README.md");
  await expect(changedDocument(page)).toBeVisible({ timeout: 30_000 });
}

test("@daily lot V #3: Undo in one project never brings back the text typed in another", async ({ page }) => {
  const hub = await fixture({ readme: { Beacon: SAME + "Extra." } });
  try {
    const ids = await bootHub(page, hub);
    await openDoc(page, hub, ids.Alpha);
    await page.locator("#docReader .markdown-line", { hasText: "Same text" }).click();
    const editor = page.locator("#docEditor");
    await expect(editor).toBeFocused();
    await editor.evaluate((node) => node.setSelectionRange(node.value.length, node.value.length));
    await editor.pressSequentially("Extra.");
    await expect.poll(() => hub.read("Alpha"), { timeout: 8_000 }).toBe(SAME + "Extra.");
    // Beacon has the same path and, by chance, the same text.
    await goToDoc(page, ids.Beacon, "Beacon");
    await page.locator("#docReader .markdown-line", { hasText: "Same text" }).click();
    await expect(editor).toBeFocused();
    await page.keyboard.press((await page.evaluate(() => isMacPlatform())) ? "Meta+z" : "Control+z");
    await page.waitForTimeout(3_000);
    expect(hub.read("Beacon")).toBe(SAME + "Extra.");
    await expect(editor).toHaveValue(SAME + "Extra.");
  } finally {
    await hub.close();
  }
});

test("@daily Go to highlights a word on a line added in an open review", async ({ page, isMobile }) => {
  const hub = await fixture();
  try {
    if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
    hub.write("Alpha", AGENT);
    const ids = await bootHub(page, hub);
    await openChangedReadme(page, hub, ids.Alpha);
    const pending = page.locator(".external-review-block.pending");
    const count = await pending.count();
    expect(count).toBeGreaterThan(0);
    await page.keyboard.press("ControlOrMeta+k");
    await page.locator("#contextHubProjectPickerSearch").fill("make");
    const match = page.locator('[data-goto-kind="text"]').filter({ hasText: "README.md" });
    await expect(match).toBeVisible();
    await match.click();
    await expect.poll(() => page.evaluate(() => {
      const selection = getSelection();
      return selection?.anchorNode?.parentElement?.closest(".external-review-line.add") && selection.toString();
    })).toBe("make");
    await expect(pending).toHaveCount(count);
  } finally {
    await hub.close();
  }
});

test("@daily lot V #4: « OK » on a block in one project is not taken over by the same file in another", async ({ page }) => {
  const hub = await fixture();
  try {
    hub.write("Alpha", AGENT);
    hub.write("Beacon", AGENT);
    const ids = await bootHub(page, hub);
    await openChangedReadme(page, hub, ids.Alpha);
    const pending = page.locator(".external-review-block.pending");
    const all = await pending.count();
    expect(all).toBeGreaterThan(1);
    await pending.first().locator('[data-external-block-decision="accept"]').click();
    await expect(pending).toHaveCount(all - 1);
    await goToDoc(page, ids.Beacon, "Beacon", { review: true });
    await expect(pending).toHaveCount(all);
  } finally {
    await hub.close();
  }
});

test("@daily lot V #9: the review base goes to the project the file was decided in, after a switch", async ({ page }) => {
  const hub = await fixture();
  try {
    hub.write("Alpha", AGENT);
    const ids = await bootHub(page, hub);
    await openChangedReadme(page, hub, ids.Alpha);
    const save = hold();
    const baselines = [];
    await page.route((url) => url.pathname === "/api/file/save-reviewed", async (route) => { await save.held; await route.continue(); });
    await page.route((url) => url.pathname === "/api/docqa/review-baseline", async (route) => {
      baselines.push(route.request().headers()[TARGET] || "");
      await route.continue();
    });
    await page.locator('.external-review-block.pending [data-external-block-decision="reject"]').first().click();
    await page.locator('#reviewFlowBar [data-review-flow="accept"]').click();
    await expect.poll(() => page.evaluate(() => state.selectedProjectId)).toBe(ids.Alpha);
    await page.waitForTimeout(300);
    await switchProject(page, "Beacon");
    await expect.poll(() => page.evaluate(() => state.activeProjectLocationId)).toBe(ids.Beacon);
    save.release();
    await expect.poll(() => baselines.length, { timeout: 15_000 }).toBeGreaterThan(0);
    expect(baselines).toEqual(baselines.map(() => ids.Alpha));
  } finally {
    await hub.close();
  }
});

test("@daily lot V V1.4: a disk read of one project never shows as a change of the same path in another", async ({ page }) => {
  const hub = await fixture();
  try {
    const ids = await bootHub(page, hub);
    await openDoc(page, hub, ids.Alpha);
    hub.write("Alpha", SAME + "\nWritten in Alpha by an agent.\n");
    const read = hold();
    let asked = false;
    await page.route((url) => url.pathname === "/api/file", async (route) => {
      if (route.request().headers()[TARGET] !== ids.Alpha) return route.continue();
      asked = true;
      await read.held;
      await route.continue();
    });
    await page.evaluate(() => { window.__lotV = refreshFromDisk(); });
    await expect.poll(() => asked).toBe(true);
    await page.unroute((url) => url.pathname === "/api/file");
    await goToDoc(page, ids.Beacon, "Beacon");
    read.release();
    await page.evaluate(() => window.__lotV);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => state.externalChange?.diskContent || "")).toBe("");
    await expect(page.locator("#docReader")).not.toContainText("Written in Alpha");
  } finally {
    await hub.close();
  }
});

test("@daily lot V V3.1: text typed while the diff is read is kept", async ({ page }) => {
  const hub = await fixture();
  try {
    const ids = await bootHub(page, hub);
    await openDoc(page, hub, ids.Alpha);
    await page.locator("#docReader .markdown-line", { hasText: "Same text" }).click();
    const editor = page.locator("#docEditor");
    await expect(editor).toBeFocused();
    await editor.evaluate((node) => node.setSelectionRange(node.value.length, node.value.length));
    hub.write("Alpha", SAME + "\nWritten by an agent.\n");
    const diff = hold();
    let asked = false;
    await page.route((url) => url.pathname === "/api/file/diff", async (route) => { asked = true; await diff.held; await route.continue(); });
    await page.evaluate(() => { window.__lotV = refreshFromDisk(); });
    await expect.poll(() => asked).toBe(true);
    await editor.pressSequentially("Typed now.");
    diff.release();
    await page.evaluate(() => window.__lotV);
    await page.waitForTimeout(500);
    // The typed text is not swallowed by a disk review built on the old saved text.
    expect(await page.evaluate(() => state.externalChange?.source || "")).not.toBe("disk");
    await expect.poll(() => page.evaluate(() => document.querySelector("#docEditor")?.value || document.querySelector("#editor")?.value || "")).toContain("Typed now.");
  } finally {
    await hub.close();
  }
});

test("@daily lot V V3.6: settings read for one project are not applied after a switch to another", async ({ page }) => {
  const hub = await fixture();
  try {
    const ids = await bootHub(page, hub);
    await openProjectPage(page, hub, ids.Alpha, "Alpha");
    const settings = hold();
    let asked = false;
    await page.route((url) => url.pathname === "/api/settings", async (route) => {
      if (route.request().headers()[TARGET] !== ids.Alpha) return route.continue();
      asked = true;
      const response = await route.fetch();
      const body = await response.json();
      await settings.held;
      await route.fulfill({ response, json: { ...body, settings: { ...body.settings, lotVMarker: "Alpha" } } });
    });
    await page.evaluate(() => { window.__lotV = loadFiles(); });
    await expect.poll(() => asked).toBe(true);
    await switchProject(page, "Beacon");
    await expect.poll(() => page.evaluate(() => state.activeProjectLocationId)).toBe(ids.Beacon);
    settings.release();
    await page.evaluate(() => window.__lotV);
    expect(await page.evaluate(() => state.settings?.lotVMarker || "")).toBe("");
  } finally {
    await hub.close();
  }
});

test("@daily lot V V1.5: an older inspector read answering late never replaces a newer one", async ({ page }) => {
  const hub = await fixture();
  try {
    const ids = await bootHub(page, hub);
    await openDoc(page, hub, ids.Alpha);
    await readerAction(page, "Context");
    await expect(page.locator("#documentContextBody")).toContainText("context-room-documentation", { timeout: 15_000 });
    const first = hold();
    let calls = 0;
    await page.route((url) => url.pathname === "/api/context-hub/document-inspect", async (route) => {
      calls += 1;
      if (calls > 1) return route.continue();
      const response = await route.fetch();
      const body = await response.json();
      await first.held;
      await route.fulfill({ response, json: { ...body, health: [{ type: "inspection_unavailable", message: "Older inspection" }] } });
    });
    await page.evaluate(() => { window.__lotV = loadDocumentContextPanel({ force: true }); });
    await expect.poll(() => calls).toBe(1);
    await page.evaluate(() => loadDocumentContextPanel({ force: true }));
    first.release();
    await page.evaluate(() => window.__lotV);
    await page.waitForTimeout(300);
    await expect(page.locator("#documentContextBody")).not.toContainText("Older inspection");
  } finally {
    await hub.close();
  }
});

test("@daily lot V #7: Enter in « All docs » while the next project is read opens nothing", async ({ page }) => {
  const hub = await fixture();
  try {
    const ids = await bootHub(page, hub);
    await openProjectPage(page, hub, ids.Alpha, "Alpha");
    const docs = page.locator("#projectDocs");
    await expect(docs.locator("[data-pd-open]").first()).toBeVisible({ timeout: 30_000 });
    const list = hold();
    await page.route((url) => url.pathname === "/api/context-hub/project-docs", async (route) => {
      if (new URL(route.request().url()).searchParams.get("projectId") !== ids.Beacon) return route.continue();
      await list.held;
      await route.continue();
    });
    await switchProject(page, "Beacon");
    await expect(page.locator("#projectPageHead h2")).toHaveText("Beacon");
    await expect(docs).toContainText("Reading the docs");
    await page.locator('[data-pp-find]').click();
    await docs.locator("[data-pd-filter]").focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(1_500);
    expect(new URL(page.url()).searchParams.get("file")).toBeNull();
    await expect(page.locator("#projectPageHead h2")).toHaveText("Beacon");
    list.release();
  } finally {
    await hub.close();
  }
});

test("@daily lot V V1.3: the shortcuts cannot be edited before they are read", async ({ page }) => {
  const hub = await fixture();
  try {
    const ids = await bootHub(page, hub);
    const read = hold();
    await page.route((url) => url.pathname === "/api/context-hub/project-page", async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      await read.held;
      await route.continue();
    });
    await page.goto(`${hub.origin}/?hub=1&project=${encodeURIComponent(ids.Alpha)}`);
    const edit = page.locator("#projectTiles [data-tiles-edit], [data-tiles-edit]").first();
    await expect(edit).toBeVisible({ timeout: 30_000 });
    await expect(edit).toBeDisabled();
    read.release();
    await expect(edit).toBeEnabled({ timeout: 15_000 });
  } finally {
    await hub.close();
  }
});

test("@daily lot V V3.4: « All docs » opens a doc listed after the first 250 entries of its folder", async ({ page }) => {
  test.setTimeout(120_000);
  const hub = await fixture({ many: 260 });
  try {
    const ids = await bootHub(page, hub);
    await openProjectPage(page, hub, ids.Alpha, "Alpha");
    const docs = page.locator("#projectDocs");
    await expect(docs.locator("[data-pd-open]").first()).toBeVisible({ timeout: 30_000 });
    const folder = docs.locator('[data-pd-key="docs"]');
    await folder.locator("[data-pd-more]").click();
    await expect(folder.locator("[data-pd-open]").nth(12)).toBeFocused();
    await page.locator('[data-pp-find]').click();
    await docs.locator("[data-pd-filter]").fill("zz-last");
    await expect(docs.locator("[data-pd-open] strong")).toHaveText(["Last of many"]);
    await docs.locator("[data-pd-filter]").press("Enter");
    await expect.poll(() => new URL(page.url()).searchParams.get("file"), { timeout: 30_000 }).toBe("docs/zz-last.md");
    await expect(page.locator("#docReader")).toContainText("Last of many");
    await expect(page.locator('[data-global-project-file="docs/zz-last.md"]')).toHaveAttribute("aria-current", "page");
  } finally {
    await hub.close();
  }
});
