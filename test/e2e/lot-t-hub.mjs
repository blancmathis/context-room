import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createMemoryServer, initializeContextRoomProject, writeGlobalContextRoomPreferences } from "../../src/context_room.mjs";
import { contextHubHostRoot, registerContextHubProject } from "../../src/context_hub.mjs";

// A temporary Hub with two projects for the project page tests (lot T). The real ~/.context-room and the Hub on
// 4319 are never read. « Field Notes » has Markdown docs and one HTML page, and no accepted version yet.
export async function lotHub() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cr-lot-t-")));
  const previous = {};
  for (const key of ["HOME", "CONTEXT_ROOM_HUB_HOME", "CONTEXT_ROOM_SHARED_HOME", "CONTEXT_ROOM_REVIEW_AUTHORITY_HOME", "GIT_CONFIG_GLOBAL"]) {
    previous[key] = process.env[key];
    process.env[key] = key === "GIT_CONFIG_GLOBAL" ? "/dev/null" : path.join(base, key);
  }
  fs.mkdirSync(process.env.HOME, { recursive: true });
  const project = (title, files) => {
    const folder = path.join(process.env.HOME, "work", title);
    for (const [file, content] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
      fs.writeFileSync(path.join(folder, file), content);
    }
    initializeContextRoomProject(folder, { title, allowedPaths: ["docs/"], watchAllow: ["docs/"] });
    return { folder, id: registerContextHubProject(folder, { title }).id };
  };
  const hostRoot = contextHubHostRoot();
  fs.mkdirSync(hostRoot, { recursive: true });
  initializeContextRoomProject(hostRoot, { title: "Context Room Hub", allowedPaths: [], watchAllow: [] });
  const notes = project("Field Notes", {
    "docs/guide.md": "# Field guide\n\nHow the team works.\n",
    "docs/plan.md": "# Plan for the spring\n",
    "docs/notes/monday.md": "# Monday\n",
    "docs/site/index.html": "<!doctype html>\n<html><head><meta charset=\"utf-8\"><title>Launch page</title></head><body><h1>Launch</h1></body></html>\n",
  });
  const trial = project("Old Trial", { "docs/readme.md": "# Old trial\n" });
  const globalPreferencesPath = path.join(base, "preferences.json");
  writeGlobalContextRoomPreferences({ explorer: { computerRoot: process.env.HOME } }, globalPreferencesPath);
  const runtime = createMemoryServer({ root: hostRoot, registerInHub: false, globalPreferencesPath });
  await new Promise((resolve) => runtime.server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${runtime.server.address().port}`;
  return {
    origin,
    notes,
    trial,
    page: (id) => `${origin}/?hub=1&project=${encodeURIComponent(id)}&view=hub&explorer=expanded`,
    async close() {
      await new Promise((resolve) => { runtime.server.close(resolve); runtime.server.closeAllConnections?.(); });
      await runtime.waitForShutdown?.();
      for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
      fs.rmSync(base, { recursive: true, force: true });
    },
  };
}
