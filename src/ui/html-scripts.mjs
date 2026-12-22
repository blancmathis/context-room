// The reader keeps its own inert copy. Only a separate, opaque-origin sandbox
// receives executable HTML. No messages from either frame are consumed here.
/* global state, api, isCurrentSelection, activeFileConflict, activeExternalChange, IS_HOSTED_CONTEXT_ROOM,
          contextRoomVisualDocumentStyles, currentFileThemeId */
const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; object-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'";

function frame(title) {
  const node = document.createElement("iframe");
  node.title = title;
  node.setAttribute("sandbox", "allow-scripts");
  node.referrerPolicy = "no-referrer";
  node.style.cssText = "display:block;width:100%;height:100%;border:0";
  return node;
}

/** Only inline JavaScript can run: a page with nothing but external scripts has no Run. */
export const runnable = (scripts) => scripts.some(script => !script.hasAttribute("src") && script.textContent.trim()
  && /^(?:module|(?:text|application)\/(?:java|ecma)script)?$/i.test(script.type.trim()));

/** The answer of /api/file?interactive=1 for exactly the version on screen. */
export const acceptedVersion = (file, path, hash, source) => Boolean(file.accepted && file.path === path && file.contentHash === hash && file.content === source);

export function interactiveFrame(source, look = { theme: currentFileThemeId(), styles: contextRoomVisualDocumentStyles() }) {
  const page = new DOMParser().parseFromString(source, "text/html");
  page.querySelectorAll("base,link,meta[http-equiv],iframe,frame,object,embed,script[src]").forEach(node => node.remove());
  const theme = page.createElement("style");
  theme.dataset.contextRoomVisualSystem = page.documentElement.dataset.contextRoomTheme = look.theme;
  theme.textContent = look.styles;
  page.head.prepend(theme);
  const doc = frame("Interactive document");
  doc.srcdoc = "<!doctype html>" + page.documentElement.outerHTML;
  // The trusted wrapper's frame-src also applies when the inner document tries
  // to navigate itself away from srcdoc. Never interpolate raw author markup.
  const shell = frame("Isolated JavaScript");
  shell.srcdoc = '<!doctype html><meta http-equiv="Content-Security-Policy" content="' + policy
    + '"><style>html,body{height:100%;margin:0}</style>' + doc.outerHTML;
  return shell;
}

function button(name) {
  const node = document.createElement("button");
  node.type = "button";
  node.className = "file-action";
  node.textContent = name;
  return node;
}

function showSource(container, label, content) {
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.style.cssText = "cursor:pointer;padding:8px 0";
  summary.textContent = label;
  details.append(summary);
  details.addEventListener("toggle", () => {
    if (!details.open || details.childElementCount > 1) return;
    const code = document.createElement("pre");
    code.style.cssText = "max-height:40vh;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text";
    code.textContent = content;
    details.append(code);
  });
  container.append(details);
}

export async function mount(panel, source, before, reviewing) {
  if (!panel?.isConnected) return;
  const scripts = [...new DOMParser().parseFromString(source, "text/html").scripts];
  if (!scripts.length && !/<script\b/i.test(before)) return;
  const controls = document.createElement("div");
  controls.style.cssText = "padding:4px 16px;border-bottom:1px solid var(--file-line);color:var(--file-fg);font-size:13px";
  const row = document.createElement("div");
  row.style.cssText = "display:flex;align-items:center;gap:12px;flex-wrap:wrap;min-height:36px";
  const message = document.createElement("span");
  message.setAttribute("role", "status");
  message.textContent = "JavaScript is off in previews and reviews.";
  row.append(message);
  controls.append(row);
  if (before) showSource(controls, "Before · HTML and JavaScript", before);
  if (source) showSource(controls, before ? "After · HTML and JavaScript" : "View HTML and JavaScript", source);
  panel.querySelector("header").after(controls);
  if (reviewing || IS_HOSTED_CONTEXT_ROOM || state.sharedContext?.mode === "review" || state.reviewModePath) return;
  if (!runnable(scripts)) {
    message.textContent = "Only inline JavaScript can run. External scripts stay off.";
    return;
  }

  const { selected, savedHash, projectId, activeProjectLocationId, selectionRequest } = state;
  const current = () => controls.isConnected && state.page === "file" && isCurrentSelection(selectionRequest, selected)
    && state.projectId === projectId && state.activeProjectLocationId === activeProjectLocationId
    && state.savedHash === savedHash && state.saved === source && !state.dirty && !state.reviewModePath
    && state.sharedContext?.mode !== "review" && !activeExternalChange() && !activeFileConflict();
  async function accepted() {
    if (!current()) return false;
    try {
      const file = await api("/api/file?interactive=1&path=" + encodeURIComponent(selected), { targetProjectId: activeProjectLocationId });
      if (!current()) return false;
      if (acceptedVersion(file, selected, savedHash, source)) return true;
      message.textContent = "JavaScript requires an accepted version of this page.";
    } catch {
      message.textContent = "Could not verify this version. Reopen the page to retry.";
    }
    return false;
  }
  if (!await accepted()) return;
  const run = button("Run JavaScript");
  run.classList.add("primary");
  row.prepend(run);
  message.textContent = "Opens an isolated view. External scripts stay off.";
  run.addEventListener("click", async () => {
    run.disabled = true;
    if (!await accepted()) { run.remove(); return; }
    const dialog = document.createElement("dialog");
    dialog.setAttribute("aria-label", "Interactive document");
    dialog.style.cssText = "width:96vw;height:94dvh;padding:0;border:1px solid var(--file-line);border-radius:12px;overflow:hidden;background:var(--file-bg);color:var(--file-fg)";
    const body = document.createElement("div");
    body.style.cssText = "display:grid;height:100%;grid-template-rows:auto minmax(0,1fr)";
    const bar = document.createElement("div");
    bar.style.cssText = "display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--file-line);background:var(--file-header-bg)";
    const title = document.createElement("span");
    title.style.cssText = "flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:13px";
    title.textContent = "JavaScript · " + selected;
    const restart = button("Restart"), close = button("Close");
    close.autofocus = true;
    bar.append(title, restart, close);
    body.append(bar);
    dialog.append(body);
    // Removing the reader on a file switch also destroys the execution context.
    controls.append(dialog);
    dialog.addEventListener("close", () => { dialog.remove(); run.disabled = false; run.focus(); });
    close.onclick = () => dialog.close();
    restart.onclick = async () => {
      restart.disabled = true;
      const valid = await accepted();
      if (!dialog.open || !dialog.isConnected) return;
      if (!valid) { dialog.close(); run.remove(); return; }
      body.lastElementChild.replaceWith(interactiveFrame(source));
      restart.disabled = false;
    };
    dialog.showModal();
    body.append(interactiveFrame(source));
  });
}
