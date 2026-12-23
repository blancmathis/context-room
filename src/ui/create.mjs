/** What both pages (the classic one and /?ui=juice) follow to create a document, and to name what waits after a project is added.
 *
 *   slugifyUiId          a title as a file or folder name.
 *   documentIdForUiPath  the document ID a path gives, until a person writes another one.
 *   contextHubProjectSharedRecovery, contextHubSharedRecoveryOperationLabel
 *                        the Shared update of a project that stopped halfway, and its name.
 *
 * The functions between the two region marks call nothing outside: the classic page (app.mjs) reads this file and writes that
 * text in its own script. The names of the files are only for the form of a new document: new-document.mjs and the new page import them.
 */
// #region create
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

function slugifyUiId(value) {
  return String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
}

function documentIdForUiPath(relPath = "") {
  const segments = String(relPath || "").replaceAll("\\", "/").replace(/^\.\//, "").trim().replace(/\.(?:md|mdx|html?)$/i, "").replace(/(?:^|\/)index$/i, "").replace(/_target$/i, "").toLowerCase().split("/")
    .map((segment) => segment.replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "")).filter(Boolean);
  if (segments[0] === "docs") segments.shift();
  if (segments.length < 2) segments.unshift("document");
  return segments.join(".") || "document.untitled";
}
// #endregion

export { slugifyUiId, documentIdForUiPath, contextHubProjectSharedRecovery, contextHubSharedRecoveryOperationLabel };

export function markdownFileNameFromName(name) {
  const raw = String(name || "").trim().replace(/\.md$/i, "");
  return (slugifyUiId(raw) || "new-document") + ".md";
}

/** Why this document ID cannot be used, or nothing. */
export function documentIdProblem(id) {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)+$/.test(id) ? "" : "Document ID must use lowercase dot-separated segments with optional internal hyphens.";
}

/** The body of POST /api/markdown/create for a document made from a template. */
export function markdownCreateBody({ path, title, templateId, id, dependsOn }) {
  return { path, title, templateId: templateId || "context-golden", applyTemplate: true, metadata: { id, depends_on: String(dependsOn || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean) } };
}
