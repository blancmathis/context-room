import { test, expect } from "@playwright/test";
import { juiceHub } from "./juice-hub.mjs";
import { isFault } from "./juice-noise.mjs";

// WebKit answers what a service worker lets through without asking page.route.
test.use({ serviceWorkers: "block" });

// The plain address opens the new page. The classic page stays at /?ui=classic, and for the places the new page does not draw yet:
// it shows that place only, and the next one opens in the new page again.
let hub, problems;
test.beforeAll(async () => { test.setTimeout(300_000); hub = await juiceHub({ home: true }); });
test.afterAll(async () => { await hub?.close(); });
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on("console", (message) => { if (isFault(message)) problems.push(message.text()); });
  page.on("pageerror", (error) => problems.push(String(error)));
});
// WebKit reports a read that the page left behind; nothing else is let through.
test.afterEach(() => { expect(problems.filter((text) => !/due to access control checks/.test(text))).toEqual([]); });

const param = (page, name) => new URL(page.url()).searchParams.get(name);
const isNew = async (page) => { await expect(page.locator("#screen")).not.toBeEmpty(); expect(param(page, "ui")).toBeNull(); };
const isClassic = async (page) => { await expect(page.locator("body.app-booting")).toHaveCount(0, { timeout: 30_000 }); await expect(page.locator("#screen")).toHaveCount(0); };
const glossary = () => hub.path("Atlas", "Glossary");
const query = (parts) => hub.origin + "/?" + new URLSearchParams(parts);

test("the plain address is the new page, on load, on F5, and from an old favourite", async ({ page }) => {
  await page.goto(hub.origin + "/");
  await isNew(page);
  await expect(page.locator("#fullReviewListLink")).toContainText("across");
  expect(param(page, "hub")).toBe("1");
  await page.reload();
  await isNew(page);
  // The address the page had before it became the only one.
  await page.goto(query({ ui: "juice", hub: "1", project: hub.atlas.id, view: "file", file: glossary() }));
  await expect(page.locator("h1.doc-title")).toHaveText("Glossary");
  await isNew(page);
  await page.goto(hub.origin + "/?ui=juice");
  await expect(page.locator("#fullReviewListLink")).toContainText("across");
  await isNew(page);
});

test("the addresses of the classic page and of the agents open the same place here", async ({ page }) => {
  await page.goto(query({ hub: "1", workspace: "ws-from-an-agent", project: hub.atlas.id, view: "file", file: glossary() }) + "#session=codex-12&label=Glossary%20work");
  await expect(page.locator("h1.doc-title")).toHaveText("Glossary");
  await isNew(page);
  await expect.poll(() => new URL(page.url()).hash).toBe("");
  // The agent finds this window by the name and the session it gave.
  await expect.poll(async () => (await (await page.request.get(hub.origin + "/api/workspaces")).json()).workspaces?.find((one) => one.workspaceId === "ws-from-an-agent")).toMatchObject({ sessionId: "codex-12", label: "Glossary work", file: glossary() });
  await page.goto(query({ hub: "1", project: hub.atlas.id, view: "hub", search: "glossary" }));
  await expect(page.locator(".doc-row")).toHaveCount(1);
  await expect(page.locator(".doc-row")).toContainText("Glossary");
  expect(param(page, "search")).toBeNull();
  await page.goto(query({ hub: "1", view: "explorer", explorerProject: "local:" + hub.atlas.id, explorerDir: "docs" }));
  await expect(page.locator(".project-title")).toHaveText("Atlas");
  await page.goto(query({ hub: "1", view: "project-manager" }));
  await expect.poll(() => param(page, "settings")).toBe("projects");
  await isNew(page);
  await page.goto(query({ hub: "1", project: hub.atlas.id, view: "new-doc" }));
  await expect(page.locator(".modal-backdrop.is-open .modal-window").filter({ visible: true }).first()).toContainText("Title");
  for (const parts of [{ view: "never-heard-of" }, { view: "file" }, { view: "proposal" }]) {
    await page.goto(query({ hub: "1", ...parts }));
    await expect(page.locator("#fullReviewListLink")).toContainText("across");
    expect(param(page, "view")).toBe("hub");
  }
});

test("a pairing link gives this window to an agent, and says when it does not work", async ({ page }) => {
  let answer = { json: { workspace: { sessionId: "night-7", label: "Night agent" } } };
  const tokens = [];
  await page.route("**/api/workspaces/pair", (route) => { tokens.push(route.request().postDataJSON().token); return route.fulfill(answer); });
  await page.goto(query({ hub: "1", workspace: "ws-paired-by-link" }) + "#pair=one-time");
  await expect(page.locator(".toast, #toast").filter({ hasText: "This window is paired with Night agent." })).toBeVisible();
  await expect.poll(async () => (await (await page.request.get(hub.origin + "/api/workspaces")).json()).workspaces?.find((one) => one.workspaceId === "ws-paired-by-link")).toMatchObject({ sessionId: "night-7", label: "Night agent" });
  expect(new URL(page.url()).hash).toBe("");
  expect(tokens).toEqual(["one-time"]);
  answer = { status: 409, json: { error: "This link was used before." } };
  await page.goto(query({ hub: "1", workspace: "ws-paired-by-link", view: "changes" }) + "#pair=used");
  await expect(page.locator(".toast, #toast").filter({ hasText: "Pairing did not work: This link was used before." })).toBeVisible();
  problems = problems.filter((text) => !/409/.test(text));
});

test("the graph is shown by the classic page, and a document opened from it comes here", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto(hub.page(hub.atlas.id));
  await expect(page.locator(".project-title")).toHaveText("Atlas");
  await page.locator("#manageBtn").click();
  await page.locator("#manageMenu").getByRole("menuitem", { name: "Document graph" }).click();
  await isClassic(page);
  await expect(page.locator("#graphPage")).toBeVisible();
  expect([param(page, "view"), param(page, "graphScope")]).toEqual(["graph", "project"]);
  // It stays the graph, whatever is chosen in it, and on F5.
  await page.locator("#graphListToggle").click();
  await page.locator("#graphPage .graph-list-row", { hasText: "Glossary" }).first().click();
  await page.reload();
  await isClassic(page);
  await expect(page.locator("#graphPage")).toBeVisible();
  if (await page.locator("#graphListToggle").getAttribute("aria-pressed") !== "true") await page.locator("#graphListToggle").click();
  await expect(page.locator("#graphPage .graph-list-row", { hasText: "Glossary" }).first()).toBeVisible();
  // The choice is kept: on a phone its window already covers the list.
  if (!await page.locator("[data-graph-open-node]").isVisible()) await page.locator("#graphPage .graph-list-row", { hasText: "Glossary" }).first().click();
  await page.locator("[data-graph-open-node]").click();
  await expect(page.locator("h1.doc-title")).toHaveText("Glossary", { timeout: 30_000 });
  await isNew(page);
  expect([param(page, "project"), param(page, "file")]).toEqual([hub.atlas.id, glossary()]);
  await page.goBack();
  await isClassic(page);
  await expect(page.locator("#graphPage")).toBeVisible();
  await expect(page.locator("#graphListToggle")).toBeVisible();
  // Any other way out of the graph leads here too.
  await page.locator("#graphPage .graph-list-row, #graphCanvas").first().waitFor({ state: "attached" });
  await page.evaluate(() => { document.querySelector("#settingsButton").click(); });
  await expect(page.locator("#screen")).not.toBeEmpty({ timeout: 30_000 });
  await expect.poll(() => param(page, "view")).toBe("settings");
  await isNew(page);
});

test("the graph of one document shows that document", async ({ page }) => {
  await page.goto(hub.read(hub.atlas.id, glossary()));
  await expect(page.locator("h1.doc-title")).toHaveText("Glossary");
  await page.locator('#breadcrumbNav [data-act="more"], [data-act="more"]').filter({ visible: true }).first().click();
  await page.getByRole("menuitem", { name: "Local graph" }).click();
  await isClassic(page);
  await expect(page.locator("#graphPage")).toBeVisible();
  expect([param(page, "graphScope"), param(page, "file")]).toEqual(["local", glossary()]);
});

test("the graph and the Codex Prompt Center also open at their plain address", async ({ page }) => {
  for (const parts of [{ project: hub.atlas.id, view: "graph" }, { ui: "juice", view: "graph" }]) {
    await page.goto(query({ hub: "1", ...parts }));
    await isClassic(page);
    await expect(page.locator("#graphPage")).toBeVisible();
    expect(param(page, "ui")).toBeNull();
  }
  for (const parts of [{ view: "codex-prompts" }, { ui: "visit", view: "codex-prompts" }]) {
    await page.goto(query({ hub: "1", ...parts }));
    await isClassic(page);
    await expect(page.locator("#sharedProposalWorkspace")).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(page.locator("#sharedProposalWorkspace")).toBeVisible();
    expect(param(page, "view")).toBe("codex-prompts");
  }
  await page.goto(query({ ui: "visit", hub: "1", view: "settings", settings: "preferences" }));
  await isClassic(page);
  await expect(page.locator("#showHiddenFiles")).toBeAttached({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  expect([param(page, "view"), param(page, "settings")]).toEqual(["settings", "preferences"]);
  await isClassic(page);
});

test("someone who chooses the classic page stays in it", async ({ page }) => {
  await page.goto(query({ ui: "classic", hub: "1" }));
  await isClassic(page);
  await page.evaluate(({ project }) => history.pushState({}, "", workspaceProjectHref(project)), { project: hub.atlas.id });
  expect(param(page, "ui")).toBe("classic");
  await page.goto(query({ ui: "classic", hub: "1", project: hub.atlas.id, view: "file", file: glossary() }));
  await isClassic(page);
  await expect.poll(() => page.evaluate(() => state.page + " " + state.selected)).toBe("file " + glossary());
  await page.evaluate((file) => selectFile(file), hub.path("Atlas", "Data model"));
  await expect.poll(() => param(page, "file")).toBe(hub.path("Atlas", "Data model"));
  expect(param(page, "ui")).toBe("classic");
  await page.reload();
  await isClassic(page);
});
