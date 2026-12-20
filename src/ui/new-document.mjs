// Only loaded when a person asks to create a document. Keep writes tied to that location.
/* global state, el, api, escapeHtml, normalizeUiPath, slugifyUiId, documentIdForUiPath, renderTemplateOptions,
   goHub, setStatus, linesFromTextarea, parentDirectoryFromUiPath, loadFiles, selectFile, IS_GLOBAL_CONTEXT_ROOM,
   openContextHubProject */

export function renderNewDocPanel() {
  const holder = el("newDocPanel");
  if (!holder || !state.pendingMarkdown) return;
  const pending = state.pendingMarkdown;
  const initialPath = splitMarkdownPath(pending.path);
  const initialFolder = initialPath.folder || pending.directory || "";
  const initialFileName = initialPath.fileName || markdownFileNameFromName(pending.title);
  const initialPreview = markdownPathFromParts(initialFolder, initialFileName);
  const initialId = documentIdForUiPath(initialPreview);
  holder.innerHTML = '<div class="markdown-create" data-structured-doc-form>' +
    '<div class="settings-field new-doc-title-field"><label for="markdownCreateTitle">Title</label><input id="markdownCreateTitle" value="' + escapeHtml(pending.title) + '" /></div>' +
    '<div class="settings-field path-picker-field"><div class="path-picker" data-path-picker>' +
      '<input id="markdownCreateFolder" type="hidden" value="' + escapeHtml(initialFolder) + '" />' +
      '<input id="markdownCreatePath" type="hidden" value="' + escapeHtml(initialPreview) + '" />' +
      '<div class="path-picker-main">' +
        '<div class="path-picker-control"><span class="path-picker-control-title">Location</span><div class="locked-folder-display"><code id="markdownCreateFolderDisplay">' + escapeHtml(pathFolderLabel(initialFolder)) + '</code></div></div>' +
        '<div class="path-picker-control"><label class="path-picker-control-title" for="markdownCreateFileName">File</label><input id="markdownCreateFileName" aria-label="File name" data-auto-name="true" value="' + escapeHtml(initialFileName) + '" /></div>' +
      '</div>' +
      '<div class="path-picker-preview"><span>Save as</span><code id="markdownCreatePathPreview">' + escapeHtml(initialPreview) + '</code></div>' +
    '</div></div>' +
    '<details class="document-options"><summary>Template and dependencies</summary>' +
    '<div class="settings-field new-doc-compact-field"><label for="markdownCreateTemplate">Template</label><select id="markdownCreateTemplate">' + renderTemplateOptions("context-golden") + '</select></div>' +
    '<div class="settings-field"><label for="markdownCreateId">Document ID</label><input id="markdownCreateId" data-auto-id="true" value="' + escapeHtml(initialId) + '" pattern="[a-z0-9]+(?:-[a-z0-9]+)*(?:\\.[a-z0-9]+(?:-[a-z0-9]+)*)+" /><small>Stable lowercase identity. It stays the same when the file moves.</small></div>' +
    '<div class="settings-field paths"><label for="markdownCreateDependencies">Depends on</label><textarea id="markdownCreateDependencies" placeholder="one document ID per line"></textarea><small>Only direct dependencies that should trigger re-review when they change.</small></div>' +
    '</details><p role="alert" id="newDocumentError"></p>' +
    '<div class="new-doc-actions"><button id="cancelStructuredMarkdown" class="secondary" type="button">Cancel</button><button id="createStructuredMarkdown" class="primary" type="button">Create file</button></div>' +
  '</div>';
  el("markdownCreateTitle")?.addEventListener("input", suggestStructuredMarkdownPath);
  el("markdownCreateFileName")?.addEventListener("input", () => {
    el("markdownCreateFileName").dataset.autoName = "false";
    updateStructuredMarkdownPath();
  });
  el("markdownCreateId")?.addEventListener("input", () => { el("markdownCreateId").dataset.autoId = "false"; });
  el("markdownCreateFileName")?.addEventListener("blur", normalizeStructuredFileName);
  el("cancelStructuredMarkdown")?.addEventListener("click", () => goHub());
  el("createStructuredMarkdown")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try { await createStructuredMarkdownFromWizard(pending); }
    catch (error) {
      if (state.pendingMarkdown === pending) {
        el("newDocumentError").textContent = error.message;
        setStatus(error.message);
      }
    } finally { button.disabled = false; }
  });
  el("markdownCreateTitle")?.select();
  updateStructuredMarkdownPath();
}

function suggestStructuredMarkdownPath() {
  const title = el("markdownCreateTitle")?.value || "New document";
  const fileName = el("markdownCreateFileName");
  if (fileName && fileName.dataset.autoName !== "false") fileName.value = markdownFileNameFromName(title);
  updateStructuredMarkdownPath();
}

function pathFolderLabel(folder = "") {
  return folder ? normalizeUiPath(folder).replace(/\/$/, "") + "/" : "project root";
}

function splitMarkdownPath(relPath = "") {
  const normalized = normalizeUiPath(relPath);
  const parts = normalized.split("/").filter(Boolean);
  const fileName = parts.pop() || "";
  return { folder: parts.join("/"), fileName };
}

function markdownFileNameFromName(name) {
  const raw = String(name || "").trim().replace(/\.md$/i, "");
  const slug = slugifyUiId(raw) || "new-document";
  return slug + ".md";
}

function markdownPathFromParts(folder, fileName) {
  const cleanFolder = normalizeUiPath(folder).replace(/^\/+/, "").replace(/\/{2,}/g, "/").replace(/\/$/, "");
  const cleanFileName = markdownFileNameFromName(fileName);
  return (cleanFolder ? cleanFolder + "/" : "") + cleanFileName;
}

function updateStructuredMarkdownPath() {
  const folder = normalizeUiPath(el("markdownCreateFolder")?.value || "").replace(/^\/+/, "").replace(/\/{2,}/g, "/").replace(/\/$/, "");
  const fileName = el("markdownCreateFileName")?.value || el("markdownCreateTitle")?.value || "New document";
  const relPath = markdownPathFromParts(folder, fileName);
  const pathInput = el("markdownCreatePath");
  const folderInput = el("markdownCreateFolder");
  const folderDisplay = el("markdownCreateFolderDisplay");
  const preview = el("markdownCreatePathPreview");
  if (pathInput) pathInput.value = relPath;
  if (folderInput) folderInput.value = folder;
  if (folderDisplay) folderDisplay.textContent = pathFolderLabel(folder);
  if (preview) preview.textContent = relPath;
  const idInput = el("markdownCreateId");
  if (idInput && idInput.dataset.autoId !== "false") idInput.value = documentIdForUiPath(relPath);
  if (state.pendingMarkdown) {
    state.pendingMarkdown.path = relPath;
    state.pendingMarkdown.directory = folder;
  }
  if (state.page === "new-doc") {
    el("path").textContent = relPath;
    el("meta").textContent = folder ? "folder: " + folder : "project root";
  }
  return relPath;
}

function normalizeStructuredFileName() {
  const input = el("markdownCreateFileName");
  if (!input) return;
  input.value = splitMarkdownPath(markdownPathFromParts("", input.value)).fileName;
  updateStructuredMarkdownPath();
}

async function createStructuredMarkdownFromWizard(pending) {
  if (state.pendingMarkdown !== pending || state.page !== "new-doc") return;
  const projectId = pending.projectId;
  if (IS_GLOBAL_CONTEXT_ROOM && (!projectId || projectId !== state.activeProjectLocationId)) throw new Error("The project changed. Open the document form again.");
  const title = el("markdownCreateTitle")?.value.trim() || "New document";
  const relPath = normalizeUiPath(updateStructuredMarkdownPath() || el("markdownCreatePath")?.value || "");
  if (!relPath) throw new Error("New markdown path is required");
  const metadata = {
    id: el("markdownCreateId")?.value.trim() || documentIdForUiPath(relPath),
    depends_on: linesFromTextarea("markdownCreateDependencies"),
  };
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)+$/.test(metadata.id)) throw new Error("Document ID must use lowercase dot-separated segments with optional internal hyphens.");
  setStatus("creating structured doc...");
  const result = await api("/api/markdown/create", {
    targetProjectId: projectId,
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      path: relPath,
      title,
      templateId: el("markdownCreateTemplate")?.value || "context-golden",
      applyTemplate: true,
      metadata,
    }),
  });
  if (pending !== state.pendingMarkdown || projectId !== state.activeProjectLocationId || state.page !== "new-doc") return;
  const parent = parentDirectoryFromUiPath(result.path);
  if (parent) state.expanded.add(parent);
  state.pendingMarkdown = null;
  if (IS_GLOBAL_CONTEXT_ROOM) return openContextHubProject(projectId, { filePath: result.path, pushHistory: true });
  await loadFiles();
  await selectFile(result.path, { revealInExplorer: true });
  setStatus("structured doc created");
}
