import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

// Never a real agent folder: every home is a throwaway one, set before anything is read.
const TOP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "context-room-switch-")));
test.after(() => fs.rmSync(TOP, { recursive: true, force: true }));
process.env.HOME = path.join(TOP, "nowhere");
for (const key of ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "CONTEXT_ROOM_HUB_HOME", "CONTEXT_ROOM_SHARED_HOME"]) delete process.env[key];
const { skillSwitches, switchSkill } = await import("../src/skill_switch.mjs");
const { keepPrivateCopy } = await import("../src/agent_disk.mjs");

const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const read = (file) => fs.readFileSync(file, "utf8");
let count = 0;
/** One home and one project: skills pdf and notes for Claude Code (global), own (project), codexa for Codex. */
function place() {
  const base = path.join(TOP, String(count += 1)), home = path.join(base, "home"), root = path.join(base, "project"), skill = (name) => "---\nname: " + name + "\ndescription: d\n---\n";
  for (const name of ["pdf", "notes"]) put(path.join(home, ".claude/skills", name, "SKILL.md"), skill(name));
  put(path.join(home, ".codex/skills/codexa/SKILL.md"), skill("codexa"));
  put(path.join(home, ".codex/skills/.system/builtin/SKILL.md"), skill("builtin"));
  put(path.join(home, ".config/opencode/skills/opena/SKILL.md"), skill("opena"));
  put(path.join(root, ".claude/skills/own/SKILL.md"), skill("own"));
  put(path.join(home, ".claude/commands/deploy.md"), "Deploy\n");
  process.env.HOME = home;
  const kept = [], claude = path.join(home, ".claude/settings.json"), codex = path.join(home, ".codex/config.toml"), local = path.join(root, ".claude/settings.local.json");
  const level = (agent, scope) => skillSwitches(root).agents[agent][scope];
  const find = (agent, scope, name) => level(agent, scope).skills.find((skill) => skill.name === name);
  const turn = (agent, scope, name, state, more = {}) => switchSkill(root, { agent, scope, folder: find(agent, scope, name).folder, skill: name, state, expected: level(agent, scope).files, ...more.body }, { backup: (file, bytes) => kept.push([file, String(bytes)]), ...more.options });
  return { home, root, claude, codex, local, kept, level, find, turn, neighbour(name, linked = true) { const own = path.join(home, name); fs.mkdirSync(own, { recursive: true }); if (linked) { fs.symlinkSync(path.join(home, ".claude/skills"), path.join(own, "skills")); put(path.join(own, ".claude.json"), "{}"); } return path.join(own, "settings.json"); } };
}
const fails = (run, code) => assert.throws(run, (error) => error.code === code && error.expose === true && !/sk-secret/.test(error.message), code);
const BUSY = '{\n    "env": { "KEY": "sk-secret" },\n    "skillOverrides": { "notes": "off", "other": "name-only" },\n    "model": "opus"\n}\n';

test("Claude Code, every project: one entry changes, the rest stays to the byte", () => {
  const at = place();
  put(at.claude, BUSY);
  assert.equal(at.find("claude-code", "global", "pdf").state, "on");
  assert.deepEqual(at.turn("claude-code", "global", "pdf", "off"), { state: "off", changed: ["~/.claude/settings.json"], failed: [] });
  assert.equal(read(at.claude).replace(/,\s*"pdf":\s*"off"\s*\}/, " }"), BUSY);
  assert.equal(at.find("claude-code", "global", "pdf").state, "off");
  at.turn("claude-code", "global", "pdf", "on");
  assert.deepEqual(JSON.parse(read(at.claude)), JSON.parse(BUSY));
  at.turn("claude-code", "global", "notes", "on");
  assert.deepEqual(JSON.parse(read(at.claude)).skillOverrides, { other: "name-only" });
  // One copy, of the file as the person left it.
  assert.deepEqual(at.kept, [["~/.claude/settings.json", BUSY]]);
  put(at.claude, read(at.claude) + "\n");
  at.turn("claude-code", "global", "notes", "off");
  assert.equal(at.kept.length, 2);
  assert.deepEqual(fs.readdirSync(path.dirname(at.claude)).filter((name) => name.endsWith(".tmp")), []);
});

test("Claude Code: only the bytes of the entry change, however the file is written", () => {
  const cases = [
    ['{"a":1,"b":[1,2]}', '{"a":1,"b":[1,2],"skillOverrides":{ "pdf":"off" }}'],
    ['{ "a" : [ 1,2 ],\n\t"b":{"c" :1} }\n', '{ "a" : [ 1,2 ],\n\t"b":{"c" :1},\n\t"skillOverrides":{\n\t\t"pdf":"off"\n\t} }\n'],
    ['{\r\n    "a": 1\r\n}', '{\r\n    "a": 1,\r\n    "skillOverrides": {\r\n        "pdf": "off"\r\n    }\r\n}'],
    ['{\n  "skillOverrides": {},\n  "a":   1\n}\n', '{\n  "skillOverrides": {\n    "pdf": "off"\n  },\n  "a":   1\n}\n'],
    ['{\n  "skillOverrides": {\n    "x" : "off",   "y": "off"\n  }\n}\n', '{\n  "skillOverrides": {\n    "x" : "off",   "y": "off",   "pdf": "off"\n  }\n}\n'],
    ['{\n  "skillOverrides": {\n    "x" : "off"\n  }\n}\n', '{\n  "skillOverrides": {\n    "x" : "off",\n    "pdf" : "off"\n  }\n}\n'],
    ["{}", '{\n  "skillOverrides": {\n    "pdf": "off"\n  }\n}'],
  ];
  for (const [before, after] of cases) {
    const at = place();
    put(at.claude, before);
    at.turn("claude-code", "global", "pdf", "off");
    assert.equal(read(at.claude), after);
    at.turn("claude-code", "global", "pdf", "on");
    assert.deepEqual(JSON.parse(read(at.claude)), { ...JSON.parse(before), skillOverrides: JSON.parse(before).skillOverrides || {} });
    // The list was there: taking the entry out gives the file back.
    if (/"x"/.test(before)) assert.equal(read(at.claude), before);
  }
  const at = place();
  put(at.claude, '{ "skillOverrides": { "pdf": "off",  "z" : "off" } }');
  at.turn("claude-code", "global", "pdf", "on");
  assert.equal(read(at.claude), '{ "skillOverrides": { "z" : "off" } }');
});

test("the copy of a settings file goes in a private folder, never over another copy", () => {
  const at = place(), folder = path.join(at.home, "hub/agent-settings-backups"), kept = [];
  put(at.claude, BUSY);
  at.turn("claude-code", "global", "pdf", "off", { options: { backup: (name, bytes) => kept.push(keepPrivateCopy(folder, name, bytes)) } });
  kept.push(keepPrivateCopy(folder, "~/.claude/settings.json", "{}"), keepPrivateCopy(folder, "/elsewhere/config.toml", "x"));
  assert.equal(new Set(kept).size, 3);
  assert.equal(read(kept[0]), BUSY);
  assert.match(kept[0].slice(folder.length), /^\/[^/]+\/home\/\.claude\/settings\.json$/);
  assert.match(kept[2].slice(folder.length), /^\/[^/]+\/absolute\/elsewhere\/config\.toml$/);
  for (const file of kept) assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.statSync(folder).mode & 0o777, 0o700);
});

test("Claude Code: a missing settings file is made for this entry alone", () => {
  const at = place();
  at.turn("claude-code", "global", "pdf", "off");
  assert.equal(read(at.claude), '{\n  "skillOverrides": {\n    "pdf": "off"\n  }\n}\n');
  assert.equal(fs.statSync(at.claude).mode & 0o777, 0o600);
  assert.deepEqual(at.kept, []);
});

test("Claude Code, one project: only here on or off, on top of every project", () => {
  const at = place();
  at.turn("claude-code", "project", "pdf", "off");
  assert.deepEqual(JSON.parse(read(at.local)), { skillOverrides: { pdf: "off" } });
  assert.equal(fs.existsSync(at.claude), false);
  assert.deepEqual([at.find("claude-code", "project", "pdf").own, at.find("claude-code", "project", "pdf").state, at.find("claude-code", "global", "pdf").state], [true, "off", "on"]);
  at.turn("claude-code", "project", "pdf", "on");
  assert.deepEqual(JSON.parse(read(at.local)).skillOverrides, {});
  at.turn("claude-code", "global", "pdf", "off");
  assert.deepEqual([at.find("claude-code", "project", "pdf").own, at.find("claude-code", "project", "pdf").state], [false, "off"]);
  at.turn("claude-code", "project", "pdf", "on");
  assert.deepEqual(JSON.parse(read(at.local)).skillOverrides, { pdf: "on" });
  at.turn("claude-code", "project", "pdf", "off");
  assert.deepEqual(JSON.parse(read(at.local)).skillOverrides, {});
  assert.equal(at.find("claude-code", "project", "pdf").state, "off");
  // The settings the project shares with a team come between the two.
  put(path.join(at.root, ".claude/settings.json"), '{"skillOverrides":{"pdf":"on"}}');
  assert.equal(at.find("claude-code", "project", "pdf").state, "on");
  at.turn("claude-code", "project", "own", "off");
  assert.equal(at.find("claude-code", "project", "own").state, "off");
});

test("a settings file changed since it was read is not written", () => {
  const at = place();
  put(at.claude, BUSY);
  const expected = at.level("claude-code", "global").files;
  put(at.claude, BUSY.replace("opus", "sonnet"));
  fails(() => at.turn("claude-code", "global", "pdf", "off", { body: { expected } }), "skill_settings_changed");
  fails(() => at.turn("claude-code", "global", "pdf", "off", { body: { expected: {} } }), "skill_settings_changed");
  assert.equal(read(at.claude), BUSY.replace("opus", "sonnet"));
  // It appears between the reading and the gesture.
  const fresh = place(), none = fresh.level("claude-code", "global").files;
  put(fresh.claude, "{}");
  fails(() => fresh.turn("claude-code", "global", "pdf", "off", { body: { expected: none } }), "skill_settings_changed");
  // It changes in the last moment, while the copy is made.
  const late = place();
  put(late.claude, BUSY);
  fails(() => late.turn("claude-code", "global", "pdf", "off", { options: { backup: () => put(late.claude, "{}") } }), "skill_settings_changed");
  assert.equal(read(late.claude), "{}");
});

test("an unreadable or unusual settings file stops every switch of its level", () => {
  for (const [text, says] of [["{ nope", "not valid JSON"], ['{"skillOverrides":[]}', "not an object"], ["[]", "not a JSON object"], ['\ufeff{"a":"sk-secret"}', "not valid JSON"], [Buffer.from([0x7b, 0xff, 0x7d]), "UTF-8"]]) {
    const at = place();
    put(at.claude, text);
    assert.match(at.level("claude-code", "global").problem, new RegExp("^~/.claude/settings.json .*" + says));
    assert.match(at.level("claude-code", "project").problem, new RegExp(says));
    fails(() => at.turn("claude-code", "global", "pdf", "off"), "skill_settings_unreadable");
    assert.deepEqual(fs.readFileSync(at.claude), Buffer.from(text));
  }
  // Two blocks of the same name: a reader keeps the last one, so the last one changes.
  const twice = place();
  put(twice.claude, '{"skillOverrides":{"a":"off"},"skillOverrides":{"b":"off"}}');
  twice.turn("claude-code", "global", "pdf", "off");
  assert.equal(read(twice.claude), '{"skillOverrides":{"a":"off"},"skillOverrides":{"b":"off","pdf":"off"}}');
});

test("a value that is not on or off is shown as it is and never changed", () => {
  const at = place();
  put(at.claude, '{"skillOverrides":{"pdf":"name-only","notes":true}}');
  assert.equal(at.find("claude-code", "global", "pdf").state, "name-only");
  assert.match(at.find("claude-code", "global", "pdf").closed, /name-only/);
  for (const scope of ["global", "project"]) for (const name of ["pdf", "notes"]) fails(() => at.turn("claude-code", scope, name, "off"), "skill_switch_closed");
});

test("Claude Code folders that share the skills folder change together; the others never", () => {
  const at = place(), two = at.neighbour(".claude-team2"), three = at.neighbour(".claude-team3"), other = at.neighbour(".claude-other", false);
  put(path.join(path.dirname(other), "skills/pdf/SKILL.md"), "x");
  put(other, "{}");
  put(two, BUSY);
  fs.symlinkSync(path.join(at.home, ".claude"), path.join(at.home, ".claude-alias"));
  // A copy of the folder that Claude Code never used: no settings are made in it.
  const copy = path.join(at.home, ".claude-backup");
  fs.mkdirSync(copy);
  fs.symlinkSync(path.join(at.home, ".claude/skills"), path.join(copy, "skills"));
  assert.deepEqual(at.level("claude-code", "global").folders, ["~/.claude", "~/.claude-team2", "~/.claude-team3"]);
  assert.deepEqual(at.turn("claude-code", "global", "pdf", "off").changed, ["~/.claude/settings.json", "~/.claude-team2/settings.json", "~/.claude-team3/settings.json"]);
  for (const file of [at.claude, two, three]) assert.equal(JSON.parse(read(file)).skillOverrides.pdf, "off");
  assert.equal(read(other), "{}");
  assert.deepEqual(fs.readdirSync(copy), ["skills"]);
  // They differ: it is said, and one gesture makes them the same.
  assert.deepEqual(at.find("claude-code", "global", "notes").states, ["on", "off", "on"]);
  at.turn("claude-code", "global", "notes", "off");
  assert.equal(at.find("claude-code", "global", "notes").states, undefined);
  // Turned off in one of them only: in a project, "on" is written, whatever the folder of the session.
  put(at.claude, "{}");
  at.turn("claude-code", "project", "notes", "on");
  assert.deepEqual(JSON.parse(read(at.local)).skillOverrides, { notes: "on" });
  // An invalid neighbour: nothing is written anywhere.
  put(three, "{ nope");
  fails(() => at.turn("claude-code", "global", "pdf", "off"), "skill_settings_unreadable");
  assert.equal(read(at.claude), "{}");
});

test("each switch names its file as the list of skills does, a link too", async () => {
  const { skillAndMcpLevels } = await import("../src/context_tools.mjs");
  const at = place();
  fs.symlinkSync(path.join(at.home, ".claude/skills/pdf"), path.join(at.home, ".codex/skills/pdf"));
  fs.mkdirSync(path.join(at.root, ".agents"));
  fs.symlinkSync("../.claude/skills", path.join(at.root, ".agents/skills"));
  const items = skillAndMcpLevels(at.root, { home: at.home }).skills.flatMap((level) => level.items);
  assert.equal(items.filter((item) => item.name === "pdf").length, 1);
  for (const item of items) for (const agent of item.providers) assert.equal(at.level(agent, "project").skills.filter((skill) => skill.source === item.source).length >= 1, true, agent + " " + item.source);
  at.turn("codex", "global", "pdf", "off");
  assert.equal(at.find("codex", "global", "pdf").state, "off");
  assert.equal(at.find("claude-code", "global", "pdf").state, "on");
});

test("the folder in use can be another one", () => {
  const at = place(), two = at.neighbour(".claude-team2");
  process.env.CLAUDE_CONFIG_DIR = path.dirname(two);
  try {
    assert.deepEqual(at.level("claude-code", "global").folders, ["~/.claude-team2", "~/.claude"]);
    assert.deepEqual(at.turn("claude-code", "global", "pdf", "off").changed, ["~/.claude-team2/settings.json", "~/.claude/settings.json"]);
  } finally { delete process.env.CLAUDE_CONFIG_DIR; }
});

test("a read-only neighbour is named and keeps its state; a read-only main folder stops everything", { skip: process.getuid?.() === 0 }, () => {
  const at = place(), two = at.neighbour(".claude-team2"), three = at.neighbour(".claude-team3");
  for (const file of [at.claude, two, three]) put(file, "{}");
  fs.chmodSync(two, 0o444);
  assert.deepEqual(at.turn("claude-code", "global", "pdf", "off"), { state: "off", changed: ["~/.claude/settings.json", "~/.claude-team3/settings.json"], failed: [{ folder: "~/.claude-team2", error: "it is read only" }] });
  assert.equal(read(two), "{}");
  assert.deepEqual(at.find("claude-code", "global", "pdf").states, ["off", "on", "off"]);
  fs.chmodSync(at.claude, 0o444);
  fails(() => at.turn("claude-code", "global", "pdf", "on"), "skill_settings_not_written");
  assert.equal(JSON.parse(read(three)).skillOverrides.pdf, "off");
});

test("the rights of the file and a symbolic link are kept", () => {
  const at = place(), kept = path.join(at.home, "dotfiles/claude.json");
  put(kept, BUSY);
  fs.chmodSync(kept, 0o640);
  fs.symlinkSync(kept, at.claude);
  at.turn("claude-code", "global", "pdf", "off");
  assert.equal(fs.lstatSync(at.claude).isSymbolicLink(), true);
  assert.equal(JSON.parse(read(kept)).skillOverrides.pdf, "off");
  assert.equal(fs.statSync(kept).mode & 0o777, 0o640);
  const broken = place();
  fs.symlinkSync(path.join(broken.home, "gone.json"), broken.claude);
  fails(() => broken.turn("claude-code", "global", "pdf", "off"), "skill_settings_unreadable");
});

test("the settings of a project never lead outside it", () => {
  const at = place(), outside = path.join(at.home, "outside.json");
  put(outside, "{}");
  fs.symlinkSync(outside, at.local);
  assert.match(at.level("claude-code", "project").problem, /outside the project/);
  fails(() => at.turn("claude-code", "project", "pdf", "off"), "skill_settings_unreadable");
  assert.equal(read(outside), "{}");
});

test("Codex: the config is changed as text; comments, order and line ends stay", () => {
  const at = place(), file = path.join(at.home, ".codex/skills/codexa/SKILL.md");
  const text = ['# mine', 'model = "x"   # keep', 'note = """', "[[skills.config]]", 'enabled = false"""', "", "[[skills.config]] # first", 'name = "someone"', "enabled = false", "", "[mcp_servers.a]", 'env = { KEY = "sk-secret" }', "", "[[skills.config]]", "enabled   =   true # why", "path = '" + file + "'", "", "[tui]", "x = 1"].join("\r\n");
  put(at.codex, text);
  assert.equal(at.find("codex", "global", "codexa").state, "on");
  assert.deepEqual(at.turn("codex", "global", "codexa", "off").changed, ["~/.codex/config.toml"]);
  assert.equal(read(at.codex), text.replace("=   true # why", "=   false # why"));
  assert.equal(at.find("codex", "global", "codexa").state, "off");
  at.turn("codex", "global", "codexa", "on");
  assert.equal(read(at.codex), text);
});

test("Codex: a rule by name stays, and the last rule decides", () => {
  const at = place(), file = path.join(at.home, ".codex/skills/codexa/SKILL.md"), text = '[[skills.config]]\nname = "codexa"\nenabled = false';
  put(at.codex, text);
  assert.equal(at.find("codex", "global", "codexa").state, "off");
  at.turn("codex", "global", "codexa", "on");
  assert.equal(read(at.codex), text + '\n\n[[skills.config]]\npath = "' + file + '"\nenabled = true\n');
  assert.equal(at.find("codex", "global", "codexa").state, "on");
  const fresh = place();
  fresh.turn("codex", "global", "codexa", "off");
  assert.equal(read(fresh.codex), '[[skills.config]]\npath = "' + path.join(fresh.home, ".codex/skills/codexa/SKILL.md") + '"\nenabled = false\n');
});

test("Codex: a rule by name means the name written in SKILL.md, not the folder", () => {
  const at = place(), folder = path.join(at.home, ".codex/skills/folder"), rule = (name) => '[[skills.config]]\nname = "' + name + '"\nenabled = false\n';
  for (const [head, name] of [["name: other-name", "other-name"], ['name: "other name" # why', "other name"], ["description: x\nname: 'other'", "other"], ["description: no name", "folder"]]) {
    put(path.join(folder, "SKILL.md"), "---\n" + head + "\n---\nname: in-the-text\n");
    put(at.codex, rule(name));
    assert.equal(at.find("codex", "global", "folder").state, "off", head);
    for (const wrong of [name === "folder" ? "other-name" : "folder", "in-the-text"]) {
      put(at.codex, rule(wrong));
      assert.equal(at.find("codex", "global", "folder").state, "on", head + " / " + wrong);
    }
  }
  // The rule that looked like its own is another skill's: turning this one off writes its own rule.
  put(path.join(folder, "SKILL.md"), "---\nname: other-name\n---\n");
  put(at.codex, rule("folder"));
  at.turn("codex", "global", "folder", "off");
  assert.equal(read(at.codex), rule("folder") + '\n[[skills.config]]\npath = "' + path.join(folder, "SKILL.md") + '"\nenabled = false\n');
});

test("Codex: a config it could not read itself is not written", () => {
  const cases = [["a = [1,", "not valid TOML"], ['[[skills.config]]\nname = "x"\n', "without enabled"]];
  for (const [text, says] of cases) {
    const at = place();
    put(at.codex, text);
    assert.match(at.level("codex", "global").problem, new RegExp(says));
    fails(() => at.turn("codex", "global", "codexa", "off"), "skill_settings_unreadable");
    assert.equal(read(at.codex), text);
  }
  // Rules in one inline list: read, not rewritten.
  const at = place(), text = '[skills]\nconfig = [{ name = "codexa", enabled = false }]\n';
  put(at.codex, text);
  assert.equal(at.find("codex", "global", "codexa").state, "off");
  fails(() => at.turn("codex", "global", "codexa", "on"), "skill_settings_unsafe");
  assert.equal(read(at.codex), text);
});

test("closed switches say why and refuse a gesture", () => {
  const at = place();
  assert.match(at.level("codex", "project").closed, /every project/);
  assert.match(at.level("opencode", "global").closed, /OpenCode/);
  fails(() => at.turn("codex", "project", "codexa", "off"), "skill_switch_closed");
  for (const scope of ["global", "project"]) fails(() => at.turn("opencode", scope, "opena", "off"), "skill_switch_closed");
  fails(() => at.turn("claude-code", "global", "deploy", "off"), "skill_switch_closed");
  const builtin = at.find("codex", "global", "builtin");
  if (builtin) fails(() => at.turn("codex", "global", "builtin", "off"), "skill_switch_closed");
  fails(() => switchSkill(at.root, { agent: "claude-code", scope: "global", folder: "~/.claude/skills", skill: "../x", state: "off", expected: at.level("claude-code", "global").files }), "skill_not_found");
  for (const body of [null, {}, { agent: "claude-code", scope: "toString", folder: "", skill: "pdf", state: "off", expected: {} }, { agent: "claude-code", scope: "global", folder: "~/.claude/skills", skill: "pdf", state: "name-only", expected: {} }]) fails(() => switchSkill(at.root, body), "skill_switch_invalid");
  assert.equal(fs.existsSync(at.claude), false);
});

test("the Hub stops while it makes a new file: its second name goes at the next reading", () => {
  const at = place();
  at.turn("claude-code", "global", "pdf", "off");
  fs.linkSync(at.claude, path.join(path.dirname(at.claude), ".settings.json.context-room-1-0123456789ab.tmp"));
  assert.equal(at.level("claude-code", "global").problem, "");
  assert.equal(fs.statSync(at.claude).nlink, 1);
  fs.linkSync(at.claude, path.join(at.home, "mine.json"));
  assert.match(at.level("claude-code", "global").problem, /hard link/);
});

test("the Hub stops in the middle of a change: the settings are whole, and the leftover goes later", () => {
  const at = place();
  put(at.claude, BUSY);
  const code = "const { skillSwitches, switchSkill } = await import(" + JSON.stringify(new URL("../src/skill_switch.mjs", import.meta.url).href) + "); const root = " + JSON.stringify(at.root)
    + "; switchSkill(root, { agent: 'claude-code', scope: 'global', folder: '~/.claude/skills', skill: 'pdf', state: 'off', expected: skillSwitches(root).agents['claude-code'].global.files }, { backup() {}, rename: () => process.kill(process.pid, 'SIGKILL') });";
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", code], { env: { ...process.env, HOME: at.home }, encoding: "utf8" });
  assert.equal(run.signal, "SIGKILL", run.stderr);
  assert.equal(read(at.claude), BUSY);
  const folder = path.dirname(at.claude), left = () => fs.readdirSync(folder).filter((name) => name.endsWith(".tmp"));
  assert.equal(left().length, 1);
  assert.equal(fs.statSync(path.join(folder, left()[0])).mode & 0o777, fs.statSync(at.claude).mode & 0o777);
  const old = new Date(Date.now() - 120_000);
  fs.utimesSync(path.join(folder, left()[0]), old, old);
  at.turn("claude-code", "global", "pdf", "off");
  assert.deepEqual(left(), []);
  assert.equal(at.find("claude-code", "global", "pdf").state, "off");
});
