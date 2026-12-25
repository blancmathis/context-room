import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

import { CONFIG_FILE, REVIEW_GATE_FILE, writeDocReviewDecision } from "../src/context_room.mjs";
import { authorizeOwnerReviewScope } from "../src/review_authority.mjs";

const cli = path.resolve("bin/context-room.mjs");
const packageVersion = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8")).version;
const previousHubHome = process.env.CONTEXT_ROOM_HUB_HOME;
const cliTestHubHome = fs.mkdtempSync(path.join(os.tmpdir(), "context-room-cli-test-hub-"));
process.env.CONTEXT_ROOM_HUB_HOME = cliTestHubHome;
test.after(() => {
  if (previousHubHome === undefined) delete process.env.CONTEXT_ROOM_HUB_HOME;
  else process.env.CONTEXT_ROOM_HUB_HOME = previousHubHome;
  fs.rmSync(cliTestHubHome, { recursive: true, force: true });
});

function makeRoot(t, name = "project") {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "context-room-cli-"));
  const root = path.join(parent, name);
  fs.mkdirSync(root);
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  return root;
}

test("CLI accepts equals-style root and title options", (t) => {
  const root = makeRoot(t, "Project With Spaces");
  fs.mkdirSync(path.join(root, "docs"));
  fs.writeFileSync(path.join(root, "docs", "guide.md"), "# Guide\n");

  const result = spawnSync(
    process.execPath,
    [cli, "init", `--root=${root}`, "--title=Equals Style Project", "--watch=docs/"],
    { cwd: path.dirname(root), encoding: "utf8" },
  );

  assert.equal(result.status, 0, result.stderr);
  const saved = JSON.parse(fs.readFileSync(path.join(root, CONFIG_FILE), "utf8"));
  assert.equal(saved.title, "Equals Style Project");
  assert.deepEqual(saved.watchAllow, ["docs/"]);
  assert.match(result.stdout, new RegExp(`Context Room initialized: ${path.join(root, CONFIG_FILE)}`));
  assert.match(result.stdout, /Agent next step: read .* and follow its setup checklist\./);
  assert.match(result.stdout, new RegExp(`Run: context-room setup --root '${root}'`));

  const repeated = spawnSync(process.execPath, [cli, "init", `--root=${root}`], { encoding: "utf8" });
  assert.equal(repeated.status, 0, repeated.stderr);
  assert.match(repeated.stdout, /Documentation discovery skipped: the existing configuration was preserved\./);
});

test("CLI --version exits without initializing a project", (t) => {
  const root = makeRoot(t);
  const missingRoot = path.join(root, "does-not-exist");
  const result = spawnSync(process.execPath, [cli, "--version", `--root=${missingRoot}`], {
    cwd: root,
    encoding: "utf8",
  });

  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), packageVersion);
  assert.equal(result.stderr, "");
  assert.equal(fs.existsSync(path.join(root, CONFIG_FILE)), false);
  assert.equal(fs.existsSync(missingRoot), false);
});

test("removed agent help is replaced by the compact static capabilities contract", (t) => {
  const root = makeRoot(t);
  const removed = spawnSync(process.execPath, [cli, "agent", "help", `--root=${root}`], { encoding: "utf8" });
  assert.notEqual(removed.status, 0);
  assert.match(removed.stderr, /Unknown agent command: help/);

  const result = spawnSync(process.execPath, [cli, "capabilities", "--profile=worker", "--contract=v2", "--format=json"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout);
  assert.equal(payload.schema, "context-room.cli/2");
  assert.deepEqual(payload.data.commands.map((entry) => entry.path), ["docs search", "docs read", "docs inspect"]);
  assert.deepEqual(payload.data.humanOwned, ["accept-file-review", "reject-file-review"]);
  assert.equal(payload.data.humanDecisionPolicy.agentMayDecide, false);
  assert.match(payload.data.humanDecisionPolicy.instruction, /never accepts, rejects, verifies, trusts, or finalizes[^]*even when the user says yes/i);
  assert.equal(fs.existsSync(path.join(root, ".context-room")), false);

  const invalid = spawnSync(process.execPath, [cli, "capabilities", "--profile=unknown", "--contract=v2", "--format=json"], { encoding: "utf8" });
  assert.notEqual(invalid.status, 0);
  const failure = JSON.parse(invalid.stderr);
  assert.equal(failure.schema, "context-room.cli/2");
  assert.equal(failure.ok, false);
  assert.equal(Object.hasOwn(failure, "requestId"), false);
  assert.equal(Object.hasOwn(failure, "command"), false);
  assert.equal(Object.hasOwn(failure, "warnings"), false);

  const unsupportedStream = spawnSync(process.execPath, [cli, "capabilities", "--format=jsonl"], { encoding: "utf8" });
  assert.notEqual(unsupportedStream.status, 0);
  assert.match(unsupportedStream.stderr, /available only for doctor --all-projects/);
});

test("redundant discovery and compatibility commands are not executable", () => {
  for (const argv of [
    ["resolve", "--intent=test"],
    ["capabilities", "--intent=test"],
    ["docs", "capabilities"],
    ["events"],
    ["review", "follow"],
    ["agent", "environment"],
    ["agent", "explain", "AGENTS.md"],
    ["agent", "queue"],
    ["agent", "review-queue"],
    ["agent", "help"],
    ["agent", "instructions"],
    ["hub", "start"],
    ["agent", "navigate"],
    ["shared", "list"],
    ["shared", "proposal-create"],
    ["shared", "proposal-push"],
    ["install-hook"],
  ]) {
    const result = spawnSync(process.execPath, [cli, ...argv, "--format=json"], { encoding: "utf8" });
    assert.notEqual(result.status, 0, argv.join(" "));
  }
});

test("agent-first CLI emits versioned envelopes, caches prepare, and previews mutations without applying them", (t) => {
  const root = makeRoot(t);
  const hubHome = path.join(path.dirname(root), "hub-home");
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  fs.writeFileSync(path.join(root, "docs", "guide.md"), "# Guide\n");
  let result = spawnSync(process.execPath, [cli, "init", `--root=${root}`, "--watch=docs/"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const env = { ...process.env, CONTEXT_ROOM_HUB_HOME: hubHome };

  result = spawnSync(process.execPath, [cli, "capabilities", "--format=json"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  const capabilities = JSON.parse(result.stdout);
  assert.equal(capabilities.schemaVersion, "context-room.cli/1");
  assert.equal(capabilities.data.contractAudience, "ai-agent");
  assert.equal(capabilities.data.view, "sections");
  assert.deepEqual(capabilities.data.primaryCommands.map((item) => item.path), ["docs search", "docs read", "changes begin"]);
  assert.deepEqual(capabilities.data.sections.map((item) => item.id), ["changes", "documentation", "context", "review", "shared", "workspace", "configuration"]);
  assert.equal(Object.hasOwn(capabilities.data, "commands"), false);
  assert.ok(Buffer.byteLength(result.stdout) < 2_000, `default capabilities used ${Buffer.byteLength(result.stdout)} bytes`);
  assert.equal(result.stdout.trim().includes("\n"), false);

  result = spawnSync(process.execPath, [cli, "capabilities", "--include=docs", "--format=json"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  const docsCapabilities = JSON.parse(result.stdout).data;
  assert.equal(docsCapabilities.namespace, "docs");
  assert.deepEqual(docsCapabilities.commands.map((item) => item.path), ["docs search", "docs read", "docs inspect"]);
  assert.ok(Buffer.byteLength(result.stdout) < 4_000);

  result = spawnSync(process.execPath, [cli, "capabilities", "--include=review", "--format=json"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  const reviewCapabilities = JSON.parse(result.stdout).data;
  assert.equal(reviewCapabilities.view, "section");
  assert.equal(reviewCapabilities.section.id, "review");
  assert.deepEqual(reviewCapabilities.commands.map((item) => item.path), ["watch set", "note add", "note list", "review list", "review show", "proposal list", "proposal impact"]);

  result = spawnSync(process.execPath, [cli, "capabilities", "watch set", "--format=json"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  const exactCapability = JSON.parse(result.stdout).data;
  assert.equal(exactCapability.view, "command");
  assert.equal(exactCapability.detail, "standard");
  assert.equal(exactCapability.commands[0].arguments.some((argument) => argument.name === "--apply"), false);
  assert.ok(Buffer.byteLength(result.stdout) < 4_000);

  result = spawnSync(process.execPath, [cli, "capabilities", "--profile=editing", "--contract=v2", "--detail=compact", "--format=json"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  const editingCapabilities = JSON.parse(result.stdout);
  assert.equal(editingCapabilities.schema, "context-room.cli/2");
  assert.deepEqual(editingCapabilities.data.commands.map((item) => item.path), ["changes begin", "changes status", "changes submit", "changes withdraw", "changes list"]);

  result = spawnSync(process.execPath, [cli, "capabilities", "--expand", "--format=json"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).data.commands.some((item) => item.path === "context effective"), true);

  result = spawnSync(process.execPath, [cli, "project", "register", `--root=${root}`, "--format=json"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  const registration = JSON.parse(result.stdout);
  assert.equal(registration.data.effect, "reversible-local");
  result = spawnSync(process.execPath, [cli, "context", "effective", `--project=${registration.data.registered.id}`, "--contract=v2", "--detail=standard", "--format=json"], { cwd: path.dirname(root), encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  const projectContext = JSON.parse(result.stdout);
  assert.equal(fs.realpathSync(projectContext.target.root), fs.realpathSync(root));
  result = spawnSync(process.execPath, [cli, "shared", "status", `--project=${registration.data.registered.id}`, "--format=json"], { cwd: path.dirname(root), encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  const sharedStatus = JSON.parse(result.stdout);
  assert.equal(fs.realpathSync(sharedStatus.target.root), fs.realpathSync(root));
  assert.equal(sharedStatus.data.connected, false);
  result = spawnSync(process.execPath, [cli, "doctor", "--all-projects", "--limit=1", "--contract=v2", "--format=jsonl"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  const doctorStream = result.stdout.trim().split("\n").map((line) => JSON.parse(line));
  assert.equal(doctorStream.at(-1).schema, "context-room.cli/2");
  assert.ok(doctorStream.at(-1).data.summary);
  assert.ok(doctorStream.at(-1).data.pagination);
  const before = fs.readFileSync(path.join(root, CONFIG_FILE), "utf8");
  result = spawnSync(process.execPath, [cli, "agent", "watch", `--root=${root}`, "--path=other/", "--plan", "--format=json"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  assert.match(JSON.parse(result.stdout).data.planId, /^plan-/);
  assert.equal(fs.readFileSync(path.join(root, CONFIG_FILE), "utf8"), before);

  const prepareArgs = [cli, "agent", "prepare", `--root=${root}`, "--task=Read guide", "--format=json"];
  const cold = spawnSync(process.execPath, prepareArgs, { encoding: "utf8", env });
  const warm = spawnSync(process.execPath, prepareArgs, { encoding: "utf8", env });
  assert.equal(cold.status, 0, cold.stderr);
  assert.equal(warm.status, 0, warm.stderr);
  assert.equal(JSON.parse(cold.stdout).freshness.cache, "cold");
  assert.equal(JSON.parse(warm.stdout).freshness.cache, "warm");

  result = spawnSync(process.execPath, [cli, "agent", "prepare", "--project=missing-project", "--task=Read guide", "--non-interactive", "--format=json"], { encoding: "utf8", env });
  assert.notEqual(result.status, 0);
  assert.equal(result.stdout, "");
  const failure = JSON.parse(result.stderr);
  assert.equal(failure.ok, false);
  assert.equal(failure.error.code, "unknown-project");
  assert.doesNotMatch(result.stderr, /choose interactively|\?\s*$/i);

  result = spawnSync(process.execPath, [cli, "completion", "zsh"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /#compdef context-room/);
});

test("Context Engine CLI resolves, snapshots, diffs, and paginates one accepted local context", (t) => {
  const root = makeRoot(t, "Context Engine");
  const hubHome = path.join(path.dirname(root), "hub-context-engine");
  fs.mkdirSync(path.join(root, "docs", "nested"), { recursive: true });
  fs.writeFileSync(path.join(root, "AGENTS.md"), "# Project instructions\n");
  fs.writeFileSync(path.join(root, "docs", "guide.md"), "# Guide\n");
  const env = { ...process.env, CONTEXT_ROOM_HUB_HOME: hubHome, CONTEXT_ROOM_SNAPSHOT_HOME: path.join(path.dirname(root), "snapshots") };
  let result = spawnSync(process.execPath, [cli, "init", `--root=${root}`, "--allow=AGENTS.md,docs/", "--watch=AGENTS.md,docs/"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);

  result = spawnSync(process.execPath, [cli, "context", "effective", `--root=${root}`, "--provider=codex", "--format=json"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  const effective = JSON.parse(result.stdout);
  assert.equal(effective.ok, true);
  assert.equal(effective.data.schemaVersion, "context-room.context-effective/1");
  assert.equal(effective.data.proposals instanceof Array, true);
  assert.equal(Object.hasOwn(effective.data, "graph"), false);

  result = spawnSync(process.execPath, [cli, "context", "effective", `--root=${root}`, "--provider=codex", "--include=graph", "--contract=v2", "--format=json"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  const expandedEffective = JSON.parse(result.stdout);
  assert.equal(expandedEffective.schema, "context-room.cli/2");
  assert.equal(expandedEffective.data.graph.schemaVersion, "context-room.context-graph/1");

  result = spawnSync(process.execPath, [cli, "context", "explain", fs.realpathSync(path.join(root, "AGENTS.md")), `--root=${root}`, "--provider=codex", "--contract=v2", "--format=json"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  const explanation = JSON.parse(result.stdout).data;
  assert.equal(explanation.status, "ok");
  assert.ok(explanation.chain.length >= 1);

  result = spawnSync(process.execPath, [cli, "context", "graph", `--root=${root}`, "--provider=codex", "--limit=1", "--format=json"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  const graph = JSON.parse(result.stdout).data;
  assert.equal(graph.resources.length, 1);
  assert.equal(graph.pagination.limit, 1);

  result = spawnSync(process.execPath, [cli, "context", "impact", `--root=${root}`, "--provider=codex", "--limit=1", "--format=json"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).data.impacts.length, 1);

  result = spawnSync(process.execPath, [cli, "context", "snapshot", `--root=${root}`, "--provider=codex", "--format=json"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  const snapshotId = JSON.parse(result.stdout).data.manifest.snapshotId;
  assert.match(snapshotId, /^[a-f0-9]{64}$/);

  result = spawnSync(process.execPath, [cli, "context", "diff", `--root=${root}`, "--provider=codex", `--from=${snapshotId}`, "--format=json"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).data.resources.modified, []);
});

test("docs edit and docs publish expose one bounded local documentation change handle", (t) => {
  const root = makeRoot(t, "Documentation change");
  const hubHome = path.join(path.dirname(root), "hub-documentation-change");
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  fs.writeFileSync(path.join(root, "docs", "guide.md"), "# Guide\n\nAccepted text.\n");
  for (const gitArgs of [
    ["init"],
    ["config", "user.email", "context-room@example.invalid"],
    ["config", "user.name", "Context Room Tests"],
    ["add", "."],
    ["commit", "-m", "Initial documentation"],
  ]) {
    const git = spawnSync("git", gitArgs, { cwd: root, encoding: "utf8" });
    assert.equal(git.status, 0, git.stderr);
  }
  const env = { ...process.env, CONTEXT_ROOM_HUB_HOME: hubHome };
  let result = spawnSync(process.execPath, [cli, "init", `--root=${root}`, "--allow=docs/", "--watch=docs/"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);

  const previousHub = process.env.CONTEXT_ROOM_HUB_HOME;
  try {
    process.env.CONTEXT_ROOM_HUB_HOME = hubHome;
    writeDocReviewDecision(root, "docs/guide.md", { status: "verified" });
  } finally { process.env.CONTEXT_ROOM_HUB_HOME = previousHub; }

  result = spawnSync(process.execPath, [cli, "docs", "edit", `--root=${root}`, "--task=Update the guide", "--scope=local", "--contract=v2", "--format=json"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  const edit = JSON.parse(result.stdout);
  assert.equal(edit.schema, "context-room.cli/2");
  assert.match(edit.data.changeId, /^change-/);
  assert.equal(edit.data.scope, "local");
  assert.deepEqual(edit.data.allowedPaths, ["docs/"]);

  assert.notEqual(edit.data.editRoot, root);
  fs.appendFileSync(path.join(edit.data.editRoot, "docs", "guide.md"), "Updated by the agent.\n");
  assert.equal(fs.readFileSync(path.join(root, "docs", "guide.md"), "utf8"), "# Guide\n\nAccepted text.\n");
  result = spawnSync(process.execPath, [cli, "docs", "publish", `--change=${edit.data.changeId}`, "--summary=Update the guide", "--contract=v2", "--format=json"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  const published = JSON.parse(result.stdout);
  assert.equal(published.data.status, "published");
  assert.deepEqual(published.data.result.localReviews.map((item) => item.path), ["docs/guide.md"]);
  assert.match(published.data.result.humanOwned, /human accepts or rejects/i);
  assert.equal(published.data.result.humanDecisionPolicy.agentMayDecide, false);
  assert.match(published.data.result.humanDecisionPolicy.instruction, /never accepts, rejects, verifies, trusts, or finalizes[^]*even when the user says yes/i);
});

test("primary edit routes directly to a shared proposal and never exposes publish", (t) => {
  const root = makeRoot(t, "Primary edit");
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  fs.writeFileSync(path.join(root, "docs", "guide.md"), "# Guide\n");
  let result = spawnSync(process.execPath, [cli, "init", `--root=${root}`, "--allow=docs/", "--watch=docs/"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);

  result = spawnSync(process.execPath, [cli, "edit", "create", "Update the guide with the complete accepted workflow and verification constraints.", `--root=${root}`, "--contract=v2", "--format=json"], { encoding: "utf8" });
  assert.notEqual(result.status, 0);
  const failure = JSON.parse(result.stderr);
  assert.equal(failure.error.code, "shared-context-required");

  const help = spawnSync(process.execPath, [cli, "--help"], { encoding: "utf8" });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /context-room changes begin/);
  assert.doesNotMatch(help.stdout, /publish/);
});

test("Settings CLI uses the same command path for an exact typed plan and apply", (t) => {
  const root = makeRoot(t, "Settings CLI");
  const hubHome = path.join(path.dirname(root), "hub-settings-cli");
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  fs.writeFileSync(path.join(root, "docs", "guide.md"), "# Guide\n");
  const env = { ...process.env, CONTEXT_ROOM_HUB_HOME: hubHome };
  let result = spawnSync(process.execPath, [cli, "init", `--root=${root}`, "--allow=docs/", "--watch=docs/"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);

  result = spawnSync(process.execPath, [cli, "settings", "set", `--root=${root}`, '--set=allowedPaths=["docs/","README.md"]', "--contract=v2", "--format=json"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  const planPayload = JSON.parse(result.stdout);
  assert.equal(planPayload.schema, "context-room.cli/2");
  const plan = planPayload.data;
  assert.match(plan.planId, /^plan-/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, CONFIG_FILE), "utf8")).allowedPaths, ["docs/"]);

  result = spawnSync(process.execPath, [cli, "settings", "set", `--root=${root}`, `--apply=${plan.planId}`, "--contract=v2", "--format=json"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).data.settingsChangedEvent, "settings.changed");

  result = spawnSync(process.execPath, [cli, "settings", "get", "allowedPaths", `--root=${root}`, "--format=json"], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).data.value, ["docs/", "README.md"]);

  result = spawnSync(process.execPath, [cli, "settings", "set", `--root=${root}`, "--set=appearance.theme=dark", "--contract=v2", "--format=json"], { encoding: "utf8", env });
  assert.notEqual(result.status, 0);
  assert.equal(JSON.parse(result.stderr).error.code, "unknown-setting");
});

test("CLI treats an equals-style occupied port as explicit and leaves its listener running", async (t) => {
  const root = makeRoot(t);
  const occupied = net.createServer();
  await new Promise((resolve, reject) => {
    occupied.once("error", reject);
    occupied.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => new Promise((resolve) => occupied.close(resolve)));
  const port = occupied.address().port;

  const result = spawnSync(
    process.execPath,
    [cli, "setup", `--root=${root}`, `--port=${port}`],
    { encoding: "utf8", timeout: 10_000 },
  );

  assert.equal(result.status, 1);
  assert.match(result.stderr, new RegExp(`port ${port} is already in use`, "i"));
  assert.doesNotMatch(result.stdout, /selected \d+ without stopping another Context Room/);
  assert.equal(occupied.listening, true);
  assert.equal(occupied.address().port, port);
  assert.equal(fs.existsSync(path.join(root, CONFIG_FILE)), false);
});

test("failed setup validation preserves an existing config byte-for-byte", async (t) => {
  const root = makeRoot(t);
  const initialized = spawnSync(process.execPath, [cli, "init", `--root=${root}`, "--title=Original"], { encoding: "utf8" });
  assert.equal(initialized.status, 0, initialized.stderr);
  const configPath = path.join(root, CONFIG_FILE);
  const before = fs.readFileSync(configPath, "utf8");

  const occupied = net.createServer();
  await new Promise((resolve, reject) => {
    occupied.once("error", reject);
    occupied.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => new Promise((resolve) => occupied.close(resolve)));

  const result = spawnSync(process.execPath, [
    cli,
    "setup",
    `--root=${root}`,
    "--title=Must Not Be Written",
    `--port=${occupied.address().port}`,
  ], { encoding: "utf8", timeout: 10_000 });

  assert.equal(result.status, 1);
  assert.equal(fs.readFileSync(configPath, "utf8"), before);
});

test("CLI rejects empty or missing option values before setup", (t) => {
  const root = makeRoot(t);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "context-room-cli-empty-"));
  t.after(() => fs.rmSync(scratch, { recursive: true, force: true }));

  const emptyRoot = spawnSync(process.execPath, [cli, "init", "--root="], {
    cwd: scratch,
    encoding: "utf8",
  });
  assert.equal(emptyRoot.status, 2);
  assert.match(emptyRoot.stderr, /--root requires a path/);

  const emptyTitle = spawnSync(process.execPath, [cli, "init", `--root=${root}`, "--title="], {
    encoding: "utf8",
  });
  assert.equal(emptyTitle.status, 2);
  assert.match(emptyTitle.stderr, /--title requires a value/);

  const emptyPort = spawnSync(process.execPath, [cli, "setup", `--root=${root}`, "--port="], {
    encoding: "utf8",
  });
  assert.equal(emptyPort.status, 2);
  assert.match(emptyPort.stderr, /--port requires a number/);

  const missingAllow = spawnSync(process.execPath, [cli, "init", `--root=${root}`, "--allow"], {
    encoding: "utf8",
  });
  assert.equal(missingAllow.status, 2);
  assert.match(missingAllow.stderr, /--allow requires a path list/);

  const missingWatch = spawnSync(process.execPath, [cli, "init", `--root=${root}`, "--watch"], {
    encoding: "utf8",
  });
  assert.equal(missingWatch.status, 2);
  assert.match(missingWatch.stderr, /--watch requires a path list/);

  assert.equal(fs.existsSync(path.join(root, CONFIG_FILE)), false);
  assert.equal(fs.existsSync(path.join(scratch, CONFIG_FILE)), false);
});

test("agent watch exposes every folder mode when it does not narrow an existing rule", (t) => {
  const modes = ["recursive-live", "recursive-current", "direct-current", "direct-live"];
  const expectedMatchedFiles = new Map([
    ["recursive-live", null],
    ["recursive-current", 2],
    ["direct-current", 1],
    ["direct-live", null],
  ]);
  for (const mode of modes) {
    const root = makeRoot(t, `project-${mode}`);
    fs.mkdirSync(path.join(root, "docs", "nested"), { recursive: true });
    fs.writeFileSync(path.join(root, "docs", "guide.md"), "# Guide\n");
    fs.writeFileSync(path.join(root, "docs", "nested", "deep.md"), "# Deep\n");
    const initialized = spawnSync(process.execPath, [cli, "init", `--root=${root}`, "--allow=docs/"], { encoding: "utf8" });
    assert.equal(initialized.status, 0, initialized.stderr);
    const configPath = path.join(root, CONFIG_FILE);
    const ownerSettings = JSON.parse(fs.readFileSync(configPath, "utf8"));
    ownerSettings.watchAllow = [];
    ownerSettings.watchRules = [];
    fs.writeFileSync(configPath, JSON.stringify(ownerSettings, null, 2) + "\n");
    authorizeOwnerReviewScope(root, ownerSettings, { actor: "test-human-owner" });
    const modeArgs = mode === "recursive-live" ? [] : [`--mode=${mode}`];
    const watched = spawnSync(
      process.execPath,
      [cli, "agent", "watch", `--root=${root}`, "--path=docs/", ...modeArgs],
      { encoding: "utf8" },
    );

    assert.equal(watched.status, 0, watched.stderr);
    const output = JSON.parse(watched.stdout);
    assert.equal(output.rule.path, "docs/");
    assert.equal(output.rule.mode, mode);
    assert.equal(output.matchedFiles, expectedMatchedFiles.get(mode));
    const saved = JSON.parse(fs.readFileSync(configPath, "utf8"));
    assert.equal(saved.watchRules.at(-1).path, "docs/");
    assert.equal(saved.watchRules.at(-1).mode, mode);
    if (mode.endsWith("-current")) assert.ok(Array.isArray(output.rule.files));
    else assert.equal("files" in output.rule, false);
  }
});

test("agent watch accepts an explicitly allowed external home folder", (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "context-room-cli-home-"));
  const root = path.join(home, "project");
  const externalRoot = path.join(home, "shared");
  fs.mkdirSync(path.join(externalRoot, "nested"), { recursive: true });
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(externalRoot, "guide.md"), "# Guide\n");
  fs.writeFileSync(path.join(externalRoot, "nested", "deep.md"), "# Deep\n");
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const env = { ...process.env, HOME: home };

  const initialized = spawnSync(
    process.execPath,
    [cli, "init", `--root=${root}`, "--allow=~/shared/"],
    { encoding: "utf8", env },
  );
  assert.equal(initialized.status, 0, initialized.stderr);

  const watched = spawnSync(
    process.execPath,
    [cli, "agent", "watch", `--root=${root}`, "--path=~/shared/", "--mode=direct-current"],
    { encoding: "utf8", env },
  );
  assert.equal(watched.status, 0, watched.stderr);
  const output = JSON.parse(watched.stdout);
  assert.equal(output.rule.path, "~/shared/");
  assert.equal(output.rule.mode, "direct-current");
  assert.deepEqual(output.rule.files, ["~/shared/guide.md"]);
  assert.equal(output.matchedFiles, 1);
});

test("agent watch validates its path and mode before changing configuration", (t) => {
  const root = makeRoot(t);
  fs.mkdirSync(path.join(root, "docs", "private"), { recursive: true });
  fs.writeFileSync(path.join(root, "docs", "guide.md"), "# Guide\n");

  const initialized = spawnSync(process.execPath, [cli, "init", `--root=${root}`, "--allow=docs/"], { encoding: "utf8" });
  assert.equal(initialized.status, 0, initialized.stderr);
  const configPath = path.join(root, CONFIG_FILE);
  const before = fs.readFileSync(configPath, "utf8");

  const missingPath = spawnSync(process.execPath, [cli, "agent", "watch", `--root=${root}`], { encoding: "utf8" });
  assert.equal(missingPath.status, 2);
  assert.match(missingPath.stderr, /Usage: context-room agent watch/);

  const missingMode = spawnSync(
    process.execPath,
    [cli, "agent", "watch", `--root=${root}`, "--path=docs/", "--mode"],
    { encoding: "utf8" },
  );
  assert.equal(missingMode.status, 2);
  assert.match(missingMode.stderr, /--mode requires a folder watch mode/);

  const invalidMode = spawnSync(
    process.execPath,
    [cli, "agent", "watch", `--root=${root}`, "--path=docs/", "--mode=forever"],
    { encoding: "utf8" },
  );
  assert.equal(invalidMode.status, 2);
  assert.match(invalidMode.stderr, /Unknown folder watch mode: forever/);

  const missingUnwatchPath = spawnSync(
    process.execPath,
    [cli, "agent", "unwatch", `--root=${root}`],
    { encoding: "utf8" },
  );
  assert.equal(missingUnwatchPath.status, 2);
  assert.match(missingUnwatchPath.stderr, /Usage: context-room agent unwatch/);

  assert.equal(fs.readFileSync(configPath, "utf8"), before);
});

test("agent watch commands may widen but never reduce human review coverage", (t) => {
  const root = makeRoot(t);
  fs.mkdirSync(path.join(root, "docs"));
  fs.writeFileSync(path.join(root, "docs", "guide.md"), "# Guide\n");
  fs.writeFileSync(path.join(root, "AGENTS.md"), "# Agents\n");
  const env = { ...process.env, CONTEXT_ROOM_HUB_HOME: path.join(path.dirname(root), "hub-home") };
  const initialized = spawnSync(process.execPath, [cli, "init", `--root=${root}`, "--watch=docs/"], { encoding: "utf8", env });
  assert.equal(initialized.status, 0, initialized.stderr);
  const configPath = path.join(root, CONFIG_FILE);
  const before = fs.readFileSync(configPath, "utf8");

  // Narrowing a rule stays the owner's. Only a whole removal is the agent's (lot P), and it shows the owner a notice.
  for (const argv of [
    ["watch", "set", "docs/", "--mode=direct-current"],
    ["agent", "watch", "--path=docs/", "--mode=direct-live"],
    ["watch", "set", "docs/private/", "--mode=direct-current"],
    ["agent", "watch", "--path=docs/private/", "--mode=direct-live"],
    // A file under a live folder rule cannot leave alone: that would cut a hole in the owner's rule.
    ["watch", "set", "docs/guide.md", "--mode=off"],
    ["agent", "unwatch", "--path=docs/guide.md"],
    // AGENTS.md is always reviewed.
    ["watch", "set", "AGENTS.md", "--mode=off"],
  ]) {
    const result = spawnSync(process.execPath, [cli, ...argv, `--root=${root}`, "--format=json"], { encoding: "utf8", env });
    assert.equal(result.status, 4, `${argv.join(" ")}\n${result.stderr}`);
    assert.equal(JSON.parse(result.stderr).error.code, "human-authority-required");
    assert.equal(fs.readFileSync(configPath, "utf8"), before);
  }
});

test("an agent takes a watched path out of review at once and the owner gets a Restore notice (lot P)", async (t) => {
  const root = makeRoot(t);
  fs.mkdirSync(path.join(root, "docs"));
  fs.writeFileSync(path.join(root, "docs", "guide.md"), "# Guide\n");
  fs.writeFileSync(path.join(root, "notes.md"), "# Notes\n");
  const env = { ...process.env, CONTEXT_ROOM_HUB_HOME: path.join(path.dirname(root), "hub-home") };
  const initialized = spawnSync(process.execPath, [cli, "init", `--root=${root}`, "--watch=docs/,notes.md"], { encoding: "utf8", env });
  assert.equal(initialized.status, 0, initialized.stderr);
  const configPath = path.join(root, CONFIG_FILE);

  const off = spawnSync(process.execPath, [cli, "watch", "set", "notes.md", "--mode=off", `--root=${root}`, "--format=json"], { encoding: "utf8", env });
  assert.equal(off.status, 0, off.stderr);
  const data = JSON.parse(off.stdout).data;
  assert.equal(data.effect, "review-scope-reduction-visible-to-owner");
  assert.equal(data.result.removed, true);
  assert.match(data.ownerNotice, /Restore notice/);
  assert.equal(JSON.parse(fs.readFileSync(configPath, "utf8")).watchAllow.includes("notes.md"), false);

  const unwatch = spawnSync(process.execPath, [cli, "agent", "unwatch", "--path=docs/", `--root=${root}`], { encoding: "utf8", env });
  assert.equal(unwatch.status, 0, unwatch.stderr);
  assert.equal(JSON.parse(unwatch.stdout).removed, true);
  assert.equal(JSON.parse(fs.readFileSync(configPath, "utf8")).watchAllow.includes("docs/"), false);

  // The notices live in the signed scope, outside the project: a new process reads them back.
  process.env.CONTEXT_ROOM_HUB_HOME = env.CONTEXT_ROOM_HUB_HOME;
  t.after(() => { process.env.CONTEXT_ROOM_HUB_HOME = cliTestHubHome; });
  const { listWatchRemovals } = await import("../src/context_room.mjs");
  assert.deepEqual(listWatchRemovals(root).map((item) => item.path).sort(), ["docs/", "notes.md"]);

  // A file goes back under review with watch set <file>.
  const back = spawnSync(process.execPath, [cli, "watch", "set", "notes.md", `--root=${root}`, "--format=json"], { encoding: "utf8", env });
  assert.equal(back.status, 0, back.stderr);
  assert.equal(JSON.parse(fs.readFileSync(configPath, "utf8")).watchAllow.includes("notes.md"), true);
  const fileMode = spawnSync(process.execPath, [cli, "watch", "set", "notes.md", "--mode=direct-live", `--root=${root}`, "--format=json"], { encoding: "utf8", env });
  assert.equal(fileMode.status, 2, fileMode.stderr);
});

test("init --dry-run writes nothing and a later init never narrows the signed scope (lot P)", (t) => {
  const root = makeRoot(t);
  fs.mkdirSync(path.join(root, "docs"));
  fs.writeFileSync(path.join(root, "docs", "guide.md"), "# Guide\n");
  fs.writeFileSync(path.join(root, "notes.md"), "# Notes\n");
  const hubHome = path.join(path.dirname(root), "hub-home");
  const env = { ...process.env, CONTEXT_ROOM_HUB_HOME: hubHome };
  const dry = spawnSync(process.execPath, [cli, "init", `--root=${root}`, "--dry-run", "--format=json"], { encoding: "utf8", env });
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /notes\.md/);
  assert.equal(fs.existsSync(path.join(root, CONFIG_FILE)), false);
  assert.equal(fs.existsSync(path.join(root, ".context-room")), false);
  assert.equal(fs.existsSync(hubHome), false);

  for (const command of ["setup", "start", "hub"]) {
    const refused = spawnSync(process.execPath, [cli, command, `--root=${root}`, "--dry-run"], { encoding: "utf8", env });
    assert.equal(refused.status, 2, `${command}\n${refused.stdout}${refused.stderr}`);
    assert.match(refused.stderr, /init --dry-run/);
    assert.equal(fs.existsSync(path.join(root, CONFIG_FILE)), false);
  }

  const first = spawnSync(process.execPath, [cli, "init", `--root=${root}`, "--watch=docs/,notes.md"], { encoding: "utf8", env });
  assert.equal(first.status, 0, first.stderr);
  const second = spawnSync(process.execPath, [cli, "init", `--root=${root}`, "--watch=docs/"], { encoding: "utf8", env });
  assert.equal(second.status, 0, second.stderr);
  assert.match(second.stdout, /Review scope unchanged/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, CONFIG_FILE), "utf8")).watchAllow.includes("notes.md"), true);
});

test("CLI rejects unknown options, invalid ports, and missing roots before writing", (t) => {
  const root = makeRoot(t);
  const missingRoot = path.join(root, "typo-project");

  const unknown = spawnSync(process.execPath, [cli, "init", "--roo", missingRoot], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /Unknown option: --roo/);

  for (const port of ["not-a-port", "0", "65536"]) {
    const invalidPort = spawnSync(process.execPath, [cli, "setup", `--root=${root}`, `--port=${port}`], {
      encoding: "utf8",
    });
    assert.equal(invalidPort.status, 1);
    assert.match(invalidPort.stderr, /Invalid Context Room port/);
  }

  const missing = spawnSync(process.execPath, [cli, "init", `--root=${missingRoot}`], {
    encoding: "utf8",
  });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /root must be an existing directory/);
  assert.equal(fs.existsSync(missingRoot), false);
  assert.equal(fs.existsSync(path.join(root, CONFIG_FILE)), false);
});

test("malformed config errors stay concise and preserve the file", (t) => {
  const root = makeRoot(t);
  const configPath = path.join(root, CONFIG_FILE);
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, "{ malformed\n");

  for (const command of ["init", "setup"]) {
    const result = spawnSync(process.execPath, [cli, command, `--root=${root}`], {
      encoding: "utf8",
      timeout: 10_000,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Context Room (?:initialization|setup|Hub) failed: Invalid Context Room config JSON/);
    assert.doesNotMatch(result.stderr, /\n\s+at /);
    assert.equal(fs.readFileSync(configPath, "utf8"), "{ malformed\n");
  }

  const doctor = spawnSync(process.execPath, [cli, "doctor", `--root=${root}`], { encoding: "utf8" });
  assert.doesNotMatch(doctor.stdout + doctor.stderr, /Context Room OK/);
  assert.match(doctor.stdout + doctor.stderr, /\[critical\].*Invalid Context Room config JSON/);

  const strictDoctor = spawnSync(process.execPath, [cli, "doctor", `--root=${root}`, "--strict"], { encoding: "utf8" });
  assert.notEqual(strictDoctor.status, 0);
  assert.doesNotMatch(strictDoctor.stdout + strictDoctor.stderr, /Context Room OK/);
  assert.equal(fs.readFileSync(configPath, "utf8"), "{ malformed\n");
});

test("doctor reports a malformed owner review gate as critical", (t) => {
  const root = makeRoot(t);
  const initialized = spawnSync(process.execPath, [cli, "init", `--root=${root}`], { encoding: "utf8" });
  assert.equal(initialized.status, 0, initialized.stderr);
  const reviewGatePath = path.join(root, REVIEW_GATE_FILE);
  fs.writeFileSync(reviewGatePath, "{ malformed\n");

  const doctor = spawnSync(process.execPath, [cli, "doctor", `--root=${root}`], { encoding: "utf8" });
  assert.doesNotMatch(doctor.stdout + doctor.stderr, /Context Room OK/);
  assert.match(doctor.stdout + doctor.stderr, /\[critical\].*Invalid Context Room review gate JSON/);

  const strictDoctor = spawnSync(process.execPath, [cli, "doctor", `--root=${root}`, "--strict"], { encoding: "utf8" });
  assert.notEqual(strictDoctor.status, 0);
  assert.equal(fs.readFileSync(reviewGatePath, "utf8"), "{ malformed\n");
});
