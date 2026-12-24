import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { juiceHub } from "./juice-hub.mjs";
import { inspectLocalProposal, listLocalProposals } from "../../src/local_proposals.mjs";
import { applyNotebookEdits, emptyNotebook } from "../../src/notebook_protocol.mjs";
import { decodeNotebook, encodeNotebook, listNotebooks, mutateNotebook, openNotebook, readNotebook } from "../../src/notebooks.mjs";
import { isFault } from "./juice-noise.mjs";

// WebKit answers what a service worker lets through without asking page.route.
test.use({ serviceWorkers: "block" });

// The notebook of the new page (/?ui=juice), in temporary projects. Every write is read again on the disk.
// A drawing is kept in the notebook store of its project; its .crnb file is written only when a person accepts it in review.
let hub, count = 0;
test.beforeAll(async () => { test.setTimeout(300_000); hub = await juiceHub({ pages: "http://127.0.0.1:9" }); });
test.afterAll(async () => { await hub?.close(); });

let problems;
const listen = (page) => {
  // WebKit also reports a drawing given up while it loads (its page is left); the tests look at the drawing itself.
  page.on("console", (message) => { if (isFault(message) && !message.location().url.startsWith("blob:")) problems.push(message.text() + " " + message.location().url); });
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("request", (request) => { if (!request.url().startsWith(hub.origin) && !/^(data|blob):/.test(request.url())) problems.push("outside: " + request.url()); });
};
test.beforeEach(async ({ page }) => { problems = []; listen(page); });
// WebKit reports a read that the page left behind; nothing else is let through.
test.afterEach(() => { expect(problems.filter((text) => !/due to access control checks/.test(text))).toEqual([]); });
/** The browser itself writes these when the Hub is away. */
const away = () => { problems = problems.filter((text) => !/Failed to load resource|ERR_|Could not connect|NetworkError|network connection|Load failed|Failed to fetch|WebSocket|EventSource|can.t establish a connection|interrupted while/i.test(text)); };

const phone = (info) => info.project.name === "chromium-mobile";
const P = (page, name) => page.locator('[data-p="' + name + '"]');
const act = (page, name) => page.locator('[data-act="' + name + '"]').filter({ visible: true }).first();
const objects = (folder, id) => readNotebook(folder, id).document.objects;
const kinds = (folder, id) => objects(folder, id).map((object) => object.type);
/** A Hub that has just started reads its projects first: the first opening takes longer. */
const FIRST = { timeout: 30_000 };
const opened = async (page) => { await expect(P(page, "sheetCanvas")).toBeVisible(FIRST); await expect(P(page, "docMeta")).toContainText("Saved"); };
const edit = (folder, id, edits, kind = "human") => mutateNotebook(folder, { protocolVersion: 1, resourceId: id, operationId: "test-" + ++count, locationRevision: readNotebook(folder, id).locator.revision, edits }, { actor: { kind, id: kind === "agent" ? "codex" : "owner" }, canWrite: () => true });
const RECT = { id: "box", type: "rect", x: 100, y: 100, width: 400, height: 260, color: "#2563eb", fill: "#2563eb", strokeWidth: 3 };
const put = (object) => ({ kind: "put", id: object.id, expectedRevision: 0, object });
/** A notebook already in a project, with these objects. */
function sheetOf(entry, title, list = [RECT]) {
  const file = "docs/" + title.toLowerCase().replaceAll(" ", "-") + ".crnb", made = openNotebook(entry.folder, { path: file, title, canWrite: () => true }), id = made.document.id;
  if (list.length) edit(entry.folder, id, list.map(put));
  return { id, file, title, folder: entry.folder, project: entry.id };
}
/** A .crnb file that an agent left in the project: nobody has opened or accepted it. */
function fileOf(entry, title, list = [RECT]) {
  const id = title.toLowerCase().replaceAll(" ", "-"), file = "docs/" + id + ".crnb";
  const { document } = applyNotebookEdits(emptyNotebook(id, title), {}, list.map(put), { kind: "agent", id: "codex" });
  fs.writeFileSync(path.join(entry.folder, file), encodeNotebook(document));
  return { id, file, title, folder: entry.folder, project: entry.id };
}
const onDisk = (note) => decodeNotebook(fs.readFileSync(path.join(note.folder, note.file)));
const go = async (page, note) => { await page.goto(hub.read(note.project, note.file)); await opened(page); };
/** A stroke of the mouse, in parts of the sheet. */
async function drag(page, from, to, steps = 8) {
  const box = await P(page, "sheetCanvas").boundingBox(), at = ([x, y]) => [box.x + box.width * x, box.y + box.height * y];
  await page.mouse.move(...at(from)); await page.mouse.down(); await page.mouse.move(...at(to), { steps }); await page.mouse.up();
}
/** A finger or a pen: the events a tablet sends. A made-up pointer cannot be captured, so the capture is left out. */
const stroke = (page, pointerType, from, to, { pointerId = pointerType === "pen" ? 21 : 31, up = true, down = true } = {}) => P(page, "sheetCanvas").evaluate((canvas, o) => {
  canvas.setPointerCapture = () => {}; canvas.releasePointerCapture = () => {};
  const box = canvas.getBoundingClientRect(), send = (type, [x, y], buttons) => canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, isPrimary: true, pointerId: o.pointerId, pointerType: o.pointerType, pressure: buttons ? .6 : 0, button: type === "pointermove" ? -1 : 0, buttons, clientX: box.x + box.width * x, clientY: box.y + box.height * y }));
  if (o.down) send("pointerdown", o.from, 1);
  for (let i = 1; i <= 6; i++) send("pointermove", [o.from[0] + (o.to[0] - o.from[0]) * i / 6, o.from[1] + (o.to[1] - o.from[1]) * i / 6], 1);
  if (o.up) send("pointerup", o.to, 0);
}, { pointerType, from, to, pointerId, up, down });
const tool = (page, name) => page.locator('.toolbar [data-tool="' + name + '"]').filter({ visible: true }).first();
async function more(page, name) { await P(page, "moreMenuBtn").click(); await P(page, name).click(); }
/** The object is chosen in the list: it works the same with a mouse, a finger and the keyboard. */
async function choose(page, id) { await more(page, "menuObjectsBtn"); await page.locator('.obj-row[data-obj="' + id + '"]').click(); }
const waiting = (page) => expect(P(page, "docMeta")).toContainText(/wait/);

test("⌘K « New note »: a note without a project, then the home line and « Move… »", async ({ page }) => {
  await page.goto(hub.page());
  await expect(page.locator(".project-row, .home-title, h1").first()).toBeVisible(FIRST);
  await page.keyboard.press("ControlOrMeta+k");
  const field = page.getByRole("combobox").or(page.locator("dialog input[type=text], dialog input[type=search]")).first();
  await field.fill("New note");
  await expect(page.getByRole("option", { name: /New note/ }).first()).toContainText("No project");
  await page.getByRole("option", { name: /New note/ }).first().click();
  await opened(page);
  await expect(P(page, "docMeta")).toContainText("No project");
  await expect(P(page, "emptyMsg")).toContainText("Draw or write anywhere.");
  const space = path.join(hub.home, "Documents", "Context Room", "Carnets"), [note] = listNotebooks(space);
  await drag(page, [.3, .35], [.6, .5]);
  await expect.poll(() => kinds(space, note.id)).toEqual(["ink"]);
  await expect(P(page, "docMeta")).toContainText("Saved");
  expect(fs.existsSync(path.join(space, note.path))).toBe(false);

  await page.goto(hub.page());
  await page.locator(".home-notes button").click();
  const win = page.getByRole("dialog", { name: "No project" });
  await expect(win.locator("[data-note]")).toHaveCount(1);
  await win.getByRole("button", { name: /^Move / }).click();
  const move = page.getByRole("dialog", { name: "Move to project" });
  await move.getByRole("button", { name: "Harbor", exact: true }).click();
  await move.getByLabel("File in the destination").fill("docs/moved-idea.crnb");
  await move.getByRole("button", { name: "Preview" }).click();
  await expect(move.getByRole("status")).toContainText("Nothing is overwritten");
  await move.getByRole("button", { name: "Move", exact: true }).click();
  const harbor = hub.others.Harbor.folder, moved = () => listNotebooks(harbor).find((one) => one.path === "docs/moved-idea.crnb");
  await expect.poll(() => moved()?.id).toBe(note.id);
  expect(kinds(harbor, note.id)).toEqual(["ink"]);
  expect(listNotebooks(space)).toEqual([]);
  // Moving accepts nothing: the project has no new file.
  expect(fs.existsSync(path.join(harbor, "docs/moved-idea.crnb"))).toBe(false);
});

test("the project: « Notebooks » in Manage, a new one, its address reloads, × goes back", async ({ page }) => {
  await page.goto(hub.page(hub.notes.id));
  await expect(page.locator(".project-title")).toHaveText("Field Notes");
  await page.getByRole("button", { name: /Manage/ }).first().click();
  await page.getByRole("menuitem", { name: /^Notebooks/ }).click();
  const win = page.getByRole("dialog", { name: "Notebooks of Field Notes" });
  const before = new Set(listNotebooks(hub.notes.folder).map((one) => one.id));
  await win.getByRole("button", { name: "New notebook" }).click();
  await opened(page);
  await expect(P(page, "docMeta")).toContainText("Field Notes");
  await expect(page.locator(".sidebar").filter({ visible: true })).toHaveCount(0);
  const note = listNotebooks(hub.notes.folder).find((one) => !before.has(one.id));
  expect(new URL(page.url()).searchParams.get("file")).toBe(note.path);
  await drag(page, [.3, .3], [.6, .4]);
  await expect.poll(() => kinds(hub.notes.folder, note.id)).toEqual(["ink"]);
  await page.reload(); await opened(page);
  await expect(P(page, "emptyMsg")).toBeHidden();
  await expect(page).toHaveTitle(/Field Notes — Context Room$/);
  await P(page, "closeNotebookBtn").click();
  await expect(page.locator(".project-title")).toHaveText("Field Notes");
  await page.goForward(); await opened(page);
  // An address opened directly has nowhere to go back: × goes to its project.
  const other = await page.context().newPage(); listen(other);
  await other.goto(hub.read(hub.notes.id, note.path)); await opened(other);
  await P(other, "closeNotebookBtn").click();
  await expect(other.locator(".project-title")).toHaveText("Field Notes");
  await other.close();
});

test("a dead address makes no notebook; a project that watches no folder says why", async ({ page }) => {
  await page.goto(hub.read(hub.notes.id, "docs/never.crnb"));
  await expect(page.getByRole("status").filter({ hasText: "This notebook no longer exists" })).toBeVisible();
  expect(fs.existsSync(path.join(hub.notes.folder, "docs/never.crnb"))).toBe(false);
  expect(listNotebooks(hub.notes.folder).some((one) => one.path === "docs/never.crnb")).toBe(false);
  await act(page, "leave").click();
  await expect(page.locator(".project-title")).toHaveText("Field Notes");
  await page.goto(hub.page(hub.atlas.id));
  await page.getByRole("button", { name: /Manage/ }).first().click();
  const item = page.getByRole("menuitem", { name: /^Notebooks/ });
  if (await item.count()) {
    await item.click();
    await page.getByRole("dialog", { name: "Notebooks of Atlas" }).getByRole("button", { name: "New notebook" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "watches no folder" }).first()).toBeVisible();
    expect(listNotebooks(hub.atlas.folder)).toEqual([]);
  }
  problems = problems.filter((text) => !/403/.test(text));
});

test("ink, six colours, thickness, eraser, Undo and Redo are written on the disk", async ({ page }) => {
  const note = sheetOf(hub.notes, "Colours", []);
  await go(page, note);
  await expect(page.locator("[data-color]")).toHaveCount(6);
  const colours = ["#111111", "#666666", "#d13438", "#d97706", "#16803c", "#2563eb"];
  for (const [i, colour] of colours.entries()) {
    await P(page, "inkBtn").click();
    await page.locator('[data-color="' + colour + '"]').click();
    if (await P(page, "inkMenu").isVisible()) await page.keyboard.press("Escape");
    await tool(page, "ink").click();
    await drag(page, [.2, .2 + i * .09], [.7, .22 + i * .09]);
  }
  await expect.poll(() => objects(note.folder, note.id).map((object) => object.color)).toEqual(colours);
  const undo = P(page, "undoBtn");
  await undo.click();
  await expect.poll(() => objects(note.folder, note.id).length).toBe(5);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(() => objects(note.folder, note.id).length).toBe(6);
  await tool(page, "eraser").click();
  await drag(page, [.45, .15], [.45, .25]);
  await expect.poll(() => objects(note.folder, note.id).map((object) => object.color)).toEqual(colours.slice(1));
});

test("shapes, text, the bar near the selection: move, lock, delete", async ({ page }, info) => {
  const note = sheetOf(hub.notes, "Shapes", []);
  await go(page, note);
  if (phone(info)) { await P(page, "phoneMoreToolsBtn").click(); await page.locator('[data-phone-tool="rect"]').click(); }
  else { await P(page, "shapesToolBtn").click(); await page.locator('[data-shape="rect"]').click(); }
  await drag(page, [.25, .25], [.6, .5]);
  await expect.poll(() => kinds(note.folder, note.id)).toEqual(["rect"]);
  if (phone(info)) { await P(page, "phoneMoreToolsBtn").click(); await page.locator('[data-phone-tool="text"]').click(); } else await tool(page, "text").click();
  const box = await P(page, "sheetCanvas").boundingBox();
  await page.mouse.click(box.x + box.width * .3, box.y + box.height * .62);
  await expect(P(page, "canvasTextEditor")).toBeFocused();
  await page.keyboard.type("A word");
  await tool(page, "select").click();
  await expect.poll(() => objects(note.folder, note.id).find((object) => object.type === "text")?.text).toBe("A word");
  const rect = objects(note.folder, note.id)[0];
  await page.keyboard.press("Escape");
  await choose(page, rect.id);
  if (await P(page, "closeObjectsBtn").isVisible()) await P(page, "closeObjectsBtn").click();
  await expect(P(page, "selectionBar")).toBeVisible();
  await P(page, "sheetCanvas").focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(() => objects(note.folder, note.id)[0].x).toBeCloseTo(rect.x + 10, 3);
  await P(page, "selLockBtn").click();
  await expect.poll(() => objects(note.folder, note.id)[0].locked).toBe(true);
  await expect(P(page, "selLockBtn")).toContainText("Unlock");
  await P(page, "selLockBtn").click();
  await expect.poll(() => Boolean(objects(note.folder, note.id)[0].locked)).toBe(false);
  await P(page, "selDeleteBtn").click();
  await expect.poll(() => kinds(note.folder, note.id)).toEqual(["text"]);
  await P(page, "undoBtn").click();
  await expect.poll(() => kinds(note.folder, note.id).sort()).toEqual(["rect", "text"]);
});

test("the objects: one list, its filter, exact position and size", async ({ page }) => {
  const note = sheetOf(hub.notes, "Objects", [RECT, { id: "word", type: "text", text: "Queue", x: 120, y: 420, fontSize: 32, color: "#111111" }]);
  await go(page, note);
  await more(page, "menuObjectsBtn");
  await expect(page.locator(".obj-row")).toHaveCount(2);
  await P(page, "objectsFilterInput").fill("queue");
  await expect(page.locator(".obj-row")).toHaveCount(1);
  await P(page, "objectsFilterInput").fill("");
  await page.locator('.obj-row[data-obj="box"]').click();
  if (!await page.locator("#propW").isVisible()) await P(page, "sizeFoldBtn").click();
  await page.locator("#propW").fill("500"); await page.locator("#propW").press("Enter");
  await expect.poll(() => objects(note.folder, note.id).find((object) => object.id === "box").width).toBe(500);
});

test("the pen draws and the finger moves; before a pen, the finger draws on a touch screen", async ({ page }, info) => {
  const note = sheetOf(hub.notes, "Pen", []), n = () => objects(note.folder, note.id).length;
  await go(page, note);
  await tool(page, "ink").click();
  await stroke(page, "touch", [.2, .3], [.6, .35]);
  if (phone(info)) await expect.poll(n).toBe(1);
  else {
    // A mouse computer: a finger moves the sheet, until the person asks for the other way.
    await page.waitForTimeout(600); expect(n()).toBe(0);
    await more(page, "swFingerDraws"); await page.keyboard.press("Escape");
    await stroke(page, "touch", [.2, .3], [.6, .35]); await expect.poll(n).toBe(1);
    await more(page, "swFingerDraws"); await page.keyboard.press("Escape");
  }
  await stroke(page, "pen", [.2, .45], [.6, .5]);
  await expect.poll(n).toBe(2);
  if (phone(info)) await expect(page.locator("#toast")).toContainText("Pen found. A finger now moves the sheet.");
  await page.waitForTimeout(500);
  await stroke(page, "touch", [.2, .6], [.6, .65]);
  await page.waitForTimeout(600); expect(n()).toBe(2);
  // The palm that rests while the pen writes changes nothing, and the stroke of the pen stays whole.
  await stroke(page, "pen", [.2, .7], [.5, .7], { up: false });
  await stroke(page, "touch", [.7, .8], [.75, .8]);
  await stroke(page, "pen", [.5, .7], [.7, .7], { down: false });
  await expect.poll(n).toBe(3);
  expect(kinds(note.folder, note.id)).toEqual(["ink", "ink", "ink"]);
});

test("the Hub is cut: the strokes stay on this device, survive a closed tab, and reach the disk", async ({ page }) => {
  const note = sheetOf(hub.notes, "Cut"), n = () => objects(note.folder, note.id).length;
  await go(page, note);
  await hub.stop();
  try {
    await tool(page, "ink").click();
    await drag(page, [.1, .1], [.3, .12]);
    await waiting(page);
    await expect(P(page, "docMeta")).toContainText(/On this (device|tablet)/);
    await drag(page, [.1, .2], [.3, .22]);
    await expect(P(page, "docMeta")).toContainText("2 changes wait for the Mac");
    expect(n()).toBe(1);
    await page.close({ runBeforeUnload: false });
  } finally { await hub.start(); }
  const back = await page.context().newPage(); listen(back);
  await back.goto(hub.read(note.project, note.file));
  await expect.poll(n, { timeout: 30_000 }).toBe(3);
  await opened(back);
  // The network goes and comes back under the same sheet: nothing to do.
  await back.context().setOffline(true);
  await tool(back, "ink").click(); await drag(back, [.1, .8], [.3, .82]); await waiting(back);
  expect(n()).toBe(3);
  await back.context().setOffline(false);
  await expect.poll(n, { timeout: 30_000 }).toBe(4);
  await expect(P(back, "docMeta")).toContainText("Saved", { timeout: 30_000 });
  // The Hub restarts under the same sheet: it takes no write from the older page. The sheet says it, and the reload brings the stroke to the disk.
  await hub.stop();
  try { await drag(back, [.5, .8], [.7, .82]); await waiting(back); } finally { await hub.start(); }
  await expect(P(back, "conflictBar")).toContainText("Context Room has restarted. Reload the page: your changes come back.", { timeout: 30_000 });
  await expect(P(back, "docMeta")).toContainText("1 change waits for the Mac");
  expect(n()).toBe(4);
  await P(back, "conflictBar").getByRole("button", { name: "Reload" }).click();
  await expect.poll(n, { timeout: 30_000 }).toBe(5);
  await opened(back);
  await expect(P(back, "conflictBar")).toBeHidden();
  await back.close();
  away();
});

test("the same object changed elsewhere first: nothing is overwritten, the window says it", async ({ page }) => {
  const note = sheetOf(hub.notes, "Conflict"), of = () => readNotebook(note.folder, note.id);
  await go(page, note);
  await choose(page, "box");
  await page.context().setOffline(true);
  if (await P(page, "closeObjectsBtn").isVisible()) await P(page, "closeObjectsBtn").click();
  await P(page, "sheetCanvas").focus();
  await page.keyboard.press("Shift+ArrowRight");
  await waiting(page);
  const box = of().document.objects[0];
  edit(note.folder, note.id, [{ kind: "patch", id: "box", expectedRevision: box.revision, patch: { width: 640 } }], "agent");
  await page.context().setOffline(false);
  await expect(P(page, "conflictBar")).toContainText("of your changes was not applied", { timeout: 30_000 });
  expect(objects(note.folder, note.id)[0]).toMatchObject({ width: 640, x: RECT.x });
  await P(page, "seeConflictBtn").click();
  const win = page.getByRole("dialog", { name: "1 change not applied" });
  await expect(win).toContainText("Changed by Codex");
  await win.getByRole("button", { name: "Keep in recovery only" }).click();
  await expect(win.getByRole("button", { name: "Kept in recovery" })).toBeVisible();
  await win.getByRole("button", { name: "Done" }).click();
  await expect(P(page, "conflictBar")).toBeHidden();
  expect(objects(note.folder, note.id)[0]).toMatchObject({ width: 640, x: RECT.x });
  away();
});

test("two screens on one sheet: each one sees the strokes of the other", async ({ page }) => {
  const note = sheetOf(hub.notes, "Two screens"), n = () => objects(note.folder, note.id).length, other = await page.context().newPage();
  listen(other);
  await go(page, note); await go(other, note);
  await tool(page, "ink").click(); await drag(page, [.1, .1], [.3, .12]);
  await tool(other, "ink").click(); await drag(other, [.1, .85], [.3, .87]);
  await expect.poll(n).toBe(3);
  for (const one of [page, other]) {
    await one.bringToFront(); await more(one, "menuObjectsBtn");
    await expect(one.locator(".obj-row")).toHaveCount(3, { timeout: 30_000 });
  }
  await other.close();
});

/** On a review: the copy, its correction on the sheet, and the corrected copy. */
async function correct(page, info, name) {
  const shot = page.locator("figure.note-shot img");
  await expect(shot.first()).toHaveAttribute("alt", new RegExp(name + ", 1 object$"));
  await expect.poll(() => shot.first().evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Correct notebook" }).click();
  const over = page.locator(".note-app.is-over");
  await expect(over.locator('[data-p="docMeta"]')).toContainText("Your correction");
  await tool(page, "ink").click(); await drag(page, [.1, .1], [.3, .15]);
  await submit(page, info);
  await expect(over).toHaveCount(0);
  await expect(shot.last()).toHaveAttribute("alt", /2 objects$/);
}
const submit = async (page, info) => { if (phone(info)) await more(page, "phoneSubmitBtn"); else await P(page, "submitBtn").click(); };

test("Submit for review asks first and accepts nothing; the proposal shows a copy, takes a correction, Accept writes the file", async ({ page }, info) => {
  const note = sheetOf(hub.notes, "For review"), at = path.join(note.folder, note.file);
  const sent = () => listLocalProposals(note.folder, { readyOnly: true }).filter((one) => inspectLocalProposal(note.folder, one.id).changes.some((entry) => entry.path === note.file));
  await go(page, note);
  await submit(page, info);
  const win = page.getByRole("dialog", { name: "Submit this drawing for review?" });
  await expect(win.getByRole("radio", { name: /This project/ })).toBeChecked();
  await expect(win.getByRole("radio", { name: /Shared with the team/ })).toBeDisabled();
  await win.getByRole("button", { name: "Cancel" }).click();
  await expect(win).toBeHidden();
  expect(sent()).toEqual([]);
  await submit(page, info);
  await win.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(page.locator("#toast")).toContainText("Submitted. It waits in Awaiting review.");
  expect(sent()).toHaveLength(1);
  expect(fs.existsSync(at)).toBe(false);
  const [proposal] = sent();
  await page.goto(hub.origin + "/?ui=juice&hub=1&project=" + encodeURIComponent(note.project) + "&view=proposal&proposal=" + encodeURIComponent(proposal.id) + "&file=" + encodeURIComponent(note.file));
  await expect(act(page, "accept")).toBeEnabled({ timeout: 30_000 });
  await correct(page, info, "For review");
  expect(fs.existsSync(at)).toBe(false);
  await act(page, "accept").click();
  await expect.poll(() => fs.existsSync(at)).toBe(true);
  expect(onDisk(note).objects.map((object) => object.type)).toEqual(["rect", "ink"]);
  // The correction is the accepted file. The working sheet is kept as it was drawn.
  expect(kinds(note.folder, note.id)).toEqual(["rect"]);
});

test("a notebook file that waits: its copy, a correction, Accept keeps it and the sheet goes on from it", async ({ page }, info) => {
  const note = fileOf(hub.notes, "Left by an agent");
  await page.goto(hub.read(note.project, note.file, "&review=1"));
  await correct(page, info, "Left by an agent");
  expect(onDisk(note).objects).toHaveLength(1);
  await act(page, "accept").click();
  // The review says it in its bar when another file waits, in the short message when it was the last one.
  await expect(page.getByText("Accepted Left by an agent.").filter({ visible: true }).first()).toBeVisible();
  await expect.poll(() => onDisk(note).objects.length).toBe(2);
  await go(page, note);
  await more(page, "menuObjectsBtn");
  await expect(page.locator(".obj-row")).toHaveCount(2);
});

test("a new notebook refused in review leaves the folder after a second gesture", async ({ page }) => {
  const note = fileOf(hub.notes, "Refused"), at = path.join(note.folder, note.file);
  await page.goto(hub.read(note.project, note.file, "&review=1"));
  await expect(page.locator("figure.note-shot img").first()).toBeVisible();
  await act(page, "reject").click();
  const ask = page.getByRole("dialog", { name: "Remove Refused?" });
  await expect(ask).toBeVisible(); expect(fs.existsSync(at)).toBe(true);
  await ask.getByRole("button", { name: "Remove file" }).click();
  await expect.poll(() => fs.existsSync(at)).toBe(false);
});

test("« Annotate » of an open picture and of a page of a PDF: a notebook with this page behind", async ({ page }) => {
  const orbit = hub.others.Orbit;
  for (const [file, title] of [["docs/pages/picture.png", /picture/], ["docs/pages/report.pdf", /report.*page 1/]]) {
    await page.goto(hub.read(orbit.id, file));
    await page.getByRole("button", { name: "Annotate", exact: true }).click();
    const field = page.getByLabel("Notebook path"), wanted = await field.inputValue();
    expect(wanted).toMatch(/^docs\/pages\/.* – annotation.*\.crnb$/);
    await page.getByRole("button", { name: "Create notebook" }).click();
    await opened(page);
    await expect(P(page, "docTitle")).toHaveText(title);
    const note = listNotebooks(orbit.folder).find((one) => one.path === wanted);
    await expect.poll(() => objects(orbit.folder, note.id).map((object) => [object.type, object.locked])).toEqual([["image", true]]);
    await tool(page, "ink").click(); await drag(page, [.4, .4], [.6, .5]);
    await expect.poll(() => kinds(orbit.folder, note.id)).toEqual(["image", "ink"]);
    await P(page, "closeNotebookBtn").click();
    await expect(page.getByRole("button", { name: "Annotate", exact: true })).toBeVisible();
  }
});

test("e-ink, Present and the export", async ({ page }) => {
  const note = sheetOf(hub.notes, "Present");
  await go(page, note);
  await more(page, "swEink");
  await expect(page.locator("html")).toHaveAttribute("data-eink", "true");
  await page.keyboard.press("Escape");
  await page.reload(); await opened(page);
  await expect(page.locator("html")).toHaveAttribute("data-eink", "true");
  await more(page, "swEink"); await page.keyboard.press("Escape");
  await expect(page.locator("html")).not.toHaveAttribute("data-eink", "true");
  await more(page, "menuPresentBtn");
  await expect(page.locator(".note-app")).toHaveClass(/is-present/);
  await P(page, "exitPresentBtn").click();
  await expect(page.locator(".note-app")).not.toHaveClass(/is-present/);
  await more(page, "menuExportBtn");
  const win = page.getByRole("dialog", { name: /Export/ });
  const [file] = await Promise.all([page.waitForEvent("download"), win.getByRole("button", { name: /Editable notebook/ }).click()]);
  expect(JSON.parse(fs.readFileSync(await file.path(), "utf8")).objects).toHaveLength(1);
});

test("e-ink stays when the page reloads at the very moment it is chosen", async ({ page }) => {
  const note = sheetOf(hub.notes, "Fast"), html = page.locator("html"), press = () => Promise.all([page.waitForEvent("load"), P(page, "swEink").evaluate((button) => { button.click(); location.reload(); })]);
  await go(page, note);
  await press(); await opened(page);
  await expect(html).toHaveAttribute("data-eink", "true");
  // Written by now: a plain reload finds it too.
  await page.reload(); await opened(page);
  await expect(html).toHaveAttribute("data-eink", "true");
  await press(); await opened(page);
  await expect(html).not.toHaveAttribute("data-eink", "true");
});

test("an answer of the Hub that arrives cut is asked again, never read as an empty Hub", async ({ page }) => {
  const note = sheetOf(hub.notes, "Half answer"); let asked = 0;
  await page.route(/\/api\/context-hub$/, (route) => ++asked === 1 ? route.fulfill({ status: 200, contentType: "application/json", body: '{"projects":[' }) : route.continue());
  await go(page, note);
  expect(asked).toBeGreaterThan(1);
  await expect(P(page, "docMeta")).toContainText("Saved");
});

test("keyboard, names and 390 px: every control is reached, named and large enough", async ({ page }, info) => {
  const note = sheetOf(hub.notes, "Access");
  await go(page, note);
  for (const step of ["sheet", "menu", "objects"]) {
    if (step === "menu") { await P(page, "moreMenuBtn").focus(); await page.keyboard.press("Enter"); await expect(P(page, "moreMenu")).toBeVisible(); await page.keyboard.press("ArrowDown"); expect(await page.evaluate(() => document.activeElement.getAttribute("role"))).toMatch(/^menuitem/); }
    if (step === "objects") { await page.keyboard.press("Escape"); await expect(P(page, "moreMenuBtn")).toBeFocused(); await choose(page, "box"); }
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => step + " " + v.id + ": " + v.nodes.map((node) => node.target.join(" ")).join(", "))).toEqual([]);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (phone(info)) {
    const small = await page.locator(".note-app .top-bar button:visible, .note-app .toolbar button:visible").evaluateAll((all) => all.map((node) => { const box = node.getBoundingClientRect(); return [node.dataset.p || node.dataset.tool || node.textContent.trim(), Math.round(box.width), Math.round(box.height), Math.round(box.right)]; }).filter(([, w, h, right]) => w < 44 || h < 44 || right > innerWidth));
    expect(small).toEqual([]);
  }
});

/** A link of the app: the page stays, only its content changes. */
const link = (page, url) => page.evaluate((href) => { const a = document.createElement("a"); a.href = href; a.textContent = "x"; (document.querySelector(".app") || document.body).append(a); a.click(); a.remove(); }, url);
const WRITES = /\/api\/notebooks\/(mutate|batch)/;

test("a change that was not applied stays told, and a stroke that waits is never « Saved »", async ({ page }) => {
  const note = sheetOf(hub.notes, "Two truths"), n = () => objects(note.folder, note.id).length;
  await go(page, note);
  await choose(page, "box");
  await page.context().setOffline(true);
  if (await P(page, "closeObjectsBtn").isVisible()) await P(page, "closeObjectsBtn").click();
  await P(page, "sheetCanvas").focus();
  await page.keyboard.press("Shift+ArrowRight");
  await waiting(page);
  edit(note.folder, note.id, [{ kind: "patch", id: "box", expectedRevision: readNotebook(note.folder, note.id).document.objects[0].revision, patch: { width: 640 } }], "agent");
  await page.context().setOffline(false);
  await expect(P(page, "docMeta")).toContainText("1 change not applied", FIRST);
  let free; const held = new Promise((resolve) => { free = resolve; });
  await page.route(WRITES, async (route) => { await held; await route.continue().catch(() => {}); });
  await tool(page, "ink").click(); await drag(page, [.1, .7], [.3, .72]);
  await expect(P(page, "docMeta")).toContainText("Saving");
  expect(n()).toBe(1);
  free();
  await expect.poll(n, FIRST).toBe(2);
  await expect(P(page, "docMeta")).toContainText("1 change not applied");
  await expect(P(page, "docMeta")).not.toContainText("Saved");
  away();
});

test("the device refuses to keep a stroke: « Not saved », and the changes leave in a file", async ({ page }) => {
  const note = sheetOf(hub.notes, "Full device");
  await go(page, note);
  await page.evaluate(() => { for (const name of ["put", "add"]) IDBObjectStore.prototype[name] = () => { throw new DOMException("full", "QuotaExceededError"); }; });
  await tool(page, "ink").click(); await drag(page, [.1, .7], [.3, .72]);
  await expect(P(page, "docMeta")).toContainText("Not saved");
  await expect(P(page, "conflictBar")).toContainText("Your last changes could not be kept on this device.");
  const [file] = await Promise.all([page.waitForEvent("download"), P(page, "conflictBar").getByRole("button", { name: "Save as a file" }).click()]);
  expect(file.suggestedFilename()).toBe("context-room-notebook-recovery.json");
  expect(fs.readFileSync(await file.path(), "utf8")).toContain('"ink"');
  await expect(P(page, "conflictBar")).toBeHidden();
  problems = problems.filter((text) => !/Quota|full/i.test(text));
});

test("the Mac cannot say whether a notebook exists: nothing is created", async ({ page }) => {
  const posts = [], file = "docs/ghost.crnb";
  await page.route((url) => /\/api\/(notebooks|context-hub\/project-explorer|project-explorer)$/.test(url.pathname), (route) => route.request().method() === "GET" ? route.fulfill({ status: 500, json: { error: "x" } }) : route.continue());
  page.on("request", (request) => { if (request.method() === "POST" && /notebooks/.test(request.url())) posts.push(new URL(request.url()).pathname); });
  await page.goto(hub.read(hub.notes.id, file));
  await expect(page.getByText("Nothing was created.").filter({ visible: true }).first()).toBeVisible(FIRST);
  expect(posts).toEqual([]);
  expect(listNotebooks(hub.notes.folder).some((one) => one.path === file)).toBe(false);
  problems = problems.filter((text) => !/500/.test(text));
});

test("a write that the Mac never answers does not hold the next notebook", async ({ page }) => {
  const one = sheetOf(hub.notes, "Silent one"), two = sheetOf(hub.notes, "Silent two", [{ ...RECT, id: "second" }]);
  await go(page, one);
  let asked = 0; await page.route(WRITES, () => { asked++; });
  await tool(page, "ink").click(); await drag(page, [.1, .7], [.3, .72]);
  await expect.poll(() => asked).toBeGreaterThan(0);
  await link(page, hub.read(two.project, two.file));
  await expect(page.getByText("Silent two").filter({ visible: true }).first()).toBeVisible();
  await opened(page);
  // The stroke is on this device: it reaches the disk when the first notebook is opened again.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await link(page, hub.read(one.project, one.file));
  await expect.poll(() => objects(one.folder, one.id).length, FIRST).toBe(2);
  away();
});

test("the notebook, then its whole project, leave the Mac and come back: one bar, few requests, and the strokes arrive", async ({ page }) => {
  const entry = hub.others.Kite, note = sheetOf(entry, "Gone"), store = path.join(note.folder, ".context-room/notebooks/v1/resources", note.id), n = () => objects(note.folder, note.id).length;
  let calls = 0; page.on("request", (request) => { if (/\/api\/notebooks\/(mutate|batch|scene|receipt)/.test(request.url())) calls++; });
  await go(page, note);
  await page.evaluate(() => { window.said = []; const box = document.querySelector("#toast"); new MutationObserver(() => window.said.push(box.textContent)).observe(box, { childList: true, characterData: true, subtree: true }); });
  await tool(page, "ink").click();
  let there = 1;
  for (const place of [store, note.folder]) {
    fs.renameSync(place, place + ".away"); calls = 0;
    try {
      await drag(page, [.1, .1 + there / 5], [.3, .12 + there / 5]);
      await expect(P(page, "conflictBar")).toContainText("This notebook is not on the Mac now. Your changes stay on this device.");
      await expect(P(page, "docMeta")).toContainText("1 change waits for the Mac");
      await page.waitForTimeout(5000);
      expect(calls).toBeLessThan(12);
    } finally { fs.renameSync(place + ".away", place); }
    await expect.poll(n, { timeout: 45_000 }).toBe(++there);
    await expect(P(page, "docMeta")).toContainText("Saved", FIRST);
    await expect(P(page, "conflictBar")).toBeHidden();
  }
  expect(await page.evaluate(() => window.said.filter((text) => text.trim()))).toEqual([]);
  problems = problems.filter((text) => !/40\d|Failed to load resource/.test(text));
});

const review = (note) => hub.read(note.project, note.file, "&review=1");
const over = (page) => page.locator(".note-app.is-over"), inert = (page) => page.evaluate(() => document.querySelector(".app").inert);
/** The copy of the sheet is drawn, with this many objects. */
const copyOf = async (page, title, text) => { const shot = page.locator("figure.note-shot img").last(); await expect(shot).toHaveAttribute("alt", new RegExp(title + ", " + text)); await expect.poll(() => shot.evaluate((image) => image.naturalWidth)).toBeGreaterThan(0); };

test("Back during a correction leaves the sheet, and the correction is still there the next time", async ({ page }) => {
  const note = fileOf(hub.notes, "Back out");
  await page.goto(hub.page(hub.notes.id));
  await expect(page.locator(".project-title")).toBeVisible(FIRST);
  await link(page, review(note));
  await page.getByRole("button", { name: "Correct notebook" }).click();
  await expect(over(page).locator('[data-p="docMeta"]')).toContainText("Your correction");
  await tool(page, "ink").click(); await drag(page, [.1, .1], [.3, .15]);
  await expect(P(page, "docMeta")).toContainText("Your correction");
  await page.goBack();
  await expect(over(page)).toHaveCount(0);
  await expect(page.locator(".project-title")).toBeVisible();
  expect(await inert(page)).toBe(false);
  await expect(page.locator("#toast")).toContainText("Your correction is kept.");
  await link(page, review(note));
  await page.getByRole("button", { name: "Correct notebook" }).click();
  await expect(over(page).locator('[data-p="docMeta"]')).toContainText("Your correction");
  await more(page, "menuObjectsBtn");
  await expect(page.locator(".obj-row")).toHaveCount(2);
  expect(onDisk(note).objects).toHaveLength(1);
});

test("× while the correction opens leaves nothing behind", async ({ page }) => {
  await page.addInitScript(() => {
    const add = EventTarget.prototype.addEventListener, off = EventTarget.prototype.removeEventListener, every = window.setInterval, stop = window.clearInterval;
    window.leaving = new Set(); window.ticks = new Set();
    EventTarget.prototype.addEventListener = function (type, listener, options) { if (this === window && type === "beforeunload") { window.leaving.add(listener); options?.signal && add.call(options.signal, "abort", () => window.leaving.delete(listener)); } return add.call(this, type, listener, options); };
    EventTarget.prototype.removeEventListener = function (type, listener, options) { if (this === window && type === "beforeunload") window.leaving.delete(listener); return off.call(this, type, listener, options); };
    window.setInterval = (...rest) => { const id = every(...rest); window.ticks.add(id); return id; };
    window.clearInterval = (id) => { window.ticks.delete(id); stop(id); };
  });
  const note = fileOf(hub.notes, "Too fast"), left = () => page.evaluate(() => [window.leaving.size, window.ticks.size, document.querySelectorAll(".note-app").length, document.querySelector(".app").inert]);
  await page.goto(review(note));
  const button = page.getByRole("button", { name: "Correct notebook" });
  await expect(button).toBeEnabled(FIRST);
  await copyOf(page, "Too fast", "1 object$");
  const before = await left();
  await page.evaluate(() => { const open = IDBFactory.prototype.open, set = Object.getOwnPropertyDescriptor(IDBRequest.prototype, "onsuccess").set; IDBFactory.prototype.open = function (...rest) { const request = open.apply(this, rest); Object.defineProperty(request, "onsuccess", { set(run) { set.call(request, (event) => setTimeout(() => run.call(request, event), 2000)); } }); return request; }; });
  await button.click();
  await over(page).locator("[data-act=leave], [data-p=closeNotebookBtn]").filter({ visible: true }).first().click();
  await expect(over(page)).toHaveCount(0);
  await page.waitForTimeout(3500);
  expect(await left()).toEqual(before);
});

test("the slow answer of one decision leaves the correction of the next file alone", async ({ page }, info) => {
  const one = fileOf(hub.notes, "Slow one"), two = fileOf(hub.notes, "Slow two");
  await page.goto(review(two)); await correct(page, info, "Slow two"); await copyOf(page, "Slow two", "2 objects$");
  await link(page, review(one)); await copyOf(page, "Slow one", "1 object$");
  let free; const held = new Promise((resolve) => { free = resolve; });
  await page.route(/asset-decision/, async (route) => { await held; await route.continue(); });
  await act(page, "accept").click();
  await link(page, review(two)); await copyOf(page, "Slow two", "2 objects$");
  const answer = page.waitForResponse(/asset-decision/);
  free(); await (await answer).finished();
  await page.waitForTimeout(500);
  await copyOf(page, "Slow two", "2 objects$");
  await expect(act(page, "uncorrect")).toBeVisible();
  expect(onDisk(two).objects).toHaveLength(1);
  await act(page, "accept").click();
  await expect.poll(() => onDisk(two).objects.length).toBe(2);
});

test("« Undo correction » throws the strokes away: the next correction starts from the file", async ({ page }, info) => {
  const note = fileOf(hub.notes, "Start again");
  await page.goto(review(note)); await correct(page, info, "Start again");
  await act(page, "uncorrect").click();
  await copyOf(page, "Start again", "1 object$");
  await page.getByRole("button", { name: "Correct notebook" }).click();
  await expect(over(page).locator('[data-p="docMeta"]')).toContainText("Your correction");
  await more(page, "menuObjectsBtn");
  await expect(page.locator(".obj-row")).toHaveCount(1);
});
