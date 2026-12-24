import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createMemoryServer, initializeContextRoomProject } from "../src/context_room.mjs";
import { startPage } from "../src/ui/juice/page.mjs";

const page = (query, options) => startPage(new URLSearchParams(query), options);

test("the plain address of the Hub is the new page; the classic page is asked for, or shows what the new one does not draw", () => {
  for (const query of ["hub=1", "hub=1&view=hub&project=p", "hub=1&view=file&file=a.md", "hub=1&view=proposal&proposal=x", "hub=1&view=settings&settings=preferences", "hub=1&view=unknown", "ui=juice", "ui=juice&hub=1&view=graph"]) assert.equal(page(query), "new", query);
  for (const query of ["", "view=file&file=a.md", "hub=0", "ui=classic", "ui=classic&hub=1&view=graph"]) assert.equal(page(query), "classic", query);
  for (const query of ["hub=1&view=graph&project=p", "hub=1&view=codex-prompts", "hub=1&view=settings&settings=codex-prompts", "hub=1&view=settings&settings=advanced-extensions", "ui=visit&hub=1&view=file&file=a.md"]) assert.equal(page(query), "guest", query);
  // The specs of the classic page.
  assert.equal(page("hub=1", { classicPage: true }), "classic");
  assert.equal(page("ui=juice&hub=1", { classicPage: true }), "new");
});

test("the server answers with the page the address asks for", async (t) => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "start-page-")));
  const before = process.env.CONTEXT_ROOM_HUB_HOME;
  process.env.CONTEXT_ROOM_HUB_HOME = path.join(base, "hub");
  const root = path.join(base, "project");
  fs.mkdirSync(root);
  initializeContextRoomProject(root, { title: "Project", allowedPaths: ["docs"], watchAllow: ["docs"] });
  const room = createMemoryServer({ root, registerInHub: false, classicPage: false });
  await new Promise((resolve) => room.server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise((resolve) => { room.server.close(resolve); room.server.closeAllConnections(); });
    await room.waitForShutdown();
    if (before === undefined) delete process.env.CONTEXT_ROOM_HUB_HOME; else process.env.CONTEXT_ROOM_HUB_HOME = before;
    fs.rmSync(base, { recursive: true, force: true });
  });
  const html = async (query) => (await fetch("http://127.0.0.1:" + room.server.address().port + "/?" + query)).text();
  assert.match(await html("hub=1"), /<div id="screen">/);
  assert.match(await html(""), /<html lang="en" data-file-theme=/);
  assert.match(await html("ui=classic&hub=1"), /<html lang="en" data-file-theme=/);
  assert.match(await html("hub=1&view=graph"), /<html data-guest lang="en" data-file-theme=/);
});
