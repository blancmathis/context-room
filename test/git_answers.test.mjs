import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";

import { gitConfigAnswer, isStableGitQuestion, stableGitAnswer } from "../src/git_answers.mjs";

const A = "a".repeat(40), B = "b".repeat(40);
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const read = (cwd, args) => { try { return git(cwd, ...args).trim(); } catch { return ""; } };
function repository() {
  const root = path.join(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "git-answers-"))), "repo");
  fs.mkdirSync(root);
  git(root, "init", "-q");
  return root;
}
/** Asks twice and says how many times Git ran. */
function runs(root, args, answer = "text", form = "text") {
  let count = 0;
  const ask = () => stableGitAnswer(root, args, form, () => { count++; return answer; });
  return { first: ask(), second: ask(), count };
}

test("only a question about full commit ids has an answer that cannot change", () => {
  for (const args of [
    ["show", A + ":docs/a b.md"], ["show", "-s", "--format=%B", A], ["show", "-s", "--format=%cI%x00%an%x00%ae%x00%s", A],
    ["ls-tree", "-r", "-z", A, "--", "docs"], ["ls-tree", "-r", "--name-only", "-z", A],
    ["diff", "--name-status", "-z", "-M", "-C", "--find-copies-harder", A + "..." + B, "--"], ["cat-file", "blob", A],
    ["log", "-1", "--format=%(trailers:key=Context-Room-Title,valueonly)%x00%(trailers:only)", A], ["log", "--first-parent", "--format=%H%x00%cI%x00", A],
    ["rev-list", "--count", A + ".." + B], ["merge-base", "--is-ancestor", A, B], ["merge-tree", "--write-tree", A, B],
  ]) assert.equal(isStableGitQuestion(args), true, args.join(" "));
  for (const args of [
    ["show", "main:docs/a.md"], ["show", "refs/remotes/origin/main:projects.json"], ["show", A.slice(0, 12) + ":a.md"], ["show", "-s", "--format=%B", "HEAD"],
    ["ls-tree", "-r", "-z", "HEAD", "--", A], ["ls-tree", "-r", "-z", "--", A], ["diff", "--name-only", "-z", "HEAD", "--"], ["diff", "--cached", "--name-only", "-z", A, "--"],
    ["diff", "--binary", "--full-index", A, "--", "docs"], ["diff", A + "...HEAD", "--"], ["cat-file", "-e", A + "^{commit}"], ["cat-file", "blob", "HEAD"],
    ["log", "-1", "--format=%d", A], ["log", "-1", "--format=%cr", A], ["log", "--all", "--format=%H", A], ["log", "--format=%H", A, "--", "docs"], ["rev-list", "--count", "HEAD.." + A],
    ["merge-base", "--is-ancestor", A, "HEAD"], ["merge-base", A, B, "HEAD"], ["rev-parse", "--show-toplevel"], ["rev-parse", A], ["config", "--get-all", "remote.origin.url"], ["status", "--porcelain=v1"],
  ]) assert.equal(isStableGitQuestion(args), false, args.join(" "));
});

test("such an answer is asked once for one repository, and never kept where it could change", () => {
  const root = repository(), args = ["show", A + ":a.md"];
  assert.deepEqual(runs(root, args), { first: "text", second: "text", count: 1 });
  assert.equal(runs(root, args, Buffer.from("text"), "bytes").count, 1, "another form is another answer");
  assert.equal(runs(root, ["show", "main:a.md"]).count, 2, "a branch moves");
  assert.equal(runs(root, ["merge-base", "--is-ancestor", A, B], null).count, 2, "Git could not tell");
  assert.equal(runs(root, ["show", B + ":big.md"], "x".repeat(600 * 1024)).count, 2, "a large answer is not kept");

  // Somebody who changes the bytes they received does not change the next answer.
  const bytes = () => stableGitAnswer(root, ["cat-file", "blob", B], "bytes", () => Buffer.from("text"));
  bytes().fill(0);
  bytes().fill(0);
  assert.equal(String(bytes()), "text");

  let failed = 0;
  const fail = () => stableGitAnswer(root, ["show", B + ":later.md"], "text", () => { failed++; throw new Error("missing object"); });
  assert.throws(fail); assert.throws(fail);
  assert.equal(failed, 2, "a failure is not kept: the object can arrive");

  assert.equal(runs(path.join(root, "docs"), args).count, 2, "not the folder of a repository");
  fs.writeFileSync(path.join(root, ".git", "shallow"), A + "\n");
  assert.equal(runs(root, args).count, 2, "a history that is not complete");
  fs.rmSync(path.join(root, ".git"), { recursive: true });
  git(root, "init", "-q");
  assert.equal(runs(root, args).count, 1, "a new repository at the same path starts again");
  fs.rmSync(path.dirname(root), { recursive: true, force: true });
});

test("a config answer holds until one of the config files changes", () => {
  const root = repository();
  let count = 0;
  const asked = (cwd, args) => { if (args[1] === "--get-all") count++; return read(cwd, args); };
  const origin = () => gitConfigAnswer(root, "remote.origin.url", asked);
  assert.equal(origin(), "");
  assert.equal(origin(), "");
  assert.equal(count, 2, "nothing set, or a failure: asked again");

  git(root, "remote", "add", "origin", "https://example.invalid/one.git");
  count = 0;
  assert.equal(origin(), "https://example.invalid/one.git");
  assert.equal(origin(), "https://example.invalid/one.git");
  assert.equal(count, 1);
  git(root, "config", "--add", "remote.origin.url", "https://example.invalid/two.git");
  assert.equal(origin(), "https://example.invalid/one.git\nhttps://example.invalid/two.git", "a second address is seen at once");

  // The fingerprint does not cover an included file: this checkout is asked each time.
  const other = path.join(path.dirname(root), "other.config");
  fs.writeFileSync(other, "");
  git(root, "config", "--local", "include.path", other);
  origin();
  fs.writeFileSync(other, '[remote "origin"]\n\turl = https://example.invalid/three.git\n');
  assert.match(origin(), /three\.git/);
  fs.rmSync(path.dirname(root), { recursive: true, force: true });
});
