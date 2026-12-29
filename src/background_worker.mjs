import { parentPort, workerData } from "node:worker_threads";

// First: it wraps node:fs of this thread, before the modules below read with it.
import { traceSources } from "./source_trace.mjs";
import {
  buildContextRoomReportsWithShared,
  buildProjectAgentContext,
  buildProjectDocumentRelationsBaseForRoot,
  readLocalAttentionForRoots,
  withGitStatusRead,
  buildProjectDocsList,
  buildReviewQueueForFile,
  contextHubUiState,
  localProposalFileDocumentChecks,
  projectSkillAndMcpLevels,
  readFileDiff,
  readInteractiveHtmlFile,
  readPersistedSharedReviews,
  readSharedReviewAhead,
  readReviewBaseFile,
  refreshReviewDocumentIndexes,
  withReviewDocumentChecks,
  writeDocReviewBaseline,
  writeDocReviewDecision,
} from "./context_room.mjs";
import { buildDocumentationNavigation } from "./documentation.mjs";
import { readLocalProposalFile } from "./local_proposals.mjs";

const REVIEW_INDEX_REFRESH_MS = 30_000;

function runTask(task, root, payload = {}) {
  if (task === "reports") return withGitStatusRead(root, payload.gitStatus, () => buildContextRoomReportsWithShared(root, { sharedProfiles: payload.sharedProfiles }));
  if (task === "review-queue-file") return withGitStatusRead(root, payload.gitStatus, () => buildReviewQueueForFile(root, payload.path || ""));
  if (task === "context-hub") return contextHubUiState(root, {
    refreshShared: payload.refreshShared !== false,
    refreshGit: payload.refreshGit === true,
    force: payload.force === true,
  });
  if (task === "hosted-shared-repository") {
    throw new Error("Hosted Shared repository refresh requires the supervised process transport");
  }
  if (task === "docs-navigation") return withGitStatusRead(root, payload.gitStatus, () => buildDocumentationNavigation(root, { readOnly: true }));
  if (task === "project-doc-relations") return buildProjectDocumentRelationsBaseForRoot(payload);
  if (task === "project-tools") return projectSkillAndMcpLevels(root);
  if (task === "skill-switches") return import("./skill_switch.mjs").then(({ skillSwitches }) => skillSwitches(root));
  // « What agents load » and the project checks (T-c1 L11): the payload names the project and brings its git status.
  if (task === "project-agent-context") return buildProjectAgentContext(payload);
  if (task === "local-attention") return readLocalAttentionForRoots(payload.roots || []);
  if (task === "shared-reviews") return readPersistedSharedReviews();
  if (task === "shared-review-ahead") {
    // Test seam: a reading that never ends (the Hub must go on with the next review).
    const hangMs = Number(process.env.NODE_TEST_CONTEXT && process.env.CONTEXT_ROOM_TEST_REVIEW_AHEAD_HANG_MS);
    if (hangMs > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, hangMs);
    return readSharedReviewAhead(payload.reviewRoot);
  }
  if (task === "project-docs") return buildProjectDocsList(payload);
  if (task === "file-diff") return readFileDiff(root, payload.path || "", { readOnly: true });
  if (task === "interactive-html") return readInteractiveHtmlFile(root, payload.path);
  if (task === "review-base") return readReviewBaseFile(root, payload.path || "", { readOnly: true });
  if (task === "write-review-decision") return writeDocReviewDecision(root, payload.path || "", payload.options || {});
  if (task === "write-review-baseline") return writeDocReviewBaseline(root, payload.path || "", payload.options || {});
  // Advisory documentation checks: only the "checks" worker builds and keeps the document index.
  if (task === "review-checks") {
    // Test seam: a run that hangs (the Hub must time it out).
    const hangMs = Number(process.env.NODE_TEST_CONTEXT && process.env.CONTEXT_ROOM_TEST_DOCUMENT_CHECKS_HANG_MS);
    if (hangMs > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, hangMs);
    return withReviewDocumentChecks(root, payload.review || readReviewBaseFile(root, payload.path || "", { readOnly: true }), { generation: payload.generation })?.documentChecks || [];
  }
  if (task === "local-proposal-checks") {
    return localProposalFileDocumentChecks(root, payload.proposal, readLocalProposalFile(root, payload.proposal, payload.path || ""), { generation: payload.generation });
  }
  throw new Error(`Unknown background task: ${task}`);
}

function taskResult(task, root, payload = {}) {
  try {
    const value = runTask(task, root, payload);
    // An async task answers when it settles; the others answer at once, as before.
    if (typeof value?.then === "function") return value.then((settled) => ({ ok: true, value: settled }), (error) => taskError(error));
    return { ok: true, value };
  } catch (error) {
    return taskError(error);
  }
}

function taskError(error) {
  let details;
  try {
    const serialized = error?.details === undefined ? "" : JSON.stringify(error.details);
    if (serialized && Buffer.byteLength(serialized, "utf8") <= 8 * 1024) details = JSON.parse(serialized);
  } catch {}
  const statusCode = Number(error?.statusCode);
  const code = String(error?.code || "");
  return {
    ok: false,
    error: {
      message: String(error?.message || "Background task failed").slice(0, 2_048),
      ...(Number.isInteger(statusCode) && statusCode >= 400 && statusCode <= 599 ? { statusCode } : {}),
      ...(/^[a-z0-9_-]{1,128}$/.test(code) ? { code } : {}),
      ...(error?.expose === true ? { expose: true } : {}),
      ...(error?.retryable === true ? { retryable: true } : {}),
      ...(details !== undefined ? { details } : {}),
    },
  };
}

if (workerData?.persistent) {
  if (workerData.group === "checks") setInterval(() => { try { refreshReviewDocumentIndexes(); } catch {} }, REVIEW_INDEX_REFRESH_MS).unref();
  parentPort.on("message", (message = {}) => {
    const post = (result) => parentPort.postMessage({ id: message.id, ...result });
    const run = () => taskResult(message.task, message.root || workerData.root, message.payload);
    if (message.traced) {
      traceSources(run, message.traced).then(({ value, trace }) => {
        if (value.ok) trace.bytes = Buffer.byteLength(JSON.stringify(value.value) || "", "utf8");
        post({ ...value, trace });
      });
      return;
    }
    const result = run();
    if (typeof result?.then === "function") result.then(post);
    else post(result);
  });
  parentPort.postMessage({ ready: true });
} else {
  const result = taskResult(workerData?.task, workerData?.root, workerData?.payload);
  Promise.resolve(result).then((settled) => parentPort.postMessage(settled));
}
