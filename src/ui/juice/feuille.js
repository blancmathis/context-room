/** Juice — the sheet of a notebook: tools, ink, selection, objects, agent and tablet.
 * The engine (canvas, cache, operations) is the one of the classic editor: this file only draws the page around it. */
import { NotebookCanvas } from '/assets/ui/notebook-canvas.mjs';
import { NotebookViewLink } from '/assets/ui/notebook-views.mjs';
import { openNotebookSession } from '/assets/ui/notebook-session.mjs';
import { translateNotebookObject, notebookObjectBounds, notebookSceneBounds, notebookAgentChanges, notebookFollowViewport } from '/assets/notebook_geometry.mjs';
import { api, esc, hubId, menuOpen, openMenu, closeMenu, paint, plural, remember, toast } from './socle.js';

const FRAME = `<header class="top-bar"><div class="top-left"><button type="button" class="close-btn" data-p="closeNotebookBtn" aria-label="Close notebook" title="Close notebook"><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg></button><div class="doc-title-wrap"><h1 class="doc-title" data-p="docTitle"></h1><span class="doc-meta" data-p="docMeta"></span></div></div><div class="top-right"><button type="button" class="quiet-btn desktop-only-action" data-p="discussBtn">Discuss</button><button type="button" class="btn-secondary desktop-only-action" data-p="submitBtn">Submit for review</button><div style="position:relative;"><button type="button" class="quiet-icon-btn" data-p="moreMenuBtn" aria-label="More options" aria-haspopup="menu" aria-expanded="false">⋯</button><div class="menu-popover" data-p="moreMenu" role="menu" style="top:calc(100% + 6px); right:0;"><div class="phone-only-menu-group"><button type="button" class="menu-item" role="menuitem" data-p="phoneDiscussBtn"><span>Discuss</span></button><button type="button" class="menu-item" role="menuitem" data-p="phoneSubmitBtn"><span>Submit for review</span></button><div class="menu-divider"></div></div><button type="button" class="menu-item" role="menuitem" data-p="menuObjectsBtn"><span>Objects</span></button><button type="button" class="menu-item" role="menuitem" data-p="menuPresentBtn"><span>Present</span></button><button type="button" class="menu-item" role="menuitem" data-p="menuExportBtn"><span>Export…</span></button><div class="menu-divider"></div><button type="button" class="menu-item" data-p="swFollowAgent" role="menuitemcheckbox" aria-checked="true"><span>Follow the agent</span><span class="switch"></span></button><button type="button" class="menu-item" data-p="swFingerDraws" role="menuitemcheckbox" aria-checked="false"><span>Finger draws</span><span class="switch"></span></button><button type="button" class="menu-item" data-p="swEink" role="menuitemcheckbox" aria-checked="false"><span>E-ink contrast</span><span class="switch"></span></button><div class="menu-divider"></div><button type="button" class="menu-item" role="menuitem" data-p="menuTabletBtn"><span>Connect a tablet…</span></button><button type="button" class="menu-item" role="menuitem" data-p="menuRecoverBtn"><span>Recover local work…</span></button></div></div></div></header><div class="conflict-bar" data-p="conflictBar" role="alert"><span></span><button type="button" class="btn-secondary" data-p="seeConflictBtn">See them</button></div><button type="button" class="btn-secondary exit-present-btn" data-p="exitPresentBtn">Exit presentation</button><div class="workspace"><div class="sheet-wrap" data-p="sheetWrap"><canvas class="sheet-canvas" data-p="sheetCanvas" tabindex="0" role="img"></canvas><div class="sheet-center-msg" data-p="emptyMsg">Draw or write anywhere.</div><div class="sheet-center-msg" data-p="loadingMsg">Opening …</div><textarea class="canvas-text-editor" data-p="canvasTextEditor" aria-label="Text on the sheet" rows="1" placeholder="Type…"></textarea><div class="selection-bar" data-p="selectionBar" role="toolbar" aria-label="Selection actions"><button type="button" class="sel-btn" data-p="selDiscussBtn">Discuss</button><button type="button" class="sel-btn" data-p="selEditTextBtn">Edit text</button><button type="button" class="sel-btn" data-p="selLockBtn">Lock</button><button type="button" class="sel-btn" data-p="selDeleteBtn">Delete</button></div><div class="status-pill" data-p="statusPill" role="status"><span data-p="statusPillText"></span><button type="button" class="btn-secondary" data-p="statusPillBtn" style="height:24px; padding:0 9px;">Follow</button></div><div class="zoom-bar" aria-label="Zoom"><button type="button" class="zoom-btn" data-p="zoomOutBtn" aria-label="Zoom out">−</button><span class="zoom-val" data-p="zoomVal">100%</span><button type="button" class="zoom-btn" data-p="zoomInBtn" aria-label="Zoom in">+</button><button type="button" class="zoom-btn" data-p="zoomFitBtn">Fit</button></div><div class="toolbar-wrap"><div class="toolbar" role="toolbar" aria-label="Drawing tools"><button type="button" class="tool-btn is-active" aria-pressed="true" data-tool="ink" title="Pen" aria-label="Pen"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/><path d="M2 2l7.586 7.586"/></svg></button><button type="button" class="tool-btn" aria-pressed="false" data-tool="eraser" title="Eraser" aria-label="Eraser"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20H7L3 16c-.6-.6-.6-1.5 0-2.1l10-10c.6-.6 1.5-.6 2.1 0l6 6c.6.6.6 1.5 0 2.1L13 20"/><path d="M6 11l7 7"/></svg></button><button type="button" class="tool-btn" aria-pressed="false" data-tool="select" title="Select" aria-label="Select"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3l14 9-7 1.5L9 20z"/></svg></button><button type="button" class="tool-btn phone-hide-tool" aria-pressed="false" data-tool="pan" title="Pan" aria-label="Pan"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M18 11V6a2 2 0 0 0-4 0v4"/><path d="M14 10V4a2 2 0 0 0-4 0v6"/><path d="M10 10V5a2 2 0 0 0-4 0v9"/><path d="M18 11a2 2 0 1 1 4 0v3a8 8 0 0 1-8 8h-2a8 8 0 0 1-8-8v-2a2 2 0 1 1 4 0"/></svg></button><button type="button" class="tool-btn phone-hide-tool" aria-pressed="false" data-tool="text" title="Text" aria-label="Text"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M4 6V4h16v2"/><line x1="12" y1="4" x2="12" y2="20"/><line x1="9" y1="20" x2="15" y2="20"/></svg></button><div style="position:relative;" class="phone-hide-tool"><button type="button" class="tool-btn" data-p="shapesToolBtn" data-tool="shapes" title="Shapes" aria-label="Shapes" aria-haspopup="menu" aria-expanded="false"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="8" height="8" rx="1.5"/><circle cx="17" cy="17" r="4"/><line x1="14" y1="6" x2="21" y2="6"/></svg></button><div class="menu-popover shapes-popover" data-p="shapesMenu" role="menu"><button type="button" class="menu-item" role="menuitem" data-shape="rect"><span>Rectangle</span></button><button type="button" class="menu-item" role="menuitem" data-shape="ellipse"><span>Ellipse</span></button><button type="button" class="menu-item" role="menuitem" data-shape="line"><span>Line</span></button><button type="button" class="menu-item" role="menuitem" data-shape="arrow"><span>Arrow</span></button><button type="button" class="menu-item" role="menuitem" data-shape="connector"><span>Connect</span></button></div></div><button type="button" class="tool-btn phone-hide-tool" data-p="imageToolBtn" title="Image" aria-label="Image"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15l-5-5L5 20"/></svg></button><input type="file" data-p="imageFileInput" accept="image/png,image/jpeg,image/webp" style="display:none;"><div class="tool-sep"></div><div style="position:relative;"><button type="button" class="tool-btn" data-p="inkBtn" title="Ink" aria-label="Ink" aria-haspopup="dialog" aria-expanded="false"><span class="ink-dot-wrap"><span class="ink-dot" data-p="inkDotPreview" style="width:6px; height:6px; background:#111111;"></span></span></button><div class="menu-popover ink-popover" data-p="inkMenu" role="dialog" aria-label="Ink"><div class="color-row" data-p="colorSwatches"><button type="button" class="color-swatch is-active" data-color="#111111" style="background:#111111;" aria-label="Black"></button><button type="button" class="color-swatch" data-color="#666666" style="background:#666666;" aria-label="Grey"></button><button type="button" class="color-swatch" data-color="#d13438" style="background:#d13438;" aria-label="Red"></button><button type="button" class="color-swatch" data-color="#2563eb" style="background:#2563eb;" aria-label="Blue"></button><button type="button" class="color-swatch" data-color="#16803c" style="background:#16803c;" aria-label="Green"></button><button type="button" class="color-swatch" data-color="#d97706" style="background:#d97706;" aria-label="Orange"></button></div><label class="menu-item" style="padding:5px 6px; font-size:12px;"><span>Other color…</span><input type="color" data-p="customColorInput" value="#111111" style="width:20px; height:20px; border:none; padding:0; cursor:pointer;"></label><div class="stroke-preview"><svg aria-hidden="true" width="180" height="28" viewBox="0 0 180 28"><path data-p="inkStrokePreview" d="M 14 14 Q 60 6, 90 14 T 166 14" fill="none" stroke="#111111" stroke-width="3" stroke-linecap="round"/></svg></div><div class="slider-row"><input class="range-input" type="range" min="1" max="24" value="3" data-p="inkWidthRange" aria-label="Stroke width"><span class="mono" data-p="inkWidthVal" style="min-width:20px; text-align:right; color:var(--ink-secondary);">3</span></div></div></div><div class="tool-sep"></div><button type="button" class="tool-btn" data-p="undoBtn" title="Undo (⌘Z)" aria-label="Undo"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg></button><button type="button" class="tool-btn phone-hide-tool" data-p="redoBtn" title="Redo (⇧⌘Z)" aria-label="Redo"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M15 14l5-5-5-5"/><path d="M4 20v-7a4 4 0 0 1 4-4h12"/></svg></button><div style="position:relative;" class="phone-more-btn"><button type="button" class="tool-btn" data-p="phoneMoreToolsBtn" aria-label="More tools" aria-haspopup="menu" aria-expanded="false"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg></button><div class="menu-popover" data-p="phoneToolsMenu" role="menu" style="bottom:calc(100% + 10px); right:0; min-width:170px;"><button type="button" class="menu-item" role="menuitem" data-phone-tool="pan"><span>Pan</span></button><button type="button" class="menu-item" role="menuitem" data-phone-tool="text"><span>Text</span></button><button type="button" class="menu-item" role="menuitem" data-phone-tool="rect"><span>Rectangle</span></button><button type="button" class="menu-item" role="menuitem" data-phone-tool="arrow"><span>Arrow</span></button><button type="button" class="menu-item" role="menuitem" data-phone-tool="connector"><span>Connect</span></button><button type="button" class="menu-item" role="menuitem" data-p="phoneImageBtn"><span>Image</span></button><div class="menu-divider"></div><button type="button" class="menu-item" role="menuitem" data-p="phoneRedoBtn"><span>Redo</span></button></div></div></div></div></div><aside class="objects-panel" data-p="objectsPanel" aria-label="Objects"><div class="objects-head"><span class="objects-title">Objects</span><button type="button" class="close-btn" data-p="closeObjectsBtn" aria-label="Close objects panel"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg></button></div><div class="objects-filter-wrap"><input class="text-input" data-p="objectsFilterInput" type="text" aria-label="Filter objects" placeholder="Filter objects"></div><div class="objects-list" data-p="objectsList"></div><div class="objects-footer" data-p="objectsFooter"><div class="obj-actions-row"><button type="button" class="btn-secondary" data-p="objLockBtn">Lock</button><button type="button" class="btn-secondary" data-p="objDeleteBtn">Delete</button></div><button type="button" class="fold-btn" data-p="sizeFoldBtn" aria-expanded="false"><span>Size and position</span><span data-p="sizeFoldChev">▸</span></button><div class="size-grid" data-p="sizeGrid"><div class="size-field"><label for="propW">Width</label><input class="text-input mono" id="propW" type="number"></div><div class="size-field"><label for="propH">Height</label><input class="text-input mono" id="propH" type="number"></div><div class="size-field"><label for="propRot">Rotation</label><input class="text-input mono" id="propRot" type="number" value="0"></div><div class="size-field"><label for="propFont">Text size</label><input class="text-input mono" id="propFont" type="number" value="16"></div></div></div></aside></div>`;
const COLOURS = ['#111111', '#666666', '#d13438', '#2563eb', '#16803c', '#d97706'];
const SHAPES = ['rect', 'ellipse', 'line', 'arrow', 'connector'];
const NAMES = { ink: 'Stroke', rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', arrow: 'Arrow', connector: 'Connector', image: 'Image', text: 'Text' };
export const objectName = object => object.type === 'text' ? object.text.trim().split('\n')[0].slice(0, 80) || 'Text' : NAMES[object.type] || object.type;
const byWhom = object => object.createdBy?.kind === 'agent' ? 'by Codex' : 'by you';
const coarse = () => matchMedia('(pointer: coarse)').matches;

/** The engine's canvas with the hands of a tablet: without a pen the finger draws; from the first pen on, it moves the sheet. */
class SheetCanvas extends NotebookCanvas {
  constructor(canvas, options, { onPen, onConnect, takeBack }) {
    super(canvas, options);
    Object.assign(this, { onPen, onConnect, takeBack, penSeen: false, chosen: null, pen: null, penAt: -1e9, eink: false, wide: 0 });
    this.brush = { color: COLOURS[0], width: 3 };
    this.finger();
  }
  finger() { this.fingerInk = this.chosen ?? (coarse() && !this.penSeen); }
  setTool(tool) {
    if (!super.setTool(tool)) return false;
    if (tool === 'select') this.canvas.style.cursor = 'default';
    return true;
  }
  down(event) {
    const touch = event.pointerType === 'touch', g = this.gesture;
    if (event.pointerType === 'pen') {
      this.pen = event.pointerId; this.penAt = performance.now();
      if (!this.penSeen) { this.penSeen = true; this.finger(); this.onPen(); }
      if (g?.touch && g.kind !== 'pan') { this.leave(); this.pointers.clear(); }
    } else if (touch) {
      // The palm: a hand that rests on the sheet while the pen writes, or just after.
      if (this.pen !== null || performance.now() - this.penAt < 350) { event.preventDefault(); return; }
      if (g?.touch && g.kind !== 'pan') {
        // A second finger: the first one was not drawing, both move the sheet.
        event.preventDefault();
        const held = g.pointerId, at = this.pointers.get(held);
        this.leave();
        this.pointers.set(held, at); this.pointers.set(event.pointerId, this.screen(event));
        for (const id of [held, event.pointerId]) try { this.canvas.setPointerCapture(id); } catch { /* that finger is already up */ }
        this.gesture = { kind: 'pan', pointerId: null, pinch: this.pinch(), touch: true };
        this.onInteraction(); this.schedule();
        return;
      }
    }
    if (this.tool === 'text' && !g && !event.button && !this.readOnly && (!touch || this.fingerInk)) {
      // The text field opens when the pointer goes up: the focus and the keyboard of a tablet stay with it.
      event.preventDefault(); this.pointers.set(event.pointerId, this.screen(event)); this.canvas.setPointerCapture(event.pointerId); this.onInteraction();
      this.gesture = { kind: 'tap', pointerId: event.pointerId, at: this.world(event) };
    } else {
      const from = this.connectorFrom, tool = this.tool;
      if (event.pointerType === 'pen' && event.buttons & 32) this.tool = 'eraser';
      super.down(event);
      this.tool = tool;
      if (!from && this.connectorFrom) this.onConnect();
    }
    if (this.gesture && this.gesture !== g) Object.assign(this.gesture, { touch, began: performance.now(), from: this.screen(event), extent: 0 });
  }
  move(event) {
    if (event.pointerType === 'pen') this.penAt = performance.now();
    const g = this.gesture;
    if (g?.from && g.pointerId === event.pointerId) { const at = this.screen(event); g.extent = Math.max(g.extent, Math.hypot(at[0] - g.from[0], at[1] - g.from[1])); }
    super.move(event);
  }
  up(event) {
    if (event.pointerId === this.pen) { this.pen = null; this.penAt = performance.now(); }
    const g = this.gesture;
    if (g?.kind !== 'tap' || g.pointerId !== event.pointerId) { super.up(event); return; }
    this.pointers.delete(event.pointerId); this.gesture = null;
    if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
    if (event.type === 'pointerup') this.onText({ x: g.at[0], y: g.at[1] });
  }
  /** Ends what a finger had begun. A short trace is taken back; a real one is kept: a stroke is never lost. */
  leave() {
    const g = this.gesture, brief = g.extent < 24 || performance.now() - g.began < 250;
    if (brief && !['ink', 'eraser'].includes(g.kind)) { this.gesture = null; this.pointers.delete(g.pointerId); return; }
    this.up({ pointerId: g.pointerId });
    if (brief && (g.kind === 'ink' || g.erased?.size)) this.lastStrokeWrite = this.lastStrokeWrite.then(() => g.stroke?.error || this.takeBack()).catch(() => {});
  }
  // A locked object only accepts to be unlocked.
  free() { return this.selected().filter(object => !object.locked); }
  deleteSelection() { return this.edit(this.free().map(object => ({ kind: 'delete', id: object.id, expectedRevision: object.revision }))); }
  moveSelection(dx, dy) { return this.edit(this.free().map(object => ({ kind: 'patch', id: object.id, expectedRevision: object.revision, patch: translateNotebookObject(object, dx * (Math.abs(dx) === 1 ? 2 : 1), dy * (Math.abs(dy) === 1 ? 2 : 1)) }))); }
  patchSelection(patch) { return this.edit(('locked' in patch ? this.selected() : this.free()).map(object => ({ kind: 'patch', id: object.id, expectedRevision: object.revision, patch }))); }
  /** One operation carries 256 changes at most. */
  edit(edits, gestureId = crypto.randomUUID()) {
    let last = Promise.resolve(null);
    for (let from = 0; from < edits.length; from += 256) last = super.edit(edits.slice(from, from + 256), gestureId);
    return last;
  }
  fit() {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (!width || !height) return;
    if (!this.document.objects.length) this.view = { x: 0, y: 0, scale: 1 };
    else {
      const b = notebookSceneBounds(this.document), w = Math.max(200, b.width), h = Math.max(200, b.height);
      const scale = Math.max(.05, Math.min(1.15, (width - 2 * Math.min(90, width * .08)) / w, (height - 2 * Math.min(90, height * .12)) / h));
      this.view = { x: width / 2 - (b.x + b.width / 2) * scale, y: height / 2 - (b.y + b.height / 2) * scale, scale };
    }
    this.fitted = JSON.stringify(this.view); this.onView({ ...this.view }); this.schedule();
  }
  paintObject(ctx, object) { super.paintObject(ctx, this.eink ? { ...object, color: '#000000', ...(object.fill && object.fill !== 'none' ? { fill: '#ffffff' } : {}) } : object); }
  /** The width changed (a panel, a turned tablet): a sheet seen whole stays whole, another one keeps its middle. */
  draw() {
    const width = this.canvas.clientWidth;
    if (width && !this.gesture && width !== this.wide) {
      if (this.wide && this.fitted === JSON.stringify(this.view) && Math.abs(width - this.wide) > 60) { this.wide = width; this.fit(); }
      else if (this.wide) this.view = { ...this.view, x: this.view.x + (width - this.wide) / 2 };
      this.wide = width;
    }
    this.agentColor = this.eink ? '#000000' : '#2563eb';
    super.draw();
  }
}

/** One sheet is closed before the next one opens: both would write the same cache. */
let leaving = Promise.resolve();

/** Draws the sheet in `host`. about: { project, projectName, path, resourceId, title, image, correction: { document, key, use } };
 * on: { close, discuss(selection), changed() }. */
export async function openSheet(host, about, on) {
  const { project, projectName, correction } = about, gone = new AbortController();
  const node = document.createElement('div');
  node.className = 'note-app ' + (correction ? 'is-over' : 'is-page');
  node.innerHTML = FRAME;
  host.append(node);
  const el = name => node.querySelector('[data-p="' + name + '"]');
  const listen = (target, name, work, options = {}) => target.addEventListener(name, work, { ...options, signal: gone.signal });
  const press = (name, work) => listen(el(name), 'click', work);
  const show = (name, open, as = 'is-open') => el(name).classList.toggle(as, Boolean(open));
  const canvas = el('sheetCanvas'), field = el('canvasTextEditor'), wrap = el('sheetWrap');
  let title = about.title || about.path?.split('/').pop().replace(/\.crnb$/i, '') || 'Note';
  let session = null, surface = null, viewLink = null, view = null, saving = 0, busyAt = 0, sayTimer = 0, closed = false, editing = null, history_ = { undo: [], redo: [] }, unsent = 0, limit = 200, followed = null, known = null;
  // A Hub that has restarted takes no write from an older page: the page is loaded again, and the cache brings the changes back.
  let restarted = false, lost = false, refusal = '';
  const failed = error => {
    if (closed || !error) return;
    if (error.code === 'review_authority_nonce_required') { restarted = true; say(); bars(); return; }
    // This device could not write: the bar says it as long as it is true.
    if (session?.atRisk) { say(); bars(); if (!error.status) return; }
    toast(error.name === 'TypeError' ? 'The Mac does not answer. Your changes stay on this device.' : error.message);
  };
  const run = work => Promise.resolve(work).catch(failed);

  /** The engine sends one stroke in several parts: for the person it is one change. */
  const changesOf = operations => {
    const found = new Map();
    for (const one of operations) {
      const first = one.request.edits?.[0], key = first?.kind === 'append' || first?.kind === 'put' && first.object.type === 'ink' && !first.expectedRevision ? 'stroke ' + first.id : one.operationId;
      found.set(key, [...found.get(key) || [], one]);
    }
    return [...found.values()];
  };

  // ---------- What the top says ----------
  function say() {
    el('docTitle').textContent = title;
    const refused = view?.conflicts.length, where = coarse() ? 'On this tablet' : 'On this device';
    const busy = view && !correction && !view.offline && !session.authBlocked && (saving || view.pending > refused);
    // « Saved » is said once it is true for a moment: one stroke goes in several parts.
    if (busy) busyAt = Date.now();
    clearTimeout(sayTimer);
    const still = busy || Date.now() - busyAt < 400;
    if (still && !busy) sayTimer = setTimeout(say, 420);
    el('docMeta').textContent = [projectName, !view ? '' : session.atRisk ? 'Not saved' : correction ? 'Your correction' : session.authBlocked && !restarted ? 'Access lost, your changes stay here' : view.offline || restarted ? where + (unsent ? ' · ' + plural(unsent, 'change') + (unsent === 1 ? ' waits' : ' wait') + ' for the Mac' : '') : still ? 'Saving…' : refused ? plural(changesOf(view.conflicts).length, 'change') + ' not applied' : 'Saved'].filter(Boolean).join(' · ');
  }
  function bars() {
    if (!view) return;
    const n = changesOf(view.conflicts).length, [text, action] = session.atRisk ? ['Your last changes could not be kept on this device. Save them as a file.', 'Save as a file']
      : restarted ? ['Context Room has restarted. Reload the page: your changes come back.', 'Reload']
      : lost ? ['This notebook is not on the Mac now. Your changes stay on this device.', 'Save as a file']
      : n ? [n + ' of your changes ' + (n === 1 ? 'was' : 'were') + ' not applied. Someone changed the same ' + (n === 1 ? 'object' : 'objects') + ' first.', 'See them'] : [''], said = el('conflictBar').firstElementChild;
    show('conflictBar', text);
    if (action) el('seeConflictBtn').textContent = action;
    if (said.textContent !== text) said.textContent = text;
    show('emptyMsg', !view.document.objects.length && !surface.gesture && !surface.finishingStrokes.size && !editing, 'is-visible');
    for (const name of ['undoBtn']) el(name).disabled = !history_.undo.length;
    for (const name of ['redoBtn', 'phoneRedoBtn']) el(name).disabled = !history_.redo.length;
    canvas.setAttribute('aria-label', title + ', drawing sheet, ' + plural(view.document.objects.length, 'object'));
  }

  // ---------- The bar near the selection, the zoom, the text field: they follow the sheet ----------
  function place() {
    if (!view) return;
    const { x, y, scale } = surface.view, chosen = surface.selected(), moving = surface.gesture && surface.gesture.kind !== 'pan';
    el('zoomVal').textContent = Math.round(scale * 100) + '%';
    show('selectionBar', chosen.length && !moving && !editing);
    if (chosen.length) {
      const boxes = chosen.map(object => notebookObjectBounds(object, surface.byId)), left = Math.min(...boxes.map(b => b.x)), right = Math.max(...boxes.map(b => b.x + b.width)), top = Math.min(...boxes.map(b => b.y));
      const width = wrap.clientWidth, bar = el('selectionBar'), half = Math.min(width / 2, bar.offsetWidth / 2 + 8);
      bar.style.left = Math.max(half, Math.min(width - half, (left + right) / 2 * scale + x)) + 'px';
      bar.style.top = Math.max(12, Math.min(wrap.clientHeight - 130, top * scale + y - (coarse() ? 60 : 46))) + 'px';
    }
    if (editing) { field.style.left = Math.max(4, Math.min(wrap.clientWidth - 150, editing.x * scale + x)) + 'px'; field.style.top = Math.max(4, editing.y * scale + y - 18) + 'px'; }
    if (surface.gesture) show('emptyMsg', false, 'is-visible');
  }
  function choice() {
    if (!surface || !view) return;
    const chosen = surface.selected(), locked = chosen.length > 0 && chosen.every(object => object.locked), one = chosen.length === 1 && chosen[0];
    el('selEditTextBtn').style.display = one?.type === 'text' && !one.locked ? '' : 'none';
    el('selDiscussBtn').style.display = on.discuss ? '' : 'none';
    for (const name of ['selLockBtn', 'objLockBtn']) el(name).textContent = locked ? 'Unlock' : 'Lock';
    for (const name of ['selDeleteBtn', 'objDeleteBtn']) el(name).disabled = locked;
    objects(); place(); on.changed?.();
  }

  // ---------- Objects ----------
  const panelOpen = () => el('objectsPanel').classList.contains('is-open');
  function objects() {
    if (!panelOpen() || !view) return;
    const asked = el('objectsFilterInput').value.trim().toLowerCase(), list = view.document.objects.filter(object => !asked || objectName(object).toLowerCase().includes(asked));
    paint(el('objectsList'), list.slice(0, limit).map(object => '<button type="button" class="obj-row' + (surface.selection.has(object.id) ? ' is-selected' : '') + '" aria-pressed="' + surface.selection.has(object.id) + '" data-key="' + esc(object.id) + '" data-obj="' + esc(object.id) + '"><span class="obj-label">' + esc(objectName(object)) + '</span><span class="obj-meta">' + byWhom(object) + (object.locked ? ' · Locked' : '') + '</span></button>').join('')
      + (list.length > limit ? '<button type="button" class="quiet-btn" data-key="more" data-more>Show more objects</button>' : '') || '<div class="objects-none">No objects</div>');
    const chosen = surface.selected(), one = chosen.length === 1 && chosen[0], can = one && !one.locked;
    show('objectsFooter', chosen.length);
    const values = { propW: can && ['rect', 'ellipse', 'image'].includes(one.type) && Math.round(Math.abs(one.width)), propH: can && ['rect', 'ellipse', 'image'].includes(one.type) && Math.round(Math.abs(one.height)), propRot: can && ['rect', 'ellipse', 'image', 'text'].includes(one.type) && Math.round(one.rotation || 0), propFont: can && one.type === 'text' && Math.round(one.fontSize || 18) };
    for (const [id, value] of Object.entries(values)) {
      const input = node.querySelector('#' + id);
      input.disabled = value === false || !can;
      if (node.ownerDocument.activeElement !== input) input.value = input.disabled ? '' : value;
    }
  }
  function openObjects(open) {
    show('objectsPanel', open);
    if (open) { objects(); el('objectsFilterInput').focus({ preventScroll: true }); } else canvas.focus({ preventScroll: true });
  }

  // ---------- Text on the sheet ----------
  const grow = () => { const lines = field.value.split('\n'); field.rows = lines.length; field.style.width = Math.min(wrap.clientWidth - 24, Math.max(140, 24 + 9 * Math.max(...lines.map(line => line.length)))) + 'px'; };
  async function write({ x, y, object = null, text = object?.text || '' }) {
    if (editing) await commit();
    editing = { x, y, object }; field.value = text;
    field.classList.add('is-open'); show('emptyMsg', false, 'is-visible'); grow(); place(); field.focus({ preventScroll: true });
  }
  function shut() { editing = null; field.classList.remove('is-open'); field.value = ''; place(); bars(); }
  async function commit() {
    if (!editing) return;
    const { x, y, object } = editing, text = field.value.replace(/\s+$/, '');
    shut();
    if (!text.trim() || text === object?.text) { await session.saveTextDraft(null); return; }
    const id = await surface.run(surface.lastStrokeWrite.then(() => session.putText({ object, x, y, text, color: surface.brush.color, fontSize: 16 })));
    if (id && !closed) surface.select([id]);
  }
  listen(field, 'input', () => { grow(); run(session.saveTextDraft({ ...editing, text: field.value })); });
  listen(field, 'blur', () => { if (document.hasFocus()) run(commit()); });
  listen(field, 'keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); run(commit()); canvas.focus({ preventScroll: true }); }
    else if (event.key === 'Escape') { event.preventDefault(); shut(); run(session.saveTextDraft(null)); canvas.focus({ preventScroll: true }); }
    event.stopPropagation();
  });

  // ---------- The agent and the tablet: one line above the tools ----------
  const agent = { on: true, active: false, taken: false, said: 0, quiet: 0, back: 0 };
  let tablet = null;
  function pill() {
    const [text, button] = tablet ? [tablet.text, 'Stop'] : !agent.active ? [] : agent.said ? ['You took back the view', ''] : agent.on && !agent.taken ? ['Following Codex', 'Stop'] : ['Codex is drawing', 'Follow'];
    show('statusPill', text);
    if (!text) return;
    if (el('statusPillText').textContent !== text) el('statusPillText').textContent = text;
    el('statusPillBtn').textContent = button; el('statusPillBtn').style.display = button ? 'inline-flex' : 'none';
  }
  function agentSeen(box) {
    agent.active = true; clearTimeout(agent.quiet); clearTimeout(agent.back);
    agent.quiet = setTimeout(() => { agent.active = false; pill(); }, 2500);
    agent.back = setTimeout(() => { agent.taken = false; }, 20_000);
    if (box) agent.box = box;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (box && agent.on && !agent.taken && !tablet && !surface.gesture && !editing && width && height) {
      const to = notebookFollowViewport({ ...surface.view, width, height }, box);
      if (to) surface.frameViewport([-to.x / to.scale, -to.y / to.scale, width / to.scale, height / to.scale]);
    }
    pill();
  }
  function hands() {
    viewLink?.interaction();
    if (!agent.active || !agent.on || agent.taken || tablet) return;
    agent.taken = true; clearTimeout(agent.said);
    agent.said = setTimeout(() => { agent.said = 0; pill(); }, 2200);
    pill();
  }
  press('statusPillBtn', () => {
    if (tablet) { run(viewLink.release()); return; }
    if (agent.on && !agent.taken) agent.taken = true;
    else { agent.on = true; agent.taken = false; switches(); agentSeen(agent.box); }
    pill();
  });
  listen(document, 'context-room-assistant-progress', event => {
    const { scopeKey, resourceId, progress } = event.detail || {};
    if (!session || scopeKey !== session.scopeKey || resourceId !== session.resourceId) return;
    surface.setAgentPen(progress);
    if (progress && !progress.completed) agentSeen();
    void session.sync();
  });

  // ---------- Tools and ink ----------
  function tool(name) {
    if (editing) run(commit());
    if (!surface.setTool(name)) return;
    for (const button of node.querySelectorAll('[data-tool]')) {
      const active = button.dataset.tool === name || button.dataset.tool === 'shapes' && SHAPES.includes(name);
      button.classList.toggle('is-active', active); button.setAttribute('aria-pressed', String(active));
    }
    if (!['select', 'pan', 'connector'].includes(name) && surface.selection.size) surface.select([]);
  }
  function ink() {
    const { color, width } = surface.brush, dot = el('inkDotPreview').style;
    dot.background = color; dot.width = dot.height = Math.max(4, Math.min(18, width * 2)) + 'px';
    el('inkStrokePreview').setAttribute('stroke', color); el('inkStrokePreview').setAttribute('stroke-width', width);
    el('inkWidthRange').value = width; el('inkWidthVal').textContent = width; el('customColorInput').value = color;
    for (const button of node.querySelectorAll('[data-color]')) { const active = button.dataset.color === color; button.classList.toggle('is-active', active); button.setAttribute('aria-pressed', String(active)); }
  }
  function brush(next) { surface.brush = { ...surface.brush, ...next }; remember('note-ink', surface.brush); ink(); }
  function switches() {
    for (const [name, value] of [['swFollowAgent', agent.on], ['swFingerDraws', surface.fingerInk], ['swEink', surface.eink]]) el(name).setAttribute('aria-checked', String(value));
  }
  function eink(value) { surface.eink = value; if (value) document.documentElement.dataset.eink = 'true'; else delete document.documentElement.dataset.eink; surface.schedule(); switches(); }

  /** The choice is marked at once: a page that reloads before the cache has it does not lose it. */
  function keepEink() {
    const mark = { id: session.resourceId, on: surface.eink }, text = JSON.stringify(mark);
    remember('note-eink', mark);
    run(session.setMetadata({ eink: mark.on }).then(() => { if (JSON.stringify(remember('note-eink')) === text) remember('note-eink', null); }));
  }

  // ---------- Actions ----------
  async function replay(direction) {
    if (editing) await commit();
    await surface.settle(); await session.client.replayGesture(direction); await session.sync();
  }
  const zoom = factor => { hands(); surface.zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, factor); };
  async function image(file) {
    const { x, y, scale } = surface.view, id = await surface.run(session.addImage(file, { x: (40 - x) / scale, y: (40 - y) / scale }));
    if (id) { tool('select'); surface.select([id]); }
  }
  async function pickImage() {
    if (!globalThis.ContextRoomNativeOwner) { el('imageFileInput').click(); return; }
    const [file] = await globalThis.ContextRoomNativeOwner.chooseImages(); if (file) await image(file);
  }
  async function present(open) {
    node.classList.toggle('is-present', open);
    if (open) { surface.select([]); await node.requestFullscreen?.().catch(() => {}); el('exitPresentBtn').focus(); }
    else { if (document.fullscreenElement) await document.exitFullscreen().catch(() => {}); el('moreMenuBtn').focus(); }
  }
  const sheetNow = { node, el, on, say, bars, changesOf, get session() { return session; }, get surface() { return surface; }, get viewLink() { return viewLink; }, get title() { return title; }, get projectName() { return projectName; }, commit, run };
  const windowOf = async (name, button) => { closeMenu(); const windows = await import('./feuille-fenetres.js'); if (!closed) await windows[name](sheetNow, button); };
  const submit = button => correction ? run(use(button)) : run(windowOf('submit', button));
  /** The corrected copy goes back to the review: it accepts nothing. */
  async function use(button) {
    if (editing) await commit();
    await surface.settle(); button.disabled = true;
    try { await correction.use(await session.correction()); } finally { button.disabled = false; }
  }
  const discuss = () => { closeMenu(); run((async () => { if (editing) await commit(); await surface.settle(); await on.discuss([...surface.selection]); })()); };

  press('closeNotebookBtn', () => on.close());
  for (const name of ['discussBtn', 'phoneDiscussBtn', 'selDiscussBtn']) { press(name, discuss); if (!on.discuss) el(name).hidden = true; }
  for (const name of ['submitBtn', 'phoneSubmitBtn']) press(name, event => submit(event.currentTarget));
  const rescue = () => run(session.exportRecovery(surface).then(() => { toast('Your local work is saved as a file.'); say(); bars(); }));
  press('seeConflictBtn', event => session.atRisk ? rescue() : restarted ? location.reload() : lost ? rescue() : run(windowOf('conflicts', event.currentTarget)));
  press('menuExportBtn', () => run(windowOf('exportAs', el('moreMenuBtn'))));
  press('menuTabletBtn', () => run(windowOf('tablets', el('moreMenuBtn'))));
  press('menuRecoverBtn', () => { closeMenu({ focus: true }); rescue(); });
  press('menuObjectsBtn', () => { closeMenu(); openObjects(!panelOpen()); });
  press('closeObjectsBtn', () => openObjects(false));
  press('menuPresentBtn', () => { closeMenu(); run(present(true)); });
  press('exitPresentBtn', () => run(present(false)));
  listen(document, 'fullscreenchange', () => { if (!document.fullscreenElement && node.classList.contains('is-present')) run(present(false)); });
  press('swFollowAgent', () => { agent.on = !agent.on; agent.taken = false; switches(); pill(); });
  press('swFingerDraws', () => { surface.chosen = !surface.fingerInk; surface.finger(); switches(); });
  press('swEink', () => { eink(!surface.eink); keepEink(); });
  for (const [button, menu] of [['moreMenuBtn', 'moreMenu'], ['shapesToolBtn', 'shapesMenu'], ['phoneMoreToolsBtn', 'phoneToolsMenu'], ['inkBtn', 'inkMenu']]) press(button, () => { switches(); openMenu(el(button), el(menu)); if (menu === 'inkMenu' && menuOpen()) (node.querySelector('.color-swatch.is-active') || node.querySelector('.color-swatch')).focus({ preventScroll: true }); });
  for (const button of node.querySelectorAll('[data-tool]:not([data-tool="shapes"])')) listen(button, 'click', () => tool(button.dataset.tool));
  for (const button of node.querySelectorAll('[data-shape], [data-phone-tool]')) listen(button, 'click', () => { closeMenu({ focus: true }); tool(button.dataset.shape || button.dataset.phoneTool); });
  for (const button of node.querySelectorAll('[data-color]')) listen(button, 'click', () => { brush({ color: button.dataset.color }); closeMenu({ focus: true }); });
  listen(el('customColorInput'), 'input', event => brush({ color: event.target.value }));
  listen(el('inkWidthRange'), 'input', event => brush({ width: Number(event.target.value) }));
  // The ink window holds a slider and a colour field: its keys are not those of a list.
  listen(el('inkMenu'), 'keydown', event => {
    if (event.key === 'Escape') return;
    event.stopPropagation();
    const swatches = [...node.querySelectorAll('.color-swatch')], at = swatches.indexOf(event.target), step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (at >= 0 && step) { event.preventDefault(); swatches[(at + step + swatches.length) % swatches.length].focus(); }
    const all = [...el('inkMenu').querySelectorAll('button, input')];
    if (event.key === 'Tab' && event.target === (event.shiftKey ? all[0] : all.at(-1))) { event.preventDefault(); closeMenu({ focus: true }); }
  });
  press('imageToolBtn', () => run(pickImage())); press('phoneImageBtn', () => { closeMenu(); run(pickImage()); });
  listen(el('imageFileInput'), 'change', event => { const file = event.target.files[0]; event.target.value = ''; if (file) run(image(file)); });
  press('undoBtn', () => run(replay('undo'))); press('redoBtn', () => run(replay('redo'))); press('phoneRedoBtn', () => { closeMenu({ focus: true }); run(replay('redo')); });
  press('zoomOutBtn', () => zoom(1 / 1.15)); press('zoomInBtn', () => zoom(1.15)); press('zoomFitBtn', () => { hands(); surface.fit(); });
  press('selEditTextBtn', () => { const [object] = surface.selected(); if (object) run(write({ x: object.x || 0, y: object.y || 0, object })); });
  const lock = () => { const chosen = surface.selected(), locked = chosen.every(object => object.locked); run(surface.patchSelection({ locked: !locked })); };
  const erase = () => { run(surface.deleteSelection()); canvas.focus({ preventScroll: true }); };
  press('selLockBtn', lock); press('objLockBtn', lock); press('selDeleteBtn', erase); press('objDeleteBtn', erase);
  listen(el('objectsFilterInput'), 'input', () => { limit = 200; objects(); });
  listen(el('objectsList'), 'click', event => {
    if (event.target.closest('[data-more]')) { limit += 200; objects(); return; }
    const id = event.target.closest('[data-obj]')?.dataset.obj;
    if (!id) return;
    const add = event.shiftKey || event.metaKey || event.ctrlKey, ids = new Set(add ? surface.selection : []);
    if (add && ids.has(id)) ids.delete(id); else ids.add(id);
    surface.select(ids);
  });
  press('sizeFoldBtn', () => { const open = el('sizeGrid').classList.toggle('is-open'); el('sizeFoldBtn').setAttribute('aria-expanded', String(open)); el('sizeFoldChev').textContent = open ? '▾' : '▸'; });
  for (const [id, key, low, high] of [['propW', 'width', 1, 1e6], ['propH', 'height', 1, 1e6], ['propRot', 'rotation', -360, 360], ['propFont', 'fontSize', 4, 400]]) listen(node.querySelector('#' + id), 'change', event => {
    const value = Number(event.target.value);
    if (event.target.value === '' || !(value >= low && value <= high)) { event.target.value = ''; event.target.blur(); objects(); return; }
    run(surface.patchSelection({ [key]: value }));
  });

  // ---------- Keyboard ----------
  listen(document, 'keydown', event => {
    if (event.defaultPrevented || event.isComposing || menuOpen() || node.querySelector('dialog[open]')) return;
    const from = event.target, inside = node.contains(from) || from === document.body || from.id === 'main';
    if (!inside) return;
    if (event.key === 'Escape') {
      if (node.classList.contains('is-present')) run(present(false));
      else if (surface?.selection.size) surface.select([]);
      else if (panelOpen()) openObjects(false);
      else return;
      event.preventDefault(); return;
    }
    if (!view || surface.readOnly || /^(INPUT|TEXTAREA|SELECT)$/.test(from.tagName)) return;
    const letter = event.key.toLowerCase();
    if ((event.metaKey || event.ctrlKey) && !event.altKey && (letter === 'z' || letter === 'y' && !event.shiftKey)) { event.preventDefault(); run(replay(letter === 'y' || event.shiftKey ? 'redo' : 'undo')); return; }
    if (event.metaKey || event.ctrlKey || event.altKey || from === canvas || !surface.selection.size) return;
    const step = event.shiftKey ? 10 : 1, by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (['Delete', 'Backspace'].includes(event.key)) { event.preventDefault(); erase(); }
    else if (by && !from.closest?.('.toolbar, .objects-panel, .menu-popover')) { event.preventDefault(); run(surface.moveSelection(...by)); }
  });
  // Escape on the sheet goes to the list above, not to the engine first.
  listen(node, 'keydown', event => { if (event.target === canvas && event.key === 'Escape') { event.stopImmediatePropagation(); canvas.parentNode.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); event.preventDefault(); } }, { capture: true });

  // ---------- Life ----------
  async function unmount() {
    if (closed) return;
    const settling = editing ? commit().catch(() => {}) : null;
    closed = true; clearTimeout(sayTimer); clearTimeout(agent.quiet); clearTimeout(agent.back); clearTimeout(agent.said);
    closeMenu(); gone.abort(); delete document.documentElement.dataset.eink;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    const end = (async () => { await settling; if (surface) await surface.settle(); void viewLink?.close(); if (session) { await sendRest(); await session.stop()(500); } surface?.dispose(); })().catch(() => {});
    node.remove();
    leaving = end; await end;
  }
  /** The last strokes go to the Mac before the sheet lets go; without an answer they stay in the cache. */
  async function sendRest() {
    if (correction || session.authBlocked) return;
    const rest = (async () => { await session.client.flushing; if ((await session.client.view())?.pending) await session.client.flush(); })().catch(() => {});
    await Promise.race([rest, new Promise(done => setTimeout(done, 3000))]);
  }
  const api_ = { node, unmount, get closed() { return closed; }, get session() { return session; }, get surface() { return surface; }, get view() { return view; }, get title() { return title; },
    /** Work that only this window holds: closing must say it first. */
    get atRisk() { return Boolean(session?.atRisk); },
    recover: () => session.exportRecovery(surface),
    get busy() { return Boolean(surface?.gesture || editing || saving); },
    settled: async () => { if (editing) await commit(); await surface.settle(); },
    select: ids => surface.select(ids),
    /** The names of these objects, for the conversation. */
    named: ids => ids.map(id => view.document.objects.find(one => one.id === id)).filter(Boolean).map(objectName) };
  listen(window, 'beforeunload', event => { if (saving || api_.atRisk) event.preventDefault(); });
  listen(window, 'online', () => void session?.sync());
  listen(document, 'visibilitychange', () => { if (document.hidden) void viewLink?.release(); else void session?.sync(); });

  say(); el('loadingMsg').textContent = 'Opening ' + title + '…'; show('loadingMsg', true, 'is-visible');
  node.classList.add('is-loading'); el('docTitle').parentElement.setAttribute('aria-live', 'off');
  await leaving;
  if (closed) return api_;
  const key = project === hubId() ? '' : project;
  /** What does not open leaves nothing behind it: no timer, no open cache. */
  const orLeave = async error => { await unmount(); throw error; };
  const opened = await openNotebookSession({ path: about.path, resourceId: about.resourceId, title, existing: true, unsure: about.unsure, scopeKey: JSON.stringify([location.origin, hubId(), key, '']),
    ...(correction ? { fixedSnapshot: correction.document, reviewKey: correction.key } : {}),
    // A Mac that takes the request and never answers is a Mac that is away. A picture has the time to leave a tablet.
    api: (url, options = {}) => api(url, { ...options, project: key, signal: AbortSignal.timeout?.(30_000 + Math.round((options.body?.length || 0) / 50)) }).catch(error => { throw error.name === 'TimeoutError' ? new TypeError('The Mac does not answer.') : error; }) }, {
    async change(next) {
      if (closed) return;
      const before = known; known = next.document; view = next; title = next.document.title || title;
      surface.setDocument(next.document);
      const changes = notebookAgentChanges(before, next.document);
      if (changes) agentSeen(changes);
      say(); bars(); choice();
      const { metadata, operations } = await session.client.state();
      if (closed) return;
      history_ = metadata.gestureHistory || { undo: [], redo: [] }; unsent = changesOf(operations.filter(one => one.state !== 'conflict')).length; say(); bars();
    },
    error(error, source) {
      if (closed) return;
      if (source !== 'connection') { failed(error); return; }
      lost = session.absent;
      say(); bars();
      // The same refusal comes back at each attempt: it is said once.
      if (!lost && error.status < 500 && refusal !== error.message) { refusal = error.message; failed(error); }
    },
    synced(done) { if (closed) return; if (done && (lost || refusal)) { lost = false; refusal = ''; bars(); } say(); on.changed?.(); },
  }).catch(orLeave);
  if (closed) { await opened.stop()(); return api_; }
  session = opened; title = session.title || title;
  surface = new SheetCanvas(canvas, { enqueue: session.enqueue, onSelection: choice, onText: at => run(write(at)), onInteraction: hands, onError: failed,
    onRendered: () => { place(); viewLink?.rendered(); }, onView: next => { if (view) void session.client.saveView(next).catch(() => {}); }, onSaving: count => { saving = count; if (!closed) { say(); bars(); } } },
  { onPen: () => { if (surface.chosen === null && coarse()) toast('Pen found. A finger now moves the sheet.'); }, onConnect: () => toast('Click a second object to connect'), takeBack: () => session.client.replayGesture('undo').then(() => session.sync()) });
  const kept = remember('note-ink'); if (/^#[0-9a-f]{6}$/i.test(kept?.color) && kept.width >= 1 && kept.width <= 24) surface.brush = { color: kept.color, width: kept.width };
  const owner = session.capabilities.reviewAuthority !== 'unavailable';
  if (!owner && !correction) for (const name of ['submitBtn', 'phoneSubmitBtn', 'menuTabletBtn']) el(name).hidden = true;
  if (correction) { for (const name of ['submitBtn', 'phoneSubmitBtn']) (el(name).firstElementChild || el(name)).textContent = 'Use this correction'; el('menuTabletBtn').hidden = true; el('swFollowAgent').hidden = true; }
  else if (owner) viewLink = new NotebookViewLink({ request: session.request, surface,
    target: projectId => view && !view.offline && !session.authBlocked ? { projectId, resourceId: session.resourceId, path: view.locator.path, locationRevision: view.locator.revision } : null,
    busy: () => Boolean(surface.gesture || editing || saving || !view || view.offline || view.pending),
    changed({ mode, device, text }) {
      const name = device?.label, sure = mode === 'share' ? /displayed on/.test(text) : /^Following /.test(text);
      tablet = mode === 'independent' ? null : { text: !sure ? 'Waiting for ' + name : mode === 'share' ? name + ' shows your view' : 'Following ' + name };
      if (mode === 'independent' && /not confirmed/.test(text)) toast(text);
      pill();
    } });
  await session.begin(async saved => {
    if (closed) return;
    const { metadata } = saved;
    const mark = remember('note-eink'), late = mark?.id === session.resourceId;
    eink(Boolean(late ? mark.on : metadata.eink)); if (late) keepEink(); ink(); tool('ink');
    node.classList.remove('is-loading'); show('loadingMsg', false, 'is-visible');
    if (metadata.view && !correction) { surface.view = { ...metadata.view }; surface.schedule(); } else surface.fit();
    const first = about.image?.();
    if (first) { await surface.run(session.addImage(first)); surface.fit(); }
    if (metadata.textDraft) await write(metadata.textDraft); else {
      // The sheet takes the keyboard by itself on opening: its ring waits for a key.
      canvas.classList.add('is-handed'); canvas.focus({ preventScroll: true });
      for (const kind of ['keydown', 'blur']) canvas.addEventListener(kind, () => canvas.classList.remove('is-handed'), { once: true });
    }
    bars(); on.changed?.();
  }).catch(orLeave);
  return api_;
}
