import assert from "node:assert/strict";
import { test } from "node:test";
import { isWatched, scopeState, scopeWith, scopeWithMode, scopeWithout, toggleScope } from "../src/ui/review-scope.mjs";
import { watchStateForPath } from "../src/context_room.mjs";

const TREE = {
  "": ["docs/", "AGENTS.md"], docs: ["docs/guide/", "docs/product/", "docs/index.md", "docs/notes.md"],
  "docs/guide": ["docs/guide/deep/", "docs/guide/a.md", "docs/guide/b.md"], "docs/guide/deep": ["docs/guide/deep/c.md", "docs/guide/deep/d.md"], "docs/product": ["docs/product/p.md"],
};
const load = async (dir) => (TREE[dir] || []).map((item) => ({ path: item.replace(/\/$/, ""), name: item, dir: item.endsWith("/") }));
const FILES = Object.values(TREE).flat().filter((item) => !item.endsWith("/"));
const seen = (scope) => FILES.filter((file) => isWatched(scope, file)).sort();
const same = (scope) => { for (const file of FILES) assert.equal(isWatched(scope, file), Boolean(watchStateForPath(file, scope)), file); };

test("one unchecked item takes nothing else out of review, whatever covered it", async () => {
  const scopes = {
    folder: { watchAllow: ["docs/"], watchRules: [] },
    "folder without a slash": { watchAllow: ["docs"], watchRules: [] },
    "live rule": { watchAllow: [], watchRules: [{ path: "docs/", mode: "recursive-live" }] },
    "files of today": { watchAllow: [], watchRules: [{ path: "docs/", mode: "recursive-current", files: FILES.filter((file) => file.startsWith("docs/")) }] },
    "a direct rule inside a folder": { watchAllow: ["docs/"], watchRules: [{ path: "docs/guide/", mode: "direct-live" }] },
    "a rule on the same folder": { watchAllow: ["docs/", "docs/guide/"], watchRules: [{ path: "docs/guide/", mode: "recursive-live" }] },
  };
  for (const [name, scope] of Object.entries(scopes)) for (const [path, dir] of [["docs/guide/a.md", false], ["docs/index.md", false], ["docs/guide", true], ["docs/guide/deep", true], ["docs", true]]) {
    const before = seen(scope), next = await scopeWithout(scope, path, dir, load);
    assert.deepEqual(seen(next), before.filter((file) => file !== path && !file.startsWith(path + "/")), name + " − " + path);
    same(next);
  }
});

test("a split names the folders that stop picking up new files", async () => {
  assert.deepEqual((await scopeWithout({ watchAllow: ["docs/"] }, "docs/guide/a.md", false, load)).split, ["docs/guide", "docs"]);
  assert.deepEqual((await scopeWithout({ watchAllow: ["docs/guide/a.md"] }, "docs/guide/a.md", false, load)).split, []);
  const last = await scopeWithout({ watchRules: [{ path: "docs/product/", mode: "direct-current", files: ["docs/product/p.md"] }] }, "docs/product/p.md", false, load);
  assert.deepEqual(last.watchRules, []);
});

test("a checked item covers everything in it, and its state says so", () => {
  const scope = scopeWith({ watchAllow: ["docs/guide/a.md"], watchRules: [{ path: "docs/guide/", mode: "direct-current", files: [] }] }, "docs/guide", true);
  assert.deepEqual(scope, { watchAllow: ["docs/guide/"], watchRules: [] });
  assert.deepEqual(scopeState(scope, "docs/guide", true), { state: "on", mode: "recursive-live" });
  assert.deepEqual(scopeState(scope, "docs", true), { state: "some", mode: "" });
  assert.deepEqual(scopeState(scope, "docs/product", true), { state: "", mode: "" });
  assert.equal(scopeState(scope, "docs/guide/deep/c.md", false).state, "on");
});

test("the four folder modes: what each one watches today", () => {
  const start = { watchAllow: ["docs/guide/"], watchRules: [] };
  const all = ["docs/guide/a.md", "docs/guide/b.md", "docs/guide/deep/c.md", "docs/guide/deep/d.md"];
  for (const [mode, files] of [["recursive-live", all], ["recursive-current", all], ["direct-live", all.slice(0, 2)], ["direct-current", all.slice(0, 2)]]) {
    const next = scopeWithMode(start, "docs/guide", mode, FILES);
    assert.deepEqual(seen(next), files, mode);
    assert.deepEqual(scopeState(next, "docs/guide", true, FILES), { state: "on", mode });
    assert.equal(isWatched(next, "docs/guide/new.md"), mode.endsWith("live"));
    same(next);
  }
});

test("the checklist of the classic page keeps its own list of lines", async () => {
  assert.deepEqual(await toggleScope({ path: "docs/guide", dir: true }, ["docs/"], load), ["docs/product/", "docs/index.md", "docs/notes.md"]);
  assert.deepEqual(await toggleScope({ path: "docs/guide", dir: true }, ["docs/guide/a.md"], load), ["docs/guide/"]);
  assert.deepEqual(await toggleScope({ path: "docs/guide", dir: true }, ["docs/guide/"], load), []);
});
