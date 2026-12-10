import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";

import { gitConfigSignature } from "../src/git_config_signature.mjs";

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
}

test("the Git config fingerprint changes with every change Git would answer differently to (T-c1 L8)", () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "git-config-signature-")));
  const root = path.join(base, "repo");
  const sub = path.join(root, "app");
  fs.mkdirSync(sub, { recursive: true });
  const plain = gitConfigSignature(sub);
  assert.ok(plain, "a folder outside Git still has a fingerprint");

  git(root, "init", "-q");
  const initialized = gitConfigSignature(sub);
  assert.notEqual(initialized, plain, "a new .git changes it");
  assert.equal(gitConfigSignature(sub), initialized, "nothing changed: same fingerprint");

  git(root, "remote", "add", "origin", "https://example.invalid/one.git");
  const withRemote = gitConfigSignature(sub);
  assert.notEqual(withRemote, initialized, "a new remote changes it");
  git(root, "remote", "set-url", "origin", "https://example.invalid/two.git");
  assert.notEqual(gitConfigSignature(sub), withRemote, "a changed remote URL changes it");

  const beforeHooks = gitConfigSignature(sub);
  git(root, "config", "core.hooksPath", ".githooks");
  assert.notEqual(gitConfigSignature(sub), beforeHooks, "core.hooksPath changes it");

  // A linked worktree: its .git file and the main repository's config both count.
  fs.writeFileSync(path.join(root, "README.md"), "x\n");
  git(root, "add", "README.md");
  git(root, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "x");
  const linked = path.join(base, "linked");
  git(root, "worktree", "add", "-q", linked);
  const linkedBefore = gitConfigSignature(linked);
  assert.ok(linkedBefore);
  git(root, "remote", "set-url", "origin", "https://example.invalid/three.git");
  assert.notEqual(gitConfigSignature(linked), linkedBefore, "the main repository's config counts for a linked worktree");

  // Config given on the command line through the environment cannot be fingerprinted: no reuse.
  const previous = process.env.GIT_CONFIG_COUNT;
  process.env.GIT_CONFIG_COUNT = "1";
  try {
    assert.equal(gitConfigSignature(sub), "");
  } finally {
    if (previous === undefined) delete process.env.GIT_CONFIG_COUNT;
    else process.env.GIT_CONFIG_COUNT = previous;
  }
});
