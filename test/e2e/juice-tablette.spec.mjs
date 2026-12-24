import { test, expect } from "@playwright/test";
import { mutateNotebook, openNotebook, readNotebook } from "../../src/notebooks.mjs";
import { syntheticCodex } from "../fixtures/assistant.mjs";
import { juiceHub } from "./juice-hub.mjs";
import { isFault } from "./juice-noise.mjs";

// WebKit answers what a service worker lets through without asking page.route.
test.use({ serviceWorkers: "block" });

// The tablet application draws a notebook itself and asks the new page (/?ui=juice) for the conversation about it.
// The application is played by `window.ContextRoomNativeOwner`, with the calls that OwnerWorkspace.java makes.
const codex = syntheticCodex();
let hub, note, problems;
test.beforeAll(async () => {
  test.setTimeout(300_000);
  hub = await juiceHub({ assistant: codex, reviews: { Journey: { before: { "docs/plan.md": "# Plan\n\nThe plan.\n" } } } });
  const { folder, id } = hub.reviews.Journey, made = openNotebook(folder, { path: "docs/sketch.crnb", title: "Sketch", canWrite: () => true });
  mutateNotebook(folder, { protocolVersion: 1, resourceId: made.document.id, operationId: "tablet-box", locationRevision: readNotebook(folder, made.document.id).locator.revision,
    edits: [{ kind: "put", id: "box", expectedRevision: 0, object: { id: "box", type: "rect", x: 100, y: 100, width: 400, height: 260, color: "#2563eb", strokeWidth: 3 } }] }, { actor: { kind: "human", id: "owner" }, canWrite: () => true });
  const now = readNotebook(folder, made.document.id);
  note = { kind: "notebook", projectId: id, resourceId: made.document.id, path: "docs/sketch.crnb", revision: now.document.revision, locationRevision: now.locator.revision, selection: [] };
});
test.afterAll(async () => { await hub?.close(); });
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on("console", (message) => { if (isFault(message)) problems.push(message.text()); });
  page.on("pageerror", (error) => problems.push(String(error)));
  await page.addInitScript(() => {
    if (sessionStorage.getItem("no-tablet")) return;
    window.said = [];
    window.ContextRoomNativeOwner = { active: true, async ensureMicrophone() {}, async audioController() {}, async releaseAudio() {}, async stopAudio() {}, async observation() { return null; },
      async recoverRecordings() { return { recordings: [] }; }, async conversationState(value) { window.said.push(value); } };
  });
});
test.afterEach(() => { expect(problems.filter((one) => !/due to access control checks/.test(one))).toEqual([]); });

const home = async (page) => { await page.goto(hub.origin + "/?ui=juice"); await expect(page.locator("#main")).toBeVisible(); await page.waitForFunction(() => typeof window.openContextRoomNativeConversation === "function" && Boolean(state.ownerMutationNonce)); };
/** What the application runs, word for word. */
const ask = (page, target = note) => page.evaluate((target) => window.openContextRoomNativeConversation(target).catch((error) => ContextRoomNativeOwner.conversationState({ error: String(error.message) })), target);
const leave = (page) => page.evaluate(() => window.setContextRoomNativeConversationView?.(false));
const pane = (page) => page.getByRole("complementary", { name: "Original document conversation" });
const last = (page) => page.evaluate(() => window.said.at(-1));

test("the application asks for the conversation of its notebook: only that is on screen, its draft stays, the message reaches Codex", async ({ page }, info) => {
  await home(page);
  expect(await ask(page)).toBe(true);
  await expect(pane(page)).toBeVisible();
  await expect(page.locator("#main")).toBeHidden();
  const box = await pane(page).boundingBox(), size = page.viewportSize();
  expect([box.x, box.y, box.width, box.height]).toEqual([0, 0, size.width, size.height]);
  await expect.poll(() => last(page)).toMatchObject({ projectId: note.projectId, source: { kind: "notebook", resourceId: note.resourceId } });
  await pane(page).getByRole("textbox").fill("What does the blue box stand for?");
  await expect.poll(() => last(page)).toMatchObject({ hasDraft: true });
  await page.screenshot({ path: info.outputPath("tablet-conversation.png") });

  await leave(page);
  await expect(pane(page)).toBeHidden();
  await expect(page.locator("#main")).toBeVisible();

  expect(await ask(page)).toBe(true);
  await expect(pane(page).getByRole("textbox")).toHaveValue("What does the blue box stand for?");
  const asked = codex.turns.length;
  await pane(page).getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => codex.turns.length).toBe(asked + 1);
  await expect.poll(() => last(page)).toMatchObject({ hasDraft: false });
});

test("back to the drawing while the conversation opens: the page is not left empty", async ({ page }) => {
  await home(page);
  let open;
  const wait = new Promise((done) => { open = done; });
  await page.route("**/api/assistant/conversations*", async (route) => { await wait; await route.continue(); });
  const asked = ask(page);
  await page.waitForRequest(/\/api\/assistant\/conversations/);
  await leave(page);
  open();
  expect(await asked).toBe(false);
  await expect(page.locator("#main")).toBeVisible();
  await expect(pane(page)).toBeHidden();
});

test("the application is told why when nothing can open", async ({ page }) => {
  await home(page);
  await ask(page, { ...note, resourceId: "" });
  expect(await last(page)).toEqual({ error: "This notebook is not known here." });
  await ask(page, { ...note, resourceId: "gone-notebook" });
  expect((await last(page)).error).toMatch(/\S/);
  await expect(page.locator("#main")).toBeVisible();
  problems = problems.filter((one) => !/Failed to load resource/.test(one));

  // A page outside the application never becomes a full-screen conversation.
  await page.evaluate(() => sessionStorage.setItem("no-tablet", "1"));
  await home(page);
  expect(await page.evaluate((target) => window.openContextRoomNativeConversation(target).then(() => "", (error) => error.message), note)).toBe("Open Context Room on this tablet first, then the conversation of the notebook.");
});

test("the conversation does not load: the application is told, and the page opens again by itself", async ({ page }) => {
  const told = [];
  await page.exposeFunction("tell", (value) => { told.push(value); });
  await home(page);
  await page.evaluate(() => { ContextRoomNativeOwner.conversationState = (value) => window.tell(value); });
  await page.route("**/ui/juice/tablette.js*", (route) => route.abort());
  const again = page.waitForEvent("load");
  await ask(page).catch((error) => { if (!/context was destroyed|navigation|Target page/i.test(error.message)) throw error; });
  await expect.poll(() => told).toEqual([{ error: "The conversation did not load. Open it again." }]);
  await again;
  await page.unroute("**/ui/juice/tablette.js*");
  await expect(page.locator("#main")).toBeVisible();
  await page.waitForFunction(() => Boolean(state.ownerMutationNonce));
  expect(await ask(page)).toBe(true);
  await expect(pane(page)).toBeVisible();
  problems = problems.filter((one) => !/Failed to load resource|ERR_FAILED|Load failed|Failed to fetch|import/i.test(one));
});
