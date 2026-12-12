// Runs in the reader, never in the document. Attribute values name tags or IDs in this frame only.
/* global searchFold, setStatus */
const revealers = new WeakMap();

export function reveal(target) {
  for (let node = target; node; node = node.parentElement) {
    if (node.localName === "details") node.open = true;
    if (node.hidden) revealers.get(node)?.();
  }
}

function wireList(root, redraw) {
  const own = (selector) => [...root.querySelectorAll(selector)].filter((el) => (el.closest("[data-cr-list]") || el.ownerDocument) === root);
  const search = own('input[data-cr-search]')[0];
  const filters = own("button[data-cr-filter]");
  if (!search && !filters.length) return;
  const items = own("[data-cr-item]").map((el) => ({
    el, text: searchFold(el.textContent), tags: new Set(searchFold(el.dataset.crItem).split(/\s+/)),
  }));
  const empty = own("[data-cr-empty]")[0];
  const active = new Set();
  function update() {
    const query = searchFold(search?.value).trim();
    const tags = [...active].map((button) => searchFold(button.dataset.crFilter));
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

async function copyCode(event) {
  event.preventDefault();
  if (!event.isTrusted) return;
  const button = event.currentTarget;
  const target = button.ownerDocument.getElementById(button.dataset.crCopy.replace(/^#/, ""));
  if (!target?.matches("pre, code") || !target.getClientRects().length || !target.innerText?.trim()) {
    setStatus("Show the code before copying it.");
    return;
  }
  try {
    await navigator.clipboard.writeText(target.innerText);
    setStatus("Code copied");
  } catch {
    setStatus("Could not copy. Select the code and copy it manually.");
  }
}

export function mount(doc, page, redraw = () => {}) {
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
  for (const root of [doc, ...doc.querySelectorAll("[data-cr-list]")]) wireList(root, redraw);
  doc.querySelectorAll("[data-cr-tabs]").forEach((list, i) => wireTabs(list, JSON.stringify([...page, list.id || i]), redraw));
  for (const button of doc.querySelectorAll("button[data-cr-copy]")) button.addEventListener("click", copyCode);
}
