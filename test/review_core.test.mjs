import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { renderAppHtml } from "../src/context_room.mjs";
import * as core from "../src/ui/review-core.mjs";

const { buildExternalReviewBlocks, computeExternalReviewContent } = core;
const changes = (before, after, decisions = {}) => buildExternalReviewBlocks(before, after, decisions).filter((block) => block.kind === "change");
const made = (before, after, choices) => {
  const decisions = {};
  changes(before, after).forEach((block, index) => { if (choices[index]) decisions[block.id] = choices[index]; });
  return computeExternalReviewContent(buildExternalReviewBlocks(before, after, decisions), before, after);
};

test("the classic page and the new page use the same review rules", () => {
  const shared = fs.readFileSync(new URL("../src/ui/review-core.mjs", import.meta.url), "utf8").split(/\n\/\/ #(?:end)?region.*\n/)[1];
  const page = renderAppHtml();
  assert.ok(shared.length > 20_000 && page.includes(shared), "the page carries the text of src/ui/review-core.mjs");
  for (const name of Object.keys(core)) assert.equal(page.split("function " + name + "(").length, 2, name + " is defined once");
});

test("a decided file has the exact text of its decisions", () => {
  const before = "# A\n\none\n\ntwo\n\nthree\n";
  const after = "# A\n\nONE\n\ntwo\n\nTHREE\nfour\n";
  assert.equal(changes(before, after).length, 2);
  assert.equal(made(before, after, ["accept", "accept"]), after);
  assert.equal(made(before, after, ["reject", "reject"]), before);
  assert.equal(made(before, after, ["accept", "reject"]), "# A\n\nONE\n\ntwo\n\nthree\n");
  assert.equal(made(before, after, ["reject", "accept"]), "# A\n\none\n\ntwo\n\nTHREE\nfour\n");
  assert.equal(made("a\r\nb\r\n", "A\r\nb\r\n", ["accept"]), "A\r\nb\r\n");
  assert.equal(made("a", "A\n", ["accept"]), "A\n");
  assert.equal(made("a", "A\n", ["reject"]), "a");
});

test("a change is always shown: list numbers, and any text after last_verified", () => {
  const list = "# P\n\n1. first\n2. second\n\nend\n", tens = list.replace("1. first", "10. first");
  assert.equal(changes(list, tens).length, 1);
  assert.equal(made(list, tens, ["reject"]), list);
  assert.equal(made(list, tens, ["accept"]), tens);
  // A line put first in a list renumbers the others: each number is in the change, and both choices are exact.
  const longer = "# P\n\n1. new\n2. first\n3. second\n\nend\n";
  assert.equal(made(list, longer, changes(list, longer).map(() => "reject")), list);
  assert.equal(made(list, longer, changes(list, longer).map(() => "accept")), longer);
  const head = (value, pad = "  ") => "---\ncontext_room:\n" + pad + "last_verified: " + value + "\n---\n\n# P\n";
  assert.equal(changes(head("2026-01-01"), head("2026-02-02")).length, 0);
  assert.equal(changes(head("2026-01-01"), head('"2026-02-02T10:00:00Z"')).length, 0);
  assert.equal(changes(head("2026-01-01"), head("never, run the script")).length, 1);
  assert.equal(changes("last_verified: 2026-01-01\n", "last_verified: 2026-02-02\n").length, 1);
});

test("a long text keeps its changes apart, and each decision gives the exact text", () => {
  // Blank lines and "- done" come many times: only the lines that are alone hold the two sides together.
  const lines = Array.from({ length: 6000 }, (_, i) => i % 5 === 1 ? "" : i % 5 === 3 ? "- done" : "Line " + i + " says one thing.");
  const next = lines.flatMap((line, i) => i % 50 !== 10 ? [line] : i % 100 === 10 ? [line + " And more."] : i % 150 ? [] : [line, "New after " + i + "."]);
  const before = lines.join("\n") + "\n", after = next.join("\n") + "\n", from = Date.now(), found = changes(before, after);
  assert.equal(found.length, 120);
  assert.ok(Date.now() - from < 3000, "6 000 lines take " + (Date.now() - from) + " ms");
  assert.ok(found.every((block) => block.rows.length <= 2));
  assert.equal(made(before, after, found.map(() => "reject")), before);
  assert.equal(made(before, after, found.map(() => "accept")), after);
  const one = made(before, after, found.map((_, i) => i === 60 ? "accept" : "reject"));
  assert.equal(changes(before, one).length, 1);
  assert.equal(changes(one, after).length, 119);
  // Two long texts with nothing in common stay one change.
  assert.equal(changes(lines.map((line, i) => "a" + i).join("\n"), lines.map((line, i) => "b" + i).join("\n")).length, 1);
});

test("the last line break comes from the text that keeps the last line", () => {
  const before = "# A\n\none\n\ntwo\n", after = "# A\n\nONE\n\nTWO";
  assert.equal(made(before, after, ["accept", "reject"]), "# A\n\nONE\n\ntwo\n");
  assert.equal(made(before, after, ["reject", "accept"]), "# A\n\none\n\nTWO");
  assert.equal(made(after, before, ["accept", "reject"]), "# A\n\none\n\nTWO");
  assert.equal(made(before, after, ["reject", "reject"]), before);
});

test("accepting what is left keeps the disk; a rejected passage does not", () => {
  const before = "a\nb\nc\n", after = "A\nb\nC\n";
  const [first] = changes(before, after);
  assert.equal(core.acceptKeepsDisk(before, after, {}), true);
  assert.equal(core.acceptKeepsDisk(before, after, { [first.id]: "accept" }), true);
  assert.equal(core.acceptKeepsDisk(before, after, { [first.id]: "reject" }), false);
});

test("a decision carries the version that was read, or there is none", () => {
  const input = { itemId: "i", projectId: "p", path: "a.md", status: "verified", flowStartedAt: "s", baseline: true, review: { resourceState: "present", resourceVersion: "v", dependencyVersions: { b: "1" } } };
  assert.throws(() => core.reviewDecision(input), /Refresh this review before deciding it/);
  const decision = core.reviewDecision({ ...input, expectedContentHash: "h" });
  const { baseline, review } = core.reviewFlowDecisionRequests(decision);
  assert.equal(baseline[0], "/api/docqa/review-baseline");
  assert.equal(JSON.parse(baseline[1].body).expectedContentHash, "h");
  assert.equal(review[0], "/api/docqa/review");
  const body = JSON.parse(review[1].body);
  assert.deepEqual([body.expectedContentHash, body.expectedResourceVersion, body.expectedDependencyVersions, review[1].targetProjectId, review[1].keepalive], ["h", "v", { b: "1" }, "p", true]);
  assert.ok(body.requestId);
});

test("the queue sends one decision at a time, base first, and keeps what got no answer", async (t) => {
  const store = () => { const map = new Map(); return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, value), removeItem: (key) => map.delete(key) }; };
  const window = globalThis.window = { localStorage: store(), sessionStorage: store(), setTimeout: (work) => timers.push(work), clearTimeout() {} };
  t.after(() => { delete globalThis.window; });
  const calls = [], settled = [], lost = [], timers = [];
  // The pauses between two reads pass at once.
  const reconcile = async () => { let over = false; timers.length = 0; const work = saves.reconcile().finally(() => { over = true; }); while (!over) { for (const next of timers.splice(0)) next(); await new Promise(setImmediate); } return work; };
  let answer = async () => ({});
  const flow = { startedAt: "s", items: [{ id: "a", path: "a.md", projectId: "p" }, { id: "b", path: "b.md", projectId: "p" }], results: { a: "saving", b: "saving" }, failures: [] };
  const saves = core.createReviewSaves({
    api: (route, options) => { calls.push(route + (options?.body ? " " + JSON.parse(options.body).path : "")); return answer(route, options); },
    currentFlow: () => flow, idle() {}, lost: (message) => lost.push(message),
    settle: (record, failure) => { settled.push([record.path, failure]); return core.settleReviewFlow(flow, record, failure); },
  });
  const decide = (id) => core.reviewDecision({ itemId: id, projectId: "p", path: id + ".md", status: "verified", flowStartedAt: "s", baseline: true, expectedContentHash: "h", review: null });
  const outbox = () => JSON.parse(window.localStorage.getItem("context-room:review-flow-outbox:v1") || "[]").map((record) => record.path);
  saves.queue(decide("a"));
  const last = saves.queue(decide("b"));
  assert.deepEqual(outbox(), ["a.md", "b.md"]);
  await last;
  assert.deepEqual(calls, ["/api/docqa/review-baseline a.md", "/api/docqa/review a.md", "/api/docqa/review-baseline b.md", "/api/docqa/review b.md"]);
  assert.deepEqual([settled, outbox(), flow.results], [[["a.md", null], ["b.md", null]], [], { a: "accepted", b: "accepted" }]);

  answer = async () => { throw Object.assign(new Error("conflict"), { code: "review_revision_conflict" }); };
  await saves.queue(decide("a"));
  assert.deepEqual([flow.results.a, flow.failures[0].message, outbox()], ["failed", "a newer version is waiting", []]);

  answer = async () => { throw new TypeError("Failed to fetch"); };
  flow.results.b = "saving";
  await saves.queue(decide("b"));
  assert.deepEqual(outbox(), ["b.md"], "no answer: the decision stays written");
  answer = async () => ({ queue: [{ path: "b.md", currentHash: "h", review: { current: false } }] });
  let reads = calls.length;
  await reconcile();
  assert.deepEqual([flow.results.b, outbox(), calls.length - reads], ["failed", [], 3], "a decision is called lost at the third read");

  // The decision was on its way when the page loaded again: the server has it at the second read.
  answer = async () => { throw new TypeError("Failed to fetch"); };
  flow.results.b = "saving";
  await saves.queue(decide("b"));
  let read = 0;
  answer = async () => { if (!read++) throw new TypeError("Failed to fetch"); return { queue: [{ path: "b.md", currentHash: "h", review: read > 2 ? { current: true, status: "verified" } : { current: false } }] }; };
  await reconcile();
  assert.deepEqual([flow.results.b, outbox(), read], ["accepted", [], 3]);

  // A newer text is said at once.
  answer = async () => { throw new TypeError("Failed to fetch"); };
  flow.results.b = "saving";
  await saves.queue(decide("b"));
  answer = async () => ({ queue: [{ path: "b.md", currentHash: "other", review: { current: false } }] });
  reads = calls.length;
  await reconcile();
  assert.deepEqual([flow.results.b, flow.failures.at(-1).message, calls.length - reads], ["failed", "a newer version is waiting", 1]);

  answer = async () => ({ queue: [] });
  flow.results.b = "saving";
  await reconcile();
  assert.equal(flow.results.b, "accepted", "the server has it: nothing is asked again");
  assert.deepEqual(lost, []);
});

test("new commands, addresses, variables and invisible characters are shown; old ones are not", () => {
  const signals = core.reviewRiskSignals("See https://old.example\n", "See https://old.example\nand https://new.example\n\nzero\u200bwidth\n");
  const text = JSON.stringify(signals);
  assert.match(text, /new\.example/);
  assert.doesNotMatch(text, /old\.example/);
  assert.match(text, /200B|zero.width/i);
});
