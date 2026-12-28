import zlib from "node:zlib";
import { test, expect } from "@playwright/test";
import { juiceHub } from "./juice-hub.mjs";
import { isFault } from "./juice-noise.mjs";
import { SYNC_CHANGE } from "./juice-pages.mjs";

// WebKit answers what a service worker lets through without asking page.route.
test.use({ serviceWorkers: "block" });
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {}));

// The speed of the new page, told by what it waits for and by how often it asks, never by a clock.
const PLAN = "# Release plan\n\nThe team ships every second week.\n", NEXT = PLAN.replace("second", "single");
let hub;
test.beforeAll(async () => { test.setTimeout(300_000); hub = await juiceHub({ decisions: true, reviews: { Maple: { before: { "docs/plan.md": PLAN }, after: { "docs/plan.md": NEXT } }, Cedar: { before: { "docs/plan.md": PLAN }, after: { "docs/plan.md": NEXT } } } }); });
test.afterAll(async () => { await hub?.close(); });

let problems;
test.beforeEach(async ({ page }, info) => {
  problems = [];
  test.skip(info.project.name === "chromium-mobile", "the same code, and a pointer");
  page.on("console", (message) => { if (isFault(message)) problems.push(message.text()); });
  page.on("pageerror", (error) => problems.push(String(error)));
});
test.afterEach(() => { expect(problems.filter((text) => !/due to access control checks/.test(text))).toEqual([]); });

/** Holds the answers of these addresses until `open()`. */
async function gate(page, match) {
  let open; const wait = new Promise((done) => { open = done; }), asked = [];
  await page.route(match, async (route) => { asked.push(route.request().url()); await wait; await route.continue().catch(() => {}); });
  return { open, asked };
}
const HUB = (url) => url.pathname === "/api/context-hub", LISTS = /\/api\/context-hub\/project-(docs|agents|tools|page)\?/;
const stored = (page) => page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.startsWith("context-room:known:"))));
/** A project opened once, and its lists kept. */
async function visit(page, url, title) {
  await page.goto(url);
  await expect(page.locator(".project-title")).toHaveText(title);
  await expect.poll(async () => Object.keys(await stored(page)).join(), { timeout: 30_000 }).toMatch(/known:1:hub.*/);
}

test("after a reload, the last known lists are on screen before the Hub has answered", async ({ page }) => {
  await visit(page, hub.page(hub.atlas.id), "Atlas");
  await expect(page.locator(".doc-row").first()).toBeVisible();
  await expect.poll(async () => Object.keys(await stored(page)).some((key) => key.endsWith("docs " + hub.atlas.id)), { timeout: 30_000 }).toBe(true);
  const rows = await page.locator(".doc-row").count(), hubGate = await gate(page, HUB), lists = await gate(page, LISTS);
  await page.reload();
  await expect(page.locator(".project-title")).toHaveText("Atlas");
  await expect(page.locator(".doc-row")).toHaveCount(rows);
  expect(hubGate.asked.length).toBe(1);
  hubGate.open(); lists.open();
  await expect(page.locator(".doc-row")).toHaveCount(rows);
});

test("the kept lists hold names and states, never the text of a document", async ({ page }) => {
  await page.route(HUB, async (route) => { const answer = await route.fetch(), body = await answer.json(); body.items[0].description = "Why the agent wrote this proposal"; await route.fulfill({ response: answer, json: body }); });
  await visit(page, hub.page(hub.atlas.id), "Atlas");
  await page.goto(hub.read(hub.atlas.id, "docs/engineering/offline-sync.md"));
  await expect(page.locator("#docProse")).toContainText(SYNC_CHANGE[0]);
  await page.goto(hub.read(hub.reviews.Maple.id, "docs/plan.md", "&review=1"));
  await expect(page.locator(".diff-passage")).toHaveCount(1);
  await page.goto(hub.page(""));
  await page.waitForTimeout(2000);
  const all = Object.values(await stored(page)).join("\n");
  expect(all).toContain("How offline sync works");
  for (const text of [SYNC_CHANGE[0], SYNC_CHANGE[1], "The team ships every", "must never do", "Read docs/ first", "Why the agent wrote"]) expect(all).not.toContain(text);
});

test("a linked device keeps no list", async ({ page }) => {
  // What the Hub writes at the top of the page it gives to a linked device.
  await page.route((url) => url.pathname === "/", async (route) => { const answer = await route.fetch(), body = await answer.text(); await route.fulfill({ response: answer, body: body.replace("<head>", '<head><meta name="context-room-browser-device" content="tablet">') }); });
  await page.goto(hub.page(hub.atlas.id));
  await expect(page.locator(".doc-row").first()).toBeVisible();
  await page.waitForTimeout(2000);
  expect(await stored(page)).toEqual({});
  // This device was never linked: the browser writes a line when the Hub says so.
  problems = problems.filter((text) => !/404/.test(text));
});

test("a decision waits for the answer of now: its button does nothing on a list of the last visit", async ({ page }) => {
  const trust = page.locator("[data-act=trust]"), dialog = page.locator(".modal-window");
  await visit(page, hub.page(hub.beacon.id), "Beacon");
  await expect(trust).toBeEnabled();
  await page.waitForTimeout(1800);
  const held = await gate(page, HUB);
  await page.reload();
  await expect(trust).toBeVisible();
  await expect(trust).toBeDisabled();
  await trust.dispatchEvent("click");
  await expect(dialog.filter({ visible: true })).toHaveCount(0);
  held.open();
  await expect(trust).toBeEnabled();
});

/** The answer of the Hub, changed by `change`; after `hold()` it waits for the function that `hold` gives. */
async function hubSays(page, change) {
  let wait = null;
  await page.route(HUB, async (route) => { await wait; const answer = await route.fetch(), body = await answer.json(), more = change(body); await route.fulfill({ response: answer, json: body, ...more }).catch(() => {}); });
  return { hold() { let open; wait = new Promise((done) => { open = done; }); return () => { wait = null; open(); }; } };
}
const shifts = (page) => page.addInitScript(() => { window.moves = []; new PerformanceObserver((list) => { for (const one of list.getEntries()) window.moves.push([Math.round(one.startTime), one.value, one.sources.map((s) => s.node?.className || s.node?.nodeName).join()]); }).observe({ type: "layout-shift", buffered: true }); });

test("a list of the last visit never says that all is reviewed: these words wait for the Hub, and nothing moves when they come", async ({ page }) => {
  await shifts(page);
  const says = await hubSays(page, (body) => { body.items = []; body.workingDrafts = []; body.repositoryErrors = []; for (const p of body.projects) { p.localReviewCount = 0; p.localReviews = []; for (const t of p.worktrees || []) Object.assign(t, { localReviewCount: 0, trustOffered: false, watchRemovals: [] }); } });
  for (const [url, ready, words] of [[hub.page(""), ".home-inner", ["All changes reviewed"]], [hub.list, ".queue-title", ["Nothing waits for you", "All changes reviewed"]], [hub.page(hub.others.Kite.id), ".doc-row", ["Nothing to review"]]]) {
    await page.goto(url);
    for (const text of words) await expect(page.getByText(text)).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(4000);
    const open = says.hold();
    await page.reload();
    await expect(page.locator(ready).first()).toBeVisible();
    await page.waitForTimeout(500);
    for (const text of words) await expect(page.getByText(text)).toBeHidden();
    expect(await page.locator("#main").innerText()).not.toMatch(/All changes reviewed|Nothing (waits|to review)|no new change/);
    const before = await page.evaluate(() => window.moves.length);
    open();
    for (const text of words) await expect(page.getByText(text)).toBeVisible();
    await page.waitForTimeout(500);
    expect((await page.evaluate(() => window.moves)).slice(before), url).toEqual([]);
  }
});

test("Awaiting review on a list of the last visit: the counts are there, every gesture that decides looks and is inactive", async ({ page }) => {
  await visit(page, hub.page(hub.atlas.id), "Atlas");
  await page.goto(hub.list);
  const rows = page.locator(".review-item-row"), looks = (at) => at.evaluateAll((list) => list.filter((one) => one.checkVisibility()).map((one) => [one.disabled, getComputedStyle(one).opacity].join()));
  await expect(page.locator("[data-removal]").first()).toBeEnabled({ timeout: 30_000 });
  await page.waitForTimeout(3500);
  const n = await rows.count(), held = await gate(page, HUB), inactive = async (at) => { const all = await looks(at); expect(all.length).toBeGreaterThan(0); expect(new Set(all)).toEqual(new Set(["true,0.45"])); };
  await page.reload();
  await expect(rows).toHaveCount(n);
  await expect(page.locator(".pending-count-pill").first()).toBeVisible();
  await inactive(page.locator("[data-removal]"));
  // Drawn again by hand, or in the bar of the choice: the same.
  await page.locator('[data-act="options"]').first().click();
  await inactive(page.locator("#reviewMenu button"));
  await page.keyboard.press("Escape");
  await page.locator("#selectBtn").click();
  await rows.last().click();
  await inactive(page.locator("[data-removal]"));
  await expect(page.locator("#selectBar")).toContainText("1 selected");
  await inactive(page.locator('#selectBar :is([data-act="accept"], [data-act="reject"], [data-act="snooze"])'));
  held.open();
  await expect(page.locator('#selectBar [data-act="accept"]')).toBeEnabled();
  for (const at of ["[data-removal]", "#selectBar button"]) expect(new Set(await looks(page.locator(at)))).toEqual(new Set(["false,1"]));
});

test("a list of the last visit that is not confirmed after a second is said to be checked, until the Hub answers", async ({ page }) => {
  await visit(page, hub.page(hub.atlas.id), "Atlas");
  const held = await gate(page, HUB), line = page.locator("#offlineLine");
  await page.reload();
  await expect(page.locator(".project-title")).toHaveText("Atlas");
  await expect(line).toHaveText("Checking…", { timeout: 3000 });
  await expect(line).toBeVisible();
  // The live events answer meanwhile: the list is still not confirmed.
  await page.waitForTimeout(1500);
  await expect(line).toBeVisible();
  held.open();
  await expect(line).toBeHidden();
});

test("a kept list that is damaged, or that has another form, is dropped: the page is never empty", async ({ page }) => {
  await visit(page, hub.page(hub.atlas.id), "Atlas");
  const keys = async () => Object.keys(await stored(page)).filter((key) => /:(hub|docs .*|order .*|agents .*|notes .*|pins .*)$/.test(key));
  await expect.poll(async () => (await keys()).length, { timeout: 30_000 }).toBeGreaterThanOrEqual(4);
  for (const junk of ['{"x":1}', "[null]", '{"projects":[null],"items":[null]}', "{broken", "5"]) {
    const names = await keys();
    // Written once the page is gone: it writes its own lists when it leaves.
    await page.goto(hub.origin + "/assets/ui/juice/commun.css");
    await page.evaluate(([list, text]) => { for (const key of list) localStorage.setItem(key, text); localStorage.setItem("context-room:known:1:", text); }, [names, junk]);
    await page.goto(hub.page(hub.atlas.id));
    await expect(page.locator(".doc-row").first()).toBeVisible();
    await expect(page.locator("#sidebar")).toContainText("Atlas");
    await expect.poll(async () => { const now = await stored(page); return !Object.values(now).includes(junk) && Object.keys(now).some((key) => /:docs /.test(key)); }, { timeout: 30_000 }).toBe(true);
  }
});

test("a project that is hidden or removed leaves no kept list", async ({ page }) => {
  const { Pine, Tide } = hub.others, kept = async (id) => Object.keys(await stored(page)).filter((key) => key.includes(id)).length;
  for (const [one, title] of [[Pine, "Pine"], [Tide, "Tide"]]) {
    await visit(page, hub.page(one.id), title);
    await expect.poll(() => kept(one.id), { timeout: 30_000 }).toBeGreaterThanOrEqual(3);
  }
  await hubSays(page, (body) => { const pine = body.projects.find((p) => p.id === Pine.id); (body.attention ||= {}).hiddenProjects = [pine.projectKey || "local:" + pine.id]; body.projects = body.projects.filter((p) => p.id !== Tide.id); });
  await page.goto(hub.page(""));
  await expect.poll(async () => [await kept(Pine.id), await kept(Tide.id)], { timeout: 30_000 }).toEqual([0, 0]);
  expect(await kept("hub")).toBe(1);
});

test("another Hub answers at the same address: the lists of the first one are erased, and the page is drawn again", async ({ page }) => {
  await visit(page, hub.page(hub.atlas.id), "Atlas");
  await expect.poll(async () => Object.keys(await stored(page)).some((key) => key.endsWith("docs " + hub.atlas.id)), { timeout: 30_000 }).toBe(true);
  await page.goto(hub.page(""));
  await page.waitForTimeout(2500);
  // The other Hub: its own number on every answer, and one project.
  await page.route(/\/api\/(?!runtime-events)/, async (route) => {
    const headers = await route.request().allHeaders(); delete headers["x-context-room-project"];
    const answer = await route.fetch({ headers }).catch(() => null);
    await (answer ? route.fulfill({ response: answer, headers: { ...answer.headers(), "x-context-room-project": "another-hub" } }) : route.abort()).catch(() => {});
  });
  const says = await hubSays(page, (body) => { body.projects = body.projects.filter((p) => p.id === hub.others.Kite.id); body.items = []; return { headers: { "content-type": "application/json", "x-context-room-project": "another-hub" } }; }), open = says.hold();
  await page.route((url) => url.pathname === "/api/settings", (route) => route.abort());
  let loads = 0; page.on("load", () => { loads++; });
  await page.reload();
  await expect(page.locator("#sidebar")).toContainText("Atlas");
  open();
  await expect(page.locator("#sidebar")).not.toContainText("Atlas");
  await expect(page.locator("#sidebar")).toContainText("Kite");
  await expect.poll(() => loads).toBe(2);
  await page.waitForTimeout(3000);
  expect(loads).toBe(2);
  expect(Object.entries(await stored(page)).flat().join("\n")).not.toContain("Atlas");
  problems = [];
});

test("two parts of the page that need the same list ask for it once", async ({ page }) => {
  const asked = [];
  // No news from the Hub here: a file that changes is a reason to ask again.
  await page.route("**/api/runtime-events**", () => {});
  page.on("request", (request) => { const url = new URL(request.url()); if (LISTS.test(url.pathname + "?") && url.searchParams.get("projectId") === hub.others.Forma.id) asked.push(url.pathname.split("-").pop() + (url.searchParams.get("provider") || "")); });
  await page.goto(hub.agents(hub.others.Forma.id));
  await expect.poll(() => new Set(asked).size, { timeout: 30_000 }).toBeGreaterThanOrEqual(3);
  await page.waitForLoadState("networkidle");
  expect(asked.filter((name, i) => name !== "docs" && asked.indexOf(name) !== i)).toEqual([]);
});

test("the text of a review does not wait for the queue, and nothing is decided before the queue answers", async ({ page }) => {
  const queue = await gate(page, /\/api\/docqa(\?|$)/), accept = page.locator('[data-act="accept"]').filter({ visible: true }).first();
  const sent = []; page.on("request", (request) => { if (request.method() === "POST" && /save-reviewed|review-baseline|docqa\/review$/.test(new URL(request.url()).pathname)) sent.push(request.url()); });
  await page.goto(hub.read(hub.reviews.Maple.id, "docs/plan.md", "&review=1"));
  await expect(page.locator(".diff-passage")).toHaveCount(1);
  await expect(page.locator("#reviewProse")).toContainText("every single week");
  await expect.poll(() => queue.asked.length).toBe(1);
  await page.waitForTimeout(500);
  await expect(accept).toBeDisabled();
  await page.keyboard.press("a");
  queue.open();
  await expect(accept).toBeEnabled({ timeout: 30_000 });
  await expect(page.locator(".diff-passage")).toHaveCount(1);
  expect(sent).toEqual([]);
});

test("a file under review opened again shows its text at once, and waits for the disk before a decision", async ({ page }) => {
  const url = hub.read(hub.reviews.Cedar.id, "docs/plan.md", "&review=1"), accept = page.locator('[data-act="accept"]').filter({ visible: true }).first();
  await page.goto(hub.page(hub.reviews.Cedar.id));
  await page.evaluate((to) => { const link = document.createElement("a"); link.href = to; link.textContent = "review"; document.querySelector("#screen").append(link); link.click(); }, url);
  await expect(accept).toBeEnabled({ timeout: 30_000 });
  await page.goBack();
  await expect(page.locator("#reviewProse")).toHaveCount(0);
  hub.reviews.Cedar.put("docs/plan.md", PLAN.replace("second", "third"));
  const disk = await gate(page, /\/api\/(file|docqa|file\/diff|review-baseline|context-hub\/document-inspect)(\?|$)/);
  await page.goForward();
  await expect(page.locator("#reviewProse")).toContainText("every single week");
  await page.waitForTimeout(500);
  await expect(accept).toBeDisabled();
  disk.open();
  // The file changed meanwhile: only its text of now can be accepted.
  await expect(page.locator("#reviewProse")).toContainText("every third week", { timeout: 30_000 });
  await expect(accept).toBeEnabled({ timeout: 30_000 });
});

test("a project under the pointer is read ahead, two requests at most, and a click elsewhere stops them", async ({ page }) => {
  const link = (id) => page.locator('a[href*="project=' + encodeURIComponent(id) + '"]').filter({ visible: true }).first(), { Kite, Meridian } = hub.others;
  // Held from the start, and a hand on the page all the time: what is read when nobody touches it does not begin.
  const held = await gate(page, (url) => LISTS.test(url.pathname + "?") && url.searchParams.get("projectId") === Kite.id), stopped = [];
  await page.addInitScript(() => setInterval(() => document.querySelector(".main-scroll")?.dispatchEvent(new WheelEvent("wheel")), 200));
  await page.goto(hub.page(""));
  await expect(link(Kite.id)).toBeVisible();
  // Reading in advance starts when the page is complete, with « Go to ».
  await expect.poll(() => page.evaluate(() => Boolean(document.querySelector("#goto").shadowRoot)), { timeout: 30_000 }).toBe(true);
  await page.waitForTimeout(300);
  expect(held.asked).toEqual([]);
  // The hand is on the side bar already: from there to a link the browser says nothing outside the side bar.
  await page.locator("#sidebar .brand").hover();
  page.on("requestfailed", (request) => { if (request.url().includes(encodeURIComponent(Kite.id))) stopped.push(request.url()); });
  await link(Kite.id).hover();
  await expect.poll(() => held.asked.length).toBe(2);
  await page.waitForTimeout(500);
  expect(held.asked.length).toBe(2);
  await link(Meridian.id).click();
  await expect(page.locator(".project-title")).toHaveText("Meridian");
  await expect(page.locator(".doc-row").first()).toBeVisible();
  await expect.poll(() => stopped.length).toBe(2);
  expect(held.asked.length).toBe(2);
  held.open();
});

test("where the agent files are slow to read, they are never asked in advance: a click would wait behind them", async ({ page }) => {
  const asked = [], { Kite } = hub.others;
  await page.route("**/project-agents?**", async (route) => { asked.push(new URL(route.request().url()).searchParams.get("projectId")); await new Promise((done) => setTimeout(done, 500)); await route.continue(); });
  await page.goto(hub.page(""));
  const link = page.locator('a[href*="project=' + encodeURIComponent(Kite.id) + '"]').filter({ visible: true }).first();
  await expect(link).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean(document.querySelector("#goto").shadowRoot)), { timeout: 30_000 }).toBe(true);
  await page.waitForTimeout(300);
  const read = page.waitForResponse((answer) => answer.url().includes("/project-tools?projectId=" + encodeURIComponent(Kite.id)));
  await link.hover();
  await read;
  // Long enough for the projects that are read when nobody touches the page.
  await page.waitForTimeout(6_000);
  expect(new Set(asked).size).toBe(1);
  await link.click();
  await expect.poll(() => asked.includes(Kite.id)).toBe(true);
});

test("the last known lists never hide a refusal of the Hub: its real message is shown", async ({ page }) => {
  await visit(page, hub.page(hub.atlas.id), "Atlas");
  await expect.poll(async () => Object.keys(await stored(page)).some((key) => key.endsWith("docs " + hub.atlas.id)), { timeout: 30_000 }).toBe(true);
  const refuse = (match, error) => page.route(match, (route) => route.fulfill({ status: 500, json: { error } }));
  await refuse(/project-docs\?/, "The folder is busy.");
  await page.reload();
  await expect(page.locator("#screen")).toContainText("The list of files could not be read.");
  await expect(page.locator("#screen")).toContainText("The folder is busy.");
  await expect(page.locator(".doc-row")).toHaveCount(0);
  await refuse(HUB, "The list is not ready.");
  await page.reload();
  await expect(page.locator("#screen")).toContainText("Context Room could not be read. The list is not ready.");
  await expect(page.locator(".project-title")).toHaveCount(0);
  problems = problems.filter((text) => !/status of 500/.test(text));
});

test("nothing on screen moves when the answers of now replace the last known lists", async ({ page }) => {
  // The browser itself says what moved, in the page and in the sidebar.
  await page.addInitScript(() => { window.moves = []; new PerformanceObserver((list) => { for (const one of list.getEntries()) window.moves.push([Math.round(one.startTime), one.value, one.sources.map((s) => s.node?.className || s.node?.nodeName).join()]); }).observe({ type: "layout-shift", buffered: true }); });
  for (const [url, ready] of [[hub.page(""), ".home-inner"], [hub.page(hub.atlas.id), ".doc-row"], [hub.agents(hub.atlas.id), ".agents-page .tokens-line"]]) {
    await page.goto(url);
    await expect(page.locator(ready).first()).toBeVisible({ timeout: 30_000 });
    // Until every list of this page is kept.
    await page.waitForTimeout(6000);
    const held = await gate(page, (to) => HUB(to) || LISTS.test(to.pathname + "?") || /navigation|project-inspection/.test(to.pathname));
    await page.reload();
    await expect(page.locator(ready).first()).toBeVisible();
    await page.waitForTimeout(500);
    const before = await page.evaluate(() => window.moves.length);
    held.open();
    await page.waitForTimeout(2500);
    expect((await page.evaluate(() => window.moves)).slice(before), url).toEqual([]);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});

test("what a list leaves out is said: the documents that are not listed, and a count that is not finished", async ({ page }) => {
  const id = hub.others.Kite.id;
  let more = { count: 1002 }, counting = true;
  await page.route(/project-docs\?/, async (route) => { if (!route.request().url().includes(id)) return route.continue(); const answer = await route.fetch(); await route.fulfill({ response: answer, json: { ...await answer.json(), more } }); });
  await page.route(HUB, async (route) => {
    const answer = await route.fetch(), body = await answer.json();
    for (const p of body.projects) for (const one of [p, ...p.worktrees || []]) if (one.id === id) Object.assign(one, { trustOffered: false, localReviews: [], localReviewCount: counting ? null : 0 });
    await route.fulfill({ response: answer, json: body });
  });
  await visit(page, hub.page(id), "Kite");
  await expect(page.locator(".list-meta-bar")).toContainText("1002 more not listed");
  const said = page.locator(".project-subtitle"), rows = Number((await said.innerText()).match(/\d+/)[0]) - 1002;
  expect(rows).toBeGreaterThan(0);
  await expect(said).toContainText("Checking…");
  await expect(said).not.toContainText("Nothing to review");
  counting = false; more = { count: 20000, atLeast: true };
  await page.reload();
  await expect(said).toContainText(rows + 20000 + "+ documents");
  await expect(page.locator(".list-meta-bar")).toContainText("20000+ more not listed");
  await expect(said).not.toContainText("Checking…", { timeout: 30_000 });
  more = undefined;
  await page.reload();
  await expect(said).toContainText(rows + " document");
  await expect(page.locator(".list-meta-bar")).not.toContainText("not listed");
});

test("Go to never says « No result » alone when some texts were not searched", async ({ page }) => {
  let answer = { files: [], text: [], unread: 300 };
  await page.route(/document-search\?.*query=/, (route) => route.fulfill({ json: answer }));
  await visit(page, hub.page(hub.atlas.id), "Atlas");
  await page.keyboard.press("ControlOrMeta+k");
  const input = page.locator("#searchInput"), results = page.locator("#searchResults"), notes = results.locator(".is-note");
  await input.fill("zzabsent");
  await expect(results).toContainText("No result for “zzabsent”.");
  await expect(notes).toHaveText("The text of 300 documents was not searched.");
  answer = { files: [{ projectId: hub.atlas.id, projectTitle: "Atlas", path: "docs/zzone.md", title: "zzone" }], text: [], unread: 1 };
  await input.fill("zzone");
  await expect(results.locator(".search-result-item")).toHaveCount(1);
  await expect(notes).toHaveText("The text of 1 document was not searched.");
  answer = { files: [], text: [], building: true };
  await page.clock.install();
  await input.fill("zzlate");
  await expect(async () => { await page.clock.runFor(2100); await expect(notes).toHaveText("Some projects are not read yet. Try again in a moment.", { timeout: 50 }); }).toPass({ timeout: 60_000, intervals: [50] });
  answer = { files: [], text: [], unread: 0 };
  await input.fill("zznone");
  await expect(async () => { await page.clock.runFor(200); await expect(results).toContainText("No result for “zznone”.", { timeout: 50 }); }).toPass();
  await expect(notes).toHaveCount(0);
});

test("a list of files that is cut never gives the number of files of a skill as whole", async ({ page }) => {
  await page.route(/\/api\/files(\?|$)/, async (route) => { const answer = await route.fetch(); await route.fulfill({ response: answer, json: { ...await answer.json(), truncated: true } }); });
  await page.goto(hub.agents(hub.atlas.id, "&agent=claude-code&section=skills"));
  await expect(page.locator(".row-files").first()).toHaveText(/^\d+\+ files$/);
});

test("@perf what is loaded in advance comes after the page is complete, and has its own limit", async ({ page }) => {
  const sizes = new Map();
  page.on("response", async (response) => { const { pathname } = new URL(response.url()); if (/\.(css|m?js)$/.test(pathname) && !sizes.has(pathname)) { const body = await response.body().catch(() => null); if (body) sizes.set(pathname, zlib.brotliCompressSync(body).length); } });
  await page.goto(hub.page(hub.atlas.id));
  await expect(page.locator(".doc-row").first()).toBeVisible();
  await page.waitForLoadState("load");
  await page.waitForTimeout(500);
  const first = new Set(sizes.keys());
  expect([...first].filter((name) => /\/(goto|liste|lecture|relecture|agents|changements|accueil)\.js$/.test(name))).toEqual([]);
  await expect.poll(() => sizes.has("/assets/ui/juice/accueil.js"), { timeout: 60_000 }).toBe(true);
  await page.waitForTimeout(500);
  const total = [...sizes].filter(([name]) => !first.has(name)).reduce((sum, [, size]) => sum + size, 0);
  console.log("juice in advance (brotli)", total);
  expect(total).toBeLessThan(110_000);
});
