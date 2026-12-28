import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { buildReviewQueueForFile, createMemoryServer, initializeContextRoomProject, readDocReviewState, writeDocReviewDecision } from "../src/context_room.mjs";

// The place of one file in the review queue is the same, whether the page asks for this file or for the whole queue.
const words = (seed) => Array.from({ length: 60 }, (_, i) => `${seed}${i}`).join(" ");
function room(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "context-room-one-file-"))), root = path.join(base, "project");
  const before = process.env.CONTEXT_ROOM_HUB_HOME;
  process.env.CONTEXT_ROOM_HUB_HOME = path.join(base, "hub");
  t.after(() => {
    if (before === undefined) delete process.env.CONTEXT_ROOM_HUB_HOME; else process.env.CONTEXT_ROOM_HUB_HOME = before;
    fs.rmSync(base, { recursive: true, force: true });
  });
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
  const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  fs.mkdirSync(root, { recursive: true });
  git("init", "-q");
  return { root, git, put };
}
const accept = (root, rel) => writeDocReviewDecision(root, rel, { status: "verified" });

test("the place of one file is the one of the whole queue, whatever happened to the file", async (t) => {
  const { root, git, put } = room(t);
  put("AGENTS.md", "# Rules\n");
  put(".claude/skills/build/SKILL.md", "---\nname: build\ndescription: Builds.\n---\n\n# Build\n");
  for (const name of ["same", "changed", "accepted", "accepted-then-changed", "gone", "moved-old", "staged", "back"]) put(`docs/${name}.md`, `# ${name}\n\n${words(name)}\n`);
  put("docs/base.md", `---\ncontext_room:\n  id: product.review.base\n---\n\n# Base\n\n${words("base")}\n`);
  put("docs/child.md", `---\ncontext_room:\n  id: product.review.child\n  depends_on: [product.review.base]\n---\n\n# Child\n\n${words("child")}\n`);
  put("docs/page.html", "<!doctype html><title>Page</title><p>One</p>\n");
  put("docs/été d'hiver.md", `# Été\n\n${words("ete")}\n`);
  put("notes/outside.md", "# Outside\n");
  initializeContextRoomProject(root, { allowedPaths: ["AGENTS.md", "docs/", ".claude/skills/"], watchAllow: ["AGENTS.md", "docs/", ".claude/skills/"] });
  git("add", "."); git("-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "-qm", "start");
  for (const name of ["accepted", "accepted-then-changed", "base", "child", "back", "renamed-later"]) { if (name === "renamed-later") put("docs/renamed-later.md", `# later\n\n${words("later")}\n`); accept(root, `docs/${name}.md`); }
  put("docs/changed.md", `# changed\n\n${words("changed")} and more\n`);
  put("docs/accepted-then-changed.md", `# other\n\n${words("accepted")} again\n`);
  put("docs/base.md", `---\ncontext_room:\n  id: product.review.base\n---\n\n# Base\n\n${words("base")} new\n`);
  put("docs/new.md", `# new\n\n${words("fresh")}\n`);
  put("docs/staged.md", `# staged\n\n${words("staged")} staged\n`);
  put("docs/staged-new.md", `# staged new\n\n${words("stagednew")}\n`);
  git("add", "docs/staged.md", "docs/staged-new.md");
  put("docs/page.html", "<!doctype html><title>Page</title><p>Two</p>\n");
  put("docs/empty.md", "");
  put("docs/large.md", `# Large\n\n${"long line of text\n".repeat(80_000)}`);
  fs.rmSync(path.join(root, "docs/gone.md"));
  fs.renameSync(path.join(root, "docs/moved-old.md"), path.join(root, "docs/moved-new.md"));
  fs.renameSync(path.join(root, "docs/renamed-later.md"), path.join(root, "docs/renamed-now.md"));

  const { server, waitForShutdown } = createMemoryServer({ root });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { await new Promise((resolve) => server.close(resolve)); await waitForShutdown(); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const read = async (query = "") => { const answer = await fetch(`${origin}/api/docqa${query}`); assert.equal(answer.status, 200); return (await answer.json()).queue; };
  const whole = await read();
  const everywhere = [...new Set([...whole.map((item) => item.path), "AGENTS.md", ".claude/skills/build/SKILL.md", "notes/outside.md", "docs/missing.md", "../escape.md", "~/nowhere.md",
    ...fs.readdirSync(path.join(root, "docs")).map((name) => "docs/" + name)])];
  assert.equal(whole.length > 8, true);
  for (const rel of everywhere) assert.deepEqual(await read("?path=" + encodeURIComponent(rel)), whole.filter((item) => item.path === rel), rel);
  // Told from the file alone, or left to the whole queue.
  const queued = (rel) => buildReviewQueueForFile(root, rel)?.queue.length ?? "whole";
  assert.deepEqual(["changed", "new", "staged", "staged-new", "accepted", "accepted-then-changed", "same", "base"].map((name) => queued(`docs/${name}.md`)), [1, 1, 1, 1, 0, 1, whole.filter((item) => item.path === "docs/same.md").length, 1]);
  assert.deepEqual(["gone", "moved-new", "renamed-now", "child", "missing"].map((name) => queued(`docs/${name}.md`)), ["whole", "whole", "whole", "whole", "whole"]);
  assert.equal(whole.find((item) => item.path === "docs/moved-new.md")?.inferredRename, true);

  // After a decision, the next answer has it at once.
  accept(root, "docs/changed.md");
  assert.equal(readDocReviewState(root).reviews["docs/changed.md"].status, "verified");
  assert.deepEqual(await read("?path=docs%2Fchanged.md"), []);
});

test("the place of one file reads this file, not the others", async (t) => {
  const { root, put } = room(t);
  for (let i = 0; i < 60; i += 1) put(`docs/page-${i}.md`, `# Page ${i}\n`);
  initializeContextRoomProject(root, { allowedPaths: ["docs/"], watchAllow: ["docs/"] });
  const read = fs.readFileSync, seen = [];
  fs.readFileSync = (file, ...rest) => { if (/page-\d+\.md$/.test(String(file))) seen.push(path.basename(String(file))); return read(file, ...rest); };
  try { assert.equal(buildReviewQueueForFile(root, "docs/page-7.md").queue.length, 1); } finally { fs.readFileSync = read; }
  assert.deepEqual([...new Set(seen)], ["page-7.md"]);
});
