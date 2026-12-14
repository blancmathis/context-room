const REVIEW_HISTORY_REASONS = {
  superseded: "A newer decision replaced it.",
  expired: "Older than 30 days.",
  file_changed: "The file changed since.",
  source_not_undoable: "Not undoable from here.",
  prior_evidence_untrusted: "The earlier review could not be verified.",
  prior_baseline_unavailable: "The earlier accepted version was not kept.",
};

function reviewHistoryLabel(receipt) {
  if (receipt.action === "trust-current") return "Trusted " + (receipt.count || 0) + " current version" + (receipt.count === 1 ? "" : "s");
  if (receipt.action === "undo") return receipt.count ? "Trust undone · " + receipt.count + " file" + (receipt.count === 1 ? "" : "s") + " back to review" : "Acceptance undone";
  return receipt.status === "verified" ? "Accepted" : receipt.status === "snoozed" ? "Later" : "Changes requested";
}

export function historyRows(receipts, escapeHtml, reviewHistoryWhen) {
  return '<p class="review-history-hint">Undo removes an acceptance. The file stays as it is and goes back to review.</p>'
    + '<ul class="review-history-list">' + receipts.map((receipt) => {
      const reason = receipt.action === "accept" && receipt.status === "verified" && !receipt.undo?.available ? REVIEW_HISTORY_REASONS[receipt.undo?.reason] || "" : "";
      return '<li><div class="review-history-what"><strong>' + escapeHtml(receipt.path || (receipt.count ? receipt.count + " files" : "")) + '</strong>'
        + '<span>' + escapeHtml([receipt.projectTitle, reviewHistoryLabel(receipt), reviewHistoryWhen(receipt.committedAt)].filter(Boolean).join(" · ")) + '</span>'
        + (reason ? '<span>' + escapeHtml(reason) + '</span>' : "") + '</div>'
        + (receipt.undo?.available ? '<button type="button" class="file-action" data-review-undo="' + escapeHtml(receipt.id) + '">' + (receipt.action === "trust-current" ? "Undo this trust" : "Undo this acceptance") + '</button>' : "")
        + '</li>';
    }).join("") + '</ul>';
}
