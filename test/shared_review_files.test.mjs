import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { acceptSharedReview, connectSharedContext, createSharedProposal, initializeSharedRepository, materializeSharedReview, publishSharedProposal } from "../src/shared_context.mjs";
import { createMemoryServer, initializeContextRoomProject, readSharedReviewFile, readSharedReviewFiles, readSharedReviewResource, writeSharedProposalFileBatchDecision, writeSharedProposalFileUnreview } from "../src/context_room.mjs";

const git = (cwd, ...args) => String(execFileSync("git", args, { cwd, stdio: ["ignore", "pipe", "pipe"] })).trim();
const put = (root, rel, content) => { const target = path.join(root, rel); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, content); };
const text = (base64) => Buffer.from(base64, "base64").toString("utf8");
const DOCS = "projects/demo/docs/";

/** A team repository on the disk only, with one proposal that changes, adds, removes and renames a file. */
function fixture(t) {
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
  const head = publishSharedProposal(project, { proposal: proposal.branch }).head;
  const root = materializeSharedReview(project, { proposal: proposal.branch, expectedHead: head }).reviewRoot;
  initializeContextRoomProject(root, { allowedPaths: ["projects/demo/"], watchAllow: ["projects/demo/"] });
  return { root, head, remote };
}
const decide = (room, decision, files, extra = {}) => writeSharedProposalFileBatchDecision(room.root, { expectedProposalHead: room.head, decision, files, ...extra });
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
