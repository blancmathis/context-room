import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import test from "node:test";
import * as S from "../src/shared_context.mjs";
import * as R from "../src/context_room.mjs";
const git = (cwd, ...a) => String(execFileSync("git", a, { cwd, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1e8 })).trim();
const put = (root, rel, content) => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, content); };
const known = (root) => { git(root, "config", "user.email", "review@example.test"); git(root, "config", "user.name", "Review Test"); };
const DOCS = "projects/demo/docs/", D = (...n) => n.map((x) => DOCS + x + ".md");
/** A real transport: ssh, whose program runs the command here. "cut" = no network. */
function world(t, names) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "proposal-network-"))), keep = Object.fromEntries(["HOME", "CONTEXT_ROOM_SHARED_HOME", "CONTEXT_ROOM_HUB_HOME", "GIT_SSH_COMMAND", "GIT_SSH_VARIANT", "CR_NET"].map((k) => [k, process.env[k]]));
  t.after(() => { for (const [k, v] of Object.entries(keep)) if (v === undefined) delete process.env[k]; else process.env[k] = v; execFileSync("chmod", ["-R", "u+w", base]); fs.rmSync(base, { recursive: true, force: true }); });
  put(base, "net/ssh.sh", '#!/bin/bash\n[ -f "$CR_NET/cut" ] && { echo "ssh: Network is unreachable" >&2; exit 255; }\necho "${!#}" >> "$CR_NET/calls"\nexec sh -c "${!#}"\n'); fs.chmodSync(path.join(base, "net/ssh.sh"), 0o755);
  Object.assign(process.env, { CR_NET: path.join(base, "net"), GIT_SSH_COMMAND: path.join(base, "net/ssh.sh"), GIT_SSH_VARIANT: "ssh" });
  const as = (who) => { const h = path.join(base, who); Object.assign(process.env, { HOME: h, CONTEXT_ROOM_SHARED_HOME: path.join(h, ".context-room/shared"), CONTEXT_ROOM_HUB_HOME: path.join(h, ".context-room/hub") }); fs.mkdirSync(process.env.CONTEXT_ROOM_SHARED_HOME, { recursive: true }); };
  const bare = path.join(base, "remote.git"), remote = "ssh://git@invented.test" + bare, seed = path.join(base, "seed");
  as("a"); git(base, "init", "-q", "--bare", "--initial-branch=main", bare); git(base, "clone", "-q", bare, seed); known(seed);
  S.initializeSharedRepository(seed, { name: "Fixture" }); put(seed, "projects.json", JSON.stringify({ version: 1, projects: [{ id: "demo", title: "Demo" }] }, null, 2) + "\n");
  for (const n of names) for (const f of ["one", "two", "three"]) put(seed, DOCS + n + "-" + f + ".md", "# " + f + "\n\nAccepted.\n");
  git(seed, "add", "."); git(seed, "commit", "-qm", "Start"); git(seed, "push", "-q", "origin", "main");
  const project = (who) => { as(who); const p = path.join(base, who, "project"); fs.mkdirSync(p, { recursive: true }); R.initializeContextRoomProject(p, { title: "Demo", allowedPaths: ["README.md"], watchAllow: [] }); S.connectSharedContext(p, { repository: remote, projectId: "demo" }); return p; };
  const agentProject = project("agent"), heads = {}, roots = {};
  for (const n of names) { const p = S.createSharedProposal(agentProject, { title: "Proposal " + n, branch: "proposal/demo/" + n }); known(p.root); roots[n] = p.root; for (const f of ["one", "two", "three"]) put(p.root, DOCS + n + "-" + f + ".md", "# " + f + "\n\nProposed.\n"); heads[n] = S.publishSharedProposal(agentProject, { proposal: p.branch }).head; }
  project("human");
  const calls = () => { try { return fs.readFileSync(path.join(base, "net/calls"), "utf8").split("\n").length - 1; } catch { return 0; } };
  const cut = (on) => on ? put(base, "net/cut", "") : fs.rmSync(path.join(base, "net/cut"), { force: true });
  const open = (n) => { as("human"); const main = git(bare, "rev-parse", "main"), o = S.materializeSharedRepositoryReview(remote, { proposal: "proposal/demo/" + n, expectedHead: heads[n], observedBaseRevision: world.main || main, prepared: true });
    R.initializeContextRoomProject(o.reviewRoot, { allowedPaths: ["projects/demo/"], watchAllow: ["projects/demo/"] }); R.readSharedReviewFiles(o.reviewRoot);
    R.writeSharedProposalFileBatchDecision(o.reviewRoot, { expectedProposalHead: heads[n], decision: "accept", files: D(n + "-one") }); return o; };
  const again = (n) => { as("agent"); put(roots[n], DOCS + n + "-two.md", "# two\n\nProposed again.\n"); return S.publishSharedProposal(agentProject, { proposal: "proposal/demo/" + n, description: "Again." }).head; };
  const refs = () => git(bare, "for-each-ref", "--format=%(refname) %(objectname)");
  const tries = (o, n) => { as("human"); return {
    partial: () => S.acceptSharedReview(o.reviewRoot, { message: "Part", partial: { accepted: D(n + "-one"), rejected: [], pending: D(n + "-three", n + "-two") } }),
    whole: () => { R.writeSharedProposalFileBatchDecision(o.reviewRoot, { expectedProposalHead: heads[n], decision: "accept", files: D(n + "-one", n + "-two", n + "-three") }); return S.acceptSharedReview(o.reviewRoot, { message: "All" }); },
    reject: () => S.rejectSharedRepositoryProposal(remote, { proposal: "proposal/demo/" + n, expectedHead: heads[n] }),
  }; };
  return { base, bare, remote, seed, heads, as, calls, cut, open, again, refs, tries, agentProject };
}
const outcome = (work) => { try { const v = work(); return "DONE " + JSON.stringify({ accepted: v?.accepted, rejected: v?.rejected, already: v?.alreadyRejected }); } catch (e) { return "refused " + (e.code || e.message.slice(0, 80)); } };
test("a proposal opened from what this computer holds, then moved, cut off, closed or merged elsewhere: nothing is decided", (t) => {
  const w = world(t, ["moved", "cut", "closed", "merged"]), said = {};
  for (const n of ["moved", "cut", "closed", "merged"]) {
    w.as("human"); S.listSharedRepositoryProposals(w.remote); const before = w.calls(), o = w.open(n); said[n + " network calls to open"] = w.calls() - before;
    if (n === "moved") w.again(n); if (n === "cut") w.cut(true);
    if (n === "closed") { w.as("agent"); S.rejectSharedRepositoryProposal(w.remote, { proposal: "proposal/demo/" + n, expectedHead: w.heads[n] }); }
    if (n === "merged") { w.as("agent"); const b = S.materializeSharedRepositoryReview(w.remote, { proposal: "proposal/demo/" + n, expectedHead: w.heads[n] }); R.initializeContextRoomProject(b.reviewRoot, { allowedPaths: ["projects/demo/"], watchAllow: ["projects/demo/"] }); R.writeSharedProposalFileBatchDecision(b.reviewRoot, { expectedProposalHead: w.heads[n], decision: "accept", files: D(n + "-one", n + "-two", n + "-three") }); S.acceptSharedReview(b.reviewRoot, { message: "Elsewhere" }); }
    const refs = w.refs();
    for (const [name, run] of Object.entries(w.tries(o, n))) { said[n + " " + name] = outcome(run); if (w.refs() !== refs) said[n + " " + name] += " REFS MOVED"; }
    w.cut(false);
  }
  for (const [name, answer] of Object.entries(said)) {
    if (/network calls/.test(name)) assert.equal(answer, 0, name);
    else { assert.doesNotMatch(answer, /REFS MOVED/, name + ": " + answer); assert.doesNotMatch(answer, /"accepted":true/, name + ": " + answer); }
  }
});
