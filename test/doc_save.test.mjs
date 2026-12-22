import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { renderAppHtml } from "../src/context_room.mjs";
import * as save from "../src/ui/doc-save.mjs";

test("the classic page and the new page use the same save rules", () => {
  const shared = fs.readFileSync(new URL("../src/ui/doc-save.mjs", import.meta.url), "utf8").split(/\n\/\/ #(?:end)?region.*\n/)[1];
  const page = renderAppHtml();
  assert.ok(shared.length > 3_000 && page.includes(shared), "the page carries the text of src/ui/doc-save.mjs");
  for (const name of Object.keys(save)) assert.equal(page.split("function " + name + "(").length, 2, name + " is defined once");
});

test("a save always carries the version the text was made from", () => {
  const request = (startup, hash = "h1") => { const { route, body } = save.fileSaveRequest(startup, "docs/a.md", "text", hash); return [route, JSON.parse(body)]; };
  assert.deepEqual(request(null), ["/api/file/save-reviewed", { path: "docs/a.md", content: "text", expectedContentHash: "h1" }]);
  assert.deepEqual(request({ type: "startup-context", order: 2 }), ["/api/startup-context/file", { order: 2, content: "text", expectedContentHash: "h1" }]);
  assert.deepEqual(request({ type: "startup-skill", folder: "f", skill: "s" }), ["/api/startup-skills/file", { folder: "f", skill: "s", content: "text", expectedContentHash: "h1" }]);
  assert.deepEqual(request({ type: "startup-hook", order: 3 }), ["/api/startup-hooks/file", { order: 3, content: "text", expectedContentHash: "h1" }]);
  for (const hash of ["", null, undefined]) assert.throws(() => save.fileSaveRequest(null, "docs/a.md", "text", hash), /Refresh this file before saving it/);
});

test("only the text of this page, or one it sent, counts as its own on disk", () => {
  let sent = [];
  for (const text of ["1", "2", "3", "2", "4"]) sent = save.rememberSentText(sent, text);
  assert.deepEqual(sent, ["4", "2", "3"]);
  const disk = (content, more = {}) => ({ exists: true, contentHash: "h", content, ...more });
  assert.equal(save.isOwnDiskText(disk("0"), "0", sent), true);
  assert.equal(save.isOwnDiskText(disk("3"), "0", sent), true);
  assert.equal(save.isOwnDiskText(disk("other"), "0", sent), false);
  assert.equal(save.isOwnDiskText(disk("0", { exists: false }), "0", sent), false);
  assert.equal(save.isOwnDiskText(disk("0", { contentHash: null }), "0", sent), false);
  assert.equal(save.isOwnDiskText(null, "0", sent), false);
  assert.equal(save.isDiskConflict({ code: "file_revision_conflict" }) && save.isDiskConflict({ code: "review_revision_conflict" }), true);
  assert.equal(save.isDiskConflict({ code: "review_index_mismatch", status: 409 }), false);
  assert.equal(save.fitsKeepalive("a".repeat(59_000)), true);
  assert.equal(save.fitsKeepalive("é".repeat(31_000)), false);
});

test("two changes in different places are combined; in the same place both stay, with markers", () => {
  const base = "a\nb\nc\nd\n";
  assert.equal(save.buildDefaultMergeText(base, "A\nb\nc\nd\n", "a\nb\nc\nD\n"), "A\nb\nc\nD\n");
  assert.equal(save.buildDefaultMergeText(base, base, "x\n"), "x\n");
  assert.equal(save.buildDefaultMergeText(base, "x\n", base), "x\n");
  const both = save.buildDefaultMergeText(base, "a\nmine\nc\nd\n", "a\ntheirs\nc\nd\n");
  assert.equal(both, "a\n<<<<<<< your unsaved editor\nmine\n=======\ntheirs\n>>>>>>> current disk version\nc\nd\n");
  assert.equal(save.hasConflictMarkers(both), true);
  assert.equal(save.hasConflictMarkers("a\nb"), false);
});
