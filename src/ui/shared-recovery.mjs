/** The Shared update of a project that stopped halfway, and its name. The classic page (app.mjs) writes the text between the
 * two marks in its own script, as for create.mjs; every screen of the new page needs it, so it stays small and alone. */
// #region recovery
function contextHubProjectSharedRecovery(project) {
  const candidates = [
    ...(Array.isArray(project?.sharedRecoveries) ? project.sharedRecoveries : []),
    project?.sharedRecovery,
    ...(Array.isArray(project?.worktrees) ? project.worktrees.map((worktree) => worktree?.sharedRecovery) : []),
  ];
  return candidates.find((recovery) => (
    recovery?.status === "recovery-required"
    && String(recovery.transactionId || "").trim()
    && String(recovery.projectId || "").trim()
    && String(recovery.logicalProjectId || "").trim()
  )) || null;
}

function contextHubSharedRecoveryOperationLabel(recovery) {
  const operation = String(recovery?.operation || "").trim().toLowerCase();
  if (operation === "connect") return "Connect project";
  if (operation === "disconnect") return "Disconnect project";
  return operation ? operation.replace(/[-_]+/g, " ") : "Shared context update";
}
// #endregion

export { contextHubProjectSharedRecovery, contextHubSharedRecoveryOperationLabel };
