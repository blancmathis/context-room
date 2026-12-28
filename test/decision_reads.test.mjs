import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { initializeContextRoomProject, readDocReviewState, writeDocReviewDecision } from "../src/context_room.mjs";

function room(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "context-room-decision-"))), root = path.join(base, "project");
  const before = process.env.CONTEXT_ROOM_HUB_HOME;
  process.env.CONTEXT_ROOM_HUB_HOME = path.join(base, "hub");
  t.after(() => {
    if (before === undefined) delete process.env.CONTEXT_ROOM_HUB_HOME; else process.env.CONTEXT_ROOM_HUB_HOME = before;
    fs.rmSync(base, { recursive: true, force: true });
  });
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  for (let i = 0; i < 40; i += 1) fs.writeFileSync(path.join(root, "docs", `page-${i}.md`), `# Page ${i}\n`);
  fs.writeFileSync(path.join(root, "docs", "base.md"), "---\ncontext_room:\n  id: product.review.base\n---\n\n# Base\n");
  fs.writeFileSync(path.join(root, "docs", "child.md"), "---\ncontext_room:\n  id: product.review.child\n  depends_on: [product.review.base]\n---\n\n# Child\n");
  initializeContextRoomProject(root, { allowedPaths: ["docs/"], watchAllow: ["docs/"] });
  return root;
}
/** The documents that `run` reads. */
function reads(run) {
  const read = fs.readFileSync, seen = new Set();
  fs.readFileSync = (file, ...rest) => { if (/\/docs\/[\w-]+\.md$/.test(String(file)) && !/baseline/.test(String(file))) seen.add(path.basename(String(file))); return read(file, ...rest); };
  try { run(); } finally { fs.readFileSync = read; }
  return [...seen];
}

test("a decision on a document without dependencies reads this document, not the whole project", (t) => {
  const root = room(t);
  assert.deepEqual(reads(() => writeDocReviewDecision(root, "docs/page-3.md", { status: "verified" })), ["page-3.md"]);
  const { status, dependencyVersions } = readDocReviewState(root).reviews["docs/page-3.md"];
  assert.deepEqual({ status, dependencyVersions }, { status: "verified", dependencyVersions: {} });
  // The checks of the decision are the same.
  assert.throws(() => writeDocReviewDecision(root, "docs/page-4.md", { status: "verified", expectedContentHash: "other" }), { code: "review_revision_conflict" });
  assert.throws(() => writeDocReviewDecision(root, "docs/page-4.md", { status: "verified", expectedDependencyVersions: { "product.review.base": "1" } }), { code: "review_revision_conflict" });
});

test("a decision on a document with dependencies still names their accepted versions, and refuses other ones", (t) => {
  const root = room(t);
  const base = writeDocReviewDecision(root, "docs/base.md", { status: "verified" });
  assert.throws(() => writeDocReviewDecision(root, "docs/child.md", { status: "verified", expectedDependencyVersions: { "product.review.base": "old" } }), { code: "review_revision_conflict" });
  const child = writeDocReviewDecision(root, "docs/child.md", { status: "verified", expectedDependencyVersions: { "product.review.base": base.contentHash } });
  assert.deepEqual(child.dependencyVersions, { "product.review.base": base.contentHash });
});
