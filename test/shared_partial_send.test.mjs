import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { acceptSharedReview, connectSharedContext, createSharedProposal, ensureSharedProposal, initializeSharedRepository, listSharedRepositoryProposals, materializeSharedRepositoryReview, openSharedProposalWorkspace, openSharedRepositoryProposalWorkspace, proposeSharedProject, publishSharedProposal, publishSharedRepositoryProposal, sharedPartialSliceName } from "../src/shared_context.mjs";
import { appendAgentAnnotation, createMemoryServer, initializeContextRoomProject, readSharedReviewFiles, sharedPartialSelection, writeSharedProposalFileBatchDecision, writeSharedProposalFileUnreview } from "../src/context_room.mjs";
import { contextRoomEventJournalPath, readContextRoomEvents } from "../src/event_journal.mjs";

const HERE = path.dirname(path.dirname(fileURLToPath(import.meta.url))), DOCS = "projects/demo/docs/", BRANCH = "proposal/demo/pricing";
const git = (cwd, ...args) => String(execFileSync("git", args, { cwd, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 })).trim();
const put = (root, rel, content) => { const target = path.join(root, rel); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, content); };
const known = (root) => { git(root, "config", "user.email", "review@example.test"); git(root, "config", "user.name", "Review Test"); };
const PICTURE = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const three = (root) => { put(root, DOCS + "one.md", "# One\n\nProposed.\n"); put(root, DOCS + "two.md", "# Two\n\nProposed.\n"); put(root, DOCS + "three.md", "# Three\n\nProposed.\n"); };

/** The files of one person: the environment names their homes. */
function useHome(base, name) {
  const home = path.join(base, name);
  Object.assign(process.env, { HOME: home, CONTEXT_ROOM_SHARED_HOME: path.join(home, ".context-room", "shared"), CONTEXT_ROOM_HUB_HOME: path.join(home, ".context-room", "hub") });
  fs.mkdirSync(process.env.CONTEXT_ROOM_SHARED_HOME, { recursive: true });
  return home;
}
/** A team repository on the disk only, with one proposal of the person "a". */
function fixture(t, { change = three, before = () => {}, session = "" } = {}) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "shared-partial-"))), keep = ["HOME", "CONTEXT_ROOM_SHARED_HOME", "CONTEXT_ROOM_HUB_HOME"].map((name) => [name, process.env[name]]);
  t.after(() => { for (const [name, value] of keep) if (value === undefined) delete process.env[name]; else process.env[name] = value; execFileSync("chmod", ["-R", "u+w", base]); fs.rmSync(base, { recursive: true, force: true }); });
  useHome(base, "a");
  const remote = path.join(base, "remote.git"), seed = path.join(base, "seed"), project = path.join(base, "project");
  fs.mkdirSync(project);
  git(base, "init", "--bare", "--initial-branch=main", remote); git(base, "clone", remote, seed); known(seed);
  initializeSharedRepository(seed, { name: "Fixture" });
  put(seed, "projects.json", JSON.stringify({ version: 1, projects: [{ id: "demo", title: "Demo" }] }, null, 2) + "\n");
  for (const name of ["one", "two", "three"]) put(seed, DOCS + name + ".md", "# " + name[0].toUpperCase() + name.slice(1) + "\n\nAccepted.\n");
  put(seed, DOCS + "guide.md", "# Guide\n\nOne.\n\nTwo.\n\nThree.\n\nFour.\n"); put(seed, DOCS + "old.md", "# Old\n\nNot true any more.\n"); put(seed, DOCS + "other.md", "# Other\n");
  before(seed);
  git(seed, "add", "."); git(seed, "commit", "-m", "Start"); git(seed, "push", "origin", "main");
  initializeContextRoomProject(project, { title: "Demo", allowedPaths: ["README.md"], watchAllow: [] });
  connectSharedContext(project, { repository: remote, projectId: "demo" });
  const agent = createSharedProposal(project, { title: "Clarify the pricing", description: "Why it changes.", branch: BRANCH, sessionId: session });
  known(agent.root); change(agent.root);
  return { base, remote, seed, project, agent: agent.root, branch: BRANCH, head: publishSharedProposal(project, { proposal: BRANCH }).head, main: git(remote, "rev-parse", "main") };
}
/** The review room of this head, for one person. */
function open(fx, home = "a", options = {}) {
  useHome(fx.base, home);
  const opened = materializeSharedRepositoryReview(fx.remote, { proposal: fx.branch, expectedHead: fx.head, ...options });
  if (!fs.existsSync(path.join(opened.reviewRoot, ".context-room", "config.json")) || opened.reviewRoot !== fx.root) initializeContextRoomProject(opened.reviewRoot, { allowedPaths: ["projects/demo/"], watchAllow: ["projects/demo/"] });
  return { ...fx, home, root: opened.reviewRoot };
}
const files = (names) => names.map((name) => DOCS + name);
const decide = (room, decision, names, extra = {}) => { useHome(room.base, room.home); return writeSharedProposalFileBatchDecision(room.root, { expectedProposalHead: room.head, decision, files: files(names), ...extra }); };
const read = (room) => { useHome(room.base, room.home); return readSharedReviewFiles(room.root); };
const choice = (room) => { const all = read(room), named = (decision) => all.files.filter((file) => file.decision === decision).map((file) => file.path); return { accepted: named("accepted"), rejected: named("rejected"), pending: named("") }; };
const select = (room, names) => { const { review } = read(room); return sharedPartialSelection(room.root, review, files(names)); };
const send = (room, partial = choice(room)) => { useHome(room.base, room.home); return acceptSharedReview(room.root, { message: "Send a part", partial }); };
/** One accepted, one refused, one that waits. */
const usual = (fx, home = "a") => { const room = open(fx, home); decide(room, "accept", ["one.md"]); decide(room, "reject", ["two.md"]); return room; };
const ref = (fx, name) => { try { return git(fx.remote, "rev-parse", "--verify", "--quiet", name); } catch { return ""; } };
const stateRef = (branch) => "refs/heads/context-room-state/" + createHash("sha256").update(branch).digest("hex");
const show = (fx, revision, name) => git(fx.remote, "show", revision + ":" + DOCS + name);
const names = (fx, from, to) => git(fx.remote, "diff", "--name-only", "--no-renames", from, to).split("\n").filter(Boolean).map((file) => file.replace(DOCS, ""));
const refs = (fx) => git(fx.remote, "for-each-ref", "--format=%(refname) %(objectname)");
const code = (expected) => (error) => { assert.equal(error.code, expected, error.message); assert.equal(error.statusCode, 409); return true; };
const teammate = (fx, rel, content) => { git(fx.seed, "pull", "-q", "origin", "main"); put(fx.seed, rel, content); git(fx.seed, "add", "."); git(fx.seed, "commit", "-m", "Teammate"); git(fx.seed, "push", "origin", "main"); return git(fx.seed, "rev-parse", "HEAD"); };
/** Main took exactly these files, the proposal keeps exactly those. */
function assertSent(fx, result, sent, left) {
  assert.equal(ref(fx, "main"), result.commit); assert.equal(ref(fx, fx.branch), result.partial.head); assert.equal(ref(fx, stateRef(fx.branch)), result.partial.head);
  assert.equal(git(fx.remote, "rev-parse", result.partial.head + "^"), result.commit);
  assert.deepEqual(names(fx, result.previousMain, result.commit).sort(), [...sent].sort()); assert.deepEqual(names(fx, result.commit, result.partial.head).sort(), [...left].sort());
  assert.equal(ref(fx, sharedPartialSliceName(fx.branch, result.proposalHead)), "", "a slice is never a branch");
}

/** The same work in another process, with another home and, when asked, with another version of the code. */
function child(fx, home, action, spec, source = HERE) {
  const script = `
    import fs from "node:fs"; import path from "node:path";
    const [shared, room, action, raw] = process.argv.slice(1), spec = JSON.parse(raw), api = await import(shared);
    const docs = "projects/demo/docs/";
    const work = {
      accept: () => api.acceptSharedReview(spec.root, { message: "Send", ...(spec.partial ? { partial: spec.partial } : {}) }),
      publish: () => { const opened = api.openSharedRepositoryProposalWorkspace(spec.remote, { proposal: spec.branch, expectedHead: spec.head }); fs.writeFileSync(path.join(opened.root, docs + spec.file), spec.content); return api.publishSharedRepositoryProposal(spec.remote, { proposal: spec.branch, expectedHead: spec.head, title: "Clarify the pricing", description: "Said again." }); },
      list: () => api.listSharedRepositoryProposals(spec.remote, { allowOffline: false }),
      begin: async () => {
        const pages = await import(room), opened = api.materializeSharedRepositoryReview(spec.remote, { proposal: spec.branch, expectedHead: spec.head });
        pages.initializeContextRoomProject(opened.reviewRoot, { allowedPaths: ["projects/demo/"], watchAllow: ["projects/demo/"] });
        pages.writeSharedProposalFileBatchDecision(opened.reviewRoot, { expectedProposalHead: spec.head, decision: "accept", files: [spec.file] });
        return { decided: pages.readSharedReviewFiles(opened.reviewRoot).files.filter((file) => file.decision === "accepted").map((file) => file.path) };
      },
      whole: async () => {
        const pages = await import(room), listed = api.listSharedRepositoryProposals(spec.remote, { allowOffline: false });
        const opened = api.materializeSharedRepositoryReview(spec.remote, { proposal: spec.branch, expectedHead: spec.head });
        pages.initializeContextRoomProject(opened.reviewRoot, { allowedPaths: ["projects/demo/"], watchAllow: ["projects/demo/"] });
        const found = pages.readSharedReviewFiles(opened.reviewRoot).files.map((file) => file.path);
        pages.writeSharedProposalFileBatchDecision(opened.reviewRoot, { expectedProposalHead: spec.head, decision: "accept", files: found });
        return { listed, found, accepted: api.acceptSharedReview(opened.reviewRoot, { message: "Send the rest" }), after: api.listSharedRepositoryProposals(spec.remote, { allowOffline: false }) };
      },
    };
    let answer;
    try { answer = { ok: true, result: await work[action]() }; } catch (error) { answer = { ok: false, error: { code: error.code || "", statusCode: error.statusCode || 0, message: error.message } }; }
    process.stdout.write("\\n@@" + JSON.stringify(answer));
  `;
  const root = path.join(fx.base, home), url = (name) => pathToFileURL(path.join(source, "src", name)).href;
  const running = spawn(process.execPath, ["--input-type=module", "-e", script, url("shared_context.mjs"), url("context_room.mjs"), action, JSON.stringify(spec)], {
    env: { ...process.env, HOME: root, CONTEXT_ROOM_SHARED_HOME: path.join(root, ".context-room", "shared"), CONTEXT_ROOM_HUB_HOME: path.join(root, ".context-room", "hub"), GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.test", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.test" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "", errors = "";
  running.stdout.on("data", (chunk) => { out += chunk; }); running.stderr.on("data", (chunk) => { errors += chunk; });
  return new Promise((resolve, reject) => { running.once("error", reject); running.once("close", () => { try { resolve(JSON.parse(out.slice(out.lastIndexOf("\n@@") + 3))); } catch { reject(new Error("Child " + action + ": " + errors + out)); } }); });
}
const hook = (fx, name, body) => { const file = path.join(fx.remote, "hooks", name); fs.writeFileSync(file, "#!/bin/sh\n" + body, { mode: 0o755 }); return () => fs.rmSync(file, { force: true }); };
/** The shared repository holds one push, the first that takes main ("send") or the first that does not ("publication"), until it is released. */
function hold(t, fx, which) {
  const started = path.join(fx.base, which + ".started"), release = path.join(fx.base, which + ".release"), q = (file) => "'" + file + "'";
  t.after(() => { try { fs.writeFileSync(release, ""); } catch { /* the folder is gone, and the push with it */ } });
  hook(fx, "pre-receive", "main=0\nwhile read old new ref; do [ \"$ref\" = refs/heads/main ] && main=1; done\n[ $main = " + (which === "send" ? 1 : 0) + " ] || exit 0\nmkdir " + q(started) + " 2>/dev/null || exit 0\nwhile [ ! -f " + q(release) + " ]; do sleep 0.02; done\n");
  return { release: () => fs.writeFileSync(release, ""), started: async () => { const limit = Date.now() + 20_000; while (!fs.existsSync(started) && Date.now() < limit) await new Promise((resolve) => setTimeout(resolve, 20)); assert.ok(fs.existsSync(started), "the push never came"); } };
}

test("two people send a part at the same time: one wins, and no ref moves by half", { timeout: 120_000 }, async (t) => {
  const fx = fixture(t), a = usual(fx, "a"), b = open(fx, "b");
  decide(b, "accept", ["three.md"]);
  const partialA = choice(a), partialB = choice(b), gate = hold(t, fx, "send");
  const slow = child(fx, "a", "accept", { root: a.root, partial: partialA });
  await gate.started();
  const fast = await child(fx, "b", "accept", { root: b.root, partial: partialB });
  assert.equal(fast.ok, true, JSON.stringify(fast)); assertSent(fx, fast.result, ["three.md"], ["one.md", "two.md"]);
  const before = refs(fx); gate.release();
  const lost = await slow;
  assert.equal(lost.ok, false, JSON.stringify(lost)); assert.match(lost.error.message, /Proposal changed after review/);
  assert.equal(refs(fx), before, "the send that lost moved nothing");
  assert.equal(git(fx.remote, "rev-list", "--count", fx.main + "..main"), "1");
});

test("the same choice sent by two people is one delivery", { timeout: 120_000 }, async (t) => {
  const fx = fixture(t), a = usual(fx, "a"), b = usual(fx, "b"), partial = choice(a), other = choice(b), gate = hold(t, fx, "send");
  const slow = child(fx, "a", "accept", { root: a.root, partial });
  await gate.started();
  const fast = await child(fx, "b", "accept", { root: b.root, partial: other }); gate.release();
  const late = await slow;
  assert.equal(fast.ok, true, JSON.stringify(fast)); assert.equal(late.ok, true, JSON.stringify(late));
  assert.equal(late.result.commit, fast.result.commit); assert.deepEqual(late.result.partial, fast.result.partial);
  assert.equal(git(fx.remote, "rev-list", "--count", fx.main + "..main"), "1");
});

test("an agent publishes while a part is sent: the publication wins, the send moves nothing", { timeout: 120_000 }, async (t) => {
  const fx = fixture(t), room = usual(fx), partial = choice(room), gate = hold(t, fx, "send");
  const sending = child(fx, "a", "accept", { root: room.root, partial });
  await gate.started();
  const published = await child(fx, "b", "publish", { remote: fx.remote, branch: fx.branch, head: fx.head, file: "three.md", content: "# Three\n\nAgain.\n" });
  assert.equal(published.ok, true, JSON.stringify(published));
  const before = refs(fx); gate.release();
  const sent = await sending;
  assert.equal(sent.ok, false, JSON.stringify(sent)); assert.match(sent.error.message, /Proposal changed after review/);
  assert.equal(refs(fx), before); assert.equal(ref(fx, "main"), fx.main); assert.equal(ref(fx, fx.branch), published.result.head);
});

test("a part is sent while an agent publishes: the send wins, the publication moves nothing", { timeout: 120_000 }, async (t) => {
  const fx = fixture(t), room = usual(fx), partial = choice(room), gate = hold(t, fx, "publication");
  const publishing = child(fx, "b", "publish", { remote: fx.remote, branch: fx.branch, head: fx.head, file: "three.md", content: "# Three\n\nAgain.\n" });
  await gate.started();
  const sent = await child(fx, "a", "accept", { root: room.root, partial });
  assert.equal(sent.ok, true, JSON.stringify(sent));
  const before = refs(fx); gate.release();
  const published = await publishing;
  assert.equal(published.ok, false, JSON.stringify(published)); assert.equal(refs(fx), before);
  assertSent(fx, sent.result, ["one.md"], ["three.md"]);
});

test("a push cut before it arrives changes nothing, and the send can start again", { timeout: 120_000 }, (t) => {
  const fx = fixture(t), room = usual(fx), before = refs(fx), mend = hook(fx, "pre-receive", "kill -9 $PPID\nexit 1\n");
  assert.throws(() => send(room)); assert.equal(refs(fx), before); assert.equal(read(room).accepted, null); assert.equal(read(room).partialSend.available, true);
  mend();
  assertSent(fx, send(room), ["one.md"], ["three.md"]);
});

test("a push cut after it arrived is a send that is done: one commit only", { timeout: 120_000 }, (t) => {
  const fx = fixture(t), room = usual(fx), mend = hook(fx, "reference-transaction", "[ \"$1\" = committed ] || exit 0\ngrep -q 'refs/heads/main$' && : > '" + path.join(fx.base, "cut") + "' && kill -9 $PPID\nexit 0\n");
  const result = send(room);
  mend(); assert.ok(fs.existsSync(path.join(fx.base, "cut"))); assertSent(fx, result, ["one.md"], ["three.md"]);
  assert.deepEqual(send(room), result, "asked again, it answers the same");
  assert.equal(git(fx.remote, "rev-list", "--count", fx.main + "..main"), "1");
});

test("an answer that never came back is found again without a new send", { timeout: 120_000 }, (t) => {
  const fx = fixture(t), room = usual(fx), result = send(room), receipts = path.join(process.env.CONTEXT_ROOM_SHARED_HOME, "review-authority"), before = refs(fx);
  for (const name of fs.readdirSync(receipts).filter((name) => name.endsWith(".json"))) { const file = path.join(receipts, name), value = JSON.parse(fs.readFileSync(file, "utf8")); delete value.accepted; delete value.acceptedAt; fs.writeFileSync(file, JSON.stringify(value)); }
  const found = read(room);
  assert.equal(found.accepted.commit, result.commit); assert.deepEqual(found.accepted.partial, result.partial);
  const again = send(room);
  assert.equal(again.commit, result.commit); assert.deepEqual(again.partial, result.partial); assert.equal(refs(fx), before);
});

/** The code of d019eef4, the one installed before partial sends. */
function previousSource(t, fx) {
  if (process.env.CONTEXT_ROOM_PREVIOUS_SOURCE) return process.env.CONTEXT_ROOM_PREVIOUS_SOURCE;
  const source = path.join(fx.base, "previous"); fs.mkdirSync(source);
  try { execFileSync("git", ["archive", "-o", source + ".tar", "d019eef4"], { cwd: HERE, stdio: "ignore" }); } catch { t.skip("the commit d019eef4 is not in this copy, and CONTEXT_ROOM_PREVIOUS_SOURCE is not set"); return ""; }
  execFileSync("tar", ["-xf", source + ".tar", "-C", source]); fs.symlinkSync(fs.realpathSync(path.join(HERE, "node_modules")), path.join(source, "node_modules"));
  return source;
}

// "a" sent the part, with its receipt. "b" never saw the proposal. "c" had it open, on the code of before, with a decision on the first head.
for (const [home, who] of [["a", "the Hub that sent it"], ["b", "a Hub that never saw it"], ["c", "a Hub that was reviewing the first head"]]) {
  test(`the code of before reads, opens and sends what a partial send left: ${who}`, { timeout: 240_000 }, async (t) => {
    const fx = fixture(t), source = previousSource(t, fx); if (!source) return;
    if (home === "c") {
      const begun = await child(fx, home, "begin", { remote: fx.remote, branch: fx.branch, head: fx.head, file: DOCS + "one.md" }, source);
      assert.equal(begun.ok, true, JSON.stringify(begun)); assert.deepEqual(begun.result.decided, files(["one.md"]));
    }
    const sent = send(usual(fx)), spec = { remote: fx.remote, branch: fx.branch, head: sent.partial.head };
    const listed = await child(fx, home, "list", spec, source);
    assert.equal(listed.ok, true, JSON.stringify(listed));
    const item = listed.result.proposals.find((one) => one.branch === fx.branch);
    assert.deepEqual([listed.result.proposals.length, item.head, item.files, Boolean(item.authorityViolation)], [1, sent.partial.head, files(["three.md"]), false]);
    const whole = await child(fx, home, "whole", spec, source);
    assert.equal(whole.ok, true, JSON.stringify(whole)); assert.deepEqual(whole.result.found, files(["three.md"]));
    assert.equal(whole.result.accepted.accepted, true); assert.equal(whole.result.after.proposals.some((one) => one.authorityViolation), false);
    assert.match(show(fx, "main", "three.md"), /Proposed/); assert.match(show(fx, "main", "one.md"), /Proposed/); assert.match(show(fx, "main", "two.md"), /Accepted/);
    // Back on this code, nothing is left and nothing raises an alert.
    useHome(fx.base, home); assert.deepEqual(listSharedRepositoryProposals(fx.remote, { allowOffline: false }).proposals, []);
  });
}

test("one accepted, one refused, one that waits: main takes the first, the proposal keeps the third", (t) => {
  const fx = fixture(t), room = open(fx);
  assert.deepEqual(read(room).partialSend, { available: true });
  decide(room, "accept", ["one.md"]); decide(room, "reject", ["two.md"]);
  const result = send(room, select(room, ["one.md", "two.md"]));
  assertSent(fx, result, ["one.md"], ["three.md"]);
  assert.equal(result.proposalHead, fx.head); assert.equal(result.proposal, fx.branch);
  assert.deepEqual(result.partial, { sent: files(["one.md"]), rejected: files(["two.md"]), remaining: files(["three.md"]), head: result.partial.head });
  assert.match(show(fx, "main", "two.md"), /Accepted/); assert.match(show(fx, fx.branch, "two.md"), /Accepted/);
  const old = read(room); assert.equal(old.accepted.commit, result.commit); assert.deepEqual(old.accepted.partial, result.partial); assert.equal(old.partialSend.available, false);
  const said = git(fx.remote, "show", "-s", "--format=%an <%ae>%n%B", fx.branch), was = git(fx.remote, "show", "-s", "--format=%an <%ae>%n%B", fx.head);
  assert.equal(said.replace(/^Context-Room-(Base|Remainder-Of):.*\n?/gm, "").trim(), was.replace(/^Context-Room-Base:.*\n?/gm, "").trim(), "author, title, description and session stay");
  assert.equal(git(fx.remote, "show", "-s", "--format=%(trailers:key=Context-Room-Base,valueonly)", fx.branch), result.commit);
  assert.equal(git(fx.remote, "show", "-s", "--format=%(trailers:key=Context-Room-Remainder-Of,valueonly)", fx.branch), fx.head);
  assert.deepEqual(readContextRoomEvents({ types: "proposal.*" }).events.map((event) => event.type).filter((type) => /partially_sent|completed/.test(type)), ["proposal.partially_sent"], "the proposal is not finished");
  const listed = listSharedRepositoryProposals(fx.remote).proposals;
  assert.equal(listed.length, 1); assert.deepEqual([listed[0].head, listed[0].reviewStatus, Boolean(listed[0].authorityViolation)], [result.partial.head, "ready", false]);
  const next = open({ ...fx, head: result.partial.head, root: room.root });
  assert.notEqual(next.root, room.root); assert.deepEqual(read(next).files.map((file) => [file.path, file.decision]), [[DOCS + "three.md", ""]]);
});

test("a slice that another Hub never saw raises no alert there", (t) => {
  const fx = fixture(t); useHome(fx.base, "b"); listSharedRepositoryProposals(fx.remote);
  const room = usual(fx), result = send(room);
  for (const home of ["b", "c"]) {
    useHome(fx.base, home);
    const listed = listSharedRepositoryProposals(fx.remote).proposals;
    assert.deepEqual(listed.map((item) => [item.branch, item.head, item.reviewStatus, Boolean(item.authorityViolation)]), [[fx.branch, result.partial.head, "ready", false]]);
    assert.equal(fs.existsSync(contextRoomEventJournalPath()) && /violation/.test(fs.readFileSync(contextRoomEventJournalPath(), "utf8")), false);
  }
});

test("a text the human corrected goes on main as they wrote it, and the rest does not undo it", (t) => {
  const fx = fixture(t), room = open(fx), mine = "# One\n\nProposed, and better.\n";
  decide(room, "accept", ["one.md"], { correction: Buffer.from(mine).toString("base64") });
  const result = send(room);
  assertSent(fx, result, ["one.md"], ["two.md", "three.md"]);
  assert.equal(show(fx, "main", "one.md") + "\n", mine); assert.equal(show(fx, fx.branch, "one.md") + "\n", mine);
});

test("two sends in a row, then the last one whole", (t) => {
  const fx = fixture(t), first = open(fx); decide(first, "accept", ["one.md"]);
  const one = send(first), next = open({ ...fx, head: one.partial.head, root: first.root }); decide(next, "reject", ["two.md"]);
  assert.throws(() => send(next), code("shared_context_partial_nothing_to_send"));
  writeSharedProposalFileUnreview(next.root, { expectedProposalHead: next.head, path: DOCS + "two.md" }); decide(next, "accept", ["two.md"]);
  const two = send(next); assertSent(fx, two, ["two.md"], ["three.md"]);
  assert.deepEqual(git(fx.remote, "show", "-s", "--format=%(trailers:key=Context-Room-Remainder-Of,valueonly)", fx.branch).split("\n"), [fx.head, one.partial.head]);
  const last = open({ ...fx, head: two.partial.head, root: next.root }); decide(last, "accept", ["three.md"]);
  assert.equal(select(last, ["three.md"]), null, "nothing waits: it goes whole");
  useHome(fx.base, "a"); const done = acceptSharedReview(last.root, { message: "Send" });
  assert.equal(done.partial, undefined); assert.deepEqual(names(fx, fx.main, "main").sort(), ["one.md", "three.md", "two.md"]);
  assert.deepEqual(listSharedRepositoryProposals(fx.remote).proposals.filter((item) => item.authorityViolation), []);
});

test("main moves elsewhere: the part still goes. Main moves on a file of the proposal: the review starts again", (t) => {
  const fx = fixture(t), room = usual(fx), moved = teammate(fx, DOCS + "other.md", "# Other\n\nTeammate.\n"), result = send(room);
  assert.equal(result.previousMain, moved); assertSent(fx, result, ["one.md"], ["three.md"]); assert.match(show(fx, fx.branch, "other.md"), /Teammate/);
  const next = fixture(t), again = usual(next); teammate(next, DOCS + "three.md", "# Three\n\nTeammate.\n");
  const before = refs(next); assert.throws(() => send(again)); assert.equal(refs(next), before); assert.equal(read(again).accepted, null);
});

test("a rename, a deletion and pictures go in one block", (t) => {
  const change = (root) => {
    fs.rmSync(path.join(root, DOCS + "old.md")); fs.renameSync(path.join(root, DOCS + "guide.md"), path.join(root, DOCS + "handbook.md"));
    put(root, DOCS + "dot.png", PICTURE); put(root, DOCS + "two.md", "# Two\n\nProposed.\n"); put(root, DOCS + "a file [1].md", "# Odd name\n");
  };
  const fx = fixture(t, { change }), room = open(fx); decide(room, "accept", ["handbook.md", "dot.png", "a file [1].md"]);
  const result = send(room);
  assertSent(fx, result, ["guide.md", "handbook.md", "dot.png", "a file [1].md"], ["old.md", "two.md"]);
  assert.equal(execFileSync("git", ["show", "main:" + DOCS + "dot.png"], { cwd: fx.remote }).equals(PICTURE), true);
  // The other way: they wait, and the text goes.
  const other = fixture(t, { change }), text = open(other); decide(text, "accept", ["two.md", "old.md"]);
  assertSent(other, send(text), ["two.md", "old.md"], ["guide.md", "handbook.md", "dot.png", "a file [1].md"]);
  const next = open({ ...other, head: ref(other, other.branch), root: text.root });
  assert.deepEqual(read(next).files.map((file) => [file.path.replace(DOCS, ""), file.status]).sort(), [["a file [1].md", "A"], ["dot.png", "A"], ["handbook.md", "R"]]);
});

test("the choice must be exactly what is decided, and a file that waits must be the proposed one", (t) => {
  const fx = fixture(t), room = usual(fx), before = refs(fx), decided = files(["one.md", "two.md"]);
  for (const wrong of [["one.md"], ["one.md", "two.md", "three.md"], ["one.md", "three.md"]]) assert.throws(() => select(room, wrong), (error) => { assert.deepEqual([...error.details.decided].sort(), decided); return code("shared_context_partial_selection_changed")(error); });
  const right = choice(room);
  for (const partial of [{ ...right, pending: [] }, { ...right, rejected: [] }, { ...right, accepted: [...right.accepted, ...right.accepted] }]) assert.throws(() => send(room, partial), code("shared_context_partial_selection_changed"));
  assert.throws(() => send(room, { accepted: right.accepted, rejected: right.pending, pending: right.rejected }));
  put(room.root, DOCS + "three.md", "# Three\n\nWritten by hand.\n");
  const unsaved = (error) => { assert.deepEqual(error.details.files, files(["three.md"])); return code("shared_context_partial_unsaved")(error); };
  assert.throws(() => select(room, ["one.md", "two.md"]), unsaved); assert.throws(() => send(room, right), unsaved);
  // It is said with the list, before a person asks to send.
  assert.deepEqual(read(room).partialSend, { available: false, reason: "Something else changed a file here. Put the proposed version back first." });
  writeSharedProposalFileUnreview(room.root, { expectedProposalHead: room.head, path: DOCS + "three.md", restore: true }); assert.deepEqual(read(room).partialSend, { available: true });
  appendAgentAnnotation(room.root, { path: DOCS + "three.md", note: "Say why", source: "human" });
  assert.throws(() => select(room, ["one.md", "two.md"]), unsaved);
  fs.rmSync(path.join(room.root, ".context-room", "agent-annotations.json")); assert.equal(select(room, ["one.md", "two.md"]).pending.length, 1);
  put(room.root, ".context-room/lisiere/sessions/drawing/session.json", JSON.stringify({ source: { path: DOCS + "three.md" } }));
  assert.throws(() => select(room, ["one.md", "two.md"]), unsaved); assert.equal(refs(fx), before);
  const nothing = open(fixture(t)); decide(nothing, "reject", ["two.md"]);
  assert.throws(() => select(nothing, ["two.md"]), code("shared_context_partial_nothing_to_send"));
});

test("a new project is sent whole", (t) => {
  const fx = fixture(t), made = proposeSharedProject(fx.remote, { projectId: "orbit", title: "Orbit", path: "README.md", description: "Create the canonical Orbit documentation space." });
  const room = { ...fx, home: "a", head: made.proposal.head, root: materializeSharedRepositoryReview(fx.remote, { proposal: made.proposal.branch, expectedHead: made.proposal.head }).reviewRoot };
  known(room.root); const all = read(room), [first, ...rest] = all.files.map((file) => file.path);
  assert.equal(all.partialSend.available, false); assert.ok(all.partialSend.reason); assert.ok(rest.length);
  assert.throws(() => sharedPartialSelection(room.root, all.review, [first]), code("shared_context_partial_unsupported"));
  assert.throws(() => send(room), code("shared_context_partial_unsupported"));
});

for (const scope of ["skills", "instructions"])
test(`Shared ${scope} are sent whole`, (t) => {
  const change = (root) => { for (const name of ["first", "second"]) scope === "skills" ? put(root, "skills/global/" + name + "/SKILL.md", "---\nname: " + name + "\ndescription: A skill for the test.\n---\n\n# " + name + "\n") : put(root, "instructions/team/" + name + ".md", "# " + name + "\n"); };
  const before = (seed) => { put(seed, "instructions/team/AGENTS.md", "# Team\n"); put(seed, "instruction-locations.json", JSON.stringify({ version: 1, collections: [{ id: "team", title: "Team", path: "instructions/team" }], assignments: [{ id: "team-project", collectionId: "team", scope: "project", projectIds: ["demo"], files: [{ source: "AGENTS.md", target: "AGENTS.md", providers: ["codex"] }] }] }, null, 2) + "\n"); };
  const fx = fixture(t, scope === "instructions" ? { before } : {}), branch = "proposal/" + scope + "/many", opened = createSharedProposal(fx.project, { title: "Many", branch, scope });
  known(opened.root); change(opened.root);
  const head = publishSharedProposal(fx.project, { proposal: branch }).head, root = materializeSharedRepositoryReview(fx.remote, { proposal: branch, expectedHead: head }).reviewRoot;
  initializeContextRoomProject(root, { allowedPaths: [scope + "/"], watchAllow: [scope + "/"] });
  const room = { ...fx, home: "a", branch, head, root }, all = read(room), first = all.files[0].path;
  assert.equal(all.partialSend.available, false); assert.ok(all.files.length > 1);
  writeSharedProposalFileBatchDecision(root, { expectedProposalHead: head, decision: "accept", files: [first] });
  assert.throws(() => sharedPartialSelection(root, all.review, [first]), code("shared_context_partial_unsupported")); assert.throws(() => send(room), code("shared_context_partial_unsupported"));
});

test("the page confirms and sends one exact choice", { timeout: 120_000 }, async (t) => {
  const fx = fixture(t), room = usual(fx), server = createMemoryServer({ root: room.root, contextHubRoot: fx.project });
  await new Promise((resolve) => server.server.listen(0, "127.0.0.1", resolve)); t.after(() => server.server.close());
  const origin = "http://127.0.0.1:" + server.server.address().port, nonce = /<meta name="context-room-owner-nonce" content="([^"]+)"/.exec(await (await fetch(origin + "/?ui=classic")).text())?.[1] || "";
  assert.ok(nonce);
  const post = async (route, body) => { const response = await fetch(origin + "/api/shared-context/" + route, { method: "POST", headers: { "content-type": "application/json", "x-context-room-project": server.projectId, "x-context-room-owner-nonce": nonce }, body: JSON.stringify({ expectedProposalHead: fx.head, ...body }) }); return { status: response.status, body: await response.json() }; };
  const paths = files(["one.md", "two.md"]);
  assert.deepEqual([(await post("accept-challenge", {})).body.code, (await post("accept-challenge", { paths: paths.slice(0, 1) })).body.code, (await post("accept-challenge", { paths: "one" })).status], ["shared_context_review_incomplete", "shared_context_partial_selection_changed", 400]);
  const stale = await post("accept-challenge", { paths }); assert.equal(stale.status, 201, JSON.stringify(stale.body));
  decide(room, "accept", ["three.md"]);
  const all = files(["one.md", "two.md", "three.md"]), refused = await post("accept", { paths: all, challengeId: stale.body.challengeId });
  assert.notEqual(refused.status, 200, "a confirmation for one choice does not send another"); assert.equal(ref(fx, "main"), fx.main);
  writeSharedProposalFileUnreview(room.root, { expectedProposalHead: fx.head, path: DOCS + "three.md" });
  const challenge = await post("accept-challenge", { paths }); assert.equal(challenge.status, 201, JSON.stringify(challenge.body));
  const sent = await post("accept", { paths, challengeId: challenge.body.challengeId });
  assert.equal(sent.status, 200, JSON.stringify(sent.body)); assert.equal(sent.body.proposalHead, fx.head);
  assertSent(fx, sent.body, ["one.md"], ["three.md"]); assert.deepEqual(sent.body.partial.sent, files(["one.md"]));
});

const agentOpens = (fx, options = {}, home = "a") => { useHome(fx.base, home); return openSharedRepositoryProposalWorkspace(fx.remote, { proposal: fx.branch, ...options }); };
const agentPublishes = (fx, expectedHead, home = "a") => { useHome(fx.base, home); return publishSharedRepositoryProposal(fx.remote, { proposal: fx.branch, ...(expectedHead ? { expectedHead } : {}), title: "Clarify the pricing", description: "Said again." }); };
const listed = (fx) => { const found = listSharedRepositoryProposals(fx.remote, { allowOffline: false }).proposals; assert.equal(found.length, 1); assert.equal(Boolean(found[0].authorityViolation), false); return found[0]; };
const local = (root, name) => fs.readFileSync(path.join(root, DOCS + name), "utf8");
const head = (root) => git(root, "rev-parse", "HEAD");
const status = (root) => git(root, "status", "--porcelain=v1").split("\n").filter(Boolean).map((line) => line.trim().replace(DOCS, "")).sort();

test("an agent without new work opens the remainder: what was sent or refused is not in its proposal any more", (t) => {
  const fx = fixture(t), sent = send(usual(fx)), opened = agentOpens(fx);
  assert.equal(opened.root, fx.agent); assert.deepEqual([opened.head, opened.remoteHead, opened.lastPublishedHead, opened.baseRevision, opened.dirty], [sent.partial.head, sent.partial.head, sent.partial.head, sent.commit, false]);
  assert.match(local(fx.agent, "one.md"), /Proposed/); assert.match(local(fx.agent, "two.md"), /Accepted/); assert.match(local(fx.agent, "three.md"), /Proposed/);
  put(fx.agent, DOCS + "three.md", "# Three\n\nProposed again.\n");
  const next = agentPublishes(fx, opened.lastPublishedHead);
  assert.equal(git(fx.remote, "merge-base", sent.partial.head, next.head), sent.partial.head); assert.deepEqual(names(fx, "main", next.head), ["three.md"]);
  assert.equal(listed(fx).baseRevision, sent.commit);
});

test("work in progress comes along: not committed stays not committed, a commit stays a commit", (t) => {
  const fx = fixture(t);
  put(fx.agent, DOCS + "guide.md", "# Guide\n\nOne.\n\nTwo.\n\nThree.\n\nFour.\n\nFive.\n"); git(fx.agent, "commit", "-aqm", "Agent step");
  put(fx.agent, DOCS + "four.md", "# Four\n"); fs.rmSync(path.join(fx.agent, DOCS + "old.md"));
  const sent = send(usual(fx)), opened = agentOpens(fx);
  assert.equal(opened.dirty, true); assert.deepEqual(status(fx.agent), ["?? four.md", "D old.md"].sort());
  assert.deepEqual(names({ remote: fx.agent }, sent.partial.head, "HEAD"), ["guide.md"]); assert.match(local(fx.agent, "two.md"), /Accepted/);
  assert.equal(agentOpens(fx).head, opened.head, "opened again, nothing more moves");
  const next = agentPublishes(fx);
  assert.equal(next.rebased, false); assert.deepEqual(names(fx, "main", next.head).sort(), ["four.md", "guide.md", "old.md", "three.md"]);
  assert.equal(listed(fx).baseRevision, sent.commit); assert.equal(Boolean(listed(fx).conflict), false);
});

test("an agent that publishes from the reviewed head is carried over the send, with its handle as it was", (t) => {
  const fx = fixture(t), sent = send(usual(fx));
  put(fx.agent, DOCS + "three.md", "# Three\n\nProposed.\n\nOne more.\n");
  const next = agentPublishes(fx, fx.head);
  assert.equal(git(fx.remote, "merge-base", sent.partial.head, next.head), sent.partial.head); assert.deepEqual(names(fx, "main", next.head), ["three.md"]);
  assert.match(show(fx, next.head, "three.md"), /One more/); assert.match(show(fx, next.head, "two.md"), /Accepted/); assert.equal(listed(fx).baseRevision, sent.commit);
});

test("a publication that lost against a send starts again and names the new base", { timeout: 120_000 }, async (t) => {
  const fx = fixture(t), room = usual(fx, "b"), partial = choice(room), gate = hold(t, fx, "publication");
  const spec = { remote: fx.remote, branch: fx.branch, head: fx.head, file: "three.md", content: "# Three\n\nAgain.\n" }, publishing = child(fx, "a", "publish", spec);
  await gate.started();
  const sent = await child(fx, "b", "accept", { root: room.root, partial }); assert.equal(sent.ok, true, JSON.stringify(sent));
  gate.release(); assert.equal((await publishing).ok, false); assert.equal(ref(fx, fx.branch), sent.result.partial.head);
  const next = agentPublishes(fx, fx.head);
  assert.deepEqual(names(fx, "main", next.head), ["three.md"]); assert.match(show(fx, next.head, "three.md"), /Again/); assert.equal(listed(fx).baseRevision, sent.result.commit);
});

test("new work on a passage that was refused goes back to the agent, and nothing is published before it is solved", (t) => {
  const fx = fixture(t), sent = send(usual(fx)), before = refs(fx);
  put(fx.agent, DOCS + "two.md", "# Two\n\nProposed otherwise.\n");
  const inConflict = (error) => { assert.match(error.message, /Proposal rebase conflict/); assert.deepEqual([error.details.files, error.details.root], [[DOCS + "two.md"], fx.agent]); return true; };
  assert.throws(() => agentPublishes(fx, fx.head), inConflict);
  assert.throws(() => agentPublishes(fx, fx.head), inConflict); assert.throws(() => agentOpens(fx), inConflict);
  assert.equal(refs(fx), before); assert.ok(readContextRoomEvents().events.some((event) => event.type === "proposal.conflict"));
  put(fx.agent, DOCS + "two.md", "# Two\n\nAccepted, and more.\n"); git(fx.agent, "add", "."); git(fx.agent, "-c", "core.editor=true", "rebase", "--continue");
  const next = agentPublishes(fx, fx.head);
  assert.equal(next.conflict, undefined); assert.equal(git(fx.remote, "merge-base", sent.partial.head, next.head), sent.partial.head);
  assert.deepEqual(names(fx, "main", next.head).sort(), ["three.md", "two.md"]); assert.match(show(fx, next.head, "two.md"), /Accepted, and more/);
});

test("two sends in a row, then an agent still on the first head", (t) => {
  const four = (root) => { three(root); put(root, DOCS + "four.md", "# Four\n\nProposed.\n"); }, fx = fixture(t, { change: four }), first = usual(fx), one = send(first);
  const next = open({ ...fx, head: one.partial.head, root: first.root }); decide(next, "accept", ["four.md"]);
  const two = send(next); assertSent(fx, two, ["four.md"], ["three.md"]);
  put(fx.agent, DOCS + "other.md", "# Other\n\nNew.\n");
  const published = agentPublishes(fx, fx.head);
  assert.deepEqual(names(fx, "main", published.head).sort(), ["other.md", "three.md"]); assert.equal(listed(fx).baseRevision, two.commit);
});

test("work of another agent on the remainder is not hidden: publishing from the old head is stale, opening shows it and keeps the work", (t) => {
  const fx = fixture(t), sent = send(usual(fx)), other = agentOpens(fx, {}, "b");
  put(other.root, DOCS + "three.md", "# Three\n\nBy another one.\n"); const theirs = agentPublishes(fx, sent.partial.head, "b"), before = refs(fx);
  put(fx.agent, DOCS + "other.md", "# Other\n\nNew.\n"); assert.throws(() => agentPublishes(fx, fx.head), code("shared-proposal-stale"));
  assert.match(local(fx.agent, "other.md"), /New/);
  assert.equal(agentOpens(fx).head, theirs.head); assert.match(local(fx.agent, "three.md"), /another one/); assert.match(local(fx.agent, "other.md"), /New/); assert.deepEqual(status(fx.agent), ["M other.md"]); assert.equal(refs(fx), before);
});

test("a folder that is gone comes back on the remainder", (t) => {
  const fx = fixture(t), sent = send(usual(fx)), shared = path.resolve(fx.agent, git(fx.agent, "rev-parse", "--git-common-dir"));
  git(shared, "worktree", "remove", "--force", fx.agent);
  const opened = agentOpens(fx);
  assert.equal(opened.head, sent.partial.head); assert.deepEqual([opened.baseRevision, opened.dirty], [sent.commit, false]);
});

/** Main moves by a teammate, and the agent brings it into its copy by a merge that it leaves open. */
const mergeOpen = (fx, rel = DOCS + "other.md", content = "# Other\n\nTeammate.\n") => { const at = teammate(fx, rel, content); git(fx.agent, "fetch", "-q", "origin"); try { git(fx.agent, "merge", "-q", "--no-commit", "--no-ff", "origin/main"); } catch { /* The conflict is the case. */ } return at; };
const WRITTEN = "# Three\n\nProposed.\n\nWritten in the merge.\n";
const noMerge = (root, from) => assert.equal(git(root, "rev-list", "--merges", from + "..HEAD"), "");

for (const [how, act] of [["opening", (fx) => agentOpens(fx)], ["publishing", (fx) => agentPublishes(fx, fx.head)]]) {
  test(`${how} after a send keeps the text that only a merge holds`, (t) => {
    const fx = fixture(t); mergeOpen(fx); put(fx.agent, DOCS + "three.md", WRITTEN); git(fx.agent, "add", "."); git(fx.agent, "commit", "-qm", "Merge main");
    put(fx.agent, DOCS + "four.md", "# Four\n");
    const sent = send(usual(fx)); act(fx);
    assert.equal(local(fx.agent, "three.md"), WRITTEN); assert.match(local(fx.agent, "two.md"), /Accepted/); assert.match(local(fx.agent, "other.md"), /Teammate/); noMerge(fx.agent, sent.partial.head);
    if (how === "opening") { assert.deepEqual(status(fx.agent), ["?? four.md"], "what was not committed stays so"); assert.deepEqual(names({ remote: fx.agent }, sent.partial.head, "HEAD"), ["three.md"]); }
    const next = how === "opening" ? agentPublishes(fx) : { head: ref(fx, fx.branch) };
    assert.equal(show(fx, next.head, "three.md"), WRITTEN.trim()); assert.deepEqual(names(fx, "main", next.head).sort(), ["four.md", "three.md"]); assert.equal(listed(fx).baseRevision, sent.commit);
  });

  test(`${how} after a send keeps the text of a merge that is still open`, (t) => {
    const fx = fixture(t); mergeOpen(fx); put(fx.agent, DOCS + "three.md", WRITTEN); put(fx.agent, DOCS + "four.md", "# Four\n");
    const sent = send(usual(fx)); act(fx);
    assert.equal(local(fx.agent, "three.md"), WRITTEN); assert.equal(local(fx.agent, "four.md"), "# Four\n"); noMerge(fx.agent, sent.partial.head);
    if (how === "opening") assert.deepEqual(status(fx.agent), ["?? four.md", "M three.md"]);
    const next = how === "opening" ? agentPublishes(fx) : { head: ref(fx, fx.branch) };
    assert.deepEqual(names(fx, "main", next.head).sort(), ["four.md", "three.md"]); assert.equal(show(fx, next.head, "three.md"), WRITTEN.trim());
  });

  test(`${how} after a send moves nothing while the copy is on no branch, or on another one`, (t) => {
    const places = { detached: () => ["--detach"], other: () => ["-b", "my-work"] };
    for (const [place, words] of Object.entries(places)) {
      const fx = fixture(t); git(fx.agent, "checkout", "-q", ...words()); put(fx.agent, DOCS + "three.md", WRITTEN); if (place === "other") git(fx.agent, "commit", "-qam", "Mine");
      const sent = send(usual(fx)), before = [refs(fx), head(fx.agent), status(fx.agent).join()];
      for (let round = 0; round < 2; round += 1) assert.throws(() => act(fx), (error) => { code("shared-proposal-copy-elsewhere")(error); assert.ok(error.message.includes("git checkout -B " + fx.branch) && error.message.includes(fx.agent), error.message); return true; });
      assert.deepEqual([refs(fx), head(fx.agent), status(fx.agent).join()], before); assert.equal(local(fx.agent, "three.md"), WRITTEN);
      git(fx.agent, "checkout", "-q", "-B", fx.branch); act(fx);
      assert.equal(local(fx.agent, "three.md"), WRITTEN); const next = how === "opening" ? agentPublishes(fx) : { head: ref(fx, fx.branch) };
      assert.equal(show(fx, next.head, "three.md"), WRITTEN.trim()); assert.deepEqual(names(fx, sent.commit, next.head), ["three.md"]);
    }
  });
}

test("without any send, a publication on a newer main keeps the text of a merge, open or not", (t) => {
  for (const committed of [true, false]) {
    const fx = fixture(t); mergeOpen(fx, DOCS + "three.md", "# Three\n\nTeammate.\n");
    put(fx.agent, DOCS + "three.md", WRITTEN); git(fx.agent, "add", "."); if (committed) git(fx.agent, "commit", "-qm", "Merge main");
    const main = teammate(fx, DOCS + "other.md", "# Other\n\nLater.\n"), next = agentPublishes(fx, fx.head);
    assert.equal(next.rebased, true); assert.equal(show(fx, next.head, "three.md"), WRITTEN.trim(), "the passage solved in the merge is not asked again"); noMerge(fx.agent, main);
    assert.deepEqual(names(fx, main, next.head).sort(), ["one.md", "three.md", "two.md"]); assert.equal(listed(fx).baseRevision, main);
  }
});

test("without any send, a publication on a newer main moves nothing while the copy is elsewhere", (t) => {
  const fx = fixture(t); git(fx.agent, "checkout", "-q", "--detach"); put(fx.agent, DOCS + "three.md", WRITTEN); teammate(fx, DOCS + "other.md", "# Other\n\nLater.\n");
  const before = [refs(fx), head(fx.agent)]; assert.throws(() => agentPublishes(fx, fx.head), code("shared-proposal-copy-elsewhere"));
  assert.deepEqual([refs(fx), head(fx.agent)], before); assert.equal(local(fx.agent, "three.md"), WRITTEN);
  git(fx.agent, "checkout", "-q", "-B", fx.branch); assert.equal(show(fx, agentPublishes(fx, fx.head).head, "three.md"), WRITTEN.trim());
});

test("a conflict with main that the agent solved is not asked again, even when main came by a merge", (t) => {
  const fx = fixture(t); git(fx.seed, "checkout", "-q", "-b", "side"); put(fx.seed, DOCS + "three.md", "# Three\n\nTeammate.\n"); git(fx.seed, "commit", "-qam", "Side");
  git(fx.seed, "checkout", "-q", "main"); put(fx.seed, DOCS + "other.md", "# Other\n\nLater.\n"); git(fx.seed, "commit", "-qam", "Main"); git(fx.seed, "merge", "-q", "--no-edit", "side"); git(fx.seed, "push", "-q", "origin", "main");
  const main = git(fx.seed, "rev-parse", "HEAD"), before = refs(fx); put(fx.agent, DOCS + "two.md", "# Two\n\nProposed again.\n");
  assert.throws(() => agentPublishes(fx, fx.head), /Proposal rebase conflict/); assert.throws(() => agentPublishes(fx, fx.head), /Proposal rebase conflict remains unresolved.*three\.md/);
  assert.equal(refs(fx), before); assert.match(local(fx.agent, "three.md"), /<<<<<<</);
  put(fx.agent, DOCS + "three.md", WRITTEN); git(fx.agent, "add", "."); git(fx.agent, "-c", "core.editor=true", "rebase", "--continue");
  const next = agentPublishes(fx, fx.head);
  assert.equal(show(fx, next.head, "three.md"), WRITTEN.trim()); assert.match(show(fx, next.head, "two.md"), /Proposed again/); assert.deepEqual(names(fx, main, next.head).sort(), ["one.md", "three.md", "two.md"]);
});

test("a chain of refs that main does not confirm moves no copy", (t) => {
  const fx = fixture(t); git(fx.seed, "fetch", "-q", "origin");
  const slice = sharedPartialSliceName(fx.branch, fx.head), tree = fx.head + "^{tree}", make = (what, parent, ...lines) => git(fx.seed, "commit-tree", what, "-p", parent, "-m", ["Made by hand", "", ...lines].join("\n"));
  const S = make(tree, fx.head, "Context-Room-Partial-Of: " + fx.head), proof = ["Context-Room-Proposal: " + slice, "Context-Room-Proposal-Head: " + S], A = make(fx.main + "^{tree}", fx.main, ...proof);
  const Q = make(tree, A, "Context-Room-Project: demo", "Context-Room-Base: " + A, "Context-Room-Remainder-Of: " + fx.head);
  const state = make(tree, S, ...proof, "Context-Room-Terminal-Decision: accepted", "Context-Room-Accepted-Commit: " + A, "Context-Room-Partial-Proposal: " + fx.branch, "Context-Room-Partial-Of: " + fx.head, "Context-Room-Remainder-Head: " + Q, "Context-Room-Partial-Selection: x");
  git(fx.seed, "push", "-q", "--force", "origin", state + ":" + stateRef(slice), Q + ":refs/heads/" + fx.branch, Q + ":" + stateRef(fx.branch));
  put(fx.agent, DOCS + "three.md", WRITTEN);
  for (const act of [() => agentPublishes(fx, fx.head), () => agentOpens(fx)]) assert.throws(act, code("shared-proposal-sent-part-missing"));
  assert.equal(head(fx.agent), fx.head); assert.equal(local(fx.agent, "three.md"), WRITTEN); assert.match(local(fx.agent, "one.md"), /Proposed/);
});

test("a message that only claims to be a remainder does not make an old copy current", (t) => {
  const fx = fixture(t); git(fx.seed, "fetch", "-q", "origin");
  const claimed = git(fx.seed, "commit-tree", fx.head + "^{tree}", "-p", fx.main, "-m", "Remainder\n\nContext-Room-Base: " + fx.main + "\nContext-Room-Remainder-Of: " + fx.head);
  git(fx.seed, "push", "-q", "--force", "origin", claimed + ":refs/heads/" + fx.branch, claimed + ":" + stateRef(fx.branch));
  assert.throws(() => agentPublishes(fx, fx.head), code("shared-proposal-stale"));
  assert.equal(head(fx.agent), fx.head); put(fx.agent, DOCS + "three.md", WRITTEN);
  assert.equal(agentOpens(fx).head, claimed); assert.equal(local(fx.agent, "three.md"), WRITTEN);
});

const commitAll = (root, message = "Mine") => { git(root, "add", "-A"); git(root, "commit", "-qm", message); };
/** Main brings a text, a file and a file of another folder. The agent merges it, then main takes the first two away. */
function mergedThenRemoved(fx, { open = false, dirty = false } = {}) {
  put(fx.seed, DOCS + "team.md", "# Team\n"); put(fx.seed, "team/handbook.md", "# Handbook\n"); mergeOpen(fx, DOCS + "other.md", "# Other\n\nA text that main takes back.\n");
  put(fx.agent, DOCS + "three.md", WRITTEN); if (!open) commitAll(fx.agent, "Merge main"); if (dirty) put(fx.agent, DOCS + "four.md", "# Four\n");
  fs.rmSync(path.join(fx.seed, DOCS + "team.md")); return teammate(fx, DOCS + "other.md", "# Other\n");
}

for (const [how, act] of [["opening", (fx) => agentOpens(fx)], ["publishing", (fx) => agentPublishes(fx, fx.head)]]) {
  test(`${how} after a send does not give the agent what a merge took from main`, (t) => {
    for (const shape of [{}, { dirty: true }, { open: true, dirty: true }]) {
      const fx = fixture(t); mergedThenRemoved(fx, shape); const sent = send(usual(fx)); act(fx);
      const mine = [...(shape.dirty ? ["four.md"] : []), "three.md"];
      if (how === "opening") {
        assert.deepEqual(names({ remote: fx.agent }, sent.partial.head, "HEAD"), shape.open ? [] : ["three.md"]);
        assert.deepEqual(status(fx.agent), [...(shape.dirty ? ["?? four.md"] : []), ...(shape.open ? ["M three.md"] : [])], "what was not committed stays so");
      }
      assert.equal(fs.existsSync(path.join(fx.agent, DOCS + "team.md")), false, "a file that main removed does not come back"); assert.equal(local(fx.agent, "other.md"), "# Other\n"); assert.equal(local(fx.agent, "three.md"), WRITTEN); noMerge(fx.agent, sent.partial.head);
      const next = how === "opening" ? agentPublishes(fx) : { head: ref(fx, fx.branch) };
      assert.deepEqual(names(fx, "main", next.head).sort(), mine); assert.equal(show(fx, next.head, "three.md"), WRITTEN.trim());
    }
  });

  test(`${how} after a send that a crash stopped before the rebase ends the same way`, (t) => {
    const real = String(execFileSync("which", ["git"])).trim();
    for (const open of [false, true]) {
      const fx = fixture(t); mergedThenRemoved(fx, { open, dirty: true }); const sent = send(usual(fx)), bin = path.join(fx.base, "bin"), before = refs(fx), keep = process.env.PATH;
      fs.mkdirSync(bin); fs.writeFileSync(path.join(bin, "git"), "#!/bin/sh\n[ \"$1\" = rebase ] && exit 3\nexec '" + real + "' \"$@\"\n", { mode: 0o755 });
      process.env.PATH = bin + path.delimiter + keep; try { assert.throws(() => act(fx)); } finally { process.env.PATH = keep; }
      assert.equal(refs(fx), before); assert.equal(local(fx.agent, "four.md"), "# Four\n");
      agentOpens(fx); noMerge(fx.agent, sent.partial.head); assert.deepEqual(status(fx.agent), ["?? four.md", ...(open ? ["M three.md"] : [])]);
      assert.deepEqual(names(fx, "main", agentPublishes(fx).head).sort(), ["four.md", "three.md"]); assert.equal(local(fx.agent, "other.md"), "# Other\n");
    }
  });
}

test("a file that Git ignores is never replaced, and the answer names it", (t) => {
  const ignores = (fx) => { const file = path.join(fx.base, "ignore"); fs.writeFileSync(file, "*.local.md\n.*\n"); git(fx.agent, "config", "core.excludesFile", file); put(fx.agent, DOCS + "Notes.local.md", "Mine only.\n"); put(fx.agent, DOCS + ".draft", "Hidden.\n"); put(fx.agent, DOCS + "three.md", WRITTEN); };
  const cases = {
    "a publication on a newer main": (fx) => { teammate(fx, DOCS + "notes.local.md", "Team.\n"); return [() => agentPublishes(fx, fx.head)]; },
    "a send": (fx) => { teammate(fx, DOCS + "notes.local.md", "Team.\n"); send(usual(fx)); return [() => agentOpens(fx), () => agentPublishes(fx, fx.head)]; },
    "a new head of the proposal": (fx) => { git(fx.agent, "checkout", "-q", "--", "."); const other = agentOpens(fx, {}, "b").root; known(other); put(other, DOCS + "notes.local.md", "Team.\n"); agentPublishes(fx, fx.head, "b"); return [() => agentOpens(fx)]; },
  };
  for (const [name, prepare] of Object.entries(cases)) {
    const fx = fixture(t); ignores(fx); const acts = prepare(fx), before = [refs(fx), head(fx.agent), status(fx.agent).join()];
    for (const act of acts) assert.throws(act, (error) => { code("shared-proposal-ignored-file")(error); assert.ok(error.message.includes(DOCS + "notes.local.md"), error.message); return true; }, name);
    assert.deepEqual([refs(fx), head(fx.agent), status(fx.agent).join()], before, name); assert.equal(local(fx.agent, "Notes.local.md"), "Mine only.\n", name);
    fs.renameSync(path.join(fx.agent, DOCS + "Notes.local.md"), path.join(fx.agent, DOCS + "mine.local.md")); acts[0]();
    put(fx.agent, DOCS + "three.md", WRITTEN + "\nAgain.\n"); assert.deepEqual(agentPublishes(fx).ignoredFiles, files(["mine.local.md"]), "the agent hears that this file was not sent");
  }
  const fx = fixture(t); put(fx.agent, DOCS + "three.md", WRITTEN); assert.equal("ignoredFiles" in agentPublishes(fx, fx.head), false);
});

test("a publication never leaves commits of the agent behind", (t) => {
  const fx = fixture(t); put(fx.agent, DOCS + "three.md", "# Three\n\nFirst.\n"); commitAll(fx.agent, "First"); put(fx.agent, DOCS + "five.md", "# Five\n"); commitAll(fx.agent, "Second");
  const other = agentOpens(fx, {}, "b").root; known(other); put(other, DOCS + "three.md", "# Three\n\nSomeone else.\n"); agentPublishes(fx, fx.head, "b");
  const before = refs(fx), asked = (error) => { assert.equal(error.code, "shared-proposal-rebase-conflict"); assert.ok(error.message.includes("git -c core.editor=true rebase --continue") && error.message.includes(fx.agent), error.message); return true; };
  assert.throws(() => agentOpens(fx), asked); put(fx.agent, DOCS + "three.md", WRITTEN); git(fx.agent, "add", "-A");
  for (const act of [() => agentOpens(fx), () => agentPublishes(fx, fx.head)]) assert.throws(act, (error) => error.code === "shared-proposal-stale" || asked(error)); assert.equal(refs(fx), before);
  git(fx.agent, "-c", "core.editor=true", "rebase", "--continue"); agentOpens(fx); const next = agentPublishes(fx);
  assert.equal(show(fx, next.head, "three.md"), WRITTEN.trim()); assert.equal(show(fx, next.head, "five.md"), "# Five");

  put(fx.agent, DOCS + "six.md", "# Six\n"); commitAll(fx.agent, "Third"); git(fx.agent, "checkout", "-q", "--detach", next.head); put(fx.agent, DOCS + "seven.md", "# Seven\n");
  assert.throws(() => agentPublishes(fx), code("shared-proposal-copy-elsewhere")); assert.equal(ref(fx, fx.branch), next.head);
  fs.rmSync(path.join(fx.agent, DOCS + "seven.md")); git(fx.agent, "checkout", "-q", fx.branch); git(fx.agent, "checkout", "-q", "--detach"); put(fx.agent, DOCS + "seven.md", "# Seven\n");
  assert.deepEqual(names(fx, next.head, agentPublishes(fx).head).sort(), ["seven.md", "six.md"], "a copy on no branch that is ahead goes on as before");
});

test("the agent can bring main to its copy by itself, even when main changed another project", (t) => {
  for (const way of [["merge", "-q", "--no-edit"], ["rebase", "-q"]]) {
    const fx = fixture(t); put(fx.agent, DOCS + "three.md", WRITTEN); commitAll(fx.agent); const main = teammate(fx, "team/handbook.md", "# Handbook\n");
    git(fx.agent, "fetch", "-q", "origin"); git(fx.agent, ...way, "origin/main"); const next = agentPublishes(fx, fx.head);
    assert.deepEqual(names(fx, main, next.head).sort(), ["one.md", "three.md", "two.md"]); assert.equal(listed(fx).baseRevision, main); noMerge(fx.agent, main);
    put(fx.agent, "team/handbook.md", "# Changed by the agent\n"); assert.throws(() => agentPublishes(fx), (error) => error.code === "shared-proposal-scope-violation"); assert.equal(ref(fx, fx.branch), next.head);
  }
});

for (const [how, act] of [["opening", (fx) => agentOpens(fx)], ["publishing", (fx) => agentPublishes(fx, fx.head)]]) {
  test(`${how} after a send keeps the text of main that the agent took back`, (t) => {
    for (const shape of ["committed", "not committed", "the merge is open"]) {
      const fx = fixture(t); put(fx.seed, DOCS + "team.md", "# Team\n"); mergeOpen(fx); if (shape !== "the merge is open") commitAll(fx.agent, "Merge main");
      put(fx.agent, DOCS + "other.md", "# Other\n"); fs.rmSync(path.join(fx.agent, DOCS + "team.md")); if (shape === "committed") commitAll(fx.agent, "Take it back");
      const sent = send(usual(fx)); act(fx);
      assert.equal(local(fx.agent, "other.md"), "# Other\n", shape); assert.equal(fs.existsSync(path.join(fx.agent, DOCS + "team.md")), false, shape); assert.match(local(fx.agent, "two.md"), /Accepted/);
      const next = how === "opening" ? agentPublishes(fx) : { head: ref(fx, fx.branch) };
      assert.deepEqual(names(fx, "main", next.head).sort(), ["other.md", "team.md", "three.md"], shape); assert.equal(listed(fx).baseRevision, sent.commit);
    }
  });

  test(`${how} keeps the first text that the agent put back over main, merged after the send`, (t) => {
    for (const committed of [true, false]) {
      const fx = fixture(t); send(usual(fx)); mergeOpen(fx); commitAll(fx.agent, "Merge main"); assert.match(local(fx.agent, "other.md"), /Teammate/);
      put(fx.agent, DOCS + "other.md", "# Other\n"); if (committed) commitAll(fx.agent, "Put it back"); act(fx);
      assert.equal(local(fx.agent, "other.md"), "# Other\n", String(committed)); assert.deepEqual(names(fx, "main", how === "opening" ? agentPublishes(fx).head : fx.branch).sort(), ["other.md", "three.md"], String(committed)); assert.equal(local(fx.agent, "other.md"), "# Other\n");
    }
  });

  test(`${how} after a send keeps on the disk a file that the agent committed, then ignored`, (t) => {
    for (const committed of [true, false]) {
      const fx = fixture(t), ignore = path.join(fx.base, "ignore"); put(fx.agent, DOCS + "own.md", "Mine only.\n"); commitAll(fx.agent, "Too much");
      fs.writeFileSync(ignore, "own.md\n"); git(fx.agent, "config", "core.excludesFile", ignore); git(fx.agent, "rm", "-q", "--cached", DOCS + "own.md"); if (committed) git(fx.agent, "commit", "-qm", "Not this one");
      put(fx.agent, DOCS + "three.md", WRITTEN); send(usual(fx)); act(fx);
      assert.equal(local(fx.agent, "own.md"), "Mine only.\n"); assert.equal(local(fx.agent, "three.md"), WRITTEN);
      assert.deepEqual(names(fx, "main", how === "opening" ? agentPublishes(fx).head : fx.branch), ["three.md"]); assert.equal(local(fx.agent, "own.md"), "Mine only.\n");
    }
  });
}

test("a copy that merged main follows the publication of another agent with all its work", (t) => {
  for (const late of [false, true]) {
    const fx = fixture(t), publishes = () => { const other = agentOpens(fx, {}, "b").root; known(other); put(other, DOCS + "five.md", "# Five\n"); return agentPublishes(fx, fx.head, "b").head; };
    let theirs = late ? "" : publishes(); mergeOpen(fx); put(fx.agent, DOCS + "three.md", WRITTEN); commitAll(fx.agent, "Merge main"); theirs ||= publishes();
    put(fx.agent, DOCS + "four.md", "# Four\n"); agentOpens(fx);
    assert.equal(git(fx.agent, "merge-base", theirs, "HEAD"), theirs); assert.deepEqual(status(fx.agent), ["?? four.md"]); assert.equal(local(fx.agent, "three.md"), WRITTEN); assert.match(local(fx.agent, "other.md"), /Teammate/);
    assert.equal(agentOpens(fx).head, head(fx.agent)); const next = agentPublishes(fx); assert.equal(show(fx, next.head, "three.md"), WRITTEN.trim());
    assert.deepEqual(names(fx, "main", next.head).sort(), ["five.md", "four.md", "one.md", "three.md", "two.md"]);
  }
});

test("two choices on the same passage of main go back to the agent, the same choice is not asked again", (t) => {
  for (const [theirs, asked] of [["# Three\n\nTheir choice.\n", true], [WRITTEN, false]]) {
    const fx = fixture(t), other = agentOpens(fx, {}, "b").root; known(other); mergeOpen(fx, DOCS + "three.md", "# Three\n\nTeammate.\n"); put(fx.agent, DOCS + "three.md", WRITTEN); commitAll(fx.agent, "Merge main");
    put(other, DOCS + "five.md", "# Five\n"); assert.throws(() => agentPublishes(fx, fx.head, "b"), /conflict/); put(other, DOCS + "three.md", theirs); git(other, "add", "-A"); git(other, "-c", "core.editor=true", "rebase", "--continue");
    assert.equal(agentOpens(fx, {}, "b").conflict, false, "a conflict that is solved does not stop the agent"); agentPublishes(fx, fx.head, "b");
    if (asked) {
      assert.throws(() => agentOpens(fx), (error) => { assert.equal(error.code, "shared-proposal-rebase-conflict"); assert.deepEqual(error.details.files, files(["three.md"])); return true; });
      put(fx.agent, DOCS + "three.md", WRITTEN); git(fx.agent, "add", "-A"); git(fx.agent, "-c", "core.editor=true", "rebase", "--continue");
    }
    agentOpens(fx); assert.equal(local(fx.agent, "three.md"), WRITTEN); assert.equal(local(fx.agent, "five.md"), "# Five\n"); assert.deepEqual(status(fx.agent), []);
  }
});

test("a publication that names the current head takes nothing away from a proposal the copy never had", (t) => {
  for (const moved of [false, true]) {
    const fx = fixture(t), other = agentOpens(fx, {}, "b").root; known(other); put(other, DOCS + "five.md", "# Five\n"); const theirs = agentPublishes(fx, fx.head, "b").head;
    if (moved) teammate(fx, DOCS + "other.md", "# Other\n\nTeammate.\n"); put(fx.agent, DOCS + "three.md", WRITTEN);
    assert.throws(() => agentPublishes(fx, theirs), code("shared-proposal-stale")); assert.equal(ref(fx, fx.branch), theirs); assert.equal(local(fx.agent, "three.md"), WRITTEN);
    agentOpens(fx); assert.deepEqual(names(fx, "main", agentPublishes(fx).head).sort(), ["five.md", "one.md", "three.md", "two.md"]);
  }
});

test("a session that comes back finds its work on the proposal as it is now", (t) => {
  const fx = fixture(t, { session: "work-1" }), other = agentOpens(fx, {}, "b").root; known(other); put(other, DOCS + "five.md", "# Five\n"); const theirs = agentPublishes(fx, fx.head, "b").head;
  put(fx.agent, DOCS + "three.md", WRITTEN); useHome(fx.base, "a"); const again = ensureSharedProposal(fx.project, { title: "Clarify the pricing", sessionId: "work-1" });
  assert.deepEqual([again.reused, again.root, again.branch], [true, fx.agent, fx.branch]); assert.equal(head(fx.agent), theirs); assert.deepEqual(status(fx.agent), ["M three.md"]); assert.equal(local(fx.agent, "three.md"), WRITTEN);
  assert.deepEqual(names(fx, "main", agentPublishes(fx).head).sort(), ["five.md", "one.md", "three.md", "two.md"]);
});

/** The other agent opens the proposal, writes these files and publishes. */
const otherPublishes = (fx, edits) => { const root = agentOpens(fx, {}, "b").root; known(root); for (const [name, text] of Object.entries(edits)) put(root, DOCS + name, text); return agentPublishes(fx, undefined, "b").head; };
for (const how of ["solved a conflict with", "merged"]) {
  test(`what another agent wrote does not become the work of a copy that ${how} its version`, (t) => {
    for (const end of ["taken back", "taken back on a newer main", "refused", "written again"]) {
      const fx = fixture(t, { before: (seed) => put(seed, DOCS + "extra.md", "# Extra\n") }), conflict = how !== "merged";
      put(fx.agent, DOCS + "mine.md", "# Mine\n"); if (conflict) put(fx.agent, DOCS + "three.md", WRITTEN); commitAll(fx.agent);
      otherPublishes(fx, { "extra.md": "# Extra\n\nBy b.\n", ...(conflict ? { "three.md": "# Three\n\nBy b.\n" } : {}) });
      if (conflict) { assert.throws(() => agentOpens(fx), /Proposal rebase conflict/); put(fx.agent, DOCS + "three.md", "# Three\n\nBoth.\n"); git(fx.agent, "add", "-A"); git(fx.agent, "-c", "core.editor=true", "rebase", "--continue"); }
      else { git(fx.agent, "fetch", "-q", "origin"); git(fx.agent, "merge", "-q", "--no-edit", "origin/" + fx.branch); }
      if (end === "taken back on a newer main") teammate(fx, DOCS + "other.md", "# Other\n\nTeammate.\n");
      const next = otherPublishes(fx, end === "refused" ? { "six.md": "# Six\n" } : { "extra.md": end === "written again" ? "# Extra\n\nBy b, better.\n" : "# Extra\n" });
      if (end === "refused") { const room = open({ ...fx, head: next }); decide(room, "accept", ["one.md"]); decide(room, "reject", ["extra.md"]); send(room); }
      agentOpens(fx); const extra = end === "written again" ? "# Extra\n\nBy b, better.\n" : "# Extra\n"; assert.equal(local(fx.agent, "extra.md"), extra, end);
      assert.equal(local(fx.agent, "mine.md"), "# Mine\n"); if (conflict) assert.equal(local(fx.agent, "three.md"), "# Three\n\nBoth.\n");
      const files = names(fx, "main", agentPublishes(fx).head); assert.equal(files.includes("extra.md"), end === "written again", end); assert.ok(files.includes("mine.md"), end);
    }
  });
}

test("a copy moved back before its own version waits for the agent, and its corrections stay", (t) => {
  for (const reset of ["--soft", "--mixed"]) for (const moved of [false, true]) {
    const fx = fixture(t); put(fx.agent, DOCS + "two.md", "# Two\n\nWrong.\n"); put(fx.agent, DOCS + "four.md", "# Four\n"); const mine = agentPublishes(fx).head;
    git(fx.agent, "reset", "-q", reset, fx.head); if (moved) otherPublishes(fx, { "five.md": "# Five\n" });
    put(fx.agent, DOCS + "two.md", "# Two\n\nProposed.\n"); put(fx.agent, DOCS + "three.md", WRITTEN); fs.rmSync(path.join(fx.agent, DOCS + "four.md"));
    let command = ""; const waits = (error) => { code("shared-proposal-copy-moved-back")(error); command = /Run (git reset \S+ \S+) there/.exec(error.message)[1]; return true; }, before = refs(fx);
    assert.throws(() => agentOpens(fx), waits); if (!moved) assert.throws(() => agentPublishes(fx), waits);
    assert.equal(head(fx.agent), fx.head); assert.equal(refs(fx), before); assert.ok(command.endsWith(mine)); execFileSync("sh", ["-c", command], { cwd: fx.agent });
    assert.deepEqual(status(fx.agent), ["D four.md", "M three.md", "M two.md"]); agentOpens(fx);
    assert.equal(local(fx.agent, "two.md"), "# Two\n\nProposed.\n"); assert.equal(fs.existsSync(path.join(fx.agent, DOCS + "four.md")), false);
    const next = agentPublishes(fx).head; assert.match(show(fx, next, "two.md"), /Proposed/); assert.deepEqual(names(fx, "main", next).sort(), [...(moved ? ["five.md"] : []), "one.md", "three.md", "two.md"]);
  }
});

test("work written on another branch of the copy is not told to move onto the version", (t) => {
  const fx = fixture(t); git(fx.agent, "checkout", "-q", "-b", "trial", "origin/main"); put(fx.agent, DOCS + "mine.md", "# Mine\n");
  for (const act of [() => agentOpens(fx), () => agentPublishes(fx)]) assert.throws(act, (error) => { code("shared-proposal-copy-elsewhere")(error); assert.doesNotMatch(error.message, /git reset/); return true; });
  assert.equal(local(fx.agent, "mine.md"), "# Mine\n"); assert.equal(ref(fx, fx.branch), fx.head);
});

test("a copy moved back does not take a version out when the shared main moved", (t) => {
  for (const [reset, commits] of [["--hard", false], ["--hard", true], ["--soft", true]]) {
    const fx = fixture(t), theirs = otherPublishes(fx, { "five.md": "# Five\n" }); agentOpens(fx); assert.equal(head(fx.agent), theirs);
    git(fx.agent, "reset", "-q", reset, "HEAD~1"); if (reset === "--soft") git(fx.agent, "rm", "-qf", DOCS + "five.md"); put(fx.agent, DOCS + "mine.md", "# Mine\n"); if (commits) commitAll(fx.agent); teammate(fx, DOCS + "other.md", "# Other\n\nTeammate.\n");
    const before = head(fx.agent), all = refs(fx); assert.throws(() => agentPublishes(fx), /moved-back|git reset --quiet|no longer descends/); assert.equal(head(fx.agent), before); assert.equal(refs(fx), all);
    assert.equal(local(fx.agent, "mine.md"), "# Mine\n"); assert.ok(names(fx, "main", ref(fx, fx.branch)).includes("five.md"));
  }
});

test("a version merged by hand is followed when Git no longer lists the version of the copy", (t) => {
  const fx = fixture(t, { before: (seed) => put(seed, DOCS + "extra.md", "# Extra\n") }); put(fx.agent, DOCS + "mine.md", "# Mine\n"); commitAll(fx.agent);
  git(fx.agent, "update-ref", "-d", "refs/remotes/origin/" + fx.branch); otherPublishes(fx, { "extra.md": "# Extra\n\nBy b.\n" });
  git(fx.agent, "fetch", "-q", "origin"); git(fx.agent, "merge", "-q", "--no-edit", "origin/" + fx.branch); otherPublishes(fx, { "extra.md": "# Extra\n" });
  agentOpens(fx); assert.equal(local(fx.agent, "extra.md"), "# Extra\n"); assert.equal(local(fx.agent, "mine.md"), "# Mine\n");
  const files = names(fx, "main", agentPublishes(fx).head); assert.ok(files.includes("mine.md")); assert.equal(files.includes("extra.md"), false);
});

test("a rebase that no conflict explains is given up, not continued", (t) => {
  const fx = fixture(t); put(fx.agent, DOCS + "three.md", WRITTEN); commitAll(fx.agent); git(fx.agent, "-c", "sequence.editor=echo break >", "rebase", "-q", "-i", "HEAD~1");
  let command = ""; const givenUp = (error) => { assert.doesNotMatch(error.message, /--continue/); command = /run (git rebase --abort) in/.exec(error.message)[1]; return true; };
  assert.throws(() => agentPublishes(fx), givenUp); const theirs = otherPublishes(fx, { "five.md": "# Five\n" }); assert.throws(() => agentOpens(fx), givenUp);
  execFileSync("sh", ["-c", command], { cwd: fx.agent, stdio: "ignore" }); agentOpens(fx); assert.deepEqual(names({ remote: fx.agent }, theirs, "HEAD"), ["three.md"]); assert.equal(local(fx.agent, "three.md"), WRITTEN);

  // Context Room started this one, to follow the shared main, and Git could not write a commit.
  agentPublishes(fx); put(fx.agent, DOCS + "four.md", "# Four\n"); commitAll(fx.agent); teammate(fx, DOCS + "other.md", "# Other\n\nTeammate.\n");
  git(fx.agent, "config", "gpg.program", "false"); git(fx.agent, "config", "commit.gpgsign", "true"); assert.throws(() => agentPublishes(fx), /rebase conflict: .*rebas/i); git(fx.agent, "config", "--unset", "commit.gpgsign");
  assert.throws(() => agentPublishes(fx), givenUp); execFileSync("sh", ["-c", command], { cwd: fx.agent, stdio: "ignore" });
  assert.deepEqual(names(fx, "main", agentPublishes(fx).head).sort(), ["five.md", "four.md", "one.md", "three.md", "two.md"]); assert.equal(local(fx.agent, "other.md"), "# Other\n\nTeammate.\n");
});

test("a rebase to give up says that files not committed there are erased", (t) => {
  const fx = fixture(t); put(fx.agent, DOCS + "three.md", WRITTEN); commitAll(fx.agent); git(fx.agent, "-c", "sequence.editor=echo break >", "rebase", "-q", "-i", "HEAD~1");
  put(fx.agent, DOCS + "new.md", "# New\n"); assert.throws(() => agentPublishes(fx), (error) => { assert.doesNotMatch(error.message, /erases/, "Git keeps a file it does not know"); return true; });
  put(fx.agent, DOCS + "one.md", "# One\n\nWritten during the rebase.\n");
  assert.throws(() => agentPublishes(fx), /git rebase --abort erases them: first copy elsewhere/); otherPublishes(fx, { "five.md": "# Five\n" }); assert.throws(() => agentOpens(fx), /git rebase --abort erases them: first copy elsewhere/);
  assert.equal(local(fx.agent, "one.md"), "# One\n\nWritten during the rebase.\n");
});

test("a folder deleted by hand loses no commit", (t) => {
  const fx = fixture(t); git(fx.agent, "checkout", "-q", "--detach"); put(fx.agent, DOCS + "three.md", WRITTEN); commitAll(fx.agent); const mine = head(fx.agent); fs.rmSync(fx.agent, { recursive: true, force: true });
  let command = ""; assert.throws(() => agentOpens(fx), (error) => { code("shared-proposal-copy-deleted")(error); command = /Run (git .*), then open/.exec(error.message)[1]; return true; });
  execFileSync("sh", ["-c", command]); assert.equal(agentOpens(fx).root, fx.agent); assert.equal(head(fx.agent), fx.head); assert.equal(git(fx.agent, "rev-parse", "my-work-" + mine.slice(0, 8)), mine);

  put(fx.agent, DOCS + "three.md", WRITTEN); commitAll(fx.agent); const other = agentOpens(fx, {}, "b").root; known(other); put(other, DOCS + "five.md", "# Five\n"); agentPublishes(fx, fx.head, "b");
  fs.rmSync(fx.agent, { recursive: true, force: true }); agentOpens(fx);
  assert.equal(local(fx.agent, "three.md"), WRITTEN); assert.equal(local(fx.agent, "five.md"), "# Five\n"); assert.deepEqual(names(fx, "main", agentPublishes(fx).head).sort(), ["five.md", "one.md", "three.md", "two.md"]);
});

test("a copy whose history was written again gets commands that keep its work", (t) => {
  const fx = fixture(t); put(fx.agent, DOCS + "three.md", WRITTEN); git(fx.agent, "commit", "-qa", "--amend", "--no-edit"); put(fx.agent, DOCS + "four.md", "# Four\n");
  const other = agentOpens(fx, {}, "b").root; known(other); put(other, DOCS + "five.md", "# Five\n"); agentPublishes(fx, fx.head, "b");
  const before = head(fx.agent); let said = ""; assert.throws(() => agentOpens(fx), (error) => { assert.match(error.message, /diverges/); said = error.message; return true; }); assert.equal(head(fx.agent), before); assert.deepEqual(status(fx.agent), ["?? four.md"]);
  const [, branch, checkout] = /run (git branch \S+) and (git checkout .*?)\. Open/.exec(said); commitAll(fx.agent); for (const command of [branch, checkout]) execFileSync("sh", ["-c", command], { cwd: fx.agent, stdio: "ignore" }); agentOpens(fx);
  git(fx.agent, "checkout", "-q", branch.split(" ").at(-1), "--", DOCS + "three.md", DOCS + "four.md"); assert.deepEqual(names(fx, "main", agentPublishes(fx).head).sort(), ["five.md", "four.md", "one.md", "three.md", "two.md"]);
});

test("each refusal gives commands that keep the work", (t) => {
  const fx = fixture(t), other = agentOpens(fx, {}, "b").root; known(other); put(other, DOCS + "five.md", "# Five\n"); const next = agentPublishes(fx, fx.head, "b");
  put(fx.agent, DOCS + "three.md", WRITTEN); put(fx.agent, DOCS + "four.md", "# Four\n");
  agentOpens(fx); assert.equal(head(fx.agent), next.head); assert.deepEqual(status(fx.agent), ["?? four.md", "M three.md"]); assert.equal(local(fx.agent, "three.md"), WRITTEN);

  fs.rmSync(fx.agent, { recursive: true, force: true }); const again = agentOpens(fx); assert.equal(again.root, fx.agent, "a folder deleted by hand is made again"); assert.equal(head(fx.agent), next.head);

  const sent = send(usual({ ...fx, head: next.head })); put(fx.agent, DOCS + "three.md", WRITTEN);
  git(fx.seed, "pull", "-q", "origin", "main"); git(fx.seed, "commit", "-q", "--amend", "-m", git(fx.seed, "log", "-1", "--format=%B") + "\nReviewed-By: someone"); git(fx.seed, "push", "-q", "--force", "origin", "main");
  for (const act of [() => agentOpens(fx), () => agentPublishes(fx, next.head)]) assert.throws(act, (error) => { code("shared-proposal-sent-part-missing")(error); assert.ok(error.message.includes(sent.commit.slice(0, 12))); return true; });
  assert.equal(head(fx.agent), next.head); assert.equal(local(fx.agent, "three.md"), WRITTEN);
});

test("a name that changes only the case of its letters is refused where the disk cannot hold both", (t) => {
  const fx = fixture(t, { change: (root) => git(root, "mv", DOCS + "guide.md", DOCS + "Guide.md") });
  git(fx.agent, "config", "core.ignorecase", "true");
  assert.throws(() => open(fx), (error) => { code("shared-proposal-case-only-rename")(error); assert.ok(error.message.includes("guide.md") && error.message.includes("Guide.md"), error.message); return true; });
});

/** A second proposal of the same project, by someone else. */
function another(fx, change, { branch = "proposal/demo/another", title = "Another subject", home = "z" } = {}) {
  useHome(fx.base, home); const project = path.join(fx.base, "project-" + home);
  if (!fs.existsSync(project)) { fs.mkdirSync(project); initializeContextRoomProject(project, { title: "Demo", allowedPaths: ["README.md"], watchAllow: [] }); connectSharedContext(project, { repository: fx.remote, projectId: "demo" }); }
  const made = createSharedProposal(project, { title, description: "Why.", branch }); known(made.root); change(made.root);
  return { project, made, branch, publish: () => { useHome(fx.base, home); return publishSharedProposal(project, { proposal: branch, title, description: "Why." }); } };
}
const named = (notice) => notice.map((item) => item.path);

test("an agent that opens a proposal hears what already waits in the others", (t) => {
  const fx = fixture(t), other = another(fx, (root) => { put(root, DOCS + "two.md", "# Two\n\nSaid otherwise.\n"); fs.rmSync(path.join(root, DOCS + "old.md")); });
  const [first] = other.made.alsoPending;
  assert.deepEqual(named(other.made.alsoPending).sort(), files(["one.md", "three.md", "two.md"]));
  assert.deepEqual({ ...first, path: "" }, { path: "", proposal: fx.branch, title: "Clarify the pricing", author: process.env.GIT_AUTHOR_NAME || "Review Test", updatedAt: first.updatedAt }); assert.ok(Date.parse(first.updatedAt));
  assert.deepEqual(agentOpens(fx).alsoPending, []); // The other one is not published: nothing waits there.
  other.publish(); teammate(fx, DOCS + "other.md", "# Other\n\nMain moved.\n");
  assert.deepEqual(named(agentOpens(fx).alsoPending), files(["old.md", "two.md"]));
  // The notice is read each time: the registry keeps no copy of it.
  const kept = ["a", "z"].flatMap((home) => fs.readdirSync(path.join(fx.base, home), { recursive: true }).map((name) => path.join(fx.base, home, name))).filter((name) => /registry|proposals\.json$/.test(path.basename(name)) && fs.statSync(name).isFile());
  assert.ok(kept.length); for (const name of kept) assert.equal(fs.readFileSync(name, "utf8").includes("alsoPending"), false, name);
});

test("a publication names only the files that both proposals change, and is never refused for it", (t) => {
  const fx = fixture(t), other = another(fx, (root) => { put(root, DOCS + "two.md", "# Two\n\nSaid otherwise.\n"); put(root, DOCS + "guide.md", "# Guide\n\nShort.\n"); });
  const published = other.publish();
  assert.deepEqual(published.files, files(["guide.md", "two.md"])); assert.deepEqual(named(published.alsoPending), files(["two.md"])); assert.equal(published.alsoPending[0].proposal, fx.branch);
  assert.equal(ref(fx, other.branch), published.head);
  // What was sent or refused does not wait any more: only the rest is named.
  const sent = send(usual(fx)); assert.equal(sent.partial.head, ref(fx, fx.branch));
  put(other.made.root, DOCS + "three.md", "# Three\n\nSaid otherwise too.\n");
  assert.deepEqual(named(other.publish().alsoPending), files(["three.md"]));
});

test("a file renamed elsewhere is named to the agent that edits it", (t) => {
  const fx = fixture(t, { change: (root) => fs.renameSync(path.join(root, DOCS + "guide.md"), path.join(root, DOCS + "manual.md")) });
  const other = another(fx, (root) => put(root, DOCS + "guide.md", "# Guide\n\nOne.\n\nTwo.\n\nThree.\n\nFive.\n"));
  assert.deepEqual(named(other.publish().alsoPending), files(["guide.md"]));
});

test("another project, or a proposal that is finished, is not named", (t) => {
  const fx = fixture(t, { before: (seed) => put(seed, "projects.json", JSON.stringify({ version: 1, projects: [{ id: "demo", title: "Demo" }, { id: "side", title: "Side" }] }, null, 2) + "\n") || put(seed, "projects/side/docs/one.md", "# One\n") });
  useHome(fx.base, "s"); const project = path.join(fx.base, "side"); fs.mkdirSync(project);
  initializeContextRoomProject(project, { title: "Side", allowedPaths: ["README.md"], watchAllow: [] }); connectSharedContext(project, { repository: fx.remote, projectId: "side" });
  assert.deepEqual(createSharedProposal(project, { title: "Side subject", description: "Why.", branch: "proposal/side/subject" }).alsoPending, []);
  const room = open(fx); decide(room, "accept", ["one.md", "two.md", "three.md"]); useHome(fx.base, "a"); acceptSharedReview(room.root, { message: "Send" });
  assert.deepEqual(another(fx, () => {}).made.alsoPending, []);
});
