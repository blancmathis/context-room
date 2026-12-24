/** What both pages (the classic one and the new one) follow for the proposal of a team.
 *
 *   contextRoomProposalIsOpenable, contextRoomProposalBlockedState   can it be reviewed now, and why not.
 *   contextRoomProposalOpenFailure      what a refusal of the server means: another version, a conflict, closed, to repair…
 *   contextHubStatusLabel, contextRoomProposalReviewState            the words of its state.
 *   terminalAcceptanceResponseIsVerified, terminalRejectionResponseIsVerified   the server proved it: only then is it said to be done. */
// #region the classic page inlines this text
function contextRoomProposalIsOpenable(item) {
  return Boolean(
    item
    && item.type === "shared"
    && item.available !== false
    && !item.authorityViolation
    && !item.hasConflict
    && ["ready", "in_review", "updated"].includes(item.reviewStatus),
  );
}

function contextRoomProposalBlockedState(item) {
  const status = String(item?.reviewStatus || "");
  if (contextRoomProposalIsOpenable(item)) return null;
  if (status === "acceptance_recovery_required") {
    return {
      phase: "recovery_required",
      code: "shared-proposal-terminal",
      message: item.authorityMessage || "This exact proposal already has an acceptance commit on main, but its owner decision receipt must be recovered before review.",
      details: { reviewStatus: status, acceptedCommit: item.acceptedCommit || "", proposalHead: item.head || "" },
    };
  }
  if (status === "accepted") {
    return {
      phase: "terminal",
      code: "shared-proposal-terminal",
      message: "Acceptance is already recorded for this exact proposal. Refresh or recover its terminal evidence instead of opening another review.",
      details: { reviewStatus: status, proposalHead: item.head || "" },
    };
  }
  if (["merged", "rejected"].includes(status)) {
    return {
      phase: "terminal",
      code: "shared-proposal-terminal",
      message: "This exact proposal is already " + status + " and cannot be reviewed again.",
      details: { reviewStatus: status, proposalHead: item?.head || "" },
    };
  }
  if (item?.authorityViolation || [
    "unverified_rejection",
    "rejection_archive_missing",
    "externally_deleted",
    "recovery_required",
    "external_merge_recovery_required",
    "terminal_conflict_recovery_required",
  ].includes(status)) {
    return {
      phase: "recovery_required",
      code: "shared-proposal-authority-recovery-required",
      message: item?.authorityMessage || "This proposal needs explicit authority recovery before review can continue.",
      details: { reviewStatus: status || "recovery_required", proposalHead: item?.head || "" },
    };
  }
  if (item?.hasConflict) {
    return {
      phase: "conflict",
      code: "shared-proposal-conflict",
      message: "Accepted main conflicts with this exact proposal revision. Resolve and republish it before review.",
      details: { reviewStatus: "conflict", proposalHead: item.head || "" },
    };
  }
  if (item?.available === false) {
    return {
      phase: "not_found",
      code: "shared_context_proposal_not_found",
      message: item?.authorityMessage || "This exact proposal revision is not currently available.",
      details: { reviewStatus: status || "not_found", proposalHead: item?.head || "" },
    };
  }
  return {
    phase: "error",
    code: "shared_context_proposal_not_openable",
    message: "This proposal is not in an active review state. Refresh its status before trying again.",
    details: { reviewStatus: status || "unknown", proposalHead: item?.head || "" },
  };
}

function contextRoomProposalOpenFailure(error) {
  const code = String(error?.code || "shared_context_review_open_failed");
  const details = error?.details && typeof error.details === "object" ? error.details : null;
  const reviewStatus = String(details?.reviewStatus || "");
  let phase = "error";
  if (code.includes("stale") || code.includes("head_mismatch")) phase = "stale";
  else if (code.includes("not_found") || code.includes("identity_incomplete") || code.includes("ambiguous") || Number(error?.status) === 404) phase = "not_found";
  else if (
    details?.authorityViolation
    || [
      "acceptance_recovery_required",
      "unverified_rejection",
      "rejection_archive_missing",
      "externally_deleted",
      "recovery_required",
      "external_merge_recovery_required",
      "terminal_conflict_recovery_required",
    ].includes(reviewStatus)
    || code.includes("authority")
  ) phase = "recovery_required";
  else if (code.includes("conflict") || reviewStatus === "conflict") phase = "conflict";
  else if (code === "shared-proposal-terminal" || ["accepted", "merged", "rejected"].includes(reviewStatus)) phase = "terminal";
  return {
    phase,
    code,
    message: String(error?.message || "Context Room could not open this exact proposal review."),
    details,
  };
}

function contextHubStatusLabel(status, count = 0) {
  return ({
    externally_deleted: "Recovery required",
    unverified_rejection: "Recovery required",
    rejection_archive_missing: "Recovery required",
    acceptance_recovery_required: "Recovery required",
    recovery_required: "Recovery required",
    external_merge_recovery_required: "Recovery required",
    terminal_conflict_recovery_required: "Recovery required",
    conflict: "Conflict",
    updated: "Updated after review",
    ready: "Ready to review",
    in_review: "Review in progress",
    accepted: "Acceptance recorded · main unconfirmed",
    merged: "Merged",
    rejected: "Rejected",
    local_changes: count + " local file" + (count === 1 ? "" : "s"),
    clean: "Local queue clear",
    shared_proposals: count + " proposal" + (count === 1 ? "" : "s"),
    shared_clear: "No proposals",
    verified: "Verified",
    unavailable: "Folder unavailable",
  })[status] || "Available";
}

function contextRoomProposalReviewState(item) {
  if (contextRoomProposalBlockedState(item)?.phase === "recovery_required") return { key: "critical", label: "Recovery required" };
  if (item.hasConflict) return { key: "conflict", label: "Conflict" };
  if (!contextRoomProposalIsOpenable(item)) return { key: "critical", label: contextHubStatusLabel(item.reviewStatus, item.fileCount || 0) };
  if (Number(item.mainAdvancedBy || 0) > 0) return { key: "updated", label: "Re-review required" };
  return {
    key: item.reviewStatus || "ready",
    label: contextHubStatusLabel(item.reviewStatus, item.fileCount || 0),
  };
}

function terminalAcceptanceResponseIsVerified(result, review) {
  if (!result || typeof result !== "object" || Array.isArray(result)) return false;
  const exactCommit = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
  const expectedDefaultBranch = String(review?.defaultBranch || "main").trim() || "main";
  const hubRefreshStatus = result.hubRefresh?.status;
  return result.accepted === true
    && result.deliveryVerified === true
    && result.proposal === review?.proposal
    && result.proposalHead === review?.proposalHead
    && typeof result.commit === "string"
    && exactCommit.test(result.commit)
    && typeof result.verifiedRemoteHead === "string"
    && exactCommit.test(result.verifiedRemoteHead)
    && result.commit === result.verifiedRemoteHead
    && result.defaultBranch === expectedDefaultBranch
    && (hubRefreshStatus === "complete" || hubRefreshStatus === "pending")
    && typeof result.flashToken === "string"
    && /^[A-Za-z0-9_-]{32}$/.test(result.flashToken);
}

function hostedRejectionBranchIsVerified(value, prefixValue) {
  const branch = String(value || "");
  const prefix = String(prefixValue || "");
  const prefixSegments = prefix.endsWith("/") ? prefix.slice(0, -1).split("/") : [];
  return Boolean(
    prefix
    && prefix === prefix.trim()
    && prefix.length <= 500
    && prefix.endsWith("/")
    && !prefix.startsWith("-")
    && !prefix.startsWith("/")
    && !prefix.includes("..")
    && !prefix.includes("//")
    && !prefix.includes("@{")
    && !/[\x00-\x20\x7f~^:?*\[\\]/.test(prefix)
    && prefixSegments.every((segment) => segment && !segment.startsWith(".") && !segment.endsWith(".") && !segment.endsWith(".lock"))
    && branch
    && branch === branch.trim()
    && branch.length <= 500
    && branch.startsWith(prefix)
    && !branch.startsWith("-")
    && !branch.startsWith("/")
    && !branch.endsWith("/")
    && !branch.endsWith(".")
    && !branch.includes("..")
    && !branch.includes("//")
    && !branch.includes("@{")
    && !/[\x00-\x20\x7f~^:?*\[\\]/.test(branch)
    && branch.split("/").every((segment) => segment && !segment.startsWith(".") && !segment.endsWith(".lock"))
  );
}

function terminalRejectionResponseIsVerified(result, review) {
  const rejectionPrefix = result?.rejectionPrefix || review?.rejectionPrefix || "rejected/";
  return Boolean(
    result
    && typeof result === "object"
    && !Array.isArray(result)
    && result.rejected === true
    && result.proposal === review?.proposal
    && result.proposalHead === review?.proposalHead
    && typeof result.rejectionBranch === "string"
    && hostedRejectionBranchIsVerified(result.rejectionBranch, rejectionPrefix)
    && ["complete", "pending"].includes(result.hubRefresh?.status)
    && typeof result.flashToken === "string"
    && /^[A-Za-z0-9_-]{32}$/.test(result.flashToken)
  );
}
// #endregion

export { contextRoomProposalIsOpenable, contextRoomProposalBlockedState, contextRoomProposalOpenFailure, contextHubStatusLabel, contextRoomProposalReviewState, terminalAcceptanceResponseIsVerified, hostedRejectionBranchIsVerified, terminalRejectionResponseIsVerified };
