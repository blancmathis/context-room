import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createContextRoomDeviceService, createLocalDocumentationProposal, createMemoryServer, initializeContextRoomProject, reduceWatchedPathsByAgent, removeWatchedPathByAgent, submitLocalDocumentationProposal, writeDocReviewDecision, writeGlobalContextRoomPreferences } from "../../src/context_room.mjs";
import { contextHubHostRoot, registerContextHubProject, registerContextHubSharedRepository } from "../../src/context_hub.mjs";
import { connectSharedContext, createSharedProposal, initializeSharedRepository, publishSharedProposal } from "../../src/shared_context.mjs";
import { removeNotebookSharedFixture } from "../fixtures/notebook_shared.mjs";
import { atlasAgents, globalAgents } from "./juice-agents.mjs";
import { htmlFiles } from "./juice-html-pages.mjs";
import { HOSTILE_PAGE, READING_PAGE, READING_RULES, READ_ONLY, SYNC, SYNC_CHANGE, SYNC_ORDER } from "./juice-pages.mjs";

// A temporary Hub with the names of the design's demo site (Atlas, Field Notes, …), for the new page.
// The real ~/.context-room and the Hub on 4319 are never read.
const ATLAS = {
  Guide: ["Start here*", "How a change travels*", "What stays on your device*", "Find*"],
  Overview: ["Welcome to Atlas", "How Atlas works", "Project roadmap", "Glossary", "Release history", "Known limits"],
  Engineering: ["System overview", "Data model", "How offline sync works", "Retry rules", "Release checklist", "Conflict resolution", "Local cache schema", "Background queue limits", "Storage migration v4", "Telemetry events", "Sync error codes", "API rate limits", "Sync speed*"],
  Product: ["Product vision", "User journeys", "Onboarding flow", "Offline banner copy", "Export formats", "Keyboard shortcuts", "Search experience", "Pricing notes", "Launch report*"],
  Decisions: ["Decision log", "Platform strategy", "Permissions model", "Local first", "Why Markdown", "Release cadence"],
};
const FIELD_NOTES = {
  Research: ["Interview guide", "Research consent", "Session checklist", "Card sort results", "Diary study prompts", "Moderator script"],
  Overview: ["Welcome", "Roadmap"],
};
const FILL = { Overview: ["Welcome", "Roadmap", "Glossary"], Engineering: ["System overview", "Data model"], Product: ["Product vision"] };
const OTHERS = ["Orbit", "Meridian", "Northstar", "Forma", "Sunday Studio", "Ledger", "Harbor", "Kite", "Tide", "Pine"];
const AGO = { "How offline sync works": 18, "How a change travels": 40, "Retry rules": 60, "Release checklist": 180 };
export const HOSTILE = "A <img src=x onerror=window.hacked=1> title";
export const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function body(title, html) {
  const text = title + " says how this part behaves, and what it must never do.";
  return html
    ? "<!doctype html>\n<html><head><meta charset=\"utf-8\"><title>" + title + "</title></head><body><h1>" + title + "</h1><p>" + text + "</p></body></html>\n"
    : "# " + title + "\n\n" + text + "\n\nThe step runs again every 30 seconds until it works.\n";
}

/** `decisions`: more projects, one for each kind of decision of the start page and of the list.
 * `settings`: devices can connect, and two shared repositories exist; Harbor is connected to the first one.
 * `agents`: the agent files of the demo, for Global and for Atlas (juice-agents.mjs), in the temporary HOME.
 * `reviews`: projects of a test, `{ title: { before: {file: text}, after: {file: text, or null when it is removed}, readOnly, git } }`: `before` is accepted, `after` waits.
 * `teams`: projects whose docs are in a repository of a team, on this disk only: `{ title: {file: text} }` is what main has.
 * `assistant`: a Codex of a test (syntheticCodex) and its `audio`; `mention` receives what « @ Codex » sends.
 * `home`: « / » alone leads to the start page, as in the application of the Mac.
 * `pages`: the address the hostile page of Orbit tries to reach; HTML pages, an image and a PDF come with it (juice-html-pages.mjs). */
export async function juiceHub({ port = 0, decisions = false, pages = "", settings = false, agents = false, reviews = {}, teams = {}, assistant = null, home = false } = {}) {
  const git = settings || Object.keys(teams).length > 0;
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cr-juice-")));
  const previous = {};
  for (const key of ["HOME", "CONTEXT_ROOM_HUB_HOME", "CONTEXT_ROOM_SHARED_HOME", "CONTEXT_ROOM_REVIEW_AUTHORITY_HOME", "CLAUDE_CONFIG_DIR", "CODEX_HOME", "GIT_CONFIG_GLOBAL"]) {
    previous[key] = process.env[key];
    process.env[key] = key === "GIT_CONFIG_GLOBAL" ? "/dev/null" : path.join(base, key === "CONTEXT_ROOM_SHARED_HOME" && git ? "HOME/.context-room-shared" : key);
  }
  fs.mkdirSync(process.env.HOME, { recursive: true });
  if (agents) {
    process.env.CLAUDE_CONFIG_DIR = path.join(process.env.HOME, ".claude");
    process.env.CODEX_HOME = path.join(process.env.HOME, ".codex");
    globalAgents(process.env.HOME);
  }
  const paths = new Map();
  const project = (title, folders, { accepted = true, watchAllow = ["docs/"], files = {} } = {}) => {
    const folder = path.join(process.env.HOME, "Projects", slug(title));
    const docs = [];
    fs.mkdirSync(path.join(folder, "docs"), { recursive: true });
    for (const [name, titles] of Object.entries(folders)) for (const raw of titles) {
      const html = raw.endsWith("*"), doc = raw.replace("*", "");
      const rel = "docs/" + slug(name) + "/" + (doc === "How offline sync works" ? "offline-sync" : slug(doc)) + (html ? ".html" : ".md");
      docs.push([rel, doc === "How offline sync works" ? SYNC : body(doc, html), doc]);
      paths.set(title + "/" + doc, rel);
    }
    for (const [rel, content] of [...docs, ...Object.entries(files)]) {
      fs.mkdirSync(path.dirname(path.join(folder, rel)), { recursive: true });
      fs.writeFileSync(path.join(folder, rel), content);
    }
    const { configPath } = initializeContextRoomProject(folder, { title, allowedPaths: [...new Set(["docs/", ...watchAllow])], watchAllow });
    if (accepted) for (const [rel] of [...docs, ...Object.keys(files).filter((name) => !name.endsWith(".woff2") && (name !== "CLAUDE.md" || !files["AGENTS.md"])).map((name) => [name])]) if (files[rel] || watchAllow.some((scope) => rel === scope || scope.endsWith("/") && rel.startsWith(scope))) writeDocReviewDecision(folder, rel, { status: "verified" });
    // Dates like the demo: a few recent files, then one day each.
    docs.forEach(([rel, , doc], index) => {
      const at = title === "Atlas" && AGO[doc] ? Date.now() - AGO[doc] * 60_000 : Date.now() - (2 + index % 19) * 86_400_000;
      fs.utimesSync(path.join(folder, rel), at / 1000, at / 1000);
    });
    return { title, folder, configPath, id: registerContextHubProject(folder, { title }).id };
  };
  const change = (entry, doc, minutes) => {
    const file = path.join(entry.folder, paths.get(entry.title + "/" + doc));
    const before = fs.readFileSync(file, "utf8");
    fs.writeFileSync(file, before.replace("must never do.", "must never do. It waits twice as long each time.").replace(...SYNC_CHANGE));
    const at = Date.now() / 1000 - minutes * 60;
    fs.utimesSync(file, at, at);
  };
  const hostRoot = contextHubHostRoot();
  fs.mkdirSync(hostRoot, { recursive: true });
  initializeContextRoomProject(hostRoot, { title: "Context Room Hub", allowedPaths: [], watchAllow: [] });
  const watched = Object.entries(ATLAS).flatMap(([name, titles]) => titles.map((raw) => [name, raw]))
    .filter(([, raw]) => !["Pricing notes", "Release cadence"].includes(raw))
    .map(([name, raw]) => "docs/" + slug(name) + "/" + (raw === "How offline sync works" ? "offline-sync" : slug(raw)) + (raw.endsWith("*") ? ".html" : ".md"));
  const atlas = project("Atlas", ATLAS, { watchAllow: watched, files: { "CLAUDE.md": "# Atlas\n\nRead docs/ first.\n", "AGENTS.md": "# Atlas\n\nRead docs/ first.\n", ".claude/skills/atlas-release/SKILL.md": "---\nname: atlas-release\ndescription: Prepare a release of Atlas.\n---\n\nFollow the checklist.\n" } });
  fs.writeFileSync(path.join(atlas.folder, "docs/engineering/sync-order.svg"), SYNC_ORDER);
  if (agents) atlasAgents(atlas.folder);
  const notes = project("Field Notes", FIELD_NOTES);
  for (const [doc, minutes] of Object.entries(AGO)) change(atlas, doc, minutes);
  change(notes, "Interview guide", 300);
  change(notes, "Research consent", 400);
  const others = Object.fromEntries(OTHERS.map((title) => [title, project(title, title === "Tide" ? { ...FILL, Product: [HOSTILE] } : FILL, title === "Orbit" ? { files: { "AGENTS.md": READ_ONLY, "docs/engineering/reading-page.md": READING_PAGE, "docs/engineering/reading-rules.md": READING_RULES, "docs/engineering/hostile-page.md": HOSTILE_PAGE, ...(pages ? htmlFiles(pages) : {}) } } : {})]));
  // Orbit is for reading: a file nobody may edit here, and a file nobody has accepted.
  const orbitSettings = others.Orbit.configPath;
  fs.writeFileSync(orbitSettings, JSON.stringify({ ...JSON.parse(fs.readFileSync(orbitSettings, "utf8")), readOnlyPaths: ["AGENTS.md"] }, null, 2) + "\n");
  fs.writeFileSync(path.join(others.Orbit.folder, "docs/engineering/new-page.md"), "# New page\n\nAn agent wrote this page. No human has read it yet.\n");
  // One project with two Git worktrees.
  const northstar = (...args) => execFileSync("git", ["-C", others.Northstar.folder, "-c", "user.name=Demo", "-c", "user.email=demo@example.invalid", ...args], { stdio: "pipe" });
  northstar("init", "-q", "-b", "main"); northstar("add", "-A"); northstar("commit", "-q", "-m", "Start");
  const branch = path.join(process.env.HOME, "Projects", "northstar-pricing");
  northstar("worktree", "add", "-q", "-b", "pricing-page", branch);
  // Registered again now that it is a Git folder: this is what groups the two worktrees.
  others.Northstar.id = registerContextHubProject(others.Northstar.folder, { title: "Northstar" }).id;
  others.Northstar.branch = registerContextHubProject(branch, { title: "Northstar" }).id;
  const fresh = project("Compass", { Overview: ["Welcome", "Glossary"] }, { accepted: false });
  const empty = project("Lantern", {});
  // A proposal from an agent: four files of the sync guide.
  const proposal = createLocalDocumentationProposal(atlas.folder, { title: "Rewrite the sync guide", description: "Shorter pages." });
  for (const doc of ["System overview", "Data model", "Sync error codes", "Conflict resolution"]) {
    const file = path.join(proposal.editRoot, paths.get("Atlas/" + doc));
    fs.appendFileSync(file, "\nWritten again by an agent.\n");
  }
  submitLocalDocumentationProposal(atlas.folder, proposal.id);
  const more = decisions ? decisionProjects({ project, change, paths }) : {};
  more.reviews = Object.fromEntries(Object.entries(reviews).map(([title, spec]) => [title, reviewProject(project, title, spec)]));
  more.teams = Object.fromEntries(Object.entries(teams).map(([title, files]) => [title, teamProject(base, others[title] || project(title, {}), files)]));
  const globalPreferencesPath = path.join(base, "preferences.json");
  writeGlobalContextRoomPreferences({ appearance: { colorMode: "system" }, explorer: { computerRoot: process.env.HOME } }, globalPreferencesPath);
  const shared = settings ? [sharedRepository(base, "handbook", "Handbook", ["Harbor", "Atlas"]), sharedRepository(base, "lab", "Lab", [])] : [];
  if (settings) {
    connectSharedContext(others.Harbor.folder, { repository: shared[0], projectId: "harbor" });
    others.Harbor.id = registerContextHubProject(others.Harbor.folder, { title: "Harbor", shared: { repository: shared[0], projectId: "harbor" } }).id;
  }
  const deviceService = settings ? createContextRoomDeviceService({ root: hostRoot, stateRoot: path.join(base, "devices"), discovery: { enabled: false } }) : null;
  await deviceService?.listen();
  let runtime = null;
  const start = async (at) => {
    runtime = createMemoryServer({ root: hostRoot, registerInHub: false, landOnHubHome: home, classicPage: false, globalPreferencesPath, deviceService, ...(assistant ? { codexReferenceInsert: assistant.mention,
      assistantOptions: { root: path.join(base, "private-assistant"), audio: assistant.audio, providerFactory: assistant.providerFactory, sessionRoots: async (project) => [fs.realpathSync(project)], openUrl: async (url) => { assistant.opened?.push(url); } } } : {}) });
    await new Promise((resolve) => runtime.server.listen(at, "127.0.0.1", resolve));
  };
  const stop = async () => {
    await new Promise((resolve) => { runtime.server.close(resolve); runtime.server.closeAllConnections?.(); });
    await runtime.waitForShutdown?.();
    runtime = null;
  };
  await start(port);
  const origin = "http://127.0.0.1:" + runtime.server.address().port;
  // The first list of the Hub reads every project: a test does not pay for it.
  await (await fetch(origin + "/api/context-hub")).arrayBuffer();
  return {
    home: process.env.HOME,
    base, origin, atlas, notes, fresh, empty, others, ...more, change, shared, deviceService,
    get runtime() { return runtime; },
    path: (title, doc) => paths.get(title + "/" + doc),
    list: origin + "/?hub=1&view=changes",
    settings: (id, name = "", query = "") => origin + "/?hub=1" + (id ? "&project=" + encodeURIComponent(id) : "") + "&view=settings&settings=" + name + query,
    agents: (id = "", query = "") => origin + "/?hub=1" + (id ? "&project=" + encodeURIComponent(id) : "") + "&view=agents" + query,
    page: (id, query = "") => origin + "/?hub=1" + (id ? "&project=" + encodeURIComponent(id) : "") + "&view=hub" + query,
    read: (id, file, query = "") => origin + "/?hub=1&project=" + encodeURIComponent(id) + "&view=file&file=" + encodeURIComponent(file) + query,
    // The Hub stops, and comes back at the same address.
    stop, start: () => start(new URL(origin).port),
    async close() {
      if (runtime) await stop();
      await deviceService?.close();
      for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
      // A scan still running can write here once more: try again.
      if (git) for (let tries = 0; fs.existsSync(base) && tries < 10; tries++) try { removeNotebookSharedFixture(base); } catch { await new Promise((resolve) => setTimeout(resolve, 300)); }
      await fs.promises.rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    },
  };
}

/** A team's repository on this disk: accepted docs for each project. */
function sharedRepository(base, name, title, titles, files = {}) {
  const remote = path.join(base, name + ".git"), seed = path.join(base, name + "-seed"), git = (...args) => execFileSync("git", ["-c", "user.name=Demo", "-c", "user.email=demo@example.invalid", ...args], { cwd: fs.existsSync(seed) ? seed : base, stdio: "pipe" });
  git("init", "-q", "--bare", "--initial-branch=main", remote); git("clone", "-q", remote, seed);
  initializeSharedRepository(seed, { name: title });
  fs.writeFileSync(path.join(seed, "projects.json"), JSON.stringify({ version: 1, projects: titles.map((item) => ({ id: slug(item), title: item })) }));
  for (const item of titles) {
    fs.mkdirSync(path.join(seed, "projects", slug(item), "docs"), { recursive: true });
    fs.writeFileSync(path.join(seed, "projects", slug(item), "docs/README.md"), "# " + item + "\n");
  }
  for (const [file, text] of Object.entries(files)) putFile(path.join(seed, "projects", slug(titles[0]), file), text);
  git("add", "-A"); git("commit", "-q", "-m", "Start"); git("push", "-q", "origin", "main");
  registerContextHubSharedRepository(remote);
  return remote;
}
function putFile(full, text) {
  if (text === null) { fs.rmSync(full); return; }
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text);
}

/** A project connected to the repository of a team. What a test reads of a decision is the remote itself. */
function teamProject(base, entry, files) {
  const id = slug(entry.title), remote = sharedRepository(base, id + "-team", entry.title, [entry.title], files), scope = "projects/" + id + "/", seed = path.join(base, id + "-team-seed");
  const run = (cwd, ...args) => String(execFileSync("git", ["-c", "user.name=Demo", "-c", "user.email=demo@example.invalid", ...args], { cwd, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1e8 }));
  connectSharedContext(entry.folder, { repository: remote, projectId: id });
  entry.id = registerContextHubProject(entry.folder, { title: entry.title, shared: { repository: remote, projectId: id } }).id;
  const branches = () => Object.fromEntries(run(remote, "for-each-ref", "--format=%(refname:short) %(objectname)", "refs/heads").trim().split("\n").map((line) => line.split(" ")));
  return { ...entry, remote, scope, branches,
    /** A file as main has it, null when main does not have it. */
    main(file) { try { return run(remote, "show", "main:" + scope + file); } catch { return null; } },
    commits: () => Number(run(remote, "rev-list", "--count", "--first-parent", "main")),
    /** Somebody else changes main. */
    advance(changes) { run(seed, "pull", "-q", "--ff-only", "origin", "main"); for (const [file, text] of Object.entries(changes)) putFile(path.join(seed, scope, file), text); run(seed, "add", "-A"); run(seed, "commit", "-q", "-m", "More"); run(seed, "push", "-q", "origin", "main"); },
    /** An agent makes a proposal; `again` sends a newer version of it. */
    propose(changes, { title = "Clarify the pricing page", description = "Says clearly what a seat costs and when it is billed.", name = slug(title) } = {}) {
      const made = createSharedProposal(entry.folder, { title, description, branch: "proposal/" + id + "/" + name });
      run(made.root, "config", "user.name", "Demo"); run(made.root, "config", "user.email", "demo@example.invalid");
      let sent = false;
      const send = (next) => { for (const [file, text] of Object.entries(next)) putFile(path.join(made.root, scope, file), text); const { head } = publishSharedProposal(entry.folder, { proposal: made.branch, ...(sent ? { description } : {}) }); sent = true; return head; };
      const proposal = { title, branch: made.branch, root: made.root, head: send(changes), again(more) { return proposal.head = send(more); }, rename(from, to) { run(made.root, "mv", scope + from, scope + to); return proposal.head = send({}); } };
      return proposal;
    } };
}

function reviewProject(project, title, { before = {}, after = {}, readOnly = [], git = false }) {
  const entry = project(title, {}, { files: before, watchAllow: ["docs/", ...new Set([...Object.keys(before), ...Object.keys(after)].filter((file) => !file.startsWith("docs/")))] });
  if (git) {
    const run = (...args) => execFileSync("git", ["-C", entry.folder, "-c", "user.name=Demo", "-c", "user.email=demo@example.invalid", ...args], { stdio: "pipe" });
    run("init", "-q", "-b", "main"); run("add", "-A"); run("commit", "-q", "-m", "Start");
    entry.id = registerContextHubProject(entry.folder, { title }).id;
  }
  if (readOnly.length) fs.writeFileSync(entry.configPath, JSON.stringify({ ...JSON.parse(fs.readFileSync(entry.configPath, "utf8")), readOnlyPaths: readOnly }, null, 2) + "\n");
  for (const [file, text] of Object.entries(after)) {
    const full = path.join(entry.folder, file);
    if (text === null) { fs.rmSync(full); continue; }
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
  return { ...entry, full: (file) => path.join(entry.folder, file), disk: (file) => fs.readFileSync(path.join(entry.folder, file), "utf8"), put: (file, text) => fs.writeFileSync(path.join(entry.folder, file), text) };
}

function decisionProjects({ project, change, paths }) {
  // Four files removed together in one Git folder; one of them is protected.
  // The page that stays shares no sentence with them: the server would read one removal as a rename.
  const quarry = project("Quarry", { Notes: ["Old survey", "Old budget", "Old roster", "System prompt"] }, { files: { "docs/notes/kept-page.md": "# Kept\n\nBlue stones lie along the river bank since last spring.\n" } });
  const git = (...args) => execFileSync("git", ["-C", quarry.folder, "-c", "user.name=Demo", "-c", "user.email=demo@example.invalid", ...args], { stdio: "pipe" });
  git("init", "-q", "-b", "main"); git("add", "-A"); git("commit", "-q", "-m", "Start");
  quarry.id = registerContextHubProject(quarry.folder, { title: "Quarry" }).id;
  for (const name of ["old-survey", "old-budget", "old-roster", "system-prompt"]) fs.rmSync(path.join(quarry.folder, "docs/notes", name + ".md"));
  // Two paths an agent took out of review; one had a change that waited.
  const watchAllow = ["Weekly plan", "Meeting notes", "Reading list", "Travel notes"].map((doc) => "docs/journal/" + slug(doc) + ".md");
  const willow = project("Willow", { Journal: ["Weekly plan", "Meeting notes", "Reading list", "Travel notes"] }, { watchAllow });
  change(willow, "Meeting notes", 90);
  removeWatchedPathByAgent(willow.folder, watchAllow[1]);
  removeWatchedPathByAgent(willow.folder, watchAllow[2]);
  // Two projects never reviewed: one to trust, one whose files change meanwhile.
  const beacon = project("Beacon", { Overview: ["Welcome", "Signals", "Range"] }, { accepted: false });
  // The disk answers under another number: only the owner can say that it is the same folder.
  const ferry = project("Ferry", { Overview: ["Welcome", "Timetable"] });
  const registryPath = path.join(process.env.CONTEXT_ROOM_HUB_HOME, "registry.json"), registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
  const entry = registry.projects.find((item) => item.id === ferry.id);
  entry.rootIdentity.dev = typeof entry.rootIdentity.dev === "number" ? entry.rootIdentity.dev + 77 : String(BigInt(entry.rootIdentity.dev) + 77n);
  Object.assign(entry, { rootDurableIdentity: null, worktree: null, worktreeIdentity: null });
  fs.writeFileSync(registryPath, JSON.stringify(registry));
  for (const name of fs.readdirSync(process.env.CONTEXT_ROOM_REVIEW_AUTHORITY_HOME)) if (name.startsWith("location-")) fs.rmSync(path.join(process.env.CONTEXT_ROOM_REVIEW_AUTHORITY_HOME, name));
  // A proposal sent forty days ago.
  const RealDate = Date, back = 40 * 86_400_000;
  const old = project("Orchard", { Overview: ["Welcome", "Harvest"] });
  globalThis.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [RealDate.now() - back])); } static now() { return RealDate.now() - back; } };
  try {
    const proposal = createLocalDocumentationProposal(old.folder, { title: "Prune the harvest page", description: "" });
    fs.appendFileSync(path.join(proposal.editRoot, paths.get("Orchard/Harvest")), "\nShorter.\n");
    submitLocalDocumentationProposal(old.folder, proposal.id);
  } finally { globalThis.Date = RealDate; }
  return { quarry, willow, beacon, ferry, old };
}
