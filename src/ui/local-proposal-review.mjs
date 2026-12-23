import { bytesOf, canDraw, drawOnPicture, drawingPath, extensionOf, isDiagram, isOpaque, lineEndingOf, mountPdf, notebookDrawing, permissionsOf, pictureType, renderDiagram, textOf } from '/assets/ui/proposal-media.mjs';

function element(tag, text = "", className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

export async function openLocalProposalReview({ item, api, scopeKey, onChange }) {
  document.querySelector("dialog.local-proposal-review")?.close();
  const dialog = element("dialog", "", "local-proposal-review");
  dialog.setAttribute("aria-label", item.title);
  const styles = element("style");
  styles.textContent = `
    dialog.local-proposal-review { width: min(1100px, calc(100vw - 32px)); max-height: calc(100dvh - 32px); padding: var(--dialog-gutter, 24px); background: var(--surface-floating, #252526); color: var(--text, #d4d4d4); border: 1px solid var(--line, #777778); border-radius: 12px; }
    .local-proposal-review::backdrop { background: rgb(0 0 0 / .65); }
    .local-proposal-review header, .local-proposal-review footer, .local-proposal-review nav { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
    .local-proposal-review h2 { margin: 0; flex: 1; font-size: 20px; }
    .local-proposal-review nav { margin-block: 20px; }
    .local-proposal-review button[aria-current=true] { outline: 2px solid var(--accent, #569cd6); outline-offset: 2px; }
    .local-proposal-review .local-proposal-versions { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(320px, 100%), 1fr)); gap: 20px; }
    .local-proposal-review section { min-width: 0; }
    .local-proposal-review h3 { overflow-wrap: anywhere; font-size: 14px; margin: 0 0 12px; }
    .local-proposal-review textarea, .local-proposal-review pre, .local-proposal-review iframe { box-sizing: border-box; width: 100%; min-height: 320px; max-height: 55dvh; overflow: auto; padding: 16px; margin: 0; border: 1px solid var(--line, #777778); border-radius: 6px; color: var(--text, #d4d4d4); background: var(--file-bg, #1e1e1e); font: 14px/1.65 ui-monospace, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
    .local-proposal-review textarea { display: block; height: 320px; resize: vertical; }
    .local-proposal-review img { max-width: 100%; max-height: 55dvh; object-fit: contain; }
    .local-proposal-review .local-proposal-diagram { margin-top: 16px; overflow: auto; }
    .local-proposal-review .local-proposal-diagram svg { display: block; width: 100%; height: auto; max-width: 100%; }
    .local-proposal-review footer { justify-content: flex-end; margin-top: 20px; position: sticky; bottom: 0; z-index: 1; padding-block: 10px; background: var(--surface-floating, #252526); }
    .local-proposal-review [role=status] { min-height: 24px; margin-top: 12px; color: var(--muted, #9a9a9a); }
    .local-proposal-review .local-proposal-blocks { margin-bottom: 20px; }
    .local-proposal-review .local-proposal-checks { margin-bottom: 20px; padding: 12px 16px; border: 2px solid currentColor; border-radius: 12px; }
    .local-proposal-review .local-proposal-checks ul { margin: 8px 0 0; padding-left: 20px; }
    .local-proposal-review .local-proposal-blocks p { margin: 0 0 8px; color: var(--muted, #9a9a9a); }
    .local-proposal-review .local-proposal-blocks h4 { margin: 12px 0 8px; font-size: 14px; }
    .local-proposal-review .local-proposal-blocks pre { min-height: 0; max-height: 30dvh; margin-bottom: 8px; border-left: 4px solid var(--muted, #9a9a9a); }
    .local-proposal-review [data-block-group=removed] :is(pre, .local-proposal-block) { border-left-style: dashed; }
    .local-proposal-review .local-proposal-block { max-height: 30dvh; overflow: auto; margin-bottom: 8px; padding: 4px 12px; border-left: 4px solid var(--muted, #9a9a9a); }
    .local-proposal-review [data-block-group=removed] .local-proposal-block { opacity: .75; }
  `;
  dialog.append(styles);
  const header = element("header");
  const close = element("button", "Close", "quiet-button");
  close.type = "button";
  header.append(element("h2", item.title), close);
  const nav = element("nav");
  nav.setAttribute("aria-label", "Changed files");
  const blocksPanel = element("section", "", "local-proposal-blocks");
  blocksPanel.setAttribute("aria-label", "Block check");
  blocksPanel.hidden = true;
  // Documentation warnings for the proposed version (added dead links, likely duplicate). Never a block.
  const checksPanel = element("section", "", "local-proposal-checks");
  checksPanel.setAttribute("aria-label", "Documentation checks");
  checksPanel.hidden = true;
  const versions = element("div", "", "local-proposal-versions");
  const status = element("div");
  status.setAttribute("role", "status");
  const footer = element("footer");
  // Files closed by "Compare with current file" without a decision: who, when and why stay visible.
  const settledPanel = element("section", "", "local-proposal-settled");
  settledPanel.setAttribute("aria-label", "Files closed without a decision");
  const renderSettled = (entries) => {
    const list = (Array.isArray(entries) ? entries : Object.entries(entries || {}).map(([rel, entry]) => ({ ...entry, path: rel })))
      .filter((entry) => entry?.path);
    settledPanel.replaceChildren();
    settledPanel.hidden = !list.length;
    if (!list.length) return;
    const items = element("ul");
    items.append(...list.map((entry) => element("li", `${entry.path}: ${entry.reason === "deleted-both-sides" ? "deleted on both sides" : "already in the project"}. Closed without a decision by you (Compare with current file)${entry.at ? `, ${new Date(entry.at).toLocaleString()}` : ""}. No file was written.`)));
    settledPanel.append(element("h3", "Closed without a decision"), items);
  };
  renderSettled(item.settledFiles);
  dialog.append(header, nav, checksPanel, settledPanel, blocksPanel, versions, status, footer);
  document.body.append(dialog);
  let objectUrls = [];
  let viewers = [];
  let activePath = "";
  let editor = null;
  let initialText = "";
  let lineEnding = "\n";
  let busy = false;
  let drawing = null;
  let importedDrawing = null;
  let notebookCorrection = null;
  let requestId = 0;
  let correctionListener = null;
  let files = [...item.files];
  const isDirty = () => Boolean(editor && editor.value !== initialText || drawing?.dirty || importedDrawing || notebookCorrection);
  const cleanupUrls = () => { objectUrls.forEach((url) => URL.revokeObjectURL(url)); objectUrls = []; viewers.forEach((viewer) => viewer?.destroy?.()); viewers = []; };
  dialog.addEventListener("close", () => { requestId++; cleanupUrls(); dialog.remove(); }, { once: true });
  const mayClose = () => {
    if (busy || isDirty()) { status.textContent = "Save and accept your correction, or undo it before closing."; return false; }
    return true;
  };
  close.addEventListener("click", () => { if (mayClose()) dialog.close(); });
  dialog.addEventListener("cancel", (event) => { if (!mayClose()) event.preventDefault(); });
  const request = (url, options = {}) => api(url, { ...options, headers: {
    ...options.headers, ...(item.projectId ? { "x-context-room-target-project": item.projectId } : {}),
  } });

  function renderVersion(label, bytes, file, editable) {
    const section = element("section");
    section.append(element("h3", label));
    if (bytes === null) { section.append(element("p", label === "Accepted" ? "New document" : label === "Current project file" ? "No file in the project" : "Document removed")); return section; }
    const extension = extensionOf(file.path);
    if (["html", "htm"].includes(extension)) {
      const frame = element("iframe");
      frame.title = `${label}: ${file.path}`;
      frame.setAttribute("sandbox", "");
      if (/<script\b/i.test(textOf(bytes))) {
        const source = element("details");
        source.append(element("summary", "View HTML and JavaScript · scripts off"), element("pre", textOf(bytes)));
        section.append(source);
      }
      frame.srcdoc = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: blob:; style-src \'unsafe-inline\'; font-src data:">' + textOf(bytes);
      section.append(frame);
      if (item.proposalId) {
        const page = new DOMParser().parseFromString(textOf(bytes), "text/html");
        const pending = [...page.querySelectorAll("img[src],link[rel=stylesheet][href]")].map(async (resource) => {
          const reference = resource.getAttribute(resource.tagName === "IMG" ? "src" : "href");
          if (!reference || /^(?:[a-z]+:|\/\/|#)/i.test(reference)) return;
          const resolved = new URL(reference, `https://proposal.invalid/${file.path}`);
          const rel = decodeURIComponent(resolved.pathname.slice(1));
          const data = await request(`/api/docqa/local-proposal-resource?${new URLSearchParams({ proposal: item.proposalId, path: rel, side: editable ? "after" : "before", revision: file.revision })}`);
          if (resource.tagName === "IMG") { resource.setAttribute("src", `data:${data.mimeType};base64,${data.data}`); resource.removeAttribute("srcset"); }
          else { const style = page.createElement("style"); style.textContent = textOf(bytesOf(data.data)); resource.replaceWith(style); }
        });
        Promise.allSettled(pending).then((results) => {
          if (!frame.isConnected) return;
          frame.srcdoc = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: blob:; style-src \'unsafe-inline\'; font-src data:">' + page.documentElement.outerHTML;
          if (results.some((result) => result.status === "rejected")) section.append(element("p", "Some linked assets are absent from this version."));
        });
      }
    } else if (extension === "crnb") {
      import("/assets/ui/notebook-review.mjs").then(({ renderNotebookReview }) => {
        if (!section.isConnected) return;
        return renderNotebookReview(section, { bytes, file, editable, api: request, scopeKey,
          onBusy: value => { busy = value; renderNavigation(); for (const node of footer.querySelectorAll("button")) node.disabled = value; close.disabled = value; },
          onCorrection: contentBase64 => { notebookCorrection = contentBase64; dialog.dispatchEvent(new Event("correction")); },
        });
      }).catch(error => { status.textContent = "Notebook rendering failed: " + error.message; });
    } else if (pictureType(extension)) {
      const image = element("img");
      image.alt = `${label}: ${file.path}`;
      const type = pictureType(extension);
      image.src = URL.createObjectURL(new Blob([bytes], { type }));
      objectUrls.push(image.src);
      section.append(image);
      if (editable && canDraw(extension)) {
        const draw = element("button", "Draw on image", "quiet-button"); draw.type = "button";
        section.append(draw);
        draw.addEventListener("click", async () => {
          try {
            // The drawing says at once that it is clean, before it is known here.
            drawing = await drawOnPicture(image, { path: file.path, type, busy: () => busy, changed: () => dialog.dispatchEvent(new Event("correction")) });
            image.hidden = true; draw.remove(); section.append(...drawing.tools); dialog.dispatchEvent(new Event("correction"));
          } catch (error) { status.textContent = error.message; }
        });
      }
    } else if (extension === "pdf") {
      // The reader that opens a PDF elsewhere also shows it here; without it, say what the file is.
      const host = element("div", "", "local-proposal-pdf");
      host.style.cssText = "min-height:60dvh;display:grid";
      section.append(host);
      mountPdf(host, bytes, { label, path: file.path, revision: file.revision, projectId: item.projectId, here: () => section.isConnected })
        .then((viewer) => { if (viewer) viewers.push(viewer); })
        .catch(() => { host.replaceChildren(element("p", `${bytes.length.toLocaleString()} bytes. The PDF reader is unavailable here.`)); });
    } else if (isOpaque(extension, bytes)) {
      section.append(element("p", `${bytes.length.toLocaleString()} bytes. Integrated preview is not available for this format yet.`));
    } else if (editable) {
      editor = element("textarea");
      const original = textOf(bytes);
      lineEnding = lineEndingOf(original);
      editor.value = original;
      initialText = editor.value;
      editor.setAttribute("aria-label", `Proposed content: ${file.path}`);
      editor.spellcheck = false;
      section.append(editor);
    } else section.append(element("pre", textOf(bytes)));
    if (isDiagram(extension)) {
      const preview = element("div", "", "local-proposal-diagram"); preview.setAttribute("aria-label", `${label} diagram`); section.append(preview);
      renderDiagram(textOf(bytes), preview);
      if (editable && editor) {
        const sourceEditor = editor; let timer;
        sourceEditor.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => renderDiagram(sourceEditor.value, preview), 250); });
      }
    }
    return section;
  }

  // Identical blocks stay folded; only removed and new or rewritten blocks need reading.
  let blockMap = item.type === "local-proposal" && item.proposalId
    ? request(`/api/docqa/local-proposal-blocks?proposal=${encodeURIComponent(item.proposalId)}`).catch(() => null)
    : Promise.resolve(null);
  function renderBlocks(map, file) {
    const entry = map?.revision === file.revision ? map.files.find((candidate) => candidate.path === file.path) : null;
    blocksPanel.replaceChildren();
    blocksPanel.hidden = !entry;
    if (!entry) return;
    const moved = entry.moved.reduce((total, source) => total + source.blocks, 0);
    const { summary } = map;
    const identical = summary.unchanged + summary.moved;
    blocksPanel.append(element("p", `Whole proposal: ${identical} identical block${identical === 1 ? "" : "s"}, ${summary.removed} removed, ${summary.added} new or rewritten. An identical block explains a move; it accepts nothing.`));
    const parts = [entry.removed.length && `${entry.removed.length} removed`, entry.added.length && `${entry.added.length} new or rewritten`, entry.unchanged + moved && `${entry.unchanged + moved} identical`].filter(Boolean);
    blocksPanel.append(element("h3", `This file: ${parts.join(" · ") || "no text blocks"}`));
    if (moved) {
      const details = element("details");
      details.append(element("summary", `${moved} moved here unchanged`), ...entry.moved.map((source) => element("p", `${source.blocks} from ${source.from}`)));
      blocksPanel.append(details);
    }
    for (const [group, label, list] of [["removed", "Removed", entry.removed], ["added", "New or rewritten", entry.added]]) {
      if (!list.length) continue;
      const holder = element("div");
      holder.dataset.blockGroup = group;
      holder.append(element("h4", `${label} (${list.length})`));
      // Lot I: a Markdown block reads with the review screen's rendering (renderMarkdownLines in app.mjs).
      const markdown = /\.(md|markdown)$/i.test(file.path) && typeof renderMarkdownLines === "function";
      for (const block of list) {
        if (!markdown) { holder.append(element("pre", block.text)); continue; }
        const view = element("div", "", "local-proposal-block markdown-view");
        view.innerHTML = renderMarkdownLines(block.text);
        holder.append(view);
      }
      blocksPanel.append(holder);
    }
  }

  function renderChecks(checks) {
    const list = Array.isArray(checks) ? checks.filter((check) => ["dead_link", "duplicate_doc", "duplicate_partial", "checks_unavailable"].includes(check?.type)) : [];
    checksPanel.replaceChildren();
    checksPanel.hidden = !list.length;
    if (!list.length) return;
    const items = element("ul");
    items.append(...list.slice(0, 8).map((check) => element("li", check.type === "dead_link" ? `Line ${check.line}: ${check.message}` : check.message)));
    checksPanel.append(element("h3", "Documentation checks"), items, element("p", "A warning: you can still accept."));
  }

  function renderNavigation() {
    nav.replaceChildren();
    for (const file of files) {
      const button = element("button", file, "quiet-button");
      button.type = "button";
      button.setAttribute("aria-current", String(file === activePath));
      button.disabled = busy;
      button.addEventListener("click", () => {
        if (isDirty()) { status.textContent = "Save and accept your correction, or undo it before switching files."; return; }
        openFile(file).catch((error) => { status.textContent = error.message; });
      });
      nav.append(button);
    }
  }

  async function openFile(filePath) {
    const serial = ++requestId;
    busy = true;
    activePath = filePath;
    editor = null;
    drawing = null;
    importedDrawing = null;
    notebookCorrection = null;
    footer.replaceChildren();
    renderNavigation();
    status.textContent = "Loading versions…";
    try {
      const file = await request(item.type === "shared-asset" ? `/api/docqa/shared-asset-file?path=${encodeURIComponent(filePath)}` : item.type === "local-asset" ? `/api/docqa/asset-file?path=${encodeURIComponent(filePath)}` : `/api/docqa/local-proposal-file?proposal=${encodeURIComponent(item.proposalId)}&path=${encodeURIComponent(filePath)}`);
      if (serial !== requestId || !dialog.isConnected) return;
      cleanupUrls();
      versions.replaceChildren(renderVersion(file.unseen || file.rebased ? "Current project file" : "Accepted", bytesOf(file.beforeBase64), file, false), renderVersion("Proposed", bytesOf(file.afterBase64), file, true));
      const map = await blockMap;
      if (serial !== requestId || !dialog.isConnected) return;
      renderBlocks(map, file);
      renderChecks(file.documentChecks);
      // Checks still running: the file opens now, the box fills in when they finish. A run dropped
      // for a newer file is asked once more, then shown as skipped (never an empty box).
      const askChecks = (retried) => request(`/api/docqa/document-checks?proposal=${encodeURIComponent(item.proposalId)}&path=${encodeURIComponent(file.path)}`)
        .then((result) => {
          if (serial !== requestId || !dialog.isConnected) return;
          if (result.documentChecksSuperseded && !retried) return askChecks(true);
          renderChecks(result.documentChecksSuperseded ? [{ type: "checks_unavailable", path: file.path, line: 1,
            message: "Documentation checks were skipped: another file was checked first. Open the file again to retry." }] : result.documentChecks);
        }).catch(() => {});
      if (file.documentChecksPending) askChecks(false);
      const accept = element("button", "Accept file", "file-action primary");
      const reject = element("button", "Reject file", "file-action danger-action");
      const undo = element("button", "Undo correction", "quiet-button");
      const reload = element("button", "Reload review", "quiet-button");
      for (const button of [accept, reject, undo, reload]) button.type = "button";
      undo.hidden = !editor;
      undo.addEventListener("click", () => { if (editor) editor.value = initialText; drawing?.undo(); if (importedDrawing || notebookCorrection) { importedDrawing = null; notebookCorrection = null; openFile(filePath).catch((error) => { status.textContent = error.message; }); } accept.textContent = "Accept file"; });
      if (correctionListener) dialog.removeEventListener("correction", correctionListener);
      const correction = () => { undo.hidden = !editor && !drawing && !notebookCorrection && !importedDrawing; accept.textContent = isDirty() ? "Save and accept file" : "Accept file"; };
      correctionListener = correction;
      dialog.addEventListener("correction", correction);
      editor?.addEventListener("input", () => { accept.textContent = isDirty() ? "Save and accept file" : "Accept file"; });
      reload.addEventListener("click", () => { if (!isDirty()) openFile(filePath).catch((error) => { status.textContent = error.message; }); });
      async function decide(decision) {
        busy = true;
        [accept, reject, undo, reload, close].forEach((button) => { button.disabled = true; });
        renderNavigation();
        try {
          const result = await request(item.type === "shared-asset" ? "/api/docqa/shared-asset-decision" : item.type === "local-asset" ? "/api/docqa/asset-decision" : "/api/docqa/local-proposal-decision", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
            proposal: item.proposalId, path: file.path, decision, expectedRevision: file.revision,
            ...(decision === "accepted" && editor && isDirty() ? { content: editor.value.replace(/\n/g, lineEnding) } : {}),
            ...(decision === "accepted" && drawing?.dirty ? { contentBase64: drawing.content() } : {}),
            ...(decision === "accepted" && importedDrawing ? { contentBase64: importedDrawing } : {}),
            ...(decision === "accepted" && notebookCorrection ? { contentBase64: notebookCorrection } : {}),
          }) });
          editor = null;
          drawing = null;
          importedDrawing = null;
          notebookCorrection = null;
          dialog.removeEventListener("correction", correction);
          files = result.changes.filter((change) => !change.decision).map((change) => change.path);
          await onChange(result);
          if (!files.length) { dialog.close(); return; }
          await openFile(files[0]);
        } catch (error) {
          status.textContent = error.message;
          // The project file moved since the proposal: never overwrite it, offer a fresh comparison instead.
          if (error.code === "local_proposal_conflict" && error.details?.action === "compare-current" && item.type === "local-proposal" && !isDirty()) {
            const compare = element("button", "Compare with current file", "quiet-button"); compare.type = "button";
            compare.addEventListener("click", async () => {
              compare.disabled = true;
              try {
                const rebased = await request("/api/docqa/local-proposal-rebase", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ proposal: item.proposalId, path: file.path, expectedRevision: file.revision }) });
                blockMap = request(`/api/docqa/local-proposal-blocks?proposal=${encodeURIComponent(item.proposalId)}`).catch(() => null);
                if (!rebased.settled) { await openFile(file.path); return; }
                // The project file already holds the agent's version: this change is closed, nothing was written.
                const settledText = `${file.path} in the project already matches the agent's version. Nothing is left to decide for this file; no file was written.`;
                files = rebased.changes.filter((change) => !change.decision).map((change) => change.path);
                renderSettled(rebased.settledFiles);
                await onChange(rebased);
                if (files.length) { await openFile(files[0]); status.textContent = `${settledText} ${status.textContent}`; return; }
                versions.replaceChildren(); checksPanel.hidden = true; blocksPanel.hidden = true;
                footer.replaceChildren(close); close.disabled = false; renderNavigation();
                status.textContent = `${settledText} This proposal has no other file to review.`;
              } catch (rebaseError) { compare.disabled = false; status.textContent = rebaseError.message; }
            });
            footer.prepend(compare);
          }
        }
        finally { busy = false; [accept, reject, undo, reload, close].forEach((button) => { button.disabled = false; }); renderNavigation(); }
      }
      accept.addEventListener("click", () => decide("accepted"));
      reject.addEventListener("click", () => decide("rejected"));
      footer.append(undo, reload, reject, accept);
      if (item.type === 'local-asset' && /\.crnb$/i.test(file.path) && file.afterBase64 !== null) {
        const working = element('button', 'Open working notebook', 'quiet-button'); working.type = 'button'; footer.prepend(working);
        working.addEventListener('click', async () => {
          if (busy) return;
          if (isDirty()) { status.textContent = 'Save or undo the current correction first.'; return; }
          working.disabled = true;
          try {
            const { openNotebookEditor } = await import('/assets/ui/notebook-editor.mjs');
            await openNotebookEditor({ api: request, path: file.path, scopeKey });
          } catch (error) { status.textContent = error.message; }
          finally { working.disabled = false; }
        });
      }
      if (/\.png$/i.test(file.path) && file.afterBase64 !== null) {
        const tablet = element("button", "Draw in Context Room", "quiet-button"), useDrawing = element("button", "Use saved drawing", "quiet-button");
        tablet.type = useDrawing.type = "button"; useDrawing.hidden = true;
        const destinationLabel = element("label", "Editable notebook path "), destination = element("input");
        destination.type = "text"; destination.value = drawingPath(file.path);
        destination.setAttribute("aria-label", "Editable drawing notebook path"); destinationLabel.append(destination);
        footer.prepend(destinationLabel, tablet, useDrawing);
        const notebook = notebookDrawing({ api: request, scopeKey, file, proposal: item.proposalId, shared: item.type === "shared-asset" });
        const runDrawing = async work => {
          if (busy) return;
          if (isDirty()) { status.textContent = "Save or undo the current correction first."; return; }
          busy = true; [tablet, useDrawing, destination, accept, reject, undo, reload, close].forEach(button => { button.disabled = true; }); renderNavigation();
          try { await work(); }
          catch (error) { if (serial === requestId && dialog.isConnected) status.textContent = error.message; }
          finally { busy = false; [tablet, useDrawing, destination, accept, reject, undo, reload, close].forEach(button => { button.disabled = false; }); destination.readOnly = notebook.ready; renderNavigation(); }
        };
        tablet.addEventListener("click", () => runDrawing(async () => {
          const said = await notebook.prepare(destination.value.trim());
          if (serial !== requestId || !dialog.isConnected) return;
          status.textContent = said; tablet.textContent = "Open working drawing"; useDrawing.hidden = false;
          await notebook.open();
        }));
        useDrawing.addEventListener("click", () => runDrawing(async () => {
          const { content, said } = await notebook.take();
          if (serial !== requestId || !dialog.isConnected) return;
          importedDrawing = content;
          const preview = element("img"); preview.alt = "Exact saved Context Room drawing snapshot"; preview.src = `data:image/png;base64,${content}`;
          versions.lastElementChild.replaceChildren(element("h3", "Your drawing"), preview);
          undo.hidden = false; accept.textContent = "Save and accept file";
          status.textContent = said;
        }));
      }
      const permissions = permissionsOf(file);
      status.textContent = (file.unseen ? "The agent did not have this file in its working copy. Left: the project file today; right: the agent's version."
        : file.rebased ? "The project file changed after the agent received it. Left: the project file today; right: the agent's version."
        : file.kind === "deleted" ? "Accepting removes this file. Its accepted content stays available for recovery." : "Only this file will receive your decision.") + (permissions && " " + permissions);
    } finally { busy = false; renderNavigation(); }
  }
  dialog.showModal();
  try { if (files.length) await openFile(files[0]); }
  catch (error) { status.textContent = error.message; }
}
