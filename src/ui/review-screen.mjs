// Review actions and Markdown diff, loaded on demand.

const CSS = `
.external-choice { border-radius: 9px; font: 600 14px/1 system-ui; }
.external-review-doc.review-rendered { font: 17px/1.7 system-ui, sans-serif; white-space: normal; }
html[data-reading-size] .external-review-doc.review-rendered { font-size: var(--reader-size, 15px); }
.review-rendered .markdown-line:not(.table, .code, .fence) { max-width: 62ch; }
.review-rendered :is(.markdown-line:is(.code, .fence, .table), .markdown-inline-code) { font: .88em ui-monospace, SFMono-Regular, Menlo, monospace; }
.review-rendered .markdown-line:not(.table) :is(.md-sign, :not(.list) > .markdown-marker) { display: none; }
.review-rendered .external-review-token .md-sign { display: inline; }
.review-rendered .external-review-block { max-width: calc(62ch + 124px); margin-inline: auto; }
.review-rendered .external-review-block.change { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; column-gap: 8px; margin: 4px auto; padding-block: 2px; }
.review-rendered .external-review-line.del:not(.intraline-merged) { text-decoration: line-through; text-decoration-thickness: 1px; text-decoration-color: var(--danger-fg); }
.review-rendered .external-review-line::before { font: 650 15px/1.8 system-ui; }
.external-review-block-controls { position: sticky; top: 8px; display: flex; gap: 6px; align-items: center; padding: 4px; border-radius: 12px; background: var(--field); }
.external-review-block-controls .external-choice { display: inline-flex; align-items: center; justify-content: center; min-width: 38px; min-height: 32px; padding: 0 10px; }
.review-flow-bar { position: fixed; left: 50%; bottom: 16px; z-index: 40; transform: translateX(-50%); display: grid; gap: 8px; width: min(720px, calc(100vw - 24px)); max-height: 46dvh; overflow: auto; overflow-wrap: anywhere; padding: 14px 16px; border: 1px solid var(--line); border-radius: 16px; background: var(--panel); box-shadow: 0 6px 24px #0002; }
.review-flow-bar[hidden] { display: none; }
.review-flow-where { font-size: 14px; }
.review-flow-detail::before { content: "· "; }
.review-flow-why, .review-flow-note { margin: 0; color: var(--muted); font-size: 12px; line-height: 1.45; }
.review-flow-help { display: inline-block; margin-left: 6px; }
.review-flow-help summary { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border: 1px solid var(--line); border-radius: 50%; list-style: none; cursor: pointer; }
.review-flow-help summary::-webkit-details-marker { display: none; }
.review-flow-note { color: var(--text); }
.review-flow-failures summary { cursor: pointer; min-height: 32px; display: flex; align-items: center; }
.review-flow-failures ul { margin: 4px 0 0; padding-left: 18px; overflow-wrap: anywhere; }
.review-flow-actions kbd { margin-left: 6px; font-size: var(--fs); color: var(--muted); }
.review-flow-actions .primary kbd { color: inherit; padding: 0 5px; border: 1px solid currentColor; border-radius: 4px; }
.review-flow-gap { flex: 1 1 auto; }
.review-flow-bar .review-flow-actions button { min-height: 48px; border-radius: 10px; font-size: 14px; }
.review-flow-actions button:not(.primary,.quiet-button) { border: 0; background: var(--field); color: var(--text); font-weight: 600; }
.review-flow-actions button[data-review-flow=reject] { color: var(--danger-fg); }
.review-flow-actions button:not(.primary):hover { background: var(--native-hover); }
.review-flow-busy { color: var(--muted); font-size: 12px; }
body:has(.review-flow-bar:not([hidden])) .review-workspace { box-sizing: border-box; padding-bottom: var(--review-card-space, 160px); }
body:has(.review-flow-bar:not([hidden])) :is(.external-review-doc, #docReader) { padding-bottom: 24px; }
@media (pointer: coarse) { :is(.external-review-block-controls .external-choice, .review-flow-help summary) { min-width: 44px; min-height: 44px; } }
@media (max-width: 639px) {
  .external-review-doc.review-rendered { font-size: 16px; padding: 20px 16px 20px 28px; }
  .review-rendered .external-review-block.change { grid-template-columns: minmax(0, 1fr); }
  .external-review-block-controls { position: static; justify-self: end; margin: 4px 0; }
  .external-review-block-controls .external-choice { min-width: 44px; min-height: 44px; }
  .review-rendered .external-review-line::before { left: -1.25em; }
  .review-flow-bar { bottom: max(8px, env(safe-area-inset-bottom)); padding: 10px 12px; }
  .review-flow-detail { display: block; color: var(--text-soft); }
  .review-flow-detail::before { content: none; }
  .review-flow-where:has(details) { position: relative; min-height: 44px; padding-right: 50px; align-content: center; }
  .review-flow-help { display: block; margin: 0; }
  .review-flow-help summary { position: absolute; top: 0; right: 0; min-height: 44px; min-width: 44px; }
  .review-flow-actions { gap: 4px; }
  .review-flow-actions kbd, .review-flow-gap { display: none; }
  .review-flow-bar .review-flow-actions button { min-width: 44px; flex: 1 auto; padding-inline: 4px; font-size: 13px; }
}
`;

// What the card says about a file decided earlier in this flow (« Previous »).
const DECIDED = {
  accepted: "You accepted this file.",
  rejected: "You rejected this file.",
  changes: "You rejected this file.",
  saving: "Your decision on this file is being saved.",
  failed: "Your decision on this file was not saved.",
};

// What Reject does, by kind of review. It shows as the button hint.
const REJECT_HINT = {
  diff: "Reject the whole file: it goes back to its accepted text",
  new: "Reject this new file: it is removed",
};

function fileName(path) {
  return String(path || "").split("/").filter(Boolean).pop() || "the file";
}

// Where Context Room keeps a copy of a file it removes, in the project.
const BACKUPS = ".context-room/memory-webapp-backups/";

// The second gesture before a new file leaves the disk: it names the file and where its copy goes.
export function removeNewFileAsk(path) {
  const name = fileName(path);
  return { title: "Remove " + name + "?", body: name + " has no accepted version. Reject removes it from the project. A copy is kept in " + BACKUPS + " in this project.", confirmLabel: "Remove " + name };
}

// One plain sentence about the decision just made, shown on the next file.
export function lastDecisionText(last) {
  if (!last?.path) return "";
  const name = fileName(last.path);
  if (last.result === "accepted") return "Accepted " + name + ".";
  if (last.result === "rejected") return "Rejected " + name + ". It is back to its accepted text.";
  if (last.result === "removed") return "Rejected " + name + ". The new file was removed. A copy is in " + (last.backup || BACKUPS) + ".";
  if (last.result === "changes") return "Rejected " + name + ".";
  return "";
}

export function createReviewScreen(app) {
  const { escapeHtml } = app;
  if (!document.getElementById("reviewScreenStyle")) {
    const style = document.createElement("style");
    style.id = "reviewScreenStyle";
    style.textContent = CSS;
    document.head.append(style);
  }

  // Top bar of a file in review: what is left, and a jump to it. No whole-file buttons here.
  function actions(change, summary, visualHtml, fileItems = "") {
    const source = change.source === "review" ? "Changes waiting for review" : "File changed on disk";
    const left = summary.pending ? summary.pending + (summary.pending === 1 ? " change left" : " changes left") : "saving...";
    const jump = summary.pending && !visualHtml;
    const pending = jump
      ? '<button class="file-action pending" type="button" data-external-review-jump="first" title="Jump to the first change" aria-label="' + left + '. Jump to the first change">' + left + '</button>'
      : '<span class="pending">' + left + '</span>';
    return '<div class="file-actions external-review-actions" aria-label="Review file changes">' +
      '<div class="external-change-stats" title="' + escapeHtml(source + ": " + (change.path || "This file")) + '">' + pending + '<span class="add">+' + summary.additions + '</span><span class="del"' + (summary.deletions ? '' : ' hidden') + '>-' + summary.deletions + '</span></div>' +
      fileItems +
    '</div>';
  }

  function documentMarkup(blocks) {
    const open = '<div class="doc-editor external-review-doc review-rendered"';
    if (!blocks.some((block) => block.kind === "change")) return open + '><div class="diff-empty">No change in the text.</div></div>';
    return open + ' role="document" aria-label="Document with file changes highlighted">' + blocksMarkup(blocks) + '</div>';
  }

  function blocksMarkup(blocks) {
    let finalLineStart = 0;
    return blocks.map((block) => {
      const html = blockMarkup(block, { finalLineStart });
      finalLineStart += app.externalReviewRenderedRows(block).length;
      return html;
    }).join("");
  }

  function blockMarkup(block, options = {}) {
    if (block.kind !== "change") {
      return '<div class="external-review-block context markdown-view">' +
        app.renderMarkdownLines(block.rows.map((row) => row.line).join("\n"), { lineDecorations: app.finalLineDecorations(block.rows, options.finalLineStart), interactiveLinks: true }) +
      '</div>';
    }
    const id = escapeHtml(block.id);
    if (block.decision) {
      const rows = app.externalReviewRowsForDecision(block);
      return '<div class="external-review-block context resolved ' + escapeHtml(block.decision) + (rows.length ? '' : ' empty') + '" data-external-review-block="' + id + '">' +
        app.renderExternalReviewFinalLines(rows, { finalLineStart: options.finalLineStart }) +
      '</div>';
    }
    return '<div class="external-review-block change pending" data-external-review-block="' + id + '">' +
      app.renderExternalReviewRows(block.rows, { finalLineStart: options.finalLineStart }) +
      '<div class="external-review-block-controls" role="group" aria-label="Review this change">' +
        '<button class="file-action primary external-choice icon" type="button" data-external-block-decision="accept" data-external-block-id="' + id + '" title="Accept this change" aria-label="Accept this change">OK</button>' +
        '<button class="file-action danger-action external-choice icon" type="button" data-external-block-decision="reject" data-external-block-id="' + id + '" title="Reject this change" aria-label="Reject this change">✕</button>' +
      '</div>' +
    '</div>';
  }

  function failuresMarkup(failures) {
    if (!failures.length) return "";
    const line = (failure) => escapeHtml((failure.project ? failure.project + ' · ' : '') + failure.path) + ' · ' + escapeHtml(failure.message);
    if (failures.length === 1) return '<p class="review-flow-note" role="alert"><strong>Not saved</strong> ' + line(failures[0]) + '. It stays in the review queue.</p>';
    return '<details class="review-flow-note review-flow-failures" role="alert"><summary><strong>' + failures.length + ' not saved</strong> · they stay in the review queue</summary><ul>'
      + failures.map((failure) => '<li>' + line(failure) + '</li>').join("") + '</ul></details>';
  }

  // Keep the decisions in a stable place before the navigation.
  function flowBar({ flow = null, item = null, lever = null, why = "", changed = false, state = "", asking = false, accept = false, reject = "" }) {
    const busy = Boolean(flow?.busy);
    const disabled = busy ? " disabled" : "";
    const result = item ? flow.results[item.id] : "";
    const decided = DECIDED[result] || "";
    const saving = result === "saving";
    const button = (action, label, key, hint, className) => '<button type="button"' + (className ? ' class="' + className + '"' : "") + ' data-review-flow="' + action + '"'
      + (hint ? ' title="' + escapeHtml(hint) + '"' : "") + disabled + '>' + label + (key ? ' <kbd>' + key + '</kbd>' : "") + '</button>';
    // F7 (T-c1): while « Remove X? » waits, nothing is saving.
    const status = asking ? '<span class="review-flow-busy" role="status">Waiting for your answer</span>' : busy ? '<span class="review-flow-busy" role="status">Saving…</span>' : "";
    const later = (next) => button("later", next ? "Next" : "Later", "L", next ? "Go to the next file" : "Decide later: the file stays in To review", "");
    const acceptButton = !saving && accept ? button("accept", "Accept", "A", "Accept: agents get this version", "primary") : "";
    const rejectButton = !saving && reject ? button("reject", "Reject", "R", REJECT_HINT[reject] || REJECT_HINT.version, "") : "";
    // A file opened alone (tree, URL, reload): the same card, with what the file is and how to edit it (F9).
    if (!item) {
      return '<div class="review-flow-where"><strong>' + escapeHtml(state) + '</strong> · ' + (reject ? "Accept or reject, then edit." : "Accept, then edit.") + '</div>'
        + '<div class="review-flow-actions">' + acceptButton + rejectButton + later(false) + '<span class="review-flow-gap"></span>' + status + '</div>';
    }
    const last = flow.last && flow.last.path !== item.path ? lastDecisionText(flow.last) : "";
    return '<div class="review-flow-where"><strong>File ' + (flow.index + 1) + ' of ' + flow.items.length + '</strong> · '
        + escapeHtml(item.projectTitle || "Project") + ' <span class="review-flow-detail">' + escapeHtml(lever.label) + (state ? ' · ' + escapeHtml(state) : "") + '</span>'
        // P2-7 (T-c1): the same « Why… Effect… » for each file waits behind « ? ».
        + '<details class="review-flow-help"><summary aria-label="Why review this file">?</summary><p class="review-flow-why"><strong>Why</strong> ' + escapeHtml(why) + ' <strong>Effect</strong> ' + escapeHtml(lever.effect) + '</p></details></div>'
      + (last ? '<p class="review-flow-note review-flow-last" role="status">' + escapeHtml(last) + '</p>' : "")
      + (changed ? '<p class="review-flow-note">Changed since this review started. You decide on the version shown.</p>' : "")
      + (decided ? '<p class="review-flow-note review-flow-decided" role="status"><strong>Decided</strong> ' + escapeHtml(decided) + (acceptButton || rejectButton ? " Decide again to change it." : "") + '</p>' : "")
      + failuresMarkup(flow.failures || [])
      + '<div class="review-flow-actions">' + acceptButton + rejectButton
      + later(decided)
      + '<span class="review-flow-gap"></span>'
      + (flow.index > 0 ? button("previous", "Previous", "P", "Go back to the file before", "quiet-button") : "")
      + button("stop", "Stop", "", "Stop this review: your decisions are kept", "quiet-button")
      + status + '</div>';
  }

  // Resizing the card during observer delivery causes a loop in WebKit.
  function reserve(bar) {
    const main = document.getElementById("cr-main");
    const place = () => {
      const { left, width } = main.getBoundingClientRect();
      bar.style.left = left + width / 2 + "px";
      bar.style.maxWidth = Math.max(0, width - 24) + "px";
      document.body.style.setProperty("--review-card-space", (bar.hidden ? 0 : Math.ceil(innerHeight - bar.getBoundingClientRect().top + 8)) + "px");
    };
    const observer = new ResizeObserver(() => requestAnimationFrame(place));
    requestAnimationFrame(place);
    observer.observe(main);
    observer.observe(bar);
  }

  return { reserve, removeAsk: removeNewFileAsk, actions, document: documentMarkup, blocks: blocksMarkup, block: blockMarkup, flowBar };
}
