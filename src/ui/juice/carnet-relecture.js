/** Juice — a notebook that waits for a decision: a copy of its sheet, and its correction on the sheet itself. Nothing is decided here. */
import { normalizeNotebookDocument } from '/assets/notebook_protocol.mjs';
import { notebookSvg } from '/assets/notebook_render.mjs';
import { $, sheet, toast } from './socle.js';

/** The notebook of these bytes; a file that is not one says why. */
export const readNote = bytes => normalizeNotebookDocument(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));

/** The copy of the sheet; what an agent drew keeps its mark. Its address is given back to be released. */
export function drawNote(body, note, name) {
  const figure = document.createElement('figure'), image = document.createElement('img'), url = URL.createObjectURL(new Blob([notebookSvg(note, { showOrigins: true })], { type: 'image/svg+xml' }));
  figure.className = 'note-shot';
  image.alt = name + ': ' + note.title + ', ' + note.objects.length + (note.objects.length === 1 ? ' object' : ' objects');
  const ready = new Promise(done => { image.onload = image.onerror = done; });
  image.src = url;
  figure.append(image);
  body.append(figure);
  return { url, ready };
}

/** The sheet over the review: the file of the project is not touched, the correction goes back to the review. */
export async function correctNote(note, { project, path, key, use }) {
  const { openSheet } = await import('./feuille.js'), back = document.activeElement, app = $('.app'), layer = document.createElement('div');
  await sheet('carnet');
  let made = null, over = false;
  const life = new AbortController();
  document.body.append(layer);
  if (app) app.inert = true;
  const leave = async () => {
    if (over) return;
    over = true; life.abort();
    // The review answers at once: the last stroke is written behind it.
    const end = made?.unmount();
    layer.remove(); if (app) app.inert = false; if (back?.isConnected) back.focus({ preventScroll: true });
    await end;
  };
  // Back in the browser: the review under the sheet goes away, the sheet too.
  addEventListener('popstate', () => { if (made?.view?.pending) toast('Your correction is kept. Open this file again and choose Correct notebook.'); void leave(); }, { signal: life.signal });
  try {
    made = await openSheet(layer, { project, projectName: '', path, resourceId: note.id, title: note.title, correction: { document: note, key, use: async content => { await use(content); await leave(); } } }, { close: leave });
    if (over) await made.unmount();
  } catch (error) { await leave(); throw error; }
}
