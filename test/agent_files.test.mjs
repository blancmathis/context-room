import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

// Never a real agent folder: every home is a throwaway one, set before anything is read.
const TOP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "context-room-agent-files-")));
test.after(() => fs.rmSync(TOP, { recursive: true, force: true }));
process.env.HOME = path.join(TOP, "nowhere");
for (const key of ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "CONTEXT_ROOM_HUB_HOME", "CONTEXT_ROOM_SHARED_HOME"]) delete process.env[key];
const { readAgentFile, saveAgentFile } = await import("../src/agent_files.mjs");
const { isBlockedPath } = await import("../src/context_room.mjs");

const SECRET = "sk-secret";
const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const read = (file) => fs.readFileSync(file, "utf8");
const link = (target, file) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.symlinkSync(target, file); };
const fails = (run, code) => assert.throws(run, (error) => error.code === code && error.expose === true && error.statusCode >= 400 && !error.message.includes(SECRET), code);
let count = 0;
/** One home with its global files, and one project: the door. */
function place() {
  const base = path.join(TOP, String(count += 1)), home = path.join(base, "home"), root = path.join(base, "project"), skill = (name) => "---\nname: " + name + "\ndescription: d\n---\n";
  const claude = (...parts) => path.join(home, ".claude", ...parts), pdf = (...parts) => claude("skills/pdf", ...parts);
  put(claude("CLAUDE.md"), "# Mine\n");
  put(claude("rules/style.md"), "Short.\n");
  put(claude("commands/deploy.md"), "Deploy\n");
  put(claude("settings.json"), JSON.stringify({ env: { KEY: SECRET } }));
  put(pdf("SKILL.md"), skill("pdf"));
  put(pdf("references/style.md"), "Style\n");
  put(pdf("scripts/make.py"), "print(1)\n");
  put(path.join(home, ".codex/AGENTS.md"), "# Codex\n");
  put(path.join(home, ".codex/config.toml"), 'key = "' + SECRET + '"\n');
  put(path.join(home, ".codex/skills/.system/builtin/SKILL.md"), skill("builtin"));
  put(path.join(root, "CLAUDE.md"), "# Project\n");
  put(path.join(root, ".claude/skills/own/SKILL.md"), skill("own"));
  process.env.HOME = home;
  const kept = [], calls = { blocked: isBlockedPath, check() {}, backup: (name, bytes) => kept.push([name, String(bytes)]) };
  const get = (file) => readAgentFile(root, file, { blocked: isBlockedPath });
  const save = (file, content, more = {}) => saveAgentFile(root, { path: file, content, expectedContentHash: more.hash ?? get(file).contentHash }, { ...calls, ...more.options });
  return { base, home, root, claude, pdf, kept, get, save };
}
const PDF = "~/.claude/skills/pdf/";

test("the global files of the inventory are read: instructions, a rule, a command, the text files of a skill", () => {
  const at = place();
  for (const [file, text] of [["~/.claude/CLAUDE.md", "# Mine\n"], ["~/.claude/rules/style.md", "Short.\n"], ["~/.claude/commands/deploy.md", "Deploy\n"], ["~/.codex/AGENTS.md", "# Codex\n"], [PDF + "references/style.md", "Style\n"], [at.pdf("scripts/make.py"), "print(1)\n"]]) {
    const own = at.get(file);
    assert.deepEqual([own.path, own.content, own.exists, own.readOnly, own.files], [file, text, true, false, undefined]);
    assert.match(own.contentHash, /^[0-9a-f]{64}$/);
  }
  assert.deepEqual(at.get(PDF + "SKILL.md").files, ["SKILL.md", "references/style.md", "scripts/make.py"]);
});

test("a path outside the inventory, or not written plainly, is not a file of an agent", () => {
  const at = place();
  put(path.join(at.home, "notes.md"), SECRET);
  put(at.claude("other.md"), SECRET);
  put(at.claude("skills/no-skill/notes.md"), SECRET);
  for (const file of ["~/notes.md", "~/.claude/other.md", "~/.claude/skills/no-skill/notes.md", "~/.claude/skills/pdf", "~/.claude/skills", "~/.claude/commands/none.md", "~", "/etc/passwd", at.root + "/CLAUDE.md", at.root + "/.claude/skills/own/SKILL.md",
    "CLAUDE.md", "", null, undefined, 3, ["~/.claude/CLAUDE.md"], PDF + "none.md", PDF + "../../other.md", PDF + "../pdf/SKILL.md", PDF + "./SKILL.md", PDF + "/SKILL.md", PDF + "references/", PDF + "SKILL.md\0.md", "~/../home/.claude/CLAUDE.md", "~other/.claude/CLAUDE.md"]) {
    fails(() => at.get(file), "agent_file_not_found");
    fails(() => at.save(file, "x", { hash: "0" }), "agent_file_not_found");
  }
});

test("settings, a key and a hidden file never pass, even inside a skill or behind a link", () => {
  const at = place();
  const names = ["settings.json", "settings.local.json", "config.toml", "opencode.json", "mcp.json", ".mcp.json", "hooks.json", ".env", "prod.env.md", ".hidden.md", ".git/config", "server.pem", "id_rsa", "deep/auth.json", "credentials.md", "SETTINGS.JSON", "config.json", "password.txt", "api-key.txt", "apikey.json", "my_api_key.prod.txt", "cookies.json", "service-account.json", "google-service-account-1.json"];
  for (const name of names) {
    put(at.pdf(name), SECRET);
    fails(() => at.get(PDF + name), "agent_file_closed");
    fails(() => at.save(PDF + name, "x", { hash: "0" }), "agent_file_closed");
  }
  // A guide about keys is a guide.
  for (const name of ["references/api-keys.md", "keywords.txt"]) { put(at.pdf(name), "Text\n"); assert.equal(at.get(PDF + name).content, "Text\n"); fs.rmSync(at.pdf(name)); }
  // The disk of a Mac reads the old long s as an s: the name on the disk is the one that counts.
  put(at.pdf("secrets/notes.md"), SECRET);
  if (fs.existsSync(at.pdf("\u017fecrets/notes.md"))) fails(() => at.get(PDF + "\u017fecrets/notes.md"), "agent_file_closed");
  link(at.pdf("server.pem"), at.pdf("plain.md"));
  fails(() => at.get(PDF + "plain.md"), "agent_file_closed");
  assert.deepEqual(at.get(PDF + "SKILL.md").files, ["SKILL.md", "references/style.md", "scripts/make.py"]);
  for (const file of ["~/.claude/settings.json", "~/.codex/config.toml"]) fails(() => at.get(file), "agent_file_not_found");
  // An instruction file or a command that is a link to something else than a Markdown text.
  fs.rmSync(at.claude("CLAUDE.md"));
  link(at.claude("settings.json"), at.claude("CLAUDE.md"));
  assert.throws(() => at.get("~/.claude/CLAUDE.md"), (error) => ["agent_file_closed", "agent_file_not_found"].includes(error.code) && !error.message.includes(SECRET));
  link(at.claude("settings.json"), at.claude("commands/keys.md"));
  assert.throws(() => at.get("~/.claude/commands/keys.md"), (error) => ["agent_file_closed", "agent_file_not_found"].includes(error.code));
});

test("a link that leaves its skill is refused; one that stays in it is followed and stays a link", () => {
  const at = place();
  put(path.join(at.home, "private/notes.md"), SECRET);
  link(path.join(at.home, "private/notes.md"), at.pdf("out.md"));
  link(path.join(at.home, "private"), at.pdf("folder"));
  link("references/style.md", at.pdf("in.md"));
  link("nowhere.md", at.pdf("broken.md"));
  for (const file of ["out.md", "folder/notes.md"]) {
    fails(() => at.get(PDF + file), "agent_file_outside");
    fails(() => at.save(PDF + file, "x", { hash: "0" }), "agent_file_outside");
  }
  fails(() => at.get(PDF + "broken.md"), "agent_file_not_found");
  assert.deepEqual(at.get(PDF + "SKILL.md").files, ["SKILL.md", "in.md", "references/style.md", "scripts/make.py"]);
  at.save(PDF + "in.md", "New style\n");
  assert.equal(fs.readlinkSync(at.pdf("in.md")), "references/style.md");
  assert.equal(read(at.pdf("references/style.md")), "New style\n");
  assert.equal(read(path.join(at.home, "private/notes.md")), SECRET);
});

test("a skill that is a link is read in its real folder; a link to the home folder opens nothing", () => {
  const at = place(), real = path.join(at.base, "repository/kite");
  put(path.join(real, "SKILL.md"), "---\nname: kite\ndescription: d\n---\n");
  put(path.join(real, "notes.md"), "Kite\n");
  put(path.join(at.base, "repository/README.md"), SECRET);
  link(real, at.claude("skills/kite"));
  assert.deepEqual(at.get("~/.claude/skills/kite/SKILL.md").files, ["SKILL.md", "notes.md"]);
  at.save("~/.claude/skills/kite/notes.md", "Kite 2\n");
  assert.equal(read(path.join(real, "notes.md")), "Kite 2\n");
  assert.equal(fs.lstatSync(at.claude("skills/kite")).isSymbolicLink(), true);
  put(path.join(at.home, "SKILL.md"), "---\nname: all\ndescription: d\n---\n");
  put(path.join(at.home, "private.md"), SECRET);
  link(at.home, at.claude("skills/all"));
  fails(() => at.get("~/.claude/skills/all/private.md"), "agent_file_closed");
});

test("a global CLAUDE.md that is a link to a Markdown file is written there, and stays a link", () => {
  const at = place(), real = path.join(at.home, "dotfiles/agents.md");
  put(real, "# Shared\n");
  fs.rmSync(at.claude("CLAUDE.md"));
  link(real, at.claude("CLAUDE.md"));
  // The inventory names this file by its real place.
  const shown = ["~/.claude/CLAUDE.md", "~/dotfiles/agents.md"].find((file) => { try { return at.get(file); } catch { return false; } });
  at.save(shown, "# Shared 2\n");
  assert.equal(read(real), "# Shared 2\n");
  assert.equal(fs.lstatSync(at.claude("CLAUDE.md")).isSymbolicLink(), true);
});

test("a plugin and what comes with an agent are read only, also through a link", () => {
  const at = place(), plugin = at.claude("plugins/cache/market/tool/1.0.0");
  put(path.join(plugin, "skills/helper/SKILL.md"), "---\nname: helper\ndescription: d\n---\n");
  const readers = { readProviderRuntime: () => ({}), listProviderInstructions: () => [], listProviderSkillFolders: (root, folder, agent) => agent !== "claude-code" ? [] : [
    { absolutePath: path.join(plugin, "skills"), skills: ["helper"], plugin: "tool", readOnly: true, scope: "device" }, { absolutePath: at.claude("skills"), skills: ["pdf", "alias"], readOnly: false, scope: "device" },
    { absolutePath: path.join(at.root, ".claude/skills"), skills: ["own"], readOnly: false, scope: "project" }] };
  link(path.join(plugin, "skills/helper"), at.claude("skills/alias"));
  for (const file of ["~/.claude/plugins/cache/market/tool/1.0.0/skills/helper/SKILL.md", "~/.claude/skills/alias/SKILL.md"]) {
    const own = readAgentFile(at.root, file, { readers, blocked: isBlockedPath });
    assert.equal(own.readOnly, true);
    fails(() => saveAgentFile(at.root, { path: file, content: "x", expectedContentHash: own.contentHash }, { readers, blocked: isBlockedPath, check() {}, backup() { assert.fail("no copy"); } }), "agent_file_read_only");
  }
  fails(() => readAgentFile(at.root, at.root + "/.claude/skills/own/SKILL.md", { readers, blocked: isBlockedPath }), "agent_file_not_found");
  const builtin = "~/.codex/skills/.system/builtin/SKILL.md";
  assert.equal(at.get(builtin).readOnly, true);
  fails(() => at.save(builtin, "x"), "agent_file_read_only");
});

test("a skill that leads to a plugin nobody turned on is read only too", () => {
  const at = place(), plugin = at.claude("plugins/cache/market/off/1.0.0/skills/quiet");
  put(path.join(plugin, "SKILL.md"), "---\nname: quiet\ndescription: d\n---\n");
  link(plugin, at.claude("skills/quiet"));
  assert.equal(at.get("~/.claude/skills/quiet/SKILL.md").readOnly, true);
  fails(() => at.save("~/.claude/skills/quiet/SKILL.md", "x"), "agent_file_read_only");
  assert.equal(at.get(PDF + "SKILL.md").readOnly, false);
});

test("a save keeps the extended attributes and the access list", { skip: process.platform !== "darwin" }, () => {
  const at = place(), file = at.pdf("SKILL.md"), run = (...parts) => execFileSync(parts[0], parts.slice(1), { encoding: "utf8" });
  run("xattr", "-w", "com.example.tag", "blue", file);
  run("chmod", "+a", "everyone allow read", file);
  at.save(PDF + "SKILL.md", "short");
  assert.equal(read(file), "short");
  assert.equal(run("xattr", "-p", "com.example.tag", file).trim(), "blue");
  assert.match(run("ls", "-le", file), /everyone allow read/);
});

test("too large, not a text, or a second name of another file: not opened, not written", () => {
  const at = place();
  put(at.pdf("big.md"), "x".repeat(750_001));
  fails(() => at.get(PDF + "big.md"), "agent_file_unreadable");
  put(at.pdf("cover.png"), Buffer.from([0x89, 0x50, 0, 0xff]));
  put(at.pdf("zero.md"), "a\0b");
  put(path.join(at.home, "elsewhere.md"), SECRET);
  fs.linkSync(path.join(at.home, "elsewhere.md"), at.pdf("twin.md"));
  fs.mkdirSync(at.pdf("folder.md"));
  for (const name of ["cover.png", "zero.md", "twin.md", "folder.md"]) fails(() => at.get(PDF + name), "agent_file_unreadable");
  fails(() => at.save(PDF + "SKILL.md", "é".repeat(400_000)), "agent_file_too_large");
  fails(() => at.save(PDF + "SKILL.md", "a\0b"), "agent_file_invalid");
  fails(() => at.save(PDF + "SKILL.md", "a\ud800b"), "agent_file_invalid");
  assert.match(read(at.pdf("SKILL.md")), /name: pdf/);
  assert.deepEqual(at.kept, []);
});

test("a save keeps the rights, makes one copy of the original, and leaves nothing beside it", () => {
  const at = place(), file = at.pdf("scripts/make.py");
  fs.chmodSync(file, 0o750);
  const first = at.save(PDF + "scripts/make.py", "print(2)\n");
  assert.equal(first.contentHash, at.get(PDF + "scripts/make.py").contentHash);
  at.save(PDF + "scripts/make.py", "print(3)\n", { hash: first.contentHash });
  assert.equal(read(file), "print(3)\n");
  assert.equal(fs.statSync(file).mode & 0o777, 0o750);
  assert.deepEqual(at.kept, [[PDF + "scripts/make.py", "print(1)\n"]]);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ["make.py"]);
  // The same text again: the file is not touched.
  const before = fs.statSync(file).ino;
  at.save(PDF + "scripts/make.py", "print(3)\n");
  assert.equal(fs.statSync(file).ino, before);
  // Somebody else wrote since: what they wrote is copied too.
  put(file, "print(4)\n");
  at.save(PDF + "scripts/make.py", "print(5)\n");
  assert.equal(at.kept.length, 2);
});

test("a file that changed meanwhile is not replaced", () => {
  const at = place(), file = at.claude("CLAUDE.md"), hash = at.get("~/.claude/CLAUDE.md").contentHash;
  put(file, "# An agent wrote " + SECRET + "\n");
  fails(() => at.save("~/.claude/CLAUDE.md", "# Me\n", { hash }), "file_revision_conflict");
  // The change comes after the check, while the copy is made.
  fails(() => at.save("~/.claude/CLAUDE.md", "# Me\n", { options: { backup: () => put(file, "# Later\n") } }), "file_revision_conflict");
  assert.equal(read(file), "# Later\n");
  for (const body of [null, {}, { path: "~/.claude/CLAUDE.md", content: "x" }, { path: "~/.claude/CLAUDE.md", content: "x", expectedContentHash: "" }, { path: "~/.claude/CLAUDE.md", content: 3, expectedContentHash: "x" }]) fails(() => saveAgentFile(at.root, body, { blocked: isBlockedPath }), "agent_file_invalid");
  assert.equal(read(file), "# Later\n");
});

test("no copy, a refused text or a failed write: the file stays as it was, and the reason has no text of it", () => {
  const at = place(), file = at.claude("CLAUDE.md"), text = "# Mine " + SECRET + "\n";
  put(file, text);
  const save = (options) => at.save("~/.claude/CLAUDE.md", "# Me\n", { options });
  fails(() => save({ backup() { throw new Error("no room for " + SECRET); } }), "agent_file_not_written");
  fails(() => save({ rename() { throw Object.assign(new Error(SECRET), { code: "ENOSPC" }); } }), "agent_file_not_written");
  fails(() => save({ check() { throw new Error("Invalid: " + SECRET); } }), "agent_file_invalid");
  fs.chmodSync(file, 0o400);
  assert.throws(() => save({}), (error) => error.code === "agent_file_not_written" && /read only/.test(error.message));
  assert.equal(read(file), text);
  assert.deepEqual(fs.readdirSync(at.claude()).filter((name) => name.endsWith(".tmp")), []);
});
