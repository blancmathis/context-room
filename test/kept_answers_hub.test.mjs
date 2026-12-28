import assert from "node:assert/strict";
import { execFileSync, fork } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { contextHubHostRoot, registerContextHubProject } from "../src/context_hub.mjs";
import { initializeContextRoomProject } from "../src/context_room.mjs";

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

function project(base, name) {
  const root = path.join(base, name);
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  fs.writeFileSync(path.join(root, DOC), "# First\n");
  fs.writeFileSync(path.join(root, "AGENTS.md"), "# Rules\n");
  git(root, "init", "-q", "-b", "main");
  initializeContextRoomProject(root, { title: name, allowedPaths: ["docs/"], watchAllow: ["docs/"] });
  git(root, "add", ".");
  git(root, "commit", "-qm", "first");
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
    // Every GET that a project page waits for.
    page: (id) => Promise.all([
      ...["project-agents?provider=codex", "project-agents?provider=claude-code", "project-inspection?provider=codex", "project-inspection?provider=claude-code", "project-docs?", "project-tools?"].map((url) => get(`/api/context-hub/${url}&projectId=${id}`)),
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

  fs.writeFileSync(path.join(a.root, DOC), "# Changed while closed\n");
  room = await hub(t, hubRoot);
  assert.equal(await room.pending(a.id), true);
  await room.stop();

  room = await hub(t, hubRoot, { CONTEXT_ROOM_ANOTHER_SETTING: "1" });
  await room.page(a.id);
  assert.equal((await room.stats()).reads.agents, 4);
});
