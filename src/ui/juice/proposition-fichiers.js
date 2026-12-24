/** Juice — what a proposal or a changed file holds besides text and pages: pictures, PDFs, notebooks, and formats without a preview.
 * Same readers and same drawing tools as the classic window (proposal-media.mjs). Nothing is decided here. */
import { bytesOf, canDraw, drawOnPicture, drawingPath, extensionOf, mountPdf, notebookDrawing, pictureType, renderDiagram } from '/assets/ui/proposal-media.mjs';
import { api, sheet } from './socle.js';

const make = (tag, text = '', className = '') => Object.assign(document.createElement(tag), { textContent: text, className });
const press = (text, work) => { const node = make('button', text, 'quiet-btn'); node.type = 'button'; node.addEventListener('click', work); return node; };
/** Corrections that are not sent, by version of the file: another screen can open, they come back with the file. */
const held = new Map();
/** The file on screen looks again at what is held: a correction can come back when another version is already drawn. */
let look = null;
addEventListener('beforeunload', event => { if (held.size) event.preventDefault(); });

/** Decided: the corrections of these versions are not kept any more. */
export const forget = start => { for (const key of held.keys()) if (key.startsWith(start)) held.delete(key); };

/** The two versions side by side. `file`: the answer of the server; `key`: its version; `names`: the labels; `editable`: it waits for a decision;
 * `team`: the proposal of a team, that no working notebook of this device can write; `single`: nothing waits, only the version of the project is drawn; `say`: a sentence for the person; `busy`: a tool works, nothing can be decided; `changed`: the correction began or ended; `title`: the name written in a notebook. */
export function open(host, { project, proposal, file, key, names, editable, single, team = false, say, busy, changed, title }) {
  const family = key.slice(0, key.lastIndexOf('\n') + 1);
  const extension = extensionOf(file.path), ask = (url, { method, body } = {}) => api(url, { method, body, project }), scopeKey = JSON.stringify([location.origin, project, '', '']);
  const waits = [];
  let gone = false, working = false, drawing = null, correction = editable && held.get(key) || '', shown = '', urls = [], readers = [], thrown = Promise.resolve();
  const works = value => { working = value; for (const node of host.querySelectorAll('button, input')) node.disabled = value; busy(value); };
  /** The correction is kept as it is on screen. */
  const note = content => { correction = content; if (content) held.set(key, content); else held.delete(key); if (gone) look?.(); else changed(); };
  const clear = () => { urls.forEach(url => URL.revokeObjectURL(url)); readers.forEach(reader => reader?.destroy?.()); urls = []; readers = []; drawing = null; };
  const size = bytes => bytes.length.toLocaleString('en') + ' bytes. ';
  const grid = make('div', '', 'diff-grid proposal-versions'), tools = make('div', '', 'proposal-tools'), older = make('div', '', 'proposal-tools');
  host.replaceChildren(grid, tools, older);

  function version(name, base64, mine, free = mine && editable) {
    const box = make('section', '', 'diff-box ' + (mine ? 'is-proposed' : 'is-accepted')), body = make('div', '', 'proposal-body'), bytes = bytesOf(base64);
    box.setAttribute('aria-label', name);
    box.append(make('div', name, 'diff-box-label'), body);
    if (bytes === null) { body.append(make('p', mine ? 'Document removed' : names[0] === 'Accepted' ? 'New document' : 'No file in the project', 'diff-note')); return box; }
    if (extension === 'crnb') {
      waits.push(import('./carnet-relecture.js').then(({ readNote, drawNote, correctNote }) => {
        if (gone) return null;
        const sheet = readNote(bytes), drawn = drawNote(body, sheet, name);
        urls.push(drawn.url);
        if (mine) title?.(sheet.title);
        if (free) body.append(press('Correct notebook', () => thrown.then(() => correctNote(sheet, { project, path: file.path, key: file.revision || key, use(content) { note(content); draw(); } })).catch(error => say(error.message, true))));
        return drawn.ready;
      }).catch(error => { body.append(make('p', 'This notebook cannot be shown here. ' + error.message, 'diff-note')); }));
    } else if (pictureType(extension)) {
      const image = make('img'), type = pictureType(extension);
      image.alt = name + ': ' + file.path;
      image.src = URL.createObjectURL(new Blob([bytes], { type }));
      urls.push(image.src);
      waits.push(new Promise(done => { image.onload = done; image.onerror = () => { image.replaceWith(make('p', size(bytes) + 'This picture cannot be shown here.', 'diff-note')); done(); }; }));
      body.append(image);
      if (free && canDraw(extension)) body.append(press('Draw on image', async event => {
        const button = event.currentTarget;
        try {
          const made = await drawOnPicture(image, { path: file.path, type, busy: () => working, changed: () => { if (drawing) note(drawing.dirty ? drawing.content() : ''); } });
          if (gone) return;
          drawing = made; image.hidden = true; button.remove();
          drawing.tools.forEach(node => { if (node.tagName === 'BUTTON') node.className = 'quiet-btn'; });
          body.append(...drawing.tools);
        } catch (error) { say(error.message, true); }
      }));
    } else if (extension === 'pdf') {
      const reader = make('div', '', 'proposal-pdf');
      body.append(reader);
      waits.push(sheet('viewer').then(() => mountPdf(reader, bytes, { label: name, path: file.path, revision: file.revision, projectId: project, here: () => !gone && reader.isConnected }))
        .then(made => { if (reader.isConnected && !gone) readers.push(made); else made?.destroy(); return made?.ready; }).catch(() => { reader.replaceWith(make('p', size(bytes) + 'The PDF reader is unavailable here.', 'diff-note')); }));
    } else body.append(make('p', size(bytes) + 'Integrated preview is not available for this format yet.', 'diff-note'));
    return box;
  }
  /** A correction of another version of this file, or one that a decision left out: it stays until the person throws it away. */
  const strip = () => older.replaceChildren(...[...held.keys()].filter(k => k.startsWith(family) && !(editable && k === key)).flatMap(k => [
    make('span', editable ? 'Your correction was made on the version before.' : 'Your correction was not saved.'),
    press(shown === k ? 'Hide it' : 'Show it', () => { shown = shown === k ? '' : k; draw(); }), press('Discard it', () => { held.delete(k); if (shown === k) shown = ''; draw(); }),
  ]));
  const draw = () => {
    if (gone) return;
    clear(); strip();
    grid.replaceChildren(...(single ? [] : [version(names[0], file.beforeBase64, false)]), version(correction ? 'Your correction' : names[1], correction || file.afterBase64, true), ...(shown ? [version('Your correction, not saved', held.get(shown), true, false)] : []));
  };
  draw();
  const again = look = () => { if (editable && !correction && held.has(key)) { correction = held.get(key); draw(); changed(); } else strip(); };

  // A picture drawn again in a working notebook, here or on the tablet.
  if (editable && !team && extension === 'png' && file.afterBase64 !== null) {
    const label = make('label', 'Editable notebook path '), path = make('input'), notebook = notebookDrawing({ api: ask, scopeKey, file, proposal });
    path.type = 'text'; path.value = drawingPath(file.path); path.setAttribute('aria-label', 'Editable drawing notebook path');
    label.append(path);
    const run = async work => {
      if (working) return;
      if (correction) { say('Save or undo the current correction first.', true); return; }
      works(true);
      try { await work(); } catch (error) { if (!gone) say(error.message, true); } finally { if (!gone) { works(false); path.readOnly = notebook.ready; } }
    };
    const start = press('Draw in Context Room', () => run(async () => {
      const said = await notebook.prepare(path.value.trim());
      if (gone) return;
      say(said); start.textContent = 'Open working drawing'; take.hidden = false;
      await notebook.open();
    })), take = press('Use saved drawing', () => run(async () => {
      const { content, said } = await notebook.take();
      if (gone) return;
      note(content); draw(); say(said);
    }));
    take.hidden = true;
    tools.append(label, start, take);
  }
  return {
    /** Every version is drawn, or says why it is not. */
    ready: Promise.all(waits),
    get dirty() { return Boolean(correction); }, content: () => correction,
    undo() {
      note(''); draw();
      // The strokes of this correction are also in the cache of the sheet.
      if (extension === 'crnb') thrown = import('/assets/ui/notebook-session.mjs').then(made => made.forgetNotebookReview(file.revision || key)).catch(() => {});
    },
    close() { gone = true; if (look === again) look = null; clear(); host.replaceChildren(); },
  };
}

/** The picture of a diagram, under its text, in each version. */
export function diagrams(host, versions) {
  host.replaceChildren(...versions.map(([name, text]) => {
    const box = make('section', '', 'proposal-diagram'), body = make('div');
    box.setAttribute('aria-label', name + ' diagram');
    box.append(make('div', name, 'diff-box-label'), body);
    void renderDiagram(text, body);
    return box;
  }));
}
