import assert from "node:assert/strict";
import { execFileSync, fork } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { contextHubHostRoot, registerContextHubProject, setContextHubProjectsHidden, unregisterContextHubProject } from "../src/context_hub.mjs";
import { initializeContextRoomProject } from "../src/context_room.mjs";
import { connectSharedContext, createSharedProposal, initializeSharedRepository, materializeSharedReview, publishSharedProposal } from "../src/shared_context.mjs";

// T-vitesse: what the Hub reads for a page is counted, never timed.
const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const DOC = "docs/README.md";

function setup(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kept-hub-")));
  const before = { ...process.env };
  Object.assign(process.env, {
    HOME: base, CONTEXT_ROOM_HUB_HOME: path.join(base, "hub"), CONTEXT_ROOM_SHARED_HOME: path.join(base, "shared"),
    GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.test", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.test",
  });
  t.after(() => {
    for (const name of Object.keys(process.env)) if (!(name in before)) delete process.env[name];
    Object.assign(process.env, before);
    execFileSync("chmod", ["-R", "u+w", base]);
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 });
  });
  const hubRoot = contextHubHostRoot();
  for (const folder of [hubRoot, process.env.CONTEXT_ROOM_SHARED_HOME]) fs.mkdirSync(folder, { recursive: true });
  initializeContextRoomProject(hubRoot, { title: "Context Room Hub", allowedPaths: [], watchAllow: [] });
  return { base, hubRoot };
}

function project(base, name, { withGit = true, ignore = "" } = {}) {
  const root = path.join(base, name);
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  fs.writeFileSync(path.join(root, DOC), "# First\n");
  fs.writeFileSync(path.join(root, "AGENTS.md"), "# Rules\n");
  if (ignore) fs.writeFileSync(path.join(root, ".gitignore"), ignore + "\n");
  if (withGit) git(root, "init", "-q", "-b", "main");
  initializeContextRoomProject(root, { title: name, allowedPaths: ["docs/"], watchAllow: ["docs/"] });
  if (withGit) git(root, "add", ".");
  if (withGit) git(root, "commit", "-qm", "first");
  return registerContextHubProject(root);
}

async function hub(t, hubRoot, env = {}) {
  const child = fork(fileURLToPath(new URL("./fixtures/kept_answers_hub.mjs", import.meta.url)), {
    env: { ...process.env, TEST_HUB_ROOT: hubRoot, CONTEXT_ROOM_TEST_WARM_ANSWERS: "1", ...env }, stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  t.after(() => child.kill("SIGKILL"));
  const [{ port, nonce, projectId }] = await once(child, "message");
  const origin = "http://127.0.0.1:" + port;
  const stats = async () => { child.send("stats"); return (await once(child, "message"))[0].stats; };
  const get = async (url, id = "") => {
    const response = await fetch(origin + url, { headers: id ? { "x-context-room-target-project": id } : {} });
    assert.equal(response.status, 200, url);
    return response.json();
  };
  return {
    origin, stats, get,
    // Every GET that a project page or document open waits for.
    page: (id) => Promise.all([
      ...["project-agents?provider=codex", "project-agents?provider=claude-code", "project-inspection?provider=codex", "project-inspection?provider=claude-code", "project-docs?", "project-tools?", `document-inspect?path=${encodeURIComponent(DOC)}&locationId=${id}`].map((url) => get(`/api/context-hub/${url}&projectId=${id}`)),
      ...["/api/docqa", "/api/docs/navigation", "/api/startup-skills/switch"].map((url) => get(url, id)),
    ]),
    pending: async (id) => (await get("/api/docqa", id)).pendingPaths.includes(DOC),
    decide: (id, body) => fetch(origin + "/api/docqa/review", { method: "POST", body: JSON.stringify({ path: DOC, status: "verified", ...body }),
      headers: { "content-type": "application/json", "x-context-room-project": projectId, "x-context-room-target-project": id, "x-context-room-owner-nonce": nonce } }),
    // The warm-up has read this project, and nothing is read any more.
    async ready(count) {
      for (let last = "", now = "", tries = 0; ; last = now, tries += 1) {
        const { reads } = await stats();
        now = JSON.stringify(reads);
        if (reads.agents >= 4 * count && now === last) return reads;
        assert.ok(tries < 120, "the Hub is never ready: " + now);
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    },
    async stop() { const gone = once(child, "exit"); child.send("stop"); await gone; },
  };
}

test("the Hub reads its projects ahead: a page reads nothing, a changed file is never shown as accepted, a decision checks the file itself", async (t) => {
  const { base, hubRoot } = setup(t);
  const a = project(base, "a"), b = project(base, "b");
  const room = await hub(t, hubRoot);
  const ready = await room.ready(2);
  await room.page(a.id);
  await room.page(b.id);
  await room.page(a.id);
  await room.get("/api/context-hub");
  await room.get("/api/context-hub");
  assert.deepEqual((await room.stats()).reads, ready, "three pages and the Hub page: no read");

  const file = path.join(a.root, DOC);
  const hashOf = async () => (await room.get("/api/file?path=" + encodeURIComponent(DOC), a.id)).contentHash;
  assert.equal((await room.decide(a.id, { expectedContentHash: await hashOf() })).status, 200);
  assert.equal(await room.pending(a.id), false, "accepted, and shown so at once");
  const accepted = await hashOf();
  for (const text of ["# Second\n", "# Third!\n"]) {
    fs.writeFileSync(file, text);
    // No wait: the request may come before the file watcher.
    assert.equal(await room.pending(a.id), true, "changed: to review");
  }
  const refused = await room.decide(a.id, { expectedContentHash: accepted });
  assert.deepEqual([refused.status, (await refused.json()).code], [409, "review_revision_conflict"], "the old state cannot be accepted");
  assert.equal(await room.pending(a.id), true);
  await room.page(b.id);
  const before = (await room.stats()).reads;
  assert.equal((await room.decide(a.id, { expectedContentHash: await hashOf() })).status, 200);
  assert.equal(await room.pending(a.id), false);
  await room.page(b.id);
  const { agents, navigation, docs } = (await room.stats()).reads;
  assert.deepEqual({ agents, navigation, docs }, { agents: before.agents, navigation: before.navigation, docs: before.docs }, "a decision in one project leaves the answers of the others");
});

test("after a restart the pages read nothing; a file changed while the Hub was closed is to review; other settings read again", async (t) => {
  const { base, hubRoot } = setup(t);
  const a = project(base, "a");
  // A Git that says what it is asked.
  const log = path.join(base, "git.log");
  fs.writeFileSync(log, "");
  const bin = path.join(base, "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "git"), `#!/bin/sh\necho "$*" >> '${log}'\nexec '${execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim()}' "$@"\n`, { mode: 0o755 });
  process.env.PATH = bin + path.delimiter + process.env.PATH;
  let room = await hub(t, hubRoot);
  await room.ready(1);
  const hash = (await room.get("/api/file?path=" + encodeURIComponent(DOC), a.id)).contentHash;
  assert.equal((await room.decide(a.id, { expectedContentHash: hash })).status, 200);
  const page = await room.page(a.id);
  await room.stop();

  room = await hub(t, hubRoot);
  fs.writeFileSync(log, "");
  assert.deepEqual((await room.get("/api/notebooks")).notebooks, []);
  assert.doesNotMatch(fs.readFileSync(log, "utf8"), /^remote/m, "a list of notebooks asks nothing about Shared");
  assert.deepEqual(await room.page(a.id), page, "the same page");
  const { reads } = await room.stats();
  assert.deepEqual(Object.keys(reads).filter((name) => name !== "attention"), reads.reports ? ["reports"] : [], JSON.stringify(reads));
  await room.stop();

  // Another program of this account writes in the copy: it is not read.
  const copies = path.join(process.env.CONTEXT_ROOM_HUB_HOME, "kept-answers");
  const key = fs.readFileSync(path.join(process.env.CONTEXT_ROOM_HUB_HOME, "review-authority", "authority.key"));
  let forged = 0;
  for (const name of fs.readdirSync(copies)) {
    const bytes = fs.readFileSync(path.join(copies, name));
    assert.ok(!bytes.includes(key) && !bytes.includes(key.toString("hex")), "the key stays in its file");
    for (let at = bytes.indexOf("First"); at >= 0; at = bytes.indexOf("First", at + 1), forged += 1) bytes.write("Forge", at);
    fs.writeFileSync(path.join(copies, name), bytes);
  }
  assert.ok(forged);
  room = await hub(t, hubRoot);
  const timeless = (answers) => JSON.stringify(answers).replace(/"generatedAt":"[^"]*"/g, "");
  assert.equal(timeless(await room.page(a.id)), timeless(page), "made again");
  await room.stop();

  fs.writeFileSync(path.join(a.root, DOC), "# Changed while closed\n");
  room = await hub(t, hubRoot);
  assert.equal(await room.pending(a.id), true);
  await room.stop();

  room = await hub(t, hubRoot, { CONTEXT_ROOM_ANOTHER_SETTING: "1" });
  await room.page(a.id);
  assert.equal((await room.stats()).reads.agents, 4);
});

test("an accepted file made executable is to review at once and after a restart, with or without Git", async (t) => {
  const { base, hubRoot } = setup(t);
  const projects = [project(base, "tracked"), project(base, "ignored", { ignore: DOC }), project(base, "plain", { withGit: false })];
  let room = await hub(t, hubRoot);
  await room.ready(3);
  const pending = () => Promise.all(projects.map(({ id }) => room.pending(id)));
  for (const { id } of projects) {
    const hash = (await room.get("/api/file?path=" + encodeURIComponent(DOC), id)).contentHash;
    assert.equal((await room.decide(id, { expectedContentHash: hash })).status, 200);
  }
  assert.deepEqual(await pending(), [false, false, false], "accepted");
  for (const { root } of projects) fs.chmodSync(path.join(root, DOC), 0o755);
  assert.deepEqual(await pending(), [true, true, true], "no wait");
  for (const { root } of projects) fs.chmodSync(path.join(root, DOC), 0o644);
  assert.deepEqual(await pending(), [false, false, false], "the accepted rights again");
  await room.stop();
  for (const { root } of projects) fs.chmodSync(path.join(root, DOC), 0o755);
  room = await hub(t, hubRoot);
  assert.deepEqual(await pending(), [true, true, true], "after a restart");
});

test("a project that leaves the Hub leaves no copy of its answers, and a hidden one keeps its own", async (t) => {
  const { base, hubRoot } = setup(t);
  const a = project(base, "a"), b = project(base, "b"), c = project(base, "c");
  setContextHubProjectsHidden([c.id], true);
  const room = await hub(t, hubRoot);
  await room.ready(3);
  const copies = () => [a, b, c].map(({ root }) => fs.existsSync(path.join(process.env.CONTEXT_ROOM_HUB_HOME, "kept-answers", createHash("sha256").update(root).digest("hex").slice(0, 32) + ".answers")));
  const until = async (wanted) => { for (let tries = 0; String(copies()) !== String(wanted); tries += 1) { assert.ok(tries < 100, String(copies())); await new Promise((resolve) => setTimeout(resolve, 200)); } };
  await until([true, true, true]);
  unregisterContextHubProject(b.root);
  // The Hub reads its list again after any change.
  fs.writeFileSync(path.join(a.root, DOC), "# Second\n");
  await until([true, false, true]);
  await room.stop();
  assert.deepEqual(copies(), [true, false, true], "not written again at the end");
});

test("the first file of a project is read by the free worker of the Hub while the project's own one starts", async (t) => {
  const { base, hubRoot } = setup(t);
  const a = project(base, "a");
  const room = await hub(t, hubRoot);
  await room.ready(1);
  fs.writeFileSync(path.join(a.root, DOC), "# Second\n");
  const url = "/api/file/review-base?path=" + encodeURIComponent(DOC);
  // The document checks come later, in a worker of their own.
  const read = async () => { const { documentChecks, documentChecksPending, ...body } = await room.get(url, a.id); return body; };
  const first = await read();
  const { spareFileReads } = await room.stats();
  assert.deepEqual([first.changeKind, first.currentContent, spareFileReads > 0], ["modified", "# Second\n", true]);
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  assert.deepEqual(await read(), first, "the project's worker says the same");
  assert.equal((await room.stats()).spareFileReads, spareFileReads);
});

test("the Hub answers while its open proposal reviews are read, and the address of a review waits for them", async (t) => {
  const { base, hubRoot } = setup(t);
  const remote = path.join(base, "remote.git"), seed = path.join(base, "seed");
  git(base, "init", "-q", "--bare", "--initial-branch=main", remote);
  git(base, "clone", "-q", remote, seed);
  initializeSharedRepository(seed, { name: "Kept answers" });
  fs.writeFileSync(path.join(seed, "projects.json"), JSON.stringify({ version: 1, projects: [{ id: "demo", title: "Demo" }] }));
  fs.mkdirSync(path.join(seed, "projects/demo/docs"), { recursive: true });
  fs.writeFileSync(path.join(seed, "projects/demo", DOC), "# Demo\n");
  git(seed, "add", ".");
  git(seed, "commit", "-qm", "first");
  git(seed, "push", "-q", "origin", "main");
  const a = project(base, "a");
  connectSharedContext(a.root, { repository: remote, projectId: "demo" });
  const proposal = createSharedProposal(a.root, { branch: "proposal/demo/one", title: "One" });
  fs.writeFileSync(path.join(proposal.root, "projects/demo", DOC), "# Proposed\n");
  const published = publishSharedProposal(a.root, { proposal: proposal.branch });
  const review = materializeSharedReview(a.root, { proposal: proposal.branch, expectedHead: published.head });
  const { authorityId } = review.metadata || review.review || review;

  // A Git that waits, in the folder of that review, until the gate opens.
  const gate = path.join(base, "gate"), held = path.join(base, "held"), bin = path.join(base, "bin");
  const reviewRoot = fs.realpathSync(review.reviewRoot || review.root);
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "git"), `#!/bin/sh
case "$(pwd -P)" in '${reviewRoot}'*) echo "$*" >> '${held}'; while [ ! -e '${gate}' ]; do sleep 0.05; done;; esac
exec '${execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim()}' "$@"
`, { mode: 0o755 });
  const room = await hub(t, hubRoot, { PATH: bin + path.delimiter + process.env.PATH });
  let answered = false;
  const opened = fetch(room.origin + `/reviews/${authorityId}/api/docqa`).then((response) => { answered = true; return response; });
  for (let tries = 0; !fs.existsSync(held); tries += 1) { assert.ok(tries < 200, "the review is read"); await new Promise((resolve) => setTimeout(resolve, 50)); }
  assert.equal((await fetch(room.origin + "/api/health")).status, 200, "the Hub answers while Git holds the review");
  assert.equal(answered, false);
  fs.writeFileSync(gate, "");
  const response = await opened;
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).pendingPaths, ["projects/demo/" + DOC]);
});
