/** What both pages (the classic one and the new one) follow to save a text file without losing or overwriting anything.
 *
 *   fileSaveRequest   the request of one save. It always carries the version of the file the text was made from: without
 *                     it, no save. The server then writes the file, moves the accepted base and records the decision, in
 *                     this order, under one lock.
 *   rememberSentText  the last three texts sent, newest first: an answer can be lost after the file is written.
 *   isOwnDiskText     the disk holds the text this page started from, or one it sent: nobody else wrote.
 *   isDiskConflict    the file is not the expected version. (`review_index_mismatch` is also a 409, but it is about the
 *                     Git index.)
 *   fitsKeepalive     a closing page keeps only small requests alive (64 KB for all of them).
 *   buildDefaultMergeText  both texts in one; changes in the same place stay side by side between conflict markers.
 *
 * The functions keep no indent and call nothing outside: the classic page (app.mjs) reads this file and writes the text
 * between the two region marks in its own script; the new page imports them. No comment inside: the script has a size limit.
 */
// #region save
function fileSaveRequest(startup, path, content, expectedContentHash) {
  if (!expectedContentHash) throw new Error("Refresh this file before saving it.");
  const { type, order, folder, skill } = startup || {};
  const [route, target] = type === "startup-context" || type === "startup-hook" ? [type === "startup-hook" ? "startup-hooks/file" : type + "/file", { order }]
    : type === "startup-skill" ? ["startup-skills/file", { folder, skill }] : [type === "agent-file" ? "agent-files/file" : "file/save-reviewed", { path }];
  return { route: "/api/" + route, body: JSON.stringify({ ...target, content, expectedContentHash }) };
}

function rememberSentText(sent, text) {
  return [text, ...(sent || []).filter((other) => other !== text)].slice(0, 3);
}

function isOwnDiskText(disk, saved, sent) {
  return Boolean(disk?.exists && disk.contentHash && [saved, ...(sent || [])].includes(disk.content));
}

function isDiskConflict(error) {
  return error?.code === "file_revision_conflict" || error?.code === "review_revision_conflict";
}

function fitsKeepalive(text) {
  return new Blob([JSON.stringify(text)]).size < 60000;
}

function splitMergeLines(text) {
  const value = String(text || "");
  if (!value) return { lines: [], trailingNewline: false };
  const trailingNewline = value.endsWith("\n");
  const lines = value.split("\n");
  if (trailingNewline) lines.pop();
  return { lines, trailingNewline };
}

function joinMergeLines(lines, trailingNewline = false) {
  const text = lines.join("\n");
  return text + (trailingNewline && (text || lines.length) ? "\n" : "");
}

function changedLineRange(baseLines, nextLines) {
  let start = 0;
  while (start < baseLines.length && start < nextLines.length && baseLines[start] === nextLines[start]) start += 1;
  let baseEnd = baseLines.length;
  let nextEnd = nextLines.length;
  while (baseEnd > start && nextEnd > start && baseLines[baseEnd - 1] === nextLines[nextEnd - 1]) {
    baseEnd -= 1;
    nextEnd -= 1;
  }
  return {
    start,
    baseEnd,
    nextEnd,
    replacement: nextLines.slice(start, nextEnd),
    changed: start !== baseEnd || start !== nextEnd,
  };
}

function buildDefaultMergeText(baseText, editorText, diskText) {
  if (editorText === diskText) return editorText;
  if (baseText === editorText) return diskText;
  if (baseText === diskText) return editorText;
  const base = splitMergeLines(baseText);
  const editor = splitMergeLines(editorText);
  const disk = splitMergeLines(diskText);
  const editorChange = changedLineRange(base.lines, editor.lines);
  const diskChange = changedLineRange(base.lines, disk.lines);
  if (!editorChange.changed) return diskText;
  if (!diskChange.changed) return editorText;
  if (editorChange.baseEnd < diskChange.start || diskChange.baseEnd < editorChange.start) {
    const merged = base.lines.slice();
    const edits = [
      { ...editorChange, source: "editor" },
      { ...diskChange, source: "disk" },
    ].sort((a, b) => b.start - a.start);
    for (const edit of edits) merged.splice(edit.start, edit.baseEnd - edit.start, ...edit.replacement);
    return joinMergeLines(merged, editor.trailingNewline || disk.trailingNewline || base.trailingNewline);
  }
  if (editorChange.replacement.join("\n") === diskChange.replacement.join("\n")) {
    const merged = base.lines.slice();
    merged.splice(editorChange.start, editorChange.baseEnd - editorChange.start, ...editorChange.replacement);
    return joinMergeLines(merged, editor.trailingNewline || disk.trailingNewline || base.trailingNewline);
  }
  const start = Math.min(editorChange.start, diskChange.start);
  const end = Math.max(editorChange.baseEnd, diskChange.baseEnd);
  const merged = [
    ...base.lines.slice(0, start),
    "<<<<<<< your unsaved editor",
    ...editor.lines.slice(editorChange.start, editorChange.nextEnd),
    "=======",
    ...disk.lines.slice(diskChange.start, diskChange.nextEnd),
    ">>>>>>> current disk version",
    ...base.lines.slice(end),
  ];
  return joinMergeLines(merged, editor.trailingNewline || disk.trailingNewline || base.trailingNewline);
}

function hasConflictMarkers(content) {
  return /^(<<<<<<<|=======|>>>>>>>)/m.test(content);
}
// #endregion

export { fileSaveRequest, rememberSentText, isOwnDiskText, isDiskConflict, fitsKeepalive, splitMergeLines, joinMergeLines, changedLineRange, buildDefaultMergeText, hasConflictMarkers };
