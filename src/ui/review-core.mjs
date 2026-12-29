/** What both pages (the classic one and the new one) follow to review a changed file.
 *
 *   buildExternalReviewBlocks    the whole file, cut in passages: « context » is the same in both texts, « change » is not.
 *                                `decisions` says what was decided on each change: "accept" or "reject".
 *   computeExternalReviewContent the text that these decisions make: the only text a review may write.
 *   externalReviewIntralineRows  the words that changed inside a line.
 *   diffAlignedRows              two lines that go together. Another number in a list, or another text after `last_verified:`, is a
 *                                change that is shown; only the date of `last_verified` in the header is not.
 *   onlyIgnoredReviewMetadataChanged  only `last_verified` moved: nothing to review.
 *   reviewRiskSignals            what a reader cannot easily see (invisible characters, commands, variables, addresses) and
 *                                that is new in the proposed text. No model.
 *   acceptKeepsDisk              accepting what is left writes nothing: the decision can wait in the queue.
 *   reviewDecision               one decision. It carries the version that was on the screen; without it, no decision.
 *   settleReviewFlow             the answer of the server, noted on the file of the series.
 *   createReviewSaves            the queue: one decision at a time, first the accepted base, then the review. Each one is
 *                                also written in localStorage until the server answers, so a page that closes never loses one
 *                                without saying it: `flush` sends what waits on pagehide, `reconcile` asks the server what
 *                                became of what got no answer. Both pages share the same storage.
 *
 * The functions keep no indent and call nothing outside, except the save rules (doc-save.mjs) and, in the classic page,
 * `renderMarkdownInline` (the new page gives its own). The classic page (app.mjs) reads this file and writes the text between
 * the two region marks in its own script; the new page imports them. No comment inside: the script has a size limit.
 */
import { joinMergeLines, splitMergeLines } from "./doc-save.mjs";
// #region review
function buildExternalReviewBlocks(beforeText, afterText, decisions = {}) {
  const rows = buildSimpleTextDiffRows(beforeText, afterText);
  const blocks = [];
  let current = null;
  let changeIndex = 0;
  for (const row of rows) {
    const kind = row.type === "add" || row.type === "del" ? "change" : "context";
    if (!current || current.kind !== kind) {
      const id = kind === "change" ? "change-" + changeIndex++ : "context-" + blocks.length;
      current = { id, kind, rows: [], decision: kind === "change" ? decisions[id] || null : null };
      blocks.push(current);
    }
    current.rows.push(row);
  }
  return blocks;
}

function externalReviewRowsForDecision(block) {
  if (block.decision === "accept") return block.rows.filter((row) => row.type !== "del").map((row) => ({ type: "ctx", line: row.line }));
  if (block.decision === "reject") return block.rows.filter((row) => row.type !== "add").map((row) => ({ type: "ctx", line: row.line }));
  return block.rows;
}

function summarizeExternalReviewBlocks(blocks) {
  return blocks.reduce((summary, block) => {
    const pendingBlock = block.kind === "change" && !block.decision;
    if (pendingBlock) summary.pending += 1;
    for (const row of block.rows) {
      if (row.type === "add") summary.additions += 1;
      if (row.type === "del") summary.deletions += 1;
      if (pendingBlock && (row.type === "add" || row.type === "del")) summary.pendingLines += 1;
    }
    return summary;
  }, { pending: 0, pendingLines: 0, additions: 0, deletions: 0 });
}

function computeExternalReviewContent(blocks, beforeText, afterText) {
  if (blocks.every((block) => block.kind !== "change" || block.decision === "accept")) return afterText;
  if (blocks.every((block) => block.kind !== "change" || block.decision === "reject")) return beforeText;
  const lines = [];
  for (const block of blocks) {
    if (block.kind === "context") {
      lines.push(...block.rows.map((row) => row.line));
      continue;
    }
    lines.push(...externalReviewRowsForDecision(block).map((row) => row.line));
  }
  const last = blocks[blocks.length - 1];
  return joinMergeLines(lines, splitMergeLines(last.kind === "change" && last.decision === "reject" ? beforeText : afterText).trailingNewline);
}

function buildSimpleTextDiffRows(leftText, rightText) {
  return buildLineDiffRows(splitMergeLines(leftText).lines, splitMergeLines(rightText).lines);
}

/** A long text: its common start and end are set apart, then the lines found once on each side hold the two together and each gap is compared alone. */
function buildLineDiffRows(left, right) {
  const rows = [], most = Math.min(left.length, right.length);
  const add = (list) => { for (const row of list) rows.push(row); };
  const same = (i, j, count) => { for (let k = 0; k < count; k += 1) add(diffAlignedRows(left[i + k], right[j + k])); };
  let start = 0, end = 0;
  while (start < most && diffLinesEqual(left[start], right[start])) start += 1;
  while (end < most - start && diffLinesEqual(left[left.length - 1 - end], right[right.length - 1 - end])) end += 1;
  if (start || end) {
    same(0, 0, start);
    add(buildLineDiffRows(left.slice(start, left.length - end), right.slice(start, right.length - end)));
    same(left.length - end, right.length - end, end);
    return rows;
  }
  if ((left.length + 1) * (right.length + 1) <= 700000) return buildLcsTextDiffRows(left, right);
  let i = 0, j = 0;
  for (const [a, b] of commonLineAnchors(left, right)) {
    add(buildLineDiffRows(left.slice(i, a), right.slice(j, b)));
    same(a, b, 1);
    i = a + 1;
    j = b + 1;
  }
  if (i) add(buildLineDiffRows(left.slice(i), right.slice(j)));
  else add([...left.map((line) => ({ type: "del", line })), ...right.map((line) => ({ type: "add", line }))]);
  return rows;
}

/** The longest run of lines that are alone on each side and in the same order. */
function commonLineAnchors(left, right) {
  const once = (lines) => {
    const at = new Map();
    lines.forEach((line, index) => { const key = diffComparableLine(line); at.set(key, at.has(key) ? -1 : index); });
    return at;
  };
  const there = once(right), piles = [], anchors = [];
  for (const [key, a] of once(left)) {
    const b = there.get(key) ?? -1;
    if (a < 0 || b < 0) continue;
    let low = 0, high = piles.length;
    while (low < high) { const middle = (low + high) >> 1; if (piles[middle].b < b) low = middle + 1; else high = middle; }
    piles[low] = { a, b, before: piles[low - 1] };
  }
  for (let at = piles[piles.length - 1]; at; at = at.before) anchors.push([at.a, at.b]);
  return anchors.reverse();
}

function diffComparableLine(line) {
  return String(line || "")
    .replace(/^(\s*last_verified\s*:).*/, "$1 #")
    .replace(/^(\s*)\d+([.)])(\s+)/, "$1#$2$3");
}

function diffLinesEqual(leftLine, rightLine) {
  return leftLine === rightLine || diffComparableLine(leftLine) === diffComparableLine(rightLine);
}

function diffAlignedRows(leftLine, rightLine) {
  const dated = /^\s+last_verified\s*:\s*["']?\d{4}-\d\d-\d\d[\d\s:.TZ+-]*["']?\s*$/;
  if (leftLine === rightLine || (dated.test(leftLine) && dated.test(rightLine))) return [{ type: "ctx", line: rightLine }];
  return [{ type: "del", line: leftLine }, { type: "add", line: rightLine }];
}

function reviewIdentityContentForUi(content) {
  const normalized = String(content || "").replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  if (lines[0]?.trim() !== "---") return normalized;
  const frontmatterEnd = lines.slice(1).findIndex((line) => line.trim() === "---");
  if (frontmatterEnd < 0) return normalized;
  const endIndex = frontmatterEnd + 1;
  let contextIndent = null;
  return lines.filter((line, index) => {
    if (index < 1 || index >= endIndex) return true;
    const match = line.match(/^(\s*)([^#\s][^:]*)\s*:/);
    if (match && match[2].trim() === "context_room") {
      contextIndent = match[1].length;
      return true;
    }
    if (contextIndent == null) return true;
    const indent = line.match(/^\s*/)?.[0].length || 0;
    if (line.trim() && indent <= contextIndent) {
      contextIndent = null;
      return true;
    }
    return !/^\s+last_verified\s*:/.test(line);
  }).join("\n");
}

function onlyIgnoredReviewMetadataChanged(leftContent, rightContent) {
  return leftContent !== rightContent && reviewIdentityContentForUi(leftContent) === reviewIdentityContentForUi(rightContent);
}

function buildLcsTextDiffRows(left, right) {
  const dp = Array.from({ length: left.length + 1 }, () => new Uint32Array(right.length + 1));
  const leftKeys = left.map(diffComparableLine), rightKeys = right.map(diffComparableLine);
  for (let i = left.length - 1; i >= 0; i -= 1) {
    for (let j = right.length - 1; j >= 0; j -= 1) {
      dp[i][j] = leftKeys[i] === rightKeys[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const rows = [];
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    if (leftKeys[i] === rightKeys[j]) {
      rows.push(...diffAlignedRows(left[i], right[j]));
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rows.push({ type: "del", line: left[i] });
      i += 1;
    } else {
      rows.push({ type: "add", line: right[j] });
      j += 1;
    }
  }
  while (i < left.length) {
    rows.push({ type: "del", line: left[i] });
    i += 1;
  }
  while (j < right.length) {
    rows.push({ type: "add", line: right[j] });
    j += 1;
  }
  return rows;
}

function externalReviewIntralineRows(rows, inline = renderMarkdownInline, merge = true) {
  const result = new Map();
  const deleted = [];
  const added = [];
  rows.forEach((row, index) => {
    if (row.type === "del" && isIntralineReviewCandidate(row.line)) deleted.push({ index, line: row.line });
    if (row.type === "add" && isIntralineReviewCandidate(row.line)) added.push({ index, line: row.line });
  });
  if (!deleted.length || !added.length || deleted.length > 12 || added.length > 12) return result;
  const candidates = [];
  for (const before of deleted) {
    for (const after of added) {
      const diff = buildIntralineTokenDiff(before.line, after.line);
      if (diff && diff.similarity >= 0.34) candidates.push({ before, after, diff });
    }
  }
  candidates.sort((left, right) => right.diff.similarity - left.diff.similarity || Math.abs(left.before.index - left.after.index) - Math.abs(right.before.index - right.after.index));
  const usedDeleted = new Set();
  const usedAdded = new Set();
  for (const candidate of candidates) {
    if (usedDeleted.has(candidate.before.index) || usedAdded.has(candidate.after.index)) continue;
    usedDeleted.add(candidate.before.index);
    usedAdded.add(candidate.after.index);
    const hasAddition = candidate.diff.merged.some((segment) => segment.type === "add");
    const hasDeletion = candidate.diff.merged.some((segment) => segment.type === "del");
    const kind = hasAddition && hasDeletion ? "mixed" : hasDeletion ? "removal" : "addition";
    const marker = kind === "mixed" ? "±" : kind === "removal" ? "-" : "+";
    if (merge && shouldMergeIntralineDiff(candidate.diff)) {
      result.set(candidate.before.index, { hidden: true });
      result.set(candidate.after.index, { html: renderMergedIntralineSegments(candidate.diff.merged, inline), merged: true, kind, marker });
      continue;
    }
    result.set(candidate.before.index, { html: renderIntralineSegments(candidate.diff.before, "del", inline), split: true });
    result.set(candidate.after.index, { html: renderIntralineSegments(candidate.diff.after, "add", inline), split: true });
  }
  return result;
}

function shouldMergeIntralineDiff(diff) {
  return Boolean(diff && (diff.deletedWords === 0 || diff.addedWords === 0 || diff.changeRatio <= 0.25));
}

function isIntralineReviewCandidate(line) {
  const text = String(line || "");
  if (!text.trim() || text.length > 4000) return false;
  return !/^\s*(?:#{1,6}\s|>|[-*+]\s|\d+[.)]\s|\`\`\`|~~~)/.test(text);
}

function intralineTokens(value) {
  return String(value || "").match(/\[[^\n]+?\]\([^\n)]+\)|\x60[^\x60\n]+\x60|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*|_[^_\n]+_|\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) || [];
}

function appendIntralineSegment(segments, type, text) {
  if (!text) return;
  const previous = segments[segments.length - 1];
  if (previous?.type === type) previous.text += text;
  else segments.push({ type, text });
}

function buildIntralineTokenDiff(beforeText, afterText) {
  const before = intralineTokens(beforeText);
  const after = intralineTokens(afterText);
  if (!before.length || !after.length || before.length * after.length > 40_000) return null;
  const dp = Array.from({ length: before.length + 1 }, () => new Uint16Array(after.length + 1));
  for (let i = before.length - 1; i >= 0; i -= 1) {
    for (let j = after.length - 1; j >= 0; j -= 1) {
      dp[i][j] = before[i] === after[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const beforeSegments = [];
  const afterSegments = [];
  const mergedSegments = [];
  let commonMeaningful = 0;
  let i = 0;
  let j = 0;
  while (i < before.length && j < after.length) {
    if (before[i] === after[j]) {
      appendIntralineSegment(beforeSegments, "same", before[i]);
      appendIntralineSegment(afterSegments, "same", after[j]);
      appendIntralineSegment(mergedSegments, "same", before[i]);
      if (before[i].trim()) commonMeaningful += 1;
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      appendIntralineSegment(beforeSegments, "del", before[i]);
      appendIntralineSegment(mergedSegments, "del", before[i]);
      i += 1;
    } else {
      appendIntralineSegment(afterSegments, "add", after[j]);
      appendIntralineSegment(mergedSegments, "add", after[j]);
      j += 1;
    }
  }
  while (i < before.length) {
    appendIntralineSegment(beforeSegments, "del", before[i]);
    appendIntralineSegment(mergedSegments, "del", before[i]);
    i += 1;
  }
  while (j < after.length) {
    appendIntralineSegment(afterSegments, "add", after[j]);
    appendIntralineSegment(mergedSegments, "add", after[j]);
    j += 1;
  }
  const beforeMeaningful = before.filter((token) => token.trim()).length;
  const afterMeaningful = after.filter((token) => token.trim()).length;
  const similarity = commonMeaningful / Math.max(1, beforeMeaningful, afterMeaningful);
  const wordChange = buildIntralineWordChange(beforeText, afterText);
  return { before: beforeSegments, after: afterSegments, merged: mergedSegments, similarity, ...wordChange };
}

function buildIntralineWordChange(beforeText, afterText) {
  const beforeWords = String(beforeText || "").match(/[\p{L}\p{N}_]+/gu) || [];
  const afterWords = String(afterText || "").match(/[\p{L}\p{N}_]+/gu) || [];
  const dp = Array.from({ length: beforeWords.length + 1 }, () => new Uint16Array(afterWords.length + 1));
  for (let i = beforeWords.length - 1; i >= 0; i -= 1) {
    for (let j = afterWords.length - 1; j >= 0; j -= 1) {
      dp[i][j] = beforeWords[i] === afterWords[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const commonWords = dp[0][0];
  const deletedWords = beforeWords.length - commonWords;
  const addedWords = afterWords.length - commonWords;
  const changeRatio = (deletedWords + addedWords) / Math.max(1, beforeWords.length + afterWords.length);
  return { beforeWords: beforeWords.length, afterWords: afterWords.length, deletedWords, addedWords, changeRatio };
}

function renderIntralineSegments(segments, changeType, inline = renderMarkdownInline) {
  return segments.map((segment) => {
    const rendered = inline(segment.text);
    return segment.type === "same" ? rendered : '<span class="external-review-token ' + changeType + '">' + rendered + '</span>';
  }).join("");
}

function renderMergedIntralineSegments(segments, inline = renderMarkdownInline) {
  return segments.map((segment) => {
    const rendered = inline(segment.text);
    return segment.type === "same" ? rendered : '<span class="external-review-token ' + segment.type + '">' + rendered + '</span>';
  }).join("");
}

const REVIEW_INVISIBLE_NAMES = { "00AD": "soft hyphen", "180E": "Mongolian vowel separator", "200B": "zero-width space", "200C": "zero-width non-joiner", "200D": "zero-width joiner", "200E": "left-to-right mark", "200F": "right-to-left mark", "2060": "word joiner", "FEFF": "zero-width no-break space" };
const REVIEW_SHELL_FENCE = /^\s*(?:\x60{3,}|~{3,})\s*(?:bash|sh|zsh|fish|shell|console|terminal|powershell|pwsh|ps1|cmd|bat)\b/i;
const REVIEW_FENCE = /^\s*(?:\x60{3,}|~{3,})/;

function reviewRiskItems(text) {
  const items = [];
  let shellFence = false;
  let fence = false;
  String(text || "").split("\n").forEach((line, index) => {
    const lineNumber = index + 1;
    if (/[^\x20-\x7e\t\r]/.test(line)) {
      for (const match of line.matchAll(/[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]/gu)) {
        if (index === 0 && match.index === 0 && match[0] === "\uFEFF") continue;
        const code = match[0].codePointAt(0).toString(16).toUpperCase().padStart(4, "0");
        const name = REVIEW_INVISIBLE_NAMES[code] || (code.startsWith("E00") ? "tag character" : "bidirectional control");
        items.push({ kind: "invisible", key: "U+" + code, label: "U+" + code + " (" + name + ")", line: lineNumber });
      }
    }
    if (line.includes("://")) {
      for (const match of line.matchAll(/\b(?:https?|ftp|wss?):\/\/[^\s<>"'\x60)\]]+/gi)) {
        const url = match[0].replace(/[.,;:!?]+$/, "");
        items.push({ kind: "url", key: url, label: url, line: lineNumber });
      }
    }
    if (/[$%]|process\.env|export\s/.test(line)) {
      for (const match of line.matchAll(/\$\{?([A-Z][A-Z0-9_]+)\b|process\.env\.([A-Za-z_][A-Za-z0-9_]*)|process\.env\[["']([^"']+)["']\]|%([A-Z][A-Z0-9_]+)%|\bexport\s+([A-Za-z_][A-Za-z0-9_]*)=|\$env:([A-Za-z_][A-Za-z0-9_]*)/g)) {
        const name = match.slice(1).find(Boolean);
        items.push({ kind: "env", key: name, label: name, line: lineNumber });
      }
    }
    if (REVIEW_FENCE.test(line)) {
      if (fence) { fence = false; shellFence = false; }
      else { fence = true; shellFence = REVIEW_SHELL_FENCE.test(line); }
      return;
    }
    const command = shellFence
      ? line.trim().replace(/^\$\s+/, "")
      : (line.match(/^\s*\$\s+(\S.*)$/) || line.match(/"command"\s*:\s*"((?:[^"\\]|\\.)+)"/) || line.match(/^\s*-?\s*(?:run|command):\s*(\S.*)$/) || [])[1] || "";
    if (command && !command.startsWith("#")) items.push({ kind: "command", key: command.trim(), label: command.trim(), line: lineNumber });
  });
  return items;
}

function reviewRiskSignals(beforeText, afterText) {
  const counts = new Map();
  for (const item of reviewRiskItems(beforeText)) counts.set(item.kind + "\n" + item.key, (counts.get(item.kind + "\n" + item.key) || 0) + 1);
  const added = [];
  const reported = new Map();
  for (const item of reviewRiskItems(afterText)) {
    const id = item.kind + "\n" + item.key;
    const left = counts.get(id) || 0;
    if (left > 0) { counts.set(id, left - 1); continue; }
    const existing = reported.get(id);
    if (existing) { existing.count += 1; if (!existing.lines.includes(item.line)) existing.lines.push(item.line); continue; }
    const signal = { kind: item.kind, key: item.key, label: item.label, count: 1, lines: [item.line] };
    reported.set(id, signal);
    added.push(signal);
  }
  const order = ["invisible", "command", "env", "url"];
  return added.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

function acceptKeepsDisk(before, after, decisions) {
  const accepted = { ...(decisions || {}) };
  for (const block of buildExternalReviewBlocks(before, after, accepted)) {
    if (block.kind === "change" && !block.decision) accepted[block.id] = "accept";
  }
  return computeExternalReviewContent(buildExternalReviewBlocks(before, after, accepted), before, after) === after;
}

function reviewDecision({ itemId, projectId, path, status, flowStartedAt, baseline, expectedContentHash, review }) {
  if (!expectedContentHash) throw new Error("Refresh this review before deciding it.");
  return {
    itemId,
    projectId,
    path,
    status,
    flowStartedAt,
    baseline: baseline ? { path, note: "inline review applied", expectedContentHash } : null,
    body: {
      path,
      status,
      note: status === "verified" ? "verified from Context Room review queue" : "needs changes from Context Room review queue",
      expectedContentHash,
      expectedResourceState: review?.resourceState || null,
      expectedResourceVersion: review?.resourceVersion || null,
      expectedDependencyVersions: review?.dependencyVersions || {},
      requestId: crypto.randomUUID(),
    },
  };
}

function reviewFlowDecisionRequests(decision) {
  const request = (body) => ({
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
    targetProjectId: decision.projectId,
  });
  return {
    baseline: decision.baseline ? ["/api/docqa/review-baseline", request(decision.baseline)] : null,
    review: ["/api/docqa/review", request(decision.body)],
  };
}

function settleReviewFlow(flow, record, failure) {
  if (!flow || (record.flowStartedAt && flow.startedAt !== record.flowStartedAt) || !(record.itemId in (flow.results || {}))) return false;
  const others = (flow.failures || []).filter((entry) => entry.itemId && record.itemId ? entry.itemId !== record.itemId : entry.path !== record.path);
  if (failure) {
    flow.results[record.itemId] = "failed";
    const item = flow.items.find((entry) => entry.id === record.itemId);
    const project = new Set(flow.items.map((entry) => entry.projectId)).size > 1 ? item?.projectTitle || "" : "";
    flow.failures = [...others, { itemId: record.itemId, project, path: record.path, message: failure }];
  } else {
    flow.results[record.itemId] = record.status === "verified" ? "accepted" : "changes";
    if (flow.failures?.length) flow.failures = others;
  }
  return true;
}

function createReviewSaves({ api, currentFlow, settle, idle, lost }) {
  const key = "context-room:review-flow-outbox:v1";
  const saves = { chain: Promise.resolve(), pending: 0, settleTimer: 0, unsent: new Set(), sending: new Map(), inFlight: new Set(), queue, flush, reconcile };
  function read() {
    try {
      const records = JSON.parse(window.localStorage?.getItem(key) || "[]");
      return Array.isArray(records) ? records.filter((record) => record && record.requestId && record.path) : [];
    } catch {
      return [];
    }
  }
  function write(records) {
    try {
      if (records.length) window.localStorage?.setItem(key, JSON.stringify(records));
      else window.localStorage?.removeItem(key);
    } catch {}
  }
  function tabId() {
    try {
      let id = window.sessionStorage?.getItem("context-room:tab-id");
      if (!id) {
        id = crypto.randomUUID();
        window.sessionStorage?.setItem("context-room:tab-id", id);
      }
      return id;
    } catch {
      return "";
    }
  }
  function recordOf(decision) {
    return {
      requestId: decision.body.requestId,
      flowStartedAt: decision.flowStartedAt || "",
      itemId: decision.itemId,
      projectId: decision.projectId,
      path: decision.path,
      status: decision.status,
      expectedContentHash: decision.body.expectedContentHash,
      tab: tabId(),
      at: new Date().toISOString(),
    };
  }
  function finish(record, failure, error) {
    const records = read();
    const kept = records.filter((entry) => entry.requestId !== record.requestId);
    if (kept.length !== records.length) write(kept);
    return settle(record, failure, error);
  }
  function queue(decision, after = null) {
    saves.pending += 1;
    saves.unsent.add(decision);
    write([...read(), recordOf(decision)]);
    window.clearTimeout(saves.settleTimer);
    saves.chain = saves.chain
      .then(() => Promise.resolve(after).catch(() => {}))
      .then(() => saves.unsent.delete(decision) && send(decision))
      .finally(() => {
        saves.pending -= 1;
        if (saves.pending) return;
        window.clearTimeout(saves.settleTimer);
        saves.settleTimer = window.setTimeout(() => saves.pending || idle(), 1500);
      });
    return saves.chain;
  }
  function flush() {
    for (const decision of saves.inFlight) {
      if (!decision.reviewSent) sendReviewOnce(decision, reviewFlowDecisionRequests(decision)).catch(() => {});
    }
    const decisions = [...saves.unsent];
    saves.unsent.clear();
    for (const decision of decisions) void send(decision, true);
  }
  function sendReviewOnce(decision, requests) {
    decision.reviewSent ||= api(...requests.review);
    return decision.reviewSent;
  }
  async function send(decision, together = false) {
    const { requestId } = decision.body;
    saves.sending.set(requestId, decision.itemId);
    saves.inFlight.add(decision);
    const requests = reviewFlowDecisionRequests(decision);
    let failure = null;
    let cause = null;
    try {
      if (together) {
        await Promise.all([requests.baseline && api(...requests.baseline), sendReviewOnce(decision, requests)]);
      } else {
        if (requests.baseline) await api(...requests.baseline);
        await sendReviewOnce(decision, requests);
      }
    } catch (error) {
      cause = error;
      failure = error?.code === "review_revision_conflict" ? "a newer version is waiting" : error?.message || String(error);
    }
    saves.sending.delete(requestId);
    saves.inFlight.delete(decision);
    if (cause instanceof TypeError) window.setTimeout(() => reconcile().catch(() => {}), 1500);
    else finish(recordOf(decision), failure, cause);
  }
  async function reconcile() {
    const flow = currentFlow();
    const tab = tabId();
    const records = read().filter((record) => !saves.sending.has(record.requestId) && ![...saves.unsent].some((decision) => decision.body.requestId === record.requestId)
      && (record.tab === tab || Date.now() - Date.parse(record.at || 0) > 60_000));
    const known = new Set([...records.map((record) => record.itemId), ...saves.sending.values(), ...[...saves.unsent].map((decision) => decision.itemId)]);
    for (const item of flow?.items || []) {
      if (flow.results[item.id] !== "saving" || known.has(item.id)) continue;
      records.push({ requestId: "orphan:" + item.id, flowStartedAt: flow.startedAt, itemId: item.id, projectId: item.projectId, path: item.path, status: "", expectedContentHash: item.currentHash || "" });
    }
    const byProject = new Map();
    for (const record of records) byProject.set(record.projectId || "", [...(byProject.get(record.projectId || "") || []), record]);
    const missing = [];
    // A slow Hub can still be writing a decision: it is called lost at the third read only.
    const confirm = async (projectId, group, pauses = [1500, 4000]) => {
      let queue = null;
      try {
        queue = (await api("/api/docqa", projectId ? { targetProjectId: projectId } : undefined))?.queue || [];
      } catch {}
      const later = [];
      for (const record of group) {
        // Settled or decided again while this waited.
        if (!record.requestId.startsWith("orphan:") && !read().some((entry) => entry.requestId === record.requestId)) continue;
        const live = queue?.find((entry) => entry.path === record.path) || null;
        const decided = live?.review?.current && (record.status ? live.review.status === record.status : ["verified", "needs_changes"].includes(live.review.status));
        const newer = live && !decided && live.currentHash && live.currentHash !== record.expectedContentHash;
        let failure = null;
        if (!queue) failure = "could not be confirmed; check the review queue";
        else if (live && !decided) failure = newer ? "a newer version is waiting" : "the decision did not reach Context Room";
        if (failure && !newer && pauses.length) later.push(record);
        else if (!finish({ ...record, status: record.status || live?.review?.status || "verified" }, failure) && failure) missing.push(record.path);
      }
      if (!later.length) return;
      await new Promise((done) => window.setTimeout(done, pauses[0]));
      await confirm(projectId, later, pauses.slice(1));
    };
    await Promise.all([...byProject].map(([projectId, group]) => confirm(projectId, group)));
    if (missing.length) lost("Not saved · " + missing.length + " review decision" + (missing.length === 1 ? "" : "s") + " from your last visit · they stay in the review queue: " + missing.join(", "));
  }
  return saves;
}
// #endregion

export { buildExternalReviewBlocks, externalReviewRowsForDecision, summarizeExternalReviewBlocks, computeExternalReviewContent, buildSimpleTextDiffRows, diffComparableLine, diffLinesEqual, diffAlignedRows, reviewIdentityContentForUi, onlyIgnoredReviewMetadataChanged, buildLcsTextDiffRows, buildLineDiffRows, commonLineAnchors, externalReviewIntralineRows, shouldMergeIntralineDiff, isIntralineReviewCandidate, intralineTokens, appendIntralineSegment, buildIntralineTokenDiff, buildIntralineWordChange, renderIntralineSegments, renderMergedIntralineSegments, reviewRiskItems, reviewRiskSignals, acceptKeepsDisk, reviewDecision, reviewFlowDecisionRequests, settleReviewFlow, createReviewSaves };
