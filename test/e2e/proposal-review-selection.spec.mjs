import fs from "node:fs";
import http from "node:http";
import { test, expect } from "@playwright/test";

// The project page scopes « To review » to its project; no project open = all projects.
function reviewScope(page) {
  return page.evaluate(() => (state.contextHub?.projects || []).find((project) => project.projectKey === state.sharedProposalProject)?.title || "All projects");
}

// Below 981 px entering a project closes the Explorer drawer (R3b). Wait for
// that, then open the drawer again the way a user does.
async function reopenExplorerAfterEntering(page) {
  if ((page.viewportSize()?.width ?? 1280) > 980) return;
  const app = page.locator(".app");
  await expect(app).toHaveClass(/sidebar-collapsed/);
  await page.locator("#explorerOpen:visible, #sidebarToggle:visible").first().click();
  await expect(app).not.toHaveClass(/sidebar-collapsed/);
}

// This suite simulates terminal authority/flash responses with page.route.
// Let Playwright own those mocked requests, including the next navigation.
// Real API and worker interaction stays enabled in the PWA/integration suites.
test.use({ serviceWorkers: "block" });

function fixture() {
  const fixturePath = process.env.CONTEXT_ROOM_E2E_FIXTURE;
  if (!fixturePath) throw new Error("Missing Context Room UX fixture");
  return JSON.parse(fs.readFileSync(fixturePath, "utf8"));
}

async function waitForBoot(page) {
  await expect(page.locator("body")).not.toHaveClass(/app-booting/);
  await expect.poll(async () => {
    const diagnostics = await page.locator("body").getAttribute("data-workspace-diagnostics");
    return JSON.parse(diagnostics || "{}").phase || "";
  }).toBe("ready");
}

// Waits until the page has no request in flight, no scheduled refresh and no pending save of its place.
const inFlightRequests = new WeakMap();
function trackRequests(page) {
  const open = new Set(); inFlightRequests.set(page, open);
  page.on("request", (request) => { if (!request.url().includes("/api/runtime-events")) open.add(request); }); // that stream stays open on purpose
  for (const event of ["requestfinished", "requestfailed"]) page.on(event, (request) => open.delete(request));
}
async function waitForQuiet(page) {
  const busy = () => page.evaluate(() => Boolean(
    state.refreshInFlight || state.reportsRefreshInFlight || state.backgroundRefreshTimer || state.backgroundRefreshPendingOptions
    || state.localForegroundRefreshTimer || state.workspaceRegistrationPromise || state.workspacePresenceDrainPromise || state.workspacePresenceQueued
    || state.runtimeContextHubRefreshPromise || state.runtimeContextHubRefreshTimer || state.contextHubBusy || state.contextHubOpensInFlight
    || state.contextAttentionLoading || state.contextHubSnapshotPollTimer || state.contextHub?.freshness?.refreshing || state.sessionStateTimer));
  const open = inFlightRequests.get(page);
  const quiet = async () => open.size === 0 && !(await busy());
  await expect.poll(quiet, { timeout: 15_000 }).toBe(true);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect.poll(quiet, { timeout: 15_000 }).toBe(true);
}

async function startLoopbackProxy(targetOrigin) {
  const target = new URL(targetOrigin);
  const sockets = new Set();
  const server = http.createServer((request, response) => {
    const headers = { ...request.headers, host: target.host };
    for (const header of ["origin", "referer"]) {
      const value = String(request.headers[header] || "");
      if (!value) continue;
      try {
        const forwarded = new URL(value);
        if (forwarded.host !== request.headers.host) continue;
        headers[header] = header === "origin"
          ? target.origin
          : `${target.origin}${forwarded.pathname}${forwarded.search}${forwarded.hash}`;
      } catch {}
    }
    const upstream = http.request({
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port,
      method: request.method,
      path: request.url,
      headers,
    }, (upstreamResponse) => {
      response.writeHead(upstreamResponse.statusCode || 502, upstreamResponse.headers);
      upstreamResponse.pipe(response);
    });
    upstream.on("error", (error) => {
      if (!response.headersSent) response.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
      response.end(error.message);
    });
    request.pipe(upstream);
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

async function showTerminalProposal(page, overrides = {}) {
  await expect.poll(async () => page.evaluate(() => Boolean(state.bootMilestones.initialDataReady))).toBe(true);
  await page.evaluate(() => {
    cancelBackgroundRefresh();
    state.runtimeEventSource?.close();
    state.runtimeEventSource = null;
    state.runtimeEventsConnected = true;
    window.clearInterval(state.runtimeFallbackTimer);
    state.runtimeFallbackTimer = null;
  });
  await expect.poll(async () => page.evaluate(() => Boolean(state.refreshInFlight || state.reportsRefreshInFlight))).toBe(false);
  await page.evaluate((next) => {
    const proposal = next.proposal || "proposal/demo/terminal-action";
    const proposalHead = next.proposalHead || "0123456789abcdef0123456789abcdef01234567";
    state.files = [{ path: "README.md", label: "README.md" }];
    state.sharedContext = {
      mode: "review",
      acceptedChangesRemain: true,
      review: {
        projectId: next.projectId || "demo-project",
        authorityId: next.authorityId || "authority-terminal-action",
        proposal,
        proposalHead,
        defaultBranch: "main",
        title: next.title || "Terminal action feedback",
        description: "Keep delivery feedback visible.",
        proposalFiles: ["README.md"],
        proposalChanges: [{ path: "README.md", status: "M", reviewKind: "proposal-change" }],
      },
    };
    state.docqa = {
      generatedAt: new Date().toISOString(),
      queue: [],
      pendingPaths: [],
      reviewedPaths: ["README.md"],
      summary: { needsReview: 0 },
    };
    state.contextHubSelection = proposal;
    state.proposalReviewKey = "";
    state.proposalActionBusy = false;
    state.proposalActionError = "";
    showProposalReview();
  }, overrides);
}

async function confirmTerminalAcceptance(page) {
  const dialog = page.getByRole("dialog", { name: /Put this proposal on main\?/ });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Put on main", exact: true }).click();
  return dialog;
}

async function replaceHubProposals(page, proposals) {
  await expect.poll(async () => page.evaluate(() => contextHubReviewItems().some((item) => item.type === "shared"))).toBe(true);
  await page.evaluate(() => {
    cancelBackgroundRefresh();
    state.runtimeEventSource?.close();
    state.runtimeEventSource = null;
    state.runtimeEventsConnected = true;
    window.clearInterval(state.runtimeFallbackTimer);
    state.runtimeFallbackTimer = null;
  });
  await expect.poll(async () => page.evaluate(() => Boolean(state.refreshInFlight || state.reportsRefreshInFlight))).toBe(false);
  return page.evaluate((nextProposals) => {
    const source = contextHubReviewItems().find((item) => item.type === "shared");
    if (!source) throw new Error("Missing shared proposal fixture");
    const items = nextProposals.map((proposal, index) => ({
      ...source,
      id: proposal.id,
      branch: proposal.branch,
      head: proposal.head || String(index + 1).repeat(40),
      repositoryId: proposal.repositoryId || source.repositoryId,
      repository: proposal.repository || source.repository,
      projectId: proposal.projectId || source.projectId,
      projectKey: proposal.projectKey || source.projectKey,
      title: proposal.title,
      description: proposal.description || "Exact proposal opening fixture.",
      reviewStatus: proposal.reviewStatus,
      integratedOnMain: proposal.integratedOnMain === true,
      available: proposal.available !== false,
      authorityViolation: proposal.authorityViolation || null,
      authorityMessage: proposal.authorityMessage || "",
      hasConflict: proposal.hasConflict === true,
      openReadiness: proposal.openReadiness || { status: "ready" },
      files: proposal.files || ["README.md"],
      fileCount: (proposal.files || ["README.md"]).length,
    }));
    // A snapshot requested at boot must not replace the synthetic proposal
    // between pointer down and click. Publish it like a local Hub mutation.
    window.clearTimeout(state.contextHubSnapshotPollTimer);
    state.contextHubSnapshotPollTimer = null;
    applyContextHubMutationCatalog({
      ...state.contextHub,
      items,
      proposals: items,
      repositoryErrors: [],
      freshness: {
        generatedAt: new Date().toISOString(),
        ageMs: 0,
        fresh: true,
        refreshing: false,
      },
    });
    state.contextHubSelection = "";
    state.contextRoomOpeningProposalId = "";
    state.sharedContextBusy = false;
    state.sharedProposalProject = "";
    state.sharedProposalSearch = "";
    state.contextHubSource = "all";
    renderContextRoomGlobalReviewQueue();
    return items.map((item) => ({ id: item.id, branch: item.branch }));
  }, proposals);
}

test("@daily a deep link by alias has the exact project id in the URL as soon as boot ends", async ({ page }) => {
  const { origin, shared } = fixture();
  const settingsTargets = [];
  const sharedOnly = {
    id: "shared:offline-repository:orphan",
    projectKey: "shared:offline-repository:orphan",
    logicalProjectId: "orphan",
    title: "Offline Shared",
    mode: "shared",
    root: "",
    current: false,
    available: false,
    lastOpenedAt: "",
    worktree: null,
    worktrees: [],
    worktreeCount: 0,
    localReviewCount: 0,
    sharedProposalCount: 0,
    shared: { repository: shared.remote, projectId: "orphan" },
    sharedStatus: {
      online: false,
      fetchError: "Remote unavailable",
      revision: "a".repeat(40),
      defaultBranch: "main",
      syncedAt: "2026-08-08T08:00:00.000Z",
    },
    sharedTitle: "Offline Shared",
    priorityId: "shared:offline-repository:orphan",
    priorityRank: null,
  };
  const withSharedOnly = (payload) => ({ ...payload, projects: [...payload.projects.filter((project) => project.id !== sharedOnly.id), sharedOnly] });
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/settings") {
      settingsTargets.push(request.headers()["x-context-room-target-project"] || "");
    }
  });
  await page.route("**/api/context-hub/catalog", async (route) => {
    const response = await route.fetch();
    const catalog = await response.json();
    await route.fulfill({ response, json: withSharedOnly(catalog) });
  });
  await page.route(/\/api\/context-hub$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: withSharedOnly(await response.json()) });
  });

  await page.goto(origin + "/?hub=1&workspace=workspace-shared-only&project=shared%3Aorphan&view=hub");
  // Boot leaves the URL alone; the exact id must be written when boot ends, not by a later timer.
  await page.waitForFunction(() => !document.body.classList.contains("app-booting") && state.activeProjectLocationId === "shared:offline-repository:orphan", null, { polling: "raf", timeout: 30_000 });
  expect(await page.evaluate(() => new URL(window.location.href).searchParams.get("project"))).toBe(sharedOnly.id);
  // A background catalogue read can still own the intercepted response at teardown.
  await page.unrouteAll({ behavior: "wait" });
});

test("@smoke a shared-only deep link boots without a local target and labels an offline cache honestly", async ({ page }) => {
  const { origin, shared } = fixture();
  const settingsTargets = [];
  const sharedOnly = {
    id: "shared:offline-repository:orphan",
    projectKey: "shared:offline-repository:orphan",
    logicalProjectId: "orphan",
    title: "Offline Shared",
    mode: "shared",
    root: "",
    current: false,
    available: false,
    lastOpenedAt: "",
    worktree: null,
    worktrees: [],
    worktreeCount: 0,
    localReviewCount: 0,
    sharedProposalCount: 0,
    shared: { repository: shared.remote, projectId: "orphan" },
    sharedStatus: {
      online: false,
      fetchError: "Remote unavailable",
      revision: "a".repeat(40),
      defaultBranch: "main",
      syncedAt: "2026-08-08T08:00:00.000Z",
    },
    sharedTitle: "Offline Shared",
    priorityId: "shared:offline-repository:orphan",
    priorityRank: null,
  };
  const withSharedOnly = (payload) => ({ ...payload, projects: [...payload.projects.filter((project) => project.id !== sharedOnly.id), sharedOnly] });
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/settings") {
      settingsTargets.push(request.headers()["x-context-room-target-project"] || "");
    }
  });
  await page.route("**/api/context-hub/catalog", async (route) => {
    const response = await route.fetch();
    const catalog = await response.json();
    await route.fulfill({ response, json: withSharedOnly(catalog) });
  });
  await page.route(/\/api\/context-hub$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: withSharedOnly(await response.json()) });
  });

  await page.goto(origin + "/?hub=1&workspace=workspace-shared-only&project=shared%3Aorphan&view=hub");
  await waitForBoot(page);
  await expect.poll(() => page.evaluate(() => ({
    mode: state.globalExplorerMode,
    key: state.globalExplorerProjectKey,
    active: state.activeProjectLocationId,
    query: new URL(window.location.href).searchParams.get("project"),
  }))).toEqual({
    mode: "project",
    key: sharedOnly.projectKey,
    active: sharedOnly.id,
    query: sharedOnly.id,
  });
  await expect(page.locator(".global-project-folder-state")).toContainText("shared-only");
  expect(settingsTargets.length).toBeGreaterThan(0);
  expect(settingsTargets).toEqual(settingsTargets.map(() => ""));

  // Use the real gesture: it supersedes the pending open and drops ?project= from the URL. Setting the
  // explorer state by hand kept the deep link, so a later Hub refresh re-opened the project (seen on WebKit).
  // On a phone the explorer is a closed drawer: open it first, as a user would.
  const explorerOpen = page.getByRole("button", { name: "Open explorer" });
  if (await explorerOpen.isVisible()) await explorerOpen.click();
  await page.getByRole("button", { name: "Back to projects" }).click();
  const row = page.locator('[data-global-project-key="shared:offline-repository:orphan"]');
  await expect(row).toContainText("Offline · cached snapshot");
  await expect(row).not.toContainText("Up to date");

  const noCacheCopy = await page.evaluate(() => {
    state.sharedContext = {
      enabled: true,
      mode: "project",
      proposals: [],
      status: { online: false, revision: "", fetchError: "Remote unavailable" },
    };
    renderSharedContextControls();
    return document.querySelector("#sharedContextLabel")?.textContent || "";
  });
  expect(noCacheCopy).toBe("Main offline · no cached snapshot");
  expect(noCacheCopy).not.toContain("@");
  // Let intercepted background reads finish before Playwright disposes their responses.
  await page.unrouteAll({ behavior: "wait" });
});

test("@smoke a launcher-style project deep link renders immediately while its project refresh completes", async ({ page }) => {
  const { origin, projects } = fixture();
  const hubRequests = [];
  page.on("request", (request) => {
    const pathname = new URL(request.url()).pathname;
    if (pathname === "/api/context-hub" || pathname === "/api/context-hub/refresh") {
      hubRequests.push(`${request.method()} ${pathname}`);
    }
  });
  let releaseProjectRefresh;
  let markProjectRequest;
  const projectRequest = new Promise((resolve) => { markProjectRequest = resolve; });
  const projectRefresh = new Promise((resolve) => { releaseProjectRefresh = resolve; });
  await page.route("**/api/context-hub/project", async (route) => {
    markProjectRequest(route.request().postDataJSON());
    await projectRefresh;
    await route.continue();
  });

  const navigation = page.goto(origin + "/?hub=1&project=" + encodeURIComponent(projects.atlas.id));
  const posted = await projectRequest;
  await navigation;
  try {
    expect(posted).toEqual({ projectId: projects.atlas.id });
    await waitForBoot(page);
    await expect(page.locator("#globalExplorerScope strong")).toHaveText("Atlas");
    await expect(page).toHaveURL((url) => url.searchParams.get("project") === projects.atlas.id && url.searchParams.get("view") === "hub");
    const explorerOpen = page.getByRole("button", { name: "Open explorer" });
    if (await explorerOpen.isVisible()) await explorerOpen.click();
    const hubReadsBeforeReturn = hubRequests.filter((request) => request === "GET /api/context-hub").length;
    await page.getByRole("button", { name: "Back to projects" }).click();
    await expect(page).toHaveURL((url) => !url.searchParams.has("project") && url.searchParams.get("view") === "hub");
    await expect(page.locator(".global-project-row", { hasText: "Atlas" })).toBeVisible();
    await expect(page.locator(".global-project-row", { hasText: "Beacon" })).toBeVisible();
    await expect.poll(() => hubRequests.filter((request) => request === "GET /api/context-hub").length).toBeGreaterThan(hubReadsBeforeReturn);
    expect(hubRequests).not.toContain("POST /api/context-hub/refresh");
    await expect.poll(() => page.evaluate(() => ({
      opened: state.contextHubInitialProjectOpenedId,
      opening: state.contextHubInitialProjectOpen?.id || "",
      busy: state.contextHubBusy,
    }))).toEqual({ opened: "", opening: projects.atlas.id, busy: true });
  } finally {
    releaseProjectRefresh();
  }

  await waitForBoot(page);
  await expect.poll(() => page.evaluate(() => ({
    opened: state.contextHubInitialProjectOpenedId,
    opening: state.contextHubInitialProjectOpen?.id || "",
    busy: state.contextHubBusy,
  }))).toEqual({ opened: projects.atlas.id, opening: "", busy: false });
});

test("@smoke global boot stays pending until the Explorer catalogue is renderable", async ({ page }) => {
  const { origin } = fixture();
  let releaseCatalog;
  let markCatalogRequest;
  const catalogRequest = new Promise((resolve) => { markCatalogRequest = resolve; });
  const catalogGate = new Promise((resolve) => { releaseCatalog = resolve; });
  // Runtime events can request a full catalogue while the initial light request
  // is pending. Hold both data sources to exercise an actually unavailable list.
  await page.route(url => ["/api/context-hub/catalog", "/api/context-hub"].includes(url.pathname), async (route) => {
    if (new URL(route.request().url()).pathname === "/api/context-hub/catalog") markCatalogRequest();
    await catalogGate;
    await route.continue();
  });

  const navigation = page.goto(origin + "/?hub=1&workspace=workspace-global-boot&view=hub&explorer=expanded");
  await catalogRequest;
  await navigation;
  try {
    await expect(page.locator("body")).toHaveClass(/app-booting/);
    await expect(page.locator("#globalProjectCount")).toHaveText("Loading…");
  } finally {
    releaseCatalog();
  }

  await waitForBoot(page);
  await expect(page.locator(".global-project-row").first()).toBeVisible();
  await expect(page.locator("#globalProjectCount")).not.toHaveText("Loading…");
});

test("@smoke an exact project settings deep link remains on Settings while project refresh finishes", async ({ page }) => {
  const { origin, projects } = fixture();
  let releaseProjectRefresh;
  let markProjectRequest;
  const projectRequest = new Promise((resolve) => { markProjectRequest = resolve; });
  const projectRefresh = new Promise((resolve) => { releaseProjectRefresh = resolve; });
  await page.route("**/api/context-hub/project", async (route) => {
    markProjectRequest(route.request().postDataJSON());
    await projectRefresh;
    await route.continue();
  });

  const navigation = page.goto(origin + "/?hub=1&workspace=workspace-project-settings-boot&project="
    + encodeURIComponent(projects.atlas.id)
    + "&view=settings&settings=review-trust");
  const posted = await projectRequest;
  await navigation;
  try {
    expect(posted).toEqual({ projectId: projects.atlas.id });
    await waitForBoot(page);
    await expect(page.locator("#settingsPage")).toBeVisible();
    await expect(page).toHaveURL((url) => url.searchParams.get("view") === "settings"
      && url.searchParams.get("settings") === "review-trust");
  } finally {
    releaseProjectRefresh();
  }

  await waitForBoot(page);
  await expect(page.locator("#settingsPage")).toBeVisible();
  await expect.poll(() => page.evaluate(() => ({
    project: state.activeProjectLocationId,
    page: state.page,
    section: state.settingsSection,
    navigationGeneration: state.workspaceNavigationGeneration,
  }))).toEqual({
    project: projects.atlas.id,
    page: "settings",
    section: "review-trust",
    navigationGeneration: 1,
  });
  const url = new URL(page.url());
  expect(url.searchParams.get("project")).toBe(projects.atlas.id);
  expect(url.searchParams.get("view")).toBe("settings");
  expect(url.searchParams.get("settings")).toBe("review-trust");
});

test("@smoke one Explorer click selects the project before refresh finishes and scopes To review to it", async ({ page }) => {
  const { origin, projects } = fixture();
  let releaseProjectRefresh;
  let markProjectRequest;
  const projectRequest = new Promise((resolve) => { markProjectRequest = resolve; });
  const projectRefresh = new Promise((resolve) => { releaseProjectRefresh = resolve; });
  await page.route("**/api/context-hub/project", async (route) => {
    markProjectRequest(route.request().postDataJSON());
    await projectRefresh;
    await route.continue();
  });

  await page.goto(origin + "/?hub=1&workspace=workspace-explorer-project-selection&view=hub");
  await waitForBoot(page);
  const explorerOpen = page.getByRole("button", { name: "Open explorer" });
  if (await explorerOpen.isVisible()) await explorerOpen.click();

  await page.locator(".global-project-row", { hasText: "Atlas" }).click();
  const posted = await projectRequest;
  try {
    expect([projects.atlas.id, projects.atlas.worktreeId]).toContain(posted.projectId);
    await expect(page.locator("#globalExplorerScope strong")).toHaveText("Atlas");
    await expect.poll(() => reviewScope(page)).toBe("Atlas");
    await expect(page).toHaveURL((url) => (
      [projects.atlas.id, projects.atlas.worktreeId].includes(url.searchParams.get("project"))
      && url.searchParams.get("view") === "hub"
    ));
    // The project page shows « To review » of this project only.
    const reviewQueue = page.locator("#reviewQueue");
    await expect(reviewQueue).toContainText("Atlas");
    await expect(reviewQueue).not.toContainText("Beacon");
  } finally {
    releaseProjectRefresh();
  }

  await expect(page.locator("#status")).toContainText("Shared snapshot synced");
  await reopenExplorerAfterEntering(page);
  // Back on the home page, « To review » holds every project again.
  await page.locator('[data-global-explorer-mode="projects"]').click();
  await expect.poll(() => reviewScope(page)).toBe("All projects");
  await expect(page.locator("#reviewQueue")).toContainText("Atlas");
  await expect(page.locator("#reviewQueue")).toContainText("Beacon");
});

test("@smoke the home lists projects in a stable order and Cmd+K goes to a project", async ({ page }) => {
  const { origin } = fixture();
  trackRequests(page);
  await page.goto(origin + "/?hub=1&workspace=workspace-home-projects&view=hub&explorer=collapsed");
  await waitForBoot(page);
  const rows = page.locator("#contextHubHomeProjectList .context-hub-home-project");
  const titles = () => rows.locator(".global-project-row-title strong").allTextContents();
  await expect(rows.filter({ hasText: "Atlas" })).toHaveCount(1);
  const before = await titles();

  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.locator("#contextHubProjectPickerTitle")).toHaveText("Go to");
  await page.locator("#contextHubProjectPickerSearch").fill("Atlas");
  await page.keyboard.press("Enter");
  await expect(page.locator("#contextHubProjectPicker")).toBeHidden();
  await expect(page.locator("#globalExplorerScope strong")).toHaveText("Atlas");
  await expect.poll(titles).toEqual(before);

  await rows.filter({ hasText: "Atlas" }).getByRole("button", { name: /^To review/ }).click();
  await expect(page.locator("#reviewQueueHeading")).toBeFocused();
  await expect(page.locator("#reviewQueue")).not.toContainText("Beacon");

  // Going to another project scopes « To review » to it; a reload keeps it.
  await page.keyboard.press("ControlOrMeta+k");
  await page.locator("#contextHubProjectPickerSearch").fill("Beacon");
  await page.keyboard.press("Enter");
  await expect(page.locator("#globalExplorerScope strong")).toHaveText("Beacon");
  await expect.poll(() => reviewScope(page)).toBe("Beacon");
  // A reload cuts requests still in flight and a pending save of the current place, and then restores the
  // previous place (same cut as the notebooks toolbars test). Reload only once the page is quiet.
  await waitForQuiet(page);
  await page.reload();
  await waitForBoot(page);
  await expect(page.locator("#globalExplorerScope strong")).toHaveText("Beacon");
  await expect.poll(() => reviewScope(page)).toBe("Beacon");
});

test("@smoke the home says what changed in reviews since the last visit", async ({ page }) => {
  const { origin } = fixture();
  // The line compares only projects whose reviews are fully known; a full refresh confirms them.
  const bootWithFullReviews = async () => {
    await waitForBoot(page);
    await page.evaluate(async () => {
      while (state.contextHubBusy || state.sharedContextBusy) await new Promise((resolve) => window.setTimeout(resolve, 25));
      await refreshContextHubUi();
    });
  };
  await page.goto(origin + "/?hub=1&workspace=workspace-last-visit&view=hub");
  await bootWithFullReviews();
  const since = page.locator("#contextHubSinceLastVisit");
  await expect(page.locator("#reviewQueuePanel")).toBeVisible();
  await expect(since).toBeHidden();

  await page.reload();
  await bootWithFullReviews();
  await expect(since).toHaveText("Since your last visit: no new change.");

  // Pretend the last visit saw one review fewer and one review that is now gone.
  const visit = await page.evaluate(() => JSON.parse(localStorage.getItem("context-room:last-visit:v2")));
  visit.reviews = visit.reviews.slice(1).concat([["gone-review", "", visit.reviews[0][2]]]);
  await page.addInitScript((stored) => localStorage.setItem("context-room:last-visit:v2", stored), JSON.stringify(visit));
  await page.goto(origin + "/?hub=1&workspace=workspace-last-visit&view=hub");
  await bootWithFullReviews();
  await expect(since).toHaveText(/^Since your last visit: 1 new review · 1 no longer pending \([^)]+ 1\)\.$/);
});

test("@smoke Agent tools shows what the agent sees, by agent", async ({ page }) => {
  const { origin } = fixture();
  await page.goto(origin + "/?hub=1&workspace=workspace-agent-context&view=hub&explorer=collapsed");
  await waitForBoot(page);
  await page.locator("#contextHubHomeProjectList .context-hub-home-project", { hasText: "Atlas" }).getByRole("button", { name: /^Documents/ }).click();
  await page.locator("[data-pp-options]").click();
  await page.locator("[data-pp-agents]").click();
  await page.locator("[data-agents-details] > summary").click();
  const cost = page.locator(".context-cost");
  // A Shared-linked project verifies its Shared snapshot several times on the first inspection.
  await expect(cost).toBeVisible({ timeout: 30_000 });
  await expect(cost.locator(".context-cost-part")).toHaveText([/^At startup/, /^On demand/, /^Unknown/]);
  await expect(cost.locator(".context-cost-agent strong")).toHaveText("Codex");
  await expect(cost.locator(".context-cost-method")).toHaveText("Estimate: characters ÷ 4, no tokenizer.");

  await page.locator("[data-global-inspection-provider]").selectOption("claude-code");
  await expect(cost.locator(".context-cost-agent strong")).toHaveText("Claude Code");
  await expect(cost.locator(".context-cost-part").nth(2)).toContainText("memory");
});

test("@smoke a failed Explorer project refresh restores the project and Review Queue selection", async ({ page }) => {
  const { origin, projects } = fixture();
  let releaseProjectRefresh;
  let markProjectRequest;
  const projectRequest = new Promise((resolve) => { markProjectRequest = resolve; });
  const projectRefresh = new Promise((resolve) => { releaseProjectRefresh = resolve; });
  await page.route("**/api/context-hub/project", async (route) => {
    markProjectRequest(route.request().postDataJSON());
    await projectRefresh;
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "Project refresh failed" }),
    });
  });

  await page.goto(origin + "/?hub=1&workspace=workspace-explorer-project-rollback&view=hub");
  await waitForBoot(page);
  const explorerOpen = page.getByRole("button", { name: "Open explorer" });
  if (await explorerOpen.isVisible()) await explorerOpen.click();

  await page.locator(".global-project-row", { hasText: "Atlas" }).click();
  await projectRequest;
  await expect(page.locator("#globalExplorerScope strong")).toHaveText("Atlas");
  await expect.poll(() => reviewScope(page)).toBe("Atlas");
  await expect(page).toHaveURL((url) => [projects.atlas.id, projects.atlas.worktreeId].includes(url.searchParams.get("project")));
  await reopenExplorerAfterEntering(page);

  releaseProjectRefresh();
  await expect(page.locator(".global-project-row", { hasText: "Atlas" })).toBeVisible();
  await expect.poll(() => reviewScope(page)).toBe("All projects");
  await expect(page).toHaveURL((url) => !url.searchParams.has("project") && url.searchParams.get("view") === "hub");
  await expect(page.locator("#status")).toContainText("Project refresh failed");
});

test("@smoke selecting a hybrid project refreshes its Shared snapshot before opening", async ({ page }) => {
  const { origin, projects } = fixture();
  const openings = [];
  await page.route("**/api/context-hub/project", async (route) => {
    openings.push(route.request().postDataJSON());
    await route.continue();
  });
  await page.goto(origin + "/?hub=1&workspace=workspace-project-refresh&view=hub");
  await waitForBoot(page);
  const explorerOpen = page.getByRole("button", { name: "Open explorer" });
  if (await explorerOpen.isVisible()) await explorerOpen.click();

  await page.locator(".global-project-row", { hasText: "Atlas" }).click();
  await expect.poll(() => openings.length).toBe(1);
  expect([projects.atlas.id, projects.atlas.worktreeId]).toContain(openings[0].projectId);
  await expect(page.locator("#status")).toContainText("Shared snapshot synced");
});

test("@smoke the latest project and worktree selection survives an in-flight project refresh", async ({ page }) => {
  const { origin, projects } = fixture();
  let releaseFirstOpening;
  const firstOpeningGate = new Promise((resolve) => { releaseFirstOpening = resolve; });
  const openings = [];
  await page.route("**/api/context-hub/project", async (route) => {
    openings.push(route.request().postDataJSON());
    if (openings.length === 1) await firstOpeningGate;
    await route.continue();
  });
  await page.goto(origin + "/?hub=1&workspace=workspace-project-queue&view=hub");
  await waitForBoot(page);
  const explorerOpen = page.getByRole("button", { name: "Open explorer" });
  if (await explorerOpen.isVisible()) await explorerOpen.click();

  await page.locator(".global-project-row", { hasText: "Atlas" }).click();
  await expect.poll(() => openings.length).toBe(1);
  await reopenExplorerAfterEntering(page);
  await page.getByRole("button", { name: "Back to projects" }).click();
  // A switch never waits for the gated first POST: Beacon opens at once.
  await page.locator(".global-project-row", { hasText: "Beacon" }).click();
  await expect(page.locator("#globalExplorerScope strong")).toHaveText("Beacon");
  await reopenExplorerAfterEntering(page);
  await page.getByRole("button", { name: "Back to projects" }).click();
  await page.locator(".global-project-row", { hasText: "Atlas" }).click();
  await expect.poll(() => openings.length).toBe(3);
  releaseFirstOpening();
  await expect(page.locator("#globalExplorerScope strong")).toHaveText("Atlas");
  await reopenExplorerAfterEntering(page);
  const worktree = page.getByLabel("Choose worktree");
  await expect(worktree).toBeVisible();
  const selectedWorktree = await worktree.inputValue();
  await expect(page).toHaveURL((url) => url.searchParams.get("project") === selectedWorktree);
  const nextWorktree = [projects.atlas.id, projects.atlas.worktreeId].find((id) => id !== selectedWorktree);
  expect(nextWorktree).toBeTruthy();
  await worktree.selectOption(nextWorktree);
  await expect(page).toHaveURL((url) => url.searchParams.get("project") === nextWorktree);
  await expect(page.getByLabel("Choose worktree")).toHaveValue(nextWorktree);
});

// A switch does not wait for the previous open: a late failure of that earlier
// open must not roll the newer selection back.
test("@smoke a late failed open of the previous project never rolls back the newer selection", async ({ page }) => {
  const { origin, projects } = fixture();
  let releaseAtlas;
  const atlasGate = new Promise((resolve) => { releaseAtlas = resolve; });
  let atlasFailed;
  const atlasFailure = new Promise((resolve) => { atlasFailed = resolve; });
  const atlasIds = [projects.atlas.id, projects.atlas.worktreeId];
  const beaconIds = [projects.beacon.id, projects.beacon.worktreeId].filter(Boolean);
  const openings = [];
  await page.route("**/api/context-hub/project", async (route) => {
    const body = route.request().postDataJSON();
    openings.push(body);
    if (!atlasIds.includes(body.projectId)) {
      await route.continue();
      return;
    }
    await atlasGate;
    await route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({ error: "Atlas open failed late" }),
    });
    atlasFailed();
  });
  await page.goto(origin + "/?hub=1&workspace=workspace-project-late-failure&view=hub");
  await waitForBoot(page);
  const explorerOpen = page.getByRole("button", { name: "Open explorer" });
  if (await explorerOpen.isVisible()) await explorerOpen.click();

  await page.locator(".global-project-row", { hasText: "Atlas" }).click();
  await expect.poll(() => openings.length).toBe(1);
  await reopenExplorerAfterEntering(page);
  await page.getByRole("button", { name: "Back to projects" }).click();
  await page.locator(".global-project-row", { hasText: "Beacon" }).click();
  await expect.poll(() => openings.length).toBe(2);
  await expect(page.locator("#globalExplorerScope strong")).toHaveText("Beacon");
  await expect(page).toHaveURL((url) => beaconIds.includes(url.searchParams.get("project")));

  releaseAtlas();
  await atlasFailure;
  // Give the client time to handle the late 500 before checking nothing moved.
  await page.waitForTimeout(500);
  await expect(page.locator("#globalExplorerScope strong")).toHaveText("Beacon");
  await expect(page).toHaveURL((url) => beaconIds.includes(url.searchParams.get("project")));
  await expect(page.locator(".global-project-row", { hasText: "Atlas" })).toHaveCount(0);
});

test("@smoke expanded project folders stay isolated between worktrees", async ({ page }) => {
  const { origin, projects } = fixture();
  await page.goto(origin + "/?hub=1&workspace=workspace-worktree-folders&project="
    + encodeURIComponent(projects.atlas.id)
    + "&view=hub");
  await waitForBoot(page);
  const explorerOpen = page.getByRole("button", { name: "Open explorer" });
  if (await explorerOpen.isVisible()) await explorerOpen.click();

  await page.locator('[data-global-explorer-mode="project"]').click();
  const docsFolder = page.locator('[data-global-project-folder="docs"]').first();
  await expect(docsFolder).toBeVisible();
  await docsFolder.click();
  await expect(docsFolder).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator('[data-global-project-file="docs/README.md"]').first()).toBeVisible();

  const worktree = page.getByLabel("Choose worktree");
  const selectedWorktree = await worktree.inputValue();
  const nextWorktree = [projects.atlas.id, projects.atlas.worktreeId].find((id) => id !== selectedWorktree);
  expect(nextWorktree).toBeTruthy();
  await worktree.selectOption(nextWorktree);
  await expect(page).toHaveURL((url) => url.searchParams.get("project") === nextWorktree);
  await expect(page.getByLabel("Choose worktree")).toHaveValue(nextWorktree);

  const switchedDocsFolder = page.locator('[data-global-project-folder="docs"]').first();
  await expect(switchedDocsFolder).toHaveAttribute("aria-expanded", "false");
  await switchedDocsFolder.click();
  await expect(switchedDocsFolder).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator('[data-global-project-file="docs/operations.md"]').first()).toBeVisible();
});

test("@daily home previews show files alongside proposals, including local proposals in the same filter", async ({ page }) => {
  const { origin } = fixture();
  await page.goto(origin + "/?hub=1&view=hub");
  await waitForBoot(page);
  await replaceHubProposals(page, [
    { id: "shared:preview-1", branch: "proposal/demo/first", title: "First proposal", reviewStatus: "updated", description: "Check the changes together.", files: ["docs/one.md", "docs/two.md"] },
    { id: "shared:preview-2", branch: "proposal/demo/second", title: "Second proposal", reviewStatus: "ready" },
  ]);
  await page.evaluate(() => {
    const [main, other] = contextHubPrioritizedProjects(state.contextHub.projects).filter(project => project.root);
    const files = (project, names) => ({
      type: "local", id: "files-" + project.id, projectKey: project.projectKey, projectId: project.id,
      reviews: names.map(path => ({ path, label: path, reviewReason: "changed" })), reviewStatus: "local_changes",
    });
    const proposals = state.contextHub.items.map(item => ({ ...item, projectKey: main.projectKey, projectKeys: [main.projectKey] }));
    applyContextHubMutationCatalog({
      ...state.contextHub,
      projects: [{ ...main, sharedProposalCount: 2, localReviewCount: 2 }, { ...other, sharedProposalCount: 0, localReviewCount: 1 }],
      items: [...proposals, files(main, ["README.md", "NOTES.md"]), files(other, ["PLAN.md"]),
        { type: "local-proposal", projectKey: other.projectKey, projectId: other.id, id: "local-change", reviewStatus: "submitted",
          title: "Local update", files: ["one.md"], fileCount: 1, description: "A local draft ready to read." }],
    });
    renderContextRoomGlobalReviewQueue();
  });
  const queue = page.locator("#reviewQueue");
  await expect(queue.locator(".pp-group h3 span")).toHaveText(["2 files · 2 proposals", "1 file · 1 proposal"]);
  await expect(queue.locator(".review-title")).toHaveText(["First proposal", "README.md", "PLAN.md", "Local update"]);
  const details = queue.getByRole("button", { name: "Show details for First proposal" });
  await details.press("Enter");
  await expect(queue).toContainText("Check the changes together.");
  await expect(queue).toContainText("docs/two.md");
  const collapse = queue.getByRole("button", { name: "Hide details for First proposal" });
  await expect(collapse).toBeFocused();
  await collapse.press("Space");
  await expect(details).toBeFocused();
  // A change elsewhere must keep keyboard focus on the same disclosure.
  await page.evaluate(() => {
    state.contextHub.items.find(item => item.id === "local-change").title = "Local update revised";
    renderContextRoomGlobalReviewQueue();
  });
  await expect(details).toBeFocused();
  await expect(page.locator("#proposalReviewPage")).toBeHidden();
  await expect(page.locator("#reviewSummary")).toContainText("5changes across 2 projectsincluding2proposals");
  await page.locator("#reviewQueueTools > summary").click();
  const filter = page.locator("#contextRoomReviewSourceFilter");
  await filter.selectOption({ label: "Proposals" });
  await expect(queue.locator(".review-title")).toHaveText(["First proposal", "Second proposal", "Local update revised"]);
  await expect(queue.locator(".pp-group h3 span")).toHaveText(["2 proposals", "1 proposal"]);
  await expect(page.locator("#reviewSummary")).toHaveText("3proposals to review");
  await filter.selectOption({ label: "Files" });
  await expect(queue.locator(".review-title")).toHaveText(["README.md", "NOTES.md", "PLAN.md"]);
  await expect(queue.locator(".pp-group h3 span")).toHaveText(["2 files", "1 file"]);
  await expect(page.locator("#reviewSummary")).toHaveText("3files to review");
  await page.evaluate(() => {
    const project = state.contextHub.projects[0];
    const label = "feature/a-long-checkout-name-".repeat(4);
    project.worktrees = [{ id: "main" }, { id: "other" }];
    state.contextHub.items.find(item => item.type === "local").reviews[0].worktreeLabel = label;
    renderContextRoomGlobalReviewQueue();
  });
  await expect(queue.locator(".review-path").first()).toContainText("feature/a-long-checkout-name");
  for (const width of [1024, 390, 320]) {
    await page.setViewportSize({ width, height: 760 });
    expect(await queue.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    expect((await queue.locator(".review-title").first().boundingBox()).height).toBeLessThan(56);
  }
});

test("@daily the last project can be opened and folded when Home lists only project totals", async ({ page }) => {
  const { origin } = fixture();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  trackRequests(page);
  await page.goto(origin + "/?hub=1&view=hub");
  await waitForBoot(page);
  // Let the real catalogue finish loading before replacing it with synthetic rows.
  await waitForQuiet(page);
  await replaceHubProposals(page, []);
  await page.evaluate(() => {
    const owner = state.contextHub.projects.find(project => project.root);
    const projects = Array.from({ length: 41 }, (_, i) => ({
      ...owner, projectKey: "local:p" + i, title: "Group " + i, id: "p" + i, priorityRank: i, localReviewCount: 1, sharedProposalCount: 0,
    }));
    const items = projects.map(project => ({
      id: project.id, projectKey: project.projectKey, projectId: project.id, type: "local", reviewStatus: "local_changes", files: ["README.md"],
    }));
    applyContextHubMutationCatalog({ ...state.contextHub, projects, items });
    renderContextRoomGlobalReviewQueue();
  });
  const groups = page.locator("#reviewQueue > .pp-group");
  const rows = page.locator("#reviewQueue > [data-context-room-review-entry]");
  await expect(groups).toHaveCount(41);
  await expect(rows).toHaveCount(0);
  const toggle = groups.last().locator("[data-review-expand]");
  await toggle.press("Enter");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toBeInViewport();
  await toggle.press("Enter");
  await expect(rows).toHaveCount(0);
  await expect(toggle).toBeFocused();
  await expect(toggle).toBeInViewport();
  expect(errors).toEqual([]);
});

test("@smoke review filters and stale snapshots never masquerade as an all-clear queue", async ({ page }) => {
  const { origin } = fixture();
  await page.goto(origin + "/?hub=1&workspace=workspace-filtered-review-queue&view=hub");
  await waitForBoot(page);
  await expect.poll(() => page.evaluate(() => Boolean(state.contextHubReviewQueueReady && state.contextHub?.projects?.length))).toBe(true);
  // This test installs synthetic queue snapshots; drain real background reads first.
  await page.evaluate(async () => {
    stopWorkspaceRuntime();
    await Promise.allSettled([state.contextHubReadyPromise, state.runtimeContextHubRefreshPromise].filter(Boolean));
  });
  await expect.poll(() => page.evaluate(() => Boolean(state.refreshInFlight || state.reportsRefreshInFlight))).toBe(false);
  const filteredState = await page.evaluate(() => {
    const pendingProject = state.contextHub.projects[0];
    if (!pendingProject) throw new Error("Missing project fixture");
    const pending = {
      id: "shared:filtered-review",
      type: "shared",
      projectId: pendingProject.id,
      projectKey: pendingProject.projectKey,
      projectTitle: pendingProject.title,
      reviewStatus: "ready",
      title: "Filtered review fixture",
      branch: "proposal/filtered-review-fixture",
      head: "a".repeat(40),
      files: ["docs/README.md"],
      fileCount: 1,
      available: true,
    };
    const emptyProject = {
      ...pendingProject,
      id: "empty-review-project",
      projectKey: "empty-review-project",
      title: "Empty review project",
      current: false,
      localReviewCount: 0,
      sharedProposalCount: 0,
      worktrees: [],
      worktreeCount: 0,
    };
    state.docqa = {
      ...(state.docqa || {}),
      queue: [],
      summary: { ...(state.docqa?.summary || {}), needsReview: 0, deletedDocs: 0 },
    };
    state.contextHub = {
      ...state.contextHub,
      projects: [pendingProject, emptyProject],
      items: [pending],
      freshness: { generatedAt: new Date().toISOString(), ageMs: 0, fresh: true, refreshing: false },
    };
    state.contextHubReviewQueueReady = true;
    // T-c1 L4: a project page is not a filter (what waits in another project is not « still pending » there).
    // The source filter is one: « Local » hides the only pending review, a Shared one.
    state.sharedProposalProject = "";
    state.contextHubSource = "local";
    state.sharedProposalSearch = "";
    renderContextRoomGlobalReviewQueue();
    const result = {
      toolbarVisible: !document.querySelector(".context-room-review-toolbar")?.hidden,
      allClear: Boolean(document.querySelector(".review-all-clear")),
      queueText: document.querySelector("#reviewQueue")?.textContent || "",
    };
    state.contextHubSource = "all";
    renderContextRoomGlobalReviewQueue();
    result.pendingVisible = Boolean([...document.querySelectorAll("[data-context-room-review-entry]")]
      .find((entry) => entry.getAttribute("data-context-room-review-entry") === pending.id));
    return result;
  });

  expect(filteredState.toolbarVisible).toBe(true);
  expect(filteredState.allClear).toBe(false);
  expect(filteredState.queueText).toContain("Review work is still pending. Clear the filters or refresh to show it.");
  expect(filteredState.pendingVisible).toBe(true);

  let refreshCalls = 0;
  await page.route("**/api/context-hub/refresh", async (route) => {
    refreshCalls += 1;
    await route.continue();
  });
  const staleState = await page.evaluate(() => {
    state.contextHub = {
      ...state.contextHub,
      repositoryErrors: [{ repositoryId: "offline-fixture", code: "shared_repository_unavailable" }],
      freshness: { generatedAt: new Date().toISOString(), ageMs: 0, fresh: false, refreshing: true },
    };
    state.contextHubReviewQueueReady = true;
    renderContextRoomGlobalReviewQueue();
    const unconfirmed = document.querySelector(".review-status-unconfirmed");
    const refresh = unconfirmed?.querySelector("[data-review-refresh]");
    const result = {
      allClear: Boolean(document.querySelector(".review-all-clear")),
      unconfirmedText: unconfirmed?.textContent || "",
      hasRefresh: Boolean(refresh),
      pendingVisible: Boolean(document.querySelector('[data-context-room-review-entry="shared:filtered-review"]')),
    };
    refresh?.click();
    return result;
  });
  expect(staleState.allClear).toBe(false);
  expect(staleState.unconfirmedText).toContain("The proposals shown below may be incomplete");
  expect(staleState.hasRefresh).toBe(true);
  expect(staleState.pendingVisible).toBe(true);
  await expect.poll(() => refreshCalls).toBe(1);
});

test("@smoke unavailable projects show reasons and unknown review counts", async ({ page }) => {
  const { origin } = fixture();
  await page.goto(origin + "/?hub=1&workspace=workspace-unavailable-projects&view=hub");
  await waitForBoot(page);
  await expect.poll(() => page.evaluate(() => Boolean(state.contextHubReviewQueueReady && state.contextHub?.projects?.length))).toBe(true);
  await page.evaluate(async () => {
    stopWorkspaceRuntime();
    await Promise.allSettled([state.contextHubReadyPromise, state.runtimeContextHubRefreshPromise].filter(Boolean));
  });
  await expect.poll(() => page.evaluate(() => Boolean(state.refreshInFlight || state.reportsRefreshInFlight))).toBe(false);
  const result = await page.evaluate(() => {
    const template = state.contextHub.projects.find((project) => project.mode !== "shared");
    const reasons = ["folder identity changed", "folder missing", "permission denied", "Shared without local folder"];
    state.contextHub = {
      ...state.contextHub,
      projects: Array.from({ length: 16 }, (_, index) => ({
        ...template, id: "unavailable-" + index, projectKey: "local:unavailable-" + index,
        title: "Unavailable project " + index, available: false, current: false,
        mode: index % 4 === 3 ? "shared" : "local", root: index % 4 === 3 ? "" : template.root,
        unavailableReason: reasons[index % 4], localReviewCount: null, localReviews: [],
        localReviewError: "", worktrees: [], worktreeCount: 0, sharedProposalCount: 0,
        shared: index === 0 ? { repository: "/tmp/example-shared.git", projectId: "demo" } : null,
        sharedRecovery: null, sharedRecoveries: [],
      })),
      items: [], proposals: [], workingDrafts: [], sharedRepositories: [], repositoryErrors: [],
      freshness: { generatedAt: new Date().toISOString(), ageMs: 0, fresh: true, refreshing: false },
    };
    state.contextHubReviewQueueReady = true;
    state.sharedProposalProject = "";
    state.sharedProposalSearch = "";
    state.globalExplorerProjectKey = "";
    state.globalExplorerMode = "projects";
    state.globalProjectSearch = "";
    state.activeProjectLocationId = "";
    state.contextHubSource = "all";
    state.docqa = { queue: [], summary: { needsReview: 0, deletedDocs: 0 } };
    renderGlobalProjectExplorer();
    renderContextRoomGlobalReviewQueue();
    const rows = [...document.querySelectorAll(".global-project-row")].map((row) => row.textContent);
    const result = {
      rows, summary: document.querySelector("#reviewSummary").textContent,
      queue: document.querySelector("#reviewQueue").textContent,
      allClear: Boolean(document.querySelector(".review-all-clear")),
    };
    const changed = state.contextHub.projects[0];
    state.globalExplorerProjectKey = changed.projectKey;
    state.sharedProposalProject = changed.projectKey;
    renderGlobalProjectInspection();
    result.details = document.querySelector("#contextHealth").textContent;
    return result;
  });
  expect(result.rows).toHaveLength(16);
  const sharedOnlyRows = result.rows.filter((row) => row.includes("Shared · no local folder"));
  expect(sharedOnlyRows).toHaveLength(4);
  expect(sharedOnlyRows.some((row) => row.includes("Unavailable ·"))).toBe(false);
  expect(result.rows.filter((row) => row.includes("Unavailable ·"))).toHaveLength(12);
  expect(result.rows.some((row) => row.includes("Up to date"))).toBe(false);
  for (const reason of ["folder identity changed", "folder missing", "permission denied"]) {
    expect(result.rows.some((row) => row.includes(reason))).toBe(true);
  }
  // No local project could be checked: no total is claimed (T-c1 L6 keeps a known total only when some project was checked).
  expect(result.summary).toContain("…to review · 12 projects not checked");
  expect(result.summary).not.toContain("0to review");
  expect(result.queue).toContain("File counts are incomplete");
  for (const reason of ["folder identity changed", "folder missing", "permission denied"]) expect(result.queue).toContain(reason);
  expect(result.allClear).toBe(false);
  expect(result.details).toContain("Registering this folder again will not keep its Shared link");
});

test("@smoke a location to confirm asks for an explicit same-folder confirmation", async ({ page }) => {
  const { origin } = fixture();
  await page.goto(origin + "/?hub=1&workspace=workspace-location-confirmation&view=hub");
  await waitForBoot(page);
  await expect.poll(() => page.evaluate(() => Boolean(state.contextHubReviewQueueReady && state.contextHub?.projects?.length))).toBe(true);
  await page.evaluate(async () => {
    stopWorkspaceRuntime();
    await Promise.allSettled([state.contextHubReadyPromise, state.runtimeContextHubRefreshPromise].filter(Boolean));
  });
  const requests = [];
  await page.route("**/api/context-hub/confirm-location", async (route) => {
    requests.push({ body: route.request().postDataJSON(), nonce: route.request().headers()["x-context-room-owner-nonce"] || "" });
    const catalog = await page.evaluate(() => ({ ...state.contextHub, projects: state.contextHub.projects.map((project) => project.id === "moved-volume"
      ? { ...project, available: true, unavailableReason: "", worktrees: project.worktrees.map(({ confirmRootIdentity, ...worktree }) => ({ ...worktree, available: true, unavailableReason: "" })) }
      : project) }));
    await route.fulfill({ json: { location: { status: "confirmed", projectId: "moved-volume", confirmedIdentities: 1 }, catalog, refreshPending: false } });
  });
  const panel = await page.evaluate(() => {
    const template = state.contextHub.projects.find((project) => project.mode !== "shared");
    const worktree = { id: "moved-volume", root: template.root, branch: "", available: false, unavailableReason: "identity to confirm", confirmRootIdentity: "16777229:42", current: false, shared: null };
    state.contextHub = {
      ...state.contextHub,
      projects: [{ ...template, id: "moved-volume", projectKey: "local:moved-volume", title: "Moved volume", available: false, current: false, mode: "local",
        unavailableReason: "identity to confirm", localReviewCount: null, localReviews: [], localReviewError: "", worktrees: [worktree], worktreeCount: 1,
        sharedProposalCount: 0, shared: null, sharedRecovery: null, sharedRecoveries: [] }],
      items: [], proposals: [], workingDrafts: [], sharedRepositories: [], repositoryErrors: [],
    };
    state.globalExplorerProjectKey = "local:moved-volume";
    state.sharedProposalProject = "local:moved-volume";
    renderContextRoomGlobalReviewQueue();
    renderGlobalProjectInspection();
    return { text: document.querySelector("#contextHealth").textContent, hubList: document.querySelector(".context-hub-location-list")?.textContent || "", root: template.root };
  });
  expect(panel.hubList).toContain("1 location to confirm");
  expect(panel.hubList).toContain("Moved volume");
  expect(panel.text).toContain("Is this still the folder you registered?");
  expect(panel.text).toContain("Pair drawing tablets again afterward.");
  // The inspection panel waits for the Agents view; the queue's location list confirms it.
  await page.locator(".context-hub-location-list [data-context-hub-confirm-location]").click();
  const dialog = page.getByRole("dialog", { name: "Confirm the location of Moved volume?" });
  await expect(dialog).toBeVisible();
  const accept = dialog.locator("[data-confirm-accept]");
  await expect(accept).toBeDisabled();
  expect(requests).toHaveLength(0);
  await dialog.getByLabel("This is the same folder, not a copy or a replacement.").check();
  await accept.click();
  await expect(dialog).toBeHidden();
  expect(requests).toHaveLength(1);
  expect(requests[0].body).toEqual({ projectId: "moved-volume", expectedRoot: panel.root, expectedRootIdentity: "16777229:42" });
  expect(requests[0].nonce).not.toBe("");
  await expect.poll(() => page.evaluate(() => state.contextHub.projects.find((project) => project.id === "moved-volume")?.available)).toBe(true);
  await expect(page.locator("[data-context-hub-confirm-location]")).toHaveCount(0);
});

test("@smoke a failed worktree switch restores the committed project selection", async ({ page }) => {
  const { origin, projects } = fixture();
  await page.goto(`${origin}/?hub=1&workspace=workspace-switch-rollback&project=${encodeURIComponent(projects.atlas.id)}&view=hub`);
  await waitForBoot(page);
  await page.evaluate(() => {
    cancelBackgroundRefresh();
    state.runtimeEventSource?.close();
    state.runtimeEventSource = null;
    state.runtimeEventsConnected = true;
    window.clearInterval(state.runtimeFallbackTimer);
    state.runtimeFallbackTimer = null;
  });
  await expect.poll(() => page.evaluate(() => Boolean(state.refreshInFlight || state.reportsRefreshInFlight))).toBe(false);
  const explorerOpen = page.getByRole("button", { name: "Open explorer" });
  if (await explorerOpen.isVisible()) await explorerOpen.click();
  const select = page.locator("[data-global-project-worktree]");
  await expect(select).toBeVisible();
  const initialValue = await select.inputValue();
  const values = await select.locator("option").evaluateAll((options) => options.map((option) => option.value));
  const nextValue = values.find((value) => value !== initialValue);
  expect(nextValue).toBeTruthy();
  // The library of a project hides this field; what was searched before stays in it.
  await page.locator("#globalProjectSearch").evaluate((input) => { input.value = "README"; input.dispatchEvent(new Event("input", { bubbles: true })); });
  const before = await page.evaluate(() => ({
    map: state.globalProjectWorktreeIds.get(state.globalExplorerProjectKey) || "",
    active: state.activeProjectLocationId,
    projectKey: state.globalExplorerProjectKey,
    search: state.globalProjectSearch,
    query: new URL(window.location.href).searchParams.get("project") || "",
  }));
  let switchCalls = 0;
  await page.route("**/api/context-hub/project", async (route) => {
    switchCalls += 1;
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "simulated worktree switch failure" }),
    });
  });

  await select.selectOption(nextValue);
  await expect.poll(() => switchCalls).toBe(1);
  await expect(page.locator("#status")).toContainText("simulated worktree switch failure");
  await expect(select).toHaveValue(initialValue);
  await expect(page.locator("#globalProjectSearch")).toHaveValue("README");
  await expect.poll(() => page.evaluate(() => ({
    map: state.globalProjectWorktreeIds.get(state.globalExplorerProjectKey) || "",
    active: state.activeProjectLocationId,
    projectKey: state.globalExplorerProjectKey,
    search: state.globalProjectSearch,
    query: new URL(window.location.href).searchParams.get("project") || "",
    busy: state.contextHubBusy,
  }))).toEqual({ ...before, busy: false });

  const beforeProjectFailure = await page.evaluate((projectId) => {
    state.globalExplorerMode = "projects";
    state.globalExplorerProjectKey = "";
    state.globalProjectSearch = "";
    renderGlobalProjectExplorer();
    const project = state.contextHub.projects.find((item) => item.id === projectId);
    if (!project) throw new Error("Missing alternate project fixture");
    const row = [...document.querySelectorAll(".global-project-row")]
      .find((entry) => entry.getAttribute("data-global-project-key") === project.projectKey);
    if (!row) throw new Error("Missing alternate project row");
    const result = {
      targetProjectKey: project.projectKey,
      targetMap: state.globalProjectWorktreeIds.get(project.projectKey) || "",
      active: state.activeProjectLocationId,
      query: new URL(window.location.href).searchParams.get("project") || "",
    };
    row.click();
    return result;
  }, projects.beacon.id);
  await expect.poll(() => switchCalls).toBe(2);
  await expect(page.locator("#status")).toContainText("simulated worktree switch failure");
  await expect.poll(() => page.evaluate((snapshot) => ({
    targetMap: state.globalProjectWorktreeIds.get(snapshot.targetProjectKey) || "",
    active: state.activeProjectLocationId,
    failedProjectSelected: state.globalExplorerProjectKey === snapshot.targetProjectKey,
    query: new URL(window.location.href).searchParams.get("project") || "",
    busy: state.contextHubBusy,
  }), beforeProjectFailure)).toEqual({
    targetMap: beforeProjectFailure.targetMap,
    active: beforeProjectFailure.active,
    failedProjectSelected: false,
    query: beforeProjectFailure.query,
    busy: false,
  });
});

test("@smoke a proposal already opening keeps its visual selection while busy", async ({ page }) => {
  const { origin } = fixture();
  trackRequests(page);
  await page.goto(origin + "/?hub=1&workspace=workspace-busy-selection&view=hub");
  await waitForBoot(page);
  // Finish the initial Hub snapshot before adding a second, in-memory proposal.
  await waitForQuiet(page);
  await expect.poll(() => page.evaluate(() => contextHubReviewItems().some((item) => item.type === "shared"))).toBe(true);
  const ids = await page.evaluate(() => {
    const first = contextHubReviewItems().find((item) => item.type === "shared");
    if (!first) throw new Error("Missing proposal fixture");
    const second = {
      ...first,
      id: first.id + ":second",
      branch: first.branch + "-second",
      title: first.title + " second",
    };
    state.contextHub = {
      ...state.contextHub,
      items: [first, second],
      proposals: [first, second],
    };
    state.contextHubSelection = first.id;
    state.contextRoomOpeningProposalId = first.id;
    state.sharedContextBusy = true;
    renderContextRoomGlobalReviewQueue();
    return { first: first.id, second: second.id };
  });

  const blockedProposal = page.locator('[data-context-room-review="' + ids.second + '"]');
  await expect(blockedProposal).toBeDisabled();
  await blockedProposal.evaluate((button) => button.click());
  await expect.poll(() => page.evaluate(() => ({
    selection: state.contextHubSelection,
    opening: state.contextRoomOpeningProposalId,
  }))).toEqual({ selection: ids.first, opening: ids.first });
});

test("@smoke accepted and integrated proposal states are absent from the review queue", async ({ page }) => {
  const { origin } = fixture();
  let reviewPosts = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/context-hub/review") reviewPosts += 1;
  });
  await page.goto(origin + "/?hub=1&workspace=workspace-terminal-proposal-cards&view=hub");
  await waitForBoot(page);
  const proposals = await replaceHubProposals(page, [
    {
      id: "proposal:fixture:accepted",
      branch: "proposal/demo/already-accepted",
      title: "Already accepted proposal",
      reviewStatus: "accepted",
      integratedOnMain: true,
    },
    {
      id: "proposal:fixture:acceptance-recovery",
      branch: "proposal/demo/acceptance-recovery",
      title: "Acceptance recovery proposal",
      reviewStatus: "acceptance_recovery_required",
      authorityViolation: {
        kind: "acceptance_recovery_required",
        message: "The acceptance commit exists on main but its owner decision receipt must be recovered.",
      },
      authorityMessage: "The acceptance commit exists on main but its owner decision receipt must be recovered.",
    },
    {
      id: "proposal:fixture:terminal-conflict-recovery",
      branch: "proposal/demo/terminal-conflict-recovery",
      title: "Terminal conflict recovery proposal",
      reviewStatus: "terminal_conflict_recovery_required",
      hasConflict: true,
      authorityMessage: "Terminal evidence conflicts and requires owner recovery.",
    },
  ]);

  for (const proposal of proposals) {
    await expect(page.locator('[data-context-room-review-entry="' + proposal.id + '"]')).toHaveCount(0);
  }
  await page.waitForTimeout(100);
  expect(reviewPosts).toBe(0);
  await expect.poll(() => page.evaluate(() => state.page)).not.toBe("proposal");
});

for (const failure of [
  {
    status: 409,
    code: "shared-proposal-terminal",
    message: "This proposal already has an acceptance commit on main. Recover its owner decision receipt before continuing.",
    details: { reviewStatus: "acceptance_recovery_required", acceptedCommit: "a".repeat(40) },
    retryable: false,
  },
  {
    status: 404,
    code: "shared_proposal_not_found",
    message: "This exact proposal revision is no longer available.",
    details: { reviewStatus: "not_found" },
    retryable: false,
  },
  {
    status: 503,
    code: "shared_review_temporarily_unavailable",
    message: "The exact review service is temporarily unavailable.",
    details: { reviewStatus: "ready" },
    retryable: true,
  },
]) {
  test(`@smoke a proposal opening ${failure.status} stays inline with explicit recovery actions`, async ({ page }) => {
    const { origin } = fixture();
    let reviewPosts = 0;
    await page.goto(origin + "/?hub=1&workspace=workspace-proposal-open-failure&view=hub");
    await waitForBoot(page);
    const [proposal] = await replaceHubProposals(page, [{
      id: "proposal:fixture:opening-failure-" + failure.status,
      branch: "proposal/demo/opening-failure-" + failure.status,
      title: "Proposal opening failure " + failure.status,
      reviewStatus: "ready",
    }]);
    await page.route("**/api/context-hub/review", async (route) => {
      reviewPosts += 1;
      await route.fulfill({
        status: failure.status,
        contentType: "application/json",
        body: JSON.stringify({ error: failure.message, code: failure.code, details: failure.details }),
      });
    });

    await page.locator('[data-context-room-review-entry="' + proposal.id + '"] [data-context-room-review]').click();
    const proposalPage = page.locator("#proposalReviewPage");
    const inlineError = page.locator("#proposalReviewNotice");
    await expect(proposalPage).toBeVisible();
    await expect(inlineError).toBeVisible();
    await expect(inlineError).toContainText(failure.message);
    await expect(inlineError.getByRole("button", { name: /Retry/i })).toHaveCount(failure.retryable ? 1 : 0);
    await expect(inlineError.getByRole("button", { name: /Refresh/i })).toBeVisible();
    await expect(inlineError.getByRole("button", { name: /Back/i })).toBeVisible();
    await expect(inlineError).toBeFocused();
    await expect(page).toHaveURL((url) => (
      url.searchParams.get("view") === "proposal"
      && url.searchParams.get("proposal") === proposal.branch
    ));
    await expect.poll(() => page.evaluate(() => state.page)).toBe("proposal");
    expect(reviewPosts).toBe(1);

    if (failure.retryable) {
      await inlineError.getByRole("button", { name: /Retry/i }).click();
      await expect.poll(() => reviewPosts).toBe(2);
      await expect(proposalPage).toBeVisible();
      await expect(inlineError).toContainText(failure.message);
      await expect.poll(() => page.evaluate(() => state.page)).toBe("proposal");
    }
  });
}

test("@smoke proposal preparation never claims the exact review is ready", async ({ page }) => {
  const { origin } = fixture();
  let releaseReview;
  let markReviewStarted;
  const reviewStarted = new Promise((resolve) => { markReviewStarted = resolve; });
  const holdReview = new Promise((resolve) => { releaseReview = resolve; });
  await page.goto(origin + "/?hub=1&workspace=workspace-proposal-preparing-copy&view=hub");
  await waitForBoot(page);
  const [proposal] = await replaceHubProposals(page, [{
    id: "proposal:fixture:preparing-copy",
    branch: "proposal/demo/preparing-copy",
    title: "Slow exact proposal",
    reviewStatus: "ready",
    files: ["README.md", "docs/operations.md"],
  }]);
  await page.route("**/api/context-hub/review", async (route) => {
    markReviewStarted();
    await holdReview;
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "Simulated delayed review preparation.", code: "shared_review_delayed" }),
    });
  });

  await page.locator('[data-context-room-review-entry="' + proposal.id + '"] [data-context-room-review]').click();
  await reviewStarted;
  const progress = page.locator("#proposalReviewProgress");
  await expect(page.locator("#proposalReviewPage")).toBeVisible();
  await expect(progress.locator("strong")).not.toHaveText("Ready");
  await expect(progress).toContainText(/checking|preparing|verifying/i);
  await expect(page.locator("#proposalReviewFiles .proposal-review-file-state").first()).toHaveText(/checking|preparing|verifying/i);
  await expect.poll(() => page.evaluate(() => state.page)).toBe("proposal");

  releaseReview();
  await expect(page.locator("#proposalReviewNotice")).toContainText("Simulated delayed review preparation.");
});

test("@smoke a proposal stays disabled until exact local preparation is ready", async ({ page }) => {
  const { origin } = fixture();
  let reviewPosts = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/context-hub/review") reviewPosts += 1;
  });
  await page.goto(origin + "/?hub=1&workspace=workspace-proposal-readiness&view=hub");
  await waitForBoot(page);
  const [proposal] = await replaceHubProposals(page, [{
    id: "proposal:fixture:readiness",
    branch: "proposal/demo/readiness",
    title: "Prepared before opening",
    reviewStatus: "ready",
    openReadiness: { status: "preparing" },
  }]);
  const button = page.locator('[data-context-room-review-entry="' + proposal.id + '"] [data-context-room-review]');
  await expect(button).toBeDisabled();
  await expect(page.locator('[data-context-room-review-entry="' + proposal.id + '"] .context-room-proposal-state')).toContainText("Preparing");
  await button.evaluate((element) => element.click());
  expect(reviewPosts).toBe(0);
  const hubRequestsBeforeReadiness = await page.evaluate(() => state.apiTrace.filter((entry) => entry.path === "/api/context-hub").length);
  await page.evaluate((proposalId) => {
    const proposal = state.contextHub.proposals.find((item) => item.id === proposalId);
    handleRuntimeEvent({
      cursor: (state.runtimeEventCursor || 0) + 1,
      type: "proposal-readiness",
      data: {
        proposalId,
        proposalHead: proposal.head,
        baseRevision: proposal.baseRevision,
        openReadiness: { status: "ready" },
      },
    });
  }, proposal.id);
  await expect(button).toBeEnabled();
  await page.waitForTimeout(150);
  const readinessResult = await page.evaluate((proposalId) => ({
    readiness: state.contextHub.proposals.find((item) => item.id === proposalId)?.openReadiness,
    hubRequests: state.apiTrace.filter((entry) => entry.path === "/api/context-hub").length,
  }), proposal.id);
  expect(readinessResult).toEqual({
    readiness: { status: "ready" },
    hubRequests: hubRequestsBeforeReadiness,
  });
});

test("@smoke durable file acceptance never marks Reviewed before the 200 response", async ({ page }) => {
  const { origin } = fixture();
  let releaseDecision;
  let markDecisionStarted;
  const decisionStarted = new Promise((resolve) => { markDecisionStarted = resolve; });
  const holdDecision = new Promise((resolve) => { releaseDecision = resolve; });
  await page.route(/\/api\/shared-context\/review-files(?:\?|$)/, async (route) => {
    markDecisionStarted();
    await holdDecision;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        docqa: { queue: [], pendingPaths: [], reviewedPaths: ["README.md"], summary: { needsReview: 0 } },
        sharedContext: {
          mode: "review",
          acceptedChangesRemain: true,
          review: {
            projectId: "demo",
            proposal: "proposal/demo/durable-file-decision",
            proposalHead: "2".repeat(40),
            proposalFiles: ["README.md"],
            proposalChanges: [{ path: "README.md", status: "M", reviewKind: "proposal-change" }],
          },
        },
      }),
    });
  });
  await page.goto(origin + "/?hub=1&workspace=workspace-durable-file-decision&view=hub");
  await waitForBoot(page);
  await page.evaluate(() => {
    cancelBackgroundRefresh();
    state.runtimeEventSource?.close();
    state.runtimeEventSource = null;
    state.runtimeEventsConnected = true;
    window.clearInterval(state.runtimeFallbackTimer);
    state.runtimeFallbackTimer = null;
  });
  await expect.poll(async () => page.evaluate(() => Boolean(state.refreshInFlight || state.reportsRefreshInFlight))).toBe(false);
  await page.evaluate(() => {
    state.files = [{ path: "README.md", label: "README.md" }];
    state.sharedContext = {
      mode: "review",
      acceptedChangesRemain: true,
      review: {
        projectId: "demo",
        proposal: "proposal/demo/durable-file-decision",
        proposalHead: "2".repeat(40),
        proposalFiles: ["README.md"],
        proposalChanges: [{ path: "README.md", status: "M", reviewKind: "proposal-change" }],
      },
    };
    state.docqa = {
      queue: [{ path: "README.md", label: "README.md", reviewReason: "unverified-current" }],
      pendingPaths: ["README.md"],
      reviewedPaths: [],
      summary: { needsReview: 1 },
    };
    showProposalReview();
    state.proposalSelectedFiles.add("README.md");
    renderProposalReviewPage();
  });
  const acceptSelected = page.locator('[data-proposal-review-batch="accept"]');
  await page.evaluate(() => requestSharedProposalFileBatch("accept"));
  await decisionStarted;
  try {
    await expect(acceptSelected).toBeDisabled();
    await expect(acceptSelected).toHaveText("Saving…");
    await expect(page.locator('[data-proposal-review-path="README.md"] .proposal-review-file-state')).toHaveText("Review");
    await expect(page.locator('[data-proposal-review-path="README.md"]')).toHaveAttribute("aria-pressed", "true");
  } finally {
    releaseDecision();
  }
  await expect(page.locator('[data-proposal-review-path="README.md"] .proposal-review-file-state')).toHaveText("Reviewed");
});

test("@layout proposal verification keeps the final action and header geometry stable", async ({ page }) => {
  const { origin } = fixture();
  await page.goto(origin + "/?hub=1&workspace=workspace-proposal-stable-opening&view=hub");
  await waitForBoot(page);
  await replaceHubProposals(page, [{
    id: "proposal:fixture:stable-opening",
    branch: "proposal/demo/stable-opening",
    title: "Stable proposal opening",
    reviewStatus: "ready",
    files: ["README.md", "docs/operations.md"],
  }]);

  await page.evaluate(() => {
    const item = contextHubReviewItems().find((candidate) => candidate.id === "proposal:fixture:stable-opening");
    if (!item) throw new Error("Missing stable proposal opening fixture");
    showProposalReview({ preparingItem: item });
    state.contextRoomOpeningProposalId = item.id;
    state.proposalOpenState = { phase: "opening", code: "", message: "", details: null };
    state.sharedContextBusy = true;
    renderSharedContextControls();
    renderProposalReviewPage();
    setStatus("verifying exact proposal revision...");
  });

  const accept = page.getByRole("button", { name: "Accept proposal" });
  const reject = page.getByRole("button", { name: "Reject proposal" });
  await expect(accept).toBeVisible();
  await expect(accept).toBeDisabled();
  await expect(accept).toHaveAttribute("title", "Available after Context Room verifies the exact proposal revision");
  await expect(reject).toBeVisible();
  await expect(reject).toBeDisabled();
  await expect(page.locator("#proposalReviewProgress")).toContainText("Verifying");

  const openingGeometry = await page.evaluate(() => {
    const rect = (id) => {
      const box = document.getElementById(id)?.getBoundingClientRect();
      return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null;
    };
    return {
      accept: rect("proposalDockAccept"),
      brand: rect("brandHome"),
      reject: rect("proposalDockReject"),
      title: rect("proposalReviewTitle"),
      progress: rect("proposalReviewProgress"),
    };
  });

  await page.evaluate(() => {
    const preview = state.contextRoomPreparingProposal;
    const files = preview.files;
    state.sharedContext = {
      mode: "review",
      acceptedChangesRemain: true,
      review: {
        projectId: preview.projectId,
        proposal: preview.branch,
        proposalHead: preview.head,
        title: preview.title,
        description: preview.description,
        defaultBranch: "main",
        proposalFiles: files,
        proposalChanges: files.map((path) => ({ path, status: "M", reviewKind: "proposal-change" })),
      },
    };
    state.docqa = {
      queue: files.map((path) => ({ path, label: path.split("/").pop(), reviewReason: "git-change" })),
      pendingPaths: files,
      reviewedPaths: [],
      summary: { needsReview: files.length },
    };
    state.contextRoomPreparingProposal = null;
    state.contextRoomPreparedReview = null;
    state.contextRoomOpeningProposalId = "";
    state.proposalOpenState = { phase: "ready", code: "", message: "", details: null };
    state.sharedContextBusy = false;
    renderSharedContextControls();
    renderProposalReviewPage();
    setStatus("proposal ready");
  });

  await expect(accept).toBeVisible();
  await expect(accept).toBeDisabled();
  await expect(accept).toHaveAttribute("title", "2 files still need a human decision before this proposal can be accepted");
  await expect(reject).toBeVisible();
  await expect(reject).toBeEnabled();
  const readyGeometry = await page.evaluate(() => {
    const rect = (id) => {
      const box = document.getElementById(id)?.getBoundingClientRect();
      return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null;
    };
    return {
      accept: rect("proposalDockAccept"),
      brand: rect("brandHome"),
      reject: rect("proposalDockReject"),
      title: rect("proposalReviewTitle"),
      progress: rect("proposalReviewProgress"),
    };
  });

  expect(readyGeometry.brand).toEqual(openingGeometry.brand);
  expect(readyGeometry.reject).toEqual(openingGeometry.reject);
  expect(readyGeometry.title).toEqual(openingGeometry.title);
  expect(readyGeometry.progress).toEqual(openingGeometry.progress);
});

test("@smoke successful proposal preparation stays in one document without a hard refresh", async ({ page }) => {
  const { origin } = fixture();
  const proposalFiles = ["README.md", "docs/operations.md"];
  const proposalHead = "1".repeat(40);
  const proposalTitle = "Seamless proposal opening";
  await page.goto(origin + "/?hub=1&workspace=workspace-proposal-seamless-opening&view=hub");
  await waitForBoot(page);
  const [proposal] = await replaceHubProposals(page, [{
    id: "proposal:fixture:seamless-opening",
    branch: "proposal/demo/seamless-opening",
    head: proposalHead,
    title: proposalTitle,
    reviewStatus: "ready",
    files: proposalFiles,
  }]);
  const review = {
    projectId: "demo",
    authorityId: "authority-seamless-opening",
    repository: "fixture://shared",
    repositoryId: "fixture-repository",
    proposal: proposal.branch,
    proposalHead,
    defaultBranch: "main",
    title: proposalTitle,
    description: "Exact proposal opening fixture.",
    proposalFiles,
    proposalChanges: proposalFiles.map((filePath) => ({ path: filePath, status: "M", reviewKind: "proposal-change" })),
  };
  const docqa = {
    generatedAt: new Date().toISOString(),
    queue: proposalFiles.map((filePath) => ({ path: filePath, label: filePath.split("/").pop(), reviewReason: "git-change" })),
    pendingPaths: proposalFiles,
    reviewedPaths: [],
    summary: { needsReview: proposalFiles.length },
  };
  await page.route("**/api/context-hub/review", async (route) => {
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        url: origin + "/reviews/authority-seamless-opening/",
        reviewRoot: "/tmp/context-room-seamless-review",
        projectId: "context-room-seamless-review",
        review,
        docqa,
        sharedContext: { enabled: true, mode: "review", review, acceptedChangesRemain: true },
        files: proposalFiles.map((filePath) => ({ path: filePath, label: filePath.split("/").pop() })),
        directories: ["docs/"],
      }),
    });
  });
  const documentIdentity = await page.evaluate(() => {
    window.__contextRoomDocumentIdentity = crypto.randomUUID();
    return window.__contextRoomDocumentIdentity;
  });
  let documentRequests = 0;
  page.on("request", (request) => {
    if (request.resourceType() === "document") documentRequests += 1;
  });

  await page.locator('[data-context-room-review-entry="' + proposal.id + '"] [data-context-room-review]').click();

  await expect(page.getByRole("heading", { name: proposalTitle })).toBeVisible();
  await expect(page.locator("#proposalReviewProgress")).toContainText("2 files remaining · 0 reviewed");
  await expect.poll(() => page.evaluate(() => window.__contextRoomDocumentIdentity || "")).toBe(documentIdentity);
  await expect.poll(() => page.evaluate(() => state.contextRoomPreparingProposal)).toBe(null);
  expect(documentRequests).toBe(0);
  await expect(page).toHaveURL((url) => url.pathname === "/reviews/authority-seamless-opening/" && url.searchParams.get("view") === "proposal");
});

test("@smoke Back cancels a delayed proposal opening and Forward starts one clean exact retry", async ({ page }) => {
  const { origin } = fixture();
  let releaseFirstReview;
  let markFirstReviewStarted;
  const firstReviewStarted = new Promise((resolve) => { markFirstReviewStarted = resolve; });
  const holdFirstReview = new Promise((resolve) => { releaseFirstReview = resolve; });
  let reviewPosts = 0;
  await page.goto(origin + "/?hub=1&workspace=workspace-proposal-history&view=hub");
  await waitForBoot(page);
  const [proposal] = await replaceHubProposals(page, [{
    id: "proposal:fixture:history",
    branch: "proposal/demo/history",
    repositoryId: "repository-history",
    head: "a".repeat(40),
    title: "Proposal history cancellation",
    reviewStatus: "ready",
  }]);
  // A global Hub can already show Shared proposals before any local report is
  // available. Back must still repaint its busy controls and restore focus.
  await page.evaluate(() => { state.docqa = null; });
  await page.route("**/api/context-hub/review", async (route) => {
    reviewPosts += 1;
    if (reviewPosts === 1) {
      markFirstReviewStarted();
      await holdFirstReview;
    }
    try {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "Simulated delayed proposal opening.", code: "shared_review_delayed" }),
      });
    } catch {}
  });

  await page.locator('[data-context-room-review-entry="' + proposal.id + '"] [data-context-room-review]').click();
  await firstReviewStarted;
  await expect(page).toHaveURL((url) => (
    url.searchParams.get("view") === "proposal"
    && url.searchParams.get("proposal") === proposal.branch
    && url.searchParams.get("repositoryId") === "repository-history"
    && url.searchParams.get("proposalHead") === "a".repeat(40)
  ));

  await page.goBack();
  await expect.poll(() => page.evaluate(() => ({
    page: state.page,
    busy: state.sharedContextBusy,
    opening: state.contextRoomOpeningProposalId,
    preparing: Boolean(state.contextRoomPreparingProposal),
  }))).toEqual({ page: "hub", busy: false, opening: "", preparing: false });
  await expect(page.locator('[data-context-room-review-entry="' + proposal.id + '"] [data-context-room-review]')).toBeFocused();
  await expect(page.locator("#contextRoomReviewSourceFilter")).toBeEnabled();
  releaseFirstReview();
  await page.waitForTimeout(100);
  await expect.poll(() => page.evaluate(() => state.page)).toBe("hub");

  await page.goForward();
  await expect.poll(() => reviewPosts).toBe(2);
  await expect(page.locator("#proposalReviewPage")).toBeVisible();
  await expect(page.locator("#proposalReviewNotice")).toContainText("Simulated delayed proposal opening.");
  await expect.poll(() => page.evaluate(() => ({
    busy: state.sharedContextBusy,
    opening: state.contextRoomOpeningProposalId,
    branch: state.contextRoomPreparingProposal?.branch || "",
  }))).toEqual({ busy: false, opening: "", branch: proposal.branch });
});

test("@smoke inline Back replaces proposal history, restores row focus, and never reopens on browser Back", async ({ page }) => {
  const { origin } = fixture();
  let reviewPosts = 0;
  trackRequests(page);
  await page.goto(origin + "/?hub=1&workspace=workspace-proposal-inline-back&view=hub");
  await waitForBoot(page);
  // Let the real catalogue finish loading before replacing it with synthetic rows.
  await waitForQuiet(page);
  const [proposal] = await replaceHubProposals(page, [{
    id: "proposal:fixture:inline-back",
    branch: "proposal/demo/inline-back",
    repositoryId: "repository-inline-back",
    head: "9".repeat(40),
    title: "Inline proposal return",
    reviewStatus: "ready",
  }]);
  await page.route("**/api/context-hub/review", async (route) => {
    reviewPosts += 1;
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "Simulated inline return failure.", code: "shared_review_temporarily_unavailable" }),
    });
  });

  const row = page.locator('[data-context-room-review-entry="' + proposal.id + '"] [data-context-room-review]');
  await row.click();
  await expect.poll(() => reviewPosts).toBe(1);
  await expect(page.locator("#proposalReviewNotice")).toContainText("Simulated inline return failure.");
  await page.locator("#proposalReviewNotice").getByRole("button", { name: "Back to Hub" }).click();

  await expect.poll(() => page.evaluate(() => state.page)).toBe("hub");
  await expect(page).toHaveURL((url) => url.searchParams.get("view") === "hub" && !url.searchParams.has("proposal"));
  await expect(row).toBeFocused();

  await page.goBack();
  await expect.poll(() => page.evaluate(() => state.page)).toBe("hub");
  await page.waitForTimeout(100);
  expect(reviewPosts).toBe(1);
  await expect(page.locator("#proposalReviewPage")).toBeHidden();
});

test("@smoke dirty Cancel blocks proposal POST, URL change, and focus loss", async ({ page }) => {
  const { origin } = fixture();
  let reviewPosts = 0;
  await page.goto(origin + "/?hub=1&workspace=workspace-proposal-dirty-cancel&view=hub");
  await waitForBoot(page);
  const [proposal] = await replaceHubProposals(page, [{
    id: "proposal:fixture:dirty-cancel",
    branch: "proposal/demo/dirty-cancel",
    repositoryId: "repository-dirty",
    head: "b".repeat(40),
    title: "Dirty cancel proposal",
    reviewStatus: "ready",
  }]);
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/context-hub/review") reviewPosts += 1;
  });
  const row = page.locator('[data-context-room-review-entry="' + proposal.id + '"] [data-context-room-review]');
  const beforeUrl = page.url();
  await page.evaluate(() => {
    state.dirty = true;
    window.confirm = () => false;
  });
  await row.click();
  await page.waitForTimeout(100);

  expect(reviewPosts).toBe(0);
  await expect(page).toHaveURL(beforeUrl);
  await expect(row).toBeFocused();
  await expect.poll(() => page.evaluate(() => ({
    page: state.page,
    busy: state.sharedContextBusy,
    opening: state.contextRoomOpeningProposalId,
    preparing: Boolean(state.contextRoomPreparingProposal),
    dirty: state.dirty,
  }))).toEqual({ page: "hub", busy: false, opening: "", preparing: false, dirty: true });
});

test("@smoke exact proposal URLs disambiguate repositories and legacy URLs canonicalize", async ({ page }) => {
  const { origin } = fixture();
  const branch = "proposal/demo/same-branch";
  const exactRequests = [];
  await page.goto(origin + "/?hub=1&workspace=workspace-proposal-identity&view=hub");
  await waitForBoot(page);
  const proposals = await replaceHubProposals(page, [
    { id: "proposal:fixture:repo-one", branch, repositoryId: "repository-one", head: "c".repeat(40), title: "Repository one", reviewStatus: "ready" },
    { id: "proposal:fixture:repo-two", branch, repositoryId: "repository-two", head: "d".repeat(40), title: "Repository two", reviewStatus: "ready" },
  ]);
  await page.route("**/api/context-hub/review", async (route) => {
    exactRequests.push(route.request().postDataJSON());
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "Identity fixture stops before redirect.", code: "shared_review_delayed" }),
    });
  });

  await page.locator('[data-context-room-review-entry="' + proposals[1].id + '"] [data-context-room-review]').click();
  await expect.poll(() => exactRequests.length).toBe(1);
  expect(exactRequests[0]).toMatchObject({ proposal: branch, repositoryId: "repository-two", expectedHead: "d".repeat(40) });
  await expect(page).toHaveURL((url) => (
    url.searchParams.get("repositoryId") === "repository-two"
    && url.searchParams.get("proposalHead") === "d".repeat(40)
  ));

  await page.evaluate(() => {
    goHub();
    const only = contextHubReviewItems().find((item) => item.id === "proposal:fixture:repo-two");
    state.contextHub = { ...state.contextHub, items: [only], proposals: [only] };
    const legacy = new URL(window.location.href);
    legacy.searchParams.set("view", "proposal");
    legacy.searchParams.set("proposal", only.branch);
    legacy.searchParams.delete("repositoryId");
    legacy.searchParams.delete("proposalHead");
    window.history.pushState(null, "", legacy);
  });
  await page.evaluate(() => applyWorkspaceUrlState({ reason: "legacy-proposal-test", force: true }));
  await expect.poll(() => exactRequests.length).toBe(2);
  await expect(page).toHaveURL((url) => (
    url.searchParams.get("proposal") === branch
    && url.searchParams.get("repositoryId") === "repository-two"
    && url.searchParams.get("proposalHead") === "d".repeat(40)
  ));
});

test("@smoke a stale exact proposal bookmark renders requested and current heads without opening a review", async ({ page }) => {
  const { origin } = fixture();
  let reviewPosts = 0;
  const requestedHead = "6".repeat(40);
  const currentHead = "7".repeat(40);
  await page.goto(origin + "/?hub=1&workspace=workspace-stale-proposal-bookmark&view=hub");
  await waitForBoot(page);
  const [proposal] = await replaceHubProposals(page, [{
    id: "proposal:fixture:stale-bookmark",
    branch: "proposal/demo/stale-bookmark",
    repositoryId: "repository-stale-bookmark",
    head: currentHead,
    title: "Stale proposal bookmark",
    reviewStatus: "updated",
  }]);
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/context-hub/review") reviewPosts += 1;
  });

  await page.evaluate(async ({ branch, repositoryId, requested }) => {
    const target = new URL(window.location.href);
    target.searchParams.set("view", "proposal");
    target.searchParams.set("proposal", branch);
    target.searchParams.set("repositoryId", repositoryId);
    target.searchParams.set("proposalHead", requested);
    window.history.pushState(window.history.state, "", target);
    await applyWorkspaceUrlState({ reason: "stale-proposal-bookmark-test", force: true });
  }, { branch: proposal.branch, repositoryId: "repository-stale-bookmark", requested: requestedHead });

  await expect(page.locator("#proposalReviewPage")).toBeVisible();
  await expect(page.locator("#home")).toBeHidden();
  await expect(page.locator("#proposalReviewNotice")).toContainText("Requested @" + requestedHead.slice(0, 12));
  await expect(page.locator("#proposalReviewNotice")).toContainText("Current @" + currentHead.slice(0, 12));
  await expect(page.locator("#proposalReviewNotice").getByRole("button", { name: "Refresh status" })).toBeVisible();
  await expect(page.locator("#proposalReviewNotice").getByRole("button", { name: "Back to Hub" })).toBeVisible();
  await expect(page.locator("#proposalReviewNotice").getByRole("button", { name: "Retry" })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => ({
    page: state.page,
    phase: state.proposalOpenState.phase,
    requested: state.proposalOpenState.details?.requestedProposalHead || "",
    current: state.proposalOpenState.details?.currentProposalHead || "",
  }))).toEqual({ page: "proposal", phase: "stale", requested: requestedHead, current: currentHead });
  await expect(page).toHaveURL((url) => url.searchParams.get("proposalHead") === requestedHead);
  expect(reviewPosts).toBe(0);
});

test("@smoke Select visible excludes non-openable proposals", async ({ page }) => {
  const { origin } = fixture();
  await page.goto(origin + "/?hub=1&workspace=workspace-select-visible-openable&view=hub");
  await waitForBoot(page);
  const ids = {
    ready: "proposal:fixture:select-ready",
    secondReady: "proposal:fixture:select-ready-two",
    recovery: "proposal:fixture:select-recovery",
  };
  await replaceHubProposals(page, [
    { id: ids.ready, branch: "proposal/demo/select-ready", head: "e".repeat(40), title: "Ready proposal", reviewStatus: "ready" },
    { id: ids.secondReady, branch: "proposal/demo/select-ready-two", head: "1".repeat(40), title: "Second ready proposal", reviewStatus: "ready" },
    { id: ids.recovery, branch: "proposal/demo/select-recovery", head: "f".repeat(40), title: "Recovery proposal", reviewStatus: "acceptance_recovery_required", authorityViolation: { kind: "acceptance_recovery_required" } },
  ]);
  await page.evaluate((readyId) => {
    state.contextRoomSelectedReviews = new Map([[readyId, contextHubReviewItems().find((item) => item.id === readyId)]]);
    renderContextRoomGlobalReviewQueue();
  }, ids.ready);

  await page.getByRole("button", { name: "Select visible", exact: true }).click();
  await expect.poll(() => page.evaluate(() => [...state.contextRoomSelectedReviews.keys()].sort())).toEqual([ids.ready, ids.secondReady].sort());
  await expect(page.locator('[data-context-room-review-entry="' + ids.recovery + '"]')).toHaveCount(0);

  // A refresh that brings a newer version keeps the checked version and blocks the decision on it.
  await replaceHubProposals(page, [
    { id: ids.ready, branch: "proposal/demo/select-ready", head: "2".repeat(40), title: "Ready proposal", reviewStatus: "ready" },
    { id: ids.secondReady, branch: "proposal/demo/select-ready-two", head: "1".repeat(40), title: "Second ready proposal", reviewStatus: "ready" },
  ]);
  await page.evaluate(() => renderContextRoomGlobalReviewQueue());
  const readyEntry = page.locator('[data-context-room-review-entry="' + ids.ready + '"]');
  await expect(readyEntry.locator("[data-selection-stale]")).toHaveText("Changed since selected");
  await expect(page.locator('[data-context-room-review-entry="' + ids.secondReady + '"] [data-selection-stale]')).toHaveCount(0);
  await expect(page.locator("#contextRoomReviewSelection")).toContainText("1 changed since selected");
  expect(await page.evaluate((readyId) => contextRoomSelectedReviewItems().find((item) => item.id === readyId).head, ids.ready)).toBe("e".repeat(40));
  await expect(page.locator("[data-context-room-reject-selected]")).toHaveText("Reject 1");
});

test("@smoke verified terminal rejection refreshes and returns to the Hub", async ({ page }) => {
  const { origin, projects } = fixture();
  const hubUrl = `${origin}/?hub=1&workspace=workspace-rejection&project=${projects.atlas.id}&view=hub`;
  const reviewUrl = new URL(origin + "/");
  reviewUrl.searchParams.set("hub", "1");
  reviewUrl.searchParams.set("workspace", "workspace-rejection");
  reviewUrl.searchParams.set("project", projects.atlas.id);
  reviewUrl.searchParams.set("view", "proposal");
  reviewUrl.searchParams.set("proposal", "proposal/demo/terminal-action");
  reviewUrl.searchParams.set("returnTo", hubUrl);
  const rejectionBranch = "rejected/demo/terminal-action-0123456789ab";
  const flashToken = "r".repeat(32);
  const challengeId = "reject-terminal-action-challenge";
  const requestOrder = [];
  await page.route("**/api/shared-context/reject-challenge", async (route) => {
    requestOrder.push("challenge");
    expect(route.request().postDataJSON()).toEqual({ expectedProposalHead: "0123456789abcdef0123456789abcdef01234567" });
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        challengeId,
        authorityId: "authority-terminal-action",
        proposal: "proposal/demo/terminal-action",
        proposalHead: "0123456789abcdef0123456789abcdef01234567",
        action: "reject",
        expiresAt: "2099-01-01T00:00:00.000Z",
      }),
    });
  });
  await page.route("**/api/shared-context/reject", async (route) => {
    requestOrder.push("reject");
    expect(route.request().postDataJSON()).toEqual({
      expectedProposalHead: "0123456789abcdef0123456789abcdef01234567",
      challengeId,
    });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        rejected: true,
        proposal: "proposal/demo/terminal-action",
        proposalHead: "0123456789abcdef0123456789abcdef01234567",
        rejectionBranch,
        rejectionPrefix: "rejected/",
        hubRefresh: { status: "complete" },
        flashToken,
      }),
    });
  });
  await page.route("**/api/context-hub/flash", async (route) => {
    expect(route.request().postDataJSON()).toEqual({ token: flashToken });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ outcome: "reject", rejectionBranch, rejectionPrefix: "rejected/", hubRefresh: { status: "complete" } }),
    });
  });

  await page.goto(reviewUrl.toString());
  await waitForBoot(page);
  await showTerminalProposal(page, { projectId: projects.atlas.id });
  await page.getByRole("button", { name: "Reject proposal", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Reject this proposal?" });
  await expect(dialog).toBeVisible();
  expect(requestOrder).toEqual(["challenge"]);
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Reject proposal", exact: true }).click();

  await expect(page).toHaveURL(hubUrl);
  await waitForBoot(page);
  const toast = page.locator('[data-context-room-toast][role="status"]');
  await expect(toast).toContainText("Proposal rejected");
  await expect(toast).toContainText(rejectionBranch);
  expect(requestOrder).toEqual(["challenge", "reject"]);
});

test("@smoke failed terminal rejection closes confirmation and retry obtains a fresh challenge", async ({ page }) => {
  const { origin } = fixture();
  const reviewUrl = origin + "/?hub=1&view=proposal&proposal=proposal%2Fdemo%2Fterminal-action";
  let challengeCalls = 0;
  let rejectCalls = 0;
  const usedChallenges = [];
  await page.route("**/api/shared-context/reject-challenge", async (route) => {
    challengeCalls += 1;
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        challengeId: `rejection-retry-challenge-${challengeCalls}`,
        authorityId: "authority-terminal-action",
        proposal: "proposal/demo/terminal-action",
        proposalHead: "0123456789abcdef0123456789abcdef01234567",
        action: "reject",
        expiresAt: "2099-01-01T00:00:00.000Z",
      }),
    });
  });
  await page.route("**/api/shared-context/reject", async (route) => {
    rejectCalls += 1;
    usedChallenges.push(route.request().postDataJSON().challengeId);
    await route.fulfill({
      status: 504,
      contentType: "application/json",
      body: JSON.stringify({ error: "Temporary rejection delivery failure.", code: "remote_request_rejected", retryable: true }),
    });
  });

  await page.goto(reviewUrl);
  await waitForBoot(page);
  await showTerminalProposal(page);
  await page.getByRole("button", { name: "Reject proposal", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Reject this proposal?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Reject proposal", exact: true }).click();

  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL((url) => url.searchParams.get("view") === "proposal");
  const errorToast = page.locator('[data-context-room-toast][role="alert"]');
  await expect(errorToast).toContainText("Temporary rejection delivery failure.");
  expect(usedChallenges).toEqual(["rejection-retry-challenge-1"]);

  await errorToast.getByRole("button", { name: "Retry", exact: true }).click();
  await expect.poll(() => challengeCalls).toBe(2);
  await expect(page.getByRole("dialog", { name: "Reject this proposal?" })).toBeVisible();
  expect(rejectCalls).toBe(1);
});

test("@smoke a reviewed proposal row explains selection and can return to review", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "chromium-mobile", "The touch path shares the selection helper and is covered by the source contract test.");
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const { origin } = fixture();
  await page.goto(origin + "/?hub=1");
  await waitForBoot(page);
  await page.waitForTimeout(500);

  const selectionResult = await page.evaluate(() => {
    state.files = [{ path: "README.md", label: "README.md" }];
    state.sharedContext = {
      mode: "review",
      acceptedChangesRemain: true,
      review: {
        proposal: "proposal/demo/reviewed-selection",
        proposalHead: "0123456789abcdef",
        defaultBranch: "main",
        title: "Reviewed selection explanation",
        description: "Review every changed file as one proposal.",
        proposalFiles: ["README.md"],
        proposalChanges: [{
          path: "README.md",
          status: "M",
          fromPath: null,
          score: null,
          reviewKind: "proposal-change",
        }],
      },
    };
    state.docqa = {
      generatedAt: new Date().toISOString(),
      queue: [],
      pendingPaths: [],
      reviewedPaths: ["README.md"],
      summary: { needsReview: 0 },
    };
    state.proposalReviewKey = "";
    state.proposalSelectionNotice = "";
    showProposalReview();
    const target = document.querySelector('[data-proposal-review-path="README.md"]');
    target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 }));
    const notice = document.querySelector("#proposalReviewNotice");
    return {
      noticeVisible: !notice.hidden,
      noticeKind: notice.dataset.kind,
      noticeText: notice.textContent,
      rowText: target.textContent,
      selectedCount: document.querySelectorAll('[data-proposal-review-selected="true"]').length,
    };
  });
  expect(selectionResult).toEqual({
    noticeVisible: true,
    noticeKind: "info",
    noticeText: "This file is already Reviewed, so it cannot be selected again. Selection only applies to files still marked Review. Open the file normally to inspect it.",
    rowText: expect.stringContaining("Reviewed"),
    selectedCount: 0,
  });

  const unreview = page.getByRole("button", { name: "Unreview README.md and return it to Review" });
  await expect(unreview).toBeVisible();
  await unreview.click();
  expect(pageErrors).toEqual([]);
  const dialog = page.getByRole("dialog", { name: "Unreview this document?" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Accepted shared main and the proposal branch remain unchanged.");
  const confirm = dialog.getByRole("button", { name: "Unreview", exact: true });
  await expect(confirm).toBeEnabled();
  await expect(dialog.getByRole("checkbox")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
});

test("@smoke the last individual file decision never auto-accepts the proposal", async ({ page }, testInfo) => {
  const { origin } = fixture();
  const terminalRequests = [];
  const fileReviewRequests = [];
  const backgroundReportRequests = [];
  let fileDecisionSaved = false;
  let reviewedReportRequests = 0;
  let releaseFirstReviewedReport;
  const firstReviewedReportReady = new Promise((resolve) => { releaseFirstReviewedReport = resolve; });

  await page.route("**/api/reports*", async (route) => {
    const reviewed = fileDecisionSaved;
    if (reviewed) {
      backgroundReportRequests.push(route.request().url());
      reviewedReportRequests += 1;
      if (reviewedReportRequests === 1) await firstReviewedReportReady;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        docqa: {
          generatedAt: new Date().toISOString(),
          queue: reviewed ? [] : [{
            path: "README.md",
            label: "README.md",
            currentHash: "readme-content-hash",
            resourceState: "present",
            resourceVersion: null,
            dependencyVersions: {},
          }],
          pendingPaths: reviewed ? [] : ["README.md"],
          reviewedPaths: reviewed ? ["README.md"] : [],
          summary: { needsReview: reviewed ? 0 : 1 },
        },
        doctor: { issues: [] },
        startupContext: [],
        startupSkills: [],
        startupHooks: [],
      }),
    });
  });

  await page.route("**/api/shared-context/accept-challenge", async (route) => {
    terminalRequests.push({ kind: "challenge", body: route.request().postDataJSON() });
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        challengeId: "unexpected-automatic-challenge",
        action: "accept",
        authorityId: "authority-demo",
        proposalHead: "0123456789abcdef0123456789abcdef01234567",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    });
  });
  await page.route("**/api/shared-context/accept", async (route) => {
    terminalRequests.push({ kind: "accept", body: route.request().postDataJSON() });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        accepted: true,
        deliveryVerified: true,
        commit: "89abcdef0123456789abcdef0123456789abcdef",
        verifiedRemoteHead: "89abcdef0123456789abcdef0123456789abcdef",
        defaultBranch: "main",
        hubRefresh: { status: "complete" },
      }),
    });
  });
  await page.route("**/api/shared-context/review-files", async (route) => {
    fileReviewRequests.push(route.request().postDataJSON());
    fileDecisionSaved = true;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        docqa: {
          generatedAt: new Date().toISOString(),
          queue: [],
          pendingPaths: [],
          reviewedPaths: ["README.md"],
          summary: { needsReview: 0 },
        },
        sharedContext: {
          mode: "review",
          acceptedChangesRemain: true,
          review: {
            projectId: "demo-project",
            proposal: "proposal/demo/last-individual-review",
            proposalHead: "0123456789abcdef0123456789abcdef01234567",
            defaultBranch: "main",
            title: "Last individual review",
            description: "The terminal merge must remain an explicit separate decision.",
            proposalFiles: ["README.md"],
            proposalChanges: [{ path: "README.md", status: "M", reviewKind: "proposal-change" }],
          },
        },
      }),
    });
  });

  await page.goto(origin + "/?hub=1");
  await waitForBoot(page);
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    state.files = [{ path: "README.md", label: "README.md" }];
    state.sharedContext = {
      mode: "review",
      acceptedChangesRemain: true,
      review: {
        projectId: "demo-project",
        proposal: "proposal/demo/last-individual-review",
        proposalHead: "0123456789abcdef0123456789abcdef01234567",
        defaultBranch: "main",
        title: "Last individual review",
        description: "The terminal merge must remain an explicit separate decision.",
        proposalFiles: ["README.md"],
        proposalChanges: [{ path: "README.md", status: "M", reviewKind: "proposal-change" }],
      },
    };
    state.docqa = {
      generatedAt: new Date().toISOString(),
      queue: [{
        path: "README.md",
        label: "README.md",
        currentHash: "readme-content-hash",
        resourceState: "present",
        resourceVersion: null,
        dependencyVersions: {},
      }],
      pendingPaths: ["README.md"],
      reviewedPaths: [],
      summary: { needsReview: 1 },
    };
    state.proposalReviewKey = "";
    state.proposalSelectedFiles.clear();
    state.proposalActionBusy = false;
    state.proposalActionError = "";
    state.lastReportRefreshAt = Date.now();
    state.lastFullRefreshAt = Date.now();
    showProposalReview();
  });

  const acceptProposal = page.getByRole("button", { name: "Accept proposal", exact: true });
  await expect(acceptProposal).toBeVisible();
  await expect(acceptProposal).toBeDisabled();
  await expect(acceptProposal).toHaveAttribute(
    "title",
    "1 file still needs a human decision before this proposal can be accepted",
  );
  const acceptProposalRect = await acceptProposal.evaluate((button) => {
    const rect = button.getBoundingClientRect();
    return { left: Math.round(rect.left), width: Math.round(rect.width) };
  });

  const fileRow = page.getByRole("button", { name: /Open README\.md/ });
  if (testInfo.project.name === "chromium-mobile") {
    const pointer = await fileRow.evaluate((row) => {
      const rect = row.getBoundingClientRect();
      const init = {
        bubbles: true,
        cancelable: true,
        pointerType: "touch",
        pointerId: 17,
        button: 0,
        buttons: 1,
        isPrimary: true,
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2,
      };
      row.dispatchEvent(new PointerEvent("pointerdown", init));
      return init;
    });
    await page.waitForTimeout(650);
    await page.locator('[data-proposal-review-path="README.md"]').evaluate((row, init) => {
      row.dispatchEvent(new PointerEvent("pointerup", { ...init, buttons: 0 }));
    }, pointer);
  } else {
    await fileRow.click({ button: "right" });
  }
  const selectedFileRow = page.locator('[data-proposal-review-path="README.md"]');
  await expect(selectedFileRow).toHaveAttribute("aria-pressed", "true");
  await expect(selectedFileRow).toHaveAccessibleName("Remove README.md from selection");
  await expect(page.locator("#proposalReviewSelection").getByRole("status")).toContainText("1 selected");
  await expect(page.getByRole("button", { name: "Accept selected", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Accept selected", exact: true }).click();

  await expect.poll(() => fileReviewRequests.length).toBe(1);
  expect(fileReviewRequests[0]).toEqual({
    expectedProposalHead: "0123456789abcdef0123456789abcdef01234567",
    decision: "accept",
    files: ["README.md"],
  });
  await expect(acceptProposal).toBeVisible();
  await expect(acceptProposal).toBeEnabled();
  expect(await acceptProposal.evaluate((button) => {
    const rect = button.getBoundingClientRect();
    return { left: Math.round(rect.left), width: Math.round(rect.width) };
  })).toEqual(acceptProposalRect);

  await page.evaluate(() => {
    state.lastReportRefreshAt = 0;
    scheduleBackgroundRefresh({ forceReports: true });
  });
  await expect.poll(() => backgroundReportRequests.length).toBe(1);
  await page.evaluate(() => scheduleBackgroundRefresh({ forceReports: true }));
  releaseFirstReviewedReport();
  await expect.poll(() => backgroundReportRequests.length).toBe(2);
  await expect.poll(() => page.evaluate(() => ({
    inFlight: state.reportsRefreshInFlight,
    pending: Boolean(state.backgroundRefreshPendingOptions),
    timer: Boolean(state.backgroundRefreshTimer),
  }))).toEqual({ inFlight: false, pending: false, timer: false });

  await expect(page.locator("#proposalReviewPage")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Last individual review" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Open README\.md/ })).toContainText("Reviewed");
  await expect(acceptProposal).toBeVisible();
  await expect(acceptProposal).toBeEnabled();
  expect(await page.evaluate(() => ({
    page: state.page,
    mode: state.sharedContext?.mode,
    proposal: state.sharedContext?.review?.proposal,
    pendingPaths: state.docqa?.pendingPaths || [],
    reviewedPaths: state.docqa?.reviewedPaths || [],
    accepted: Boolean(state.sharedContext?.accepted?.accepted),
    rejected: Boolean(state.sharedContext?.rejected?.rejected),
  }))).toEqual({
    page: "proposal",
    mode: "review",
    proposal: "proposal/demo/last-individual-review",
    pendingPaths: [],
    reviewedPaths: ["README.md"],
    accepted: false,
    rejected: false,
  });
  expect(terminalRequests).toEqual([]);
});

test("@smoke terminal proposal acceptance obtains a one-shot challenge before confirmation", async ({ page }) => {
  const { origin } = fixture();
  await page.goto(origin + "/?hub=1");
  await waitForBoot(page);

  let releaseChallenge;
  const challengeReady = new Promise((resolve) => { releaseChallenge = resolve; });
  const requests = [];
  await page.route("**/api/shared-context/accept-challenge", async (route) => {
    requests.push({ kind: "challenge", body: route.request().postDataJSON() });
    await challengeReady;
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        challengeId: "challenge-terminal-1",
        action: "accept",
        authorityId: "authority-demo",
        proposalHead: "0123456789abcdef0123456789abcdef01234567",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    });
  });
  await page.route("**/api/shared-context/accept", async (route) => {
    requests.push({ kind: "accept", body: route.request().postDataJSON() });
    await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Accept must not run before confirmation." }) });
  });

  await showTerminalProposal(page);
  const acceptButton = page.getByRole("button", { name: "Accept proposal", exact: true });
  await expect(acceptButton).toBeVisible();
  await acceptButton.click();

  await expect.poll(() => requests.map((request) => request.kind)).toEqual(["challenge"]);
  await expect(page.getByRole("dialog", { name: /Put this proposal on main\?/ })).toHaveCount(0);
  releaseChallenge();
  const dialog = page.getByRole("dialog", { name: /Put this proposal on main\?/ });
  await expect(dialog).toBeVisible();
  expect(requests).toEqual([{
    kind: "challenge",
    body: { expectedProposalHead: "0123456789abcdef0123456789abcdef01234567" },
  }]);
  await dialog.getByRole("button", { name: "Cancel" }).click();
});

test("@smoke verified terminal acceptance stays pending, reports the commit, then returns to the right Hub", async ({ page }, testInfo) => {
  const { origin, projects } = fixture();
  const projectId = projects.beacon.id;
  const mobileProject = testInfo.project.name.includes("mobile");
  const hubUrl = `${origin}/?hub=1&workspace=workspace-demo&project=${encodeURIComponent(projectId)}&view=hub&explorer=expanded`;
  const reviewUrl = new URL(origin + "/");
  reviewUrl.searchParams.set("hub", "1");
  reviewUrl.searchParams.set("workspace", "workspace-demo");
  reviewUrl.searchParams.set("project", projectId);
  reviewUrl.searchParams.set("view", "proposal");
  reviewUrl.searchParams.set("proposal", "proposal/demo/terminal-action");
  reviewUrl.searchParams.set("returnTo", hubUrl);
  reviewUrl.searchParams.set("explorer", mobileProject ? "collapsed" : "expanded");
  await page.goto(reviewUrl.toString());
  await waitForBoot(page);
  if (!mobileProject) await expect(page.locator(".app > aside")).toBeVisible();

  const acceptedCommit = "89abcdef".repeat(8);
  const flashToken = "a".repeat(32);
  const requests = [];
  let releaseAccept;
  const acceptReady = new Promise((resolve) => { releaseAccept = resolve; });
  await page.route("**/api/shared-context/accept-challenge", async (route) => {
    requests.push({ kind: "challenge", body: route.request().postDataJSON() });
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        challengeId: "challenge-success-1",
        action: "accept",
        authorityId: "authority-demo",
        proposalHead: "0123456789abcdef0123456789abcdef01234567",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    });
  });
  await page.route("**/api/shared-context/accept", async (route) => {
    requests.push({ kind: "accept", body: route.request().postDataJSON() });
    await acceptReady;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        accepted: true,
        deliveryVerified: true,
        proposal: "proposal/demo/terminal-action",
        proposalHead: "0123456789abcdef0123456789abcdef01234567",
        commit: acceptedCommit,
        verifiedRemoteHead: acceptedCommit,
        defaultBranch: "main",
        hubRefresh: { status: "complete" },
        flashToken,
      }),
    });
  });
  await page.route("**/api/context-hub/flash", async (route) => {
    expect(route.request().postDataJSON()).toEqual({ token: flashToken });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ outcome: "merge", commit: acceptedCommit, hubRefresh: { status: "complete" } }),
    });
  });

  await showTerminalProposal(page, { projectId });
  const putOnMain = page.getByRole("button", { name: "Accept proposal", exact: true });
  if (!mobileProject) {
    await expect.poll(async () => page.evaluate(() => {
      const accept = document.querySelector("#proposalDockAccept")?.getBoundingClientRect();
      const explorer = document.querySelector(".app > aside")?.getBoundingClientRect();
      return Boolean(accept && explorer && accept.left >= explorer.right);
    })).toBe(true);
  }
  await putOnMain.click();
  const dialog = await confirmTerminalAcceptance(page);

  await expect.poll(() => requests.map((request) => request.kind)).toEqual(["challenge", "accept"]);
  expect(requests[1].body).toEqual({
    expectedProposalHead: "0123456789abcdef0123456789abcdef01234567",
    challengeId: "challenge-success-1",
  });
  await expect(dialog.getByRole("button", { name: "Putting on main…", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Putting on main…", exact: true })).toHaveAttribute("aria-busy", "true");
  await expect(page).toHaveURL((url) => (
    url.origin === origin
    && url.pathname === "/"
    && url.searchParams.get("workspace") === "workspace-demo"
    && url.searchParams.get("project") === projectId
    && url.searchParams.get("view") === "proposal"
    && url.searchParams.get("proposal") === "proposal/demo/terminal-action"
    && url.searchParams.get("returnTo") === hubUrl
  ));

  releaseAccept();
  await expect(page).toHaveURL(hubUrl);
  await waitForBoot(page);
  const toast = page.locator('[data-context-room-toast][role="status"]');
  await expect(toast).toBeVisible();
  await expect(toast).toContainText("Proposal merged into main");
  await expect(toast).toContainText(acceptedCommit);
});

test("@smoke verified terminal acceptance with a pending Hub refresh keeps success and returns to the right Hub", async ({ page }) => {
  const { origin, projects } = fixture();
  const projectId = projects.beacon.id;
  const hubUrl = `${origin}/?hub=1&workspace=workspace-pending-refresh&project=${encodeURIComponent(projectId)}&view=hub&explorer=expanded`;
  const reviewUrl = new URL(origin + "/");
  reviewUrl.searchParams.set("hub", "1");
  reviewUrl.searchParams.set("workspace", "workspace-pending-refresh");
  reviewUrl.searchParams.set("project", projectId);
  reviewUrl.searchParams.set("view", "proposal");
  reviewUrl.searchParams.set("proposal", "proposal/demo/terminal-action");
  reviewUrl.searchParams.set("returnTo", hubUrl);
  reviewUrl.searchParams.set("explorer", "collapsed");
  await page.goto(reviewUrl.toString());
  await waitForBoot(page);

  const acceptedCommit = "76543210".repeat(5);
  const flashToken = "p".repeat(32);
  await page.route("**/api/shared-context/accept-challenge", async (route) => {
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        challengeId: "challenge-pending-hub-refresh-1",
        action: "accept",
        authorityId: "authority-demo",
        proposalHead: "0123456789abcdef0123456789abcdef01234567",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    });
  });
  await page.route("**/api/shared-context/accept", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        accepted: true,
        deliveryVerified: true,
        proposal: "proposal/demo/terminal-action",
        proposalHead: "0123456789abcdef0123456789abcdef01234567",
        commit: acceptedCommit,
        verifiedRemoteHead: acceptedCommit,
        defaultBranch: "main",
        hubRefresh: { status: "pending" },
        flashToken,
      }),
    });
  });
  await page.route("**/api/context-hub/flash", async (route) => {
    expect(route.request().postDataJSON()).toEqual({ token: flashToken });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        outcome: "merge",
        commit: acceptedCommit,
        hubRefresh: { status: "pending" },
      }),
    });
  });

  await showTerminalProposal(page, { projectId });
  await page.evaluate(() => setExplorerEdgePeek(true));
  await expect(page.locator(".app")).not.toHaveClass(/explorer-edge-peek/);
  await page.getByRole("button", { name: "Accept proposal", exact: true }).click();
  await confirmTerminalAcceptance(page);

  await expect(page).toHaveURL(hubUrl);
  await waitForBoot(page);
  const toast = page.locator('[data-context-room-toast][role="status"]');
  await expect(toast).toBeVisible();
  await expect(toast).toContainText("Proposal merged into main · Hub refresh pending");
  await expect(toast).toContainText(acceptedCommit);
  await expect(page.locator('[data-context-room-toast][role="alert"]')).toBeHidden();
  const target = new URL(page.url());
  expect(target.searchParams.get("view")).toBe("hub");
  expect(target.searchParams.has("proposal")).toBe(false);
});

test("@smoke terminal acceptance without a valid returnTo falls back to the root Hub and preserves review scope", async ({ page }) => {
  const { origin, projects } = fixture();
  const projectId = projects.beacon.id;
  trackRequests(page);
  await page.goto(origin + "/?hub=1");
  await waitForBoot(page);
  await expect.poll(async () => page.evaluate(() => Boolean(state.bootMilestones.initialDataReady))).toBe(true);
  // Finish restoring the actual Hub before replacing its URL with the synthetic review.
  await waitForQuiet(page);

  const reviewUrl = new URL(origin + "/reviews/authority-demo/");
  reviewUrl.searchParams.set("hub", "1");
  reviewUrl.searchParams.set("workspace", "workspace-demo");
  reviewUrl.searchParams.set("project", projectId);
  reviewUrl.searchParams.set("view", "proposal");
  reviewUrl.searchParams.set("proposal", "proposal/demo/terminal-action");
  reviewUrl.searchParams.set("returnTo", "https://untrusted.invalid/?hub=1&workspace=wrong&project=wrong");
  await page.evaluate((url) => window.history.replaceState(window.history.state, "", url), reviewUrl.toString());

  await page.route("**/api/shared-context/accept-challenge", async (route) => {
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        challengeId: "challenge-root-fallback-1",
        action: "accept",
        authorityId: "authority-demo",
        proposalHead: "0123456789abcdef0123456789abcdef01234567",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    });
  });
  await page.route("**/api/shared-context/accept", async (route) => {
    const commit = "89abcdef0123456789abcdef0123456789abcdef";
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        accepted: true,
        deliveryVerified: true,
        proposal: "proposal/demo/terminal-action",
        proposalHead: "0123456789abcdef0123456789abcdef01234567",
        commit,
        verifiedRemoteHead: commit,
        defaultBranch: "main",
        hubRefresh: { status: "complete" },
        flashToken: "b".repeat(32),
      }),
    });
  });
  await page.route("**/api/context-hub/flash", async (route) => {
    const commit = "89abcdef0123456789abcdef0123456789abcdef";
    expect(route.request().postDataJSON()).toEqual({ token: "b".repeat(32) });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ outcome: "merge", commit, hubRefresh: { status: "complete" } }),
    });
  });

  await showTerminalProposal(page, { projectId });
  const explorerClose = page.getByRole("button", { name: "Close explorer" });
  if (await explorerClose.isVisible()) await explorerClose.click();
  await page.getByRole("button", { name: "Accept proposal", exact: true }).click();
  await confirmTerminalAcceptance(page);
  await page.waitForURL((url) => url.searchParams.get("view") === "hub");

  const target = new URL(page.url());
  expect(target.origin).toBe(origin);
  expect(target.pathname).toBe("/");
  expect(target.searchParams.get("hub")).toBe("1");
  expect(target.searchParams.get("workspace")).toBe("workspace-demo");
  expect(target.searchParams.get("project")).toBe(projectId);
  expect(target.searchParams.get("view")).toBe("hub");
  expect(target.searchParams.has("proposal")).toBe(false);
  expect(target.searchParams.has("returnTo")).toBe(false);
  await waitForBoot(page);
});

test("@smoke verified acceptance carries its one-shot success toast across Hub ports", async ({ page }) => {
  const { origin, projects } = fixture();
  const projectId = projects.beacon.id;
  const hubProxy = await startLoopbackProxy(origin);
  try {
    const hubUrl = `${hubProxy.origin}/?hub=1&workspace=workspace-cross-port&project=${encodeURIComponent(projectId)}&view=hub&explorer=collapsed`;
    await page.goto(hubUrl);
    await waitForBoot(page);
    await page.evaluate(() => window.sessionStorage.removeItem("context-room:toast:v1"));

    const reviewUrl = new URL(origin + "/");
    reviewUrl.searchParams.set("hub", "1");
    reviewUrl.searchParams.set("workspace", "workspace-cross-port");
    reviewUrl.searchParams.set("project", projectId);
    reviewUrl.searchParams.set("view", "proposal");
    reviewUrl.searchParams.set("proposal", "proposal/demo/cross-port-toast");
    reviewUrl.searchParams.set("returnTo", hubUrl);
    reviewUrl.searchParams.set("explorer", "collapsed");
    await page.goto(reviewUrl.toString());
    await waitForBoot(page);
    const explorerClose = page.getByRole("button", { name: "Close explorer" });
    if (await explorerClose.isVisible()) await explorerClose.click();

    const acceptedCommit = "fedcba9876543210fedcba9876543210fedcba98";
    const flashToken = "c".repeat(32);
    let flashConsumeCalls = 0;
    await page.route("**/api/shared-context/accept-challenge", async (route) => {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          challengeId: "challenge-cross-port-1",
          action: "accept",
          authorityId: "authority-demo",
          proposalHead: "0123456789abcdef0123456789abcdef01234567",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        }),
      });
    });
    await page.route("**/api/shared-context/accept", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          accepted: true,
          deliveryVerified: true,
          proposal: "proposal/demo/cross-port-toast",
          proposalHead: "0123456789abcdef0123456789abcdef01234567",
          commit: acceptedCommit,
          verifiedRemoteHead: acceptedCommit,
          defaultBranch: "main",
          hubRefresh: { status: "complete" },
          flashToken,
        }),
      });
    });
    await page.route("**/api/context-hub/flash", async (route) => {
      flashConsumeCalls += 1;
      expect(route.request().postDataJSON()).toEqual({ token: flashToken });
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          outcome: "merge",
          commit: acceptedCommit,
          hubRefresh: { status: "complete" },
        }),
      });
    });

    await showTerminalProposal(page, { projectId, proposal: "proposal/demo/cross-port-toast" });
    await page.getByRole("button", { name: "Accept proposal", exact: true }).click();
    await confirmTerminalAcceptance(page);
    await page.waitForURL((url) => url.origin === hubProxy.origin && url.searchParams.get("view") === "hub");
    await waitForBoot(page);

    expect(await page.evaluate(() => window.sessionStorage.getItem("context-room:toast:v1"))).toBeNull();
    const toast = page.locator('[data-context-room-toast][role="status"]');
    await expect(toast).toBeVisible();
    await expect(toast).toContainText("Proposal merged into main");
    await expect(toast).toContainText(acceptedCommit);
    expect(flashConsumeCalls).toBe(1);
    const deliveredUrl = new URL(page.url());
    expect([...deliveredUrl.searchParams.keys()].some((key) => /^cr(?:Flash|Outcome|Commit|HubRefresh)$/i.test(key))).toBe(false);

    await page.reload();
    await waitForBoot(page);
    await expect(page.locator('[data-context-room-toast][role="status"]')).toBeHidden();
  } finally {
    await hubProxy.close();
  }
});

test("@smoke verified rejection carries its one-shot success toast across Hub ports", async ({ page }) => {
  const { origin, projects } = fixture();
  const projectId = projects.beacon.id;
  const hubProxy = await startLoopbackProxy(origin);
  try {
    const hubUrl = `${hubProxy.origin}/?hub=1&workspace=workspace-cross-port-rejection&project=${encodeURIComponent(projectId)}&view=hub&explorer=collapsed`;
    await page.goto(hubUrl);
    await waitForBoot(page);
    await page.evaluate(() => window.sessionStorage.removeItem("context-room:toast:v1"));

    const proposal = "proposal/demo/cross-port-rejection";
    const reviewUrl = new URL(origin + "/");
    reviewUrl.searchParams.set("hub", "1");
    reviewUrl.searchParams.set("workspace", "workspace-cross-port-rejection");
    reviewUrl.searchParams.set("project", projectId);
    reviewUrl.searchParams.set("view", "proposal");
    reviewUrl.searchParams.set("proposal", proposal);
    reviewUrl.searchParams.set("returnTo", hubUrl);
    reviewUrl.searchParams.set("explorer", "collapsed");
    await page.goto(reviewUrl.toString());
    await waitForBoot(page);
    const explorerClose = page.getByRole("button", { name: "Close explorer" });
    if (await explorerClose.isVisible()) await explorerClose.click();

    const rejectionBranch = "rejected/demo/cross-port-rejection-0123456789ab";
    const flashToken = "j".repeat(32);
    const challengeId = "cross-port-rejection-challenge";
    let flashConsumeCalls = 0;
    await page.route("**/api/shared-context/reject-challenge", async (route) => {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          challengeId,
          authorityId: "authority-terminal-action",
          proposal,
          proposalHead: "0123456789abcdef0123456789abcdef01234567",
          action: "reject",
          expiresAt: "2099-01-01T00:00:00.000Z",
        }),
      });
    });
    await page.route("**/api/shared-context/reject", async (route) => {
      expect(route.request().postDataJSON()).toEqual({
        expectedProposalHead: "0123456789abcdef0123456789abcdef01234567",
        challengeId,
      });
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          rejected: true,
          proposal,
          proposalHead: "0123456789abcdef0123456789abcdef01234567",
          rejectionBranch,
          rejectionPrefix: "rejected/",
          hubRefresh: { status: "pending" },
          flashToken,
        }),
      });
    });
    await page.route("**/api/context-hub/flash", async (route) => {
      flashConsumeCalls += 1;
      expect(route.request().postDataJSON()).toEqual({ token: flashToken });
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          outcome: "reject",
          rejectionBranch,
          rejectionPrefix: "rejected/",
          hubRefresh: { status: "pending" },
        }),
      });
    });

    await showTerminalProposal(page, { projectId, proposal });
    await page.getByRole("button", { name: "Reject proposal", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Reject this proposal?" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("checkbox").check();
    await dialog.getByRole("button", { name: "Reject proposal", exact: true }).click();
    await page.waitForURL((url) => url.origin === hubProxy.origin && url.searchParams.get("view") === "hub");
    await waitForBoot(page);

    expect(await page.evaluate(() => window.sessionStorage.getItem("context-room:toast:v1"))).toBeNull();
    const toast = page.locator('[data-context-room-toast][role="status"]');
    await expect(toast).toBeVisible();
    await expect(toast).toContainText("Proposal rejected · Hub refresh pending");
    await expect(toast).toContainText(rejectionBranch);
    expect(flashConsumeCalls).toBe(1);
    const deliveredUrl = new URL(page.url());
    expect([...deliveredUrl.searchParams.keys()].some((key) => /^cr(?:Flash|Outcome|Commit|HubRefresh)$/i.test(key))).toBe(false);

    await page.reload();
    await waitForBoot(page);
    await expect(page.locator('[data-context-room-toast][role="status"]')).toBeHidden();
  } finally {
    await hubProxy.close();
  }
});

test("@smoke a forged URL flash can never manufacture a verified merge success", async ({ page }) => {
  const { origin } = fixture();
  const forgedCommit = "badc0ffee0ddf00dbadc0ffee0ddf00dbadc0ffe";
  const forgedUrl = new URL(origin + "/");
  forgedUrl.searchParams.set("hub", "1");
  forgedUrl.searchParams.set("view", "hub");
  forgedUrl.searchParams.set("crFlash", JSON.stringify({
    title: "Proposal merged into main",
    message: "Commit " + forgedCommit,
    kind: "status",
  }));
  forgedUrl.searchParams.set("crOutcome", "merged");
  forgedUrl.searchParams.set("crCommit", forgedCommit);
  forgedUrl.searchParams.set("crHubRefresh", "complete");

  await page.goto(forgedUrl.toString());
  await waitForBoot(page);

  await expect(page.locator('[data-context-room-toast][role="status"]')).toBeHidden();
  await expect(page.locator("body")).not.toContainText("Proposal merged into main");
  await expect(page.locator("body")).not.toContainText(forgedCommit);
  const cleanedUrl = new URL(page.url());
  expect(["crFlash", "crOutcome", "crCommit", "crHubRefresh"].some((key) => cleanedUrl.searchParams.has(key))).toBe(false);
});

test("@smoke two different valid delivery SHAs stay on the proposal and offer retry", async ({ page }) => {
  const { origin } = fixture();
  const reviewUrl = origin + "/?hub=1&view=proposal&proposal=proposal%2Fdemo%2Fterminal-action";
  const soundCalls = [];
  let acceptCalls = 0;
  await page.exposeFunction("recordIncompleteProofSound", (cue) => soundCalls.push(cue));
  await page.goto(reviewUrl);
  await waitForBoot(page);

  await page.route("**/api/shared-context/accept-challenge", async (route) => {
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        challengeId: "challenge-incomplete-proof-1",
        action: "accept",
        authorityId: "authority-demo",
        proposalHead: "0123456789abcdef0123456789abcdef01234567",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    });
  });
  await page.route("**/api/shared-context/accept", async (route) => {
    acceptCalls += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        accepted: true,
        deliveryVerified: true,
        proposal: "proposal/demo/terminal-action",
        proposalHead: "0123456789abcdef0123456789abcdef01234567",
        commit: "89abcdef0123456789abcdef0123456789abcdef",
        verifiedRemoteHead: "fedcba9876543210fedcba9876543210fedcba98",
        defaultBranch: "main",
        hubRefresh: { status: "complete" },
        flashToken: "v".repeat(32),
      }),
    });
  });
  await page.evaluate(() => {
    const originalPlayContextRoomSound = window.playContextRoomSound;
    window.playContextRoomSound = (cue, ...args) => {
      if (cue === "proposal-accepted") void window.recordIncompleteProofSound(cue);
      return originalPlayContextRoomSound(cue, ...args);
    };
  });

  await showTerminalProposal(page);
  await page.getByRole("button", { name: "Accept proposal", exact: true }).click();
  const dialog = await confirmTerminalAcceptance(page);

  await expect.poll(() => acceptCalls).toBe(1);
  await expect(dialog).toBeHidden();
  await expect.soft(page).toHaveURL(reviewUrl, { timeout: 1_500 });
  expect.soft(soundCalls).toEqual([]);
  await expect.soft(page.locator('[data-context-room-toast][role="status"]')).toBeHidden({ timeout: 1_500 });
  const errorToast = page.locator('[data-context-room-toast][role="alert"]');
  await expect.soft(errorToast).toBeVisible({ timeout: 1_500 });
  await expect.soft(errorToast).toContainText("Context Room could not verify this proposal on the remote main branch.", { timeout: 1_500 });
  await expect.soft(errorToast.getByRole("button", { name: "Retry", exact: true })).toBeVisible({ timeout: 1_500 });
});

test("@smoke a cross-origin accepted HTTP 200 without a flash token stays on the proposal and offers retry", async ({ page }) => {
  const { origin, projects } = fixture();
  const projectId = projects.beacon.id;
  const hubProxy = await startLoopbackProxy(origin);
  const soundCalls = [];
  let acceptCalls = 0;
  try {
    const hubUrl = `${hubProxy.origin}/?hub=1&workspace=workspace-cross-origin-proof&project=${encodeURIComponent(projectId)}&view=hub`;
    const reviewUrl = new URL(origin + "/");
    reviewUrl.searchParams.set("hub", "1");
    reviewUrl.searchParams.set("workspace", "workspace-cross-origin-proof");
    reviewUrl.searchParams.set("project", projectId);
    reviewUrl.searchParams.set("view", "proposal");
    reviewUrl.searchParams.set("proposal", "proposal/demo/terminal-action");
    reviewUrl.searchParams.set("returnTo", hubUrl);
    await page.exposeFunction("recordMissingFlashSound", (cue) => soundCalls.push(cue));
    await page.goto(reviewUrl.toString());
    await waitForBoot(page);
    const explorerClose = page.getByRole("button", { name: "Close explorer" });
    if (await explorerClose.isVisible()) await explorerClose.click();

    await page.route("**/api/shared-context/accept-challenge", async (route) => {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          challengeId: "challenge-missing-cross-origin-flash-1",
          action: "accept",
          authorityId: "authority-demo",
          proposal: "proposal/demo/terminal-action",
          proposalHead: "0123456789abcdef0123456789abcdef01234567",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        }),
      });
    });
    await page.route("**/api/shared-context/accept", async (route) => {
      acceptCalls += 1;
      const commit = "89abcdef0123456789abcdef0123456789abcdef";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          accepted: true,
          deliveryVerified: true,
          proposal: "proposal/demo/terminal-action",
          proposalHead: "0123456789abcdef0123456789abcdef01234567",
          commit,
          verifiedRemoteHead: commit,
          defaultBranch: "main",
          hubRefresh: { status: "complete" },
        }),
      });
    });
    await page.evaluate(() => {
      window.playContextRoomSound = (cue) => {
        if (cue === "proposal-accepted") void window.recordMissingFlashSound(cue);
      };
    });

    await showTerminalProposal(page, { projectId });
    await page.getByRole("button", { name: "Accept proposal", exact: true }).click();
    const dialog = await confirmTerminalAcceptance(page);

    await expect.poll(() => acceptCalls).toBe(1);
    await expect(dialog).toBeHidden();
    await expect.soft(page).toHaveURL((url) => (
      url.origin === origin
      && url.pathname === "/"
      && url.searchParams.get("workspace") === "workspace-cross-origin-proof"
      && url.searchParams.get("project") === projectId
      && url.searchParams.get("view") === "proposal"
      && url.searchParams.get("proposal") === "proposal/demo/terminal-action"
      && url.searchParams.get("returnTo") === hubUrl
    ), { timeout: 1_500 });
    expect.soft(soundCalls).toEqual([]);
    await expect.soft(page.locator('[data-context-room-toast][role="status"]')).toBeHidden({ timeout: 1_500 });
    const errorToast = page.locator('[data-context-room-toast][role="alert"]');
    await expect.soft(errorToast).toBeVisible({ timeout: 1_500 });
    await expect.soft(errorToast).toContainText("Context Room could not verify this proposal on the remote main branch.", { timeout: 1_500 });
    await expect.soft(errorToast.getByRole("button", { name: "Retry", exact: true })).toBeVisible({ timeout: 1_500 });
  } finally {
    await hubProxy.close();
  }
});

for (const mismatch of [
  {
    label: "proposal",
    proposal: "proposal/demo/a-different-terminal-action",
    proposalHead: "0123456789abcdef0123456789abcdef01234567",
  },
  {
    label: "proposal head",
    proposal: "proposal/demo/terminal-action",
    proposalHead: "fedcba9876543210fedcba9876543210fedcba98",
  },
]) {
  test(`@smoke an accepted HTTP 200 bound to a different ${mismatch.label} stays on the proposal and offers retry`, async ({ page }) => {
    const { origin } = fixture();
    const reviewUrl = origin + "/?hub=1&view=proposal&proposal=proposal%2Fdemo%2Fterminal-action";
    const soundCalls = [];
    let acceptCalls = 0;
    await page.exposeFunction("recordMismatchedAcceptanceSound", (cue) => soundCalls.push(cue));
    await page.goto(reviewUrl);
    await waitForBoot(page);

    await page.route("**/api/shared-context/accept-challenge", async (route) => {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          challengeId: `challenge-mismatched-${mismatch.label.replace(/\s+/g, "-")}-1`,
          action: "accept",
          authorityId: "authority-demo",
          proposal: "proposal/demo/terminal-action",
          proposalHead: "0123456789abcdef0123456789abcdef01234567",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        }),
      });
    });
    await page.route("**/api/shared-context/accept", async (route) => {
      acceptCalls += 1;
      const commit = "89abcdef0123456789abcdef0123456789abcdef";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          accepted: true,
          deliveryVerified: true,
          proposal: mismatch.proposal,
          proposalHead: mismatch.proposalHead,
          commit,
          verifiedRemoteHead: commit,
          defaultBranch: "main",
          hubRefresh: { status: "complete" },
        }),
      });
    });
    await page.evaluate(() => {
      window.playContextRoomSound = (cue) => {
        if (cue === "proposal-accepted") void window.recordMismatchedAcceptanceSound(cue);
      };
    });

    await showTerminalProposal(page);
    await page.getByRole("button", { name: "Accept proposal", exact: true }).click();
    const dialog = await confirmTerminalAcceptance(page);

    await expect.poll(() => acceptCalls).toBe(1);
    await expect(dialog).toBeHidden();
    await expect.soft(page).toHaveURL(reviewUrl, { timeout: 1_500 });
    expect.soft(soundCalls).toEqual([]);
    await expect.soft(page.locator('[data-context-room-toast][role="status"]')).toBeHidden({ timeout: 1_500 });
    const errorToast = page.locator('[data-context-room-toast][role="alert"]');
    await expect.soft(errorToast).toBeVisible({ timeout: 1_500 });
    await expect.soft(errorToast).toContainText("Context Room could not verify this proposal on the remote main branch.", { timeout: 1_500 });
    await expect.soft(errorToast.getByRole("button", { name: "Retry", exact: true })).toBeVisible({ timeout: 1_500 });
  });
}

test("@smoke failed terminal acceptance stays put, stays silent, and retries with a fresh challenge", async ({ page }) => {
  const { origin } = fixture();
  const reviewUrl = origin + "/?hub=1&view=proposal&proposal=proposal%2Fdemo%2Fterminal-action";
  await page.goto(reviewUrl);
  await waitForBoot(page);

  const challengeIds = ["challenge-failure-1", "challenge-failure-2"];
  let challengeCalls = 0;
  let acceptCalls = 0;
  await page.route("**/api/shared-context/accept-challenge", async (route) => {
    const challengeId = challengeIds[challengeCalls++];
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        challengeId,
        action: "accept",
        authorityId: "authority-demo",
        proposalHead: "0123456789abcdef0123456789abcdef01234567",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    });
  });
  await page.route("**/api/shared-context/accept", async (route) => {
    acceptCalls += 1;
    expect(route.request().postDataJSON().challengeId).toBe(challengeIds[acceptCalls - 1]);
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({ error: "GitHub refused the proposal push.", code: "shared_context_acceptance_stale" }),
    });
  });
  await page.evaluate(() => {
    window.__proposalAcceptedSoundCalls = [];
    const originalPlayContextRoomSound = window.playContextRoomSound;
    window.playContextRoomSound = (cue, ...args) => {
      if (cue === "proposal-accepted") window.__proposalAcceptedSoundCalls.push(cue);
      return originalPlayContextRoomSound(cue, ...args);
    };
  });

  await showTerminalProposal(page);
  await page.getByRole("button", { name: "Accept proposal", exact: true }).click();
  await expect(page.getByRole("dialog", { name: /Put this proposal on main\?/ })).toBeVisible();
  const dialog = await confirmTerminalAcceptance(page);
  await expect(dialog.getByRole("button", { name: "Putting on main…", exact: true })).toBeDisabled();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL((url) => url.origin === origin && url.searchParams.get("view") === "proposal");
  expect(await page.evaluate(() => window.__proposalAcceptedSoundCalls)).toEqual([]);

  const toast = page.locator('[data-context-room-toast][role="alert"]');
  await expect(toast).toBeVisible();
  await expect(toast).toContainText("GitHub refused the proposal push.");
  await toast.getByRole("button", { name: "Retry", exact: true }).click();
  await expect.poll(() => challengeCalls).toBe(2);
  expect(acceptCalls).toBe(1);
  const retryDialog = page.getByRole("dialog", { name: /Put this proposal on main\?/ });
  await expect(retryDialog).toBeVisible();
  await expect(retryDialog.getByRole("checkbox")).not.toBeChecked();
  await expect(retryDialog.getByRole("button", { name: "Put on main", exact: true })).toBeDisabled();
  await retryDialog.getByRole("checkbox").check();
  await retryDialog.getByRole("button", { name: "Put on main", exact: true }).click();
  await expect.poll(() => acceptCalls).toBe(2);
  expect(challengeCalls).toBe(2);
  await expect(retryDialog).toBeHidden();
  await expect(toast).toBeVisible();
  await expect(toast).toContainText("GitHub refused the proposal push.");
  await expect(page).toHaveURL((url) => url.origin === origin && url.searchParams.get("view") === "proposal");
  expect(await page.evaluate(() => window.__proposalAcceptedSoundCalls)).toEqual([]);
});

test("@smoke a terminal acceptance network failure stays on the proposal with a persistent alert and retry", async ({ page }) => {
  const { origin } = fixture();
  const proposal = "proposal/demo/terminal-action";
  const reviewUrl = origin + "/?hub=1&view=proposal&proposal=" + encodeURIComponent(proposal);
  const staysOnProposal = (url) => (
    url.origin === origin
    && url.pathname === "/"
    && url.searchParams.get("hub") === "1"
    && url.searchParams.get("view") === "proposal"
    && url.searchParams.get("proposal") === proposal
  );
  const challengeIds = ["challenge-network-failure-1", "challenge-network-failure-2"];
  let challengeCalls = 0;
  let acceptCalls = 0;
  await page.goto(reviewUrl);
  await waitForBoot(page);

  await page.route("**/api/shared-context/accept-challenge", async (route) => {
    const challengeId = challengeIds[challengeCalls++];
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        challengeId,
        action: "accept",
        authorityId: "authority-demo",
        proposalHead: "0123456789abcdef0123456789abcdef01234567",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    });
  });
  await page.route("**/api/shared-context/accept", async (route) => {
    acceptCalls += 1;
    expect(route.request().postDataJSON().challengeId).toBe(challengeIds[acceptCalls - 1]);
    await route.abort("failed");
  });

  await showTerminalProposal(page);
  await page.getByRole("button", { name: "Accept proposal", exact: true }).click();
  const dialog = await confirmTerminalAcceptance(page);

  await expect.poll(() => acceptCalls).toBe(1);
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(staysOnProposal);
  await expect(page.locator('[data-context-room-toast][role="status"]')).toBeHidden();
  const errorToast = page.locator('[data-context-room-toast][role="alert"]');
  await expect(errorToast).toBeVisible();
  await expect(errorToast).toContainText(/Failed to fetch|NetworkError|Load failed/i);
  const retry = errorToast.getByRole("button", { name: "Retry", exact: true });
  await expect(retry).toBeVisible();

  await page.waitForTimeout(1_500);
  await expect(errorToast).toBeVisible();
  await expect(page).toHaveURL(staysOnProposal);
  expect(await page.evaluate(() => ({
    mode: state.sharedContext?.mode || "",
    proposalHead: state.sharedContext?.review?.proposalHead || "",
    remaining: proposalReviewFileEntries().filter((entry) => !entry.reviewed).length,
    busy: state.proposalActionBusy,
  }))).toEqual({
    mode: "review",
    proposalHead: "0123456789abcdef0123456789abcdef01234567",
    remaining: 0,
    busy: false,
  });
  await retry.click();
  await expect.poll(() => challengeCalls).toBe(2);
  await expect(page.getByRole("dialog", { name: /Put this proposal on main\?/ })).toBeVisible();
  expect(acceptCalls).toBe(1);
  await expect(page).toHaveURL(staysOnProposal);
});

test("@smoke terminal action is in the viewport and keyboard-operable on mobile at 200% zoom", async ({ page }) => {
  const { origin } = fixture();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin + "/?hub=1&view=proposal");
  await waitForBoot(page);
  await page.route("**/api/shared-context/accept-challenge", async (route) => {
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        challengeId: "challenge-mobile-1",
        action: "accept",
        authorityId: "authority-demo",
        proposalHead: "0123456789abcdef0123456789abcdef01234567",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    });
  });

  await showTerminalProposal(page);
  await page.evaluate(() => { document.documentElement.style.zoom = "2"; });
  const acceptButton = page.getByRole("button", { name: "Accept proposal", exact: true });
  await expect(acceptButton).toBeVisible();
  await expect(acceptButton).toBeInViewport();
  expect(await page.evaluate(() => {
    const accept = document.querySelector("#proposalDockAccept");
    const home = document.querySelector("#brandHome");
    return Boolean(
      accept
      && home
      && (accept.compareDocumentPosition(home) & Node.DOCUMENT_POSITION_FOLLOWING)
      && accept.getBoundingClientRect().left <= home.getBoundingClientRect().left
    );
  })).toBe(true);
  await acceptButton.focus();
  await expect(acceptButton).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator("#brandHome")).toBeFocused();
  await acceptButton.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: /Put this proposal on main\?/ })).toBeVisible();
});

test("@smoke a blocked Shared proposal card opens the notice that says why", async ({ page }) => {
  const { origin } = fixture();
  await page.goto(origin + "/?hub=1&workspace=workspace-blocked-card-click&view=hub");
  await waitForBoot(page);
  const [proposal] = await replaceHubProposals(page, [{
    id: "proposal:fixture:conflict-card",
    branch: "proposal/demo/conflict-card",
    title: "Conflicting proposal card",
    reviewStatus: "ready",
    hasConflict: true,
  }]);
  const card = page.locator('[data-context-room-review="' + proposal.id + '"]');
  await expect(card).toBeEnabled();
  await card.click();
  await expect.poll(() => page.evaluate(() => ({ page: state.page, code: state.proposalOpenState?.code || "" })))
    .toEqual({ page: "proposal", code: "shared-proposal-conflict" });
});

test("@smoke the project menu inspects that project when Explorer has no selection", async ({ page }) => {
  const { origin, projects } = fixture();
  await page.goto(origin + "/?hub=1&workspace=workspace-menu-inspection&view=hub");
  await waitForBoot(page);
  await page.evaluate((projectId) => {
    const project = state.contextHub.projects.find((item) => item.id === projectId || item.worktrees?.some((worktree) => worktree.id === projectId));
    if (!project) throw new Error("Missing project fixture");
    state.activeProjectLocationId = "";
    state.globalExplorerProjectKey = "";
    const event = new MouseEvent("contextmenu", { clientX: 200, clientY: 200 });
    Object.defineProperty(event, "target", { value: document.body });
    openGlobalExplorerContextMenu(event, { scope: "project", kind: "project", path: "", projectKey: project.projectKey });
  }, projects.atlas.id);
  await page.locator("#explorerContextMenu").getByRole("menuitem", { name: "View startup environment" }).click();
  await expect(page.locator("#contextHealthPanel")).toBeVisible();
  await expect(page.locator("#contextHealth [data-global-inspection-provider]")).toHaveCount(1);
});
