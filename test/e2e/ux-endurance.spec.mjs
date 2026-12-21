import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { test, expect } from "@playwright/test";
import { openFileTree, readerAction } from "./workspace-actions.mjs";
import { LAYOUT_CONTRACT } from "./layout-contract.mjs";

function fixture() {
  const fixturePath = process.env.CONTEXT_ROOM_E2E_FIXTURE;
  if (!fixturePath) throw new Error("Missing Context Room UX fixture");
  return JSON.parse(fs.readFileSync(fixturePath, "utf8"));
}

function workspaceId(url) {
  return new URL(url).searchParams.get("workspace") || "";
}

async function waitForBoot(page) {
  await expect(page.locator("body")).not.toHaveClass(/app-booting/);
  await expect(page.locator("body")).not.toHaveClass(/app-recovery/);
  await expect.poll(async () => {
    const diagnostics = await page.locator("body").getAttribute("data-workspace-diagnostics");
    return JSON.parse(diagnostics || "{}").phase || "";
  }, { message: "Workspace boot reaches ready" }).toBe("ready");
  const diagnostics = JSON.parse(await page.locator("body").getAttribute("data-workspace-diagnostics") || "{}");
  expect(diagnostics.bootCount).toBeGreaterThan(0);
  await new Promise((resolve) => setTimeout(resolve, 75));
  const settled = JSON.parse(await page.locator("body").getAttribute("data-workspace-diagnostics") || "{}");
  expect(settled.bootCount).toBe(diagnostics.bootCount);
  expect(settled.clientInstanceId).toBe(diagnostics.clientInstanceId);
}

async function waitForReady(page) {
  await waitForBoot(page);
  await expect(page.locator("#reviewQueueHeading")).toBeVisible();
}

async function waitForWorkspaceBackgroundIdle(page) {
  await expect.poll(() => page.evaluate(() => ({
    projectOpening: Boolean(state.contextHubInitialProjectOpen),
    projectBusy: Boolean(state.contextHubBusy),
    projectExplorerBusy: Boolean(state.globalProjectExplorerLoading?.size || state.explorerRelatedLoading?.size),
    projectSettingsBusy: Boolean(state.globalProjectSettingsLoading?.size || state.globalProjectSettingsPrefetching?.size),
    projectAttentionBusy: Boolean(state.contextAttentionLoading),
    registrationBusy: Boolean(state.workspaceRegistrationPromise),
    presenceBusy: Boolean(state.workspacePresenceDrainPromise || state.workspacePresenceQueued || state.sessionStateTimer),
    runtimeRefreshBusy: Boolean(state.runtimeContextHubRefreshPromise || state.runtimeContextHubRefreshTimer),
    hostedRefreshBusy: Boolean(state.hostedReviewRefreshPromise || state.hostedReviewRefreshTimer || state.hostedReviewRefreshPending),
    snapshotRefreshBusy: Boolean(state.contextHubSnapshotPollTimer || state.contextHub?.freshness?.refreshing),
    reportsBusy: Boolean(
      state.refreshInFlight
      || state.reportsRefreshInFlight
      || state.backgroundRefreshTimer
      || state.backgroundRefreshPendingOptions
      || state.localForegroundRefreshTimer
    ),
  }))).toEqual({
    projectOpening: false,
    projectBusy: false,
    projectExplorerBusy: false,
    projectSettingsBusy: false,
    projectAttentionBusy: false,
    registrationBusy: false,
    presenceBusy: false,
    runtimeRefreshBusy: false,
    hostedRefreshBusy: false,
    snapshotRefreshBusy: false,
    reportsBusy: false,
  });
}

function explorerOpenControl(page) {
  return page.locator("#explorerOpen:visible, #sidebarToggle:visible").first();
}

async function ensureExplorerOpen(page) {
  const app = page.locator(".app");
  if (await app.evaluate((node) => node.classList.contains("sidebar-collapsed"))) {
    await explorerOpenControl(page).click();
  }
  await expect(app).not.toHaveClass(/sidebar-collapsed/);
}

async function closeExplorerDrawer(page) {
  if ((page.viewportSize()?.width || 0) > 980) return;
  const app = page.locator(".app");
  if (!await app.evaluate((node) => node.classList.contains("sidebar-collapsed"))) {
    await page.locator("#sidebarToggle").click();
  }
  await expect(app).toHaveClass(/sidebar-collapsed/);
}

async function openProject(page, projectTitle) {
  const startedAt = performance.now();
  await ensureExplorerOpen(page);
  const projectsButton = page.locator('[data-global-explorer-mode="projects"]');
  if (await projectsButton.getAttribute("aria-pressed") !== "true") await projectsButton.click();
  const currentScope = page.locator("#globalExplorerScope strong");
  if (await currentScope.isVisible().catch(() => false)) {
    if ((await currentScope.textContent())?.trim() === projectTitle) return performance.now() - startedAt;
    const back = page.locator("[data-global-explorer-back]");
    if (await back.isVisible().catch(() => false)) await back.click();
  }
  const row = page.locator("a.global-project-row", { hasText: projectTitle }).first();
  await expect(row).toBeVisible();
  await row.click();
  await expect(page.locator("#globalExplorerScope strong")).toHaveText(projectTitle);
  return performance.now() - startedAt;
}

async function openProjectFile(page, filePath) {
  const startedAt = performance.now();
  const phases = [];
  await openFileTree(page);
  const segments = filePath.split("/");
  for (let index = 1; index < segments.length; index += 1) {
    const folderPath = segments.slice(0, index).join("/");
    const folderSelector = `[data-global-project-folder="${folderPath}"]`;
    await expect.poll(async () => {
      const folder = page.locator(folderSelector).first();
      if (!await folder.count()) return "missing";
      if (await folder.getAttribute("aria-expanded") !== "true") await folder.click();
      return await page.locator(folderSelector).first().getAttribute("aria-expanded");
    }, { message: `Expand ${folderPath} in Explorer` }).toBe("true");
    phases.push({ step: "expand:" + folderPath, elapsedMs: performance.now() - startedAt });
  }
  const row = page.locator(`[data-global-project-file="${filePath}"]`).first();
  await expect(row).toBeVisible();
  await row.click();
  phases.push({ step: "click", elapsedMs: performance.now() - startedAt });
  await expect(page.locator("#workspaceTitle")).toContainText(filePath.split("/").pop());
  await expect(page.locator("#viewer")).toBeVisible();
  // Below the desktop width the app closes the Explorer drawer once the open
  // succeeds, after the title changes. Wait for it, or a following
  // ensureExplorerOpen can reopen the drawer just before that close.
  if (!await page.evaluate(() => isExplorerDesktopViewport())) await expect(page.locator(".app")).toHaveClass(/sidebar-collapsed/);
  const elapsedMs = performance.now() - startedAt;
  (page.__soakFilePhases ||= []).push({ filePath, elapsedMs, phases, resources: (page.__soakRequests || []).slice(-12) });
  return elapsedMs;
}

async function openSettings(page, section = "") {
  await page.locator("#settingsButton").click();
  await expect(page).toHaveURL(/(?:\?|&)view=settings(?:&|$)/);
  await waitForBoot(page);
  await expect(page.locator("#settingsPage")).toBeVisible();
  if (!section) return;
  const target = page.locator(`[data-settings-section-target="${section}"]`);
  await expect(target).toBeVisible();
  await target.click();
  await expect(target).toHaveAttribute("aria-selected", "true");
}

async function openHome(page) {
  await page.locator("#brandHome").click();
  await expect(page).toHaveURL(/(?:\?|&)view=hub(?:&|$)/);
  await waitForReady(page);
}

async function selectWorktree(page, index) {
  const select = page.getByLabel("Choose worktree");
  if (!await select.isVisible().catch(() => false)) return;
  const values = await select.locator("option").evaluateAll((options) => options.map((option) => option.value));
  if (values.length < 2) return;
  const value = values[index % values.length];
  if (await select.inputValue() === value) return;
  await select.selectOption(value);
  await expect(page).toHaveURL((url) => url.searchParams.get("project") === value);
  await waitForBoot(page);
  await expect(page.getByLabel("Choose worktree")).toHaveValue(value);
}

async function toggleSettingsDisclosure(page) {
  const summary = page.locator("#settings-content details summary").first();
  if (!await summary.isVisible().catch(() => false)) return;
  await summary.click();
  await summary.click();
}

async function collectMetrics(page, requestCount) {
  const client = await page.context().newCDPSession(page);
  await client.send("Performance.enable");
  await client.send("HeapProfiler.collectGarbage");
  const result = await client.send("Performance.getMetrics");
  await client.detach();
  const metrics = Object.fromEntries(result.metrics.map(({ name, value }) => [name, value]));
  const workspaceCount = await page.evaluate(async () => (await (await fetch("/api/workspaces")).json()).workspaces.length);
  return {
    heap: metrics.JSHeapUsedSize || 0,
    documents: metrics.Documents || 0,
    nodes: metrics.Nodes || 0,
    domNodes: await page.locator("*").count(),
    requests: requestCount(),
    workspaceCount,
  };
}

function assertStableMetrics(baseline, final) {
  expect(final.heap).toBeLessThan(baseline.heap * 1.6 + 12_000_000);
  expect(final.nodes).toBeLessThan(baseline.nodes * 1.35 + 1_000);
  expect(final.domNodes).toBeLessThan(baseline.domNodes * 1.35 + 1_000);
  expect(final.documents).toBeLessThanOrEqual(baseline.documents + 2);
  expect(final.workspaceCount).toBeLessThanOrEqual(baseline.workspaceCount + 1);
}

function assertNoSustainedGrowth(samples, key, toleratedGrowth) {
  if (samples.length < 4) return;
  let streak = 0;
  for (let index = 1; index < samples.length; index += 1) {
    if (samples[index][key] > samples[index - 1][key] + toleratedGrowth) streak += 1;
    else streak = 0;
    expect(streak, `${key} grew across four consecutive checkpoints`).toBeLessThan(4);
  }
}

function attachFailureGuards(page) {
  const failures = [];
  let requests = 0;
  page.on("request", () => { requests += 1; });
  page.on("pageerror", (error) => failures.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") failures.push(`console: ${message.text()}`);
  });
  page.on("response", (response) => {
    if ([403, 404, 409].includes(response.status()) || response.status() >= 500) failures.push(`http ${response.status()}: ${response.url()}`);
  });
  return { failures, requestCount: () => requests };
}

// The UI retries `GET /api/context-hub/attention` quietly when another writer holds the
// registry lock (409 context_hub_registry_busy, seen under load on a shared runner). Drop
// only those responses, each with its one matching browser console line; every other 403/409 still fails.
function consumeRetriedAttentionBusy(failures) {
  const consoleLine = "console: Failed to load resource: the server responded with a status of 409 (Conflict)";
  for (let index = failures.length - 1; index >= 0; index -= 1) {
    // The boot catalogue and review-queue reads retry the same lock the same way.
    if (!/^http 409: \S*\/api\/context-hub\/(?:attention|catalog|review-queue|sections)(?:\?|$)/.test(failures[index])) continue;
    failures.splice(index, 1);
    const consoleIndex = failures.indexOf(consoleLine);
    if (consoleIndex >= 0) failures.splice(consoleIndex, 1);
  }
}

function consumeExpectedConflictConsole(failures) {
  const expected = "console: Failed to load resource: the server responded with a status of 409 (Conflict)";
  const matches = failures.reduce((indexes, failure, index) => failure === expected ? [...indexes, index] : indexes, []);
  expect(matches.length, "the intentional stale write emits at most one browser conflict error").toBeLessThanOrEqual(1);
  if (matches.length) failures.splice(matches[0], 1);
  const httpMatches = failures.reduce((indexes, failure, index) => /^http 409: .*\/api\/file(?:\?|$)/.test(failure) ? [...indexes, index] : indexes, []);
  expect(httpMatches.length, "the intentional stale write emits at most one file conflict response").toBeLessThanOrEqual(1);
  if (httpMatches.length) failures.splice(httpMatches[0], 1);
}

function consumeExpectedDuplicateRegistrationFailures(failures, startIndex, { notFound = true } = {}) {
  const expectedPaths = new Set(["/api/file", "/api/file/diff", "/api/file/review-base"]);
  const consumedIndexes = new Set();
  const consumedPaths = new Set();
  for (let index = startIndex; index < failures.length; index += 1) {
    // Since #92 a read against the not-yet-registered duplicate answers 403
    // file_path_not_allowed instead of a plain 500. Since 06a2864 it answers 404
    // file_not_found: sent without the target-project header, it reads under the
    // Hub root. All are the same transient read. The primary page binds its
    // project before it reads, so a 404 there is a real failure (notFound: false).
    const match = failures[index].match(/^http (403|404|409|500): (\S+)$/);
    if (!match || (match[1] === "404" && !notFound)) continue;
    const pathname = new URL(match[2]).pathname;
    if (!expectedPaths.has(pathname)) continue;
    expect(consumedPaths.has(pathname), `${pathname} fails at most once while the duplicate workspace registers`).toBe(false);
    consumedPaths.add(pathname);
    consumedIndexes.add(index);
    const statusText = { 403: "Forbidden", 404: "Not Found", 409: "Conflict", 500: "Internal Server Error" }[match[1]];
    const expectedConsole = `console: Failed to load resource: the server responded with a status of ${match[1]} (${statusText})`;
    if (failures[index + 1] === expectedConsole) consumedIndexes.add(index + 1);
  }
  [...consumedIndexes].sort((left, right) => right - left).forEach((index) => failures.splice(index, 1));
}

test("@smoke duplicate registration consumes only its transient stale file reads", () => {
  const failures = [
    "http 409: http://127.0.0.1/api/file?path=before.md",
    "http 500: http://127.0.0.1/api/file?path=docs%2FREADME.md",
    "console: Failed to load resource: the server responded with a status of 500 (Internal Server Error)",
    "http 409: http://127.0.0.1/api/file/diff?path=docs%2FREADME.md",
    "http 500: http://127.0.0.1/api/reports",
    "console: Failed to load resource: the server responded with a status of 500 (Internal Server Error)",
    "pageerror: unexpected duplicate failure",
    "http 403: http://127.0.0.1/api/file/review-base?path=docs%2FREADME.md",
    "console: Failed to load resource: the server responded with a status of 403 (Forbidden)",
    "http 403: http://127.0.0.1/api/reports",
    "http 404: http://127.0.0.1/api/reports",
    "console: Failed to load resource: the server responded with a status of 404 (Not Found)",
  ];

  const primary = [
    "http 404: http://127.0.0.1/api/file?path=docs%2FREADME.md",
    "console: Failed to load resource: the server responded with a status of 404 (Not Found)",
  ];
  consumeExpectedDuplicateRegistrationFailures(primary, 0, { notFound: false });
  expect(primary).toHaveLength(2);
  consumeExpectedDuplicateRegistrationFailures(failures, 1);

  expect(failures).toEqual([
    "http 409: http://127.0.0.1/api/file?path=before.md",
    "http 500: http://127.0.0.1/api/reports",
    "console: Failed to load resource: the server responded with a status of 500 (Internal Server Error)",
    "pageerror: unexpected duplicate failure",
    "http 403: http://127.0.0.1/api/reports",
    "http 404: http://127.0.0.1/api/reports",
    "console: Failed to load resource: the server responded with a status of 404 (Not Found)",
  ]);
});

async function exerciseResponsiveExplorer(page) {
  for (const width of [390, 640, 768, 980, 981, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: width <= 640 ? 844 : 900 });
    await ensureExplorerOpen(page);
    await page.locator("#sidebarToggle").click();
    const openControl = explorerOpenControl(page);
    await expect(openControl).toBeVisible();
    await expect(openControl).toHaveAttribute("aria-label", "Open explorer");
    await expect(page.locator("#brandHome")).toBeVisible();
    const overlap = await openControl.evaluate((toggle) => {
      const brand = document.querySelector("#brandHome")?.getBoundingClientRect();
      const control = toggle.getBoundingClientRect();
      if (!brand) return false;
      return !(brand.right <= control.left || brand.left >= control.right || brand.bottom <= control.top || brand.top >= control.bottom);
    });
    expect(overlap).toBe(false);
    const hiddenExplorerIsFocusable = await page.evaluate(() => {
      const sidebar = document.querySelector(".app > aside");
      const target = sidebar?.querySelector("button, a, input, select, textarea, [tabindex]");
      if (!sidebar || (!sidebar.inert && !sidebar.hidden) || !target) return false;
      target.focus();
      return sidebar.contains(document.activeElement);
    });
    expect(hiddenExplorerIsFocusable).toBe(false);
    await openControl.click();
    if (width <= 980) {
      await expect(page.locator("#sidebarToggle")).toBeFocused();
      await expect(page.locator(".app > main")).toHaveAttribute("inert", "");
      await expect(page.locator(".app > main")).toHaveAttribute("aria-hidden", "true");
      await page.keyboard.press("Escape");
      await expect(page.locator(".app")).toHaveClass(/sidebar-collapsed/);
      await expect(page.locator(".app > main")).not.toHaveAttribute("inert", "");
      await expect(openControl).toBeFocused();
      await openControl.click();
    }
    await expect(page.locator('[data-global-explorer-mode="projects"]')).toHaveAttribute("aria-pressed", /true|false/);
    if (width === 390) {
      const compactControls = page.locator("#sidebarToggle, #brandHome, [data-global-explorer-mode=projects]");
      for (let index = 0; index < await compactControls.count(); index += 1) {
        const box = await compactControls.nth(index).boundingBox();
        expect(box?.height || 0).toBeGreaterThanOrEqual(44);
      }
      // Routine status should not add a row on a phone. An outage still has to be legible.
      const messages = await page.locator("#status").evaluate((status) => {
        const previous = status.textContent;
        try {
          setStatus("project selected");
          const quiet = status.offsetHeight;
          setStatus("project selected · Shared offline");
          const visible = status.offsetHeight > 0 && getComputedStyle(status).visibility === "visible";
          return { quiet, visible };
        } finally { setStatus(previous); }
      });
      expect(messages).toEqual({ quiet: 0, visible: true });
    }
  }
}

async function assertMobileWorkbenchLayout(page, { fileUrl, settingsUrl }) {
  await page.setViewportSize({ width: 390, height: 844 });
  await waitForWorkspaceBackgroundIdle(page);
  await page.goto(settingsUrl);
  await waitForBoot(page);
  await expect(page.locator("#settingsPage")).toBeVisible();
  // T-c1 L5 (P2-14): the footer shows only with something to save; one changed group brings it back.
  const footer = page.locator(".settings-footer");
  await expect(footer).toBeHidden();
  await page.evaluate(() => { state.settingsDirtyGroups.add("layout-check"); updateSettingsSaveState(); });
  await expect(footer).toBeVisible();
  const footerBox = await footer.boundingBox();
  expect(footerBox?.y || 0).toBeGreaterThanOrEqual(0);
  expect((footerBox?.y || 0) + (footerBox?.height || 0)).toBeLessThanOrEqual(844);

  await waitForWorkspaceBackgroundIdle(page);
  await page.goto(fileUrl);
  await waitForBoot(page);
  await expect(page.locator("#viewer")).toBeVisible();
  const layout = await page.evaluate(() => {
    const brand = document.querySelector("#brandHome")?.getBoundingClientRect();
    const brandLabel = document.querySelector("#brandHome strong")?.getBoundingClientRect();
    const header = document.querySelector(".file-panel > header")?.getBoundingClientRect();
    const content = document.querySelector(".file-panel .doc-content, .file-panel .doc-editor")?.getBoundingClientRect();
    return {
      brandFits: Boolean(brand && brandLabel && brandLabel.right <= brand.right + 1),
      fileHeaderFits: Boolean(header && header.right <= window.innerWidth + 1),
      fileContentStartsAfterHeader: Boolean(header && content && content.top >= header.bottom - 1),
    };
  });
  expect(layout).toEqual({ brandFits: true, fileHeaderFits: true, fileContentStartsAfterHeader: true });
}

async function expectHorizontalPadding(page, selector, expected, { first = false } = {}) {
  const locator = first ? page.locator(`${selector}:visible`).first() : page.locator(selector);
  await expect(locator).toBeVisible();
  const expectedPadding = typeof expected === "number" ? { left: expected, right: expected } : expected;
  await expect(locator).toHaveCSS("padding-left", `${expectedPadding.left}px`);
  await expect(locator).toHaveCSS("padding-right", `${expectedPadding.right}px`);
  const insideViewport = await locator.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return rect.left >= -1 && rect.right <= window.innerWidth + 1;
  });
  expect(insideViewport).toBe(true);
}

async function expectNoHorizontalOverflow(page) {
  const overflow = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    body: document.body.scrollWidth - document.body.clientWidth,
  }));
  expect(overflow.document).toBeLessThanOrEqual(1);
  expect(overflow.body).toBeLessThanOrEqual(1);
}

async function expectChildrenInsideContentBox(page, selector) {
  const overflow = await page.locator(selector).evaluate((node) => {
    const style = getComputedStyle(node);
    const rect = node.getBoundingClientRect();
    const left = rect.left + Number.parseFloat(style.paddingLeft);
    const right = rect.right - Number.parseFloat(style.paddingRight);
    return [...node.children]
      .filter((child) => child.getClientRects().length > 0)
      .filter((child) => !["absolute", "fixed"].includes(getComputedStyle(child).position))
      .map((child) => {
        const childRect = child.getBoundingClientRect();
        return { left: childRect.left - left, right: childRect.right - right };
      })
      .filter(({ left: leftDelta, right: rightDelta }) => leftDelta < -1 || rightDelta > 1);
  });
  expect(overflow, `${selector} keeps every direct child inside its content box`).toEqual([]);
}

async function assertWorkbenchGutters(page, data, width) {
  const { breakpoints, spacing } = LAYOUT_CONTRACT;
  const compact = width <= breakpoints.mobileMax;
  const gutter = compact ? spacing.mobileWorkbench : spacing.workbench;
  const inspectorGutter = compact ? spacing.mobileInspector : spacing.inspector;
  const dialogGutter = compact ? spacing.mobileDialog : spacing.dialog;
  await page.setViewportSize({ width, height: compact ? 844 : 900 });
  await page.goto(`${data.origin}/?hub=1&project=${encodeURIComponent(data.projects.atlas.id)}&view=hub`);
  await waitForReady(page);
  await ensureExplorerOpen(page);
  await expectHorizontalPadding(page, ".app > aside", spacing.explorer);
  await expectChildrenInsideContentBox(page, ".app > aside");
  await closeExplorerDrawer(page);

  if (width <= breakpoints.drawerMax) {
    await expectHorizontalPadding(page, ".workspace-dock", { left: 48, right: spacing.mobileWorkbench });
  } else {
    // The title and actions are now the first row. The brand is in the sidebar.
    await expect(page.locator("aside #brandHome")).toBeVisible();
    await expectHorizontalPadding(page, "#projectPageHead", gutter);
  }
  await expectHorizontalPadding(page, "#reviewQueuePanel > header", gutter);
  await expectHorizontalPadding(page, "#reviewQueueTools > summary", gutter);
  if (await page.locator("#reviewHistoryPanel").isVisible()) {
    await expectHorizontalPadding(page, "#reviewHistoryPanel > summary", gutter);
  }
  await page.locator("#reviewQueueTools").evaluate((node) => { node.open = true; });
  await expectHorizontalPadding(page, ".context-room-review-toolbar", gutter);
  await expectHorizontalPadding(page, "#reviewQueue :is(.context-room-proposal-row, .context-hub-review-item, .review-item)", gutter, { first: true });
  const hubFolders = await page.locator("#hubFolders").evaluate((node) => {
    const style = getComputedStyle(node);
    const rect = node.getBoundingClientRect();
    return {
      childCount: node.childElementCount,
      visible: node.getClientRects().length > 0 && style.visibility !== "hidden",
      paddingLeft: Number.parseFloat(style.paddingLeft),
      paddingRight: Number.parseFloat(style.paddingRight),
      insideViewport: rect.left >= -1 && rect.right <= window.innerWidth + 1,
    };
  });
  if (hubFolders.childCount > 0) {
    expect(hubFolders.visible).toBe(true);
    expect(hubFolders.paddingLeft).toBe(gutter);
    expect(hubFolders.paddingRight).toBe(gutter);
    expect(hubFolders.insideViewport).toBe(true);
  } else {
    expect(hubFolders.visible).toBe(false);
  }
  const projectInspection = page.locator(".global-project-inspection");
  if (await projectInspection.isVisible().catch(() => false)) {
    await expectHorizontalPadding(page, "#contextHealthPanel > header", inspectorGutter);
    await expectHorizontalPadding(page, ".global-project-inspection", inspectorGutter);
    await expectChildrenInsideContentBox(page, ".global-project-inspection");
  }
  await expectNoHorizontalOverflow(page);

  await openSettings(page);
  await expectHorizontalPadding(page, "#settingsCard > .settings-page-header", gutter);
  const settingsSearch = page.locator("#settingsSearch");
  const settingsSearchGeometry = await settingsSearch.evaluate((node) => {
    const style = getComputedStyle(node);
    const rect = node.getBoundingClientRect();
    const icon = document.querySelector(".settings-search-icon");
    const iconRect = icon?.getBoundingClientRect();
    return {
      rightPadding: Number.parseFloat(style.paddingRight),
      insideViewport: rect.left >= -1 && rect.right <= window.innerWidth + 1,
      iconRight: iconRect ? Math.round(rect.right - iconRect.right) : -1,
      iconCenterDelta: iconRect ? Math.abs((rect.top + rect.height / 2) - (iconRect.top + iconRect.height / 2)) : Infinity,
    };
  });
  expect(settingsSearchGeometry.rightPadding).toBeGreaterThanOrEqual(38);
  expect(settingsSearchGeometry.iconRight).toBe(spacing.mobileWorkbench);
  expect(settingsSearchGeometry.iconCenterDelta).toBeLessThanOrEqual(0.5);
  expect(settingsSearchGeometry.insideViewport).toBe(true);
  await expectHorizontalPadding(page, ".settings-section-head", gutter, { first: true });
  await expectHorizontalPadding(page, ".settings-section-body", gutter, { first: true });
  await expectNoHorizontalOverflow(page);

  const settingsTabs = page.locator("[data-settings-section-target]");
  for (let index = 0; index < await settingsTabs.count(); index += 1) {
    const tab = settingsTabs.nth(index);
    const section = await tab.getAttribute("data-settings-section-target");
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    const sectionGeometry = await page.evaluate((expectedGutter) => {
      const visible = (element) => element.getClientRects().length > 0;
      const horizontalPadding = (element) => {
        const style = getComputedStyle(element);
        return [Number.parseFloat(style.paddingLeft), Number.parseFloat(style.paddingRight)];
      };
      const surfacePadding = [...document.querySelectorAll(".settings-section-head, .settings-section-body, .settings-footer")]
        .filter(visible)
        .map(horizontalPadding);
      const clippedControls = [...document.querySelectorAll("#settings-content input, #settings-content select, #settings-content textarea, #settings-content button")]
        .filter(visible)
        .filter((element) => {
          const rect = element.getBoundingClientRect();
          return rect.left < -1 || rect.right > window.innerWidth + 1;
        }).length;
      return {
        aligned: surfacePadding.every(([left, right]) => left === expectedGutter && right === expectedGutter),
        clippedControls,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    }, gutter);
    expect(sectionGeometry.aligned, `Settings ${section} uses the shared gutter`).toBe(true);
    expect(sectionGeometry.clippedControls, `Settings ${section} keeps controls in view`).toBe(0);
    expect(sectionGeometry.overflow, `Settings ${section} has no page overflow`).toBeLessThanOrEqual(1);
  }

  await ensureExplorerOpen(page);
  await openProjectFile(page, "docs/README.md");
  // Below the desktop breakpoint the app closes the drawer itself once the
  // file is open. Clicking the toggle here raced that close: the toggle slid
  // out of the viewport and the click retried until the test timed out.
  if (width <= 980) await expect(page.locator(".app")).toHaveClass(/sidebar-collapsed/);
  await expectHorizontalPadding(page, ".file-panel > header", gutter);
  await expectNoHorizontalOverflow(page);

  await readerAction(page, "Context");
  await expectHorizontalPadding(page, ".document-context-head", inspectorGutter);
  await expectHorizontalPadding(page, ".document-context-body", inspectorGutter);
  await expectNoHorizontalOverflow(page);
  await page.locator("#documentContextClose").click();

  await readerAction(page, "Local graph");
  await expect(page.locator("#graphPage")).toBeVisible();
  await expectHorizontalPadding(page, ".graph-toolbar", gutter);
  await expectHorizontalPadding(page, ".graph-filterbar", gutter);
  const filterbar = await page.locator(".graph-filterbar").evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return { height: rect.height, singleRow: node.scrollHeight <= node.clientHeight + 1 };
  });
  // Filters wrap onto a second row instead of scrolling sideways (F23); at most two rows.
  expect(filterbar.height).toBeLessThanOrEqual(width <= 639 ? 60 : 110);
  expect(filterbar.singleRow).toBe(true);
  await expectNoHorizontalOverflow(page);

  const themeGeometry = await page.evaluate((expectedGutter) => {
    const root = document.documentElement;
    const initialTheme = root.dataset.fileTheme;
    const initialMode = root.dataset.colorMode;
    const themes = ["context-room", "vscode-dark", "github-dark", "dracula", "solarized-dark", "light-plus"];
    const results = [];
    for (const theme of themes) {
      root.dataset.fileTheme = theme;
      root.dataset.colorMode = theme === "context-room" ? "dark" : initialMode;
      const toolbar = getComputedStyle(document.querySelector(".graph-toolbar"));
      results.push({ theme, left: Number.parseFloat(toolbar.paddingLeft), right: Number.parseFloat(toolbar.paddingRight) });
    }
    root.dataset.fileTheme = initialTheme;
    root.dataset.colorMode = initialMode;
    return results.map((entry) => ({ ...entry, aligned: entry.left === expectedGutter && entry.right === expectedGutter }));
  }, gutter);
  expect(themeGeometry.every(({ aligned }) => aligned), JSON.stringify(themeGeometry)).toBe(true);

  if (width === 1440 || width === 390) {
    await page.goto(`${data.origin}/?hub=1&view=hub`);
    await waitForReady(page);
    await closeExplorerDrawer(page);

    await page.keyboard.press("ControlOrMeta+k");
    const picker = "#contextHubProjectPicker:not([hidden])";
    await expectHorizontalPadding(page, `${picker} .context-hub-project-picker-head`, dialogGutter);
    await expectHorizontalPadding(page, `${picker} .context-hub-project-picker-search-wrap`, dialogGutter);
    await expectHorizontalPadding(page, `${picker} .context-hub-project-picker-footer`, dialogGutter);
    await expectChildrenInsideContentBox(page, `${picker} .context-hub-project-picker-dialog`);
    await page.keyboard.press("Escape");

    await page.evaluate(() => window.showConfirmDialog({
      title: "Spacing check",
      body: "Keep dialog content aligned at every viewport.",
      confirmVariant: "secondary",
    }));
    await expectHorizontalPadding(page, ".confirm-backdrop", dialogGutter);
    await expectHorizontalPadding(page, ".confirm-dialog", dialogGutter);
    await expectChildrenInsideContentBox(page, ".confirm-dialog");
    await page.keyboard.press("Escape");

    const proposal = page.locator('[data-context-room-review-entry]:has([data-source="shared"])').first();
    const proposalOpen = proposal.locator("[data-context-room-review]");
    await expect(proposalOpen).toBeEnabled();
    await proposalOpen.click();
    await expect(page).toHaveURL((url) => url.origin === new URL(data.origin).origin
      && /^\/reviews\/[^/]+\/?$/.test(url.pathname)
      && url.searchParams.get("view") === "proposal");
    await waitForBoot(page);
    await expect(page.locator("#proposalReviewPage")).toBeVisible();
    await expectHorizontalPadding(page, ".proposal-review-head", gutter);
    await expectHorizontalPadding(page, ".proposal-review-meta", gutter);
    await expectHorizontalPadding(page, ".proposal-review-file", gutter, { first: true });
    await expectNoHorizontalOverflow(page);
  }
}

test("@smoke Context Room keeps its critical workspace state stable", async ({ page, context }, testInfo) => {
  const data = fixture();
  const guard = attachFailureGuards(page);
  // Exercise real navigation with the browser's own timers. Simulated time is
  // installed only by the duration/soak scenarios that explicitly advance it.
  await page.goto(`${data.origin}/?hub=1&view=hub`);
  await waitForReady(page);

  const reusedSummaryUrl = await page.evaluate(() => contextRoomProposalReviewUrl(`${window.location.origin}/?view=hub&file=stale.md&select=stale.md`));
  expect(new URL(reusedSummaryUrl).searchParams.get("view")).toBe("proposal");
  expect(new URL(reusedSummaryUrl).searchParams.has("file")).toBe(false);
  expect(new URL(reusedSummaryUrl).searchParams.has("select")).toBe(false);

  const proposal = page.locator('[data-context-room-review-entry]:has([data-source="shared"])').first();
  await expect(proposal).toBeVisible();
  const proposalOpen = proposal.locator("[data-context-room-review]");
  await expect(proposalOpen).toBeEnabled();
  await proposalOpen.click();
  await expect(page).toHaveURL((url) => url.origin === new URL(data.origin).origin
    && /^\/reviews\/[^/]+\/?$/.test(url.pathname)
    && url.searchParams.get("view") === "proposal"
    && Boolean(url.searchParams.get("returnTo")));
  await expect(page.locator("#proposalReviewPage")).toBeVisible();
  await expect(page.locator("#proposalDockReject")).toBeVisible();
  await waitForWorkspaceBackgroundIdle(page);
  await openHome(page);

  await openProject(page, "Atlas");
  const atlasWorkspace = workspaceId(page.url());
  expect(atlasWorkspace).toBeTruthy();
  const atlasProject = new URL(page.url()).searchParams.get("project");

  // Below 981 px entering a project closes the Explorer drawer (R3b): open it the way a user does.
  if ((page.viewportSize()?.width ?? 1280) <= 980) await expect(page.locator(".app")).toHaveClass(/sidebar-collapsed/);
  await ensureExplorerOpen(page);
  await page.locator('[data-global-explorer-mode="computer"]').click();
  await expect(page.locator('[data-global-explorer-mode="computer"]')).toHaveClass(/active/);
  // Files brings the open project back from Computer.
  await page.locator('[data-global-explorer-mode="project"]').click();
  await expect(page.locator("#globalExplorerScope strong")).toHaveText("Atlas");
  expect(new URL(page.url()).searchParams.get("project")).toBe(atlasProject);
  await expect(page.locator('[data-global-explorer-mode="project"]')).toHaveText("Documents");
  await expect(page.locator('[data-global-project-folder="docs"]')).toBeVisible();

  await openProjectFile(page, "docs/README.md");
  await ensureExplorerOpen(page);
  const related = page.locator('[data-explorer-document-view="related"]');
  await related.click();
  await expect(related).toHaveAttribute("aria-selected", "true");
  await page.locator('[data-explorer-document-view="location"]').click();
  await closeExplorerDrawer(page);
  const fileUrl = page.url();
  await openHome(page);
  await openSettings(page);
  const settingsUrl = page.url();
  await waitForWorkspaceBackgroundIdle(page);
  await page.goto(fileUrl);
  await waitForBoot(page);
  await waitForWorkspaceBackgroundIdle(page);
  await page.goto(settingsUrl);
  await waitForBoot(page);
  await expect(page.locator("#settingsPage")).toBeVisible();
  await waitForWorkspaceBackgroundIdle(page);
  await page.goBack();
  await waitForBoot(page);
  await expect(page.locator("#workspaceTitle")).toContainText("README.md");

  const primaryDuplicateRegistrationStart = guard.failures.length;
  const duplicate = await context.newPage();
  const duplicateGuard = attachFailureGuards(duplicate);
  const duplicateRegistrationStart = duplicateGuard.failures.length;
  await duplicate.goto(page.url());
  await waitForBoot(duplicate);
  await expect.poll(() => workspaceId(duplicate.url())).not.toBe(atlasWorkspace);
  await waitForWorkspaceBackgroundIdle(duplicate);
  await waitForWorkspaceBackgroundIdle(page);
  consumeExpectedDuplicateRegistrationFailures(guard.failures, primaryDuplicateRegistrationStart, { notFound: false });
  consumeExpectedDuplicateRegistrationFailures(duplicateGuard.failures, duplicateRegistrationStart);
  await duplicate.close();

  await exerciseResponsiveExplorer(page);
  await assertMobileWorkbenchLayout(page, { fileUrl, settingsUrl });
  await waitForWorkspaceBackgroundIdle(page);
  await page.reload();
  await waitForBoot(page);
  await expect(page.locator("#workspaceTitle")).toContainText("README.md");
  expect(workspaceId(page.url())).toBe(atlasWorkspace);

  consumeRetriedAttentionBusy(guard.failures); consumeRetriedAttentionBusy(duplicateGuard.failures);
  expect(guard.failures, guard.failures.join("\n")).toEqual([]);
  expect(duplicateGuard.failures, duplicateGuard.failures.join("\n")).toEqual([]);
  await testInfo.attach("workspace-diagnostics", {
    body: await page.locator("body").getAttribute("data-workspace-diagnostics") || "{}",
    contentType: "application/json",
  });
});

test("@smoke cancelling an unsaved page leave resumes the workspace runtime", async ({ page }, testInfo) => {
  const data = fixture();
  const guard = attachFailureGuards(page);
  const cancelWorkspaceId = `workspace-cancel-${testInfo.project.name}`;
  const commandId = `e2e-after-cancel-${testInfo.project.name}`;
  await page.addInitScript(() => {
    const nativeFetch = window.fetch.bind(window);
    let holdFirstRegistration = true;
    window.__e2eInitialRegisterStarted = false;
    window.fetch = (input, options = {}) => {
      const href = typeof input === "string" ? input : input?.url || "";
      if (holdFirstRegistration && new URL(href, location.href).pathname === "/api/workspaces/register") {
        holdFirstRegistration = false;
        window.__e2eInitialRegisterStarted = true;
        return new Promise((resolve, reject) => {
          const abort = () => reject(new DOMException("The operation was aborted.", "AbortError"));
          if (options.signal?.aborted) {
            abort();
            return;
          }
          options.signal?.addEventListener("abort", abort, { once: true });
        });
      }
      return nativeFetch(input, options);
    };
  });
  await page.goto(`${data.origin}/?hub=1&workspace=${cancelWorkspaceId}&view=hub`);
  await waitForReady(page);
  await expect.poll(() => page.evaluate(() => window.__e2eInitialRegisterStarted)).toBe(true);
  await expect.poll(() => page.evaluate(() => ({
    pending: state.workspaceInitialRegistrationPending,
    runtimeEvents: Boolean(state.runtimeEventSource),
  }))).toEqual({ pending: true, runtimeEvents: false });
  const originalUrl = page.url();
  await page.evaluate((workspaceId) => {
    state.dirty = true;
    const link = document.createElement("a");
    link.id = "e2e-unsaved-leave";
    link.href = `/?hub=1&workspace=${workspaceId}&view=settings`;
    link.textContent = "Leave with unsaved changes";
    document.body.appendChild(link);
  }, cancelWorkspaceId);

  const dialogPromise = page.waitForEvent("dialog");
  const clickPromise = page.locator("#e2e-unsaved-leave").click({ noWaitAfter: true }).catch(() => {});
  const dialog = await dialogPromise;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await clickPromise;
  await page.bringToFront();

  await expect(page).toHaveURL(originalUrl);
  await expect.poll(() => page.evaluate(() => ({
    stopped: state.workspaceRuntimeStopped,
    unloadPending: state.workspaceUnloadPending,
    runtimeEvents: Boolean(state.runtimeEventSource) && state.runtimeEventsConnected,
    workspaceChannel: Boolean(state.workspaceChannel),
  }))).toEqual({ stopped: false, unloadPending: false, runtimeEvents: true, workspaceChannel: true });
  await page.evaluate(() => { state.dirty = false; });
  const command = await page.request.post(`${data.origin}/api/workspaces/${cancelWorkspaceId}/command`, {
    data: { id: commandId, action: "navigate", view: "settings", settingsSection: "preferences" },
  });
  expect(command.ok()).toBe(true);
  await expect(page.locator("#settingsPage")).toBeVisible();
  await expect(page).toHaveURL(/(?:\?|&)view=settings(?:&|$)/);
  expect(guard.failures, guard.failures.join("\n")).toEqual([]);
});

test("@smoke an initial pairing command runs once after initial data is ready", async ({ page }, testInfo) => {
  const data = fixture();
  const guard = attachFailureGuards(page);
  const pairingWorkspace = `workspace-pairing-${testInfo.project.name}`;
  const command = {
    id: `e2e-pairing-command-${testInfo.project.name}`,
    workspaceId: pairingWorkspace,
    action: "navigate",
    view: "settings",
    settingsSection: "preferences",
    createdAt: new Date().toISOString(),
  };
  let markPairingStarted;
  let releasePairing;
  const pairingStarted = new Promise((resolve) => { markPairingStarted = resolve; });
  const pairingGate = new Promise((resolve) => { releasePairing = resolve; });
  await page.addInitScript(() => {
    const nativePushState = history.pushState.bind(history);
    window.__e2eSettingsPushes = 0;
    history.pushState = (...args) => {
      const target = new URL(String(args[2] || location.href), location.href);
      if (target.searchParams.get("view") === "settings") window.__e2eSettingsPushes += 1;
      return nativePushState(...args);
    };
  });
  await page.route("**/api/workspaces/pair", async (route) => {
    markPairingStarted();
    await pairingGate;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ workspace: { workspaceId: pairingWorkspace }, command }),
    });
  });
  await page.route(`**/api/workspaces/${pairingWorkspace}/command`, async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ command }) });
  });

  const navigation = page.goto(`${data.origin}/?hub=1&workspace=${pairingWorkspace}&view=hub#pair=e2e-pair-token`);
  await pairingStarted;
  await navigation;
  try {
    await expect.poll(() => page.evaluate(() => Boolean(state.root))).toBe(true);
  } finally {
    releasePairing();
  }

  await waitForBoot(page);
  await expect(page.locator("#settingsPage")).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__e2eSettingsPushes)).toBe(1);
  expect(guard.failures, guard.failures.join("\n")).toEqual([]);
});

test("@smoke a synthetic persisted-page signal recreates the complete workspace runtime", async ({ page }) => {
  const data = fixture();
  const guard = attachFailureGuards(page);
  await page.goto(`${data.origin}/?hub=1&workspace=workspace-persisted-restore&view=hub`);
  await waitForReady(page);

  const stopped = await page.evaluate(() => {
    window.__e2eWorkspaceChannelBeforeRestore = state.workspaceChannel;
    let event;
    try { event = new PageTransitionEvent("pagehide", { persisted: true }); }
    catch {
      event = new Event("pagehide");
      Object.defineProperty(event, "persisted", { value: true });
    }
    window.dispatchEvent(event);
    return {
      stopped: state.workspaceRuntimeStopped,
      runtimeEvents: state.runtimeEventSource,
      workspaceChannel: state.workspaceChannel,
    };
  });
  expect(stopped).toEqual({ stopped: true, runtimeEvents: null, workspaceChannel: null });

  await page.evaluate(() => {
    let event;
    try { event = new PageTransitionEvent("pageshow", { persisted: true }); }
    catch {
      event = new Event("pageshow");
      Object.defineProperty(event, "persisted", { value: true });
    }
    window.dispatchEvent(event);
  });
  await expect.poll(() => page.evaluate(() => ({
    stopped: state.workspaceRuntimeStopped,
    runtimeEvents: Boolean(state.runtimeEventSource),
    workspaceChannel: Boolean(state.workspaceChannel),
    replacedChannel: state.workspaceChannel !== window.__e2eWorkspaceChannelBeforeRestore,
  }))).toEqual({ stopped: false, runtimeEvents: true, workspaceChannel: true, replacedChannel: true });
  await expect.poll(async () => page.evaluate(async () => {
    const payload = await (await fetch("/api/workspaces", { cache: "no-store" })).json();
    return payload.workspaces.some((workspace) => workspace.workspaceId === state.workspaceId);
  })).toBe(true);
  expect(guard.failures, guard.failures.join("\n")).toEqual([]);
});

test("@smoke hidden workspace presence is delayed and reports the real visibility", async ({ page }) => {
  const data = fixture();
  const guard = attachFailureGuards(page);
  await page.goto(`${data.origin}/?hub=1&workspace=workspace-hidden-presence&view=hub`);
  await waitForReady(page);
  let releaseHiddenRegistration;
  let markHiddenRegistration;
  let delayNextHiddenRegistration = true;
  const hiddenRegistrationStarted = new Promise((resolve) => { markHiddenRegistration = resolve; });
  const hiddenRegistrationGate = new Promise((resolve) => { releaseHiddenRegistration = resolve; });
  await page.route("**/api/workspaces/register", async (route) => {
    const payload = route.request().postDataJSON();
    if (delayNextHiddenRegistration && payload.visible === false) {
      delayNextHiddenRegistration = false;
      markHiddenRegistration();
      await hiddenRegistrationGate;
    }
    await route.continue();
  });
  await page.evaluate(() => {
    const nativeFetch = window.fetch.bind(window);
    window.__e2ePresencePayloads = [];
    window.__e2eVisibility = "hidden";
    window.__e2eFocused = false;
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => window.__e2eVisibility });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => window.__e2eVisibility !== "visible" });
    Object.defineProperty(document, "hasFocus", { configurable: true, value: () => window.__e2eFocused });
    window.fetch = async (input, options = {}) => {
      const href = typeof input === "string" ? input : input?.url || "";
      if (new URL(href, location.href).pathname === "/api/workspaces/register") {
        window.__e2ePresencePayloads.push({
          at: performance.now(),
          payload: JSON.parse(String(options.body || "{}")),
        });
      }
      return nativeFetch(input, options);
    };
    window.__e2eHiddenStartedAt = performance.now();
    document.dispatchEvent(new Event("visibilitychange"));
  });

  try {
    await hiddenRegistrationStarted;
    await expect.poll(() => page.evaluate(() => window.__e2ePresencePayloads.at(-1)?.payload || null)).toMatchObject({ visible: false, focused: false });
    const hiddenDelay = await page.evaluate(() => window.__e2ePresencePayloads.at(-1).at - window.__e2eHiddenStartedAt);
    expect(hiddenDelay).toBeGreaterThanOrEqual(100);

    await page.evaluate(() => {
      window.__e2eVisibility = "visible";
      window.__e2eFocused = true;
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    expect(await page.evaluate(() => window.__e2ePresencePayloads.filter((entry) => entry.payload.visible === true).length)).toBe(0);
  } finally {
    releaseHiddenRegistration();
  }

  await expect.poll(() => page.evaluate(() => window.__e2ePresencePayloads.at(-1)?.payload || null)).toMatchObject({ visible: true, focused: true });
  await expect.poll(async () => page.evaluate(async () => {
    const payload = await (await fetch("/api/workspaces?workspace=workspace-hidden-presence", { cache: "no-store" })).json();
    const workspace = payload.workspaces.find((entry) => entry.workspaceId === "workspace-hidden-presence");
    return workspace ? { visible: workspace.visible, focused: workspace.focused } : null;
  })).toEqual({ visible: true, focused: true });

  await page.evaluate(() => {
    window.__e2eFocused = false;
    window.dispatchEvent(new Event("blur"));
  });
  await expect.poll(() => page.evaluate(() => window.__e2ePresencePayloads.at(-1)?.payload || null)).toMatchObject({ visible: true, focused: false });
  await expect.poll(async () => page.evaluate(async () => {
    const payload = await (await fetch("/api/workspaces?workspace=workspace-hidden-presence", { cache: "no-store" })).json();
    const workspace = payload.workspaces.find((entry) => entry.workspaceId === "workspace-hidden-presence");
    return workspace ? { visible: workspace.visible, focused: workspace.focused } : null;
  })).toEqual({ visible: true, focused: false });

  const registrationsBeforePageHide = await page.evaluate(() => window.__e2ePresencePayloads.length);
  await page.evaluate(() => {
    window.__e2eVisibility = "hidden";
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("pagehide"));
  });
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__e2ePresencePayloads.length)).toBe(registrationsBeforePageHide);
  expect(guard.failures, guard.failures.join("\n")).toEqual([]);
});

test("@smoke a project list held back during a press is applied after blur or contextmenu, without another click", async ({ page }) => {
  const data = fixture();
  const guard = attachFailureGuards(page);
  await page.goto(`${data.origin}/?hub=1&project=${encodeURIComponent(data.projects.atlas.id)}&view=hub&explorer=collapsed`);
  await waitForBoot(page);
  const list = page.locator("#contextHubHomeProjectList");
  await expect(list.locator(".context-hub-home-project").first()).toBeVisible();
  for (const [name, release] of [
    ["blur", () => window.dispatchEvent(new Event("blur"))],
    ["contextmenu", () => document.body.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))],
  ]) {
    const marker = `held-${name}`;
    await list.dispatchEvent("pointerdown", { button: 0, isPrimary: true });
    await page.evaluate((text) => {
      updateGlobalExplorerMarkup(document.getElementById("contextHubHomeProjectList"), `<p id="${text}">${text}</p>`);
    }, marker);
    await page.waitForTimeout(100);
    await expect(page.locator(`#${marker}`)).toHaveCount(0);
    await page.evaluate(release);
    // A real refresh may overwrite the held markup, so check the release
    // itself: nothing is held or pending, and the next update lands at once.
    await expect.poll(() => page.evaluate(() => ({
      held: globalExplorerHeldNodes.size,
      pending: document.getElementById("contextHubHomeProjectList").__contextRoomPendingMarkup === undefined,
    }))).toEqual({ held: 0, pending: true });
    // Checked in the same task, before any real refresh can replace it.
    expect(await page.evaluate((text) => {
      const node = document.getElementById("contextHubHomeProjectList");
      updateGlobalExplorerMarkup(node, `<p id="${text}-after">after</p>`);
      return Boolean(document.getElementById(`${text}-after`));
    }, marker)).toBe(true);
  }
  // A non-primary button never holds a refresh back.
  await list.dispatchEvent("pointerdown", { button: 2, isPrimary: true });
  expect(await page.evaluate(() => {
    updateGlobalExplorerMarkup(document.getElementById("contextHubHomeProjectList"), '<p id="held-right">x</p>');
    return Boolean(document.getElementById("held-right"));
  })).toBe(true);
  expect(guard.failures, guard.failures.join("\n")).toEqual([]);
});

test("@smoke accepted unsaved navigation does not restart requests from the departing document", async ({ page }, testInfo) => {
  const data = fixture();
  const guard = attachFailureGuards(page);
  const failedLifecycleRequests = [];
  page.on("requestfailed", (request) => {
    const pathname = new URL(request.url()).pathname;
    if (["/api/workspaces/register", "/api/reports", "/api/files", "/api/settings"].includes(pathname)) {
      failedLifecycleRequests.push(`${pathname}: ${request.failure()?.errorText || "failed"}`);
    }
  });
  await page.addInitScript(() => {
    const storageKey = "context-room:e2e-departing-fetches";
    let pagehideSeen = false;
    const read = () => {
      try { return JSON.parse(sessionStorage.getItem(storageKey) || '{"pagehides":0,"late":[]}'); }
      catch { return { pagehides: 0, late: [] }; }
    };
    const write = (value) => {
      try { sessionStorage.setItem(storageKey, JSON.stringify(value)); } catch {}
    };
    window.addEventListener("pagehide", () => {
      pagehideSeen = true;
      const value = read();
      value.pagehides += 1;
      write(value);
    });
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (input, options) => {
      if (pagehideSeen) {
        const href = typeof input === "string" ? input : input?.url || "";
        const value = read();
        value.late.push(new URL(href, location.href).pathname);
        write(value);
      }
      return nativeFetch(input, options);
    };
  });

  const navigationWorkspace = `workspace-real-navigation-${testInfo.project.name}`;
  await page.goto(`${data.origin}/?hub=1&workspace=${navigationWorkspace}&view=hub`);
  await waitForReady(page);
  await expect.poll(() => page.evaluate(() => (
    !state.workspacePresenceDrainPromise
    && !state.workspacePresenceQueued
    && !state.backgroundRefreshController
  ))).toBe(true);
  const targetUrl = `${data.origin}/?hub=1&workspace=${navigationWorkspace}&view=settings&settings=preferences`;
  await page.evaluate((href) => {
    sessionStorage.setItem("context-room:e2e-departing-fetches", JSON.stringify({ pagehides: 0, late: [] }));
    state.dirty = true;
    const link = document.createElement("a");
    link.id = "e2e-accepted-unsaved-leave";
    link.href = href;
    link.textContent = "Leave and discard changes";
    // Hide the page in the same task as the click that starts the navigation:
    // the app's 150 ms hidden-presence timer is then still pending when
    // beforeunload runs, whatever the time the click itself takes to land.
    link.addEventListener("click", () => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
    }, { capture: true, once: true });
    document.body.appendChild(link);
  }, targetUrl);

  const dialogPromise = page.waitForEvent("dialog");
  const clickPromise = page.locator("#e2e-accepted-unsaved-leave").click({ noWaitAfter: true });
  const dialog = await dialogPromise;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.accept();
  await clickPromise;
  await page.waitForURL(targetUrl);
  await waitForBoot(page);
  // Headless WebKit can leave the document that follows an accepted
  // beforeunload dialog without a layout pass (zero-size boxes) until
  // something forces a paint, so check the app state, not the geometry.
  await expect.poll(() => page.evaluate(() => state.page)).toBe("settings");
  await expect(page.locator("#settingsPage")).toHaveJSProperty("hidden", false);
  if (test.info().project.name.includes("chromium")) await expect(page.locator("#settingsPage")).toBeVisible();
  await page.waitForTimeout(350);
  const lifecycleLog = await page.evaluate(() => JSON.parse(sessionStorage.getItem("context-room:e2e-departing-fetches") || "{}"));
  expect(lifecycleLog.pagehides).toBeGreaterThanOrEqual(1);
  expect(lifecycleLog.late || []).toEqual([]);
  expect(failedLifecycleRequests).toEqual([]);
  expect(guard.failures, guard.failures.join("\n")).toEqual([]);
});

test("@smoke an exact agent command changes only the targeted Workspace", async ({ page, context }) => {
  const data = fixture();
  const companion = await context.newPage();
  await Promise.all([
    page.goto(`${data.origin}/?hub=1&view=hub&label=primary`),
    companion.goto(`${data.origin}/?hub=1&view=hub&label=companion`),
  ]);
  await Promise.all([waitForReady(page), waitForReady(companion)]);

  const primaryWorkspace = workspaceId(page.url());
  const companionWorkspace = workspaceId(companion.url());
  expect(primaryWorkspace).toBeTruthy();
  expect(companionWorkspace).toBeTruthy();
  expect(companionWorkspace).not.toBe(primaryWorkspace);

  const response = await page.request.post(`${data.origin}/api/workspaces/${companionWorkspace}/command`, {
    // The API client shares a keep-alive pool. Retry only a transport reset,
    // once, with this same navigation id; HTTP and visible-target checks stay strict.
    maxRetries: 1,
    data: {
      id: "e2e-exact-workspace-command",
      action: "navigate",
      view: "settings",
      settingsSection: "preferences",
    },
  });
  expect(response.ok()).toBe(true);

  await expect(companion).toHaveURL(/(?:\?|&)view=settings(?:&|$)/);
  await expect(companion.locator("#settingsPage")).toBeVisible();
  await expect(page).toHaveURL(/(?:\?|&)view=hub(?:&|$)/);
  await expect(page.locator("#home")).toBeVisible();
  expect(workspaceId(page.url())).toBe(primaryWorkspace);
  expect(workspaceId(companion.url())).toBe(companionWorkspace);
});

test("@smoke an agent command opens the requested proposal file", async ({ page }) => {
  const data = fixture();
  await page.goto(`${data.origin}/?hub=1&view=hub&label=proposal-target`);
  await waitForReady(page);
  const targetWorkspace = workspaceId(page.url());

  const response = await page.request.post(`${data.origin}/api/workspaces/${targetWorkspace}/command`, {
    data: {
      id: "e2e-proposal-file-command",
      action: "navigate",
      view: "proposal",
      projectId: "atlas",
      proposal: data.shared.proposal,
      path: "projects/atlas/docs/README.md",
    },
  });
  expect(response.ok()).toBe(true);

  await expect(page).toHaveURL((url) => url.origin === new URL(data.origin).origin
    && /^\/reviews\/[^/]+\/?$/.test(url.pathname)
    && url.searchParams.get("file") === "projects/atlas/docs/README.md");
  await expect.poll(() => page.evaluate(() => state.page)).toBe("file");
  await expect(page.locator("#viewer")).toBeVisible();
});

test("@smoke workbench gutters stay aligned on desktop and mobile", async ({ page }) => {
  const data = fixture();
  for (const width of [390, 640, 980, 981, 1024, 1440]) await assertWorkbenchGutters(page, data, width);
});

// A single cold-cache outlier (observed 2.3-2.5 s on slower runners, with a
// ~1 s median in the same run) must not fail the soak, but a real slowdown moves
// the median, and a stall still trips the hard cap. Both bounds apply per run.
function assertResponsiveTimings(label, samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  expect(median, `${label} median (ms) of ${JSON.stringify(sorted.map(Math.round))}`).toBeLessThan(1_500);
  expect(sorted[sorted.length - 1], `${label} max (ms) of ${JSON.stringify(sorted.map(Math.round))}`).toBeLessThan(4_000);
}

test("@soak repeated multi-day navigation does not accumulate workspace or browser state", async ({ page }, testInfo) => {
  test.setTimeout(Number(process.env.CONTEXT_ROOM_UX_SOAK_TIMEOUT_MS || 30 * 60_000));
  const data = fixture();
  const guard = attachFailureGuards(page);
  const companion = await page.context().newPage();
  const companionGuard = attachFailureGuards(companion);
  page.__soakRequests = [];
  page.on("requestfinished", (request) => {
    if (!request.url().includes("/api/")) return;
    page.__soakRequests.push({ path: new URL(request.url()).pathname, duration: request.timing().responseEnd });
    if (page.__soakRequests.length > 64) page.__soakRequests.shift();
  });
  const realStartedAt = Date.now();
  const simulatedStart = Date.now();
  await page.clock.install({ time: new Date(simulatedStart) });
  await page.goto(`${data.origin}/?hub=1&project=${encodeURIComponent(data.projects.atlas.id)}&view=hub`);
  await waitForReady(page);
  await ensureExplorerOpen(page);
  await openProjectFile(page, "docs/README.md");
  await companion.goto(`${data.origin}/?hub=1&project=${encodeURIComponent(data.projects.beacon.id)}&view=hub`);
  await waitForReady(companion);

  for (let warmup = 0; warmup < 2; warmup += 1) {
    await openHome(page);
    await openProject(page, warmup % 2 ? "Atlas" : "Beacon");
  }
  await openProject(page, "Atlas");
  await openProjectFile(page, "docs/README.md");
  await readerAction(page, "Local graph");
  await expect(page.locator("#graphPage")).toBeVisible();
  await openHome(page);
  await openSettings(page, "preferences");
  await toggleSettingsDisclosure(page);
  await openHome(page);
  await openProject(page, "Atlas");
  await openProjectFile(page, "docs/README.md");
  const baseline = await collectMetrics(page, guard.requestCount);
  const checkpoints = [baseline];
  const timings = { project: [], file: [] };

  const cycleOverride = Number(process.env.CONTEXT_ROOM_UX_SOAK_CYCLES || 0);
  const durationMs = Math.max(60_000, Number(process.env.CONTEXT_ROOM_UX_SOAK_DURATION_MS || 15 * 60_000));
  let cycle = 0;
  while (cycleOverride ? cycle < Math.max(4, cycleOverride) : Date.now() - realStartedAt < durationMs) {
    await page.clock.setSystemTime(new Date(simulatedStart + cycle * 86_400_000));
    await openHome(page);
    timings.project.push(await openProject(page, cycle % 2 ? "Beacon" : "Atlas"));
    if (cycle % 2 === 0) await selectWorktree(page, cycle / 2);
    if (cycle % 2) timings.file.push(await openProjectFile(page, "docs/runbook.md"));
    else timings.file.push(await openProjectFile(page, cycle % 3 ? "docs/operations.md" : "docs/README.md"));

    await readerAction(page, "Local graph");
    await expect(page.locator("#graphPage")).toBeVisible();
    await openHome(page);
    await openSettings(page, "preferences");
    await toggleSettingsDisclosure(page);
    await openHome(page);

    if (cycle % 4 === 0) {
      await page.reload();
      await waitForReady(page);
    }
    if (cycle % 3 === 0) {
      await openHome(companion);
      await openProject(companion, cycle % 2 ? "Atlas" : "Beacon");
    }
    if (cycle % 4 === 3) checkpoints.push(await collectMetrics(page, guard.requestCount));
    consumeRetriedAttentionBusy(guard.failures); consumeRetriedAttentionBusy(companionGuard.failures);
    expect(guard.failures, guard.failures.join("\n")).toEqual([]);
    expect(companionGuard.failures, companionGuard.failures.join("\n")).toEqual([]);
    expect(await page.locator("body").getAttribute("data-workspace-diagnostics")).not.toContain('"phase":"recovery"');
    expect(await companion.locator("body").getAttribute("data-workspace-diagnostics")).not.toContain('"phase":"recovery"');
    cycle += 1;
  }

  await openProject(page, "Atlas");
  await openProjectFile(page, "docs/README.md");
  const final = await collectMetrics(page, guard.requestCount);
  checkpoints.push(final);
  // Retain measurements even when an unchanged release budget fails below.
  await testInfo.attach("ux-soak-metrics", {
    body: JSON.stringify({ cycles: cycle, elapsedMs: Date.now() - realStartedAt, baseline, checkpoints, final, timings, filePhases: page.__soakFilePhases || [] }, null, 2),
    contentType: "application/json",
  });
  assertStableMetrics(baseline, final);
  assertNoSustainedGrowth(checkpoints, "heap", 1_000_000);
  assertNoSustainedGrowth(checkpoints, "nodes", 100);
  assertNoSustainedGrowth(checkpoints, "domNodes", 100);
  expect(final.requests - baseline.requests).toBeLessThan(cycle * 80 + 80);
  assertResponsiveTimings("project open", timings.project);
  assertResponsiveTimings("file open", timings.file);
  consumeRetriedAttentionBusy(guard.failures); consumeRetriedAttentionBusy(companionGuard.failures);
  expect(guard.failures, guard.failures.join("\n")).toEqual([]);
  expect(companionGuard.failures, companionGuard.failures.join("\n")).toEqual([]);
  await companion.close();

});

test("@smoke a right-click on a review while a Shared pass runs says why, and works again after", async ({ page }) => {
  const data = fixture();
  await page.goto(`${data.origin}/?hub=1&view=hub`);
  await waitForReady(page);
  const localReview = page.locator('[data-context-room-review-entry]:has([data-source="local"])').first();
  await expect(localReview).toBeVisible();
  const reviewId = await localReview.getAttribute("data-context-room-review-entry");
  const entry = page.locator(`[data-context-room-review-entry="${reviewId}"]`);
  // Simulate a running Shared pass (the real one sets the same flag).
  await page.evaluate(() => { state.sharedContextBusy = true; });
  await entry.click({ button: "right" });
  await expect(page.locator("#status")).toHaveText(/^Shared pass running/);
  await expect(page.getByRole("menuitem", { name: "Snooze…" })).toBeHidden();
  await page.evaluate(() => { state.sharedContextBusy = false; });
  await entry.click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Snooze…" })).toBeVisible();
});

test("@soak time-dependent reviews, drafts, and shared reconnect safely", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const data = fixture();
  const guard = attachFailureGuards(page);
  const simulatedStart = Date.now();
  await page.clock.install({ time: new Date(simulatedStart) });
  await page.goto(`${data.origin}/?hub=1&view=hub`);
  await waitForReady(page);
  await expect(page.getByText("Clarify Atlas review", { exact: true })).toBeVisible();

  const localReview = page.locator('[data-context-room-review-entry]:has([data-source="local"])').first();
  const reviewId = await localReview.getAttribute("data-context-room-review-entry");
  const reviewTitle = (await localReview.locator(".review-title").textContent())?.trim() || "";
  expect(reviewId).toBeTruthy();
  // The handler ignores the gesture while shared context is busy or the queue re-renders;
  // on a slow runner that window outlasts the first click, so retry until the menu opens.
  await expect(async () => {
    await expect.poll(() => page.evaluate(() => Boolean(state.sharedContextBusy))).toBe(false);
    await page.locator(`[data-context-room-review-entry="${reviewId}"]`).click({ button: "right" });
    await expect(page.getByRole("menuitem", { name: "Snooze…" })).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
  await page.getByRole("menuitem", { name: "Snooze…" }).click();
  await page.getByRole("button", { name: "1 hour" }).click();
  await expect(page.locator(`[data-context-room-review-entry="${reviewId}"]`)).toHaveCount(0);
  await openSettings(page, "review-trust");
  const snoozed =page.locator('[data-settings-disclosure="review-snoozed"]');
  await snoozed.locator("summary").click();
  await expect(snoozed).toContainText(reviewTitle);
  await page.clock.fastForward(3_700_000);
  await expect(snoozed.locator("[data-settings-snoozed-row]")).toHaveCount(0);
  await openHome(page);
  await expect(page.locator(`[data-context-room-review-entry="${reviewId}"]`)).toBeVisible();

  await openProject(page, "Atlas");
  await openProjectFile(page, "docs/README.md");
  const healthResponse = await page.request.get(data.origin + "/api/health");
  const hostProjectId = healthResponse.headers()["x-context-room-project"];
  const ownerMutationNonce = await page.locator('meta[name="context-room-owner-nonce"]').getAttribute("content");
  expect(ownerMutationNonce).toBeTruthy();
  const sharedHeaders = {
    "content-type": "application/json",
    "x-context-room-project": hostProjectId,
    "x-context-room-target-project": data.projects.atlas.id,
    "x-context-room-owner-nonce": ownerMutationNonce,
  };
  const initiallyOnline = await page.request.post(data.origin + "/api/shared-context/refresh", { headers: sharedHeaders, data: {} });
  const initialSharedStatus = (await initiallyOnline.json()).status;
  expect(initialSharedStatus.online).toBe(true);
  fs.appendFileSync(data.shared.seed + "/projects/atlas/docs/README.md", "\nAccepted update for reconnect QA.\n", "utf8");
  execFileSync("git", ["add", "projects/atlas/docs/README.md"], { cwd: data.shared.seed, stdio: "ignore" });
  execFileSync("git", ["commit", "-m", "Update accepted shared context"], { cwd: data.shared.seed, stdio: "ignore" });
  execFileSync("git", ["push", "origin", "main"], { cwd: data.shared.seed, stdio: "ignore" });
  const updated = await page.request.post(data.origin + "/api/shared-context/refresh", { headers: sharedHeaders, data: {} });
  const updatedSharedStatus = (await updated.json()).status;
  expect(updatedSharedStatus.online).toBe(true);
  expect(updatedSharedStatus.revision).not.toBe(initialSharedStatus.revision);
  const offlineRemote = data.shared.remote + ".offline";
  fs.renameSync(data.shared.remote, offlineRemote);
  try {
    const offline = await page.request.post(data.origin + "/api/shared-context/refresh", { headers: sharedHeaders, data: {} });
    expect(offline.status()).toBe(200);
    expect((await offline.json()).status.online).toBe(false);
  } finally {
    fs.renameSync(offlineRemote, data.shared.remote);
  }
  const reconnected = await page.request.post(data.origin + "/api/shared-context/refresh", { headers: sharedHeaders, data: {} });
  expect((await reconnected.json()).status.online).toBe(true);

  await openHome(page);
  await openProject(page, "Beacon");
  await openProjectFile(page, "notes/scratch.md");
  // Hold the autosave (R2) so this tab keeps an unsaved draft while another tab writes the file.
  await expect(page.locator("#docReader[data-tap-edit]")).toBeVisible();
  await page.evaluate(() => { state.autosaveDelayMs = 1e9; setMode("edit"); });
  const editor = page.locator("#docEditor");
  const saved = await editor.inputValue();
  const draft = saved + "\nUnsaved workspace draft.\n";
  await editor.fill(draft);
  const fileResponse = await page.request.get(data.origin + "/api/file?path=notes%2Fscratch.md", {
    headers: { "x-context-room-project": hostProjectId, "x-context-room-target-project": data.projects.beacon.id },
  });
  const fileState = await fileResponse.json();
  const writer = await page.context().newPage();
  await writer.goto(`${data.origin}/?hub=1&project=${encodeURIComponent(data.projects.beacon.id)}&view=hub`);
  await waitForReady(writer);
  await ensureExplorerOpen(writer);
  await openProjectFile(writer, "notes/scratch.md");
  await expect(writer.locator("#docReader[data-tap-edit]")).toBeVisible();
  await writer.evaluate(() => setMode("edit"));
  await writer.locator("#docEditor").fill(saved + "\nExternal workspace update.\n");
  await writer.keyboard.press("ControlOrMeta+s");
  await expect(writer.locator(".file-panel .file-title")).not.toHaveClass(/unsaved/);
  await expect(page.locator("[data-conflict-keep]")).toBeVisible();
  await expect(page.locator("#docEditor")).toHaveValue(draft);
  const staleWrite = await page.request.post(data.origin + "/api/file", {
    headers: {
      "content-type": "application/json",
      "x-context-room-project": hostProjectId,
      "x-context-room-target-project": data.projects.beacon.id,
    },
    data: { path: "notes/scratch.md", content: "Stale overwrite", expectedContentHash: fileState.contentHash },
  });
  expect(staleWrite.status()).toBe(409);
  expect((await staleWrite.json()).code).toBe("file_revision_conflict");
  await writer.close();
  consumeExpectedConflictConsole(guard.failures);
  expect(guard.failures, guard.failures.join("\n")).toEqual([]);

  await testInfo.attach("temporal-workflow", {
    body: JSON.stringify({ reviewId, reviewTitle, staleWrite: staleWrite.status(), sharedReconnected: true }, null, 2),
    contentType: "application/json",
  });
});
