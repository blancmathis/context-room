// Lot P (2026-12-01, Mathis question 9 = A): an agent may take a watched file out of review at once. The removal and
// its « Restore » notice are one signed write; waiting changes stay in To review; the owner restores in one gesture.
// Human watch routes sign the change they make (#10).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";

const hubHome = fs.mkdtempSync(path.join(os.tmpdir(), "context-room-watch-removal-hub-"));
const sharedHome = fs.mkdtempSync(path.join(os.tmpdir(), "context-room-watch-removal-shared-"));
const previous = { hub: process.env.CONTEXT_ROOM_HUB_HOME, shared: process.env.CONTEXT_ROOM_SHARED_HOME };
process.env.CONTEXT_ROOM_HUB_HOME = hubHome;
process.env.CONTEXT_ROOM_SHARED_HOME = sharedHome;
test.after(() => {
  for (const [key, value] of [["CONTEXT_ROOM_HUB_HOME", previous.hub], ["CONTEXT_ROOM_SHARED_HOME", previous.shared]]) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(hubHome, { recursive: true, force: true });
  fs.rmSync(sharedHome, { recursive: true, force: true });
});

const room = await import("../src/context_room.mjs");
const { registerContextHubProject } = await import("../src/context_hub.mjs");
const { inspectOwnerReviewScope } = await import("../src/review_authority.mjs");

function makeProject(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "context-room-watch-removal-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  fs.writeFileSync(path.join(root, "docs", "guide.md"), "# Guide\n");
  fs.writeFileSync(path.join(root, "docs", "plan.md"), "# Plan\n");
  fs.writeFileSync(path.join(root, "notes.md"), "# Notes\n");
  fs.writeFileSync(path.join(root, "AGENTS.md"), "# Agents\n");
  execFileSync("git", ["init"], { cwd: root, stdio: "ignore" });
  room.initializeContextRoomProject(root, { title: "Watch removal", allowedPaths: ["docs/", "notes.md"], watchAllow: ["docs/", "notes.md"] });
  return root;
}

const queued = (root) => room.buildAgentReviewQueue(root, { readOnly: true }).queue.map((item) => item.path).sort();
const tampered = (root) => inspectOwnerReviewScope(root, room.readMemoryWebappSettings(root), { readOnly: true }).tampered;
const configText = (root) => fs.readFileSync(path.join(root, room.CONFIG_FILE), "utf8");

test("an agent removal leaves review at once, keeps waiting changes, accepts nothing and survives a reread", (t) => {
  const root = makeProject(t);
  assert.ok(queued(root).includes("notes.md"));

  const result = room.removeWatchedPathByAgent(root, "notes.md", { actor: "Codex" });
  assert.equal(result.removed, true);
  assert.equal(result.notice.path, "notes.md");
  assert.equal(result.notice.actor, "Codex");
  assert.deepEqual(result.notice.held, ["notes.md"]);
  assert.equal(JSON.parse(configText(root)).watchAllow.includes("notes.md"), false);
  // The hold is signed state only: it never lands in the project's config.
  assert.doesNotMatch(configText(root), /reviewHolds/);
  // The change that already waited stays in To review; nothing was accepted.
  assert.ok(queued(root).includes("notes.md"));
  assert.equal(tampered(root), false);
  // The notice is read back from the signed state, as after a Hub restart.
  assert.deepEqual(room.listWatchRemovals(root).map((item) => [item.path, item.actor]), [["notes.md", "Codex"]]);

  // A second removal of the same path changes nothing.
  assert.equal(room.removeWatchedPathByAgent(root, "notes.md").removed, false);

  const restored = room.restoreWatchRemoval(root, result.notice.id);
  assert.ok(restored);
  assert.equal(JSON.parse(configText(root)).watchAllow.includes("notes.md"), true);
  assert.deepEqual(room.listWatchRemovals(root), []);
  assert.ok(queued(root).includes("notes.md"), "Restore accepts nothing: the file still waits for review");
  assert.equal(tampered(root), false);
  assert.throws(() => room.restoreWatchRemoval(root, result.notice.id), { code: "watch-removal-not-found" });
});

test("a folder removal holds its waiting files until the owner keeps it out; files under a live folder and AGENTS.md stay", (t) => {
  const root = makeProject(t);
  assert.throws(() => room.removeWatchedPathByAgent(root, "docs/guide.md"), { code: "covered-by-folder-rule" });
  assert.throws(() => room.removeWatchedPathByAgent(root, "AGENTS.md"), { code: "always-reviewed" });
  assert.throws(() => room.removeWatchedPathByAgent(root, "../outside.md"), { code: "invalid-path" });

  const result = room.removeWatchedPathByAgent(root, "docs/", { actor: "Claude Code" });
  assert.equal(result.notice.path, "docs/");
  assert.deepEqual(result.notice.held.sort(), ["docs/guide.md", "docs/plan.md"]);
  assert.ok(queued(root).includes("docs/guide.md"));
  assert.equal(tampered(root), false);

  room.dismissWatchRemoval(root, result.notice.id);
  assert.deepEqual(room.listWatchRemovals(root), []);
  assert.equal(queued(root).some((item) => item.startsWith("docs/")), false);
  assert.equal(JSON.parse(configText(root)).watchAllow.includes("docs/"), false);
  assert.equal(tampered(root), false);
});

// Mathis, 2026-12-19 (« 5. B »): an agent may reduce a project's watched scope to a keep list; it may never widen it.
test("an agent reduce keeps only the listed watched files in one notice, and never widens the scope", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "context-room-watch-reduce-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  for (const name of ["a.md", "b.md", "c.md", "extra.md", "docs/x.md", "AGENTS.md"]) fs.writeFileSync(path.join(root, name), "# " + name + "\n");
  execFileSync("git", ["init"], { cwd: root, stdio: "ignore" });
  room.initializeContextRoomProject(root, { title: "Reduce", allowedPaths: ["a.md", "b.md", "c.md", "extra.md", "docs/"], watchAllow: ["a.md", "b.md", "c.md", "docs/"] });
  const watched = () => room.effectiveMemoryWebappSettings(root, { readOnly: true }).watchAllow.map((item) => item.replace(/\/$/, "")).sort();
  const before = watched();
  assert.equal(before.includes("extra.md"), false);

  // extra.md is listed but not watched: reduce never adds it. docs/ stays because a kept file lives under it.
  const result = room.reduceWatchedPathsByAgent(root, ["a.md", "docs/x.md", "extra.md"], { actor: "Claude Code" });
  assert.equal(result.removed, true);
  assert.equal(result.removedCount, 2);
  const after = watched();
  assert.deepEqual(after.filter((item) => !before.includes(item)), [], "reduce never widens the signed scope");
  assert.deepEqual(after.filter((item) => ["a.md", "b.md", "c.md", "extra.md", "docs"].includes(item)), ["a.md", "docs"]);
  assert.equal(tampered(root), false);
  const notices = room.listWatchRemovals(root);
  assert.equal(notices.length, 1, "one notice for the whole reduction");
  assert.deepEqual(notices[0].held.sort(), ["b.md", "c.md"]);
  assert.ok(queued(root).includes("b.md"), "waiting changes stay in To review until the owner answers");
  assert.ok(queued(root).includes("AGENTS.md"), "agent instruction files stay reviewed");

  // A second reduce with the same list removes nothing more and adds nothing.
  assert.equal(room.reduceWatchedPathsByAgent(root, ["a.md", "docs/x.md", "extra.md"]).removed, false);
  assert.deepEqual(watched(), after);
  assert.throws(() => room.reduceWatchedPathsByAgent(root, []), { code: "invalid-path" });

  // Restore (owner) puts every removed file back in one gesture.
  room.restoreWatchRemoval(root, notices[0].id);
  assert.deepEqual(watched(), before);
  assert.equal(tampered(root), false);

  // The CLI: context-room agent reduce --keep <file>.
  const keepFile = path.join(root, "keep.txt");
  fs.writeFileSync(keepFile, "# kept\na.md\ndocs/x.md\nextra.md\n");
  const cli = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "bin", "context-room.mjs");
  const out = JSON.parse(execFileSync(process.execPath, [cli, "agent", "reduce", "--root=" + root, "--keep=" + keepFile], { encoding: "utf8" }));
  assert.equal(out.removedCount, 2);
  assert.deepEqual(watched().filter((item) => !before.includes(item)), []);
});

test("human watch routes sign the change they make, so the owner's own edit is never reported as tampering (#10)", async (t) => {
  const root = makeProject(t);
  const { server, ownerMutationNonce } = room.createMemoryServer({ root });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const headers = { "content-type": "application/json", "x-context-room-owner-nonce": ownerMutationNonce };

  const narrowed = await fetch(baseUrl + "/api/watch-rule", { method: "POST", headers, body: JSON.stringify({ path: "docs/", mode: "direct-current" }) });
  assert.equal(narrowed.status, 200, await narrowed.clone().text());
  assert.equal(tampered(root), false);
  const effective = room.effectiveMemoryWebappSettings(root, { readOnly: true });
  assert.equal(effective.watchRules.find((rule) => rule.path === "docs/")?.mode, "direct-current");
  assert.equal(effective.watchAllow.includes("docs/"), false, "the signed live folder must not override the owner's narrower rule");

  const removed = await fetch(baseUrl + "/api/watch-rule", { method: "DELETE", headers, body: JSON.stringify({ path: "docs" }) });
  assert.equal(removed.status, 200);
  assert.equal(tampered(root), false);
  assert.equal(room.effectiveMemoryWebappSettings(root, { readOnly: true }).watchRules.some((rule) => rule.path === "docs/"), false);
});

test("the Hub lists the notice and Restore puts the file back under review in one call", async (t) => {
  const root = makeProject(t);
  registerContextHubProject(root);
  const { notice } = room.removeWatchedPathByAgent(root, "notes.md", { actor: "Codex" });
  const memory = room.createMemoryServer({ root });
  await new Promise((resolve) => memory.server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    if (memory.server.listening) await new Promise((resolve) => memory.server.close(resolve));
    await memory.waitForShutdown?.();
  });
  const origin = `http://127.0.0.1:${memory.server.address().port}`;
  const headers = { "content-type": "application/json", "x-context-room-project": memory.projectId, "x-context-room-owner-nonce": memory.ownerMutationNonce };

  const hub = await (await fetch(origin + "/api/context-hub/refresh", { method: "POST", headers, body: "{}" })).json();
  const entries = (hub.projects || []).flatMap((project) => project.worktrees || [project]);
  const entry = entries.find((item) => (item.watchRemovals || []).length);
  assert.ok(entry, JSON.stringify(entries.map((item) => item.watchRemovals)));
  assert.deepEqual(entry.watchRemovals.map((item) => [item.id, item.path, item.actor, item.waiting]), [[notice.id, "notes.md", "Codex", 1]]);

  // Closing the notice is the owner's gesture: an agent without the owner nonce cannot hide a removal (lot P review).
  const { "x-context-room-owner-nonce": _nonce, ...agentHeaders } = headers;
  const agentDismiss = await fetch(origin + "/api/context-hub/watch-removal", { method: "POST", headers: agentHeaders, body: JSON.stringify({ projectId: entry.id, id: notice.id, action: "dismiss" }) });
  assert.equal(agentDismiss.status, 403, await agentDismiss.clone().text());

  const restore = await fetch(origin + "/api/context-hub/watch-removal", { method: "POST", headers, body: JSON.stringify({ projectId: entry.id, id: notice.id, action: "restore" }) });
  assert.equal(restore.status, 200, await restore.clone().text());
  assert.equal(JSON.parse(configText(root)).watchAllow.includes("notes.md"), true);
  const again = await fetch(origin + "/api/context-hub/watch-removal", { method: "POST", headers, body: JSON.stringify({ projectId: entry.id, id: notice.id, action: "restore" }) });
  assert.equal(again.status, 409);
  assert.equal((await again.json()).code ?? "watch_removal_not_found", "watch_removal_not_found");
});
