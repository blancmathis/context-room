import fs from "node:fs";
import zlib from "node:zlib";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { syntheticCodex } from "../fixtures/assistant.mjs";
import { juiceHub } from "./juice-hub.mjs";
import { isFault } from "./juice-noise.mjs";

// WebKit answers what a service worker lets through without asking page.route.
test.use({ serviceWorkers: "block" });
// A route that still waits for the Hub when a test ends is not a fault of that test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {})); // a test can have closed its page

// The new page (/?ui=juice): the conversation with Codex about the document that is open. Codex is synthetic, and no microphone is opened.
const text = (title) => "# " + title + "\n\nThe first paragraph is about the **blue** boat.\n\nThe second paragraph is about the red boat.\n\nThe third paragraph is about the green boat.\n" + Array.from({ length: 30 }, (_, i) => "\nStep " + (i + 1) + " says what happens next, in a sentence that is long enough to fill its line on a small screen.\n").join("");
const NAMES = ["talk", "draft", "lost", "unsure", "accept", "reject", "select", "dictate", "mark", "draw", "options", "next-a", "next-b", "tabs", "place", "share", "voice", "audio", "keys", "size", "failed", "again", "leave", "taken", "taken-too", "silent", "late"];
const ROWS = Array.from({ length: 500 }, (_, i) => "Row " + (i + 1) + " of the list").join("\r\n") + "\r\n";
const PAGE = "<!doctype html>\n<html><head><meta charset=\"utf-8\"><title>Harbour page</title></head><body><h1>Harbour page</h1><p>Boats come in at night.</p></body></html>\n";
const before = { ...Object.fromEntries(NAMES.map((name) => ["docs/" + name + ".md", text("The " + name + " page")])), "docs/harbour.html": PAGE, "docs/rows.txt": ROWS };
before["docs/place.md"] += "\n## Moorings\n\nTie two lines.\n\n## Tides\n\nRead the table first.\n";
const codex = syntheticCodex(), mentions = [], heard = { transcribe: async () => ({ text: "Dictated words.", silent: false, speechDetected: true }), synthesize: async (value) => ({ text: value, pcm: Buffer.alloc(4800).toString("base64"), sampleRate: 24000, played: false }) };
let hub, J, W, problems;
test.beforeAll(async () => {
  test.setTimeout(300_000);
  hub = await juiceHub({ assistant: { ...codex, audio: { transcribe: (...all) => heard.transcribe(...all), synthesize: (...all) => heard.synthesize(...all) }, mention: async (value) => { mentions.push(value); return { nativeMention: true }; } },
    reviews: { Journey: { before }, Wharf: { before: { "docs/wait.md": text("The wait page"), "docs/wait-too.md": text("The other page") }, after: { "docs/wait.md": text("The wait page").replace("blue", "white"), "docs/wait-too.md": text("The other page").replace("blue", "white") } } } });
  ({ Journey: J, Wharf: W } = hub.reviews);
});
test.afterAll(async () => { await hub?.close(); });
test.beforeEach(async ({ page }) => { problems = []; await prepare(page); });
// WebKit reports a read that the page left behind, and Chromium warns about the sandbox of the HTML reader; nothing else is let through.
test.afterEach(() => { expect(problems.filter((one) => !/due to access control checks|An iframe which has both allow-scripts and allow-same-origin/.test(one))).toEqual([]); });
/** The browser itself writes a line for each request a test cuts or refuses. */
const expectedCut = () => { problems = problems.filter((one) => !/Failed to load resource|ERR_FAILED|409/.test(one)); };

/** The first request to this address goes to `run`. The route stays: Chromium can lose a request made while Playwright takes a route away (`times: 1`). */
const first = (page, at, run) => { let left = 1; return page.route(at, (route) => left-- > 0 ? run(route) : route.continue()); };

async function prepare(page) {
  page.on("console", (message) => { if (isFault(message)) problems.push(message.text()); });
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("request", (request) => { if (!request.url().startsWith(hub.origin) && !/^(data|blob|about):/.test(request.url())) problems.push("outside: " + request.url()); });
  await page.addInitScript(() => {
    const audio = window.voiceContract = { captures: [], plays: [], microphones: 0 };
    if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => { audio.microphones += 1; throw new Error("no microphone in a test"); };
    window.ContextRoomNativeOwner = {
      active: true, async ensureMicrophone() {}, async audioController() {}, async releaseAudio() {}, async conversationState() {}, async recoverRecordings() { return { recordings: [] }; },
      async startRecording(value) { const recordingId = crypto.randomUUID(); audio.captures.push({ ...value, recordingId }); return { recordingId }; },
      async finishRecording(value) { return { ...value, pcm: btoa("\0".repeat(6400)), sampleRate: 16000 }; },
      async cancelRecording() {}, async acknowledgeRecording() {}, playAudio(value) { return new Promise((resolve) => audio.plays.push({ ...value, resolve })); }, async stopAudio() { audio.plays.at(-1)?.resolve({ played: false }); },
    };
  });
}
const speech = (page, type) => page.evaluate((type) => window.dispatchEvent(new CustomEvent("context-room-native-audio", { detail: { type, recordingId: voiceContract.captures.at(-1).recordingId } })), type);
const captures = (page) => page.evaluate(() => voiceContract.captures.length);
const phone = (info) => info.project.name === "chromium-mobile";
const doc = (name) => "docs/" + name + ".md";
const pane = (page) => page.locator("#convPanel"), pill = (page) => page.locator("#talkPill"), bar = (page) => page.locator("#selectionBar"), field = (page) => page.locator("#composerInput"), log = (page) => page.getByRole("log", { name: "Conversation messages" });
const press = (page, name) => pane(page).getByRole("button", { name, exact: true });
const read = async (page, name, project = J) => { await page.goto(hub.read(project.id, doc(name))); await expect(page.locator(".doc-title")).toBeVisible(); };
const discuss = async (page, name = "Type to the agent") => {
  await page.getByRole("button", { name: "Discuss", exact: true }).filter({ visible: true }).first().click();
  await page.locator("#talkMenu").getByRole("menuitem", { name }).click();
};
const open = async (page, name, project) => { await read(page, name, project); await discuss(page); await expect(pane(page)).toHaveAttribute("data-ready", "true"); await expect(pane(page)).toBeVisible(); };
/** Another document, as a link of the page opens it: nothing is loaded again. */
const follow = (page, name) => page.evaluate((url) => { const link = document.createElement("a"); link.href = url; document.querySelector("#main").append(link); link.click(); link.remove(); }, hub.read(J.id, doc(name)));
const option = async (page, name) => { await press(page, "Conversation options").click(); await page.locator("#convMenu").getByRole("menuitem", { name }).click(); };
/** Sends the message, and gives the turn that Codex received. */
const send = async (page, words) => { const asked = codex.turns.length; await field(page).fill(words); await press(page, "Send").click(); await expect.poll(() => codex.turns.length).toBe(asked + 1); return codex.turns.at(-1); };
const settled = (page, status = "completed") => expect(pane(page)).toHaveAttribute("data-operation", status);
const propose = async (turn, change, title) => {
  const call = (input, callId) => turn.tool("context_room_document", input, { callId, turnId: turn.turnId, signal: new AbortController().signal }), found = await call({ action: "read" }, "read");
  return call({ action: "propose", expectedHash: found.hash, content: change(found.content), title }, "propose");
};
/** Selects these words of the text, as a mouse does: on screen, also in a long part. */
const pick = (page, words, box = "#docProse") => page.evaluate(async ([words, box]) => {
  const walk = document.createTreeWalker(document.querySelector(box), NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) { const at = node.data.indexOf(words); if (at >= 0) { const range = document.createRange(); range.setStart(node, at); range.setEnd(node, at + words.length); node.parentElement.scrollIntoView({ block: "center" }); const view = document.querySelector(".main-scroll");
    // A long text takes its real height once it is on screen: the place is looked at again until it stays.
    for (let still = 0, tries = 0; still < 3 && tries < 40; tries++) { const place = range.getBoundingClientRect(); if (place.top < 120 || place.bottom > innerHeight - 120) { view.scrollTop += place.top - innerHeight / 2; still = 0; } else still++; await new Promise((next) => requestAnimationFrame(() => requestAnimationFrame(next))); }
    getSelection().removeAllRanges(); getSelection().addRange(range); return; } }
  throw new Error("not in the text: " + words);
}, [words, box]);

test("a question, its answer, and the pill of a closed conversation", async ({ page }, info) => {
  const connected = codex.connections();
  await read(page, "talk");
  await expect(pill(page)).toBeHidden();
  await page.getByRole("button", { name: "Discuss", exact: true }).filter({ visible: true }).first().click();
  await expect(page.locator("#talkMenu .menu-item")).toHaveText(["Type to the agent", "Dictate text", "Talk with the agent", "Mark a passage"]);
  await page.getByRole("menuitem", { name: "Type to the agent" }).click();
  await expect(log(page)).toContainText("Ask about this document.");
  if (phone(info)) await expect(pane(page)).toBeFocused(); else await expect(field(page)).toBeFocused();
  await expect(press(page, "Send")).toBeDisabled();
  // Opening the conversation asks nothing of Codex, and opens no microphone.
  expect(codex.connections()).toBe(connected);
  const turn = await send(page, "What does this page say?");
  expect(turn.text).toContain("The first paragraph is about the **blue** boat.");
  await expect(log(page)).toContainText("Codex is reading the document…");
  await expect(press(page, "Stop")).toBeVisible();
  codex.finish("It speaks of **boats**.\n\n- One\n- Two\n\n<img src=x onerror=\"window.hacked=1\"><b>raw</b>");
  await settled(page);
  const answer = pane(page).getByRole("article", { name: "Codex" }).last();
  await expect(answer.locator("strong")).toHaveText("boats", { useInnerText: true });
  await expect(answer.locator("li")).toHaveCount(2);
  await expect(answer).toContainText("<b>raw</b>");
  await expect(answer.locator("img, b")).toHaveCount(0);
  expect(await page.evaluate(() => window.hacked)).toBeUndefined();
  await expect(answer.getByRole("button", { name: "Copy" })).toBeVisible();
  await expect(answer.getByRole("button", { name: "Read aloud" })).toBeVisible();
  await press(page, "Hide conversation").click();
  await expect(pane(page)).toBeHidden();
  await expect(page.locator("#main")).toBeFocused();
  await expect(pill(page)).toHaveText("Conversation");
  await page.reload();
  await pill(page).click();
  await expect(log(page)).toContainText("It speaks of boats.", { useInnerText: true });
  expect(J.disk(doc("talk"))).toBe(before[doc("talk")]);
  expect(await page.evaluate(() => voiceContract.microphones + voiceContract.captures.length)).toBe(0);
});

test("the panel takes the place of the contents, and never covers the text", async ({ page }, info) => {
  await read(page, "place");
  const boxOf = (selector) => page.locator(selector).boundingBox(), noOverflow = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (phone(info)) {
    await discuss(page);
    await expect(pane(page)).toBeVisible();
    const sheet = await boxOf("#convPanel");
    expect([sheet.x, sheet.width]).toEqual([0, 390]);
    expect(sheet.y).toBeGreaterThan(60); expect(Math.round(sheet.y + sheet.height)).toBe(page.viewportSize().height);
    await noOverflow();
    expect(await pane(page).locator("button, textarea").evaluateAll((all) => all.filter((node) => node.offsetParent && (node.offsetHeight < 40 || node.offsetWidth < 40)).map((node) => node.outerHTML.slice(0, 120)))).toEqual([]);
    expect(await field(page).evaluate((node) => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(16);
    return;
  }
  await expect(page.locator(".right-panel")).toBeVisible();
  await discuss(page);
  await expect(pane(page)).toBeVisible();
  // Its name is whole.
  expect(await page.locator("#convTitleBtn .conv-title-text.is-wide").evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
  for (const [width, height, wide] of [[1440, 900, 400], [1180, 820, 370]]) {
    await page.setViewportSize({ width, height });
    const [panel, prose] = [await boxOf("#convPanel"), await boxOf("#docProse")];
    expect(Math.round(panel.width)).toBe(wide); expect(Math.round(panel.x + panel.width)).toBe(width);
    expect(prose.x + prose.width).toBeLessThanOrEqual(panel.x);
    await expect(page.locator(".right-panel")).toBeHidden();
    // « On this page » comes above the text, and Edit goes to the menu when no button has a place.
    await expect(page.locator(".mobile-toc-btn")).toBeVisible();
    const edit = page.locator('#main [data-act="edit"]').filter({ visible: true }), side = page.locator("#sidebar");
    await page.locator('[data-act="more"]').filter({ visible: true }).first().click();
    await expect(page.locator("#moreMenu").getByRole("menuitem", { name: "Edit document" })).toHaveCount(width > 1190 ? 1 : 0);
    await page.keyboard.press("Escape");
    if (width > 1190) await expect(side).toBeInViewport();
    else {
      // On a tablet held sideways, the list of projects leaves its place to the text, and opens from the top bar.
      await expect(edit).toHaveCount(1);
      await expect(side).not.toBeInViewport();
      const top = await boxOf(".mobile-bar"), text = await boxOf("#main");
      expect(Math.round(top.width)).toBe(width - wide); expect(Math.round(text.y)).toBe(Math.round(top.y + top.height)); expect(Math.round(text.y + text.height)).toBe(height);
      await page.locator("#mobileMenuBtn").click();
      await expect(side).toBeInViewport({ ratio: 1 });
      await page.locator("#sidebarBackdrop").click({ position: { x: 500, y: 400 } });
      await expect(side).not.toBeInViewport();
    }
    expect(prose.width).toBeGreaterThan(500);
    await noOverflow();
  }
  await page.setViewportSize({ width: 820, height: 1180 });
  const [panel, main] = [await boxOf("#convPanel"), await boxOf("#main")];
  expect(panel.width).toBe(820); expect(panel.y).toBeGreaterThan(1180 * 0.4); expect(panel.y).toBeLessThan(1180 * 0.5);
  expect(main.y + main.height).toBeLessThanOrEqual(panel.y + 15);
  await noOverflow();
});

test("a draft stays with its document, also after a reload", async ({ page }) => {
  await open(page, "draft");
  await field(page).fill("Keep these words.");
  await press(page, "Hide conversation").click();
  await expect(pill(page)).toBeVisible();
  await page.reload();
  await expect(pill(page)).toBeVisible();
  await pill(page).click();
  await expect(field(page)).toHaveValue("Keep these words.");
});

test("a draft that was never sent is not lost behind an earlier conversation", async ({ page }) => {
  await open(page, "again");
  await send(page, "The first question"); codex.finish("The first answer."); await settled(page);
  await option(page, "New conversation");
  await expect(log(page)).not.toContainText("The first answer.");
  await field(page).fill("Not sent yet.");
  await press(page, "Hide conversation").click();
  await page.reload();
  await pill(page).click();
  await expect(field(page)).toHaveValue("Not sent yet.");
  await expect(log(page)).not.toContainText("The first answer.");
  await option(page, "Earlier conversations");
  await pane(page).locator(".earlier-item", { hasText: "The first question" }).click();
  await expect(log(page)).toContainText("The first answer.");
  await option(page, "Earlier conversations");
  await pane(page).locator(".earlier-item", { hasText: "Not sent" }).click();
  await expect(field(page)).toHaveValue("Not sent yet.");
});

test("a message the Mac did not answer is sent again once, never twice", async ({ page }) => {
  await open(page, "lost");
  const asked = codex.turns.length, ids = [];
  page.on("request", (request) => { if (/\/send$/.test(request.url())) ids.push(request.postDataJSON().requestId); });
  // The Mac takes the message, and its answer is lost on the way.
  await first(page, "**/send", async (route) => { await route.fetch(); await route.abort(); });
  await field(page).fill("Only once, please.");
  await press(page, "Send").click();
  await expect.poll(() => codex.turns.length).toBe(asked + 1);
  // It is in the conversation: nothing is left to send.
  await expect(pane(page).locator(".msg-user:not([data-held])")).toHaveCount(1);
  await expect(press(page, "Send again")).toHaveCount(0);
  await expect(field(page)).toHaveValue("");
  await field(page).fill("Written since.");
  codex.finish("Once."); await settled(page);
  await expect(pane(page).locator(".msg-user")).toHaveCount(1);
  await expect(field(page)).toHaveValue("Written since.");
  expect(ids.length).toBe(1);
  // The message never reached the Mac: it is sent again, under the same name.
  await first(page, "**/send", (route) => route.abort());
  await field(page).fill("Not lost, please.");
  await press(page, "Send").click();
  await expect(log(page)).toContainText("It will not be sent twice.");
  await press(page, "Send again").click();
  await expect.poll(() => codex.turns.length).toBe(asked + 2);
  codex.finish("Twice."); await settled(page);
  await expect(pane(page).locator(".msg-user")).toHaveCount(2);
  expect(ids.length).toBe(3); expect(new Set(ids.slice(1)).size).toBe(1);
  expectedCut();
});

test("a Mac that says nothing after a lost message gives the message back", async ({ page }) => {
  await open(page, "silent");
  const asked = codex.turns.length;
  let lost = false, unanswered = 0;
  // The message does not leave, and the read that follows never ends: a tablet that lost its Wi-Fi.
  await page.route(/\/api\/assistant\/conversations\/[^/?]+$/, (route) => lost && !unanswered ? void (unanswered += 1) : route.continue());
  await first(page, "**/send", (route) => { lost = true; return route.abort(); });
  await field(page).fill("Are you there?");
  await press(page, "Send").click();
  await expect(log(page)).toContainText("It will not be sent twice.", { timeout: 30_000 });
  await press(page, "Send again").click();
  await expect.poll(() => codex.turns.length).toBe(asked + 1);
  codex.finish("Here again."); await settled(page);
  await expect(pane(page).locator(".msg-user")).toHaveCount(1);
  await expect(log(page)).toContainText("Here again.");
  expectedCut();
});

test("a turn nobody is sure of is inspected, not repeated; a failed turn says why", async ({ page }) => {
  await open(page, "unsure");
  const turn = await send(page, "Did this arrive?"), asked = codex.turns.length;
  turn.onEvent({ type: "uncertain", message: "Synthetic loss" });
  await settled(page, "uncertain");
  await expect(log(page)).toContainText("Check the original task before sending again.");
  await field(page).fill("Another one");
  await expect(press(page, "Send")).toBeDisabled();
  codex.provider.inspectOwnedTurn = async () => ({ status: "completed", answer: "It did arrive.", turnId: turn.turnId, failed: false });
  await press(page, "Inspect original task").click();
  await expect(log(page)).toContainText("It did arrive.");
  expect(codex.turns.length).toBe(asked);
  await expect(field(page)).toHaveValue("Another one");
  await open(page, "failed");
  const lost = await send(page, "Will this work?");
  lost.onEvent({ type: "completed", status: "failed", failed: true, message: "Synthetic failure" });
  await settled(page, "failed");
  await expect(pane(page).getByRole("alert")).toBeVisible();
});

for (const verdict of ["accept", "reject"]) test("a proposed change: from its card to the decision, " + verdict, async ({ page }, info) => {
  const file = doc(verdict), was = before[file];
  await open(page, verdict);
  const turn = await send(page, "Make the boat yellow.");
  expect((await propose(turn, (content) => content.replace("blue", "yellow"), "A yellow boat")).accepted).toBe(false);
  codex.finish("I propose one change."); await settled(page);
  const card = pane(page).getByRole("group", { name: "Proposed change" });
  await expect(card).toContainText("A yellow boat");
  await expect(card).toContainText("+1 −1 · waits for your review");
  expect(J.disk(file)).toBe(was);
  await press(page, "Hide conversation").click();
  await expect(pill(page).getByRole("img", { name: "Proposal waiting" })).toBeVisible();
  await pill(page).click();
  await card.getByRole("link", { name: "Enter review →" }).click();
  await expect(page.locator("[data-act=" + verdict + "]").filter({ visible: true }).first()).toBeEnabled();
  // On a wide screen the conversation stays beside the review; on a small one it leaves the place.
  if (phone(info)) { await expect(pane(page)).toBeHidden(); await expect(pill(page)).toBeVisible(); } else await expect(card).toContainText("In review now");
  await page.locator("[data-act=" + verdict + "]").filter({ visible: true }).first().click();
  const said = verdict === "accept" ? "Accepted" : "Rejected";
  await expect.poll(() => J.disk(file)).toBe(verdict === "accept" ? was.replace("blue", "yellow") : was);
  await read(page, verdict);
  await expect(pill(page)).toBeVisible();
  await expect(pill(page).getByRole("img")).toHaveCount(0);
  await pill(page).click();
  await expect(card).toContainText(said);
  await expect(card.getByRole("link")).toHaveCount(0);
});

test("a document that waits for a review says so, and its review can be discussed", async ({ page }) => {
  await open(page, "wait", W);
  const notice = pane(page).locator(".waiting-notice");
  await expect(notice).toContainText("Codex can answer, but it cannot propose an edit until you review this change.");
  const turn = await send(page, "What waits here?");
  expect(turn.text).toContain("white");
  codex.finish("A boat."); await settled(page);
  await press(page, "Hide conversation").click();
  await page.goto(hub.read(W.id, doc("wait"), "&review=1"));
  await expect(page.locator("#reviewProse")).toBeVisible();
  await page.locator("[data-act=more]").filter({ visible: true }).first().click();
  await expect(page.locator("#moreMenu").getByRole("menuitem", { name: "Mark a passage" })).toHaveCount(0);
  await page.locator("#moreMenu").getByRole("menuitem", { name: "Discuss" }).click();
  await expect(log(page)).toContainText("A boat.");
  await expect(notice).toBeVisible();
});

test("a chosen passage goes above the field, then with the message", async ({ page }) => {
  await read(page, "select");
  await pick(page, "second paragraph is about the red boat");
  await expect(bar(page)).toBeVisible();
  await expect(bar(page).getByRole("button")).toHaveText([/^Discuss$/, /^@ Codex/]);
  await bar(page).getByRole("button", { name: "Discuss" }).click();
  const chip = pane(page).locator(".passage-chip");
  await expect(chip).toContainText("Line 5 · second paragraph is about the red boat");
  await press(page, "Remove passage").click();
  await expect(chip).toHaveCount(0);
  await pick(page, "third paragraph is about the green boat");
  await bar(page).getByRole("button", { name: "Discuss" }).click();
  await expect(chip).toContainText("Line 7");
  const turn = await send(page, "Why green?");
  expect(turn.text).toMatch(/points at line/); expect(turn.text).toContain("third paragraph is about the green boat");
  await expect(chip).toHaveCount(0);
  await expect(pane(page).locator(".msg-quote")).toContainText("Line 7");
  codex.finish("Because."); await settled(page);
});

test("« @ Codex » gives the lines to the message being written in Codex", async ({ page }, info) => {
  await read(page, "select");
  const had = mentions.length;
  await pick(page, "second paragraph is about the red boat");
  await bar(page).getByRole("button", { name: "@ Codex" }).click();
  await expect(page.locator("#toast, .toast").filter({ visible: true }).first()).toContainText("Added line 5 to @ Codex message");
  expect(mentions.length).toBe(had + 1);
  expect(mentions.at(-1)).toMatchObject({ displayPath: doc("select"), startLine: 5, endLine: 5, dirty: false, selectedText: "" });
  if (phone(info)) return;
  await pick(page, "third paragraph is about the green boat");
  await expect(bar(page)).toBeVisible();
  await page.keyboard.press("ControlOrMeta+Shift+L");
  await expect.poll(() => mentions.length).toBe(had + 2);
  expect(mentions.at(-1).startLine).toBe(7);
  await page.goto(hub.settings("", "shortcuts"));
  await expect(page.locator("#screen")).toContainText("Send a selection to Codex");
  await expect(page.locator("#screen")).not.toContainText("Works in the classic view");
});

test("dictated words are read again, then added at the end of the document", async ({ page }) => {
  await read(page, "dictate");
  await discuss(page, "Dictate text");
  const box = page.getByRole("region", { name: "Dictation" });
  await expect(box).toContainText("Listening…");
  expect(await captures(page)).toBe(1);
  await box.getByRole("button", { name: "Finish" }).click();
  await expect(box.getByRole("textbox", { name: "Dictated text" })).toHaveValue("Dictated words.");
  expect(J.disk(doc("dictate"))).toBe(before[doc("dictate")]);
  await box.getByRole("textbox").fill("Dictated words, read again.");
  await box.getByRole("button", { name: "Add to the document" }).click();
  await expect(box).toHaveCount(0);
  await expect.poll(() => J.disk(doc("dictate"))).toBe(before[doc("dictate")] + "\nDictated words, read again.\n");
  await expect(page.locator("#docProse")).toContainText("Dictated words, read again.");
  await expect(page.locator(".review-waiting-card")).toHaveCount(0);
});

test("the dictation says that it listens only when the microphone is open", async ({ page }) => {
  await page.addInitScript(() => {
    const owner = window.ContextRoomNativeOwner, start = owner.startRecording, open = new Promise((resolve) => { window.openMicrophone = resolve; });
    owner.startRecording = async (value) => { await open; return start(value); };
  });
  await read(page, "late");
  await discuss(page, "Dictate text");
  const box = page.getByRole("region", { name: "Dictation" });
  await expect(box).toContainText("Opening the microphone…");
  expect(await captures(page)).toBe(0);
  await page.evaluate(() => window.openMicrophone());
  await expect(box).toContainText("Listening…");
  expect(await captures(page)).toBe(1);
  await expect(box.getByRole("button", { name: "Finish" })).toBeFocused();
  await box.getByRole("button", { name: "Finish" }).click();
  await box.getByRole("button", { name: "Discard" }).click();
  await expect(box).toHaveCount(0);
});

test("the words of a dictation are kept when another document opens", async ({ page }) => {
  const box = page.getByRole("region", { name: "Dictation" });
  await read(page, "leave");
  await discuss(page, "Dictate text");
  await expect(box).toContainText("Listening…");
  await follow(page, "next-b");
  await expect(page.locator(".doc-title")).toContainText("next-b");
  await expect(box).toHaveCount(0);
  await expect(page.locator("#toast, .toast").filter({ visible: true }).first()).toContainText("Your dictation is kept.");
  await page.goBack();
  await expect(page.locator(".doc-title")).toContainText("leave");
  await discuss(page, "Dictate text");
  await expect(box.getByRole("textbox", { name: "Dictated text" })).toHaveValue("Dictated words.");
  expect(await captures(page)).toBe(1);
  await box.getByRole("button", { name: "Discard" }).click();
  await expect(box).toHaveCount(0);
  expect(J.disk(doc("leave"))).toBe(before[doc("leave")]);
});

test("a microphone used by another tab: the dictation says so, and takes it when asked", async ({ page, context }) => {
  await read(page, "taken");
  await discuss(page, "Dictate text");
  await expect(page.getByRole("region", { name: "Dictation" })).toContainText("Listening…");
  const other = await context.newPage(), box = other.getByRole("region", { name: "Dictation" }); await prepare(other);
  await read(other, "taken-too");
  await discuss(other, "Dictate text");
  await expect(box).toContainText("Another window uses the microphone.");
  await expect(box.getByRole("button")).toHaveText(["Close", "Take over audio"]);
  await box.getByRole("button", { name: "Take over audio" }).click();
  await expect(box).toContainText("Listening…");
  await box.getByRole("button", { name: "Finish" }).click();
  await expect(box.getByRole("textbox", { name: "Dictated text" })).toHaveValue("Dictated words.");
  await other.close();
  expectedCut();
});

test("a passage of a plain text is found by its own line", async ({ page }) => {
  await page.goto(hub.read(J.id, "docs/rows.txt"));
  await expect(page.locator(".doc-title")).toBeVisible();
  await page.getByRole("button", { name: "Discuss", exact: true }).filter({ visible: true }).first().click();
  await expect(page.locator("#talkMenu .menu-item")).toHaveText(["Type to the agent", "Dictate text", "Talk with the agent"]);
  await page.keyboard.press("Escape");
  await pick(page, "Row 321 of the list");
  await bar(page).getByRole("button", { name: "Discuss" }).click();
  await expect(pane(page).locator(".passage-chip")).toContainText("Line 321 · Row 321 of the list");
  const turn = await send(page, "Which row?");
  expect(turn.text).toContain("Row 321 of the list");
  codex.finish("That one."); await settled(page);
  await expect(pane(page).locator(".msg-quote")).toContainText("Line 321");
});

test("the bar of a selection comes back when the page stops moving, and not after Escape", async ({ page }, info) => {
  await page.goto(hub.read(J.id, "docs/rows.txt"));
  await expect(page.locator(".doc-title")).toBeVisible();
  await pick(page, "Row 321 of the list");
  await expect(bar(page)).toBeVisible();
  const move = (by) => page.locator(".main-scroll").evaluate((node, by) => node.scrollBy(0, by), by);
  await bar(page).evaluate((node) => { window.gone = 0; new MutationObserver(() => { if (node.hidden) window.gone++; }).observe(node, { attributeFilter: ["hidden"] }); });
  await move(60);
  if (!phone(info)) await expect.poll(() => page.evaluate(() => window.gone)).toBeGreaterThan(0);
  await expect(bar(page)).toBeVisible();
  await move(3000);
  await expect(bar(page)).toBeHidden();
  await move(-3000);
  await expect(bar(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bar(page)).toBeHidden();
  await move(60);
  // The browser can tell the same selection again: it stays closed.
  await page.evaluate(() => document.dispatchEvent(new Event("selectionchange")));
  await page.waitForTimeout(600);
  await expect(bar(page)).toBeHidden();
  // Another passage has its bar.
  await pick(page, "Row 322 of the list");
  await expect(bar(page)).toBeVisible();
});

test("a marked passage opens a conversation of its own, and × comes back", async ({ page }) => {
  await open(page, "mark");
  await send(page, "First, a question."); codex.finish("First, an answer."); await settled(page);
  await press(page, "Hide conversation").click();
  await discuss(page, "Mark a passage");
  const marking = page.getByRole("toolbar", { name: "Marking" });
  await expect(marking.getByRole("button", { name: "Discuss lines" })).toBeDisabled();
  await page.locator('#docProse [data-line-number="5"]').click();
  await expect(page.locator('#docProse [data-line-number="5"]')).toHaveClass(/is-highlighted/);
  await marking.getByRole("button", { name: "Discuss line 5" }).click();
  await expect(marking).toHaveCount(0);
  await expect(pane(page).locator(".passage-chip")).toContainText("Line 5");
  await expect(log(page)).not.toContainText("First, an answer.");
  const turn = await send(page, "And this one?");
  expect(turn.text).toContain("The second paragraph is about the red boat.");
  codex.finish("It is red."); await settled(page);
  await press(page, "Remove passage").click();
  await expect(log(page)).toContainText("First, an answer.");
  await option(page, "Earlier conversations");
  await pane(page).locator(".earlier-item", { hasText: "And this one?" }).click();
  await expect(log(page)).toContainText("It is red.");
});

test("a mark drawn with the mouse goes to Codex as a picture of the lines", async ({ page }, info) => {
  test.skip(phone(info), "a finger scrolls");
  await read(page, "draw");
  await discuss(page, "Mark a passage");
  const row = await page.locator('#docProse [data-line-number="7"]').boundingBox();
  await page.mouse.move(row.x + 10, row.y + 6); await page.mouse.down(); await page.mouse.move(row.x + 160, row.y + 12, { steps: 8 }); await page.mouse.up();
  await expect(page.locator(".mark-svg path")).toHaveCount(1);
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(page.locator(".mark-svg path")).toHaveCount(0);
  await page.mouse.move(row.x + 10, row.y + 6); await page.mouse.down(); await page.mouse.move(row.x + 160, row.y + 12, { steps: 8 }); await page.mouse.up();
  const made = page.waitForRequest((request) => request.method() === "POST" && /\/api\/assistant\/conversations$/.test(request.url()) && Boolean(request.postDataJSON()?.source?.annotation));
  await page.getByRole("button", { name: "Discuss line 7" }).click();
  const { source } = (await made).postDataJSON();
  expect(source.annotation.image).toMatch(/^data:image\/(png|jpeg);base64,/);
  expect(source.selection.text).toContain("green boat");
  await expect(pane(page).locator(".passage-chip")).toContainText("Line 7");
  await expect(page.locator(".mark-svg")).toHaveCount(0);
  await discuss(page, "Mark a passage");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("toolbar", { name: "Marking" })).toHaveCount(0);
});

test("the options: another conversation, the model, the tasks of this Mac, the sketch", async ({ page }) => {
  await open(page, "options");
  await send(page, "An old question"); codex.finish("An old answer."); await settled(page);
  await press(page, "Conversation options").click();
  await expect(page.locator("#convMenu .menu-item")).toHaveText(["New conversation", "Earlier conversations", "Model…", "Codex tasks on this Mac", "Share a live view", "Sketch sheet"]);
  await page.locator("#convMenu").getByRole("menuitem", { name: "New conversation" }).click();
  await expect(log(page)).not.toContainText("An old answer.");
  await option(page, "Earlier conversations");
  await pane(page).locator(".earlier-item", { hasText: "An old question" }).click();
  await expect(log(page)).toContainText("An old answer.");
  await option(page, "Model…");
  const model = page.getByRole("dialog", { name: "Model" });
  await expect(model.getByLabel("Model", { exact: true })).toContainText("Synthetic plain model");
  await model.getByLabel("Model", { exact: true }).selectOption("synthetic-plain");
  await expect(model.getByRole("switch", { name: "Fast" })).toBeDisabled();
  await model.getByRole("button", { name: "Done" }).click();
  await expect(model).toHaveCount(0);
  await send(page, "With another model"); expect(codex.turns.at(-1).model).toBe("synthetic-plain"); codex.finish(); await settled(page);
  await option(page, "Codex tasks on this Mac");
  await expect(pane(page)).toContainText("Plan the <b>import</b>");
  await press(page, "← Back").click();
  await option(page, "Sketch sheet");
  await expect(pane(page).locator("canvas").first()).toBeVisible();
});

test("sharing a live view stops when the conversation is closed", async ({ page }) => {
  await open(page, "share");
  await option(page, "Share a live view");
  await expect(pane(page)).toContainText("Sharing this source · waiting for Codex to read it.");
  await press(page, "Hide conversation").click();
  await discuss(page);
  await expect(pane(page).locator(".composer-box")).toBeVisible();
  await expect(pane(page)).not.toContainText("Sharing this source");
  await press(page, "Conversation options").click();
  await expect(page.locator("#convMenu")).toContainText("Share a live view");
});

test("another document during an answer: each conversation keeps its own", async ({ page }) => {
  await open(page, "next-a");
  await send(page, "A long question");
  await page.goto(hub.read(J.id, doc("next-b"))); await expect(page.locator(".doc-title")).toContainText("next-b");
  await page.goBack(); await expect(page.locator(".doc-title")).toContainText("next-a");
  await expect(pill(page)).toHaveText("Codex is working");
  await pill(page).click();
  await expect(log(page)).toContainText("Codex is reading the document…");
  // The next document, without a reload: the panel follows it, and the answer stays where it was asked.
  await follow(page, "next-b");
  await expect(page.locator(".doc-title")).toContainText("next-b");
  await expect(log(page)).toContainText("Ask about this document.");
  await expect(page.locator(".conv-panel")).toHaveCount(1);
  codex.finish("The answer about the first page.");
  await page.waitForTimeout(800);
  await expect(log(page)).not.toContainText("The answer about the first page.");
  await page.goBack();
  await expect(page.locator(".doc-title")).toContainText("next-a");
  if (await pill(page).isVisible()) await pill(page).click();
  await expect(log(page)).toContainText("The answer about the first page.");
});

test("two tabs show the same conversation, and one message is one turn", async ({ page, context }) => {
  const other = await context.newPage(); await prepare(other);
  await open(page, "tabs");
  const asked = codex.turns.length;
  await send(page, "From the first tab");
  await open(other, "tabs");
  await expect(log(other)).toContainText("From the first tab");
  await expect(press(other, "Stop")).toBeVisible();
  codex.finish("For both tabs.");
  for (const one of [page, other]) await expect(log(one)).toContainText("For both tabs.");
  expect(codex.turns.length).toBe(asked + 1);
  await other.close();
});

test("a voice conversation listens only after a press, and stops with the panel", async ({ page }) => {
  await open(page, "voice");
  await page.waitForTimeout(700);
  expect(await captures(page)).toBe(0);
  await press(page, "Voice").click();
  await expect(pane(page)).toContainText("Listening…");
  await expect.poll(() => captures(page)).toBeGreaterThan(0);
  const asked = codex.turns.length;
  await speech(page, "speech-start"); await speech(page, "speech-end");
  await expect.poll(() => codex.turns.length).toBe(asked + 1);
  await expect(log(page)).toContainText("Dictated words.");
  await expect(pane(page)).toContainText("Codex is answering…");
  codex.finish("A spoken answer.");
  await page.waitForFunction(() => voiceContract.plays.length === 1);
  await press(page, "Hide conversation").click();
  await expect(pane(page)).toBeHidden();
  const taken = await captures(page);
  await page.waitForTimeout(800);
  expect(await captures(page)).toBe(taken);
  await pill(page).click();
  await expect(press(page, "Voice")).toBeEnabled();
  await expect(pane(page)).not.toContainText("Listening…");
});

test("the microphone of the field, and audio taken by another tab", async ({ page, context }) => {
  await open(page, "audio");
  await press(page, "Dictate into field").click();
  await expect(press(page, "Finish dictation")).toBeVisible();
  const other = await context.newPage(); await prepare(other);
  await open(other, "tabs");
  await press(other, "Dictate into field").click();
  await expect(press(other, "Take over audio")).toBeVisible();
  await other.close();
  await press(page, "Finish dictation").click();
  await expect(field(page)).toHaveValue("Dictated words.");
  expectedCut();
});

test("an HTML page is discussed without dictation or marks", async ({ page }) => {
  await page.goto(hub.read(J.id, "docs/harbour.html"));
  await page.getByRole("button", { name: "Discuss", exact: true }).filter({ visible: true }).first().click();
  await expect(page.locator("#talkMenu .menu-item")).toHaveText(["Type to the agent", "Talk with the agent"]);
  await page.getByRole("menuitem", { name: "Type to the agent" }).click();
  await expect(pane(page)).toHaveAttribute("data-ready", "true");
  const turn = await send(page, "What is this page?");
  expect(turn.text).toContain("Boats come in at night.");
  codex.finish("A harbour."); await settled(page);
  await expect(page.locator(".page-surface")).toBeVisible();
});

test("with the keyboard only, and what a screen reader gets", async ({ page }, info) => {
  test.skip(phone(info), "keyboard");
  await read(page, "keys");
  await page.getByRole("button", { name: "Discuss", exact: true }).filter({ visible: true }).first().focus();
  await page.keyboard.press("Enter");
  const menu = page.locator("#talkMenu");
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem").nth(1)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Discuss", exact: true }).filter({ visible: true }).first()).toBeFocused();
  await page.keyboard.press("Enter"); await expect(menu.getByRole("menuitem").first()).toBeFocused(); await page.keyboard.press("Enter");
  await expect(field(page)).toBeFocused();
  await page.keyboard.type("One line"); await page.keyboard.press("Shift+Enter"); await page.keyboard.type("two lines");
  await expect(field(page)).toHaveValue("One line\ntwo lines");
  const asked = codex.turns.length;
  await page.keyboard.press("Enter");
  await expect.poll(() => codex.turns.length).toBe(asked + 1);
  await expect(log(page)).toHaveAttribute("aria-busy", "true");
  codex.finish("Read me."); await settled(page);
  await expect(log(page)).toHaveAttribute("aria-busy", "false");
  await expect(page.getByRole("complementary", { name: "Conversation" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(pane(page)).toBeHidden();
  await expect(page.locator("#main")).toBeFocused();
});

for (const theme of ["dark", "light"]) test("contrast and names, " + theme, async ({ page }) => {
  await page.emulateMedia({ colorScheme: theme });
  await open(page, "size");
  const clean = async () => { await page.waitForTimeout(300); expect((await new AxeBuilder({ page }).include("#convPanel").analyze()).violations.map((one) => one.id + " " + one.nodes.map((node) => node.target).join(" | "))).toEqual([]); };
  await clean();
  await send(page, "Say something " + theme); codex.finish("A line with a [link](talk.md) and `code`.\n\n> A quote"); await settled(page);
  await clean();
  await option(page, "Earlier conversations"); await clean();
  await press(page, "← Back").click();
  await option(page, "Model…");
  await expect(page.getByRole("dialog", { name: "Model" })).toBeVisible();
  expect((await new AxeBuilder({ page }).include(".conv-model").analyze()).violations.map((one) => one.id)).toEqual([]);
});

test("@perf the conversation is loaded only when it is opened", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "measured once");
  const sizes = new Map();
  page.on("response", async (response) => { const { pathname } = new URL(response.url()); if (/\.(css|m?js)$/.test(pathname)) { const body = await response.body().catch(() => null); if (body) sizes.set(pathname.split("/").pop(), zlib.brotliCompressSync(body).length); } });
  await read(page, "size");
  await page.waitForTimeout(500);
  const first = new Set(sizes.keys());
  expect(first.has("parler.js")).toBe(true);
  expect([...first].filter((name) => /^(conversation|dictee|marquer|assistant)/.test(name))).toEqual([]);
  await discuss(page); await expect(pane(page)).toHaveAttribute("data-ready", "true");
  await page.waitForTimeout(500);
  const added = [...sizes].filter(([name]) => !first.has(name) && name !== "sounds.mjs"), sum = (kind) => added.filter(([name]) => kind.test(name)).reduce((all, [, size]) => all + size, 0);
  console.log("juice conversation sizes (brotli)", "parler.js", sizes.get("parler.js"), JSON.stringify(added), "js", sum(/js$/), "css", sum(/css$/));
  expect(sizes.get("parler.js")).toBeLessThan(6_500);
  expect(sum(/\.css$/)).toBeLessThan(5_000);
  expect(sum(/js$/)).toBeLessThan(60_000);
  expect(sizes.has("app.mjs")).toBe(false);
});
