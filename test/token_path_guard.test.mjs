import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { initializeContextRoomProject, isAllowedMemoryPath, isBlockedPath, readMemoryFile } from "../src/context_room.mjs";

// Lot C1-L6: the anti-secret guard refused every path with "token", so the
// design tokens of an HTML page (tokens.css) answered 403. A style or font file
// whose own name says "token" is served; every other "token" path stays refused.
test("tokens.css of an HTML page is served while token secrets stay refused", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-token-guard-")), root = path.join(temp, "project"), old = {};
  for (const name of ["CONTEXT_ROOM_HUB_HOME", "CONTEXT_ROOM_SHARED_HOME", "CONTEXT_ROOM_REVIEW_AUTHORITY_HOME"]) { old[name] = process.env[name]; process.env[name] = path.join(temp, name); }
  t.after(() => { for (const [name, value] of Object.entries(old)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } fs.rmSync(temp, { recursive: true, force: true }); });
  fs.mkdirSync(path.join(root, "docs", "design", "tokens"), { recursive: true });
  const files = { "docs/design/tokens.css": ":root { --ink: #222; }\n", "docs/design/token.json": "{}\n", "docs/design/api-token.txt": "abc\n",
    "docs/design/.env": "KEY=1\n", "docs/design/tokens/theme.css": "body {}\n", "docs/design/secret-tokens.css": "body {}\n" };
  for (const [rel, content] of Object.entries(files)) fs.writeFileSync(path.join(root, rel), content);
  initializeContextRoomProject(root, { allowedPaths: ["docs/"], watchAllow: ["docs/"] });

  assert.equal(readMemoryFile(root, "docs/design/tokens.css", { readOnly: true }).content, files["docs/design/tokens.css"]);
  const settings = { allowedPaths: ["docs/"] };
  for (const rel of ["docs/design/tokens.css", "docs/design/Design-Tokens.CSS", "docs/fonts/tokens.woff2", "docs/fonts/token-sans.woff", "docs/fonts/tokens.ttf", "docs/fonts/tokens.otf"]) {
    assert.equal(isBlockedPath(rel), false, rel);
  }
  for (const rel of ["docs/design/token.json", "docs/design/api-token.txt", "docs/design/.env", "docs/design/tokens/theme.css", "docs/design/secret-tokens.css", "docs/token.css.md", "docs/tokens.css.txt", "docs/token.woff2.json", "docs/github-token"]) {
    assert.equal(isBlockedPath(rel), true, rel);
    assert.equal(isAllowedMemoryPath(rel, settings), false, rel);
    if (!rel.endsWith(".env")) assert.throws(() => readMemoryFile(root, rel, { readOnly: true }), (error) => error.statusCode === 403 || /not allowed/.test(error.message), rel);
  }
});
