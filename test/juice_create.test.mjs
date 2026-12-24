import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { listContextHubProjects, registerContextHubProject } from "../src/context_hub.mjs";
import { createContextHubProject, createFolder, createMarkdownFile, createMemoryServer, initializeContextRoomProject } from "../src/context_room.mjs";
import { contextHubProjectSharedRecovery, contextHubSharedRecoveryOperationLabel } from "../src/ui/shared-recovery.mjs";
import { documentIdForUiPath, documentIdProblem, markdownCreateBody, markdownFileNameFromName, slugifyUiId } from "../src/ui/create.mjs";

// What the « create » windows of the new page stand on: the names both pages give, and what the server never does.
const makeProject = (t) => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cr-create-")));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, "project");
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  initializeContextRoomProject(root, { title: "Create", allowedPaths: ["docs/"], watchAllow: ["docs/"] });
  return { base, root, at: (...parts) => path.join(root, ...parts) };
};

test("a title gives the file, its folder and its document ID", () => {
  assert.equal(slugifyUiId("  Été à Paris !  "), "ete-a-paris");
  assert.equal(slugifyUiId("???"), "");
  assert.equal(markdownFileNameFromName("Release plan"), "release-plan.md");
  assert.equal(markdownFileNameFromName("Release plan.md"), "release-plan.md");
  assert.equal(markdownFileNameFromName("../../etc/passwd"), "etc-passwd.md");
  assert.equal(markdownFileNameFromName(""), "new-document.md");
  assert.equal(documentIdForUiPath("docs/engineering/release-plan.md"), "engineering.release-plan");
  assert.equal(documentIdForUiPath("docs/release-plan.md"), "document.release-plan");
  for (const good of ["engineering.release-plan", "a.b.c"]) assert.equal(documentIdProblem(good), "");
  for (const bad of ["", "one", "A.b", "a..b", "a.-b", "a.b_c"]) assert.notEqual(documentIdProblem(bad), "");
  assert.deepEqual(markdownCreateBody({ path: "docs/a.md", title: "A", id: "document.a", dependsOn: " x.y \n\n z.t" }),
    { path: "docs/a.md", title: "A", templateId: "context-golden", applyTemplate: true, metadata: { id: "document.a", depends_on: ["x.y", "z.t"] } });
});

test("only a recovery with its three identities can be named, wherever the Hub puts it", () => {
  const recovery = { status: "recovery-required", transactionId: "t", projectId: "p", logicalProjectId: "l", operation: "connect" };
  for (const project of [{ sharedRecovery: recovery }, { sharedRecoveries: [recovery] }, { worktrees: [{}, { sharedRecovery: recovery }] }]) assert.equal(contextHubProjectSharedRecovery(project), recovery);
  for (const project of [null, {}, { sharedRecovery: { ...recovery, transactionId: "" } }, { sharedRecovery: { ...recovery, status: "done" } }, { sharedRecovery: { status: "recovery-required", scope: "global" } }]) assert.equal(contextHubProjectSharedRecovery(project), null);
  assert.equal(contextHubSharedRecoveryOperationLabel(recovery), "Connect project");
});

test("a new document makes its new folder, and never replaces a file", (t) => {
  const { root, at } = makeProject(t);
  const saved = createMarkdownFile(root, { path: "docs/research/plan.md", title: "Plan", templateId: "context-golden", applyTemplate: true, metadata: { id: "research.plan", depends_on: ["a.b"] } });
  assert.equal(saved.path, "docs/research/plan.md");
  const text = fs.readFileSync(at("docs/research/plan.md"), "utf8");
  assert.match(text, /research\.plan/);
  assert.match(text, /a\.b/);
  // The second tab, or the second press.
  assert.throws(() => createMarkdownFile(root, { path: "docs/research/plan.md", title: "Other", applyTemplate: true }), /already exists/);
  assert.equal(fs.readFileSync(at("docs/research/plan.md"), "utf8"), text);
});

test("a document or a folder never leaves the project, by its path or by a link", (t) => {
  const { base, root, at } = makeProject(t), outside = path.join(base, "outside");
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, at("docs/linked"), "dir");
  for (const target of ["docs/linked/plan.md", "../outside/plan.md", "docs/../../outside/plan.md", path.join(outside, "plan.md")]) assert.throws(() => createMarkdownFile(root, { path: target, title: "Plan" }), undefined, target);
  for (const target of ["docs/linked/deep", "../outside/deep", path.join(outside, "deep"), "docs/linked"]) assert.throws(() => createFolder(root, { path: target }), undefined, target);
  assert.deepEqual(fs.readdirSync(outside), []);
  assert.throws(() => createMarkdownFile(root, { path: "docs/linked/plan.md", title: "Plan" }), /symlink|symbolic link|outside/i, "the window reads these words to say what to do");
});

test("the server says why it refuses to create: 409 for a taken name, 400 for a path it does not take", async (t) => {
  const { base, root, at } = makeProject(t), outside = path.join(base, "outside"), previous = process.env.CONTEXT_ROOM_HUB_HOME;
  process.env.CONTEXT_ROOM_HUB_HOME = path.join(base, "hub");
  t.after(() => { if (previous === undefined) delete process.env.CONTEXT_ROOM_HUB_HOME; else process.env.CONTEXT_ROOM_HUB_HOME = previous; });
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, at("docs/linked"), "dir");
  fs.mkdirSync(at("docs/taken"));
  fs.writeFileSync(at("docs/plan.md"), "Mine.\n");
  fs.mkdirSync(at("docs/locked"), { mode: 0o555 });
  const room = createMemoryServer({ root });
  await new Promise((resolve) => room.server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => { room.server.close(resolve); room.server.closeAllConnections(); }));
  const post = async (kind, body) => {
    const response = await fetch("http://127.0.0.1:" + room.server.address().port + "/api/" + kind + "/create", { method: "POST", headers: { "content-type": "application/json", "x-context-room-owner-nonce": room.ownerMutationNonce }, body: JSON.stringify(body) });
    return [response.status, await response.json()];
  };
  for (const [kind, target, status, code, says] of [
    ["markdown", "docs/plan.md", 409, "create_path_exists", /^Markdown file already exists: docs\/plan\.md$/],
    ["folder", "docs/taken", 409, "create_path_exists", /^Folder already exists: docs\/taken$/],
    ["markdown", "docs/linked/plan.md", 400, "create_path_refused", /symbolic link/],
    ["folder", "docs/linked/deep", 400, "create_path_refused", /symbolic link/],
    ["markdown", "../outside/plan.md", 400, "create_path_refused", /escapes repository root/],
    ["folder", "", 400, "create_path_refused", /required/],
    ["markdown", "docs/plan.txt", 400, "create_path_refused", /must be Markdown/],
    ...(process.getuid?.() === 0 ? [] : [
      ["markdown", "docs/locked/plan.md", 403, "create_path_not_writable", /^This folder cannot be written\. Choose another folder\.$/],
      ["folder", "docs/locked/deep", 403, "create_path_not_writable", /^This folder cannot be written\. Choose another folder\.$/],
    ]),
  ]) {
    const [got, body] = await post(kind, { path: target, title: "Plan", applyTemplate: true });
    assert.deepEqual([got, body.code], [status, code], kind + " " + target + ": " + JSON.stringify(body));
    assert.match(body.error, says);
    assert.equal(JSON.stringify(body).includes(base), false, "no path of this computer in the answer");
  }
  assert.equal(fs.readFileSync(at("docs/plan.md"), "utf8"), "Mine.\n");
  assert.deepEqual(fs.readdirSync(outside), []);
});

test("a new project never takes the place of a known project whose folder is away", (t) => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cr-create-"))), previous = process.env.CONTEXT_ROOM_HUB_HOME;
  process.env.CONTEXT_ROOM_HUB_HOME = path.join(base, "hub");
  t.after(() => { if (previous === undefined) delete process.env.CONTEXT_ROOM_HUB_HOME; else process.env.CONTEXT_ROOM_HUB_HOME = previous; fs.rmSync(base, { recursive: true, force: true }); });
  const root = path.join(base, "projects", "orbit"), shared = { repository: path.join(base, "team.git"), projectId: "orbit" };
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  initializeContextRoomProject(root, { title: "Orbit", allowedPaths: ["docs/"], watchAllow: ["docs/"] });
  const { id } = registerContextHubProject(root, { title: "Orbit", shared });
  fs.renameSync(root, path.join(base, "elsewhere"));
  const make = (folderName) => createContextHubProject({ computerRoot: base, parent: path.join(base, "projects"), folderName, title: "Orbit" });
  for (const name of process.platform === "darwin" ? ["orbit", "Orbit"] : ["orbit"]) assert.throws(() => make(name), (error) => error.statusCode === 409 && error.code === "context_hub_project_unreachable" && /not reachable/.test(error.message));
  assert.equal(fs.existsSync(root), false);
  const kept = listContextHubProjects({ readOnly: true }).filter((entry) => entry.root === root);
  assert.deepEqual(kept.map((entry) => [entry.id, entry.shared?.projectId]), [[id, "orbit"]]);
  assert.equal(make("orbit-2").registered.title, "Orbit");
});
