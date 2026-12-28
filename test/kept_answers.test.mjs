import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createHmac } from "node:crypto";
import { deserialize, serialize } from "node:v8";

import { createAnswerKeeper, createKeptAnswers } from "../src/kept_answers.mjs";
import { noteFolderNames, repositorySources, sourceHolds, traceFileReads, traceSources, withoutTrace } from "../src/source_trace.mjs";

traceFileReads();

function folder(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kept-answers-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd, encoding: "utf8" });
const holds = (trace) => trace.sources.every((source) => sourceHolds(source));
const settle = () => new Promise((resolve) => setTimeout(resolve, 15));

test("a read is traced to every file, missing file, folder and link it looked at", async (t) => {
  const root = folder(t);
  const at = (name) => path.join(root, name);
  fs.mkdirSync(at("docs"));
  fs.writeFileSync(at("docs/a.md"), "one");
  fs.symlinkSync(at("docs/a.md"), at("link.md"));
  await settle();
  const cases = {
    "a file that changes": [() => fs.readFileSync(at("docs/a.md"), "utf8"), () => fs.writeFileSync(at("docs/a.md"), "two")],
    "same size, same time": [() => fs.statSync(at("docs/a.md")), () => { const { atime, mtime } = fs.statSync(at("docs/a.md")); fs.writeFileSync(at("docs/a.md"), "six"); fs.utimesSync(at("docs/a.md"), atime, mtime); }],
    "a file that appears": [() => fs.existsSync(at("new.md")), () => fs.writeFileSync(at("new.md"), "")],
    "a name added to a folder": [() => fs.readdirSync(at("docs")), () => fs.writeFileSync(at("docs/b.md"), "")],
    "a link that moves": [() => fs.realpathSync(at("link.md")), () => { fs.unlinkSync(at("link.md")); fs.symlinkSync(at("docs/b.md"), at("link.md")); }],
    "a file opened by its handle": [() => fs.closeSync(fs.openSync(at("docs/b.md"), "r")), () => fs.writeFileSync(at("docs/b.md"), "x")],
    "a file read by a promise": [() => fs.promises.readFile(at("docs/b.md")), () => fs.writeFileSync(at("docs/b.md"), "y")],
  };
  for (const [name, [read, change]] of Object.entries(cases)) {
    const { trace } = await traceSources(read);
    assert.equal(trace.opaque, false, name);
    assert.ok(holds(trace), name + ": unchanged");
    change();
    assert.ok(!holds(trace), name + ": changed");
    await settle();
  }
  // A read that says itself what it depends on: the names of a folder, not the files it opened there.
  const names = await traceSources(() => { noteFolderNames(at("docs")); return withoutTrace(() => fs.readFileSync(at("docs/a.md"), "utf8")); });
  assert.deepEqual(names.trace.sources.map(([, file]) => file), [at("docs")]);
  fs.writeFileSync(at("docs/a.md"), "ten");
  fs.renameSync(at("docs/a.md"), at("docs/tmp"));
  fs.renameSync(at("docs/tmp"), at("docs/a.md"));
  assert.ok(holds(names.trace));
  fs.writeFileSync(at("docs/c.md"), "");
  assert.ok(!holds(names.trace));
  // The same bytes with other rights: a change, for a file read just after it was written too.
  for (const wait of [settle, () => {}]) {
    fs.chmodSync(at("docs/c.md"), 0o644);
    await wait();
    const { trace } = await traceSources(() => fs.readFileSync(at("docs/c.md"), "utf8"));
    fs.writeFileSync(at("docs/c.md"), "");
    assert.ok(holds(trace));
    fs.chmodSync(at("docs/c.md"), 0o755);
    assert.ok(!holds(trace), "made executable");
  }
  await settle();
  // Written again with the same bytes, or a folder where a file came and went: nothing changed.
  const { trace } = await traceSources(() => { fs.readFileSync(at("docs/a.md"), "utf8"); fs.readdirSync(at("docs")); });
  fs.writeFileSync(at("docs/a.md"), fs.readFileSync(at("docs/a.md")));
  fs.writeFileSync(at("docs/tmp"), "");
  fs.unlinkSync(at("docs/tmp"));
  assert.ok(holds(trace));
});

test("a Git read is traced to what the branches, the index and the settings say; another program is never kept", async (t) => {
  const root = folder(t);
  git(root, "init", "-q", "-b", "main");
  git(root, "commit", "-q", "--allow-empty", "-m", "first");
  for (const change of [
    () => git(root, "commit", "-q", "--allow-empty", "-m", "next"),
    () => git(root, "branch", "side"),
    () => { fs.writeFileSync(path.join(root, "f"), "1"); git(root, "add", "f"); },
    () => git(root, "config", "core.fileMode", "false"),
    () => git(root, "switch", "-q", "side"),
  ]) {
    await settle();
    const { trace } = await traceSources(() => execFileSync("git", ["rev-parse", "HEAD"], { cwd: root }));
    assert.deepEqual([trace.opaque, trace.worktrees.length], [false, 0]);
    assert.ok(holds(trace), String(change));
    change();
    assert.ok(!holds(trace), String(change));
  }
  const status = await traceSources(() => execFileSync("git", ["-C", root, "--no-optional-locks", "status", "--porcelain"]));
  assert.deepEqual(status.trace.worktrees, [root]);
  // Two full commits name their content: comparing them does not look at the work files. One commit and the folder does.
  const [first, last] = git(root, "log", "--all", "--format=%H").trim().split("\n");
  const compared = async (...args) => (await traceSources(() => execFileSync("git", ["diff", "--name-only", ...args], { cwd: root }))).trace.worktrees;
  assert.deepEqual([await compared(`${last}..${first}`, "--"), await compared(last, "--")], [[], [root]]);
  assert.ok(repositorySources(root).some(([, file]) => file === path.join(root, ".git", "HEAD")));
  assert.equal((await traceSources(() => execFileSync("true", []))).trace.opaque, true);
});

test("a kept answer is given without a new read while its sources hold, and read again after a change", async (t) => {
  const root = folder(t);
  const file = path.join(root, "a.md");
  fs.writeFileSync(file, "one");
  await settle();
  let reads = 0;
  const answers = createKeptAnswers({ events: () => null, gitState: async () => null });
  const read = async () => { reads += 1; const { value, trace } = await traceSources(() => fs.readFileSync(file, "utf8")); return { value, trace: { ...trace, bytes: 3 } }; };
  assert.deepEqual([await answers.get("k", read), await answers.get("k", read), reads], ["one", "one", 1]);
  assert.deepEqual([await Promise.all([answers.get("n", read), answers.get("n", read)]), reads], [["one", "one"], 2], "asked twice at once: one read");
  fs.writeFileSync(file, "two");
  assert.deepEqual([await answers.get("k", read), reads], ["two", 3]);
  assert.equal(await answers.get("k", read, { fresh: true }), "two");
  assert.equal(reads, 4, "fresh reads again");
  await settle();
  fs.writeFileSync(file, "six");
  await answers.refresh("k");
  assert.equal(reads, 5, "the background read it");
  assert.deepEqual([await answers.get("k", read), reads], ["six", 5]);

  // A change while a first request reads: the one that joined it gets the new state.
  await settle();
  fs.writeFileSync(file, "seven");
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const slow = async () => { const answer = await read(); await gate; return answer; };
  const first = answers.get("s", slow);
  await settle();
  const joined = answers.get("s", slow);
  fs.writeFileSync(file, "eight");
  release();
  assert.deepEqual([await first, await joined], ["seven", "eight"]);
});

test("an answer is not kept when its sources are not all known, when it fails, or when nobody waits any more", async () => {
  const answers = createKeptAnswers({ events: () => null, gitState: async () => null, maxBytes: 1_000 });
  const none = { sources: [], worktrees: [], opaque: false, bytes: 10 };
  const count = async (key, made, options) => { let reads = 0; const read = async (run) => { reads += 1; return made(run); }; for (let i = 0; i < 2; i += 1) await answers.get(key, read, options).catch(() => {}); return reads; };
  assert.equal(await count("kept", () => ({ value: 1, trace: none })), 1);
  assert.equal(await count("opaque", () => ({ value: 1, trace: { ...none, opaque: true } })), 2);
  assert.equal(await count("untraced", () => ({ value: 1 })), 2);
  assert.equal(await count("folder unknown", () => ({ value: 1, trace: { ...none, worktrees: ["/x"] } })), 2);
  assert.equal(await count("error", () => { throw new Error("no"); }), 2);
  let cancelled = 0;
  const left = answers.get("left", async ({ onCancel }) => { await new Promise((resolve) => onCancel(() => { cancelled += 1; resolve(); })); return { value: [], trace: none }; }, { onLeave: (leave) => setTimeout(leave, 5) });
  await left;
  assert.deepEqual([cancelled, answers.peek("left")], [1, null]);
  // The oldest answers go first.
  await answers.get("big", async () => ({ value: 2, trace: { ...none, bytes: 995 } }));
  assert.deepEqual([answers.peek("kept"), answers.peek("big")], [null, 2]);
});

test("the git status of a kept answer runs again only after the watcher saw something", async () => {
  let events = 1, digest = "a", runs = 0, reads = 0;
  const answers = createKeptAnswers({ events: () => events, gitState: async () => { runs += 1; return { events, digest }; } });
  const read = async () => { reads += 1; return { value: digest, trace: { sources: [], worktrees: ["/p"], opaque: false, bytes: 1 }, worktrees: [["/p", { events, digest }]] }; };
  const ask = async () => [await answers.get("k", read), runs, reads];
  assert.deepEqual([await ask(), await ask()], [["a", 0, 1], ["a", 0, 1]]);
  events = 2;
  assert.deepEqual([await ask(), await ask()], [["a", 1, 1], ["a", 1, 1]], "an event without a change: one status, no read");
  events = 3; digest = "b";
  assert.deepEqual(await ask(), ["b", 2, 2]);
});

test("an answer made from another one falls with it", async () => {
  const answers = createKeptAnswers({ events: () => null, gitState: async () => null });
  const trace = { sources: [], worktrees: [], opaque: false, bytes: 1 };
  let reads = 0;
  const checks = async () => { const reports = await answers.entry("reports", async () => ({ value: "r", trace })); reads += 1; return { value: "c", trace, parents: [reports.entry] }; };
  await answers.get("checks", checks);
  await answers.get("checks", checks);
  assert.equal(reads, 1);
  await answers.get("reports", async () => ({ value: "r2", trace }), { fresh: true });
  await answers.get("checks", checks);
  assert.equal(reads, 2);
});

test("the keeper warms one project at a time, waits for a change to settle, and rests after each read", async (t) => {
  const log = [];
  let running = 0;
  const work = (name, took) => async (root) => { running += 1; assert.equal(running, 1); await settle(); running -= 1; log.push(name + " " + root); return took; };
  const keeper = createAnswerKeeper({ warm: work("warm", 0), refresh: work("refresh", 5), quietMs: 40, rests: 20 });
  t.after(() => keeper.close());
  // It changes before the Hub comes to it: made ready all the same.
  keeper.changed("/a");
  keeper.warm(["/a", "/b", "/a"]);
  keeper.warm(["/b"]);
  keeper.changed("/a");
  keeper.changed("/a");
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  await wait(150);
  assert.deepEqual(log, ["warm /a", "warm /b", "refresh /a"]);
  keeper.close();
  keeper.changed("/b");
  await wait(120);
  assert.equal(log.length, 3);
});

test("answers asked together are checked together, and a read nobody can check is not given to a later request", async (t) => {
  const file = path.join(folder(t), "a.md");
  fs.writeFileSync(file, "one");
  await settle();
  const answers = createKeptAnswers({ events: () => null, gitState: async () => null });
  let reads = 0;
  const read = async () => { reads += 1; const { value, trace } = await traceSources(() => fs.readFileSync(file, "utf8")); return { value, trace: { ...trace, bytes: 3 } }; };
  const page = () => Promise.all([..."abcdefgh"].map((key) => answers.get(key, read)));
  await page();
  const before = answers.stats().checked;
  await page();
  assert.deepEqual([reads, answers.stats().checked - before], [8, 1], "eight answers, one check");

  let state = "old", release;
  const gate = new Promise((resolve) => { release = resolve; });
  const untraced = async () => { const value = state; await gate; return { value }; };
  const first = answers.get("untraced", untraced);
  await settle();
  state = "new";
  const later = answers.get("untraced", untraced);
  release();
  assert.deepEqual([await first, await later], ["old", "new"]);
});

test("the copy on the disk gives an answer after a restart without a read, only to the same code, and never an old state", async (t) => {
  const root = folder(t);
  const disk = path.join(root, "disk");
  const files = ["a", "b"].map((name) => path.join(root, name + ".md"));
  for (const file of files) fs.writeFileSync(file, "one");
  await settle();
  const log = [];
  const signer = (key) => (bytes) => key && createHmac("sha256", key).update(bytes).digest("hex");
  fs.mkdirSync(disk, { mode: 0o755 });
  const start = (stamp, key = "ours") => {
    const answers = createKeptAnswers({ events: () => null, gitState: async () => ({ events: 1, digest: "same" }) });
    answers.useDisk(disk, stamp, signer(key));
    const traced = (name, file, parents = () => []) => async () => {
      log.push(name);
      const made = await parents();
      const { value, trace } = await traceSources(() => fs.readFileSync(file, "utf8"));
      return { value, trace: { ...trace, bytes: 3 }, worktrees: [["/p", { events: 1, digest: "same" }]], parents: made };
    };
    const reports = () => answers.entry("/p\0reports", traced("reports", files[0]));
    const ask = async () => { log.length = 0; const value = [await answers.get("/p\0checks", traced("checks", files[1], async () => [(await reports()).entry])), (await reports()).value]; return [...value, ...log]; };
    return { answers, ask };
  };
  const first = start("v1");
  assert.deepEqual(await first.ask(), ["one", "one", "checks", "reports"]);
  first.answers.saveAll();
  assert.equal(fs.statSync(disk).mode & 0o777, 0o700);
  assert.ok(fs.readdirSync(disk).every((name) => (fs.statSync(path.join(disk, name)).mode & 0o777) === 0o600));

  assert.deepEqual(await start("v1").ask(), ["one", "one"], "no read after a restart");
  assert.deepEqual(await start("v2").ask(), ["one", "one", "checks", "reports"], "another version reads again");
  // Only this Hub signs a copy: any other one is not read, and is removed.
  const [copy] = fs.readdirSync(disk).map((name) => path.join(disk, name));
  const written = fs.readFileSync(copy), line = written.indexOf("\n") + 1, stamped = written.indexOf("\n", line) + 1;
  const signed = (body, key = "ours") => { const data = Buffer.concat([written.subarray(line, stamped), body]); return Buffer.concat([Buffer.from(signer(key)(data) + "\n"), data]); };
  const forged = Buffer.from(written);
  forged[forged.indexOf("one", stamped)] ^= 1;
  for (const [name, bytes, key] of [["one byte changed", forged], ["no signature", written.subarray(line)], ["another key", signed(written.subarray(stamped), "theirs")], ["no key here", written, ""], ["empty", Buffer.alloc(0)]]) {
    fs.writeFileSync(copy, bytes);
    assert.deepEqual(await start("v1", key).ask(), ["one", "one", "checks", "reports"], name);
    assert.ok(!fs.existsSync(copy), name + ": removed");
  }
  // A signed copy that makes no sense: read again, and nothing stops.
  const saved = deserialize(written.subarray(stamped));
  for (const wrong of [{ ...saved, sources: [] }, { ...saved, answers: saved.answers.map((answer) => ({ ...answer, worktrees: [["/p", null]] })) }, { root: "/p" }]) {
    fs.writeFileSync(copy, signed(serialize(wrong)));
    assert.deepEqual(await start("v1").ask(), ["one", "one", "checks", "reports"]);
  }
  fs.writeFileSync(copy, written);
  // Changed while the Hub was closed: the answer, and the one made from it.
  fs.writeFileSync(files[0], "two");
  assert.deepEqual(await start("v1").ask(), ["one", "two", "checks", "reports"]);

  const last = start("v1").answers;
  last.prune(["/p"]);
  assert.equal(fs.readdirSync(disk).length, 1);
  last.prune([]);
  assert.equal(fs.readdirSync(disk).length, 0, "a project that left the Hub leaves no copy");
});

test("a project that nobody visited for an hour waits longer before it is read again", async (t) => {
  const log = [];
  const keeper = createAnswerKeeper({ warm: async () => {}, refresh: async (root) => { log.push(root); return 0; }, visitedAt: (root) => (root === "/open" ? Date.now() : 0), quietMs: 20, awayMs: 250 });
  t.after(() => keeper.close());
  keeper.changed("/away");
  keeper.changed("/open");
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  await wait(120);
  keeper.changed("/away");
  assert.deepEqual(log, ["/open"]);
  await wait(250);
  assert.deepEqual(log, ["/open", "/away"], "each change does not push it back");
});

test("the rest after a read is longer when nobody looks at the project", async (t) => {
  const log = [];
  const keeper = createAnswerKeeper({ warm: async () => {}, refresh: async (root) => { log.push(root); return 10; }, visitedAt: (root) => Date.now() - (root === "/open" ? 0 : 10 * 60_000), quietMs: 10, rests: 1, quietRests: 100 });
  t.after(() => keeper.close());
  for (let turn = 0; turn < 2; turn += 1) {
    for (const root of ["/closed", "/closed too", "/open"]) keeper.changed(root);
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  assert.deepEqual(log, ["/closed", "/open", "/open"], "the closed ones share one rest, and hold back no open one");
});
