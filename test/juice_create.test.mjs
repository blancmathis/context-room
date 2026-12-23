import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createFolder, createMarkdownFile, initializeContextRoomProject } from "../src/context_room.mjs";
import { contextHubProjectSharedRecovery, contextHubSharedRecoveryOperationLabel, documentIdForUiPath, documentIdProblem, markdownCreateBody, markdownFileNameFromName, slugifyUiId } from "../src/ui/create.mjs";

// What the « create » windows of /?ui=juice stand on: the names both pages give, and what the server never does.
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
