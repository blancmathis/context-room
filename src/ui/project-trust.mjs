// « Trust the current versions »: the dialog that lists the files, then accepts them on a yes (lot T, 2026-11-30).
// Loaded on demand by the banner of the project page, by ⋯ and by a new project. Only a person presses Trust.

/* global state, IS_HOSTED_CONTEXT_ROOM, setStatus, api, showConfirmDialog, settleReviewFlowSavesBeforeBulkReview,
   refreshReviewCachesAfterBulkReview, refreshContextHubReviewQueueAfterUndo, noteReviewsDecided */

const SCOPE = "Shorten Documents to review in Settings, or review the files one by one.";
// Why one trust leaves a file out: the reason the server gives for each file.
const WHY = {
  staged_content_differs: "its staged content differs from the file on disk",
  unreadable: "it cannot be read",
  accepted_at_git_top_level: "it is already accepted from the top folder of its Git repository",
};

/** One sentence per file left out, with its own reason; a long list ends with a count. */
export function leftOut(excluded, rows = 8) {
  const list = excluded || [];
  if (!list.length) return "";
  return " " + list.length + (list.length === 1 ? " file is" : " files are") + " left out. "
    + list.slice(0, rows).map((item) => item.path + ": " + (WHY[item.reason] || "it cannot be trusted now") + ".").join(" ")
    + (list.length > rows ? " And " + (list.length - rows) + " more." : "");
}

export async function showTrustCurrentVersionsDialog(projectId, projectTitle = "", { afterAdd = false, trigger = null } = {}) {
  if (!projectId || IS_HOSTED_CONTEXT_ROOM) return;
  if (trigger?.getAttribute("aria-busy") === "true") return;
  // Listing a large project takes seconds: the button says so and cannot be pressed twice.
  const triggerLabel = trigger?.textContent || "";
  if (trigger) { trigger.disabled = true; trigger.setAttribute("aria-busy", "true"); trigger.textContent = "Listing files…"; }
  let preview;
  try {
    preview = await api("/api/context-hub/trust-current?projectId=" + encodeURIComponent(projectId));
  } catch (error) {
    if (!afterAdd) setStatus(error.message || "The list of files could not be read.");
    return;
  } finally {
    if (trigger?.isConnected) { trigger.disabled = false; trigger.removeAttribute("aria-busy"); trigger.textContent = triggerLabel; }
  }
  if (preview?.reason === "too_many_files") {
    setStatus("This project has " + preview.count + " files waiting, more than the " + preview.maxFiles + " one trust can take. " + SCOPE);
    return;
  }
  if (!preview?.offered || !preview.items?.length) {
    if (!afterAdd) setStatus(preview?.reason === "has_accepted_versions" ? "This project already has accepted versions. Review its files one by one."
      : preview?.excluded?.length ? "No file can be trusted now." + leftOut(preview.excluded, 3) : "No file is waiting for a first acceptance.");
    return;
  }
  const count = preview.items.length;
  const plural = count === 1 ? "" : "s";
  const requestId = crypto.randomUUID();
  showConfirmDialog({
    title: "Trust the current versions?",
    body: (afterAdd ? "Project added. " : "") + count + " file" + plural + (projectTitle ? " in " + projectTitle : "") + (count === 1 ? " has" : " have") + " no accepted version yet, so agents get none of them. "
      + "Trusting accepts each file below exactly as it is now. One receipt records it, and you can undo it from Recent decisions for 30 days. "
      + "Later changes still go to review." + leftOut(preview.excluded),
    listItems: preview.items.map((item) => item.path),
    listLabel: count + " file" + plural + " to trust",
    confirmLabel: "Trust " + count + " file" + plural,
    confirmPendingLabel: "Trusting…",
    confirmVariant: "primary",
    focusCancel: true,
    onConfirm: async () => {
      await settleReviewFlowSavesBeforeBulkReview();
      let done;
      try {
        done = await api("/api/context-hub/trust-current", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ projectId, items: preview.items, requestId }),
        });
      } catch (error) {
        if (error?.code === "trust_current_stale") throw new Error("Files changed since this list was shown. Nothing was trusted. Cancel, then open it again to see the new list.");
        if (error?.code === "review_control_file_too_large") throw new Error("This project has too many files to trust in one step. Nothing was trusted. " + SCOPE);
        throw error;
      }
      state.reviewHistoryStale = true;
      // T-c1 P1-9: the project page says it in full, with Undo (project-more.mjs); the receipt serves that Undo.
      const receipt = done?.receipt?.id ? { ...done.receipt, projectId, count } : null;
      if (receipt) state.reviewHistory = [receipt, ...(state.reviewHistory || []).filter((entry) => entry.id !== receipt.id)];
      state.trustDone = receipt;
      setStatus("Trusted " + count + " current version" + plural + " · undo from Recent decisions");
      // A large Hub rescans for seconds: the page follows the trust now.
      const hub = state.contextHub || {};
      for (const project of hub.projects || []) {
        const places = [project, ...project.worktrees || []];
        if (!places.some((place) => place.id === projectId)) continue;
        for (const place of places) if (place === project || place.id === projectId) Object.assign(place, { trustOffered: false, localReviewCount: Math.max(0, Number(place.localReviewCount || 0) - count) });
      }
      // T-c1 F6: the rows of the trusted files leave the page too (the count is already taken above).
      noteReviewsDecided(projectId, preview.items.map((item) => item.path), true);
      refreshReviewCachesAfterBulkReview(projectId);
      await refreshContextHubReviewQueueAfterUndo();
    },
  });
}
