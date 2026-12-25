// Runs in the reader, never in the document. Attribute values name tags or IDs in this frame only.
/* global searchFold, setStatus, state, IS_HOSTED_CONTEXT_ROOM, activeFileConflict, activeExternalChange, isHtmlDocumentPath,
   renderAgentAnnotations, wireAgentAnnotationButtons, refreshDocReviewBanner, updateActionBanner */

// The preview starts alongside the file, ahead of Git. Updating the panel with
// innerHTML later would reload the frame, losing scroll, filters and running demos.
export function refreshPreview(content, annotations = false) {
  if (!isHtmlDocumentPath(state.selected) || state.saved !== content || state.mode !== "view"
    || IS_HOSTED_CONTEXT_ROOM || state.selectedReadOnly || activeFileConflict()) return false;
  const preview = document.querySelector(".file-panel > :is(.html-preview-shell, [data-html-review])");
  if (!preview) return false;
  if (annotations) {
    const panel = preview.parentElement;
    panel.querySelector(".agent-annotations")?.remove();
    preview.insertAdjacentHTML("beforebegin", renderAgentAnnotations(state.selected));
    wireAgentAnnotationButtons(panel);
  } else {
    // A real comparison needs its own controls, including for a new page.
    if (activeExternalChange() || !state.diffCollapsed) return false;
    refreshDocReviewBanner(true);
    updateActionBanner();
  }
  return true;
}

const revealers = new WeakMap();
const readingLists = new WeakMap();
/** A press on something of the page shows this hidden node. */
export const opens = (node) => revealers.has(node);

export function reveal(target) {
  for (let node = target; node; node = node.parentElement) {
    if (node.localName === "details") node.open = true;
    if (node.hidden) revealers.get(node)?.();
  }
}

function wireList(root, redraw, saved, fold) {
  const own = (selector) => [...root.querySelectorAll(selector)].filter((el) => (el.closest("[data-cr-list]") || el.ownerDocument) === root);
  const search = own('input[data-cr-search]')[0];
  const filters = own("button[data-cr-filter]");
  if (!search && !filters.length) return;
  const items = own("[data-cr-item]").map((el) => ({
    el, text: fold(el.textContent), tags: new Set(fold(el.dataset.crItem).split(/\s+/)),
  }));
  const empty = own("[data-cr-empty]")[0];
  const rememberQuery = search && ["text", "search"].includes(search.type);
  if (rememberQuery && saved.query != null) search.value = saved.query;
  const active = new Set(filters.filter((_, i) => saved.pressed?.[i]));
  function update() {
    if (rememberQuery) saved.query = search.value;
    saved.pressed = filters.map((button) => active.has(button));
    const query = fold(search?.value).trim();
    const tags = [...active].map((button) => fold(button.dataset.crFilter));
    for (const button of filters) button.setAttribute("aria-pressed", String(active.has(button)));
    let count = 0;
    for (const item of items) {
      item.el.hidden = !item.text.includes(query) || !tags.every((tag) => item.tags.has(tag));
      if (!item.el.hidden) count++;
    }
    if (empty) empty.hidden = count > 0;
    redraw();
  }
  function clear() {
    if (search) search.value = "";
    active.clear();
    update();
  }
  for (const { el } of items) revealers.set(el, clear);
  if (empty) revealers.set(empty, clear);
  search?.addEventListener("input", update);
  for (const button of filters) button.addEventListener("click", (event) => {
    event.preventDefault();
    if (!active.delete(button)) active.add(button);
    update();
  });
  update();
}

function wireTabs(list, key, redraw) {
  const doc = list.ownerDocument;
  const tabs = [...list.querySelectorAll("button[aria-controls]")].filter((tab) => tab.closest("[data-cr-tabs]") === list && !tab.disabled);
  const panels = tabs.map((tab) => doc.getElementById(tab.getAttribute("aria-controls")));
  if (!tabs.length || new Set(panels).size !== tabs.length || panels.some((p) => !p || p.contains(list) || list.contains(p))) return;
  const storageKey = "context-room:html-tab:" + key;
  let saved;
  try { saved = sessionStorage.getItem(storageKey); } catch {}
  function select(index, remember = false) {
    tabs.forEach((tab, i) => {
      tab.tabIndex = i === index ? 0 : -1;
      tab.setAttribute("aria-selected", String(i === index));
      panels[i].hidden = i !== index;
    });
    if (remember) {
      try { sessionStorage.setItem(storageKey, panels[index].id); } catch {}
    }
    redraw();
  }
  list.setAttribute("role", "tablist");
  tabs.forEach((tab, i) => {
    let id = "cr-tab-" + panels[i].id;
    while (!tab.id && doc.getElementById(id)) id += "-";
    if (!tab.id) tab.id = id;
    tab.setAttribute("role", "tab");
    panels[i].setAttribute("role", "tabpanel");
    panels[i].setAttribute("aria-labelledby", tab.id);
    panels[i].tabIndex = 0;
    revealers.set(panels[i], () => select(i));
    tab.addEventListener("click", (event) => { event.preventDefault(); select(i, true); });
    tab.addEventListener("keydown", (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const n = tabs.length;
      const next = { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[event.key];
      if (!Number.isInteger(next)) return;
      event.preventDefault();
      select(next, true);
      tabs[next].focus();
    });
  });
  select(Math.max(0, panels.findIndex((panel) => panel.id === saved)));
}

async function copyCode(event, say) {
  event.preventDefault();
  if (!event.isTrusted) return;
  const button = event.currentTarget;
  const target = button.ownerDocument.getElementById(button.dataset.crCopy.replace(/^#/, ""));
  if (!target?.matches("pre, code") || !target.getClientRects().length || !target.innerText?.trim()) {
    say("Show the code before copying it.");
    return;
  }
  try {
    await navigator.clipboard.writeText(target.innerText);
    say("Code copied");
  } catch {
    say("Could not copy. Select the code and copy it manually.");
  }
}

/** The classic page: `read` names this opening of the file and `hash` its version. The new page passes its own. */
const classicReader = () => ({ fold: searchFold, say: setStatus, read: state.fileReads, hash: activeExternalChange()?.diskHash || state.savedHash });

export function mount(doc, page, redraw = () => {}, { fold, say, read, hash } = classicReader()) {
  if (!doc.querySelector("[data-cr-search], [data-cr-filter], [data-cr-tabs], [data-cr-copy]")) return;
  const style = doc.createElement("style");
  style.textContent = `
    :is([data-cr-item], [data-cr-empty], [role=tabpanel])[hidden] { display: none !important }
    [data-cr-tabs] { display: flex; flex-wrap: wrap; gap: 6px; margin-block: 12px }
    :is(input[data-cr-search], button[data-cr-filter], button[data-cr-copy], [data-cr-tabs] button) {
      box-sizing: border-box; max-width: 100%; min-height: 44px; padding: 8px 14px; border: 1px solid var(--cr-line);
      border-radius: var(--cr-radius); color: var(--cr-text); background: var(--cr-surface); font: inherit;
    }
    :is(button[data-cr-filter], button[data-cr-copy], [data-cr-tabs] button) { cursor: pointer }
    :is(button[data-cr-filter][aria-pressed=true], [data-cr-tabs] [aria-selected=true]) {
      border-color: var(--cr-accent); background: var(--cr-surface-strong); box-shadow: inset 0 -3px var(--cr-accent); font-weight: bold
    }`;
  doc.head.append(style);
  // The comparison can replace this frame while someone is filtering it.
  // Only restore filters for this file opening and this exact version.
  let lists = readingLists.get(read);
  if (!lists || lists.hash !== hash || !hash) {
    lists = { hash, values: [] };
    if (read && hash) readingLists.set(read, lists);
  }
  [doc, ...doc.querySelectorAll("[data-cr-list]")].forEach((root, i) => wireList(root, redraw, lists.values[i] ||= {}, fold));
  doc.querySelectorAll("[data-cr-tabs]").forEach((list, i) => wireTabs(list, JSON.stringify([...page, list.id || i]), redraw));
  for (const button of doc.querySelectorAll("button[data-cr-copy]")) button.addEventListener("click", (event) => copyCode(event, say));
}
