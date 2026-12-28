import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { registerContextHubProject } from "../src/context_hub.mjs";
import { buildProjectDocsList, createMemoryServer, initializeContextRoomProject, writeGlobalContextRoomPreferences } from "../src/context_room.mjs";

// A list that stops at a limit says so, with the number of the rest when it is known.
function room(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "context-room-cuts-")));
  const before = process.env.CONTEXT_ROOM_HUB_HOME;
  process.env.CONTEXT_ROOM_HUB_HOME = path.join(base, "hub");
  t.after(() => {
    if (before === undefined) delete process.env.CONTEXT_ROOM_HUB_HOME; else process.env.CONTEXT_ROOM_HUB_HOME = before;
    fs.rmSync(base, { recursive: true, force: true });
  });
  return base;
}
function fill(root, dir, count, text = "# Page\n") {
  for (let i = 0; i < count; i += 1) {
    const folder = path.join(root, dir, String(Math.floor(i / 500)));
    if (i % 500 === 0) fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, `page-${i}.md`), text);
  }
}
async function serve(t, root, options = {}) {
  const { server, waitForShutdown } = createMemoryServer({ root, ...options });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { await new Promise((resolve) => server.close(resolve)); await waitForShutdown(); });
  return `http://127.0.0.1:${server.address().port}`;
}

test("the documents of a project: past 2,000 that are not watched, the list gives the number of the others", async (t) => {
  const root = path.join(room(t), "large");
  fill(root, "notes", 2005);
  fs.mkdirSync(path.join(root, "docs"));
  fs.writeFileSync(path.join(root, "docs", "guide.md"), "# Guide\n");
  initializeContextRoomProject(root, { allowedPaths: ["docs/"], watchAllow: ["docs/"] });
  const { files, more } = await buildProjectDocsList({ root });
  assert.equal(files.filter((file) => file.path.startsWith("notes/")).length, 2000);
  assert.deepEqual(more, { count: 5 });
  const project = registerContextHubProject(root), origin = await serve(t, root);
  const read = async () => (await fetch(`${origin}/api/context-hub/project-docs?projectId=${encodeURIComponent(project.id)}`)).json();
  assert.deepEqual((await read()).more, { count: 5 });
  for (let i = 0; i < 5; i += 1) fs.rmSync(path.join(root, "notes", "0", `page-${i}.md`));
  assert.equal((await buildProjectDocsList({ root })).more, null);
});

test("a new project: past 5,000 documents of a folder with other files, the answer says that the others are left out", async (t) => {
  const base = room(t), mixed = path.join(base, "mixed"), pure = path.join(base, "pure"), host = path.join(base, "host");
  // A folder that also holds code is watched file by file; a folder of documents alone is watched as a whole.
  fill(mixed, "docs", 5001);
  for (let i = 0; i <= 10; i += 1) fs.writeFileSync(path.join(mixed, "docs", String(i), "tool.js"), "export {};\n");
  fs.writeFileSync(path.join(mixed, "docs", "tool.js"), "export {};\n");
  fill(pure, "docs", 5001);
  fs.mkdirSync(path.join(host, "docs"), { recursive: true });
  initializeContextRoomProject(host, { allowedPaths: ["docs/"], watchAllow: ["docs/"] });
  const { id } = registerContextHubProject(host);
  const globalPreferencesPath = path.join(base, "preferences.json");
  writeGlobalContextRoomPreferences({ explorer: { computerRoot: base } }, globalPreferencesPath);
  const origin = await serve(t, host, { globalPreferencesPath });
  const add = async (root) => {
    const answer = await fetch(`${origin}/api/context-hub/projects`, { method: "POST", headers: { "Content-Type": "application/json", Origin: origin, "X-Context-Room-Project": id }, body: JSON.stringify({ existing: true, path: root, title: path.basename(root) }) });
    assert.equal(answer.status, 201, await answer.clone().text());
    return answer.json();
  };
  assert.equal((await add(mixed)).documentationLimit, 5000);
  const config = JSON.parse(fs.readFileSync(path.join(mixed, ".context-room", "config.json"), "utf8"));
  assert.equal(config.allowedPaths.filter((entry) => entry.startsWith("docs/")).length, 5000);
  assert.equal("documentationLimit" in await add(pure), false);
});

test("the files of a project: past 20,000 the list says that it is cut", async (t) => {
  const root = path.join(room(t), "huge");
  fill(root, "notes", 20_001, "x\n");
  fs.mkdirSync(path.join(root, "docs"));
  initializeContextRoomProject(root, { allowedPaths: ["docs/"], watchAllow: ["docs/"] });
  registerContextHubProject(root);
  const origin = await serve(t, root), read = async (query) => (await fetch(`${origin}/api/files${query}`)).json();
  assert.equal((await read("")).truncated, true);
  assert.equal((await read("?paginate=1&search=page-1")).truncated, true);
  for (let i = 0; i < 100; i += 1) fs.rmSync(path.join(root, "notes", "0", `page-${i}.md`));
  assert.equal("truncated" in await read(""), false);
});
