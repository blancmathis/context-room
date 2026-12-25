import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createLocalDocumentationProposal, createMemoryServer, initializeContextRoomProject, listStartupContextFiles, listStartupHookFiles,
  readReviewBaseFile, runAuthorizedReviewCleanup, submitLocalDocumentationProposal, writeDocReviewDecision, writeMemoryWebappSettings } from "../src/context_room.mjs";
import { registerContextHubProject } from "../src/context_hub.mjs";
import { inspectLocalProposal } from "../src/local_proposals.mjs";
import { writeReviewCleanupPolicy } from "../src/review_cleanup.mjs";

const text = (version) => "# Guide\n\n" + Array.from({ length: 12 }, (_, line) => "Stable line " + line + ".\n").join("") + "\nVersion " + version + ".\n";
const V1 = text(1), V2 = text(2), V3 = text(3);
const git = (root, ...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const put = (root, name, content) => fs.writeFileSync(path.join(root, "docs", name), content);
const accept = (root, name) => writeDocReviewDecision(root, "docs/" + name, { status: "verified" });

function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "cr-defects-")), root = path.join(base, "project"), previous = {};
  for (const name of ["CONTEXT_ROOM_HUB_HOME", "CONTEXT_ROOM_SHARED_HOME", "CONTEXT_ROOM_REVIEW_AUTHORITY_HOME"]) {
    previous[name] = process.env[name]; process.env[name] = path.join(base, name);
  }
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
    fs.rmSync(base, { recursive: true, force: true });
  });
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  put(root, "a.md", V1);
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.email", "defects@example.test");
  git(root, "config", "user.name", "Review Defects Test");
  initializeContextRoomProject(root, { allowedPaths: ["docs/"], watchAllow: ["docs/"] });
  writeMemoryWebappSettings(root, { startupContext: { enabled: false }, startupSkills: { enabled: false }, startupHooks: { enabled: false } });
  git(root, "add", "."); git(root, "commit", "-qm", "Initial");
  return root;
}

async function startRoom(t, root) {
  const room = createMemoryServer({ root });
  await new Promise((resolve) => room.server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise((resolve) => { room.server.close(resolve); room.server.closeAllConnections?.(); });
    await room.waitForShutdown();
  });
  return async (route, body, { owner = true } = {}) => {
    const response = await fetch("http://127.0.0.1:" + room.server.address().port + route, { method: "POST",
      headers: { "content-type": "application/json", ...(owner ? { "x-context-room-owner-nonce": room.ownerMutationNonce } : {}) }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
}

/** Every byte a refusal must leave alone: the documents and the Git index. */
function bytes(root) {
  const docs = path.join(root, "docs");
  return { index: git(root, "ls-files", "--stage", "--", "docs"), files: Object.fromEntries(fs.readdirSync(docs).sort().map((name) => [name, fs.readFileSync(path.join(docs, name), "utf8")])) };
}
const status = (root) => git(root, "status", "--porcelain", "--", "docs").trimEnd();
const reject = (post, root, name) => post("/api/docqa/review", { path: "docs/" + name, status: "needs_changes", expectedContentHash: readReviewBaseFile(root, "docs/" + name).currentHash });

// The accepted version is staged, then an agent changes the file: Reject goes back to the accepted version.
const stagedAndAccepted = {
  MM(root) { put(root, "a.md", V2); git(root, "add", "docs"); accept(root, "a.md"); put(root, "a.md", V3); return "a.md"; },
  MD(root) { put(root, "a.md", V2); git(root, "add", "docs"); accept(root, "a.md"); fs.rmSync(path.join(root, "docs/a.md")); return "a.md"; },
  AM(root) { put(root, "n.md", V2); git(root, "add", "docs"); accept(root, "n.md"); put(root, "n.md", V3); return "n.md"; },
  AD(root) { put(root, "n.md", V2); git(root, "add", "docs"); accept(root, "n.md"); fs.rmSync(path.join(root, "docs/n.md")); return "n.md"; },
  RM(root) { git(root, "mv", "docs/a.md", "docs/r.md"); put(root, "r.md", V2); git(root, "add", "docs"); accept(root, "r.md"); put(root, "r.md", V3); return "r.md"; },
};
for (const [state, prepare] of Object.entries(stagedAndAccepted)) {
  test("Reject of a " + state + " file goes back to the accepted, staged version and keeps the Git index", async (t) => {
    const root = fixture(t), name = prepare(root), post = await startRoom(t, root);
    assert.equal(status(root).slice(0, 2), state);
    const before = bytes(root);
    const { status: code, body } = await reject(post, root, name);
    assert.equal(code, 200, JSON.stringify(body));
    assert.deepEqual(bytes(root), { index: before.index, files: { ...before.files, [name]: V2 } });
    if (before.files[name]) assert.equal(fs.readFileSync(path.join(root, body.restored.backupPath), "utf8"), V3);
    assert.equal(readReviewBaseFile(root, "docs/" + name).changeKind, "unchanged");
  });
}

// Git holds something the accepted version does not explain: Reject is refused before the first write.
const refusals = {
  "MM, staged version never accepted": ["review_index_mismatch", (root) => { put(root, "a.md", V2); git(root, "add", "docs"); put(root, "a.md", V3); return "a.md"; }],
  "MM, another version accepted": ["review_index_mismatch", (root) => { accept(root, "a.md"); put(root, "a.md", V2); git(root, "add", "docs"); put(root, "a.md", V3); return "a.md"; }],
  "MD, another version accepted": ["review_index_mismatch", (root) => { accept(root, "a.md"); put(root, "a.md", V2); git(root, "add", "docs"); fs.rmSync(path.join(root, "docs/a.md")); return "a.md"; }],
  "AM, never accepted": ["review_index_mismatch", (root) => { put(root, "n.md", V2); git(root, "add", "docs"); put(root, "n.md", V3); return "n.md"; }],
  "M, staged version accepted and unchanged": ["review_base_unavailable", (root) => { put(root, "a.md", V2); git(root, "add", "docs"); accept(root, "a.md"); return "a.md"; }],
  "a rename whose old path holds another staged version": ["review_index_mismatch", (root) => {
    put(root, "a.md", V2); accept(root, "a.md"); put(root, "a.md", V3); git(root, "add", "docs");
    fs.rmSync(path.join(root, "docs/a.md")); put(root, "r.md", V2); return "r.md";
  }],
  "a staged rename of an accepted version that HEAD does not hold": ["review_index_mismatch", (root) => {
    const other = Array.from({ length: 12 }, (_, line) => "A different sentence number " + line + ".\n").join("");
    put(root, "a.md", other); accept(root, "a.md"); git(root, "mv", "docs/a.md", "docs/r.md"); git(root, "add", "docs");
    assert.equal(readReviewBaseFile(root, "docs/r.md").oldPath, "docs/a.md");
    assert.equal(readReviewBaseFile(root, "docs/r.md").baseline, "review"); return "r.md";
  }],
  "UU, a merge conflict": ["review_index_mismatch", (root) => {
    accept(root, "a.md");
    git(root, "switch", "-qc", "other"); put(root, "a.md", V2); git(root, "commit", "-qam", "Two");
    git(root, "switch", "-q", "main"); put(root, "a.md", V3); git(root, "commit", "-qam", "Three");
    assert.throws(() => git(root, "merge", "other")); return "a.md";
  }],
};
for (const [state, [code, prepare]] of Object.entries(refusals)) {
  test("a refused Reject changes no byte of the disk or of the Git index: " + state, async (t) => {
    const root = fixture(t), name = prepare(root), post = await startRoom(t, root), before = bytes(root);
    const answer = await reject(post, root, name);
    assert.deepEqual(bytes(root), before, JSON.stringify(answer));
    assert.deepEqual([answer.status, answer.body.code], [409, code], JSON.stringify(answer));
  });
}

test("Reject of a whole HTML page goes back to its accepted version, and any other HTML text stays refused", async (t) => {
  const root = fixture(t), page = (version) => "<!doctype html><title>Page</title><p>Version " + version + "</p>\n";
  const target = path.join(root, "docs/page.html");
  put(root, "page.html", page(1)); accept(root, "page.html");
  const post = await startRoom(t, root), current = () => readReviewBaseFile(root, "docs/page.html");
  const save = (content) => post("/api/file/save-reviewed", { path: "docs/page.html", content, expectedContentHash: current().currentHash });
  assert.equal((await save(page(1))).body.code, "html_render_only", "an unchanged page has nothing to refuse");
  put(root, "page.html", page(2));
  for (const content of [page(3), page(2), page(1) + " ", ""]) {
    const refused = await save(content);
    assert.deepEqual([refused.status, refused.body.code], [400, "html_render_only"]);
    assert.equal(fs.readFileSync(target, "utf8"), page(2));
  }
  const stale = await post("/api/file/save-reviewed", { path: "docs/page.html", content: page(1), expectedContentHash: "0".repeat(64) });
  assert.equal(stale.status, 409);
  const restored = await save(page(1));
  assert.equal(restored.status, 200, JSON.stringify(restored.body));
  assert.equal(fs.readFileSync(target, "utf8"), page(1));
  assert.equal(fs.readFileSync(path.join(root, restored.body.backupPath), "utf8"), page(2));
  assert.equal(current().changeKind, "unchanged");
  // The page sends its base and its decision next, as for a Markdown.
  const decided = { path: "docs/page.html", expectedContentHash: restored.body.contentHash };
  for (const [route, body] of [["/api/docqa/review-baseline", decided], ["/api/docqa/review", { ...decided, status: "verified" }]]) assert.equal((await post(route, body)).status, 200, route);
  fs.rmSync(target);
  assert.equal((await save(page(1))).status, 200, "a deleted page comes back too");
  assert.equal(fs.readFileSync(target, "utf8"), page(1));
  put(root, "new.html", page(1));
  const added = await post("/api/file/save-reviewed", { path: "docs/new.html", content: "", expectedContentHash: readReviewBaseFile(root, "docs/new.html").currentHash });
  assert.equal(added.body.code, "html_render_only");
  assert.equal(fs.readFileSync(path.join(root, "docs/new.html"), "utf8"), page(1));
});

test("a cleanup whose selection changed answers 409 with a code and rejects nothing", async (t) => {
  const root = fixture(t);
  accept(root, "a.md"); registerContextHubProject(root, { title: "Cleanup fixture" });
  const propose = (title, file, content) => {
    const draft = createLocalDocumentationProposal(root, { title });
    fs.writeFileSync(path.join(draft.editRoot, file), content);
    fs.chmodSync(path.join(draft.editRoot, file), 0o644);
    submitLocalDocumentationProposal(root, draft.id);
    return draft.id;
  };
  // The owner's rule saw each proposal three days ago, so both are old enough for the cleanup.
  const observe = () => runAuthorizedReviewCleanup(root, { now: Date.now() - 3 * 86400000 });
  writeReviewCleanupPolicy(root, { enabled: true, days: 1, projectIds: [] });
  const first = propose("First", "docs/a.md", V2); observe();
  const post = await startRoom(t, root), selection = { days: 1, projectIds: [] };
  const plan = (await post("/api/review-cleanup/preview", selection)).body;
  assert.equal(plan.items.length, 1);
  // Another file: two proposals on the same passage can no longer wait together.
  const second = propose("Second", "docs/b.md", V3), before = bytes(root);
  observe();
  const answer = await post("/api/review-cleanup/apply", { ...selection, expectedRevision: plan.revision });
  assert.deepEqual([answer.status, answer.body.code], [409, "review_cleanup_selection_changed"], JSON.stringify(answer));
  for (const id of [first, second]) assert.equal(inspectLocalProposal(root, id).changes[0].decision ?? null, null);
  assert.deepEqual(bytes(root), before);
});

test("deleting a startup file or saving a startup hook needs the owner nonce, like their sister routes", async (t) => {
  const root = fixture(t), instructions = path.join(root, "AGENTS.md"), hooks = path.join(root, ".codex/hooks.json");
  fs.writeFileSync(instructions, "# Project instructions\n");
  fs.mkdirSync(path.dirname(hooks), { recursive: true }); fs.writeFileSync(hooks, '{"hooks":{}}\n');
  writeMemoryWebappSettings(root, {
    startupContext: { enabled: true, projectOnly: true, fileNames: ["AGENTS.md"], globalPaths: [] },
    startupHooks: { enabled: true, editable: true, projectOnly: true },
  });
  const context = listStartupContextFiles(root)[0], hook = listStartupHookFiles(root)[0];
  const post = await startRoom(t, root), hash = readReviewBaseFile(root, ".codex/hooks.json").currentHash;
  const save = { order: hook.startupHook.order, content: '{"hooks":{"Stop":[]}}\n', expectedContentHash: hash };
  const remove = { order: context.startupContext.order };
  for (const [route, body] of [["/api/startup-hooks/file", save], ["/api/startup-context/delete", remove]]) {
    const refused = await post(route, body, { owner: false });
    assert.deepEqual([refused.status, refused.body.code], [403, "review_authority_nonce_required"], route + JSON.stringify(refused));
    assert.equal(fs.readFileSync(hooks, "utf8"), '{"hooks":{}}\n');
    assert.equal(fs.readFileSync(instructions, "utf8"), "# Project instructions\n");
  }
  const saved = await post("/api/startup-hooks/file", save);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(fs.readFileSync(hooks, "utf8"), save.content);
  const deleted = await post("/api/startup-context/delete", remove);
  assert.equal(deleted.status, 200, JSON.stringify(deleted.body));
  assert.equal(fs.existsSync(instructions), false);
});
