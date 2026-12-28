import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

// Read when the modules load: how long a reading made ahead may last, and how long an agent that writes delays a review.
process.env.CONTEXT_ROOM_TEST_BACKGROUND_FILE_TASK_TIMEOUT_MS = "4000";
process.env.CONTEXT_ROOM_TEST_REVIEW_WAIT_MS = "6000";
const { contextHubRepositoryId, contextHubUiState, createMemoryServer, initializeContextRoomProject } = await import("../src/context_room.mjs");
const { registerContextHubProject, registerContextHubSharedRepository, writeContextHubSnapshot } = await import("../src/context_hub.mjs");
const { connectSharedContext, createSharedProposal, initializeSharedRepository, materializeSharedRepositoryReview, publishSharedProposal } = await import("../src/shared_context.mjs");

const git = (cwd, ...args) => String(execFileSync("git", args, { cwd, stdio: ["ignore", "pipe", "pipe"] })).trim();
const put = (root, rel, content) => { const target = path.join(root, rel); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, content); };
const known = (root) => { git(root, "config", "user.email", "hub@example.test"); git(root, "config", "user.name", "Hub Test"); };
const later = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (read, ms = 30_000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await read()) return true; await later(40); } return false; };
const branch = (name) => "proposal/demo/" + name;

/** A Hub with one team, these proposals, the project of the team and another one. `task` makes the reviews; `made` says which and when. */
async function hubWith(t, names, { task = (options, make) => make(options), space = undefined, remove = false } = {}) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "proposals-ahead-"))), keep = Object.fromEntries(["HOME", "CONTEXT_ROOM_HUB_HOME", "CONTEXT_ROOM_SHARED_HOME"].map((name) => [name, process.env[name]]));
  Object.assign(process.env, { HOME: base, CONTEXT_ROOM_HUB_HOME: path.join(base, "hub"), CONTEXT_ROOM_SHARED_HOME: path.join(base, "shared-home") });
  const project = (name) => { const root = path.join(base, name); put(root, "docs/README.md", "# " + name + "\n"); git(root, "init", "-q"); known(root); initializeContextRoomProject(root, { title: name, allowedPaths: ["docs/"], watchAllow: ["docs/"] }); git(root, "add", "."); git(root, "commit", "-qm", "Start"); return root; };
  const remote = path.join(base, "team.git"), seed = path.join(base, "seed");
  git(base, "init", "-q", "--bare", "--initial-branch=main", remote); git(base, "clone", "-q", remote, seed); known(seed);
  initializeSharedRepository(seed, { name: "Team" }); put(seed, "projects.json", JSON.stringify({ version: 1, projects: [{ id: "demo", title: "Demo" }] }, null, 2) + "\n"); put(seed, "projects/demo/docs/README.md", "# Demo\n");
  git(seed, "add", "."); git(seed, "commit", "-qm", "Start"); git(seed, "push", "-q", "origin", "main");
  const host = project("host"), team = project("team"), other = project("other"), roots = {};
  connectSharedContext(team, { repository: remote, projectId: "demo" });
  const publish = (name, text) => { const made = roots[name] ? null : createSharedProposal(team, { title: "Proposal " + name, branch: branch(name) }); if (made) { roots[name] = made.root; known(made.root); } put(roots[name], "projects/demo/docs/" + name + ".md", "# " + name + "\n\n" + text + "\n"); return publishSharedProposal(team, { proposal: branch(name), description: "Why: " + text }).head; };
  for (const name of names) publish(name, "Proposed.");
  registerContextHubSharedRepository(remote);
  const opened = [registerContextHubProject(team, { shared: { repository: remote, projectId: "demo" } }), registerContextHubProject(other)];
  registerContextHubProject(host);
  let snapshot; const read = () => { snapshot = contextHubUiState(host, { refreshShared: true, force: true }); writeContextHubSnapshot(snapshot, { generatedAt: new Date().toISOString() }); }; read();
  const made = [], make = ({ repository, proposal, expectedHead, prepared, observedBaseRevision, keepDecisions }) => materializeSharedRepositoryReview(repository, { proposal, expectedHead, prepared, observedBaseRevision, keepDecisions });
  const room = createMemoryServer({
    root: host, removeOldReviewRooms: remove, ...(space ? { freeReviewSpace: space } : {}), contextHubSnapshotRefresh: async () => ({ ...snapshot, freshness: { ...snapshot.freshness, fresh: true } }),
    sharedReviewMaterializationTask: async (options) => { made.push({ name: options.proposal.split("/").pop(), prepared: Boolean(options.prepared), at: performance.now() }); return task(options, make, made); },
  });
  await new Promise((resolve) => room.server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    if (room.server.listening) await new Promise((resolve) => room.server.close(resolve)); await room.waitForShutdown(); await later(200);
    for (const [name, value] of Object.entries(keep)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    execFileSync("chmod", ["-R", "u+w", base]); fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  const origin = "http://127.0.0.1:" + room.server.address().port, headers = { "content-type": "application/json", "x-context-room-project": room.projectId, "x-context-room-owner-nonce": room.ownerMutationNonce };
  const post = (url, body) => fetch(origin + url, { method: "POST", headers, body: JSON.stringify(body) });
  // Their folders are watched from now on.
  for (const { id } of opened) assert.equal((await post("/api/context-hub/project", { projectId: id })).status, 201);
  return {
    made, team, other, publish, read, refresh: () => post("/api/context-hub/refresh", {}),
    page: (part) => fetch(origin + "/api/context-hub/" + part + "?projectId=" + encodeURIComponent(opened[0].id), { headers }).then(async (answer) => { await answer.text(); return answer; }),
    folders: () => { const all = []; const walk = (folder, deep) => { for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : []) { const full = path.join(folder, name); if (path.basename(folder) === "reviews") all.push(name); else if (deep && fs.statSync(full).isDirectory()) walk(full, deep - 1); } }; walk(process.env.CONTEXT_ROOM_SHARED_HOME, 2); return all; },
    state: async (name) => (await (await fetch(origin + "/api/context-hub", { headers })).json()).proposals.find((item) => item.branch === branch(name))?.openReadiness?.status,
    click: async (name) => { const item = snapshot.proposals.find((one) => one.branch === branch(name)), at = performance.now(), answer = await post("/api/context-hub/review", { repositoryId: contextHubRepositoryId(remote), proposal: item.id, expectedHead: item.head }); return { status: answer.status, ms: performance.now() - at, body: await answer.json() }; },
  };
}
const busy = () => Object.assign(new Error("Shared Context repository clone is busy in another process"), { code: "shared_repository_clone_busy" });

test("a click that joins a preparation which fails opens the proposal itself", async (t) => {
  let clicked = false;
  const hub = await hubWith(t, ["one"], { task: async (options, make, made) => { if (options.prepared && made.length === 1) { await until(() => clicked); await later(800); throw busy(); } return make(options); } });
  await hub.refresh(); assert.ok(await until(() => hub.made.length === 1)); setTimeout(() => { clicked = true; }, 300);
  const answer = await hub.click("one");
  assert.equal(answer.status, 201, answer.body.error); assert.match(answer.body.url, /reviews/);
});

test("a preparation that failed once is made again at the next list", async (t) => {
  const hub = await hubWith(t, ["one"], { task: async (options, make, made) => { if (made.length === 1) throw busy(); return make(options); } });
  await hub.refresh(); assert.ok(await until(() => hub.made.length >= 1)); await later(200); await hub.refresh();
  assert.ok(await until(() => hub.made.length >= 2)); assert.ok(await until(async () => await hub.state("one") === "ready"));
});

test("a reading made ahead that never ends does not stop the reviews behind it", async (t) => {
  process.env.CONTEXT_ROOM_TEST_REVIEW_AHEAD_HANG_MS = "60000"; t.after(() => { delete process.env.CONTEXT_ROOM_TEST_REVIEW_AHEAD_HANG_MS; });
  const hub = await hubWith(t, ["one", "two"]);
  await hub.refresh(); assert.ok(await until(() => hub.made.length === 2, 25_000), "the second one was made"); assert.ok(hub.made[1].at - hub.made[0].at > 3_500, "after the limit of the first one");
});

test("an agent that writes without a stop delays the reviews of its own project only, and never for ever", async (t) => {
  let n = 0; const hub = await hubWith(t, ["one", "two"]), writes = (root) => setInterval(() => put(root, "docs/README.md", "# Again " + n++ + "\n"), 400);
  let timer = writes(hub.other); t.after(() => clearInterval(timer)); await later(1_200);
  await hub.refresh(); assert.ok(await until(() => hub.made.length === 2, 20_000), "another project says nothing about these two");
  // The Hub has seen the agent write before it knows the new version: publishing and reading stop this process for a moment.
  clearInterval(timer); timer = writes(hub.team); await later(1_200); hub.publish("one", "Said again."); await later(1_200);
  const from = performance.now(); hub.read(); await hub.refresh(); assert.ok(await until(() => hub.made.length === 3, 25_000), "made at last while the agent still writes");
  assert.ok(hub.made[2].at - from > 4_000, "it waited first (" + Math.round(hub.made[2].at - from) + " ms)");
});

test("a project page that reads its agents and tools goes before the reviews made ahead, but never for ever", async (t) => {
  const hub = await hubWith(t, ["one"]); let reading = true, answers = 0; t.after(() => { reading = false; });
  await hub.refresh(); assert.ok(await until(async () => await hub.state("one") === "ready")); const first = hub.made.length;
  const page = (async () => { while (reading) { assert.equal((await hub.page("project-tools")).status, 200); answers += 1; await later(300); } })();
  // The write of the new version is more than two seconds old: only the page can delay it.
  hub.publish("one", "Said again."); await later(3_000); assert.ok(answers > 0);
  const from = performance.now(); hub.read(); await hub.refresh(); assert.ok(await until(() => hub.made.length > first, 25_000), "made at last while the page still asks"); reading = false; await page;
  assert.ok(hub.made[first].at - from > 4_000, "it waited first (" + Math.round(hub.made[first].at - from) + " ms)");
});

test("with little free space nothing is made ahead, and a click still opens its proposal", async (t) => {
  let space = 9 * 1024 ** 3; const hub = await hubWith(t, ["one", "two"], { space: () => space });
  await hub.refresh(); await later(4_000); assert.equal(hub.made.length, 0);
  assert.equal((await hub.click("one")).status, 201); assert.deepEqual(hub.made.map((item) => [item.name, item.prepared]), [["one", false]]);
  space = 11 * 1024 ** 3; await hub.refresh(); assert.ok(await until(() => hub.made.some((item) => item.name === "two" && item.prepared)));
});

test("the Hub removes the folder of the version before, and keeps one folder for each proposal", async (t) => {
  const hub = await hubWith(t, ["one"], { remove: true, task: async ({ repository, proposal, expectedHead, prepared, observedBaseRevision }) => materializeSharedRepositoryReview(repository, { proposal, expectedHead, prepared, observedBaseRevision, keepDecisions: true, carry: (await import("../src/context_room.mjs")).carrySharedReviewDecisions }) });
  await hub.refresh(); assert.ok(await until(async () => hub.folders().length === 1)); const [first] = hub.folders();
  hub.publish("one", "Said again."); hub.read(); await hub.refresh();
  assert.ok(await until(() => hub.made.length === 2)); assert.ok(await until(() => { const now = hub.folders(); return now.length === 1 && now[0] !== first; }), JSON.stringify(hub.folders()));
  assert.equal((await hub.click("one")).status, 201);
});

test("without the owner's yes no folder of a review is removed", async (t) => {
  const hub = await hubWith(t, ["one"], { task: async ({ repository, proposal, expectedHead, prepared, observedBaseRevision }) => materializeSharedRepositoryReview(repository, { proposal, expectedHead, prepared, observedBaseRevision, keepDecisions: true }) });
  await hub.refresh(); assert.ok(await until(async () => hub.folders().length === 1)); hub.publish("one", "Said again."); hub.read(); await hub.refresh();
  assert.ok(await until(() => hub.folders().length === 2)); await later(3_000); assert.equal(hub.folders().length, 2);
});
