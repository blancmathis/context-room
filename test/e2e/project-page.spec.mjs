import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";

function fixture() {
  const fixturePath = process.env.CONTEXT_ROOM_E2E_FIXTURE;
  if (!fixturePath) throw new Error("Missing Context Room fixture");
  return JSON.parse(fs.readFileSync(fixturePath, "utf8"));
}

async function waitForBoot(page) {
  await expect(page.locator("body")).not.toHaveClass(/app-booting|app-recovery/);
  await expect.poll(async () => JSON.parse(await page.locator("body").getAttribute("data-workspace-diagnostics") || "{}").phase || "").toBe("ready");
  await expect.poll(() => page.evaluate(() => Boolean(state.contextHub))).toBe(true);
}

async function openAtlas(page, data) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${data.origin}/?hub=1&project=${encodeURIComponent(data.projects.atlas.id)}&view=hub&explorer=expanded`);
  await waitForBoot(page);
  await expect(page.locator("#projectPageHead h2")).toHaveText("Atlas");
  return page.evaluate(() => state.globalExplorerProjectKey);
}

async function resetTiles(page, data, projectKey) {
  if (!projectKey) return;
  // Through the page's own api(), so the request carries the same headers as the app.
  await page.evaluate((project) => api("/api/context-hub/project-page", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ project, page: { tiles: null } }),
  }), projectKey);
}

test("@layout an old Files view link opens the project page it named, and nothing leads to the Files view any more", async ({ page }) => {
  const data = fixture();
  await page.setViewportSize({ width: 1440, height: 900 });
  // No old link may end on a 4xx answer, even one to a project gone from the Hub.
  const failed = [];
  page.on("response", (response) => { if (response.status() >= 400) failed.push(response.status() + " " + response.url()); });
  await page.goto(`${data.origin}/?hub=1&view=hub`);
  await waitForBoot(page);
  // The real key from the catalogue, not one built from the worktree id.
  const beaconKey = await page.evaluate((id) => state.contextHub.projects.find((project) => (project.worktrees || []).some((worktree) => worktree.id === id))?.projectKey, data.projects.beacon.id);
  expect(beaconKey).toMatch(/^local:/);
  await page.goto(`${data.origin}/?hub=1&view=explorer&explorerProject=${encodeURIComponent(beaconKey)}&explorerDir=docs`);
  await waitForBoot(page);
  await expect(page.locator("#projectPageHead h2")).toHaveText("Beacon");
  await expect.poll(() => new URL(page.url()).searchParams.get("view")).toBe("hub");
  expect(new URL(page.url()).searchParams.has("explorerProject")).toBe(false);
  expect(new URL(page.url()).searchParams.has("explorerDir")).toBe(false);
  await expect(page.locator("[data-home-explorer], #explorerViewPanel")).toHaveCount(0);
  // Without a project, or with one the Hub no longer knows, the old link lands on the home page.
  for (const query of ["", "&explorerProject=local%3Anope"]) {
    await page.goto(`${data.origin}/?hub=1&view=explorer${query}`);
    await waitForBoot(page);
    await expect(page.locator("#reviewQueuePanel")).toBeVisible();
    await expect(page.locator("#projectPageHead")).toBeHidden();
    await expect.poll(() => new URL(page.url()).searchParams.get("view")).toBe("hub");
    expect(new URL(page.url()).searchParams.has("project")).toBe(false);
    await expect(page.locator("[data-home-explorer], #explorerViewPanel")).toHaveCount(0);
  }
  expect(failed).toEqual([]);
});

test("@layout the project page shows its docs first, then its own review, then shortcuts that lead into the tree", async ({ page }) => {
  const data = fixture();
  let projectKey = "";
  try {
    projectKey = await openAtlas(page, data);
    await resetTiles(page, data, projectKey);
    await page.reload();
    await waitForBoot(page);
    // « To review » holds this project only; « What agents load » stays closed until asked for.
    await expect.poll(() => page.evaluate(() => state.sharedProposalProject)).toBe(projectKey);
    await expect(page.locator("#contextHealthPanel")).toBeHidden();
    // Files stays in the same place; the name of the project is the title of the list.
    const filesTab = page.locator('[data-global-explorer-mode="project"]');
    await expect(filesTab).toHaveText("Files");
    await expect(filesTab).toHaveAttribute("title", "Browse files and folders");
    await expect(page.locator("#globalExplorerScope strong")).toHaveText("Atlas");
    await expect(page.locator('[data-global-explorer-mode="projects"]')).toHaveAttribute("aria-label", "Back to projects");

    // Default shortcuts: one per top-level folder, with its number of docs. « Agent files » is no default tile: the header has « What agents load ».
    const tiles = page.locator("#projectTiles [data-project-tile]");
    await expect(page.locator('#projectTiles [data-tile-type="agents"]')).toHaveCount(0);
    await expect(tiles.first()).toHaveAttribute("data-tile-type", "folder");
    const docsTile = page.getByRole("button", { name: "Folder docs", exact: true });
    await expect(docsTile).toBeVisible();
    await expect(docsTile.locator("small")).toHaveText(/^\d+ docs?$/);
    await expect(page.locator("#reviewQueuePanel")).toBeVisible();
    await expect(page.locator("#projectDocs")).toBeVisible();
    // The docs come first (Mathis, 2026-11-11), then « To review », then the shortcuts.
    const order = await page.evaluate(() => ["#projectPageHead", "#projectDocs", "#reviewQueuePanel", "#projectTiles"].map((selector) => Math.round(document.querySelector(selector).getBoundingClientRect().top)));
    expect(order, JSON.stringify(order)).toEqual([...order].sort((a, b) => a - b));

    // A folder shortcut opens that folder in the tree.
    await docsTile.click();
    const docsFolder = page.locator('[data-global-project-folder="docs"]').first();
    await expect(docsFolder).toHaveAttribute("aria-expanded", "true");
    await expect(docsFolder).toBeFocused();

    // « What agents load » in the header opens the panel; Close hides it again.
    await page.locator("#projectPageHead [data-pp-options]").click();
    await page.locator("#projectPageHead [data-pp-agents]").click();
    await expect(page.locator("#contextHealthPanel")).toBeVisible();
    await expect(page.locator("#contextHealthPanel h2").first()).toHaveText("What agents load");
    await page.locator("#contextHealthPanel [data-pp-close]").click();
    await expect(page.locator("#contextHealthPanel")).toBeHidden();
  } finally {
    await resetTiles(page, data, projectKey).catch(() => {});
  }
});

test("@layout shortcuts are edited on the page, pinned from the tree, and kept after a reload", async ({ page }) => {
  const data = fixture();
  let projectKey = "";
  try {
    projectKey = await openAtlas(page, data);
    await resetTiles(page, data, projectKey);
    await page.reload();
    await waitForBoot(page);
    const tiles = page.locator("#projectTiles [data-project-tile]");
    await expect(page.getByRole("button", { name: "Folder docs", exact: true })).toBeVisible();

    // Edit, remove the docs folder, Done: the change is saved in the Hub.
    await page.locator("#projectTiles [data-tiles-edit]").click();
    const saved = page.waitForResponse((response) => response.url().includes("/api/context-hub/project-page") && response.request().method() === "POST");
    await page.locator('#projectTiles [data-tile-remove][data-tile-key="folder:docs"]').click();
    expect((await saved).status()).toBe(200);
    await page.locator("#projectTiles [data-tiles-edit]").click();
    await expect(page.getByRole("button", { name: "Folder docs", exact: true })).toHaveCount(0);

    // Pin a file from the tree menu.
    await page.locator('[data-global-explorer-mode="project"]').click();
    const docsFolder = page.locator('[data-global-project-folder="docs"]').first();
    if (await docsFolder.getAttribute("aria-expanded") !== "true") await docsFolder.click();
    const readme = page.locator('[data-global-project-file="docs/README.md"]').first();
    await expect(readme).toBeVisible();
    await readme.click({ button: "right" });
    const pinned = page.waitForResponse((response) => response.url().includes("/api/context-hub/project-page") && response.request().method() === "POST");
    await page.locator("#explorerContextMenu [data-global-context-pin]").click();
    expect((await pinned).status()).toBe(200);
    await expect(page.getByRole("button", { name: "File README.md", exact: true })).toBeVisible();

    await page.reload();
    await waitForBoot(page);
    await expect(page.getByRole("button", { name: "File README.md", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Folder docs", exact: true })).toHaveCount(0);
    // The saved list is kept as it is: no « Agent files » tile comes back by default (T-c1, P2-10).
    await expect(tiles.first()).toHaveAttribute("data-tile-type", "file");
    await expect(page.locator('#projectTiles [data-tile-type="agents"]')).toHaveCount(0);

    // A file shortcut opens the document.
    await page.getByRole("button", { name: "File README.md", exact: true }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("file")).toBe("docs/README.md");
  } finally {
    await resetTiles(page, data, projectKey).catch(() => {});
  }
});

test("@layout All docs filters while one types, sorts by date, folds the other files, and Enter opens the first result", async ({ page }) => {
  const data = fixture();
  await openAtlas(page, data);
  // R9: the queue has no search field any more; the project page filters its own docs.
  await expect(page.locator("#contextRoomReviewSearch")).toHaveCount(0);
  const docs = page.locator("#projectDocs");
  await expect(docs.locator("#projectDocsHeading")).toHaveText(/^All docs · \d+$/);
  // Root files first, then each folder; the first « # » heading sits next to a name that does not say it.
  await expect(docs.locator(".pd-cols > details > summary").first()).toContainText("Atlas");
  await expect(docs.locator('[data-pd-open="AGENTS.md"]').locator("xpath=..")).toContainText("Atlas agent instructions");
  await expect(docs.locator('[data-pd-open^=".context-room/"]')).toHaveCount(0);
  // Other files are folded: the diagram is listed there, closed.
  const others = docs.locator("[data-pd-others]");
  await expect(others).not.toHaveAttribute("open", /.*/);
  await expect(others.locator('[data-pd-open="docs/diagram.mmd"]')).toBeAttached();

  // By date: one flat list, the folder under each name.
  await page.locator('[data-pp-find]').click();
  await docs.locator("[data-pd-sort]").selectOption("date");
  await expect(docs.locator(".pd-cols > details")).toHaveCount(0);
  await expect(docs.locator('[data-pd-open="docs/operations.md"]')).toBeVisible();
  await docs.locator("[data-pd-sort]").selectOption("folder");

  // The filter works while one types; Enter opens the first result.
  const filter = docs.locator("[data-pd-filter]");
  await filter.pressSequentially("operat");
  await expect(docs.locator("[data-pd-open]")).toHaveCount(1);
  await filter.press("Enter");
  await expect.poll(() => new URL(page.url()).searchParams.get("file")).toBe("docs/operations.md");
});

test("@layout Skills & MCP lists what each provider finds per level, flags a name seen twice and shows no MCP value", async ({ page }) => {
  const data = fixture();
  // The server of this run reads a temporary home (global-setup): the global skills and MCP servers go there only.
  const home = path.join(path.dirname(data.projects.atlas.root), "home");
  expect(home).toContain("context-room-ux-soak-");
  const skill = (folder, body) => {
    fs.mkdirSync(path.join(home, folder, "skills", "review"), { recursive: true });
    fs.writeFileSync(path.join(home, folder, "skills", "review", "SKILL.md"), "---\nname: review\ndescription: Review a diff before a merge.\n---\n" + body + "\n");
  };
  const claudeJson = path.join(home, ".claude.json");
  const before = fs.existsSync(claudeJson) ? fs.readFileSync(claudeJson) : null;
  try {
    skill(".claude", "Read the diff, then the tests.");
    skill(".agents", "Another body for the same name.");
    const local = { mcpServers: { notes: { command: "npx", env: { TOKEN: "s3cr3t-local" } } } };
    fs.writeFileSync(claudeJson, JSON.stringify({
      mcpServers: { github: { command: "npx", env: { TOKEN: "s3cr3t-global" } } },
      projects: { [data.projects.atlas.root]: local, [fs.realpathSync(data.projects.atlas.root)]: local },
    }));
    await openAtlas(page, data);
    await page.locator("#projectPageHead [data-pp-options]").click();
    const toggle = page.locator("#projectPageHead [data-pp-tools]");
    await toggle.click();
    const panel = page.locator("#projectSkillsMcp");
    await expect(panel).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");

    // Skills, every provider: two global files share a name; OpenCode reads both, so each row carries the warning.
    const global = panel.locator('[data-sm-level="global"]');
    await expect(global.locator("summary")).toContainText("Every project on this device · 2 skills");
    await expect(global.locator("summary")).toContainText("at start");
    await expect(global.locator(".sm-list li")).toHaveCount(2);
    await expect(global.locator(".sm-list li").first()).toContainText("~/.agents/skills/review/SKILL.md");
    await expect(global.locator(".sm-list li").first()).toContainText("Duplicate name");
    await expect(global.locator(".sm-list li").first()).toContainText("different content · for OpenCode");
    await expect(panel.locator('[data-sm-level="root"]')).toContainText("No skill here.");

    // One provider: only what it reads, its own total, and no warning when it sees the name once.
    await panel.locator('[data-sm-provider="claude-code"]').click();
    await expect(global.locator(".sm-list li")).toHaveCount(1);
    await expect(global).toContainText("~/.claude/skills/review/SKILL.md");
    await expect(global).not.toContainText("Duplicate name");
    await expect(panel.locator(".sm-note")).toContainText("Claude Code finds 1 skill");
    await expect(panel.locator('[data-sm-provider="claude-code"]')).toBeFocused();

    // MCP servers: the name, the file and the state. A project entry kept in the device file is marked.
    await panel.locator('[data-sm-tab="mcp"]').click();
    await expect(global.locator(".sm-list li")).toContainText(["github"]);
    await expect(global).toContainText("~/.claude.json");
    await expect(panel.locator('[data-sm-level="root"] .sm-list li')).toContainText(["notes"]);
    await expect(panel.locator('[data-sm-level="root"]')).toContainText("This project only");
    await expect(panel.locator(".sm-note")).toContainText("never shown");
    const text = await panel.innerText();
    expect(text).not.toContain("s3cr3t");
    expect(text).not.toContain("npx");

    // The panel sits under the shortcuts, stays inside the page, and closes from its own button.
    const box = await page.evaluate(() => ({
      tiles: document.querySelector("#projectTiles").getBoundingClientRect().bottom,
      top: document.querySelector("#projectSkillsMcp").getBoundingClientRect().top,
      wide: document.querySelector("#projectSkillsMcp").scrollWidth - document.querySelector("#projectSkillsMcp").clientWidth,
    }));
    // Firefox rounds a scrolled box to a fraction of a pixel: 735.13330078 against 735.13333129.
    expect(box.top).toBeGreaterThanOrEqual(box.tiles - 0.5);
    expect(box.wide).toBeLessThanOrEqual(0);
    await panel.locator("[data-sm-close]").click();
    await expect(panel).toBeHidden();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    // Close and Escape give the focus back to the toggle; the panel takes it when it opens.
    await expect(toggle).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(panel).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(toggle).toBeFocused();
  } finally {
    fs.rmSync(path.join(home, ".claude", "skills", "review"), { recursive: true, force: true });
    fs.rmSync(path.join(home, ".agents", "skills", "review"), { recursive: true, force: true });
    if (before) fs.writeFileSync(claudeJson, before);
    else fs.rmSync(claudeJson, { force: true });
  }
});

test("@layout the project page shows what agents load per level and this project's recent docs", async ({ page }) => {
  const data = fixture();
  let projectKey = "";
  try {
    projectKey = await openAtlas(page, data);
    await resetTiles(page, data, projectKey);
    await page.reload();
    await waitForBoot(page);

    // « What agents load »: one box per level; the root holds AGENTS.md with its tokens.
    await page.locator("#projectPageHead [data-pp-options]").click();
    await page.locator("#projectPageHead [data-pp-agents]").click();
    const root = page.locator('#projectAgentLevels [data-pp-level="root"]');
    await expect(root).toBeVisible();
    await expect(root.locator("summary")).toContainText("Project root");
    await expect(root.locator("summary")).toContainText("tokens at start");
    await expect(root.locator('[data-pp-open="AGENTS.md"]')).toBeVisible();
    await page.locator("#contextHealthPanel [data-pp-close]").click();
    await expect(page.locator("#projectAgentLevels")).toBeHidden();

    // « Recent » lists the docs of this project, and a row opens its file.
    await page.locator("#projectTiles [data-tiles-edit]").click();
    const saved = page.waitForResponse((response) => response.url().includes("/api/context-hub/project-page") && response.request().method() === "POST");
    await page.locator("#projectTiles [data-tile-add]", { hasText: "Recent" }).click();
    expect((await saved).status()).toBe(200);
    await page.locator("#projectTiles [data-tiles-edit]").click();
    await page.locator('#projectTiles [data-tile-type="recent"]').click();
    const recent = page.locator("#projectRecentDocs [data-pp-open]");
    await expect(recent.first()).toBeVisible();
    expect(await recent.evaluateAll((nodes) => nodes.map((node) => node.dataset.ppOpen))).toContain("docs/README.md");
    await page.locator('#projectRecentDocs [data-pp-open="docs/README.md"]').click();
    await expect.poll(() => new URL(page.url()).searchParams.get("file")).toBe("docs/README.md");
  } finally {
    await resetTiles(page, data, projectKey).catch(() => {});
  }
});

test("@layout opening the phone Explorer while the project page loads keeps it open and focused", async ({ page }) => {
  const data = fixture();
  await page.setViewportSize({ width: 390, height: 844 });
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route("**/assets/project-page.mjs*", async (route) => {
    await held;
    await route.continue();
  });
  const drawer = page.locator(".app");
  try {
    await page.goto(`${data.origin}/?hub=1&project=${encodeURIComponent(data.projects.atlas.id)}&view=hub&explorer=collapsed`, { waitUntil: "domcontentloaded" });
    await waitForBoot(page);
    await page.locator("#explorerOpen").click();
    await expect(drawer).toHaveClass(/explorer-expanded/);
    await expect(page.locator("#sidebarToggle")).toBeFocused();
  } finally {
    release();
  }
  await expect(page.locator("#projectPageHead h2")).toHaveText("Atlas");
  await expect(drawer).toHaveClass(/explorer-expanded/);
  await expect(page.locator("#sidebarToggle")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("#explorerOpen")).toBeFocused();
});

test("@layout at 820 px the Explorer does not cover the project page and the back button keeps the count", async ({ page }) => {
  const data = fixture();
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.goto(`${data.origin}/?hub=1&project=${encodeURIComponent(data.projects.atlas.id)}&view=hub&explorer=expanded`);
  await waitForBoot(page);
  const head = page.locator("#projectPageHead");
  await expect(head.locator("h2")).toHaveText("Atlas");
  await expect(page.locator(".app")).toHaveClass(/sidebar-collapsed/);
  await expect.poll(() => head.evaluate((node) => {
    const box = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
  })).toBe(true);
  // The page can be interactive before the review snapshot has arrived.
  await expect(head.locator("[data-pp-home]")).toHaveAttribute("title", /^All projects · [1-9]\d* to review$/);
  const total = await page.evaluate(() => state.contextHub.projects.reduce((sum, item) => sum + Number(item.localReviewCount || 0) + Number(item.sharedProposalCount || 0), 0));
  expect(total).toBeGreaterThan(0);
  await expect(head.locator("[data-pp-home]")).toHaveAttribute("title", "All projects · " + total + " to review");

  // A project with nothing to review has no « To review » band.
  await expect(page.locator("#reviewQueuePanel")).toBeVisible();
  // A Hub snapshot may still land after boot and bring the counts back: empty the project until the band hides.
  await expect.poll(() => page.evaluate(async () => {
    const key = state.globalExplorerProjectKey;
    for (const project of state.contextHub.projects) {
      if (project.projectKey === key) Object.assign(project, { localReviewCount: 0, sharedProposalCount: 0 });
    }
    state.contextHub.items = state.contextHub.items.filter((item) => contextHubProjectForItem(item)?.projectKey !== key);
    state.contextHub.workingDrafts = [];
    syncProjectPage();
    await new Promise((resolve) => setTimeout(resolve, 300));
    const panel = document.getElementById("reviewQueuePanel");
    return { none: panel.classList.contains("pp-none"), hidden: !panel.checkVisibility(), count: document.querySelector("#projectPageHead .pp-count")?.textContent };
  })).toEqual({ none: true, hidden: true, count: "Nothing to review" });

  // A local proposal alone keeps the band: it is work to review. A late snapshot can bring the counts back, so set both again each try.
  await expect.poll(() => page.evaluate(async () => {
    const project = state.contextHub.projects.find((item) => item.projectKey === state.globalExplorerProjectKey);
    Object.assign(project, { localReviewCount: 0, sharedProposalCount: 0 });
    state.contextHub.items = state.contextHub.items.filter((item) => contextHubProjectForItem(item)?.projectKey !== project.projectKey);
    state.contextHub.workingDrafts = [];
    state.contextHub.items.push({ type: "local-proposal", id: "e2e-proposal", projectKey: project.projectKey, projectId: project.id, title: "Proposal", fileCount: 1 });
    syncProjectPage();
    await new Promise((resolve) => setTimeout(resolve, 300));
    return { counts: Number(project.localReviewCount || 0) + Number(project.sharedProposalCount || 0), hidden: document.getElementById("reviewQueuePanel").classList.contains("pp-none") };
  }), { message: "only a local proposal" }).toEqual({ counts: 0, hidden: false });
  await expect(page.locator("#reviewQueuePanel")).toBeVisible();
});

test("@layout To review groups the files per project and Open project leads to that page", async ({ page }) => {
  const data = fixture();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${data.origin}/?hub=1&view=hub`);
  await waitForBoot(page);
  const header = page.locator("#reviewQueue > .pp-group").first();
  await expect(header).toBeVisible();
  await expect(header.locator("strong")).toBeVisible();
  // A group counts the active rows actually assigned to it, each proposal once.
  const groups = await page.evaluate(() => [...document.querySelectorAll("#reviewQueue > .pp-group")].map((node) => {
    const key = node.dataset.ppGroup;
    const items = contextHubHomeReviewItems().filter(item => contextHubProjectForItem(item)?.projectKey === key);
    const proposals = items.filter(item => ["shared", "local-proposal"].includes(item.type)).length;
    const files = items.length - proposals;
    const expected = [files && files + (files === 1 ? " file" : " files"), proposals && proposals + (proposals === 1 ? " proposal" : " proposals")].filter(Boolean).join(" · ");
    return { key, shown: node.querySelector("h3 span").textContent, expected };
  }));
  expect(new Set(groups.map(group => group.key)).size).toBe(groups.length);
  for (const group of groups) expect(group.shown, group.key).toBe(group.expected);
  const title = await header.locator("strong").textContent();
  await header.getByRole("button", { name: "Open project " + title, exact: true }).click();
  await expect(page.locator("#projectPageHead h2")).toHaveText(title);
});

test("@layout a direct link to a doc shows the breadcrumb, opens the tree on it with review dots, and the project name leads back", async ({ page }) => {
  const data = fixture();
  // An untracked doc is new to review: its dot is the hollow one.
  const fresh = path.join(data.projects.atlas.root, "docs", "fresh-note.md");
  fs.writeFileSync(fresh, "# Fresh note\n");
  // The fixture is shared: this test puts operations.md in the queue itself instead of relying on another test's state.
  const operations = path.join(data.projects.atlas.root, "docs", "operations.md");
  const operationsBefore = fs.readFileSync(operations, "utf8");
  fs.writeFileSync(operations, operationsBefore + "\nA change waiting for review.\n");
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${data.origin}/?hub=1&project=${encodeURIComponent(data.projects.atlas.id)}&view=file&file=docs/operations.md&explorer=expanded`);
    await waitForBoot(page);
    const crumb = page.locator("#workspaceTitle");
    await expect(crumb.locator("[data-crumb-project]")).toHaveText("Atlas");
    await expect(crumb).toHaveAttribute("title", "docs/operations.md");
    await expect(page.locator("#status")).not.toHaveText(/open$/);
    const row = page.locator('[data-global-project-file="docs/operations.md"]');
    await expect(row).toHaveAttribute("aria-current", "page");
    await expect(row.locator(".tree-dot")).toHaveAttribute("aria-label", /review/i);
    // One review dot per queued file among the rows shown; the folder shows how many of its files wait.
    await expect(page.locator('[data-global-project-file="docs/fresh-note.md"] .tree-dot')).toHaveAttribute("aria-label", "New, to review");
    const dots = await page.evaluate((projectId) => {
      const queue = contextRoomReviewsForExplorerPath(projectId, "").map((item) => normalizeUiPath(item.localFile || ""));
      const rows = [...document.querySelectorAll("#globalProjectList [data-global-project-file]")];
      return { shown: rows.filter((row) => row.querySelector(".tree-dot")).length, queued: rows.filter((row) => queue.includes(row.dataset.globalProjectFile)).length, docs: queue.filter((file) => file.startsWith("docs/")).length };
    }, data.projects.atlas.id);
    expect(dots.queued, JSON.stringify(dots)).toBeGreaterThan(1);
    expect(dots.shown, JSON.stringify(dots)).toBe(dots.queued);
    await expect(page.locator('[data-global-project-folder="docs"] [data-review-count]')).toHaveText(String(dots.docs));

    await page.reload();
    await waitForBoot(page);
    await expect(page.locator('[data-global-project-file="docs/operations.md"]')).toHaveAttribute("aria-current", "page");

    await crumb.locator("[data-crumb-project]").click();
    await expect(page.locator("#projectPageHead h2")).toHaveText("Atlas");
  } finally {
    fs.rmSync(fresh, { force: true });
    fs.writeFileSync(operations, operationsBefore);
  }
});
