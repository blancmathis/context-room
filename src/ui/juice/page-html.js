/** Juice — an HTML page, an image or a PDF of the project, inside the reading screen (lecture.js draws what is around it).
 * A document never runs in this page. The reader shows a cleaned copy whose policy forbids every script and every address
 * (html-preview.mjs, shared with the classic page). « Run JavaScript » opens another, opaque frame (html-scripts.mjs),
 * and only for the exact version a human accepted: asked when the page opens, at each Run and at each Restart. */
import contextRoomVisualDocumentStyles, { inlineLinkedStyles } from '/assets/ui/visual-document-styles.mjs';
import { htmlAnchorTarget, htmlDocumentHeadings, htmlPreviewDocument, htmlPreviewFrame, htmlPreviewZoom, normalizedDocumentLinkPath, showHtmlTarget, wireHtmlFrame } from '/assets/ui/html-preview.mjs';
import { mount as wireInteractions, reveal } from '/assets/ui/html-interactions.mjs';
import { acceptedVersion, interactiveFrame, runnable } from '/assets/ui/html-scripts.mjs';
import { $, api, closeMenu, docList, esc, isLocal, place, problemOf, toast } from './socle.js';

const fold = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const root = document.documentElement;
/** What a surface without text answers: an image and a PDF have no section, no link and nothing to find. */
const SILENT = { heads: () => [], links: () => [], search: () => [], mark() {}, unmark() {}, zoom() {}, land() {}, jump() {}, where: () => null, canRun: () => false, hasScripts: () => false };

/** `id` and `file`: what is open. `changed(what)`: draw again; « text » when what can be found is not the same any more. */
export function openHtml(host, { id, file, changed, openPath, openId, home }) {
  const stage = document.createElement('div'), opening = {};
  stage.className = 'page-stage';
  host.replaceChildren(stage);
  let source = null, hash = '', answer = null, theme = '', drawn = '', frame = null, doc = null, heads = [], keep = null, seen = null, factor = 1;
  let scripts = [], run = false, note = '', window_ = null, gone = false, timer = 0;

  // ---------- The page ----------
  const look = () => ({ theme: 'context-room', styles: contextRoomVisualDocumentStyles(getComputedStyle(host)) });
  function render() {
    if (gone || source === null) return;
    theme = root.dataset.theme;
    const text = htmlPreviewDocument(source, { ...look(), links: parsed => inlineLinkedStyles(parsed, file, {
      hosted: false, project: id, resolve: normalizedDocumentLinkPath, read: (query, project) => api('/api/file?' + query, { project }), shows: (path, project) => !gone && path === file && project === id, redraw: render,
    }) });
    if (text === drawn) return;
    if (doc) keep = top();
    drawn = text; doc = null; heads = [];
    stage.innerHTML = htmlPreviewFrame(file, text, esc);
    frame = stage.firstElementChild;
    wireHtmlFrame(frame, { path: () => file, ready, moved: () => closeMenu(), openId,
      openPath: (path, fragment, fresh) => { if (path === file && fragment && !fresh) anchor(fragment); else if (path) openPath(path, fragment, fresh); } });
  }
  function ready(loaded) {
    doc = loaded;
    htmlPreviewZoom(doc.documentElement, factor);
    wireInteractions(doc, [id, file], () => changed('text'), { fold, say: toast, read: opening, hash: source });
    const marks = doc.createElement('style'), colours = getComputedStyle(root);
    marks.textContent = '::highlight(juice-find){background-color:' + colours.getPropertyValue('--highlight-bg') + '}::highlight(juice-find-now){background-color:#f8d51c;color:#111}';
    doc.head.append(marks);
    heads = htmlDocumentHeadings(doc);
    // The keys of the app work while the page has the focus.
    doc.addEventListener('keydown', event => {
      const command = event.metaKey || event.ctrlKey, typing = event.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName);
      if (event.defaultPrevented || event.isComposing || event.altKey || !(command ? /^[kb]$/i.test(event.key) && !event.shiftKey && !(typing && /b/i.test(event.key)) : event.key === 'Escape' || event.key === '/' && !typing)) return;
      const same = new KeyboardEvent('keydown', { key: event.key, metaKey: event.metaKey, ctrlKey: event.ctrlKey, bubbles: true, cancelable: true });
      document.body.dispatchEvent(same);
      if (same.defaultPrevented) event.preventDefault();
    });
    // The place in the page goes into the history, like the place in a text.
    doc.addEventListener('scroll', () => {
      clearTimeout(timer);
      timer = setTimeout(() => { if (doc && place().file === file) history.replaceState({ ...history.state, at: where() }, ''); }, 150);
    }, { passive: true });
    if (keep !== null) scrollTo(keep); else land();
    keep = null;
    changed('text');
  }
  const top = () => doc.scrollingElement?.scrollTop || 0;
  const scrollTo = at => { doc.scrollingElement.scrollTop = at; };
  /** A page still loading keeps the place that was written for it. */
  const where = () => doc ? { frame: top() } : history.state?.at;
  function anchor(fragment, silent = false) {
    const { id: name, node } = htmlAnchorTarget(doc, fragment);
    if (!node) { if (!silent) toast('This section is not in the document.'); return; }
    show(node, name);
  }
  function show(node, name) {
    reveal(node);
    showHtmlTarget(node);
    history.replaceState(history.state, '', location.pathname + location.search + (name ? '#' + encodeURIComponent(name) : ''));
    seen = location.hash;
  }
  /** An address with a section opens there; coming back keeps the place that was left. */
  function land() {
    if (!doc || location.hash === seen) return;
    const at = seen === null && history.state?.at?.frame;
    seen = location.hash;
    if (at) scrollTo(at); else if (seen) anchor(seen, true);
  }

  // ---------- Find: the marks are in the frame, the text is not changed ----------
  const INLINE = /^(?:inline|contents|ruby)/;
  function search(query, exact) {
    if (!doc || !query.trim()) return [];
    const walk = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT), blocks = new Map(), nodes = [], hits = [];
    const blockOf = node => {
      if (!blocks.has(node)) blocks.set(node, node === doc.body || !INLINE.test(doc.defaultView.getComputedStyle(node).display) ? node : blockOf(node.parentElement));
      return blocks.get(node);
    };
    let text = '', last = null;
    while (walk.nextNode()) {
      const node = walk.currentNode, parent = node.parentElement;
      if (/^(?:SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(parent.tagName) || parent.checkVisibility && !parent.checkVisibility({ visibilityProperty: true })) continue;
      const block = blockOf(parent);
      if (last && block !== last) text += '\0';
      last = block;
      nodes.push([text.length, node]);
      text += node.data;
    }
    // The lines of the source are not the lines on screen: one space finds any blank.
    const wanted = new RegExp(query.trim().split(/\s+/).map(word => word.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('\\s+'), exact ? 'gu' : 'giu');
    let at = 0;
    const spot = place => { while (nodes[at + 1]?.[0] <= place) at++; return [nodes[at][1], place - nodes[at][0]]; };
    for (const found of text.matchAll(wanted)) {
      const range = doc.createRange();
      range.setStart(...spot(found.index));
      const [node, offset] = spot(found.index + found[0].length - 1);
      range.setEnd(node, offset + 1);
      hits.push(range);
    }
    return hits;
  }
  const unmark = () => { for (const name of ['juice-find', 'juice-find-now']) doc?.defaultView.CSS?.highlights?.delete(name); };
  function mark(hits, now) {
    const view = doc?.defaultView;
    if (!view || now.startContainer.ownerDocument !== doc) return;
    if (view.Highlight && view.CSS.highlights) {
      const one = new view.Highlight(now);
      one.priority = 1;
      view.CSS.highlights.set('juice-find', new view.Highlight(...hits));
      view.CSS.highlights.set('juice-find-now', one);
    } else { const chosen = view.getSelection(); chosen.removeAllRanges(); chosen.addRange(now); }
  }

  // ---------- JavaScript: never here, only in its own window ----------
  async function accepted() {
    const was = source, version = hash, still = () => !gone && version && source === was && hash === version;
    if (!still()) return false;
    try {
      const got = await api('/api/file?interactive=1&path=' + encodeURIComponent(file), { project: id });
      if (!still()) return false;
      if (acceptedVersion(got, file, version, was)) return true;
      note = 'JavaScript requires an accepted version of this page.';
    } catch { note = 'Could not verify this version. Reopen the page to retry.'; }
    return false;
  }
  async function check() {
    run = false;
    note = !hash ? 'JavaScript is off in previews and reviews.' : 'Only inline JavaScript can run. External scripts stay off.';
    if (!hash || !runnable(scripts)) return;
    note = 'JavaScript is off in previews and reviews.';
    if (await accepted()) { run = true; note = 'Opens an isolated view. External scripts stay off.'; }
    if (!gone) changed();
  }
  const button = (kind, text, act) => Object.assign(document.createElement('button'), { type: 'button', className: kind, textContent: text, onclick: act });
  function openWindow(kind, title, buttons, content, back) {
    window_?.close();
    const dialog = document.createElement('dialog'), head = document.createElement('div'), name = document.createElement('h2'), controls = document.createElement('div');
    dialog.className = 'modal-window ' + kind;
    dialog.setAttribute('aria-label', title);
    head.className = 'modal-header'; name.className = 'modal-title'; controls.className = 'modal-controls';
    name.textContent = title;
    controls.append(...buttons); head.append(name, controls); dialog.append(head, content);
    // The window is above everything: no key goes to the page behind it. Escape closes it by itself.
    dialog.addEventListener('keydown', event => { event.stopPropagation(); if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') event.preventDefault(); });
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => { dialog.remove(); if (window_ === dialog) window_ = null; back()?.focus({ preventScroll: true }); });
    host.append(dialog);
    window_ = dialog;
    dialog.showModal();
    buttons.at(-1).focus();
  }
  const runButton = () => $('[data-act="run"]') || home();
  async function runWindow(title) {
    const asked = $('[data-act="run"]');
    if (asked) asked.disabled = true;
    const valid = await accepted();
    if (asked) asked.disabled = false;
    if (gone) return;
    if (!valid) { run = false; toast(note); changed(); return; }
    const body = document.createElement('div');
    body.className = 'run-body';
    body.append(interactiveFrame(source, look()));
    const restart = button('btn-secondary', 'Restart', async () => {
      const mine = window_;
      restart.disabled = true;
      const again = await accepted();
      if (gone || window_ !== mine) return;
      if (!again) { run = false; mine.close(); toast(note); changed(); return; }
      body.replaceChildren(interactiveFrame(source, look()));
      restart.disabled = false;
    });
    openWindow('is-xlarge', title + ' — Live JavaScript', [restart, button('btn-secondary', 'Close', () => window_?.close())], body, runButton);
  }
  function sourceWindow(title) {
    const body = document.createElement('div'), code = document.createElement('pre'), why = document.createElement('p');
    body.className = 'modal-body'; code.className = 'code-pre'; why.className = 'modal-note';
    code.tabIndex = 0;
    code.textContent = source; why.textContent = note;
    body.append(code, why);
    const close = button('kbd', 'Esc', () => window_?.close());
    close.setAttribute('aria-label', 'Close');
    openWindow('is-large', title + ' — HTML & JavaScript', [close], body, home);
  }

  const colours = new MutationObserver(() => { if (root.dataset.theme !== theme) render(); });
  colours.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  return {
    ...SILENT, where, land, search, mark, unmark, run: runWindow, source: sourceWindow, canRun: () => run, hasScripts: () => scripts.length > 0,
    /** `version`: the hash of the text on screen, or nothing when it is not the file as it is now. */
    show(next, version, from) {
      const other = next !== source, moved = other || version !== hash;
      if (!moved && from === answer) return;
      source = next; hash = version; answer = from;
      if (moved) {
        window_?.close();
        scripts = [...new DOMParser().parseFromString(source, 'text/html').scripts];
        if (scripts.length) void check(); else run = false;
      }
      render();
    },
    heads: () => heads,
    jump(slug) { const head = heads.find(h => h.slug === slug); if (head) show(head.node, head.node.id); },
    links: () => !doc ? [] : [...doc.querySelectorAll('a[href]')].map(a => a.getAttribute('href').trim()).filter(to => to && !/^(?:#|[a-z]+:)/i.test(to)).map(to => normalizedDocumentLinkPath(file, to)),
    zoom(next) { factor = next; if (doc) htmlPreviewZoom(doc.documentElement, factor); },
    destroy() { gone = true; clearTimeout(timer); colours.disconnect(); window_?.close(); doc = null; host.replaceChildren(); },
  };
}

/** « On this page »: from five sections, a field finds one. */
export function outlineMenu(menu, heads) {
  const items = wanted => heads.filter(h => fold(h.text).includes(fold(wanted).trim())).map(h => '<button type="button" class="menu-item' + (h.sub ? ' is-sub' : '') + '" data-jump="' + esc(h.slug) + '">' + esc(h.text) + '</button>').join('') || '<div class="toc-none">No headings</div>';
  menu.innerHTML = (heads.length >= 5 ? '<input class="toc-search-input" id="tocSearchInput" type="text" placeholder="Search headings" aria-label="Search headings" autocomplete="off" autocapitalize="off" spellcheck="false">' : '') + '<div class="toc-items">' + items('') + '</div>';
  menu.oninput = event => { $('.toc-items', menu).innerHTML = items(event.target.value); };
}

/** An image or a PDF: the viewer of the classic page, as it is. */
export function openAsset(host, { id, file, at }) {
  // A picture is annotated in a new notebook of its project, when this device can write there.
  const spot = at(), notes = spot && isLocal(spot.project, spot.tree) && !problemOf(spot.project, spot.tree) ? { annotate: ({ path, title, file: image }) => import('./carnets.js').then(module => module.make(id, { path, title, image })), existingPaths: () => new Set((docList(at() || spot) || []).map(doc => doc.path)) } : {};
  let viewer = null, shown = null, gone = false;
  async function mount(asset) {
    viewer?.destroy(); viewer = null;
    const failed = text => { host.innerHTML = '<div class="dv-error" role="alert"><strong>Preview unavailable</strong><span>' + text + '</span></div>'; };
    if (!asset.dataUrl) { failed('The visual asset could not be decoded safely.'); return; }
    try {
      const { mountDocumentViewer } = await import('/assets/ui/document-viewer.mjs');
      if (!gone && shown === asset.contentHash) viewer = mountDocumentViewer(host, { asset, path: file, projectId: id, ...notes, retry: () => mount(asset) });
    } catch { if (!gone) failed('The viewer could not be loaded.'); }
  }
  return {
    ...SILENT,
    show(asset) { if (asset.contentHash !== shown) { shown = asset.contentHash; void mount(asset); } },
    destroy() { gone = true; viewer?.destroy(); host.replaceChildren(); },
  };
}
