import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { withFilesystemLock } from "../src/filesystem_lock.mjs";
import { SHARED_REPOSITORY_CONFIG, acceptSharedReview, connectSharedContext, createSharedProposal, initializeSharedRepository, listSharedRepositoryProposals, materializeSharedRepositoryReview, openSharedRepositoryProposalWorkspace, publishSharedRepositoryProposal, rejectSharedRepositoryProposal, removeSharedReviewRooms, sharedReviewRoomsToRemove, markSharedReviewOpened, materializeSharedReview, proposeSharedProject, publishSharedProposal, readPreparedSharedProposalRevision, sharedRepositoryReadLockPaths } from "../src/shared_context.mjs";
import * as contextRoom from "../src/context_room.mjs";
import { createMemoryServer, initializeContextRoomProject, readSharedReviewFile, readSharedReviewFiles, readSharedReviewResource, writeSharedProposalFileBatchDecision, writeDocReviewDecision, writeSharedProposalFileUnreview } from "../src/context_room.mjs";

const git = (cwd, ...args) => String(execFileSync("git", args, { cwd, stdio: ["ignore", "pipe", "pipe"] })).trim();
const put = (root, rel, content) => { const target = path.join(root, rel); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, content); };
const text = (base64) => Buffer.from(base64, "base64").toString("utf8");
const DOCS = "projects/demo/docs/";

/** A team repository on the disk only, with one proposal that changes, adds, removes and renames a file. `more`: writes other files in it. `before`: writes other files on main before it. */
function fixture(t, more = () => {}, before = () => {}) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "shared-review-files-"))), keep = { HOME: process.env.HOME, CONTEXT_ROOM_SHARED_HOME: process.env.CONTEXT_ROOM_SHARED_HOME, CONTEXT_ROOM_HUB_HOME: process.env.CONTEXT_ROOM_HUB_HOME };
  process.env.HOME = base; process.env.CONTEXT_ROOM_SHARED_HOME = path.join(base, ".context-room", "shared"); process.env.CONTEXT_ROOM_HUB_HOME = path.join(base, ".context-room", "hub");
  t.after(() => { for (const [name, value] of Object.entries(keep)) if (value === undefined) delete process.env[name]; else process.env[name] = value; execFileSync("chmod", ["-R", "u+w", base]); fs.rmSync(base, { recursive: true, force: true }); });
  const remote = path.join(base, "remote.git"), seed = path.join(base, "seed"), project = path.join(base, "project");
  fs.mkdirSync(project);
  git(base, "init", "--bare", "--initial-branch=main", remote); git(base, "clone", remote, seed);
  const known = (root) => { git(root, "config", "user.email", "review@example.test"); git(root, "config", "user.name", "Review Test"); };
  known(seed);
  initializeSharedRepository(seed, { name: "Fixture" });
  put(seed, "projects.json", JSON.stringify({ version: 1, projects: [{ id: "demo", title: "Demo" }] }, null, 2) + "\n");
  put(seed, DOCS + "pricing.md", "# Pricing\n\nA seat costs 10.\n\nBilled each month.\n");
  put(seed, DOCS + "old.md", "# Old\n\nNot true any more.\n");
  put(seed, DOCS + "guide.md", "# Guide\n\nOne.\n\nTwo.\n\nThree.\n\nFour.\n");
  put(seed, DOCS + "dot.svg", "<svg xmlns='http://www.w3.org/2000/svg'/>");
  before(seed);
  git(seed, "add", "."); git(seed, "commit", "-m", "Start"); git(seed, "push", "origin", "main");
  initializeContextRoomProject(project, { title: "Demo", allowedPaths: ["README.md"], watchAllow: [] });
  connectSharedContext(project, { repository: remote, projectId: "demo" });
  const proposal = createSharedProposal(project, { title: "Clarify the pricing", branch: "proposal/demo/pricing" });
  known(proposal.root);
  put(proposal.root, DOCS + "pricing.md", "# Pricing\n\nA seat costs 12.\n\nBilled each year.\n");
  put(proposal.root, DOCS + "new.md", "# New\n\nJust written.\n");
  put(proposal.root, DOCS + "page.html", "<!doctype html><title>Page</title><p>Hello</p>\n");
  fs.rmSync(path.join(proposal.root, DOCS + "old.md"));
  fs.renameSync(path.join(proposal.root, DOCS + "guide.md"), path.join(proposal.root, DOCS + "handbook.md"));
  more(proposal.root);
  const head = publishSharedProposal(project, { proposal: proposal.branch }).head;
  const root = materializeSharedReview(project, { proposal: proposal.branch, expectedHead: head }).reviewRoot;
  initializeContextRoomProject(root, { allowedPaths: ["projects/demo/"], watchAllow: ["projects/demo/"] });
  return { root, head, remote, base, seed, branch: proposal.branch };
}
/** Somebody else puts a file on main. */
const teammate = (room, rel, content) => { put(room.seed, rel, content); git(room.seed, "add", "."); git(room.seed, "commit", "-m", "Teammate"); git(room.seed, "push", "origin", "main"); };
/** The proposal is opened again. `keepDecisions`: as the Hub of this device does. */
function reopen(room, options = {}) {
  const opened = materializeSharedRepositoryReview(room.remote, { proposal: room.branch, expectedHead: room.head, ...(options.keepDecisions ? { carry: contextRoom.carrySharedReviewDecisions } : {}), ...options });
  if (opened.reviewRoot !== room.root) initializeContextRoomProject(opened.reviewRoot, { allowedPaths: ["projects/demo/"], watchAllow: ["projects/demo/"] });
  return { ...room, root: opened.reviewRoot, mainRevision: opened.mainRevision, baseRevision: opened.metadata.baseRevision };
}
/** A text of 60 lines where some lines say more. */
const lines = (more = {}) => Array.from({ length: 60 }, (_, index) => "Line " + index + (more[index] || "")).join("\n\n") + "\n";
/** A proposal that creates a project: its catalog and its first document, nothing else. */
function creation(t) {
  const { remote } = fixture(t), made = proposeSharedProject(remote, { projectId: "orbit", title: "Orbit", path: "README.md", description: "Create the canonical Orbit documentation space." }), head = made.proposal.head;
  const root = materializeSharedRepositoryReview(remote, { proposal: made.proposal.branch, expectedHead: head }).reviewRoot;
  git(root, "config", "user.email", "review@example.test"); git(root, "config", "user.name", "Review Test");
  return { root, head, remote, files: readSharedReviewFiles(root).files.map((file) => file.path) };
}
const decide = (room, decision, files, extra = {}) => writeSharedProposalFileBatchDecision(room.root, { expectedProposalHead: room.head, decision, files, ...extra });
const unreview = (room, file, extra = {}) => writeSharedProposalFileUnreview(room.root, { expectedProposalHead: room.head, path: file, ...extra });
const one = (room, name) => readSharedReviewFiles(room.root).files.find((file) => file.path === DOCS + name);
const refused = (code) => (error) => error.statusCode === code;
const said = (room) => Object.fromEntries(readSharedReviewFiles(room.root).files.map((file) => [file.path.slice(DOCS.length), file.decision]));

test("the files of a Shared review say what changed and what the human decided", (t) => {
  const room = fixture(t), listed = readSharedReviewFiles(room.root);
  assert.equal(listed.review.proposalHead, room.head);
  assert.deepEqual([listed.accepted, listed.rejected], [null, null]);
  assert.deepEqual(Object.fromEntries(listed.files.map((file) => [file.path.slice(DOCS.length), [file.status, file.kind, file.decision]])), {
    "handbook.md": ["R", "modified", ""], "new.md": ["A", "added", ""], "old.md": ["D", "deleted", ""], "page.html": ["A", "added", ""], "pricing.md": ["M", "modified", ""],
  });
  assert.equal(listed.files.find((file) => file.status === "R").fromPath, DOCS + "guide.md");
  const pricing = readSharedReviewFile(room.root, DOCS + "pricing.md"), gone = readSharedReviewFile(room.root, DOCS + "old.md"), moved = readSharedReviewFile(room.root, DOCS + "handbook.md");
  assert.match(text(pricing.beforeBase64), /costs 10/); assert.match(text(pricing.afterBase64), /costs 12/);
  assert.equal(pricing.expectedProposalHead, room.head); assert.equal(pricing.decision, null);
  assert.equal(gone.afterBase64, null); assert.match(text(gone.beforeBase64), /Not true/);
  assert.equal(text(moved.beforeBase64), text(moved.afterBase64), "a renamed file is compared with the file it was");
  assert.throws(() => readSharedReviewFile(room.root, DOCS + "dot.svg"), (error) => error.statusCode === 404);
  assert.match(readSharedReviewResource(room.root, DOCS + "dot.svg", "before").toString(), /svg/);
  assert.throws(() => readSharedReviewResource(room.root, "projects.json", "after"), (error) => error.statusCode === 403);
  assert.throws(() => readSharedReviewResource(room.root, DOCS + "dot.svg", "both"), (error) => error.statusCode === 400);
});

test("a corrected text is accepted as the human wrote it, and Unreview gives the proposed text back", (t) => {
  const room = fixture(t), file = DOCS + "pricing.md", mine = "# Pricing\n\nA seat costs 12.\n\nBilled each month.\n";
  decide(room, "accept", [file], { correction: Buffer.from(mine).toString("base64") });
  const kept = readSharedReviewFile(room.root, file);
  assert.equal(kept.decision.status, "accepted"); assert.equal(text(kept.acceptedBase64), mine); assert.match(text(kept.afterBase64), /each year/);
  assert.equal(said(room)["pricing.md"], "accepted");
  writeSharedProposalFileUnreview(room.root, { expectedProposalHead: room.head, path: file });
  assert.equal(said(room)["pricing.md"], "");
  assert.equal(readSharedReviewFile(room.root, file).acceptedBase64, undefined);
  assert.match(fs.readFileSync(path.join(room.root, file), "utf8"), /each year/);
  decide(room, "reject", [DOCS + "old.md", DOCS + "new.md"]);
  assert.deepEqual([said(room)["old.md"], said(room)["new.md"], said(room)["handbook.md"]], ["rejected", "rejected", ""]);
});

test("a correction is refused where the text cannot be corrected", (t) => {
  const room = fixture(t), correction = Buffer.from("other\n").toString("base64"), code = (expected) => (error) => error.code === expected;
  assert.throws(() => decide(room, "accept", [DOCS + "page.html"], { correction }), code("html_render_only"));
  assert.throws(() => decide(room, "accept", [DOCS + "old.md"], { correction }), code("text_correction_scope"));
  assert.throws(() => decide(room, "accept", [DOCS + "pricing.md"], { correction: Buffer.from([0xff, 0xfe, 0x41]).toString("base64") }), code("text_encoding_lost"));
  assert.throws(() => decide(room, "accept", [DOCS + "pricing.md", DOCS + "new.md"], { correction }), (error) => error.statusCode === 400);
  assert.throws(() => decide(room, "reject", [DOCS + "pricing.md"], { correction }), (error) => error.statusCode === 400);
  assert.deepEqual([...new Set(Object.values(said(room)))], [""], "a refused correction decides nothing");
});

test("the review routes read the exact proposal and decide nothing", async (t) => {
  const made = fixture(t), room = createMemoryServer({ root: made.root });
  await new Promise((resolve) => room.server.listen(0, "127.0.0.1", resolve));
  t.after(() => room.server.close());
  const get = async (route) => { const response = await fetch("http://127.0.0.1:" + room.server.address().port + "/api/shared-context/" + route, { headers: { "x-context-room-project": room.projectId } }); return { status: response.status, body: await response.json() }; };
  const list = await get("review-files"), file = await get("review-file?path=" + encodeURIComponent(DOCS + "pricing.md")), asset = await get("review-file-resource?side=after&path=" + encodeURIComponent(DOCS + "dot.svg"));
  assert.equal(list.status, 200); assert.equal(list.body.files.length, 5);
  assert.equal(file.status, 200); assert.ok(Array.isArray(file.body.documentChecks));
  assert.equal(asset.body.mimeType, "image/svg+xml");
  assert.equal((await get("review-file?path=" + encodeURIComponent(DOCS + "none.md"))).status, 404);
  assert.equal((await get("review-file-resource?side=after&path=" + encodeURIComponent(DOCS + "pricing.md"))).status, 400);
  assert.ok((await get("review-files")).body.files.every((one) => one.decision === ""));
});

test("a renamed file goes on main with its old path removed, and nothing else passes with it", (t) => {
  const room = fixture(t), main = () => git(room.remote, "ls-tree", "-r", "--name-only", "main").split("\n").filter((file) => file.startsWith(DOCS)).map((file) => file.slice(DOCS.length)), before = main();
  decide(room, "accept", readSharedReviewFiles(room.root).files.map((file) => file.path));
  put(room.root, DOCS + "guide.md", "# Guide\n\nWritten behind the review.\n");
  assert.throws(() => acceptSharedReview(room.root, { message: "Accept" }), /outside its review authority: projects\/demo\/docs\/guide\.md/);
  assert.deepEqual(main(), before);
  fs.rmSync(path.join(room.root, DOCS + "guide.md"));
  assert.equal(acceptSharedReview(room.root, { message: "Accept" }).accepted, true);
  assert.deepEqual(main(), ["dot.svg", "handbook.md", "new.md", "page.html", "pricing.md"]);
});

test("a file that something else changed says it, and comes back in its proposed version before it is decided", (t) => {
  const room = fixture(t), file = DOCS + "pricing.md", there = () => fs.readFileSync(path.join(room.root, file), "utf8");
  assert.throws(() => unreview(room, file), refused(409), "nothing was decided");
  assert.throws(() => unreview(room, file, { restore: true }), refused(409), "nothing was changed");
  assert.throws(() => unreview(room, file, { restore: false }), refused(400));
  // After the decision.
  decide(room, "accept", [file]);
  put(room.root, file, "# Written by an agent\n");
  assert.deepEqual([one(room, "pricing.md").decision, one(room, "pricing.md").changed], ["", "after-decision"]);
  const read = readSharedReviewFile(room.root, file);
  assert.deepEqual([read.decision, read.changed, read.acceptedBase64], [null, "after-decision", undefined]); assert.match(text(read.afterBase64), /costs 12/);
  assert.throws(() => decide(room, "accept", [file]), refused(409)); assert.throws(() => unreview(room, file), refused(409));
  assert.match(there(), /Written by an agent/, "nothing is put back without the gesture");
  unreview(room, file, { restore: true });
  assert.deepEqual([one(room, "pricing.md").decision, one(room, "pricing.md").changed], ["", undefined]); assert.match(there(), /costs 12/);
  // Before any decision, and staged.
  put(room.root, file, "# Staged by an agent\n"); git(room.root, "add", file); put(room.root, file, "# Pricing\n\nA seat costs 12.\n\nBilled each year.\n");
  assert.equal(one(room, "pricing.md").changed, "before-decision");
  unreview(room, file, { restore: true });
  assert.equal(one(room, "pricing.md").changed, undefined);
  // Removed, and replaced by a folder that cannot be a file.
  fs.rmSync(path.join(room.root, DOCS + "new.md"));
  assert.equal(one(room, "new.md").changed, "before-decision");
  unreview(room, DOCS + "new.md", { restore: true });
  decide(room, "accept", [file, DOCS + "new.md"]);
  assert.deepEqual([said(room)["pricing.md"], said(room)["new.md"]], ["accepted", "accepted"]);
});

test("a file that main changed too is proposed with both changes, and no gesture takes the change of main away", (t) => {
  const file = DOCS + "long.md", start = fixture(t, (root) => put(root, file, lines({ 1: " proposed" })), (root) => put(root, file, lines()));
  teammate(start, file, lines({ 50: " from a teammate" }));
  const room = reopen(start), both = lines({ 1: " proposed", 50: " from a teammate" }), there = () => fs.readFileSync(path.join(room.root, file), "utf8");
  assert.notEqual(room.root, start.root, "main changed a file of the proposal: it is reviewed again");
  const read = readSharedReviewFile(room.root, file);
  assert.deepEqual([read.decision, read.changed], [null, undefined]);
  assert.equal(text(read.beforeBase64), lines({ 50: " from a teammate" })); assert.equal(text(read.afterBase64), both); assert.equal(there(), both);
  assert.equal(readSharedReviewResource(room.root, file, "after").toString(), both);
  // Refused, taken back, changed by something else, put back: both changes stay.
  decide(room, "reject", [file]); assert.equal(there(), lines({ 50: " from a teammate" }));
  unreview(room, file); assert.equal(there(), both);
  put(room.root, file, "# Written by an agent\n"); assert.equal(one(room, "long.md").changed, "before-decision");
  unreview(room, file, { restore: true }); assert.equal(there(), both);
  decide(room, "accept", readSharedReviewFiles(room.root).files.map((item) => item.path));
  assert.equal(acceptSharedReview(room.root, { message: "Accept" }).accepted, true);
  assert.equal(git(room.remote, "show", "main:" + file) + "\n", both);
  assert.equal(listSharedRepositoryProposals(room.remote).proposals.some((item) => item.branch === room.branch), false, "it is not in the queue any more");
});

test("main moves on another file: the open review keeps its decisions, and goes on the new main", (t) => {
  const start = fixture(t), file = DOCS + "pricing.md", mine = "# Pricing\n\nA seat costs 12.\n\nBilled each month.\n";
  decide(start, "accept", [file], { correction: Buffer.from(mine).toString("base64") });
  teammate(start, DOCS + "dot.svg", "<svg xmlns='http://www.w3.org/2000/svg'><g/></svg>");
  const room = reopen(start, { keepDecisions: true });
  assert.equal(room.root, start.root); assert.equal(room.mainRevision, git(start.remote, "rev-parse", "main")); assert.notEqual(room.baseRevision, room.mainRevision);
  assert.equal(said(room)["pricing.md"], "accepted"); assert.equal(text(readSharedReviewFile(room.root, file).acceptedBase64), mine);
  assert.notEqual(reopen(start).root, start.root, "nobody asked to keep it");
  decide(room, "accept", readSharedReviewFiles(room.root).files.filter((item) => !item.decision).map((item) => item.path));
  assert.equal(acceptSharedReview(room.root, { message: "Accept" }).accepted, true);
  assert.equal(git(room.remote, "show", "main:" + file) + "\n", mine); assert.match(git(room.remote, "show", "main:" + DOCS + "dot.svg"), /<g\/>/);
});

/** The agent publishes a new version of the proposal. */
function agent(room, change) {
  const work = openSharedRepositoryProposalWorkspace(room.remote, { proposal: room.branch, expectedHead: room.head });
  git(work.root, "config", "user.email", "review@example.test"); git(work.root, "config", "user.name", "Review Test");
  change(work.root);
  return { ...room, head: publishSharedRepositoryProposal(room.remote, { proposal: room.branch, expectedHead: room.head, title: "Clarify the pricing", description: "Said again." }).head };
}
const KEEP = { keepDecisions: true }, long = DOCS + "long.md", mine = "# Pricing\n\nA seat costs 12.\n\nBilled each month.\n";
const withLong = (t) => fixture(t, (root) => put(root, long, lines({ 1: " proposed" })), (root) => put(root, long, lines()));
const again = (room) => Object.fromEntries(readSharedReviewFiles(room.root).files.filter((item) => item.again).map((item) => [item.path.slice(DOCS.length), item.again]));
const closed = (room) => (readSharedReviewFiles(room.root).closed || []).map((item) => item.path.slice(DOCS.length)).sort();
const authority = (room) => path.join(room.base, ".context-room", "shared", "review-authority", JSON.parse(fs.readFileSync(path.join(room.root, ".context-room", "shared-review.json"), "utf8")).authorityId + ".json");
const rewrite = (file, change) => fs.writeFileSync(file, JSON.stringify(change(JSON.parse(fs.readFileSync(file, "utf8"))), null, 2) + "\n");
/** Accepted, corrected, rejected, and one that waits. */
function decided(t) {
  const start = withLong(t);
  decide(start, "accept", [DOCS + "pricing.md"], { correction: Buffer.from(mine).toString("base64") });
  decide(start, "reject", [DOCS + "old.md"]); decide(start, "accept", [long, DOCS + "handbook.md"]);
  return start;
}
const NONE = { "pricing.md": "", "old.md": "", "long.md": "", "handbook.md": "", "new.md": "", "page.html": "" };

test("M1: the difference is always against main as it is now", (t) => {
  let room = decided(t);
  for (const more of [{ 50: " from a teammate" }, { 50: " from a teammate", 40: " and one more" }]) {
    teammate(room, long, lines(more)); room = reopen(room, KEEP);
    const file = readSharedReviewFile(room.root, long);
    assert.equal(text(file.beforeBase64), lines(more)); assert.equal(text(file.afterBase64), lines({ 1: " proposed", ...more })); assert.equal(file.decision, null);
  }
});

test("M2: main moves on one file: that file alone waits again, and the others go on main as they were decided", (t) => {
  const start = decided(t), at = JSON.parse(fs.readFileSync(path.join(start.root, ".context-room", "review-state.json"), "utf8")).reviews[DOCS + "pricing.md"].reviewedAt;
  assert.deepEqual(again(start), {});
  teammate(start, long, lines({ 50: " from a teammate" }));
  const room = reopen(start, KEEP);
  assert.notEqual(room.root, start.root);
  assert.deepEqual(said(room), { ...NONE, "pricing.md": "accepted", "old.md": "rejected", "handbook.md": "accepted" });
  assert.deepEqual(again(room), { "long.md": "main" });
  assert.equal(text(readSharedReviewFile(room.root, DOCS + "pricing.md").acceptedBase64), mine);
  assert.equal(JSON.parse(fs.readFileSync(path.join(room.root, ".context-room", "review-state.json"), "utf8")).reviews[DOCS + "pricing.md"].reviewedAt, at, "the human decided then, not now");
  assert.equal(reopen(room, KEEP).root, room.root, "opened again, it is the same room");
  // The room before this one can be read, and decides nothing more.
  assert.equal(said(start)["pricing.md"], "accepted");
  assert.throws(() => decide(start, "accept", [DOCS + "new.md"]), (error) => error.code === "shared-review-superseded" && error.statusCode === 409);
  assert.throws(() => unreview(start, DOCS + "pricing.md"), (error) => error.code === "shared-review-superseded");
  assert.throws(() => acceptSharedReview(start.root, { message: "Accept" }), "the old room does not go on main");
  assert.throws(() => acceptSharedReview(room.root, { message: "Accept" }), "a file waits");
  decide(room, "accept", [long, DOCS + "new.md", DOCS + "page.html"]); assert.deepEqual(again(room), {});
  assert.equal(acceptSharedReview(room.root, { message: "Accept" }).accepted, true);
  assert.equal(git(room.remote, "show", "main:" + DOCS + "pricing.md") + "\n", mine); assert.match(git(room.remote, "show", "main:" + DOCS + "old.md"), /Not true/);
  assert.equal(git(room.remote, "show", "main:" + long) + "\n", lines({ 1: " proposed", 50: " from a teammate" }));
});

test("M2: a file that waits again still says why after another move of main, and a kept decision can be taken back", (t) => {
  const start = decided(t);
  teammate(start, long, lines({ 50: " from a teammate" })); const next = reopen(start, KEEP);
  teammate(start, DOCS + "pricing.md", "# Pricing\n\nA seat costs 10.\n\nBilled each month.\n\nAsk us.\n\nOr write.\n\nAny day.\n"); 
  assert.throws(() => reopen(next, KEEP), (error) => error.code === "shared-proposal-conflict", "both changed the same place");
  teammate(start, DOCS + "pricing.md", "# Pricing\n\nA seat costs 10.\n\nBilled each month.\n"); teammate(start, long, lines({ 50: " from a teammate", 51: " again" }));
  const room = reopen(next, KEEP);
  assert.deepEqual(again(room), { "long.md": "main" }); assert.equal(said(room)["pricing.md"], "accepted");
  unreview(room, DOCS + "pricing.md"); assert.equal(said(room)["pricing.md"], ""); assert.match(fs.readFileSync(path.join(room.root, DOCS + "pricing.md"), "utf8"), /each year/);
});

test("M3: a file that main holds already is closed: it waits for nothing and stops nothing", (t) => {
  const start = decided(t);
  teammate(start, DOCS + "new.md", "# New\n\nJust written.\n");
  const room = reopen(start, KEEP);
  assert.deepEqual(closed(room), ["new.md"]); assert.equal(readSharedReviewFiles(room.root).closed[0].reason, "already-in-project");
  assert.equal(one(room, "new.md"), undefined); assert.equal(said(room)["long.md"], "accepted");
  assert.equal(listSharedRepositoryProposals(room.remote).proposals.find((item) => item.branch === room.branch).fileCount, 5);
  assert.throws(() => decide(room, "accept", [DOCS + "new.md"]), (error) => error.statusCode === 400);
  decide(room, "accept", [DOCS + "page.html"]);
  assert.equal(acceptSharedReview(room.root, { message: "Accept" }).accepted, true);
  assert.equal(git(room.remote, "show", "main:" + DOCS + "new.md"), "# New\n\nJust written.");
});

test("M3: a review opened before this rule is made again, with its decisions", (t) => {
  const start = withLong(t); teammate(start, DOCS + "new.md", "# New\n\nJust written.\n");
  const old = reopen(start), change = { path: DOCS + "new.md", status: "A", fromPath: null, score: null, reviewKind: "proposal-change" };
  rewrite(authority(old), ({ alreadyOnMain, ...rest }) => ({ ...rest, proposalFiles: [...rest.proposalFiles, change.path], proposalChanges: [...rest.proposalChanges, change] }));
  assert.equal(said(old)["new.md"], ""); decide(old, "accept", [long]);
  const room = reopen(start, KEEP);
  assert.notEqual(room.root, old.root); assert.deepEqual(closed(room), ["new.md"]); assert.equal(said(room)["long.md"], "accepted");
});

test("M3: when main moves again on a file that it held already, the file comes back", (t) => {
  const start = decided(t); teammate(start, DOCS + "new.md", "# New\n\nJust written.\n");
  const next = reopen(start, KEEP); git(start.seed, "rm", "-q", DOCS + "new.md"); git(start.seed, "commit", "-m", "Out"); git(start.seed, "push", "origin", "main");
  const room = reopen(next, KEEP);
  assert.notEqual(room.root, next.root); assert.deepEqual(closed(room), []); assert.equal(one(room, "new.md").decision, "");
});

test("M3: a decided file that was closed says why it comes back, when main changes it again", (t) => {
  const start = decided(t);
  teammate(start, long, lines({ 1: " proposed" })); teammate(start, DOCS + "new.md", "# New\n\nJust written.\n");
  const first = reopen(start, KEEP); assert.deepEqual(closed(first), ["long.md", "new.md"]); assert.deepEqual(again(first), {});
  // Another room between the two: the reason goes through it.
  teammate(start, long, lines({ 1: " proposed", 50: " from a teammate" }));
  const second = reopen(first, KEEP); assert.notEqual(second.root, first.root); assert.deepEqual(closed(second), ["long.md", "new.md"]);
  teammate(start, long, lines({ 50: " from a teammate" })); git(start.seed, "rm", "-q", DOCS + "new.md"); git(start.seed, "commit", "-m", "Out"); git(start.seed, "push", "origin", "main");
  const room = reopen(second, KEEP);
  assert.deepEqual(closed(room), []); assert.deepEqual([one(room, "long.md").decision, one(room, "new.md").decision], ["", ""]);
  assert.deepEqual(again(room), { "long.md": "main" }, "the file that nobody had decided says nothing");
});

test("M3: main took the text of the agent where the human had corrected it: the correction is given back, never used alone", (t) => {
  const start = decided(t), file = DOCS + "pricing.md", agents = "# Pricing\n\nA seat costs 12.\n\nBilled each year.\n", list = (room) => readSharedReviewFiles(room.root), given = (value) => value.corrected && text(value.corrected.base64);
  assert.equal(given(one(start, "pricing.md")), undefined);
  teammate(start, file, agents);
  const first = reopen(start, KEEP), shut = list(first).closed;
  assert.deepEqual(shut.map((item) => [item.path, item.reason, given(item)]), [[file, "already-in-project", mine]]);
  assert.equal(fs.readFileSync(path.join(first.root, file), "utf8"), agents, "the room holds main");
  assert.ok(list(first).files.every((item) => !item.corrected), "no other file says it");
  // Another move of main: it is still there.
  teammate(start, long, lines({ 50: " from a teammate" }));
  const second = reopen(first, KEEP); assert.equal(given(list(second).closed[0]), mine);
  // The file waits again: its correction is found, and nothing is decided.
  teammate(start, file, "# Pricing\n\nA seat costs 10.\n\nBilled each month.\n");
  const room = reopen(second, KEEP); assert.deepEqual([one(room, "pricing.md").decision, one(room, "pricing.md").again, given(one(room, "pricing.md"))], ["", "main", mine]);
  assert.equal(readSharedReviewFile(room.root, file).acceptedBase64, undefined);
  decide(room, "accept", [file]); assert.equal(one(room, "pricing.md").corrected, undefined, "a new decision takes its place");
  decide(room, "accept", [long, DOCS + "new.md", DOCS + "page.html"]); assert.equal(acceptSharedReview(room.root, { message: "Accept" }).accepted, true);
  assert.equal(git(room.remote, "show", "main:" + file) + "\n", agents);
});

test("M3: a correction that main has too, or that nothing proves, is not given back; a corrected drawing says where it is", (t) => {
  const file = DOCS + "pricing.md", agents = "# Pricing\n\nA seat costs 12.\n\nBilled each year.\n", given = (room) => readSharedReviewFiles(room.root).closed.map((item) => [item.path.slice(DOCS.length), item.corrected]);
  const plain = withLong(t); decide(plain, "accept", [file]); teammate(plain, file, agents); assert.deepEqual(given(reopen(plain, KEEP)), [["pricing.md", undefined]], "accepted as proposed");
  const altered = decided(t); rewrite(path.join(altered.root, ".context-room", "review-state.json"), (value) => { value.reviews[DOCS + "new.md"] = { ...value.reviews[file] }; return value; });
  teammate(altered, file, agents); assert.deepEqual(given(reopen(altered, KEEP)), [["pricing.md", undefined]], "the state is not signed");
  const PNG = (n) => Buffer.from("89504e470d0a1a0a0000000d494844520000000100000001080600000" + "01f15c4890000000d49444154789c6360000002000" + n + "0000ffff03000006000557bfabd40000000049454e44ae426082", "hex");
  const drawn = fixture(t, (root) => put(root, DOCS + "plan.png", PNG(0))), own = PNG(1);
  decide(drawn, "accept", [DOCS + "plan.png"], { correction: own.toString("base64") }); teammate(drawn, DOCS + "plan.png", PNG(0));
  const [[name, corrected]] = given(reopen(drawn, KEEP));
  assert.equal(name, "plan.png"); assert.equal(corrected.base64, undefined); assert.deepEqual(fs.readFileSync(corrected.at), own);
});

test("the list of the team names the files that main holds already, as the review does", (t) => {
  const start = withLong(t), item = () => listSharedRepositoryProposals(start.remote).proposals.find((entry) => entry.branch === start.branch);
  assert.deepEqual([item().fileCount, item().alreadyOnMain], [6, undefined]);
  teammate(start, DOCS + "new.md", "# New\n\nJust written.\n");
  assert.deepEqual([item().fileCount, item().alreadyOnMain], [5, [DOCS + "new.md"]]); assert.deepEqual(item().alreadyOnMain.map((file) => file.slice(DOCS.length)), closed(reopen(start, KEEP)));
});

test("M3: every file is on main already: nothing to decide, and only a human closes it", (t) => {
  const start = decided(t), seed = start.seed;
  put(seed, long, lines({ 1: " proposed", 50: " from a teammate" })); put(seed, DOCS + "pricing.md", "# Pricing\n\nA seat costs 12.\n\nBilled each year.\n"); put(seed, DOCS + "new.md", "# New\n\nJust written.\n"); put(seed, DOCS + "page.html", "<!doctype html><title>Page</title><p>Hello</p>\n");
  fs.rmSync(path.join(seed, DOCS + "old.md")); fs.renameSync(path.join(seed, DOCS + "guide.md"), path.join(seed, DOCS + "handbook.md"));
  git(seed, "add", "-A"); git(seed, "commit", "-m", "Teammate"); git(seed, "push", "origin", "main");
  const room = reopen(start, KEEP), list = readSharedReviewFiles(room.root);
  assert.deepEqual([list.files, list.acceptedChangesRemain, list.rejected], [[], false, null]); assert.equal(closed(room).length, 6);
  assert.ok(git(room.remote, "rev-parse", "--verify", room.branch), "nothing closes it alone");
  assert.equal(rejectSharedRepositoryProposal(room.remote, { proposal: room.branch, expectedHead: room.head }).rejected, true);
});

test("M4: the agent publishes a new version: only the files it changed wait again", (t) => {
  const start = decided(t); decide(start, "accept", [DOCS + "new.md"]);
  const room = reopen(agent(start, (root) => put(root, DOCS + "new.md", "# New\n\nWritten twice.\n")), KEEP);
  assert.deepEqual(said(room), { ...NONE, "pricing.md": "accepted", "old.md": "rejected", "handbook.md": "accepted", "long.md": "accepted" });
  assert.deepEqual(again(room), { "new.md": "proposal" }); assert.equal(text(readSharedReviewFile(room.root, DOCS + "pricing.md").acceptedBase64), mine);
  decide(room, "accept", [DOCS + "new.md", DOCS + "page.html"]); assert.equal(acceptSharedReview(room.root, { message: "Accept" }).accepted, true);
});

test("M4: a conflict that the agent repaired on one file keeps the decisions on the others", (t) => {
  const start = decided(t); teammate(start, long, lines({ 1: " something else" }));
  assert.throws(() => reopen(start, KEEP), (error) => error.code === "shared-proposal-conflict");
  const room = reopen(agent(start, (root) => { git(root, "fetch", "-q", "origin"); try { git(root, "merge", "--no-edit", "origin/main"); } catch { /* the conflict */ } put(root, long, lines({ 1: " something else, proposed" })); git(root, "add", "-A"); git(root, "commit", "--no-edit"); }), KEEP);
  assert.deepEqual(said(room), { ...NONE, "pricing.md": "accepted", "old.md": "rejected", "handbook.md": "accepted" }); assert.deepEqual(again(room), { "long.md": "main" });
});

test("a decision is kept only on signed proof: missing, altered or damaged, every file waits", (t) => {
  const start = decided(t), state = path.join(start.root, ".context-room", "review-state.json"), proof = fs.readFileSync(state);
  teammate(start, long, lines({ 50: " from a teammate" }));
  fs.rmSync(state); assert.deepEqual(said(reopen(start, KEEP)), NONE);
  const other = decided(t); teammate(other, long, lines({ 50: " from a teammate" }));
  rewrite(path.join(other.root, ".context-room", "review-state.json"), (value) => { value.reviews[DOCS + "new.md"] = { ...value.reviews[DOCS + "pricing.md"] }; return value; });
  assert.deepEqual(said(reopen(other, KEEP)), NONE); assert.ok(proof.length);
});

test("a file that something else changed in the room after its decision waits again", (t) => {
  const start = decided(t); put(start.root, DOCS + "pricing.md", "# Written by an agent\n"); teammate(start, long, lines({ 50: " from a teammate" }));
  const room = reopen(start, KEEP); assert.equal(said(room)["pricing.md"], ""); assert.equal(said(room)["old.md"], "rejected");
  assert.match(fs.readFileSync(path.join(room.root, DOCS + "pricing.md"), "utf8"), /each year/);
});

test("nothing is kept for a hosted team, from a dependency review, or from a room that was sent or rejected", (t) => {
  for (const change of [null, (value) => ({ ...value, dependencyReviews: [{ path: DOCS + "dot.md" }] }), (value) => ({ ...value, rejected: { rejected: true } }), (value) => ({ ...value, accepted: { accepted: true } })]) {
    const start = decided(t); teammate(start, long, lines({ 50: " from a teammate" }));
    if (change) rewrite(authority(start), change);
    const before = fs.readFileSync(authority(start), "utf8"), room = reopen(start, change ? KEEP : {});
    assert.deepEqual(said(room), NONE);
    // A dependency review is replaced, and says that its decisions could not be kept. The others stay as they are.
    if (JSON.parse(before).dependencyReviews.length) { assert.equal(again(room)["pricing.md"], "other"); assert.ok(superseded(start)); } else { assert.deepEqual(again(room), {}); assert.equal(fs.readFileSync(authority(start), "utf8"), before); }
  }
});

test("a rename waits again as one block when main touched its old path", (t) => {
  const start = decided(t), guide = "# Guide\n\nOne.\n\nTwo.\n\nThree.\n\nFour.\n"; teammate(start, DOCS + "guide.md", guide + "\nFive.\n");
  const room = reopen(start, KEEP);
  assert.deepEqual([said(room)["handbook.md"], said(room)["pricing.md"], again(room)], ["", "accepted", { "handbook.md": "main" }]);
  assert.equal(text(readSharedReviewFile(room.root, DOCS + "handbook.md").afterBase64), guide + "\nFive.\n");
});

test("a proposal that creates a project is kept whole or not at all", (t) => {
  const made = creation(t), seed = path.join(path.dirname(made.remote), "seed"), branch = JSON.parse(fs.readFileSync(path.join(made.root, ".context-room", "shared-review.json"), "utf8")).proposal, room = { ...made, seed, branch };
  decide(room, "accept", made.files);
  // Main gets the first document of that project, in other words: the catalog did not change.
  teammate(room, "projects/orbit/other.md", "# Other\n");
  const kept = materializeSharedRepositoryReview(room.remote, { proposal: branch, expectedHead: room.head, keepDecisions: true, carry: contextRoom.carrySharedReviewDecisions });
  const files = readSharedReviewFiles(kept.reviewRoot).files; assert.equal(new Set(files.map((item) => item.decision)).size, 1, "all, or nothing");
  put(seed, "projects.json", JSON.stringify({ version: 1, projects: [{ id: "atlas", title: "Atlas" }, { id: "demo", title: "Demo" }] }, null, 2) + "\n"); git(seed, "add", "."); git(seed, "commit", "-m", "Atlas"); git(seed, "push", "origin", "main");
  assert.throws(() => materializeSharedRepositoryReview(room.remote, { proposal: branch, expectedHead: room.head, keepDecisions: true, carry: contextRoom.carrySharedReviewDecisions }), refused(403), "the list of projects changed: as before, the agent makes the proposal again");
});

test("a stop in the middle: the old room is whole, and a room made by half is never opened", (t) => {
  const start = decided(t); teammate(start, long, lines({ 50: " from a teammate" }));
  const folder = path.dirname(authority(start)), known = fs.readdirSync(folder);
  let half = "";
  assert.throws(() => reopen(start, { keepDecisions: true, carry: (job) => contextRoom.carrySharedReviewDecisions({ ...job, publish() { half = fs.readFileSync(authority({ ...start, root: job.reviewRoot }), "utf8"); throw new Error("Stopped"); } }) }), /Stopped/);
  assert.equal(JSON.parse(half).carrying, true); assert.deepEqual(fs.readdirSync(folder), known, "a carry that fails leaves nothing");
  assert.equal(said(start)["long.md"], "accepted"); assert.equal(JSON.parse(fs.readFileSync(authority(start), "utf8")).supersededBy, undefined);
  const room = reopen(start, KEEP); assert.equal(said(room)["pricing.md"], "accepted");
  // A process that died: its room says that it is not finished.
  rewrite(authority(room), (value) => ({ ...value, carrying: true, createdAt: new Date(Date.now() + 60_000).toISOString() }));
  assert.throws(() => decide(room, "accept", [long]), (error) => error.statusCode === 409);
  const last = reopen(start, KEEP); assert.notEqual(last.root, room.root); assert.deepEqual(said(last), { ...NONE, "pricing.md": "accepted", "old.md": "rejected", "handbook.md": "accepted" });
});

/** The send reaches the repository of the team, which refuses it. */
function failedSend(room, script = "exit 1") {
  const hook = path.join(room.remote, "hooks", "pre-receive"); fs.mkdirSync(path.dirname(hook), { recursive: true }); fs.writeFileSync(hook, "#!/bin/sh\n" + script + "\n", { mode: 0o755 });
  assert.throws(() => acceptSharedReview(room.root, { message: "Accept" })); fs.rmSync(hook);
}
const index = (room) => git(room.root, "ls-files", "--stage"), own = "# New\n\nMy own words.\n", superseded = (room) => JSON.parse(fs.readFileSync(authority(room), "utf8")).supersededBy;
/** Every file is decided, and an added one is corrected. */
function ready(t) {
  const start = decided(t); decide(start, "accept", [DOCS + "new.md"], { correction: Buffer.from(own).toString("base64") }); decide(start, "accept", [DOCS + "page.html"]);
  return start;
}
const DECIDED = { "pricing.md": "accepted", "old.md": "rejected", "handbook.md": "accepted", "long.md": "accepted", "new.md": "accepted", "page.html": "accepted" };

test("the newest room lost its authority: an older decision never comes back", (t) => {
  for (const lose of [(file) => fs.writeFileSync(file, "{"), (file) => fs.rmSync(file)]) {
    const start = decided(t); teammate(start, long, lines({ 50: " from a teammate" })); const next = reopen(start, KEEP);
    unreview(next, DOCS + "pricing.md"); decide(next, "reject", [DOCS + "pricing.md"]); unreview(next, DOCS + "handbook.md");
    lose(authority(next)); const room = reopen(start, KEEP);
    assert.deepEqual(said(room), NONE); assert.ok(![start.root, next.root].includes(room.root));
    assert.deepEqual(again(room), { "pricing.md": "other", "old.md": "other", "handbook.md": "other", "long.md": "main" }, "and every file that was decided says it");
  }
});

test("a room that a stop left before its end is no replacement: the decisions of the room before still count", (t) => {
  const start = decided(t); teammate(start, long, lines({ 50: " from a teammate" }));
  const half = reopen(start, KEEP); assert.ok(superseded(start));
  rewrite(authority(half), (value) => ({ ...value, carrying: true }));
  const room = reopen(start, KEEP); assert.notEqual(room.root, half.root); assert.deepEqual(said(room), { ...NONE, "pricing.md": "accepted", "old.md": "rejected", "handbook.md": "accepted" });
});

test("the new room fails after the old one was replaced: the old one is current again, with its decisions", (t) => {
  const start = decided(t); teammate(start, long, lines({ 50: " from a teammate" }));
  const known = fs.readdirSync(path.dirname(authority(start)));
  assert.throws(() => reopen(start, { keepDecisions: true, carry: (job) => contextRoom.carrySharedReviewDecisions({ ...job, publish(...args) { job.publish(...args); assert.ok(superseded(start)); throw new Error("Stopped"); } }) }), /Stopped/);
  assert.equal(superseded(start), undefined); assert.deepEqual(fs.readdirSync(path.dirname(authority(start))), known);
  unreview(start, DOCS + "handbook.md");
  assert.deepEqual(said(reopen(start, KEEP)), { ...NONE, "pricing.md": "accepted", "old.md": "rejected" });
});

test("a new room replaces every room before it, with or without a decision to keep", (t) => {
  const start = decided(t), file = path.join(start.seed, SHARED_REPOSITORY_CONFIG), was = fs.readFileSync(file, "utf8");
  teammate(start, SHARED_REPOSITORY_CONFIG, JSON.stringify({ ...JSON.parse(was), name: "Renamed" }, null, 2) + "\n");
  const next = reopen(start, KEEP); assert.deepEqual(said(next), NONE); assert.ok(superseded(start));
  assert.deepEqual(again(next), { "pricing.md": "other", "old.md": "other", "handbook.md": "other", "long.md": "other" });
  assert.throws(() => decide(start, "accept", [DOCS + "new.md"]), (error) => error.code === "shared-review-superseded");
  decide(next, "reject", [DOCS + "pricing.md"]);
  teammate(start, SHARED_REPOSITORY_CONFIG, was);
  const room = reopen(next, KEEP); assert.notEqual(room.root, start.root); assert.notEqual(said(room)["pricing.md"], "accepted", "the last word of the human was a refusal"); assert.equal(again(room)["pricing.md"], "other");
});

test("a room that an older version left open is never opened in place of a newer one", (t) => {
  const start = decided(t); teammate(start, long, lines({ 50: " from a teammate" }));
  const next = reopen(start); decide(next, "reject", [DOCS + "pricing.md"]); assert.equal(superseded(start), undefined, "nobody asked to keep a decision: as before");
  teammate(start, long, lines()); const room = reopen(next, KEEP);
  assert.notEqual(room.root, start.root); assert.equal(said(room)["pricing.md"], "rejected"); assert.ok(superseded(start)); assert.ok(superseded(next));
});

test("a send that fails leaves the room as it was: the decisions and the words of the human go on", (t) => {
  const start = ready(t), before = index(start), seen = path.join(start.base, "index-during-the-send");
  // What a process that dies during the send would leave.
  failedSend(start, "unset $(git rev-parse --local-env-vars); git -C '" + start.root + "' ls-files --stage > '" + seen + "'; exit 1");
  assert.equal(fs.readFileSync(seen, "utf8").trim(), before); assert.equal(index(start), before); assert.deepEqual(said(start), DECIDED);
  teammate(start, long, lines({ 50: " from a teammate" })); const room = reopen(start, KEEP);
  assert.deepEqual(said(room), { ...DECIDED, "long.md": "" }); assert.deepEqual(again(room), { "long.md": "main" });
  assert.equal(text(readSharedReviewFile(room.root, DOCS + "new.md").acceptedBase64), own);
  decide(room, "accept", [long]); assert.equal(acceptSharedReview(room.root, { message: "Accept" }).accepted, true); assert.equal(git(room.remote, "show", "main:" + DOCS + "new.md") + "\n", own);
});

test("a room that a failed send of an older version marked keeps its decisions, opened again or carried", (t) => {
  for (const moves of [false, true]) {
    const start = ready(t), before = index(start); git(start.root, "add", "-N", DOCS + "new.md", DOCS + "page.html", DOCS + "handbook.md"); assert.notEqual(index(start), before);
    if (moves) teammate(start, long, lines({ 50: " from a teammate" }));
    const room = reopen(start, KEEP); assert.equal(room.root === start.root, !moves);
    assert.deepEqual(said(room), moves ? { ...DECIDED, "long.md": "" } : DECIDED); assert.equal(text(readSharedReviewFile(room.root, DOCS + "new.md").acceptedBase64), own);
    if (!moves) assert.equal(index(room), before);
  }
  // A file that something really staged is not one of these.
  const start = ready(t); fs.writeFileSync(path.join(start.root, DOCS + "new.md"), "# Staged\n"); git(start.root, "add", DOCS + "new.md"); fs.writeFileSync(path.join(start.root, DOCS + "new.md"), own);
  assert.equal(one(reopen(start, KEEP), "new.md").changed, "after-decision");
});

test("a new project whose send failed keeps all its decisions", (t) => {
  const made = creation(t), base = path.dirname(made.remote), branch = JSON.parse(fs.readFileSync(path.join(made.root, ".context-room", "shared-review.json"), "utf8")).proposal, room = { ...made, base, seed: path.join(base, "seed"), branch };
  decide(room, "accept", made.files); failedSend(room);
  teammate(room, "projects/demo/docs/x.md", "# X\n"); const next = reopen(room, KEEP);
  assert.deepEqual(readSharedReviewFiles(next.root).files.map((item) => item.decision), made.files.map(() => "accepted"));
});

test("a partial send that succeeded still gives its result from a room that was replaced since", (t) => {
  const start = decided(t), partial = { accepted: [DOCS + "pricing.md", long, DOCS + "handbook.md"], rejected: [DOCS + "old.md"], pending: [DOCS + "page.html", DOCS + "new.md"] };
  const sent = acceptSharedReview(start.root, { message: "Part", partial });
  rewrite(authority(start), ({ accepted, ...rest }) => rest);
  reopen({ ...start, head: sent.partial.head }, KEEP); assert.ok(superseded(start));
  assert.deepEqual(acceptSharedReview(start.root, { message: "Part", partial }).partial, sent.partial);
  // Another selection was never sent: a replaced room starts nothing.
  const other = decided(t); teammate(other, long, lines({ 50: " from a teammate" })); reopen(other, KEEP); const main = git(other.remote, "rev-parse", "main");
  assert.throws(() => acceptSharedReview(other.root, { message: "Part", partial }), (error) => error.code === "shared-review-superseded"); assert.equal(git(other.remote, "rev-parse", "main"), main);
});

test("a decision that could not be kept always says it", (t) => {
  // Changed by something else after the decision, and a state that was altered.
  const start = decided(t); put(start.root, DOCS + "pricing.md", "# Written by an agent\n"); teammate(start, long, lines({ 50: " from a teammate" }));
  assert.deepEqual(again(reopen(start, KEEP)), { "pricing.md": "other", "long.md": "main" });
  const altered = decided(t); teammate(altered, long, lines({ 50: " from a teammate" }));
  rewrite(path.join(altered.root, ".context-room", "review-state.json"), (value) => { value.reviews[DOCS + "new.md"] = { ...value.reviews[DOCS + "pricing.md"] }; return value; });
  const room = reopen(altered, KEEP); assert.deepEqual(said(room), NONE); assert.equal(again(room)["pricing.md"], "other"); assert.equal(again(room)["long.md"], "main");
  // Decided under a name that the agent changed since.
  const moved = decided(t), next = reopen(agent(moved, (root) => { fs.renameSync(path.join(root, DOCS + "handbook.md"), path.join(root, DOCS + "manual.md")); }), KEEP);
  assert.equal(said(next)["manual.md"], ""); assert.deepEqual(again(next), { "manual.md": "proposal" });
});

test("a kept decision passes the checks of the send like any other", (t) => {
  const start = decided(t); teammate(start, long, lines({ 50: " from a teammate" }));
  const room = reopen(start, KEEP), before = git(room.remote, "rev-parse", "main"); decide(room, "accept", [long, DOCS + "new.md", DOCS + "page.html"]);
  put(room.root, DOCS + "pricing.md", "# Written by an agent\n");
  assert.throws(() => acceptSharedReview(room.root, { message: "Accept" }), /evidence is incomplete or stale/); assert.equal(git(room.remote, "rev-parse", "main"), before);
});

test("another configuration of the team repository: the review is made again", (t) => {
  const start = fixture(t), config = JSON.parse(fs.readFileSync(path.join(start.seed, SHARED_REPOSITORY_CONFIG), "utf8"));
  decide(start, "accept", [DOCS + "pricing.md"]);
  teammate(start, SHARED_REPOSITORY_CONFIG, JSON.stringify({ ...config, name: "Renamed" }, null, 2) + "\n");
  const room = reopen(start, { keepDecisions: true });
  assert.notEqual(room.root, start.root); assert.equal(said(room)["pricing.md"], "");
});

test("the change of a proposal goes where Git merges it, not where the lines around it look the same", (t) => {
  const file = DOCS + "plans.md", plan = (name, price) => "## " + name + "\n\nFor a team.\n\nCosts " + price + ".\n\nBilled each month.\n\nAsk us.\n\n", start = fixture(t, (root) => put(root, file, plan("Basic", 12)), (root) => put(root, file, plan("Basic", 10)));
  teammate(start, file, plan("Enterprise", 10) + plan("Basic", 10));
  const room = reopen(start), both = plan("Enterprise", 10) + plan("Basic", 12);
  assert.equal(text(readSharedReviewFile(room.root, file).afterBase64), both); assert.equal(fs.readFileSync(path.join(room.root, file), "utf8"), both);
  // Two lines above the change is not the same place.
  teammate(start, file, plan("Basic plan", 10));
  assert.equal(text(readSharedReviewFile(reopen(start).root, file).afterBase64), plan("Basic plan", 12));
});

test("a proposal that does not go on main any more is refused as a conflict, and one that is there already has nothing left for it", (t) => {
  const file = DOCS + "long.md", start = fixture(t, (root) => put(root, file, lines({ 1: " proposed" })), (root) => put(root, file, lines()));
  const conflict = (error) => error.code === "shared-proposal-conflict" && error.statusCode === 409;
  teammate(start, file, lines({ 1: " proposed", 50: " from a teammate" }));
  const room = reopen(start), both = lines({ 1: " proposed", 50: " from a teammate" });
  assert.equal(fs.readFileSync(path.join(room.root, file), "utf8"), both);
  decide(room, "accept", readSharedReviewFiles(room.root).files.map((item) => item.path));
  teammate(start, file, lines({ 1: " something else" })); assert.throws(() => reopen(start), conflict);
  // Moved by main: the change would go to a path nobody proposed.
  git(start.seed, "mv", file, DOCS + "moved.md"); put(start.seed, DOCS + "moved.md", lines()); git(start.seed, "add", "."); git(start.seed, "commit", "-m", "Move"); git(start.seed, "push", "origin", "main");
  assert.throws(() => reopen(start), conflict);
});

test("a picture that was accepted or rejected goes back to review", (t) => {
  const png = (color) => Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42m" + color + "AAAAAElFTkSuQmCC", "base64"), before = png("NkYPhfDwAChwGA60e6kgAA"), after = png("P8z8BQDwAEhQGAhKmMIQAA");
  const file = DOCS + "dot.png", room = fixture(t, (root) => put(root, file, after), (root) => put(root, file, before)), disk = () => fs.readFileSync(path.join(room.root, file));
  for (const decision of ["accept", "reject"]) {
    decide(room, decision, [file]); assert.equal(one(room, "dot.png").decision, decision + "ed"); assert.deepEqual(disk(), decision === "accept" ? after : before);
    unreview(room, file); assert.equal(one(room, "dot.png").decision, ""); assert.deepEqual(disk(), after);
  }
});

test("the old path of a renamed file is a part of its decision", (t) => {
  const room = fixture(t), file = DOCS + "handbook.md", old = path.join(room.root, DOCS + "guide.md");
  put(room.root, DOCS + "guide.md", "# Back\n");
  assert.equal(one(room, "handbook.md").changed, "before-decision");
  unreview(room, file, { restore: true }); assert.equal(fs.existsSync(old), false);
  decide(room, "accept", [file]); assert.equal(one(room, "handbook.md").decision, "accepted");
  put(room.root, DOCS + "guide.md", "# Back\n");
  assert.deepEqual([one(room, "handbook.md").decision, one(room, "handbook.md").changed], ["", "after-decision"]);
  unreview(room, file, { restore: true }); assert.equal(fs.existsSync(old), false);
  decide(room, "reject", [file]); assert.equal(fs.existsSync(old), true); assert.equal(one(room, "handbook.md").decision, "rejected");
  unreview(room, file); assert.equal(fs.existsSync(old), false); assert.equal(fs.existsSync(path.join(room.root, file)), true);
});

test("a decision answers with the list as it is now", (t) => {
  const room = fixture(t), file = DOCS + "pricing.md", listed = () => { const { accepted, rejected, acceptedChangesRemain, files } = readSharedReviewFiles(room.root); return { accepted, rejected, acceptedChangesRemain, files }; };
  const same = ({ reviewFiles: { accepted, rejected, acceptedChangesRemain, files } }) => assert.deepEqual({ accepted, rejected, acceptedChangesRemain, files }, listed());
  same(decide(room, "accept", [file])); same(decide(room, "reject", [DOCS + "old.md", DOCS + "handbook.md"]));
  put(room.root, DOCS + "new.md", "other\n");
  same(unreview(room, file)); assert.equal(one(room, "new.md").changed, "before-decision");
  same(unreview(room, DOCS + "new.md", { restore: true }));
  same(decide(room, "reject", [file, DOCS + "new.md", DOCS + "page.html"]));
  assert.equal(listed().acceptedChangesRemain, false);
});

test("a decision saved in the document editor of the classic page is taken back too", (t) => {
  const room = fixture(t), file = DOCS + "pricing.md", saved = () => { const now = fs.readFileSync(path.join(room.root, file)); return writeDocReviewDecision(room.root, file, { status: "verified", expectedContentHash: createHash("sha256").update(now).digest("hex") }); };
  saved();
  assert.equal(one(room, "pricing.md").decision, "accepted");
  assert.throws(() => writeSharedProposalFileUnreview(room.root, { expectedProposalHead: room.head, path: file }, { hosted: true }), refused(409), "a hosted team keeps the rule it had");
  unreview(room, file);
  assert.deepEqual([one(room, "pricing.md").decision, one(room, "pricing.md").changed], ["", undefined]);
  decide(room, "accept", [file]);
  assert.equal(one(room, "pricing.md").decision, "accepted");
});

test("a hosted team corrects a drawing and nothing else, as before", (t) => {
  const room = fixture(t), file = DOCS + "pricing.md", correction = Buffer.from("other\n").toString("base64");
  assert.throws(() => writeSharedProposalFileBatchDecision(room.root, { expectedProposalHead: room.head, decision: "accept", files: [file], correction }, { hosted: true }), (error) => error.code === "asset_correction_scope" && error.statusCode === 400);
  assert.throws(() => writeSharedProposalFileUnreview(room.root, { expectedProposalHead: room.head, path: file, restore: true }, { hosted: true }), refused(400));
  assert.equal(said(room)["pricing.md"], "");
});

test("a file with masked values is decided as a whole", (t) => {
  const file = DOCS + ".mcp.json", room = fixture(t, (root) => put(root, file, JSON.stringify({ mcpServers: { one: { command: "one", env: { API_KEY: "sk-very-secret-value-1234567890" } } } }, null, 2) + "\n"));
  const read = readSharedReviewFile(room.root, file);
  assert.equal(read.masked, true); assert.doesNotMatch(JSON.stringify(read) + text(read.afterBase64), /very-secret/);
  assert.throws(() => decide(room, "accept", [file], { correction: read.afterBase64 }), (error) => error.statusCode >= 400);
  decide(room, "accept", [file]);
  assert.match(fs.readFileSync(path.join(room.root, file), "utf8"), /very-secret/, "the real value is what is accepted");
});

test("200 files at a time, but a new project would be one decision whatever its number of files", (t) => {
  const many = Array.from({ length: 201 }, (_, i) => DOCS + "many/page-" + i + ".md"), room = fixture(t, (root) => { for (const file of many) put(root, file, "# Page\n"); });
  assert.throws(() => decide(room, "accept", many), (error) => error.code === "shared_context_review_batch_too_large" && /maximum 200/.test(error.message));
  assert.equal(decide(room, "accept", many.slice(0, 200)).reviewFiles.files.filter((file) => file.decision === "accepted").length, 200);
  // The rules of a proposal let a new project have two files today. The limit does not depend on that: the same room, read as a new project.
  const { review, files } = readSharedReviewFiles(room.root), all = files.map((file) => file.path), kept = String(execFileSync("grep", ["-rl", "--include=*.json", '"authorityId": "' + review.authorityId, process.env.CONTEXT_ROOM_SHARED_HOME])).trim().split("\n");
  for (const note of kept) { const value = JSON.parse(fs.readFileSync(note, "utf8")); if ("createsProject" in value) { fs.chmodSync(note, 0o600); fs.writeFileSync(note, JSON.stringify({ ...value, createsProject: true }, null, 2) + "\n"); } }
  assert.equal(readSharedReviewFiles(room.root).review.createsProject, true);
  unreview(room, many[0]);
  assert.throws(() => decide(room, "accept", many), (error) => error.code === "shared_project_creation_review_partial");
  assert.equal(decide(room, "accept", all).reviewFiles.files.filter((file) => file.decision === "accepted").length, 206);
});

test("a new project is accepted, taken back and put on main as a whole", (t) => {
  const room = creation(t), first = "projects/orbit/docs/README.md", states = () => [...new Set(readSharedReviewFiles(room.root).files.map((file) => file.changed || file.decision))];
  assert.equal(room.files.length, 2);
  assert.throws(() => decide(room, "accept", room.files.slice(1)), (error) => error.code === "shared_project_creation_review_partial");
  decide(room, "accept", room.files); assert.deepEqual(states(), ["accepted"]);
  const back = unreview(room, first);
  assert.deepEqual(states(), [""]); assert.equal(back.reviewFiles.files.length, room.files.length);
  decide(room, "accept", room.files);
  put(room.root, first, "# Changed\n");
  assert.throws(() => unreview(room, "projects.json"), (error) => error.statusCode === 409 && error.message.includes(first), "another file changed: it is named, nothing is replaced");
  assert.deepEqual(states().sort(), ["accepted", "after-decision"]);
  unreview(room, first, { restore: true }); assert.deepEqual(states(), [""]);
  decide(room, "accept", room.files);
  assert.equal(acceptSharedReview(room.root, { message: "Accept" }).accepted, true);
  assert.equal(git(room.remote, "ls-tree", "-r", "--name-only", "main", "projects/orbit/").split("\n").length, room.files.length - 1);
});

test("a page of a proposal asks Git once what the proposal changes, and always reads the decisions, the files and the index", (t) => {
  const room = fixture(t), before = contextRoom.sharedReviewManifestReads(), pricing = DOCS + "pricing.md", proposed = fs.readFileSync(path.join(room.root, pricing), "utf8");
  readSharedReviewFiles(room.root); readSharedReviewFiles(room.root);
  for (const name of ["pricing.md", "new.md", "old.md", "handbook.md"]) readSharedReviewFile(room.root, DOCS + name);
  assert.equal(contextRoom.sharedReviewManifestReads() - before, 1);
  put(room.root, pricing, "# Pricing\n\nSomething else.\n");
  assert.equal(one(room, "pricing.md").changed, "before-decision", "a changed file is seen at once");
  put(room.root, pricing, proposed);
  assert.equal(one(room, "pricing.md").changed, undefined);
  decide(room, "accept", [pricing]);
  assert.equal(said(room)["pricing.md"], "accepted"); assert.equal(readSharedReviewFile(room.root, pricing).decision.status, "accepted");
  // Only the index moves: the file on the disk is the accepted one.
  put(room.root, pricing, "# Pricing\n\nStaged by another program.\n"); git(room.root, "add", "--", pricing); put(room.root, pricing, proposed);
  assert.equal(one(room, "pricing.md").changed, "after-decision", "a changed index is seen at once");
  assert.equal(readSharedReviewFile(room.root, pricing).decision, null);
  assert.equal(contextRoom.sharedReviewManifestReads() - before, 1, "a decision asks for nothing again");
});

test("another version of the proposal, or another main, is never shown with the kept changes", (t) => {
  const room = fixture(t, (root) => put(root, DOCS + "long.md", lines({ 5: " costs 12" })), (seed) => put(seed, DOCS + "long.md", lines())); readSharedReviewFiles(room.root);
  const before = contextRoom.sharedReviewManifestReads();
  teammate(room, DOCS + "long.md", lines({ 40: ". Taxes apart" }));
  const moved = reopen(room, { keepDecisions: true });
  assert.notEqual(moved.root, room.root);
  assert.match(text(readSharedReviewFile(moved.root, DOCS + "long.md").beforeBase64), /Taxes apart/);
  assert.match(text(readSharedReviewFile(moved.root, DOCS + "long.md").afterBase64), /costs 12[^]*Taxes apart/);
  assert.equal(contextRoom.sharedReviewManifestReads() - before, 1);
  const authority = path.join(process.env.CONTEXT_ROOM_SHARED_HOME, "review-authority", JSON.parse(fs.readFileSync(path.join(moved.root, ".context-room", "shared-review.json"), "utf8")).authorityId + ".json");
  const stored = JSON.parse(fs.readFileSync(authority, "utf8"));
  fs.writeFileSync(authority, JSON.stringify({ ...stored, proposalFiles: stored.proposalFiles.slice(1) }));
  assert.throws(() => readSharedReviewFiles(moved.root), refused(409), "a list of files that lacks one is refused, kept or not");
});

test("the refs of a proposal are read while another process holds the clone", (t) => {
  const room = fixture(t), module = new URL("../src/shared_context.mjs", import.meta.url).href;
  const [clone] = sharedRepositoryReadLockPaths(); assert.ok(clone);
  // As a fetch does, for as long as the network lasts.
  const answered = withFilesystemLock(clone, () => String(execFileSync(process.execPath, ["--input-type=module", "-e", `import { readPreparedSharedProposalRevision as read } from ${JSON.stringify(module)}; process.stdout.write(read(${JSON.stringify(room.remote)}, { proposal: ${JSON.stringify(room.branch)}, defaultBranch: "main", timeoutMs: 500 }).proposalHead);`], { stdio: ["ignore", "pipe", "ignore"] })), { timeoutMs: 1_000, staleMs: 60_000 });
  assert.equal(answered, room.head);
});

test("a review of two commits that are here opens without the remote; any other commit asks it", (t) => {
  const room = fixture(t), away = room.remote + ".away", open = (more) => reopen(room, { expectedHead: room.head, ...more });
  teammate(room, DOCS + "other.md", "# Other\n"); const main = git(room.seed, "rev-parse", "HEAD"); let opened = null;
  assert.equal(open({ observedBaseRevision: main }).baseRevision, main, "a main that is not here yet is fetched");
  fs.renameSync(room.remote, away);
  try {
    opened = open({ observedBaseRevision: main });
    assert.equal(opened.baseRevision, main);
    assert.match(text(readSharedReviewFile(opened.root, DOCS + "pricing.md").afterBase64), /costs 12/);
    assert.throws(() => open({}), "without the main that the human sees, the remote decides");
    assert.throws(() => open({ observedBaseRevision: "a".repeat(40) }), "another main is never opened from here");
    assert.throws(() => open({ observedBaseRevision: main, expectedHead: "b".repeat(40) }), "nor another proposal");
    decide(opened, "accept", readSharedReviewFiles(opened.root).files.map((file) => file.path));
    assert.throws(() => acceptSharedReview(opened.root, { message: "Accept" }), "putting it on main always asks the remote");
  } finally { fs.renameSync(away, room.remote); }
  assert.equal(acceptSharedReview(opened.root, { message: "Accept" }).accepted, true);
});

test("a review that the Hub prepares is in progress when a human opens it, not before", (t) => {
  const room = fixture(t), status = () => listSharedRepositoryProposals(room.remote).proposals.find((item) => item.branch === room.branch).reviewStatus;
  const project = path.join(room.base, "project"), proposal = createSharedProposal(project, { title: "Second", branch: "proposal/demo/second" });
  git(proposal.root, "config", "user.email", "review@example.test"); git(proposal.root, "config", "user.name", "Review Test");
  put(proposal.root, DOCS + "second.md", "# Second\n"); const head = publishSharedProposal(project, { proposal: proposal.branch }).head;
  const second = () => listSharedRepositoryProposals(room.remote).proposals.find((item) => item.branch === proposal.branch).reviewStatus, before = second();
  const ahead = materializeSharedRepositoryReview(room.remote, { proposal: proposal.branch, expectedHead: head, prepared: true });
  assert.equal(second(), before, "nobody looked at it");
  markSharedReviewOpened(ahead.metadata); markSharedReviewOpened(ahead.metadata);
  assert.equal(second(), status(), "opened, as a review that the human asked for"); assert.notEqual(second(), before);
});

// ---- The folders of the review rooms
const WEEK = 8 * 24 * 60 * 60_000, idOf = (room) => path.basename(authority(room), ".json");
/** What the Hub does after its reviews are made. `later`: as if this time had passed. */
function clean(room, { later = 0, open = [] } = {}) {
  const ids = sharedReviewRoomsToRemove({ open, now: Date.now() + later });
  if (later) for (const id of ids) {
    // The removal asks the same question again: the last use of the room was then.
    const file = path.join(room.base, ".context-room", "shared", "review-authority", id + ".json"), then = new Date(Date.now() - later), stored = JSON.parse(fs.readFileSync(file, "utf8"));
    rewrite(file, (now) => ({ ...now, createdAt: then.toISOString(), ...(now.acceptedAt ? { acceptedAt: then.toISOString() } : {}), ...(now.rejectedAt ? { rejectedAt: then.toISOString() } : {}) }));
    for (const used of [file.replace(/json$/, "opened"), path.join(stored.reviewRoot, ".context-room", "review-state.json"), path.join(stored.reviewRoot, ".context-room", "session-state.json")]) if (fs.existsSync(used)) fs.utimesSync(used, then, then);
  }
  return removeSharedReviewRooms(ids, { open });
}
const more = (word) => (root) => put(root, DOCS + "new.md", "# New\n\n" + word + ".\n");

test("each version of a proposal that nobody opened leaves no folder behind, and its authority stays", (t) => {
  let room = fixture(t); const roots = [], files = [];
  for (let n = 0; n < 6; n += 1) { room = reopen(agent(room, more("Version " + n)), { ...KEEP, prepared: true }); roots.push(room.root); files.push(authority(room)); assert.deepEqual(clean(room).kept, {}); }
  assert.deepEqual(roots.map((root) => fs.existsSync(root)), [false, false, false, false, false, true]);
  assert.ok(files.every((file) => fs.existsSync(file)));
  assert.equal(git(path.join(path.dirname(path.dirname(room.root)), "repository"), "worktree", "list", "--porcelain").includes(roots[0]), false, "Git forgot it too");
  decide(room, "accept", readSharedReviewFiles(room.root).files.map((item) => item.path));
  assert.equal(acceptSharedReview(room.root, { message: "Accept" }).accepted, true);
});

test("a room that a human opened, or that a page shows, stays; seven days after its last use it goes", (t) => {
  const start = fixture(t), first = reopen(agent(start, more("One")), { ...KEEP, prepared: true }), id = idOf(first);
  markSharedReviewOpened({ prepared: true, authorityId: id });
  const second = reopen(agent(first, more("Two")), { ...KEEP, prepared: true });
  assert.deepEqual(clean(second).removed, []); assert.ok(fs.existsSync(first.root));
  assert.deepEqual(clean(second, { later: WEEK, open: [id, idOf(start)] }).removed, [], "a page still asks for it");
  assert.ok(clean(second, { later: WEEK }).removed.includes(id)); assert.equal(fs.existsSync(first.root), false); assert.ok(fs.existsSync(second.root));
});

test("a room goes when the newer one holds every decision, the corrected text and the refusal too", (t) => {
  const start = decided(t); teammate(start, DOCS + "dot.svg", "<svg xmlns='http://www.w3.org/2000/svg'><g/></svg>");
  const room = reopen(agent(start, more("Said again")), KEEP), before = said(room), id = idOf(start);
  assert.deepEqual([before["pricing.md"], before["old.md"], before["long.md"]], ["accepted", "rejected", "accepted"]);
  assert.deepEqual(clean(room, { later: WEEK }), { removed: [id], kept: {} });
  assert.equal(fs.existsSync(start.root), false); assert.deepEqual(said(room), before);
  assert.equal(text(readSharedReviewFile(room.root, DOCS + "pricing.md").acceptedBase64), mine);
});

test("a decision, a text or a file that is only in an old room keeps its folder as it is", (t) => {
  const own = "# Pricing\n\nMy own text.\n";
  for (const [name, change, why] of [
    ["a decision that the agent made old", (room) => decide(room, "accept", [DOCS + "new.md"]), /decision on .*new\.md/],
    ["a text that was not decided", (room) => put(room.root, DOCS + "pricing.md", own), /pricing\.md was changed here/],
    ["a file of somebody", (room) => put(room.root, "notes.txt", "mine"), /notes\.txt was changed here/],
    ["a file that Git ignores", (room) => { fs.appendFileSync(path.join(git(room.root, "rev-parse", "--path-format=absolute", "--git-common-dir"), "info", "exclude"), "\nsecret.env\n"); put(room.root, "secret.env", "mine"); }, /secret\.env was changed here/],
    ["a remark of the human", (room) => put(room.root, ".context-room/agent-annotations.json", "{}"), /agent-annotations\.json was changed here/],
    ["a commit", (room) => git(room.root, "commit", "-qam", "Mine"), /history moved/],
    ["a damaged state", (room) => put(room.root, ".context-room/review-state.json", "{"), /JSON/],
  ]) {
    const start = fixture(t); change(start);
    const listed = () => execFileSync("find", [start.root, "-type", "f", "-not", "-path", "*/.context-room/*", "-exec", "shasum", "{}", "+"]).toString(), before = listed(), head = git(start.root, "rev-parse", "HEAD");
    const room = reopen(agent(start, more("Said again")), KEEP), told = clean(room, { later: WEEK });
    assert.deepEqual(told.removed, [], name); assert.match(told.kept[idOf(start)], why, name);
    assert.equal(listed(), before, name); assert.equal(git(start.root, "rev-parse", "HEAD"), head, name);
  }
});

test("the folder of a review that was sent or rejected goes after seven days, and its status stays the same", (t) => {
  const room = fixture(t), id = idOf(room), status = () => listSharedRepositoryProposals(room.remote, { includeTerminal: true }).proposals.find((item) => item.branch === room.branch)?.reviewStatus;
  decide(room, "accept", readSharedReviewFiles(room.root).files.map((item) => item.path)); assert.equal(acceptSharedReview(room.root, { message: "Accept" }).accepted, true);
  // A branch that GitHub still has: its status says what this computer sent.
  git(room.remote, "update-ref", "refs/heads/" + room.branch, room.head); const before = status(); assert.equal(before, "merged"); assert.deepEqual(clean(room).removed, []);
  assert.deepEqual(clean(room, { later: WEEK }), { removed: [id], kept: {} });
  assert.equal(fs.existsSync(room.root), false); assert.equal(status(), before);
});

test("a folder that is not a room of this proposal is never removed", (t) => {
  const start = fixture(t), room = reopen(agent(start, more("Said again")), KEEP), elsewhere = path.join(start.base, "mine");
  put(elsewhere, "text.md", "mine"); put(elsewhere, ".context-room/shared-review.json", fs.readFileSync(path.join(start.root, ".context-room/shared-review.json"), "utf8"));
  const file = authority(start); rewrite(file, (now) => ({ ...now, reviewRoot: elsewhere }));
  assert.deepEqual(clean(room, { later: WEEK }).removed, []); assert.equal(fs.readFileSync(path.join(elsewhere, "text.md"), "utf8"), "mine");
  rewrite(file, (now) => ({ ...now, reviewRoot: path.join(start.base, "project") }));
  assert.deepEqual(clean(room, { later: WEEK }).removed, []); assert.ok(fs.existsSync(path.join(start.base, "project")));
  rewrite(file, (now) => ({ ...now, reviewRoot: start.root })); rewrite(authority(room), (now) => ({ ...now, corrected: { "a.png": { hash: "", at: path.join(start.root, "a.png") } } }));
  assert.deepEqual(clean(room, { later: WEEK }).removed, [], "the picture that a human corrected is still shown from there");
});

/** What a new process reads, and what this one says from what it kept. */
const MODULE = new URL("../src/context_room.mjs", import.meta.url).href;
const cold = (root) => JSON.parse(String(execFileSync(process.execPath, ["--input-type=module", "-e", `
  const R = await import(${JSON.stringify(MODULE)}); const root = ${JSON.stringify(root)};
  const list = R.readSharedReviewFiles(root); process.stdout.write(JSON.stringify({ list, each: list.files.map((f) => R.readSharedReviewFile(root, f.path)) }));`], { maxBuffer: 1e8, stdio: ["ignore", "pipe", "inherit"] })));
const warm = (root) => { const list = readSharedReviewFiles(root); return JSON.parse(JSON.stringify({ list, each: list.files.map((f) => readSharedReviewFile(root, f.path)) })); };
test("40 changes in any order: a process that kept its answers says the same as a new one", (t) => {
  let seed = 7; const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  let room = fixture(t, (root) => { put(root, DOCS + "long.md", lines({ 5: " costs 12" })); }, (s) => put(s, DOCS + "long.md", lines()));
  const F = ["pricing.md", "new.md", "page.html", "old.md", "handbook.md", "long.md"], log = [];
  const quiet = (name, f) => { try { f(); log.push(name); } catch (e) { log.push(name + " refused " + (e.code || e.message).slice(0, 60)); } };
  for (let i = 0; i < 40; i++) {
    const f = F[rnd(F.length)], p = path.join(room.root, DOCS + f);
    [ () => quiet("accept " + f, () => decide(room, "accept", [DOCS + f])),
      () => quiet("reject " + f, () => decide(room, "reject", [DOCS + f])),
      () => quiet("unreview " + f, () => unreview(room, DOCS + f)),
      () => quiet("write " + f, () => fs.writeFileSync(p, "# Other " + i + "\n")),
      () => quiet("stage " + f, () => git(room.root, "add", "-A", "--", DOCS + f)),
      () => quiet("chmod " + f, () => fs.chmodSync(p, 0o755)),
      () => quiet("restore " + f, () => unreview(room, DOCS + f, { restore: true })),
      () => quiet("remove " + f, () => fs.rmSync(p, { force: true })),
      () => quiet("correct " + f, () => decide(room, "accept", [DOCS + "pricing.md"], { correction: Buffer.from("# Pricing\n\nMine " + i + ".\n").toString("base64") })),
      () => quiet("main+reopen", () => { teammate(room, DOCS + (i % 2 ? "elsewhere-" + i + ".md" : "long.md"), i % 2 ? "# E\n" : lines({ 40: ". More " + i })); room = reopen(room, { keepDecisions: true }); }),
      () => quiet("same size, same mtime " + f, () => { const s = fs.statSync(p), b = fs.readFileSync(p); b[b.length - 2] ^= 1; fs.writeFileSync(p, b); fs.utimesSync(p, s.atime, s.mtime); }),
    ][rnd(11)]();
    let w, c; try { w = warm(room.root); } catch (e) { w = "throws " + e.code; } try { c = cold(room.root); } catch (e) { c = "throws"; }
    if (typeof c === "string") assert.equal(typeof w, "string", log.join(" | ")); else assert.deepEqual(w, c, log.join(" | "));
  }
});

/** The Git commands of this process that `work` starts. */
function gitStarts(work) {
  const trace = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "git-starts-")), "trace.json"), before = process.env.GIT_TRACE2_EVENT;
  process.env.GIT_TRACE2_EVENT = trace;
  try { work(); } finally { if (before === undefined) delete process.env.GIT_TRACE2_EVENT; else process.env.GIT_TRACE2_EVENT = before; }
  const starts = fs.existsSync(trace) ? fs.readFileSync(trace, "utf8").split("\n").filter((line) => line.includes('"event":"start"')).length : 0;
  fs.rmSync(path.dirname(trace), { recursive: true, force: true });
  return starts;
}

test("a proposal of many files is checked with as many Git commands as a small one, and each file is still checked", (t) => {
  const many = (count, extra = () => {}) => fixture(t, (root) => { for (let index = 0; index < count; index += 1) put(root, DOCS + "many-" + index + ".md", "# " + index + "\n\nÉcrit.\n"); extra(root); });
  const few = gitStarts(() => many(2)), more = gitStarts(() => many(42));
  assert.ok(more - few < 40, `${more - few} Git commands more for 40 files more`);
  assert.throws(() => many(3, (root) => put(root, DOCS + "bad.md", Buffer.from([35, 32, 255, 254, 10]))), /UTF-8 text files: projects\/demo\/docs\/bad\.md/);
  assert.throws(() => many(3, (root) => put(root, DOCS + "huge.md", "x".repeat(8 * 1024 * 1024))), /too large/);
});

test("the refs of a proposal are the ones of Git, packed or not, and ask for no Git", (t) => {
  const room = fixture(t), read = (proposal = room.branch, defaultBranch = "main") => readPreparedSharedProposalRevision(room.remote, { proposal, defaultBranch });
  const main = git(room.seed, "rev-parse", "HEAD"), expected = { base: main, head: room.head, status: "active" }, seen = (value) => ({ base: value.baseRevision, head: value.proposalHead, status: value.proposalState.status });
  assert.deepEqual(seen(read()), expected); assert.deepEqual(seen(read(room.branch, "")), expected);
  git(room.remote, "pack-refs", "--all"); assert.deepEqual(seen(read()), expected);
  teammate(room, DOCS + "other.md", "# Other\n"); assert.equal(read().baseRevision, git(room.seed, "rev-parse", "HEAD"), "a ref that moved after it was packed");
  assert.equal(gitStarts(() => read()), 0);
  assert.equal(read("proposal/demo/none").proposalHead, "");
});
