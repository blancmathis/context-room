import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  backgroundWorkerGroupsForRoot,
  buildDocQaReport,
  buildReviewQueueForFile,
  createMemoryServer,
  initializeContextRoomProject,
  keptAnswerStats,
  readDocReviewState,
  resolveDocumentReference,
  undoDocReviewAcceptance,
  writeDocReviewBaseline,
  writeDocReviewDecision,
} from "../src/context_room.mjs";
import { contextHubHostRoot, registerContextHubProject } from "../src/context_hub.mjs";
import { reviewVersionChecks } from "../src/doc_tidy.mjs";
import { gitConfigSignature } from "../src/git_config_signature.mjs";
import { reviewAuthorityStateDigest } from "../src/review_authority.mjs";
import {
  connectSharedContext,
  createSharedProposal,
  initializeSharedRepository,
  listSharedRepositoryProposals,
  publishSharedProposal,
  rejectSharedRepositoryProposal,
} from "../src/shared_context.mjs";
import { sourceHolds, sourceSignature } from "../src/source_trace.mjs";
import { buildExternalReviewBlocks, reviewRiskSignals } from "../src/ui/review-core.mjs";

const GIT_ENV = {
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

function makeSandbox(t, label) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `cr-speed-${label}-`)));
  const prevHub = process.env.CONTEXT_ROOM_HUB_HOME;
  const prevShared = process.env.CONTEXT_ROOM_SHARED_HOME;
  const prevGitGlobal = process.env.GIT_CONFIG_GLOBAL;
  process.env.CONTEXT_ROOM_HUB_HOME = path.join(base, "hub");
  process.env.CONTEXT_ROOM_SHARED_HOME = path.join(base, "shared");
  process.env.GIT_CONFIG_GLOBAL = os.devNull;
  t.after(() => {
    if (prevHub === undefined) delete process.env.CONTEXT_ROOM_HUB_HOME;
    else process.env.CONTEXT_ROOM_HUB_HOME = prevHub;
    if (prevShared === undefined) delete process.env.CONTEXT_ROOM_SHARED_HOME;
    else process.env.CONTEXT_ROOM_SHARED_HOME = prevShared;
    if (prevGitGlobal === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = prevGitGlobal;
    const chmodTree = (dir) => {
      try { fs.chmodSync(dir, 0o700); } catch {}
      let entries = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const entry of entries) {
        const next = path.join(dir, entry.name);
        if (entry.isDirectory()) chmodTree(next);
        else try { fs.chmodSync(next, 0o600); } catch {}
      }
    };
    chmodTree(base);
    fs.rmSync(base, { recursive: true, force: true });
  });
  return base;
}

function initGitProject(root, files, { watchAllow = ["docs/"] } = {}) {
  fs.mkdirSync(root, { recursive: true });
  execFileSync("git", ["init", "-q", "--initial-branch=main"], { cwd: root });
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf8");
  }
  initializeContextRoomProject(root, {
    title: "Speed Demo",
    allowedPaths: ["AGENTS.md", "docs/"],
    watchAllow,
  });
  execFileSync("git", ["add", "."], { cwd: root, env: { ...process.env, ...GIT_ENV } });
  execFileSync("git", ["commit", "-qm", "init"], { cwd: root, env: { ...process.env, ...GIT_ENV } });
}

test("volatile /dev/null mtime does not invalidate gitConfigSignature or sourceHolds", (t) => {
  const base = makeSandbox(t, "devnull");
  const root = path.join(base, "repo");
  initGitProject(root, { "AGENTS.md": "# Rules\n", "docs/a.md": "# A\n" });

  const sigBefore = gitConfigSignature(root);
  const source = ["content", os.devNull, sourceSignature("content", os.devNull), ""];
  // Writing to /dev/null advances its mtime/ctime on macOS.
  fs.writeFileSync(os.devNull, "touch");
  const sigAfter = gitConfigSignature(root);
  assert.equal(sigAfter, sigBefore);
  assert.equal(sourceHolds(source), true);
});

test("document-inspect caches project relations across files and invalidates on edits under GIT_CONFIG_GLOBAL=/dev/null", async (t) => {
  const base = makeSandbox(t, "inspect-cache");
  const root = path.join(base, "project");
  initGitProject(root, {
    "AGENTS.md": "# Rules\n",
    "docs/index.md": "---\ncontext_room:\n  id: demo.index\n  kind: index\n---\n\n# Index\n\n- [A](a.md)\n- [B](b.md)\n",
    "docs/a.md": "---\ncontext_room:\n  id: demo.a\n  kind: guide\n---\n\n# Doc A\n\nSee [Index](index.md).\n",
    "docs/b.md": "---\ncontext_room:\n  id: demo.b\n  kind: guide\n---\n\n# Doc B\n\nSee [Doc A](a.md).\n",
    "docs/c.md": "---\ncontext_room:\n  id: demo.c\n  kind: guide\n---\n\n# Doc C\n\nStandalone.\n",
  });
  const reg = registerContextHubProject(root, { title: "Speed Demo" });
  const hostRoot = contextHubHostRoot();
  fs.mkdirSync(hostRoot, { recursive: true });
  initializeContextRoomProject(hostRoot, { title: "Hub", allowedPaths: [], watchAllow: [] });
  const { server } = createMemoryServer({
    root: hostRoot,
    port: 0,
    registerInHub: false,
    persistentDocumentGraphLayout: true,
    landOnHubHome: true,
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => setTimeout(resolve, 150));
  });

  const origin = `http://127.0.0.1:${server.address().port}`;
  const boot = await fetch(`${origin}/?hub=1`);
  const hubProject = boot.headers.get("x-context-room-project") || "";
  const headers = { "x-context-room-project": hubProject, "x-context-room-target-project": reg.id };

  const inspect = async (rel, extra = "") => {
    const res = await fetch(`${origin}/api/context-hub/document-inspect?path=${encodeURIComponent(rel)}&projectId=${encodeURIComponent(reg.id)}&locationId=${encodeURIComponent(reg.id)}${extra}`, { headers });
    assert.equal(res.status, 200);
    return res.json();
  };

  for (const rel of ["docs/index.md", "docs/a.md", "docs/b.md", "docs/c.md"]) {
    writeDocReviewDecision(root, rel, { status: "verified" });
  }

  const beforeReads = keptAnswerStats().reads["doc-relations"] || 0;
  const a = await inspect("docs/a.md");
  const afterA = keptAnswerStats().reads["doc-relations"] || 0;
  const b = await inspect("docs/b.md");
  const c = await inspect("docs/c.md");
  const afterC = keptAnswerStats().reads["doc-relations"] || 0;

  assert.equal(afterA - beforeReads, 1, "first inspect populates doc-relations once");
  assert.equal(afterC, afterA, "inspecting other files in the same project reuses cached doc-relations");
  assert.equal(a.document.path, "docs/a.md");
  assert.equal(b.document.path, "docs/b.md");
  assert.equal(c.document.path, "docs/c.md");
  assert.equal(b.trust.contentVerification, "accepted");
  assert.ok(b.connections.nodes.some((n) => n.path === "docs/a.md"), "b links to a");
  assert.ok(!b.connections.nodes.some((n) => n.path === "docs/c.md"), "b does not link to c yet");

  // Navigation must also hit cache on repeat calls under GIT_CONFIG_GLOBAL=/dev/null.
  await (await fetch(`${origin}/api/docs/navigation`, { headers })).json();
  const navReads1 = keptAnswerStats().reads.navigation || 0;
  await (await fetch(`${origin}/api/docs/navigation`, { headers })).json();
  const navReads2 = keptAnswerStats().reads.navigation || 0;
  assert.equal(navReads2, navReads1, "navigation stays cached across repeat requests");

  // review-base?checks=0 skips the checks worker and marks clean Git files gitUnchanged when not overridden by review baseline.
  const unwatchedRoot = path.join(base, "unwatched");
  initGitProject(unwatchedRoot, {
    "AGENTS.md": "# Rules\n",
    "docs/clean.md": "# Clean\n",
    "docs/dirty.md": "# Dirty\n",
  }, { watchAllow: [] });
  fs.appendFileSync(path.join(unwatchedRoot, "docs/dirty.md"), "\nEdited.\n", "utf8");
  const unwatchedReg = registerContextHubProject(unwatchedRoot, { title: "Unwatched Demo" });
  const unwatchedHeaders = { "x-context-room-project": hubProject, "x-context-room-target-project": unwatchedReg.id };
  const cleanBase = await (await fetch(`${origin}/api/file/review-base?path=docs%2Fclean.md&checks=0`, { headers: unwatchedHeaders })).json();
  assert.equal(cleanBase.changeKind, "unchanged");
  assert.equal(cleanBase.gitUnchanged, true);
  assert.equal(backgroundWorkerGroupsForRoot(unwatchedRoot).includes("checks"), false);

  const modBase = await (await fetch(`${origin}/api/file/review-base?path=docs%2Fdirty.md&checks=0`, { headers: unwatchedHeaders })).json();
  assert.equal(modBase.changeKind, "modified");
  assert.notEqual(modBase.gitUnchanged, true);

  // Editing docs/b.md invalidates doc-relations immediately and reflects the new link & pending trust.
  fs.appendFileSync(path.join(root, "docs/b.md"), "\nAlso see [Doc C](c.md).\n", "utf8");
  const bAfter = await inspect("docs/b.md", "&layer=accepted,unverified");
  assert.ok((keptAnswerStats().reads["doc-relations"] || 0) > afterC, "editing a doc invalidates doc-relations");
  assert.equal(bAfter.trust.contentVerification, "needs-review");
  assert.ok(bAfter.connections.nodes.some((n) => n.path === "docs/c.md"), "updated link appears right away");

  // Single-file resolveDocumentReference matches by path and by document ID.
  assert.equal(resolveDocumentReference(root, "docs/a.md").documentId, "demo.a");
  assert.equal(resolveDocumentReference(root, "demo.a").path, "docs/a.md");
});

test("buildReviewQueueForFile checks only the requested file in Git and matches buildDocQaReport", (t) => {
  const base = makeSandbox(t, "one-file-git");
  const root = path.join(base, "project");
  const files = { "AGENTS.md": "# Rules\n" };
  for (let i = 0; i < 15; i += 1) files[`docs/doc-${i}.md`] = `# Doc ${i}\n\nBody ${i}.\n`;
  initGitProject(root, files);
  for (let i = 0; i < 15; i += 1) {
    writeDocReviewDecision(root, `docs/doc-${i}.md`, { status: "verified" });
  }
  fs.appendFileSync(path.join(root, "docs/doc-5.md"), "\nChanged line.\n", "utf8");

  const realGit = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
  const gitLog = path.join(base, "git.log");
  fs.writeFileSync(gitLog, "", "utf8");
  const binDir = path.join(base, "bin");
  fs.mkdirSync(binDir);
  fs.writeFileSync(
    path.join(binDir, "git"),
    `#!/bin/sh\nprintf '%s\\n' "$*" >> '${gitLog}'\nexec '${realGit}' "$@"\n`,
    { mode: 0o755 },
  );
  const prevPath = process.env.PATH;
  process.env.PATH = `${binDir}${path.delimiter}${prevPath || ""}`;
  t.after(() => { process.env.PATH = prevPath; });

  const one = buildReviewQueueForFile(root, "docs/doc-5.md");
  const calls = fs.readFileSync(gitLog, "utf8").trim().split("\n").filter(Boolean);
  process.env.PATH = prevPath;

  const full = buildDocQaReport(root, { readOnly: true });
  assert.equal(one.queue.length, 1);
  assert.equal(one.queue[0].path, "docs/doc-5.md");
  assert.equal(one.queue[0].currentHash, full.queue.find((item) => item.path === "docs/doc-5.md")?.currentHash);
  assert.equal(calls.some((line) => /\bcat-file\b/.test(line)), false, `unstaged modification must not spawn git cat-file: ${calls.join(" | ")}`);
  assert.equal(calls.some((line) => /\bdoc-0\.md\b/.test(line)), false, `single-file queue must not batch-query unrelated reviewed docs: ${calls.join(" | ")}`);
});

test("accept flow reuses verified baseline, reduces fsyncs, and preserves Undo receipts", (t) => {
  const base = makeSandbox(t, "accept-fsync");
  const root = path.join(base, "project");
  initGitProject(root, { "AGENTS.md": "# Rules\n", "docs/guide.md": "# Guide\n\nVersion 1.\n" });
  const initial = writeDocReviewDecision(root, "docs/guide.md", { status: "verified", receiptSource: "file-review" });
  const v1Hash = initial.contentHash;

  fs.writeFileSync(path.join(root, "docs/guide.md"), "# Guide\n\nVersion 2.\n", "utf8");
  const q = buildReviewQueueForFile(root, "docs/guide.md").queue[0];

  const origFsync = fs.fsyncSync;
  let fsyncCount = 0;
  fs.fsyncSync = function (...args) {
    fsyncCount += 1;
    return origFsync.apply(this, args);
  };
  let baseline;
  let decision;
  try {
    baseline = writeDocReviewBaseline(root, "docs/guide.md", { note: "inline", expectedContentHash: q.currentHash });
    decision = writeDocReviewDecision(root, "docs/guide.md", {
      status: "verified",
      note: "verified",
      expectedContentHash: q.currentHash,
      expectedResourceState: q.resourceState,
      expectedResourceVersion: q.resourceVersion,
      expectedDependencyVersions: q.dependencyVersions,
      receiptSource: "file-review",
      requestId: "accept-fsync-req-1",
    });
  } finally {
    fs.fsyncSync = origFsync;
  }

  assert.equal(decision.baselineAt, baseline.baselineAt, "decision reuses the baseline written moments earlier");
  assert.ok(fsyncCount <= 35, `expected <= 35 fsyncs across baseline+decision (was 50), got ${fsyncCount}`);
  assert.equal(decision.receipt?.undo?.available, true);

  // Undo still restores the exact prior accepted state (version 1) cleanly.
  undoDocReviewAcceptance(root, { receiptId: decision.receipt.id });
  const afterUndo = readDocReviewState(root, { readOnly: true });
  assert.equal(afterUndo.reviews["docs/guide.md"]?.contentHash, v1Hash);
});

test("streaming reviewAuthorityStateDigest matches stable JSON and review-state cache catches same-size tampering", (t) => {
  const stableClone = (value) => {
    if (Array.isArray(value)) return value.map(stableClone);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableClone(value[key])]));
  };
  const samples = [
    { z: 1, a: [true, false, null, undefined, NaN, Infinity, -0, "quote\"\\\n\u2028"], nested: { b: undefined, a: "ok", c: {} } },
    { version: 2, reviews: { "docs/b.md": { status: "verified", dependencyVersions: { d2: "2", d1: "1" } }, "docs/a.md": { status: "verified" } } },
  ];
  for (const sample of samples) {
    const expected = createHash("sha256").update(JSON.stringify(stableClone(sample))).digest("hex");
    assert.equal(reviewAuthorityStateDigest(sample), expected);
  }

  const base = makeSandbox(t, "state-cache-tamper");
  const root = path.join(base, "project");
  initGitProject(root, { "AGENTS.md": "# Rules\n", "docs/guide.md": "# Guide\n\nBody.\n" });
  writeDocReviewDecision(root, "docs/guide.md", { status: "verified" });
  const statePath = path.join(root, ".context-room", "review-state.json");
  const raw = fs.readFileSync(statePath, "utf8");
  assert.equal(raw.trim().includes("\n"), false, "review-state.json is written compactly");

  const first = readDocReviewState(root, { readOnly: true });
  const second = readDocReviewState(root, { readOnly: true });
  assert.equal(first.authorityViolation, undefined);
  assert.equal(second.reviews["docs/guide.md"]?.status, "verified");

  // Same-size in-place tamper: content-SHA256 cache must immediately miss and fail closed.
  const tampered = raw.replace("verified", "tampered");
  assert.equal(tampered.length, raw.length);
  fs.writeFileSync(statePath, tampered, "utf8");
  const afterTamper = readDocReviewState(root, { readOnly: true });
  assert.ok(afterTamper.authorityViolation, "same-size in-place tamper must trigger authorityViolation");
});

test("HTTP review writes run on the review-write worker without stalling the Hub loop", async (t) => {
  const base = makeSandbox(t, "review-write-worker");
  const root = path.join(base, "project");
  initGitProject(root, { "AGENTS.md": "# Rules\n", "docs/a.md": "# A\n\nOne.\n", "docs/b.md": "# B\n\nTwo.\n" });
  writeDocReviewDecision(root, "docs/a.md", { status: "verified" });
  fs.writeFileSync(path.join(root, "docs/a.md"), "# A\n\nOne updated.\n", "utf8");
  const q = buildReviewQueueForFile(root, "docs/a.md").queue[0];

  const { server } = createMemoryServer({ root, port: 0, registerInHub: false });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => setTimeout(resolve, 150));
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const boot = await fetch(`${origin}/?hub=1`);
  const html = await boot.text();
  const projectHeader = boot.headers.get("x-context-room-project") || "";
  const nonce = /<meta name="context-room-owner-nonce" content="([^"]+)"/.exec(html)?.[1] || "";
  assert.ok(nonce, "owner mutation nonce present");

  const headers = {
    "content-type": "application/json",
    "x-context-room-owner-nonce": nonce,
    ...(projectHeader ? { "x-context-room-project": projectHeader } : {}),
  };
  const baseRes = await fetch(`${origin}/api/docqa/review-baseline`, {
    method: "POST",
    headers,
    body: JSON.stringify({ path: "docs/a.md", note: "inline", expectedContentHash: q.currentHash }),
  });
  assert.equal(baseRes.status, 200);
  const revRes = await fetch(`${origin}/api/docqa/review`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      path: "docs/a.md",
      status: "verified",
      note: "verified",
      expectedContentHash: q.currentHash,
      expectedResourceState: q.resourceState,
      expectedResourceVersion: q.resourceVersion,
      expectedDependencyVersions: q.dependencyVersions,
      requestId: "worker-accept-req-1",
    }),
  });
  assert.equal(revRes.status, 200);
  const decision = await revRes.json();
  assert.equal(decision.status, "verified");
  assert.equal(decision.receipt?.undo?.available, true);
  assert.equal(readDocReviewState(root, { readOnly: true }).reviews["docs/a.md"]?.contentHash, q.currentHash);
});

test("juice Hub view deduplicates localReviews and buildReviewQueueForFile detects deleted reviewed rename candidates via dir batch", async (t) => {
  const base = makeSandbox(t, "juice-hub-slim");
  const root = path.join(base, "project");
  const files = { "AGENTS.md": "# Rules\n" };
  for (let i = 0; i < 20; i += 1) files[`docs/g-${i % 4}/doc-${i}.md`] = `# Doc ${i}\n\nUnique body ${i} text.\n`;
  initGitProject(root, files);
  for (let i = 0; i < 20; i += 1) {
    writeDocReviewDecision(root, `docs/g-${i % 4}/doc-${i}.md`, { status: "verified" });
  }
  // Modify one and add one untracked file (no deletions -> single-file queue succeeds).
  fs.appendFileSync(path.join(root, "docs/g-0/doc-0.md"), "\nEdit.\n", "utf8");
  fs.writeFileSync(path.join(root, "docs/g-0/brand-new.md"), "# Brand New\n\nCompletely different.\n", "utf8");
  const modOne = buildReviewQueueForFile(root, "docs/g-0/doc-0.md");
  const newOne = buildReviewQueueForFile(root, "docs/g-0/brand-new.md");
  assert.equal(modOne?.queue?.length, 1);
  assert.equal(newOne?.queue?.length, 1);

  // Rename a reviewed file -> dir-batched missing check must still detect the deleted reviewed path and defer to full queue (null).
  const body1 = fs.readFileSync(path.join(root, "docs/g-1/doc-1.md"), "utf8");
  fs.unlinkSync(path.join(root, "docs/g-1/doc-1.md"));
  fs.writeFileSync(path.join(root, "docs/g-1/doc-1-renamed.md"), body1, "utf8");
  assert.equal(buildReviewQueueForFile(root, "docs/g-1/doc-1-renamed.md"), null, "renamed reviewed file defers to full queue");

  // Verify x-context-room-hub-view: juice drops redundant project.localReviews while keeping item.reviews complete.
  const reg = registerContextHubProject(root, { title: "Slim Demo" });
  const hostRoot = contextHubHostRoot();
  fs.mkdirSync(hostRoot, { recursive: true });
  initializeContextRoomProject(hostRoot, { title: "Hub", allowedPaths: [], watchAllow: [] });
  const { server } = createMemoryServer({ root: hostRoot, port: 0, registerInHub: false, landOnHubHome: true });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => setTimeout(resolve, 150));
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const boot = await fetch(`${origin}/?hub=1`);
  const nonce = /<meta name="context-room-owner-nonce" content="([^"]+)"/.exec(await boot.text())?.[1] || "";
  const hubProject = boot.headers.get("x-context-room-project") || "";
  await fetch(`${origin}/api/context-hub/refresh`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-context-room-owner-nonce": nonce, "x-context-room-project": hubProject },
    body: "{}",
  });
  const fullText = await (await fetch(`${origin}/api/context-hub`)).text();
  const slimText = await (await fetch(`${origin}/api/context-hub`, { headers: { "x-context-room-hub-view": "juice" } })).text();
  const fullRes = JSON.parse(fullText);
  const slimRes = JSON.parse(slimText);
  const fullProject = fullRes.projects.find((p) => p.id === reg.id);
  const slimProject = slimRes.projects.find((p) => p.id === reg.id);
  assert.ok(fullProject && slimProject);
  assert.ok(fullProject.localReviewCount >= 2);
  assert.equal("localReviews" in fullProject, true);
  assert.equal("localReviews" in slimProject, false);
  assert.equal("localReviewFiles" in slimProject, false);
  const slimItem = slimRes.items.find((item) => item.type === "local" && item.projectId === reg.id);
  assert.ok(slimItem && Array.isArray(slimItem.reviews));
  assert.equal(slimItem.reviews.length, fullProject.localReviews.length);
  assert.equal("files" in slimItem, false);
  assert.ok(slimText.length < fullText.length, `expected slim payload (${slimText.length}) < full payload (${fullText.length})`);
});

test("large document checks, diff trimming, and risk guards preserve exact diagnostics without quadratic work", (t) => {
  const base = makeSandbox(t, "large-doc-checks");
  const root = path.join(base, "project");
  const parts = ["# Large Spec\n"];
  for (let i = 0; i < 600; i += 1) {
    parts.push(`\n## Section ${i}\n\nLine ${i} links to [section 0](#section-0) and [guide](guide.md).\n`);
  }
  const before = `${parts.join("")}\nExisting [broken](missing-old.md) and https://old.example and process.env.OLD_TOKEN\u200b.\n`;
  const after = before
    .replace("Line 10 ", "Line 10 UPDATED [new-dead](missing-new.md) ")
    .replace("Line 580 ", "Line 580 UPDATED https://new.example process.env.NEW_TOKEN\u200b `rm -rf /tmp/x` ");
  initGitProject(root, { "AGENTS.md": "# Rules\n", "docs/guide.md": "# Guide\n", "docs/large.md": before });

  const checks = reviewVersionChecks({ root, path: "docs/large.md", before, after, others: [] });
  assert.equal(checks.length, 1, "only newly added dead link is reported");
  assert.equal(checks[0].type, "dead_link");
  assert.equal(checks[0].evidence, "missing-new.md");

  const blocks = buildExternalReviewBlocks(before, after, { kind: "markdown" });
  const changed = blocks.filter((b) => b.kind === "change");
  assert.equal(changed.length, 2, "prefix/suffix trim keeps exact 2 changed blocks");
  assert.match(changed[0].rows.map((r) => r.line).join("\n"), /Line 10 UPDATED/);
  assert.match(changed[1].rows.map((r) => r.line).join("\n"), /Line 580 UPDATED/);

  const riskText = JSON.stringify(reviewRiskSignals(before, after));
  assert.match(riskText, /new\.example/, "detects newly added URL");
  assert.match(riskText, /NEW_TOKEN/, "detects newly added env var");
  assert.match(riskText, /200B|zero.width/i, "detects newly added invisible char");
  assert.doesNotMatch(riskText, /old\.example/, "ignores pre-existing URL");
});

test("Shared connect, large-proposal publish, and multi-proposal listing batch Git work and invalidate cache on main/rejection updates", (t) => {
  const base = makeSandbox(t, "shared-scale");
  const prevHome = process.env.HOME;
  const fakeHome = path.join(base, "home");
  fs.mkdirSync(fakeHome, { recursive: true });
  process.env.HOME = fakeHome;
  process.env.CONTEXT_ROOM_SHARED_HOME = path.join(fakeHome, ".context-room", "shared");
  process.env.CONTEXT_ROOM_HUB_HOME = path.join(fakeHome, ".context-room", "hub");
  t.after(() => {
    if (prevHome === undefined) delete process.env.HOME;
    else process.env.HOME = prevHome;
  });
  const remote = path.join(base, "remote.git");
  const seed = path.join(base, "seed");
  const project = path.join(base, "project");
  fs.mkdirSync(project, { recursive: true });
  execFileSync("git", ["init", "--bare", "--initial-branch=main", remote], { cwd: base, stdio: "ignore" });
  execFileSync("git", ["clone", remote, seed], { cwd: base, stdio: "ignore" });
  execFileSync("git", ["config", "user.name", "Test"], { cwd: seed });
  execFileSync("git", ["config", "user.email", "test@example.invalid"], { cwd: seed });
  initializeSharedRepository(seed, { name: "Scale Shared" });
  fs.writeFileSync(path.join(seed, "projects.json"), JSON.stringify({ version: 1, projects: [{ id: "demo", title: "Demo" }] }, null, 2) + "\n", "utf8");
  for (let i = 0; i < 80; i += 1) {
    const abs = path.join(seed, `projects/demo/docs/doc-${String(i).padStart(3, "0")}.md`);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, `# Doc ${i}\n\nInitial shared content ${i}.\n`, "utf8");
  }
  execFileSync("git", ["add", "."], { cwd: seed, env: { ...process.env, ...GIT_ENV } });
  execFileSync("git", ["commit", "-qm", "Initialize 80 shared docs"], { cwd: seed, env: { ...process.env, ...GIT_ENV } });
  execFileSync("git", ["push", "-q", "origin", "main"], { cwd: seed, env: { ...process.env, ...GIT_ENV } });
  initializeContextRoomProject(project, { title: "Demo", allowedPaths: ["docs/"], watchAllow: [] });

  const realGit = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
  const gitLog = path.join(base, "git-shared.log");
  const binDir = path.join(base, "bin");
  fs.mkdirSync(binDir);
  fs.writeFileSync(
    path.join(binDir, "git"),
    `#!/bin/sh\nprintf '%s\\n' "$*" >> '${gitLog}'\nexec '${realGit}' "$@"\n`,
    { mode: 0o755 },
  );
  const prevPath = process.env.PATH;
  const runLogged = (fn) => {
    fs.writeFileSync(gitLog, "", "utf8");
    process.env.PATH = `${binDir}${path.delimiter}${prevPath || ""}`;
    try {
      return { result: fn(), calls: fs.readFileSync(gitLog, "utf8").trim().split("\n").filter(Boolean) };
    } finally {
      process.env.PATH = prevPath;
    }
  };
  t.after(() => { process.env.PATH = prevPath; });

  // 1. Connecting an 80-doc Shared project must batch blob reads (no per-file cat-file blob).
  const connected = runLogged(() => connectSharedContext(project, { repository: remote, projectId: "demo" }));
  assert.equal(connected.calls.some((line) => /\bcat-file blob\b/.test(line)), false, "connect must not spawn cat-file blob per file");
  assert.equal(connected.calls.some((line) => /\bcat-file --batch\b/.test(line)), true, "connect uses cat-file --batch");
  const snapshotDoc79 = path.join(connected.result.current, "projects/demo/docs/doc-079.md");
  assert.equal(fs.readFileSync(snapshotDoc79, "utf8"), "# Doc 79\n\nInitial shared content 79.\n");

  // 2. Publish 8 proposals including one touching 70 files (>64 prefix threshold in gitTreeEntries).
  const branches = [];
  for (let p = 0; p < 8; p += 1) {
    const created = createSharedProposal(project, { title: `Proposal ${p}`, branch: `proposal/demo/scale-${p}` });
    execFileSync("git", ["config", "user.name", "Test"], { cwd: created.root });
    execFileSync("git", ["config", "user.email", "test@example.invalid"], { cwd: created.root });
    if (p === 0) {
      for (let i = 0; i < 70; i += 1) {
        fs.writeFileSync(path.join(created.root, `projects/demo/docs/doc-${String(i).padStart(3, "0")}.md`), `# Doc ${i}\n\nUpdated in large proposal.\n`, "utf8");
      }
    } else {
      fs.writeFileSync(path.join(created.root, `projects/demo/docs/doc-${String(70 + p).padStart(3, "0")}.md`), `# Doc ${70 + p}\n\nUpdated in proposal ${p}.\n`, "utf8");
    }
    publishSharedProposal(project, { proposal: created.branch });
    branches.push(created.branch);
  }

  // 3. Cold list batches diff-tree --stdin and projects.json without per-proposal git diff/show; warm list reuses analysis cache.
  const firstList = runLogged(() => listSharedRepositoryProposals(remote, { allowOffline: true }));
  assert.equal(firstList.result.proposals.length, 8);
  assert.equal(firstList.result.proposals.find((item) => item.branch === branches[0])?.fileCount, 70);
  assert.equal(firstList.calls.some((line) => /\bdiff-tree --stdin\b/.test(line)), true, "first list batches diff-tree --stdin");
  assert.equal(firstList.calls.some((line) => /\bdiff --name-status\b/.test(line)), false, "main-anchored proposals avoid per-proposal git diff");

  const warmList = runLogged(() => listSharedRepositoryProposals(remote, { allowOffline: true }));
  assert.equal(warmList.result.proposals.length, 8);
  assert.equal(warmList.calls.some((line) => /\bdiff-tree --stdin\b/.test(line)), false, "warm repeat list hits remoteProposalGitAnalysisCache");
  assert.equal(warmList.calls.some((line) => /\bdiff --name-status\b/.test(line)), false);

  // 4. Advancing main immediately invalidates the analysis cache and reports mainAdvancedBy === 1.
  fs.writeFileSync(path.join(seed, "projects/demo/docs/doc-079.md"), "# Doc 79\n\nAdvanced on main.\n", "utf8");
  execFileSync("git", ["add", "projects/demo/docs/doc-079.md"], { cwd: seed, env: { ...process.env, ...GIT_ENV } });
  execFileSync("git", ["commit", "-qm", "Advance main"], { cwd: seed, env: { ...process.env, ...GIT_ENV } });
  execFileSync("git", ["push", "-q", "origin", "main"], { cwd: seed, env: { ...process.env, ...GIT_ENV } });
  const afterMain = listSharedRepositoryProposals(remote, { allowOffline: false }).proposals;
  assert.equal(afterMain.length, 8);
  assert.equal(afterMain.every((item) => item.mainAdvancedBy === 1), true);

  // 5. Rejecting one proposal immediately removes it from the active queue.
  const target = afterMain.find((item) => item.branch === branches[7]);
  rejectSharedRepositoryProposal(remote, { proposal: target.branch, expectedHead: target.head });
  const afterReject = listSharedRepositoryProposals(remote, { allowOffline: false }).proposals;
  assert.equal(afterReject.length, 7);
  assert.equal(afterReject.some((item) => item.branch === branches[7]), false);
});
