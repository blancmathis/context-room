/** What a proposal shows besides text: pictures, PDFs, diagrams, and the drawings of the person on a picture.
 * Shared by the classic window (local-proposal-review.mjs) and the new page (juice/proposition-fichiers.js). */
export const bytesOf = (base64) => base64 === null ? null : Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
export const textOf = (bytes) => bytes ? new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes) : "";
const PICTURES = ["png", "jpg", "jpeg", "gif", "webp", "avif", "svg"];
export const extensionOf = (path) => path.split(".").pop().toLowerCase();
/** The type of a picture, or "". */
export const pictureType = (extension) => !PICTURES.includes(extension) ? "" : extension === "svg" ? "image/svg+xml" : extension === "jpg" ? "image/jpeg" : `image/${extension}`;
export const canDraw = (extension) => ["png", "jpg", "jpeg", "webp"].includes(extension);
/** Formats without a preview: their size is all that can be said. */
export const isOpaque = (extension, bytes) => bytes.includes(0) || ["doc", "docx", "xlsx", "pptx", "zip"].includes(extension);
export const isDiagram = (extension) => ["mmd", "mermaid"].includes(extension);
/** The ends of the lines of a file: a field of the page only keeps "\n". */
export const lineEndingOf = (text) => text.includes('\r\n') && !/[\r\n]/.test(text.replace(/\r\n/g, '')) ? '\r\n' : text.includes('\r') && !text.includes('\n') ? '\r' : '\n';
/** The change of permissions, or "". */
export const permissionsOf = (file) => file.before && file.after && file.before.mode !== file.after.mode
  ? `Permissions change: ${(file.before.mode & 0o777).toString(8)} → ${(file.after.mode & 0o777).toString(8)}.` : "";

let rendererPromise;
export async function renderDiagram(source, holder) {
  const renderId = holder.dataset.renderId = crypto.randomUUID();
  try {
    rendererPromise ||= window.mermaid ? Promise.resolve(window.mermaid) : new Promise((resolve, reject) => {
      const script = document.createElement("script"); script.src = "/vendor/mermaid.min.js";
      script.onload = () => resolve(window.mermaid); script.onerror = () => reject(new Error("Diagram renderer unavailable.")); document.head.append(script);
    });
    const renderer = await rendererPromise;
    if (/%%\{|\bclick\s|<\/?[a-z]|(?:https?|javascript|file):/i.test(source)) throw new Error("Remove executable directives or external links to preview this diagram.");
    renderer.initialize({ startOnLoad: false, securityLevel: "strict", htmlLabels: false, suppressErrorRendering: true });
    const { svg } = await renderer.render(`proposal-diagram-${crypto.randomUUID()}`, source);
    if (holder.dataset.renderId === renderId) holder.innerHTML = svg;
  } catch (error) { if (holder.dataset.renderId === renderId) holder.textContent = error.message; }
}

/** The reader that opens a PDF elsewhere also shows it here. The view is not remembered. */
export async function mountPdf(host, bytes, { label, path, revision = "", projectId = "", here = () => true }) {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  const asset = { dataUrl: "data:application/pdf;base64," + btoa(binary), mimeType: "application/pdf", bytes: bytes.length, contentHash: `${label}:${revision}:${path}` };
  const memory = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const { mountDocumentViewer } = await import("/assets/ui/document-viewer.mjs");
  return here() ? mountDocumentViewer(host, { asset, path, projectId, storage: memory, beside: true }) : null;
}

/** Ink over a picture, at its original resolution. `tools`: the undo and redo buttons, the colour, the width, then the canvas. */
export async function drawOnPicture(image, { path, type, busy, changed }) {
  const element = (tag, text = "") => Object.assign(document.createElement(tag), { textContent: text });
  await image.decode();
  if (image.naturalWidth * image.naturalHeight > 16_000_000) throw new Error("This image exceeds the integrated drawing size limit. Its original resolution is preserved.");
  const canvas = element("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
  canvas.style.cssText = "max-width:100%;max-height:55dvh;touch-action:none;object-fit:contain";
  canvas.setAttribute("aria-label", `Drawing: ${path}`);
  const context = canvas.getContext("2d"); context.drawImage(image, 0, 0);
  const color = element("input"); color.type = "color"; color.value = "#e64545"; color.setAttribute("aria-label", "Ink color");
  const width = element("input"); width.type = "range"; width.min = "1"; width.max = "40"; width.value = "4"; width.setAttribute("aria-label", "Ink width");
  const strokes = [], redoStrokes = [];
  const undoStroke = element("button", "Undo stroke"), redoStroke = element("button", "Redo stroke");
  undoStroke.type = redoStroke.type = "button";
  const redraw = () => {
    context.clearRect(0, 0, canvas.width, canvas.height); context.drawImage(image, 0, 0);
    for (const stroke of strokes) {
      context.beginPath(); context.moveTo(...stroke.points[0]); context.strokeStyle = stroke.color; context.lineWidth = stroke.width; context.lineCap = "round"; context.lineJoin = "round";
      for (const point of stroke.points.slice(1)) context.lineTo(...point);
      context.stroke();
    }
    drawing.dirty = strokes.length > 0; undoStroke.disabled = !strokes.length; redoStroke.disabled = !redoStrokes.length;
    changed();
  };
  const drawing = { dirty: false, tools: [undoStroke, redoStroke, color, width, canvas], content: () => canvas.toDataURL(type).split(",")[1],
    undo: () => { strokes.length = 0; redoStrokes.length = 0; redraw(); } };
  let pointer = null;
  const point = (event) => { const box = canvas.getBoundingClientRect(); return [(event.clientX - box.left) * canvas.width / box.width, (event.clientY - box.top) * canvas.height / box.height]; };
  canvas.addEventListener("pointerdown", (event) => {
    if (busy() || pointer !== null) return; pointer = event.pointerId; canvas.setPointerCapture(pointer); redoStrokes.length = 0;
    const at = point(event); strokes.push({ color: color.value, width: Number(width.value), points: [at, [at[0] + 0.01, at[1] + 0.01]] }); redraw();
  });
  canvas.addEventListener("pointermove", (event) => { if (pointer !== event.pointerId || busy()) return; strokes.at(-1).points.push(point(event)); redraw(); });
  const release = (event) => { if (pointer === event.pointerId) pointer = null; };
  canvas.addEventListener("pointerup", release); canvas.addEventListener("pointercancel", release);
  undoStroke.addEventListener("click", () => { if (!busy() && strokes.length) { redoStrokes.push(strokes.pop()); redraw(); } });
  redoStroke.addEventListener("click", () => { if (!busy() && redoStrokes.length) { strokes.push(redoStrokes.pop()); redraw(); } });
  redraw();
  return drawing;
}

/** A PNG drawn again in a working notebook, on this device or on the tablet. Nothing is decided here. */
export function notebookDrawing({ api, scopeKey, file, proposal = "", shared = false }) {
  const payload = { path: file.path, proposal, shared, expectedRevision: file.revision };
  const post = (path, body) => api(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  let session = null;
  return {
    get ready() { return Boolean(session); },
    /** Resolves the text that says what to do. */
    async prepare(notebookPath) { session ||= await post("/api/lisiere/prepare", { ...payload, notebookPath }); return session.instruction; },
    async open() { const { openNativeDrawing } = await import('/assets/ui/native-drawing.mjs'); await openNativeDrawing({ api, scopeKey, session }); },
    /** The saved drawing as a PNG: { content, said }. */
    async take() {
      const snapshot = await post("/api/lisiere/read", { ...payload, session: session.id });
      const { nativeDrawingPng } = await import('/assets/ui/native-drawing.mjs');
      return { content: await nativeDrawingPng(snapshot), said: `Snapshot r${snapshot.boardRevision} at the original PNG bounds. Inspect it before deciding. All editable objects, including those outside this crop, remain in ${snapshot.path}.` };
    },
  };
}
export const drawingPath = (path) => path.replace(/\.png$/i, "-drawing.crnb");
