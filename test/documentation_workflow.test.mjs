import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { initializeContextRoomProject, writeMemoryWebappSettings, readMemoryWebappSettings, writeDocReviewBaseline, writeDocReviewDecision, readMemoryFile, readFileDiff,
  revertMemoryFile, saveHumanReviewedFile, buildDocQaReport, createLocalDocumentationProposal,
  submitLocalDocumentationProposal, reviewLocalDocumentationProposal, contextHubUiState, runAuthorizedReviewCleanup,
  createMemoryServer, listStartupContextFiles, readStartupContextFile, readStartupSkillFile, rejectDirectDocumentationChange, proposeDocumentMove, proposeDocumentationMap, documentationDriftReport, documentationTidyReport, localProposalDocumentChecks, localProposalFileDocumentChecks, withReviewDocumentChecks, readReviewBaseFile } from "../src/context_room.mjs";
import { backgroundWorkerGroupsForRoot, refreshReviewDocumentIndexes, reviewDocumentIndexStats } from "../src/context_room.mjs";
import { writeReviewCleanupPolicy, recentReviewCleanupReceipts } from "../src/review_cleanup.mjs";
import { registerContextHubProject } from "../src/context_hub.mjs";
import { inspectLocalProposal, readLocalProposalBlockMap, readLocalProposalFile } from "../src/local_proposals.mjs";
import { buildDocumentationCorpus, buildDocumentationMap, buildDocumentationNavigation, readDocumentation, estimateTokens } from "../src/documentation.mjs";
import { markdownBlocks, proposalBlockMap } from "../src/block_map.mjs";
import { DOC_TIDY_RULES } from "../src/doc_tidy.mjs";
import { TIDY_SKILLS, tidyOrder } from "../src/doc_tidy_orders.mjs";
import { visualGuide } from "../src/visual_guide.mjs";

function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "cr-document-workflow-")), root = path.join(base, "project");
  const previous = {};
  for (const name of ["CONTEXT_ROOM_HUB_HOME", "CONTEXT_ROOM_SHARED_HOME", "CONTEXT_ROOM_REVIEW_AUTHORITY_HOME"]) {
    previous[name] = process.env[name]; process.env[name] = path.join(base, name);
  }
  t.after(() => { for (const [name, value] of Object.entries(previous)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } fs.rmSync(base, { recursive: true, force: true }); });
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  for (const name of ["a", "b"]) fs.writeFileSync(path.join(root, `docs/${name}.md`), `# ${name}\n\nAccepted ${name}.\n`);
  initializeContextRoomProject(root, { allowedPaths: ["docs/"], watchAllow: ["docs/"] });
  writeMemoryWebappSettings(root, { startupContext: { enabled: false }, startupSkills: { enabled: false }, startupHooks: { enabled: false } });
  for (const name of ["a", "b"]) writeDocReviewDecision(root, `docs/${name}.md`, { status: "verified" });
  return root;
}

test("Startup human saves require owner authority and accept only the exact saved document", async t => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, "AGENTS.md"), "# Project instructions\n");
  fs.mkdirSync(path.join(root, "skills/demo"), { recursive: true });
  fs.writeFileSync(path.join(root, "skills/demo/SKILL.md"), "# Demo skill\n");
  writeMemoryWebappSettings(root, {
    startupContext: { enabled: true, projectOnly: true, fileNames: ["AGENTS.md"], globalPaths: [] },
    startupSkills: { enabled: true, projectOnly: true, folderNames: ["skills"] },
  });
  const room = createMemoryServer({ root });
  await new Promise(resolve => room.server.listen(0, "127.0.0.1", resolve));
  try {
    const origin = `http://127.0.0.1:${room.server.address().port}`;
    const order = listStartupContextFiles(root)[0].startupContext.order;
    const cases = [
      { endpoint: "startup-context", selector: { order }, current: readStartupContextFile(root, order) },
      { endpoint: "startup-skills", selector: { folder: 1, skill: "demo" }, current: readStartupSkillFile(root, 1, "demo") },
    ];
    for (const { endpoint, selector, current } of cases) {
      const reviewPath = current.startupContext.explorerPath;
      const content = current.content + "\nHuman correction.\n";
      const body = JSON.stringify({ ...selector, content, expectedContentHash: current.contentHash });
      const request = nonce => fetch(`${origin}/api/${endpoint}/file`, { method: "POST", headers: { "content-type": "application/json", ...(nonce ? { "x-context-room-owner-nonce": nonce } : {}) }, body });
      assert.equal((await request()).status, 403);
      const response = await request(room.ownerMutationNonce), result = await response.json();
      assert.equal(response.status, 200, JSON.stringify(result));
      assert.equal(result.accepted, true);
      assert.equal(result.content, content);
      assert.equal(buildDocQaReport(root).queue.some(item => item.path === reviewPath), false);
      fs.writeFileSync(path.join(root, reviewPath), "Later agent change");
      assert.equal((await request(room.ownerMutationNonce)).status, 409);
      assert.equal(fs.readFileSync(path.join(root, reviewPath), "utf8"), "Later agent change");
      assert.equal(buildDocQaReport(root).queue.some(item => item.path === reviewPath), true);
    }
  } finally {
    await new Promise(resolve => { room.server.close(resolve); room.server.closeAllConnections?.(); });
    await room.waitForShutdown();
  }
});

test("a human save accepts only its exact correction, keeping other and subsequent changes pending", (t) => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, "docs/b.md"), "Pending b");
  const current = readMemoryFile(root, "docs/a.md");
  const saved = saveHumanReviewedFile(root, "docs/a.md", "# Human correction\n", { expectedContentHash: current.contentHash });
  assert.equal(saved.accepted, true);
  assert.deepEqual(buildDocQaReport(root).queue.map((entry) => entry.path), ["docs/b.md"]);
  fs.writeFileSync(path.join(root, "docs/a.md"), "Later agent content");
  assert.equal(buildDocQaReport(root).queue.length, 2);
  const accepted = buildDocumentationCorpus(root).documents.find((entry) => entry.path === "docs/a.md");
  assert.equal(accepted.rawContent, "# Human correction\n");
  assert.throws(() => saveHumanReviewedFile(root, "docs/a.md", "Stale human edit", { expectedContentHash: current.contentHash }), /changed before saving/);
  assert.equal(fs.readFileSync(path.join(root, "docs/a.md"), "utf8"), "Later agent content");
});

test("a human save never leaves the file missing: a reader in another process always finds it (T-c1 L10)", async (t) => {
  const root = fixture(t), abs = path.join(root, "docs/a.md");
  const { spawn } = await import("node:child_process");
  const reader = spawn(process.execPath, ["-e", `const fs = require("fs"); let missing = 0, reads = 0; const end = Date.now() + 4000;
    while (Date.now() < end && !fs.existsSync(process.argv[2] + ".stop")) { try { fs.readFileSync(process.argv[1]); reads++; } catch (e) { if (e.code === "ENOENT") missing++; } }
    process.stdout.write(JSON.stringify({ missing, reads }));`, abs, abs], { stdio: ["ignore", "pipe", "inherit"] });
  let out = "";
  reader.stdout.on("data", (chunk) => { out += chunk; });
  const done = new Promise((resolve) => reader.on("close", resolve));
  await new Promise((resolve) => setTimeout(resolve, 150));
  for (let index = 0; index < 5; index += 1) {
    const current = readMemoryFile(root, "docs/a.md");
    saveHumanReviewedFile(root, "docs/a.md", "# a\n\nSave " + index + "\n", { expectedContentHash: current.contentHash });
  }
  fs.writeFileSync(abs + ".stop", "");
  await done;
  fs.rmSync(abs + ".stop");
  const result = JSON.parse(out);
  assert.ok(result.reads > 0);
  assert.equal(result.missing, 0);
  assert.equal(fs.readFileSync(abs, "utf8"), "# a\n\nSave 4\n");
  assert.deepEqual(fs.readdirSync(path.join(root, "docs")).filter((name) => name.startsWith(".context-room")), []);
  assert.deepEqual(buildDocQaReport(root).queue.map((entry) => entry.path), []);
});

test("no-Git direct rejection restores modified, deleted, and renamed files and preserves rejected bytes", (t) => {
  const root = fixture(t), a = path.join(root, "docs/a.md"), original = fs.readFileSync(a, "utf8");
  fs.writeFileSync(a, "Agent edit");
  const revision = readFileDiff(root, "docs/a.md");
  assert.equal(revision.changed, true);
  const rejected = revertMemoryFile(root, "docs/a.md", { expectedRevision: revision.revision });
  assert.equal(fs.readFileSync(a, "utf8"), original);
  assert.ok(rejected.backupPath);
  fs.unlinkSync(a);
  const deleted = readFileDiff(root, "docs/a.md");
  assert.equal(deleted.changeKind, "deleted");
  revertMemoryFile(root, "docs/a.md", { expectedRevision: deleted.revision });
  assert.equal(fs.readFileSync(a, "utf8"), original);
  const moved = path.join(root, "docs/moved.md"); fs.renameSync(a, moved);
  const rename = readFileDiff(root, "docs/moved.md");
  assert.equal(rename.oldPath, "docs/a.md");
  revertMemoryFile(root, "docs/moved.md", { expectedRevision: rename.revision });
  assert.equal(fs.existsSync(moved), false);
  assert.equal(fs.readFileSync(a, "utf8"), original);
  fs.writeFileSync(path.join(root, "docs/new.md"), "New agent document");
  const added = readFileDiff(root, "docs/new.md");
  assert.equal(added.changeKind, "added");
  const removed = revertMemoryFile(root, "docs/new.md", { expectedRevision: added.revision });
  assert.ok(removed.backupPath);
  assert.equal(fs.existsSync(path.join(root, "docs/new.md")), false);
  assert.equal(buildDocQaReport(root).queue.length, 0);
});

test("no-Git rejection refuses a newer disk revision without touching either accepted baseline or newer content", (t) => {
  const root = fixture(t), file = path.join(root, "docs/a.md");
  fs.writeFileSync(file, "First edit"); const first = readFileDiff(root, "docs/a.md");
  fs.writeFileSync(file, "Newer edit");
  assert.throws(() => revertMemoryFile(root, "docs/a.md", { expectedRevision: first.revision }), /changed|revision/i);
  assert.equal(fs.readFileSync(file, "utf8"), "Newer edit");
  assert.match(buildDocumentationCorpus(root).documents.find((entry) => entry.path === "docs/a.md").rawContent, /Accepted a/);
});

test("direct rejection refuses a mode change since the human selected the document", t => {
  const root = fixture(t), file = path.join(root, "docs/a.md");
  fs.writeFileSync(file, "Pending change"); fs.chmodSync(file, 0o644);
  const selected = buildDocQaReport(root).queue.find(item => item.path === "docs/a.md");
  assert.equal(selected.resourceMode, "100644");
  fs.chmodSync(file, 0o755);
  assert.throws(() => rejectDirectDocumentationChange(root, selected.path, { expectedContentHash: selected.currentHash, expectedResourceMode: selected.resourceMode }), /mode changed/);
  assert.equal(fs.readFileSync(file, "utf8"), "Pending change");
  assert.ok(fs.statSync(file).mode & 0o111);
});

test("a staged Git disagreement blocks local proposal application before changing source bytes", (t) => {
  const root = fixture(t);
  const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git(["init"]); git(["config", "user.name", "Test"]); git(["config", "user.email", "test@example.test"]);
  git(["add", "docs"]); git(["commit", "-m", "Initial"]);
  const draft = createLocalDocumentationProposal(root, { title: "Proposed" });
  fs.writeFileSync(path.join(draft.editRoot, "docs/a.md"), "Proposal content");
  const submitted = submitLocalDocumentationProposal(root, draft.id);
  const original = fs.readFileSync(path.join(root, "docs/a.md"), "utf8");
  fs.writeFileSync(path.join(root, "docs/a.md"), "Different staged content"); git(["add", "docs/a.md"]);
  fs.writeFileSync(path.join(root, "docs/a.md"), original);
  assert.throws(() => reviewLocalDocumentationProposal(root, draft.id, { path: "docs/a.md", decision: "accepted", expectedRevision: submitted.submittedRevision }), /staged Git content/);
  assert.equal(fs.readFileSync(path.join(root, "docs/a.md"), "utf8"), original);
  assert.equal(git(["show", ":docs/a.md"]), "Different staged content");
});

test("docs move proposes the moved document and every accepted inbound link fix together", (t) => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, "docs/a.md"), "# a\n\nSee [b](b.md#b), [ref][b] and `b.md`.\n\n[b]: ./b.md\n");
  fs.writeFileSync(path.join(root, "docs/b.md"), "# b\n\nBack to [a](a.md).\n");
  for (const name of ["a", "b"]) writeDocReviewDecision(root, `docs/${name}.md`, { status: "verified" });
  fs.writeFileSync(path.join(root, "docs/c.md"), "# c\n\nPending link to [b](b.md).\n");

  const preview = proposeDocumentMove(root, { from: "docs/b.md", to: "docs/guides/b.md", dryRun: true });
  assert.deepEqual(preview, { dryRun: true, from: "docs/b.md", to: "docs/guides/b.md", links: 2,
    rewritten: [{ path: "docs/a.md", links: 2 }], movedDocumentLinks: 1, notRewritten: ["docs/c.md"] });
  assert.equal(fs.existsSync(path.join(root, ".context-room/local-proposals/proposals")), false);
  assert.throws(() => proposeDocumentMove(root, { from: "docs/c.md", to: "docs/d.md" }), /Only an accepted document/);
  assert.throws(() => proposeDocumentMove(root, { from: "docs/b.md", to: "docs/a.md" }), /already exists/);

  const moved = proposeDocumentMove(root, { from: "docs/b.md", to: "docs/guides/b.md" });
  assert.equal(moved.status, "submitted");
  assert.equal(moved.accepted, false);
  assert.equal(fs.readFileSync(path.join(root, "docs/b.md"), "utf8"), "# b\n\nBack to [a](a.md).\n");
  const proposal = inspectLocalProposal(root, moved.proposalId);
  assert.deepEqual(proposal.changes.map((change) => [change.path, change.kind]).sort(), [
    ["docs/a.md", "modified"], ["docs/b.md", "deleted"], ["docs/guides/b.md", "added"],
  ]);
  for (const change of proposal.changes) {
    reviewLocalDocumentationProposal(root, moved.proposalId, { path: change.path, decision: "accepted", expectedRevision: proposal.submittedRevision });
  }
  assert.equal(fs.existsSync(path.join(root, "docs/b.md")), false);
  assert.equal(fs.readFileSync(path.join(root, "docs/guides/b.md"), "utf8"), "# b\n\nBack to [a](../a.md).\n");
  assert.equal(fs.readFileSync(path.join(root, "docs/a.md"), "utf8"), "# a\n\nSee [b](guides/b.md#b), [ref][b] and `b.md`.\n\n[b]: ./guides/b.md\n");
});

test("docs drift counts commits to cited code since acceptance, and says unknown without git", (t) => {
  const root = fixture(t);
  for (const [file, text] of [["src/engine.mjs", "v1\n"], ["src/ui/view.mjs", "v1\n"], ["src/ui/notes.md", "v1\n"], ["scripts/x.sh", "v1\n"], ["other.txt", "v1\n"]]) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  fs.writeFileSync(path.join(root, "docs/a.md"), "# a\n\nSee `src/engine.mjs:12`, [view](../src/ui/), `scripts/x.sh`, [b](b.md) and `docs/`.\n");
  writeDocReviewDecision(root, "docs/a.md", { status: "verified" });
  const before = documentationDriftReport(root);
  assert.deepEqual(before.documents.map((item) => [item.path, item.status]), [["docs/a.md", "unknown"], ["docs/b.md", "no-cited-code"]]);
  assert.deepEqual(before.documents[0].cited, ["docs", "scripts/x.sh", "src/engine.mjs", "src/ui"]);

  const commit = (date, files) => {
    const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com", GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
    for (const file of files) fs.appendFileSync(path.join(root, file), "change\n");
    execFileSync("git", ["add", "src", "scripts", "docs", "other.txt"], { cwd: root, env });
    execFileSync("git", ["commit", "-q", "-m", date], { cwd: root, env });
  };
  execFileSync("git", ["init", "-q"], { cwd: root });
  // The acceptance is stamped now: one commit before it, three after it.
  const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString();
  commit(day(-2), []);
  commit(day(1), ["src/engine.mjs"]);
  commit(day(2), ["src/engine.mjs", "src/ui/view.mjs"]);
  commit(day(3), ["other.txt", "src/ui/notes.md", "docs/b.md"]);
  fs.appendFileSync(path.join(root, "scripts/x.sh"), "uncommitted\n");

  const report = documentationDriftReport(root);
  const [drift] = report.documents;
  assert.equal(drift.path, "docs/a.md");
  assert.equal(drift.status, "changed");
  assert.equal(drift.commits, 2);
  assert.deepEqual(drift.changedPaths, [{ path: "src/engine.mjs", commits: 2 }, { path: "src/ui", commits: 1 }]);
  assert.deepEqual(drift.uncommitted, ["scripts/x.sh"]);
  assert.equal(drift.message, "The cited code changed 2 times since you accepted this document. 1 cited path has uncommitted changes.");
  assert.deepEqual(report.summary, { documents: 2, changed: 1, unchanged: 0, unknown: 0, noCitedCode: 1 });
  assert.throws(() => documentationDriftReport(root, { path: "docs/missing.md" }), /not an accepted document/);

  const cli = JSON.parse(execFileSync(process.execPath, [path.resolve("bin/context-room.mjs"), "docs", "drift", "docs/a.md", "--root", root, "--format=json"], { encoding: "utf8" }));
  assert.deepEqual(cli.data.documents.map((item) => [item.path, item.commits]), [["docs/a.md", 2]]);
});

test("block map shows only removed and rewritten blocks when a status file is split", (t) => {
  assert.deepEqual(markdownBlocks("# T\nintro\n\n```js\na\n\nb\n```\n- x\n- y\n").map((block) => [block.line, block.text]),
    [[1, "# T"], [2, "intro"], [4, "```js\na\n\nb\n```"], [9, "- x\n- y"]]);
  const status = "# Status\n\n## Alpha\n\nAlpha shipped.\n\n## Beta\n\nBeta notes.  \n\n## Log\n\nOld entry.\n";
  const map = proposalBlockMap([
    { path: "STATUS.md", kind: "modified", before: status, after: "# Status\n\nSee alpha.md and beta.md.\n" },
    { path: "alpha.md", kind: "added", before: null, after: "## Alpha\n\nAlpha shipped.\n" },
    { path: "beta.md", kind: "added", before: null, after: "## Beta\n\nBeta notes.\n\nBeta is late.\n" },
    { path: "logo.png", kind: "added", before: null, after: "\0png" },
  ]);
  assert.deepEqual(map.summary, { unchanged: 1, moved: 4, added: 2, removed: 2 });
  assert.deepEqual(map.notCompared, ["logo.png"]);
  const [statusFile, alpha, beta] = map.files;
  assert.deepEqual(statusFile.removed.map((block) => block.text), ["## Log", "Old entry."]);
  assert.deepEqual(statusFile.added.map((block) => block.text), ["See alpha.md and beta.md."]);
  assert.deepEqual(alpha, { path: "alpha.md", kind: "added", unchanged: 0, added: [], removed: [], moved: [{ from: "STATUS.md", blocks: 2 }] });
  assert.deepEqual(beta.added.map((block) => block.text), ["Beta is late."]);
  assert.deepEqual(beta.moved, [{ from: "STATUS.md", blocks: 2 }]);
  // The review screen also asks for the blocks themselves, with their line in the two files.
  const withTexts = proposalBlockMap([{ path: "STATUS.md", kind: "modified", before: status, after: "# Status\n" }, { path: "beta.md", kind: "added", before: null, after: "New.\n\n## Beta\n\nBeta notes.\n" }], { texts: true });
  assert.deepEqual(withTexts.files[1].moved, [{ from: "STATUS.md", blocks: 2, parts: [{ line: 3, fromLine: 7, text: "## Beta" }, { line: 5, fromLine: 9, text: "Beta notes." }] }]);

  const root = fixture(t);
  fs.writeFileSync(path.join(root, "docs/b.md"), "# b\n\nBack to [a](a.md).\n\nStays as is.\n");
  writeDocReviewDecision(root, "docs/b.md", { status: "verified" });
  const moved = proposeDocumentMove(root, { from: "docs/b.md", to: "docs/guides/b.md" });
  const blocks = readLocalProposalBlockMap(root, moved.proposalId);
  assert.equal(blocks.revision, inspectLocalProposal(root, moved.proposalId).submittedRevision);
  assert.deepEqual(blocks.summary, { unchanged: 0, moved: 2, added: 1, removed: 1 });
  const guide = blocks.files.find((file) => file.path === "docs/guides/b.md");
  assert.deepEqual(guide.added.map((block) => block.text), ["Back to [a](../a.md)."]);
  assert.deepEqual(guide.moved, [{ from: "docs/b.md", blocks: 2 }]);
});

test("docs tidy turns each finding into a short deterministic order for the user's agent", (t) => {
  const evidence = { doc_too_large: "120000 characters", doc_not_in_map: "docs/index.md", dead_link: "gone.md", duplicate_block: "docs/owner.md:7", duplicate_doc: "docs/owner.md", log_in_state_doc: "git", missing_summary: "first block" };
  for (const type of Object.keys(DOC_TIDY_RULES)) {
    const order = tidyOrder({ type, path: "docs/state.md", line: 3, rule: DOC_TIDY_RULES[type], evidence: evidence[type], message: `${type} message` });
    const lines = order.text.split("\n");
    assert.ok(lines.length <= 15, `${type}: ${lines.length} lines`);
    assert.equal(order.id, `${type}:docs/state.md:3`);
    assert.match(order.text, /changes begin/);
    assert.match(order.text, /Do not accept or reject anything/);
    assert.equal(lines.at(-1), `Expected: ${order.expected}`);
    if (order.skill) assert.ok(TIDY_SKILLS[order.skill].startsWith("---\nname: doc-"));
  }
  assert.deepEqual(tidyOrder({ type: "duplicate_block", path: "docs/b.md", line: 4, evidence: "docs/owner.md:7", message: "m", rule: "r" }).files, ["docs/b.md", "docs/owner.md"]);

  const root = fixture(t);
  fs.writeFileSync(path.join(root, "docs/index.md"), "# Docs\n\n- [a](a.md): first.\n");
  fs.writeFileSync(path.join(root, "docs/a.md"), "# a\n\nSee [gone](gone.md).\n");
  const report = documentationTidyReport(root);
  assert.deepEqual(report.findings.map((finding) => finding.order.id), ["dead_link:docs/a.md:3", "doc_not_in_map:docs/b.md:1"]);
  const order = documentationTidyReport(root, { order: "dead_link:docs/a.md:3" });
  assert.match(order.text, /In docs\/a\.md line 3, point gone\.md to the existing file or heading/);
  assert.deepEqual(documentationTidyReport(root, { path: "docs/b.md" }).findings.map((finding) => finding.type), ["doc_not_in_map"]);
  assert.throws(() => documentationTidyReport(root, { order: "dead_link:docs/a.md:9" }), /Run docs tidy again/);
  assert.equal(documentationTidyReport(root, { skill: "merge" }).markdown, TIDY_SKILLS.merge);
  assert.throws(() => documentationTidyReport(root, { skill: "rewrite" }), /Unknown tidy skill/);
  const cli = execFileSync(process.execPath, [path.resolve("bin/context-room.mjs"), "docs", "tidy", "--root", root, "--order", "dead_link:docs/a.md:3", "--format=human"], { encoding: "utf8" });
  assert.equal(cli, order.text + "\n");
});

test("docs visual-guide gives exact examples that use only styled cr-* classes, and an HTML read costs its text", (t) => {
  const styled = new Set((fs.readFileSync(path.resolve("src/ui/app.mjs"), "utf8") + fs.readFileSync(path.resolve("src/ui/visual-document-styles.mjs"), "utf8")).match(/\.cr-[a-z0-9-]+/g).map((name) => name.slice(1)));
  const guide = visualGuide();
  assert.equal(guide.patterns.length, 45);
  for (const entry of guide.patterns) {
    const { example } = visualGuide({ pattern: entry.id });
    assert.ok(example.html.includes(`class="${entry.className}`) || example.html.includes(` ${entry.className}"`), entry.id);
    assert.doesNotMatch(example.html, /<script|<style|<link|\son[a-z]+=/i, entry.id);
    for (const name of example.html.match(/\bcr-[a-z0-9-]+/g)) assert.ok(styled.has(name), `${entry.id} uses unstyled ${name}`);
    if (entry.group === "diagram") assert.match(example.html, /^<div class="cr-diagram-scroll" tabindex="0">/);
  }
  assert.equal(visualGuide({ pattern: "cr-pros-cons" }).example.id, "data-pros-cons");
  assert.throws(() => visualGuide({ pattern: "cr-carousel" }), /Unknown visual pattern/);

  const root = fixture(t);
  const html = guide.page.replace("<!-- one cr-* pattern: context-room docs visual-guide --pattern <id> -->", visualGuide({ pattern: "data-pros-cons" }).example.html);
  fs.writeFileSync(path.join(root, "docs/visual.html"), html);
  writeDocReviewDecision(root, "docs/visual.html", { status: "verified" });
  const read = readDocumentation(root, "docs/visual.html");
  assert.doesNotMatch(read.content, /[<>]/);
  assert.match(read.content, /Benefits/);
  assert.equal(read.estimatedTokens, estimateTokens(read.content));
  assert.ok(read.estimatedTokens < estimateTokens(html) / 2);
});

test("a document created outside the map is flagged before review by changes submit and guard", (t) => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, "docs/index.md"), "# Docs\n\n- [a](a.md): first.\n- [b](b.md): second.\n");
  writeDocReviewDecision(root, "docs/index.md", { status: "verified" });
  fs.mkdirSync(path.join(root, "src"), { recursive: true });
  fs.writeFileSync(path.join(root, "src/real.mjs"), "export {};\n");
  const proposal = createLocalDocumentationProposal(root, { title: "Add a guide" });
  fs.writeFileSync(path.join(proposal.editRoot, "docs/guide.md"), "# Guide\n\nSee [code](../src/real.mjs) and [old](gone.md).\n");
  fs.writeFileSync(path.join(proposal.editRoot, "docs/a.md"), "# a\n\nStill [b](b.md).\n");
  submitLocalDocumentationProposal(root, proposal.id);
  assert.deepEqual(localProposalDocumentChecks(root, proposal.id).map((finding) => [finding.type, finding.path, finding.evidence]),
    [["doc_not_in_map", "docs/guide.md", "docs/index.md"], ["dead_link", "docs/guide.md", "gone.md"]]);

  fs.writeFileSync(path.join(root, "docs/notes.md"), "# Notes\n\nLoose notes.\n");
  const guard = spawnSync(process.execPath, [path.resolve("bin/context-room.mjs"), "guard", "--root", root], { encoding: "utf8" });
  assert.equal(guard.status, 0, guard.stderr);
  assert.match(guard.stdout, /Documentation checks before review:\n- docs\/notes\.md:1 Not listed in docs\/index\.md/);
});

test("partial settings keep the Hub and unknown legacy configuration fields", (t) => {
  const root = fixture(t), file = path.join(root, ".context-room/config.json");
  const before = readMemoryWebappSettings(root);
  const raw = JSON.parse(fs.readFileSync(file)); raw.customPlugin = { future: true }; raw.startupContext.custom = "preserved";
  fs.writeFileSync(file, JSON.stringify(raw));
  writeMemoryWebappSettings(root, { startupSkills: { enabled: true } });
  const after = readMemoryWebappSettings(root), saved = JSON.parse(fs.readFileSync(file));
  assert.deepEqual(after.hubSections, before.hubSections);
  assert.deepEqual(saved.customPlugin, { future: true });
  assert.equal(saved.startupContext.custom, "preserved");
});
test("legacy annotations retain the accepted version independently of their current review baseline", t => {
  const root = fixture(t), file = path.join(root, "docs/a.md");
  fs.writeFileSync(file, "Unaccepted agent replacement");
  writeDocReviewDecision(root, "docs/a.md", { status: "snoozed" });
  const accepted = buildDocumentationCorpus(root).documents.find(item => item.path === "docs/a.md");
  assert.match(accepted.rawContent, /Accepted a/);
  assert.doesNotMatch(accepted.rawContent, /Unaccepted/);
});

test("a local proposal never imports an unaccepted baseline from another agent", t => {
  const root = fixture(t), rel = "docs/unaccepted.md";
  fs.writeFileSync(path.join(root, rel), "Pending initial document");
  writeDocReviewBaseline(root, rel);
  const proposal = createLocalDocumentationProposal(root, { title: "Independent work" });
  assert.equal(fs.existsSync(path.join(proposal.editRoot, rel)), false);
  assert.match(fs.readFileSync(path.join(proposal.editRoot, "docs/a.md"), "utf8"), /Accepted a/);
});

test("an unwatched document is never silently promoted to accepted CLI truth", t => {
  const root = fixture(t);
  fs.mkdirSync(path.join(root, "notes")); fs.writeFileSync(path.join(root, "notes/unchecked.md"), "Unreviewed outside the watch scope");
  writeMemoryWebappSettings(root, { allowedPaths: ["docs/", "notes/"] });
  assert.equal(buildDocumentationCorpus(root).documents.some(item => item.path === "notes/unchecked.md"), false);
  assert.ok(buildDocumentationCorpus(root).documents.some(item => item.path === "docs/a.md"));
});

test("an authorized automatic cleanup really rejects old local proposals and keeps their originals", t => {
  const root = fixture(t); registerContextHubProject(root, { title: "Cleanup fixture" });
  const draft = createLocalDocumentationProposal(root, { title: "Old change" });
  fs.writeFileSync(path.join(draft.editRoot, "docs/a.md"), "Pending change");
  submitLocalDocumentationProposal(root, draft.id);
  assert.equal(runAuthorizedReviewCleanup(root).disabled, true);
  writeReviewCleanupPolicy(root, { enabled: true, days: 1, projectIds: [] });
  const outcome = runAuthorizedReviewCleanup(root, { now: Date.now() + 3 * 86400000 });
  assert.deepEqual(outcome.errors, []); assert.equal(outcome.applied.length, 1);
  assert.equal(inspectLocalProposal(root, draft.id).changes[0].decision.status, "rejected");
  assert.match(fs.readFileSync(path.join(root, "docs/a.md"), "utf8"), /Accepted a/);
  assert.equal(recentReviewCleanupReceipts(root)[0].applied, 1);
});

test("docs map lists each accepted document once and proposes it as a reviewed AGENTS.md block", (t) => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, "AGENTS.md"), "# Agents\n\nKeep this rule.\n");
  writeMemoryWebappSettings(root, { allowedPaths: ["docs/", "AGENTS.md"], watchAllow: ["docs/", "AGENTS.md"] });
  writeDocReviewDecision(root, "AGENTS.md", { status: "verified" });
  fs.mkdirSync(path.join(root, "docs/lifecycle/changes/active"), { recursive: true });
  fs.mkdirSync(path.join(root, "docs/decisions"), { recursive: true });
  fs.writeFileSync(path.join(root, "docs/lifecycle/changes/active/next.md"), "# Next steps\n\nShip the map. Then measure it.\n");
  fs.writeFileSync(path.join(root, "docs/decisions/map.md"), "---\ntitle: Keep one map\nsummary: The map lives in AGENTS.md.\n---\n\n# Decision\n");
  for (const rel of ["docs/lifecycle/changes/active/next.md", "docs/decisions/map.md"]) writeDocReviewDecision(root, rel, { status: "verified" });
  fs.writeFileSync(path.join(root, "docs/c.md"), "# c\n\nPending.\n");

  const map = buildDocumentationMap(root);
  assert.equal(map.documents, 4);
  assert.deepEqual(map.groups.map((group) => [group.role, group.entries.map((entry) => entry.path)]), [
    ["Reference", ["docs/a.md", "docs/b.md"]], ["Plans", ["docs/lifecycle/changes/active/next.md"]], ["History", ["docs/decisions/map.md"]],
  ]);
  assert.deepEqual(map.groups[1].entries[0], { path: "docs/lifecycle/changes/active/next.md", title: "Next steps", summary: "Ship the map." });
  assert.deepEqual(map.groups[2].entries[0], { path: "docs/decisions/map.md", title: "Keep one map", summary: "The map lives in AGENTS.md." });
  assert.equal(map.excluded.unreviewed, 1);
  assert.doesNotMatch(map.markdown, /docs\/c\.md/);
  assert.match(map.markdown, /^<!-- context-room:docs-map -->\n## Documentation\n\n- Read this map first/);
  assert.match(map.markdown, /never decide a review\.\n\nAccepted documents, one line each/);
  assert.deepEqual(buildDocumentationMap(root).markdown, map.markdown, "the map is deterministic");

  assert.deepEqual(proposeDocumentationMap(root, { map, dryRun: true }), { dryRun: true, target: "AGENTS.md", documents: 4, estimatedTokens: map.estimatedTokens, changed: true });
  const proposed = proposeDocumentationMap(root, { map });
  assert.equal(proposed.status, "submitted");
  assert.equal(proposed.accepted, false);
  assert.equal(fs.readFileSync(path.join(root, "AGENTS.md"), "utf8"), "# Agents\n\nKeep this rule.\n");
  const proposal = inspectLocalProposal(root, proposed.proposalId);
  assert.deepEqual(proposal.changes.map((change) => [change.path, change.kind]), [["AGENTS.md", "modified"]]);
  reviewLocalDocumentationProposal(root, proposed.proposalId, { path: "AGENTS.md", decision: "accepted", expectedRevision: proposal.submittedRevision });
  assert.equal(fs.readFileSync(path.join(root, "AGENTS.md"), "utf8"), "# Agents\n\nKeep this rule.\n\n" + map.markdown);
  assert.equal(proposeDocumentationMap(root, { map: buildDocumentationMap(root) }).changed, false);
  fs.writeFileSync(path.join(root, "AGENTS.md"), "# Pending edit\n");
  assert.equal(proposeDocumentationMap(root, { map: buildDocumentationMap(root) }).changed, false, "the map builds on the accepted version");
  assert.throws(() => proposeDocumentationMap(root, { map, target: "docs/c.md" }), /Only an accepted docs\/c\.md/);
});

test("the documentation navigation follows the accepted index and keeps other documents Unfiled", (t) => {
  const root = fixture(t);
  fs.mkdirSync(path.join(root, "docs/decisions"), { recursive: true });
  fs.writeFileSync(path.join(root, "docs/decisions/map.md"), "---\ntitle: Keep one map\n---\n\n# Decision\n");
  const index = "# Docs\n\n1. [B](b.md#start)\n2. [Decision](decisions/map.md \"why\")\n\nNot navigation: `[A](a.md)`.\n\n```\n[A](a.md)\n```\n";
  fs.writeFileSync(path.join(root, "docs/index.md"), index);
  for (const rel of ["docs/decisions/map.md", "docs/index.md"]) writeDocReviewDecision(root, rel, { status: "verified" });

  const navigation = buildDocumentationNavigation(root);
  assert.equal(navigation.index, "docs/index.md");
  assert.deepEqual(navigation.sequence.map((entry) => entry.path), ["docs/index.md", "docs/b.md", "docs/decisions/map.md"]);
  assert.deepEqual(navigation.groups.map((group) => [group.role, group.entries.map((entry) => entry.path)]), [
    ["Reference", ["docs/index.md", "docs/b.md"]], ["History", ["docs/decisions/map.md"]],
  ]);
  assert.deepEqual(navigation.unfiled.map((entry) => entry.path), ["docs/a.md"], "links in code do not file a document");

  fs.writeFileSync(path.join(root, "docs/index.md"), index + "\n[A](a.md)\n");
  assert.deepEqual(buildDocumentationNavigation(root).unfiled.map((entry) => entry.path), ["docs/a.md"], "an unreviewed index change does not file it");
  writeDocReviewDecision(root, "docs/index.md", { status: "verified" });
  const filed = buildDocumentationNavigation(root);
  assert.deepEqual(filed.unfiled, []);
  assert.equal(filed.sequence.at(-1).path, "docs/a.md");
  assert.ok(fs.existsSync(path.join(root, "docs/a.md")), "filing never moves the file");
});

test("review shows the dead links a version adds and a likely duplicate, as warnings only", (t) => {
  const root = fixture(t);
  let seed = 17;
  const words = "agent backup branch cache check client commit config cursor deploy device disk draft error event field folder graph guard hash index issue journal label layer limit link lock merge model module node note offset owner page panel patch path policy port queue range record release report retry review route rule schema scope search server session skill state status store table task thread token trace update user value version view watch worker".split(" ");
  const article = Array.from({ length: 10 }, () => Array.from({ length: 30 }, () => words[(seed = (seed * 1103515245 + 12345) >>> 0) % words.length]).join(" ") + ".").join("\n\n");
  fs.writeFileSync(path.join(root, "docs/deploy.md"), "# Deploy\n\n" + article + "\n");
  writeDocReviewDecision(root, "docs/deploy.md", { status: "verified" });
  const proposal = createLocalDocumentationProposal(root, { title: "Add a guide" });
  fs.writeFileSync(path.join(proposal.editRoot, "docs/guide.md"), "# Guide\n\n" + article + "\n\nSee [b](b.md).\n");
  fs.writeFileSync(path.join(proposal.editRoot, "docs/a.md"), "# a\n\nAccepted a. See [gone](gone.md) and [b](b.md#nowhere).\n");
  submitLocalDocumentationProposal(root, proposal.id);
  const checks = (rel) => localProposalFileDocumentChecks(root, proposal.id, readLocalProposalFile(root, proposal.id, rel)).map((item) => [item.type, item.evidence]);
  assert.deepEqual(checks("docs/a.md"), [["dead_link", "gone.md"], ["dead_link", "b.md#nowhere"]]);
  assert.deepEqual(checks("docs/guide.md"), [["duplicate_doc", "docs/deploy.md"]]);

  // A direct edit in the project: links already dead before are not repeated.
  fs.writeFileSync(path.join(root, "docs/b.md"), "# b\n\nAccepted b. New [missing](missing.md).\n");
  const review = withReviewDocumentChecks(root, readReviewBaseFile(root, "docs/b.md", { readOnly: true }));
  assert.equal(review.available, true);
  assert.deepEqual(review.documentChecks.map((item) => [item.type, item.evidence]), [["dead_link", "missing.md"]]);
  assert.equal(inspectLocalProposal(root, proposal.id).status, "submitted", "checks never decide");
});

function duplicateArticle() {
  let seed = 23;
  const words = "agent backup branch cache check client commit config cursor deploy device disk draft error event field folder graph guard hash index issue journal label layer limit link lock merge model module node note offset owner page panel patch path policy port queue range record release report retry review route rule schema scope search server session skill state status store table task thread token trace update user value version view watch worker".split(" ");
  return Array.from({ length: 10 }, () => Array.from({ length: 30 }, () => words[(seed = (seed * 1103515245 + 12345) >>> 0) % words.length]).join(" ") + ".").join("\n\n");
}

test("documentation checks run in the checks worker, never on the Hub main thread, and never hold the review", async (t) => {
  const root = fixture(t);
  const previousCap = process.env.CONTEXT_ROOM_TEST_REVIEW_INDEX_MAX_DOCS;
  process.env.CONTEXT_ROOM_TEST_REVIEW_INDEX_MAX_DOCS = "3";
  t.after(() => { if (previousCap === undefined) delete process.env.CONTEXT_ROOM_TEST_REVIEW_INDEX_MAX_DOCS; else process.env.CONTEXT_ROOM_TEST_REVIEW_INDEX_MAX_DOCS = previousCap; });
  const article = duplicateArticle();
  fs.writeFileSync(path.join(root, "docs/deploy.md"), "# Deploy\n\n" + article + "\n");
  fs.writeFileSync(path.join(root, "docs/z.md"), "# Z\n\nLast.\n");
  for (const rel of ["docs/deploy.md", "docs/z.md"]) writeDocReviewDecision(root, rel, { status: "verified" });
  const proposal = createLocalDocumentationProposal(root, { title: "Add a guide" });
  fs.writeFileSync(path.join(proposal.editRoot, "docs/guide.md"), "# Guide\n\n" + article + "\n");
  submitLocalDocumentationProposal(root, proposal.id);
  fs.writeFileSync(path.join(root, "docs/b.md"), "# b\n\nAccepted b. New [missing](missing.md).\n");
  const mainThread = reviewDocumentIndexStats();
  const { server } = createMemoryServer({ root });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (url) => { const response = await fetch(base + url); const body = await response.json(); assert.equal(response.status, 200, JSON.stringify(body)); return body; };
  const kinds = (checks) => checks.map((item) => [item.type, item.evidence]);

  const file = await get(`/api/docqa/local-proposal-file?proposal=${proposal.id}&path=docs/guide.md`);
  assert.ok(file.afterBase64, "the file opens with its versions");
  assert.ok(file.documentChecksPending === true || file.documentChecks.length, "ready checks are included, otherwise announced as pending");
  const proposalChecks = await get(`/api/docqa/document-checks?proposal=${proposal.id}&path=docs/guide.md`);
  assert.deepEqual(kinds(proposalChecks.documentChecks), [["duplicate_doc", "docs/deploy.md"], ["duplicate_partial", "4"]], "above the cap the box says the check is partial");
  const review = await get("/api/file/review-base?path=docs/b.md");
  assert.equal(review.available, true);
  const reviewChecks = await get("/api/docqa/document-checks?path=docs/b.md");
  assert.deepEqual(kinds(reviewChecks.documentChecks).filter(([type]) => type === "dead_link"), [["dead_link", "missing.md"]]);
  assert.deepEqual(reviewDocumentIndexStats(), mainThread, "the Hub main thread never listed or indexed documents");
});

test("the checks of a file that the page just read do not ask Git again", async (t) => {
  const root = fixture(t), trace = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "checks-trace-")), "trace.json"), git = (...args) => execFileSync("git", ["-c", "user.email=review@example.test", "-c", "user.name=Review Test", ...args], { cwd: root, stdio: "ignore" });
  git("init"); git("add", "."); git("commit", "-m", "Start");
  fs.writeFileSync(path.join(root, "docs/b.md"), "# b\n\nAccepted b. New [missing](missing.md).\n");
  process.env.GIT_TRACE2_EVENT = trace; t.after(() => { delete process.env.GIT_TRACE2_EVENT; fs.rmSync(path.dirname(trace), { recursive: true, force: true }); });
  const { server } = createMemoryServer({ root });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const get = async (url) => (await fetch(`http://127.0.0.1:${server.address().port}${url}`)).json();
  const starts = () => fs.existsSync(trace) ? fs.readFileSync(trace, "utf8").split("\n").filter((line) => line.includes('"event":"start"')).length : 0;
  assert.equal((await get("/api/file/review-base?path=docs/b.md")).available, true);
  const first = await get("/api/docqa/document-checks?path=docs/b.md"), before = starts();
  assert.ok(before > 0, "the file was read with Git");
  assert.deepEqual((await get("/api/docqa/document-checks?path=docs/b.md")).documentChecks, first.documentChecks);
  assert.equal(starts() - before, 0);
  assert.deepEqual(first.documentChecks.map((item) => [item.type, item.evidence]), [["dead_link", "missing.md"]]);
  fs.writeFileSync(path.join(root, "docs/b.md"), "# b\n\nAccepted b.\n");
  for (const limit = Date.now() + 5_000; Date.now() < limit && (await get("/api/docqa/document-checks?path=docs/b.md")).documentChecks.length;) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual((await get("/api/docqa/document-checks?path=docs/b.md")).documentChecks, [], "a changed file is read again");
});

test("the review index keeps its list until a document is added, removed or renamed, and re-reads a replaced file", (t) => {
  const root = fixture(t);
  const article = duplicateArticle();
  fs.writeFileSync(path.join(root, "docs/deploy.md"), "# Deploy\n\n" + article + "\n");
  fs.mkdirSync(path.join(root, "docs/img"));
  fs.writeFileSync(path.join(root, "docs/img/diagram.png"), "png");
  const review = { available: true, path: "docs/new.md", changeKind: "added", baseContent: "", currentContent: "# New\n\n" + article + "\n" };
  const duplicates = (generation) => withReviewDocumentChecks(root, review, { generation }).documentChecks.filter((item) => item.type === "duplicate_doc").map((item) => item.evidence);
  const lists = () => reviewDocumentIndexStats(root).lists;
  const start = lists();
  assert.deepEqual(duplicates(0), ["docs/deploy.md"]);
  assert.deepEqual(duplicates(0), ["docs/deploy.md"]);
  assert.equal(lists() - start, 1, "a second open reuses the list, with no time-based expiry");
  assert.equal(refreshReviewDocumentIndexes().includes(path.resolve(root)), false, "the background refresh lists nothing when no folder changed");
  duplicates(1);
  assert.equal(lists() - start, 1, "a Hub write that adds, removes or renames no document (new generation, same folders) keeps the list");
  fs.writeFileSync(path.join(root, "docs/created.md"), "# Created\n");
  duplicates(2);
  assert.equal(lists() - start, 2, "a Hub write that adds a document lists again");
  fs.writeFileSync(path.join(root, "docs/added.md"), "# Added\n");
  assert.equal(refreshReviewDocumentIndexes().includes(path.resolve(root)), true, "a folder change is listed again in the background");
  assert.equal(lists() - start, 3);
  // Same size, same modification time, other words: inode and change time still reveal the replacement.
  const target = path.join(root, "docs/deploy.md"), stats = fs.statSync(target);
  const other = Buffer.alloc(stats.size, "x");
  other.write("# Other\n\n");
  fs.writeFileSync(target + ".tmp", other);
  fs.renameSync(target + ".tmp", target);
  fs.utimesSync(target, stats.atime, stats.mtime);
  assert.equal(fs.statSync(target).size, stats.size);
  assert.deepEqual(duplicates(1), [], "the replaced file is read again");
  // A folder that held no listed document (images only) is watched too.
  const before = lists();
  fs.writeFileSync(path.join(root, "docs/img/copy.md"), "# Copy\n\n" + article + "\n");
  assert.deepEqual(duplicates(3), ["docs/img/copy.md"], "a document added in a folder with no listed document is seen at the next Hub write");
  assert.equal(lists() - before, 1);
  fs.writeFileSync(path.join(root, "docs/img/other.md"), "# Other\n");
  assert.equal(refreshReviewDocumentIndexes().includes(path.resolve(root)), true, "and at the next background refresh");
});

function withTestEnv(t, values) {
  const previous = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]));
  Object.assign(process.env, values);
  t.after(() => { for (const [name, value] of Object.entries(previous)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } });
}

async function documentChecksServer(t, root) {
  const { server } = createMemoryServer({ root });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  return async (url) => { const response = await fetch(base + url); const body = await response.json(); assert.equal(response.status, 200, JSON.stringify(body)); return body; };
}

test("documentation checks drop a run the reviewer moved past, time out a hung worker, and close an idle one", async (t) => {
  const root = fixture(t);
  for (const name of ["c", "d"]) fs.writeFileSync(path.join(root, `docs/${name}.md`), `# ${name}\n`);
  for (const name of ["a", "b", "c", "d"]) fs.appendFileSync(path.join(root, `docs/${name}.md`), "\nSee [gone](gone.md).\n");
  withTestEnv(t, { CONTEXT_ROOM_TEST_DOCUMENT_CHECKS_HANG_MS: "1000", CONTEXT_ROOM_TEST_DOCUMENT_CHECKS_TIMEOUT_MS: "8000", CONTEXT_ROOM_TEST_DOCUMENT_CHECKS_IDLE_MS: "300" });
  const get = await documentChecksServer(t, root);
  const kinds = (body) => body.documentChecks.map((item) => item.type);

  // a runs (1 s), b waits, c arrives: b is dropped at once, c runs after a.
  const a = get("/api/docqa/document-checks?path=docs/a.md");
  await new Promise((resolve) => setTimeout(resolve, 100));
  const b = get("/api/docqa/document-checks?path=docs/b.md");
  await new Promise((resolve) => setTimeout(resolve, 100));
  const c = get("/api/docqa/document-checks?path=docs/c.md");
  const dropped = await b;
  assert.equal(dropped.documentChecksSuperseded, true, JSON.stringify(dropped));
  assert.deepEqual(kinds(await a), ["dead_link"]);
  assert.deepEqual(kinds(await c), ["dead_link"]);

  // Idle: the checks worker is closed once no run is left.
  assert.ok(backgroundWorkerGroupsForRoot(fs.realpathSync(root)).includes("checks"));
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.deepEqual(backgroundWorkerGroupsForRoot(fs.realpathSync(root)).filter((group) => group === "checks"), [], "an idle checks worker is closed");

  // Hung: the run ends as unavailable in time, and the next run works on a new worker.
  process.env.CONTEXT_ROOM_TEST_DOCUMENT_CHECKS_HANG_MS = "60000";
  process.env.CONTEXT_ROOM_TEST_DOCUMENT_CHECKS_TIMEOUT_MS = "300";
  const started = Date.now();
  const hung = await get("/api/docqa/document-checks?path=docs/d.md");
  assert.ok(Date.now() - started < 5000, "a hung worker never holds the checks");
  assert.equal(hung.documentChecksUnavailable, true);
  assert.deepEqual(kinds(hung), ["checks_unavailable"]);
  process.env.CONTEXT_ROOM_TEST_DOCUMENT_CHECKS_HANG_MS = "0";
  process.env.CONTEXT_ROOM_TEST_DOCUMENT_CHECKS_TIMEOUT_MS = "8000";
  assert.deepEqual(kinds(await get("/api/docqa/document-checks?path=docs/d.md")), ["dead_link"]);
});
