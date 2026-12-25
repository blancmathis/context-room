import { assertProjectWriter } from './writer_authority.mjs';
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { withFilesystemLock } from "./filesystem_lock.mjs";
import { writeNotebookBytes, makeNotebookDirectory, syncNotebookDirectory } from "./notebook_io.mjs";
import { acceptsRootIdentity } from "./location_attestation.mjs";
import { proposalBlockMap } from "./block_map.mjs";

const STORE = ".context-room/local-proposals";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const revision = (value) => hash(JSON.stringify(value));
const identity = (stats) => `${stats.dev}:${stats.ino}`;
const CONFLICT_CODES = new Set(["local_proposal_same_passage", "local_proposal_newer_version", "local_proposal_pending_elsewhere"]);

function fail(code, message, details) {
  const error = new Error(message);
  error.code = code;
  if (details) error.details = details;
  error.statusCode = code.includes("conflict") || code.includes("stale") || CONFLICT_CODES.has(code) ? 409 : 400;
  throw error;
}

function relative(value) {
  if (typeof value !== "string" || !value || value.includes("\\") || value.includes("\0")
    || value.startsWith("/") || value.split("/").some((part) => !part || part === "." || part === "..")) {
    fail("local_proposal_path", "A canonical relative file path is required.");
  }
  return value;
}

// Follow neither a replaced directory nor a symlink when writing documents or control files.
// Explorer navigation can still resolve legitimate links; proposal writes need a concrete target.
function safePath(root, rel) {
  relative(rel);
  let current = root;
  for (const part of rel.split("/")) {
    current = path.join(current, part);
    let stats;
    try { stats = fs.lstatSync(current); } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    if (stats.isSymbolicLink() || (!stats.isFile() && !stats.isDirectory())) {
      fail("local_proposal_path", `Unsafe filesystem entry: ${rel}`);
    }
  }
  return current;
}

function readBytes(root, rel, maxBytes = Infinity) {
  const target = safePath(root, rel);
  let fd;
  try { fd = fs.openSync(target, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW); } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  try {
    const before = fs.fstatSync(fd);
    if (!before.isFile()) fail("local_proposal_path", `Expected a regular file: ${rel}`);
    if (before.size > maxBytes) fail("local_proposal_size", `This draft exceeds the integrated editor limit: ${rel}`);
    const bytes = fs.readFileSync(fd);
    const after = fs.fstatSync(fd);
    if (identity(before) !== identity(after) || before.size !== after.size || before.mtimeMs !== after.mtimeMs
      || before.ctimeMs !== after.ctimeMs || identity(fs.lstatSync(safePath(root, rel))) !== identity(after)) {
      fail("local_proposal_conflict", `File changed while reading: ${rel}`);
    }
    return { bytes, hash: hash(bytes), mode: after.mode & 0o777 };
  } finally { fs.closeSync(fd); }
}

function atomicWrite(root, rel, bytes, mode = 0o600) {
  const target = safePath(root, rel);
  makeNotebookDirectory(root, path.posix.dirname(rel));
  const tempRel = `${rel}.${randomUUID()}.tmp`;
  const temp = safePath(root, tempRel);
  const fd = fs.openSync(temp, "wx", mode);
  try {
    fs.writeFileSync(fd, bytes);
    // A reviewed mode is part of the exact accepted version, not a creation
    // preference subject to the host umask. Set it on the new descriptor only.
    fs.fchmodSync(fd, mode);
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  try {
    safePath(root, rel);
    fs.renameSync(temp, target);
    syncNotebookDirectory(path.dirname(target));
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
}

function readJson(root, rel) {
  const file = readBytes(root, rel);
  return file ? JSON.parse(file.bytes.toString("utf8")) : null;
}

function writeJson(root, rel, value) {
  atomicWrite(root, rel, JSON.stringify(value, null, 2) + "\n");
}

function context(projectRoot, { create = false } = {}) {
  const root = fs.realpathSync(projectRoot);
  const rootIdentity = identity(fs.statSync(root));
  const store = safePath(root, STORE);
  if (create) makeNotebookDirectory(root, STORE);
  return { root, rootIdentity, store };
}

function locked(projectRoot, operation, recoveryId = null) {
  assertProjectWriter(projectRoot);
  const ctx = context(projectRoot, { create: true });
  return withFilesystemLock(path.join(ctx.store, "mutation.lock"), () => {
    if (identity(fs.statSync(ctx.root)) !== ctx.rootIdentity) fail("local_proposal_conflict", "The project directory changed.");
    assertProjectWriter(ctx.root);
    safePath(ctx.root, STORE);
    const journals = safePath(ctx.root, `${STORE}/journal`);
    for (const name of fs.existsSync(journals) ? fs.readdirSync(journals) : []) {
      if (!name.endsWith(".json") || name === `${recoveryId}.json`) continue;
      if (readJson(ctx.root, `${STORE}/journal/${name}`)?.status === "applying") {
        fail("local_proposal_recovery_conflict", `An interrupted review must be recovered first: ${name.slice(0, -5)}`);
      }
    }
    settleAssembly(ctx);
    return operation(ctx);
  });
}

function proposalPath(id) {
  if (!/^local-[0-9a-f-]{36}$/.test(id || "")) fail("local_proposal_id", "Invalid local proposal id.");
  return `${STORE}/proposals/${id}.json`;
}

function readProposal(ctx, id) {
  const proposal = readJson(ctx.root, proposalPath(id));
  if (!proposal || proposal.schemaVersion !== 1 || proposal.id !== id) fail("local_proposal_missing", "Local proposal not found.");
  if (!["same", "alias", "confirmed"].includes(acceptsRootIdentity(ctx.root, proposal.rootIdentity))) fail("local_proposal_conflict", "The original project directory was replaced.");
  if (proposal.baseRevision !== manifestRevision(proposal.base)
    || (proposal.submitted && proposal.submittedRevision !== submissionRevision(proposal, proposal.submitted))) {
    fail("local_proposal_corrupt", "The proposal manifest no longer matches its recorded revision.");
  }
  return proposal;
}

function saveProposal(ctx, proposal) {
  writeJson(ctx.root, proposalPath(proposal.id), proposal);
}

function blobPath(digest) {
  if (!/^[a-f0-9]{64}$/.test(digest || "")) fail("local_proposal_blob", "Invalid content address.");
  return `${STORE}/objects/${digest.slice(0, 2)}/${digest}`;
}

function storeBlob(ctx, bytes) {
  const digest = hash(bytes);
  const rel = blobPath(digest);
  const existing = readBytes(ctx.root, rel);
  if (existing && existing.hash !== digest) fail("local_proposal_corrupt", "A stored content object is damaged.");
  if (!existing) atomicWrite(ctx.root, rel, bytes);
  return digest;
}

function readBlob(ctx, digest) {
  const value = readBytes(ctx.root, blobPath(digest));
  if (!value || value.hash !== digest) fail("local_proposal_corrupt", "A stored content object is missing or damaged.");
  return value.bytes;
}

function inScope(rel, allowedPaths) {
  return !rel.split("/").some((part) => part === ".git" || part === ".context-room")
    && allowedPaths.some((entry) => entry.endsWith("/") ? rel.startsWith(entry) : rel === entry);
}

function manifestRevision(manifest) {
  return revision(Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b, "en")));
}

function submissionRevision(proposal, submitted) {
  return revision({ id: proposal.id, rootIdentity: proposal.rootIdentity, allowedPaths: proposal.allowedPaths,
    base: manifestRevision(proposal.base), submitted: manifestRevision(submitted),
    ...(proposal.observed ? { observed: manifestRevision(proposal.observed) } : {}) });
}

// The version a change replaces: the accepted base, or the project file the agent did not
// receive (recorded at submission, or later by the human "Compare with current file").
function beforeVersion(proposal, rel) {
  return proposal.observed && Object.hasOwn(proposal.observed, rel) ? proposal.observed[rel] : proposal.base[rel] || null;
}

// Against the current project file, the agent's version keeps that file's permissions unless the
// agent itself changed them: a mode different from the one it received or, for a file it never
// received, an executable bit that differs from the project file (Git tracks only that; a 664 made by umask 002
// is not a change). The review shows that as a permissions change.
const EXEC_BITS = 0o111;
function afterVersion(proposal, rel) {
  const after = proposal.submitted[rel] || null, observed = proposal.observed?.[rel];
  if (!after || !observed || !proposal.observed || !Object.hasOwn(proposal.observed, rel)) return after;
  const received = proposal.base[rel];
  const agentSetMode = received ? received.mode !== after.mode : (after.mode & EXEC_BITS) !== 0 && (after.mode & EXEC_BITS) !== (observed.mode & EXEC_BITS);
  return agentSetMode ? after : { ...after, mode: observed.mode };
}

// One project file read for comparison: bounded like an initial working file, refused with a clear reason.
const PROJECT_FILE_MAX_BYTES = 32 * 1024 * 1024;
function readProjectFile(ctx, rel) {
  try { return readBytes(ctx.root, rel, PROJECT_FILE_MAX_BYTES); } catch (error) {
    if (error.code === "local_proposal_size") fail("local_proposal_size", `${rel} in the project is larger than 32 MiB, the limit for a proposal file. Nothing was submitted or changed. Make the project file smaller, or leave it out of this proposal.`);
    throw error;
  }
}

function workspaceManifest(ctx, proposal, { store = true, maxFiles = Infinity, maxBytes = Infinity } = {}) {
  const workspace = safePath(ctx.root, proposal.workspace);
  const result = Object.create(null);
  let totalBytes = 0, fileCount = 0;
  function visit(folder = "") {
    for (const entry of fs.readdirSync(path.join(workspace, folder), { withFileTypes: true })) {
      const rel = folder ? `${folder}/${entry.name}` : entry.name;
      safePath(workspace, rel);
      if (entry.isDirectory()) visit(rel);
      else {
        if (!inScope(rel, proposal.allowedPaths)) fail("local_proposal_scope", `File outside the proposal scope: ${rel}`);
        if (fileCount++ >= maxFiles) fail("local_proposal_size", "This workspace exceeds the integrated editor file limit.");
        const file = readBytes(workspace, rel, maxBytes - totalBytes);
        if (!file) fail("local_proposal_conflict", `File disappeared during submission: ${rel}`);
        totalBytes += file.bytes.length;
        result[rel] = { hash: store ? storeBlob(ctx, file.bytes) : file.hash, mode: file.mode };
      }
    }
  }
  visit();
  return result;
}

function sameVersion(a, b) {
  return (a?.hash || null) === (b?.hash || null) && (a?.mode || null) === (b?.mode || null);
}

function changesFor(proposal) {
  if (!proposal.submitted) return [];
  return [...new Set([...Object.keys(proposal.base), ...Object.keys(proposal.observed || {}), ...Object.keys(proposal.submitted)])].sort()
    .filter((rel) => !sameVersion(beforeVersion(proposal, rel), afterVersion(proposal, rel)))
    .map((rel) => {
      const before = beforeVersion(proposal, rel), current = proposal.observed && Object.hasOwn(proposal.observed, rel);
      return { path: rel, kind: !before ? "added" : !proposal.submitted[rel] ? "deleted" : "modified",
        before, after: afterVersion(proposal, rel), decision: proposal.decisions[rel] || null,
        // unseen: the agent never received this file. rebased: compared with the project file the human changed since.
        // Neither when that file is an accepted version the agent's text already contains.
        ...(current && !(proposal.basedOn && Object.hasOwn(proposal.basedOn, rel) && hashOf(proposal.basedOn[rel]) === hashOf(before)) ? proposal.base[rel] ? { rebased: true } : { unseen: true } : {}) };
    });
}

// A file set aside is out of the proposal: it keeps its bytes, but nobody reviews it any more.
function publicProposal(ctx, proposal) {
  return { ...proposal, root: ctx.root, editRoot: path.join(ctx.root, proposal.workspace),
    changes: changesFor(proposal).filter((entry) => !proposal.setAside?.[entry.path]) };
}

// ---- One project, one proposal ----
// Each record is one change. The proposal of a project is the union of its submitted changes:
// it is computed here and never stored, so an older app version reads the same records.

function pendingChanges(proposal) {
  return proposal.status !== "submitted" ? [] : changesFor(proposal).filter((entry) => !entry.decision && !proposal.setAside?.[entry.path]);
}

const newestFirst = (a, b) => String(b.submittedAt || "").localeCompare(String(a.submittedAt || ""))
  || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);

function proposalIds(ctx) {
  const folder = safePath(ctx.root, `${STORE}/proposals`);
  return !fs.existsSync(folder) ? [] : fs.readdirSync(folder).filter((name) => /^local-[0-9a-f-]{36}\.json$/.test(name)).map((name) => name.slice(0, -5));
}

// A damaged record never blocks the work of another agent: it has nothing readable to assemble.
function tryProposal(ctx, id) {
  try { return readProposal(ctx, id); } catch { return null; }
}

function submittedProposals(ctx, { except = "" } = {}) {
  return proposalIds(ctx).filter((id) => id !== except).map((id) => tryProposal(ctx, id))
    .filter((proposal) => proposal?.status === "submitted").sort(newestFirst);
}

// Every version of one file that waits for a decision, newest first.
function pendingVersions(proposals, rel) {
  return proposals.flatMap((proposal) => pendingChanges(proposal).filter((change) => change.path === rel).map((change) => ({ proposal, change })));
}

/** Files that wait for a human decision in this location, one entry per path: its newest version. */
export function pendingLocalProposalFiles(projectRoot) {
  const ctx = context(projectRoot), files = new Map();
  for (const proposal of submittedProposals(ctx)) {
    for (const { path: rel } of pendingChanges(proposal)) {
      if (!files.has(rel)) files.set(rel, { path: rel, change: proposal.id, title: proposal.title, submittedAt: proposal.submittedAt });
    }
  }
  return [...files.values()].sort((a, b) => a.path.localeCompare(b.path, "en"));
}

/** Two changes made before files were assembled can hold the same file. Only the newest one shows it. */
export function currentLocalProposals(proposals) {
  const owner = new Map();
  for (const proposal of proposals.filter((entry) => entry.status === "submitted").sort(newestFirst)) {
    for (const change of proposal.changes) if (!change.decision && !owner.has(change.path)) owner.set(change.path, proposal.id);
  }
  return proposals.flatMap((proposal) => {
    if (proposal.status !== "submitted") return [proposal];
    const changes = proposal.changes.filter((change) => change.decision || owner.get(change.path) === proposal.id);
    return changes.some((change) => !change.decision) ? [{ ...proposal, changes }] : [];
  });
}

/** Every version set aside in this location, those of finished changes included. */
export function listSetAsideLocalProposalFiles(projectRoot) {
  const ctx = context(projectRoot);
  return proposalIds(ctx).map((id) => tryProposal(ctx, id)).filter(Boolean)
    .flatMap((proposal) => Object.entries(proposal.setAside || {}).map(([rel, entry]) => ({ change: proposal.id, title: proposal.title, path: rel,
      by: entry.by, reason: entry.reason, into: entry.into || null, note: entry.note || "", at: entry.at })))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)) || a.path.localeCompare(b.path, "en"));
}

// The change that holds this file now: a version can go into a change that itself went into another one.
function currentHolder(ctx, proposal, rel, reasons = null) {
  const seen = new Set([proposal.id]);
  let entry = proposal.setAside?.[rel], holder = null;
  while (entry?.into && !seen.has(entry.into) && (!reasons || reasons.has(entry.reason))) {
    holder = entry.into; seen.add(holder);
    entry = tryProposal(ctx, holder)?.setAside?.[rel];
  }
  return holder;
}

function failNewerVersion(rel, into, reason) {
  fail("local_proposal_newer_version", into
    ? `A newer version of ${rel} is in another change. This older version can no longer be decided. Open the newer version.`
    : `This version of ${rel} was set aside. It no longer waits for a decision.`, { path: rel, into: into || null, reason });
}

function assertNotSetAside(ctx, proposal, rel) {
  const entry = proposal.setAside?.[rel];
  if (entry) failNewerVersion(rel, currentHolder(ctx, proposal, rel), entry.reason);
}

function assertNewestVersion(ctx, proposal, rel) {
  const newer = pendingVersions(submittedProposals(ctx, { except: proposal.id }), rel).find((entry) => newestFirst(entry.proposal, proposal) < 0);
  if (newer) failNewerVersion(rel, newer.proposal.id, "newer-submitted");
}

// One gesture can write several records. The intent is written first and removed last: after a crash, the
// next writer either finishes setting the other versions aside, or gives the agent its own files back.
const INTENT = `${STORE}/assembly.json`;

function applySetAside(ctx, items) {
  for (const { change, path: rel, entry } of items) {
    const other = tryProposal(ctx, change);
    if (!other || other.submittedRevision !== entry.revision || !pendingChanges(other).some((pending) => pending.path === rel)) continue;
    other.setAside = { ...(other.setAside || {}), [rel]: entry };
    updateStatus(other);
    saveProposal(ctx, other);
  }
}

function settleAssembly(ctx) {
  const intent = readJson(ctx.root, INTENT);
  if (!intent) return;
  const main = tryProposal(ctx, intent.change);
  if (intent.kind === "decision") {
    const decided = main?.decisions[intent.path]?.revision === intent.revision;
    // The decision itself is recovered first, by the next decision on this change.
    if (!decided && readJson(ctx.root, `${STORE}/journal/${intent.change}.json`)?.status === "applying") return;
    if (decided) applySetAside(ctx, intent.setAside);
  } else if (main && main.submittedAt === intent.submittedAt && main.submittedRevision === intent.revision) applySetAside(ctx, intent.setAside);
  else {
    for (const { path: rel, own, result } of intent.written) {
      const working = `${STORE}/workspaces/${intent.change}/${rel}`;
      // Only the untouched result goes back. Bytes the agent wrote since stay.
      let current = null;
      try { current = readBytes(ctx.root, working); } catch {}
      if (main?.submitted?.[rel]?.hash === result.hash || !sameVersion(current, result)) continue;
      // A folder that cannot be written now must not block every later writer: the agent's bytes stay in the store.
      try { writeNotebookBytes(ctx.root, working, readBlob(ctx, own.hash), { expectedHash: result.hash, mode: own.mode }); } catch {}
    }
  }
  fs.unlinkSync(safePath(ctx.root, INTENT));
}

const plainText = (rel, bytes) => !/\.crnb$/i.test(rel) && !bytes.includes(0) && Buffer.from(bytes.toString("utf8")).equals(bytes);

function isJson(bytes) {
  try { const value = JSON.parse(bytes.toString("utf8")); return value !== null && typeof value === "object"; } catch { return false; }
}

// Both texts, when they changed different passages; null when a person or an agent must choose.
function mergeText(ancestor, mine, theirs) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "context-room-assemble-"));
  try {
    for (const [name, bytes] of [["mine", mine], ["ancestor", ancestor], ["theirs", theirs]]) fs.writeFileSync(path.join(folder, name), bytes, { mode: 0o600 });
    const env = { ...process.env };
    for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"]) delete env[name];
    const merged = spawnSync("git", ["merge-file", "-p", "-q", "mine", "ancestor", "theirs"], { cwd: folder, env, timeout: 30_000,
      maxBuffer: 2 * (ancestor.length + mine.length + theirs.length) + 1024 * 1024 });
    if (merged.error || merged.status !== 0) return null;
    return isJson(mine) && isJson(theirs) && !isJson(merged.stdout) ? null : merged.stdout;
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
}

const hashOf = (version) => version?.hash || null;

// The agent received `version` with a refusal: it worked on its own file since, or says that its file is meant as it is.
function answered(previous, rel, own, version, replaces) {
  return Boolean(previous.received && Object.hasOwn(previous.received, rel) && previous.received[rel] === hashOf(version))
    && (hashOf(own) !== previous.refused?.[rel] || replaces.has(rel));
}

// The version an agent received and has worked on since. Its text continues from it.
const receivedStart = (previous, rel, own) => previous.received && Object.hasOwn(previous.received, rel) && hashOf(own) !== previous.refused?.[rel] ? previous.received[rel] : null;

// The human accepted another version of the file after this agent started. The agent's text goes onto that version here,
// or comes back to the agent: the human never has to put the two together. Null when the project did not move, or when
// its file is an edit nobody accepted: the human compares with that one.
function ontoAccepted(ctx, previous, mine, own, accepted, replaces) {
  const rel = mine.path, known = Boolean(previous.basedOn && Object.hasOwn(previous.basedOn, rel));
  const start = known ? previous.basedOn[rel] : previous.base[rel] || null, current = readProjectFile(ctx, rel);
  const stay = known ? { version: start, after: mine.after } : null;
  if (hashOf(current) === hashOf(start)) return known ? { version: current && { hash: current.hash, mode: current.mode }, after: mine.after } : null;
  if (hashOf(current) !== (accepted().get(rel) || null)) return stay;
  const version = current && { hash: storeBlob(ctx, current.bytes), mode: current.mode };
  if (hashOf(mine.after) === hashOf(version) || answered(previous, rel, own, version, replaces)) return { version, after: mine.after };
  if (!mine.after || !version) return { version, kind: "deleted" };
  // Its earlier text can already be inside the accepted one, through the change that held both.
  const holder = currentHolder(ctx, previous, rel, new Set(["assembled", "same-version"]));
  const inside = holder && tryProposal(ctx, holder)?.decisions[rel]?.status === "accepted" ? hashOf(previous.submitted?.[rel]) : null;
  const ancestor = inside || receivedStart(previous, rel, own) || hashOf(start);
  if (!ancestor) return { version, kind: "created" };
  const text = readBlob(ctx, mine.after.hash), from = readBlob(ctx, ancestor);
  if (!plainText(rel, text) || !plainText(rel, current.bytes)) return { version, kind: "binary" };
  const merged = plainText(rel, from) ? mergeText(from, text, current.bytes) : null;
  return merged ? { version, after: { ...mine.after, hash: storeBlob(ctx, merged) } } : { version, kind: "passage" };
}

// What becomes of one file this change and another change both hold. `kind` is set when nothing can be done alone.
function assembleFile(ctx, previous, mine, own, other, replaces) {
  const rel = mine.path, theirs = other.change;
  const mode = mine.after && (!mine.before || mine.after.mode !== mine.before.mode || !theirs.after ? mine.after.mode : theirs.after.mode);
  if (hashOf(mine.after) === hashOf(theirs.after)) return { reason: "same-version", after: mine.after && { ...mine.after, mode } };
  if (answered(previous, rel, own, theirs.after, replaces)) return { reason: "replaced", after: mine.after };
  if (!mine.after || !theirs.after) return { kind: "deleted" };
  // The version both texts started from. An agent whose earlier version is already inside the other one
  // continues from it; an agent that received a version and worked on it continues from that version.
  const inside = currentHolder(ctx, previous, rel, new Set(["assembled", "same-version"])) === other.proposal.id ? hashOf(previous.submitted?.[rel]) : null;
  const ancestor = inside || receivedStart(previous, rel, own) || (hashOf(mine.before) === hashOf(theirs.before) ? hashOf(mine.before) : null);
  if (!ancestor && !mine.before && !theirs.before) return { kind: "created" };
  const text = readBlob(ctx, mine.after.hash), their = readBlob(ctx, theirs.after.hash);
  if (!plainText(rel, text) || !plainText(rel, their)) return { kind: "binary" };
  if (!ancestor) return { kind: "base" };
  const start = readBlob(ctx, ancestor);
  const merged = plainText(rel, start) ? mergeText(start, text, their) : null;
  return merged ? { reason: "assembled", after: { hash: storeBlob(ctx, merged), mode } } : { kind: "passage" };
}

const CONFLICT_TEXT = {
  passage: "changed the same passage", binary: "changed it too, and this format cannot be assembled",
  deleted: "holds another version, and one of the two deletes the file", created: "also creates this file, with another text",
  base: "changed it from another starting version",
};

function refuseSamePassage(ctx, proposal, conflicts, basedOn) {
  const editRoot = path.join(ctx.root, proposal.workspace);
  if (Object.keys(basedOn).length) proposal.basedOn = { ...(proposal.basedOn || {}), ...basedOn };
  const listed = conflicts.map(({ path: rel, kind, version, from, own }) => {
    const copy = version ? `${STORE}/incoming/${proposal.id}/${version.hash.slice(0, 12)}/${rel}` : null;
    // A copy to read, outside the agent's folder: its own file stays as it wrote it.
    if (copy) atomicWrite(ctx.root, copy, readBlob(ctx, version.hash));
    proposal.received = { ...(proposal.received || {}), [rel]: hashOf(version) };
    proposal.refused = { ...(proposal.refused || {}), [rel]: hashOf(own) };
    return { path: rel, kind, other: from ? { change: from.id, title: from.title, submittedAt: from.submittedAt } : { change: null, title: "Accepted version", submittedAt: null },
      otherFile: copy ? path.join(ctx.root, copy) : null };
  });
  saveProposal(ctx, proposal);
  fail("local_proposal_same_passage", ["Nothing was submitted. Another version of the same files waits for review, or was accepted since you started.",
    ...listed.map((entry) => `${entry.path}: ${entry.other.change ? `"${entry.other.title}" (${entry.other.change})` : "the version the human accepted since"} ${CONFLICT_TEXT[entry.kind]}. ${entry.otherFile ? `Read its version: ${entry.otherFile}` : "Its version deletes the file."}`),
    `Bring what must stay into your own copy in ${editRoot}, then submit ${proposal.id} again: your version takes the place of the other one. If your file already says all of it, submit again with --replaces <path>.`].join("\n"),
  { change: proposal.id, editRoot, conflicts: listed });
}

/** The caller supplies the accepted corpus, never an unchecked working-tree snapshot. */
export function beginLocalProposal(projectRoot, { title, description = "", files = [], initialFiles = [], allowedPaths = [], requestId = "" } = {}) {
  if (!String(title || "").trim()) fail("local_proposal_title", "A proposal title is required.");
  const scopes = allowedPaths.map((entry) => {
    relative(entry.endsWith("/") ? entry.slice(0, -1) : entry);
    return entry;
  });
  return locked(projectRoot, (ctx) => {
    if (requestId && !/^[a-zA-Z0-9_-]{1,96}$/.test(requestId)) fail("local_proposal_request", "Invalid preparation request identifier.");
    if (!Array.isArray(initialFiles) || initialFiles.length > 256 || initialFiles.length && !requestId) fail("local_proposal_preparation", "Initial working files require a stable preparation request and a bounded file list.");
    const initial = new Map(); let initialBytes = 0;
    for (const file of initialFiles) {
      const rel = relative(file.path);
      if (!inScope(rel, scopes) || initial.has(rel)) fail("local_proposal_scope", "An initial working file is duplicated or outside the proposal scope.");
      if (typeof file.content !== 'string' && !Buffer.isBuffer(file.content)) fail("local_proposal_preparation", "Initial working content must be text or exact bytes.");
      const bytes = Buffer.from(file.content), mode = file.mode ?? files.find(base => base.path === rel)?.mode ?? 0o644;
      initialBytes += bytes.length;
      if (bytes.length > 32 * 1024 * 1024 || initialBytes > 64 * 1024 * 1024 || !Number.isInteger(mode) || mode < 0 || mode > 0o777) fail("local_proposal_preparation", "Initial working files exceed the bounded size or have an invalid mode.");
      initial.set(rel, { bytes, hash: hash(bytes), mode });
    }
    const key = requestId ? hash(requestId).slice(0, 32) : "";
    const id = requestId ? `local-${key.slice(0,8)}-${key.slice(8,12)}-${key.slice(12,16)}-${key.slice(16,20)}-${key.slice(20)}` : `local-${randomUUID()}`;
    const preparation = requestId ? revision({ title, description, allowedPaths: scopes, files: files.map(f => [f.path, hash(Buffer.from(f.content)), f.mode ?? 0o644]),
      ...(initial.size ? { initialFiles: [...initial].map(([rel, file]) => [rel, file.hash, file.mode]) } : {}) }) : null;
    if (requestId && fs.existsSync(safePath(ctx.root, `${STORE}/proposals/${id}.json`))) {
      const existing = readProposal(ctx, id);
      if (existing.preparation !== preparation) fail("local_proposal_request_conflict", "This preparation request already names different input.");
      return publicProposal(ctx, existing);
    }
    const workspace = `${STORE}/workspaces/${id}`;
    if (initial.size) {
      syncNotebookDirectory(path.dirname(ctx.store));
      makeNotebookDirectory(ctx.root, workspace);
    } else fs.mkdirSync(safePath(ctx.root, workspace), { recursive: true, mode: 0o700 });
    const base = Object.create(null);
    for (const file of files) {
      const rel = relative(file.path);
      if (!inScope(rel, scopes)) fail("local_proposal_scope", `Accepted document outside proposal scope: ${rel}`);
      if (Object.hasOwn(base, rel)) fail("local_proposal_path", `Duplicate document: ${rel}`);
      const bytes = Buffer.isBuffer(file.content) ? file.content : Buffer.from(file.content);
      const digest = storeBlob(ctx, bytes);
      const mode = file.mode ?? 0o644;
      base[rel] = { hash: digest, mode };
      const destination = safePath(ctx.root, `${workspace}/${rel}`);
      if (initial.size) makeNotebookDirectory(ctx.root, path.posix.dirname(`${workspace}/${rel}`));
      else fs.mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 });
      // Reflink where supported; Node falls back to independent bytes. Never hardlink drafts.
      const retained = requestId ? readBytes(ctx.root, `${workspace}/${rel}`) : null;
      const working = initial.get(rel), retainedWorking = working && retained?.hash === working.hash && retained.mode === working.mode;
      if (retained && (retained.hash !== digest || retained.mode !== mode) && !retainedWorking) fail("local_proposal_preparation_conflict", "Interrupted preparation contains newer bytes; nothing was overwritten.");
      if (!retained) fs.copyFileSync(safePath(ctx.root, blobPath(digest)), destination, fs.constants.COPYFILE_FICLONE | fs.constants.COPYFILE_EXCL);
      if (!retainedWorking) fs.chmodSync(destination, mode);
    }
    for (const [rel, working] of initial) {
      const retained = readBytes(ctx.root, `${workspace}/${rel}`);
      if (retained && !((retained.hash === working.hash && retained.mode === working.mode)
        || (retained.hash === base[rel]?.hash && retained.mode === base[rel]?.mode))) fail("local_proposal_preparation_conflict", "Interrupted preparation contains newer working content; nothing was overwritten.");
      // Complete and sync the initial working bytes before publishing the
      // proposal's replay receipt. Existing published requests return above.
      writeNotebookBytes(ctx.root, `${workspace}/${rel}`, working.bytes, { expectedHash: retained?.hash ?? null, mode: working.mode });
    }
    const now = new Date().toISOString();
    const proposal = { schemaVersion: 1, id, scope: "local", title: String(title).trim(), description,
      rootIdentity: ctx.rootIdentity, workspace, allowedPaths: scopes, base, ...(requestId ? { preparation } : {}),
      baseRevision: manifestRevision(base), ...(initial.size ? { initial: Object.fromEntries([...initial].map(([rel, file]) => [rel, { hash: file.hash, mode: file.mode }])) } : {}),
      status: "editing", createdAt: now, updatedAt: now, decisions: {} };
    saveProposal(ctx, proposal);
    return publicProposal(ctx, proposal);
  });
}

export function listLocalProposals(projectRoot, { readyOnly = false } = {}) {
  const ctx = context(projectRoot);
  const folder = safePath(ctx.root, `${STORE}/proposals`);
  if (!fs.existsSync(folder)) return [];
  return proposalIds(ctx).map((id) => publicProposal(ctx, readProposal(ctx, id)))
    .filter((proposal) => !readyOnly || proposal.status === "submitted")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function inspectLocalProposal(projectRoot, id) {
  const ctx = context(projectRoot);
  return publicProposal(ctx, readProposal(ctx, id));
}

const draftRevision = (proposal, working) => revision({ id: proposal.id, rootIdentity: proposal.rootIdentity, base: proposal.baseRevision, working: manifestRevision(working) });

function workingDraft(ctx, proposal, canRead) {
  if (proposal.status !== 'editing') fail('local_proposal_closed', 'This draft was submitted or reviewed. Open its review instead.');
  const working = workspaceManifest(ctx, proposal, { store: false, maxFiles: 256, maxBytes: 64 * 1024 * 1024 });
  const files = [...new Set([...Object.keys(proposal.base), ...Object.keys(working)])].sort();
  if (files.some(rel => !canRead(rel))) fail('local_proposal_scope', 'A draft document is no longer in the editable project scope.');
  return { id: proposal.id, title: proposal.title, status: proposal.status, working,
    revision: draftRevision(proposal, working),
    files: files.map(rel => ({ path: rel, kind: !working[rel] ? 'deleted' : !proposal.base[rel] ? 'added' : 'modified' })) };
}

/** Read working drafts without populating content storage or accepting bytes. */
export function readLocalProposalDraft(projectRoot, id, rel, { canRead = () => false } = {}) {
  const ctx = context(projectRoot), proposal = readProposal(ctx, id), draft = workingDraft(ctx, proposal, canRead);
  const { working, ...summary } = draft;
  if (rel === undefined) return summary;
  if (!draft.files.some(file => file.path === relative(rel))) fail('local_proposal_path', 'Choose a file retained by this draft.');
  const file = readBytes(ctx.root, `${proposal.workspace}/${rel}`, 16 * 1024 * 1024);
  if (!sameVersion(file, working[rel])) fail('local_proposal_stale', 'The working draft changed while opening it. Reload this version.');
  return { ...summary, path: rel, afterBase64: file?.bytes.toString('base64') ?? null };
}

export function writeLocalProposalDraft(projectRoot, id, { path: rel, content, expectedRevision } = {}, { canWrite = () => false } = {}) {
  return locked(projectRoot, ctx => {
    const proposal = readProposal(ctx, id), draft = workingDraft(ctx, proposal, canWrite);
    if (expectedRevision !== draft.revision) fail('local_proposal_stale', 'The saved draft changed. Your text is retained in the editor; reload the saved version before reconciling.');
    if (!draft.files.some(file => file.path === relative(rel)) || !/\.(?:md|markdown|txt)$/i.test(rel)) fail('local_proposal_scope', 'Only retained text documents can be edited here.');
    if (typeof content !== 'string' || Buffer.byteLength(content) > 16 * 1024 * 1024 || Buffer.from(content).toString('utf8') !== content) fail('local_proposal_size', 'Keep this draft within the supported UTF-8 text limit.');
    const current = draft.working[rel];
    writeNotebookBytes(ctx.root, `${proposal.workspace}/${rel}`, Buffer.from(content), { expectedHash: current?.hash ?? null, mode: current?.mode ?? proposal.base[rel]?.mode ?? 0o644 });
    proposal.updatedAt = new Date().toISOString(); saveProposal(ctx, proposal);
    return readLocalProposalDraft(ctx.root, id, rel, { canRead: canWrite });
  });
}

/** Freeze a change and add it to the project's proposal. Its text is assembled with the versions that already wait;
 * when that is impossible nothing is submitted, and the agent receives the other version. */
export function submitLocalProposal(projectRoot, id, { canWrite = () => true, expectedDraftRevision, replaces = [], acceptedFiles = () => [] } = {}) {
  return locked(projectRoot, (ctx) => {
    const previous = readProposal(ctx, id), proposal = { ...previous };
    const intended = new Set(replaces.map(relative));
    if (expectedDraftRevision !== undefined && workingDraft(ctx, proposal, canWrite).revision !== expectedDraftRevision) fail('local_proposal_stale', 'The draft changed before submission. Reload its saved version.');
    if (proposal.status === "set-aside") {
      fail("local_proposal_closed", "Every file of this change was set aside. Create a new change for further edits.");
    }
    if (["accepted", "rejected", "resolved", "settled"].includes(proposal.status) || Object.keys(proposal.decisions).length) {
      fail("local_proposal_closed", "A reviewed proposal cannot be resubmitted. Create a new proposal for further changes.");
    }
    const submitted = workspaceManifest(ctx, proposal);
    if (expectedDraftRevision !== undefined && draftRevision(proposal, submitted) !== expectedDraftRevision) fail('local_proposal_stale', 'The draft changed during submission. Reload its saved version.');
    // A version set aside stays aside as long as the agent does not write another one.
    const setAside = Object.fromEntries(Object.entries(proposal.setAside || {})
      .filter(([rel]) => sameVersion(submitted[rel], proposal.submitted?.[rel])));
    for (const entry of changesFor({ ...proposal, submitted })) {
      if (!setAside[entry.path] && !canWrite(entry.path)) fail("local_proposal_scope", `This document is no longer editable in the proposal: ${entry.path}`);
    }
    if (manifestRevision(submitted) !== manifestRevision(workspaceManifest(ctx, proposal))) {
      fail("local_proposal_conflict", "The workspace changed during submission. Retry when edits are finished.");
    }
    // A file the agent wrote without receiving it may still exist in the project. Record that
    // exact version: the review compares with it and acceptance requires it unchanged.
    const observed = Object.create(null);
    for (const rel of Object.keys(submitted)) {
      if (Object.hasOwn(proposal.base, rel)) continue;
      const current = readProjectFile(ctx, rel);
      if (current) observed[rel] = { hash: storeBlob(ctx, current.bytes), mode: current.mode };
    }
    if (Object.keys(observed).length) proposal.observed = observed;
    else delete proposal.observed;
    proposal.submitted = submitted;
    delete proposal.setAside;
    if (Object.keys(setAside).length) proposal.setAside = setAside;
    const changes = changesFor(proposal).filter((entry) => !setAside[entry.path]);
    for (const rel of intended) if (!changes.some((entry) => entry.path === rel)) fail("local_proposal_change", `--replaces names a file this change does not modify: ${rel}`);
    const others = submittedProposals(ctx, { except: id }), at = new Date().toISOString();
    const conflicts = [], written = [], setAsideElsewhere = [], assembly = { assembled: [], replaced: [], sameVersion: [] }, basedOn = {}, contained = {};
    let known = null;
    const accepted = () => known ||= new Map(acceptedFiles().map((entry) => [entry.path, hash(Buffer.from(entry.content))]));
    const assembled = Object.fromEntries(Object.entries(proposal.assembled || {}).filter(([rel]) => changes.some((entry) => entry.path === rel)));
    for (const original of changes) {
      const rel = original.path, own = original.after, other = pendingVersions(others, rel)[0], onto = ontoAccepted(ctx, previous, original, own, accepted, intended);
      if (onto?.kind) { conflicts.push({ path: rel, kind: onto.kind, version: onto.version, from: null, own }); continue; }
      let mine = original;
      if (onto) {
        // From now on the file is compared with that accepted version.
        proposal.observed = { ...(proposal.observed || {}), [rel]: onto.version };
        basedOn[rel] = onto.version;
        if (hashOf(onto.after) === hashOf(own)) contained[rel] = onto.version;
        mine = { ...original, before: onto.version, after: onto.after };
        (assembly.ontoAccepted ||= []).push({ path: rel });
      }
      if (other && !(onto && hashOf(mine.after) === hashOf(mine.before))) {
        const result = assembleFile(ctx, previous, mine, own, other, intended);
        if (result.kind) { conflicts.push({ path: rel, kind: result.kind, version: other.change.after, from: other.proposal, own }); continue; }
        const source = { change: other.proposal.id, title: other.proposal.title };
        setAsideElsewhere.push({ change: source.change, path: rel, entry: { by: "agent", reason: result.reason, into: id, at, revision: other.proposal.submittedRevision } });
        assembly[result.reason === "same-version" ? "sameVersion" : result.reason].push({ path: rel, ...source });
        if (result.reason !== "replaced") {
          const sources = [...(assembled[rel] || []), ...(other.proposal.assembled?.[rel] || []), ...(result.reason === "assembled" ? [source] : [])]
            .filter((entry, index, all) => entry.change !== id && all.findIndex((candidate) => candidate.change === entry.change) === index);
          if (sources.length) assembled[rel] = sources;
        }
        mine = { ...mine, after: result.after };
      }
      if (!sameVersion(mine.after, own)) {
        written.push({ path: rel, own: submitted[rel], result: mine.after });
        submitted[rel] = mine.after;
      }
    }
    // Refused: this record only keeps which version was received. Files, submission and other changes stay as they were.
    if (conflicts.length) refuseSamePassage(ctx, previous, conflicts, contained);
    if (Object.keys(basedOn).length) proposal.basedOn = { ...(previous.basedOn || {}), ...basedOn };
    delete proposal.assembled;
    if (Object.keys(assembled).length) proposal.assembled = assembled;
    delete proposal.received;
    delete proposal.refused;
    proposal.submittedRevision = submissionRevision(proposal, submitted);
    proposal.status = "submitted";
    proposal.submittedAt = at;
    proposal.updatedAt = at;
    // An agent can edit back everything it had submitted that is still pending: nothing is left to review.
    if (!changes.length && Object.keys(setAside).length) updateStatus(proposal);
    const linked = written.length || setAsideElsewhere.length;
    if (linked) writeJson(ctx.root, INTENT, { kind: "submission", change: id, submittedAt: at, revision: proposal.submittedRevision, written, setAside: setAsideElsewhere });
    try {
      for (const { path: rel, own, result } of written) writeNotebookBytes(ctx.root, `${proposal.workspace}/${rel}`, readBlob(ctx, result.hash), { expectedHash: own.hash, mode: result.mode });
      saveProposal(ctx, proposal);
    } catch (error) {
      if (linked) settleAssembly(ctx);
      throw error;
    }
    if (linked) settleAssembly(ctx);
    fs.rmSync(safePath(ctx.root, `${STORE}/incoming/${id}`), { recursive: true, force: true });
    return { ...publicProposal(ctx, proposal), assembly };
  });
}

function setAsideFiles(ctx, proposal, paths, entry) {
  const pending = new Set(pendingChanges(proposal).map((change) => change.path));
  const selected = paths.length ? [...new Set(paths.map(relative))] : [...pending];
  for (const rel of selected) {
    if (pending.has(rel)) continue;
    assertNotSetAside(ctx, proposal, rel);
    if (proposal.decisions[rel]) fail("local_proposal_closed", `${rel} already has a decision. A decided file cannot be set aside.`);
    fail("local_proposal_change", `${rel} does not wait for a decision in this change.`);
  }
  if (!selected.length) fail("local_proposal_closed", "No file of this change waits for a decision.");
  const at = new Date().toISOString();
  proposal.setAside = { ...(proposal.setAside || {}), ...Object.fromEntries(selected.map((rel) => [rel, { ...entry, at, revision: proposal.submittedRevision }])) };
  updateStatus(proposal);
  saveProposal(ctx, proposal);
  return { ...publicProposal(ctx, proposal), withdrawn: selected };
}

/** Agent boundary: take undecided files out of the proposal. It decides nothing, and only a human puts them back. */
export function withdrawLocalProposalFiles(projectRoot, id, { paths = [], reason = "", into = "" } = {}) {
  const note = String(reason || "").trim().slice(0, 2_000);
  if (!note) fail("local_proposal_reason", "Say why these files are withdrawn: --reason is required.");
  return locked(projectRoot, (ctx) => {
    const proposal = readProposal(ctx, id);
    if (into && (into === id || !tryProposal(ctx, into))) fail("local_proposal_missing", "--into must name another local change of this project.");
    return setAsideFiles(ctx, proposal, paths, { by: "agent", reason: "withdrawn", ...(into ? { into } : {}), note });
  });
}

/** Human UI boundary only. */
export function setAsideLocalProposalFiles(projectRoot, id, { paths = [], expectedRevision } = {}) {
  return locked(projectRoot, (ctx) => {
    const proposal = readProposal(ctx, id);
    if (!expectedRevision || expectedRevision !== proposal.submittedRevision) fail("local_proposal_stale", "The submitted proposal changed. Reload its review.");
    if (!Array.isArray(paths) || !paths.length) fail("local_proposal_path", "Choose the files to set aside.");
    return setAsideFiles(ctx, proposal, paths, { by: "human", reason: "set-aside" });
  });
}

/** Human UI boundary only. Put one version back in review, when no other version of the file waits. */
export function restoreLocalProposalFile(projectRoot, id, { path: rel } = {}) {
  return locked(projectRoot, (ctx) => {
    const proposal = readProposal(ctx, id);
    if (!proposal.setAside?.[relative(rel)] || !changesFor(proposal).some((entry) => entry.path === rel)) fail("local_proposal_change", "This file was not set aside in this change.");
    const [other] = pendingVersions(submittedProposals(ctx, { except: id }), rel);
    if (other) fail("local_proposal_pending_elsewhere", `Another version of ${rel} waits for a decision in "${other.proposal.title}". Decide it or set it aside first.`,
      { path: rel, change: other.proposal.id, title: other.proposal.title });
    const { [rel]: restored, ...rest } = proposal.setAside;
    delete proposal.setAside;
    if (Object.keys(rest).length) proposal.setAside = rest;
    updateStatus(proposal);
    saveProposal(ctx, proposal);
    return publicProposal(ctx, proposal);
  });
}

export function readLocalProposalFile(projectRoot, id, rel) {
  const ctx = context(projectRoot);
  const proposal = readProposal(ctx, id);
  const change = changesFor(proposal).find((entry) => entry.path === relative(rel));
  if (!change) fail("local_proposal_change", "This file has no submitted change.");
  assertNotSetAside(ctx, proposal, change.path);
  return { ...change, proposalId: id, revision: proposal.submittedRevision,
    beforeBytes: change.before ? readBlob(ctx, change.before.hash) : null,
    afterBytes: change.after ? readBlob(ctx, change.after.hash) : null,
    // The human accepted another version than the agent's.
    ...(change.decision?.accepted ? { acceptedBytes: readBlob(ctx, change.decision.accepted.hash) } : {}) };
}

// What a decided change leaves in the project; the agent's version as long as nothing is decided.
function decidedVersion(change) {
  return change.decision?.status === "rejected" ? change.before : change.decision?.accepted || change.after;
}

/** Block fingerprints of every submitted text change, compared across files, each decided file as it was decided:
 * a block never counts as kept in a file that was rejected, or accepted without it. Read-only. */
export function readLocalProposalBlockMap(projectRoot, id, options) {
  const ctx = context(projectRoot), proposal = readProposal(ctx, id);
  const text = (side) => side ? readBlob(ctx, side.hash).toString("utf8") : null;
  return { proposalId: id, revision: proposal.submittedRevision,
    ...proposalBlockMap(publicProposal(ctx, proposal).changes.map((change) => ({ path: change.path, kind: change.kind, before: text(change.before), after: text(decidedVersion(change)) })), options) };
}

export function readLocalProposalResource(projectRoot, id, rel, { side = "after", expectedRevision } = {}) {
  const ctx = context(projectRoot), proposal = readProposal(ctx, id);
  if (expectedRevision !== proposal.submittedRevision || !["before", "after"].includes(side)) fail("local_proposal_stale", "The rendered document revision changed.");
  const file = side === "before" ? beforeVersion(proposal, relative(rel)) : proposal.submitted?.[relative(rel)];
  if (!file) fail("local_proposal_change", "The resource is absent from this version.");
  return readBlob(ctx, file.hash);
}

function finalizeDecision(ctx, proposal, journal, onAccepted) {
  if (onAccepted) onAccepted({ path: journal.path, bytes: journal.after ? readBlob(ctx, journal.after.hash) : null,
    mode: journal.after?.mode || null, at: journal.at });
  const accepted = readJson(ctx.root, `${STORE}/accepted.json`) || { schemaVersion: 1, files: {} };
  if (journal.after) accepted.files[journal.path] = journal.after;
  else accepted.files[journal.path] = null;
  writeJson(ctx.root, `${STORE}/accepted.json`, accepted);
  // `accepted`: the human's version, when it is not the agent's.
  proposal.decisions[journal.path] = { status: "accepted", revision: journal.revision, at: journal.at,
    ...(journal.after && !sameVersion(journal.after, afterVersion(proposal, journal.path)) ? { accepted: journal.after } : {}) };
  updateStatus(proposal);
  saveProposal(ctx, proposal);
  writeJson(ctx.root, `${STORE}/journal/${proposal.id}.json`, { ...journal, status: "complete" });
}

function updateStatus(proposal) {
  const changes = changesFor(proposal), inReview = changes.filter((entry) => !proposal.setAside?.[entry.path]);
  const states = new Set(inReview.filter((entry) => entry.decision).map((entry) => entry.decision.status));
  if (inReview.some((entry) => !entry.decision)) proposal.status = "submitted";
  else if (states.size) proposal.status = states.size > 1 ? "resolved" : states.has("accepted") ? "accepted" : "rejected";
  else if (changes.length) proposal.status = "set-aside";
  proposal.updatedAt = new Date().toISOString();
}

function recover(ctx, proposal, onAccepted) {
  const rel = `${STORE}/journal/${proposal.id}.json`;
  const journal = readJson(ctx.root, rel);
  if (!journal || journal.status !== "applying") return;
  const current = readBytes(ctx.root, journal.path);
  if (sameVersion(current, journal.after)) finalizeDecision(ctx, proposal, journal, onAccepted);
  else if (sameVersion(current, journal.before)) writeJson(ctx.root, rel, { ...journal, status: "not-applied" });
  else if (!current && journal.claim && sameVersion(readBytes(ctx.root, journal.claim), journal.before)) {
    fs.copyFileSync(safePath(ctx.root, journal.claim), safePath(ctx.root, journal.path), fs.constants.COPYFILE_EXCL);
    writeJson(ctx.root, rel, { ...journal, status: "not-applied" });
  }
  else fail("local_proposal_recovery_conflict", `Application was interrupted and ${journal.path} changed. Both stored versions are preserved.`);
}

// Say what changed in the project file, and the way forward. Never overwrite it.
function targetChanged(rel, expected, current) {
  const what = !expected ? `${rel} now exists in the project, but this proposal expects no file there.`
    : !current ? `${rel} was removed from the project after this proposal was made.`
    : expected.hash === current.hash ? `${rel} changed permissions in the project after this proposal was made.`
    : `${rel} was edited in the project after this proposal was made.`;
  fail("local_proposal_conflict", `${what} No file was overwritten. Choose Compare with current file to review this change against the project file, or reject it.`,
    { path: rel, expected: expected ? "present" : "absent", current: current ? "present" : "absent", action: "compare-current" });
}

/** Human UI boundary only. Review one undecided change against the current project file. */
export function rebaseLocalProposalFile(projectRoot, id, { path: rel, expectedRevision } = {}) {
  return locked(projectRoot, (ctx) => {
    const proposal = readProposal(ctx, id);
    if (!expectedRevision || expectedRevision !== proposal.submittedRevision) fail("local_proposal_stale", "The submitted proposal changed. Reload its review.");
    const change = changesFor(proposal).find((entry) => entry.path === relative(rel));
    if (!change) fail("local_proposal_change", "This file has no submitted change.");
    assertNotSetAside(ctx, proposal, change.path);
    if (change.decision) fail("local_proposal_closed", "This file already has a decision.");
    assertNewestVersion(ctx, proposal, change.path);
    const current = readProjectFile(ctx, change.path);
    if (sameVersion(current, change.before)) fail("local_proposal_stale", `${rel} is unchanged in the project. Reload the review.`);
    proposal.observed = { ...(proposal.observed || {}), [change.path]: current ? { hash: storeBlob(ctx, current.bytes), mode: current.mode } : null };
    proposal.submittedRevision = submissionRevision(proposal, proposal.submitted);
    // The project file may already hold the agent's version: nothing is left to decide for it.
    // Recorded (who, when, why) in settledFiles, never as a decision. All files settled: status "settled".
    const remaining = changesFor(proposal);
    const settled = !remaining.some((entry) => entry.path === change.path);
    const at = new Date().toISOString();
    if (settled) {
      proposal.settledFiles = { ...(proposal.settledFiles || {}), [change.path]: { by: "human", via: "compare-current",
        reason: current ? "already-in-project" : "deleted-both-sides", revision: expectedRevision, at } };
      if (remaining.length) updateStatus(proposal);
      else proposal.status = "settled";
    }
    proposal.updatedAt = at;
    saveProposal(ctx, proposal);
    return { ...publicProposal(ctx, proposal), settled };
  });
}

/** Human UI boundary only. No agent-facing decision command. */
export function decideLocalProposalFile(projectRoot, id, { path: rel, decision, expectedRevision, content } = {}, { canWrite = () => true, beforeApply, onAccepted } = {}) {
  return locked(projectRoot, (ctx) => {
    const proposal = readProposal(ctx, id);
    recover(ctx, proposal, onAccepted);
    settleAssembly(ctx);
    if (proposal.setAside && typeof rel === "string") assertNotSetAside(ctx, proposal, rel);
    if (!expectedRevision || expectedRevision !== proposal.submittedRevision) fail("local_proposal_stale", "The submitted proposal changed. Reload its review.");
    const change = changesFor(proposal).find((entry) => entry.path === relative(rel));
    if (!change) fail("local_proposal_change", "This file has no submitted change.");
    if (!["accepted", "rejected"].includes(decision)) fail("local_proposal_decision", "Choose accept or reject.");
    if (decision === "accepted" && !canWrite(rel)) fail("local_proposal_scope", `This document is no longer editable in the proposal: ${rel}`);
    if (change.decision) {
      // The same gesture again (a lost answer) is done already. Another text was not written: that is said.
      const same = change.decision.status === decision;
      if (same && (decision === "rejected" || (decidedVersion(change)?.hash || null) === (content === undefined ? change.after?.hash || null : hash(Buffer.from(content))))) return publicProposal(ctx, proposal);
      fail("local_proposal_closed", same ? "This file is already accepted, with another text. Your version was not written." : "This file already has a decision.");
    }
    if (submissionRevision(proposal, workspaceManifest(ctx, proposal)) !== proposal.submittedRevision) {
      fail("local_proposal_stale", "The agent changed the workspace after submission. Submit and review the new version.");
    }
    assertNewestVersion(ctx, proposal, rel);
    // This is the version the human decided. Older versions of the file still waiting elsewhere go aside with it.
    const at = new Date().toISOString();
    const older = pendingVersions(submittedProposals(ctx, { except: id }), rel).map(({ proposal: other }) => ({ change: other.id, path: rel,
      entry: { by: "human", reason: "newer-decided", into: id, at, revision: other.submittedRevision } }));
    const announceOlder = () => { if (older.length) writeJson(ctx.root, INTENT, { kind: "decision", change: id, path: rel, revision: expectedRevision, setAside: older }); };
    if (decision === "rejected") {
      announceOlder();
      proposal.decisions[rel] = { status: decision, revision: expectedRevision, at: new Date().toISOString() };
      updateStatus(proposal);
      saveProposal(ctx, proposal);
      settleAssembly(ctx);
      return publicProposal(ctx, proposal);
    }
    const current = readBytes(ctx.root, rel);
    if (!sameVersion(current, change.before)) targetChanged(rel, change.before, current);
    const after = content === undefined ? change.after : { hash: storeBlob(ctx, Buffer.from(content)), mode: change.after?.mode || change.before?.mode || 0o644 };
    if (beforeApply) beforeApply({ path: rel, bytes: after ? readBlob(ctx, after.hash) : null, mode: after?.mode || null });
    const claim = change.before ? `${STORE}/recovery/${randomUUID()}` : null;
    const journal = { status: "applying", path: rel, before: change.before, after, claim,
      revision: expectedRevision, at: new Date().toISOString() };
    announceOlder();
    writeJson(ctx.root, `${STORE}/journal/${proposal.id}.json`, journal);
    // Recheck after preparing recovery evidence and immediately before touching the source.
    const applying = readBytes(ctx.root, rel);
    if (!sameVersion(applying, change.before)) targetChanged(rel, change.before, applying);
    if (claim) {
      fs.mkdirSync(path.dirname(safePath(ctx.root, claim)), { recursive: true, mode: 0o700 });
      fs.renameSync(safePath(ctx.root, rel), safePath(ctx.root, claim));
      if (!sameVersion(readBytes(ctx.root, claim), change.before)) {
        if (!readBytes(ctx.root, rel)) fs.copyFileSync(safePath(ctx.root, claim), safePath(ctx.root, rel), fs.constants.COPYFILE_EXCL);
        fail("local_proposal_conflict", `A concurrent edit was preserved in ${claim}. Reload the review.`);
      }
    }
    if (after) {
      const temporary = `${STORE}/recovery/${randomUUID()}.new`;
      atomicWrite(ctx.root, temporary, readBlob(ctx, after.hash), after.mode);
      fs.mkdirSync(path.dirname(safePath(ctx.root, rel)), { recursive: true, mode: 0o700 });
      // A destination created after the claim wins. Never replace a newer writer.
      try { fs.linkSync(safePath(ctx.root, temporary), safePath(ctx.root, rel)); }
      finally { fs.unlinkSync(safePath(ctx.root, temporary)); }
    }
    finalizeDecision(ctx, proposal, journal, onAccepted);
    settleAssembly(ctx);
    return publicProposal(ctx, proposal);
  }, id);
}

export function readAcceptedLocalProposalFile(projectRoot, rel) {
  const ctx = context(projectRoot);
  const accepted = readJson(ctx.root, `${STORE}/accepted.json`);
  if (!accepted || !Object.hasOwn(accepted.files, relative(rel))) return undefined;
  const version = accepted.files[rel];
  return version ? { ...version, bytes: readBlob(ctx, version.hash) } : null;
}
