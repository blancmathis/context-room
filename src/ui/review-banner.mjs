// Accept from the review card of a doc still in « To review » opened alone (tree, URL, reload), loaded on the
// first choice. The shown version becomes the review base, then it is marked verified (as the review flow does).
// T-c1 P1-6: Reject goes through the review of the file (app.mjs), where it has a true effect.
let busy;
export async function decideDocReview(app) {
  const { state } = app;
  const path = state.selected;
  if (!path || state.dirty || busy) return;
  busy = 1;
  const buttons = [...document.querySelectorAll("[data-review-flow]")];
  buttons.forEach((button) => { button.disabled = true; });
  try {
    const requests = app.reviewFlowDecisionRequests(app.reviewFlowDecisionFor({ id: path }, "verified", { diskHash: state.savedHash }));
    await app.api(...requests.baseline);
    await app.api(...requests.review);
    state.reviewHistoryStale = true;
    app.noteReviewsDecided(state.activeProjectLocationId, [path]);
    state.docqa = await app.api("/api/docqa");
    app.renderFiles({ force: true });
    if (state.selected !== path) return;
    // Read the file again: the card leaves with the queue entry.
    await app.selectFile(path, { pushHistory: false, revealInExplorer: false, forceReload: true });
    app.setStatus("Accepted " + path.split("/").pop() + ".");
    return true;
  } catch (error) {
    app.setStatus((error?.code === "review_revision_conflict" ? "a newer version is waiting · " : "") + (error?.message || error));
  } finally {
    busy = 0;
    buttons.forEach((button) => { button.disabled = false; });
  }
}
