import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { deserialize, serialize } from "node:v8";

import { sourceHolds } from "./source_trace.mjs";

// T-vitesse. The answers of a project page, kept by the Hub. An answer is given again only after every source it was
// made from was looked at again and still says the same: a changed file is never shown in its old state. A project that
// changes is read again in the background, so the next visit finds its answer ready. useDisk() keeps a copy in the
// private folder of the Hub, so the answers are there right after a restart: they are checked in the same way.
const MAX_KEPT_BYTES = 96 * 1024 * 1024;
const MAX_JOINS = 3;
const MAX_AGE_MS = 10 * 60_000;
// « 3 days ago », a snooze that ends: past this age an answer is read again before it is given.
const MAX_KEPT_MS = 24 * 60 * 60_000;

// A project that nobody visited for this long is « away ».
const AWAY_AFTER_MS = 60 * 60_000;
// Visited this recently, its page is open.
const OPEN_MS = 2 * 60_000;

const rootOf = (key) => key.split("\0", 1)[0];

/**
 * events(root): how many changes the file watcher saw in this folder, or null when nothing watches it.
 * gitState(root): resolves { events, digest }: `git status` and the stamp of every file it names.
 */
export function createKeptAnswers({ events, gitState, maxBytes = MAX_KEPT_BYTES }) {
  const entries = new Map();
  const runs = new Map();
  const visits = new Map();
  const reads = {};
  let clock = 0;
  let bytes = 0;
  let disk = null;
  let checked = 0;

  const drop = (key) => {
    const entry = entries.get(key);
    if (!entry) return;
    entries.delete(key);
    bytes -= entry.bytes;
  };

  const keep = (entry) => {
    drop(entry.key);
    entries.set(entry.key, entry);
    bytes += entry.bytes;
    for (const other of entries.keys()) { if (bytes <= maxBytes || other === entry.key) break; drop(other); }
  };

  // The checks asked in one turn of the loop are made together, after it: a page asks ten answers made from the same
  // files, and each file is looked at once.
  let asked = null;
  function holds(entry) {
    if (!asked) {
      asked = new Map();
      // An error here has no request to go to: the answer does not hold, and the Hub goes on.
      setImmediate(() => {
        const checks = asked;
        asked = null;
        try { check(checks); } catch { for (const { resolve } of checks.values()) resolve(false); }
      });
    }
    let item = asked.get(entry);
    if (!item) {
      item = {};
      item.promise = new Promise((resolve) => { item.resolve = resolve; });
      asked.set(entry, item);
    }
    return item.promise;
  }

  function check(checks) {
    checked += 1;
    // Last, and in one go: nothing runs between this check and the answer.
    const settle = (items, unmoved) => {
      const seen = new Map();
      for (const [entry, { resolve }] of items) {
        let same = false;
        try {
          same = unmoved && entry.parents.every((parent) => entries.get(parent.key) === parent)
            && [entry, ...entry.parents].every((item) => item.sources.every((source) => sourceHolds(source, seen)));
        } catch {}
        resolve(same);
      }
    };
    const groups = new Map();
    for (const item of checks) {
      const moved = [item[0], ...item[0].parents].flatMap(({ worktrees }) => [...worktrees]).filter(([root, seen]) => seen.events == null || events(root) !== seen.events);
      const key = [...new Set(moved.map(([root]) => root))].sort().join("\0");
      if (!groups.has(key)) groups.set(key, { items: [], moved: [] });
      groups.get(key).items.push(item);
      groups.get(key).moved.push(...moved);
    }
    for (const [key, { items, moved }] of groups) {
      if (!moved.length) { settle(items, true); continue; }
      const states = new Map(key.split("\0").map((root) => [root, gitState(root).catch(() => null)]));
      void Promise.all(moved.map(async ([root, seen]) => {
        const now = await states.get(root);
        if (!seen.digest || now?.digest !== seen.digest) return seen;
        seen.events = now.events;
        return null;
      })).then((results) => {
        const broken = new Set(results);
        const same = ([entry]) => [entry, ...entry.parents].every((item) => [...item.worktrees.values()].every((seen) => !broken.has(seen)));
        settle(items.filter(same), true);
        settle(items.filter((item) => !same(item)), false);
      }).catch(() => settle(items, false));
    }
  }

  function start(key, read) {
    const name = key.split("\0")[1] || key;
    reads[name] = (reads[name] || 0) + 1;
    const run = { key, read, started: ++clock, waiters: 0, cancelled: false, entry: null, promise: null, cancel: null };
    run.promise = Promise.resolve().then(() => read({ onCancel: (cancel) => { run.cancel = cancel; } })).then(({ value, trace = null, worktrees = [], parents = [] }) => {
      run.value = value;
      // Without a complete list of its sources, an answer serves the requests that wait for it, and no other.
      if (!trace || trace.opaque || run.cancelled || parents.some((parent) => !parent)) return run;
      const known = new Map(worktrees);
      for (const root of trace.worktrees) if (!known.has(root) && !parents.some((parent) => parent.worktrees.has(root))) return run;
      const size = trace.bytes + trace.sources.reduce((sum, source) => sum + 2 * source[1].length + 160, 0);
      run.entry = { key, read, value, sources: trace.sources, worktrees: known, parents, bytes: size, started: run.started, usedAt: Date.now(), madeAt: Date.now() };
      keep(run.entry);
      disk?.dirty.add(rootOf(key));
      return run;
    }).finally(() => { if (runs.get(key) === run) runs.delete(key); });
    runs.set(key, run);
    return run;
  }

  async function reread(entry) {
    const run = start(entry.key, entry.read);
    // The background waits for it too: a visitor who leaves does not stop it.
    run.waiters += 1;
    await run.promise.then(() => { if (run.entry) run.entry.usedAt = entry.usedAt; }, () => drop(entry.key));
  }

  /**
   * The answer of `read`, or the kept one. read() resolves { value, trace, worktrees, parents }.
   * onLeave(callback): the caller tells when it no longer waits; a read nobody waits for is cancelled.
   * ahead: the Hub asks for itself, nobody visits the project.
   */
  async function entryOrValue(key, read, { fresh = false, onLeave = null, ahead = false } = {}) {
    const asked = ++clock;
    const root = rootOf(key);
    if (!ahead) visits.set(root, Date.now());
    loadFromDisk(root);
    for (let join = 0; ; join += 1) {
      const kept = entries.get(key);
      if (kept && !(fresh && kept.started < asked) && Date.now() - kept.madeAt < MAX_KEPT_MS && (kept.started > asked || await holds(kept)) && entries.get(key) === kept) {
        entries.delete(key);
        entries.set(key, kept);
        kept.usedAt = Date.now();
        kept.read ||= read;
        // « 3 days ago » moves without any file: an old answer is given, then read again.
        if (Date.now() - kept.madeAt > MAX_AGE_MS && !runs.has(key)) void reread(kept);
        return { value: kept.value, entry: kept };
      }
      const current = runs.get(key);
      const joined = current && !current.cancelled && !fresh ? current : start(key, read);
      joined.waiters += 1;
      onLeave?.(() => { joined.waiters -= 1; if (!joined.waiters && runs.get(key) === joined && joined.cancel) { joined.cancelled = true; joined.cancel(); } });
      const run = await joined.promise;
      // A read that began before this request is checked, as a kept answer is. When it cannot be, it is not used.
      if (run.started > asked || run.cancelled || join >= MAX_JOINS || run.entry && await holds(run.entry)) return { value: run.value, entry: run.entry };
    }
  }

  // One file per project. Its first line signs the rest: a copy that this Hub did not write is never read. The next one
  // says which code, Node and settings made it: another one never reads it.
  const fileOf = (root) => path.join(disk.folder, createHash("sha256").update(root).digest("hex").slice(0, 32) + ".answers");

  function loadFromDisk(root) {
    if (!disk || disk.loaded.has(root)) return;
    disk.loaded.add(root);
    let file = null;
    try { file = fs.readFileSync(fileOf(root)); } catch { return; }
    try {
      const end = file.indexOf("\n");
      const data = file.subarray(end + 1);
      const signature = disk.sign(data);
      if (!signature || file.toString("latin1", 0, Math.max(end, 0)) !== signature) throw new Error("not signed by this Hub");
      const head = disk.stamp + "\n";
      if (data.toString("latin1", 0, head.length) !== head) return;
      const saved = deserialize(data.subarray(head.length));
      if (saved.root !== root) return;
      const made = new Map(saved.answers.map(({ parents, worktrees, sources, ...answer }) => [answer.key, {
        ...answer, sources: Array.from(sources, (index) => saved.sources[index]), read: null, started: 0, parents, worktrees: new Map(worktrees.map(([worktree, digest]) => [worktree, { events: null, digest }])),
      }]));
      const newer = new Set(entries.keys());
      for (const entry of made.values()) {
        entry.parents = entry.parents.map((key) => newer.has(key) ? null : made.get(key));
        if (!newer.has(entry.key) && entry.parents.every(Boolean)) keep(entry);
      }
    } catch { try { fs.unlinkSync(fileOf(root)); } catch {} }
  }

  const privateFolder = () => {
    fs.mkdirSync(disk.folder, { recursive: true, mode: 0o700 });
    if ((fs.statSync(disk.folder).mode & 0o777) !== 0o700) fs.chmodSync(disk.folder, 0o700);
  };

  function save(root) {
    if (!disk?.dirty.delete(root)) return;
    disk.savedAt.set(root, Date.now());
    // The answers of a project are made from much the same files: each source is written once.
    const table = new Map();
    const indexOf = (source) => {
      const name = source.join("\0");
      if (!table.has(name)) table.set(name, [table.size, source]);
      return table.get(name)[0];
    };
    const answers = [...entries.values()].filter((entry) => rootOf(entry.key) === root && [...entry.worktrees.values()].every((seen) => seen.digest)
      && entry.parents.every((parent) => entries.get(parent.key) === parent && rootOf(parent.key) === root))
      .map(({ key, value, sources, worktrees, parents, bytes: size, usedAt, madeAt }) => ({
        key, value, sources: Uint32Array.from(sources, indexOf), worktrees: [...worktrees].map(([worktree, seen]) => [worktree, seen.digest]), parents: parents.map((parent) => parent.key), bytes: size, usedAt, madeAt,
      }));
    const target = fileOf(root);
    const temporary = `${target}.${process.pid}.tmp`;
    try {
      const data = Buffer.concat([Buffer.from(disk.stamp + "\n", "latin1"), serialize({ root, sources: [...table.values()].map(([, source]) => source), answers })]);
      const signature = disk.sign(data);
      if (!signature) return;
      privateFolder();
      fs.rmSync(temporary, { force: true });
      fs.writeFileSync(temporary, Buffer.concat([Buffer.from(signature + "\n", "latin1"), data]), { mode: 0o600, flag: "wx" });
      fs.renameSync(temporary, target);
    } catch { try { fs.unlinkSync(temporary); } catch {} }
  }

  return {
    /**
     * Keeps a copy of the answers in `folder`. `stamp`: one line that names the code and the settings that make them.
     * sign(bytes): the signature of a copy, or "" when it cannot be made: then no copy is written, and none is read.
     */
    useDisk(folder, stamp, sign) {
      disk = { folder, stamp, sign, loaded: new Set(), dirty: new Set(), savedAt: new Map() };
      try { privateFolder(); } catch {}
    },
    /** Writes the answers of `root` that changed, at most once per `everyMs`. */
    save(root, everyMs = 0) { if (Date.now() - (disk?.savedAt.get(root) || 0) >= everyMs) save(root); },
    saveAll() { for (const root of [...disk?.dirty || []]) save(root); },
    /** Removes the copies of the projects that are not in `roots` any more, and what is kept of one that just left. */
    prune(roots) {
      if (!disk) return;
      for (const root of disk.roots || []) if (!roots.includes(root)) { disk.dirty.delete(root); for (const key of [...entries.keys()]) if (rootOf(key) === root) drop(key); }
      disk.roots = roots;
      const known = new Set(roots.map((root) => path.basename(fileOf(root))));
      let names = [];
      try { names = fs.readdirSync(disk.folder); } catch {}
      for (const name of names) if (/\.(?:answers|tmp)$/.test(name) && !known.has(name)) try { fs.unlinkSync(path.join(disk.folder, name)); } catch {}
    },
    visitedAt: (root) => visits.get(root) || 0,
    get: async (key, read, options) => (await entryOrValue(key, read, options)).value,
    entry: entryOrValue,
    peek: (key) => entries.get(key)?.value ?? null,
    /** Reads again, in the background, each answer of `prefix` that no longer holds. Resolves the time it took. */
    async refresh(prefix) {
      // The checks count too: a git status and a look at thousands of files, even when nothing has to be read again.
      const startedAt = performance.now();
      for (const entry of [...entries.values()].filter((item) => item.key.startsWith(prefix))) {
        // Without its `read`, an answer from the disk waits for the first request.
        if (!entry.read || entries.get(entry.key) !== entry || runs.has(entry.key)) continue;
        if (await holds(entry)) continue;
        await reread(entry);
      }
      return performance.now() - startedAt;
    },
    forget(prefix) { for (const key of [...entries.keys()]) if (key.startsWith(prefix)) drop(key); disk?.loaded.delete(rootOf(prefix)); },
    stats: () => ({ reads: { ...reads }, checked, answers: entries.size, bytes, sources: [...entries.values()].reduce((sum, entry) => sum + entry.sources.length, 0) }),
  };
}

/**
 * Keeps the answers ready, one project at a time, never two: `warm(root)` once after the start, `refresh(root)` after a
 * change has settled. A project somebody looks at then rests `rests` times what its refresh took. All the others share one
 * rest, of `quietRests` times: agents that write all day cost under one per cent of a core. A project that nobody visited
 * for an hour is read every awayMs at most. refresh() resolves the milliseconds spent.
 */
export function createAnswerKeeper({ refresh, warm, visitedAt = () => Date.now(), quietMs = 1_500, awayMs = 5 * 60_000, sweepMs = 15 * 60_000, rests = 50, quietRests = 200 }) {
  const waiting = [];
  const changed = new Map();
  const known = new Set();
  const warmed = new Set();
  let timer = null;
  let busy = false;
  const restUntil = new Map();
  const looked = (root) => Date.now() - visitedAt(root) < OPEN_MS;
  const dueAt = (root) => Math.max(changed.get(root), restUntil.get(looked(root) ? root : "") || 0);
  let closed = false;

  const plan = () => {
    clearTimeout(timer);
    if (closed || busy) return;
    const due = waiting.length ? 0 : Math.min(...[...changed.keys()].map(dueAt));
    if (!Number.isFinite(due)) return;
    timer = setTimeout(step, Math.max(20, due - Date.now()));
    timer.unref?.();
  };
  const step = async () => {
    busy = true;
    const root = waiting.shift();
    try {
      if (root) await warm(root);
      else {
        const next = [...changed.keys()].sort((a, b) => dueAt(a) - dueAt(b))[0];
        changed.delete(next);
        const took = await refresh(next) || 0;
        const open = looked(next);
        restUntil.set(open ? next : "", Date.now() + took * (open ? rests : quietRests));
      }
    } catch {} finally { busy = false; plan(); }
  };
  // A source outside every watched folder (the settings of an agent, for one) names no project: look at all, now and then.
  const sweep = setInterval(() => { for (const root of known) if (!changed.has(root)) changed.set(root, Date.now()); plan(); }, sweepMs);
  sweep.unref?.();
  return {
    changed(root) {
      known.add(root);
      const now = Date.now();
      if (now - visitedAt(root) < AWAY_AFTER_MS) changed.set(root, now + quietMs);
      else if (!changed.has(root)) changed.set(root, now + awayMs);
      plan();
    },
    // A project that changed before its turn is made ready all the same.
    warm(roots) { for (const root of roots) if (!warmed.has(root)) { warmed.add(root); known.add(root); waiting.push(root); } plan(); },
    idle: () => !busy && !waiting.length && !changed.size,
    close() { closed = true; clearTimeout(timer); clearInterval(sweep); waiting.length = 0; changed.clear(); },
  };
}
