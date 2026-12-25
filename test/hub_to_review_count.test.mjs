import "../src/test_homes.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { registerContextHubProject, registerContextHubSharedRepository, writeContextHubSnapshot } from "../src/context_hub.mjs";
import { contextHubUiState, createLocalDocumentationProposal, createMemoryServer, initializeContextRoomProject, submitLocalDocumentationProposal } from "../src/context_room.mjs";
import { connectSharedContext, createSharedProposal, initializeSharedRepository, publishSharedProposal } from "../src/shared_context.mjs";

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const put = (root, rel, content) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), content); };
function identity(root) { git(root, "config", "user.email", "count@example.test"); git(root, "config", "user.name", "Count Test"); }

function world(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "context-room-count-")));
  const before = Object.fromEntries(["HOME", "CONTEXT_ROOM_HUB_HOME", "CONTEXT_ROOM_SHARED_HOME"].map((key) => [key, process.env[key]]));
  Object.assign(process.env, { HOME: base, CONTEXT_ROOM_HUB_HOME: path.join(base, "hub"), CONTEXT_ROOM_SHARED_HOME: path.join(base, "shared-home") });
  const closing = [];
  t.after(async () => {
    for (const close of closing) await close();
    for (const [key, value] of Object.entries(before)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
    // The Shared snapshots are read-only folders.
    execFileSync("chmod", ["-R", "u+w", base]);
    fs.rmSync(base, { recursive: true, force: true });
  });
  const remote = path.join(base, "shared.git"), seed = path.join(base, "seed");
  git(base, "init", "--bare", "--initial-branch=main", remote);
  git(base, "clone", remote, seed);
  identity(seed);
  initializeSharedRepository(seed, { name: "Count fixture" });
  put(seed, "projects.json", JSON.stringify({ version: 1, projects: [{ id: "demo", title: "Demo" }] }, null, 2) + "\n");
  put(seed, "projects/demo/docs/README.md", "# Demo\n");
  git(seed, "add", "."); git(seed, "commit", "-m", "Seed"); git(seed, "push", "origin", "main");
  const project = (name) => {
    const root = path.join(base, name);
    put(root, "docs/README.md", "# " + name + "\n");
    git(root, "init"); identity(root);
    initializeContextRoomProject(root, { title: name, allowedPaths: ["docs/"], watchAllow: ["docs/"] });
    git(root, "add", "."); git(root, "commit", "-m", "Initial");
    return root;
  };
  // An agent sends one subject of the folder.
  const local = (root, title) => {
    const draft = createLocalDocumentationProposal(root, { title });
    put(draft.editRoot, "docs/" + title.toLowerCase() + ".md", "# " + title + "\n");
    return submitLocalDocumentationProposal(root, draft.id);
  };
  // An agent sends one Shared branch.
  const shared = (root, name) => {
    const proposal = createSharedProposal(root, { branch: "proposal/demo/" + name, title: name });
    identity(proposal.root);
    put(proposal.root, "projects/demo/docs/" + name + ".md", "# " + name + "\n");
    publishSharedProposal(root, { proposal: proposal.branch });
  };
  return { remote, project, local, shared, onClose: (close) => closing.push(close) };
}

// The function of the page, read from its source: the two sums cannot drift apart.
function pageCount(hub) {
  const source = fs.readFileSync(new URL("../src/ui/app.mjs", import.meta.url), "utf8").match(/^function projectToReviewCount\(project\) \{\n[\s\S]*?^\}/m)[0];
  const forItem = (item) => hub.projects.find((project) => project.projectKey === item.projectKey);
  return new Function("state", "contextHubProjectForItem", source + "\nreturn projectToReviewCount;")({ contextHub: hub }, forItem);
}

test("the number beside a project counts its local subjects and its Shared branches as one proposal", async (t) => {
  const fx = world(t);
  const [both, localOnly, sharedOnly, quiet] = ["Both", "LocalOnly", "SharedOnly", "Quiet"].map(fx.project);
  for (const root of [both, sharedOnly]) connectSharedContext(root, { repository: fx.remote, projectId: "demo" });
  registerContextHubSharedRepository(fx.remote);
  for (const root of [both, sharedOnly]) registerContextHubProject(root, { shared: { repository: fx.remote, projectId: "demo" } });
  for (const root of [localOnly, quiet]) registerContextHubProject(root);
  fx.shared(both, "first"); fx.shared(both, "second");
  fx.local(both, "One"); fx.local(both, "Two"); fx.local(localOnly, "One"); fx.local(localOnly, "Two");
  // A new image waits beside the proposal: it is a file of the review, not a part of it.
  fs.writeFileSync(path.join(both, "docs", "drawing.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));

  const snapshot = contextHubUiState(both, { refreshShared: true, force: true });
  writeContextHubSnapshot(snapshot);
  const room = createMemoryServer({ root: both, contextHubSnapshotRefresh: async () => snapshot });
  await new Promise((resolve) => room.server.listen(0, "127.0.0.1", resolve));
  fx.onClose(async () => { room.server.closeAllConnections(); await new Promise((resolve) => room.server.close(resolve)); await room.waitForShutdown(); });
  const hub = await (await fetch(`http://127.0.0.1:${room.server.address().port}/api/context-hub`)).json();
  const at = (title) => hub.projects.find((project) => project.title === title);
  const items = (title, type) => hub.items.filter((item) => item.type === type && item.projectKey === at(title).projectKey).length;

  // Nothing is hidden: each subject and each branch keeps its own item, and the raw count its meaning.
  assert.deepEqual([at("Both").sharedProposalCount, items("Both", "local-proposal"), items("Both", "local-asset")], [2, 2, 1]);
  const files = (title) => Number(at(title).localReviewCount || 0);
  assert.equal(at("Both").toReviewCount, files("Both") + 1 + 1, "files, one image, one proposal");
  assert.equal(at("LocalOnly").toReviewCount, files("LocalOnly") + 1);
  assert.equal(at("SharedOnly").toReviewCount, files("SharedOnly") + 1);
  assert.equal(at("Quiet").toReviewCount, files("Quiet"));
  const count = pageCount(hub);
  for (const project of hub.projects) assert.equal(count(project), project.toReviewCount, project.title);
});
