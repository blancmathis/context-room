import { test, expect } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { buildDocQaReport, createMemoryServer, initializeContextRoomProject, writeDocReviewDecision, writeGlobalContextRoomPreferences } from "../../src/context_room.mjs";
import { contextHubHostRoot, registerContextHubProject } from "../../src/context_hub.mjs";

// T-c1 lot L2 (2026-12-09): the review screen of a project just added to the Hub. One card decides the file,
// wherever the file is opened from. Each test runs on its own temporary Hub; ~/.context-room is never read.
test.use({ serviceWorkers: "block", viewport: { width: 1280, height: 800 } });

async function freshProjectHub() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cr-c1-")));
  const previous = {};
  for (const key of ["HOME", "CONTEXT_ROOM_HUB_HOME", "CONTEXT_ROOM_SHARED_HOME", "CONTEXT_ROOM_REVIEW_AUTHORITY_HOME", "GIT_CONFIG_GLOBAL"]) {
    previous[key] = process.env[key];
    process.env[key] = key === "GIT_CONFIG_GLOBAL" ? "/dev/null" : path.join(base, key);
  }
  // A project kept by Git, with no accepted version: what « project register » gives on a clean repository.
  const folder = path.join(process.env.HOME, "work", "Fresh Notes");
  for (const [file, content] of Object.entries({ "README.md": "# Fresh notes\n\nWhat this project is.\n", "docs/guide.md": "# Guide\n\nHow the team works.\n" })) {
    fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    fs.writeFileSync(path.join(folder, file), content);
  }
  const env = { ...process.env, GIT_AUTHOR_NAME: "C1", GIT_AUTHOR_EMAIL: "c1@example.test", GIT_COMMITTER_NAME: "C1", GIT_COMMITTER_EMAIL: "c1@example.test" };
  for (const args of [["init", "--initial-branch=main"], ["add", "."], ["commit", "-m", "Initial"]]) execFileSync("git", args, { cwd: folder, env, stdio: "ignore" });
  initializeContextRoomProject(folder, { title: "Fresh Notes" });
  const id = registerContextHubProject(folder, { title: "Fresh Notes" }).id;
  const hostRoot = contextHubHostRoot();
  fs.mkdirSync(hostRoot, { recursive: true });
  initializeContextRoomProject(hostRoot, { title: "Context Room Hub", allowedPaths: [], watchAllow: [] });
  const globalPreferencesPath = path.join(base, "preferences.json");
  writeGlobalContextRoomPreferences({ explorer: { computerRoot: process.env.HOME } }, globalPreferencesPath);
  const runtime = createMemoryServer({ root: hostRoot, registerInHub: false, globalPreferencesPath });
  await new Promise((resolve) => runtime.server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${runtime.server.address().port}`;
  return {
    origin, folder, id,
    file: (file) => `${origin}/?hub=1&project=${encodeURIComponent(id)}&view=file&file=${encodeURIComponent(file)}`,
    queued: (file) => buildDocQaReport(folder).queue.some((item) => item.path === file),
    async close() {
      await new Promise((resolve) => { runtime.server.close(resolve); runtime.server.closeAllConnections?.(); });
      await runtime.waitForShutdown?.();
      for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
      fs.rmSync(base, { recursive: true, force: true });
    },
  };
}

test("@daily F1: in a project just added, the queue opens with Accept; A writes the accepted version", async ({ page }) => {
  const hub = await freshProjectHub();
  try {
    // The way Mathis goes: the Hub home, the project, then a file of its queue.
    await page.goto(hub.origin + "/?hub=1");
    await page.locator('a[href*="' + hub.id + '"]').first().click();
    await expect(page.locator("#projectPageHead h2")).toHaveText("Fresh Notes", { timeout: 30_000 });
    // P1-9: where the app is (« project selected », « ready ») is not shown as a message.
    await expect(page.locator("#status")).toBeHidden();
    await page.getByRole("button", { name: /README\.md To review/ }).first().click();
    const card = page.locator("#reviewFlowBar");
    await expect(card).toContainText("Not accepted yet", { timeout: 15_000 });
    await expect(card.locator('[data-review-flow="accept"]')).toBeVisible();
    // P1-4: a file never accepted and kept by Git gets no Reject that would change nothing.
    await expect(card.locator('[data-review-flow="reject"]')).toHaveCount(0);
    // P1-6: no second decision place at the top.
    await expect(page.locator("[data-doc-review]")).toHaveCount(0);
    expect(hub.queued("README.md")).toBe(true);
    await page.keyboard.press("a");
    await expect.poll(() => hub.queued("README.md"), { timeout: 15_000 }).toBe(false);
    // P2-2: a save by the human in the app is not a line of « Recent decisions ».
    await page.route("**/api/context-hub/review-history?*", route => route.fulfill({ json: {
      receipts: [
        { id: "a", action: "accept", status: "verified", source: "internal", path: "README.md", undo: { available: false } },
        { id: "b", action: "accept", status: "verified", source: "file-review", path: "docs/guide.md", undo: { available: true } },
      ],
    } }));
    await page.waitForFunction(() => !state.reviewHistoryLoading);
    await page.evaluate(async () => {
      await loadReviewHistory();
      document.querySelector("#reviewHistoryPanel").open = true;
    });
    await expect(page.locator("#reviewHistoryPanel li strong")).toHaveText(["docs/guide.md"]);
  } finally {
    await hub.close();
  }
});

test("@daily P1-6, F9: a doc opened by URL or after a reload gets the same card; Later goes back to the project", async ({ page }) => {
  const hub = await freshProjectHub();
  try {
    const card = page.locator("#reviewFlowBar");
    for (const open of [() => page.goto(hub.file("docs/guide.md")), () => page.reload()]) {
      await open();
      await expect(card).toContainText("Not accepted yet · Accept, then edit.", { timeout: 30_000 });
      await expect(card.locator('[data-review-flow="accept"]')).toBeVisible();
      await expect(card.locator('[data-review-flow="later"]')).toContainText("L");
      await expect(card.locator('[data-review-flow="reject"]')).toHaveCount(0);
      await expect(page.locator("[data-doc-review]")).toHaveCount(0);
    }
    // F9: the same sentence at every width.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(card).toContainText("Accept, then edit.");
    await expect(card).toBeInViewport();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.keyboard.press("l");
    await expect(page.locator("#projectPageHead h2")).toHaveText("Fresh Notes", { timeout: 15_000 });
    expect(hub.queued("docs/guide.md")).toBe(true);
  } finally {
    await hub.close();
  }
});

test("@daily F7: while « Remove X? » waits, nothing says Saving; Cancel gives the focus back to Reject", async ({ page }) => {
  const hub = await freshProjectHub();
  try {
    fs.writeFileSync(path.join(hub.folder, "docs/new.md"), "# New\n\nNot in Git yet.\n");
    await page.goto(hub.file("docs/new.md"));
    const card = page.locator("#reviewFlowBar");
    await expect(card.locator('[data-review-flow="reject"]')).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press("r");
    const ask = page.getByRole("dialog", { name: "Remove new.md?" });
    await expect(ask).toBeVisible();
    await expect(card).toContainText("Waiting for your answer");
    await expect(card).not.toContainText("Saving");
    await expect(page.locator("#status")).not.toContainText(/saving/i);
    await ask.getByRole("button", { name: "Cancel" }).click();
    await expect(card.locator('[data-review-flow="reject"]')).toBeFocused();
    expect(fs.existsSync(path.join(hub.folder, "docs/new.md"))).toBe(true);
  } finally {
    await hub.close();
  }
});

test("@layout a paragraph replacement keeps local decisions separate from the whole file across widths", async ({ page }) => {
  const hub = await freshProjectHub();
  try {
    const guide = path.join(hub.folder, "docs/guide.md");
    const text = "# Guide\n\nWait thirty seconds before trying again.\n";
    fs.writeFileSync(guide, text);
    writeDocReviewDecision(hub.folder, "docs/guide.md", { status: "verified" });
    const updated = "# Guide\n\nDouble the delay after each failed attempt, up to five minutes.\n";
    fs.writeFileSync(guide, updated);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(hub.file("docs/guide.md"));
    const card = page.locator("#reviewFlowBar");
    const pair = page.locator('.external-review-doc [data-compare="review"]');
    await expect(pair.locator(".del.external-review-line")).toContainText("Wait thirty seconds");
    await expect(pair.locator(".add.external-review-line")).toContainText("Double the delay");
    await expect(pair).toHaveAttribute("data-before", "Accepted");
    await expect(pair).toHaveAttribute("data-after", "Proposed");
    await expect(card).toHaveClass(/review-side/);
    const before = pair.locator(".del.external-review-line");
    const after = pair.locator(".add.external-review-line");
    expect((await before.boundingBox()).x).toBeLessThan((await after.boundingBox()).x);
    const panel = await page.locator("#viewer .file-panel").boundingBox();
    expect(panel.x + panel.width).toBeLessThanOrEqual((await card.boundingBox()).x + 1);
    await expect(page.getByRole("group", { name: "Review this change" })).toHaveCount(1);
    await expect(card.locator("[data-review-flow=accept]")).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(card).not.toHaveClass(/review-side/);
    await expect(card).toBeInViewport();
    await expect.poll(async () => (await before.boundingBox()).x - (await after.boundingBox()).x).toBe(0);
    expect((await before.boundingBox()).y).toBeLessThan((await after.boundingBox()).y);
    expect(fs.readFileSync(guide, "utf8")).toBe(updated);
    expect(await hub.queued("docs/guide.md")).toBe(true);
  } finally { await hub.close(); }
});

test("@daily P1-4: Reject on an accepted doc changed by an agent, opened by URL, brings back the accepted text", async ({ page }) => {
  const hub = await freshProjectHub();
  try {
    const guide = path.join(hub.folder, "docs/guide.md");
    const accepted = fs.readFileSync(guide, "utf8");
    writeDocReviewDecision(hub.folder, "docs/guide.md", { status: "verified" });
    fs.writeFileSync(guide, accepted + "\nA line from an agent.\n");
    await page.goto(hub.file("docs/guide.md"));
    const card = page.locator("#reviewFlowBar");
    await expect(card).toContainText("This file changed", { timeout: 30_000 });
    await expect(card).toContainText("Accept or reject, then edit.");
    await expect(card.locator('[data-review-flow="reject"]')).toBeVisible();
    await page.keyboard.press("r");
    await expect.poll(() => fs.readFileSync(guide, "utf8"), { timeout: 30_000 }).toBe(accepted);
    await expect.poll(() => hub.queued("docs/guide.md"), { timeout: 15_000 }).toBe(false);
  } finally {
    await hub.close();
  }
});

// P1-14, F6: the Hub answers late on purpose; the page must not wait for it.
async function slowHub(page, ms = 6000) {
  await page.route(/\/api\/context-hub(\/(review-queue|refresh|attention))?(\?|$)/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await route.continue().catch(() => {});
  });
}

test("@daily P1-14: after the last decision of the flow, the project says Nothing to review at once", async ({ page }) => {
  const hub = await freshProjectHub();
  try {
    await page.goto(hub.origin + "/?hub=1");
    await page.locator('a[href*="' + hub.id + '"]').first().click();
    await expect(page.locator("#projectPageHead .pp-count")).toHaveText("2 to review", { timeout: 30_000 });
    await page.getByRole("button", { name: /README\.md To review/ }).first().click();
    const card = page.locator("#reviewFlowBar");
    await expect(card).toContainText("1 of 2", { timeout: 15_000 });
    await expect(card.locator('[data-review-flow="accept"]')).toBeVisible();
    await slowHub(page);
    await page.keyboard.press("a");
    await expect(card).toContainText("2 of 2", { timeout: 15_000 });
    await expect(card.locator('[data-review-flow="accept"]')).toBeVisible();
    await page.keyboard.press("a");
    await expect(page.locator("#projectPageHead .pp-count")).toHaveText("Nothing to review", { timeout: 4_000 });
    await expect.poll(() => buildDocQaReport(hub.folder).queue.length, { timeout: 15_000 }).toBe(0);
  } finally {
    await hub.close();
  }
});

test("@daily F6: after Trust, the count and the banner follow at once", async ({ page }) => {
  const hub = await freshProjectHub();
  try {
    await page.goto(hub.origin + "/?hub=1");
    await page.locator('a[href*="' + hub.id + '"]').first().click();
    await expect(page.locator("#projectPageHead .pp-count")).toHaveText("2 to review", { timeout: 30_000 });
    await page.locator("[data-pp-trust]").first().click();
    const ask = page.getByRole("dialog");
    await expect(ask.getByRole("button", { name: "Trust 2 files" })).toBeVisible({ timeout: 15_000 });
    await slowHub(page);
    await ask.getByRole("button", { name: "Trust 2 files" }).click();
    await expect(page.locator("#projectPageHead .pp-count")).toHaveText("Nothing to review", { timeout: 4_000 });
    await expect(page.locator("[data-pp-trust]")).toBeHidden({ timeout: 4_000 });
    await expect(page.getByRole("button", { name: /README\.md To review/ })).toHaveCount(0, { timeout: 4_000 });
    // P1-9: the whole confirmation is where Trust was pressed, with its Undo.
    const done = page.locator("#projectTrust");
    await expect(done).toContainText("Trusted 2 current versions. Agents now get them.");
    // The Hub answers at its own speed again (unroute(/context-hub/) removed nothing: the pattern differs).
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await done.getByRole("button", { name: "Undo…" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /Undo/ }).last().click();
    await expect(page.locator("#projectPageHead .pp-count")).toHaveText("2 to review", { timeout: 15_000 });
    await expect(page.locator("[data-pp-trust]")).toBeVisible({ timeout: 15_000 });
    expect(hub.queued("README.md")).toBe(true);
  } finally {
    await hub.close();
  }
});

test("@daily L10 P1 and F18: a letter typed in the text of a doc not accepted yet decides nothing; its Markdown signs are hidden", async ({ page }) => {
  const hub = await freshProjectHub();
  try {
    const readme = path.join(hub.folder, "README.md"), before = fs.readFileSync(readme, "utf8");
    await page.goto(hub.file("README.md"));
    const card = page.locator("#reviewFlowBar");
    await expect(card).toContainText("Not accepted yet", { timeout: 30_000 });
    const reader = page.locator("#docReader");
    // F18: the same rendering as the reader: no « # » before the title.
    await expect(reader.locator(".markdown-line").first()).toContainText("Fresh notes");
    await expect(reader.locator(".md-sign").first()).toBeHidden();
    // P1: a click in the text, then « a » and « r » (a word typed by mistake) change nothing, on disk or in the queue.
    await reader.getByText("What this project is.").click();
    await page.keyboard.type("ara");
    await page.waitForTimeout(1500);
    expect(hub.queued("README.md")).toBe(true);
    expect(fs.readFileSync(readme, "utf8")).toBe(before);
    await expect(card).toContainText("Not accepted yet");
    // Outside the text the key still decides.
    await card.click({ position: { x: 4, y: 4 } });
    await page.keyboard.press("a");
    await expect.poll(() => hub.queued("README.md"), { timeout: 15_000 }).toBe(false);
  } finally {
    await hub.close();
  }
});

test("@daily L10 a save whose answer is lost: the next save goes on the new revision, and every letter reaches the disk", async ({ page }) => {
  const hub = await freshProjectHub();
  try {
    const readme = path.join(hub.folder, "README.md");
    const statuses = [];
    let lost = 0;
    // The first save reaches the server and writes; its answer never comes back to the page.
    await page.route("**/api/file/save-reviewed", async (route) => {
      if (lost++ === 0) {
        statuses.push((await route.fetch()).status());
        await route.abort("failed");
      } else await route.continue();
    });
    page.on("response", (response) => { if (response.url().includes("/api/file/save-reviewed")) statuses.push(response.status()); });
    await page.goto(hub.file("README.md"));
    await expect(page.locator("#reviewFlowBar")).toContainText("Not accepted yet", { timeout: 30_000 });
    await page.locator("#reviewFlowBar").getByRole("button", { name: /Accept/ }).click();
    await expect(page.locator("#docReader[data-tap-edit]")).toBeVisible({ timeout: 15_000 });
    await page.locator("#docReader .markdown-line", { hasText: "What this project is." }).click();
    const editor = page.locator("#docEditor");
    await expect(editor).toBeFocused();
    await editor.evaluate((node) => { const end = node.value.indexOf("is.") + 3; node.setSelectionRange(end, end); });
    await editor.pressSequentially(" one", { delay: 60 });
    await expect.poll(() => fs.readFileSync(readme, "utf8"), { timeout: 10_000 }).toContain("is. one");
    await editor.pressSequentially(" two", { delay: 60 });
    await expect.poll(() => fs.readFileSync(readme, "utf8"), { timeout: 15_000 }).toContain("What this project is. one two");
    expect(statuses[0]).toBe(200);
    await expect(page.locator(".doc-save-failed")).toHaveCount(0);
  } finally {
    await hub.close();
  }
});

test("@daily L10 saves while typing: no save is refused, the file never leaves the disk, and every letter is kept", async ({ page }) => {
  const hub = await freshProjectHub();
  try {
    const readme = path.join(hub.folder, "README.md");
    const statuses = [];
    // Each save answers late, so a second save would start while the first one runs if saves were not in series.
    await page.route("**/api/file/save-reviewed", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 700));
      await route.continue();
    });
    page.on("response", (response) => { if (response.url().includes("/api/file/save-reviewed")) statuses.push(response.status()); });
    await page.goto(hub.file("README.md"));
    await expect(page.locator("#reviewFlowBar")).toContainText("Not accepted yet", { timeout: 30_000 });
    // « Accept, then edit »: the essai 2 path.
    await page.locator("#reviewFlowBar").getByRole("button", { name: /Accept/ }).click();
    await expect.poll(() => hub.queued("README.md"), { timeout: 15_000 }).toBe(false);
    await expect(page.locator("#docReader[data-tap-edit]")).toBeVisible({ timeout: 15_000 });
    await page.locator("#docReader .markdown-line", { hasText: "What this project is." }).click();
    const editor = page.locator("#docEditor");
    await expect(editor).toBeFocused();
    await editor.evaluate((node) => { const end = node.value.indexOf("is.") + 3; node.setSelectionRange(end, end); });
    let missing = 0;
    for (const word of [" one", " two", " three", " four", " five"]) {
      await editor.pressSequentially(word, { delay: 60 });
      if (!fs.existsSync(readme)) missing += 1;
      // Longer than the autosave delay: a save starts, and the next word is typed while it runs.
      await page.waitForTimeout(2300);
      if (!fs.existsSync(readme)) missing += 1;
    }
    await expect.poll(() => fs.readFileSync(readme, "utf8"), { timeout: 20_000 }).toContain("What this project is. one two three four five");
    expect(missing).toBe(0);
    expect(statuses.length).toBeGreaterThan(1);
    expect(statuses.filter((status) => status !== 200)).toEqual([]);
  } finally {
    await hub.close();
  }
});
