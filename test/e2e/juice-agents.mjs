import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// The agent files of the design's demo (Global, Atlas), written in the temporary HOME of juice-hub.mjs. Never in a real one.
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
export const HOSTILE_SKILL = "<img src=x onerror=window.hacked=1><script>window.hacked=1</script>";
export const SECRET = "sk-demo-never-on-screen";
const CLAUDE = `# CLAUDE.md

## Language
- Write in plain, direct English.
- Keep explanations short unless asked for detail.
- Match the naming already used in the repository.

## Before you write code
- Read the surrounding files first.
- Ask before you delete a file or rename a public symbol.
- Keep each change focused on one task.

## Tests
- Run the tests before you say it is done.
- Add a test when you fix a bug.

## Git
- Never force push or rewrite shared history.
`;
const GLOBAL = [
  ["pdf-report", "Turns notes into a clean PDF report", "## Steps\n- Read the notes and keep their order.\n- Apply the rules in [page-layout.md](references/page-layout.md).\n- Run [make_pdf.py](scripts/make_pdf.py)."],
  ["release-notes", "Writes release notes from the last commits", "## Steps\n- Inspect git log since the previous tag."],
  ["code-review", "Reviews a change before it is merged", "## Focus\n- Check for regressions, missing edge cases, and unclear names."],
  ["diagram", "Draws a simple diagram for a document", "## Rules\n- Keep diagrams under 6 boxes."],
  ["meeting-notes", "Summarises raw notes into decisions and next steps", "## Output\n- List decisions first."],
  ["sql-helper", "Checks queries and explains slow plans", "## Rules\n- Never run write queries without explicit confirmation."],
  ["translate", "Translates documentation while keeping code blocks intact", "## Rules\n- Keep technical terms and file paths untouched."],
  ["changelog", "Updates CHANGELOG.md in Keep a Changelog format", "## Rules\n- Append under Unreleased."],
  ["test-writer", "Adds unit tests for changed functions", "## Rules\n- Mirror the existing test runner."],
  ["image-resize", "Resizes screenshots for documentation pages", "## Rules\n- Export at 2x width."],
];
const ATLAS = [
  ["atlas-release", "Prepares and checks a release of Atlas", "## Checklist\n- Verify offline sync tests pass on desktop and phone."],
  ["sync-test", "Tests offline sync on two devices", "## Steps\n- Simulate offline edits on device A and device B.\n\n" + HOSTILE_SKILL],
  ["docs-style", "Applies the writing style of the Atlas docs", "## Voice\n- Use short sentences."],
  ["release-notes", "Formats Atlas release notes for the changelog", "## Steps\n- Group changes by Sync, Reading, and Mobile."],
];
const skillText = (name, description, body) => "---\nname: " + name + "\ndescription: " + description + "\n---\n\n# " + name + "\n\n" + body + "\n";
const put = (file, content) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); };
const putSkills = (folder, list) => { for (const [name, ...rest] of list) put(path.join(folder, name, "SKILL.md"), skillText(name, ...rest)); };

/** Global files of the three agents. Two more Claude Code folders share the skills through a link; a third one has its own. */
export function globalAgents(home) {
  const claude = path.join(home, ".claude"), codex = path.join(home, ".codex"), open = path.join(home, ".config/opencode");
  put(path.join(claude, "CLAUDE.md"), CLAUDE);
  putSkills(path.join(claude, "skills"), GLOBAL);
  const pdf = path.join(claude, "skills/pdf-report");
  put(path.join(pdf, "references/page-layout.md"), "## Page\n- Use A4, with a margin of 20 mm.\n\n## Titles\n- Start each main part on a new page.\n");
  put(path.join(pdf, "references/writing-style.md"), "## Voice\n- Write short sentences.\n");
  put(path.join(pdf, "scripts/make_pdf.py"), '"""Build a PDF from an HTML report."""\nimport argparse\n\n\ndef build(source, target):\n    return source, target\n');
  put(path.join(pdf, "scripts/check_breaks.py"), "import sys\n");
  put(path.join(pdf, "templates/letter/letter.html"), "<!doctype html>\n<title>{{ title }}</title>\n<script>window.hacked = 1</script>\n");
  put(path.join(pdf, "assets/cover.png"), Buffer.from(PNG, "base64"));
  put(path.join(claude, "settings.json"), JSON.stringify({ model: "opus", skillOverrides: { "sql-helper": "off" }, hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "node guard.mjs --key " + SECRET }] }] } }, null, 2) + "\n");
  put(path.join(home, ".claude.json"), JSON.stringify({ mcpServers: { github: { command: "npx", args: ["server-github"], env: { TOKEN: SECRET } }, calendar: { type: "http", url: "https://example.invalid/" + SECRET } } }));
  for (const name of [".claude-team2", ".claude-team3"]) { fs.mkdirSync(path.join(home, name)); fs.symlinkSync(path.join(claude, "skills"), path.join(home, name, "skills")); put(path.join(home, name, "settings.json"), JSON.stringify({ skillOverrides: { "sql-helper": "off" } }, null, 2) + "\n"); }
  putSkills(path.join(home, ".claude-other/skills"), GLOBAL.slice(0, 1));
  put(path.join(home, ".claude-other/settings.json"), "{}\n");
  put(path.join(codex, "AGENTS.md"), "# AGENTS.md\n\n- Write in plain, direct English.\n");
  putSkills(path.join(codex, "skills"), GLOBAL.slice(0, 3));
  putSkills(path.join(codex, "skills/.system"), [["skill-creator", "Creates a skill", "## Steps\n- Ask first."]]);
  put(path.join(codex, "config.toml"), '# My own notes stay here\nmodel = "gpt-5" # keep\n\n[mcp_servers.github]\ncommand = "npx"\nargs = ["' + SECRET + '"]\n');
  put(path.join(open, "AGENTS.md"), "# AGENTS.md\n\n- Use small steps.\n");
  putSkills(path.join(open, "skills"), GLOBAL.slice(3, 5));
  put(path.join(open, "opencode.json"), JSON.stringify({ mcp: { github: { type: "local", command: ["npx", SECRET], enabled: true } } }));
  return { claude, codex, open };
}
/** Atlas: its own files, over the global ones. */
export function atlasAgents(folder) {
  put(path.join(folder, "CLAUDE.md"), "# Atlas\n\nRead docs/ first.\n");
  put(path.join(folder, "AGENTS.md"), "# Atlas\n\nRead docs/ first.\n");
  putSkills(path.join(folder, ".claude/skills"), ATLAS);
  putSkills(path.join(folder, ".agents/skills"), ATLAS.slice(0, 2));
  put(path.join(folder, ".claude/skills/atlas-release/references/steps.md"), "## Order\n- Run the sync tests on two devices.\n");
  put(path.join(folder, ".claude/skills/atlas-release/scripts/release.sh"), "#!/bin/sh\nset -eu\nnpm test\n");
  put(path.join(folder, ".claude/skills/docs-style/assets/cover.png"), Buffer.from(PNG, "base64"));
  put(path.join(folder, ".claude/skills/docs-style/templates/page.html"), "<!doctype html>\n<title>Page</title>\n<script>window.hacked = 1</script>\n");
  put(path.join(folder, "apps/web/CLAUDE.md"), "# Web app\n\nUse the shared components.\n");
  put(path.join(folder, ".mcp.json"), JSON.stringify({ mcpServers: { "atlas-db": { command: "atlas-db", env: { KEY: SECRET } } } }));
  const git = (...args) => execFileSync("git", ["-C", folder, "-c", "user.name=Demo", "-c", "user.email=demo@example.invalid", "-c", "commit.gpgsign=false", ...args]);
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "--no-verify", "-m", "Start");
}
