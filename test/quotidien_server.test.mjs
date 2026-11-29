// Server fixes from the daily-use bug list (T-quotidien A-bugs n° 2, 3, 4b).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { describeChangedProjectLocation, listContextHubProjects, registerContextHubProject } from "../src/context_hub.mjs";
import {
  createMemoryServer,
  initializeContextRoomProject,
  isAllowedMemoryPath,
  isReadOnlyMemoryPath,
  watchStateForPath,
} from "../src/context_room.mjs";
import { buildDocumentationNavigation } from "../src/documentation.mjs";
import { ownerReviewScopeFromSettings, reviewScopeReductions } from "../src/review_authority.mjs";

const suiteHome = fs.mkdtempSync(path.join(os.tmpdir(), "context-room-quotidien-"));
const previous = { hub: process.env.CONTEXT_ROOM_HUB_HOME, shared: process.env.CONTEXT_ROOM_SHARED_HOME };
process.env.CONTEXT_ROOM_HUB_HOME = path.join(suiteHome, "hub");
process.env.CONTEXT_ROOM_SHARED_HOME = path.join(suiteHome, "shared");
test.after(() => {
  for (const [key, value] of [["CONTEXT_ROOM_HUB_HOME", previous.hub], ["CONTEXT_ROOM_SHARED_HOME", previous.shared]]) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(suiteHome, { recursive: true, force: true });
});

const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: "Quotidien Test", GIT_AUTHOR_EMAIL: "quotidien@example.test", GIT_AUTHOR_DATE: "2030-01-01T00:00:00Z",
  GIT_COMMITTER_NAME: "Quotidien Test", GIT_COMMITTER_EMAIL: "quotidien@example.test", GIT_COMMITTER_DATE: "2030-01-01T00:00:00Z",
};

// A scope signed file by file, as on Sillage: ~1 000 single files plus a few folders.
function bigScope(count = 1000) {
  const files = Array.from({ length: count }, (_, index) => `docs/part-${index % 40}/note-${index}.md`);
  return { files, folders: ["docs/part-3/", "src/", "README.md"] };
}

// Reference: the old pair-by-pair rule.
function covers(cover, target) {
  if (cover === target) return true;
  return cover.endsWith("/") && target.startsWith(cover);
}

function matchesSetting(relPath, pattern) {
  const clean = pattern.replace(/\/$/, "");
  const normalized = relPath.replace(/\/$/, "");
  return Boolean(clean) && (normalized === clean || normalized.startsWith(`${clean}/`));
}

test("allowed and read-only path checks give the old answers and stay fast with 1 000 patterns", () => {
  const { files, folders } = bigScope();
  const settings = { allowedPaths: [...files.slice(0, 500), ...folders], readOnlyPaths: files.slice(400, 600) };
  const probes = [...files, "docs/part-3/other.md", "docs/part-30/other.md", "src/a/b.md", "README.md", "README.md.bak", "other/x.md"];
  for (const probe of probes) {
    const allowed = settings.allowedPaths.some((pattern) => matchesSetting(probe, pattern));
    assert.equal(isAllowedMemoryPath(probe, settings), allowed, probe);
    assert.equal(isReadOnlyMemoryPath(probe, settings), settings.readOnlyPaths.some((pattern) => matchesSetting(probe, pattern)), probe);
  }
  const started = performance.now();
  for (let round = 0; round < 5; round += 1) for (const probe of files) isAllowedMemoryPath(probe, settings);
  assert.ok(performance.now() - started < 1000, `5 000 checks took ${Math.round(performance.now() - started)} ms`);
  // A list changed in place is seen at once.
  settings.allowedPaths.push("other/");
  assert.equal(isAllowedMemoryPath("other/x.md", settings), true);
});

test("watch state with 1 000 legacy watchAllow entries matches the old rule and stays fast", () => {
  const { files, folders } = bigScope();
  const watchAllow = [...files, ...folders];
  assert.equal(watchStateForPath(files[10], watchAllow), "watched");
  assert.equal(watchStateForPath("docs/part-3/unlisted.md", watchAllow), "watched-inherited");
  assert.equal(watchStateForPath("docs/part-30/unlisted.md", watchAllow), "");
  assert.equal(watchStateForPath("src/deep/file.md", watchAllow), "watched-inherited");
  assert.equal(watchStateForPath("src/", watchAllow), "watched");
  assert.equal(watchStateForPath("README.md", watchAllow), "watched");
  const started = performance.now();
  for (const file of files) assert.equal(watchStateForPath(file, watchAllow), "watched");
  assert.ok(performance.now() - started < 1500, `1 000 watch checks took ${Math.round(performance.now() - started)} ms`);
});

test("owner review scope and its reductions give the old pair-by-pair answers with 1 000 paths", () => {
  const { files, folders } = bigScope();
  const settings = {
    allowedPaths: [...files.slice(0, 700), "docs/", "docs/part-3/", "src/", "notes/", "README.md"],
    watchAllow: [...files.slice(300, 1000), "docs/part-3/", "README.md"],
    watchRules: [{ path: "src/", mode: "recursive-live" }],
  };
  const started = performance.now();
  const scope = ownerReviewScopeFromSettings(settings);
  const watched = [...scope.watchAllow, ...scope.watchRules.map((rule) => rule.path)];
  const expected = scope.allowedPaths.length ? [...new Set(settings.allowedPaths)].filter((allowed) => watched.some((item) => covers(allowed, item) || covers(item, allowed))) : [];
  assert.deepEqual([...scope.allowedPaths].sort(), [...expected].sort());
  assert.ok(scope.allowedPaths.includes("docs/") && !scope.allowedPaths.includes("notes/"));

  const narrowed = { ...settings, allowedPaths: files.slice(0, 650), watchAllow: [...files.slice(350, 1000), ...folders.slice(0, 1)] };
  const reductions = reviewScopeReductions(settings, narrowed);
  const after = ownerReviewScopeFromSettings(narrowed);
  const expectedAllowed = scope.allowedPaths.filter((required) => !after.allowedPaths.some((candidate) => covers(candidate, required)));
  assert.deepEqual(reductions.filter((item) => item.field === "allowedPaths").map((item) => item.value).sort(), expectedAllowed.sort());
  const expectedWatch = scope.watchAllow.filter((required) => !after.watchAllow.some((candidate) => covers(candidate, required)));
  assert.deepEqual(reductions.filter((item) => item.field === "watchAllow").map((item) => item.value).sort(), expectedWatch.sort());
  assert.ok(performance.now() - started < 1500, `scope checks took ${Math.round(performance.now() - started)} ms`);
});

test("a moved project location names the real cause and the action", () => {
  const base = fs.mkdtempSync(path.join(suiteHome, "moved-"));
  const real = path.join(base, "real");
  fs.mkdirSync(real);
  const linked = path.join(base, "linked");
  fs.symlinkSync(real, linked);
  assert.match(describeChangedProjectLocation({ root: linked }), /^project folder is now a link to .*real\. Context Room does not follow it\. Move it back, or hide this project$/);
  assert.equal(describeChangedProjectLocation({ root: path.join(base, "gone") }), "folder missing");

  // A registered Git project whose .git folder went to an archive disk and came back as a link.
  const repo = path.join(base, "repo");
  fs.mkdirSync(repo);
  execFileSync("git", ["init"], { cwd: repo, stdio: "ignore", env: gitEnv });
  initializeContextRoomProject(repo, { title: "repo", allowedPaths: ["docs/"], watchAllow: ["docs/"] });
  const registered = registerContextHubProject(repo);
  const archived = path.join(base, "archive.git");
  fs.renameSync(path.join(repo, ".git"), archived);
  fs.symlinkSync(archived, path.join(repo, ".git"));
  const listed = listContextHubProjects({ readOnly: true }).find((entry) => entry.id === registered.id);
  assert.equal(listed.available, false);
  assert.match(listed.unavailableReason, /^Git folder moved: .*\.git is now a link to .*archive\.git\. Move it back, or hide this project$/);
  // Nothing visible on disk: the generic text the UI already knows.
  assert.equal(describeChangedProjectLocation({ root: real }), "folder identity changed");
});

test("trust-current reads one registry entry: unavailable projects get 404 at once, others list their files", async (t) => {
  const root = fs.mkdtempSync(path.join(suiteHome, "trust-"));
  fs.mkdirSync(path.join(root, "docs"));
  for (const name of ["a.md", "b.md", "c.md"]) fs.writeFileSync(path.join(root, "docs", name), `# ${name}\n`, "utf8");
  execFileSync("git", ["init"], { cwd: root, stdio: "ignore" });
  initializeContextRoomProject(root, { title: "trust", allowedPaths: ["docs/"], watchAllow: ["docs/"] });
  execFileSync("git", ["add", "."], { cwd: root, stdio: "ignore", env: gitEnv });
  execFileSync("git", ["commit", "-m", "Initial"], { cwd: root, stdio: "ignore", env: gitEnv });
  const registered = registerContextHubProject(root);
  const gone = fs.mkdtempSync(path.join(suiteHome, "gone-"));
  initializeContextRoomProject(gone, { title: "gone", allowedPaths: ["docs/"], watchAllow: ["docs/"] });
  const goneEntry = registerContextHubProject(gone);
  fs.rmSync(gone, { recursive: true, force: true });

  const room = createMemoryServer({ root });
  await new Promise((resolve) => room.server.listen(0, "127.0.0.1", resolve));
  t.after(() => room.server.close());
  const origin = `http://127.0.0.1:${room.server.address().port}`;
  const headers = { "x-context-room-project": room.projectId };

  const missing = await fetch(`${origin}/api/context-hub/trust-current?projectId=${encodeURIComponent(goneEntry.id)}`, { headers });
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).code, "trust_current_project_unavailable");
  const started = performance.now();
  const list = await fetch(`${origin}/api/context-hub/trust-current?projectId=${encodeURIComponent(registered.id)}`, { headers });
  assert.equal(list.status, 200, await list.clone().text());
  assert.equal((await list.json()).count, 3);
  assert.ok(performance.now() - started < 3000, `trust-current took ${Math.round(performance.now() - started)} ms`);
});

test("docs navigation runs off the HTTP loop and returns the same tree", async (t) => {
  const root = fs.mkdtempSync(path.join(suiteHome, "nav-"));
  fs.mkdirSync(path.join(root, "docs", "guide"), { recursive: true });
  fs.writeFileSync(path.join(root, "README.md"), "# Read me\n", "utf8");
  fs.writeFileSync(path.join(root, "docs", "guide", "start.md"), "# Start\n", "utf8");
  initializeContextRoomProject(root, { title: "nav", allowedPaths: ["docs/", "README.md"], watchAllow: ["docs/"] });
  const room = createMemoryServer({ root });
  await new Promise((resolve) => room.server.listen(0, "127.0.0.1", resolve));
  t.after(() => room.server.close());
  const response = await fetch(`http://127.0.0.1:${room.server.address().port}/api/docs/navigation`, { headers: { "x-context-room-project": room.projectId } });
  assert.equal(response.status, 200, await response.clone().text());
  assert.deepEqual(await response.json(), JSON.parse(JSON.stringify(buildDocumentationNavigation(root, { readOnly: true }))));
});
