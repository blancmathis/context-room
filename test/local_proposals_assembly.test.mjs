import "../src/test_homes.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { spawnSync } from "node:child_process";
import {
  beginLocalProposal, currentLocalProposals, decideLocalProposalFile, inspectLocalProposal, listLocalProposals, listSetAsideLocalProposalFiles,
  pendingLocalProposalFiles, readLocalProposalFile, rebaseLocalProposalFile, restoreLocalProposalFile, setAsideLocalProposalFiles,
  submitLocalProposal, withdrawLocalProposalFiles,
} from "../src/local_proposals.mjs";
import { createLocalDocumentationProposal, createMemoryServer, initializeContextRoomProject, readDocReviewState, readLocalAttentionForRoots,
  reviewLocalDocumentationProposal, submitLocalDocumentationProposal, writeDocReviewDecision } from "../src/context_room.mjs";
import { CLI_COMMAND_REGISTRY } from "../src/cli_registry.mjs";

const TEXT = "# Guide\n\nFirst passage.\n\nMiddle, long enough\nto keep both\nends apart.\n\nLast passage.\n";
const FILES = { "docs/a.md": TEXT, "docs/b.md": "accepted B\n", "docs/data.json": '{\n  "one": 1,\n  "two": 2,\n  "three": 3,\n  "four": 4,\n  "five": 5\n}\n',
  "docs/image.png": Buffer.from([0, 255, 137, 80]) };

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "context-room-assembly-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "docs"));
  // The mode a proposal expects, whatever the umask of the machine.
  for (const [rel, content] of Object.entries(FILES)) { fs.writeFileSync(path.join(root, rel), content); fs.chmodSync(path.join(root, rel), 0o644); }
  const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
  const begin = (title) => beginLocalProposal(root, { title, allowedPaths: ["docs/"],
    files: Object.keys(FILES).filter((rel) => fs.existsSync(path.join(root, rel))).map((rel) => ({ path: rel, content: fs.readFileSync(path.join(root, rel)) })) });
  const put = (proposal, rel, content) => content === null ? fs.unlinkSync(path.join(proposal.editRoot, rel)) : fs.writeFileSync(path.join(proposal.editRoot, rel), content);
  const copy = (proposal, rel) => fs.readFileSync(path.join(proposal.editRoot, rel), "utf8");
  // One agent: opens a change, writes its files, submits it.
  const agent = (title, files) => {
    const proposal = begin(title);
    for (const [rel, content] of Object.entries(files)) put(proposal, rel, content);
    return submitLocalProposal(root, proposal.id);
  };
  const recordPath = (id) => path.join(root, ".context-room/local-proposals/proposals", id + ".json");
  const record = (id) => JSON.parse(fs.readFileSync(recordPath(id), "utf8"));
  const rewrite = (id, change) => { const value = record(id); change(value); fs.writeFileSync(recordPath(id), JSON.stringify(value, null, 2)); };
  // Two changes submitted before files were assembled: both hold the same file.
  const duplicates = (one, two) => {
    const older = agent("Older", one);
    rewrite(older.id, (value) => { value.status = "editing"; });
    const newer = agent("Newer", two);
    rewrite(older.id, (value) => { value.status = "submitted"; value.submittedAt = "2026-01-01T00:00:00.000Z"; });
    return { older: inspectLocalProposal(root, older.id), newer };
  };
  const decide = (proposal, rel, decision = "accepted") => decideLocalProposalFile(root, proposal.id, { path: rel, decision, expectedRevision: proposal.submittedRevision });
  return { root, read, begin, put, copy, agent, record, recordPath, rewrite, duplicates, decide };
}

const paths = (proposal) => proposal.changes.map((change) => change.path);
const caught = (operation) => { try { operation(); } catch (error) { return error; } return assert.fail("expected a refusal"); };
const first = (text) => TEXT.replace("First passage.", text), last = (text) => TEXT.replace("Last passage.", text);

// Everything except the reception a refusal keeps on the refused change, and the copies it gives to read.
function snapshot(root, except = "") {
  const files = {};
  const walk = (folder) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const target = path.join(folder, entry.name), rel = path.relative(root, target);
      if (/local-proposals\/(incoming|objects|mutation\.lock)/.test(rel) || rel.endsWith(`proposals/${except}.json`)) continue;
      if (entry.isDirectory()) walk(target); else files[rel] = fs.readFileSync(target).toString("base64");
    }
  };
  walk(root);
  return files;
}

test("two agents on different files: both changes wait side by side", (t) => {
  const { root, agent } = fixture(t);
  const one = agent("One", { "docs/a.md": first("One.") }), two = agent("Two", { "docs/b.md": "two\n" });
  assert.deepEqual(two.assembly, { assembled: [], replaced: [], sameVersion: [] });
  assert.deepEqual(pendingLocalProposalFiles(root).map((entry) => [entry.path, entry.change, entry.title]), [["docs/a.md", one.id, "One"], ["docs/b.md", two.id, "Two"]]);
  assert.deepEqual(listSetAsideLocalProposalFiles(root), []);
});

test("different passages of one file are assembled in the last change, in its copy too", (t) => {
  const { root, agent, copy, decide, read } = fixture(t);
  const one = agent("One", { "docs/a.md": first("One."), "docs/b.md": "one\n" });
  const two = agent("Two", { "docs/a.md": last("Two.") });
  const both = first("One.").replace("Last passage.", "Two.");
  assert.equal(readLocalProposalFile(root, two.id, "docs/a.md").afterBytes.toString(), both);
  assert.equal(copy(two, "docs/a.md"), both);
  assert.deepEqual(two.assembled, { "docs/a.md": [{ change: one.id, title: "One" }] });
  assert.deepEqual(two.assembly.assembled, [{ path: "docs/a.md", change: one.id, title: "One" }]);
  const before = inspectLocalProposal(root, one.id);
  assert.deepEqual([before.status, paths(before)], ["submitted", ["docs/b.md"]]);
  const { at, ...entry } = before.setAside["docs/a.md"];
  assert.ok(at);
  assert.deepEqual(entry, { by: "agent", reason: "assembled", into: two.id, revision: one.submittedRevision });
  const error = caught(() => decide(one, "docs/a.md"));
  assert.deepEqual([error.code, error.statusCode, error.details.into], ["local_proposal_newer_version", 409, two.id]);
  assert.equal(caught(() => readLocalProposalFile(root, one.id, "docs/a.md")).code, "local_proposal_newer_version");
  assert.equal(caught(() => rebaseLocalProposalFile(root, one.id, { path: "docs/a.md", expectedRevision: one.submittedRevision })).code, "local_proposal_newer_version");
  // The other file of the first change is still decided on the revision that was read.
  assert.equal(decide(one, "docs/b.md").status, "accepted");
  assert.equal(decide(two, "docs/a.md").status, "accepted");
  assert.equal(read("docs/a.md"), both);
});

test("a third agent assembles the two others; the older versions name the change that holds them now", (t) => {
  const { root, agent, decide } = fixture(t);
  const one = agent("One", { "docs/a.md": first("One.") });
  const two = agent("Two", { "docs/a.md": last("Two.") });
  const three = agent("Three", { "docs/a.md": TEXT.replace("to keep both", "to keep all three") });
  assert.deepEqual(three.assembled["docs/a.md"].map((entry) => entry.change).sort(), [one.id, two.id].sort());
  assert.equal(inspectLocalProposal(root, one.id).status, "set-aside");
  assert.equal(caught(() => decide(one, "docs/a.md")).details.into, three.id);
  assert.deepEqual(pendingLocalProposalFiles(root).map((entry) => entry.change), [three.id]);
});

test("an agent whose text is already inside another change continues from it", (t) => {
  const { root, begin, put, agent } = fixture(t);
  const one = begin("One");
  put(one, "docs/a.md", first("One."));
  put(one, "docs/b.md", "one\n");
  submitLocalProposal(root, one.id);
  const two = agent("Two", { "docs/a.md": last("Two.") });
  // The unchanged file stays where it went; only a new version of it comes back.
  put(one, "docs/b.md", "one again\n");
  assert.deepEqual(paths(submitLocalProposal(root, one.id)), ["docs/b.md"]);
  put(one, "docs/a.md", first("One, second version."));
  const again = submitLocalProposal(root, one.id);
  assert.equal(readLocalProposalFile(root, one.id, "docs/a.md").afterBytes.toString(), first("One, second version.").replace("Last passage.", "Two."));
  assert.deepEqual(again.assembled["docs/a.md"].map((entry) => entry.change), [two.id]);
  assert.equal(inspectLocalProposal(root, two.id).status, "set-aside");
});

test("the same version, or a deletion on both sides, needs no choice", (t) => {
  const { root, agent } = fixture(t);
  const one = agent("One", { "docs/a.md": first("Same."), "docs/b.md": null });
  const two = agent("Two", { "docs/a.md": first("Same."), "docs/b.md": null });
  assert.deepEqual(two.assembly.sameVersion.map((entry) => entry.path), ["docs/a.md", "docs/b.md"]);
  assert.equal(two.assembled, undefined);
  const before = inspectLocalProposal(root, one.id);
  assert.deepEqual([before.status, before.setAside["docs/a.md"].reason, before.setAside["docs/b.md"].reason], ["set-aside", "same-version", "same-version"]);
});

test("a JSON file is assembled only when the result is still JSON", (t) => {
  const { root, agent, begin, put } = fixture(t);
  const json = FILES["docs/data.json"];
  agent("One", { "docs/data.json": json.replace('"one": 1', '"one": 10') });
  const two = agent("Two", { "docs/data.json": json.replace('"five": 5', '"five": 50') });
  assert.deepEqual(JSON.parse(readLocalProposalFile(root, two.id, "docs/data.json").afterBytes), { one: 10, two: 2, three: 3, four: 4, five: 50 });
  // Each text is valid JSON; the lines assembled alone are not (a comma is missing).
  const lines = '{\n  "a": 1\n\n\n\n\n}\n';
  agent("Three", { "docs/new.json": lines });
  const four = begin("Four");
  put(four, "docs/new.json", '{\n  "b": 1\n}\n');
  assert.equal(caught(() => submitLocalProposal(root, four.id)).details.conflicts[0].kind, "created");
});

test("a merge that breaks JSON goes back to the agent", (t) => {
  const { root, agent, begin, put } = fixture(t);
  const object = '{\n  "list": [\n\n\n\n    1\n\n\n\n  ]\n}\n';
  const seeded = agent("Seed", { "docs/data.json": object });
  decideLocalProposalFile(root, seeded.id, { path: "docs/data.json", decision: "accepted", expectedRevision: seeded.submittedRevision });
  agent("One", { "docs/data.json": object.replace("[\n", "[\n    0,\n") });
  const two = begin("Two");
  // One keeps the last element, two removes it: the comma of one has nothing after it.
  put(two, "docs/data.json", object.replace("    1\n", "\n"));
  const error = caught(() => submitLocalProposal(root, two.id));
  assert.deepEqual([error.code, error.details.conflicts[0].kind], ["local_proposal_same_passage", "passage"]);
});

for (const [kind, one, two] of [
  ["passage", { "docs/a.md": first("One.") }, { "docs/a.md": first("Two.") }],
  ["binary", { "docs/image.png": Buffer.from([0, 1]) }, { "docs/image.png": Buffer.from([0, 2]) }],
  ["deleted", { "docs/a.md": null }, { "docs/a.md": first("Two.") }],
  ["deleted", { "docs/a.md": first("One.") }, { "docs/a.md": null }],
  ["created", { "docs/new.md": "one\n" }, { "docs/new.md": "two\n" }],
]) test(`refusal "${kind}" (${one[Object.keys(one)[0]] === null ? "their deletion" : two[Object.keys(two)[0]] === null ? "my deletion" : "two versions"}) changes nothing and gives the other version`, (t) => {
  const { root, agent, begin, put, record } = fixture(t);
  const [rel] = Object.keys(one);
  const other = agent("One", one), mine = begin("Two");
  for (const [file, content] of Object.entries({ ...two, "docs/b.md": "mine\n" })) put(mine, file, content);
  const before = snapshot(root, mine.id), own = record(mine.id);
  const error = caught(() => submitLocalProposal(root, mine.id));
  assert.deepEqual([error.code, error.statusCode], ["local_proposal_same_passage", 409]);
  const [conflict] = error.details.conflicts;
  assert.equal(error.details.conflicts.length, 1);
  assert.deepEqual([conflict.path, conflict.kind, conflict.other], [rel, kind, { change: other.id, title: "One", submittedAt: other.submittedAt }]);
  assert.match(error.message, /Nothing was submitted/);
  assert.ok(error.message.includes(other.id) && error.message.includes(mine.editRoot) && error.message.includes("--replaces"));
  if (one[rel] === null) assert.equal(conflict.otherFile, null);
  else {
    assert.ok(path.isAbsolute(conflict.otherFile) && !conflict.otherFile.startsWith(mine.editRoot));
    assert.ok(error.message.includes(conflict.otherFile));
    assert.deepEqual(fs.readFileSync(conflict.otherFile), Buffer.from(one[rel]));
  }
  assert.deepEqual(snapshot(root, mine.id), before);
  const { received, refused, ...kept } = record(mine.id);
  assert.deepEqual(kept, own);
  assert.deepEqual([Object.keys(received), Object.keys(refused)], [[rel], [rel]]);
  // The same submission meets the same refusal: nothing is replaced in silence.
  assert.equal(caught(() => submitLocalProposal(root, mine.id)).code, "local_proposal_same_passage");
  // Saying that it is intended is enough, now that the other version was received.
  const replaced = submitLocalProposal(root, mine.id, { replaces: [rel] });
  assert.deepEqual(replaced.assembly.replaced, [{ path: rel, change: other.id, title: "One" }]);
  assert.equal(inspectLocalProposal(root, other.id).setAside[rel].reason, "replaced");
  assert.equal(record(mine.id).received, undefined);
  assert.equal(fs.existsSync(path.join(root, ".context-room/local-proposals/incoming", mine.id)), false);
});

test("two different starting versions: nothing is guessed", (t) => {
  const { root, agent, begin, put, read } = fixture(t);
  const late = begin("Started before");
  fs.writeFileSync(path.join(root, "docs/a.md"), read("docs/a.md").replace("Middle", "Center"));
  agent("Started after", { "docs/a.md": read("docs/a.md").replace("First passage.", "New.") });
  put(late, "docs/a.md", last("Late."));
  assert.equal(caught(() => submitLocalProposal(root, late.id)).details.conflicts[0].kind, "base");
});

test("a retry after reception takes the place of the version received; a version that moved since is assembled", (t) => {
  const { root, agent, begin, put } = fixture(t);
  const one = begin("One");
  put(one, "docs/a.md", first("One."));
  submitLocalProposal(root, one.id);
  const two = begin("Two");
  put(two, "docs/a.md", first("Two."));
  caught(() => submitLocalProposal(root, two.id));
  put(two, "docs/a.md", first("One and two."));
  // The first agent goes on in another passage while the second one works from what it received.
  put(one, "docs/a.md", first("One.").replace("Last passage.", "One goes on."));
  submitLocalProposal(root, one.id);
  const done = submitLocalProposal(root, two.id);
  assert.equal(readLocalProposalFile(root, two.id, "docs/a.md").afterBytes.toString(), first("One and two.").replace("Last passage.", "One goes on."));
  assert.equal(done.assembly.assembled.length, 1);
  const three = begin("Three");
  put(three, "docs/a.md", first("Three."));
  caught(() => submitLocalProposal(root, three.id));
  put(three, "docs/a.md", first("One, two and three."));
  assert.equal(submitLocalProposal(root, three.id).assembly.replaced.length, 1);
  assert.equal(inspectLocalProposal(root, two.id).setAside["docs/a.md"].reason, "replaced");
});

test("--replaces without a reception never replaces in silence, and names only files of the change", (t) => {
  const { root, agent, begin, put } = fixture(t);
  agent("One", { "docs/a.md": first("One.") });
  const two = begin("Two");
  put(two, "docs/a.md", first("Two."));
  assert.equal(caught(() => submitLocalProposal(root, two.id, { replaces: ["docs/a.md"] })).code, "local_proposal_same_passage");
  assert.equal(caught(() => submitLocalProposal(root, two.id, { replaces: ["docs/b.md"] })).code, "local_proposal_change");
  assert.equal(submitLocalProposal(root, two.id, { replaces: ["docs/a.md"] }).assembly.replaced.length, 1);
});

test("withdraw: undecided files only, with a reason; only a human puts them back", (t) => {
  const { root, agent, decide } = fixture(t);
  const one = agent("One", { "docs/a.md": first("One."), "docs/b.md": "one\n" }), two = agent("Two", { "docs/new.md": "two\n" });
  assert.equal(caught(() => withdrawLocalProposalFiles(root, one.id, { paths: ["docs/a.md"] })).code, "local_proposal_reason");
  assert.equal(caught(() => withdrawLocalProposalFiles(root, one.id, { reason: "x", into: one.id })).code, "local_proposal_missing");
  const withdrawn = withdrawLocalProposalFiles(root, one.id, { paths: ["docs/a.md"], reason: "Two says it", into: two.id });
  assert.deepEqual([withdrawn.status, withdrawn.withdrawn, paths(withdrawn)], ["submitted", ["docs/a.md"], ["docs/b.md"]]);
  assert.deepEqual(listSetAsideLocalProposalFiles(root).map(({ at, ...entry }) => entry),
    [{ change: one.id, title: "One", path: "docs/a.md", by: "agent", reason: "withdrawn", into: two.id, note: "Two says it" }]);
  decide(one, "docs/b.md");
  assert.equal(caught(() => withdrawLocalProposalFiles(root, one.id, { paths: ["docs/b.md"], reason: "late" })).code, "local_proposal_closed");
  assert.equal(inspectLocalProposal(root, one.id).status, "accepted");
  assert.equal(withdrawLocalProposalFiles(root, two.id, { reason: "all" }).status, "set-aside");
  // Submitting the same bytes again is not a way to put a file back.
  assert.equal(caught(() => submitLocalProposal(root, two.id)).code, "local_proposal_closed");
  assert.equal(caught(() => decide(two, "docs/new.md")).code, "local_proposal_newer_version");
  assert.deepEqual(pendingLocalProposalFiles(root), []);
});

test("a human sets files aside and puts them back, unless the file waits elsewhere", (t) => {
  const { root, agent, decide, read } = fixture(t);
  const one = agent("One", { "docs/a.md": first("One.") });
  assert.equal(caught(() => setAsideLocalProposalFiles(root, one.id, { paths: ["docs/a.md"], expectedRevision: "old" })).code, "local_proposal_stale");
  assert.equal(setAsideLocalProposalFiles(root, one.id, { paths: ["docs/a.md"], expectedRevision: one.submittedRevision }).status, "set-aside");
  const two = agent("Two", { "docs/a.md": first("Two.") });
  const error = caught(() => restoreLocalProposalFile(root, one.id, { path: "docs/a.md" }));
  assert.deepEqual([error.code, error.statusCode, error.details.change], ["local_proposal_pending_elsewhere", 409, two.id]);
  setAsideLocalProposalFiles(root, two.id, { paths: ["docs/a.md"], expectedRevision: two.submittedRevision });
  const back = restoreLocalProposalFile(root, one.id, { path: "docs/a.md" });
  assert.deepEqual([back.status, back.setAside, paths(back)], ["submitted", undefined, ["docs/a.md"]]);
  assert.equal(caught(() => restoreLocalProposalFile(root, one.id, { path: "docs/a.md" })).code, "local_proposal_change");
  assert.equal(decide(one, "docs/a.md").status, "accepted");
  assert.equal(read("docs/a.md"), first("One."));
});

for (const decision of ["accepted", "rejected"]) test(`older duplicates: only the newest counts, and "${decision}" sets the older one aside`, (t) => {
  const { root, duplicates, decide } = fixture(t);
  const { older, newer } = duplicates({ "docs/a.md": first("Older."), "docs/b.md": "older\n" }, { "docs/a.md": first("Newer.") });
  // A record written before this work has none of the new fields, and reads as it always did.
  assert.deepEqual([older.setAside, older.assembled, paths(older)], [undefined, undefined, ["docs/a.md", "docs/b.md"]]);
  assert.deepEqual(pendingLocalProposalFiles(root).map((entry) => [entry.path, entry.change]), [["docs/a.md", newer.id], ["docs/b.md", older.id]]);
  assert.deepEqual(currentLocalProposals(listLocalProposals(root)).map((entry) => [entry.id, paths(entry)]).sort(), [[newer.id, ["docs/a.md"]], [older.id, ["docs/b.md"]]].sort());
  const error = caught(() => decide(older, "docs/a.md"));
  assert.deepEqual([error.code, error.details.into], ["local_proposal_newer_version", newer.id]);
  assert.equal(decide(newer, "docs/a.md", decision).status, decision);
  const { at, ...entry } = inspectLocalProposal(root, older.id).setAside["docs/a.md"];
  assert.deepEqual(entry, { by: "human", reason: "newer-decided", into: newer.id, revision: older.submittedRevision });
  assert.equal(decide(older, "docs/b.md").status, "accepted");
});

// A power cut: the process dies just before it renames the file that ends with `stop`.
function killedBefore(root, stop, call) {
  const script = `import fs from "node:fs"; const rename = fs.renameSync;
    fs.renameSync = (from, to) => { if (String(to).endsWith(${JSON.stringify(stop)})) process.kill(process.pid, "SIGKILL"); return rename(from, to); };
    const store = await import(${JSON.stringify(new URL("../src/local_proposals.mjs", import.meta.url).href)});
    ${call}`;
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", script, root], { encoding: "utf8" });
  assert.equal(child.signal, "SIGKILL", child.stderr);
}

test("a crash before the change is recorded gives the agent its own file back", (t) => {
  const { root, agent, begin, put, copy } = fixture(t);
  const one = agent("One", { "docs/a.md": first("One.") }), two = begin("Two");
  put(two, "docs/a.md", last("Two."));
  killedBefore(root, `proposals/${two.id}.json`, `store.submitLocalProposal(process.argv[1], "${two.id}");`);
  assert.equal(copy(two, "docs/a.md"), first("One.").replace("Last passage.", "Two."));
  assert.equal(inspectLocalProposal(root, two.id).status, "editing");
  assert.deepEqual(pendingLocalProposalFiles(root).map((entry) => entry.change), [one.id]);
  // Any later writer settles it.
  agent("Three", { "docs/b.md": "three\n" });
  assert.equal(copy(two, "docs/a.md"), last("Two."));
  assert.equal(inspectLocalProposal(root, one.id).setAside, undefined);
  assert.equal(submitLocalProposal(root, two.id).assembly.assembled.length, 1);
  assert.equal(fs.existsSync(path.join(root, ".context-room/local-proposals/assembly.json")), false);
});

test("a crash after the change is recorded finishes setting the other version aside", (t) => {
  const { root, agent, begin, put } = fixture(t);
  const one = agent("One", { "docs/a.md": first("One.") }), two = begin("Two");
  put(two, "docs/a.md", last("Two."));
  killedBefore(root, `proposals/${one.id}.json`, `store.submitLocalProposal(process.argv[1], "${two.id}");`);
  assert.equal(inspectLocalProposal(root, two.id).status, "submitted");
  // Meanwhile the newest one already counts alone.
  assert.deepEqual(pendingLocalProposalFiles(root).map((entry) => entry.change), [two.id]);
  agent("Three", { "docs/b.md": "three\n" });
  assert.equal(inspectLocalProposal(root, one.id).setAside["docs/a.md"].into, two.id);
});

test("a crash during a decision finishes setting the older duplicate aside", (t) => {
  const { root, duplicates, agent, decide, read } = fixture(t);
  const { older, newer } = duplicates({ "docs/a.md": first("Older.") }, { "docs/a.md": first("Newer.") });
  const call = `store.decideLocalProposalFile(process.argv[1], "${newer.id}", { path: "docs/a.md", decision: "accepted", expectedRevision: "${newer.submittedRevision}" });`;
  // Before the decision itself is recorded: the next attempt recovers it, then settles the older one.
  killedBefore(root, `proposals/${newer.id}.json`, call);
  assert.equal(inspectLocalProposal(root, older.id).setAside, undefined);
  assert.equal(decide(newer, "docs/a.md").status, "accepted");
  assert.equal(read("docs/a.md"), first("Newer."));
  assert.equal(inspectLocalProposal(root, older.id).setAside["docs/a.md"].reason, "newer-decided");
  agent("Three", { "docs/b.md": "three\n" });
});

test("a damaged record of another agent does not block a submission", (t) => {
  const { root, agent, recordPath } = fixture(t);
  const one = agent("One", { "docs/a.md": first("One.") });
  fs.writeFileSync(recordPath(one.id), "{");
  assert.equal(agent("Two", { "docs/a.md": first("Two.") }).status, "submitted");
});

function project(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "context-room-assembly-project-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "docs"));
  for (const rel of ["docs/a.md", "docs/b.md"]) fs.writeFileSync(path.join(root, rel), FILES[rel]);
  initializeContextRoomProject(root, { allowedPaths: ["docs/"], watchAllow: ["docs/"] });
  for (const rel of ["docs/a.md", "docs/b.md"]) writeDocReviewDecision(root, rel, { status: "verified" });
  return root;
}

// Agents that start, a human that accepts, in a project with its real review state.
function team(t) {
  const root = project(t);
  const start = (title, files) => {
    const draft = createLocalDocumentationProposal(root, { title });
    for (const [rel, content] of Object.entries(files)) put(draft, rel, content);
    return draft;
  };
  const put = (draft, rel, content) => { const target = path.join(draft.editRoot, rel); if (content === null) fs.unlinkSync(target); else { fs.writeFileSync(target, content); fs.chmodSync(target, 0o644); } };
  const submit = (draft, options) => submitLocalDocumentationProposal(root, draft.id, options);
  const accept = (proposal, rel, content) => reviewLocalDocumentationProposal(root, proposal.id, { path: rel, decision: "accepted", expectedRevision: proposal.submittedRevision, ...(content === undefined ? {} : { content }) });
  return { root, start, put, submit, accept, read: (rel) => fs.readFileSync(path.join(root, rel), "utf8"), seen: (id, rel) => readLocalProposalFile(root, id, rel) };
}

test("a version accepted while the agent worked: its text goes onto it, and the human compares with the accepted one", (t) => {
  const { start, submit, accept, read, seen } = team(t);
  const one = start("One", { "docs/a.md": first("One.") }), two = start("Two", { "docs/a.md": last("Two."), "docs/b.md": "two\n" });
  accept(submit(one), "docs/a.md");
  const sent = submit(two), both = first("One.").replace("Last passage.", "Two."), file = seen(two.id, "docs/a.md");
  assert.deepEqual(sent.assembly, { assembled: [], replaced: [], sameVersion: [], ontoAccepted: [{ path: "docs/a.md" }] });
  assert.deepEqual([file.beforeBytes.toString(), file.afterBytes.toString(), file.rebased, file.unseen], [first("One."), both, undefined, undefined]);
  assert.equal(fs.readFileSync(path.join(two.editRoot, "docs/a.md"), "utf8"), both);
  // Sent again without another word, then with one: it stays on the accepted version.
  assert.equal(submit(two).assembly.ontoAccepted.length, 1);
  accept(submit(two), "docs/a.md");
  assert.equal(read("docs/a.md"), both);
});

test("the passage the human just accepted, changed again by an agent that started before: back to the agent, not to the human", (t) => {
  const { root, start, put, submit, accept, read, seen } = team(t);
  const one = start("One", { "docs/a.md": first("One.") }), two = start("Two", { "docs/a.md": first("Two."), "docs/b.md": "two\n" });
  // The human corrects while accepting: that text is the accepted one.
  accept(submit(one), "docs/a.md", first("One, corrected."));
  const error = caught(() => submit(two)), [conflict] = error.details.conflicts;
  assert.deepEqual([error.code, error.statusCode, conflict.path, conflict.kind, conflict.other.change], ["local_proposal_same_passage", 409, "docs/a.md", "passage", null]);
  assert.match(error.message, /the version the human accepted since/);
  assert.equal(fs.readFileSync(conflict.otherFile, "utf8"), first("One, corrected."));
  assert.deepEqual(pendingLocalProposalFiles(root), []);
  assert.equal(caught(() => submit(two)).code, "local_proposal_same_passage", "the same file again says nothing new");
  put(two, "docs/a.md", first("One, corrected. Two."));
  const sent = submit(two), file = seen(two.id, "docs/a.md");
  assert.deepEqual([file.beforeBytes.toString(), file.afterBytes.toString(), file.rebased], [first("One, corrected."), first("One, corrected. Two."), undefined]);
  accept(sent, "docs/a.md");
  assert.equal(read("docs/a.md"), first("One, corrected. Two."));
});

test("an accepted version: the same text, --replaces, a removal and a file created twice", (t) => {
  const { root, start, put, submit, accept, read, seen } = team(t);
  const one = start("One", { "docs/a.md": first("One."), "docs/b.md": null, "docs/new.md": "new, one\n" });
  const same = start("Same", { "docs/a.md": first("One."), "docs/b.md": null }), other = start("Other", { "docs/a.md": first("Other."), "docs/b.md": "other\n", "docs/new.md": "new, other\n" });
  const sent = submit(one);
  for (const rel of ["docs/a.md", "docs/b.md", "docs/new.md"]) accept(sent, rel);
  assert.deepEqual(submit(same).changes, [], "nothing is left to decide");
  assert.equal(fs.existsSync(path.join(start("Later", {}).editRoot, "docs/b.md")), false, "a removed file is not an empty one");
  assert.deepEqual(pendingLocalProposalFiles(root), []);
  const error = caught(() => submit(other));
  assert.deepEqual(error.details.conflicts.map((entry) => [entry.path, entry.kind, Boolean(entry.otherFile)]), [["docs/a.md", "passage", true], ["docs/b.md", "deleted", false], ["docs/new.md", "created", true]]);
  put(other, "docs/new.md", "new, one and other\n");
  assert.deepEqual(caught(() => submit(other, { replaces: ["docs/a.md"] })).details.conflicts.map((entry) => entry.path), ["docs/b.md"]);
  // What was settled in a refused submission stays settled.
  const done = submit(other, { replaces: ["docs/b.md"] });
  assert.deepEqual(done.changes.map((change) => [change.path, change.kind]), [["docs/a.md", "modified"], ["docs/b.md", "added"], ["docs/new.md", "modified"]]);
  assert.equal(seen(other.id, "docs/new.md").beforeBytes.toString(), "new, one\n");
  for (const rel of ["docs/a.md", "docs/b.md", "docs/new.md"]) accept(done, rel);
  assert.deepEqual([read("docs/a.md"), read("docs/b.md"), read("docs/new.md")], [first("Other."), "other\n", "new, one and other\n"]);
});

test("an accepted version and a waiting one: the last agent's text goes onto both", (t) => {
  const { start, submit, accept, read } = team(t);
  const middle = (text) => text.replace("to keep both", "to keep all three");
  const one = start("One", { "docs/a.md": first("One.") }), three = start("Three", { "docs/a.md": middle(TEXT) });
  accept(submit(one), "docs/a.md");
  const two = start("Two", { "docs/a.md": first("One.").replace("Last passage.", "Two.") });
  submit(two);
  const sent = submit(three);
  assert.deepEqual([sent.assembly.ontoAccepted.length, sent.assembly.assembled.map((entry) => entry.change)], [1, [two.id]]);
  accept(sent, "docs/a.md");
  assert.equal(read("docs/a.md"), middle(first("One.").replace("Last passage.", "Two.")));
});

test("an agent goes on after its text was accepted inside another change", (t) => {
  const { start, put, submit, accept, read } = team(t);
  const one = start("One", { "docs/a.md": first("One."), "docs/b.md": "one\n" }), two = start("Two", { "docs/a.md": last("Two.") });
  submit(one);
  accept(submit(two), "docs/a.md");
  put(one, "docs/a.md", first("One, second version."));
  accept(submit(one), "docs/a.md");
  assert.equal(read("docs/a.md"), first("One, second version.").replace("Last passage.", "Two."));
});

test("an edit nobody accepted stays a question for the human", (t) => {
  const { root, start, submit, accept, read } = team(t);
  const two = start("Two", { "docs/a.md": last("Two.") });
  fs.writeFileSync(path.join(root, "docs/a.md"), first("Not accepted."));
  const sent = submit(two);
  assert.equal(sent.assembly.ontoAccepted, undefined);
  assert.equal(caught(() => accept(sent, "docs/a.md")).code, "local_proposal_conflict");
  assert.equal(read("docs/a.md"), first("Not accepted."));
});

test("real server: the proposal of a project, set aside and restore stay human-owned", async (t) => {
  const root = project(t);
  const agent = (title, files) => {
    const draft = createLocalDocumentationProposal(root, { title });
    for (const [rel, content] of Object.entries(files)) fs.writeFileSync(path.join(draft.editRoot, rel), content);
    return submitLocalDocumentationProposal(root, draft.id);
  };
  const one = agent("One", { "docs/a.md": first("One."), "docs/b.md": "one\n" }), two = agent("Two", { "docs/a.md": last("Two.") });
  const { server, ownerMutationNonce } = createMemoryServer({ root });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api/docqa/`;
  const post = async (name, body, owner = true) => {
    const response = await fetch(base + name, { method: "POST", headers: { "content-type": "application/json", ...(owner ? { "x-context-room-owner-nonce": ownerMutationNonce } : {}) }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  const list = async () => (await fetch(base + "local-proposals")).json();
  const state = await list();
  assert.deepEqual(state.proposals.map((entry) => [entry.id, entry.changes.map((change) => change.path)]).sort(), [[one.id, ["docs/b.md"]], [two.id, ["docs/a.md"]]].sort());
  assert.deepEqual(state.proposals.find((entry) => entry.id === two.id).assembled, { "docs/a.md": [{ change: one.id, title: "One" }] });
  assert.equal(state.proposals.find((entry) => entry.id === one.id).setAside["docs/a.md"].into, two.id);
  assert.deepEqual(state.setAside.map(({ at, ...entry }) => entry), [{ change: one.id, title: "One", path: "docs/a.md", by: "agent", reason: "assembled", into: two.id, note: "" }]);
  // The review queue has one item per change, and none for a change where nothing waits.
  const queue = () => readLocalAttentionForRoots([root])[root].proposals.filter((entry) => entry.status === "submitted").map((entry) => [entry.id, entry.changes.map((change) => change.path)]).sort();
  assert.deepEqual(queue(), [[one.id, ["docs/b.md"]], [two.id, ["docs/a.md"]]].sort());
  // The older version can be neither read, compared nor decided: the answer names the newer one.
  const old = await fetch(base + `local-proposal-file?proposal=${one.id}&path=docs/a.md`), oldBody = await old.json();
  assert.deepEqual([old.status, oldBody.code, oldBody.details.into], [409, "local_proposal_newer_version", two.id]);
  for (const name of ["local-proposal-decision", "local-proposal-rebase"]) {
    const refused = await post(name, { proposal: one.id, path: "docs/a.md", decision: "accepted", expectedRevision: one.submittedRevision });
    assert.deepEqual([refused.status, refused.body.code, refused.body.details.into], [409, "local_proposal_newer_version", two.id], name);
  }
  const aside = { proposal: two.id, paths: ["docs/a.md"], expectedRevision: two.submittedRevision };
  assert.equal((await post("local-proposal-set-aside", aside, false)).status, 403);
  assert.equal((await post("local-proposal-restore", { proposal: one.id, path: "docs/a.md" }, false)).status, 403);
  assert.deepEqual([(await post("local-proposal-restore", { proposal: one.id, path: "docs/a.md" })).body.code], ["local_proposal_pending_elsewhere"]);
  assert.equal((await post("local-proposal-set-aside", { ...aside, expectedRevision: "old" })).status, 409);
  const done = await post("local-proposal-set-aside", aside);
  assert.deepEqual([done.status, done.body.status, done.body.changes], [200, "set-aside", []]);
  assert.equal((await list()).setAside.length, 2, "a finished change still tells what it holds");
  assert.deepEqual(queue(), [[one.id, ["docs/b.md"]]]);
  const restored = await post("local-proposal-restore", { proposal: two.id, path: "docs/a.md" });
  assert.deepEqual([restored.status, restored.body.status, restored.body.setAside], [200, "submitted", {}]);
  const accepted = await post("local-proposal-decision", { proposal: two.id, path: "docs/a.md", decision: "accepted", expectedRevision: restored.body.revision });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  assert.equal(fs.readFileSync(path.join(root, "docs/a.md"), "utf8"), first("One.").replace("Last passage.", "Two."));
  assert.equal(readDocReviewState(root).reviews["docs/a.md"].status, "verified");
});

test("agent commands: pending files, refusal, replacement and withdrawal; none decides or puts back", (t) => {
  // The temporary homes of test_homes.mjs: the ones where this test accepted its documents.
  const root = project(t), env = process.env;
  assert.ok(env.CONTEXT_ROOM_HUB_HOME && !env.CONTEXT_ROOM_HUB_HOME.startsWith(path.join(os.homedir(), ".context-room")));
  const cli = (...args) => {
    const child = spawnSync(process.execPath, [path.resolve("bin/context-room.mjs"), ...args, "--format", "json"], { cwd: root, env, encoding: "utf8" });
    const text = child.stdout.trim() || child.stderr.trim();
    let output;
    try { output = JSON.parse(text); } catch { assert.fail(child.stdout + child.stderr); }
    return { status: child.status, ...output };
  };
  assert.equal(cli("project", "register", "--root", root).status, 0);
  const one = cli("changes", "begin", "--task", "One", "--root", root).data;
  fs.writeFileSync(path.join(one.editRoot, "docs/a.md"), first("One."));
  assert.equal(cli("changes", "submit", one.changeId).status, 0);
  const two = cli("changes", "begin", "--task", "Two", "--root", root).data;
  assert.deepEqual(two.pending.map((entry) => [entry.path, entry.change, entry.title]), [["docs/a.md", one.localProposal.id, "One"]]);
  assert.match(two.pendingInstruction, /changes submit <change>/);
  assert.deepEqual(cli("changes", "list", "--root", root).data.pending, two.pending);
  fs.writeFileSync(path.join(two.editRoot, "docs/a.md"), first("Two."));
  const refused = cli("changes", "submit", two.changeId);
  assert.notEqual(refused.status, 0);
  assert.equal(refused.error.code, "local_proposal_same_passage");
  assert.equal(refused.error.details.conflicts[0].other.change, one.localProposal.id);
  const compact = cli("changes", "submit", two.changeId, "--contract", "v2");
  assert.equal(fs.readFileSync(compact.error.conflicts[0].otherFile, "utf8"), first("One."));
  const replaced = cli("changes", "submit", two.localProposal.id, "--replaces", "docs/a.md");
  assert.equal(replaced.status, 0, JSON.stringify(replaced.error));
  assert.deepEqual(replaced.data.result.replaced, [{ path: "docs/a.md", change: one.localProposal.id, title: "One" }]);
  assert.equal(cli("changes", "status", one.localProposal.id).data.proposal.setAside["docs/a.md"].into, two.localProposal.id);
  assert.equal(cli("changes", "withdraw", two.changeId).error.code, "missing-reason");
  assert.equal(cli("changes", "withdraw", two.changeId, "--reason", "x", "--path").error.code, "invalid-arguments");
  const withdrawn = cli("changes", "withdraw", two.changeId, "--path", "docs/a.md", "--reason", "Not needed", "--into", one.changeId);
  assert.equal(withdrawn.status, 0, JSON.stringify(withdrawn.error));
  assert.deepEqual([withdrawn.data.status, withdrawn.data.withdrawn, withdrawn.data.pending], ["set-aside", ["docs/a.md"], []]);
  assert.deepEqual(cli("changes", "list", "--root", root).data.proposals.map((entry) => entry.status), ["set-aside", "set-aside"]);
  for (const action of ["accept", "reject", "decide", "restore", "set-aside"]) assert.equal(cli("changes", action, two.changeId).error.code, "unknown-command", action);
  assert.deepEqual(CLI_COMMAND_REGISTRY.map((entry) => entry.path).filter((name) => name.startsWith("changes ")).sort(),
    ["changes begin", "changes list", "changes status", "changes submit", "changes withdraw"]);
  assert.equal(fs.readFileSync(path.join(root, "docs/a.md"), "utf8"), TEXT);
});
